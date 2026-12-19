import { randomUUID } from "node:crypto";
import path from "node:path";
import { createExecutionGate } from "../kernel/gate.mjs";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createXaiDecisionAdapter, XAI_DECISION_DEFAULT_MODEL } from "../kernel/xai-decision-adapter.mjs";
import { createEventArtifactStore } from "../kernel/store.mjs";
import { createWorldObserver } from "../kernel/world-observer.mjs";
import { createAgentCollective } from "../kernel/agent-collective.mjs";
import { createCloudflareExecutionProvider } from "../cloudflare/execution-provider-client.mjs";
import { createR2ArtifactStore } from "../cloudflare/r2-artifact-store-client.mjs";
import { createR2WorkspaceSnapshotStore } from "../cloudflare/snapshot-store-client.mjs";
import { createCloudflareEventStore } from "../cloudflare/work-journal-client.mjs";

const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const INTERNAL_HOSTS = Object.freeze({
  xai: "xai.internal",
  execution: "execution.internal",
  verification: "verification.internal",
  snapshot: "snapshot.internal",
  journal: "journal.internal",
});

function assertPositiveInteger(value, name, maximum) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    throw new TypeError(`${name} must be a positive safe integer no greater than ${maximum}`);
  }
  return value;
}

function normalizeScopePath(value) {
  if (typeof value !== "string" || !value || path.posix.isAbsolute(value) || value.includes("\0")) {
    throw new TypeError("Work paths must be non-empty relative paths");
  }
  const normalized = path.posix.normalize(value.replaceAll("\\", "/")).replace(/\/+$/, "");
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw new TypeError("Work path escapes its granted workspace");
  }
  return normalized;
}

function withinGrantedScope(requested, granted) {
  return granted.some((scope) => requested === scope || requested.startsWith(scope + "/"));
}

function normalizeWorkInput(input, config) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("A Work request object is required");
  const allowedKeys = ["id", "goal", "allowedPaths", "readOnlyPaths", "observePaths", "budget"];
  if (Object.keys(input).some((key) => !allowedKeys.includes(key))) throw new TypeError("Work request contains unsupported fields");
  if (input.id !== undefined && input.id !== config.workId) throw new Error("Work ID does not match the runtime instance");
  if (typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 2_000) {
    throw new TypeError("Work goal must be non-empty text no longer than 2,000 characters");
  }
  const requestedAllowedPaths = input.allowedPaths ?? config.allowedPaths;
  const requestedReadOnlyPaths = input.readOnlyPaths ?? config.readOnlyPaths;
  const requestedObservePaths = input.observePaths ?? config.observePaths;
  if (!Array.isArray(requestedAllowedPaths) || !Array.isArray(requestedReadOnlyPaths) || !Array.isArray(requestedObservePaths)) {
    throw new TypeError("Work allowedPaths, readOnlyPaths and observePaths must be arrays");
  }
  const allowedPaths = requestedAllowedPaths.map(normalizeScopePath);
  if (!allowedPaths.length || allowedPaths.some((scope) => !withinGrantedScope(scope, config.allowedPaths))) {
    throw new Error("Requested Work paths exceed the trusted runtime grant");
  }
  const readOnlyPaths = requestedReadOnlyPaths.map(normalizeScopePath);
  if (readOnlyPaths.some((scope) => !withinGrantedScope(scope, config.readOnlyPaths))) {
    throw new Error("Requested Work read-only paths exceed the trusted runtime grant");
  }
  if (readOnlyPaths.some((readScope) => allowedPaths.some((writeScope) =>
    readScope === writeScope || readScope.startsWith(writeScope + "/") || writeScope.startsWith(readScope + "/")))) {
    throw new Error("Work read-only paths must not overlap writable paths");
  }
  const observePaths = requestedObservePaths.map(normalizeScopePath);
  const readablePaths = [...allowedPaths, ...readOnlyPaths];
  if (!observePaths.length || observePaths.some((relativePath) => !withinGrantedScope(relativePath, readablePaths))) {
    throw new Error("Observed paths must remain inside the Work's read/write observation grants");
  }
  const requestedBudget = input.budget ?? {};
  if (!requestedBudget || typeof requestedBudget !== "object" || Array.isArray(requestedBudget) ||
      Object.keys(requestedBudget).some((key) => !["maxOperations", "maxDurationMs"].includes(key))) {
    throw new TypeError("Work budget contains unsupported fields");
  }
  if (requestedBudget.maxOperations !== undefined) assertPositiveInteger(requestedBudget.maxOperations, "Work maxOperations", Number.MAX_SAFE_INTEGER);
  if (requestedBudget.maxDurationMs !== undefined) assertPositiveInteger(requestedBudget.maxDurationMs, "Work maxDurationMs", Number.MAX_SAFE_INTEGER);
  const maxOperations = Math.min(config.limits.maxOperations, requestedBudget.maxOperations ?? config.limits.maxOperations);
  const maxDurationMs = Math.min(config.limits.maxDurationMs, requestedBudget.maxDurationMs ?? config.limits.maxDurationMs);
  assertPositiveInteger(maxOperations, "Work maxOperations", config.limits.maxOperations);
  assertPositiveInteger(maxDurationMs, "Work maxDurationMs", config.limits.maxDurationMs);
  return Object.freeze({
    id: config.workId,
    goal: input.goal.trim(),
    allowedPaths,
    readOnlyPaths,
    observePaths,
    executionCommandIds: [...config.executionCommandIds],
    verificationCommandIds: [...config.verificationCommandIds],
    budget: { maxOperations, maxDurationMs },
    ...(config.sourceProvenance ? { sourceProvenance: config.sourceProvenance } : {}),
  });
}

