export async function verifyWork({ gate, store, workId, commandIds, targetDigest = null, idempotencyKey = null }) {
  if (!Array.isArray(commandIds) || commandIds.length === 0) {
    return { verdict: "INCONCLUSIVE", reason: "No verification commands were locked at intake", evidenceRefs: [] };
  }

  const evidenceRefs = [];
  const observations = [];
  let verdict = "PASS";

  for (const commandId of commandIds) {
    let result;
    try {
      if (typeof gate?.runVerificationAllowlisted !== "function") {
        throw new Error("Independent verification provider is not configured; execution provider fallback is forbidden");
      }
      result = await gate.runVerificationAllowlisted(commandId);
    } catch (error) {
      observations.push({ commandId, outcome: "not_run", error: error.message });
      verdict = "INCONCLUSIVE";
      break;
    }

    const output = [
      `command: ${commandId}`,
      `exitCode: ${result.exitCode}`,
      `signal: ${result.signal ?? ""}`,
      `timedOut: ${result.timedOut}`,
      `executionMode: ${result.executionMode ?? "unknown"}`,
      `providerIdentity: ${result.providerIdentity ? JSON.stringify(result.providerIdentity) : "none"}`,
      `providerReceipt: ${result.providerReceipt ? JSON.stringify(result.providerReceipt) : "none"}`,
      `workspaceSnapshotRef: ${result.workspaceSnapshotRef ?? "none"}`,
      `workspaceSnapshotSha256: ${result.workspaceSnapshotSha256 ?? "none"}`,
      `snapshotReadBackVerified: ${result.snapshotReadBackVerified ?? false}`,
      `trustedHostReason: ${result.trustedHostReason ?? "none"}`,
      `stdout:\n${result.stdout}`,
      `stderr:\n${result.stderr}`,
    ].join("\n");
    const evidence = await store.putArtifact(output, { mediaType: "text/plain; charset=utf-8" });
    evidenceRefs.push(evidence);
    if (typeof store.appendEvent === "function") {
      await store.appendEvent({
        workId,
        type: "verification.command_observed",
        payload: {
          idempotencyKey,
          commandId,
          exitCode: result.exitCode,
          signal: result.signal ?? null,
          timedOut: result.timedOut,
          spawnError: result.spawnError ?? null,
          outputTruncated: result.outputTruncated,
          executionMode: result.executionMode ?? "unknown",
          providerIdentity: result.providerIdentity ?? null,
          providerReceipt: result.providerReceipt ?? null,
          attemptId: result.attemptId ?? null,
          executionAttempt: result.executionAttempt ?? null,
          commandDefinitionDigest: result.commandDefinitionDigest ?? null,
          workspaceSnapshotRef: result.workspaceSnapshotRef ?? null,
          workspaceSnapshotSha256: result.workspaceSnapshotSha256 ?? null,
          snapshotReadBackVerified: result.snapshotReadBackVerified ?? false,
          trustedHostReason: result.trustedHostReason ?? null,
          evidenceRef: evidence,
          evidenceRefDigest: evidence.digest,
        },
      });
    }
    observations.push({
      commandId,
      exitCode: result.exitCode,
      signal: result.signal,
      timedOut: result.timedOut,
      spawnError: result.spawnError,
      outputTruncated: result.outputTruncated,
      executionMode: result.executionMode ?? "unknown",
      providerIdentity: result.providerIdentity ?? null,
      providerReceipt: result.providerReceipt ?? null,
      attemptId: result.attemptId ?? null,
      executionAttempt: result.executionAttempt ?? null,
      commandDefinitionDigest: result.commandDefinitionDigest ?? null,
      workspaceSnapshotRef: result.workspaceSnapshotRef ?? null,
      workspaceSnapshotSha256: result.workspaceSnapshotSha256 ?? null,
      snapshotReadBackVerified: result.snapshotReadBackVerified ?? false,
      trustedHostReason: result.trustedHostReason ?? null,
      evidenceRef: evidence,
    });

    // A sandbox result without a read-back-verified input is not attributable to the authorized snapshot.
    if (result.executionMode === "sandbox-provider" && result.snapshotReadBackVerified !== true) {
      verdict = "INCONCLUSIVE";
      break;
    }
    // A non-zero exit is a concrete failure once the input snapshot is attested.
    if (result.exitCode !== null && result.exitCode !== 0) {
      verdict = "FAIL";
      break;
    }
    if (result.timedOut || result.spawnError || result.exitCode === null ||
        result.signal !== null && result.signal !== undefined || result.outputTruncated) {
      verdict = "INCONCLUSIVE";
      break;
    }
  }

  const verdictArtifact = await store.putArtifact(JSON.stringify({
    schemaVersion: 1,
    workId,
    targetDigest,
    verifierVersion: "operator-allowlist/v1",
    verdict,
    observations,
  }, null, 2), { mediaType: "application/vnd.ngen.verify-result+json" });
  evidenceRefs.push(verdictArtifact);

  return { verdict, observations, evidenceRefs, targetDigest };
}
