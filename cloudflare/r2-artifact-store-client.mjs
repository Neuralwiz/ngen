import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWorkspaceSnapshot, verifyWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";
import { sha256 } from "../kernel/store.mjs";

const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const ATTEMPT = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SNAPSHOT_REF = /^ngen1_[a-f0-9]{32}$/;
const ARTIFACT_PATH = "artifact.bin";

function assertContext({ workId, attemptId, deadlineAt }) {
  if (typeof workId !== "string" || !ID.test(workId)) throw new TypeError("R2 Artifact Store requires a stable Work ID");
  if (typeof attemptId !== "string" || !ATTEMPT.test(attemptId)) throw new TypeError("R2 Artifact Store requires a UUID attempt ID");
  if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= Date.now()) throw new TypeError("R2 Artifact Store requires a live Work deadline");
}
function parseStorageKey(value) {
  if (typeof value !== "string" || value.length > 256) throw new TypeError("ArtifactRef storageKey is invalid");
  let parsed;
  try { parsed = JSON.parse(value); } catch { throw new TypeError("ArtifactRef storageKey is malformed"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.keys(parsed).sort().join(",") !== ["attemptId", "path", "snapshotRef", "workId"].sort().join(",") ||
      typeof parsed.workId !== "string" || !ID.test(parsed.workId) ||
      typeof parsed.attemptId !== "string" || !ATTEMPT.test(parsed.attemptId) ||
      typeof parsed.snapshotRef !== "string" || !SNAPSHOT_REF.test(parsed.snapshotRef) ||
      parsed.path !== ARTIFACT_PATH) {
    throw new TypeError("ArtifactRef storageKey does not identify a scoped R2 artifact snapshot");
  }
  return parsed;
}

export function createR2ArtifactStore({
  workspaceSnapshotStore,
  workId,
  attemptId,
  deadlineAt,
  maxArtifactBytes = 1_048_576,
  tempRoot = os.tmpdir(),
  snapshotLimits = {},
} = {}) {
  if (!workspaceSnapshotStore || typeof workspaceSnapshotStore.put !== "function" ||
      typeof workspaceSnapshotStore.get !== "function") {
    throw new TypeError("R2 Artifact Store requires the existing R2 workspace snapshot protocol");
  }
  if (!Number.isSafeInteger(maxArtifactBytes) || maxArtifactBytes <= 0 ||
      typeof tempRoot !== "string" || !tempRoot) {
    throw new TypeError("R2 Artifact Store limits are invalid");
  }
  const initialDeadline = typeof deadlineAt === "function" ? deadlineAt() : deadlineAt;
  assertContext({ workId, attemptId, deadlineAt: initialDeadline });
  const limits = {
    maxEntries: 1,
    maxFileBytes: maxArtifactBytes,
    maxTotalBytes: maxArtifactBytes,
    maxManifestBytes: 64 * 1024,
    ...snapshotLimits,
  };

  async function getArtifact(reference) {
    if (!reference || reference.algorithm !== "sha256" ||
        typeof reference.digest !== "string" || !/^[a-f0-9]{64}$/.test(reference.digest) ||
        !Number.isSafeInteger(reference.byteLength) || reference.byteLength < 0 ||
        typeof reference.mediaType !== "string" || !reference.mediaType) {
      throw new TypeError("R2 Artifact Store received an invalid ArtifactRef");
    }
    const key = parseStorageKey(reference.storageKey);
    if (key.workId !== workId || key.attemptId !== attemptId) {
      throw new Error("R2 ArtifactRef is outside the configured Work/attempt scope");
    }
    const snapshot = await workspaceSnapshotStore.get(key.snapshotRef, { workId, attemptId });
    const integrity = verifyWorkspaceSnapshot(snapshot, { limits });
    if (!integrity.valid || snapshot.manifest.entries.length !== 1) {
      throw new Error("R2 artifact snapshot failed reconstruction or entry-count verification");
    }
    const entry = snapshot.manifest.entries[0];
    if (entry.path !== ARTIFACT_PATH || entry.sha256 !== reference.digest ||
        entry.byteLength !== reference.byteLength) {
      throw new Error("R2 artifact snapshot does not match the requested ArtifactRef");
    }
    const bytes = snapshot.blobs.get(entry.blobRef);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== reference.byteLength ||
        sha256(bytes) !== reference.digest) {
      throw new Error("R2 artifact bytes failed digest or length verification");
    }
    return Buffer.from(bytes);
  }

  return Object.freeze({
    async putArtifact(value, metadata = {}) {
      const bytes = Buffer.isBuffer(value) ? Buffer.from(value) : Buffer.from(value);
      if (bytes.byteLength > maxArtifactBytes) throw new Error("R2 artifact exceeds its configured byte limit");
      const mediaType = metadata.mediaType ?? "application/octet-stream";
      if (typeof mediaType !== "string" || !mediaType || mediaType.length > 128) {
        throw new TypeError("R2 artifact media type is invalid");
      }
      const root = await mkdtemp(path.join(tempRoot, "ngen-r2-artifact-"));
      try {
        await writeFile(path.join(root, ARTIFACT_PATH), bytes, { mode: 0o600, flag: "wx" });
        const snapshot = await createWorkspaceSnapshot({
          workspaceRoot: root,
          allowedPaths: [ARTIFACT_PATH],
          limits,
        });
        const currentDeadline = typeof deadlineAt === "function" ? deadlineAt() : deadlineAt;
        assertContext({ workId, attemptId, deadlineAt: currentDeadline });
        const committed = await workspaceSnapshotStore.put(snapshot, {
          workId,
          attemptId,
          deadlineAt: currentDeadline,
          maxBytes: Math.max(snapshot.totalBytes, 1),
        });
        if (committed?.readBackVerified !== true ||
            typeof committed.snapshotRef !== "string" || !SNAPSHOT_REF.test(committed.snapshotRef) ||
            committed.snapshotSha256 !== snapshot.snapshotSha256) {
          throw new Error("R2 did not confirm upload, commit and full snapshot read-back");
        }
        const reference = Object.freeze({
          algorithm: "sha256",
          digest: sha256(bytes),
          byteLength: bytes.byteLength,
          mediaType,
          storageKey: JSON.stringify({ snapshotRef: committed.snapshotRef, workId, attemptId, path: ARTIFACT_PATH }),
        });
        const readBack = await getArtifact(reference);
        if (readBack.byteLength !== bytes.byteLength || sha256(readBack) !== reference.digest) {
          throw new Error("R2 ArtifactRef read-back did not reconstruct the exact uploaded bytes");
        }
        return reference;
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    getArtifact,
  });
}
