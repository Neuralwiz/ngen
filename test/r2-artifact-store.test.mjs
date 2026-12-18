import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createR2ArtifactStore } from "../cloudflare/r2-artifact-store-client.mjs";
import { canonicalJson, createEventArtifactStore, createEventStore, sha256 } from "../kernel/store.mjs";
import { decideAdversarialStop } from "../kernel/adversarial-policy.mjs";
import { reconstructWorkTimeline } from "../kernel/phantom.mjs";
import { verifyWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";
import { createExploitReceipt, exploitReceiptToFindingClaim, recordExploitReceipt, recordFindingAdjudication, recordFindingResolution } from "../kernel/exploit-receipt.mjs";

const attemptId = "123e4567-e89b-42d3-a456-426614174000";
function makeSnapshotProtocolDouble() {
  const objects = new Map();
  let next = 0;
  return {
    objects,
    async put(snapshot, context) {
      assert.equal(verifyWorkspaceSnapshot(snapshot).valid, true);
      assert.ok(context.deadlineAt > Date.now());
      const snapshotRef = `ngen1_${(++next).toString(16).padStart(32, "0")}`;
      objects.set(snapshotRef, {
        workId: context.workId,
        attemptId: context.attemptId,
        snapshot: {
          ...snapshot,
          blobs: new Map([...snapshot.blobs].map(([key, bytes]) => [key, Buffer.from(bytes)])),
        },
      });
      return { snapshotRef, snapshotSha256: snapshot.snapshotSha256, readBackVerified: true };
    },
    async get(snapshotRef, context) {
      const stored = objects.get(snapshotRef);
      if (!stored) throw new Error("snapshot_missing");
      if (stored.workId !== context.workId || stored.attemptId !== context.attemptId) {
        throw new Error("snapshot_scope_mismatch");
      }
      return stored.snapshot;
    },
  };
}

async function makeEventStore(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-r2-artifact-"));
  const store = createEventStore(root);
  await store.initialize();
  t.after(() => rm(root, { recursive: true, force: true }));
  return store;
}

function makeArtifactInput(refs) {
  return {
    receiptId: "receipt-r2-1",
    workId: "work-r2-1",
    experimentId: "experiment-r2-1",
    attemptId,
    claimId: "claim-r2-1",
    targetDigest: "a".repeat(64),
    scopeDigest: "b".repeat(64),
    harnessDigest: "c".repeat(64),
    commandDefinitionDigest: "d".repeat(64),
    redRunId: "red-run-r2",
    redProducerId: "red-agent-r2",
    redTrustDomain: "red-isolated-domain",
    attackSequenceRef: refs.attack,
    beforeStateRef: refs.before,
    afterStateRef: refs.after,
    runtimeEvidenceRefs: [refs.telemetry],
    observedFailure: { code: "PHYSICS_STALL", classification: "physics", summary: "Physics stopped while inputs continued." },
    startedAt: 100,
    finishedAt: 200,
  };
}

test("R2 Artifact Store uploads, commits, reads back and reconstructs exact artifact bytes", async () => {
  const protocol = makeSnapshotProtocolDouble();
  const store = createR2ArtifactStore({
    workspaceSnapshotStore: protocol,
    workId: "work-r2-1",
    attemptId,
    deadlineAt: () => Date.now() + 60_000,
    maxArtifactBytes: 64 * 1024,
  });
  const bytes = Buffer.from("deterministic attack sequence");
  const reference = await store.putArtifact(bytes, { mediaType: "application/vnd.ngen.attack-sequence+json" });
  const readBack = await store.getArtifact(reference);
  assert.equal(readBack.toString("utf8"), bytes.toString("utf8"));
  assert.equal(reference.digest, sha256(bytes));
  assert.equal(protocol.objects.size, 1);
});

test("R2 ArtifactRef is bound to the exact Work and attempt", async () => {
  const protocol = makeSnapshotProtocolDouble();
  const first = createR2ArtifactStore({
    workspaceSnapshotStore: protocol, workId: "work-one", attemptId,
    deadlineAt: Date.now() + 60_000,
  });
  const second = createR2ArtifactStore({
    workspaceSnapshotStore: protocol, workId: "work-two", attemptId,
    deadlineAt: Date.now() + 60_000,
  });
  const reference = await first.putArtifact(Buffer.from("scoped evidence"));
  await assert.rejects(() => second.getArtifact(reference), /outside the configured Work\/attempt scope/i);
});

test("ExploitReceipt uses the R2 Artifact Store while retaining one canonical Event Journal", async (t) => {
  const protocol = makeSnapshotProtocolDouble();
  const artifactStore = createR2ArtifactStore({
    workspaceSnapshotStore: protocol, workId: "work-r2-1", attemptId,
    deadlineAt: () => Date.now() + 60_000, maxArtifactBytes: 64 * 1024,
  });
  const eventStore = await makeEventStore(t);
  const store = createEventArtifactStore({ eventStore, artifactStore });
  const refs = {
    attack: await store.putArtifact(Buffer.from("left,left,right"), { mediaType: "application/vnd.ngen.attack-sequence+json" }),
    before: await store.putArtifact(Buffer.from("player.x=0"), { mediaType: "text/plain" }),
    after: await store.putArtifact(Buffer.from("player.x=999"), { mediaType: "text/plain" }),
    telemetry: await store.putArtifact(Buffer.from("fps=0;physics=stalled"), { mediaType: "text/plain" }),
  };
  const receipt = createExploitReceipt(makeArtifactInput(refs));
  const result = await recordExploitReceipt(receipt, store);
  const events = await store.readEvents(receipt.workId);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "red.finding_claimed");
  assert.equal(events[0].payload.claimId, receipt.claimId);
  const storedReceipt = await store.getArtifact(result.receiptRef);
  assert.equal(JSON.parse(storedReceipt.toString("utf8")).evidenceDigest, receipt.evidenceDigest);
  assert.ok(protocol.objects.size >= 5);
});

