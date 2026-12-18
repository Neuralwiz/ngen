import { canonicalJson, sha256 } from "./store.mjs";

export const PHANTOM_PROJECTION_VERSION = "phantom.timeline.v2";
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


function providerReceiptIsValid(event) {
  const payload = event.payload ?? {};
  const identity = payload.providerIdentity;
  if (!identity || typeof identity.id !== "string" || !identity.id.startsWith("cloudflare.")) return true;
  const receipt = payload.providerReceipt;
  if (!receipt || receipt.protocolVersion !== "ngen.container-receipt.v1" ||
      receipt.workId !== event.workId || receipt.attemptId !== payload.attemptId ||
      receipt.executionAttempt !== payload.executionAttempt ||
      receipt.commandId !== payload.commandId ||
      receipt.commandDefinitionDigest !== payload.commandDefinitionDigest ||
      receipt.snapshotRef !== payload.workspaceSnapshotRef ||
      receipt.snapshotSha256 !== payload.workspaceSnapshotSha256 ||
      payload.snapshotReadBackVerified !== true ||
      payload.targetPath !== undefined && (payload.workspaceTargetPath !== payload.targetPath ||
        payload.workspaceTargetSha256 !== payload.targetDigest) ||
      receipt.imageDigest !== identity.runtimeDigest ||
      typeof receipt.imageRef !== "string" || !receipt.imageRef.endsWith("@sha256:" + identity.runtimeDigest) ||
      receipt.networkPolicy !== "deny" || receipt.credentialsPolicy !== "deny" ||
      receipt.containerDestroyed !== true ||
      receipt.exitCode !== payload.exitCode || receipt.timedOut !== payload.timedOut ||
      !Number.isSafeInteger(receipt.startedAt) || !Number.isSafeInteger(receipt.finishedAt) ||
      receipt.finishedAt < receipt.startedAt ||
      !/^[a-f0-9]{64}$/.test(receipt.stdoutSha256 ?? "") ||
      !/^[a-f0-9]{64}$/.test(receipt.stderrSha256 ?? "") ||
      !/^[a-f0-9]{64}$/.test(receipt.receiptSha256 ?? "")) return false;
  const { receiptSha256, ...unsignedReceipt } = receipt;
  return sha256(JSON.stringify(unsignedReceipt)) === receiptSha256;
}

function addProviderSummary(safe, source, event) {
  const identity = source.providerIdentity;
  if (identity && typeof identity === "object") {
    if (typeof identity.id === "string") safe.providerId = identity.id;
    if (typeof identity.version === "string") safe.providerVersion = identity.version;
    if (typeof identity.runtimeDigest === "string") safe.providerRuntimeDigest = identity.runtimeDigest;
  }
  const receipt = source.providerReceipt;
  if (receipt && typeof receipt === "object") {
    if (typeof receipt.receiptSha256 === "string") safe.providerReceiptDigest = receipt.receiptSha256;
    if (typeof receipt.imageDigest === "string") safe.providerImageDigest = receipt.imageDigest;
    if (typeof receipt.attemptId === "string") safe.providerAttemptId = receipt.attemptId;
    if (typeof receipt.snapshotSha256 === "string") safe.providerSnapshotSha256 = receipt.snapshotSha256;
    safe.containerDestroyed = receipt.containerDestroyed === true;
    if (typeof receipt.networkPolicy === "string") safe.networkPolicy = receipt.networkPolicy;
    if (typeof receipt.credentialsPolicy === "string") safe.credentialsPolicy = receipt.credentialsPolicy;
    safe.providerReceiptValid = providerReceiptIsValid(event);
  }
  if (typeof source.snapshotReadBackVerified === "boolean") {
    safe.snapshotReadBackVerified = source.snapshotReadBackVerified;
  }
  if (Number.isSafeInteger(source.executionAttempt)) safe.executionAttempt = source.executionAttempt;
}

