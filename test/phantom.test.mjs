import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createEventStore } from "../kernel/store.mjs";
import { challengeCompletion, createPhantomObserver, reconstructWorkTimeline } from "../kernel/phantom.mjs";

async function makeStore(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-phantom-"));
  const store = createEventStore(root);
  await store.initialize();
  t.after(() => rm(root, { recursive: true, force: true }));
  return store;
}

async function appendVerifiedCompletion(store, workId, digest, key = `attempt-${workId}`, verifierVerdict = "PASS") {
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
      verdict: verifierVerdict,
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

test("PHANTOM reconstructs a deterministic timeline from the canonical journal", async (t) => {
  const store = await makeStore(t);
  await store.appendEvent({ workId: "work-a", type: "work.accepted", payload: { goal: "test" } });
  await store.appendEvent({ workId: "work-b", type: "work.accepted", payload: { goal: "other" } });
  await store.appendEvent({ workId: "work-a", type: "work.transition", payload: { state: "OBSERVE" } });
  const events = await store.readEvents();
  const first = reconstructWorkTimeline({ events, workId: "work-a" });
  const second = reconstructWorkTimeline({ events, workId: "work-a" });
  assert.equal(first.projectionDigest, second.projectionDigest);
  assert.equal(first.summary.eventCount, 2);
  assert.equal(first.summary.latestState, "OBSERVE");
  assert.equal(first.summary.coverage, "INSTRUMENTED_JOURNAL_ONLY");
  assert.equal("goal" in first.timeline[0].payload, false);
  assert.ok(first.timeline[0].payloadDigest);
  assert.equal(Object.isFrozen(first.timeline), true);
});

test("PHANTOM detects tampering in the source journal before projecting", async (t) => {
  const store = await makeStore(t);
  await store.appendEvent({ workId: "work-a", type: "work.accepted", payload: { goal: "test" } });
  const events = await store.readEvents();
  events[0].payload.goal = "rewritten";
  assert.throws(() => reconstructWorkTimeline({ events, workId: "work-a" }), /hash mismatch/i);
});

test("PHANTOM marks legacy completion without operation identity as UNKNOWN", async (t) => {
  const store = await makeStore(t);
  await store.appendEvent({ workId: "work-a", type: "work.completed", payload: { status: "verified", targetDigest: "a".repeat(64), evidenceRefs: [] } });
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a", observedTargetDigest: "a".repeat(64) });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "UNKNOWN");
});

test("PHANTOM distinguishes completion-time observation from a fresh current-state observation", async (t) => {
  const store = await makeStore(t);
  const digest = "b".repeat(64);
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_AT_COMPLETION");
  assert.equal(result.observedAtCompletionDigest, digest);
});

test("PHANTOM detects current-state drift against a historical verified digest", async (t) => {
  const store = await makeStore(t);
  const digest = "c".repeat(64);
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a", observedTargetDigest: "d".repeat(64) });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "DIVERGENCE");
});

test("PHANTOM reports consistency without taking verifier PASS authority", async (t) => {
  const store = await makeStore(t);
  const digest = "e".repeat(64);
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a", observedTargetDigest: digest });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_WITH_OBSERVATION");
});


test("PHANTOM observer reads the existing store without exposing mutation methods", async (t) => {
  const store = await makeStore(t);
  await store.appendEvent({ workId: "observer-1", type: "work.accepted", payload: { goal: "private task text" } });
  const observer = createPhantomObserver({ store });
  const result = await observer.inspectWork({ workId: "observer-1" });
  assert.equal(result.timeline.summary.eventCount, 1);
  assert.equal(result.challenge.verdict, "INCONCLUSIVE");
  assert.equal("appendEvent" in observer, false);
  assert.equal("run" in observer, false);
  assert.equal("goal" in result.timeline.timeline[0].payload, false);
});

test("PHANTOM refuses to issue PASS even when its journal challenge is consistent", async (t) => {
  const store = await makeStore(t);
  const digest = "9".repeat(64);
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({
    events: await store.readEvents(),
    workId: "work-a",
    observedTargetDigest: digest,
  });
  assert.equal(result.finding, "CONSISTENT_WITH_OBSERVATION");
  assert.equal(result.verdict, "INCONCLUSIVE");
});

