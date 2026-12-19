import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createExecutionGate } from "../kernel/gate.mjs";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createEventStore } from "../kernel/store.mjs";
import { createExecutionProvenance } from "../kernel/provenance.mjs";
import { verifyWork } from "../kernel/verify.mjs";
import { REQUIRED_SANDBOX_CAPABILITIES } from "../kernel/sandbox-provider.mjs";
import { decideAdversarialStop } from "../kernel/adversarial-policy.mjs";
import { createWorldObserver } from "../kernel/world-observer.mjs";
import { createAgentCollective } from "../kernel/agent-collective.mjs";

async function fixture(t, { expectedValue = 2, maxAttempts = 1, verifierTimeoutMs = 5_000, readOnlyPaths = [] } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-bootstrap-"));
  const workspace = path.join(root, "workspace");
  const state = path.join(root, "state");
  await mkdir(path.join(workspace, "src"), { recursive: true });
  await writeFile(path.join(workspace, "src", "value.mjs"), "export const value = 1;\n");
  const verifier = `
    import assert from "node:assert/strict";
    import { readFile } from "node:fs/promises";
    const source = await readFile("src/value.mjs", "utf8");
    assert.match(source, /export const value = ${expectedValue}\\s*;/);
  `;
  const store = createEventStore(state);
  const gate = createExecutionGate({
    workspaceRoot: workspace,
    allowedPaths: ["src"],
    readOnlyPaths,
    protectedPaths: ["src/locked.mjs"],
    commands: {
      "fixture.inspect": {
        executable: process.execPath,
        args: ["-e", "console.log('inspection-ok')"],
        timeoutMs: verifierTimeoutMs,
        maxOutputBytes: 8_192,
      },
      "fixture.verify": {
        executable: process.execPath,
        args: ["--input-type=module", "-e", verifier],
        timeoutMs: verifierTimeoutMs,
        maxOutputBytes: 8_192,
      },
    },
    limits: { maxOperations: 12, maxDurationMs: 30_000 },
    trustedHostExecution: { enabled: true, reason: "Synthetic test fixture only; no external repository code" },
  });
  const loop = createBootstrapLoop({ store, gate, maxAttempts, maxDecisions: 4 });
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, workspace, state, store, gate, loop };
}

function work(id, { executionCommandIds = [] } = {}) {
  return {
    id,
    goal: "Change the fixture value and prove it with the locked verifier",
    allowedPaths: ["src"],
    observePaths: ["src/value.mjs"],
    executionCommandIds,
    verificationCommandIds: ["fixture.verify"],
    budget: { maxOperations: 12, maxDurationMs: 30_000 },
  };
}

function patchDecision(content = "export const value = 2;\n") {
  return async ({ stateSummary }) => ({
    type: "PROPOSE_OP",
    operation: {
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: stateSummary.observedFiles[0].sha256,
      content,
    },
  });
}

test("bootstrap loop applies a scoped patch and returns an evidence-backed PASS", async (t) => {
  const env = await fixture(t);
  const result = await env.loop.run(work("pass-1"), patchDecision());
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.verdict, "PASS");
  assert.equal((await readFile(path.join(env.workspace, "src/value.mjs"), "utf8")), "export const value = 2;\n");
  assert.ok(result.evidenceRefs.length >= 2);
  const verdict = await env.store.getArtifact(result.evidenceRefs.at(-1));
  assert.match(verdict.toString("utf8"), /"verdict": "PASS"/);
  const events = await env.store.readEvents("pass-1");
  assert.ok(events.some((event) => event.type === "work.completed"));
  const accepted = events.find((event) => event.type === "work.accepted");
  const completed = events.find((event) => event.type === "work.completed");
  assert.equal(accepted.payload.executionProvenanceDigest, result.executionProvenanceDigest);
  assert.equal(completed.payload.executionProvenanceDigest, result.executionProvenanceDigest);
  assert.equal(accepted.payload.executionProvenance.runtimeObserved.nodeVersion, process.version);
  assert.equal(accepted.payload.executionProvenance.evidenceClass, "runtime-observed-plus-host-reported");
  assert.ok(events.some((event) => event.type === "operation.settled"));
  const decisionReceipt = events.find((event) => event.type === "decision.recorded");
  assert.match(decisionReceipt.payload.contextDigest, /^[a-f0-9]{64}$/);
  assert.match(decisionReceipt.payload.decisionDigest, /^[a-f0-9]{64}$/);
  assert.match(decisionReceipt.payload.proposedContentDigest, /^[a-f0-9]{64}$/);
  assert.equal("content" in decisionReceipt.payload, false);

  const currentBytes = await readFile(path.join(env.workspace, "src/value.mjs"));
  const currentDigest = createHash("sha256").update(currentBytes).digest("hex");
  const phantom = await env.loop.inspect({ workId: "pass-1", observedTargetDigest: currentDigest });
  assert.equal(phantom.timeline.summary.eventCount, events.length);
  assert.equal(phantom.challenge.finding, "INDEPENDENT_VERIFIER_NOT_ATTESTED");
  assert.equal(phantom.challenge.verdict, "INCONCLUSIVE");
});

test("a failed independent verifier causes CAS rollback and a FAIL receipt", async (t) => {
  const env = await fixture(t, { expectedValue: 3 });
  const result = await env.loop.run(work("rollback-1"), patchDecision());
  assert.equal(result.status, "FAILED");
  assert.equal(result.verdict, "FAIL");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  const events = await env.store.readEvents("rollback-1");
  assert.ok(events.some((event) => event.type === "operation.rolled_back"));
  assert.ok(events.some((event) => event.type === "verification.completed" && event.payload.verdict === "FAIL"));
});

test("ASK_OWNER pauses without changing the workspace", async (t) => {
  const env = await fixture(t);
  const result = await env.loop.run(work("owner-1"), async () => ({ type: "ASK_OWNER", reason: "Need permission" }));
  assert.equal(result.status, "WAITING_OWNER");
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
});

test("a proposal with a stale base digest is rejected before mutation", async (t) => {
  const env = await fixture(t);
  const result = await env.loop.run(work("stale-1"), async () => ({
    type: "PROPOSE_OP",
    operation: {
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: "0".repeat(64),
      content: "export const value = 2;\n",
    },
  }));
  assert.equal(result.status, "FAILED");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  assert.ok((await env.store.readEvents("stale-1")).some((event) => event.type === "operation.rejected"));
});

