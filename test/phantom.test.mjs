import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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


const sha256Text = (value) => createHash("sha256").update(value).digest("hex");
function makeContainerReceipt({ workId, attemptId, commandId, snapshotRef, snapshotSha256, imageDigest, stdout = "ok" }) {
  const receipt = {
    protocolVersion: "ngen.container-receipt.v1",
    workId,
    attemptId,
    executionAttempt: 1,
    snapshotRef,
    snapshotSha256,
    commandId,
    commandDefinitionDigest: "1".repeat(64),
    imageRef: "registry.cloudflare.com/account/ngen@sha256:" + imageDigest,
    imageDigest,
    networkPolicy: "deny",
    credentialsPolicy: "deny",
    startedAt: 10,
    finishedAt: 20,
    containerDestroyed: true,
    exitCode: 0,
    timedOut: false,
    stdoutSha256: sha256Text(stdout),
    stderrSha256: sha256Text(""),
  };
  receipt.receiptSha256 = sha256Text(JSON.stringify(receipt));
  return receipt;
}

async function appendProviderVerifiedCompletion(store, workId, digest, { omitVerifierReceipt = false, tamperVerifierReceipt = false, sameProvider = false } = {}) {
  const executionProvider = { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "a".repeat(64) };
  const verificationProvider = { id: sameProvider ? executionProvider.id : "cloudflare.verification-container", version: "1.0.0", runtimeDigest: "b".repeat(64) };
  const snapshotDigest = "c".repeat(64);
  const executionAttemptId = "123e4567-e89b-42d3-a456-426614174000";
  const verificationAttemptId = "123e4567-e89b-42d3-a456-426614174001";
  const executionSnapshotRef = "ngen1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const verificationSnapshotRef = "ngen1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const executionCommand = "ngen.node-tests";
  const verificationCommand = "ngen.node-tests";
  const commandDigest = "1".repeat(64);
  const executionReceipt = makeContainerReceipt({
    workId, attemptId: executionAttemptId, commandId: executionCommand,
    snapshotRef: executionSnapshotRef, snapshotSha256: snapshotDigest, imageDigest: executionProvider.runtimeDigest,
    stdout: "execution-ok",
  });
  let verificationReceipt = makeContainerReceipt({
    workId, attemptId: verificationAttemptId, commandId: verificationCommand,
    snapshotRef: verificationSnapshotRef, snapshotSha256: snapshotDigest, imageDigest: verificationProvider.runtimeDigest,
    stdout: "verification-ok",
  });
  if (tamperVerifierReceipt) verificationReceipt.imageDigest = "c".repeat(64);
  await store.appendEvent({
    workId, type: "work.accepted",
    payload: {
      executionCommandIds: [executionCommand],
      verificationCommandIds: [verificationCommand],
      executionProvider: { mode: "sandbox-provider", provider: executionProvider },
      verificationProvider: { mode: "independent-sandbox-provider", provider: verificationProvider },
      snapshotReadOnlyPaths: ["test"],
    },
  });
  const key = "provider-completion-" + workId;
  await store.appendEvent({
    workId, type: "operation.started",
    payload: { idempotencyKey: key, capability: "exec.run_allowlisted", commandId: executionCommand, proposedSha256: digest },
  });
  await store.appendEvent({
    workId, type: "operation.settled",
    payload: {
      idempotencyKey: key, capability: "exec.run_allowlisted", commandId: executionCommand,
      outcome: "completed", exitCode: 0, timedOut: false, outputTruncated: false,
      providerIdentity: executionProvider, providerReceipt: executionReceipt,
      attemptId: executionAttemptId, executionAttempt: 1, commandDefinitionDigest: commandDigest,
      workspaceSnapshotRef: executionSnapshotRef, workspaceSnapshotSha256: snapshotDigest,
      snapshotReadBackVerified: true,
    },
  });
  const patchKey = "patch-" + workId;
  await store.appendEvent({
    workId, type: "operation.started",
    payload: { idempotencyKey: patchKey, capability: "fs.patch_cas", proposedSha256: digest },
  });
  await store.appendEvent({
    workId, type: "operation.settled",
    payload: { idempotencyKey: patchKey, outcome: "applied", resultSha256: digest },
  });
  await store.appendEvent({
    workId, type: "verification.command_observed",
    payload: {
      commandId: verificationCommand, exitCode: 0, timedOut: false, outputTruncated: false,
      executionMode: "sandbox-provider", providerIdentity: verificationProvider,
      ...(omitVerifierReceipt ? {} : { providerReceipt: verificationReceipt }),
      attemptId: verificationAttemptId, executionAttempt: 1, commandDefinitionDigest: commandDigest,
      workspaceSnapshotRef: verificationSnapshotRef, workspaceSnapshotSha256: snapshotDigest,
      workspaceTargetPath: "src/target.mjs", workspaceTargetSha256: digest,
      targetPath: "src/target.mjs", targetDigest: digest,
      snapshotReadBackVerified: true,
    },
  });
  await store.appendEvent({
    workId, type: "verification.completed",
    payload: {
      idempotencyKey: patchKey, verdict: "PASS", targetDigest: digest,
      evidenceRefs: [{ algorithm: "sha256", digest: "f".repeat(64), byteLength: 16 }],
    },
  });
  await store.appendEvent({
    workId, type: "target.observed",
    payload: { idempotencyKey: patchKey, path: "src/target.mjs", sha256: digest },
  });
  await store.appendEvent({
    workId, type: "work.completed",
    payload: { idempotencyKey: patchKey, status: "verified", targetDigest: digest },
  });
}