test("PHANTOM reports unmatched and duplicate operation receipts as anomalies", async (t) => {
  const store = await makeStore(t);
  await store.appendEvent({
    workId: "work-a",
    type: "operation.started",
    payload: { idempotencyKey: "same-key" },
  });
  await store.appendEvent({
    workId: "work-a",
    type: "operation.started",
    payload: { idempotencyKey: "same-key" },
  });
  await store.appendEvent({
    workId: "work-a",
    type: "operation.settled",
    payload: { idempotencyKey: "same-key", outcome: "applied" },
  });
  const result = reconstructWorkTimeline({
    events: await store.readEvents(),
    workId: "work-a",
  });
  assert.equal(result.summary.unresolvedOperations, 2);
  assert.equal(result.summary.operationAnomalies, 1);
});

test("PHANTOM rejects completion backed by a non-PASS verifier receipt", async (t) => {
  const store = await makeStore(t);
  const digest = "8".repeat(64);
  await appendVerifiedCompletion(store, "work-a", digest, undefined, "FAIL");
  const result = challengeCompletion({
    events: await store.readEvents(),
    workId: "work-a",
    observedTargetDigest: digest,
  });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "DIVERGENCE");
});

test("PHANTOM requires a post-verification target observation before completion is consistent", async (t) => {
  const store = await makeStore(t);
  const digest = "7".repeat(64);
  const key = "attempt-without-observation";
  await store.appendEvent({
    workId: "work-a",
    type: "operation.started",
    payload: { idempotencyKey: key, proposedSha256: digest },
  });
  await store.appendEvent({
    workId: "work-a",
    type: "operation.settled",
    payload: { idempotencyKey: key, outcome: "applied", resultSha256: digest },
  });
  await store.appendEvent({
    workId: "work-a",
    type: "verification.completed",
    payload: {
      idempotencyKey: key,
      verdict: "PASS",
      targetDigest: digest,
      evidenceRefs: [{ algorithm: "sha256", digest: "f".repeat(64), byteLength: 12 }],
    },
  });
  await store.appendEvent({
    workId: "work-a",
    type: "work.completed",
    payload: { idempotencyKey: key, status: "verified", targetDigest: digest },
  });
  const result = challengeCompletion({
    events: await store.readEvents(),
    workId: "work-a",
    observedTargetDigest: digest,
  });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "UNKNOWN");
});


async function appendFindingClaim(store, workId, targetDigest, scopeDigest, claimId = "claim-1") {
  await store.appendEvent({
    workId,
    type: "red.finding_claimed",
    payload: { claimId, receiptDigest: "a".repeat(64), claimDigest: "a".repeat(64), targetDigest, scopeDigest,
      redRunId: "red-run-1", redProducerId: "red-agent-1", redTrustDomain: "red-container-domain" },
  });
}
async function appendFindingAdjudication(store, workId, targetDigest, scopeDigest, status = "verified_finding", claimId = "claim-1") {
  await store.appendEvent({
    workId,
    type: "red.finding_adjudicated",
    payload: { claimId, status, verifierReceiptDigest: "b".repeat(64), targetDigest, scopeDigest,
      verifierRunId: "verify-run-1", verifierId: "verifier-1", verifierTrustDomain: "verifier-container-domain" },
  });
}
async function appendFindingResolution(store, workId, repairedTargetDigest, claimId = "claim-1") {
  await store.appendEvent({
    workId,
    type: "red.finding_resolved",
    payload: { claimId, regressionReceiptDigest: "c".repeat(64), repairedTargetDigest,
      verifierRunId: "verify-run-2", verifierId: "verifier-2", verifierTrustDomain: "verifier-container-domain" },
  });
}