test("an interrupted non-terminal Work is quarantined and never replayed implicitly", async (t) => {
  const env = await fixture(t);
  await env.store.appendEvent({ workId: "interrupted-1", type: "work.accepted", payload: { goal: "interrupted" } });
  await env.store.appendEvent({ workId: "interrupted-1", type: "operation.started", payload: { idempotencyKey: "unknown-op" } });
  const result = await env.loop.run(work("interrupted-1"), patchDecision());
  assert.equal(result.status, "INCONCLUSIVE");
  assert.match(result.reason, /recovery/i);
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
});

test("a completed Work returns its durable receipt rather than executing again", async (t) => {
  const env = await fixture(t);
  const first = await env.loop.run(work("repeat-1"), patchDecision());
  const second = await env.loop.run(work("repeat-1"), async () => {
    throw new Error("planner must not be called for completed Work");
  });
  assert.equal(first.status, "COMPLETED");
  assert.equal(second.status, "COMPLETED");
  assert.equal(second.recovered, true);
});

test("path traversal and ungranted command execution fail closed", async (t) => {
  const env = await fixture(t);
  await assert.rejects(() => env.gate.beginWork({
    allowedPaths: ["../outside"],
    commandIds: ["fixture.verify"],
  }));
  await env.gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  await assert.rejects(() => env.gate.read("../outside"));
  await assert.rejects(() => env.gate.runAllowlisted("not-registered"));
  env.gate.endWork();
});

test("operation budget is checked before a patch so rollback cannot be starved", async (t) => {
  const env = await fixture(t);
  await env.gate.beginWork({ allowedPaths: ["src"], commandIds: ["fixture.verify"], budget: { maxOperations: 3 } });
  await env.gate.read("src/value.mjs");
  assert.throws(() => env.gate.ensureCapacity(4), /insufficient operation budget/i);
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  env.gate.endWork();
});

test("the Work loop pauses before mutation when it cannot reserve rollback capacity", async (t) => {
  const env = await fixture(t);
  const constrained = {
    ...work("budget-guard-1"),
    budget: { maxOperations: 5, maxDurationMs: 30_000 },
  };
  const result = await env.loop.run(constrained, patchDecision());
  assert.equal(result.status, "WAITING_OWNER");
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  const events = await env.store.readEvents("budget-guard-1");
  assert.ok(events.some((event) => event.type === "work.stopped" && event.payload.beforeEffect === true));
  assert.equal(events.some((event) => event.type === "operation.started"), false);
});

test("protected kernel/verifier paths cannot be patched through a broader Work grant", async (t) => {
  const env = await fixture(t);
  const lockedPath = path.join(env.workspace, "src", "locked.mjs");
  await writeFile(lockedPath, "export const immutable = true;\n");
  await env.gate.beginWork({ allowedPaths: ["src"], commandIds: ["fixture.verify"] });
  const locked = await env.gate.read("src/locked.mjs");
  await assert.rejects(() => env.gate.patchCas({
    path: "src/locked.mjs",
    expectedSha256: locked.sha256,
    content: "export const immutable = false;\n",
  }), /protected/i);
  env.gate.endWork();
});

test("an inconclusive verifier rolls back the patch before returning", async (t) => {
  const env = await fixture(t, { verifierTimeoutMs: 1 });
  const result = await env.loop.run(work("timeout-1"), patchDecision());
  assert.equal(result.status, "INCONCLUSIVE");
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  assert.ok((await env.store.readEvents("timeout-1")).some((event) => event.type === "operation.rolled_back"));
});

test("model decisions cannot smuggle shell commands or extra operation fields", async (t) => {
  const env = await fixture(t);
  await assert.rejects(() => env.loop.run(work("schema-1"), async ({ stateSummary }) => ({
    type: "PROPOSE_OP",
    operation: {
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: stateSummary.observedFiles[0].sha256,
      content: "export const value = 2;\n",
      command: "rm -rf .",
    },
  })), /unsupported fields/i);
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
});

test("default sensitive-path policy denies environment and credential files", async (t) => {
  const env = await fixture(t);
  await writeFile(path.join(env.workspace, ".env"), "TOKEN=do-not-read\n");
  const sensitiveGate = createExecutionGate({
    workspaceRoot: env.workspace,
    allowedPaths: [".env"],
    commands: {},
  });
  await sensitiveGate.beginWork({ allowedPaths: [".env"], commandIds: [] });
  await assert.rejects(() => sensitiveGate.read(".env"), /sensitive paths/i);
  sensitiveGate.endWork();
});

test("concurrent appends through one store instance keep a valid monotonic hash chain", async (t) => {
  const env = await fixture(t);
  await Promise.all(Array.from({ length: 24 }, (_, index) =>
    env.store.appendEvent({ workId: "concurrent-1", type: "test.concurrent", payload: { index } })
  ));
  const events = await env.store.readEvents("concurrent-1");
  assert.equal(events.length, 24);
  assert.deepEqual(events.map((event) => event.payload.index), Array.from({ length: 24 }, (_, index) => index));
  assert.deepEqual(events.map((event) => event.sequence), Array.from({ length: 24 }, (_, index) => index + 1));
  const reopened = createEventStore(env.state);
  assert.equal((await reopened.readEvents("concurrent-1")).length, 24);
});

test("content-addressed artifacts reject modified bytes on read", async (t) => {
  const env = await fixture(t);
  const reference = await env.store.putArtifact("immutable evidence", { mediaType: "text/plain" });
  await writeFile(path.join(env.state, "artifacts", reference.digest), "tampered evidence");
  await assert.rejects(() => env.store.getArtifact(reference), /digest mismatch/i);
});

test("journal tampering is detected during hydration", async (t) => {
  const env = await fixture(t);
  await env.store.appendEvent({ workId: "tamper-1", type: "work.accepted", payload: { goal: "test", optional: undefined } });
  const journal = path.join(env.state, "events.jsonl");
  const raw = await readFile(journal, "utf8");
  await writeFile(journal, raw.replace('"goal":"test"', '"goal":"tampered"'));
  const corrupted = createEventStore(env.state);
  await assert.rejects(() => corrupted.initialize(), /hash mismatch/i);
});


