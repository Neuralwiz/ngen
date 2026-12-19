import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInternalFetch, createWorkRuntime } from "../runtime/work-runtime.mjs";

const workId = "work-runtime-test";
const bridgeToken = "test-runtime-bridge-token-0123456789abcdef";
async function makeWorkspace() {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-runtime-test-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  return root;
}

function makeFactories(capture = {}) {
  const eventStore = {
    async initialize() {},
    async appendEvent(input) {
      capture.appended = input;
      return { ...input, sequence: 1, previousHash: "GENESIS", hash: "a".repeat(64), eventId: input.eventId ?? "test-event" };
    },
    async readEvents() { return capture.events ?? []; },
  };
  return {
    createCloudflareExecutionProvider: async ({ role }) => ({
      identity: {
        id: role === "verification" ? "cloudflare.verification-container" : "cloudflare.do-container",
        version: "1.0.0",
        runtimeDigest: role === "verification" ? "b".repeat(64) : "a".repeat(64),
      },
      capabilities: {},
      execute: async () => ({}),
      cancel: async () => ({}),
    }),
    createR2WorkspaceSnapshotStore: () => ({ put: async () => ({}), get: async () => ({}) }),
    createCloudflareEventStore: () => eventStore,
    createXaiDecisionAdapter: ({ apiKey, model }) => {
      capture.bridgeToken = apiKey;
      capture.model = model;
      return async ({ stateSummary }) => ({ type: "ASK_OWNER", reason: stateSummary.goal });
    },
    createExecutionGate: (options) => {
      capture.gateOptions = options;
      return { trustedGate: true };
    },
    createBootstrapLoop: ({ store, gate, worldObserver, agentCollective, maxAttempts, maxDecisions }) => {
      capture.loopOptions = { gate, worldObserver, agentCollective, maxAttempts, maxDecisions };
      return {
        async run(work, decide) {
          capture.work = work;
          capture.decision = await decide({ stateSummary: { goal: work.goal }, recentEvidence: [], allowedCapabilities: [] });
          await store.appendEvent({ workId: work.id, type: "work.waiting_owner", payload: { reason: "test" } });
          return { status: "WAITING_OWNER", verdict: "INCONCLUSIVE" };
        },
      };
    },
    createR2ArtifactStore: (options) => {
      capture.artifactOptions = options;
      return { putArtifact: async () => ({}), getArtifact: async () => Buffer.alloc(0) };
    },
    createEventArtifactStore: ({ eventStore: journal }) => ({
      initialize: () => journal.initialize(),
      appendEvent: (...args) => journal.appendEvent(...args),
      readEvents: (...args) => journal.readEvents(...args),
      putArtifact: async () => ({}),
      getArtifact: async () => Buffer.alloc(0),
    }),
    randomUUID: () => "123e4567-e89b-42d3-a456-426614174000",
  };
}

test("internal fetch maps adapters only to fixed Worker-intercepted hosts", async () => {
  let captured;
  const routed = createInternalFetch("xai.internal", {
    fetchImpl: async (url, init) => {
      captured = { url: String(url), init };
      return Response.json({ ok: true });
    },
  });
  await routed("https://api.x.ai/v1/chat/completions?stream=false", { method: "POST" });
  assert.equal(captured.url, "http://xai.internal/v1/chat/completions?stream=false");
  assert.equal(captured.init.method, "POST");
  assert.throws(() => createInternalFetch("evil.example"), /fixed gateway hosts/);
});

test("Work runtime composes the kernel, independent providers, R2 artifacts, journal and xAI adapter", async (t) => {
  const workspaceRoot = await makeWorkspace();
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const capture = { events: [] };
  const runtime = createWorkRuntime({
    endpoint: "https://ngen.cryptchat.chat",
    bridgeToken,
    workId,
    workspaceRoot,
    allowedPaths: ["src"],
    observePaths: ["src"],
    commands: {
      "fixture.verify": { executable: process.execPath, args: ["verify.mjs"], timeoutMs: 10_000, maxOutputBytes: 16_384 },
    },
    executionCommandIds: [],
    verificationCommandIds: ["fixture.verify"],
    limits: { maxOperations: 8, maxDurationMs: 30_000 },
    factories: makeFactories(capture),
  });

  const result = await runtime.run({
    id: workId,
    goal: "Inspect the fixture and explain what is needed.",
    allowedPaths: ["src"],
    observePaths: ["src"],
    budget: { maxOperations: 4, maxDurationMs: 10_000 },
  });
  assert.equal(result.result.status, "WAITING_OWNER");
  assert.equal(capture.bridgeToken, bridgeToken);
  assert.equal(capture.work.executionCommandIds.length, 0);
  assert.deepEqual(capture.work.verificationCommandIds, ["fixture.verify"]);
  assert.deepEqual(capture.work.budget, { maxOperations: 4, maxDurationMs: 10_000 });
  assert.equal(capture.gateOptions.workspaceRoot, workspaceRoot);
  assert.equal(capture.gateOptions.executionProvider.identity.id, "cloudflare.do-container");
  assert.equal(capture.gateOptions.verificationProvider.identity.id, "cloudflare.verification-container");
  assert.equal(typeof capture.loopOptions.worldObserver.contextSnapshot, "function");
  assert.equal(typeof capture.loopOptions.agentCollective.contextSnapshot, "function");
  assert.equal(capture.artifactOptions.workId, workId);
  assert.equal(capture.artifactOptions.attemptId, "123e4567-e89b-42d3-a456-426614174000");
  assert.equal(result.providerIdentities.verification.id, "cloudflare.verification-container");
  await assert.rejects(() => runtime.recordObservation({
    kind: "browser.dom", source: "browser-session", subject: "late-page",
    confidence: 1, trust: "untrusted", payload: { title: "late" },
  }), /work_runtime_not_active/);
  await assert.rejects(() => runtime.registerAgent({
    agentId: "late-scout", role: "scout", capabilities: ["web.read"],
  }), /work_runtime_not_active/);
  await assert.rejects(() => runtime.run({
    id: workId, goal: "rerun", allowedPaths: ["src"], observePaths: ["src"],
  }), /already_started/);
});

