import { createHash, randomUUID } from "node:crypto";

const WORK_ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const COMMIT_SHA = /^[a-f0-9]{40}$/;
const IDENTITY = /^[A-Za-z0-9_.-]{1,100}$/;

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

function stableJson(value) {
  return JSON.stringify(stableValue(value));
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function identity(value, name) {
  if (typeof value !== "string" || !IDENTITY.test(value) || value === "." || value === "..") {
    throw new TypeError("Invalid GitHub " + name);
  }
  return value;
}

function relativePath(value, name) {
  if (typeof value !== "string" || !value || value.length > 512 ||
      value.startsWith("/") || value.includes("\\") || value.includes("\0")) {
    throw new TypeError("Invalid " + name);
  }
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new TypeError(name + " must be a canonical repository-relative path");
  }
  return parts.join("/");
}

function within(path, roots) {
  return roots.some((root) => path === root || path.startsWith(root + "/"));
}

function validateScope(input) {
  if (!Array.isArray(input.allowedPaths) || input.allowedPaths.length === 0 ||
      !Array.isArray(input.readOnlyPaths) || !Array.isArray(input.observePaths)) {
    throw new TypeError("Repository Work requires explicit writable, read-only and observed path scopes");
  }
  const allowedPaths = [...new Set(input.allowedPaths.map((item) => relativePath(item, "allowed path")))].sort();
  const readOnlyPaths = [...new Set(input.readOnlyPaths.map((item) => relativePath(item, "read-only path")))].sort();
  const observePaths = [...new Set(input.observePaths.map((item) => relativePath(item, "observed path")))].sort();
  if (allowedPaths.some((path) => within(path, readOnlyPaths) || within(path, readOnlyPaths.map((root) => root)))) {
    throw new Error("Writable and read-only repository scopes must not overlap");
  }
  for (const readPath of readOnlyPaths) {
    if (within(readPath, allowedPaths) || allowedPaths.some((writePath) => writePath.startsWith(readPath + "/"))) {
      throw new Error("Writable and read-only repository scopes must not overlap");
    }
  }
  const readable = [...allowedPaths, ...readOnlyPaths];
  if (!observePaths.length || observePaths.some((path) => !within(path, readable))) {
    throw new Error("Observed paths must be contained in the granted repository scopes");
  }
  return { allowedPaths, readOnlyPaths, observePaths };
}

function validateBudget(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !["maxOperations", "maxDurationMs"].includes(key))) {
    throw new TypeError("Unsupported repository Work budget");
  }
  const maxOperations = value.maxOperations ?? 24;
  const maxDurationMs = value.maxDurationMs ?? 180_000;
  if (!Number.isSafeInteger(maxOperations) || maxOperations < 1 || maxOperations > 128 ||
      !Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1_000 || maxDurationMs > 600_000) {
    throw new RangeError("Repository Work budget is outside trusted limits");
  }
  return Object.freeze({ maxOperations, maxDurationMs });
}

/**
 * Read-only GitHub intake for the canonical Work runtime.
 *
 * The broker issues a short-lived, single-repository, contents:read token.
 * The workspace adapter pins and verifies every Git blob before materializing
 * the bounded workspace. This module never executes repository code or writes
 * to GitHub. Its one-use approval receipt binds the exact source and scope.
 */
