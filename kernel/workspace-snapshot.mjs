import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";

export const WORKSPACE_SNAPSHOT_SCHEMA = "ngen.workspace-snapshot.v1";

const DEFAULT_LIMITS = Object.freeze({
  maxEntries: 3_000,
  maxFileBytes: 1_048_576,
  maxTotalBytes: 16_777_216,
  maxManifestBytes: 2_097_152,
});

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const within = (root, candidate) => candidate === root || candidate.startsWith(root + path.sep);

function positiveLimit(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return value;
}

function normalizeRelativePath(value) {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") ||
      value.includes("\\") || value.startsWith("/") || /^[a-zA-Z]:/.test(value)) {
    throw new TypeError("Snapshot paths must be non-empty relative POSIX paths");
  }
  if (value.normalize("NFC") !== value) {
    throw new Error("Snapshot path is not in canonical Unicode NFC form");
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("Snapshot path contains an ambiguous or traversing segment");
  }
  return value;
}

function isSensitivePath(relativePath) {
  const segments = relativePath.split("/");
  return segments.some((segment) =>
    segment === ".ssh" || segment === ".aws" || segment === ".azure" ||
    segment === ".env" || segment.startsWith(".env.") ||
    segment === "secrets" || segment === "credentials" ||
    /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(segment) ||
    /\.(pem|key|p12|pfx)$/i.test(segment)
  );
}

function isGitMetadata(relativePath) {
  return relativePath.split("/").includes(".git");
}

function isProtected(relativePath, protectedPaths) {
  return protectedPaths.some((scope) =>
    relativePath === scope || relativePath.startsWith(scope + "/")
  );
}

function isReadOnly(relativePath, readOnlyPaths) {
  return readOnlyPaths.some((scope) =>
    relativePath === scope || relativePath.startsWith(scope + "/")
  );
}

function assertReadOnlyScopesAreProtected(readOnlyPaths, protectedPaths) {
  for (const scope of readOnlyPaths) {
    if (!isProtected(scope, protectedPaths)) {
      throw new Error(`Read-only snapshot scope must also be protected: ${scope}`);
    }
  }
}

function stableStatKey(stat) {
  return [stat.dev, stat.ino, stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
}

async function readStableRegularFile(filePath, expectedStat, maxFileBytes) {
  const noFollow = constants.O_NOFOLLOW ?? 0;
  const handle = await open(filePath, constants.O_RDONLY | noFollow);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.nlink > 1n) {
      throw new Error("Snapshot accepts only regular files without hard-link aliases");
    }
    if (stableStatKey(before) !== stableStatKey(expectedStat)) {
      throw new Error("Workspace changed while the snapshot was being created");
    }
    if (before.size > BigInt(maxFileBytes)) {
      throw new Error("Workspace file exceeds the configured per-file byte limit");
    }
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    if (stableStatKey(before) !== stableStatKey(after) || BigInt(bytes.byteLength) !== after.size) {
      throw new Error("Workspace file changed while it was being read");
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

function canonicalManifestBytes(entries) {
  // Construct fields explicitly. Do not rely on arbitrary caller object order.
  const payload = {
    schema: WORKSPACE_SNAPSHOT_SCHEMA,
    entries: entries.map((entry) => ({
      path: entry.path,
      byteLength: entry.byteLength,
      sha256: entry.sha256,
      executable: entry.executable,
      blobRef: entry.blobRef,
    })),
  };
  return Buffer.from(JSON.stringify(payload), "utf8");
}

function validateLimits(limits = {}) {
  return Object.freeze({
    maxEntries: positiveLimit(limits.maxEntries ?? DEFAULT_LIMITS.maxEntries, "maxEntries"),
    maxFileBytes: positiveLimit(limits.maxFileBytes ?? DEFAULT_LIMITS.maxFileBytes, "maxFileBytes"),
    maxTotalBytes: positiveLimit(limits.maxTotalBytes ?? DEFAULT_LIMITS.maxTotalBytes, "maxTotalBytes"),
    maxManifestBytes: positiveLimit(limits.maxManifestBytes ?? DEFAULT_LIMITS.maxManifestBytes, "maxManifestBytes"),
  });
}

function assertNonOverlappingScopes(scopes) {
  const sorted = [...scopes].sort();
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] === sorted[index - 1] ||
        sorted[index].startsWith(sorted[index - 1] + "/")) {
      throw new Error("Workspace snapshot scopes must not overlap or duplicate");
    }
  }
}

async function inspectPathWithoutSymlinks(root, relativePath) {
  let current = root;
  let stat;
  for (const segment of relativePath.split("/")) {
    current = path.join(current, segment);
    stat = await lstat(current, { bigint: true });
    if (stat.isSymbolicLink()) throw new Error("Workspace symlinks are not supported");
  }
  const actual = await realpath(current);
  if (!within(root, actual)) throw new Error("Workspace path resolves outside the selected root");
  return { absolutePath: current, stat };
}

