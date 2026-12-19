import { canonicalJson, sha256 } from "./store.mjs";

export const ADVERSARIAL_STOP_POLICY = "ngen/adversarial-stop-policy.v1";

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const ADJUDICATION_STATUSES = new Set(["verified_finding", "not_reproduced", "false_positive", "inconclusive"]);

function assertId(value, label) {
  if (typeof value !== "string" || !ID.test(value)) throw new TypeError(`${label} is invalid`);
}
function assertDigest(value, label) {
  if (typeof value !== "string" || !HASH.test(value)) throw new TypeError(`${label} must be a SHA-256 digest`);
}
function assertCounter(value, label, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new TypeError(`${label} must be a safe integer >= ${min}`);
}
function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function baseDecision(input, fields) {
  const decision = {
    policy: ADVERSARIAL_STOP_POLICY,
    workId: input.workId,
    experimentId: input.experimentId,
    round: input.round,
    probesUsed: input.probesUsed,
    budgetRemaining: input.budgetRemaining,
    targetDigest: input.targetDigest,
    scopeDigest: input.scopeDigest,
    claimDigest: ID.test(input.claim?.claimId ?? "") && HASH.test(input.claim?.evidenceDigest ?? "") ? input.claim.evidenceDigest : null,
    ...fields,
  };
  return Object.freeze({ ...decision, decisionDigest: sha256(canonicalJson(decision)) });
}
function stop(input, action, reason, extra = {}) {
  return baseDecision(input, {
    action, reason,
    stopExperiment: true,
    stopWork: false,
    revokeRunPermit: true,
    requireOwner: false,
    verifiedFinding: false,
    adjudicationReceiptDigest: null,
    claimId: ID.test(input.claim?.claimId ?? "") ? input.claim.claimId : null,
    ...extra,
  });
}
function continueDecision(input, reason, extra = {}) {
  return baseDecision(input, {
    action: "continue_with_new_probe", reason,
    stopExperiment: false,
    stopWork: false,
    revokeRunPermit: false,
    requireOwner: false,
    verifiedFinding: false,
    adjudicationReceiptDigest: null,
    claimId: ID.test(input.claim?.claimId ?? "") ? input.claim.claimId : null,
    ...extra,
  });
}
function stopWork(input, action, reason) {
  return baseDecision(input, {
    action,
    reason: typeof input.stopReason === "string" && input.stopReason.trim() ? input.stopReason.slice(0, 256) : reason,
    stopExperiment: true,
    stopWork: true,
    revokeRunPermit: true,
    requireOwner: action !== "stop_work_emergency",
    verifiedFinding: false,
    adjudicationReceiptDigest: null,
    claimId: ID.test(input.claim?.claimId ?? "") ? input.claim.claimId : null,
  });
}
function validateClaim(claim, input) {
  if (!exactKeys(claim, [
    "claimId", "workId", "experimentId", "targetDigest", "scopeDigest",
    "redRunId", "redProducerId", "redTrustDomain", "evidenceDigest",
  ])) throw new TypeError("Finding claim schema is invalid");
  for (const [key, label] of [
    ["claimId", "claimId"], ["workId", "claim workId"], ["experimentId", "claim experimentId"],
    ["redRunId", "Red run ID"], ["redProducerId", "Red producer ID"], ["redTrustDomain", "Red trust domain"],
  ]) assertId(claim[key], label);
  assertDigest(claim.targetDigest, "claim targetDigest");
  assertDigest(claim.scopeDigest, "claim scopeDigest");
  assertDigest(claim.evidenceDigest, "claim evidenceDigest");
  if (claim.workId !== input.workId || claim.experimentId !== input.experimentId ||
      claim.targetDigest !== input.targetDigest || claim.scopeDigest !== input.scopeDigest) {
    throw new Error("Finding claim is not bound to the active Work, experiment, target and scope");
  }
}
function validateAdjudication(adjudication, claim) {
  if (!exactKeys(adjudication, [
    "status", "claimId", "workId", "experimentId", "targetDigest", "scopeDigest",
    "redRunId", "redProducerId", "redTrustDomain", "verifierRunId", "verifierId",
    "verifierTrustDomain", "evidenceDigest",
  ])) throw new TypeError("Independent adjudication schema is invalid");
  if (!ADJUDICATION_STATUSES.has(adjudication.status)) throw new TypeError("Independent adjudication status is invalid");
  for (const [key, label] of [
    ["claimId", "adjudication claimId"], ["workId", "adjudication workId"],
    ["experimentId", "adjudication experimentId"], ["redRunId", "adjudication Red run ID"],
    ["redProducerId", "adjudication Red producer ID"], ["redTrustDomain", "adjudication Red trust domain"],
    ["verifierRunId", "verifier run ID"], ["verifierId", "verifier ID"],
    ["verifierTrustDomain", "verifier trust domain"],
  ]) assertId(adjudication[key], label);
  assertDigest(adjudication.targetDigest, "adjudication targetDigest");
  assertDigest(adjudication.scopeDigest, "adjudication scopeDigest");
  assertDigest(adjudication.evidenceDigest, "adjudication evidenceDigest");
  for (const key of ["claimId", "workId", "experimentId", "targetDigest", "scopeDigest", "redRunId", "redProducerId", "redTrustDomain"]) {
    if (adjudication[key] !== claim[key]) throw new Error(`Independent adjudication does not match finding claim: ${key}`);
  }
  if (adjudication.verifierRunId === claim.redRunId ||
      adjudication.verifierId === claim.redProducerId ||
      adjudication.verifierTrustDomain === claim.redTrustDomain) {
    throw new Error("Finding reproduction must use a distinct run, producer and trust domain");
  }
}