export function createGitHubWorkIntake({
  tokenBroker,
  workspaceAdapterFactory,
  makeId = randomUUID,
} = {}) {
  if (!tokenBroker || typeof tokenBroker.getReadOnlyInstallationToken !== "function") {
    throw new TypeError("A GitHub App read-only token broker is required");
  }
  if (typeof workspaceAdapterFactory !== "function") {
    throw new TypeError("A GitHub workspace adapter factory is required");
  }
  if (typeof makeId !== "function") throw new TypeError("makeId must be a function");

  const prepared = new Map();

  async function prepare(input) {
    const expectedKeys = ["workId", "goal", "owner", "repo", "branch", "commitSha", "allowedPaths", "readOnlyPaths", "observePaths", "budget"];
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).sort().join(",") !== [...expectedKeys].sort().join(",")) {
      throw new TypeError("GitHub Work intake requires the exact repository, source and scope fields");
    }
    if (typeof input.workId !== "string" || !WORK_ID.test(input.workId)) throw new TypeError("Invalid Work ID");
    if (typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 2_000) throw new TypeError("Invalid Work goal");
    const owner = identity(input.owner, "owner");
    const repo = identity(input.repo, "repository");
    if (typeof input.branch !== "string" || !input.branch.trim() || input.branch.length > 256 ||
        /[\r\n\0]/.test(input.branch)) throw new TypeError("A bounded Git branch/ref is required");
    if (typeof input.commitSha !== "string" || !COMMIT_SHA.test(input.commitSha)) {
      throw new TypeError("A full 40-character commit SHA is required to pin the repository source");
    }
    if (prepared.has(input.workId)) throw new Error("work_already_prepared");
    const scope = validateScope(input);
    const budget = validateBudget(input.budget);

    const issued = await tokenBroker.getReadOnlyInstallationToken({ owner, repo });
    if (issued.owner !== owner || issued.repo !== repo || issued.purpose !== "read" ||
        issued.permissions?.contents !== "read" || Object.keys(issued.permissions).some((key) => key !== "contents" && key !== "metadata")) {
      throw new Error("GitHub App broker returned a token outside the repository read-only contract");
    }
    const adapter = await workspaceAdapterFactory({ token: issued.token });
    if (!adapter || typeof adapter.loadRepository !== "function" || typeof adapter.disposeWorkspace !== "function") {
      throw new TypeError("GitHub workspace adapter is incomplete");
    }

    let workspace;
    try {
      workspace = await adapter.loadRepository({
        owner,
        repo,
        ref: input.branch,
        expectedCommitSha: input.commitSha,
      });
      if (workspace.owner !== owner || workspace.repo !== repo || workspace.ref !== input.branch ||
          workspace.commitSha !== input.commitSha || workspace.sourceProvenance?.kind !== "github" ||
          workspace.sourceProvenance.commitSha !== input.commitSha ||
          !/^[a-f0-9]{64}$/.test(workspace.sourceDigest ?? "")) {
        throw new Error("Materialized repository does not match the requested pinned source");
      }
      const workSpec = Object.freeze({
        id: input.workId,
        goal: input.goal.trim(),
        source: Object.freeze({
          provider: "github",
          owner,
          repo,
          branch: input.branch,
          commitSha: input.commitSha,
          treeSha: workspace.treeSha,
          sourceDigest: workspace.sourceDigest,
        }),
        ...scope,
        budget,
      });
      const approvalId = makeId();
      const specHash = sha256(stableJson(workSpec));
      const state = {
        workId: input.workId,
        approvalId,
        specHash,
        workSpec,
        workspace,
        adapter,
        tokenExpiresAt: issued.expiresAt,
        status: "AWAITING_APPROVAL",
      };
      prepared.set(input.workId, state);
      return Object.freeze({
        workId: input.workId,
        status: state.status,
        approvalRequired: true,
        approvalId,
        specHash,
        goal: workSpec.goal,
        source: workSpec.source,
        scope: Object.freeze({
          writablePaths: scope.allowedPaths,
          readOnlyPaths: scope.readOnlyPaths,
          observedPaths: scope.observePaths,
          budget,
          executionEnabled: false,
          repositoryWritesEnabled: false,
        }),
        inventory: Object.freeze({
          fileCount: workspace.fileCount,
          totalBytes: workspace.totalBytes,
          sourceDigest: workspace.sourceDigest,
        }),
      });
    } catch (error) {
      if (workspace) await adapter.disposeWorkspace(workspace).catch(() => {});
      throw error;
    }
  }

  async function approve({ workId, approvalId, specHash } = {}) {
    const state = prepared.get(workId);
    if (!state || state.approvalId !== approvalId || state.specHash !== specHash) {
      throw new Error("github_work_approval_mismatch");
    }
    if (state.status !== "AWAITING_APPROVAL") throw new Error("github_work_approval_already_used");
    if (Date.parse(state.tokenExpiresAt) <= Date.now() + 30_000) {
      state.status = "EXPIRED";
      await state.adapter.disposeWorkspace(state.workspace);
      prepared.delete(workId);
      throw new Error("github_installation_token_expired");
    }
    state.status = "APPROVED_READ_ONLY";
    return Object.freeze({
      workId: state.workId,
      workSpec: state.workSpec,
      workspace: state.workspace,
      status: state.status,
      executionAllowed: false,
      repositoryWritesAllowed: false,
    });
  }

  async function dispose(workId) {
    const state = prepared.get(workId);
    if (!state) return false;
    prepared.delete(workId);
    state.status = "DISPOSED";
    await state.adapter.disposeWorkspace(state.workspace);
    return true;
  }

  return Object.freeze({ prepare, approve, dispose });
}