function safePayload(event) {
  const source = event.payload ?? {};
  const safe = {};
  const fieldsByType = {
    "work.transition": ["state"],
    "work.accepted": ["verificationLockedAtIntake"],
    "operation.started": ["idempotencyKey", "capability", "commandId", "proposedSha256"],
    "operation.settled": ["idempotencyKey", "outcome", "resultSha256", "commandId", "workspaceSnapshotSha256"],
    "verification.command_observed": ["commandId", "workspaceSnapshotSha256", "targetPath", "targetDigest", "workspaceTargetSha256"],
    "github.candidate_prepared": ["candidateDigest", "sourceRef", "baseCommitSha", "treeSha", "sourceDigest", "verificationTargetPath", "verificationSnapshotSha256"],
    "operation.rolled_back": ["idempotencyKey", "restoredSha256"],
    "target.observed": ["idempotencyKey", "sha256"],
    "verification.completed": ["idempotencyKey", "verdict", "targetDigest"],
    "work.completed": ["idempotencyKey", "status", "targetDigest"],
  };
  for (const key of fieldsByType[event.type] ?? []) {
    const value = source[key];
    if (typeof value === "string" && value.length <= 128) safe[key] = value;
  }
  if (event.type === "work.accepted") {
    const execution = source.executionProvider ?? {};
    const verification = source.verificationProvider ?? {};
    safe.executionMode = execution.mode ?? "unknown";
    safe.verificationMode = verification.mode ?? "unknown";
    if (typeof execution.provider?.id === "string") safe.executionProviderId = execution.provider.id;
    if (typeof verification.provider?.id === "string") safe.verificationProviderId = verification.provider.id;
    safe.executionCommandCount = Array.isArray(source.executionCommandIds) ? source.executionCommandIds.length : 0;
    safe.verificationCommandCount = Array.isArray(source.verificationCommandIds) ? source.verificationCommandIds.length : 0;
    safe.snapshotReadOnlyPathCount = Array.isArray(source.snapshotReadOnlyPaths) ? source.snapshotReadOnlyPaths.length : 0;
    const sourceProvenance = source.sourceProvenance;
    if (sourceProvenance?.kind === "github") {
      safe.sourceType = "github";
      safe.sourceRepository = `${sourceProvenance.owner}/${sourceProvenance.repo}`;
      safe.sourceRef = sourceProvenance.ref;
      safe.sourceCommitSha = sourceProvenance.commitSha;
      safe.sourceTreeSha = sourceProvenance.treeSha;
      safe.sourceDigest = sourceProvenance.sourceDigest;
    }
  }
  if (event.type === "work.completed" && source.sourceProvenance?.kind === "github") {
    safe.sourceCommitSha = source.sourceProvenance.commitSha;
    safe.sourceDigest = source.sourceProvenance.sourceDigest;
    safe.verificationSnapshotSha256 = source.verificationSnapshotSha256;
    safe.verificationTargetPath = source.verificationTargetPath;
    safe.verificationTargetSha256 = source.verificationTargetSha256;
  }
  if (event.type === "github.candidate_prepared") {
    if (Number.isSafeInteger(source.changeCount)) safe.changeCount = source.changeCount;
    if (Number.isSafeInteger(source.changedBytes)) safe.changedBytes = source.changedBytes;
    if (typeof source.verificationTargetSha256 === "string") safe.verificationTargetSha256 = source.verificationTargetSha256;
    const artifactRef = source.artifactRef;
    if (artifactRef && typeof artifactRef === "object") {
      if (typeof artifactRef.digest === "string") safe.artifactDigest = artifactRef.digest;
      else if (typeof artifactRef.sha256 === "string") safe.artifactDigest = artifactRef.sha256;
    }
  }
  if (event.type === "operation.settled" || event.type === "verification.command_observed") {
    if (Number.isSafeInteger(source.exitCode) || source.exitCode === null) safe.exitCode = source.exitCode;
    if (typeof source.timedOut === "boolean") safe.timedOut = source.timedOut;
    if (typeof source.outputTruncated === "boolean") safe.outputTruncated = source.outputTruncated;
    addProviderSummary(safe, source, event);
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
  const providerEvents = selected.filter((event) =>
    event.type === "operation.settled" || event.type === "verification.command_observed"
  );
  const remoteProviderEvents = providerEvents.filter((event) =>
    typeof event.payload?.providerIdentity?.id === "string" &&
    event.payload.providerIdentity.id.startsWith("cloudflare.")
  );
  const providerReceiptCount = remoteProviderEvents.filter((event) => Boolean(event.payload?.providerReceipt)).length;
  const providerReceiptAnomalies = remoteProviderEvents.filter((event) => !providerReceiptIsValid(event)).length;
  const snapshotReadBackAttestedCount = providerEvents.filter((event) => event.payload?.snapshotReadBackVerified === true).length;
  const candidatePreparedCount = selected.filter((event) => event.type === "github.candidate_prepared").length;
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
  const summary = Object.freeze({
    workId,
    eventCount: selected.length,
    firstSequence: selected[0]?.sequence ?? null,
    lastSequence: selected.at(-1)?.sequence ?? null,
    latestState: latestTransition?.payload?.state ?? null,
    completionClaimed: Boolean(completed),
    verificationVerdict: VERDICTS.has(verification?.payload?.verdict) ? verification.payload.verdict : null,
    unresolvedOperations,
    operationAnomalies,
    providerReceiptCount,
    providerReceiptAnomalies,
    snapshotReadBackAttestedCount,
    candidatePreparedCount,
    coverage: selected.length === 0 ? "NO_EVENTS" :
      remoteProviderEvents.length > 0 && candidatePreparedCount > 0 ? "INSTRUMENTED_JOURNAL_WITH_CONTAINER_RECEIPTS_AND_GITHUB_CANDIDATE" :
      candidatePreparedCount > 0 ? "INSTRUMENTED_JOURNAL_WITH_GITHUB_CANDIDATE" :
      remoteProviderEvents.length > 0 ? "INSTRUMENTED_JOURNAL_WITH_CONTAINER_RECEIPTS" : "INSTRUMENTED_JOURNAL_ONLY",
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

  const postCompletionEvents = selected.slice(selected.indexOf(completion) + 1);
  const postCompletionCandidates = postCompletionEvents.filter((event) => event.type === "github.candidate_prepared");
  if (completions.length !== 1 || postCompletionCandidates.length > 1 ||
      postCompletionEvents.some((event) => event.type !== "github.candidate_prepared")) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "The Work has duplicate completion receipts or unauthorized journal events after completion.",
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
  const acceptance = selected.find((event) => event.type === "work.accepted");
  const executionProviderId = acceptance?.payload?.executionProvider?.provider?.id ?? null;
  const verificationProvider = acceptance?.payload?.verificationProvider ?? null;
  const verificationProviderId = verificationProvider?.provider?.id ?? null;
  const acceptedSource = acceptance?.payload?.sourceProvenance ?? null;
  const completedSource = completion.payload?.sourceProvenance ?? null;
  const candidateEvents = selected.filter((event) => event.type === "github.candidate_prepared");
  if ((completedSource?.kind === "github" && acceptedSource?.kind !== "github") ||
      (candidateEvents.length > 0 && acceptedSource?.kind !== "github") ||
      candidateEvents.some((event) => selected.indexOf(event) < completionIndex)) {
    return Object.freeze({
      verdict: "FAIL", finding: "DIVERGENCE",
      reason: "GitHub candidate or completion provenance is not anchored to an accepted pinned source.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (acceptedSource?.kind === "github") {
    const sourceMatches = completedSource?.kind === "github" &&
      acceptedSource.owner === completedSource.owner &&
      acceptedSource.repo === completedSource.repo &&
      acceptedSource.ref === completedSource.ref &&
      acceptedSource.commitSha === completedSource.commitSha &&
      acceptedSource.treeSha === completedSource.treeSha &&
      acceptedSource.sourceDigest === completedSource.sourceDigest;
    if (!sourceMatches ||
        completion.payload.verificationTargetSha256 !== completion.payload.targetDigest ||
        !/^[a-f0-9]{64}$/.test(completion.payload.verificationSnapshotSha256 ?? "") ||
        typeof completion.payload.verificationTargetPath !== "string") {
      return Object.freeze({
        verdict: "FAIL", finding: "DIVERGENCE",
        reason: "Completed GitHub Work does not reconcile to its pinned source commit and verified target digest.",
        projectionDigest: projection.projectionDigest,
      });
    }
    for (const event of candidateEvents) {
      const payload = event.payload ?? {};
      const artifactRef = payload.artifactRef;
      if (payload.sourceRef !== acceptedSource.ref ||
          !/^[a-f0-9]{64}$/.test(payload.candidateDigest ?? "") ||
          !/^[a-f0-9]{40}$/.test(payload.baseCommitSha ?? "") ||
          !/^[a-f0-9]{40}$/.test(payload.treeSha ?? "") ||
          !/^[a-f0-9]{64}$/.test(payload.sourceDigest ?? "") ||
          !Number.isSafeInteger(payload.changeCount) || payload.changeCount < 1 ||
          !Number.isSafeInteger(payload.changedBytes) || payload.changedBytes < 0 ||
          artifactRef?.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(artifactRef.digest ?? "") ||
          payload.baseCommitSha !== acceptedSource.commitSha ||
          payload.treeSha !== acceptedSource.treeSha ||
          payload.sourceDigest !== acceptedSource.sourceDigest ||
          payload.verificationTargetPath !== completion.payload.verificationTargetPath ||
          payload.verificationTargetSha256 !== completion.payload.verificationTargetSha256 ||
          payload.verificationSnapshotSha256 !== completion.payload.verificationSnapshotSha256) {
        return Object.freeze({
          verdict: "FAIL", finding: "DIVERGENCE",
          reason: "Prepared GitHub candidate does not match the verified Work source or target bytes.",
          projectionDigest: projection.projectionDigest,
        });
      }
    }
  }
  const verificationObservations = prior.filter((event) => event.type === "verification.command_observed");
  if (verificationProvider?.mode === "independent-sandbox-provider") {
    if (!verificationProviderId || verificationProviderId === "cloudflare.do-container" ||
        verificationProviderId.startsWith("cloudflare.") && verificationProviderId !== "cloudflare.verification-container" ||
        executionProviderId === "cloudflare.verification-container" ||
        executionProviderId?.startsWith("cloudflare.") && executionProviderId !== "cloudflare.do-container" ||
        verificationObservations.length === 0 ||
        executionProviderId && executionProviderId === verificationProviderId) {
      return Object.freeze({
        verdict: "FAIL", finding: "DIVERGENCE",
        reason: "Independent verification was declared but no distinct verifier observation can be reconciled.",
        projectionDigest: projection.projectionDigest,
      });
    }
    for (const event of verificationObservations) {
      const payload = event.payload ?? {};
      if (payload.providerIdentity?.id !== verificationProviderId ||
          payload.executionMode !== "sandbox-provider" ||
          payload.snapshotReadBackVerified !== true ||
          typeof payload.workspaceSnapshotSha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(payload.workspaceSnapshotSha256) ||
          payload.targetDigest !== targetDigest ||
          payload.workspaceTargetSha256 !== targetDigest ||
          typeof payload.targetPath !== "string" ||
          !providerReceiptIsValid(event)) {
        return Object.freeze({
          verdict: "FAIL", finding: "DIVERGENCE",
          reason: "Independent verifier observation is missing its authorized provider, read-back attestation or valid container receipt.",
          projectionDigest: projection.projectionDigest,
        });
      }
    }
  }
  const cloudflareEvents = prior.filter((event) =>
    (event.type === "operation.settled" || event.type === "verification.command_observed") &&
    typeof event.payload?.providerIdentity?.id === "string" &&
    event.payload.providerIdentity.id.startsWith("cloudflare.")
  );
  if (cloudflareEvents.some((event) => !providerReceiptIsValid(event))) {
    return Object.freeze({
      verdict: "FAIL", finding: "DIVERGENCE",
      reason: "A Cloudflare container event has a missing or invalid receipt, scope, image, teardown or snapshot read-back binding.",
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