test("PHANTOM blocks completion while a Red finding claim is unadjudicated", async (t) => {
  const store = await makeStore(t);
  const digest = "1".repeat(64), scope = "2".repeat(64);
  await appendFindingClaim(store, "work-a", digest, scope);
  await appendVerifiedCompletion(store, "work-a", digest);
  const events = await store.readEvents();
  const timeline = reconstructWorkTimeline({ events, workId: "work-a" });
  assert.equal(timeline.summary.findingClaimCount, 1);
  assert.equal(timeline.summary.unresolvedFindings, 1);
  const result = challengeCompletion({ events, workId: "work-a", observedTargetDigest: digest });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "UNADJUDICATED_FINDING");
});

test("PHANTOM blocks completion while an independently verified finding remains unrepaired", async (t) => {
  const store = await makeStore(t);
  const digest = "3".repeat(64), scope = "4".repeat(64);
  await appendFindingClaim(store, "work-a", digest, scope);
  await appendFindingAdjudication(store, "work-a", digest, scope, "verified_finding");
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a", observedTargetDigest: digest });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "UNRESOLVED_VERIFIED_FINDING");
});

test("PHANTOM accepts a verified finding lifecycle only after a later regression resolution", async (t) => {
  const store = await makeStore(t);
  const digest = "5".repeat(64), scope = "6".repeat(64), repaired = "7".repeat(64);
  await appendFindingClaim(store, "work-a", digest, scope);
  await appendFindingAdjudication(store, "work-a", digest, scope, "verified_finding");
  await appendFindingResolution(store, "work-a", repaired);
  await appendVerifiedCompletion(store, "work-a", repaired);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_AT_COMPLETION");
});

test("PHANTOM closes a finding only after a bound non-reproduction or false-positive adjudication", async (t) => {
  const store = await makeStore(t);
  const digest = "8".repeat(64), scope = "9".repeat(64);
  await appendFindingClaim(store, "work-a", digest, scope);
  await appendFindingAdjudication(store, "work-a", digest, scope, "false_positive");
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_AT_COMPLETION");
});

test("PHANTOM rejects adjudication bound to a different target or scope", async (t) => {
  const store = await makeStore(t);
  const digest = "a".repeat(64), scope = "b".repeat(64);
  await appendFindingClaim(store, "work-a", digest, scope);
  await appendFindingAdjudication(store, "work-a", digest, "c".repeat(64), "not_reproduced");
  await appendVerifiedCompletion(store, "work-a", digest);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "FINDING_EVIDENCE_DIVERGENCE");
});


test("PHANTOM requires every finding regression receipt to bind the final candidate", async (t) => {
  const store = await makeStore(t);
  const original = "1".repeat(64), scope = "2".repeat(64);
  await appendFindingClaim(store, "work-a", original, scope);
  await appendFindingAdjudication(store, "work-a", original, scope, "verified_finding");
  await appendFindingResolution(store, "work-a", "3".repeat(64));
  await appendVerifiedCompletion(store, "work-a", "4".repeat(64));
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "FINDING_EVIDENCE_DIVERGENCE");
});


async function appendStopRequest(store, workId, decisionDigest, action, claimId = null, targetDigest = "1".repeat(64), scopeDigest = "2".repeat(64)) {
  await store.appendEvent({
    workId,
    type: "adversarial.stop_requested",
    payload: {
      decisionDigest,
      action,
      claimId,
      targetDigest,
      scopeDigest,
      reason: "independent proof stop",
    },
  });
}
async function appendStopEnforced(store, workId, decisionDigest, {
  status = "stopped",
  cancellationStatus = "cancelled",
  containerDestroyed = true,
  outcomeUnknown = false,
} = {}) {
  await store.appendEvent({
    workId,
    type: "adversarial.stop_enforced",
    payload: { decisionDigest, status, cancellationStatus, containerDestroyed, outcomeUnknown },
  });
}
async function appendResumeAuthorized(store, workId, decisionDigest, claimId, adjudicationReceiptDigest) {
  await store.appendEvent({
    workId,
    type: "adversarial.resume_authorized",
    payload: { decisionDigest, claimId, adjudicationReceiptDigest },
  });
}

