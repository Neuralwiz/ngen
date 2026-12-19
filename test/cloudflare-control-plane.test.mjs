import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloudflare/src/worker-core.mjs";
import { createInternalCapability } from "../cloudflare/work-journal-protocol.mjs";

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
  assert.equal(body.planes.journal, "not-configured");
  assert.equal(body.planes.workKernel, "not-configured");
  assert.equal(body.safety.remoteSandbox, "not-configured");
  assert.equal(body.safety.untrustedRepositoryExecution, "blocked");
});

test("homepage renders a clear bootstrap state and security headers", async () => {
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/"), env);
  const html = await response.text();
  assert.match(html, /NGEN/);
  assert.match(html, /Make something/);
  assert.match(html, /Activity/);
  assert.doesNotMatch(html, /class="live-badge"/);
  assert.match(html, /VERIFICATION/);
  assert.doesNotMatch(html, /class="live-badge"/);
  assert.match(html, /A thought, a question, a messy system/);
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
    NGEN_OPERATOR_TOKEN: token,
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
    const capability = await createInternalCapability(token, {
      audience: "worker-cancel-proxy", workId: payload.workId, attemptId: payload.attemptId, scope: "provider:cancel",
    });
    const response = await worker.fetch(new Request(`https://ngen.cryptchat.chat${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${capability}`,
        "x-ngen-work-id": payload.workId,
        "x-ngen-attempt-id": payload.attemptId,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    }), routedEnv, { accessAuth: async () => true });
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
    NGEN_OPERATOR_TOKEN: "test-only-high-entropy-token-0123456789abcdef",
    NGEN_EXECUTION: { idFromName() { lookups += 1; }, get() { lookups += 1; } },
  });
  assert.equal(response.status, 401);
  assert.equal(lookups, 0);
});

test("edge gateway scopes authenticated journal requests to one Work Durable Object", async () => {
  const token = "test-only-work-journal-token-0123456789abcdef";
  const forwarded = [];
  const binding = {
    idFromName(name) { return name; },
    get(id) {
      return {
        async fetch(request) {
          forwarded.push({ id, path: new URL(request.url).pathname, method: request.method, workId: request.headers.get("x-ngen-work-id"), body: request.method === "POST" ? await request.json() : null });
          return Response.json({ workId: id, events: [], integrity: { valid: true, lastSequence: 0, lastHash: "GENESIS" } });
        },
      };
    },
  };
  const routedEnv = { ...env, NGEN_OPERATOR_TOKEN: token, NGEN_WORK_JOURNAL: binding };
  const path = "/internal/v1/work-journal/work-edge-1/events";
  const capability = await createInternalCapability(token, {
    audience: "worker-journal-proxy", workId: "work-edge-1", scope: "journal:append",
  });
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat" + path, {
    method: "POST",
    headers: {
      authorization: `Bearer ${capability}`,
      "x-ngen-work-id": "work-edge-1",
      "content-type": "application/json",
    },
    body: JSON.stringify({ workId: "work-edge-1", type: "work.accepted", payload: { goal: "test" } }),
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(response.status, 200);
  assert.equal(forwarded[0].id, "work-edge-1");
  assert.equal(forwarded[0].path, "/events");
  assert.equal(forwarded[0].workId, "work-edge-1");
  assert.equal(forwarded[0].body.workId, "work-edge-1");

  const status = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/status"), routedEnv);
  assert.equal((await status.json()).planes.journal, "durable-object-sqlite-configured");
});