test("PHANTOM reconciles separate execution and verifier container receipts without exposing raw receipts", async (t) => {
  const store = await makeStore(t);
  const digest = "a".repeat(64);
  await appendProviderVerifiedCompletion(store, "work-container-proof", digest);
  const events = await store.readEvents();
  const projection = reconstructWorkTimeline({ events, workId: "work-container-proof" });
  assert.equal(projection.version, "phantom.timeline.v2");
  assert.equal(projection.summary.providerReceiptCount, 2);
  assert.equal(projection.summary.providerReceiptAnomalies, 0);
  assert.equal(projection.summary.snapshotReadBackAttestedCount, 2);
  const verifierEvent = projection.timeline.find((event) => event.type === "verification.command_observed");
  assert.ok(verifierEvent.payload.providerReceiptDigest);
  assert.equal(verifierEvent.payload.containerDestroyed, true);
  assert.equal(verifierEvent.payload.snapshotReadBackVerified, true);
  assert.equal("providerReceipt" in verifierEvent.payload, false);
  const challenge = challengeCompletion({ events, workId: "work-container-proof", observedTargetDigest: digest });
  assert.equal(challenge.verdict, "INCONCLUSIVE");
  assert.equal(challenge.finding, "CONSISTENT_WITH_OBSERVATION");
});

test("PHANTOM rejects missing or tampered Cloudflare verifier receipts", async (t) => {
  for (const [workId, options] of [
    ["work-missing-verifier-receipt", { omitVerifierReceipt: true }],
    ["work-tampered-verifier-receipt", { tamperVerifierReceipt: true }],
  ]) {
    const store = await makeStore(t);
    const digest = "b".repeat(64);
    await appendProviderVerifiedCompletion(store, workId, digest, options);
    const challenge = challengeCompletion({ events: await store.readEvents(), workId, observedTargetDigest: digest });
    assert.equal(challenge.verdict, "FAIL");
    assert.equal(challenge.finding, "DIVERGENCE");
  }
});


test("PHANTOM rejects an execution provider reused as the verifier identity", async (t) => {
  const store = await makeStore(t);
  const digest = "d".repeat(64);
  await appendProviderVerifiedCompletion(store, "work-same-provider", digest, { sameProvider: true });
  const challenge = challengeCompletion({ events: await store.readEvents(), workId: "work-same-provider", observedTargetDigest: digest });
  assert.equal(challenge.verdict, "FAIL");
  assert.equal(challenge.finding, "DIVERGENCE");
});


