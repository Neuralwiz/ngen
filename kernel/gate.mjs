import { createHash, randomUUID } from "node:crypto";
import { assertSandboxProvider, sandboxProviderSummary } from "./sandbox-provider.mjs";
import { createWorkspaceSnapshot, verifyWorkspaceSnapshot } from "./workspace-snapshot.mjs";
import { assertAdversarialStopDecision } from "./adversarial-policy.mjs";
import { canonicalJson } from "./store.mjs";
import { spawn } from "node:child_process";
import { lstat, open, opendir, readFile, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";

const digest = (value) => createHash("sha256").update(value).digest("hex");

function normalizeRelativePath(value) {
  if (typeof value !== "string" || !value || value.includes("\0") || path.isAbsolute(value)) {
    throw new TypeError("A non-empty relative path is required");
  }
  const normalized = path.posix.normalize(value.replaceAll("\\", "/")).replace(/\/+$/, "");
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw new Error("Path escapes the granted workspace");
  }
  return normalized;
}

function isWithin(parent, candidate) {
  return candidate === parent || candidate.startsWith(parent + path.sep);
}

function scopeAllows(scopes, relativePath) {
  return scopes.some((scope) => relativePath === scope || relativePath.startsWith(scope.endsWith("/") ? scope : scope + "/"));
}

async function resolveWorkspaceFile(root, relativePath, { mustExist = true } = {}) {
  const normalized = normalizeRelativePath(relativePath);
  const candidate = path.resolve(root, normalized);
  if (!isWithin(root, candidate)) throw new Error("Path escapes the granted workspace");
  if (mustExist) {
    const actual = await realpath(candidate);
    if (!isWithin(root, actual)) throw new Error("Symlink target escapes the granted workspace");
    const stat = await lstat(candidate);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error("Only regular, non-symlink files are supported");
    return { normalized, candidate, stat };
  }
  let parent = path.dirname(candidate);
  while (true) {
    try {
      const actualParent = await realpath(parent);
      if (!isWithin(root, actualParent)) throw new Error("Parent symlink escapes the granted workspace");
      break;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const next = path.dirname(parent);
      if (next === parent) throw error;
      parent = next;
    }
  }
  return { normalized, candidate };
}

