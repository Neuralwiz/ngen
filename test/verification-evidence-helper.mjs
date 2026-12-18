import { canonicalJson, sha256 } from "../kernel/store.mjs";

const ATTEMPT_ID = "123e4567-e89b-42d3-a456-426614174000";
const IMAGE_DIGEST = "1".repeat(64);
const SNAPSHOT_DIGEST = "2".repeat(64);
const COMMAND_DIGEST = "3".repeat(64);
const STDOUT_DIGEST = "4".repeat(64);
const STDERR_DIGEST = "5".repeat(64);

export async function appendVerifiedCompletion(store, workId, digest, key = `attempt-${workId}`, verifierVerdict = "PASS", includeTargetObservation = true) {
  const snapshotRef = `snapshot:${SNAPSHOT_DIGEST}`;
  const evidenceRef = {
    algorithm: "sha256", digest: "6".repeat(64), byteLength: 128,
    mediaType: "text/plain; charset=utf-8", storageKey: "test:evidence",
  };
  const verdictRef = {
    algorithm: "sha256", digest: "7".repeat(64), byteLength: 256,
    mediaType: "application/vnd.ngen.verify-result+json", storageKey: "test:verdict",
  };
  const providerIdentity = {
    id: "cloudflare.verification-container",
    version: "1.0.0",
    runtimeDigest: IMAGE_DIGEST,
  };
  const unsignedReceipt = {
    protocolVersion: "ngen.container-receipt.v1",
    workId,
    attemptId: ATTEMPT_ID,
    executionAttempt: 1,
    snapshotRef,
    snapshotSha256: SNAPSHOT_DIGEST,
    commandId: "verify.test",
    commandDefinitionDigest: COMMAND_DIGEST,
    imageRef: `registry.example/ngen-verifier@sha256:${IMAGE_DIGEST}`,
    imageDigest: IMAGE_DIGEST,
    networkPolicy: "deny",
    credentialsPolicy: "deny",
    startedAt: 100,
    finishedAt: 110,
    containerDestroyed: true,
    exitCode: 0,
    timedOut: false,
    stdoutSha256: STDOUT_DIGEST,
    stderrSha256: STDERR_DIGEST,
  };
  const providerReceipt = {
    ...unsignedReceipt,
    receiptSha256: sha256(Buffer.from(canonicalJson(unsignedReceipt))),
  };
  const evidenceRefs = [evidenceRef, verdictRef];

  const existingEvents = await store.readEvents(workId);
  if (!existingEvents.some((event) => event.type === "work.accepted")) {
    await store.appendEvent({
      workId,
      type: "work.accepted",
      payload: {
        goal: "synthetic verifier provenance fixture",
        executionProvider: {
          mode: "sandbox-provider",
          provider: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "8".repeat(64) },
        },
        verificationProvider: {
          mode: "independent-sandbox-provider",
          provider: providerIdentity,
        },
      },
    });
  
  }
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
    type: "verification.command_observed",
    payload: {
      idempotencyKey: key,
      commandId: "verify.test",
      exitCode: 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      outputTruncated: false,
      executionMode: "sandbox-provider",
      providerIdentity,
      providerReceipt,
      attemptId: ATTEMPT_ID,
      executionAttempt: 1,
      commandDefinitionDigest: COMMAND_DIGEST,
      workspaceSnapshotRef: snapshotRef,
      workspaceSnapshotSha256: SNAPSHOT_DIGEST,
      snapshotReadBackVerified: true,
      trustedHostReason: null,
      evidenceRef,
      evidenceRefDigest: evidenceRef.digest,
    },
  });
  await store.appendEvent({
    workId,
    type: "verification.completed",
    payload: {
      idempotencyKey: key,
      verdict: verifierVerdict,
      targetDigest: digest,
      evidenceRefs,
    },
  });
  if (includeTargetObservation) {
    await store.appendEvent({
      workId,
      type: "target.observed",
      payload: { idempotencyKey: key, path: "src/target.mjs", sha256: digest },
    });
  }
  await store.appendEvent({
    workId,
    type: "work.completed",
    payload: {
      idempotencyKey: key,
      status: "verified",
      targetDigest: digest,
      evidenceRefs,
      verificationCommandIds: ["verify.test"],
      verificationCommandCount: 1,
      verificationCommandId: "verify.test",
      verificationExecutionMode: "sandbox-provider",
      verificationTrustedHostReason: null,
      verificationProviderId: providerIdentity.id,
      verificationProviderRuntimeDigest: providerIdentity.runtimeDigest,
      verificationReceiptSha256: providerReceipt.receiptSha256,
      verificationCommandDefinitionDigest: COMMAND_DIGEST,
      verificationEvidenceRefDigest: evidenceRef.digest,
      verificationSnapshotRef: snapshotRef,
      verificationSnapshotSha256: SNAPSHOT_DIGEST,
      verificationAttemptId: ATTEMPT_ID,
      verificationExecutionAttempt: 1,
      verificationTargetPath: "src/target.mjs",
      verificationTargetSha256: digest,
    },
  });
}
