import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloudflare/src/index.mjs";

const env = { CF_VERSION_METADATA: { id: "test-version-123" } };

test("edge health endpoint reports online without enabling execution", async () => {
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/health"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "ngen");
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
  assert.match(html, /What are we/);
  assert.match(html, /Live activity/);
  assert.match(html, /PROOF STATUS/);
  assert.doesNotMatch(html, /Disabled — not yet isolated/);
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"), true);
});

test("mutating methods and unknown routes are rejected", async () => {
  const post = await worker.fetch(new Request("https://ngen.cryptchat.chat/health", { method: "POST" }), env);
  assert.equal(post.status, 405);
  const missing = await worker.fetch(new Request("https://ngen.cryptchat.chat/private"), env);
  assert.equal(missing.status, 404);
});


test("edge gateway forwards execution and verification cancellation to the exact fenced Durable Object", async () => {
  const token = "test-only-high-entropy-token-0123456789abcdef";
  const forwarded = [];
  const makeBinding = (role) => ({
    idFromName(name) { return name; },
    get(id) {
      return {
        async fetch(request) {
          forwarded.push({ role, id, path: new URL(request.url).pathname, body: await request.json() });
          return new Response(JSON.stringify({
            status: "cancelled",
            workId: "work-edge-1",
            attemptId: "123e4567-e89b-42d3-a456-426614174000",
            executionAttempt: 2,
            containerDestroyed: true,
          }), { status: 200, headers: { "content-type": "application/json" } });
        },
      };
    },
  });
  const routedEnv = {
    ...env,
    NGEN_SNAPSHOT_INGEST_TOKEN: token,
    NGEN_EXECUTION: makeBinding("execution"),
    NGEN_VERIFICATION: makeBinding("verification"),
  };
  const payload = {
    protocolVersion: "ngen.execution.cancel.v1",
    workId: "work-edge-1",
    attemptId: "123e4567-e89b-42d3-a456-426614174000",
    executionAttempt: 2,
    reason: "independent proof stop",
  };
  for (const [path, role] of [
    ["/internal/v1/executions/cancel", "execution"],
    ["/internal/v1/verifications/cancel", "verification"],
  ]) {
    const response = await worker.fetch(new Request(`https://ngen.cryptchat.chat${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
    }), routedEnv);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "cancelled");
    assert.equal(forwarded.at(-1).role, role);
    assert.equal(forwarded.at(-1).id, `${payload.workId}:${payload.attemptId}`);
    assert.equal(forwarded.at(-1).path, "/cancel");
    assert.equal(forwarded.at(-1).body.executionAttempt, payload.executionAttempt);
  }
});

test("edge gateway rejects unauthenticated cancellation before looking up a Durable Object", async () => {
  let lookups = 0;
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/internal/v1/executions/cancel", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocolVersion: "ngen.execution.cancel.v1",
      workId: "work-1",
      attemptId: "123e4567-e89b-42d3-a456-426614174000",
      executionAttempt: 1,
      reason: "stop",
    }),
  }), {
    ...env,
    NGEN_SNAPSHOT_INGEST_TOKEN: "test-only-high-entropy-token-0123456789abcdef",
    NGEN_EXECUTION: { idFromName() { lookups += 1; }, get() { lookups += 1; } },
  });
  assert.equal(response.status, 401);
  assert.equal(lookups, 0);
});

test("chat assets are served locally with the expected content types", async () => {
  const css = await worker.fetch(new Request("https://ngen.cryptchat.chat/assets/app.css"), env);
  assert.equal(css.status, 200);
  assert.ok(css.headers.get("content-type")?.includes("text/css"));
  const cssText = await css.text();
  assert.match(cssText, /--bg:/);
  assert.doesNotMatch(cssText, /fonts.googleapis.com/);
  const js = await worker.fetch(new Request("https://ngen.cryptchat.chat/assets/app.js"), env);
  assert.equal(js.status, 200);
  assert.ok(js.headers.get("content-type")?.includes("javascript"));
  assert.ok((await js.text()).includes("/api/chat"));
});
