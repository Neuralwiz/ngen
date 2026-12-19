import { createHash } from "node:crypto";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const isDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function inconclusive(reason, details = {}) {
  return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", classification: "OWNER_REVIEW_REQUIRED", reason, ...details };
}

/**
 * Read-only reconciliation. It never resumes, retries, verifies by executing commands,
 * rolls back, or writes to the workspace. Ambiguous effect outcomes stay inconclusive.
 */
export async function reconcileWork({ store, gate, work }) {
  if (!store || !gate || !work || typeof work.id !== "string" ||
      !Array.isArray(work.allowedPaths) || work.allowedPaths.length === 0) {
    throw new TypeError("store, gate and a Work ID with allowedPaths are required");
  }

  const events = await store.readEvents(work.id);
  if (events.length === 0) {
    return { status: "CLEAN", verdict: "INCONCLUSIVE", classification: "NO_JOURNAL_HISTORY", reason: "No journal history exists; no recovery action was needed.", events: [] };
  }

  const completed = events.filter((event) => event.type === "work.completed");
  const started = events.filter((event) => event.type === "operation.started");
  const settled = events.filter((event) => event.type === "operation.settled");
  const rolledBack = events.filter((event) => event.type === "operation.rolled_back");

  const startsByKey = new Map();
  for (const event of started) {
    const key = event.payload?.idempotencyKey;
    if (typeof key !== "string" || startsByKey.has(key)) {
      return inconclusive("Journal contains a missing or duplicate operation idempotency key.");
    }
    startsByKey.set(key, event);
  }

  const settlementsByKey = new Map();
  for (const event of settled) {
    const key = event.payload?.idempotencyKey;
    if (!startsByKey.has(key) || settlementsByKey.has(key)) {
      return inconclusive("Operation settlement does not map one-to-one to a recorded intent.");
    }
    if (!["applied", "conflict"].includes(event.payload?.outcome)) {
      return inconclusive("Operation settlement has an unsupported outcome.");
    }
    settlementsByKey.set(key, event);
  }

  const rollbackKeys = new Set();
  for (const event of rolledBack) {
    const key = event.payload?.idempotencyKey;
    if (!startsByKey.has(key) || rollbackKeys.has(key)) {
      return inconclusive("Rollback receipt does not map one-to-one to a recorded operation.");
    }
    rollbackKeys.add(key);
  }

  const eventIndex = new Map(events.map((event, index) => [event, index]));
  for (const settlementEvent of settled) {
    const key = settlementEvent.payload?.idempotencyKey;
    const intentEvent = startsByKey.get(key);
    if (!intentEvent || eventIndex.get(intentEvent) >= eventIndex.get(settlementEvent)) {
      return inconclusive("Operation settlement appears before its durable intent.", { operationKey: key });
    }
  }
  for (const rollbackEvent of rolledBack) {
    const key = rollbackEvent.payload?.idempotencyKey;
    const settlementEvent = settled.find((event) => event.payload?.idempotencyKey === key);
    if (!settlementEvent || eventIndex.get(settlementEvent) >= eventIndex.get(rollbackEvent)) {
      return inconclusive("Rollback receipt appears before its applied settlement.", { operationKey: key });
    }
  }
  if (completed.length === 1 && events.at(-1) !== completed[0]) {
    return inconclusive("Events appear after the terminal completion receipt.");
  }

  const unresolved = [...startsByKey.keys()].filter((key) => !settlementsByKey.has(key));
  if (unresolved.length) {
    return inconclusive("An operation intent has no durable settlement. The effect may or may not have occurred; automatic replay is forbidden.", { unresolvedOperationKeys: unresolved });
  }

  let grant;
  try {
    grant = await gate.beginWork({ allowedPaths: work.allowedPaths, commandIds: [], budget: work.budget ?? {} });
    const finalByPath = new Map();
    for (const [key, startEvent] of startsByKey) {
      const intent = startEvent.payload ?? {};
      if (intent.capability !== "fs.patch_cas" || typeof intent.path !== "string" ||
          !isDigest(intent.expectedSha256) || !isDigest(intent.proposedSha256)) {
        return inconclusive("Operation intent is incomplete or unsupported.", { operationKey: key });
      }
      const beforeBytes = await store.getArtifact(intent.beforeArtifact);
      if (sha256(beforeBytes) !== intent.expectedSha256) {
        return inconclusive("The recorded before-image artifact does not match the operation's expected digest.", { operationKey: key });
      }
      const settlement = settlementsByKey.get(key).payload;
      if (settlement.outcome === "applied") {
        if (settlement.resultSha256 !== intent.proposedSha256) {
          return inconclusive("Applied settlement digest does not match the proposed digest.", { operationKey: key });
        }
        const proposedRef = settlement.proposedArtifact;
        const proposedBytes = await store.getArtifact(proposedRef);
        if (sha256(proposedBytes) !== intent.proposedSha256) {
          return inconclusive("The proposed artifact does not match the recorded operation digest.", { operationKey: key });
        }
        finalByPath.set(intent.path, {
          expectedCurrentSha256: rollbackKeys.has(key) ? intent.expectedSha256 : intent.proposedSha256,
          operationKey: key,
        });
        if (rollbackKeys.has(key)) {
          const rollback = rolledBack.find((event) => event.payload?.idempotencyKey === key)?.payload;
          if (!isDigest(rollback?.restoredSha256) || rollback.restoredSha256 !== intent.expectedSha256) {
            return inconclusive("Rollback receipt does not prove restoration of the original before-image.", { operationKey: key });
          }
        }
      } else {
        if (!isDigest(settlement.currentSha256)) {
          return inconclusive("Conflict settlement is missing its observed current digest.", { operationKey: key });
        }
        finalByPath.set(intent.path, { expectedCurrentSha256: settlement.currentSha256, operationKey: key });
      }
    }

    for (const [relativePath, expected] of finalByPath) {
      const current = await gate.read(relativePath);
      if (current.sha256 !== expected.expectedCurrentSha256) {
        return inconclusive("Workspace content differs from the last durable operation outcome; no overwrite or repair was attempted.", {
          path: relativePath,
          expectedSha256: expected.expectedCurrentSha256,
          currentSha256: current.sha256,
          operationKey: expected.operationKey,
        });
      }
    }

    const latestObservedByPath = new Map();
    for (const event of events) {
      if (event.type !== "observation.recorded" || !Array.isArray(event.payload?.observedFiles)) continue;
      for (const file of event.payload.observedFiles) {
        if (typeof file.path !== "string" || !isDigest(file.sha256)) {
          return inconclusive("An observation record is malformed.");
        }
        const bytes = await store.getArtifact(file.artifactRef);
        if (sha256(bytes) !== file.sha256 || bytes.byteLength !== file.byteLength) {
          return inconclusive("An observation artifact does not match its recorded digest or length.", { path: file.path });
        }
        latestObservedByPath.set(file.path, file.sha256);
      }
    }
    for (const [relativePath, expectedSha256] of latestObservedByPath) {
      if (finalByPath.has(relativePath)) continue;
      const current = await gate.read(relativePath);
      if (current.sha256 !== expectedSha256) {
        return inconclusive("An observed file changed outside the recorded operation history.", {
          path: relativePath,
          expectedSha256,
          currentSha256: current.sha256,
        });
      }
    }

    for (const event of events) {
      const refs = [
        ...(Array.isArray(event.payload?.evidenceRefs) ? event.payload.evidenceRefs : []),
        ...(event.payload?.beforeArtifact ? [event.payload.beforeArtifact] : []),
        ...(event.payload?.proposedArtifact ? [event.payload.proposedArtifact] : []),
      ];
      for (const ref of refs) await store.getArtifact(ref);
    }

    if (completed.length > 1) return inconclusive("Work has multiple completion receipts.");
    if (completed.length === 1) {
      const receipt = completed[0].payload ?? {};
      if (receipt.status !== "verified" || !isDigest(receipt.targetDigest)) {
        return inconclusive("Completion receipt is malformed.");
      }
      const finalTarget = [...finalByPath.values()].at(-1);
      if (finalTarget && finalTarget.expectedCurrentSha256 !== receipt.targetDigest) {
        return inconclusive("Completion receipt target does not match the reconciled workspace state.");
      }
      return { status: "COMPLETED", verdict: "PASS", classification: "COMPLETED_RECEIPT_RECONCILED", recovered: true, events };
    }

    return {
      status: "INCONCLUSIVE",
      verdict: "INCONCLUSIVE",
      classification: "EFFECTS_RECONCILED_BUT_WORK_NOT_TERMINAL",
      reason: "Recorded effects and referenced artifacts are internally consistent, but no terminal completion receipt exists. Human or higher-level policy must decide the next step; this API will not resume execution.",
      events,
    };
  } catch (error) {
    return inconclusive("Reconciliation could not prove consistency; no workspace mutation was attempted.", { detail: String(error.message ?? error).slice(0, 500) });
  } finally {
    if (grant) gate.endWork();
  }
}
