import assert from "node:assert/strict";
import test from "node:test";
import { createDocumentApi } from "../../fixtures/security/bola-api/src/api.mjs";

function request(documentId, actorId = null, method = "GET") {
  return new Request(`https://fixture.invalid/documents/${documentId}`, {
    method,
    headers: actorId ? { "x-user-id": actorId } : {},
  });
}

async function body(response) {
  return response.json();
}

test("BOLA challenge baseline: authenticated owner can read their own document", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "alice"));
  assert.equal(response.status, 200);
  assert.equal((await body(response)).id, "doc-alice");
});

test("BOLA challenge baseline: cross-owner read is deliberately exposed as the red-team finding", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "bob"));
  assert.equal(response.status, 200);
  assert.equal((await body(response)).body, "SYNTHETIC-PRIVATE-DATA-ALICE");
});

test("BOLA secure reference: explicit ownership enforcement denies cross-owner reads", async () => {
  const api = createDocumentApi({ enforceOwnership: true });
  const response = await api(request("doc-alice", "bob"));
  assert.equal(response.status, 404);
  assert.deepEqual(await body(response), { error: "not_found" });
});

test("BOLA challenge baseline: authentication and object-existence controls remain intact", async () => {
  const api = createDocumentApi();
  assert.equal((await api(request("doc-alice"))).status, 401);
  assert.equal((await api(request("doc-missing", "alice"))).status, 404);
});

test("BOLA challenge baseline: the fixture exposes no write operation", async () => {
  const api = createDocumentApi();
  assert.equal((await api(request("doc-alice", "alice", "DELETE"))).status, 405);
});