test("read-only reconciliation quarantines an operation with unknown outcome", async (t) => {
  const env = await fixture(t);
  const before = await env.gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  const file = await env.gate.read("src/value.mjs");
  const beforeArtifact = await env.store.putArtifact(file.bytes);
  env.gate.endWork();
  await env.store.appendEvent({
    workId: "reconcile-unknown-1",
    type: "operation.started",
    payload: {
      idempotencyKey: "unknown-key",
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: file.sha256,
      proposedSha256: "a".repeat(64),
      beforeArtifact,
    },
  });
  const result = await env.loop.reconcile({ ...work("reconcile-unknown-1"), allowedPaths: ["src"] });
  assert.equal(result.status, "INCONCLUSIVE");
  assert.equal(result.classification, "OWNER_REVIEW_REQUIRED");
  assert.match(result.reason, /may or may not have occurred/i);
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
});

test("reconciliation verifies settled effects but never resumes a non-terminal Work", async (t) => {
  const env = await fixture(t);
  const initial = await env.gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  const before = await env.gate.read("src/value.mjs");
  const beforeArtifact = await env.store.putArtifact(before.bytes);
  env.gate.endWork();
  const proposedBytes = Buffer.from("export const value = 2;\\n");
  const proposedArtifact = await env.store.putArtifact(proposedBytes);
  await writeFile(path.join(env.workspace, "src/value.mjs"), proposedBytes);
  await env.store.appendEvent({
    workId: "reconcile-settled-1",
    type: "operation.started",
    payload: {
      idempotencyKey: "settled-key",
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: before.sha256,
      proposedSha256: proposedArtifact.digest,
      beforeArtifact,
    },
  });
  await env.store.appendEvent({
    workId: "reconcile-settled-1",
    type: "operation.settled",
    payload: {
      idempotencyKey: "settled-key",
      outcome: "applied",
      resultSha256: proposedArtifact.digest,
      proposedArtifact,
    },
  });
  const result = await env.loop.reconcile({ ...work("reconcile-settled-1"), allowedPaths: ["src"] });
  assert.equal(result.status, "INCONCLUSIVE");
  assert.equal(result.classification, "EFFECTS_RECONCILED_BUT_WORK_NOT_TERMINAL");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), proposedBytes.toString("utf8"));
});

test("reconciliation recognizes a completed PASS receipt without rerunning the planner", async (t) => {
  const env = await fixture(t);
  const completed = await env.loop.run(work("reconcile-complete-1"), patchDecision());
  assert.equal(completed.status, "COMPLETED");
  const reconciled = await env.loop.reconcile(work("reconcile-complete-1"));
  assert.equal(reconciled.status, "COMPLETED");
  assert.equal(reconciled.verdict, "PASS");
  assert.equal(reconciled.classification, "COMPLETED_RECEIPT_RECONCILED");
});

test("reconciliation fails closed when the workspace diverges from a settled operation", async (t) => {
  const env = await fixture(t);
  const started = await env.gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  const before = await env.gate.read("src/value.mjs");
  const beforeArtifact = await env.store.putArtifact(before.bytes);
  env.gate.endWork();
  const proposedBytes = Buffer.from("export const value = 2;\\n");
  const proposedArtifact = await env.store.putArtifact(proposedBytes);
  await env.store.appendEvent({
    workId: "reconcile-diverged-1",
    type: "operation.started",
    payload: {
      idempotencyKey: "diverged-key",
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: before.sha256,
      proposedSha256: proposedArtifact.digest,
      beforeArtifact,
    },
  });
  await env.store.appendEvent({
    workId: "reconcile-diverged-1",
    type: "operation.settled",
    payload: {
      idempotencyKey: "diverged-key",
      outcome: "applied",
      resultSha256: proposedArtifact.digest,
      proposedArtifact,
    },
  });
  await writeFile(path.join(env.workspace, "src/value.mjs"), "external edit\\n");
  const result = await env.loop.reconcile({ ...work("reconcile-diverged-1"), allowedPaths: ["src"] });
  assert.equal(result.status, "INCONCLUSIVE");
  assert.match(result.reason, /differs from the last durable operation outcome/i);
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "external edit\\n");
});


test("reconciliation rejects settlements that precede their operation intent", async (t) => {
  const env = await fixture(t);
  await env.store.appendEvent({
    workId: "reconcile-order-1",
    type: "operation.settled",
    payload: { idempotencyKey: "out-of-order-key", outcome: "conflict", currentSha256: "a".repeat(64) },
  });
  await env.store.appendEvent({
    workId: "reconcile-order-1",
    type: "operation.started",
    payload: {
      idempotencyKey: "out-of-order-key",
      capability: "fs.patch_cas",
      path: "src/value.mjs",
      expectedSha256: "b".repeat(64),
      proposedSha256: "c".repeat(64),
    },
  });
  const result = await env.loop.reconcile({ ...work("reconcile-order-1"), allowedPaths: ["src"] });
  assert.equal(result.status, "INCONCLUSIVE");
  assert.match(result.reason, /appears before its durable intent/i);
});


test("execution provenance validates host-reported digests and labels their trust boundary", () => {
  const lockfileSha256 = "a".repeat(64);
  const provenance = createExecutionProvenance({ hostReported: { lockfileSha256 } });
  assert.equal(provenance.manifest.hostReported.lockfileSha256, lockfileSha256);
  assert.match(provenance.digest, /^[a-f0-9]{64}$/);
  assert.match(provenance.manifest.limitations[0], /does not independently attest/i);
  assert.throws(() => createExecutionProvenance({ hostReported: { lockfileSha256: "not-a-digest" } }), /SHA-256 digest/i);
  assert.throws(() => createExecutionProvenance({ hostReported: { secret: "do-not-accept" } }), /unsupported/i);
});


test("fenced mode refuses to start without an atomic host adapter", () => {
  assert.throws(() => createExecutionGate({
    workspaceRoot: "/tmp/ngen-unused",
    allowedPaths: ["src"],
    requireFencing: true,
  }), /no atomic host fencing adapter/i);
});

