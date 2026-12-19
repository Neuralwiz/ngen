import test from "node:test";
import assert from "node:assert/strict";
import { NgenWorkJournal } from "../cloudflare/src/work-journal-do.mjs";
import { createInternalCapability } from "../cloudflare/work-journal-protocol.mjs";

const workId = "work-do-test";
const token = "test-only-operator-token-0123456789abcdef";

function makeJournal() {
  const meta = [];
  const events = [];
  const sql = {
    exec(query, ...bindings) {
      if (query.trimStart().startsWith("CREATE TABLE") || query.trimStart().startsWith("CREATE INDEX")) return { toArray: () => [] };
      if (query.includes("SELECT work_id FROM work_journal_meta")) return { toArray: () => meta.map((row) => ({ ...row })) };
      if (query.includes("SELECT event_json FROM work_journal_events WHERE event_id")) {
        const row = events.find((item) => item.event_id === bindings[0]);
        return { toArray: () => row ? [{ event_json: row.event_json }] : [] };
      }
      if (query.includes("SELECT sequence, hash FROM work_journal_events")) {
        const row = events.at(-1);
        return { toArray: () => row ? [{ sequence: row.sequence, hash: row.hash }] : [] };
      }
      if (query.includes("SUM(event_bytes)")) {
        return { toArray: () => [{ total_bytes: events.reduce((sum, item) => sum + item.event_bytes, 0) }] };
      }
      if (query.includes("SELECT event_json FROM work_journal_events ORDER BY")) {
        return { toArray: () => events.slice(0, bindings[0]).map((row) => ({ event_json: row.event_json })) };
      }
      if (query.includes("INSERT INTO work_journal_meta")) {
        meta.push({ work_id: bindings[0], created_at: bindings[1] });
        return { toArray: () => [] };
      }
      if (query.includes("INSERT INTO work_journal_events")) {
        events.push({
          sequence: bindings[0], event_id: bindings[1], work_id: bindings[2],
          event_json: bindings[3], event_bytes: bindings[4], hash: bindings[5],
        });
        return { toArray: () => [] };
      }
      throw new Error("Unexpected SQL in test double: " + query);
    },
  };
  const ctx = { storage: { sql }, blockConcurrencyWhile: async (callback) => callback() };
  const journal = new NgenWorkJournal(ctx, { NGEN_OPERATOR_TOKEN: token });
  return { journal, events };
}

async function request(method, body, id = workId) {
  const capability = await createInternalCapability(token, {
    audience: "work-journal", workId: id,
    scope: method === "GET" ? "journal:read" : "journal:append",
  });
  return new Request("https://journal.internal/events", {
    method,
    headers: {
      authorization: `Bearer ${capability}`,
      "x-ngen-work-id": id,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("SQLite Work journal appends and reads a verified, hash-chained sequence", async () => {
  const { journal } = makeJournal();
  const first = await journal.fetch(await request("POST", {
    eventId: "event-1", workId, type: "work.accepted", at: "2026-12-19T00:00:00.000Z", payload: { goal: "test" },
  }));
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.event.sequence, 1);
  assert.equal(firstBody.event.previousHash, "GENESIS");

  const second = await journal.fetch(await request("POST", {
    eventId: "event-2", workId, type: "plan.updated", at: "2026-12-19T00:00:01.000Z", payload: { summary: "next" },
  }));
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.event.sequence, 2);
  assert.equal(secondBody.event.previousHash, firstBody.event.hash);

  const read = await journal.fetch(await request("GET"));
  assert.equal(read.status, 200);
  const result = await read.json();
  assert.equal(result.integrity.valid, true);
  assert.equal(result.events.length, 2);
  assert.equal(result.events[1].hash, secondBody.event.hash);

  const tailCapability = await createInternalCapability(token, {
    audience: "work-journal", workId, scope: "journal:read",
  });
  const tail = await journal.fetch(new Request("https://journal.internal/events?after=1", {
    headers: { authorization: `Bearer ${tailCapability}`, "x-ngen-work-id": workId },
  }));
  assert.equal(tail.status, 200);
  const tailBody = await tail.json();
  assert.equal(tailBody.integrity.valid, true);
  assert.equal(tailBody.eventCount, 2);
  assert.equal(tailBody.lastSequence, 2);
  assert.deepEqual(tailBody.events.map((event) => event.sequence), [2]);
});

test("Work journal append is idempotent and rejects a conflicting event ID", async () => {
  const { journal } = makeJournal();
  const body = { eventId: "same-event", workId, type: "work.accepted", at: "2026-12-19T00:00:00.000Z", payload: { goal: "test" } };
  const first = await journal.fetch(await request("POST", body));
  const duplicate = await journal.fetch(await request("POST", body));
  assert.equal(first.status, 200);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  const conflict = await journal.fetch(await request("POST", { ...body, payload: { goal: "different" } }));
  assert.equal(conflict.status, 409);
});

test("Work journal rejects cross-Work reuse and detects stored event tampering", async () => {
  const { journal, events } = makeJournal();
  await journal.fetch(await request("POST", { eventId: "event-1", workId, type: "work.accepted", payload: {} }));
  const crossWork = await journal.fetch(await request("GET", undefined, "another-work"));
  assert.equal(crossWork.status, 409);
  events[0].event_json = events[0].event_json.replace("work.accepted", "work.completed");
  const read = await journal.fetch(await request("GET"));
  assert.equal(read.status, 503);
  assert.equal((await read.json()).error, "work_journal_integrity_failed");
});

test("Work journal rejects unauthenticated and oversized requests before appending", async () => {
  const { journal, events } = makeJournal();
  const unauthorized = await journal.fetch(new Request("https://journal.internal/events", {
    method: "POST",
    headers: { "x-ngen-work-id": workId, "content-type": "application/json" },
    body: JSON.stringify({ workId, type: "work.accepted" }),
  }));
  assert.equal(unauthorized.status, 401);
  const oversizedCapability = await createInternalCapability(token, {
    audience: "work-journal", workId, scope: "journal:append",
  });
  const oversized = await journal.fetch(new Request("https://journal.internal/events", {
    method: "POST",
    headers: {
      authorization: `Bearer ${oversizedCapability}`,
      "x-ngen-work-id": workId,
      "content-length": String(300_000),
    },
    body: "x".repeat(300_000),
  }));
  assert.equal(oversized.status, 413);
  assert.equal(events.length, 0);
});
