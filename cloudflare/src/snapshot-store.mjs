import { isAuthorizedInternalCapability } from "../work-journal-protocol.mjs";
const SNAPSHOT_SCHEMA = "ngen.workspace-snapshot.v1";
const MAX_ENTRIES = 3_000;
const MAX_FILE_BYTES = 1_048_576;
const MAX_TOTAL_BYTES = 16_777_216;
const MAX_MANIFEST_BYTES = 2_097_152;
const encoder = new TextEncoder();
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const hex = (bytes) => [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
const sha256 = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));
const exactKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const safeId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const safeRef = (value) => typeof value === "string" && /^ngen1_[a-f0-9]{32}$/.test(value);
const safeAttemptId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const digestPattern = /^[a-f0-9]{64}$/;

function sensitivePath(value) {
  return value.split("/").some((part) =>
    part === ".git" || part === ".ssh" || part === ".aws" || part === ".azure" ||
    part === ".env" || part.startsWith(".env.") || part === "secrets" || part === "credentials" ||
    /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(part) ||
    /\.(pem|key|p12|pfx)$/i.test(part)
  );
}

function canonicalManifestBytes(entries) {
  return encoder.encode(JSON.stringify({
    schema: SNAPSHOT_SCHEMA,
    entries: entries.map((entry) => ({
      path: entry.path,
      byteLength: entry.byteLength,
      sha256: entry.sha256,
      executable: entry.executable,
      blobRef: entry.blobRef,
    })),
  }));
}

async function validateManifest(manifest) {
  if (!exactKeys(manifest, ["schema", "snapshotId", "entries"]) ||
      manifest.schema !== SNAPSHOT_SCHEMA || !Array.isArray(manifest.entries) ||
      manifest.entries.length > MAX_ENTRIES) throw new Error("invalid_manifest");
  let totalBytes = 0;
  let previousPath = "";
  const digests = new Set();
  for (const entry of manifest.entries) {
    if (!exactKeys(entry, ["path", "byteLength", "sha256", "executable", "blobRef"]) ||
        typeof entry.path !== "string" || !entry.path || entry.path.includes("\0") ||
        entry.path.includes("\\") || entry.path.startsWith("/") || /^[a-zA-Z]:/.test(entry.path) ||
        entry.path.normalize("NFC") !== entry.path ||
        entry.path.split("/").some((part) => !part || part === "." || part === "..") ||
        sensitivePath(entry.path) || (previousPath && entry.path <= previousPath) ||
        !Number.isSafeInteger(entry.byteLength) || entry.byteLength < 0 || entry.byteLength > MAX_FILE_BYTES ||
        typeof entry.executable !== "boolean" || !digestPattern.test(entry.sha256) ||
        entry.blobRef !== `sha256:${entry.sha256}`) throw new Error("invalid_manifest_entry");
    if (previousPath && entry.path.startsWith(previousPath + "/")) throw new Error("path_file_descendant_conflict");
    previousPath = entry.path;
    totalBytes += entry.byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error("snapshot_too_large");
    digests.add(entry.sha256);
  }
  const canonical = canonicalManifestBytes(manifest.entries);
  if (canonical.byteLength > MAX_MANIFEST_BYTES) throw new Error("manifest_too_large");
  const actual = await sha256(canonical);
  if (manifest.snapshotId !== `sha256:${actual}`) throw new Error("manifest_digest_mismatch");
  return { canonical, snapshotSha256: actual, totalBytes, blobDigests: [...digests] };
}

export function snapshotCapabilityScope(request) {
  const url = new URL(request.url);
  if (url.pathname === "/internal/v1/snapshots" && request.method === "POST") return "snapshot:reserve";
  if (/^\\/internal\\/v1\\/snapshots\\/ngen1_[a-f0-9]{32}\\/blobs\\/[a-f0-9]{64}$/.test(url.pathname) && request.method === "PUT") return "snapshot:blob:write";
  if (/^\\/internal\\/v1\\/snapshots\\/ngen1_[a-f0-9]{32}\\/commit$/.test(url.pathname) && request.method === "POST") return "snapshot:commit";
  if ((/^\\/internal\\/v1\\/snapshots\\/ngen1_[a-f0-9]{32}\\/manifest$/.test(url.pathname) ||
       /^\\/internal\\/v1\\/snapshots\\/ngen1_[a-f0-9]{32}\\/blobs\\/[a-f0-9]{64}$/.test(url.pathname)) &&
      request.method === "GET") return "snapshot:read";
  return null;
}

export async function isAuthorizedSnapshotRequest(request, env) {
  const workId = request.headers.get("x-ngen-work-id");
  const attemptId = request.headers.get("x-ngen-attempt-id");
  const scope = snapshotCapabilityScope(request);
  if (!scope || !safeId(workId) || !safeAttemptId(attemptId)) return false;
  return isAuthorizedInternalCapability(request, env.NGEN_OPERATOR_TOKEN, {
    audience: "snapshot-store", workId, attemptId, scope,
  });
}