/**
 * Decide whether an adversarial experiment may continue.
 *
 * A Red Team claim only pauses the experiment; it cannot establish a finding.
 * Any adjudication must be authenticated by the trusted verifier adapter passed
 * in options. A SHA-256 digest or a model-supplied status is not authentication.
 */
export async function decideAdversarialStop(input, { verifyAdjudicationReceipt } = {}) {
  const requiredInputKeys = [
    "workId", "experimentId", "targetDigest", "scopeDigest", "round", "maxRounds",
    "probesUsed", "maxProbes", "budgetRemaining", "repeatedFailureCount",
    "maxRepeatedFailures", "emergencyStop", "scopeViolation", "isolationFailure",
    "claim", "adjudication",
  ];
  if (!exactKeys(input, requiredInputKeys) &&
      !exactKeys(input, [...requiredInputKeys, "stopReason"])) {
    throw new TypeError("Adversarial stop input schema is invalid");
  }
  if (input.stopReason !== undefined &&
      (typeof input.stopReason !== "string" || !input.stopReason.trim() || input.stopReason.length > 256)) {
    throw new TypeError("Adversarial stop reason must be a non-empty bounded string");
  }
  assertId(input.workId, "workId");
  assertId(input.experimentId, "experimentId");
  assertDigest(input.targetDigest, "targetDigest");
  assertDigest(input.scopeDigest, "scopeDigest");
  for (const [key, min] of [["round", 1], ["maxRounds", 1], ["probesUsed", 0], ["maxProbes", 1],
    ["budgetRemaining", 0], ["repeatedFailureCount", 0], ["maxRepeatedFailures", 1]]) {
    assertCounter(input[key], key, min);
  }
  if (input.round > input.maxRounds || input.probesUsed > input.maxProbes) {
    throw new TypeError("Adversarial counters exceed their locked limits");
  }
  for (const key of ["emergencyStop", "scopeViolation", "isolationFailure"]) {
    if (typeof input[key] !== "boolean") throw new TypeError(`${key} must be boolean`);
  }

  // Safety stops take precedence over claim parsing or model-supplied evidence.
  if (input.emergencyStop) return stopWork(input, "stop_work_emergency", "Emergency stop requested");
  if (input.scopeViolation) return stopWork(input, "stop_work_scope_violation", "Authorized scope boundary was crossed");
  if (input.isolationFailure) return stopWork(input, "stop_work_isolation_failure", "Execution isolation could not be established or retained");

  if (input.claim !== null) validateClaim(input.claim, input);
  if (input.adjudication !== null && input.claim === null) {
    throw new TypeError("An independent adjudication requires its Red Team finding claim");
  }
  if (input.claim && input.adjudication === null) {
    return stop(input, "pause_for_independent_verification", "Red Team claim received; stop probing until an independent verifier adjudicates it");
  }

  if (input.adjudication) {
    let adjudicationValid = false;
    let verifierReceiptDigest = null;
    try {
      validateAdjudication(input.adjudication, input.claim);
      if (typeof verifyAdjudicationReceipt === "function") {
        const verified = await verifyAdjudicationReceipt(input.adjudication, input.claim);
        if (verified?.status === "passed" && HASH.test(verified.receiptDigest ?? "")) {
          adjudicationValid = true;
          verifierReceiptDigest = verified.receiptDigest;
        }
      }
    } catch {
      adjudicationValid = false;
    }
    if (!adjudicationValid) {
      return stop(input, "stop_experiment_inconclusive", "Independent adjudication could not be authenticated and bound to the finding", {
        requireOwner: true,
      });
    }
    if (input.adjudication.status === "verified_finding") {
      return stop(input, "stop_experiment_verified_finding", "Independent verifier reproduced the finding; stop this experiment immediately", {
        verifiedFinding: true,
        adjudicationReceiptDigest: verifierReceiptDigest ?? input.adjudication.evidenceDigest,
      });
    }
    if (input.adjudication.status === "inconclusive") {
      return stop(input, "stop_experiment_inconclusive", "Independent verifier could not establish or reject the finding", {
        requireOwner: true,
        adjudicationReceiptDigest: verifierReceiptDigest ?? input.adjudication.evidenceDigest,
      });
    }
    if (input.budgetRemaining <= 0) return stop(input, "stop_experiment_budget_exhausted", "Adversarial experiment budget exhausted", { requireOwner: true });
    if (input.probesUsed >= input.maxProbes || input.round >= input.maxRounds) {
      return stop(input, "stop_experiment_round_limit", "Adversarial round or probe limit reached", { requireOwner: true });
    }
    if (input.repeatedFailureCount >= input.maxRepeatedFailures) {
      return stop(input, "stop_experiment_stagnation", "Repeated failure fingerprint reached the no-progress limit", { requireOwner: true });
    }
    return continueDecision(input, input.adjudication.status === "false_positive"
      ? "Independent verifier rejected the claim as a false positive"
      : "Independent verifier did not reproduce the claim", {
      adjudicationReceiptDigest: verifierReceiptDigest,
    });
  }

  if (input.budgetRemaining <= 0) return stop(input, "stop_experiment_budget_exhausted", "Adversarial experiment budget exhausted", { requireOwner: true });
  if (input.probesUsed >= input.maxProbes || input.round >= input.maxRounds) {
    return stop(input, "stop_experiment_round_limit", "Adversarial round or probe limit reached", { requireOwner: true });
  }
  if (input.repeatedFailureCount >= input.maxRepeatedFailures) {
    return stop(input, "stop_experiment_stagnation", "Repeated failure fingerprint reached the no-progress limit", { requireOwner: true });
  }
  return continueDecision(input, "No verified stop condition; continue within the existing locked budget");
}

