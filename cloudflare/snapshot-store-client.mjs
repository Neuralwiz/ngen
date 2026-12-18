import { verifyWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";

const MAX_RESPONSE_BYTES = 16_384;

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

export function createR2WorkspaceSnapshotStore({
  endpoint,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
  snapshotLimits = {},
}) {
  const base = new URL(endpoint);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash ||
      base.pathname !== "/" || typeof token !== "string" || token.length < 32 ||
      typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError("Snapshot store requires an HTTPS origin, a high-entropy token and bounded fetch settings");
  }

  async function request(path, { method = "GET", headers = {}, body } = {}) {
    const response = await fetchImpl(new URL(path, base), {
      method,
      headers: { authorization: `Bearer ${token}`, ...headers },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_RESPONSE_BYTES) throw new Error("Snapshot store response exceeded its limit");
    let payload = null;
    if (response.headers.get("content-type")?.includes("application/json")) {
      try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Snapshot store returned malformed JSON"); }
    }
    if (!response.ok) throw new Error(`Snapshot store rejected the request (HTTP ${response.status}): ${payload?.error ?? "unknown_error"}`);
    return payload;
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

      for (const digest of reservation.blobDigests) {
        const bytes = snapshot.blobs.get(`sha256:${digest}`);
        if (!Buffer.isBuffer(bytes)) throw new Error("Snapshot blob disappeared before transfer");
        await request(`/internal/v1/snapshots/${reservation.snapshotRef}/blobs/${digest}`, {
          method: "PUT",
          headers: {
            "content-type": "application/octet-stream",
            "x-ngen-byte-length": String(bytes.byteLength),
            "x-ngen-work-id": workId,
            "x-ngen-attempt-id": attemptId,
          },
          body: bytes,
        });
      }

      const committed = await request(`/internal/v1/snapshots/${reservation.snapshotRef}/commit`, {
        method: "POST",
        headers: {
          "x-ngen-work-id": workId,
          "x-ngen-attempt-id": attemptId,
        },
      });
      if (committed?.committed !== true || committed.snapshotRef !== reservation.snapshotRef ||
          committed.snapshotSha256 !== snapshot.snapshotSha256) {
        throw new Error("Snapshot store did not confirm the exact staged snapshot");
      }
      return { snapshotRef: committed.snapshotRef, snapshotSha256: committed.snapshotSha256 };
    },
  });
}
