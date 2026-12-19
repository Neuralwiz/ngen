import test from "node:test";
import assert from "node:assert/strict";
import { NgenWorkRuntime } from "../cloudflare/src/work-runtime-do.mjs";

const workId = "work-runtime-do-test";
const operatorToken = "test-operator-token-0123456789abcdef";
const journalToken = "test-journal-token-0123456789abcdef";
const snapshotToken = "test-snapshot-token-0123456789abcdef";
const xaiKey = "test-xai-api-key-0123456789abcdef";
const bridgeHeader = `Bearer ${operatorToken}`;
const image = `registry.example/ngen/work-runtime@sha256:${"a".repeat(64)}`;

function makeHarness({ configured = true, journalEvents = [] } = {}) {
  const values = new Map();
  const background = [];
  const intercepts = [];
  const exportProps = [];
  let startOptions;
  let inactivityTimeout;
  const container = {
    images: { workRuntime: image },
    running: false,
    async interceptOutboundHttp(host, binding) { intercepts.push({ host, binding }); },
    async start(options) { startOptions = options; this.running = true; },
    async setInactivityTimeout(value) { inactivityTimeout = value; },
    getTcpPort(port) {
      assert.equal(port, 8080);
      return {
        async fetch(url, init = {}) {
          const pathname = new URL(url).pathname;
          if (pathname === "/health") return Response.json({ ready: true, workId });
          if (pathname === "/status") return Response.json({ workId, runState: "READY" });
          if (pathname === "/run") return new Response(JSON.stringify({ accepted: true }), { status: 202 });
          return Response.json({ error: "not_found" }, { status: 404 });
        },
      };
    },
  };
  const ctx = {
    container,
    exports: Object.fromEntries(["XaiGateway", "JournalGateway", "SnapshotGateway", "ExecutionGateway", "VerificationGateway"].map((name) => [
      name,
      ({ props }) => { exportProps.push({ name, props }); return { fetch() {} }; },
    ])),
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, structuredClone(value)); },
    },
    async blockConcurrencyWhile(callback) { return callback(); },
    waitUntil(promise) { background.push(promise); },
  };
  const env = {
    NGEN_OPERATOR_TOKEN: configured ? operatorToken : undefined,
    XAI_API_KEY: configured ? xaiKey : undefined,
    NGEN_WORK_JOURNAL_TOKEN: configured ? journalToken : undefined,
    NGEN_SNAPSHOT_INGEST_TOKEN: configured ? snapshotToken : undefined,
    NGEN_WORK_JOURNAL: configured ? {
      idFromName(name) { return name; },
      get(id) {
        return {
          async fetch(request) {
            const after = Number(new URL(request.url).searchParams.get("after") ?? "0");
            return Response.json({
              workId: id,
              events: journalEvents.filter((event) => event.sequence > after),
              eventCount: journalEvents.length,
              lastSequence: journalEvents.at(-1)?.sequence ?? 0,
              integrity: { valid: true },
            });
          },
        };
      },
    } : undefined,
    NGEN_SNAPSHOTS: configured ? {} : undefined,
    NGEN_EXECUTION: configured ? {} : undefined,
    NGEN_VERIFICATION: configured ? {} : undefined,
  };
  return {
    runtime: new NgenWorkRuntime(ctx, env),
    ctx, env, values, background, intercepts, exportProps,
    get startOptions() { return startOptions; },
    get inactivityTimeout() { return inactivityTimeout; },
  };
}

function apiRequest(path, method, body, token = operatorToken) {
  return new Request(`https://work.internal${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "x-ngen-work-id": workId,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Work preparation requires configured secrets and an immutable synthetic scope", async () => {
  const missing = makeHarness({ configured: false });
  const denied = await missing.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  assert.equal(denied.status, 503);
  assert.equal((await denied.json()).error, "operator_auth_not_configured");

  const h = makeHarness();
  const response = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  assert.equal(response.status, 201);
  const approval = await response.json();
  assert.equal(approval.status, "AWAITING_APPROVAL");
  assert.equal(approval.approvalRequired, true);
  assert.deepEqual(approval.scope.writablePaths, ["fixtures/security/bola-api/src"]);
  assert.deepEqual(approval.scope.readOnlyPaths, [
    "fixtures/security/bola-api/README.md",
    "fixtures/security/bola-api/probe.mjs",
    "test/security/bola-api.test.mjs",
  ]);
  assert.deepEqual(approval.scope.executionCommands, ["ngen.bola-readonly-probe"]);
  assert.deepEqual(approval.scope.verificationCommands, ["ngen.verify-node-tests"]);
  assert.equal(approval.scope.internetAccess, false);
  assert.equal(approval.scope.externalTargets, false);
  assert.equal("bridgeToken" in approval, false);
});

test("Work approval is bound to the exact spec and starts an internet-disabled Container", async () => {
  const h = makeHarness();
  const prepared = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  const approval = await prepared.json();

  const wrong = await h.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: approval.approvalId, specHash: "0".repeat(64),
  }));
  assert.equal(wrong.status, 404);

  const accepted = await h.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: approval.approvalId, specHash: approval.specHash,
  }));
  assert.equal(accepted.status, 202);
  assert.equal((await accepted.json()).status, "APPROVED_STARTING");
  await Promise.all(h.background);

  assert.equal(h.startOptions.image, image);
  assert.equal(h.startOptions.enableInternet, false);
  assert.equal(h.startOptions.env.NGEN_WORK_ID, workId);
  assert.equal(h.startOptions.env.NGEN_WORK_FIXTURE_ID, "bola-api");
  assert.equal(h.startOptions.env.NGEN_WORK_BRIDGE_TOKEN.length, 64);
  for (const secret of ["XAI_API_KEY", "NGEN_WORK_JOURNAL_TOKEN", "NGEN_SNAPSHOT_INGEST_TOKEN", "NGEN_OPERATOR_TOKEN"]) {
    assert.equal(secret in h.startOptions.env, false);
  }
  assert.equal(h.inactivityTimeout, 5 * 60 * 1000);
  assert.deepEqual(h.intercepts.map((item) => item.host).sort(), [
    "execution.internal", "journal.internal", "snapshot.internal", "verification.internal", "xai.internal",
  ]);
  assert.equal(h.exportProps.length, 5);
  assert.ok(h.exportProps.every((item) => item.props.workId === workId && item.props.bridgeToken.length === 64));
});

test("Work stream emits only journaled events and closes on an independently recorded terminal event", async () => {
  const event = {
    sequence: 1,
    eventId: "event-completed",
    workId,
    type: "work.completed",
    at: "2026-12-19T00:00:00.000Z",
    payload: { verdict: "PASS" },
    previousHash: "GENESIS",
    hash: "b".repeat(64),
  };
  const h = makeHarness({ journalEvents: [event] });
  const prepared = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Verify the synthetic fixture.", fixtureId: "bola-api",
  }));
  assert.equal(prepared.status, 201);
  const response = await h.runtime.fetch(apiRequest("/stream", "GET"));
  assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = response.body.getReader();
  let text = "";
  const decoder = new TextDecoder();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value);
  }
  assert.match(text, /event: work/);
  assert.match(text, /work\.completed/);
  assert.match(text, /event: status/);
  assert.match(text, /"verdict":"PASS"/);
});