test("Work runtime rejects path, command, budget and request-shape escalation before running", async (t) => {
  const workspaceRoot = await makeWorkspace();
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const capture = { events: [] };
  const runtime = createWorkRuntime({
    endpoint: "https://ngen.cryptchat.chat",
    bridgeToken,
    workId,
    workspaceRoot,
    allowedPaths: ["src"],
    observePaths: ["src"],
    commands: {
      "fixture.verify": { executable: process.execPath, args: ["verify.mjs"], timeoutMs: 10_000, maxOutputBytes: 16_384 },
    },
    executionCommandIds: [],
    verificationCommandIds: ["fixture.verify"],
    limits: { maxOperations: 8, maxDurationMs: 30_000 },
    factories: makeFactories(capture),
  });
  await assert.rejects(() => runtime.run({
    id: workId, goal: "escape", allowedPaths: ["../secrets"], observePaths: ["../secrets"],
  }), /escapes|exceed/);
  await assert.rejects(() => runtime.run({
    id: workId, goal: "outside", allowedPaths: ["src"], observePaths: ["src"],
    executionCommandIds: ["shell.exec"],
  }), /unsupported fields/);
  await runtime.run({
    id: workId, goal: "budget clamp", allowedPaths: ["src"], observePaths: ["src"],
    budget: { maxOperations: 99, maxDurationMs: 900_000 },
  });
  assert.deepEqual(capture.work.budget, { maxOperations: 8, maxDurationMs: 30_000 });
});

test("Work runtime requires a fixed internal fetch implementation and an independent verifier command", async (t) => {
  const workspaceRoot = await makeWorkspace();
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const base = {
    endpoint: "https://ngen.cryptchat.chat",
    bridgeToken,
    workId,
    workspaceRoot,
    allowedPaths: ["src"],
    observePaths: ["src"],
    commands: {
      "fixture.verify": { executable: process.execPath, args: [], timeoutMs: 1000, maxOutputBytes: 1024 },
    },
    executionCommandIds: [],
    verificationCommandIds: ["fixture.verify"],
    fetchImpl: async () => Response.json({ ok: true }),
  };
  assert.throws(() => createWorkRuntime({ ...base, fetchImpl: null }), /fetch implementation/);
  assert.throws(() => createWorkRuntime({ ...base, verificationCommandIds: [] }), /separate verification command allowlist/);
});

test("Work runtime keeps read-only observation grants separate from writable paths", async (t) => {
  const workspaceRoot = await makeWorkspace();
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  await mkdir(path.join(workspaceRoot, "tests"), { recursive: true });
  const capture = { events: [] };
  const runtime = createWorkRuntime({
    endpoint: "https://ngen.cryptchat.chat",
    bridgeToken,
    workId,
    workspaceRoot,
    allowedPaths: ["src"],
    readOnlyPaths: ["tests"],
    observePaths: ["src", "tests"],
    commands: {
      "fixture.verify": { executable: process.execPath, args: ["verify.mjs"], timeoutMs: 10_000, maxOutputBytes: 16_384 },
    },
    executionCommandIds: [],
    verificationCommandIds: ["fixture.verify"],
    limits: { maxOperations: 8, maxDurationMs: 30_000 },
    factories: makeFactories(capture),
  });
  await runtime.run({
    id: workId,
    goal: "Inspect the source and read-only regression suite.",
    allowedPaths: ["src"],
    readOnlyPaths: ["tests"],
    observePaths: ["src", "tests"],
  });
  assert.deepEqual(capture.work.allowedPaths, ["src"]);
  assert.deepEqual(capture.work.readOnlyPaths, ["tests"]);
  assert.deepEqual(capture.work.observePaths, ["src", "tests"]);
  assert.deepEqual(capture.gateOptions.readOnlyPaths, ["tests"]);
});

test("runtime status reports adapter contracts without claiming live provider acceptance", async (t) => {
  const workspaceRoot = await makeWorkspace();
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const runtime = createWorkRuntime({
    endpoint: "https://ngen.cryptchat.chat",
    bridgeToken,
    workId,
    workspaceRoot,
    allowedPaths: ["src"],
    observePaths: ["src"],
    commands: {
      "fixture.verify": { executable: process.execPath, args: [], timeoutMs: 1000, maxOutputBytes: 1024 },
    },
    executionCommandIds: [],
    verificationCommandIds: ["fixture.verify"],
    factories: makeFactories({ events: [] }),
  });

  const status = await runtime.status();
  assert.equal(status.artifactStore, "r2-readback-contract");
  assert.equal(status.liveProviderAcceptance, "not-established-by-runtime-status");
  assert.equal(status.workKernelConnected, true);
});
