import {
  decideAdversarialStop,
  enforceAdversarialStopDecision,
} from "./adversarial-policy.mjs";
import {
  assertExploitReceipt,
  exploitReceiptToFindingClaim,
  recordExploitReceipt,
  recordFindingAdjudication,
} from "./exploit-receipt.mjs";

/**
 * Coordinates the proof/adjudication boundary inside the existing Work gate.
 * It does not schedule probes or create a second journal: Red and verifier
 * execution remain injected adapters, while evidence stays in the canonical
 * Event/Artifact Store.
 */
export function createAdversarialFindingController({
  store,
  gate,
  verifyFinding,
  verifyAdjudicationReceipt,
} = {}) {
  if (!store || typeof store.putArtifact !== "function" ||
      typeof store.getArtifact !== "function" ||
      typeof store.appendEvent !== "function" ||
      typeof store.readEvents !== "function") {
    throw new TypeError("Adversarial finding controller requires the canonical Event/Artifact Store");
  }
  if (!gate || typeof gate.cancelActiveAttempt !== "function" ||
      typeof gate.resumeAfterAdversarialAdjudication !== "function" ||
      typeof gate.runVerificationAllowlisted !== "function") {
    throw new TypeError("Adversarial finding controller requires the existing execution gate");
  }
  if (typeof verifyFinding !== "function" || typeof verifyAdjudicationReceipt !== "function") {
    throw new TypeError("Independent finding and adjudication verifier adapters are required");
  }

  async function stopForIsolation(context, claim, reason) {
    const decision = await decideAdversarialStop({
      workId: context.workId,
      experimentId: context.experimentId,
      targetDigest: context.targetDigest,
      scopeDigest: context.scopeDigest,
      round: context.round,
      maxRounds: context.maxRounds,
      probesUsed: context.probesUsed,
      maxProbes: context.maxProbes,
      budgetRemaining: context.budgetRemaining,
      repeatedFailureCount: context.repeatedFailureCount,
      maxRepeatedFailures: context.maxRepeatedFailures,
      emergencyStop: context.emergencyStop,
      scopeViolation: context.scopeViolation,
      isolationFailure: true,
      claim,
      adjudication: null,
      stopReason: reason,
    });
    const enforcement = await enforceAdversarialStopDecision(decision, gate, { store });
    return Object.freeze({ decision, enforcement });
  }

  async function handleExploitReceipt(receipt, decisionContext) {
    assertExploitReceipt(receipt);
    const context = {
      ...decisionContext,
      workId: receipt.workId,
      experimentId: receipt.experimentId,
      targetDigest: receipt.targetDigest,
      scopeDigest: receipt.scopeDigest,
      emergencyStop: decisionContext?.emergencyStop === true,
      scopeViolation: decisionContext?.scopeViolation === true,
      isolationFailure: decisionContext?.isolationFailure === true,
    };
    const claim = exploitReceiptToFindingClaim(receipt);

    try {
      await recordExploitReceipt(receipt, store);
    } catch (error) {
      const stopped = await stopForIsolation(context, null, "ExploitReceipt persistence or read-back failed");
      return Object.freeze({
        status: "inconclusive",
        stage: "claim_persistence",
        reason: String(error?.message ?? "exploit_receipt_persistence_failed").slice(0, 1_000),
        stop: stopped,
      });
    }

    const pauseDecision = await decideAdversarialStop({
      ...context,
      claim,
      adjudication: null,
    });
    if (pauseDecision.action !== "pause_for_independent_verification") {
      const enforcement = await enforceAdversarialStopDecision(pauseDecision, gate, { store });
      return Object.freeze({
        status: enforcement.processStopped ? "stopped_by_policy" : "inconclusive",
        stage: "pre_adjudication_stop",
        claim,
        decision: pauseDecision,
        enforcement,
      });
    }

    const pauseEnforcement = await enforceAdversarialStopDecision(pauseDecision, gate, { store });
    if (pauseEnforcement.status !== "paused_for_independent_verification" ||
        pauseEnforcement.processStopped !== true || pauseEnforcement.journaled !== true) {
      const escalation = await stopForIsolation(context, claim, "Red teardown could not be confirmed");
      return Object.freeze({
        status: "inconclusive",
        stage: "red_teardown",
        claim,
        decision: pauseDecision,
        enforcement: pauseEnforcement,
        escalation,
      });
    }

    let verification;
    try {
      const verifierGate = Object.freeze({
        runVerificationAllowlisted: (...args) => gate.runVerificationAllowlisted(...args),
      });
      verification = await verifyFinding(Object.freeze({ receipt, claim, gate: verifierGate }));
      if (!verification || !verification.adjudication || !verification.verifierReceipt) {
        throw new Error("Independent verifier returned an incomplete adjudication package");
      }
    } catch (error) {
      const escalation = await stopForIsolation(context, claim, "Independent verification failed or returned incomplete evidence");
      return Object.freeze({
        status: "inconclusive",
        stage: "independent_verification",
        claim,
        reason: String(error?.message ?? "independent_verification_failed").slice(0, 1_000),
        pauseEnforcement,
        escalation,
      });
    }

    try {
      const decision = await decideAdversarialStop({
        ...context,
        claim,
        adjudication: verification.adjudication,
      }, { verifyAdjudicationReceipt });
      await recordFindingAdjudication({
        receipt,
        adjudication: verification.adjudication,
        decision,
        verifierReceipt: verification.verifierReceipt,
        store,
        verifyAdjudicationReceipt,
      });
      const enforcement = await enforceAdversarialStopDecision(decision, gate, { store });
      if (decision.action === "continue_with_new_probe" &&
          enforcement.status === "resumed_after_independent_adjudication" &&
          enforcement.journaled === true) {
        return Object.freeze({
          status: "continue_with_new_probe",
          stage: "adjudicated_non_finding",
          claim,
          adjudication: verification.adjudication,
          decision,
          enforcement,
        });
      }
      if (decision.action === "stop_experiment_verified_finding" &&
          enforcement.status === "stopped" && enforcement.journaled === true) {
        return Object.freeze({
          status: "verified_finding_repair_required",
          stage: "proof_then_stop",
          claim,
          adjudication: verification.adjudication,
          decision,
          enforcement,
        });
      }
      return Object.freeze({
        status: "inconclusive",
        stage: "terminal_adjudication",
        claim,
        adjudication: verification.adjudication,
        decision,
        enforcement,
      });
    } catch (error) {
      const escalation = await stopForIsolation(context, claim, "Adjudication authentication, persistence or enforcement failed");
      return Object.freeze({
        status: "inconclusive",
        stage: "adjudication_integrity",
        claim,
        reason: String(error?.message ?? "adjudication_integrity_failed").slice(0, 1_000),
        escalation,
      });
    }
  }

  return Object.freeze({ handleExploitReceipt });
}
