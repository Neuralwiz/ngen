export async function verifyWork({ gate, store, workId, commandIds, targetDigest = null, verifyManifestDigest }) {
  if (!Array.isArray(commandIds) || commandIds.length === 0) {
    return { verdict: "INCONCLUSIVE", reason: "No verification commands were locked at intake", evidenceRefs: [] };
  }

  const evidenceRefs = [];
  const observations = [];
  let verdict = "PASS";

  for (const commandId of commandIds) {
    let result;
    try {
      result = await gate.runAllowlisted(commandId);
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
      `stdout:\n${result.stdout}`,
      `stderr:\n${result.stderr}`,
    ].join("\n");
    const evidence = await store.putArtifact(output, { mediaType: "text/plain; charset=utf-8" });
    evidenceRefs.push(evidence);
    observations.push({
      commandId,
      exitCode: result.exitCode,
      signal: result.signal,
      timedOut: result.timedOut,
      spawnError: result.spawnError,
      outputTruncated: result.outputTruncated,
      evidenceRef: evidence,
    });

    if (result.timedOut || result.spawnError || result.exitCode === null) {
      verdict = "INCONCLUSIVE";
      break;
    }
    if (result.exitCode !== 0) {
      verdict = "FAIL";
      break;
    }
  }

  const verdictArtifact = await store.putArtifact(JSON.stringify({
    schemaVersion: 1,
    workId,
    targetDigest,
    verifierVersion: "operator-allowlist/v2",
    verifyManifestDigest,
    verdict,
    observations,
  }, null, 2), { mediaType: "application/vnd.ngen.verify-result+json" });
  evidenceRefs.push(verdictArtifact);

  return { verdict, observations, evidenceRefs, targetDigest };
}