/**
 * Create a deterministic, bounded snapshot from a quiescent workspace.
 *
 * The caller must prevent untrusted concurrent writers during snapshot creation.
 * File identity/metadata checks detect ordinary races; they are not a substitute
 * for an OS-enforced immutable source mount or a privileged host boundary.
 */
export async function createWorkspaceSnapshot({
  workspaceRoot,
  allowedPaths,
  protectedPaths = [],
  readOnlyPaths = [],
  limits = {},
}) {
  if (typeof workspaceRoot !== "string" || workspaceRoot.length === 0) {
    throw new TypeError("workspaceRoot is required");
  }
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) {
    throw new TypeError("At least one explicit workspace scope is required");
  }
  if (!Array.isArray(protectedPaths)) throw new TypeError("protectedPaths must be an array");

  const budget = validateLimits(limits);
  const scopes = allowedPaths.map(normalizeRelativePath);
  const protectedScopes = protectedPaths.map(normalizeRelativePath);
  const readOnlyScopes = readOnlyPaths.map(normalizeRelativePath);
  assertReadOnlyScopesAreProtected(readOnlyScopes, protectedScopes);
  assertNonOverlappingScopes([...scopes, ...readOnlyScopes]);

  const root = await realpath(path.resolve(workspaceRoot));
  const entries = [];
  const blobs = new Map();
  let totalBytes = 0;

  async function addFile(relativePath, absolutePath, stat) {
    if (isSensitivePath(relativePath) || (isProtected(relativePath, protectedScopes) && !isReadOnly(relativePath, readOnlyScopes))) {
      throw new Error(`Snapshot path is denied by policy: ${relativePath}`);
    }
    if (stat.nlink > 1n) throw new Error("Hard-linked workspace files are not supported");
    if (entries.length >= budget.maxEntries) throw new Error("Workspace snapshot exceeds the entry limit");

    const bytes = await readStableRegularFile(absolutePath, stat, budget.maxFileBytes);
    totalBytes += bytes.byteLength;
    if (totalBytes > budget.maxTotalBytes) {
      throw new Error("Workspace snapshot exceeds the total byte limit");
    }
    const fileDigest = sha256(bytes);
    const blobRef = `sha256:${fileDigest}`;
    if (!blobs.has(blobRef)) blobs.set(blobRef, Buffer.from(bytes));

    entries.push({
      path: relativePath,
      byteLength: bytes.byteLength,
      sha256: fileDigest,
      executable: (Number(stat.mode) & 0o111) !== 0,
      blobRef,
    });
  }

  async function walk(relativePath, absolutePath, stat) {
    if (isGitMetadata(relativePath)) return;
    if (isSensitivePath(relativePath) || (isProtected(relativePath, protectedScopes) && !isReadOnly(relativePath, readOnlyScopes))) {
      throw new Error(`Snapshot path is denied by policy: ${relativePath}`);
    }
    if (stat.isSymbolicLink()) throw new Error("Workspace symlinks are not supported");
    if (stat.isFile()) {
      await addFile(relativePath, absolutePath, stat);
      return;
    }
    if (!stat.isDirectory()) {
      throw new Error(`Unsupported workspace file type: ${relativePath}`);
    }

    const names = (await readdir(absolutePath)).sort();
    for (const name of names) {
      const childRelative = normalizeRelativePath(`${relativePath}/${name}`);
      if (isGitMetadata(childRelative)) continue;
      const child = await inspectPathWithoutSymlinks(root, childRelative);
      await walk(childRelative, child.absolutePath, child.stat);
    }
  }

  for (const scope of [...scopes, ...readOnlyScopes]) {
    if (isSensitivePath(scope) || isGitMetadata(scope) || (isProtected(scope, protectedScopes) && !isReadOnly(scope, readOnlyScopes))) {
      throw new Error(`Snapshot scope is denied by policy: ${scope}`);
    }
    const selected = await inspectPathWithoutSymlinks(root, scope);
    await walk(scope, selected.absolutePath, selected.stat);
  }

  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  for (let index = 1; index < entries.length; index += 1) {
    if (entries[index].path === entries[index - 1].path) {
      throw new Error(`Duplicate normalized snapshot path: ${entries[index].path}`);
    }
  }

  const manifestBytes = canonicalManifestBytes(entries);
  if (manifestBytes.byteLength > budget.maxManifestBytes) {
    throw new Error("Workspace snapshot manifest exceeds the configured byte limit");
  }
  const manifestSha256 = sha256(manifestBytes);
  const manifestEntries = entries.map((entry) => Object.freeze({ ...entry }));
  const manifest = Object.freeze({
    schema: WORKSPACE_SNAPSHOT_SCHEMA,
    snapshotId: `sha256:${manifestSha256}`,
    entries: Object.freeze(manifestEntries),
  });

  return Object.freeze({
    manifest,
    manifestBytes,
    snapshotSha256: manifestSha256,
    blobs,
    totalBytes,
    readOnlyPaths: Object.freeze([...readOnlyScopes]),
  });
}

