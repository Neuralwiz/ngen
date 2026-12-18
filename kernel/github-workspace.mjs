import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWorkspaceSnapshot } from "./workspace-snapshot.mjs";

const DEFAULT_LIMITS = Object.freeze({
  maxFiles: 3_000,
  maxFileBytes: 1_048_576,
  maxTotalBytes: 16_777_216,
  maxCandidateBytes: 384 * 1024,
    maxCandidateChanges: 128,
  maxJsonBytes: 2_097_152,
  concurrency: 4,
});

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sha1 = (bytes) => createHash("sha1").update(bytes).digest("hex");
const gitBlobSha = (bytes) => sha1(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]));

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
  }
  return value;
}
const canonicalJson = (value) => JSON.stringify(canonicalValue(value));

function positiveLimit(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`${name} must be a positive safe integer`);
  return value;
}

function normalizeRepoPath(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 ||
      value.startsWith("/") || /^[a-zA-Z]:/.test(value) ||
      value.includes("\\") || value.includes("\0")) {
    throw new TypeError("Git tree contains an invalid relative path");
  }
  if (value.normalize("NFC") !== value) throw new Error("Git tree path is not in canonical Unicode NFC form");
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new TypeError("Git tree path traversal is forbidden");
  }
  return parts.join("/");
}

function isSensitivePath(filePath) {
  const segments = filePath.toLowerCase().split("/");
  return segments.some((segment) =>
    segment === ".git" || segment === ".ssh" || segment === ".aws" || segment === ".azure" ||
    segment === ".env" || segment.startsWith(".env.") ||
    segment === "secrets" || segment === "credentials" ||
    /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(segment) ||
    /\.(pem|key|p12|pfx)$/i.test(segment)
  );
}

function isWithinPrefix(filePath, prefix) {
  return filePath === prefix || filePath.startsWith(prefix + "/");
}

async function readBoundedJson(response, maxBytes, endpoint) {
  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`GitHub API response exceeds the ${maxBytes}-byte limit: ${endpoint}`);
  }
  let bytes;
  if (response.body?.getReader) {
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
          throw new Error(`GitHub API response exceeds the ${maxBytes}-byte limit: ${endpoint}`);
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock?.();
    }
    bytes = Buffer.concat(chunks, total);
  } else {
    bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error(`GitHub API response exceeds the ${maxBytes}-byte limit: ${endpoint}`);
  }
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`GitHub API returned invalid JSON: ${endpoint}`);
  }
}

async function mapLimit(items, concurrency, callback) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await callback(items[index], index);
    }
  });
  const outcomes = await Promise.allSettled(workers);
  const failure = outcomes.find((outcome) => outcome.status === "rejected");
  if (failure) throw failure.reason;
  return results;
}

function validateIdentityPart(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(value) || value === "." || value === "..") {
    throw new TypeError(`Invalid GitHub ${name}`);
  }
  return value;
}