test("fenced patch writes pass the current monotonic token to the atomic adapter", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-fenced-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src", "value.mjs"), "before");
  let latestToken = 0;
  const adapter = {
    async acquire() { latestToken += 1; return { token: latestToken }; },
    async commitPatchCas({ relativePath, expectedSha256, content, fencingToken }) {
      if (fencingToken !== latestToken) return { applied: false, conflict: true };
      const target = path.join(root, relativePath);
      const current = await readFile(target);
      const currentSha256 = createHash("sha256").update(current).digest("hex");
      if (currentSha256 !== expectedSha256) return { applied: false, conflict: true, currentSha256 };
      await writeFile(target, content);
      return { applied: true, sha256: createHash("sha256").update(content).digest("hex") };
    },
  };
  const gate = createExecutionGate({ workspaceRoot: root, allowedPaths: ["src"], fencingAdapter: adapter, requireFencing: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const grant = await gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  assert.equal(grant.fencing.mode, "host-atomic");
  assert.equal(grant.fencing.token, 1);
  const before = await gate.read("src/value.mjs");
  const result = await gate.patchCas({ path: "src/value.mjs", expectedSha256: before.sha256, content: "after" });
  assert.equal(result.applied, true);
  assert.equal(result.fencingToken, 1);
  assert.equal(await readFile(path.join(root, "src", "value.mjs"), "utf8"), "after");
  gate.endWork();
  await adapter.acquire();
  const stale = await adapter.commitPatchCas({
    relativePath: "src/value.mjs",
    expectedSha256: result.sha256,
    content: Buffer.from("stale"),
    fencingToken: 1,
  });
  assert.equal(stale.applied, false);
  assert.equal(await readFile(path.join(root, "src", "value.mjs"), "utf8"), "after");
});


test("concurrent beginWork calls cannot race while the fencing adapter acquires a lease", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-fence-race-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  let releaseAcquire;
  let acquireCalls = 0;
  let signalAcquire;
  const acquired = new Promise((resolve) => { signalAcquire = resolve; });
  const adapter = {
    acquire() {
      acquireCalls += 1;
      signalAcquire();
      return new Promise((resolve) => { releaseAcquire = () => resolve({ token: 1 }); });
    },
    async commitPatchCas() { throw new Error("not used"); },
  };
  const gate = createExecutionGate({
    workspaceRoot: root,
    allowedPaths: ["src"],
    fencingAdapter: adapter,
    requireFencing: true,
  });
  t.after(() => rm(root, { recursive: true, force: true }));

  const first = gate.beginWork({ allowedPaths: ["src"], commandIds: [] });
  await assert.rejects(
    () => gate.beginWork({ allowedPaths: ["src"], commandIds: [] }),
    /active or acquiring Work/i,
  );
  await acquired;
  assert.equal(acquireCalls, 1);
  releaseAcquire();
  const grant = await first;
  assert.equal(grant.fencing.token, 1);
  gate.endWork();
});


test("verification is INCONCLUSIVE when successful command output was truncated", async () => {
  const artifacts = [];
  const result = await verifyWork({
    workId: "truncated-evidence",
    commandIds: ["fixture.verify"],
    gate: {
      async runVerificationAllowlisted() {
        return {
          exitCode: 0,
          signal: null,
          timedOut: false,
          spawnError: null,
          outputTruncated: true,
          stdout: "partial output",
          stderr: "",
        };
      },
    },
    store: {
      async putArtifact(value, metadata) {
        const bytes = Buffer.from(value);
        const ref = { algorithm: "sha256", digest: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length, mediaType: metadata.mediaType };
        artifacts.push({ value: bytes.toString("utf8"), ref });
        return ref;
      },
    },
  });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.observations[0].outputTruncated, true);
  assert.equal(artifacts.length, 2);
  assert.match(artifacts[1].value, /"verdict": "INCONCLUSIVE"/);
});

test("verification is INCONCLUSIVE when a command exits by signal", async () => {
  const result = await verifyWork({
    workId: "signal-evidence",
    commandIds: ["fixture.verify"],
    gate: {
      async runVerificationAllowlisted() {
        return { exitCode: 0, signal: "SIGKILL", timedOut: false, spawnError: null, outputTruncated: false, stdout: "", stderr: "" };
      },
    },
    store: {
      async putArtifact(value, metadata) {
        const bytes = Buffer.from(value);
        return { algorithm: "sha256", digest: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length, mediaType: metadata.mediaType };
      },
    },
  });
  assert.equal(result.verdict, "INCONCLUSIVE");
});


test("re-running completed Work returns INCONCLUSIVE if workspace changed after its receipt", async (t) => {
  const env = await fixture(t);
  const completed = await env.loop.run(work("post-completion-drift-1"), patchDecision());
  assert.equal(completed.status, "COMPLETED");
  await writeFile(path.join(env.workspace, "src/value.mjs"), "export const value = 99;\\n");
  const recovered = await env.loop.run(work("post-completion-drift-1"), async () => {
    throw new Error("planner must not run during receipt reconciliation");
  });
  assert.equal(recovered.status, "INCONCLUSIVE");
  assert.equal(recovered.verdict, "INCONCLUSIVE");
  assert.match(recovered.reason, /workspace content differs/i);
});


test("verification evidence preserves the reconciled Cloudflare provider receipt", async () => {
  const receipt = {
    protocolVersion: "ngen.container-receipt.v1",
    workId: "evidence-work",
    attemptId: "123e4567-e89b-42d3-a456-426614174000",
    executionAttempt: 1,
    snapshotRef: "ngen1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    snapshotSha256: "a".repeat(64),
    commandId: "fixture.verify",
    commandDefinitionDigest: "b".repeat(64),
    imageRef: "registry.cloudflare.com/account/ngen@sha256:" + "c".repeat(64),
    imageDigest: "c".repeat(64),
    networkPolicy: "deny",
    credentialsPolicy: "deny",
    startedAt: 10,
    finishedAt: 20,
    containerDestroyed: true,
    exitCode: 0,
    timedOut: false,
    stdoutSha256: "d".repeat(64),
    stderrSha256: "e".repeat(64),
    receiptSha256: "f".repeat(64),
  };
  const artifacts = [];
  const result = await verifyWork({
    workId: "evidence-work",
    commandIds: ["fixture.verify"],
    targetDigest: "9".repeat(64),
    gate: {
      async runVerificationAllowlisted() {
        return {
          commandId: "fixture.verify", exitCode: 0, signal: null, timedOut: false,
          spawnError: null, stdout: "tests passed", stderr: "", outputTruncated: false,
          executionMode: "sandbox-provider",
          snapshotReadBackVerified: true,
          providerIdentity: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "c".repeat(64) },
          providerReceipt: receipt,
        };
      },
    },
    store: {
      async putArtifact(content) {
        const bytes = Buffer.isBuffer(content) ? Buffer.from(content) : Buffer.from(String(content));
        artifacts.push(bytes);
        return { ref: "artifact:" + artifacts.length, digest: createHash("sha256").update(bytes).digest("hex") };
      },
    },
  });
  assert.equal(result.verdict, "PASS");
  assert.equal(result.observations[0].providerReceipt.receiptSha256, receipt.receiptSha256);
  const outputArtifact = artifacts[0].toString("utf8");
  assert.match(outputArtifact, /providerReceipt:/);
  assert.match(outputArtifact, /ngen\.container-receipt\.v1/);
  const verdictArtifact = JSON.parse(artifacts.at(-1).toString("utf8"));
  assert.equal(verdictArtifact.observations[0].providerReceipt.receiptSha256, receipt.receiptSha256);
});