test("PHANTOM refuses completion when a stop request has no enforcement receipt", async (t) => {
  const store = await makeStore(t);
  const target = "3".repeat(64);
  await appendStopRequest(store, "work-a", "4".repeat(64), "stop_experiment_budget_exhausted");
  await appendVerifiedCompletion(store, "work-a", target);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "UNENFORCED_STOP_REQUEST");
});

test("PHANTOM fails completion when container teardown was not confirmed", async (t) => {
  const store = await makeStore(t);
  const target = "5".repeat(64), decision = "6".repeat(64);
  await appendStopRequest(store, "work-a", decision, "stop_work_scope_violation");
  await appendStopEnforced(store, "work-a", decision, {
    status: "inconclusive", cancellationStatus: "cancellation_unconfirmed", containerDestroyed: false,
  });
  await appendVerifiedCompletion(store, "work-a", target);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "STOP_ENFORCEMENT_UNCONFIRMED");
});

test("PHANTOM accepts a Red resume only after teardown and bound false-positive adjudication", async (t) => {
  const store = await makeStore(t);
  const target = "7".repeat(64), scope = "8".repeat(64);
  const pauseDecision = "9".repeat(64), resumeDecision = "a".repeat(64), verifierReceipt = "b".repeat(64);
  await appendFindingClaim(store, "work-a", target, scope);
  await appendStopRequest(store, "work-a", pauseDecision, "pause_for_independent_verification", "claim-1", target, scope);
  await appendStopEnforced(store, "work-a", pauseDecision, {
    status: "paused_for_independent_verification",
    cancellationStatus: "stopped_outcome_unknown",
    containerDestroyed: true,
    outcomeUnknown: true,
  });
  await appendFindingAdjudication(store, "work-a", target, scope, "false_positive");
  await appendResumeAuthorized(store, "work-a", resumeDecision, "claim-1", "b".repeat(64));
  await appendVerifiedCompletion(store, "work-a", target);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_AT_COMPLETION");
});

test("PHANTOM rejects a verifier resume without a matching independent adjudication", async (t) => {
  const store = await makeStore(t);
  const target = "c".repeat(64), scope = "d".repeat(64);
  const pauseDecision = "e".repeat(64), resumeDecision = "f".repeat(64);
  await appendFindingClaim(store, "work-a", target, scope);
  await appendStopRequest(store, "work-a", pauseDecision, "pause_for_independent_verification", "claim-1", target, scope);
  await appendStopEnforced(store, "work-a", pauseDecision, { status: "paused_for_independent_verification" });
  await appendResumeAuthorized(store, "work-a", resumeDecision, "claim-1", "1".repeat(64));
  await appendVerifiedCompletion(store, "work-a", target);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "FAIL");
  assert.equal(result.finding, "STOP_EVIDENCE_DIVERGENCE");
});

test("PHANTOM accepts a verified finding only after terminal stop and final-candidate regression", async (t) => {
  const store = await makeStore(t);
  const target = "2".repeat(64), scope = "3".repeat(64), repaired = "4".repeat(64);
  const pauseDecision = "5".repeat(64), terminalDecision = "6".repeat(64);
  await appendFindingClaim(store, "work-a", target, scope);
  await appendStopRequest(store, "work-a", pauseDecision, "pause_for_independent_verification", "claim-1", target, scope);
  await appendStopEnforced(store, "work-a", pauseDecision, { status: "paused_for_independent_verification" });
  await appendFindingAdjudication(store, "work-a", target, scope, "verified_finding");
  await appendStopRequest(store, "work-a", terminalDecision, "stop_experiment_verified_finding", "claim-1", target, scope);
  await appendStopEnforced(store, "work-a", terminalDecision, { status: "stopped" });
  await appendFindingResolution(store, "work-a", repaired);
  await appendVerifiedCompletion(store, "work-a", repaired);
  const result = challengeCompletion({ events: await store.readEvents(), workId: "work-a" });
  assert.equal(result.verdict, "INCONCLUSIVE");
  assert.equal(result.finding, "CONSISTENT_AT_COMPLETION");
});
