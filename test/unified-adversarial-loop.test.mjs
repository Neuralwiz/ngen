import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createEventStore, canonicalJson, sha256 } from "../kernel/store.mjs";
import { createExperimentContract } from "../kernel/experiment-contract.mjs";
import { createExploitReceipt } from "../kernel/exploit-receipt.mjs";

const digest = (character) => character.repeat(64);

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-unified-loop-"));
  const store = createEventStore(root);
  await store.initialize();
  t.after(() => rm(root, { recursive: true, force: true }));

  const gate = {
    async cancelActiveAttempt() {
      return { status: "cancelled_and_destroyed", containerDestroyed: true, workPaused: true, workStopped: true };
    },
    async resumeAfterAdversarialAdjudication() { return true; },
    async runVerificationAllowlisted() {
      return { exitCode: 0, timedOut: false, outputTruncated: false };
    },
  };
  return { store, gate };
}

function makeContract() {
  return createExperimentContract({
    workId: "work-unified-1",
    experimentId: "experiment-unified-1",
    targetDigest: digest("a"),
    scope: {
      allowedPaths: ["src"],
      allowedDomains: ["example.com"],
      executionCommandIds: [],
      verificationCommandIds: ["verify.fixture"],
    },
    providers: {
      researchProviderId: "research.fixture",
      executionProviderId: "execution.fixture",
      verificationProviderId: "verification.fixture",
    },
    budgets: {
      maxResearchTasks: 1,
      maxParallelResearchTasks: 1,
      maxExecutionAttempts: 1,
      maxDurationMs: 10_000,
      maxOutputBytes: 1_024,
    },
    holdout: {
      baselineId: "baseline-1",
      candidateId: "candidate-1",
      holdoutId: "holdout-1",
    },
    stopConditions: {
      stopOnScopeViolation: true,
      stopOnIsolationFailure: true,
      stopOnUnknownTeardown: true,
      maxRepeatedFailures: 3,
    },
    createdAt: "2026-12-19T00:00:00.000Z",
  });
}

async function makeReceipt(store, contract, scopeDigest) {
  const put = async (value, mediaType) => store.putArtifact(Buffer.from(value), { mediaType });
  const attackSequenceRef = await put("attack-sequence", "application/json");
  const beforeStateRef = await put("before-state", "application/json");
  const afterStateRef = await put("after-state", "application/json");
  const runtimeEvidenceRef = await put("runtime-evidence", "application/json");
  return createExploitReceipt({
    receiptId: "receipt-1",
    workId: contract.workId,
    experimentId: contract.experimentId,
    attemptId: "123e4567-e89b-42d3-a456-426614174000",
    claimId: "claim-1",
    targetDigest: contract.targetDigest,
    scopeDigest,
    harnessDigest: digest("b"),
    commandDefinitionDigest: digest("c"),
    redRunId: "red-run-1",
    redProducerId: "red-agent-1",
    redTrustDomain: "red-container-1",
    attackSequenceRef,
    beforeStateRef,
    afterStateRef,
    runtimeEvidenceRefs: [runtimeEvidenceRef],
    observedFailure: {
      code: "FIXTURE_FAILURE",
      classification: "integrity",
      summary: "A controlled fixture invariant was violated.",
    },
    startedAt: 1_800_000_000_000,
    finishedAt: 1_800_000_001_000,
  });
}

async function acceptContract(store, contract) {
  const contractArtifact = await store.putArtifact(Buffer.from(canonicalJson(contract)), {
    mediaType: "application/vnd.ngen.experiment-contract+json",
  });
  await store.appendEvent({
    workId: contract.workId,
    type: "work.accepted",
    payload: {
      goal: "exercise the canonical adversarial Work integration",
      experimentContractDigest: contract.digest,
      experimentContractArtifact: contractArtifact,
    },
  });
  await store.appendEvent({
    workId: contract.workId,
    type: "experiment.contract_locked",
    payload: { experimentId: contract.experimentId, contractDigest: contract.digest, targetDigest: contract.targetDigest, artifactDigest: contractArtifact.digest },
  });
}

async function recordProbeStart(store, receipt) {
  await store.appendEvent({
    workId: receipt.workId,
    type: "red.probe_started",
    payload: {
      attemptId: receipt.attemptId,
      redRunId: receipt.redRunId,
      redProducerId: receipt.redProducerId,
      redTrustDomain: receipt.redTrustDomain,
      targetDigest: receipt.targetDigest,
      scopeDigest: receipt.scopeDigest,
      harnessDigest: receipt.harnessDigest,
      commandDefinitionDigest: receipt.commandDefinitionDigest,
    },
  });
}