export function assertAdversarialStopDecision(decision) {
  if (!decision || typeof decision !== "object" || decision.policy !== ADVERSARIAL_STOP_POLICY ||
      typeof decision.decisionDigest !== "string" || !HASH.test(decision.decisionDigest)) {
    throw new TypeError("Invalid adversarial stop decision");
  }
  const { decisionDigest, ...body } = decision;
  if (sha256(canonicalJson(body)) !== decisionDigest) throw new Error("Adversarial stop decision digest mismatch");
  if (decision.claimId === null && decision.claimDigest !== null) {
    throw new Error("A stop decision without a finding claim cannot carry a claim digest");
  }
  if (decision.claimId !== null &&
      (!ID.test(decision.claimId) || !HASH.test(decision.claimDigest ?? ""))) {
    throw new Error("A stop decision claim must be bound to the exact claim evidence digest");
  }
  if (decision.action === "stop_experiment_verified_finding" && decision.verifiedFinding !== true) {
    throw new Error("Verified-finding stop action must carry an independently verified finding");
  }
  if (decision.action === "continue_with_new_probe" && decision.claimId !== null &&
      !HASH.test(decision.adjudicationReceiptDigest ?? "")) {
    throw new Error("A resumed Red probe requires a trusted adjudication receipt digest");
  }
  if (decision.verifiedFinding && (
    decision.action !== "stop_experiment_verified_finding" ||
    decision.stopExperiment !== true || decision.revokeRunPermit !== true ||
    decision.stopWork !== false || !HASH.test(decision.adjudicationReceiptDigest ?? "")
  )) throw new Error("Verified finding stop invariants are invalid");
  if (decision.stopWork && (!decision.stopExperiment || !decision.revokeRunPermit || !decision.action.startsWith("stop_work_"))) {
    throw new Error("Work stop must also stop the experiment and revoke its run permit");
  }
  if (decision.action === "continue_with_new_probe" &&
      (decision.stopExperiment || decision.stopWork || decision.revokeRunPermit || decision.verifiedFinding)) {
    throw new Error("Continue decision contains terminal stop flags");
  }
  if (decision.action === "pause_for_independent_verification" &&
      (!decision.stopExperiment || !decision.revokeRunPermit || decision.verifiedFinding || !decision.claimId)) {
    throw new Error("Pending adjudication must stop the current experiment and revoke its run permit");
  }
  if (decision.stopExperiment && !decision.revokeRunPermit) {
    throw new Error("Stopped experiment must revoke its run permit");
  }
  return decision;
}