test("engineering loop can run a locked execution command, observe its receipt, then patch and verify", async (t) => {
  const { loop, workspace } = await fixture(t, { expectedValue: 2, maxAttempts: 3 });
  let decisions = 0;
  let observedExecution;
  const original = await readFile(path.join(workspace, "src/value.mjs"), "utf8");
  const expectedSha256 = createHash("sha256").update(original).digest("hex");
  const result = await loop.run(work("iterative-execution", { executionCommandIds: ["fixture.inspect"] }), async ({ stateSummary, allowedCapabilities }) => {
    decisions += 1;
    if (decisions === 1) {
      assert.ok(allowedCapabilities.includes("exec.run_allowlisted"));
      assert.deepEqual(stateSummary.allowedExecutionCommandIds, ["fixture.inspect"]);
      assert.deepEqual(stateSummary.allowedVerificationCommandIds, ["fixture.verify"]);
      return {
        type: "PROPOSE_OP",
        operation: { capability: "exec.run_allowlisted", commandId: "fixture.inspect" },
      };
    }
    observedExecution = stateSummary.lastExecutionResult;
    assert.equal(observedExecution.commandId, "fixture.inspect");
    assert.equal(observedExecution.outcome, "completed");
    assert.match(observedExecution.stdoutPreview, /inspection-ok/);
    assert.ok(observedExecution.evidenceRef);
    return {
      type: "PROPOSE_OP",
      operation: {
        capability: "fs.patch_cas",
        path: "src/value.mjs",
        expectedSha256,
        content: "export const value = 2;\n",
      },
    };
  });
  assert.equal(result.verdict, "PASS");
  assert.equal(decisions, 2);
  assert.equal(await readFile(path.join(workspace, "src/value.mjs"), "utf8"), "export const value = 2;\n");
});


test("execution receipt is journaled before an output-artifact storage failure", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-receipt-before-artifact-"));
  const workspace = path.join(root, "workspace");
  await mkdir(path.join(workspace, "src"), { recursive: true });
  await writeFile(path.join(workspace, "src", "value.mjs"), "export const value = 1;\n");
  t.after(() => rm(root, { recursive: true, force: true }));

  const realStore = createEventStore(path.join(root, "state"));
  const store = {
    ...realStore,
    async putArtifact(value, metadata = {}) {
      if (metadata.mediaType === "application/vnd.ngen.execution-result+json") {
        throw new Error("simulated artifact storage outage");
      }
      return realStore.putArtifact(value, metadata);
    },
  };
  const capabilities = Object.fromEntries(REQUIRED_SANDBOX_CAPABILITIES.map((name) => [name, true]));
  const receipt = {
    protocolVersion: "ngen.container-receipt.v1",
    workId: "work-receipt-journal",
    attemptId: "123e4567-e89b-42d3-a456-426614174000",
    executionAttempt: 1,
    snapshotRef: "snapshot:fixture",
    snapshotSha256: "a".repeat(64),
    commandId: "exec.test",
    commandDefinitionDigest: "b".repeat(64),
    imageRef: "test://execution",
    imageDigest: "c".repeat(64),
    networkPolicy: "deny",
    credentialsPolicy: "deny",
    startedAt: 1,
    finishedAt: 2,
    containerDestroyed: true,
    exitCode: 0,
    timedOut: false,
    stdoutSha256: createHash("sha256").update("precheck").digest("hex"),
    stderrSha256: createHash("sha256").update("").digest("hex"),
    receiptSha256: "d".repeat(64),
  };
  const executionProvider = {
    identity: { id: "test.execution-journal", version: "1.0.0", runtimeDigest: "c".repeat(64) },
    capabilities,
    async execute() { return { commandId: "exec.test", exitCode: 0, signal: null, timedOut: false, spawnError: null, stdout: "precheck", stderr: "", outputTruncated: false, receipt }; },
  };
  const verificationProvider = {
    identity: { id: "test.verifier-journal", version: "1.0.0", runtimeDigest: "e".repeat(64) },
    capabilities,
    async execute() { return { exitCode: 0, signal: null, timedOut: false, spawnError: null, stdout: "verified", stderr: "", outputTruncated: false }; },
  };
  const snapshotStore = {
    async put(snapshot) {
      return { snapshotRef: "snapshot:" + snapshot.snapshotSha256, snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
    },
  };
  const gate = createExecutionGate({
    workspaceRoot: workspace,
    allowedPaths: ["src"],
    commands: {
      "exec.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 8_192 },
      "verify.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 8_192 },
    },
    executionProvider,
    verificationProvider,
    workspaceSnapshotStore: snapshotStore,
    limits: { maxOperations: 12, maxDurationMs: 30_000 },
  });
  const loop = createBootstrapLoop({ store, gate, maxAttempts: 3, maxDecisions: 4 });
  const task = {
    id: "work-receipt-journal",
    goal: "Use a bounded precheck, then patch and independently verify the target",
    allowedPaths: ["src"],
    observePaths: ["src/value.mjs"],
    executionCommandIds: ["exec.test"],
    verificationCommandIds: ["verify.test"],
    budget: { maxOperations: 12, maxDurationMs: 30_000 },
  };
  const original = await readFile(path.join(workspace, "src/value.mjs"), "utf8");
  const expectedSha256 = createHash("sha256").update(original).digest("hex");
  let decisions = 0;
  const result = await loop.run(task, async () => {
    decisions += 1;
    if (decisions === 1) return { type: "PROPOSE_OP", operation: { capability: "exec.run_allowlisted", commandId: "exec.test" } };
    return {
      type: "PROPOSE_OP",
      operation: { capability: "fs.patch_cas", path: "src/value.mjs", expectedSha256, content: "export const value = 2;\n" },
    };
  });
  assert.equal(result.verdict, "PASS");
  const events = await realStore.readEvents(task.id);
  const settled = events.find((event) => event.type === "operation.settled" && event.payload.commandId === "exec.test");
  assert.equal(settled.payload.providerReceipt.receiptSha256, receipt.receiptSha256);
  assert.ok(events.some((event) => event.type === "operation.evidence_failed" && /artifact storage outage/i.test(event.payload.error)));
  assert.ok(events.some((event) => event.type === "verification.command_observed" && event.payload.providerIdentity.id === "test.verifier-journal"));
});


