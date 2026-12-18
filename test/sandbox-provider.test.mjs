import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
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

function createSnapshotStore(onPut = () => {}) {
  return {
    async put(snapshot) {
      onPut(snapshot);
      return {
        snapshotRef: `snapshot:${snapshot.snapshotSha256}`,
        snapshotSha256: snapshot.snapshotSha256,
        readBackVerified: true,
      };
    },
  };
}

async function gateFixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-sandbox-contract-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src", "target.mjs"), "export const target = true;\n");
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
    workspaceSnapshotStore: createSnapshotStore(),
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
  let stagedContext;
  const provider = {
    identity,
    capabilities,
    async execute(input) {
      request = input;
      return observation;
    },
  };
  const gate = await gateFixture(t, {
    executionProvider: provider,
    workspaceSnapshotStore: {
      ...createSnapshotStore(),
      async put(snapshot, context) {
        stagedContext = context;
        return { snapshotRef: `snapshot:${snapshot.snapshotSha256}`, snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
      },
    },
  });
  const grant = await gate.beginWork({ workId: "work-test-123", allowedPaths: ["src"], commandIds: ["test.command"] });
  assert.equal(grant.workId, "work-test-123");
  assert.equal(grant.execution.mode, "sandbox-provider");
  assert.equal(grant.execution.provider.id, identity.id);
  const result = await gate.runAllowlisted("test.command");
  assert.equal(result.exitCode, 0);
  assert.equal(result.executionMode, "sandbox-provider");
  assert.deepEqual(request.networkPolicy, "deny");
  assert.deepEqual(request.credentialsPolicy, "deny");
  assert.equal(Object.hasOwn(request.env, "PATH"), false);
  assert.equal(request.maxOutputBytes, 64 * 1024);
  assert.equal(request.protocolVersion, "ngen.execution.v1");
  assert.equal(request.workId, "work-test-123");
  assert.equal(request.attemptId, stagedContext.attemptId);
  assert.equal(request.executionAttempt, 1);
  assert.equal(stagedContext.workId, "work-test-123");
  assert.equal(stagedContext.executionAttempt, 1);
  assert.match(request.attemptId, /^[0-9a-f-]{36}$/i);
  assert.match(request.snapshotRef, /^snapshot:[a-f0-9]{64}$/);
  assert.match(request.snapshotSha256, /^[a-f0-9]{64}$/);
  assert.match(request.commandDefinitionDigest, /^[a-f0-9]{64}$/);
  for (const forbidden of ["workspaceRoot", "workingDirectory", "executable", "args"]) {
    assert.equal(Object.hasOwn(request, forbidden), false, `provider request must not contain ${forbidden}`);
  }
  assert.equal(result.workspaceSnapshotSha256, request.snapshotSha256);
  assert.equal(result.snapshotReadBackVerified, true);
  assert.equal(result.workId, request.workId);
  assert.equal(result.attemptId, request.attemptId);
  assert.equal(result.executionAttempt, request.executionAttempt);
  gate.endWork();
});


test("remote provider cannot be configured without a workspace snapshot store", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    executionProvider: { identity, capabilities, async execute() { return observation; } },
  }), /requires a workspace snapshot store/i);
});

