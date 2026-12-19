import { verifyWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";

const MAX_ERROR_RESPONSE_BYTES = 16_384;
const MAX_MANIFEST_RESPONSE_BYTES = 2_097_152;
const MAX_BLOB_RESPONSE_BYTES = 1_048_576;
const encoder = new TextEncoder();
const DEFAULT_MAX_CONCURRENT_TRANSFERS = 4;
const MAX_CONCURRENT_TRANSFERS = 8;

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  let failure = null;
  async function worker() {
    while (!failure) {
      const index = nextIndex++;
      if (index >= items.length) return;
      try {
        results[index] = await mapper(items[index], index);
      } catch (error) {
        failure ??= error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  if (failure) throw failure;
  return results;
}

function assertWorkId(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(value)) {
    throw new TypeError("A stable Work ID is required for snapshot staging");
  }
  return value;
}

function assertAttemptId(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new TypeError("A UUID execution attempt ID is required for snapshot staging");
  }
  return value;
}

function assertSnapshotRef(value) {
  if (typeof value !== "string" || !/^ngen1_[a-f0-9]{32}$/.test(value)) {
    throw new TypeError("A valid committed snapshot reference is required");
  }
  return value;
}

function canonicalManifestBytes(manifest) {
  return Buffer.from(JSON.stringify({
    schema: manifest.schema,
    entries: manifest.entries.map((entry) => ({
      path: entry.path,
      byteLength: entry.byteLength,
      sha256: entry.sha256,
      executable: entry.executable,
      blobRef: entry.blobRef,
    })),
  }), "utf8");
}

async function readBoundedResponse(response, maxBytes) {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Snapshot store response exceeded its limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function createR2WorkspaceSnapshotStore({
  endpoint,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
  snapshotLimits = {},
  maxConcurrentTransfers = DEFAULT_MAX_CONCURRENT_TRANSFERS,
}) {
  const base = new URL(endpoint);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash ||
      base.pathname !== "/" || typeof token !== "string" || token.length < 32 ||
      typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 ||
      !Number.isSafeInteger(maxConcurrentTransfers) || maxConcurrentTransfers < 1 ||
      maxConcurrentTransfers > MAX_CONCURRENT_TRANSFERS) {
    throw new TypeError("Snapshot store requires an HTTPS origin, a high-entropy token and bounded fetch settings");
  }

  async function request(path, {
    method = "GET",
    headers = {},
    body,
    responseType = "json",
    maxResponseBytes = MAX_ERROR_RESPONSE_BYTES,
  } = {}) {
    const response = await fetchImpl(new URL(path, base), {
      method,
      headers: { authorization: `Bearer ${token}`, ...headers },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = await readBoundedResponse(
      response,
      response.ok ? maxResponseBytes : MAX_ERROR_RESPONSE_BYTES,
    );
    if (!response.ok) {
      let payload = null;
      if (response.headers.get("content-type")?.includes("application/json")) {
        try { payload = JSON.parse(bytes.toString("utf8")); } catch { /* retain generic error */ }
      }
      throw new Error(`Snapshot store rejected the request (HTTP ${response.status}): ${payload?.error ?? "unknown_error"}`);
    }
    if (responseType === "bytes") return bytes;
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new Error("Snapshot store returned a non-JSON response where JSON was required");
    }
    try { return JSON.parse(bytes.toString("utf8")); }
    catch { throw new Error("Snapshot store returned malformed JSON"); }
  }

  async function get(snapshotRefInput, context = {}) {
    const snapshotRef = assertSnapshotRef(snapshotRefInput);
    const workId = assertWorkId(context.workId);
    const attemptId = assertAttemptId(context.attemptId);
    const scopeHeaders = {
      "x-ngen-work-id": workId,
      "x-ngen-attempt-id": attemptId,
    };

    const manifest = await request(
      `/internal/v1/snapshots/${snapshotRef}/manifest`,
      { headers: scopeHeaders, maxResponseBytes: MAX_MANIFEST_RESPONSE_BYTES },
    );
    if (!manifest || manifest.schema !== "ngen.workspace-snapshot.v1" ||
        !Array.isArray(manifest.entries) || manifest.entries.length > 3_000 ||
        typeof manifest.snapshotId !== "string" || !/^sha256:[a-f0-9]{64}$/.test(manifest.snapshotId)) {
      throw new Error("Snapshot store returned an invalid manifest envelope");
    }

    const digests = [...new Set(manifest.entries.map((entry) => entry?.sha256))];
    if (digests.some((digest) => typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))) {
      throw new Error("Snapshot manifest contains an invalid blob digest");
    }

    const blobBytes = await mapWithConcurrency(digests, maxConcurrentTransfers, (digest) =>
      request(
        `/internal/v1/snapshots/${snapshotRef}/blobs/${digest}`,
        { headers: scopeHeaders, responseType: "bytes", maxResponseBytes: MAX_BLOB_RESPONSE_BYTES },
      ),
    );
    const blobs = new Map(digests.map((digest, index) => [`sha256:${digest}`, blobBytes[index]]));
    const manifestBytes = canonicalManifestBytes(manifest);
    const snapshotSha256 = manifest.snapshotId.slice("sha256:".length);
    const totalBytes = manifest.entries.reduce((sum, entry) => sum + entry.byteLength, 0);
    const snapshot = { manifest, manifestBytes, snapshotSha256, blobs, totalBytes };
    const integrity = verifyWorkspaceSnapshot(snapshot, { limits: snapshotLimits });
    if (!integrity.valid || integrity.snapshotSha256 !== snapshotSha256) {
      throw new Error("Reconstructed R2 snapshot failed manifest, blob or digest verification");
    }
    return snapshot;
  }

  return Object.freeze({
    async put(snapshot, context = {}) {
      const integrity = verifyWorkspaceSnapshot(snapshot, { limits: snapshotLimits });
      if (!integrity.valid || integrity.snapshotSha256 !== snapshot.snapshotSha256) {
        throw new Error("Snapshot failed verification before remote staging");
      }
      const workId = assertWorkId(context.workId);
      const attemptId = assertAttemptId(context.attemptId);
      if (!Number.isSafeInteger(context.deadlineAt) || context.deadlineAt <= Date.now() ||
          !Number.isSafeInteger(context.maxBytes) || context.maxBytes < snapshot.totalBytes) {
        throw new TypeError("Snapshot staging requires a live deadline and sufficient byte budget");
      }

      const reservation = await request("/internal/v1/snapshots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workId,
          attemptId,
          deadlineAt: context.deadlineAt,
          maxBytes: context.maxBytes,
          manifest: snapshot.manifest,
        }),
      });
      if (typeof reservation?.snapshotRef !== "string" ||
          !/^ngen1_[a-f0-9]{32}$/.test(reservation.snapshotRef) ||
          reservation.snapshotSha256 !== snapshot.snapshotSha256 ||
          !Array.isArray(reservation.blobDigests)) {
        throw new Error("Snapshot store returned an invalid reservation");
      }

      await mapWithConcurrency(reservation.blobDigests, maxConcurrentTransfers, async (digest) => {
        const bytes = snapshot.blobs.get(`sha256:${digest}`);
        if (!Buffer.isBuffer(bytes)) throw new Error("Snapshot blob disappeared before transfer");
        return request(`/internal/v1/snapshots/${reservation.snapshotRef}/blobs/${digest}`, {
          method: "PUT",
          headers: {
            "content-type": "application/octet-stream",
            "x-ngen-byte-length": String(bytes.byteLength),
            ...scopeHeadersFor(workId, attemptId),
          },
          body: bytes,
        });
      });
      const committed = await request(`/internal/v1/snapshots/${reservation.snapshotRef}/commit`, {
        method: "POST",
        headers: scopeHeadersFor(workId, attemptId),
      });
      if (committed?.committed !== true || committed.snapshotRef !== reservation.snapshotRef ||
          committed.snapshotSha256 !== snapshot.snapshotSha256) {
        throw new Error("Snapshot store did not confirm the exact staged snapshot");
      }

      // A successful upload response is not enough: reconstruct every byte from
      // the committed reference and verify the full manifest/blob set before
      // handing the reference to the execution provider.
      const reconstructed = await get(reservation.snapshotRef, { workId, attemptId });
      if (reconstructed.snapshotSha256 !== snapshot.snapshotSha256 ||
          reconstructed.totalBytes !== snapshot.totalBytes) {
        throw new Error("R2 read-back did not reconstruct the exact uploaded snapshot");
      }
      return {
        snapshotRef: reservation.snapshotRef,
        snapshotSha256: reconstructed.snapshotSha256,
        readBackVerified: true,
      };
    },
    get,
  });
}

function scopeHeadersFor(workId, attemptId) {
  return {
    "x-ngen-work-id": workId,
    "x-ngen-attempt-id": attemptId,
  };
}
