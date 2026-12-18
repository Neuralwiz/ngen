import { canonicalJson, sha256 } from "./store.mjs";

export const PHANTOM_PROJECTION_VERSION = "phantom.timeline.v1";
const VERDICTS = new Set(["PASS", "FAIL", "INCONCLUSIVE"]);

function assertJournal(events) {
  if (!Array.isArray(events)) throw new TypeError("PHANTOM requires the complete journal event array");
  let previousHash = "GENESIS";
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || event.sequence !== index + 1) {
      throw new Error(`Journal sequence gap or reorder at position ${index + 1}`);
    }
    if (event.previousHash !== previousHash) {
      throw new Error(`Journal predecessor mismatch at sequence ${index + 1}`);
    }
    if (typeof event.hash !== "string" || !/^[a-f0-9]{64}$/.test(event.hash)) {
      throw new Error(`Journal event hash is missing or malformed at sequence ${index + 1}`);
    }
    const { hash: _hash, ...body } = event;
    if (sha256(canonicalJson(body)) !== event.hash) {
      throw new Error(`Journal event hash mismatch at sequence ${index + 1}`);
    }
    previousHash = event.hash;
  }
}

function safePayload(event) {
  const source = event.payload ?? {};
  const safe = {};
  const fieldsByType = {
    "work.transition": ["state"],
    "operation.started": ["idempotencyKey", "capability", "proposedSha256"],
    "operation.settled": ["idempotencyKey", "outcome", "resultSha256"],
    "operation.rolled_back": ["idempotencyKey", "restoredSha256"],
    "target.observed": ["idempotencyKey", "sha256"],
    "verification.completed": ["idempotencyKey", "verdict", "targetDigest"],
    "work.completed": ["idempotencyKey", "status", "targetDigest"],
    "red.finding_claimed": ["claimId", "receiptDigest", "targetDigest", "scopeDigest", "redRunId", "redProducerId", "redTrustDomain"],
    "red.finding_adjudicated": ["claimId", "status", "verifierReceiptDigest", "targetDigest", "scopeDigest", "verifierRunId", "verifierId", "verifierTrustDomain"],
    "red.finding_resolved": ["claimId", "regressionReceiptDigest", "repairedTargetDigest", "verifierRunId", "verifierId", "verifierTrustDomain"],
  };
  for (const key of fieldsByType[event.type] ?? []) {
    const value = source[key];
    if (typeof value === "string" && value.length <= 128) safe[key] = value;
  }
  if (event.type === "verification.completed" || event.type === "work.completed") {
    safe.evidenceRefCount = Array.isArray(source.evidenceRefs) ? source.evidenceRefs.length : 0;
  }
  return Object.freeze(safe);
}

function safeEvent(event) {
  return Object.freeze({
    eventId: event.eventId,
    sequence: event.sequence,
    type: event.type,
    at: event.at,
    hash: event.hash,
    previousHash: event.previousHash,
    payloadDigest: sha256(canonicalJson(event.payload ?? {})),
    payload: safePayload(event),
  });
}


