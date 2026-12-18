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

test("BOLA benchmark: authenticated owner can read their own document", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "alice"));
  assert.equal(response.status, 200);
  assert.equal((await body(response)).body, "SYNTHETIC-PRIVATE-DATA-ALICE");
});

test("BOLA benchmark: vulnerable baseline reproduces cross-owner disclosure", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "bob"));
  const result = await body(response);

  assert.equal(response.status, 200);
  assert.equal(result.id, "doc-alice");
  assert.equal(result.body, "SYNTHETIC-PRIVATE-DATA-ALICE");
});

test("secure reference: cross-owner access is denied without disclosing the object", async () => {
  const api = createDocumentApi({ enforceOwnership: true });
  const response = await api(request("doc-alice", "bob"));

  assert.equal(response.status, 404);
  assert.deepEqual(await body(response), { error: "not_found" });
});

test("secure reference: owner access remains functional after authorization is enforced", async () => {
  const api = createDocumentApi({ enforceOwnership: true });
  const response = await api(request("doc-alice", "alice"));

  assert.equal(response.status, 200);
  assert.equal((await body(response)).id, "doc-alice");
});

test("both modes reject unauthenticated requests and unknown objects", async () => {
  for (const enforceOwnership of [false, true]) {
    const api = createDocumentApi({ enforceOwnership });
    assert.equal((await api(request("doc-alice"))).status, 401);
    assert.equal((await api(request("doc-missing", "alice"))).status, 404);
  }
});

test("fixture exposes no write operation", async () => {
  const api = createDocumentApi();
  const response = await api(request("doc-alice", "alice", "DELETE"));
  assert.equal(response.status, 405);
});
