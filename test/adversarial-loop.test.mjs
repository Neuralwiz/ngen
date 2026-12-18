import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createAdversarialFindingController } from "../kernel/adversarial-loop.mjs";
import { createEventArtifactStore, createEventStore, canonicalJson, sha256 } from "../kernel/store.mjs";
import { challengeCompletion, reconstructWorkTimeline } from "../kernel/phantom.mjs";
import { createExploitReceipt } from "../kernel/exploit-receipt.mjs";

const attemptId = "123e4567-e89b-42d3-a456-426614174000";

async function makeStore(t, workId) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-adversarial-loop-"));
  const eventStore = createEventStore(root);
  await eventStore.initialize();
  t.after(() => rm(root, { recursive: true, force: true }));
  const objects = new Map();
  const artifactStore = {
    async putArtifact(input, { mediaType = "application/octet-stream" } = {}) {
      const bytes = Buffer.from(input);
      const digest = sha256(bytes);
      const ref = {
        algorithm: "sha256",
        digest,
        byteLength: bytes.byteLength,
        mediaType,
        storageKey: `memory:${workId}:${digest}`,
      };
      objects.set(ref.storageKey, bytes);
      return ref;
    },
    async getArtifact(ref) {
      const bytes = objects.get(ref.storageKey);
      if (!bytes) throw new Error("artifact_missing");
      return Buffer.from(bytes);
    },
  };
  return createEventArtifactStore({ eventStore, artifactStore });
}

async function makeReceipt(store, workId) {
  const attackSequenceRef = await store.putArtifact(Buffer.from("left,left,right"), {
    mediaType: "application/vnd.ngen.attack-sequence+json",
  });
  const beforeStateRef = await store.putArtifact(Buffer.from("player.x=0"), { mediaType: "text/plain" });
  const afterStateRef = await store.putArtifact(Buffer.from("player.x=999"), { mediaType: "text/plain" });
  const telemetryRef = await store.putArtifact(Buffer.from("fps=0;physics=stalled"), { mediaType: "text/plain" });
  return createExploitReceipt({
    receiptId: "receipt-" + workId,
    workId,
    experimentId: "experiment-" + workId,
    attemptId,
    claimId: "claim-" + workId,
    targetDigest: "a".repeat(64),
    scopeDigest: "b".repeat(64),
    harnessDigest: "c".repeat(64),
    commandDefinitionDigest: "d".repeat(64),
    redRunId: "red-run-" + workId,
    redProducerId: "red-agent-" + workId,
    redTrustDomain: "red-container-domain",
    attackSequenceRef,
    beforeStateRef,
    afterStateRef,
    runtimeEvidenceRefs: [telemetryRef],
    observedFailure: {
      code: "PHYSICS_STALL",
      classification: "physics",
      summary: "Physics stopped while inputs continued.",
    },
    startedAt: 100,
    finishedAt: 200,
  });
}

async function appendVerifiedCompletion(store, workId, digest, key = `attempt-${workId}`) {
  await store.appendEvent({
    workId,
    type: "operation.started",
    payload: { idempotencyKey: key, capability: "fs.patch_cas", proposedSha256: digest },
  });
  await store.appendEvent({
    workId,
    type: "operation.settled",
    payload: { idempotencyKey: key, outcome: "applied", resultSha256: digest },
  });
  await store.appendEvent({
    workId,
    type: "verification.completed",
    payload: {
      idempotencyKey: key,
      verdict: "PASS",
      targetDigest: digest,
      evidenceRefs: [{ algorithm: "sha256", digest: "f".repeat(64), byteLength: 12 }],
    },
  });
  await store.appendEvent({
    workId,
    type: "target.observed",
    payload: { idempotencyKey: key, path: "src/target.mjs", sha256: digest },
  });
  await store.appendEvent({
    workId,
    type: "work.completed",
    payload: { idempotencyKey: key, status: "verified", targetDigest: digest },
  });
}

function decisionContext() {
  return {
    round: 1,
    maxRounds: 5,
    probesUsed: 1,
    maxProbes: 10,
    budgetRemaining: 5,
    repeatedFailureCount: 0,
    maxRepeatedFailures: 3,
    emergencyStop: false,
    scopeViolation: false,
    isolationFailure: false,
  };
}

function fakeGate({ teardownConfirmed = true } = {}) {
  const state = { paused: false, stopped: false, resumed: false, calls: [], verificationRuns: [] };
  return {
    state,
    async cancelActiveAttempt({ reason, mode }) {
      state.calls.push({ reason, mode });
      if (mode === "pause_for_verification") {
        state.paused = true;
        return {
          status: teardownConfirmed ? "cancelled" : "cancellation_unconfirmed",
          containerDestroyed: teardownConfirmed,
          workPaused: true,
        };
      }
      state.stopped = true;
      return {
        status: teardownConfirmed ? "no_active_attempt" : "cancellation_unconfirmed",
        containerDestroyed: teardownConfirmed,
        workStopped: true,
      };
    },
    async resumeAfterAdversarialAdjudication({ decision }) {
      if (!state.paused || !decision.adjudicationReceiptDigest) throw new Error("resume_not_authorized");
      state.paused = false;
      state.resumed = true;
      return true;
    },
    async runVerificationAllowlisted(commandId) {
      state.verificationRuns.push(commandId);
      return { commandId, exitCode: 0 };
    },
  };
}