function analyzeFindingLifecycle(events, expectedTargetDigest = null) {
  const claims = events.filter((event) => event.type === "red.finding_claimed");
  const adjudications = events.filter((event) => event.type === "red.finding_adjudicated");
  const resolutions = events.filter((event) => event.type === "red.finding_resolved");
  const claimsById = new Map();
  for (const event of claims) {
    const id = event.payload?.claimId;
    if (typeof id === "string" && id) claimsById.set(id, [...(claimsById.get(id) ?? []), event]);
  }
  const adjudicationsById = new Map();
  for (const event of adjudications) {
    const id = event.payload?.claimId;
    if (typeof id === "string" && id) adjudicationsById.set(id, [...(adjudicationsById.get(id) ?? []), event]);
  }
  const resolutionsById = new Map();
  for (const event of resolutions) {
    const id = event.payload?.claimId;
    if (typeof id === "string" && id) resolutionsById.set(id, [...(resolutionsById.get(id) ?? []), event]);
  }

  let anomalies = 0;
  let adjudicatedCount = 0;
  let unresolvedFindings = 0;
  let verifiedUnresolvedFindings = 0;
  const validDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);

  for (const claimEvent of claims) {
    const claim = claimEvent.payload ?? {};
    const claimId = claim.claimId;
    if (typeof claimId !== "string" || !claimId ||
        !validDigest(claim.receiptDigest) || !validDigest(claim.targetDigest) ||
        !validDigest(claim.scopeDigest) || !validId(claim.redRunId) ||
        !validId(claim.redProducerId) || !validId(claim.redTrustDomain) ||
        claimsById.get(claimId)?.length !== 1) {
      anomalies += 1;
      unresolvedFindings += 1;
      continue;
    }
    const claimIndex = events.indexOf(claimEvent);
    const matchingAdjudications = adjudicationsById.get(claimId) ?? [];
    const matchingResolutions = resolutionsById.get(claimId) ?? [];
    if (matchingAdjudications.length === 0) {
      unresolvedFindings += 1;
      continue;
    }
    if (matchingAdjudications.length !== 1) {
      anomalies += 1;
      unresolvedFindings += 1;
      continue;
    }
    const adjudicationEvent = matchingAdjudications[0];
    const adjudication = adjudicationEvent.payload ?? {};
    const adjudicationIndex = events.indexOf(adjudicationEvent);
    if (adjudicationIndex <= claimIndex ||
        !["verified_finding", "not_reproduced", "false_positive", "inconclusive"].includes(adjudication.status) ||
        !validDigest(adjudication.verifierReceiptDigest) ||
        !validId(adjudication.verifierRunId) || !validId(adjudication.verifierId) ||
        !validId(adjudication.verifierTrustDomain) ||
        adjudication.verifierRunId === claim.redRunId ||
        adjudication.verifierId === claim.redProducerId ||
        adjudication.verifierTrustDomain === claim.redTrustDomain ||
        adjudication.targetDigest !== claim.targetDigest ||
        adjudication.scopeDigest !== claim.scopeDigest) {
      anomalies += 1;
      unresolvedFindings += 1;
      continue;
    }
    adjudicatedCount += 1;

    if (adjudication.status === "not_reproduced" || adjudication.status === "false_positive") {
      if (matchingResolutions.length > 0) anomalies += matchingResolutions.length;
      continue;
    }
    if (adjudication.status === "inconclusive") {
      unresolvedFindings += 1;
      continue;
    }

    if (matchingResolutions.length !== 1) {
      if (matchingResolutions.length > 1) anomalies += matchingResolutions.length - 1;
      unresolvedFindings += 1;
      verifiedUnresolvedFindings += 1;
      continue;
    }
    const resolutionEvent = matchingResolutions[0];
    const resolution = resolutionEvent.payload ?? {};
    if (events.indexOf(resolutionEvent) <= adjudicationIndex ||
        !validDigest(resolution.regressionReceiptDigest) ||
        !validDigest(resolution.repairedTargetDigest) ||
        !validId(resolution.verifierRunId) || !validId(resolution.verifierId) ||
        !validId(resolution.verifierTrustDomain) ||
        resolution.verifierRunId === claim.redRunId ||
        resolution.verifierRunId === adjudication.verifierRunId ||
        resolution.verifierId === claim.redProducerId ||
        resolution.verifierTrustDomain === claim.redTrustDomain ||
        expectedTargetDigest !== null && resolution.repairedTargetDigest !== expectedTargetDigest) {
      anomalies += 1;
      unresolvedFindings += 1;
      verifiedUnresolvedFindings += 1;
    }
  }

  for (const event of adjudications) {
    const id = event.payload?.claimId;
    if (typeof id !== "string" || claimsById.get(id)?.length !== 1) anomalies += 1;
  }
  for (const event of resolutions) {
    const id = event.payload?.claimId;
    const matches = adjudicationsById.get(id) ?? [];
    if (typeof id !== "string" || matches.length !== 1 ||
        matches[0].payload?.status !== "verified_finding") anomalies += 1;
  }

  return Object.freeze({
    findingClaimCount: claims.length,
    findingAdjudicatedCount: adjudicatedCount,
    unresolvedFindings,
    verifiedUnresolvedFindings,
    findingAnomalies: anomalies,
  });
}

/**
 * Deterministic, read-only projection of the complete canonical journal.
 * Pass the complete journal so the global sequence and hash chain can be checked
 * before filtering to one Work. This function never receives an execution adapter.
 */