test("R2 Artifact Store detects corrupted reconstructed blob bytes", async () => {
  const protocol = makeSnapshotProtocolDouble();
  const store = createR2ArtifactStore({
    workspaceSnapshotStore: protocol, workId: "work-r2-1", attemptId,
    deadlineAt: Date.now() + 60_000,
  });
  const reference = await store.putArtifact(Buffer.from("original"));
  const snapshotRef = /^r2snapshot:(ngen1_[a-f0-9]{32}):/.exec(reference.storageKey)?.[1];
  assert.ok(snapshotRef);
  const snapshot = protocol.objects.get(snapshotRef).snapshot;
  const entry = snapshot.manifest.entries[0];
  snapshot.blobs.set(entry.blobRef, Buffer.from("tampered"));
  await assert.rejects(() => store.getArtifact(reference), /snapshot failed reconstruction|does not match|failed digest/i);
});


test("R2 Artifact Store carries the complete claim, adjudication and regression evidence chain", async (t) => {
  const protocol = makeSnapshotProtocolDouble();
  const artifactStore = createR2ArtifactStore({
    workspaceSnapshotStore: protocol, workId: "work-r2-lifecycle", attemptId,
    deadlineAt: () => Date.now() + 60_000, maxArtifactBytes: 64 * 1024,
  });
  const eventStore = await makeEventStore(t);
  const store = createEventArtifactStore({ eventStore, artifactStore });
  const refs = {
    attack: await store.putArtifact(Buffer.from("left,left,right"), { mediaType: "application/vnd.ngen.attack-sequence+json" }),
    before: await store.putArtifact(Buffer.from("player.x=0"), { mediaType: "text/plain" }),
    after: await store.putArtifact(Buffer.from("player.x=999"), { mediaType: "text/plain" }),
    telemetry: await store.putArtifact(Buffer.from("fps=0;physics=stalled"), { mediaType: "text/plain" }),
  };
  const receipt = createExploitReceipt(makeArtifactInput(refs));
  await recordExploitReceipt(receipt, store);
  const claim = exploitReceiptToFindingClaim(receipt);
  const verifierReceipt = {
    schema: "ngen.verifier-adjudication.v1",
    status: "verified_finding",
    claimId: claim.claimId,
    targetDigest: claim.targetDigest,
    scopeDigest: claim.scopeDigest,
    verifierRunId: "verify-run-r2",
    verifierTrustDomain: "verifier-container-domain",
  };
  const verifierReceiptDigest = sha256(Buffer.from(canonicalJson(verifierReceipt)));
  const adjudication = {
    status: "verified_finding",
    ...claim,
    verifierRunId: "verify-run-r2",
    verifierId: "verifier-r2",
    verifierTrustDomain: "verifier-container-domain",
    evidenceDigest: "c".repeat(64),
  };
  const verifyAdjudicationReceipt = async () => ({ status: "passed", receiptDigest: verifierReceiptDigest });
  const decision = await decideAdversarialStop({
    workId: receipt.workId,
    experimentId: receipt.experimentId,
    targetDigest: receipt.targetDigest,
    scopeDigest: receipt.scopeDigest,
    round: 1, maxRounds: 5, probesUsed: 1, maxProbes: 10,
    budgetRemaining: 5, repeatedFailureCount: 0, maxRepeatedFailures: 3,
    emergencyStop: false, scopeViolation: false, isolationFailure: false,
    claim, adjudication,
  }, { verifyAdjudicationReceipt });
  await recordFindingAdjudication({
    receipt, adjudication, decision, verifierReceipt, store, verifyAdjudicationReceipt,
  });

  const regressionReceipt = {
    schema: "ngen.regression-receipt.v1",
    status: "PASS",
    claimId: receipt.claimId,
    workId: receipt.workId,
    experimentId: receipt.experimentId,
    repairedTargetDigest: "f".repeat(64),
    scopeDigest: receipt.scopeDigest,
    attackSequenceDigest: receipt.attackSequenceRef.digest,
    verifierRunId: "regression-run-r2",
    verifierId: "regression-verifier-r2",
    verifierTrustDomain: "regression-container-domain",
    evidenceDigest: "e".repeat(64),
  };
  const regressionDigest = sha256(Buffer.from(canonicalJson(regressionReceipt)));
  await recordFindingResolution({
    receipt,
    regressionReceipt,
    store,
    verifyRegressionReceipt: async () => ({ status: "passed", receiptDigest: regressionDigest }),
  });

  const timeline = reconstructWorkTimeline({ events: await store.readEvents(receipt.workId), workId: receipt.workId });
  assert.equal(timeline.summary.findingClaimCount, 1);
  assert.equal(timeline.summary.findingAdjudicatedCount, 1);
  assert.equal(timeline.summary.findingResolutionCount, 1);
  assert.equal(timeline.summary.unresolvedFindings, 0);
  assert.ok(protocol.objects.size >= 7);
});