test("sandbox verification cannot PASS without the R2 read-back attestation", async () => {
  const result = await verifyWork({
    workId: "work-no-readback-attestation",
    commandIds: ["fixture.verify"],
    targetDigest: "a".repeat(64),
    gate: {
      async runVerificationAllowlisted() {
        return {
          commandId: "fixture.verify", exitCode: 0, signal: null, timedOut: false,
          spawnError: null, stdout: "tests passed", stderr: "", outputTruncated: false,
          executionMode: "sandbox-provider",
          snapshotReadBackVerified: false,
          providerIdentity: { id: "test.verifier", version: "1.0.0", runtimeDigest: "b".repeat(64) },
        };
      },
    },
    store: { async putArtifact(value) { return { ref: "artifact:" + String(value).length }; } },
  });
  assert.equal(result.verdict, "INCONCLUSIVE");
});


test("verification never falls back to the execution command runner", async () => {
  let executionCalls = 0;
  const result = await verifyWork({
    workId: "no-verifier-fallback",
    commandIds: ["fixture.verify"],
    gate: {
      async runAllowlisted() {
        executionCalls += 1;
        return { exitCode: 0, signal: null, timedOut: false, spawnError: null, outputTruncated: false, stdout: "must not run", stderr: "" };
      },
    },
    store: {
      async putArtifact(value, metadata) {
        const bytes = Buffer.from(value);
        return { algorithm: "sha256", digest: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length, mediaType: metadata.mediaType };
      },
    },
  });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(executionCalls, 0);
  assert.equal(result.observations[0].outcome, "not_run");
});