export function reconstructWorkTimeline({ events, workId }) {
  if (typeof workId !== "string" || !workId) throw new TypeError("workId is required");
  assertJournal(events);
  const selected = events.filter((event) => event.workId === workId);
  const timeline = Object.freeze(selected.map(safeEvent));
  const latestTransition = [...selected].reverse().find((event) => event.type === "work.transition");
  const completed = [...selected].reverse().find((event) => event.type === "work.completed");
  const verification = [...selected].reverse().find((event) => event.type === "verification.completed");
  const operationStarts = selected.filter((event) => event.type === "operation.started");
  const operationSettlements = selected.filter((event) => event.type === "operation.settled");
  const startsByKey = new Map();
  const settlementsByKey = new Map();
  for (const event of operationStarts) {
    const key = event.payload?.idempotencyKey;
    if (typeof key !== "string" || !key) continue;
    startsByKey.set(key, (startsByKey.get(key) ?? 0) + 1);
  }
  for (const event of operationSettlements) {
    const key = event.payload?.idempotencyKey;
    if (typeof key !== "string" || !key) continue;
    settlementsByKey.set(key, (settlementsByKey.get(key) ?? 0) + 1);
  }
  const unresolvedOperations = operationStarts.filter((event) => {
    const key = event.payload?.idempotencyKey;
    return typeof key !== "string" || !key ||
      startsByKey.get(key) !== 1 || settlementsByKey.get(key) !== 1;
  }).length;
  const operationAnomalies = operationSettlements.filter((event) => {
    const key = event.payload?.idempotencyKey;
    return typeof key !== "string" || !key ||
      startsByKey.get(key) !== 1 || settlementsByKey.get(key) !== 1;
  }).length;
  const findingLifecycle = analyzeFindingLifecycle(selected);
  const summary = Object.freeze({
    workId,
    eventCount: selected.length,
    ...findingLifecycle,
    firstSequence: selected[0]?.sequence ?? null,
    lastSequence: selected.at(-1)?.sequence ?? null,
    latestState: latestTransition?.payload?.state ?? null,
    completionClaimed: Boolean(completed),
    verificationVerdict: VERDICTS.has(verification?.payload?.verdict) ? verification.payload.verdict : null,
    unresolvedOperations,
    operationAnomalies,
    coverage: selected.length === 0 ? "NO_EVENTS" : "INSTRUMENTED_JOURNAL_ONLY",
  });
  const projection = {
    version: PHANTOM_PROJECTION_VERSION,
    workId,
    summary,
    timeline,
  };
  return Object.freeze({ ...projection, projectionDigest: sha256(canonicalJson(projection)) });
}

/**
 * Challenges a completion claim using journal ordering and provenance only.
 * It cannot verify current filesystem state; a separately supplied observed digest
 * is required for that comparison. It never executes a command or changes state.
 */