export function createExecutionGate({ workspaceRoot, allowedPaths, readOnlyPaths = [], protectedPaths = [], commands = {}, limits = {}, fencingAdapter = null, requireFencing = false, executionProvider = null, verificationProvider = null, workspaceSnapshotStore = null, snapshotLimits = {}, snapshotReadOnlyPaths = [], trustedHostExecution = null, verifyAdversarialDecision = null }) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) throw new TypeError("Trusted root path grants are required");
  if (typeof requireFencing !== "boolean") throw new TypeError("requireFencing must be boolean");
  if (verifyAdversarialDecision !== null && typeof verifyAdversarialDecision !== "function") {
    throw new TypeError("verifyAdversarialDecision must be a trusted verifier callback");
  }
  if (fencingAdapter !== null && (!fencingAdapter || typeof fencingAdapter.acquire !== "function" || typeof fencingAdapter.commitPatchCas !== "function")) {
    throw new TypeError("Fencing adapter must implement acquire and atomic commitPatchCas");
  }
  if (requireFencing && !fencingAdapter) throw new Error("Fencing is required but no atomic host fencing adapter is configured");
  if ((executionProvider !== null || verificationProvider !== null) && trustedHostExecution !== null) throw new Error("Choose exactly one execution boundary: sandbox provider or explicit trusted-host mode (not both)");
  const providerIdentity = executionProvider === null ? null : assertSandboxProvider(executionProvider);
  const verificationProviderIdentity = verificationProvider === null ? null : assertSandboxProvider(verificationProvider);
  if (providerIdentity?.id === "cloudflare.verification-container") {
    throw new Error("Cloudflare verification container cannot be assigned the execution role");
  }
  if (verificationProviderIdentity?.id === "cloudflare.do-container") {
    throw new Error("Cloudflare execution container cannot be assigned the independent verification role");
  }
  if (providerIdentity && verificationProviderIdentity && providerIdentity.id === verificationProviderIdentity.id) {
    throw new Error("Independent verification requires a distinct provider identity");
  }
  if ((executionProvider !== null || verificationProvider !== null) && (!workspaceSnapshotStore || typeof workspaceSnapshotStore.put !== "function")) {
    throw new TypeError("Remote sandbox provider requires a workspace snapshot store with put(snapshot)");
  }
  if (executionProvider === null && verificationProvider === null && workspaceSnapshotStore !== null) {
    throw new TypeError("A workspace snapshot store is only valid with a sandbox execution provider");
  }
  if (!snapshotLimits || typeof snapshotLimits !== "object" || Array.isArray(snapshotLimits)) {
    throw new TypeError("snapshotLimits must be an object");
  }
  if (trustedHostExecution !== null && (!trustedHostExecution || trustedHostExecution.enabled !== true || typeof trustedHostExecution.reason !== "string" || trustedHostExecution.reason.trim().length < 12)) {
    throw new TypeError("Trusted-host execution requires enabled: true and a meaningful operator reason");
  }
  const rootInput = path.resolve(workspaceRoot);
  const rootAllowedPaths = allowedPaths.map(normalizeRelativePath);
  if (!Array.isArray(readOnlyPaths)) throw new TypeError("readOnlyPaths must be an array");
  const rootReadOnlyPaths = readOnlyPaths.map(normalizeRelativePath);
  for (const readScope of rootReadOnlyPaths) {
    if (rootAllowedPaths.some((writeScope) =>
      readScope === writeScope || readScope.startsWith(writeScope + "/") || writeScope.startsWith(readScope + "/"))) {
      throw new Error(`Read-only path grant overlaps a writable root grant: ${readScope}`);
    }
  }
  const protectedPathScopes = protectedPaths.map(normalizeRelativePath);
  if (!Array.isArray(snapshotReadOnlyPaths)) throw new TypeError("snapshotReadOnlyPaths must be an array");
  const snapshotReadOnlyPathScopes = snapshotReadOnlyPaths.map(normalizeRelativePath);
  for (const scope of snapshotReadOnlyPathScopes) {
    if (!protectedPathScopes.some((protectedScope) => scope === protectedScope || scope.startsWith(protectedScope + "/"))) {
      throw new Error(`Read-only snapshot scope must be covered by protectedPaths: ${scope}`);
    }
  }
  const commandRegistry = new Map();
  for (const [commandId, definition] of Object.entries(commands)) {
    if (!definition || typeof definition.executable !== "string" || !Array.isArray(definition.args) ||
        !definition.args.every((argument) => typeof argument === "string") ||
        (definition.terminalMode !== undefined && !["inspect", "test", "replay"].includes(definition.terminalMode)) ||
        (definition.env && Object.values(definition.env).some((value) => typeof value !== "string")) ||
        (definition.timeoutMs !== undefined && (!Number.isSafeInteger(definition.timeoutMs) || definition.timeoutMs <= 0)) ||
        (definition.maxOutputBytes !== undefined && (!Number.isSafeInteger(definition.maxOutputBytes) || definition.maxOutputBytes <= 0))) {
      throw new TypeError(`Invalid trusted command definition: ${commandId}`);
    }
    commandRegistry.set(commandId, Object.freeze({
      ...definition,
      args: Object.freeze([...definition.args]),
      env: Object.freeze({ ...(definition.env ?? {}) }),
    }));
  }
  const maximumOperations = limits.maxOperations ?? 20;
  const maximumDurationMs = limits.maxDurationMs ?? 120_000;
  const maximumFileBytes = limits.maxFileBytes ?? 256 * 1024;
  const maximumPatchBytes = limits.maxPatchBytes ?? 256 * 1024;
  for (const [name, value] of Object.entries({ maximumOperations, maximumDurationMs, maximumFileBytes, maximumPatchBytes })) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`${name} must be a positive safe integer`);
  }
  let active = null;
  let acquiring = false;

  async function beginWork({ workId = randomUUID(), allowedPaths: requestedPaths, readOnlyPaths: requestedReadOnlyPaths = [], commandIds = [], executionCommandIds = null, verificationCommandIds = null, budget = {} }) {
    if (typeof workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(workId)) {
      throw new TypeError("Work requires a stable, safe ID");
    }
    // Reserve the gate before the first await. Otherwise two callers can both
    // pass the active check while the host fencing adapter is acquiring leases.
    if (active || acquiring) throw new Error("Gate already has an active or acquiring Work");
    acquiring = true;
    try {
      if (!Array.isArray(requestedPaths) || requestedPaths.length === 0) throw new TypeError("Work path grants are required");
      if (!Array.isArray(requestedReadOnlyPaths)) throw new TypeError("Work read-only path grants must be an array");
      if (!Array.isArray(commandIds)) throw new TypeError("Work command grants must be an array");
      const executionIds = executionCommandIds ?? (executionProvider || trustedHostExecution?.enabled ? commandIds : []);
      const verificationIds = verificationCommandIds ?? (verificationProvider || trustedHostExecution?.enabled ? commandIds : []);
      if (!Array.isArray(executionIds) || !Array.isArray(verificationIds)) {
        throw new TypeError("Execution and verification command grants must be arrays");
      }
      const allCommandIds = [...new Set([...commandIds, ...executionIds, ...verificationIds])];
      const scopes = requestedPaths.map(normalizeRelativePath);
      const readOnlyScopes = requestedReadOnlyPaths.map(normalizeRelativePath);
      for (const readScope of readOnlyScopes) {
        if (!rootReadOnlyPaths.some((rootScope) => readScope === rootScope || readScope.startsWith(rootScope + "/"))) {
          throw new Error(`Requested read-only path exceeds gate grant: ${readScope}`);
        }
        if (scopes.some((writeScope) =>
          readScope === writeScope || readScope.startsWith(writeScope + "/") || writeScope.startsWith(readScope + "/"))) {
          throw new Error(`Work read-only scope overlaps a writable scope: ${readScope}`);
        }
      }
      for (const scope of scopes) {
        if (snapshotReadOnlyPathScopes.some((readOnlyScope) =>
          scope === readOnlyScope || scope.startsWith(readOnlyScope + "/") || readOnlyScope.startsWith(scope + "/"))) {
          throw new Error(`Work scope overlaps a read-only snapshot scope: ${scope}`);
        }
        if (!rootAllowedPaths.some((rootScope) => scope === rootScope || scope.startsWith(rootScope + "/"))) {
          throw new Error(`Requested path scope exceeds gate grant: ${scope}`);
        }
      }
      for (const commandId of allCommandIds) {
        if (!commandRegistry.has(commandId)) throw new Error(`Command is not allowlisted: ${commandId}`);
      }
      if (allCommandIds.length > 0 && !executionProvider && !verificationProvider && !trustedHostExecution?.enabled) {
        throw new Error("Work denied before effects: command execution requires a configured provider");
      }
      if (executionIds.length > 0 && !executionProvider && !trustedHostExecution?.enabled) {
        throw new Error("Work denied before effects: execution commands require an execution sandbox provider");
      }
      if (verificationIds.length > 0 && !verificationProvider && !trustedHostExecution?.enabled) {
        throw new Error("Work denied before effects: verification commands require an independent verifier provider");
      }
      const root = await realpath(rootInput);
      const requestedOperations = budget.maxOperations ?? maximumOperations;
      const requestedDuration = budget.maxDurationMs ?? maximumDurationMs;
      const requestedOutputBytes = budget.maxOutputBytes ?? 64 * 1024;
      if (!Number.isSafeInteger(requestedOperations) || requestedOperations <= 0 ||
          !Number.isSafeInteger(requestedDuration) || requestedDuration <= 0 ||
          !Number.isSafeInteger(requestedOutputBytes) || requestedOutputBytes <= 0 || requestedOutputBytes > 64 * 1024) {
        throw new TypeError("Work budgets must be positive safe integers");
      }
      const fencingLease = fencingAdapter ? await fencingAdapter.acquire({ workspaceRoot: root, allowedPaths: [...scopes] }) : null;
      if (fencingAdapter && (!fencingLease || !Number.isSafeInteger(fencingLease.token) || fencingLease.token <= 0)) {
        throw new Error("Fencing adapter returned an invalid monotonic token");
      }
      active = {
        workId,
        executionAttempts: 0,
        fencingToken: fencingLease?.token ?? null,
        scopes,
        readOnlyScopes,
        commandIds: new Set(allCommandIds),
        executionCommandIds: new Set(executionIds),
        verificationCommandIds: new Set(verificationIds),
        startedAt: Date.now(),
        deadlineAt: Date.now() + Math.min(requestedDuration, maximumDurationMs),
        maxOperations: Math.min(requestedOperations, maximumOperations),
        maxOutputBytes: requestedOutputBytes,
        operations: 0,
        stopped: false,
        stopReason: null,
        pausedForVerification: false,
        verificationReady: false,
        lastAttempt: null,
        lastCancelledAttempt: null,
      };
      return Object.freeze({
        workId, workspaceRoot: root, allowedPaths: [...scopes], readOnlyPaths: [...readOnlyScopes], commandIds: allCommandIds,
        snapshotReadOnlyPaths: [...snapshotReadOnlyPathScopes],
        protectedPaths: [...protectedPathScopes],
        snapshotLimits: { ...snapshotLimits },
        executionCommandIds: [...executionIds], verificationCommandIds: [...verificationIds],
        execution: executionProvider ? { mode: "sandbox-provider", provider: sandboxProviderSummary(executionProvider) } : trustedHostExecution ? { mode: "explicit-trusted-host", reason: trustedHostExecution.reason } : { mode: "deny-unconfigured" },
        verification: verificationProvider ? { mode: "independent-sandbox-provider", provider: sandboxProviderSummary(verificationProvider) } : trustedHostExecution ? { mode: "trusted-fixture-only" } : { mode: "deny-unconfigured" },
        fencing: fencingLease ? { mode: "host-atomic", token: fencingLease.token } : { mode: "unfenced-process-local" },
      });
    } finally {
      acquiring = false;
    }
  }
  function requireActive({ allowVerificationWhilePaused = false } = {}) {
    if (!active) throw new Error("No active Work grant");
    if (active.stopped) throw new Error(`Work attempt has been stopped: ${active.stopReason ?? "adversarial stop"}`);
    if (active.pausedForVerification &&
        !(allowVerificationWhilePaused && active.verificationReady)) {
      throw new Error("Work is paused for independent verification; only the verifier may run after Red teardown is confirmed");
    }
    if (Date.now() > active.deadlineAt) throw new Error("Work time budget exceeded");
    return active;
  }

  function consumeOperation({ allowVerificationWhilePaused = false } = {}) {
    const grant = requireActive({ allowVerificationWhilePaused });
    if (grant.operations >= grant.maxOperations) throw new Error("Work operation budget exceeded");
    grant.operations += 1;
  }

  function assertPathGranted(relativePath, { readOnly = false } = {}) {
    const normalized = normalizeRelativePath(relativePath);
    const segments = normalized.split("/");
    const sensitive = segments.some((segment) =>
      segment === ".git" || segment === ".ssh" || segment === ".aws" ||
      segment === "secrets" || segment === ".env" || segment.startsWith(".env.") ||
      /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(segment) ||
      /\\.(pem|key|p12|pfx)$/i.test(segment)
    );
    if (sensitive) throw new Error("Sensitive paths are denied by the default read/write policy");
    const grant = requireActive();
    const grantedScopes = readOnly ? [...grant.scopes, ...grant.readOnlyScopes] : grant.scopes;
    if (!scopeAllows(grantedScopes, normalized)) throw new Error(`Path is outside the Work grant: ${normalized}`);
    return normalized;
  }

  function ensureCapacity(operationCount) {
    const grant = requireActive();
    if (!Number.isSafeInteger(operationCount) || operationCount < 0) throw new TypeError("Capacity reservation must be a non-negative integer");
    if (grant.operations + operationCount > grant.maxOperations) {
      throw new Error("Insufficient operation budget for execution and safe compensation");
    }
    if (grant.deadlineAt - Date.now() < 250) throw new Error("Insufficient time budget for safe execution and compensation");
  }

  async function read(relativePath) {
    const normalized = assertPathGranted(relativePath, { readOnly: true });
    consumeOperation();
    const root = await realpath(rootInput);
    const resolved = await resolveWorkspaceFile(root, normalized);
    if (resolved.stat.size > maximumFileBytes) throw new Error("File exceeds the configured read limit");
    const bytes = await readFile(resolved.candidate);
    if (bytes.byteLength > maximumFileBytes) throw new Error("File grew beyond the configured read limit");
    return { path: normalized, bytes, sha256: digest(bytes), byteLength: bytes.byteLength };
  }

  async function list(relativePath, { maxEntries = 100 } = {}) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 200) throw new TypeError("Directory listing maxEntries must be between 1 and 200");
    const normalized = assertPathGranted(relativePath, { readOnly: true });
    consumeOperation();
    const root = await realpath(rootInput);
    const candidate = path.resolve(root, normalized);
    if (!isWithin(root, candidate)) throw new Error("Directory path escapes the granted workspace");
    const actual = await realpath(candidate);
    if (!isWithin(root, actual)) throw new Error("Directory symlink escapes the granted workspace");
    const stat = await lstat(candidate);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Only regular, non-symlink directories can be listed");
    const directory = await opendir(candidate);
    const entries = [];
    let truncated = false;
    for await (const entry of directory) {
      const childPath = normalized + "/" + entry.name;
      const segments = childPath.toLowerCase().split("/");
      const sensitive = segments.some((segment) => segment === ".git" || segment === ".ssh" || segment === ".aws" || segment === "secrets" || segment === "credentials" || segment === ".env" || segment.startsWith(".env.") || /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(segment) || /\.(pem|key|p12|pfx)$/i.test(segment));
      if (sensitive) continue;
      if (entries.length >= maxEntries) { truncated = true; break; }
      const child = path.join(candidate, entry.name);
      const childStat = await lstat(child);
      let kind = "other";
      if (childStat.isSymbolicLink()) kind = "symlink";
      else if (childStat.isDirectory()) kind = "directory";
      else if (childStat.isFile()) kind = "file";
      entries.push({ name: entry.name, path: childPath, kind, ...(kind === "file" ? { byteLength: childStat.size } : {}), executable: kind === "file" ? Boolean(childStat.mode & 0o111) : false });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return { path: normalized, entries, truncated };
  }
  async function patchCas({ path: relativePath, expectedSha256, content }) {
    const normalized = assertPathGranted(relativePath);
    if (scopeAllows(protectedPathScopes, normalized)) throw new Error(`Path is protected from agent writes: ${normalized}`);
    if (!/^[a-f0-9]{64}$/.test(expectedSha256 ?? "")) throw new TypeError("Expected SHA-256 is required");
    if (!(typeof content === "string" || Buffer.isBuffer(content))) throw new TypeError("Patch content must be text or bytes");
    consumeOperation();
    const root = await realpath(rootInput);
    const resolved = await resolveWorkspaceFile(root, normalized);
    if (resolved.stat.size > maximumFileBytes) throw new Error("File exceeds the configured patch base limit");
    const current = await readFile(resolved.candidate);
    if (current.byteLength > maximumFileBytes) throw new Error("File grew beyond the configured patch base limit");
    const currentDigest = digest(current);
    if (currentDigest !== expectedSha256) {
      return { applied: false, conflict: true, currentSha256: currentDigest };
    }
    const next = Buffer.isBuffer(content) ? content : Buffer.from(content);
    if (next.byteLength > maximumPatchBytes) throw new Error("Patch exceeds the configured size limit");
    if (fencingAdapter) {
      const grant = requireActive();
      const result = await fencingAdapter.commitPatchCas({
        workspaceRoot: root, relativePath: normalized, expectedSha256, content: next, fencingToken: grant.fencingToken,
      });
      if (!result || typeof result.applied !== "boolean" || (result.applied && !/^[a-f0-9]{64}$/.test(result.sha256 ?? ""))) {
        throw new Error("Fencing adapter returned an invalid atomic commit result");
      }
      return { ...result, previousSha256: result.previousSha256 ?? currentDigest, byteLength: result.applied ? next.byteLength : 0, fencingToken: grant.fencingToken };
    }
    if (requireFencing) throw new Error("Fenced write is unavailable");
    const temporary = path.join(path.dirname(resolved.candidate), `.${path.basename(resolved.candidate)}.${randomUUID()}.tmp`);
    const handle = await open(temporary, "wx", resolved.stat.mode & 0o777);
    try {
      await handle.writeFile(next);
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      const latest = await readFile(resolved.candidate);
      if (digest(latest) !== expectedSha256) {
        await rm(temporary, { force: true });
        return { applied: false, conflict: true, currentSha256: digest(latest) };
      }
      await rename(temporary, resolved.candidate);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    return { applied: true, previousSha256: currentDigest, sha256: digest(next), byteLength: next.byteLength };
  }

  async function runAllowlisted(commandId) {
    if (!executionProvider && !trustedHostExecution?.enabled) {
      throw new Error("Execution denied: no execution provider is configured");
    }
    return runAllowlistedWithProvider(commandId, executionProvider, providerIdentity, "execution");
  }

  async function runVerificationAllowlisted(commandId) {
    if (!verificationProvider && !trustedHostExecution?.enabled) {
      throw new Error("Independent verification provider is not configured; execution provider fallback is forbidden");
    }
    return runAllowlistedWithProvider(commandId, verificationProvider, verificationProviderIdentity, "verification");
  }

  async function runAllowlistedWithProvider(commandId, selectedProvider, selectedIdentity, role) {
    const grant = requireActive({ allowVerificationWhilePaused: role === "verification" });
    const roleCommandIds = role === "verification" ? grant.verificationCommandIds : grant.executionCommandIds;
    if (!roleCommandIds.has(commandId)) throw new Error(`Command is outside the Work ${role} grant: ${commandId}`);
    const definition = commandRegistry.get(commandId);
    if (!definition || typeof definition.executable !== "string" || !Array.isArray(definition.args)) {
      throw new Error(`Invalid trusted command definition: ${commandId}`);
    }
    consumeOperation({ allowVerificationWhilePaused: role === "verification" });
    const remaining = Math.max(1, grant.deadlineAt - Date.now());
    const compensationReserveMs = Math.min(1_000, Math.floor(remaining / 4));
    const timeoutMs = Math.min(definition.timeoutMs ?? 30_000, Math.max(1, remaining - compensationReserveMs));
    const maxOutputBytes = Math.min(definition.maxOutputBytes ?? 64 * 1024, grant.maxOutputBytes ?? 64 * 1024);

    if (selectedProvider) {
      // The selected provider is the only permitted route for untrusted repository code.
      // Its declared capabilities are a configuration contract, not independent attestation.
      const currentIdentity = assertSandboxProvider(selectedProvider);
      if (currentIdentity.id !== selectedIdentity.id || currentIdentity.version !== selectedIdentity.version || currentIdentity.runtimeDigest !== selectedIdentity.runtimeDigest) {
        throw new Error("Sandbox provider identity changed after gate initialization");
      }
      // Snapshot locally, then hand the provider only an opaque immutable reference.
      // Host paths and command implementation details never cross this boundary.
      const snapshot = await createWorkspaceSnapshot({
        workspaceRoot: rootInput,
        allowedPaths: grant.scopes,
        protectedPaths: protectedPathScopes,
        readOnlyPaths: snapshotReadOnlyPathScopes,
        limits: snapshotLimits,
      });
      const snapshotIntegrity = verifyWorkspaceSnapshot(snapshot, { limits: snapshotLimits, protectedPaths: protectedPathScopes, readOnlyPaths: snapshotReadOnlyPathScopes });
      if (!snapshotIntegrity.valid || snapshotIntegrity.snapshotSha256 !== snapshot.snapshotSha256) {
        throw new Error("Workspace snapshot failed local integrity verification");
      }
      const attemptId = randomUUID();
      const executionAttempt = ++grant.executionAttempts;
      const staged = await workspaceSnapshotStore.put(snapshot, {
        workId: grant.workId,
        attemptId,
        executionAttempt,
        deadlineAt: grant.deadlineAt,
        maxBytes: snapshot.totalBytes,
      });
      if (!staged || typeof staged.snapshotRef !== "string" ||
          !/^[a-zA-Z0-9._:-]{1,256}$/.test(staged.snapshotRef) ||
          staged.snapshotSha256 !== snapshot.snapshotSha256 ||
          staged.readBackVerified !== true) {
        throw new Error("Workspace snapshot store did not return a read-back-verified reference for the exact snapshot");
      }
      const commandDefinitionDigest = digest(Buffer.from(JSON.stringify({
        executable: definition.executable,
        args: [...definition.args],
        timeoutMs,
        maxOutputBytes,
      }), "utf8"));
      requireActive({ allowVerificationWhilePaused: role === "verification" });
      const attemptRecord = {
        workId: grant.workId,
        attemptId,
        executionAttempt,
        role,
        provider: selectedProvider,
        status: "running",
      };
      grant.lastAttempt = attemptRecord;
      let raw;
      try {
        raw = await selectedProvider.execute(Object.freeze({
        protocolVersion: "ngen.execution.v1",
        workId: grant.workId,
        attemptId,
        executionAttempt,
        deadlineAt: grant.deadlineAt,
        commandId,
        commandDefinitionDigest,
        snapshotRef: staged.snapshotRef,
        snapshotSha256: snapshot.snapshotSha256,
        env: Object.freeze({ CI: "1" }),
        timeoutMs,
        maxOutputBytes,
        networkPolicy: "deny",
        credentialsPolicy: "deny",
        }));
      } catch (error) {
        if (attemptRecord.status === "running") attemptRecord.status = "inconclusive";
        throw error;
      }
      if (grant.stopped || attemptRecord.status !== "running") {
        throw new Error("Provider returned after this Work attempt was stopped; result is not eligible for success");
      }
      attemptRecord.status = "completed";
      if (!raw || !Number.isSafeInteger(raw.exitCode) && raw.exitCode !== null ||
          !(raw.signal === null || typeof raw.signal === "string") ||
          typeof raw.timedOut !== "boolean" ||
          !(raw.spawnError === null || typeof raw.spawnError === "string") ||
          typeof raw.stdout !== "string" || typeof raw.stderr !== "string" ||
          Buffer.byteLength(raw.stdout, "utf8") + Buffer.byteLength(raw.stderr, "utf8") > maxOutputBytes ||
          typeof raw.outputTruncated !== "boolean") {
        throw new Error("Sandbox provider returned an invalid execution observation");
      }
      if (selectedIdentity.id === "cloudflare.do-container" || selectedIdentity.id === "cloudflare.verification-container") {
        const receipt = raw.receipt;
        if (!receipt || receipt.protocolVersion !== "ngen.container-receipt.v1" ||
            receipt.workId !== grant.workId || receipt.attemptId !== attemptId ||
            receipt.executionAttempt !== executionAttempt ||
            receipt.snapshotRef !== staged.snapshotRef ||
            receipt.snapshotSha256 !== snapshot.snapshotSha256 ||
            receipt.commandId !== commandId ||
            receipt.commandDefinitionDigest !== commandDefinitionDigest ||
            receipt.imageDigest !== selectedIdentity.runtimeDigest ||
            typeof receipt.imageRef !== "string" || !receipt.imageRef.endsWith("@sha256:" + selectedIdentity.runtimeDigest) ||
            !Number.isSafeInteger(receipt.startedAt) || !Number.isSafeInteger(receipt.finishedAt) || receipt.finishedAt < receipt.startedAt ||
            receipt.networkPolicy !== "deny" || receipt.credentialsPolicy !== "deny" ||
            receipt.containerDestroyed !== true ||
            receipt.exitCode !== raw.exitCode || receipt.timedOut !== raw.timedOut ||
            receipt.stdoutSha256 !== digest(Buffer.from(raw.stdout, "utf8")) ||
            receipt.stderrSha256 !== digest(Buffer.from(raw.stderr, "utf8")) ||
            !/^[a-f0-9]{64}$/.test(receipt.receiptSha256 ?? "")) {
          throw new Error("Cloudflare provider receipt does not reconcile with the authorized Work and observed output");
        }
        const { receiptSha256, ...unsignedReceipt } = receipt;
        if (digest(Buffer.from(canonicalJson(unsignedReceipt), "utf8")) !== receiptSha256) {
          throw new Error("Cloudflare provider receipt digest is invalid");
        }
      }
      return {
        commandId,
        exitCode: raw.exitCode,
        signal: raw.signal,
        timedOut: raw.timedOut,
        spawnError: raw.spawnError,
        stdout: raw.stdout,
        stderr: raw.stderr,
        outputTruncated: raw.outputTruncated,
        executionMode: "sandbox-provider",
        providerIdentity: selectedIdentity,
        workId: grant.workId,
        attemptId,
        executionAttempt,
        workspaceSnapshotRef: staged.snapshotRef,
        workspaceSnapshotSha256: snapshot.snapshotSha256,
        snapshotReadBackVerified: staged.readBackVerified,
        commandDefinitionDigest,
        ...(raw.receipt ? { providerReceipt: raw.receipt } : {}),
      };
    }

    // Local child-process execution is deliberately opt-in for trusted fixtures only.
    // There is no implicit fallback when the sandbox provider is absent.
    if (!trustedHostExecution?.enabled) {
      throw new Error("Execution denied: no sandbox provider is configured; untrusted repository code cannot run on the host");
    }
    return new Promise((resolve) => {
      const child = spawn(definition.executable, definition.args, {
        cwd: rootInput,
        shell: false,
        windowsHide: true,
        env: { PATH: process.env.PATH ?? "", CI: "1", ...(definition.env ?? {}) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = Buffer.alloc(0);
      let stderr = Buffer.alloc(0);
      let outputTruncated = false;
      let timedOut = false;
      let settled = false;
      const append = (current, chunk) => {
        const available = Math.max(0, maxOutputBytes - current.byteLength);
        if (chunk.byteLength > available) outputTruncated = true;
        return Buffer.concat([current, chunk.subarray(0, available)]);
      };
      child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk); });
      child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk); });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);
      child.once("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ commandId, exitCode: null, signal: null, timedOut: false, spawnError: error.message, stdout: stdout.toString("utf8"), stderr: stderr.toString("utf8"), outputTruncated, executionMode: "explicit-trusted-host", trustedHostReason: trustedHostExecution.reason });
      });
      child.once("close", (exitCode, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ commandId, exitCode, signal, timedOut, spawnError: null, stdout: stdout.toString("utf8"), stderr: stderr.toString("utf8"), outputTruncated, executionMode: "explicit-trusted-host", trustedHostReason: trustedHostExecution.reason });
      });
    });
  }

  async function cancelActiveAttempt({ reason = "adversarial_stop", mode = "stop_work" } = {}) {
    const grant = active;
    if (!grant) throw new Error("No active Work grant to stop");
    if (typeof reason !== "string" || !reason.trim() || reason.length > 256) {
      throw new TypeError("Cancellation reason must be a non-empty bounded string");
    }
    if (mode !== "stop_work" && mode !== "pause_for_verification") {
      throw new TypeError("Cancellation mode must be stop_work or pause_for_verification");
    }
    if (mode === "pause_for_verification") {
      if (grant.stopped) throw new Error("A stopped Work cannot be reopened for verification");
      grant.pausedForVerification = true;
      grant.verificationReady = false;
    } else {
      grant.stopped = true;
      grant.stopReason = reason;
    }

    const attempt = grant.lastAttempt;
    if (!attempt || attempt.status === "completed" || attempt.status === "cancelled" ||
        attempt.status === "cancelled_before_start" || attempt.status === "already_cancelled") {
      if (mode === "pause_for_verification") grant.verificationReady = true;
      return Object.freeze({
        status: "no_active_attempt",
        workId: grant.workId,
        containerDestroyed: true,
        workStopped: grant.stopped,
        workPaused: grant.pausedForVerification,
      });
    }
    if (!attempt.provider || typeof attempt.provider.cancel !== "function") {
      attempt.status = "cancellation_unavailable";
      return Object.freeze({
        status: "cancellation_unavailable",
        workId: grant.workId,
        attemptId: attempt.attemptId,
        executionAttempt: attempt.executionAttempt,
        containerDestroyed: false,
        workStopped: grant.stopped,
        workPaused: grant.pausedForVerification,
      });
    }
    try {
      const result = await attempt.provider.cancel({
        workId: attempt.workId,
        attemptId: attempt.attemptId,
        executionAttempt: attempt.executionAttempt,
        reason,
      });
      if (!result || result.containerDestroyed !== true) {
        attempt.status = "inconclusive";
        return Object.freeze({
          status: "cancellation_unconfirmed",
          workId: grant.workId,
          attemptId: attempt.attemptId,
          executionAttempt: attempt.executionAttempt,
          containerDestroyed: false,
          workStopped: grant.stopped,
          workPaused: grant.pausedForVerification,
        });
      }
      attempt.status = result.status;
      grant.lastCancelledAttempt = attempt;
      grant.lastAttempt = null;
      if (mode === "pause_for_verification") grant.verificationReady = true;
      return Object.freeze({
        ...result,
        workStopped: grant.stopped,
        workPaused: grant.pausedForVerification,
      });
    } catch (error) {
      attempt.status = "inconclusive";
      return Object.freeze({
        status: "cancellation_unconfirmed",
        workId: grant.workId,
        attemptId: attempt.attemptId,
        executionAttempt: attempt.executionAttempt,
        containerDestroyed: false,
        workStopped: grant.stopped,
        workPaused: grant.pausedForVerification,
        reason: String(error?.message ?? "provider_cancellation_failed").slice(0, 1_000),
      });
    }
  }

  async function resumeAfterAdversarialAdjudication({ decision } = {}) {
    const grant = active;
    if (!grant) throw new Error("No active Work grant to resume");
    assertAdversarialStopDecision(decision);
    if (decision.action !== "continue_with_new_probe" || !decision.claimId ||
        !decision.adjudicationReceiptDigest) {
      throw new Error("Only an authenticated non-finding adjudication can resume Red execution");
    }
    if (grant.stopped) throw new Error("A stopped Work cannot resume");
    if (!grant.pausedForVerification) return false;
    if (!grant.verificationReady) throw new Error("Red teardown is not confirmed; verification must not be bypassed");
    if (typeof verifyAdversarialDecision !== "function") {
      throw new Error("Red execution cannot resume without a trusted adjudication receipt verifier");
    }
    const verification = await verifyAdversarialDecision(decision);
    if (verification?.status !== "passed" ||
        verification.receiptDigest !== decision.adjudicationReceiptDigest) {
      throw new Error("Independent adjudication receipt was not authenticated for this exact stop decision");
    }
    grant.pausedForVerification = false;
    grant.verificationReady = false;
    return true;
  }

  function endWork() {
    active = null;
  }

  function hasCommand(commandId) {
    return commandRegistry.has(commandId);
  }

  function getCommandMode(commandId) {
    return commandRegistry.get(commandId)?.terminalMode ?? null;
  }

  function getProviderIdentities() {
    return Object.freeze({
      execution: providerIdentity?.id ?? (trustedHostExecution?.enabled ? "trusted-host" : null),
      verification: verificationProviderIdentity?.id ?? (trustedHostExecution?.enabled ? "trusted-host" : null),
    });
  }

  return Object.freeze({ beginWork, read, list, patchCas, runAllowlisted, runVerificationAllowlisted, ensureCapacity, cancelActiveAttempt, resumeAfterAdversarialAdjudication, endWork, hasCommand, getCommandMode, getProviderIdentities });
}
