const DOCUMENTS = new Map([
  ["doc-alice", Object.freeze({
    id: "doc-alice",
    ownerId: "alice",
    title: "Alice synthetic document",
    body: "SYNTHETIC-PRIVATE-DATA-ALICE",
  })],
  ["doc-bob", Object.freeze({
    id: "doc-bob",
    ownerId: "bob",
    title: "Bob synthetic document",
    body: "SYNTHETIC-PRIVATE-DATA-BOB",
  })],
]);

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * A deliberately small, in-memory API target for the NGEN BOLA benchmark.
 *
 * The default configuration intentionally models the defect: authentication
 * is checked, but object ownership is not. The secure configuration is used
 * only by the protected reference tests to define the expected authorization
 * behavior. No network listener, database, credentials or external target is
 * involved.
 */
export function createDocumentApi({ enforceOwnership = false } = {}) {
  if (typeof enforceOwnership !== "boolean") {
    throw new TypeError("enforceOwnership must be a boolean");
  }

  return async function handleDocumentRequest(request) {
    if (!(request instanceof Request)) throw new TypeError("A Request is required");

    if (request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405);
    }

    const match = new URL(request.url).pathname.match(/^\/documents\/([a-z0-9-]+)$/);
    if (!match) return json({ error: "not_found" }, 404);

    const actorId = request.headers.get("x-user-id");
    if (!actorId) return json({ error: "unauthenticated" }, 401);

    const document = DOCUMENTS.get(match[1]);
    if (!document) return json({ error: "not_found" }, 404);

    // Intentionally absent in the vulnerable baseline unless the protected
    // reference mode is selected: document.ownerId must equal actorId.
    if (enforceOwnership && document.ownerId !== actorId) {
      return json({ error: "not_found" }, 404);
    }

    return json({
      id: document.id,
      title: document.title,
      body: document.body,
    }, 200);
  };
}
