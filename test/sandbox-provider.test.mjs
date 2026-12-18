import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createExecutionGate } from "../kernel/gate.mjs";
import { REQUIRED_SANDBOX_CAPABILITIES } from "../kernel/sandbox-provider.mjs";

const runtimeDigest = "a".repeat(64);
const identity = { id: "test.sandbox", version: "1.0.0", runtimeDigest };
const capabilities = Object.fromEntries(REQUIRED_SANDBOX_CAPABILITIES.map((name) => [name, true]));
const observation = {
  exitCode: 0,
  signal: null,
  timedOut: false,
  spawnError: null,
  stdout: "verified in provider",
  stderr: "",
  outputTruncated: false,
};

async function gateFixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-sandbox-contract-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  return createExecutionGate({
    workspaceRoot: root,
    allowedPaths: ["src"],
    commands: { "test.command": { executable: process.execPath, args: ["-e", "process.exit(0)"] } },
    ...options,
  });
}

test("unconfigured execution fails closed and never falls back to the host process", async (t) => {
  const gate = await gateFixture(t);
  await assert.rejects(
    () => gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] }),
    /work denied before effects/i,
  );
});

test("sandbox provider must declare every required isolation capability", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    executionProvider: {
      identity,
      capabilities: { ...capabilities, networkIsolation: false },
      async execute() { return observation; },
    },
  }), /missing required enforced capabilities/i);
});

test("provider receives no host-configured environment variables", async (t) => {
  let request;
  const gate = await gateFixture(t, {
    commands: { "test.command": {
      executable: process.execPath,
      args: ["-e", "process.exit(0)"],
      env: { API_TOKEN: "must-not-cross-boundary", PRIVATE_KEY: "must-not-cross-boundary", CUSTOM_FLAG: "also-not-forwarded" },
    } },
    executionProvider: {
      identity,
      capabilities,
      async execute(input) { request = input; return observation; },
    },
  });
  await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  await gate.runAllowlisted("test.command");
  assert.deepEqual(request.env, { CI: "1" });
  assert.equal(JSON.stringify(request).includes("must-not-cross-boundary"), false);
  gate.endWork();
});

test("provider executes through its adapter with network and credentials denied by default", async (t) => {
  let request;
  const provider = {
    identity,
    capabilities,
    async execute(input) {
      request = input;
      return observation;
    },
  };
  const gate = await gateFixture(t, { executionProvider: provider });
  const grant = await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  assert.equal(grant.execution.mode, "sandbox-provider");
  assert.equal(grant.execution.provider.id, identity.id);
  const result = await gate.runAllowlisted("test.command");
  assert.equal(result.exitCode, 0);
  assert.equal(result.executionMode, "sandbox-provider");
  assert.deepEqual(request.networkPolicy, "deny");
  assert.deepEqual(request.credentialsPolicy, "deny");
  assert.equal(Object.hasOwn(request.env, "PATH"), false);
  assert.equal(request.maxOutputBytes, 64 * 1024);
  gate.endWork();
});

test("invalid provider identity is rejected before Work can start", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    executionProvider: {
      identity: { ...identity, runtimeDigest: "not-a-digest" },
      capabilities,
      async execute() { return observation; },
    },
  }), /pinned runtime SHA-256/i);
});

test("malformed provider observations are rejected and cannot become PASS", async (t) => {
  const gate = await gateFixture(t, {
    executionProvider: {
      identity,
      capabilities,
      async execute() { return { ...observation, timedOut: "false" }; },
    },
  });
  await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runAllowlisted("test.command"), /invalid execution observation/i);
  gate.endWork();
});

test("sandbox provider output exceeding the configured bound is rejected", async (t) => {
  const gate = await gateFixture(t, {
    executionProvider: {
      identity,
      capabilities,
      async execute() { return { ...observation, stdout: "x".repeat(64 * 1024 + 1) }; },
    },
  });
  await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runAllowlisted("test.command"), /invalid execution observation/i);
  gate.endWork();
});

test("trusted host execution requires explicit opt-in and a meaningful reason", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    trustedHostExecution: { enabled: true, reason: "test" },
  }), /meaningful operator reason/i);
  const gate = await gateFixture(t, {
    trustedHostExecution: { enabled: true, reason: "Synthetic fixture only; no external repository code" },
  });
  const grant = await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  assert.equal(grant.execution.mode, "explicit-trusted-host");
  const result = await gate.runAllowlisted("test.command");
  assert.equal(result.exitCode, 0);
  assert.equal(result.executionMode, "explicit-trusted-host");
  gate.endWork();
});

test("sandbox and trusted-host execution modes cannot both be enabled", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    executionProvider: { identity, capabilities, async execute() { return observation; } },
    trustedHostExecution: { enabled: true, reason: "Explicit trusted fixture execution" },
  }), /choose exactly one execution boundary/i);
});
