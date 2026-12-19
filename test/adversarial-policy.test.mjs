import assert from "node:assert/strict";
import test from "node:test";
import {
  decideAdversarialStop,
  assertAdversarialStopDecision,
  assertAdversarialExperimentMayContinue,
  enforceAdversarialStopDecision,
} from "../kernel/adversarial-policy.mjs";

const digest = (char) => char.repeat(64);
const base = () => ({
  workId: "work-1",
  experimentId: "experiment-1",
  targetDigest: digest("a"),
  scopeDigest: digest("b"),
  round: 1,
  maxRounds: 5,
  probesUsed: 1,
  maxProbes: 20,
  budgetRemaining: 10,
  repeatedFailureCount: 0,
  maxRepeatedFailures: 3,
  emergencyStop: false,
  scopeViolation: false,
  isolationFailure: false,
  claim: null,
  adjudication: null,
});
const claim = () => ({
  claimId: "claim-1",
  workId: "work-1",
  experimentId: "experiment-1",
  targetDigest: digest("a"),
  scopeDigest: digest("b"),
  redRunId: "red-run-1",
  redProducerId: "red-agent-1",
  redTrustDomain: "red-container-domain",
  evidenceDigest: digest("c"),
});
const adjudication = (status = "verified_finding") => ({
  status,
  claimId: "claim-1",
  workId: "work-1",
  experimentId: "experiment-1",
  targetDigest: digest("a"),
  scopeDigest: digest("b"),
  redRunId: "red-run-1",
  redProducerId: "red-agent-1",
  redTrustDomain: "red-container-domain",
  verifierRunId: "verify-run-1",
  verifierId: "verifier-1",
  verifierTrustDomain: "verifier-container-domain",
  evidenceDigest: digest("d"),
});
const trustedVerifier = async () => ({ status: "passed", receiptDigest: digest("e") });

test("continues only within the already locked scope and budget", async () => {
  const decision = await decideAdversarialStop(base());
  assert.equal(decision.action, "continue_with_new_probe");
  assert.equal(assertAdversarialExperimentMayContinue(decision), true);
  assert.equal(assertAdversarialStopDecision(decision).stopExperiment, false);
});

test("a Red claim pauses the current experiment before any further probing", async () => {
  const input = base();
  input.claim = claim();
  const decision = await decideAdversarialStop(input);
  assert.equal(decision.action, "pause_for_independent_verification");
  assert.equal(decision.stopExperiment, true);
  assert.equal(decision.revokeRunPermit, true);
  assert.equal(decision.verifiedFinding, false);
  assert.throws(() => assertAdversarialExperimentMayContinue(decision), /cannot continue/i);
});

test("a verified finding requires a trusted independent verifier and stops only the current experiment", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication();
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  assert.equal(decision.action, "stop_experiment_verified_finding");
  assert.equal(decision.verifiedFinding, true);
  assert.equal(decision.stopExperiment, true);
  assert.equal(decision.stopWork, false);
  assert.equal(decision.revokeRunPermit, true);
  assert.equal(decision.adjudicationReceiptDigest, digest("e"));
  assert.equal(assertAdversarialStopDecision(decision).verifiedFinding, true);
});

test("a model-supplied adjudication without a trusted verifier is inconclusive, never proof", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication();
  const decision = await decideAdversarialStop(input);
  assert.equal(decision.action, "stop_experiment_inconclusive");
  assert.equal(decision.verifiedFinding, false);
  assert.equal(decision.requireOwner, true);
});

test("the verifier must have a distinct run, producer and trust domain", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = { ...adjudication(), verifierRunId: "red-run-1" };
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  assert.equal(decision.action, "stop_experiment_inconclusive");
  assert.equal(decision.verifiedFinding, false);
});

test("emergency, scope and isolation stops override ordinary continuation", async () => {
  for (const [field, action] of [
    ["emergencyStop", "stop_work_emergency"],
    ["scopeViolation", "stop_work_scope_violation"],
    ["isolationFailure", "stop_work_isolation_failure"],
  ]) {
    const input = base();
    input[field] = true;
    const decision = await decideAdversarialStop(input);
    assert.equal(decision.action, action);
    assert.equal(decision.stopWork, true);
    assert.equal(decision.revokeRunPermit, true);
  }
});

test("budget, round and repeated-failure limits stop the experiment", async () => {
  const cases = [
    [{ budgetRemaining: 0 }, "stop_experiment_budget_exhausted"],
    [{ probesUsed: 20 }, "stop_experiment_round_limit"],
    [{ round: 5 }, "stop_experiment_round_limit"],
    [{ repeatedFailureCount: 3 }, "stop_experiment_stagnation"],
  ];
  for (const [overrides, action] of cases) {
    const decision = await decideAdversarialStop({ ...base(), ...overrides });
    assert.equal(decision.action, action);
    assert.equal(decision.stopExperiment, true);
  }
});