export async function isAuthorizedProviderRequest(request, env, audience) {
  if (!["execution-provider", "verification-provider"].includes(audience)) return false;
  const url = new URL(request.url);
  let workId = request.headers.get("x-ngen-work-id");
  let attemptId = request.headers.get("x-ngen-attempt-id") || undefined;
  let scope;
  if (request.method === "GET" && url.pathname === "/runtime") {
    scope = "provider:runtime";
  } else if (request.method === "POST" && ["/run", "/cancel"].includes(url.pathname)) {
    let payload;
    try { payload = await request.clone().json(); } catch { return false; }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    if (payload.workId !== workId || payload.attemptId !== attemptId) return false;
    scope = url.pathname === "/cancel" ? "provider:cancel" : "provider:run";
  } else {
    return false;
  }
  if (!safeId(workId) || (attemptId !== undefined && !safeAttemptId(attemptId))) return false;
  return isAuthorizedInternalCapability(request, env.NGEN_OPERATOR_TOKEN, {
    audience, workId, ...(attemptId ? { attemptId } : {}), scope,
  });
}

async function readBoundedBytes(request, maxBytes) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("request_too_large");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function readJson(request, maxBytes) {
  const bytes = await readBoundedBytes(request, maxBytes);
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("invalid_json"); }
}

async function objectJson(bucket, key) {
  const object = await bucket.get(key);
  if (!object) return null;
  try { return JSON.parse(await object.text()); } catch { throw new Error("stored_object_invalid"); }
}

function manifestKey(digest) { return `manifests/sha256/${digest}.json`; }
function reservationKey(ref) { return `reservations/v1/${ref}.json`; }
function refKey(ref) { return `refs/v1/${ref}.json`; }
function blobKey(digest) { return `blobs/sha256/${digest}`; }

async function loadReservation(bucket, ref, request) {
  const reservation = await objectJson(bucket, reservationKey(ref));
  if (!reservation || reservation.snapshotRef !== ref ||
      request.headers.get("x-ngen-work-id") !== reservation.workId ||
      request.headers.get("x-ngen-attempt-id") !== reservation.attemptId) return null;
  if (!Number.isSafeInteger(reservation.deadlineAt) || Date.now() > reservation.deadlineAt) return null;
  return reservation;
}

async function loadCommittedRef(bucket, ref, request) {
  const record = await objectJson(bucket, refKey(ref));
  if (!exactKeys(record, [
    "schema", "snapshotRef", "workId", "attemptId", "deadlineAt",
    "snapshotSha256", "totalBytes", "manifestKey",
  ]) ||
      record.schema !== "ngen.snapshot-ref.v1" ||
      record.snapshotRef !== ref ||
      !safeId(record.workId) ||
      !safeAttemptId(record.attemptId) ||
      !Number.isSafeInteger(record.deadlineAt) ||
      Date.now() > record.deadlineAt ||
      !digestPattern.test(record.snapshotSha256 ?? "") ||
      !Number.isSafeInteger(record.totalBytes) ||
      record.totalBytes < 0 || record.totalBytes > MAX_TOTAL_BYTES ||
      record.manifestKey !== manifestKey(record.snapshotSha256) ||
      request.headers.get("x-ngen-work-id") !== record.workId ||
      request.headers.get("x-ngen-attempt-id") !== record.attemptId) return null;
  return record;
}

async function putImmutable(bucket, key, bytes, customMetadata) {
  const written = await bucket.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" },
    customMetadata,
    sha256: await sha256(bytes),
  });
  if (written) return true;
  const existing = await bucket.get(key);
  if (!existing || existing.size !== bytes.byteLength) throw new Error("immutable_object_conflict");
  const existingBytes = await existing.arrayBuffer();
  if (await sha256(existingBytes) !== await sha256(bytes)) throw new Error("immutable_object_conflict");
  return false;
}

