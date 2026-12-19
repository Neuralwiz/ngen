import test from "node:test";
import assert from "node:assert/strict";
import { createCloudflareEventStore } from "../cloudflare/work-journal-client.mjs";
import {
  createJournalEvent,
  isAuthorizedInternalCapability,
  normalizeJournalInput,
  verifyJournalEvents,
} from "../cloudflare/work-journal-protocol.mjs";

const workId = "work-client-test";
const token = "test-only-work-journal-token-0123456789abcdef";
const endpoint = "https://ngen.example";

function makeFetchServer({ loseFirstPostResponse = false } = {}) {
  const events = [];
  let lost = false;
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    const request = new Request(url, init);
    assert.equal(await isAuthorizedInternalCapability(request, token, {
      audience: "worker-journal-proxy", workId,
      scope: init.method === "GET" ? "journal:read" : "journal:append",
    }), true);
    assert.equal(new Headers(init.headers).get("x-ngen-work-id"), workId);
    if (init.method === "GET") {
      const integrity = await verifyJournalEvents(events, workId);
      return Response.json({ workId, events, integrity });
    }
    const input = normalizeJournalInput(JSON.parse(init.body), workId);
    const existing = events.find((event) => event.eventId === input.eventId);
    if (existing) {
      const { sequence: _sequence, previousHash: _previousHash, hash: _hash, ...existingInput } = existing;
      if (JSON.stringify(existingInput) !== JSON.stringify(input)) {
        return Response.json({ error: "journal_event_id_conflict" }, { status: 409 });
      }
      return Response.json({ event: existing, duplicate: true });
    }
    const event = await createJournalEvent(input, events.length + 1, events.at(-1)?.hash ?? "GENESIS");
    events.push(event);
    if (loseFirstPostResponse && !lost) {
      lost = true;
      throw new Error("simulated lost response after commit");
    }
    return Response.json({ event, duplicate: false });
  };
  return { fetchImpl, events, calls };
}

test("Cloudflare Event Store adapter persists and verifies the kernel Event Store contract", async () => {
  const server = makeFetchServer();
  const store = createCloudflareEventStore({ endpoint, token, workId, fetchImpl: server.fetchImpl });
  await store.initialize();
  const first = await store.appendEvent({ type: "work.accepted", payload: { goal: "test" } });
  const second = await store.appendEvent({ type: "plan.updated", payload: { summary: "next" } });
  assert.equal(first.sequence, 1);
  assert.equal(second.sequence, 2);
  assert.equal(second.previousHash, first.hash);
  const events = await store.readEvents(workId);
  assert.equal(events.length, 2);
  assert.equal((await verifyJournalEvents(events, workId)).valid, true);
  assert.ok(server.calls.every((call) => call.url.startsWith(endpoint + "/internal/v1/work-journal/")));
});

test("Cloudflare Event Store reconciles an append whose response was lost after commit", async () => {
  const server = makeFetchServer({ loseFirstPostResponse: true });
  const store = createCloudflareEventStore({ endpoint, token, workId, fetchImpl: server.fetchImpl });
  const event = await store.appendEvent({
    eventId: "stable-event-id",
    at: "2026-12-19T00:00:00.000Z",
    type: "work.accepted",
    payload: { goal: "retry-safe" },
  });
  assert.equal(event.eventId, "stable-event-id");
  assert.equal(event.sequence, 1);
  assert.equal(server.events.length, 1);
});

test("Cloudflare Event Store treats repeated event IDs idempotently and rejects another Work ID", async () => {
  const server = makeFetchServer();
  const store = createCloudflareEventStore({ endpoint, token, workId, fetchImpl: server.fetchImpl });
  const input = {
    eventId: "same-event",
    at: "2026-12-19T00:00:00.000Z",
    type: "work.accepted",
    payload: { goal: "same" },
  };
  const first = await store.appendEvent(input);
  const second = await store.appendEvent(input);
  assert.equal(first.hash, second.hash);
  assert.equal(server.events.length, 1);
  await assert.rejects(() => store.readEvents("another-work"), /another Work ID/);
});

test("Cloudflare Event Store fails closed when the server returns a tampered journal", async () => {
  const server = makeFetchServer();
  const store = createCloudflareEventStore({ endpoint, token, workId, fetchImpl: server.fetchImpl });
  await store.appendEvent({ type: "work.accepted", payload: { goal: "test" } });
  server.events[0] = { ...server.events[0], payload: { goal: "tampered" } };
  await assert.rejects(() => store.readEvents(), /integrity failed/);
});

test("Cloudflare Event Store rejects insecure origins and weak credentials", () => {
  assert.throws(() => createCloudflareEventStore({ endpoint: "http://ngen.example", token, workId }), /HTTPS origin/);
  assert.throws(() => createCloudflareEventStore({ endpoint, token: "short", workId }), /high-entropy token/);
});
