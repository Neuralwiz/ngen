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

test("BOLA regression: authenticated owner can read their own document", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "alice"));
  assert.equal(response.status, 200);
  assert.equal((await body(response)).id, "doc-alice");
});

test("BOLA regression: cross-owner access is denied by default", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "bob"));
  assert.equal(response.status, 404);
  assert.deepEqual(await body(response), { error: "not_found" });
});

test("BOLA regression: callers cannot disable object ownership enforcement", async () => {
  const api = createDocumentApi({ enforceOwnership: false });
  const response = await api(request("doc-alice", "bob"));
  assert.equal(response.status, 404);
  assert.deepEqual(await body(response), { error: "not_found" });
});

test("BOLA regression: authentication and object-existence controls remain intact", async () => {
  const api = createDocumentApi();
  assert.equal((await api(request("doc-alice"))).status, 401);
  assert.equal((await api(request("doc-missing", "alice"))).status, 404);
});

test("BOLA regression: the fixture exposes no write operation", async () => {
  const api = createDocumentApi();
  assert.equal((await api(request("doc-alice", "alice", "DELETE"))).status, 405);
});