test("snapshot store digest mismatch blocks execution before provider effects", async (t) => {
  let providerCalled = false;
  const gate = await gateFixture(t, {
    workspaceSnapshotStore: {
      async put(snapshot) {
        return { snapshotRef: "snapshot:wrong", snapshotSha256: "f".repeat(64) };
      },
    },
    executionProvider: {
      identity,
      capabilities,
      async execute() { providerCalled = true; return observation; },
    },
  });
  await gate.beginWork({ allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runAllowlisted("test.command"), /read-back-verified reference/i);
  assert.equal(providerCalled, false);
  gate.endWork();
});

test("snapshot store without verified read-back blocks provider dispatch", async (t) => {
  let providerCalled = false;
  const gate = await gateFixture(t, {
    workspaceSnapshotStore: {
      async put(snapshot) {
        return {
          snapshotRef: `snapshot:${snapshot.snapshotSha256}`,
          snapshotSha256: snapshot.snapshotSha256,
          // Deliberately omit readBackVerified.
        };
      },
    },
    executionProvider: {
      identity,
      capabilities,
      async execute() { providerCalled = true; return observation; },
    },
  });
  await gate.beginWork({ workId: "work-readback-required", allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runAllowlisted("test.command"), /read-back-verified reference/i);
  assert.equal(providerCalled, false);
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
    workspaceSnapshotStore: createSnapshotStore(),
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
    workspaceSnapshotStore: createSnapshotStore(),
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


test("Cloudflare container provider receipt must bind Work, snapshot, command, output and teardown", async (t) => {
  const stdout = "verified in isolated container";
  const stderr = "";
  const receipt = {
    protocolVersion: "ngen.container-receipt.v1",
    workId: "work-cloudflare-receipt",
    attemptId: "123e4567-e89b-42d3-a456-426614174000",
    executionAttempt: 1,
    snapshotRef: "snapshot:fixture",
    snapshotSha256: "b".repeat(64),
    commandId: "test.command",
    commandDefinitionDigest: "c".repeat(64),
    imageRef: "registry.cloudflare.com/account/ngen@sha256:" + "a".repeat(64),
    imageDigest: "a".repeat(64),
    networkPolicy: "deny",
    credentialsPolicy: "deny",
    startedAt: 1,
    finishedAt: 2,
    containerDestroyed: true,
    exitCode: 0,
    timedOut: false,
    stdoutSha256: createHash("sha256").update(stdout).digest("hex"),
    stderrSha256: createHash("sha256").update(stderr).digest("hex"),
  };
  receipt.receiptSha256 = createHash("sha256").update(JSON.stringify(receipt)).digest("hex");
  const provider = {
    identity: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "a".repeat(64) },
    capabilities,
    async execute() { return { ...observation, stdout, stderr, receipt }; },
  };
  const gate = await gateFixture(t, {
    workspaceSnapshotStore: {
      async put(snapshot) {
        return { snapshotRef: "snapshot:fixture", snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
      },
    },
    executionProvider: provider,
  });
  await gate.beginWork({ workId: "work-cloudflare-receipt", allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runAllowlisted("test.command"), /receipt does not reconcile/i);
  gate.endWork();
});

test("Cloudflare container provider receipt is preserved only after full reconciliation", async (t) => {
  const stdout = "verified in isolated container";
  const stderr = "";
  let staged;
  const provider = {
    identity: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "a".repeat(64) },
    capabilities,
    async execute(input) {
      staged = input;
      const receipt = {
        protocolVersion: "ngen.container-receipt.v1",
        workId: input.workId,
        attemptId: input.attemptId,
        executionAttempt: input.executionAttempt,
        snapshotRef: input.snapshotRef,
        snapshotSha256: input.snapshotSha256,
        commandId: input.commandId,
        commandDefinitionDigest: input.commandDefinitionDigest,
        imageRef: "registry.cloudflare.com/account/ngen@sha256:" + "a".repeat(64),
        imageDigest: "a".repeat(64),
        networkPolicy: "deny",
        credentialsPolicy: "deny",
        startedAt: 1,
        finishedAt: 2,
        containerDestroyed: true,
        exitCode: 0,
        timedOut: false,
        stdoutSha256: createHash("sha256").update(stdout).digest("hex"),
        stderrSha256: createHash("sha256").update(stderr).digest("hex"),
      };
      receipt.receiptSha256 = createHash("sha256").update(JSON.stringify(receipt)).digest("hex");
      return { ...observation, stdout, stderr, receipt };
    },
  };
  const gate = await gateFixture(t, {
    workspaceSnapshotStore: {
      async put(snapshot) {
        return { snapshotRef: "snapshot:fixture", snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
      },
    },
    executionProvider: provider,
  });
  await gate.beginWork({ workId: "work-cloudflare-receipt-ok", allowedPaths: ["src"], commandIds: ["test.command"] });
  const result = await gate.runAllowlisted("test.command");
  assert.equal(result.providerReceipt.receiptSha256.length, 64);
  assert.equal(result.providerReceipt.containerDestroyed, true);
  assert.equal(result.providerReceipt.workId, "work-cloudflare-receipt-ok");
  assert.equal(result.attemptId, staged.attemptId);
  gate.endWork();
});


test("remote snapshot includes protected verifier files without granting the agent write access", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-readonly-verifier-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await mkdir(path.join(root, "test"), { recursive: true });
  await writeFile(path.join(root, "src", "candidate.mjs"), "export const candidate = true;\n");
  await writeFile(path.join(root, "test", "acceptance.test.mjs"), "assert.equal(true, true);\n");
  t.after(() => rm(root, { recursive: true, force: true }));
  let captured;
  const gate = createExecutionGate({
    workspaceRoot: root,
    allowedPaths: ["src"],
    protectedPaths: ["test"],
    snapshotReadOnlyPaths: ["test"],
    commands: { "test.command": { executable: process.execPath, args: ["-e", "process.exit(0)"] } },
    workspaceSnapshotStore: createSnapshotStore((snapshot) => { captured = snapshot; }),
    executionProvider: { identity, capabilities, async execute() { return observation; } },
  });
  await gate.beginWork({ workId: "work-readonly-verifier", allowedPaths: ["src"], commandIds: ["test.command"] });
  await gate.runAllowlisted("test.command");
  assert.deepEqual(captured.manifest.entries.map((entry) => entry.path), [
    "src/candidate.mjs",
    "test/acceptance.test.mjs",
  ]);
  assert.deepEqual(captured.readOnlyPaths, ["test"]);
  await assert.rejects(() => gate.patchCas({
    path: "test/acceptance.test.mjs",
    expectedSha256: "a".repeat(64),
    content: "tampered",
  }), /outside the Work grant|protected from agent writes/i);
  gate.endWork();
});


test("remote execution provider is never reused as an independent verifier", async (t) => {
  const gate = await gateFixture(t, {
    executionProvider: { identity, capabilities, async execute() { return observation; } },
    workspaceSnapshotStore: createSnapshotStore(),
  });
  await gate.beginWork({ workId: "work-no-verifier-fallback", allowedPaths: ["src"], commandIds: ["test.command"] });
  await assert.rejects(() => gate.runVerificationAllowlisted("test.command"), /execution provider fallback is forbidden/i);
  gate.endWork();
});

test("verification commands use a distinct provider and an independent snapshot attempt", async (t) => {
  const executionCalls = [], verificationCalls = [];
  const executionProvider = {
    identity: { id: "test.execution", version: "1.0.0", runtimeDigest: "1".repeat(64) },
    capabilities,
    async execute(input) { executionCalls.push(input); return observation; },
  };
  const verificationProvider = {
    identity: { id: "test.verifier", version: "1.0.0", runtimeDigest: "2".repeat(64) },
    capabilities,
    async execute(input) { verificationCalls.push(input); return observation; },
  };
  const gate = await gateFixture(t, {
    executionProvider,
    verificationProvider,
    workspaceSnapshotStore: createSnapshotStore(),
  });
  const grant = await gate.beginWork({ workId: "work-independent-verifier", allowedPaths: ["src"], commandIds: ["test.command"] });
  assert.equal(grant.verification.mode, "independent-sandbox-provider");
  await gate.runAllowlisted("test.command");
  await gate.runVerificationAllowlisted("test.command");
  assert.equal(executionCalls.length, 1);
  assert.equal(verificationCalls.length, 1);
  assert.notEqual(executionCalls[0].attemptId, verificationCalls[0].attemptId);
  assert.equal(executionCalls[0].workId, verificationCalls[0].workId);
  gate.endWork();
});


test("execution and verification command IDs are separately locked at Work intake", async (t) => {
  const executionCalls = [], verificationCalls = [];
  const commands = {
    "exec.command": { executable: process.execPath, args: ["-e", "process.exit(0)"] },
    "verify.command": { executable: process.execPath, args: ["-e", "process.exit(0)"] },
  };
  const gate = await gateFixture(t, {
    commands,
    executionProvider: {
      identity: { id: "test.execution-role", version: "1.0.0", runtimeDigest: "1".repeat(64) },
      capabilities,
      async execute(input) { executionCalls.push(input); return observation; },
    },
    verificationProvider: {
      identity: { id: "test.verification-role", version: "1.0.0", runtimeDigest: "2".repeat(64) },
      capabilities,
      async execute(input) { verificationCalls.push(input); return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  });
  await gate.beginWork({
    workId: "work-role-command-locks",
    allowedPaths: ["src"],
    executionCommandIds: ["exec.command"],
    verificationCommandIds: ["verify.command"],
  });
  await assert.rejects(() => gate.runAllowlisted("verify.command"), /outside the Work execution grant/i);
  await assert.rejects(() => gate.runVerificationAllowlisted("exec.command"), /outside the Work verification grant/i);
  await gate.runAllowlisted("exec.command");
  await gate.runVerificationAllowlisted("verify.command");
  assert.equal(executionCalls.length, 1);
  assert.equal(verificationCalls.length, 1);
  gate.endWork();
});


test("verification provider is bound to the exact target file in its staged snapshot", async (t) => {
  const calls = [];
  const gate = await gateFixture(t, {
    verificationProvider: {
      identity: { id: "test.verifier-target", version: "1.0.0", runtimeDigest: "b".repeat(64) },
      capabilities,
      async execute(input) { calls.push(input); return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  });
  await gate.beginWork({
    workId: "work-target-snapshot-binding",
    allowedPaths: ["src"],
    executionCommandIds: [],
    verificationCommandIds: ["test.command"],
  });
  const target = await gate.read("src/target.mjs");
  const result = await gate.runVerificationAllowlisted("test.command", {
    targetPath: "src/target.mjs",
    expectedTargetDigest: target.sha256,
  });
  assert.equal(result.workspaceTargetPath, "src/target.mjs");
  assert.equal(result.workspaceTargetSha256, target.sha256);
  assert.equal(calls.length, 1);
  await assert.rejects(() => gate.runVerificationAllowlisted("test.command", {
    targetPath: "src/target.mjs",
    expectedTargetDigest: "f".repeat(64),
  }), /snapshot target does not match/i);
  assert.equal(calls.length, 1);
  gate.endWork();
});


test("Cloudflare execution and verifier roles cannot be swapped at gate construction", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    verificationProvider: {
      identity: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "a".repeat(64) },
      capabilities,
      async execute() { return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  }), /execution container cannot be configured as the independent verifier/i);
  await assert.rejects(() => gateFixture(t, {
    executionProvider: {
      identity: { id: "cloudflare.verification-container", version: "1.0.0", runtimeDigest: "b".repeat(64) },
      capabilities,
      async execute() { return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  }), /verification container cannot be configured as the execution provider/i);
});


test("Cloudflare gate roles reject unknown provider identities", async (t) => {
  await assert.rejects(() => gateFixture(t, {
    executionProvider: {
      identity: { id: "cloudflare.unknown", version: "1.0.0", runtimeDigest: "a".repeat(64) },
      capabilities,
      async execute() { return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  }), /unknown Cloudflare execution provider identity/i);
  await assert.rejects(() => gateFixture(t, {
    verificationProvider: {
      identity: { id: "cloudflare.unknown", version: "1.0.0", runtimeDigest: "b".repeat(64) },
      capabilities,
      async execute() { return observation; },
    },
    workspaceSnapshotStore: createSnapshotStore(),
  }), /unknown Cloudflare verification provider identity/i);
});