async function makeVerification(receipt, status) {
  const verifierReceipt = {
    schema: "ngen.verifier-adjudication.v1",
    status,
    claimId: receipt.claimId,
    targetDigest: receipt.targetDigest,
    scopeDigest: receipt.scopeDigest,
    verifierRunId: "verify-run-" + receipt.workId,
    verifierTrustDomain: "verifier-container-domain",
  };
  const verifierReceiptDigest = sha256(Buffer.from(canonicalJson(verifierReceipt)));
  const adjudication = {
    status,
    claimId: receipt.claimId,
    workId: receipt.workId,
    experimentId: receipt.experimentId,
    targetDigest: receipt.targetDigest,
    scopeDigest: receipt.scopeDigest,
    evidenceDigest: receipt.evidenceDigest,
    redRunId: receipt.redRunId,
    redProducerId: receipt.redProducerId,
    redTrustDomain: receipt.redTrustDomain,
    verifierRunId: verifierReceipt.verifierRunId,
    verifierId: "verifier-" + receipt.workId,
    verifierTrustDomain: verifierReceipt.verifierTrustDomain,
  };
  return {
    adjudication,
    verifierReceipt,
    verifyAdjudicationReceipt: async () => ({ status: "passed", receiptDigest: verifierReceiptDigest }),
  };
}

test("adversarial finding controller pauses Red, verifies independently, and resumes only on non-finding", async (t) => {
  const workId = "work-loop-false-positive";
  const store = await makeStore(t, workId);
  const receipt = await makeReceipt(store, workId);
  const gate = fakeGate();
  const verification = await makeVerification(receipt, "false_positive");
  let verifierCalls = 0;
  const controller = createAdversarialFindingController({
    store,
    gate,
    async verifyFinding({ gate: activeGate }) {
      verifierCalls += 1;
      assert.deepEqual(Object.keys(activeGate), ["runVerificationAllowlisted"]);
      assert.equal(typeof activeGate.runAllowlisted, "undefined");
      await activeGate.runVerificationAllowlisted("verify.exploit");
      return {
        adjudication: verification.adjudication,
        verifierReceipt: verification.verifierReceipt,
      };
    },
    verifyAdjudicationReceipt: verification.verifyAdjudicationReceipt,
  });
  const result = await controller.handleExploitReceipt(receipt, decisionContext());
  assert.equal(result.status, "continue_with_new_probe");
  assert.equal(verifierCalls, 1);
  assert.deepEqual(gate.state.verificationRuns, ["verify.exploit"]);
  assert.equal(gate.state.resumed, true);
  assert.equal(gate.state.stopped, false);
  assert.deepEqual(gate.state.calls.map(call => call.mode), ["pause_for_verification"]);
  const timeline = reconstructWorkTimeline({ events: await store.readEvents(workId), workId });
  assert.equal(timeline.summary.findingClaimCount, 1);
  assert.equal(timeline.summary.findingAdjudicatedCount, 1);
  assert.equal(timeline.summary.unresolvedFindings, 0);
  assert.equal(timeline.summary.stopRequestCount, 1);
  assert.equal(timeline.summary.unresolvedStopRequests, 0);
});

test("adversarial finding controller stops the experiment after an independently verified finding", async (t) => {
  const workId = "work-loop-verified";
  const store = await makeStore(t, workId);
  const receipt = await makeReceipt(store, workId);
  const gate = fakeGate();
  const verification = await makeVerification(receipt, "verified_finding");
  const controller = createAdversarialFindingController({
    store,
    gate,
    async verifyFinding({ gate: verifierGate }) {
      assert.deepEqual(Object.keys(verifierGate), ["runVerificationAllowlisted"]);
      await verifierGate.runVerificationAllowlisted("verify.exploit");
      return { adjudication: verification.adjudication, verifierReceipt: verification.verifierReceipt };
    },
    verifyAdjudicationReceipt: verification.verifyAdjudicationReceipt,
  });
  const result = await controller.handleExploitReceipt(receipt, decisionContext());
  assert.equal(result.status, "verified_finding_repair_required", JSON.stringify(result));
  assert.equal(gate.state.stopped, true);
  assert.equal(gate.state.resumed, false);
  assert.deepEqual(gate.state.calls.map(call => call.mode), ["pause_for_verification", "stop_work"]);
  const timeline = reconstructWorkTimeline({ events: await store.readEvents(workId), workId });
  assert.equal(timeline.summary.verifiedUnresolvedFindings, 1);
  assert.equal(timeline.summary.stopRequestCount, 2);
  assert.equal(timeline.summary.unresolvedStopRequests, 0);
});

test("adversarial finding controller never starts independent verification when Red teardown is unconfirmed", async (t) => {
  const workId = "work-loop-no-teardown";
  const store = await makeStore(t, workId);
  const receipt = await makeReceipt(store, workId);
  const gate = fakeGate({ teardownConfirmed: false });
  let verifierCalls = 0;
  const verification = await makeVerification(receipt, "verified_finding");
  const controller = createAdversarialFindingController({
    store,
    gate,
    async verifyFinding() {
      verifierCalls += 1;
      return { adjudication: verification.adjudication, verifierReceipt: verification.verifierReceipt };
    },
    verifyAdjudicationReceipt: verification.verifyAdjudicationReceipt,
  });
  const result = await controller.handleExploitReceipt(receipt, decisionContext());
  assert.equal(result.status, "inconclusive");
  assert.equal(result.stage, "red_teardown");
  assert.equal(verifierCalls, 0);
  const timeline = reconstructWorkTimeline({ events: await store.readEvents(workId), workId });
  assert.equal(timeline.summary.unconfirmedStops, 2);
  await store.appendEvent({
    workId,
    type: "work.completed",
    payload: { status: "verified", targetDigest: receipt.targetDigest },
  });
  const challenge = challengeCompletion({ events: await store.readEvents(workId), workId });
  assert.equal(challenge.verdict, "FAIL");
  assert.equal(challenge.finding, "STOP_ENFORCEMENT_UNCONFIRMED");
});
