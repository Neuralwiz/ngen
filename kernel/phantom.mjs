import { canonicalJson, sha256 } from "./store.mjs";
import { assertAdversarialStopDecision } from "./adversarial-policy.mjs";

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
  return sha256(Buffer.from(canonicalJson(unsignedReceipt), "utf8")) === receiptSha256;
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
  if (typeof source.snapshotReadBackVerified === "boolean") safe.snapshotReadBackVerified = source.snapshotReadBackVerified;
  if (Number.isSafeInteger(source.executionAttempt)) safe.executionAttempt = source.executionAttempt;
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
    "verification.command_observed": [
    "idempotencyKey", "commandId", "executionMode", "trustedHostReason", "attemptId",
    "commandDefinitionDigest", "workspaceSnapshotRef", "workspaceSnapshotSha256", "evidenceRefDigest",
  ],
    "work.completed": ["idempotencyKey", "status", "targetDigest", "verificationSnapshotSha256", "verificationTargetPath", "verificationTargetSha256"],
    "github.candidate_prepared": ["candidateDigest", "sourceRef", "baseCommitSha", "treeSha", "sourceDigest", "verificationTargetPath", "verificationTargetSha256", "verificationSnapshotSha256"],
    "red.finding_claimed": ["claimId", "receiptDigest", "claimDigest", "targetDigest", "scopeDigest", "redRunId", "redProducerId", "redTrustDomain"],
    "red.finding_adjudicated": ["claimId", "status", "verifierReceiptDigest", "targetDigest", "scopeDigest", "verifierRunId", "verifierId", "verifierTrustDomain"],
    "red.finding_resolved": ["claimId", "regressionReceiptDigest", "repairedTargetDigest", "verifierRunId", "verifierId", "verifierTrustDomain"],
    "adversarial.stop_requested": ["decisionDigest", "action", "claimId", "targetDigest", "scopeDigest", "reason"],
    "adversarial.stop_enforced": ["decisionDigest", "status", "cancellationStatus"],
    "adversarial.resume_authorized": ["decisionDigest", "claimId", "adjudicationReceiptDigest"],
  };
  for (const key of fieldsByType[event.type] ?? []) {
    const value = source[key];
    if (typeof value === "string" && value.length <= 128) safe[key] = value;
  }
  if (event.type === "work.accepted") {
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
    safe.verificationSnapshotRef = source.verificationSnapshotRef;
    safe.verificationAttemptId = source.verificationAttemptId;
  }
  if (event.type === "github.candidate_prepared") {
    if (Number.isSafeInteger(source.changeCount)) safe.changeCount = source.changeCount;
    if (Number.isSafeInteger(source.changedBytes)) safe.changedBytes = source.changedBytes;
    const artifactRef = source.artifactRef;
    if (artifactRef && typeof artifactRef === "object" && typeof artifactRef.digest === "string") safe.artifactDigest = artifactRef.digest;
  }
  if (event.type === "verification.command_observed") {
    addProviderSummary(safe, source, event);
    if (Number.isSafeInteger(source.exitCode)) safe.exitCode = source.exitCode;
    if (typeof source.timedOut === "boolean") safe.timedOut = source.timedOut;
    if (typeof source.outputTruncated === "boolean") safe.outputTruncated = source.outputTruncated;
    if (typeof source.spawnError === "string") safe.spawnError = source.spawnError.slice(0, 128);
    if (source.signal === null || typeof source.signal === "string") safe.signal = source.signal;
  }
  if (event.type === "verification.completed" || event.type === "work.completed") {
    safe.evidenceRefCount = Array.isArray(source.evidenceRefs) ? source.evidenceRefs.length : 0;
  }
  if (event.type === "work.completed" && Array.isArray(source.verificationCommandIds)) {
    safe.verificationCommandIds = source.verificationCommandIds.slice(0, 32).filter((id) => typeof id === "string");
  }
  if (event.type === "adversarial.stop_enforced") {
    safe.containerDestroyed = source.containerDestroyed === true;
    safe.outcomeUnknown = source.outcomeUnknown === true;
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




function artifactRefDigestList(refs) {
  if (!Array.isArray(refs) || refs.length === 0) return null;
  const digests = [];
  for (const ref of refs) {
    if (!ref || ref.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(ref.digest ?? "") ||
        !Number.isSafeInteger(ref.byteLength) || ref.byteLength < 0) return null;
    digests.push(ref.digest);
  }
  return digests;
}

function analyzeVerificationProvenance(events, {
  completion,
  verification,
  targetObservation,
  operationKey,
  targetDigest,
  requiresSandbox,
  verificationProviderId,
}) {
  const payload = completion.payload ?? {};
  if (verificationProviderId !== "cloudflare.verification-container") {
    return {
      valid: false,
      inconclusive: true,
      reason: "The independent verifier provider is not in the trusted provider allowlist.",
    };
  }
  const observations = events.filter((event) =>
    event.type === "verification.command_observed" &&
    event.payload?.idempotencyKey === operationKey
  );
  const commandIds = payload.verificationCommandIds;
  if (observations.some((event) => events.indexOf(event) >= events.indexOf(verification))) {
    return { valid: false, reason: "A verifier command observation occurred after its verification verdict." };
  }
  if (!Array.isArray(commandIds) || commandIds.length === 0 ||
      !commandIds.every((id) => typeof id === "string" && id.length > 0) ||
      observations.length !== commandIds.length ||
      payload.verificationCommandCount !== commandIds.length) {
    return { valid: false, reason: "Verifier command observations do not match the locked command list." };
  }

  const completionRefs = artifactRefDigestList(payload.evidenceRefs);
  const verificationRefs = artifactRefDigestList(verification.payload?.evidenceRefs);
  if (!completionRefs || !verificationRefs ||
      canonicalJson(completionRefs) !== canonicalJson(verificationRefs)) {
    return { valid: false, reason: "Completion and verification receipts do not reference the same evidence artifacts." };
  }

  const attemptIds = new Set();
  const executionAttempts = new Set();
  const snapshotRefs = new Set();
  const snapshotHashes = new Set();
  for (let index = 0; index < observations.length; index += 1) {
    const event = observations[index];
    const item = event.payload ?? {};
    if (item.commandId !== commandIds[index] ||
        item.idempotencyKey !== operationKey ||
        item.exitCode !== 0 || item.signal !== null ||
        item.timedOut !== false || item.spawnError !== null ||
        item.outputTruncated !== false ||
        !item.evidenceRef || item.evidenceRef.algorithm !== "sha256" ||
        !/^[a-f0-9]{64}$/.test(item.evidenceRef.digest ?? "") ||
        item.evidenceRefDigest !== item.evidenceRef.digest ||
        !Number.isSafeInteger(item.evidenceRef.byteLength) || item.evidenceRef.byteLength < 0 ||
        !completionRefs.includes(item.evidenceRef.digest)) {
      return { valid: false, reason: "A verifier command observation is incomplete or unbound to its evidence artifact." };
    }

    if (item.executionMode === "sandbox-provider") {
      const identity = item.providerIdentity;
      const receipt = item.providerReceipt;
      if (identity?.id !== verificationProviderId ||
          typeof identity.version !== "string" || !identity.version.trim() ||
          !/^[a-f0-9]{64}$/.test(identity.runtimeDigest ?? "") ||
          item.snapshotReadBackVerified !== true ||
          typeof item.workspaceSnapshotRef !== "string" ||
          !/^[a-f0-9]{64}$/.test(item.workspaceSnapshotSha256 ?? "") ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.attemptId ?? "") ||
          !Number.isSafeInteger(item.executionAttempt) || item.executionAttempt < 1 ||
          !/^[a-f0-9]{64}$/.test(item.commandDefinitionDigest ?? "") ||
          !providerReceiptIsValid(event) ||
          receipt?.protocolVersion !== "ngen.container-receipt.v1" ||
          receipt.workId !== event.workId || receipt.attemptId !== item.attemptId ||
          receipt.executionAttempt !== item.executionAttempt || receipt.commandId !== item.commandId ||
          receipt.commandDefinitionDigest !== item.commandDefinitionDigest ||
          receipt.snapshotRef !== item.workspaceSnapshotRef ||
          receipt.snapshotSha256 !== item.workspaceSnapshotSha256 ||
          receipt.imageDigest !== identity.runtimeDigest ||
          typeof receipt.imageRef !== "string" || !receipt.imageRef.endsWith(`@sha256:${identity.runtimeDigest}`) ||
          receipt.containerDestroyed !== true || receipt.networkPolicy !== "deny" ||
          receipt.credentialsPolicy !== "deny" || receipt.exitCode !== 0 ||
          receipt.timedOut !== false || !/^[a-f0-9]{64}$/.test(receipt.receiptSha256 ?? "")) {
        return { valid: false, reason: "Sandbox verifier receipt, image identity or read-back snapshot is not valid." };
      }
      if (attemptIds.has(item.attemptId) || executionAttempts.has(item.executionAttempt)) {
        return { valid: false, reason: "Verifier command attempts were reused within one completion." };
      }
      attemptIds.add(item.attemptId);
      executionAttempts.add(item.executionAttempt);
      snapshotRefs.add(item.workspaceSnapshotRef);
      snapshotHashes.add(item.workspaceSnapshotSha256);
    } else if (item.executionMode === "explicit-trusted-host") {
      if (requiresSandbox || typeof item.trustedHostReason !== "string" || item.trustedHostReason.trim().length < 12) {
        return { valid: false, reason: "Trusted-host verification cannot establish an adversarial security completion." };
      }
    } else {
      return { valid: false, reason: "Verification execution mode is unknown or unsupported." };
    }
  }

  if (snapshotRefs.size > 1 || snapshotHashes.size > 1) {
    return { valid: false, reason: "Verifier commands did not use the same immutable workspace snapshot." };
  }
  const last = observations.at(-1).payload;
  const sandbox = last.executionMode === "sandbox-provider";
  const expected = {
    verificationCommandId: last.commandId,
    verificationExecutionMode: last.executionMode,
    verificationProviderId: sandbox ? last.providerIdentity.id : null,
    verificationProviderRuntimeDigest: sandbox ? last.providerIdentity.runtimeDigest : null,
    verificationReceiptSha256: sandbox ? last.providerReceipt.receiptSha256 : null,
    verificationCommandDefinitionDigest: last.commandDefinitionDigest ?? null,
    verificationEvidenceRefDigest: last.evidenceRefDigest,
    verificationSnapshotRef: last.workspaceSnapshotRef ?? null,
    verificationSnapshotSha256: last.workspaceSnapshotSha256 ?? null,
    verificationAttemptId: last.attemptId ?? null,
    verificationExecutionAttempt: last.executionAttempt ?? null,
    verificationTrustedHostReason: last.trustedHostReason ?? null,
    verificationTargetPath: targetObservation.payload?.path,
    verificationTargetSha256: targetDigest,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (payload[key] !== value) return { valid: false, reason: `Completion field ${key} does not match the final verifier observation.` };
  }
  if (requiresSandbox && !sandbox) {
    return { valid: false, reason: "Adversarial Work requires an isolated independent-verifier container." };
  }
  return { valid: true };
}

