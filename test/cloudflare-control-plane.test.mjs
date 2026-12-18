import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloudflare/src/index.mjs";

const env = { CF_VERSION_METADATA: { id: "test-version-123" } };

test("edge health endpoint reports online without enabling execution", async () => {
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/health"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "ngen-control-plane");
  assert.equal(body.version, "test-version-123");
  assert.equal(body.executionEnabled, false);
});

test("status endpoint makes incomplete runtime planes explicit", async () => {
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/status"), env);
  const body = await response.json();
  assert.equal(body.planes.control, "edge-bootstrap-online");
  assert.equal(body.planes.execution, "not-configured");
  assert.equal(body.planes.verification, "local-prototype");
  assert.equal(body.safety.untrustedRepositoryExecution, "blocked");
});

test("homepage renders a clear bootstrap state and security headers", async () => {
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/"), env);
  const html = await response.text();
  assert.match(html, /NGEN/);
  assert.match(html, /Execution/);
  assert.match(html, /Disabled — not yet isolated/);
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"), true);
});

test("mutating methods and unknown routes are rejected", async () => {
  const post = await worker.fetch(new Request("https://ngen.cryptchat.chat/health", { method: "POST" }), env);
  assert.equal(post.status, 405);
  const missing = await worker.fetch(new Request("https://ngen.cryptchat.chat/private"), env);
  assert.equal(missing.status, 404);
});