test("a verified non-reproduction permits a fresh probe only within the same budget", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication("not_reproduced");
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  assert.equal(decision.action, "continue_with_new_probe");
  assert.equal(decision.verifiedFinding, false);
  assert.equal(assertAdversarialExperimentMayContinue(decision), true);
});

test("adjudication bound to a different candidate or scope fails closed", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = { ...adjudication(), scopeDigest: digest("f") };
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  assert.equal(decision.action, "stop_experiment_inconclusive");
  assert.equal(decision.verifiedFinding, false);
});

test("decision digest tampering is rejected", async () => {
  const decision = await decideAdversarialStop(base());
  assert.throws(() => assertAdversarialStopDecision({ ...decision, reason: "tampered" }), /digest mismatch/i);
});


test("a non-reproduction cannot override the repeated-failure stop limit", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication("not_reproduced");
  input.repeatedFailureCount = input.maxRepeatedFailures;
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  assert.equal(decision.action, "stop_experiment_stagnation");
  assert.equal(decision.stopExperiment, true);
});


test("verified stop decision revokes the active gate and confirms provider teardown", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication();
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  let calls = 0;
  const enforced = await enforceAdversarialStopDecision(decision, {
    async cancelActiveAttempt({ reason }) {
      calls += 1;
      assert.match(reason, /independent verifier reproduced/i);
      return { status: "cancelled", containerDestroyed: true, workStopped: true };
    },
  });
  assert.equal(calls, 1);
  assert.equal(enforced.status, "stopped");
  assert.equal(enforced.stopApplied, true);
  assert.equal(enforced.processStopped, true);
});

test("stop enforcement never reports success when provider teardown is unconfirmed", async () => {
  const input = base();
  input.claim = claim();
  const decision = await decideAdversarialStop(input);
  const enforced = await enforceAdversarialStopDecision(decision, {
    async cancelActiveAttempt() {
      return { status: "cancellation_unconfirmed", containerDestroyed: false, workStopped: true };
    },
  });
  assert.equal(enforced.status, "inconclusive");
  assert.equal(enforced.stopApplied, true);
  assert.equal(enforced.processStopped, false);
});

test("a stopped process with an unknown prior outcome is not promoted to a clean cancellation", async () => {
  const input = base();
  input.claim = claim();
  const decision = await decideAdversarialStop(input);
  const enforced = await enforceAdversarialStopDecision(decision, {
    async cancelActiveAttempt() {
      return { status: "stopped_outcome_unknown", containerDestroyed: true, workStopped: true };
    },
  });
  assert.equal(enforced.status, "paused_for_independent_verification");
  assert.equal(enforced.processStopped, true);
  assert.equal(enforced.outcomeUnknown, true);
});

test("a continuation decision does not invoke provider cancellation", async () => {
  const decision = await decideAdversarialStop(base());
  let calls = 0;
  const enforced = await enforceAdversarialStopDecision(decision, {
    async cancelActiveAttempt() { calls += 1; },
  });
  assert.equal(enforced.status, "continue");
  assert.equal(calls, 0);
});


test("authenticated non-finding adjudication resumes only the paused Red gate", async () => {
  const input = base();
  input.claim = claim();
  input.adjudication = adjudication("false_positive");
  const decision = await decideAdversarialStop(input, { verifyAdjudicationReceipt: trustedVerifier });
  let resumed = false;
  const enforced = await enforceAdversarialStopDecision(decision, {
    async resumeAfterAdversarialAdjudication({ decision: supplied }) {
      assert.equal(supplied.decisionDigest, decision.decisionDigest);
      resumed = true;
      return true;
    },
  });
  assert.equal(resumed, true);
  assert.equal(enforced.status, "resumed_after_independent_adjudication");
});


test("stop enforcement journals intent before cancellation and outcome after it", async () => {
  const input = base();
  input.claim = claim();
  const decision = await decideAdversarialStop(input);
  const events = [];
  const store = {
    async readEvents(workId) { return events.filter(event => event.workId === workId); },
    async appendEvent(event) { events.push(event); return event; },
  };
  const enforced = await enforceAdversarialStopDecision(decision, {
    async cancelActiveAttempt() {
      assert.equal(events[0].type, "adversarial.stop_requested");
      return { status: "paused_for_independent_verification", containerDestroyed: true, workPaused: true };
    },
  }, { store });
  assert.equal(enforced.journaled, true);
  assert.deepEqual(events.map(event => event.type), [
    "adversarial.stop_requested",
    "adversarial.stop_enforced",
  ]);
  assert.equal(events[0].payload.decisionDigest, decision.decisionDigest);
  assert.equal(events[1].payload.containerDestroyed, true);
});