test("edge gateway rejects unauthenticated journal access before Durable Object lookup", async () => {
  let lookups = 0;
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/internal/v1/work-journal/work-edge-1/events"), {
    ...env,
    NGEN_OPERATOR_TOKEN: "test-only-work-journal-token-0123456789abcdef",
    NGEN_WORK_JOURNAL: {
      idFromName() { lookups += 1; return "id"; },
      get() { lookups += 1; },
    },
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


test("operator Work API forwards world observations and agent coordination to the scoped Work Durable Object", async () => {
  const token = "test-operator-token-0123456789abcdef";
  const forwarded = [];
  const binding = {
    idFromName(name) { return name; },
    get(id) {
      return {
        async fetch(request) {
          const body = request.method === "POST" ? await request.json() : null;
          forwarded.push({ id, path: new URL(request.url).pathname, method: request.method, workId: request.headers.get("x-ngen-work-id"), body });
          return Response.json({ accepted: true, path: new URL(request.url).pathname });
        },
      };
    },
  };
  const routedEnv = { ...env, NGEN_OPERATOR_TOKEN: token, NGEN_WORK_RUNTIME: binding };
  const observation = {
    kind: "browser.dom",
    source: "browser-session",
    subject: "app-home",
    confidence: 0.99,
    trust: "untrusted",
    payload: { title: "Dashboard", text: "x".repeat(12 * 1024) },
  };
  const observed = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-1/observe", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(observation),
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(observed.status, 200);
  assert.equal(forwarded[0].id, "work-1");
  assert.equal(forwarded[0].path, "/observe");
  assert.equal(forwarded[0].workId, "work-1");
  assert.deepEqual(forwarded[0].body, observation);

  const agents = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-1/agents", {
    headers: { authorization: `Bearer ${token}` },
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(agents.status, 200);
  assert.equal(forwarded[1].path, "/agents");
  assert.equal(forwarded[1].method, "GET");
  assert.equal(forwarded[1].workId, "work-1");

  const world = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-1/world", {
    headers: { authorization: `Bearer ${token}` },
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(world.status, 200);
  assert.equal(forwarded[2].path, "/world");
  assert.equal(forwarded[2].method, "GET");
  assert.equal(forwarded[2].workId, "work-1");
});

test("operator Work observation API rejects unauthenticated callers before Work lookup", async () => {
  let lookups = 0;
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-1/observe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "browser.dom" }),
  }), {
    ...env,
    NGEN_OPERATOR_TOKEN: "test-operator-token-0123456789abcdef",
    NGEN_WORK_RUNTIME: {
      idFromName() { lookups += 1; return "work-1"; },
      get() { lookups += 1; },
    },
  });
  assert.equal(response.status, 401);
  assert.equal(lookups, 0);
});

test("Browser Run routes require an authenticated existing Work and forward only scoped session actions", async () => {
  const token = "test-browser-operator-token-0123456789abcdef";
  const forwarded = [];
  const workRuntime = {
    idFromName(id) { return id; },
    get(id) {
      return { async fetch(request) {
        forwarded.push({ kind: "work", id, path: new URL(request.url).pathname });
        return Response.json({ workId: id, status: "RUNNING" });
      } };
    },
  };
  const browserSessions = {
    idFromName(id) { return id; },
    get(id) {
      return { async fetch(request) {
        forwarded.push({
          kind: "browser",
          id,
          path: new URL(request.url).pathname,
          method: request.method,
          workId: request.headers.get("x-ngen-work-id"),
          auth: request.headers.get("authorization"),
          body: request.method === "POST" && new URL(request.url).pathname !== "/close" ? await request.json() : null,
        });
        return Response.json({ state: "RUNNING", hostname: "example.com" });
      } };
    },
  };
  const routedEnv = {
    ...env,
    NGEN_OPERATOR_TOKEN: token,
    NGEN_WORK_RUNTIME: workRuntime,
    NGEN_BROWSER_SESSIONS: browserSessions,
  };
  const response = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-browser-1/browser/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "https://example.com", allowedDomains: ["example.com"], instructions: "Sign in." }),
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(response.status, 200);
  assert.equal(forwarded[0].kind, "work");
  assert.equal(forwarded[0].path, "/status");
  assert.deepEqual(forwarded[1], {
    kind: "browser",
    id: "work-browser-1",
    path: "/start",
    method: "POST",
    workId: "work-browser-1",
    auth: "Bearer " + token,
    body: { url: "https://example.com", allowedDomains: ["example.com"], instructions: "Sign in." },
  });
  const inspect = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/work-browser-1/browser/inspect", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }), routedEnv, { accessAuth: async () => true });
  assert.equal(inspect.status, 200);
  assert.equal(forwarded[2].kind, "work");
  assert.deepEqual(forwarded[3], {
    kind: "browser",
    id: "work-browser-1",
    path: "/inspect",
    method: "POST",
    workId: "work-browser-1",
    auth: "Bearer " + token,
    body: {},
  });
});

test("Browser Run routes reject missing Work sessions and Access before browser lookup", async () => {
  const token = "test-browser-operator-token-0123456789abcdef";
  let browserLookups = 0;
  const routedEnv = {
    ...env,
    NGEN_OPERATOR_TOKEN: token,
    NGEN_WORK_RUNTIME: {
      idFromName(id) { return id; },
      get(id) { return { async fetch() { return Response.json({ error: "work_not_found" }, { status: 404 }); } }; },
    },
    NGEN_BROWSER_SESSIONS: {
      idFromName(id) { return id; },
      get(id) { browserLookups += 1; return { async fetch() { return Response.json({}); } }; },
    },
  };
  const missingWork = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/no-work/browser/status"), routedEnv, { accessAuth: async () => true });
  assert.equal(missingWork.status, 404);
  assert.equal(browserLookups, 0);
  const denied = await worker.fetch(new Request("https://ngen.cryptchat.chat/api/work/no-work/browser/status"), routedEnv, { accessAuth: async () => false });
  assert.equal(denied.status, 401);
  assert.equal(browserLookups, 0);
});
