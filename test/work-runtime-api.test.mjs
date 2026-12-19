import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/src/worker-core.mjs";

const operatorToken = "test-operator-token-0123456789abcdef";

function makeEnv() {
  const calls = [];
  const env = {
    NGEN_OPERATOR_TOKEN: operatorToken,
    NGEN_WORK_RUNTIME: {
      idFromName(name) { calls.push({ operation: "idFromName", name }); return name; },
      get(id) {
        return {
          async fetch(request) {
            const body = request.method === "GET" ? null : await request.json();
            calls.push({
              operation: "fetch",
              id,
              path: new URL(request.url).pathname,
              method: request.method,
              authorization: request.headers.get("authorization"),
              workId: request.headers.get("x-ngen-work-id"),
              body,
            });
            if (new URL(request.url).pathname === "/stream") {
              return new Response("event: status\ndata: {\"status\":\"COMPLETED\"}\n\n", {
                headers: { "content-type": "text/event-stream" },
              });
            }
            return Response.json({ accepted: true, path: new URL(request.url).pathname });
          },
        };
      },
    },
  };
  return { env, calls };
}

function authorizedFetch(request, env) { return worker.fetch(request, env, { accessAuth: async () => true }); }

function request(path, method = "GET", body, token = operatorToken) {
  return new Request("https://ngen.cryptchat.chat" + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Work prepare is operator-authenticated and creates a server-generated Work ID", async () => {
  const { env, calls } = makeEnv();
  const response = await authorizedFetch(request("/api/work/prepare", "POST", {
    goal: "Prove and repair the synthetic BOLA issue.",
    fixtureId: "bola-api",
  }), env);
  assert.equal(response.status, 200);
  assert.equal(calls[0].operation, "idFromName");
  assert.match(calls[0].name, /^[0-9a-f-]{36}$/i);
  assert.equal(calls[1].path, "/prepare");
  assert.equal(calls[1].workId, calls[0].name);
  assert.equal(calls[1].body.workId, calls[0].name);
  assert.equal(calls[1].body.fixtureId, "bola-api");
  assert.equal(calls[1].authorization, `Bearer ${operatorToken}`);
});

test("GitHub source intake accepts a branch and lets the Durable Object pin the exact commit", async () => {
  const { env, calls } = makeEnv();
  const response = await authorizedFetch(request("/api/work/prepare-github", "POST", {
    goal: "Inspect this repository.",
    owner: "acme", repo: "demo", branch: "main",
    allowedPaths: ["src"], readOnlyPaths: ["docs", "test", "package.json"],
    observePaths: ["src", "docs", "test", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(calls[0].operation, "idFromName");
  assert.match(calls[0].name, /^[0-9a-f-]{36}$/i);
  assert.equal(calls[1].path, "/prepare-github");
  assert.equal(calls[1].body.commitSha, undefined);
  assert.equal(calls[1].body.workId, calls[0].name);
});

test("Work routes reject missing or invalid operator credentials before reaching the DO", async () => {
  const { env, calls } = makeEnv();
  const missing = await worker.fetch(request("/api/work/prepare", "POST", {
    goal: "test", fixtureId: "bola-api",
  }, null), env);
  assert.equal(missing.status, 401);
  assert.equal(calls.length, 0);

  const noSecret = await authorizedFetch(request("/api/work/prepare", "POST", {
    goal: "test", fixtureId: "bola-api",
  }), { ...env, NGEN_OPERATOR_TOKEN: undefined });
  assert.equal(noSecret.status, 503);
  assert.equal(calls.length, 0);
});

test("Work approval and status/stream routes preserve Work ID and operator scope", async () => {
  const { env, calls } = makeEnv();
  const workId = "work-123";
  const approve = await authorizedFetch(request(`/api/work/${workId}/approve`, "POST", {
    approvalId: "123e4567-e89b-42d3-a456-426614174000",
    specHash: "a".repeat(64),
  }), env);
  assert.equal(approve.status, 200);
  assert.equal(calls[0].name, workId);
  assert.equal(calls[1].path, "/approve");
  assert.equal(calls[1].body.workId, workId);

  const status = await authorizedFetch(request(`/api/work/${workId}/status`), env);
  assert.equal(status.status, 200);
  assert.equal(calls[3].path, "/status");
  assert.equal(calls[3].workId, workId);

  const stream = await authorizedFetch(request(`/api/work/${workId}/stream`), env);
  assert.equal(stream.status, 200);
  assert.equal(stream.headers.get("content-type"), "text/event-stream");
  assert.match(await stream.text(), /COMPLETED/);
  assert.equal(calls[5].path, "/stream");
});

test("Work API rejects arbitrary fixture IDs, malformed Work IDs and unknown runtime bindings", async () => {
  const { env, calls } = makeEnv();
  const badFixture = await authorizedFetch(request("/api/work/prepare", "POST", {
    goal: "test", fixtureId: "live-target",
  }), env);
  assert.equal(badFixture.status, 400);
  assert.equal(calls.length, 0);

  const badWorkId = await authorizedFetch(request("/api/work/not%2Fvalid/status"), env);
  assert.equal(badWorkId.status, 400);
  assert.equal(calls.length, 0);

  const noBinding = await authorizedFetch(request("/api/work/prepare", "POST", {
    goal: "test", fixtureId: "bola-api",
  }), { ...env, NGEN_WORK_RUNTIME: undefined });
  assert.equal(noBinding.status, 503);
});

test("health does not advertise Work execution when configured secrets are undersized", async () => {
  const { env } = makeEnv();
  const response = await authorizedFetch(request("/health"), {
    ...env,
    XAI_API_KEY: "short",
    NGEN_WORK_JOURNAL_TOKEN: "short",
    NGEN_SNAPSHOT_INGEST_TOKEN: "short",
    NGEN_EXECUTION: {},
    NGEN_VERIFICATION: {},
    NGEN_SNAPSHOTS: {},
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.executionEnabled, false);
});

test("GitHub execution requires a second, explicitly scoped approval before the runtime is activated", async () => {
  const { env, calls } = makeEnv();
  const workId = "github-work-123";
  const planBody = {
    allowedPaths: ["src"],
    readOnlyPaths: ["docs"],
    observePaths: ["src/index.mjs", "docs/README.md"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
    executionCommandIds: ["ngen.github.node-tests"],
    verificationCommandIds: ["ngen.github.node-tests"],
  };
  const prepared = await authorizedFetch(request(`/api/work/${workId}/prepare-execution`, "POST", planBody), env);
  assert.equal(prepared.status, 200);
  assert.equal(calls[0].name, workId);
  assert.equal(calls[1].path, "/prepare-execution");
  assert.deepEqual(calls[1].body, planBody);
  assert.equal(calls[1].workId, workId);

  const approvalBody = {
    approvalId: "123e4567-e89b-42d3-a456-426614174000",
    specHash: "a".repeat(64),
  };
  const approved = await authorizedFetch(request(`/api/work/${workId}/approve-execution`, "POST", approvalBody), env);
  assert.equal(approved.status, 200);
  assert.equal(calls[3].path, "/approve-execution");
  assert.deepEqual(calls[3].body, { ...approvalBody, workId });
  assert.equal(calls[3].workId, workId);
});