function analyzeStopLifecycle(events) {
  const requests = events.filter((event) => event.type === "adversarial.stop_requested");
  const enforcements = events.filter((event) => event.type === "adversarial.stop_enforced");
  const resumes = events.filter((event) => event.type === "adversarial.resume_authorized");
  const adjudications = events.filter((event) => event.type === "red.finding_adjudicated");
  const byDecision = new Map();
  for (const event of enforcements) {
    const digest = event.payload?.decisionDigest;
    if (typeof digest === "string") byDecision.set(digest, [...(byDecision.get(digest) ?? []), event]);
  }

  let anomalies = 0;
  let unresolved = 0;
  let unconfirmed = 0;
  let unknownOutcomes = 0;
  let unresolvedPauses = 0;
  const unknownOutcomeCandidates = [];
  const validDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);

  for (const request of requests) {
    const payload = request.payload ?? {};
    let decisionValid = false;
    try {
      assertAdversarialStopDecision(payload.decision);
      decisionValid = payload.decision.decisionDigest === payload.decisionDigest &&
        payload.decision.action === payload.action &&
        payload.decision.workId === request.workId &&
        payload.decision.claimId === payload.claimId &&
        payload.decision.targetDigest === payload.targetDigest &&
        payload.decision.scopeDigest === payload.scopeDigest &&
        payload.decision.reason === payload.reason;
    } catch { decisionValid = false; }
    if (!validDigest(payload.decisionDigest) || !decisionValid ||
        typeof payload.action !== "string" ||
        !validDigest(payload.targetDigest) || !validDigest(payload.scopeDigest) ||
        (payload.action === "pause_for_independent_verification" && !validId(payload.claimId))) {
      anomalies += 1;
      unresolved += 1;
      continue;
    }
    if (payload.claimId !== null && payload.claimId !== undefined) {
      const boundClaims = events.filter((event) =>
        event.type === "red.finding_claimed" && event.payload?.claimId === payload.claimId
      );
      if (!validId(payload.claimId) || boundClaims.length !== 1 ||
          events.indexOf(boundClaims[0]) >= events.indexOf(request) ||
          boundClaims[0].payload?.targetDigest !== payload.targetDigest ||
          boundClaims[0].payload?.scopeDigest !== payload.scopeDigest ||
          boundClaims[0].payload?.claimDigest !== payload.decision.claimDigest ||
          boundClaims[0].payload?.claimDigest !== boundClaims[0].payload?.receiptDigest) {
        anomalies += 1;
        unresolved += 1;
        continue;
      }
    }
    if (payload.action === "stop_experiment_verified_finding") {
      const verifiedAdjudications = adjudications.filter((event) =>
        event.payload?.claimId === payload.claimId &&
        event.payload?.status === "verified_finding" &&
        event.payload?.verifierReceiptDigest === payload.decision?.adjudicationReceiptDigest &&
        event.payload?.targetDigest === payload.targetDigest &&
        event.payload?.scopeDigest === payload.scopeDigest &&
        events.indexOf(event) < events.indexOf(request)
      );
      if (verifiedAdjudications.length !== 1) anomalies += 1;
    }
    const matches = byDecision.get(payload.decisionDigest) ?? [];
    if (matches.length === 0) {
      unresolved += 1;
    } else if (matches.length !== 1 || events.indexOf(matches[0]) <= events.indexOf(request)) {
      anomalies += 1;
    } else {
      const result = matches[0].payload ?? {};
      if (typeof result.status !== "string" || typeof result.cancellationStatus !== "string" ||
          typeof result.containerDestroyed !== "boolean" || typeof result.outcomeUnknown !== "boolean") {
        anomalies += 1;
      } else {
        if (!result.containerDestroyed || result.status === "inconclusive") unconfirmed += 1;
        if (result.outcomeUnknown || result.status === "stopped_outcome_unknown") {
          unknownOutcomeCandidates.push({ request, result });
        }
      }
    }

    if (payload.action === "pause_for_independent_verification") {
      const pauseEnforcement = matches.length === 1 ? matches[0] : null;
      const pauseEnforcementIndex = pauseEnforcement ? events.indexOf(pauseEnforcement) : events.indexOf(request);
      const laterResumes = resumes.filter((event) =>
        event.payload?.claimId === payload.claimId &&
        events.indexOf(event) > pauseEnforcementIndex
      );
      const laterTerminalStops = requests.filter((event) =>
        event !== request && event.payload?.claimId === payload.claimId &&
        events.indexOf(event) > pauseEnforcementIndex &&
        typeof event.payload?.action === "string" &&
        event.payload.action.startsWith("stop_experiment_")
      );
      if (laterResumes.length > 1 || (laterResumes.length > 0 && laterTerminalStops.length > 0)) {
        anomalies += 1;
      } else if (laterResumes.length === 1) {
        const resume = laterResumes[0];
        const matchingAdjudication = adjudications.find((event) =>
          event.payload?.claimId === payload.claimId &&
          event.payload?.verifierReceiptDigest === resume.payload?.adjudicationReceiptDigest &&
          ["not_reproduced", "false_positive"].includes(event.payload?.status) &&
          events.indexOf(event) < events.indexOf(resume)
        );
        if (!validDigest(resume.payload?.decisionDigest) ||
            !validDigest(resume.payload?.adjudicationReceiptDigest) || !matchingAdjudication) {
          anomalies += 1;
        }
      } else if (laterTerminalStops.length === 0) {
        unresolvedPauses += 1;
      }
    }
  }

  for (const candidate of unknownOutcomeCandidates) {
    const claimId = candidate.request.payload?.claimId;
    if (candidate.request.payload?.action === "pause_for_independent_verification" && validId(claimId)) {
      const requestIndex = events.indexOf(candidate.request);
      const resumed = resumes.some((event) => {
        if (event.payload?.claimId !== claimId || events.indexOf(event) <= requestIndex) return false;
        return adjudications.some((adjudication) =>
          adjudication.payload?.claimId === claimId &&
          adjudication.payload?.verifierReceiptDigest === event.payload?.adjudicationReceiptDigest &&
          ["not_reproduced", "false_positive"].includes(adjudication.payload?.status) &&
          events.indexOf(adjudication) < events.indexOf(event)
        );
      });
      const terminalStop = requests.find((event) =>
        event.payload?.claimId === claimId && events.indexOf(event) > requestIndex &&
        typeof event.payload?.action === "string" && event.payload.action.startsWith("stop_experiment_")
      );
      const resolvedAfterStop = terminalStop && events.some((event) =>
        event.type === "red.finding_resolved" && event.payload?.claimId === claimId &&
        events.indexOf(event) > events.indexOf(terminalStop)
      );
      if (resumed || resolvedAfterStop) continue;
    }
    unknownOutcomes += 1;
  }

  for (const event of enforcements) {
    const digest = event.payload?.decisionDigest;
    const matches = requests.filter((request) => request.payload?.decisionDigest === digest);
    if (!validDigest(digest) || matches.length !== 1) anomalies += 1;
  }
  for (const resume of resumes) {
    const priorPause = requests.find((event) =>
      event.payload?.action === "pause_for_independent_verification" &&
      event.payload?.claimId === resume.payload?.claimId &&
      events.indexOf(event) < events.indexOf(resume)
    );
    const matchingAdjudication = adjudications.find((event) =>
      event.payload?.claimId === resume.payload?.claimId &&
      event.payload?.verifierReceiptDigest === resume.payload?.adjudicationReceiptDigest &&
      ["not_reproduced", "false_positive"].includes(event.payload?.status) &&
      events.indexOf(event) < events.indexOf(resume)
    );
    let resumeDecisionValid = false;
    try {
      assertAdversarialStopDecision(resume.payload?.decision);
      resumeDecisionValid = resume.payload.decision.decisionDigest === resume.payload.decisionDigest &&
        resume.payload.decision.action === "continue_with_new_probe" &&
        resume.payload.decision.workId === resume.workId &&
        resume.payload.decision.claimId === resume.payload.claimId &&
        resume.payload.decision.adjudicationReceiptDigest === resume.payload.adjudicationReceiptDigest;
    } catch { resumeDecisionValid = false; }
    if (!validDigest(resume.payload?.decisionDigest) ||
        !validId(resume.payload?.claimId) ||
        !validDigest(resume.payload?.adjudicationReceiptDigest) ||
        !resumeDecisionValid || !priorPause || !matchingAdjudication) anomalies += 1;
  }

  return Object.freeze({
    stopRequestCount: requests.length,
    stopEnforcementCount: enforcements.length,
    unresolvedStopRequests: unresolved + unresolvedPauses,
    unconfirmedStops: unconfirmed,
    unknownStopOutcomes: unknownOutcomes,
    stopAnomalies: anomalies,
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
        !validDigest(claim.receiptDigest) || !validDigest(claim.claimDigest) ||
        claim.claimDigest !== claim.receiptDigest || !validDigest(claim.targetDigest) ||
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
    findingResolutionCount: resolutions.length,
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
  const verificationEvents = selected.filter((event) => event.type === "verification.command_observed");
  const providerReceiptCount = verificationEvents.filter((event) => event.payload?.providerReceipt).length;
  const providerReceiptAnomalies = verificationEvents.filter((event) => !providerReceiptIsValid(event)).length;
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
  const findingLifecycle = analyzeFindingLifecycle(selected);
  const stopLifecycle = analyzeStopLifecycle(selected);
  const summary = Object.freeze({
    workId,
    eventCount: selected.length,
    ...findingLifecycle,
    ...stopLifecycle,
    firstSequence: selected[0]?.sequence ?? null,
    lastSequence: selected.at(-1)?.sequence ?? null,
    latestState: latestTransition?.payload?.state ?? null,
    completionClaimed: Boolean(completed),
    verificationVerdict: VERDICTS.has(verification?.payload?.verdict) ? verification.payload.verdict : null,
    unresolvedOperations,
    operationAnomalies,
    providerReceiptCount,
    providerReceiptAnomalies,
    candidatePreparedCount,
    coverage: selected.length === 0 ? "NO_EVENTS" :
      providerReceiptCount > 0 && candidatePreparedCount > 0 ? "INSTRUMENTED_JOURNAL_WITH_PROVIDER_RECEIPTS_AND_GITHUB_CANDIDATE" :
      candidatePreparedCount > 0 ? "INSTRUMENTED_JOURNAL_WITH_GITHUB_CANDIDATE" :
      providerReceiptCount > 0 ? "INSTRUMENTED_JOURNAL_WITH_PROVIDER_RECEIPTS" : "INSTRUMENTED_JOURNAL_ONLY",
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

  const completionIndex = selected.indexOf(completion);
  const acceptance = selected.slice(0, completionIndex).find((event) => event.type === "work.accepted");
  const postCompletionEvents = selected.slice(completionIndex + 1);
  const candidateEvents = selected.filter((event) => event.type === "github.candidate_prepared");
  if (completions.length !== 1 || candidateEvents.length > 1 ||
      postCompletionEvents.some((event) => event.type !== "github.candidate_prepared") ||
      candidateEvents.some((event) => selected.indexOf(event) < completionIndex)) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "DIVERGENCE",
      reason: "The Work has duplicate completion receipts or unauthorized events after completion.",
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

  const prior = selected.slice(0, completionIndex);
  const operationKey = completion.payload?.idempotencyKey;
  const acceptedSource = acceptance?.payload?.sourceProvenance ?? null;
  const completedSource = completion.payload?.sourceProvenance ?? null;
  if ((completedSource?.kind === "github" && acceptedSource?.kind !== "github") ||
      (candidateEvents.length > 0 && acceptedSource?.kind !== "github")) {
    return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "GitHub completion or candidate is not anchored to an accepted pinned source.", projectionDigest: projection.projectionDigest });
  }
  if (acceptedSource?.kind === "github") {
    const sourceMatches = completedSource?.kind === "github" &&
      acceptedSource.owner === completedSource.owner && acceptedSource.repo === completedSource.repo &&
      acceptedSource.ref === completedSource.ref && acceptedSource.commitSha === completedSource.commitSha &&
      acceptedSource.treeSha === completedSource.treeSha && acceptedSource.sourceDigest === completedSource.sourceDigest;
    if (!sourceMatches ||
        completion.payload.verificationTargetSha256 !== targetDigest ||
        typeof completion.payload.verificationTargetPath !== "string" ||
        !/^[a-f0-9]{64}$/.test(completion.payload.verificationSnapshotSha256 ?? "") ||
        typeof completion.payload.verificationSnapshotRef !== "string" ||
        !/^[a-f0-9-]{36}$/.test(completion.payload.verificationAttemptId ?? "") ||
        !Number.isSafeInteger(completion.payload.verificationExecutionAttempt)) {
      return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "GitHub Work completion does not bind the pinned source, verifier snapshot and exact target bytes.", projectionDigest: projection.projectionDigest });
    }
  }
  if (candidateEvents.length > 0) {
    const event = candidateEvents[0];
    const payload = event.payload ?? {};
    const artifactRef = payload.artifactRef;
    if (payload.sourceRef !== acceptedSource.ref ||
        payload.baseCommitSha !== acceptedSource.commitSha ||
        payload.treeSha !== acceptedSource.treeSha ||
        payload.sourceDigest !== acceptedSource.sourceDigest ||
        !/^[a-f0-9]{64}$/.test(payload.candidateDigest ?? "") ||
        !Number.isSafeInteger(payload.changeCount) || payload.changeCount < 1 || payload.changeCount > 128 ||
        !Number.isSafeInteger(payload.changedBytes) || payload.changedBytes < 0 || payload.changedBytes > 384 * 1024 ||
        artifactRef?.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(artifactRef.digest ?? "") ||
        !Number.isSafeInteger(artifactRef.byteLength) || artifactRef.byteLength < 0 ||
        payload.verificationTargetPath !== completion.payload.verificationTargetPath ||
        payload.verificationTargetSha256 !== completion.payload.verificationTargetSha256 ||
        payload.verificationSnapshotSha256 !== completion.payload.verificationSnapshotSha256) {
      return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "Prepared GitHub candidate does not match the pinned source or verified workspace snapshot.", projectionDigest: projection.projectionDigest });
    }
  }
  const stopLifecycle = analyzeStopLifecycle(prior);
  if (stopLifecycle.stopAnomalies > 0) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "STOP_EVIDENCE_DIVERGENCE",
      reason: "Stop requests, enforcement receipts or verifier-resume events are duplicated, unbound or out of order.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (stopLifecycle.unconfirmedStops > 0) {
    return Object.freeze({
      verdict: "FAIL",
      finding: "STOP_ENFORCEMENT_UNCONFIRMED",
      reason: "At least one terminal stop lacks confirmed container teardown.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (stopLifecycle.unresolvedStopRequests > 0) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNENFORCED_STOP_REQUEST",
      reason: "A stop request has no confirmed enforcement or adjudication-driven resume.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (stopLifecycle.unknownStopOutcomes > 0) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "STOP_OUTCOME_UNKNOWN",
      reason: "The process was stopped, but its prior execution outcome remains unknown.",
      projectionDigest: projection.projectionDigest,
    });
  }
  if (!acceptance || typeof operationKey !== "string" || !operationKey) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "This legacy completion lacks accepted Work and operation identity needed for safe correlation.",
      targetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }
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
  const executionProviderId = acceptance?.payload?.executionProvider?.provider?.id ?? null;
  const verificationProvider = acceptance?.payload?.verificationProvider ?? {};
  const verificationProviderId = verificationProvider.provider?.id ?? null;
  const verificationObservations = prior.filter((event) =>
    event.type === "verification.command_observed" &&
    event.payload?.idempotencyKey === operationKey
  );
  if (verificationProviderId && verificationProviderId === executionProviderId) {
    return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "Execution and verification provider identities are not independent.", projectionDigest: projection.projectionDigest });
  }
  if (verificationProvider.mode !== "independent-sandbox-provider" || !verificationProviderId || verificationObservations.length === 0) {
    return Object.freeze({ verdict: "INCONCLUSIVE", finding: "INDEPENDENT_VERIFIER_NOT_ATTESTED", reason: "The completion used a trusted fixture or lacks an independently attested sandbox verifier.", projectionDigest: projection.projectionDigest });
  }
  const snapshotHashes = new Set();
  const attemptIds = new Set();
  for (const event of verificationObservations) {
    const payload = event.payload ?? {};
    if (payload.providerIdentity?.id !== verificationProviderId ||
        payload.executionMode !== "sandbox-provider" ||
        payload.snapshotReadBackVerified !== true ||
        typeof payload.workspaceSnapshotRef !== "string" ||
        !/^[a-f0-9]{64}$/.test(payload.workspaceSnapshotSha256 ?? "") ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.attemptId ?? "") ||
        !Number.isSafeInteger(payload.executionAttempt) || payload.executionAttempt <= 0 ||
        !/^[a-f0-9]{64}$/.test(payload.commandDefinitionDigest ?? "") ||
        !providerReceiptIsValid(event)) {
      return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "Independent verifier observation or container receipt failed reconciliation.", projectionDigest: projection.projectionDigest });
    }
    snapshotHashes.add(payload.workspaceSnapshotSha256);
    attemptIds.add(payload.attemptId);
  }
  if (snapshotHashes.size !== 1 || attemptIds.size !== verificationObservations.length) {
    return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "Verifier commands did not use one unchanged snapshot or unique attempt identities.", projectionDigest: projection.projectionDigest });
  }
  const lastVerification = verificationObservations.at(-1).payload;
  if (acceptedSource?.kind === "github" &&
      (completion.payload.verificationSnapshotRef !== lastVerification.workspaceSnapshotRef ||
       completion.payload.verificationSnapshotSha256 !== lastVerification.workspaceSnapshotSha256 ||
       completion.payload.verificationAttemptId !== lastVerification.attemptId ||
       completion.payload.verificationExecutionAttempt !== lastVerification.executionAttempt)) {
    return Object.freeze({ verdict: "FAIL", finding: "DIVERGENCE", reason: "Completion receipt does not bind the final independent verifier attempt.", projectionDigest: projection.projectionDigest });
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
      targetObservation.payload?.sha256 !== targetDigest ||
      acceptedSource?.kind === "github" && (targetObservation.payload?.path !== completion.payload.verificationTargetPath || completion.payload.verificationTargetSha256 !== targetDigest)) {
    return Object.freeze({
      verdict: "INCONCLUSIVE",
      finding: "UNKNOWN",
      reason: "No unique post-verification observation confirms the target digest at completion time.",
      targetDigest,
      projectionDigest: projection.projectionDigest,
    });
  }

  const requiresSandbox = prior.some((event) =>
    event.type === "red.finding_claimed" || event.type === "adversarial.stop_requested"
  );
  const provenance = analyzeVerificationProvenance(prior, {
    completion,
    verification,
    targetObservation,
    operationKey,
    targetDigest,
    requiresSandbox,
    verificationProviderId,
  });
  if (!provenance.valid) {
    return Object.freeze({
      verdict: provenance.inconclusive ? "INCONCLUSIVE" : "FAIL",
      finding: provenance.inconclusive ? "VERIFIER_PROVENANCE_UNAVAILABLE" : "VERIFIER_PROVENANCE_DIVERGENCE",
      reason: provenance.reason,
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