export function createGitHubWorkspaceAdapter({
  token,
  fetchImpl = globalThis.fetch,
  apiBaseUrl = "https://api.github.com/",
  limits = {},
} = {}) {
  if (typeof token !== "string" || token.trim().length === 0 || token !== token.trim() || token.length > 4_096 || /[\r\n]/.test(token)) {
    throw new TypeError("A bounded GitHub API token is required");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) throw new TypeError("limits must be an object");
  const apiBase = new URL(apiBaseUrl);
  if (apiBase.protocol !== "https:" || apiBase.username || apiBase.password || apiBase.search || apiBase.hash) {
    throw new TypeError("GitHub API base URL must be a clean HTTPS URL");
  }
  const maxFiles = positiveLimit(limits.maxFiles ?? DEFAULT_LIMITS.maxFiles, "maxFiles");
  const maxFileBytes = positiveLimit(limits.maxFileBytes ?? DEFAULT_LIMITS.maxFileBytes, "maxFileBytes");
  const maxTotalBytes = positiveLimit(limits.maxTotalBytes ?? DEFAULT_LIMITS.maxTotalBytes, "maxTotalBytes");
  const maxCandidateBytes = positiveLimit(limits.maxCandidateBytes ?? DEFAULT_LIMITS.maxCandidateBytes, "maxCandidateBytes");
  const maxCandidateChanges = positiveLimit(limits.maxCandidateChanges ?? DEFAULT_LIMITS.maxCandidateChanges, "maxCandidateChanges");
  const maxJsonBytes = positiveLimit(limits.maxJsonBytes ?? DEFAULT_LIMITS.maxJsonBytes, "maxJsonBytes");
  const concurrency = positiveLimit(limits.concurrency ?? DEFAULT_LIMITS.concurrency, "concurrency");
  const ownedRoots = new Set();

  async function getJson(endpoint) {
    const url = new URL(endpoint.replace(/^\/+/, ""), apiBase);
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "NGEN-GitHubWorkspaceAdapter/0.1",
      },
    });
    if (!response.ok) throw new Error(`GitHub API request failed with HTTP ${response.status}: ${endpoint}`);
    return readBoundedJson(response, maxJsonBytes, endpoint);
  }

  async function loadRepository({ owner, repo, ref, expectedCommitSha = null, includePaths = null, workspaceParent = os.tmpdir() } = {}) {
    owner = validateIdentityPart(owner, "owner");
    repo = validateIdentityPart(repo, "repository");
    if (typeof ref !== "string" || ref.trim().length === 0 || ref.length > 256 || /[\r\n\0]/.test(ref)) {
      throw new TypeError("A bounded Git reference is required");
    }
    if (expectedCommitSha !== null && !/^[a-f0-9]{40}$/.test(expectedCommitSha)) {
      throw new TypeError("expectedCommitSha must be a full Git commit SHA");
    }
    if (includePaths !== null && (!Array.isArray(includePaths) || includePaths.length === 0)) {
      throw new TypeError("includePaths must be null or a non-empty array of repository paths");
    }
    const include = includePaths === null ? null : [...new Set(includePaths.map(normalizeRepoPath))];
    const repositoryPrefix = `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const commit = await getJson(`${repositoryPrefix}/commits/${encodeURIComponent(ref)}`);
    if (!/^[a-f0-9]{40}$/.test(commit.sha ?? "") || !/^[a-f0-9]{40}$/.test(commit.commit?.tree?.sha ?? "")) {
      throw new Error("GitHub commit response is missing canonical SHA identities");
    }
    if (expectedCommitSha && commit.sha !== expectedCommitSha) {
      throw new Error("GitHub ref moved: resolved commit does not match expectedCommitSha");
    }
    const treeSha = commit.commit.tree.sha;
    const tree = await getJson(`${repositoryPrefix}/git/trees/${treeSha}?recursive=1`);
    if (tree.truncated === true) throw new Error("GitHub repository tree was truncated; partial workspaces are forbidden");
    if (!Array.isArray(tree.tree)) throw new Error("GitHub repository tree is malformed");

    for (const entry of tree.tree) {
      if (entry.type === "commit" || entry.mode === "160000") {
        const submodulePath = normalizeRepoPath(entry.path);
        if (include === null || include.some((prefix) => isWithinPrefix(submodulePath, prefix))) {
          throw new Error(`Git submodules are not materialized into workspaces: ${submodulePath}`);
        }
      }
    }
    const entries = tree.tree.filter((entry) => entry.type === "blob" && (include === null || include.some((prefix) => isWithinPrefix(normalizeRepoPath(entry.path), prefix))));
    if (entries.length > maxFiles) throw new Error(`Repository exceeds the ${maxFiles}-file workspace limit`);
    let declaredTotal = 0;
    const selected = entries.map((entry) => {
      const relativePath = normalizeRepoPath(entry.path);
      if (isSensitivePath(relativePath)) throw new Error(`Sensitive path is not permitted in a repository workspace: ${relativePath}`);
      if (entry.mode !== "100644" && entry.mode !== "100755") {
        throw new Error(`Unsupported Git file mode for ${relativePath}; symlinks and submodules are denied`);
      }
      if (!/^[a-f0-9]{40}$/.test(entry.sha ?? "") || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > maxFileBytes) {
        throw new Error(`Invalid or oversized Git blob metadata for ${relativePath}`);
      }
      declaredTotal += entry.size;
      if (declaredTotal > maxTotalBytes) throw new Error(`Repository exceeds the ${maxTotalBytes}-byte workspace limit`);
      return { path: relativePath, gitBlobSha: entry.sha, byteLength: entry.size, mode: entry.mode };
    }).sort((a, b) => a.path.localeCompare(b.path));

    await mkdir(workspaceParent, { recursive: true });
    const workspaceRoot = await mkdtemp(path.join(workspaceParent, "ngen-github-workspace-"));
    ownedRoots.add(workspaceRoot);
    try {
      const files = await mapLimit(selected, concurrency, async (entry) => {
        const blob = await getJson(`${repositoryPrefix}/git/blobs/${entry.gitBlobSha}`);
        if (blob.sha !== entry.gitBlobSha || blob.encoding !== "base64" || typeof blob.content !== "string" || blob.size !== entry.byteLength) {
          throw new Error(`Git blob response identity mismatch for ${entry.path}`);
        }
        const bytes = Buffer.from(blob.content.replace(/\s+/g, ""), "base64");
        if (bytes.length !== entry.byteLength || gitBlobSha(bytes) !== entry.gitBlobSha) {
          throw new Error(`Git blob content failed SHA-1 integrity validation for ${entry.path}`);
        }
        if (bytes.length > maxFileBytes) throw new Error(`Git blob exceeds file limit for ${entry.path}`);
        const target = path.resolve(workspaceRoot, ...entry.path.split("/"));
        if (!target.startsWith(workspaceRoot + path.sep)) throw new Error("Resolved repository path escaped the workspace");
        await mkdir(path.dirname(target), { recursive: true });
        const handle = await open(target, "wx", entry.mode === "100755" ? 0o755 : 0o644);
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        return Object.freeze({ ...entry, sha256: sha256(bytes) });
      });
      const manifestFiles = Object.freeze(files.map(({ path: filePath, gitBlobSha: blobSha, sha256: fileSha, byteLength, mode }) =>
        Object.freeze({ path: filePath, gitBlobSha: blobSha, sha256: fileSha, byteLength, mode })
      ));
      const sourceManifest = Object.freeze({
        schemaVersion: "ngen.github-source.v1",
        owner, repo, ref, commitSha: commit.sha, treeSha,
        files: manifestFiles,
      });
      const sourceDigest = sha256(Buffer.from(canonicalJson(sourceManifest)));
      const sourceProvenance = Object.freeze({
        kind: "github",
        owner, repo, ref, commitSha: commit.sha, treeSha, sourceDigest,
      });
      const workspace = Object.freeze({
        ...sourceManifest,
        workspaceRoot,
        fileCount: files.length,
        totalBytes: declaredTotal,
        sourceDigest,
        sourceProvenance,
      });
      return workspace;
    } catch (error) {
      await rm(workspaceRoot, { recursive: true, force: true });
      ownedRoots.delete(workspaceRoot);
      throw error;
    }
  }

  async function createCandidateBundle({ workspace, workspaceRoot = workspace?.workspaceRoot } = {}) {
    if (!workspace || typeof workspace.workspaceRoot !== "string" || !ownedRoots.has(workspace.workspaceRoot)) {
      throw new TypeError("Candidate generation requires a live workspace created by this adapter");
    }
    const root = path.resolve(workspaceRoot);
    if (root !== workspace.workspaceRoot) throw new Error("Candidate workspace root cannot be redirected");
    const baseline = new Map(workspace.files.map((file) => [file.path, file]));
    const current = new Map();
    let totalBytes = 0;

    async function walk(directory, relative = "") {
      const entries = await readdir(directory, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
        const safePath = normalizeRepoPath(childRelative);
        if (isSensitivePath(safePath)) throw new Error(`Candidate contains a sensitive path: ${safePath}`);
        const absolute = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Candidate contains a symbolic link: ${safePath}`);
        if (entry.isDirectory()) {
          await walk(absolute, safePath);
          continue;
        }
        if (!entry.isFile()) throw new Error(`Candidate contains a non-regular file: ${safePath}`);
        if (current.size >= maxFiles) throw new Error("Candidate workspace exceeds file count limit");
        const handle = await open(absolute, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
        let info, bytes;
        try {
          info = await handle.stat();
          if (!info.isFile()) throw new Error(`Candidate file type changed during scan: ${safePath}`);
          if (info.size > maxFileBytes) throw new Error(`Candidate file exceeds size limit: ${safePath}`);
          if (totalBytes + info.size > maxTotalBytes) throw new Error("Candidate workspace exceeds total byte limit");
          bytes = await handle.readFile();
        } finally {
          await handle.close();
        }
        if (bytes.length !== info.size) throw new Error(`Candidate file changed while being read: ${safePath}`);
        totalBytes += bytes.length;
        if (totalBytes > maxTotalBytes) throw new Error("Candidate workspace exceeds total byte limit");
        const mode = (info.mode & 0o111) !== 0 ? "100755" : "100644";
        current.set(safePath, { bytes, sha256: sha256(bytes), byteLength: bytes.length, mode });
      }
    }
    await walk(root);

    const changes = [];
    let candidateBytes = 0;
    for (const [filePath, file] of current) {
      const original = baseline.get(filePath);
      if (original && original.sha256 === file.sha256 && original.mode === file.mode) continue;
      candidateBytes += file.byteLength;
      if (candidateBytes > maxCandidateBytes) throw new Error("Candidate patch exceeds the bounded change-set size");
      changes.push({
        path: filePath,
        action: original ? "modify" : "add",
        ...(original ? { baseBlobSha: original.gitBlobSha } : {}),
        sha256: file.sha256,
        byteLength: file.byteLength,
        mode: file.mode,
        contentBase64: file.bytes.toString("base64"),
      });
    }
    for (const [filePath, original] of baseline) {
      if (!current.has(filePath)) {
        changes.push({ path: filePath, action: "delete", baseBlobSha: original.gitBlobSha, sha256: null, byteLength: 0, mode: original.mode });
      }
    }
    changes.sort((a, b) => a.path.localeCompare(b.path));
    const immutableChanges = Object.freeze(changes.map((change) => Object.freeze(change)));
    const unsignedBundle = Object.freeze({
      schemaVersion: "ngen.github-candidate.v1",
      source: Object.freeze({
        kind: "github",
        owner: workspace.owner, repo: workspace.repo, ref: workspace.ref, baseCommitSha: workspace.commitSha,
        treeSha: workspace.treeSha, sourceDigest: workspace.sourceDigest,
      }),
      changeCount: immutableChanges.length,
      changedBytes: candidateBytes,
      changes: immutableChanges,
    });
    return Object.freeze({
      ...unsignedBundle,
      candidateDigest: sha256(Buffer.from(canonicalJson(unsignedBundle))),
    });
  }

  async function recordCandidateBundle({ store, workId, candidate, workspace } = {}) {
    if (!store || typeof store.readEvents !== "function" ||
        typeof store.putArtifact !== "function" || typeof store.getArtifact !== "function" || typeof store.appendEvent !== "function") {
      throw new TypeError("Candidate recording requires an event store with readEvents, putArtifact and appendEvent");
    }
    if (typeof workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(workId)) {
      throw new TypeError("Candidate recording requires a stable Work ID");
    }
    if (!workspace || typeof workspace.workspaceRoot !== "string" || !ownedRoots.has(workspace.workspaceRoot)) {
      throw new TypeError("Candidate recording requires the live pinned workspace");
    }
    if (!candidate || candidate.schemaVersion !== "ngen.github-candidate.v1" ||
        !Array.isArray(candidate.changes) || candidate.changeCount !== candidate.changes.length ||
        candidate.changes.length > maxCandidateChanges || !Number.isSafeInteger(candidate.changedBytes) ||
        candidate.changedBytes < 0 || candidate.changedBytes > maxCandidateBytes) {
      throw new TypeError("Candidate bundle is malformed");
    }
    const { candidateDigest, ...unsignedBundle } = candidate;
    if (!/^[a-f0-9]{64}$/.test(candidateDigest ?? "") ||
        sha256(Buffer.from(canonicalJson(unsignedBundle))) !== candidateDigest) {
      throw new Error("Candidate bundle digest is invalid");
    }
    const seenPaths = new Set();
    let computedChangedBytes = 0;
    for (const change of candidate.changes) {
      const filePath = normalizeRepoPath(change.path);
      if (isSensitivePath(filePath) || seenPaths.has(filePath)) throw new Error("Candidate contains a sensitive or duplicate path");
      seenPaths.add(filePath);
      if (change.action === "add" || change.action === "modify") {
        if ((change.mode !== "100644" && change.mode !== "100755") ||
            !/^[a-f0-9]{64}$/.test(change.sha256 ?? "") ||
            !Number.isSafeInteger(change.byteLength) || change.byteLength < 0 ||
            typeof change.contentBase64 !== "string") {
          throw new Error(`Candidate change metadata is invalid: ${filePath}`);
        }
        const bytes = Buffer.from(change.contentBase64, "base64");
        if (bytes.toString("base64") !== change.contentBase64 ||
            bytes.length !== change.byteLength || sha256(bytes) !== change.sha256) {
          throw new Error(`Candidate file content digest mismatch: ${filePath}`);
        }
        computedChangedBytes += bytes.length;
        if (change.action === "modify" && !/^[a-f0-9]{40}$/.test(change.baseBlobSha ?? "")) {
          throw new Error(`Modified candidate is missing its base Git blob identity: ${filePath}`);
        }
        if (change.action === "add" && change.baseBlobSha !== undefined) {
          throw new Error(`Added candidate unexpectedly declares a base Git blob: ${filePath}`);
        }
      } else if (change.action === "delete") {
        if (!/^[a-f0-9]{40}$/.test(change.baseBlobSha ?? "") ||
            change.sha256 !== null || change.byteLength !== 0 || change.contentBase64 !== undefined) {
          throw new Error(`Deleted candidate metadata is invalid: ${filePath}`);
        }
      } else {
        throw new Error(`Unsupported candidate change action: ${filePath}`);
      }
    }
    if (computedChangedBytes !== candidate.changedBytes) throw new Error("Candidate changedBytes does not match its file contents");
    const events = await store.readEvents(workId);
    const acceptance = events.find((event) => event.type === "work.accepted");
    const completion = [...events].reverse().find((event) => event.type === "work.completed");
    if (!acceptance || !completion || completion.payload?.status !== "verified") {
      throw new Error("Candidate bundles can only be recorded after a verified Work completion");
    }
    const acceptedSource = acceptance.payload?.sourceProvenance;
    const completedSource = completion.payload?.sourceProvenance;
    const candidateSource = candidate.source;
    const sameSource = (source) => source?.kind === "github" && candidateSource?.kind === "github" &&
      source.owner === candidateSource?.owner && source.repo === candidateSource?.repo &&
      source.ref === candidateSource?.ref && source.commitSha === candidateSource?.baseCommitSha &&
      source.treeSha === candidateSource?.treeSha && source.sourceDigest === candidateSource?.sourceDigest;
    if (!sameSource(acceptedSource) || !sameSource(completedSource) || !sameSource(workspace.sourceProvenance)) {
      throw new Error("Candidate base commit does not match the Work's accepted and completed GitHub source");
    }
    if (events.some((event) => event.type === "github.candidate_prepared")) {
      throw new Error("A candidate bundle has already been prepared for this Work");
    }
    const allowedPaths = acceptance.payload?.allowedPaths;
    const readOnlyPaths = acceptance.payload?.snapshotReadOnlyPaths ?? [];
    const protectedPaths = acceptance.payload?.protectedPaths;
    if (!Array.isArray(allowedPaths) || allowedPaths.length === 0 ||
        !Array.isArray(protectedPaths) || !Array.isArray(readOnlyPaths)) {
      throw new Error("Work journal is missing its authorized candidate path scopes");
    }
    const withinAny = (filePath, prefixes) => prefixes.some((prefix) => filePath === prefix || filePath.startsWith(prefix + "/"));
    for (const change of candidate.changes) {
      const filePath = normalizeRepoPath(change.path);
      if (!withinAny(filePath, allowedPaths) || withinAny(filePath, readOnlyPaths) || withinAny(filePath, protectedPaths)) {
        throw new Error(`Candidate change is outside mutable Work scope: ${filePath}`);
      }
    }
    const verifiedTargetPath = completion.payload?.verificationTargetPath;
    const verifiedTargetSha256 = completion.payload?.verificationTargetSha256;
    const verifiedSnapshotSha256 = completion.payload?.verificationSnapshotSha256;
    const snapshotLimits = acceptance.payload?.snapshotLimits ?? {};
    if (!Array.isArray(protectedPaths) || !snapshotLimits || typeof snapshotLimits !== "object" || Array.isArray(snapshotLimits)) {
      throw new Error("Work journal is missing the exact protected snapshot policy");
    }
    const currentSnapshot = await createWorkspaceSnapshot({
      workspaceRoot: workspace.workspaceRoot,
      allowedPaths,
      protectedPaths,
      readOnlyPaths: readOnlyPaths,
      limits: snapshotLimits,
    });
    if (currentSnapshot.snapshotSha256 !== verifiedSnapshotSha256) {
      throw new Error("Workspace no longer matches the exact snapshot independently verified by NGEN");
    }
    const currentCandidate = await createCandidateBundle({ workspace });
    if (currentCandidate.candidateDigest !== candidateDigest) {
      throw new Error("Candidate bundle no longer matches the live pinned workspace");
    }
    if (typeof verifiedTargetPath !== "string" || !/^[a-f0-9]{64}$/.test(verifiedTargetSha256 ?? "") ||
        !/^[a-f0-9]{64}$/.test(verifiedSnapshotSha256 ?? "")) {
      throw new Error("Verified Work completion is missing its exact target-file binding");
    }
    const targetChange = candidate.changes.find((change) => change.path === verifiedTargetPath);
    if (!targetChange || targetChange.sha256 !== verifiedTargetSha256 || targetChange.action === "delete") {
      throw new Error("Candidate target file does not match the exact bytes independently verified by NGEN");
    }
    const candidateBytes = Buffer.from(JSON.stringify(candidate));
    const artifactRef = await store.putArtifact(candidateBytes, {
      mediaType: "application/vnd.ngen.github-candidate+json",
    });
    const readBack = await store.getArtifact(artifactRef);
    if (!Buffer.isBuffer(readBack) && !(readBack instanceof Uint8Array)) {
      throw new Error("Candidate artifact store returned an invalid read-back value");
    }
    if (Buffer.compare(Buffer.from(readBack), candidateBytes) !== 0) {
      throw new Error("Candidate artifact store did not reconstruct the exact candidate bundle");
    }
    await store.appendEvent({
      workId,
      type: "github.candidate_prepared",
      payload: {
        candidateDigest,
        sourceRef: candidateSource.ref,
        baseCommitSha: candidateSource.baseCommitSha,
        treeSha: candidateSource.treeSha,
        sourceDigest: candidateSource.sourceDigest,
        changeCount: candidate.changeCount,
        changedBytes: candidate.changedBytes,
        verificationTargetPath: verifiedTargetPath,
        verificationTargetSha256: verifiedTargetSha256,
        verificationSnapshotSha256: verifiedSnapshotSha256,
        artifactRef,
      },
    });
    return Object.freeze({ candidateDigest, artifactRef });
  }

  async function disposeWorkspace(workspace) {
    const root = workspace?.workspaceRoot;
    if (typeof root !== "string" || !ownedRoots.has(root)) throw new Error("Workspace is not owned by this adapter");
    await rm(root, { recursive: true, force: true });
    ownedRoots.delete(root);
    return true;
  }

  async function withRepositoryWorkspace(options, callback) {
    if (typeof callback !== "function") throw new TypeError("A repository workspace callback is required");
    const workspace = await loadRepository(options);
    try {
      return await callback(workspace);
    } finally {
      await disposeWorkspace(workspace);
    }
  }

  return Object.freeze({ loadRepository, createCandidateBundle, recordCandidateBundle, disposeWorkspace, withRepositoryWorkspace });
}