/** Verify manifest canonicality and every referenced content-addressed blob. */
export function verifyWorkspaceSnapshot(snapshot, { limits = {}, protectedPaths = [], readOnlyPaths = [] } = {}) {
  const budget = validateLimits(limits);
  if (!Array.isArray(protectedPaths)) throw new TypeError("protectedPaths must be an array");
  const protectedScopes = protectedPaths.map(normalizeRelativePath);
  const readOnlyScopes = readOnlyPaths.map(normalizeRelativePath);
  assertReadOnlyScopesAreProtected(readOnlyScopes, protectedScopes);
  if (!snapshot || typeof snapshot !== "object" || !snapshot.manifest ||
      !Buffer.isBuffer(snapshot.manifestBytes) || !(snapshot.blobs instanceof Map)) {
    throw new TypeError("A workspace snapshot with manifest bytes and a blob Map is required");
  }

  const { manifest } = snapshot;
  if (manifest.schema !== WORKSPACE_SNAPSHOT_SCHEMA || !Array.isArray(manifest.entries)) {
    throw new Error("Unsupported workspace snapshot manifest");
  }
  if (Object.keys(manifest).sort().join(",") !== "entries,schema,snapshotId") {
    throw new Error("Snapshot manifest envelope contains unknown or missing fields");
  }
  if (manifest.entries.length > budget.maxEntries) {
    throw new Error("Workspace snapshot exceeds the entry limit");
  }

  let totalBytes = 0;
  const seen = new Set();
  const referencedBlobs = new Set();
  const canonicalEntries = [];
  for (const entry of manifest.entries) {
    const relativePath = normalizeRelativePath(entry.path);
    if (isGitMetadata(relativePath) || isSensitivePath(relativePath) || (isProtected(relativePath, protectedScopes) && !isReadOnly(relativePath, readOnlyScopes))) {
      throw new Error(`Snapshot manifest contains a denied path: ${relativePath}`);
    }
    if (seen.has(relativePath)) throw new Error(`Duplicate snapshot path: ${relativePath}`);
    seen.add(relativePath);
    if (Object.keys(entry).sort().join(",") !== "blobRef,byteLength,executable,path,sha256") {
      throw new Error("Snapshot entry contains unknown or missing fields");
    }
    if (typeof entry.byteLength !== "number" || !Number.isSafeInteger(entry.byteLength) ||
        entry.byteLength < 0 || entry.byteLength > budget.maxFileBytes ||
        typeof entry.executable !== "boolean" ||
        typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
        entry.blobRef !== `sha256:${entry.sha256}`) {
      throw new Error("Snapshot manifest contains an invalid entry");
    }
    totalBytes += entry.byteLength;
    if (totalBytes > budget.maxTotalBytes) throw new Error("Workspace snapshot exceeds the total byte limit");
    referencedBlobs.add(entry.blobRef);
    const bytes = snapshot.blobs.get(entry.blobRef);
    if (!Buffer.isBuffer(bytes) || bytes.byteLength !== entry.byteLength || sha256(bytes) !== entry.sha256) {
      throw new Error(`Snapshot blob failed digest or length verification: ${relativePath}`);
    }
    canonicalEntries.push(entry);
  }

  if (snapshot.blobs.size !== referencedBlobs.size) {
    throw new Error("Snapshot contains unreferenced or missing blobs");
  }
  const sorted = [...canonicalEntries].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (sorted.some((entry, index) => entry.path !== canonicalEntries[index].path)) {
    throw new Error("Snapshot manifest entries are not canonically sorted");
  }
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].path.startsWith(sorted[index - 1].path + "/")) {
      throw new Error("Snapshot file path conflicts with a descendant path");
    }
  }
  const expectedBytes = canonicalManifestBytes(canonicalEntries);
  if (expectedBytes.byteLength > budget.maxManifestBytes ||
      !expectedBytes.equals(snapshot.manifestBytes)) {
    throw new Error("Snapshot manifest bytes are not canonical or do not match the manifest");
  }
  const expectedDigest = sha256(expectedBytes);
  if ((snapshot.totalBytes !== undefined && snapshot.totalBytes !== totalBytes) ||
      snapshot.snapshotSha256 !== expectedDigest || manifest.snapshotId !== `sha256:${expectedDigest}`) {
    throw new Error("Workspace snapshot manifest digest mismatch");
  }
  return Object.freeze({ valid: true, snapshotSha256: expectedDigest, entryCount: canonicalEntries.length, totalBytes });
}