export function assertAdversarialExperimentMayContinue(decision) {
  assertAdversarialStopDecision(decision);
  if (decision.stopExperiment || decision.stopWork || decision.revokeRunPermit) {
    throw new Error(`Adversarial experiment cannot continue after ${decision.reason}`);
  }
  return true;
}


/**
 * Enforce a terminal policy decision through the existing execution gate.
 * The gate stops accepting operations before it calls the provider's idempotent
 * cancellation endpoint. A failed teardown remains INCONCLUSIVE.
 */
export async function enforceAdversarialStopDecision(decision, gate, { store } = {}) {
  assertAdversarialStopDecision(decision);
  const appendOnce = async (type, payload) => {
    if (!store || typeof store.readEvents !== "function" || typeof store.appendEvent !== "function") return false;
    const events = await store.readEvents(decision.workId);
    const matches = events.filter((event) =>
      event.type === type && event.payload?.decisionDigest === decision.decisionDigest
    );
    if (matches.length > 1) return false;
    if (matches.length === 1) {
      return canonicalJson(matches[0].payload) === canonicalJson(payload);
    }
    await store.appendEvent({ workId: decision.workId, type, payload });
    return true;
  };

  if (!decision.stopExperiment && !decision.stopWork) {
    const resumed = decision.adjudicationReceiptDigest &&
      typeof gate?.resumeAfterAdversarialAdjudication === "function"
      ? await gate.resumeAfterAdversarialAdjudication({ decision })
      : false;
    let journaled = false;
    if (resumed) {
      try {
        journaled = await appendOnce("adversarial.resume_authorized", {
          decisionDigest: decision.decisionDigest,
          decision,
          claimId: decision.claimId,
          adjudicationReceiptDigest: decision.adjudicationReceiptDigest,
        });
      } catch { journaled = false; }
    }
    return Object.freeze({
      status: resumed ? "resumed_after_independent_adjudication" : "continue",
      stopApplied: false,
      processStopped: false,
      decisionDigest: decision.decisionDigest,
      journaled,
    });
  }
  if (!gate || typeof gate.cancelActiveAttempt !== "function") {
    throw new Error("Adversarial stop cannot be enforced: execution gate cancellation is unavailable");
  }

  let requestJournaled = false;
  try {
    requestJournaled = await appendOnce("adversarial.stop_requested", {
      decisionDigest: decision.decisionDigest,
      decision,
      action: decision.action,
      claimId: decision.claimId,
      targetDigest: decision.targetDigest,
      scopeDigest: decision.scopeDigest,
      reason: decision.reason,
    });
  } catch { requestJournaled = false; }

  const pauseForVerifier = decision.action === "pause_for_independent_verification";
  const cancellation = await gate.cancelActiveAttempt({
    reason: decision.reason,
    mode: pauseForVerifier ? "pause_for_verification" : "stop_work",
  });
  const processStopped = cancellation?.containerDestroyed === true;
  const outcomeUnknown = cancellation?.status === "stopped_outcome_unknown";
  const status = !processStopped ? "inconclusive" :
    pauseForVerifier ? "paused_for_independent_verification" :
    outcomeUnknown ? "stopped_outcome_unknown" : "stopped";
  let resultJournaled = false;
  try {
    resultJournaled = await appendOnce("adversarial.stop_enforced", {
      decisionDigest: decision.decisionDigest,
      status,
      cancellationStatus: cancellation?.status ?? "unknown",
      containerDestroyed: processStopped,
      outcomeUnknown,
    });
  } catch { resultJournaled = false; }
  return Object.freeze({
    status,
    stopApplied: cancellation?.workStopped === true || cancellation?.workPaused === true,
    processStopped,
    outcomeUnknown,
    decisionDigest: decision.decisionDigest,
    cancellation,
    journaled: requestJournaled && resultJournaled,
  });
}