async function appendGitHubCandidateCompletion(store, workId, { mismatchCandidate = false } = {}) {
  const targetDigest = "d".repeat(64);
  const snapshotDigest = "e".repeat(64);
  const sourceProvenance = {
    kind: "github", owner: "acme", repo: "demo", ref: "main",
    commitSha: "a".repeat(40), treeSha: "b".repeat(40), sourceDigest: "c".repeat(64),
  };
  const verificationProvider = { id: "test.verifier", version: "1.0.0", runtimeDigest: "f".repeat(64) };
  const patchKey = "github-patch-" + workId;
  await store.appendEvent({
    workId, type: "work.accepted",
    payload: {
      allowedPaths: ["src"], snapshotReadOnlyPaths: ["test"], sourceProvenance,
      executionProvider: { mode: "sandbox-provider", provider: { id: "test.execution", version: "1.0.0", runtimeDigest: "1".repeat(64) } },
      verificationProvider: { mode: "independent-sandbox-provider", provider: verificationProvider },
    },
  });
  await store.appendEvent({
    workId, type: "operation.started",
    payload: { idempotencyKey: patchKey, capability: "fs.patch_cas", proposedSha256: targetDigest },
  });
  await store.appendEvent({
    workId, type: "operation.settled",
    payload: { idempotencyKey: patchKey, outcome: "applied", resultSha256: targetDigest },
  });
  await store.appendEvent({
    workId, type: "verification.command_observed",
    payload: {
      commandId: "test.verify", executionMode: "sandbox-provider",
      providerIdentity: verificationProvider,
      exitCode: 0, timedOut: false, snapshotReadBackVerified: true,
      workspaceSnapshotRef: "snapshot:verified", workspaceSnapshotSha256: snapshotDigest,
      workspaceTargetPath: "src/main.mjs", workspaceTargetSha256: targetDigest,
      targetPath: "src/main.mjs", targetDigest,
    },
  });
  await store.appendEvent({
    workId, type: "verification.completed",
    payload: { idempotencyKey: patchKey, verdict: "PASS", targetDigest, evidenceRefs: [{ algorithm: "sha256", digest: "9".repeat(64), byteLength: 12 }] },
  });
  await store.appendEvent({
    workId, type: "target.observed",
    payload: { idempotencyKey: patchKey, path: "src/main.mjs", sha256: targetDigest },
  });
  await store.appendEvent({
    workId, type: "work.completed",
    payload: {
      idempotencyKey: patchKey, status: "verified", targetDigest,
      sourceProvenance, verificationSnapshotSha256: snapshotDigest,
      verificationTargetPath: "src/main.mjs", verificationTargetSha256: targetDigest,
    },
  });
  await store.appendEvent({
    workId, type: "github.candidate_prepared",
    payload: {
      candidateDigest: "8".repeat(64),
      sourceRef: sourceProvenance.ref,
      baseCommitSha: mismatchCandidate ? "9".repeat(40) : sourceProvenance.commitSha,
      treeSha: sourceProvenance.treeSha, sourceDigest: sourceProvenance.sourceDigest,
      changeCount: 1, changedBytes: 20,
      verificationTargetPath: "src/main.mjs", verificationTargetSha256: targetDigest,
      verificationSnapshotSha256: snapshotDigest,
      artifactRef: { algorithm: "sha256", digest: "7".repeat(64), byteLength: 256 },
    },
  });
  return targetDigest;
}

test("PHANTOM reconciles a prepared GitHub candidate to the pinned source and verifier snapshot", async (t) => {
  const store = await makeStore(t);
  const targetDigest = await appendGitHubCandidateCompletion(store, "work-github-candidate");
  const events = await store.readEvents();
  const projection = reconstructWorkTimeline({ events, workId: "work-github-candidate" });
  assert.equal(projection.summary.candidatePreparedCount, 1);
  assert.equal(projection.summary.coverage, "INSTRUMENTED_JOURNAL_WITH_GITHUB_CANDIDATE");
  const challenge = challengeCompletion({ events, workId: "work-github-candidate", observedTargetDigest: targetDigest });
  assert.equal(challenge.verdict, "INCONCLUSIVE", JSON.stringify(challenge));
  assert.equal(challenge.finding, "CONSISTENT_WITH_OBSERVATION");
});

test("PHANTOM rejects a GitHub candidate based on a different commit", async (t) => {
  const store = await makeStore(t);
  const targetDigest = await appendGitHubCandidateCompletion(store, "work-github-candidate-mismatch", { mismatchCandidate: true });
  const challenge = challengeCompletion({
    events: await store.readEvents(),
    workId: "work-github-candidate-mismatch",
    observedTargetDigest: targetDigest,
  });
  assert.equal(challenge.verdict, "FAIL");
  assert.equal(challenge.finding, "DIVERGENCE");
});