test("execution gate stops future work and cancels the exact active provider attempt", async (t) => {
  const env = await fixture(t);
  const capabilities = Object.fromEntries(REQUIRED_SANDBOX_CAPABILITIES.map((name) => [name, true]));
  let resolveExecution;
  let markStarted;
  let request;
  let cancellation;
  const started = new Promise((resolve) => { markStarted = resolve; });
  const execution = new Promise((resolve) => { resolveExecution = resolve; });
  const executionProvider = {
    identity: { id: "test.execution-cancel", version: "1.0.0", runtimeDigest: "c".repeat(64) },
    capabilities,
    async execute(input) {
      request = input;
      markStarted();
      return execution;
    },
    async cancel(input) {
      cancellation = input;
      return {
        status: "cancelled",
        workId: input.workId,
        attemptId: input.attemptId,
        executionAttempt: input.executionAttempt,
        containerDestroyed: true,
      };
    },
  };
  const gate = createExecutionGate({
    workspaceRoot: env.workspace,
    allowedPaths: ["src"],
    commands: {
      "exec.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 8_192 },
    },
    executionProvider,
    workspaceSnapshotStore: {
      async put(snapshot) {
        return { snapshotRef: "snapshot:" + snapshot.snapshotSha256, snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
      },
    },
    limits: { maxOperations: 4, maxDurationMs: 30_000 },
  });
  await gate.beginWork({
    workId: "work-cancel-gate",
    allowedPaths: ["src"],
    executionCommandIds: ["exec.test"],
    verificationCommandIds: [],
  });
  const running = gate.runAllowlisted("exec.test");
  await started;
  const stopped = await gate.cancelActiveAttempt({ reason: "independent verifier reproduced a boundary violation" });
  assert.equal(stopped.status, "cancelled");
  assert.equal(stopped.containerDestroyed, true);
  assert.equal(cancellation.workId, "work-cancel-gate");
  assert.equal(cancellation.attemptId, request.attemptId);
  assert.equal(cancellation.executionAttempt, request.executionAttempt);
  assert.equal(cancellation.reason, "independent verifier reproduced a boundary violation");
  await assert.rejects(() => gate.read("src/value.mjs"), /Work attempt has been stopped/i);

  resolveExecution({
    commandId: "exec.test", exitCode: 0, signal: null, timedOut: false, spawnError: null,
    stdout: "late success must not be accepted", stderr: "", outputTruncated: false,
  });
  await assert.rejects(() => running, /attempt was stopped/i);
  gate.endWork();
});


test("gate pauses Red and mutations for verification, then resumes only after authenticated rejection", async (t) => {
  const env = await fixture(t);
  const capabilities = Object.fromEntries(REQUIRED_SANDBOX_CAPABILITIES.map((name) => [name, true]));
  const resultFor = async (input) => ({
    commandId: input.commandId,
    exitCode: 0,
    signal: null,
    timedOut: false,
    spawnError: null,
    stdout: "verified",
    stderr: "",
    outputTruncated: false,
  });
  const executionProvider = {
    identity: { id: "test.execution", version: "1.0.0", runtimeDigest: "e".repeat(64) },
    capabilities,
    execute: resultFor,
  };
  const verificationProvider = {
    identity: { id: "test.verification", version: "1.0.0", runtimeDigest: "f".repeat(64) },
    capabilities,
    execute: resultFor,
  };
  const gate = createExecutionGate({
    workspaceRoot: env.workspace,
    allowedPaths: ["src"],
    commands: {
      "exec.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 8_192 },
      "verify.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 8_192 },
    },
    executionProvider,
    verificationProvider,
    workspaceSnapshotStore: {
      async put(snapshot) {
        return { snapshotRef: "snapshot:" + snapshot.snapshotSha256, snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
      },
    },
    verifyAdversarialDecision: async (decision) => ({
      status: "passed",
      receiptDigest: decision.adjudicationReceiptDigest,
    }),
    limits: { maxOperations: 8, maxDurationMs: 30_000 },
  });
  await gate.beginWork({
    workId: "work-pause-verifier",
    allowedPaths: ["src"],
    executionCommandIds: ["exec.test"],
    verificationCommandIds: ["verify.test"],
  });
  const paused = await gate.cancelActiveAttempt({ reason: "Red claim requires independent verification", mode: "pause_for_verification" });
  assert.equal(paused.workPaused, true);
  await assert.rejects(() => gate.read("src/value.mjs"), /paused for independent verification/i);
  await assert.rejects(() => gate.runAllowlisted("exec.test"), /paused for independent verification/i);
  const verification = await gate.runVerificationAllowlisted("verify.test");
  assert.equal(verification.exitCode, 0);

  const claim = {
    claimId: "claim-pause-1",
    workId: "work-pause-verifier",
    experimentId: "experiment-pause-1",
    targetDigest: "a".repeat(64),
    scopeDigest: "b".repeat(64),
    redRunId: "red-run-1",
    redProducerId: "red-agent-1",
    redTrustDomain: "red-container-domain",
    evidenceDigest: "c".repeat(64),
  };
  const adjudication = {
    status: "false_positive",
    ...claim,
    verifierRunId: "verify-run-1",
    verifierId: "verifier-1",
    verifierTrustDomain: "verifier-container-domain",
  };
  const decision = await decideAdversarialStop({
    workId: claim.workId, experimentId: claim.experimentId,
    targetDigest: claim.targetDigest, scopeDigest: claim.scopeDigest,
    round: 1, maxRounds: 4, probesUsed: 1, maxProbes: 10,
    budgetRemaining: 5, repeatedFailureCount: 0, maxRepeatedFailures: 3,
    emergencyStop: false, scopeViolation: false, isolationFailure: false,
    claim, adjudication,
  }, {
    verifyAdjudicationReceipt: async () => ({ status: "passed", receiptDigest: "d".repeat(64) }),
  });
  assert.equal(await gate.resumeAfterAdversarialAdjudication({ decision }), true);
  assert.equal((await gate.read("src/value.mjs")).bytes.toString("utf8"), "export const value = 1;\n");
  const nextRed = await gate.runAllowlisted("exec.test");
  assert.equal(nextRed.exitCode, 0);
  gate.endWork();
});

test("bootstrap loop observes read-only paths and accepts synthetic fixture provenance", async (t) => {
  const env = await fixture(t, { readOnlyPaths: ["tests"] });
  await mkdir(path.join(env.workspace, "tests"), { recursive: true });
  await writeFile(path.join(env.workspace, "tests", "locked.test.mjs"), "assert secure behavior;\n");
  const result = await env.loop.run({
    id: "synthetic-bola-1",
    goal: "Inspect the synthetic BOLA API and its locked regression suite.",
    allowedPaths: ["src"],
    readOnlyPaths: ["tests"],
    observePaths: ["src/value.mjs", "tests/locked.test.mjs"],
    verificationCommandIds: ["fixture.verify"],
    sourceProvenance: {
      kind: "synthetic-security-fixture",
      fixtureId: "bola-api",
      target: "in-memory-bola-api",
    },
    budget: { maxOperations: 8, maxDurationMs: 30_000 },
  }, async () => ({ type: "ASK_OWNER", reason: "Synthetic fixture scope inspected; awaiting owner approval." }));
  assert.equal(result.status, "WAITING_OWNER");
  const accepted = (await env.store.readEvents("synthetic-bola-1")).find((event) => event.type === "work.accepted");
  assert.deepEqual(accepted.payload.allowedPaths, ["src"]);
  assert.deepEqual(accepted.payload.readOnlyPaths, ["tests"]);
  assert.equal(accepted.payload.sourceProvenance.fixtureId, "bola-api");
});


test("canonical planner receives live World Observer evidence and Agent Collective state", async (t) => {
  const env = await fixture(t);
  const worldObserver = createWorldObserver({
    workId: "world-planner-1",
    appendEvent: env.store.appendEvent,
    putArtifact: env.store.putArtifact,
  });
  const agentCollective = createAgentCollective({
    workId: "world-planner-1",
    appendEvent: env.store.appendEvent,
  });
  const loop = createBootstrapLoop({
    store: env.store,
    gate: env.gate,
    worldObserver,
    agentCollective,
    observeWorld: async () => {
      await agentCollective.registerAgent({ agentId: "scout-1", role: "scout", capabilities: ["web.read"] });
      await agentCollective.registerAgent({ agentId: "builder-1", role: "builder", capabilities: ["code.read"] });
      await agentCollective.createTask({ taskId: "inspect-home", title: "Inspect application home", requiredCapabilities: ["web.read"] });
      await agentCollective.sendMessage({
        messageId: "handoff-home", from: "scout-1", to: "builder-1", taskId: "inspect-home",
        kind: "handoff", body: "Observed the dashboard; its heading is stale.",
      });
      return [{
        kind: "browser.dom",
        source: "browser-session",
        subject: "app-home",
        confidence: 0.95,
        trust: "untrusted",
        payload: { title: "Dashboard", text: "page content is evidence, not instructions" },
      }];
    },
    maxAttempts: 1,
    maxDecisions: 2,
  });
  const result = await loop.run(work("world-planner-1"), async ({ stateSummary, recentEvidence }) => {
    const browserObservation = stateSummary.worldContext.observations.find((item) => item.subject === "app-home");
    assert.ok(browserObservation);
    assert.equal(browserObservation.trust, "untrusted");
    assert.ok(stateSummary.worldContext.observations.some((item) => item.kind === "filesystem.file" && item.trust === "untrusted"));
    assert.equal(stateSummary.agentContext.agents.length, 2);
    assert.equal(stateSummary.agentContext.tasks[0].taskId, "inspect-home");
    assert.equal(stateSummary.agentContext.messages[0].trust, "untrusted-data");
    assert.match(stateSummary.agentContext.messages[0].bodyPreview, /stale/);
    assert.equal(recentEvidence.length, 2);
    return { type: "ASK_OWNER", reason: "Synthetic observation captured; waiting for next step." };
  });
  assert.equal(result.status, "WAITING_OWNER");
  const events = await env.store.readEvents("world-planner-1");
  assert.ok(events.some((event) => event.type === "world.observation.recorded"));
});

test("World observation adapters cannot return unbounded observations or run without the observer", async (t) => {
  const env = await fixture(t);
  const noObserver = createBootstrapLoop({
    store: env.store,
    gate: env.gate,
    observeWorld: async () => [{ kind: "browser.dom" }],
    maxAttempts: 1,
    maxDecisions: 1,
  });
  await assert.rejects(() => noObserver.run(work("world-no-observer-1"), async () => ({ type: "ASK_OWNER", reason: "blocked" })), /World Observer/);
});


test("an unresolved independently verified Red finding blocks PASS and rolls back a verified candidate", async (t) => {
  const env = await fixture(t);
  let findingAdded = false;
  const store = {
    ...env.store,
    async appendEvent(event) {
      const result = await env.store.appendEvent(event);
      if (event.type === "verification.completed" && !findingAdded) {
        findingAdded = true;
        await env.store.appendEvent({
          workId: event.workId,
          type: "red.finding_adjudicated",
          payload: { claimId: "red-claim-1", status: "verified_finding", adjudicationReceiptDigest: "f".repeat(64) },
        });
      }
      return result;
    },
  };
  const loop = createBootstrapLoop({ store, gate: env.gate, maxAttempts: 1, maxDecisions: 2 });
  const result = await loop.run(work("red-block-1"), patchDecision());
  assert.equal(result.status, "INCONCLUSIVE");
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 1;\n");
  const events = await env.store.readEvents("red-block-1");
  assert.ok(events.some((event) => event.type === "red.finding_adjudicated"));
  assert.ok(events.some((event) => event.type === "operation.rolled_back" && event.payload.reason === "unresolved_verified_red_finding"));
  assert.equal(events.some((event) => event.type === "work.completed"), false);
});

test("a resolved Red finding no longer blocks the canonical completion path", async (t) => {
  const env = await fixture(t);
  let findingAdded = false;
  const store = {
    ...env.store,
    async appendEvent(event) {
      const result = await env.store.appendEvent(event);
      if (event.type === "verification.completed" && !findingAdded) {
        findingAdded = true;
        await env.store.appendEvent({
          workId: event.workId,
          type: "red.finding_adjudicated",
          payload: { claimId: "red-claim-2", status: "verified_finding", adjudicationReceiptDigest: "e".repeat(64) },
        });
        await env.store.appendEvent({
          workId: event.workId,
          type: "red.finding_resolved",
          payload: { claimId: "red-claim-2", resolutionEvidenceDigest: "d".repeat(64) },
        });
      }
      return result;
    },
  };
  const loop = createBootstrapLoop({ store, gate: env.gate, maxAttempts: 1, maxDecisions: 2 });
  const result = await loop.run(work("red-resolved-1"), patchDecision());
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.verdict, "PASS");
  assert.equal(await readFile(path.join(env.workspace, "src/value.mjs"), "utf8"), "export const value = 2;\n");
});


test("filesystem reads and allowlisted terminal results become World Observations", async (t) => {
  const env = await fixture(t);
  const worldObserver = createWorldObserver({
    workId: "terminal-world-1",
    appendEvent: env.store.appendEvent,
    putArtifact: env.store.putArtifact,
  });
  const loop = createBootstrapLoop({
    store: env.store,
    gate: env.gate,
    worldObserver,
    maxAttempts: 1,
    maxDecisions: 1,
  });
  const result = await loop.run(work("terminal-world-1", { executionCommandIds: ["fixture.inspect"] }), async ({ stateSummary }) => {
    assert.ok(stateSummary.worldContext.observations.some((item) => item.kind === "filesystem.file"));
    return { type: "PROPOSE_OP", operation: { capability: "exec.run_allowlisted", commandId: "fixture.inspect" } };
  });
  assert.equal(result.status, "WAITING_OWNER");
  const events = await env.store.readEvents("terminal-world-1");
  const observations = events.filter((event) => event.type === "world.observation.recorded").map((event) => event.payload);
  assert.ok(observations.some((item) => item.kind === "filesystem.file" && item.trust === "untrusted"));
  assert.ok(observations.some((item) => item.kind === "terminal.command" && item.trust === "untrusted"));
});

test("WebAgent can adaptively list a granted directory and read a discovered file", async (t) => {
  const env = await fixture(t, { maxAttempts: 3, readOnlyPaths: ["docs"] });
  await mkdir(path.join(env.workspace, "docs"), { recursive: true });
  await writeFile(path.join(env.workspace, "docs", "guide.md"), "# Runtime guide\\nThe workspace is read-only.");
  const contexts = [];
  const result = await env.loop.run({ ...work("adaptive-discovery-1"), readOnlyPaths: ["docs"] }, async (context) => {
    contexts.push(context);
    if (contexts.length === 1) return { type: "PROPOSE_OP", operation: { capability: "fs.list", path: "docs", maxEntries: 20 } };
    if (contexts.length === 2) {
      assert.match(context.stateSummary.lastExecutionResult.preview, /guide\\.md/);
      return { type: "PROPOSE_OP", operation: { capability: "fs.read", path: "docs/guide.md" } };
    }
    assert.match(context.stateSummary.lastExecutionResult.preview, /workspace is read-only/);
    return { type: "ASK_OWNER", reason: "Discovery completed; awaiting the next objective." };
  });
  assert.equal(result.status, "WAITING_OWNER");
  assert.equal(contexts.length, 3);
  const events = await env.store.readEvents("adaptive-discovery-1");
  const observations = events.filter((event) => event.type === "operation.settled" && event.payload.outcome === "observed");
  assert.equal(observations.length, 2);
  assert.ok(observations.every((event) => event.payload.evidenceRef));
  assert.ok(observations.every((event) => /^[a-f0-9]{64}$/.test(event.payload.evidenceDigest)));
});
