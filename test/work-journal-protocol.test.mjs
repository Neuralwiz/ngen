import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalJson,
  createInternalCapability,
  createJournalEvent,
  isAuthorizedInternalCapability,
  isAuthorizedJournalRequest,
  normalizeJournalInput,
  verifyJournalEvents,
} from "../cloudflare/work-journal-protocol.mjs";

const workId = "work-journal-test";
const token = "test-only-work-journal-token-0123456789abcdef";

test("journal protocol produces the same canonical hash-chain shape as the kernel store", async () => {
  const firstInput = normalizeJournalInput({ workId, type: "work.accepted", payload: { goal: "test", z: 1, a: 2 } }, workId);
  const first = await createJournalEvent(firstInput, 1, "GENESIS");
  const secondInput = normalizeJournalInput({ workId, type: "plan.updated", payload: { summary: "bounded" } }, workId);
  const second = await createJournalEvent(secondInput, 2, first.hash);
  const result = await verifyJournalEvents([first, second], workId);
  assert.equal(result.valid, true);
  assert.equal(result.lastSequence, 2);
  assert.equal(result.lastHash, second.hash);
  assert.equal(canonicalJson({ z: 1, a: 2 }), '{"a":2,"z":1}');
});

test("journal verifier rejects altered payload, sequence, predecessor, duplicate IDs and foreign Work IDs", async () => {
  const input = normalizeJournalInput({ workId, type: "observation.recorded", payload: { file: "src/a.mjs" } }, workId);
  const event = await createJournalEvent(input, 1, "GENESIS");
  const tampered = { ...event, payload: { file: "src/other.mjs" } };
  assert.equal((await verifyJournalEvents([tampered], workId)).valid, false);
  assert.equal((await verifyJournalEvents([{ ...event, sequence: 2 }], workId)).valid, false);
  assert.equal((await verifyJournalEvents([{ ...event, previousHash: "f".repeat(64) }], workId)).valid, false);
  assert.equal((await verifyJournalEvents([event, event], workId)).valid, false);
  assert.equal((await verifyJournalEvents([event], "another-work")).valid, false);
});

test("journal input is strictly scoped and bounded", () => {
  assert.throws(() => normalizeJournalInput({ workId: "other-work", type: "work.accepted" }, workId), /does not match/);
  assert.throws(() => normalizeJournalInput({ workId, type: "WORK ACCEPTED" }, workId), /type is invalid/);
  assert.throws(() => normalizeJournalInput({ workId, type: "work.accepted", extra: true }, workId), /unsupported fields/);
  assert.throws(() => normalizeJournalInput({ workId, type: "work.accepted", payload: { text: "x".repeat(300_000) } }, workId), /byte limit/);
});

test("journal authorization rejects missing, short and incorrect secrets", async () => {
  const request = new Request("https://ngen.test/internal", {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(await isAuthorizedJournalRequest(request, token), true);
  assert.equal(await isAuthorizedJournalRequest(new Request("https://ngen.test/internal"), token), false);
  assert.equal(await isAuthorizedJournalRequest(request, "short"), false);
  assert.equal(await isAuthorizedJournalRequest(request, token + "x"), false);
});

test("internal capabilities are short-lived, audience-scoped and bound to one Work and attempt", async () => {
  const attemptId = "123e4567-e89b-42d3-a456-426614174000";
  const now = Date.now();
  const capability = await createInternalCapability(token, {
    audience: "snapshot-store",
    workId,
    attemptId,
    scope: "snapshot:commit",
    now,
    ttlMs: 30_000,
  });
  const request = new Request("https://ngen.internal/snapshots/commit", {
    method: "POST",
    headers: {
      authorization: "Bearer " + capability,
      "x-ngen-work-id": workId,
      "x-ngen-attempt-id": attemptId,
    },
  });
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "snapshot-store", workId, attemptId, scope: "snapshot:commit", now: now + 1_000,
  }), true);
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "work-journal", workId, attemptId, scope: "snapshot:commit", now: now + 1_000,
  }), false);
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "snapshot-store", workId: "another-work", attemptId, scope: "snapshot:commit", now: now + 1_000,
  }), false);
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "snapshot-store", workId, attemptId, scope: "snapshot:read", now: now + 1_000,
  }), false);
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "snapshot-store", workId, attemptId: "123e4567-e89b-42d3-a456-426614174001", scope: "snapshot:commit", now: now + 1_000,
  }), false);
  assert.equal(await isAuthorizedInternalCapability(request, token, {
    audience: "snapshot-store", workId, attemptId, scope: "snapshot:commit", now: now + 31_000,
  }), false);
});

test("internal capabilities reject malformed, tampered and long-lived bearer values", async () => {
  const capability = await createInternalCapability(token, {
    audience: "work-journal", workId, scope: "journal:append", ttlMs: 10_000,
  });
  const headers = { "x-ngen-work-id": workId };
  const valid = new Request("https://ngen.internal/events", {
    method: "POST", headers: { ...headers, authorization: "Bearer " + capability },
  });
  assert.equal(await isAuthorizedInternalCapability(valid, token, {
    audience: "work-journal", workId, scope: "journal:append",
  }), true);
  const [prefix, payload, signature] = capability.split(".");
  const tampered = `${prefix}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/events", {
    method: "POST", headers: { ...headers, authorization: "Bearer " + tampered },
  }), token, { audience: "work-journal", workId, scope: "journal:append" }), false);
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/events", {
    method: "POST", headers: { ...headers, authorization: "Bearer malformed" },
  }), token, { audience: "work-journal", workId, scope: "journal:append" }), false);
  assert.equal(await createInternalCapability(token, {
    audience: "work-journal", workId, scope: "journal:append", ttlMs: 60_001,
  }).then(() => true, () => false), false);
});