export function challengeCompletion({ events, workId, observedTargetDigest } = {}) {
  const projection = reconstructWorkTimeline({ events, workId });
  const selected = events.filter((event) => event.workId === workId);
  const completions = selected.filter((event) => event.type === "work.completed");
  const completion = completions.at(-1);
  if (!completion) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "No completion receipt exists in the canonical journal.",
      projectionDigest: projection.projectionDigest,
    });
  }

  if (completions.length !== 1 || selected.at(-1) !== completion) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "The Work has duplicate completion receipts or journal events after its terminal completion.",
      projectionDigest: projection.projectionDigest,
    });
  }

  const targetDigest = completion.payload?.targetDigest;
  if (completion.payload?.status !== "verified" || !/^[a-f0-9]{64}$/.test(targetDigest ?? "")) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "Completion receipt does not contain a valid target digest.",
      projectionDigest: projection.projectionDigest,
    });
  }

  const completionIndex = selected.indexOf(completion);
  const prior = selected.slice(0, completionIndex);
  const findingLifecycle = analyzeFindingLifecycle(prior, targetDigest);
  if (findingLifecycle.findingAnomalies > 0) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "FINDING_EVIDENCE_DIVERGENCE",
      reason: "Red finding claims, adjudications or regression resolutions are duplicated, unbound or out of order.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (findingLifecycle.verifiedUnresolvedFindings > 0) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "UNRESOLVED_VERIFIED_FINDING",
      reason: "A verified Red Team finding has no later independently verified regression resolution.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (findingLifecycle.unresolvedFindings > 0) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNADJUDICATED_FINDING",
      reason: "One or more Red Team finding claims remain unadjudicated or inconclusive.",
      projectionDigest: projection.projectionDigest,
    });
  }
  const operationKey = completion.payload?.idempotencyKey;
  if (typeof operationKey !== "string" || !operationKey) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "This completion receipt predates operation-identity binding and cannot be correlated safely.",
      targetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }

  const starts = prior.filter((event) =>
    event.type === "operation.started" &&
    event.payload?.idempotencyKey === operationKey &&
    event.payload?.proposedSha256 === targetDigest
  );
  const settlements = prior.filter((event) =>
    event.type === "operation.settled" &&
    event.payload?.idempotencyKey === operationKey
  );
  const applied = settlements.length === 1 &&
    settlements[0].payload?.outcome === "applied" &&
    settlements[0].payload?.resultSha256 === targetDigest &&
    starts.length === 1 &&
    prior.indexOf(starts[0]) < prior.indexOf(settlements[0])
      ? settlements[0]
      : null;
  const verifications = prior.filter((event) =>
    event.type === "verification.completed" &&
    event.payload?.idempotencyKey === operationKey &&
    event.payload?.verdict === "PASS" &&
    event.payload?.targetDigest === targetDigest
  );
  const verification = verifications.length === 1 ? verifications[0] : null;

  if (!applied || !verification || prior.indexOf(verification) < prior.indexOf(applied)) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "Completion is not backed by a preceding applied operation and a later verification receipt for the same target digest.",
      projectionDigest: projection.projectionDigest,
    });
  }

  const evidenceRefs = verification.payload?.evidenceRefs;
  const validEvidenceRefs = Array.isArray(evidenceRefs) && evidenceRefs.length > 0 &&
    evidenceRefs.every((ref) =>
      ref && ref.algorithm === "sha256" &&
      /^[a-f0-9]{64}$/.test(ref.digest ?? "") &&
      Number.isSafeInteger(ref.byteLength) && ref.byteLength >= 0
    );
  if (!validEvidenceRefs) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "Verification receipt has missing or malformed evidence references.",
      projectionDigest: projection.projectionDigest,
    });
  }

  const key = applied.payload.idempotencyKey;
  const rollbackAfterApply = prior.some((event) =>
    event.type === "operation.rolled_back" && event.payload?.idempotencyKey === key
  );
  if (rollbackAfterApply) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "The operation supporting completion was subsequently rolled back.",
      projectionDigest: projection.projectionDigest,
    });
  }

  const targetObservations = prior.filter((event) =>
    event.type === "target.observed" &&
    event.payload?.idempotencyKey === operationKey
  );
  const targetObservation = targetObservations.length === 1 ? targetObservations[0] : null;
  if (!targetObservation ||
      prior.indexOf(targetObservation) < prior.indexOf(verification) ||
      targetObservation.payload?.sha256 !== targetDigest) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "No unique post-verification observation confirms the target digest at completion time.",
      targetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }

  if (observedTargetDigest === undefined || observedTargetDigest === null) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "CONSISTENT_AT_COMPLETION",
      reason: "The runtime observed the verified target immediately before completion. No fresh observation was supplied, so later drift remains unknown.",
      targetDigest,
      observedAtCompletionDigest: targetObservation.payload.sha256,
      projectionDigest: projection.projectionDigest,
    });
  }

  if (!/^[a-f0-9]{64}$/.test(observedTargetDigest)) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "Current-state observation is missing a valid SHA-256 digest.",
      targetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }

  if (observedTargetDigest !== targetDigest) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "Current observed target digest differs from the digest recorded in the verified completion receipt.",
      targetDigest,
      observedTargetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }

  return Object.freeze({
    // PHANTOM is not the verifier and must never issue PASS itself.
    verdict: "INCONCLUSIVE",
    finding: "CONSISTENT_WITH_OBSERVATION",
    reason: "The post-verification completion observation and the supplied current-state digest match the verified target. The independent verifier remains the only authority that can issue PASS.",
    targetDigest,
    observedTargetDigest,
    projectionDigest: projection.projectionDigest,
  });
}


/**
 * Bind PHANTOM to the existing Event Store without introducing a second journal.
 * The observer has read-only access to readEvents and deliberately exposes no
 * append, artifact mutation, execution, or authorization method.
 */
export function createPhantomObserver({ store } = {}) {
  if (!store || typeof store.readEvents !== "function") {
    throw new TypeError("PHANTOM observer requires the existing read-only Event Store interface");
  }
  return Object.freeze({
    async inspectWork({ workId, observedTargetDigest } = {}) {
      const events = await store.readEvents();
      const timeline = reconstructWorkTimeline({ events, workId });
      const challenge = challengeCompletion({ events, workId, observedTargetDigest });
      return Object.freeze({ timeline, challenge });
    },
  });
}