export async function handleSnapshotStoreRequest(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/internal/v1/snapshots")) return null;
  if (request.method !== "GET" && request.method !== "POST" && request.method !== "PUT") {
    return json({ error: "method_not_allowed" }, 405);
  }
  if (!await isAuthorizedSnapshotRequest(request, env)) return json({ error: "unauthorized" }, 401);
  const bucket = env.NGEN_SNAPSHOTS;
  if (!bucket) return json({ error: "snapshot_store_not_configured" }, 503);

  try {
    if (url.pathname === "/internal/v1/snapshots" && request.method === "POST") {
      const body = await readJson(request, MAX_MANIFEST_BYTES + 16_384);
      if (!safeId(body.workId) || !safeAttemptId(body.attemptId) ||
          !Number.isSafeInteger(body.deadlineAt) || body.deadlineAt <= Date.now() ||
          body.deadlineAt > Date.now() + 24 * 60 * 60 * 1000 ||
          !Number.isSafeInteger(body.maxBytes) || body.maxBytes < 0 || body.maxBytes > MAX_TOTAL_BYTES) {
        return json({ error: "invalid_reservation" }, 400);
      }
      const checked = await validateManifest(body.manifest);
      if (body.maxBytes < checked.totalBytes) return json({ error: "byte_budget_exceeded" }, 413);
      const snapshotRef = `ngen1_${crypto.randomUUID().replaceAll("-", "")}`;
      const reservation = {
        schema: "ngen.snapshot-reservation.v1",
        snapshotRef,
        workId: body.workId,
        attemptId: body.attemptId,
        deadlineAt: body.deadlineAt,
        snapshotSha256: checked.snapshotSha256,
        totalBytes: checked.totalBytes,
        manifest: body.manifest,
        blobDigests: checked.blobDigests,
      };
      const reserved = await bucket.put(reservationKey(snapshotRef), JSON.stringify(reservation), {
        onlyIf: { etagDoesNotMatch: "*" },
        customMetadata: { kind: "snapshot-reservation", snapshotSha256: checked.snapshotSha256 },
      });
      if (!reserved) return json({ error: "reservation_collision" }, 409);
      return json({ snapshotRef, snapshotSha256: checked.snapshotSha256, blobDigests: checked.blobDigests });
    }

    const blobMatch = url.pathname.match(/^\/internal\/v1\/snapshots\/(ngen1_[a-f0-9]{32})\/blobs\/([a-f0-9]{64})$/);
    const commitMatch = url.pathname.match(/^\/internal\/v1\/snapshots\/(ngen1_[a-f0-9]{32})\/commit$/);
    const manifestMatch = url.pathname.match(/^\/internal\/v1\/snapshots\/(ngen1_[a-f0-9]{32})\/manifest$/);
    const blobReadMatch = url.pathname.match(/^\/internal\/v1\/snapshots\/(ngen1_[a-f0-9]{32})\/blobs\/([a-f0-9]{64})$/);

    if (blobMatch && request.method === "PUT") {
      const [, ref, digest] = blobMatch;
      const reservation = await loadReservation(bucket, ref, request);
      if (!reservation || !reservation.blobDigests.includes(digest)) return json({ error: "unknown_snapshot_blob" }, 404);
      const expectedEntry = reservation.manifest.entries.find((entry) => entry.sha256 === digest);
      const declaredLength = Number(request.headers.get("x-ngen-byte-length"));
      if (!expectedEntry || declaredLength !== expectedEntry.byteLength) return json({ error: "blob_length_mismatch" }, 400);
      const bytes = await readBoundedBytes(request, MAX_FILE_BYTES);
      if (bytes.byteLength !== expectedEntry.byteLength || await sha256(bytes) !== digest) {
        return json({ error: "blob_digest_mismatch" }, 422);
      }
      await putImmutable(bucket, blobKey(digest), bytes, { sha256: digest, byteLength: String(bytes.byteLength) });
      return json({ accepted: true, sha256: digest, byteLength: bytes.byteLength });
    }

    if (commitMatch && request.method === "POST") {
      const [, ref] = commitMatch;
      const reservation = await loadReservation(bucket, ref, request);
      if (!reservation) return json({ error: "reservation_missing_or_expired" }, 404);
      for (const digest of reservation.blobDigests) {
        const object = await bucket.head(blobKey(digest));
        const entry = reservation.manifest.entries.find((item) => item.sha256 === digest);
        if (!object || object.size !== entry.byteLength || object.customMetadata?.sha256 !== digest) {
          return json({ error: "snapshot_blob_incomplete" }, 409);
        }
      }
      const manifestBytes = encoder.encode(JSON.stringify(reservation.manifest));
      const storedManifestKey = manifestKey(reservation.snapshotSha256);
      await putImmutable(bucket, storedManifestKey, manifestBytes, {
        snapshotSha256: reservation.snapshotSha256,
        workId: reservation.workId,
        attemptId: reservation.attemptId,
      });
      const record = {
        schema: "ngen.snapshot-ref.v1",
        snapshotRef: ref,
        workId: reservation.workId,
        attemptId: reservation.attemptId,
        deadlineAt: reservation.deadlineAt,
        snapshotSha256: reservation.snapshotSha256,
        totalBytes: reservation.totalBytes,
        manifestKey: storedManifestKey,
      };
      await putImmutable(bucket, refKey(ref), encoder.encode(JSON.stringify(record)), {
        kind: "committed-snapshot-reference",
        snapshotSha256: reservation.snapshotSha256,
      });
      return json({ committed: true, snapshotRef: ref, snapshotSha256: reservation.snapshotSha256 });
    }

    if (manifestMatch && request.method === "GET") {
      const [, ref] = manifestMatch;
      const record = await loadCommittedRef(bucket, ref, request);
      if (!record) return json({ error: "snapshot_reference_not_found" }, 404);
      const object = await bucket.get(record.manifestKey);
      if (!object) return json({ error: "snapshot_manifest_missing" }, 409);
      if (!Number.isSafeInteger(object.size) || object.size > MAX_MANIFEST_BYTES + 256) {
        return json({ error: "snapshot_manifest_too_large" }, 409);
      }
      const manifest = await objectJson(bucket, record.manifestKey);
      const checked = await validateManifest(manifest);
      if (checked.snapshotSha256 !== record.snapshotSha256 ||
          checked.totalBytes !== record.totalBytes) {
        return json({ error: "snapshot_manifest_reference_mismatch" }, 409);
      }
      return json(manifest);
    }

    if (blobReadMatch && request.method === "GET") {
      const [, ref, digest] = blobReadMatch;
      const record = await loadCommittedRef(bucket, ref, request);
      if (!record) return json({ error: "snapshot_reference_not_found" }, 404);
      const manifest = await objectJson(bucket, record.manifestKey);
      if (!manifest?.entries?.some((entry) => entry.sha256 === digest)) return json({ error: "snapshot_blob_not_referenced" }, 404);
      const entry = manifest.entries.find((item) => item.sha256 === digest);
      const object = await bucket.get(blobKey(digest));
      if (!object) return json({ error: "snapshot_blob_missing" }, 409);
      if (object.size !== entry.byteLength ||
          object.customMetadata?.sha256 !== digest ||
          object.customMetadata?.byteLength !== String(entry.byteLength)) {
        return json({ error: "snapshot_blob_metadata_mismatch" }, 409);
      }
      return new Response(object.body, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }

    return json({ error: "not_found" }, 404);
  } catch (error) {
    const message = String(error?.message ?? "");
    const status = message.includes("too_large") ? 413 : message.includes("conflict") ? 409 : 400;
    return json({ error: status === 400 ? "invalid_snapshot_request" : message }, status);
  }
}


/**
 * Reconstruct a committed snapshot directly from the bound R2 bucket.
 * This is the trusted Worker/DO-side path; no R2 credential or bucket binding
 * is ever passed into the execution Container.
 */
export async function readCommittedSnapshot(bucket, { snapshotRef, workId, attemptId } = {}) {
  if (!bucket || typeof bucket.get !== "function" ||
      !safeRef(snapshotRef) || !safeId(workId) || !safeAttemptId(attemptId)) {
    throw new TypeError("Committed snapshot read requires an R2 bucket and exact Work/attempt scope");
  }
  const scopeRequest = new Request("https://ngen.internal/snapshot-read", {
    headers: { "x-ngen-work-id": workId, "x-ngen-attempt-id": attemptId },
  });
  const record = await loadCommittedRef(bucket, snapshotRef, scopeRequest);
  if (!record) throw new Error("Committed snapshot reference is missing, expired or outside Work/attempt scope");
  const manifestObject = await bucket.get(record.manifestKey);
  if (!manifestObject || !Number.isSafeInteger(manifestObject.size) ||
      manifestObject.size > MAX_MANIFEST_BYTES + 256) {
    throw new Error("Committed snapshot manifest is missing or exceeds its size limit");
  }
  const manifest = await objectJson(bucket, record.manifestKey);
  const checked = await validateManifest(manifest);
  if (checked.snapshotSha256 !== record.snapshotSha256 || checked.totalBytes !== record.totalBytes) {
    throw new Error("Committed snapshot manifest does not match its reference");
  }
  const blobs = new Map();
  for (const digest of checked.blobDigests) {
    const entry = manifest.entries.find((item) => item.sha256 === digest);
    const object = await bucket.get(blobKey(digest));
    if (!entry || !object || object.size !== entry.byteLength ||
        object.customMetadata?.sha256 !== digest ||
        object.customMetadata?.byteLength !== String(entry.byteLength)) {
      throw new Error("Committed snapshot blob is missing or has mismatched metadata");
    }
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.byteLength !== entry.byteLength || await sha256(bytes) !== digest) {
      throw new Error("Committed snapshot blob failed byte-level integrity verification");
    }
    blobs.set(digest, bytes);
  }
  return Object.freeze({
    snapshotRef, workId, attemptId,
    snapshotSha256: checked.snapshotSha256,
    totalBytes: checked.totalBytes,
    manifest,
    entries: Object.freeze(manifest.entries.map((entry) => Object.freeze({
      path: entry.path, byteLength: entry.byteLength, sha256: entry.sha256,
      executable: entry.executable, bytes: blobs.get(entry.sha256),
    }))),
  });
}