test("adversarial entrypoint fails closed when independent verifiers are not configured", async (t) => {
  const { store, gate } = await fixture(t);
  const loop = createBootstrapLoop({ store, gate });
  const result = await loop.adversarial.handleExploitReceipt({});
  assert.equal(result.status, "unavailable");
  assert.equal(result.verdict, "INCONCLUSIVE");
});

test("adversarial receipt must match the Work-locked target and scope", async (t) => {
  const { store, gate } = await fixture(t);
  const contract = makeContract();
  await acceptContract(store, contract);
  let verifierCalled = false;
  const loop = createBootstrapLoop({
    store,
    gate,
    verifyFinding: async () => { verifierCalled = true; throw new Error("must not run"); },
    verifyAdjudicationReceipt: async () => ({ status: "passed", receiptDigest: digest("d") }),
  });
  const receipt = await makeReceipt(store, contract, digest("f"));
  await recordProbeStart(store, receipt);
  const result = await loop.adversarial.handleExploitReceipt(receipt, {
    round: 1,
    maxRounds: 3,
    probesUsed: 1,
    maxProbes: 5,
    budgetRemaining: 5_000,
    repeatedFailureCount: 0,
    emergencyStop: false,
    scopeViolation: false,
    isolationFailure: false,
  });
  assert.equal(result.status, "inconclusive");
  assert.equal(result.stage, "contract_binding");
  assert.equal(verifierCalled, false);
});

test("a bound Red claim is paused, independently adjudicated and terminally stopped in the same Work journal", async (t) => {
  const { store, gate } = await fixture(t);
  const contract = makeContract();
  await acceptContract(store, contract);
  const scopeDigest = sha256(canonicalJson(contract.scope));
  const receipt = await makeReceipt(store, contract, scopeDigest);
  await recordProbeStart(store, receipt);
  const verifierReceipt = { schema: "fixture.adjudication.v1", reproduced: true };
  const verifierReceiptDigest = sha256(canonicalJson(verifierReceipt));
  const adjudication = {
    status: "verified_finding",
    claimId: receipt.claimId,
    workId: receipt.workId,
    experimentId: receipt.experimentId,
    targetDigest: receipt.targetDigest,
    scopeDigest: receipt.scopeDigest,
    redRunId: receipt.redRunId,
    redProducerId: receipt.redProducerId,
    redTrustDomain: receipt.redTrustDomain,
    verifierRunId: "verify-run-1",
    verifierId: "independent-verifier-1",
    verifierTrustDomain: "verification-container-1",
    evidenceDigest: digest("e"),
  };
  const loop = createBootstrapLoop({
    store,
    gate,
    verifyFinding: async () => ({ adjudication, verifierReceipt }),
    verifyAdjudicationReceipt: async () => ({ status: "passed", receiptDigest: verifierReceiptDigest }),
  });

  const result = await loop.adversarial.handleExploitReceipt(receipt, {
    round: 1,
    maxRounds: 3,
    probesUsed: 1,
    maxProbes: 5,
    budgetRemaining: 5_000,
    repeatedFailureCount: 0,
    emergencyStop: false,
    scopeViolation: false,
    isolationFailure: false,
  });

  assert.equal(result.status, "verified_finding_repair_required");
  assert.equal(result.stage, "proof_then_stop");
  const events = await store.readEvents(contract.workId);
  assert.equal(events.filter((event) => event.type === "red.finding_claimed").length, 1);
  assert.equal(events.filter((event) => event.type === "red.finding_adjudicated" && event.payload.status === "verified_finding").length, 1);
  assert.equal(events.filter((event) => event.type === "adversarial.stop_enforced" && event.payload.containerDestroyed === true).length, 2);
  assert.equal(events.some((event) => event.type === "work.completed"), false);

  const replay = await loop.adversarial.handleExploitReceipt(receipt, {
    round: 1,
    maxRounds: 3,
    probesUsed: 1,
    maxProbes: 5,
    budgetRemaining: 5_000,
    repeatedFailureCount: 0,
    emergencyStop: false,
    scopeViolation: false,
    isolationFailure: false,
  });
  assert.equal(replay.status, "inconclusive");
  assert.equal(replay.stage, "terminal_stop");
});