/**
 * Map one known adapter to a Worker-intercepted internal hostname.
 * The caller supplies only the host enum; arbitrary destinations are rejected.
 */
export function createInternalFetch(host, { fetchImpl = globalThis.fetch } = {}) {
  const allowedHosts = Object.values(INTERNAL_HOSTS);
  if (!allowedHosts.includes(host) || typeof fetchImpl !== "function") {
    throw new TypeError("Internal fetch requires one of NGEN's fixed gateway hosts");
  }
  return async (input, init = {}) => {
    const source = input instanceof Request ? new URL(input.url) : new URL(input);
    if (!["http:", "https:"].includes(source.protocol) || source.username || source.password || source.hash) {
      throw new TypeError("Internal adapter URL protocol or authority is invalid");
    }
    const target = new URL(`http://${host}${source.pathname}${source.search}`);
    return fetchImpl(target, init);
  };
}

export function createWorkRuntime({
  endpoint,
  bridgeToken,
  workId,
  workspaceRoot,
  allowedPaths,
  readOnlyPaths = [],
  observePaths,
  protectedPaths = [],
  snapshotReadOnlyPaths = [],
  commands,
  executionCommandIds = [],
  verificationCommandIds,
  sourceProvenance = null,
  limits = {},
  snapshotLimits = {},
  maxArtifactBytes = 1_048_576,
  maxAttempts = 3,
  maxDecisions = 6,
  model,
  observeWorld = null,
  fetchImpl = globalThis.fetch,
  fencingAdapter = null,
  requireFencing = false,
  factories = {},
} = {}) {
  if (typeof workId !== "string" || !ID.test(workId)) throw new TypeError("A stable Work ID is required");
  if (typeof workspaceRoot !== "string" || !workspaceRoot) throw new TypeError("A workspace root is required");
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0 ||
      !Array.isArray(readOnlyPaths) || !Array.isArray(observePaths) || observePaths.length === 0) {
    throw new TypeError("Trusted allowedPaths, readOnlyPaths and observePaths are required");
  }
  if (!commands || typeof commands !== "object" || Array.isArray(commands)) throw new TypeError("Trusted command definitions are required");
  if (observeWorld !== null && typeof observeWorld !== "function") throw new TypeError("observeWorld must be a trusted adapter function");
  if (!limits || typeof limits !== "object" || Array.isArray(limits) ||
      !factories || typeof factories !== "object" || Array.isArray(factories)) {
    throw new TypeError("Runtime limits and factory overrides must be objects");
  }
  if (!Array.isArray(executionCommandIds) || !Array.isArray(verificationCommandIds) || verificationCommandIds.length === 0 ||
      new Set(executionCommandIds).size !== executionCommandIds.length ||
      new Set(verificationCommandIds).size !== verificationCommandIds.length) {
    throw new TypeError("A separate verification command allowlist is required");
  }
  for (const [commandId, definition] of Object.entries(commands)) {
    if (!ID.test(commandId) || !definition || typeof definition !== "object" || Array.isArray(definition) ||
        typeof definition.executable !== "string" || !definition.executable || definition.executable.includes("\0") ||
        !Array.isArray(definition.args) || !definition.args.every((argument) => typeof argument === "string" && !argument.includes("\0"))) {
      throw new TypeError("Trusted command catalog contains an invalid command definition");
    }
    if (definition.timeoutMs !== undefined) assertPositiveInteger(definition.timeoutMs, "command timeoutMs", 600_000);
    if (definition.maxOutputBytes !== undefined) assertPositiveInteger(definition.maxOutputBytes, "command maxOutputBytes", 1_048_576);
  }
  const trustedExecutionCommandIds = Object.freeze([...executionCommandIds]);
  const trustedVerificationCommandIds = Object.freeze([...verificationCommandIds]);
  const trustedCommands = Object.freeze(Object.fromEntries(Object.entries(commands).map(([id, definition]) => [
    id,
    Object.freeze({ ...definition, args: Object.freeze([...(definition.args ?? [])]) }),
  ])));
  if (!trustedVerificationCommandIds.every((id) => typeof id === "string" && Object.hasOwn(trustedCommands, id)) ||
      !trustedExecutionCommandIds.every((id) => typeof id === "string" && Object.hasOwn(trustedCommands, id))) {
    throw new Error("Runtime command grants must reference trusted command definitions");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation for fixed internal gateways is required");
  const fetchAdapters = Object.freeze(Object.fromEntries(
    Object.entries(INTERNAL_HOSTS).map(([key, host]) => [key, createInternalFetch(host, { fetchImpl })]),
  ));
  if (!Array.isArray(protectedPaths) || !Array.isArray(snapshotReadOnlyPaths) ||
      !snapshotLimits || typeof snapshotLimits !== "object" || Array.isArray(snapshotLimits)) {
    throw new TypeError("Protected paths, read-only paths and snapshot limits must be valid trusted configuration");
  }
  const normalizedAllowedPaths = Object.freeze(allowedPaths.map(normalizeScopePath));
  const normalizedReadOnlyPaths = Object.freeze(readOnlyPaths.map(normalizeScopePath));
  const normalizedObservePaths = Object.freeze(observePaths.map(normalizeScopePath));
  const normalizedProtectedPaths = Object.freeze(protectedPaths.map(normalizeScopePath));
  const normalizedSnapshotReadOnlyPaths = Object.freeze(snapshotReadOnlyPaths.map(normalizeScopePath));
  const trustedSnapshotLimits = Object.freeze({ ...snapshotLimits });
  assertPositiveInteger(maxArtifactBytes, "maxArtifactBytes", 4_194_304);
  if (normalizedReadOnlyPaths.some((readScope) => normalizedAllowedPaths.some((writeScope) =>
    readScope === writeScope || readScope.startsWith(writeScope + "/") || writeScope.startsWith(readScope + "/")))) {
    throw new Error("Runtime read-only path grants must not overlap writable grants");
  }
  const readableRootPaths = [...normalizedAllowedPaths, ...normalizedReadOnlyPaths];
  if (normalizedObservePaths.some((item) => !withinGrantedScope(item, readableRootPaths))) {
    throw new Error("Runtime observation paths exceed the trusted read/write path grants");
  }
  const runtimeLimits = {
    maxOperations: assertPositiveInteger(limits.maxOperations ?? 12, "maxOperations", 256),
    maxDurationMs: assertPositiveInteger(limits.maxDurationMs ?? 120_000, "maxDurationMs", 600_000),
  };
  assertPositiveInteger(maxAttempts, "maxAttempts", 20);
  assertPositiveInteger(maxDecisions, "maxDecisions", 40);
  if (typeof bridgeToken !== "string" || bridgeToken.length < 32) {
    throw new TypeError("A high-entropy per-runtime bridge token is required");
  }
  const safeEndpoint = new URL(endpoint);
  if (safeEndpoint.protocol !== "https:" || safeEndpoint.pathname !== "/" || safeEndpoint.username ||
      safeEndpoint.password || safeEndpoint.search || safeEndpoint.hash) {
    throw new TypeError("Runtime endpoint must be an HTTPS origin");
  }

  const createProvider = factories.createCloudflareExecutionProvider ?? createCloudflareExecutionProvider;
  const createSnapshotStore = factories.createR2WorkspaceSnapshotStore ?? createR2WorkspaceSnapshotStore;
  const createEventStore = factories.createCloudflareEventStore ?? createCloudflareEventStore;
  const createDecisionAdapter = factories.createXaiDecisionAdapter ?? createXaiDecisionAdapter;
  const createGate = factories.createExecutionGate ?? createExecutionGate;
  const createLoop = factories.createBootstrapLoop ?? createBootstrapLoop;
  const createArtifactStore = factories.createR2ArtifactStore ?? createR2ArtifactStore;
  const createCombinedStore = factories.createEventArtifactStore ?? createEventArtifactStore;
  const makeUuid = factories.randomUUID ?? randomUUID;

  const workspaceSnapshotStore = createSnapshotStore({
    endpoint: safeEndpoint.origin,
    token: bridgeToken,
    fetchImpl: fetchAdapters.snapshot,
    snapshotLimits: trustedSnapshotLimits,
  });
  const executionProviderPromise = createProvider({
    endpoint: safeEndpoint.origin,
    token: bridgeToken,
    fetchImpl: fetchAdapters.execution,
    role: "execution",
  });
  const verificationProviderPromise = createProvider({
    endpoint: safeEndpoint.origin,
    token: bridgeToken,
    fetchImpl: fetchAdapters.verification,
    role: "verification",
  });
  const eventStore = createEventStore({
    endpoint: safeEndpoint.origin,
    token: bridgeToken,
    workId,
    fetchImpl: fetchAdapters.journal,
  });
  // The bridge token is an internal gateway credential, not an xAI key.
  // The xAI WorkerEntrypoint validates it and injects the real Worker secret.
  const decide = createDecisionAdapter({
    apiKey: bridgeToken,
    model,
    fetchImpl: fetchAdapters.xai,
  });

  const providersPromise = Promise.all([executionProviderPromise, verificationProviderPromise]);
  let gatePromise = null;
  async function getGate() {
    if (!gatePromise) {
      gatePromise = providersPromise.then(([executionProvider, verificationProvider]) => createGate({
        workspaceRoot,
        allowedPaths: normalizedAllowedPaths,
        readOnlyPaths: normalizedReadOnlyPaths,
        protectedPaths: normalizedProtectedPaths,
        commands: trustedCommands,
        limits: runtimeLimits,
        fencingAdapter,
        requireFencing,
        executionProvider,
        verificationProvider,
        workspaceSnapshotStore,
        snapshotLimits: trustedSnapshotLimits,
        snapshotReadOnlyPaths: normalizedSnapshotReadOnlyPaths,
      }));
    }
    return gatePromise;
  }

  let activeStore = null;
  let worldObserver = null;
  let agentCollective = null;
  let activeRun = false;
  let runStarted = false;

  function requireActiveRun() {
    if (!activeRun || !activeStore || !worldObserver || !agentCollective) throw new Error("work_runtime_not_active");
  }

  return Object.freeze({
    async run(input) {
      if (runStarted) throw new Error("work_runtime_already_started");
      const work = normalizeWorkInput(input, {
        workId,
        allowedPaths: normalizedAllowedPaths,
        readOnlyPaths: normalizedReadOnlyPaths,
        observePaths: normalizedObservePaths,
        executionCommandIds: trustedExecutionCommandIds,
        verificationCommandIds: trustedVerificationCommandIds,
        limits: runtimeLimits,
        sourceProvenance,
      });
      runStarted = true;
      try {
      const gate = await getGate();
      const deadlineAt = Date.now() + work.budget.maxDurationMs;
      const artifactStore = createArtifactStore({
        workspaceSnapshotStore,
        workId,
        attemptId: makeUuid(),
        deadlineAt,
        maxArtifactBytes,
        snapshotLimits: trustedSnapshotLimits,
      });
      const store = createCombinedStore({ eventStore, artifactStore });
      activeStore = store;
      worldObserver = createWorldObserver({ workId, appendEvent: store.appendEvent, putArtifact: store.putArtifact });
      agentCollective = createAgentCollective({ workId, appendEvent: store.appendEvent });
      const priorEvents = await store.readEvents(workId);
      worldObserver.restore(priorEvents);
      agentCollective.restore(priorEvents);
      const loop = createLoop({ store, gate, worldObserver, agentCollective, observeWorld, maxAttempts, maxDecisions });
      activeRun = true;
      const result = await loop.run(work, decide);
      const events = await store.readEvents(workId);
      return Object.freeze({
        result,
        events,
        workId,
        providerIdentities: {
          execution: (await executionProviderPromise).identity,
          verification: (await verificationProviderPromise).identity,
        },
      });
      } finally {
        activeRun = false;
      }
    },
    async recordObservation(input) { requireActiveRun(); return worldObserver.record(input); },
    async registerAgent(input) { requireActiveRun(); return agentCollective.registerAgent(input); },
    async createAgentTask(input) { requireActiveRun(); return agentCollective.createTask(input); },
    async leaseAgentTask(input) { requireActiveRun(); return agentCollective.leaseTask(input); },
    async settleAgentTask(input) { requireActiveRun(); return agentCollective.settleTask(input); },
    async sendAgentMessage(input) { requireActiveRun(); return agentCollective.sendMessage(input); },
    getAgentSnapshot() { requireActiveRun(); return agentCollective.snapshot(); },
    getWorldSnapshot() { requireActiveRun(); return worldObserver.contextSnapshot(); },
    getObservedSubject(subject) { requireActiveRun(); return worldObserver.getSubject(subject); },
    readEvents: () => eventStore.readEvents(workId),
    async status() {
      await getGate();
      const [executionProvider, verificationProvider] = await providersPromise;
      return {
        workKernelConnected: true,
        journal: "cloudflare-sqlite-do",
        artifactStore: "r2-readback-contract",
        liveProviderAcceptance: "not-established-by-runtime-status",
        executionProvider: executionProvider.identity,
        verificationProvider: verificationProvider.identity,
        model: model ?? XAI_DECISION_DEFAULT_MODEL,
      };
    },
  });
}
