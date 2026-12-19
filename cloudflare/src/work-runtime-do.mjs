import {
  canonicalJson,
  createInternalCapability,
  isAuthorizedGatewayRequest,
  sha256Hex,
} from "../work-journal-protocol.mjs";
import { INTERNAL_GATEWAY_HOSTS } from "./internal-gateways.mjs";
import { XAI_DECISION_DEFAULT_MODEL } from "../../kernel/xai-decision-adapter.mjs";
import { verifyGitHubSourceInspection } from "./github-source-inspection-verifier.mjs";
import { readGitHubAppConnection } from "./github-connection-vault.mjs";
import { REMOTE_EXECUTION_COMMANDS } from "./remote-command-registry.mjs";
import { REMOTE_VERIFICATION_COMMANDS } from "./verification-command-registry.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const validConnectionNonce = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const WORK_HEARTBEAT_MS = 60 * 1000;
const GITHUB_EXECUTION_COMMAND_IDS = ["ngen.github.node-tests"];
const validApprovalId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const validRepoIdentity = (v) => typeof v === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(v) && v !== "." && v !== "..";
const validGitSha = (v) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
function normalizeRepoScope(v) {
  if (typeof v !== "string" || !v || v.length > 512 || v.startsWith("/") || v.includes("\\") || v.includes("\0") || /^[A-Za-z]:/.test(v)) throw new TypeError("invalid_repository_scope");
  const parts = v.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) throw new TypeError("invalid_repository_scope");
  return parts.join("/");
}
const withinRepoScope = (file, scope) => file === scope || file.startsWith(scope + "/");
const sensitiveRepoPath = (file) => file.toLowerCase().split("/").some((p) => p === ".git" || p === ".ssh" || p === ".aws" || p === ".azure" || p === ".env" || p.startsWith(".env.") || p === "secrets" || p === "credentials" || /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(p) || /\.(pem|key|p12|pfx)$/i.test(p));
const isTestFile = (file) => /(^|\/)(test|tests|spec|specs|__tests__)(\/|$)|\.(test|spec)\.[^.]+$/i.test(file);
const exactKeys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...expected].sort().join(",");

async function readJson(request, maxBytes = 8 * 1024) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError("request_too_large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new RangeError("request_too_large");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function randomHex(byteLength = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function approvalView(state) {
  return {
    workId: state.workId,
    status: state.status,
    approvalRequired: state.status === "AWAITING_APPROVAL",
    approvalId: state.approvalId,
    specHash: state.specHash,
    goal: state.workSpec.goal,
    ...(state.sourceKind === "github" ? { source: { kind: "github", owner: state.sourceProvenance.owner, repo: state.sourceProvenance.repo, branch: state.sourceProvenance.ref, commitSha: state.sourceProvenance.commitSha, treeSha: state.sourceProvenance.treeSha, sourceDigest: state.sourceProvenance.sourceDigest, fileCount: state.sourceManifest.files.length, totalBytes: state.sourceManifest.totalBytes } } : { fixture: { id: state.fixtureId, label: "Synthetic BOLA / IDOR API", target: "in-memory test fixture only" } }),
    scope: {
      writablePaths: state.workSpec.allowedPaths,
      readOnlyPaths: state.workSpec.readOnlyPaths,
      observedPaths: state.workSpec.observePaths,
      executionCommands: state.approvalSpec.executionCommandIds,
      verificationCommands: state.approvalSpec.verificationCommandIds,
      budget: state.workSpec.budget,
      sourceProvenance: state.approvalSpec.sourceProvenance,
      limits: state.approvalSpec.limits,
      internetAccess: false,
      externalTargets: false,
    },
  };
}

function missingRuntimeConfiguration(env, ctx) {
  const missing = [];
  if (typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32) missing.push("NGEN_OPERATOR_TOKEN");
  if (typeof env.XAI_API_KEY !== "string" || env.XAI_API_KEY.length < 16) missing.push("XAI_API_KEY");
  if (!env.NGEN_WORK_JOURNAL) missing.push("NGEN_WORK_JOURNAL");
  if (!env.NGEN_SNAPSHOTS) missing.push("NGEN_SNAPSHOTS");
  if (!env.NGEN_EXECUTION) missing.push("NGEN_EXECUTION");
  if (!env.NGEN_VERIFICATION) missing.push("NGEN_VERIFICATION");
  if (!ctx.container?.images?.workRuntime || !/@sha256:[a-f0-9]{64}$/i.test(String(ctx.container.images.workRuntime))) {
    missing.push("pinned_work_runtime_image");
  }
  for (const method of ["start", "getTcpPort", "setInactivityTimeout", "interceptOutboundHttp"]) {
    if (typeof ctx.container?.[method] !== "function") missing.push(`container_api:${method}`);
  }
  for (const name of ["XaiGateway", "JournalGateway", "SnapshotGateway", "ExecutionGateway", "VerificationGateway"]) {
    if (typeof ctx.exports?.[name] !== "function") missing.push(`entrypoint:${name}`);
  }
  return missing;
}

async function missingGitHubSourceConfiguration(env, ctx) {
  const missing = [];
  try {
    if (!await readGitHubAppConnection(env)) missing.push("github_app_installation");
  } catch {
    missing.push("github_app_installation");
  }
  if (!env.NGEN_WORK_JOURNAL) missing.push("NGEN_WORK_JOURNAL");
  if (!env.NGEN_SNAPSHOTS) missing.push("NGEN_SNAPSHOTS");
  if (!ctx.container?.images?.workRuntime || !/@sha256:[a-f0-9]{64}$/i.test(String(ctx.container.images.workRuntime))) missing.push("pinned_work_runtime_image");
  for (const method of ["start", "getTcpPort", "setInactivityTimeout", "interceptOutboundHttp"]) if (typeof ctx.container?.[method] !== "function") missing.push("container_api:" + method);
  if (typeof ctx.exports?.GitHubReadGateway !== "function") missing.push("entrypoint:GitHubReadGateway");
  return missing;
}
function terminalFromEvents(events) {
  const event = [...events].reverse().find((item) =>
    ["work.completed", "work.inconclusive", "work.waiting_owner", "work.failed", "work.cancelled", "work.stopped"].includes(item.type));
  if (!event) return null;
  if (event.type === "work.completed") {
    const verdict = event.payload?.verdict ?? event.payload?.result?.verdict ?? (event.payload?.status === "verified" ? "PASS" : "UNKNOWN");
    return verdict === "PASS"
      ? { status: "COMPLETED", verdict, event }
      : { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", event };
  }
  if (event.type === "work.waiting_owner") return { status: "WAITING_OWNER", verdict: "INCONCLUSIVE", event };
  if (event.type === "work.cancelled") return { status: "CANCELLED", verdict: "INCONCLUSIVE", event };
  if (event.type === "work.failed") return { status: "FAILED", verdict: "FAIL", event };
  if (event.type === "work.stopped") {
    const status = event.payload?.status === "FAILED" ? "FAILED" : "WAITING_OWNER";
    return { status, verdict: event.payload?.status === "FAILED" ? "FAIL" : "INCONCLUSIVE", event };
  }
  return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", event };
}

export class NgenWorkRuntime {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    // Container inactivity timeouts are instance-local and reset when a DO
    // is evicted/reconstructed. Re-arm both timeout and durable heartbeat.
    if (ctx.container?.running) {
      void ctx.blockConcurrencyWhile(async () => {
        const state = await ctx.storage.get("work-state");
        if (state?.status !== "RUNNING") return;
        await ctx.container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
        await ctx.storage.setAlarm(Date.now() + WORK_HEARTBEAT_MS);
      });
    }
  }

  async alarm() {
    const state = await this.ctx.storage.get("work-state");
    if (!state || state.status !== "RUNNING") return;
    const container = this.ctx.container;
    if (!container?.running) {
      await this.updateState({
        status: "OUTCOME_UNKNOWN",
        verdict: "INCONCLUSIVE",
        errorCode: "container_stopped_without_terminal_receipt",
      });
      return;
    }
    try {
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      const response = await container.getTcpPort(8080).fetch("http://container/status", {
        headers: { authorization: `Bearer ${state.bridgeToken}` },
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) throw new Error("runtime_status_unavailable");
      const runtimeStatus = await response.json();
      if (runtimeStatus.workId !== state.workId) throw new Error("runtime_scope_mismatch");
      const terminalRuntimeStates = new Set(["COMPLETED", "WAITING_OWNER", "INCONCLUSIVE", "FAILED", "CANCELLED"]);
      if (terminalRuntimeStates.has(runtimeStatus.runState)) {
        // Only the canonical journal may settle the Work. A terminal process
        // state without a matching journal receipt is never promoted to PASS.
        await this.status();
        const refreshed = await this.ctx.storage.get("work-state");
        if (refreshed?.status === "RUNNING") {
          await this.updateState({
            status: "OUTCOME_UNKNOWN",
            verdict: "INCONCLUSIVE",
            errorCode: "runtime_terminal_without_journal_receipt",
          });
        }
        return;
      }
    } catch (error) {
      if (!container.running) {
        await this.updateState({
          status: "OUTCOME_UNKNOWN",
          verdict: "INCONCLUSIVE",
          errorCode: "container_stopped_during_heartbeat",
        });
        return;
      }
      await this.updateState({
        lastHeartbeatError: String(error?.message ?? "runtime_heartbeat_failed").slice(0, 80),
      });
    }
    const refreshed = await this.ctx.storage.get("work-state");
    if (refreshed?.status === "RUNNING") {
      await this.ctx.storage.setAlarm(Date.now() + WORK_HEARTBEAT_MS);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (!["/prepare", "/prepare-github", "/prepare-connection", "/consume-connection-state", "/connection-complete", "/approve", "/prepare-execution", "/approve-execution", "/status", "/events", "/stream", "/evidence", "/observe", "/world", "/agents", "/agents/register", "/agents/tasks", "/agents/lease", "/agents/settle", "/agents/message"].includes(url.pathname)) {
      return json({ error: "not_found" }, 404);
    }
    if (url.search) return json({ error: "unexpected_query" }, 400);
    if (typeof this.env.NGEN_OPERATOR_TOKEN !== "string" || this.env.NGEN_OPERATOR_TOKEN.length < 32) {
      return json({ error: "operator_auth_not_configured" }, 503);
    }
    if (!await isAuthorizedGatewayRequest(request, this.env.NGEN_OPERATOR_TOKEN)) {
      return json({ error: "unauthorized" }, 401);
    }
    if (url.pathname !== "/prepare" && url.pathname !== "/prepare-github" && url.pathname !== "/prepare-connection") {
      const state = await this.ctx.storage.get("work-state");
      if (!state) return json({ error: "work_not_found" }, 404);
      if (request.headers.get("x-ngen-work-id") !== state.workId) return json({ error: "work_scope_mismatch" }, 403);
    }

    if (url.pathname === "/prepare" && request.method === "POST") return this.prepare(request);
    if (url.pathname === "/prepare-github" && request.method === "POST") return this.prepareGitHub(request);
    if (url.pathname === "/prepare-connection" && request.method === "POST") return this.prepareConnection(request);
    if (url.pathname === "/consume-connection-state" && request.method === "POST") return this.consumeConnectionState(request);
    if (url.pathname === "/connection-complete" && request.method === "POST") return this.completeConnection(request);
    if (url.pathname === "/approve" && request.method === "POST") return this.approve(request);
    if (url.pathname === "/prepare-execution" && request.method === "POST") return this.prepareExecution(request);
    if (url.pathname === "/approve-execution" && request.method === "POST") return this.approveExecution(request);
    if (url.pathname === "/status" && request.method === "GET") return this.status();
    if (url.pathname === "/events" && request.method === "GET") return this.events();
    if (url.pathname === "/stream" && request.method === "GET") return this.stream();
    if (url.pathname === "/evidence" && request.method === "GET") return this.evidence();
    if ((url.pathname === "/agents" || url.pathname === "/world") && request.method === "GET") return this.proxyRuntime(request);
    if (["/observe", "/agents/register", "/agents/tasks", "/agents/lease", "/agents/settle", "/agents/message"].includes(url.pathname) && request.method === "POST") return this.proxyRuntime(request);
    return json({ error: "method_not_allowed" }, 405);
  }

  async prepareConnection(request) {
    let input;
    try { input = await readJson(request, 8 * 1024); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    if (!exactKeys(input, ["workId", "provider", "goal"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        input.provider !== "github" || input.goal !== "Connect GitHub" ||
        !this.env.NGEN_WORK_JOURNAL || !this.env.NGEN_SNAPSHOTS) {
      return json({ error: "invalid_connection_work_request" }, 400);
    }
    const created = {
      workId: input.workId,
      status: "AWAITING_CONNECTION",
      sourceKind: "connection",
      connectionProvider: "github",
      connection: null,
      workSpec: { workId: input.workId, goal: input.goal, sourceKind: "connection", provider: "github" },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      if (await this.ctx.storage.get("work-state")) return new Error("work_already_prepared");
      await this.ctx.storage.put("work-state", created);
      return created;
    }).catch((error) => error);
    if (result instanceof Error) return json({ error: "work_already_prepared" }, 409);
    try {
      await this.appendJournalEvent({
        eventId: "connection-started-" + crypto.randomUUID(),
        type: "connection.started",
        at: new Date().toISOString(),
        payload: { provider: "github", status: "AWAITING_CONNECTION" },
      });
    } catch {
      await this.ctx.storage.delete("work-state");
      return json({ error: "connection_journal_unavailable" }, 503);
    }
    return json({ workId: input.workId, status: created.status, source: { kind: "connection", provider: "github" } }, 201);
  }

  async consumeConnectionState(request) {
    let input;
    try { input = await readJson(request, 8 * 1024); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    if (!exactKeys(input, ["workId", "nonce", "stage"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        !validConnectionNonce(input.nonce) || !["manifest", "install"].includes(input.stage)) {
      return json({ error: "invalid_connection_state" }, 400);
    }
    const state = await this.ctx.storage.get("work-state");
    if (!state || state.workId !== input.workId || state.sourceKind !== "connection" ||
        state.connectionProvider !== "github") return json({ error: "connection_work_not_found" }, 404);
    const key = "connection-state-used:" + input.stage + ":" + input.nonce;
    const consumed = await this.ctx.blockConcurrencyWhile(async () => {
      if (await this.ctx.storage.get(key)) return false;
      await this.ctx.storage.put(key, { consumedAt: new Date().toISOString() });
      return true;
    });
    return consumed ? json({ ok: true }) : json({ error: "connection_state_already_used" }, 409);
  }

  async completeConnection(request) {
    let input;
    try { input = await readJson(request, 8 * 1024); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    if (!exactKeys(input, ["workId", "provider", "accountLogin", "appSlug", "installationId", "repositorySelection"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        input.provider !== "github" ||
        typeof input.accountLogin !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(input.accountLogin) ||
        typeof input.appSlug !== "string" || !/^[a-z0-9-]{1,100}$/.test(input.appSlug) ||
        typeof input.installationId !== "string" || !/^[0-9]{1,20}$/.test(input.installationId) ||
        !["selected", "all"].includes(input.repositorySelection)) {
      return json({ error: "invalid_connection_completion" }, 400);
    }
    const state = await this.ctx.storage.get("work-state");
    if (!state || state.workId !== input.workId || state.sourceKind !== "connection" ||
        state.connectionProvider !== "github") return json({ error: "connection_work_not_found" }, 404);
    if (state.status === "COMPLETED" && state.connection?.provider === "github") {
      return json({ workId: input.workId, status: "COMPLETED", connection: state.connection });
    }
    if (state.status !== "AWAITING_CONNECTION") return json({ error: "connection_work_not_waiting" }, 409);
    const connection = {
      provider: "github",
      accountLogin: input.accountLogin,
      appSlug: input.appSlug,
      installationId: input.installationId,
      repositorySelection: input.repositorySelection,
      connectedAt: new Date().toISOString(),
    };
    try {
      await this.appendJournalEvent({
        eventId: "connection-completed-" + crypto.randomUUID(),
        type: "connection.completed",
        at: new Date().toISOString(),
        payload: {
          provider: "github",
          accountLogin: input.accountLogin,
          appSlug: input.appSlug,
          repositorySelection: input.repositorySelection,
        },
      });
    } catch {
      return json({ error: "connection_journal_unavailable" }, 503);
    }
    await this.updateState({
      connection,
      connectionCompletedAt: connection.connectedAt,
      updatedAt: new Date().toISOString(),
    });
    if (state.pendingGitHubRequest) {
      const resumed = await this.prepareGitHub(new Request("https://work.internal/prepare-github", {
        method: "POST",
        headers: {
          "x-ngen-work-id": input.workId,
          "content-type": "application/json",
        },
        body: JSON.stringify(state.pendingGitHubRequest),
      }));
      if (!resumed.ok) {
        return json({
          error: "github_pending_resume_failed",
          connectionStored: true,
          status: "AWAITING_CONNECTION",
          upstreamStatus: resumed.status,
        }, 502);
      }
      const approval = await resumed.json();
      return json({ ...approval, connection, resumed: true }, resumed.status);
    }
    await this.updateState({ status: "COMPLETED", connection, updatedAt: new Date().toISOString() });
    return json({ workId: input.workId, status: "COMPLETED", connection });
  }

  async prepare(request) {
    let input;
    try { input = await readJson(request); }
    catch (error) {
      return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400);
    }
    if (!exactKeys(input, ["workId", "goal", "fixtureId"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 2_000 ||
        input.fixtureId !== "bola-api") {
      return json({ error: "invalid_work_request" }, 400);
    }
    const missing = missingRuntimeConfiguration(this.env, this.ctx);
    if (missing.length) return json({ error: "runtime_not_configured", missing }, 503);

    const workSpec = {
      workId: input.workId,
      goal: input.goal.trim(),
      allowedPaths: ["fixtures/security/bola-api/src"],
      readOnlyPaths: [
        "fixtures/security/bola-api/README.md",
        "fixtures/security/bola-api/probe.mjs",
        "test/security/bola-api.test.mjs",
      ],
      observePaths: [
        "fixtures/security/bola-api/README.md",
        "fixtures/security/bola-api/src/api.mjs",
        "fixtures/security/bola-api/probe.mjs",
        "test/security/bola-api.test.mjs",
      ],
      budget: { maxOperations: 16, maxDurationMs: 120_000 },
    };
    const approvalSpec = {
      fixtureId: input.fixtureId,
      workSpec,
      executionCommandIds: ["ngen.bola-readonly-probe"],
      verificationCommandIds: ["ngen.verify-node-tests"],
      sourceProvenance: {
        kind: "synthetic-security-fixture",
        fixtureId: "bola-api",
        target: "in-memory-bola-api",
      },
      limits: { maxOperations: 16, maxDurationMs: 120_000, maxAttempts: 3, maxDecisions: 6 },
    };
    const specHash = await sha256Hex(canonicalJson(approvalSpec));
    const state = await this.ctx.blockConcurrencyWhile(async () => {
      const existing = await this.ctx.storage.get("work-state");
      if (existing) {
        if (existing.workId === input.workId && existing.specHash === specHash) return existing;
        throw new Error("work_already_prepared");
      }
      const created = {
        workId: input.workId,
        fixtureId: input.fixtureId,
        workSpec,
        approvalSpec,
        specHash,
        approvalId: crypto.randomUUID(),
        bridgeToken: randomHex(32),
        status: "AWAITING_APPROVAL",
        createdAt: new Date().toISOString(),
      };
      await this.ctx.storage.put("work-state", created);
      return created;
    }).catch((error) => error);
    if (state instanceof Error) return json({ error: "work_already_prepared" }, 409);
    return json(approvalView(state), 201);
  }

  async prepareGitHub(request) {
    let input;
    try { input = await readJson(request, 16 * 1024); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    const keys = ["workId","goal","owner","repo","branch","commitSha","allowedPaths","readOnlyPaths","observePaths","budget"];
    const keysWithoutCommit = keys.filter((key) => key !== "commitSha");
    if (!(exactKeys(input, keys) || exactKeys(input, keysWithoutCommit)) || !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId || typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 2000 || !validRepoIdentity(input.owner) || !validRepoIdentity(input.repo) || typeof input.branch !== "string" || !input.branch.trim() || input.branch.length > 256 || /[\r\n\0]/.test(input.branch) || (input.commitSha !== undefined && !validGitSha(input.commitSha)) || !Array.isArray(input.allowedPaths) || input.allowedPaths.length < 1 || input.allowedPaths.length > 64 || !Array.isArray(input.readOnlyPaths) || input.readOnlyPaths.length > 64 || !Array.isArray(input.observePaths) || input.observePaths.length < 1 || input.observePaths.length > 64 || !input.budget || typeof input.budget !== "object" || Array.isArray(input.budget) || !exactKeys(input.budget, ["maxOperations","maxDurationMs"]) || !Number.isSafeInteger(input.budget.maxOperations) || input.budget.maxOperations < 1 || input.budget.maxOperations > 32 || !Number.isSafeInteger(input.budget.maxDurationMs) || input.budget.maxDurationMs < 1000 || input.budget.maxDurationMs > 120000) return json({ error: "invalid_github_work_request" }, 400);
    let allowedPaths, readOnlyPaths, observePaths;
    try {
      allowedPaths = [...new Set(input.allowedPaths.map(normalizeRepoScope))].sort();
      readOnlyPaths = [...new Set(input.readOnlyPaths.map(normalizeRepoScope))].sort();
      observePaths = [...new Set(input.observePaths.map(normalizeRepoScope))].sort();
      if (readOnlyPaths.some((r) => allowedPaths.some((a) => r === a || r.startsWith(a + "/") || a.startsWith(r + "/")))) throw new Error("repository_scope_overlap");
      const readable = [...allowedPaths, ...readOnlyPaths];
      if (observePaths.some((o) => !readable.some((s) => withinRepoScope(o, s)))) throw new Error("observed_scope_not_granted");
    } catch (error) { return json({ error: error.message || "invalid_repository_scope" }, 400); }

    let githubConnection;
    try { githubConnection = await readGitHubAppConnection(this.env); } catch {
      return json({ error: "github_app_connection_unavailable" }, 503);
    }
    if (!githubConnection) {
      if (!this.env.NGEN_SNAPSHOTS || !this.env.NGEN_WORK_JOURNAL ||
          typeof this.env.NGEN_OPERATOR_TOKEN !== "string" || this.env.NGEN_OPERATOR_TOKEN.length < 32) {
        return json({ error: "connection_checkpoint_not_configured" }, 503);
      }
      const pendingGitHubRequest = {
        workId: input.workId,
        goal: input.goal.trim(),
        owner: input.owner,
        repo: input.repo,
        branch: input.branch,
        ...(input.commitSha ? { commitSha: input.commitSha } : {}),
        allowedPaths,
        readOnlyPaths,
        observePaths,
        budget: input.budget,
      };
      const pendingGitHubRequestHash = await sha256Hex(canonicalJson(pendingGitHubRequest));
      const created = {
        workId: input.workId,
        sourceKind: "connection",
        connectionProvider: "github",
        pendingGitHubRequest,
        pendingGitHubRequestHash,
        workSpec: {
          workId: input.workId,
          goal: input.goal.trim(),
          allowedPaths,
          readOnlyPaths,
          observePaths,
          budget: input.budget,
          sourceProvenance: {
            kind: "github-pending",
            owner: input.owner,
            repo: input.repo,
            ref: input.branch,
            requestedCommitSha: input.commitSha ?? null,
          },
        },
        status: "AWAITING_CONNECTION",
        connection: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const pending = await this.ctx.blockConcurrencyWhile(async () => {
        const existing = await this.ctx.storage.get("work-state");
        if (existing) {
          if (existing.workId === input.workId && existing.sourceKind === "connection" &&
              existing.status === "AWAITING_CONNECTION" && existing.pendingGitHubRequestHash === pendingGitHubRequestHash) {
            return { state: existing, created: false };
          }
          throw new Error("work_already_prepared");
        }
        await this.ctx.storage.put("work-state", created);
        return { state: created, created: true };
      }).catch((error) => error);
      if (pending instanceof Error) return json({ error: "work_already_prepared" }, 409);
      if (pending.created) {
        try {
          await this.appendJournalEvent({
            eventId: "connection-required-" + crypto.randomUUID(),
            type: "connection.required",
            at: new Date().toISOString(),
            payload: {
              provider: "github",
              owner: input.owner,
              repo: input.repo,
              branch: input.branch,
              goal: input.goal.trim(),
              reason: "github_app_installation_missing",
            },
          });
        } catch {
          await this.ctx.storage.delete("work-state");
          return json({ error: "connection_journal_unavailable" }, 503);
        }
      }
      return json({
        workId: input.workId,
        status: "AWAITING_CONNECTION",
        connectionRequired: true,
        provider: "github",
        goal: input.goal.trim(),
        source: { owner: input.owner, repo: input.repo, branch: input.branch },
      }, 202);
    }
    const pendingRequestForHash = {
      workId: input.workId,
      goal: input.goal.trim(),
      owner: input.owner,
      repo: input.repo,
      branch: input.branch,
      ...(input.commitSha ? { commitSha: input.commitSha } : {}),
      allowedPaths,
      readOnlyPaths,
      observePaths,
      budget: input.budget,
    };
    const pendingGitHubRequestHash = await sha256Hex(canonicalJson(pendingRequestForHash));
    const bridgeToken = randomHex(32);
    const gateway = this.ctx.exports?.GitHubReadGateway?.({ props: { owner: input.owner, repo: input.repo, workId: input.workId, bridgeToken } });
    if (!gateway || typeof gateway.fetch !== "function") return json({ error: "github_gateway_unavailable" }, 503);
    const headers = { authorization: "Bearer " + bridgeToken, "x-ngen-work-id": input.workId, accept: "application/vnd.github+json" };
    const prefix = "/repos/" + encodeURIComponent(input.owner) + "/" + encodeURIComponent(input.repo);
    let commit, tree;
    try {
      const cr = await gateway.fetch(new Request("https://github.internal" + prefix + "/commits/" + encodeURIComponent(input.branch), { headers }));
      if (!cr.ok) return json({ error: "github_commit_lookup_failed", upstreamStatus: cr.status }, 502);
      commit = await cr.json();
      if (!validGitSha(commit.sha) || (input.commitSha && commit.sha !== input.commitSha) || !validGitSha(commit.commit?.tree?.sha)) return json({ error: "github_ref_commit_mismatch" }, 409);
      const tr = await gateway.fetch(new Request("https://github.internal" + prefix + "/git/trees/" + commit.commit.tree.sha + "?recursive=1", { headers }));
      if (!tr.ok) return json({ error: "github_tree_lookup_failed", upstreamStatus: tr.status }, 502);
      tree = await tr.json();
    } catch { return json({ error: "github_source_lookup_failed" }, 502); }
    if (tree.truncated === true || !Array.isArray(tree.tree) || tree.tree.length > 20000) return json({ error: "github_tree_truncated_or_oversized" }, 422);
    const scopes = [...allowedPaths, ...readOnlyPaths];
    const files = []; let totalBytes = 0;
    for (const entry of tree.tree) {
      if (entry.type !== "blob" && entry.mode !== "160000") continue;
      if (typeof entry.path !== "string" || entry.path.startsWith("/") || entry.path.includes("\\") || entry.path.split("/").some((p) => !p || p === "." || p === "..")) return json({ error: "github_tree_contains_invalid_path" }, 422);
      if (!scopes.some((scope) => withinRepoScope(entry.path, scope))) continue;
      if (entry.type !== "blob" || !["100644","100755"].includes(entry.mode) || sensitiveRepoPath(entry.path) || !validGitSha(entry.sha) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 1048576) return json({ error: "github_tree_contains_unsupported_or_sensitive_file", path: entry.path }, 422);
      totalBytes += entry.size;
      if (files.length >= 3000 || totalBytes > 16777216) return json({ error: "github_source_exceeds_workspace_limits" }, 413);
      files.push({ path: entry.path, gitBlobSha: entry.sha, byteLength: entry.size, mode: entry.mode });
    }
    files.sort((a,b) => a.path.localeCompare(b.path));
    if (!files.length) return json({ error: "github_source_scope_empty" }, 422);
    const sourceManifest = { schemaVersion: "ngen.github-source-manifest.v1", owner: input.owner, repo: input.repo, ref: input.branch, commitSha: commit.sha, treeSha: commit.commit.tree.sha, files, totalBytes };
    const sourceDigest = await sha256Hex(canonicalJson(sourceManifest));
    const sourceProvenance = { kind: "github", owner: input.owner, repo: input.repo, ref: input.branch, commitSha: commit.sha, treeSha: commit.commit.tree.sha, sourceDigest };
    const workSpec = { workId: input.workId, goal: input.goal.trim(), allowedPaths, readOnlyPaths, observePaths, budget: input.budget, sourceProvenance };
    const approvalSpec = { sourceKind: "github", workSpec, sourceManifest, sourceProvenance, executionCommandIds: [], verificationCommandIds: [], limits: { ...input.budget, maxAttempts: 1, maxDecisions: 1 } };
    const specHash = await sha256Hex(canonicalJson(approvalSpec));
    const state = await this.ctx.blockConcurrencyWhile(async () => {
      const existing = await this.ctx.storage.get("work-state");
      if (existing) {
        if (existing.workId === input.workId && existing.specHash === specHash) return existing;
        if (existing.workId === input.workId && existing.sourceKind === "connection" &&
            existing.status === "AWAITING_CONNECTION" && existing.pendingGitHubRequestHash === pendingGitHubRequestHash) {
          const resumed = {
            workId: input.workId,
            sourceKind: "github",
            fixtureId: null,
            workSpec,
            approvalSpec,
            sourceManifest,
            sourceProvenance,
            specHash,
            approvalId: crypto.randomUUID(),
            bridgeToken,
            status: "AWAITING_APPROVAL",
            connection: existing.connection ?? null,
            connectionCompletedAt: existing.connectionCompletedAt ?? null,
            createdAt: existing.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await this.ctx.storage.put("work-state", resumed);
          return resumed;
        }
        throw new Error("work_already_prepared");
      }
      const created = {
        workId: input.workId, sourceKind: "github", fixtureId: null,
        workSpec, approvalSpec, sourceManifest, sourceProvenance, specHash,
        approvalId: crypto.randomUUID(), bridgeToken, status: "AWAITING_APPROVAL",
        createdAt: new Date().toISOString(),
      };
      await this.ctx.storage.put("work-state", created);
      return created;
    }).catch((error) => error);
    if (state instanceof Error) return json({ error: "work_already_prepared" }, 409);
    return json(approvalView(state), 201);
  }
  async appendJournalEvent({ eventId, type, at, payload }) {
    const state = await this.ctx.storage.get("work-state");
    if (!state?.workId || typeof this.env.NGEN_OPERATOR_TOKEN !== "string" ||
        this.env.NGEN_OPERATOR_TOKEN.length < 32 || !this.env.NGEN_WORK_JOURNAL) {
      throw new Error("work_journal_not_configured");
    }
    const id = this.env.NGEN_WORK_JOURNAL.idFromName(state.workId);
    const capability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
      audience: "work-journal", workId: state.workId, scope: "journal:append",
    });
    const response = await this.env.NGEN_WORK_JOURNAL.get(id).fetch(new Request("https://ngen.internal/events", {
      method: "POST",
      headers: {
        authorization: "Bearer " + capability,
        "x-ngen-work-id": state.workId,
        "content-type": "application/json",
      },
      body: JSON.stringify({ eventId, workId: state.workId, type, ...(at ? { at } : {}), payload }),
    }));
    if (!response.ok) throw new Error("work_journal_append_failed");
    const result = await response.json();
    if (!result.event || result.event.workId !== state.workId || result.event.type !== type ||
        result.event.eventId !== eventId || !/^[a-f0-9]{64}$/.test(result.event.hash ?? "")) {
      throw new Error("work_journal_receipt_invalid");
    }
    return result.event;
  }

  async prepareExecution(request) {
    let input;
    try { input = await readJson(request, 16 * 1024); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    const keys = ["allowedPaths", "readOnlyPaths", "observePaths", "budget", "executionCommandIds", "verificationCommandIds"];
    if (!exactKeys(input, keys) || !Array.isArray(input.allowedPaths) || input.allowedPaths.length < 1 || input.allowedPaths.length > 64 ||
        !Array.isArray(input.readOnlyPaths) || input.readOnlyPaths.length > 64 ||
        !Array.isArray(input.observePaths) || input.observePaths.length < 1 || input.observePaths.length > 64 ||
        !exactKeys(input.budget, ["maxOperations", "maxDurationMs"]) ||
        !Number.isSafeInteger(input.budget.maxOperations) || input.budget.maxOperations < 1 || input.budget.maxOperations > 16 ||
        !Number.isSafeInteger(input.budget.maxDurationMs) || input.budget.maxDurationMs < 1_000 || input.budget.maxDurationMs > 120_000 ||
        JSON.stringify(input.executionCommandIds) !== JSON.stringify(GITHUB_EXECUTION_COMMAND_IDS) ||
        JSON.stringify(input.verificationCommandIds) !== JSON.stringify(GITHUB_EXECUTION_COMMAND_IDS)) {
      return json({ error: "invalid_github_execution_spec" }, 400);
    }
    const transition = await this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.ctx.storage.get("work-state");
      if (!state || state.sourceKind !== "github") return { error: "github_work_not_found", status: 404 };
      if (request.headers.get("x-ngen-work-id") !== state.workId) return { error: "work_id_mismatch", status: 403 };
      if (!["SOURCE_INSPECTED", "AWAITING_EXECUTION_APPROVAL"].includes(state.status) ||
          state.inspection?.verificationStatus !== "PASS" || state.inspection?.evidenceReadBackVerified !== true) {
        return { error: "source_inspection_required", status: 409, currentStatus: state.status };
      }
      let allowedPaths, readOnlyPaths, observePaths;
      try {
        allowedPaths = [...new Set(input.allowedPaths.map(normalizeRepoScope))].sort();
        readOnlyPaths = [...new Set(input.readOnlyPaths.map(normalizeRepoScope))].sort();
        observePaths = [...new Set(input.observePaths.map(normalizeRepoScope))].sort();
        if (allowedPaths.some((scope) => !state.workSpec.allowedPaths.some((grant) => withinRepoScope(scope, grant)))) throw new Error("execution_write_scope_exceeded");
        if (readOnlyPaths.some((scope) => !state.workSpec.readOnlyPaths.some((grant) => withinRepoScope(scope, grant)))) throw new Error("execution_read_scope_exceeded");
        if (readOnlyPaths.some((read) => allowedPaths.some((write) => read === write || read.startsWith(write + "/") || write.startsWith(read + "/")))) throw new Error("execution_scope_overlap");
        const granted = [...allowedPaths, ...readOnlyPaths];
        if (granted.some((scope) => !state.sourceManifest.files.some((entry) => withinRepoScope(entry.path, scope)))) {
          throw new Error("execution_scope_contains_no_pinned_files");
        }
        if (observePaths.some((filePath) => !state.sourceManifest.files.some((entry) => entry.path === filePath) ||
            !granted.some((scope) => withinRepoScope(filePath, scope)))) throw new Error("execution_observation_scope_exceeded");
        const testFiles = state.sourceManifest.files.filter((entry) => isTestFile(entry.path));
        if (!testFiles.length) throw new Error("github_node_tests_require_pinned_test_files");
        if (testFiles.some((entry) => !readOnlyPaths.some((scope) => withinRepoScope(entry.path, scope)))) {
          throw new Error("github_test_files_must_be_read_only");
        }
        if (state.sourceManifest.files.some((entry) => entry.path === "package.json") &&
            !readOnlyPaths.some((scope) => withinRepoScope("package.json", scope))) {
          throw new Error("github_package_manifest_must_be_read_only");
        }
      } catch (error) { return { error: error.message || "invalid_execution_scope", status: 400 }; }
      const executionCommandId = GITHUB_EXECUTION_COMMAND_IDS[0];
      const executionDefinition = REMOTE_EXECUTION_COMMANDS[executionCommandId];
      const verificationDefinition = REMOTE_VERIFICATION_COMMANDS[executionCommandId];
      if (!executionDefinition || !verificationDefinition) return { error: "github_command_contract_unavailable", status: 503 };
      const commandContracts = {
        execution: {
          id: executionCommandId,
          definition: executionDefinition,
          digest: await sha256Hex(canonicalJson(executionDefinition)),
        },
        verification: {
          id: executionCommandId,
          definition: verificationDefinition,
          digest: await sha256Hex(canonicalJson(verificationDefinition)),
        },
      };
      const executionSpec = {
        workId: state.workId,
        goal: state.workSpec.goal,
        allowedPaths,
        readOnlyPaths,
        observePaths,
        budget: { maxOperations: input.budget.maxOperations, maxDurationMs: input.budget.maxDurationMs },
        executionCommandIds: [...input.executionCommandIds],
        verificationCommandIds: [...input.verificationCommandIds],
        commandContracts,
        sourceProvenance: state.sourceProvenance,
        policy: {
          testPolicy: "node-test-runner-no-dependency-install",
          dependencyInstallAllowed: false,
          packageManagerCommandsAllowed: false,
          executionMode: "separate-ephemeral-containers",
          networkAccess: false,
          credentialsAccess: false,
          githubWrites: false,
          productionMutations: false,
          verificationProviderDistinct: true,
        },
      };
      const specHash = await sha256Hex(canonicalJson(executionSpec));
      if (state.status === "AWAITING_EXECUTION_APPROVAL") {
        if (state.executionSpecHash === specHash && state.executionApprovalId) return { state, duplicate: true };
        return { error: "execution_approval_already_pending", status: 409 };
      }
      state.executionSpec = executionSpec;
      state.executionSpecHash = specHash;
      state.executionApprovalId = crypto.randomUUID();
      state.executionApprovalCreatedAt = new Date().toISOString();
      state.status = "AWAITING_EXECUTION_APPROVAL";
      await this.ctx.storage.put("work-state", state);
      return { state, duplicate: false };
    });
    if (transition.error) return json({ error: transition.error, currentStatus: transition.currentStatus }, transition.status);
    const state = transition.state;
    return json({
      workId: state.workId,
      status: state.status,
      approvalRequired: true,
      approvalId: state.executionApprovalId,
      specHash: state.executionSpecHash,
      source: {
        owner: state.sourceProvenance.owner, repo: state.sourceProvenance.repo,
        commitSha: state.sourceProvenance.commitSha, sourceDigest: state.sourceProvenance.sourceDigest,
      },
      scope: {
        allowedPaths: state.executionSpec.allowedPaths,
        readOnlyPaths: state.executionSpec.readOnlyPaths,
        observePaths: state.executionSpec.observePaths,
        executionCommands: state.executionSpec.executionCommandIds,
        verificationCommands: state.executionSpec.verificationCommandIds,
        commandContracts: state.executionSpec.commandContracts,
        budget: state.executionSpec.budget,
        networkAccess: false,
        credentialsAccess: false,
        githubWrites: false,
        productionMutations: false,
        testPolicy: state.executionSpec.policy.testPolicy,
        dependencyInstallAllowed: state.executionSpec.policy.dependencyInstallAllowed,
        packageManagerCommandsAllowed: state.executionSpec.policy.packageManagerCommandsAllowed,
        verificationProviderDistinct: state.executionSpec.policy.verificationProviderDistinct,
      },
      duplicate: transition.duplicate === true,
    }, transition.duplicate ? 200 : 201);
  }

  async approve(request) {
    let input;
    try { input = await readJson(request); }
    catch (error) {
      return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400);
    }
    if (!exactKeys(input, ["workId", "approvalId", "specHash"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        !validApprovalId(input.approvalId) || typeof input.specHash !== "string" || !/^[a-f0-9]{64}$/.test(input.specHash)) {
      return json({ error: "invalid_approval_request" }, 400);
    }

    const transition = await this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.ctx.storage.get("work-state");
      if (!state || state.workId !== input.workId || state.approvalId !== input.approvalId || state.specHash !== input.specHash) {
        return { error: "approval_not_found", status: 404 };
      }
      if (state.status !== "AWAITING_APPROVAL") return { state, duplicate: true };
      const missing = state.sourceKind === "github" ? await missingGitHubSourceConfiguration(this.env, this.ctx) : missingRuntimeConfiguration(this.env, this.ctx);
      if (missing.length) return { error: "runtime_not_configured", status: 503, missing };
      state.status = "APPROVED_STARTING";
      state.approvedAt = new Date().toISOString();
      await this.ctx.storage.put("work-state", state);
      return { state, duplicate: false };
    });
    if (transition.error) return json({ error: transition.error, missing: transition.missing }, transition.status);
    if (transition.duplicate) return json({ ...approvalView(transition.state), duplicate: true }, 202);

    this.ctx.waitUntil(this.startAndLaunch(transition.state));
    return json({ workId: input.workId, status: "APPROVED_STARTING", accepted: true }, 202);
  }

  async approveExecution(request) {
    let input;
    try { input = await readJson(request); }
    catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
    if (!exactKeys(input, ["workId", "approvalId", "specHash"]) ||
        !validWorkId(input.workId) || request.headers.get("x-ngen-work-id") !== input.workId ||
        !validApprovalId(input.approvalId) || typeof input.specHash !== "string" || !/^[a-f0-9]{64}$/.test(input.specHash)) {
      return json({ error: "invalid_execution_approval_request" }, 400);
    }
    const transition = await this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.ctx.storage.get("work-state");
      if (!state || state.sourceKind !== "github" || state.workId !== input.workId ||
          state.executionApprovalId !== input.approvalId || state.executionSpecHash !== input.specHash) {
        return { error: "execution_approval_not_found", status: 404 };
      }
      if (!["AWAITING_EXECUTION_APPROVAL", "EXECUTION_APPROVAL_RECORDING"].includes(state.status)) return { state, duplicate: true };
      const missing = missingRuntimeConfiguration(this.env, this.ctx);
      if (missing.length) return { error: "runtime_not_configured", status: 503, missing };
      state.status = "EXECUTION_APPROVAL_RECORDING";
      await this.ctx.storage.put("work-state", state);
      return { state, duplicate: false };
    });
    if (transition.error) return json({ error: transition.error, missing: transition.missing }, transition.status);
    if (transition.duplicate) return json({ workId: input.workId, status: transition.state.status, duplicate: true }, 202);
    let approvalEvent;
    try {
      approvalEvent = await this.appendJournalEvent({
        eventId: "execution-approved-" + transition.state.executionSpecHash,
        type: "work.execution_approved",
        at: transition.state.executionApprovalCreatedAt,
        payload: {
          approvalId: transition.state.executionApprovalId,
          executionSpecHash: transition.state.executionSpecHash,
          source: transition.state.sourceProvenance,
          allowedPaths: transition.state.executionSpec.allowedPaths,
          readOnlyPaths: transition.state.executionSpec.readOnlyPaths,
          observePaths: transition.state.executionSpec.observePaths,
          executionCommandIds: transition.state.executionSpec.executionCommandIds,
          verificationCommandIds: transition.state.executionSpec.verificationCommandIds,
          commandContracts: transition.state.executionSpec.commandContracts,
          budget: transition.state.executionSpec.budget,
          policy: transition.state.executionSpec.policy,
        },
      });
    } catch (error) {
      await this.updateState({ status: "AWAITING_EXECUTION_APPROVAL", errorCode: "execution_approval_journal_failed" });
      return json({ error: "execution_approval_journal_failed" }, 503);
    }
    await this.updateState({
      status: "EXECUTION_APPROVED_STARTING",
      executionApprovedAt: new Date().toISOString(),
      executionApprovalJournalSequence: approvalEvent.sequence,
      executionApprovalJournalHash: approvalEvent.hash,
      errorCode: null,
    });
    const approvedState = await this.ctx.storage.get("work-state");
    this.ctx.waitUntil(this.startExecution(approvedState));
    return json({ workId: input.workId, status: "EXECUTION_APPROVED_STARTING", accepted: true, journalHash: approvalEvent.hash }, 202);
  }

  async updateState(patch) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.ctx.storage.get("work-state");
      if (!state) return null;
      Object.assign(state, patch, { updatedAt: new Date().toISOString() });
      await this.ctx.storage.put("work-state", state);
      return state;
    });
  }

  async startAndLaunch(state) {
    let sourceMaterialized = false;
    try {
      const container = this.ctx.container;
      const image = container?.images?.workRuntime;
      if (!image || !/@sha256:[a-f0-9]{64}$/i.test(String(image))) throw new Error("work_runtime_image_not_pinned");
      const props = { workId: state.workId, bridgeToken: state.bridgeToken, model: XAI_DECISION_DEFAULT_MODEL, ...(state.sourceKind === "github" ? { owner: state.sourceProvenance.owner, repo: state.sourceProvenance.repo } : {}) };
      const bindings = state.sourceKind === "github"
        ? [[INTERNAL_GATEWAY_HOSTS.github, this.ctx.exports.GitHubReadGateway({ props })]]
        : [
            [INTERNAL_GATEWAY_HOSTS.xai, this.ctx.exports.XaiGateway({ props })],
            [INTERNAL_GATEWAY_HOSTS.execution, this.ctx.exports.ExecutionGateway({ props })],
            [INTERNAL_GATEWAY_HOSTS.verification, this.ctx.exports.VerificationGateway({ props })],
            [INTERNAL_GATEWAY_HOSTS.snapshot, this.ctx.exports.SnapshotGateway({ props })],
            [INTERNAL_GATEWAY_HOSTS.journal, this.ctx.exports.JournalGateway({ props })],
          ];
      for (const [hostname, binding] of bindings) await container.interceptOutboundHttp(hostname, binding);

      if (!container.running) {
        await container.start({
          image,
          instance: "basic",
          enableInternet: false,
          env: {
            NGEN_WORK_ID: state.workId,
            NGEN_WORK_BRIDGE_TOKEN: state.bridgeToken,
            ...(state.sourceKind === "github" ? {
              NGEN_WORK_MODE: "github-source",
              NGEN_SOURCE_OWNER: state.sourceProvenance.owner,
              NGEN_SOURCE_REPO: state.sourceProvenance.repo,
              NGEN_SOURCE_BRANCH: state.sourceProvenance.ref,
              NGEN_SOURCE_COMMIT_SHA: state.sourceProvenance.commitSha,
              NGEN_SOURCE_EXPECTED_DIGEST: state.sourceProvenance.sourceDigest,
              NGEN_SOURCE_GOAL: state.workSpec.goal,
              NGEN_SOURCE_ALLOWED_PATHS: JSON.stringify(state.workSpec.allowedPaths),
              NGEN_SOURCE_READ_ONLY_PATHS: JSON.stringify(state.workSpec.readOnlyPaths),
            } : {
              NGEN_WORK_FIXTURE_ID: state.fixtureId,
              NGEN_MODEL: XAI_DECISION_DEFAULT_MODEL,
            }),
            NGEN_WORK_ROOT: "/workspace",
            NGEN_CONTROL_PLANE_ORIGIN: "https://ngen.cryptchat.chat",
          },
        });
      }
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      const port = container.getTcpPort(8080);
      let ready = false;
      for (let attempt = 0; attempt < 80; attempt += 1) {
        try {
          const health = await port.fetch("http://container/health", {
            headers: { authorization: `Bearer ${state.bridgeToken}` },
            signal: AbortSignal.timeout(1_000),
          });
          if (health.ok) {
            const payload = await health.json();
            if (payload.ready === true && payload.workId === state.workId) { ready = true; break; }
          }
        } catch { /* container process is still starting */ }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (!ready) throw new Error("work_runtime_health_timeout");

      const nodeStatusResponse = await port.fetch("http://container/status", {
        headers: { authorization: `Bearer ${state.bridgeToken}` },
        signal: AbortSignal.timeout(2_000),
      });
      if (!nodeStatusResponse.ok) throw new Error("work_runtime_status_unavailable");
      const nodeStatus = await nodeStatusResponse.json();
      if (nodeStatus.workId !== state.workId) throw new Error("work_runtime_scope_mismatch");
      if (state.sourceKind === "github") {
        const sourceResponse = await port.fetch("http://container/source/status", {
          headers: { authorization: "Bearer " + state.bridgeToken },
          signal: AbortSignal.timeout(5_000),
        });
        if (!sourceResponse.ok) throw new Error("github_source_status_unavailable");
        const source = await sourceResponse.json();
        if (source.workId !== state.workId || source.ready !== true || source.readOnly !== true ||
            source.executionEnabled !== false || source.sourceManifestDigest !== state.sourceProvenance.sourceDigest ||
            source.sourceProvenance?.owner !== state.sourceProvenance.owner ||
            source.sourceProvenance?.repo !== state.sourceProvenance.repo ||
            source.sourceProvenance?.ref !== state.sourceProvenance.ref ||
            source.sourceProvenance?.commitSha !== state.sourceProvenance.commitSha ||
            source.sourceProvenance?.treeSha !== state.sourceProvenance.treeSha ||
            source.fileCount !== state.sourceManifest.files.length || source.totalBytes !== state.sourceManifest.totalBytes) {
          throw new Error("github_source_materialization_mismatch");
        }
        sourceMaterialized = true;
        await this.updateState({ status: "SOURCE_MATERIALIZED", materializedAt: new Date().toISOString(), materializedFileCount: source.fileCount, materializedTotalBytes: source.totalBytes });
        const inspectionResponse = await port.fetch("http://container/source/inspect", {
          method: "POST",
          headers: {
            authorization: "Bearer " + state.bridgeToken,
            "content-type": "application/json",
          },
          body: JSON.stringify({ workId: state.workId, sourceManifestDigest: state.sourceProvenance.sourceDigest }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!inspectionResponse.ok) throw new Error("github_source_inspection_failed");
        const inspection = await inspectionResponse.json();
        if (inspection.workId !== state.workId ||
            inspection.sourceManifestDigest !== state.sourceProvenance.sourceDigest ||
            inspection.readOnly !== true || inspection.repositoryCodeExecuted !== false ||
            !inspection.report || typeof inspection.report !== "object" ||
            !/^[a-f0-9]{64}$/.test(inspection.reportDigest ?? "")) {
          throw new Error("github_source_inspection_identity_mismatch");
        }
        const reportBytes = new TextEncoder().encode(JSON.stringify(inspection.report));
        if (reportBytes.byteLength !== inspection.reportBytes || reportBytes.byteLength > 2_097_152 ||
            await sha256Hex(reportBytes) !== inspection.reportDigest) {
          throw new Error("github_source_inspection_digest_mismatch");
        }
        const verification = verifyGitHubSourceInspection({
          report: inspection.report,
          expectedManifest: state.sourceManifest,
          expectedProvenance: state.sourceProvenance,
          expectedWorkId: state.workId,
        });
        if (!verification.valid) throw new Error("github_source_inspection_verification_failed:" + verification.reason);
        const evidenceKey = "evidence/v1/" + state.workId + "/source-inspection/" + inspection.reportDigest + ".json";
        const bucket = this.env.NGEN_SNAPSHOTS;
        const existingEvidence = await bucket.get(evidenceKey);
        if (existingEvidence) {
          const existingBytes = new Uint8Array(await existingEvidence.arrayBuffer());
          if (await sha256Hex(existingBytes) !== inspection.reportDigest) throw new Error("github_source_evidence_immutable_conflict");
        } else {
          await bucket.put(evidenceKey, reportBytes, {
            onlyIf: { etagDoesNotMatch: "*" },
            httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "private, no-store" },
            customMetadata: {
              kind: "github-source-inspection",
              workId: state.workId,
              sourceCommitSha: state.sourceProvenance.commitSha,
              reportDigest: inspection.reportDigest,
            },
          });
        }
        const readBack = await bucket.get(evidenceKey);
        if (!readBack) throw new Error("github_source_evidence_readback_missing");
        const readBackBytes = new Uint8Array(await readBack.arrayBuffer());
        if (await sha256Hex(readBackBytes) !== inspection.reportDigest) throw new Error("github_source_evidence_readback_digest_mismatch");
        let readBackReport;
        try { readBackReport = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readBackBytes)); }
        catch { throw new Error("github_source_evidence_readback_invalid_json"); }
        const readBackVerification = verifyGitHubSourceInspection({
          report: readBackReport,
          expectedManifest: state.sourceManifest,
          expectedProvenance: state.sourceProvenance,
          expectedWorkId: state.workId,
        });
        if (!readBackVerification.valid) throw new Error("github_source_evidence_readback_verification_failed:" + readBackVerification.reason);
        const inspectionEventAt = state.inspectionEventAt ?? new Date().toISOString();
        if (!state.inspectionEventAt) await this.updateState({ inspectionEventAt });
        const journalId = this.env.NGEN_WORK_JOURNAL.idFromName(state.workId);
        const journalCapability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
          audience: "work-journal", workId: state.workId, scope: "journal:append",
        });
        const journalResponse = await this.env.NGEN_WORK_JOURNAL.get(journalId).fetch(new Request("https://ngen.internal/events", {
          method: "POST",
          headers: {
            authorization: "Bearer " + journalCapability,
            "x-ngen-work-id": state.workId,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            eventId: "source-inspection-" + inspection.reportDigest,
            workId: state.workId,
            type: "source.inspection.completed",
            at: inspectionEventAt,
            payload: {
              source: state.sourceProvenance,
              inspection: {
                schemaVersion: readBackReport.schemaVersion,
                reportDigest: inspection.reportDigest,
                fileCount: verification.fileCount,
                totalBytes: verification.totalBytes,
                summary: readBackReport.summary,
                analysis: {
                  method: readBackReport.analysis?.method ?? null,
                  status: readBackReport.analysis?.status ?? "missing",
                  importEdgeCount: readBackReport.analysis?.importEdges?.length ?? 0,
                  entrypointCandidateCount: readBackReport.analysis?.entrypointCandidates?.length ?? 0,
                },
              },
              evidence: { store: "r2", key: evidenceKey, sha256: inspection.reportDigest, byteLength: readBackBytes.byteLength },
              verification: {
                status: "PASS",
                verifier: "worker-independent-source-manifest-consistency.v1",
                checks: ["approved_commit_and_tree", "exact_file_manifest", "file_hash_shape", "independent_path_classification", "read_only_policy", "recomputed_inventory_totals", "bounded_analysis_references", "r2_readback_digest"],
                analysisStatus: readBackReport.analysis?.status ?? "missing",
              },
            },
          }),
        }));
        if (!journalResponse.ok) throw new Error("github_source_journal_append_failed");
        const journalReceipt = await journalResponse.json();
        if (!journalReceipt.event || journalReceipt.event.workId !== state.workId ||
            journalReceipt.event.type !== "source.inspection.completed" ||
            !/^[a-f0-9]{64}$/.test(journalReceipt.event.hash ?? "")) {
          throw new Error("github_source_journal_receipt_invalid");
        }
        await this.updateState({
          status: "SOURCE_INSPECTED",
          inspectedAt: new Date().toISOString(),
          inspection: {
            reportDigest: inspection.reportDigest,
            reportBytes: readBackBytes.byteLength,
            fileCount: verification.fileCount,
            totalBytes: verification.totalBytes,
            summary: readBackReport.summary,
            analysis: {
              method: readBackReport.analysis?.method ?? null,
              status: readBackReport.analysis?.status ?? "missing",
              importEdgeCount: readBackReport.analysis?.importEdges?.length ?? 0,
              entrypointCandidateCount: readBackReport.analysis?.entrypointCandidates?.length ?? 0,
            },
            evidenceKey,
            evidenceStore: "r2",
            evidenceReadBackVerified: true,
            verificationStatus: "PASS",
            verifier: "worker-independent-source-manifest-consistency.v1",
            journalSequence: journalReceipt.event.sequence,
            journalHash: journalReceipt.event.hash,
          },
        });
        return;
      }
      if (nodeStatus.runState !== "READY") {
        await this.updateState({ status: "RUNNING", startedAt: state.startedAt ?? new Date().toISOString() });
        return;
      }
      await this.appendJournalEvent({
        eventId: "execution-provider-prepared-" + state.executionSpecHash,
        type: "work.execution_provider_prepared",
        at: state.executionApprovedAt,
        payload: {
          executionSpecHash: state.executionSpecHash,
          sourceDigest: state.sourceProvenance.sourceDigest,
          executionCommandIds: spec.executionCommandIds,
          verificationCommandIds: spec.verificationCommandIds,
          commandContracts: spec.commandContracts,
          providerIdentities: { execution: executionIdentity, verification: verificationIdentity },
          executionEnabled: true,
          networkAccess: false,
          credentialsAccess: false,
          distinctExecutionAndVerificationProviders: true,
        },
      });
      current = await this.ctx.storage.get("work-state");
      if (current?.status !== "EXECUTION_APPROVED_STARTING" ||
          current.executionSpecHash !== state.executionSpecHash) throw new Error("github_execution_approval_no_longer_current");
      const runResponse = await port.fetch("http://container/run", {
        method: "POST",
        headers: {
          authorization: `Bearer ${state.bridgeToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(state.workSpec),
        signal: AbortSignal.timeout(10_000),
      });
      if (runResponse.status !== 202) throw new Error("work_runtime_rejected_run");
      await this.updateState({ status: "RUNNING", startedAt: new Date().toISOString() });
      await this.ctx.storage.setAlarm(Date.now() + WORK_HEARTBEAT_MS);
    } catch (error) {
      await this.updateState({
        status: sourceMaterialized ? "SOURCE_INSPECTION_FAILED" : "START_FAILED",
        errorCode: typeof error?.message === "string" ? error.message.slice(0, 120) : "work_runtime_start_failed",
      });
    }
  }

  async startExecution(state) {
    try {
      let current = await this.ctx.storage.get("work-state");
      if (current?.status !== "EXECUTION_APPROVED_STARTING" ||
          current.executionSpecHash !== state.executionSpecHash) return;
      let container = this.ctx.container;
      if (!container?.running) {
        await this.startAndLaunch(state);
        state = await this.ctx.storage.get("work-state");
        container = this.ctx.container;
        if (state?.status !== "SOURCE_INSPECTED" || !container?.running) throw new Error("github_source_rehydration_failed");
        await this.updateState({ status: "EXECUTION_APPROVED_STARTING" });
      }
      const props = { workId: state.workId, bridgeToken: state.bridgeToken, model: XAI_DECISION_DEFAULT_MODEL };
      const bindings = [
        [INTERNAL_GATEWAY_HOSTS.xai, this.ctx.exports.XaiGateway({ props })],
        [INTERNAL_GATEWAY_HOSTS.execution, this.ctx.exports.ExecutionGateway({ props })],
        [INTERNAL_GATEWAY_HOSTS.verification, this.ctx.exports.VerificationGateway({ props })],
        [INTERNAL_GATEWAY_HOSTS.snapshot, this.ctx.exports.SnapshotGateway({ props })],
        [INTERNAL_GATEWAY_HOSTS.journal, this.ctx.exports.JournalGateway({ props })],
      ];
      for (const [hostname, binding] of bindings) await container.interceptOutboundHttp(hostname, binding);
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      const port = container.getTcpPort(8080);
      const spec = state.executionSpec;
      const prepareResponse = await port.fetch("http://container/execution/prepare", {
        method: "POST",
        headers: { authorization: "Bearer " + state.bridgeToken, "content-type": "application/json" },
        body: JSON.stringify({
          workId: state.workId,
          goal: spec.goal,
          allowedPaths: spec.allowedPaths,
          readOnlyPaths: spec.readOnlyPaths,
          observePaths: spec.observePaths,
          budget: spec.budget,
          executionCommandIds: spec.executionCommandIds,
          verificationCommandIds: spec.verificationCommandIds,
          commandContracts: spec.commandContracts,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!prepareResponse.ok) throw new Error("github_execution_runtime_prepare_failed");
      const prepared = await prepareResponse.json();
      const executionIdentity = prepared.providerStatus?.executionProvider;
      const verificationIdentity = prepared.providerStatus?.verificationProvider;
      const validProviderIdentity = (identity, expectedId) => identity &&
        identity.id === expectedId && typeof identity.version === "string" &&
        /^[a-f0-9]{64}$/.test(identity.runtimeDigest ?? "");
      if (prepared.workId !== state.workId || prepared.ready !== true || prepared.executionEnabled !== true ||
          prepared.networkAccess !== false || prepared.credentialsAccess !== false ||
          JSON.stringify(prepared.executionCommandIds) !== JSON.stringify(spec.executionCommandIds) ||
          JSON.stringify(prepared.verificationCommandIds) !== JSON.stringify(spec.verificationCommandIds) ||
          JSON.stringify(prepared.commandContracts) !== JSON.stringify(spec.commandContracts) ||
          !validProviderIdentity(executionIdentity, "cloudflare.do-container") ||
          !validProviderIdentity(verificationIdentity, "cloudflare.verification-container") ||
          executionIdentity.id === verificationIdentity.id) {
        throw new Error("github_execution_runtime_prepare_mismatch");
      }
      await this.appendJournalEvent({
        eventId: "execution-provider-prepared-" + state.executionSpecHash,
        type: "work.execution_provider_prepared",
        at: state.executionApprovedAt,
        payload: {
          executionSpecHash: state.executionSpecHash,
          sourceDigest: state.sourceProvenance.sourceDigest,
          executionCommandIds: spec.executionCommandIds,
          verificationCommandIds: spec.verificationCommandIds,
          executionEnabled: true,
          networkAccess: false,
          credentialsAccess: false,
          distinctExecutionAndVerificationProviders: true,
        },
      });
      current = await this.ctx.storage.get("work-state");
      if (current?.status !== "EXECUTION_APPROVED_STARTING" ||
          current.executionSpecHash !== state.executionSpecHash) {
        throw new Error("github_execution_approval_no_longer_current");
      }
      const runResponse = await port.fetch("http://container/run", {
        method: "POST",
        headers: { authorization: "Bearer " + state.bridgeToken, "content-type": "application/json" },
        body: JSON.stringify({
          workId: state.workId, goal: spec.goal,
          allowedPaths: spec.allowedPaths, readOnlyPaths: spec.readOnlyPaths,
          observePaths: spec.observePaths, budget: spec.budget,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (runResponse.status !== 202) throw new Error("github_execution_runtime_rejected_run");
      await this.updateState({
        status: "RUNNING",
        executionStartedAt: new Date().toISOString(),
        executionProviderStatus: { ready: true, executionCommandIds: spec.executionCommandIds, verificationCommandIds: spec.verificationCommandIds, identities: { execution: executionIdentity, verification: verificationIdentity } },
      });
      await this.ctx.storage.setAlarm(Date.now() + WORK_HEARTBEAT_MS);
    } catch (error) {
      await this.updateState({
        status: "EXECUTION_START_FAILED",
        errorCode: String(error?.message ?? "github_execution_start_failed").slice(0, 120),
      });
    }
  }

  async proxyRuntime(request) {
    const state = await this.ctx.storage.get("work-state");
    if (!state || state.status !== "RUNNING" || !this.ctx.container?.running) {
      return json({ error: "work_runtime_not_running" }, 409);
    }
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > 256 * 1024) return json({ error: "request_too_large" }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > 256 * 1024) return json({ error: "request_too_large" }, 413);
    const port = this.ctx.container.getTcpPort(8080);
    const headers = new Headers({
      authorization: `Bearer ${state.bridgeToken}`,
      "x-ngen-work-id": state.workId,
    });
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    const response = await port.fetch(`http://container${new URL(request.url).pathname}`, {
      method: request.method,
      headers,
      ...(request.method === "GET" ? {} : { body: bytes }),
      signal: AbortSignal.timeout(10_000),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  async readJournalEvents(after = 0) {
    const state = await this.ctx.storage.get("work-state");
    if (!state) throw new Error("work_not_found");
    if (!this.env.NGEN_WORK_JOURNAL || typeof this.env.NGEN_OPERATOR_TOKEN !== "string" || this.env.NGEN_OPERATOR_TOKEN.length < 32) {
      throw new Error("work_journal_not_configured");
    }
    const id = this.env.NGEN_WORK_JOURNAL.idFromName(state.workId);
    const capability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
      audience: "work-journal", workId: state.workId, scope: "journal:read",
    });
    const response = await this.env.NGEN_WORK_JOURNAL.get(id).fetch(new Request(
      `https://ngen.internal/events?after=${after}`,
      {
        headers: {
          authorization: `Bearer ${capability}`,
          "x-ngen-work-id": state.workId,
        },
      },
    ));
    if (!response.ok) throw new Error("work_journal_read_failed");
    const payload = await response.json();
    if (payload.workId !== state.workId || payload.integrity?.valid !== true || !Array.isArray(payload.events)) {
      throw new Error("work_journal_integrity_failed");
    }
    return payload;
  }

  async events() {
    try {
      const payload = await this.readJournalEvents(0);
      return json({ workId: payload.workId, events: payload.events, integrity: payload.integrity });
    } catch (error) {
      return json({ error: error?.message ?? "work_journal_read_failed" }, 503);
    }
  }

  async evidence() {
    const state = await this.ctx.storage.get("work-state");
    if (!state || state.sourceKind !== "github") return json({ error: "github_source_not_found" }, 404);
    if (state.status !== "SOURCE_INSPECTED" || !state.inspection?.evidenceKey) {
      return json({ error: "source_inspection_evidence_not_ready", status: state.status }, 409);
    }
    const object = await this.env.NGEN_SNAPSHOTS?.get(state.inspection.evidenceKey);
    if (!object) return json({ error: "source_inspection_evidence_missing" }, 503);
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (await sha256Hex(bytes) !== state.inspection.reportDigest) {
      return json({ error: "source_inspection_evidence_integrity_failed" }, 503);
    }
    let report;
    try { report = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { return json({ error: "source_inspection_evidence_invalid" }, 503); }
    const verification = verifyGitHubSourceInspection({
      report, expectedManifest: state.sourceManifest,
      expectedProvenance: state.sourceProvenance, expectedWorkId: state.workId,
    });
    if (!verification.valid) return json({ error: "source_inspection_evidence_verification_failed", reason: verification.reason }, 503);
    return json({
      workId: state.workId, reportDigest: state.inspection.reportDigest,
      evidenceStore: "r2", evidenceKey: state.inspection.evidenceKey,
      journalSequence: state.inspection.journalSequence, journalHash: state.inspection.journalHash,
      verification: { status: "PASS", verifier: state.inspection.verifier },
      report,
    });
  }

  async status() {
    const state = await this.ctx.storage.get("work-state");
    if (!state) return json({ error: "work_not_found" }, 404);
    if (state.sourceKind === "github") {
      let events = [];
      let integrity = null;
      let status = state.status;
      let verdict = null;
      try {
        const journal = await this.readJournalEvents(0);
        events = journal.events;
        integrity = journal.integrity;
        const terminal = terminalFromEvents(events);
        if (state.executionSpec && terminal && terminal.status !== state.status) {
          status = terminal.status;
          verdict = terminal.verdict;
          await this.updateState({ status, verdict });
        } else if (terminal) verdict = terminal.verdict;
      } catch {
        return json({ workId: state.workId, status: state.status, journal: "unavailable" }, 503);
      }
      return json({
        workId: state.workId, status, verdict,
        approvalRequired: status === "AWAITING_APPROVAL" || status === "AWAITING_EXECUTION_APPROVAL",
        approvalId: state.approvalId ?? null,
        specHash: state.specHash ?? null,
        approvalExpiresAt: state.approvalExpiresAt ?? null,
        scope: state.approvalSpec ? approvalView(state).scope : null,
        connection: state.connection ?? null,
        executionApprovalRequired: status === "AWAITING_EXECUTION_APPROVAL",
        executionApprovalId: state.executionApprovalId ?? null,
        executionSpecHash: state.executionSpecHash ?? null,
        goal: state.workSpec.goal,
        source: {
          ...state.sourceProvenance,
          branch: state.sourceProvenance.ref,
          fileCount: state.sourceManifest.files.length,
          totalBytes: state.sourceManifest.totalBytes,
          materialized: Boolean(state.materializedAt),
          materializedAt: state.materializedAt ?? null,
          inspected: Boolean(state.inspectedAt && state.inspection?.evidenceReadBackVerified === true && state.inspection?.verificationStatus === "PASS"),
          inspectedAt: state.inspectedAt ?? null,
          inspection: state.inspection ?? null,
        },
        execution: state.executionSpec ? {
          approvedAt: state.executionApprovedAt ?? null,
          approvalJournalSequence: state.executionApprovalJournalSequence ?? null,
          approvalJournalHash: state.executionApprovalJournalHash ?? null,
          startedAt: state.executionStartedAt ?? null,
          scope: state.executionSpec,
          providerStatus: state.executionProviderStatus ?? null,
        } : null,
        eventCount: events.length,
        lastEvent: events.at(-1)?.type ?? null,
        integrity,
        errorCode: state.errorCode ?? null,
      });
    }
    let events = [];
    let integrity = null;
    try {
      const journal = await this.readJournalEvents(0);
      events = journal.events;
      integrity = journal.integrity;
    } catch {
      return json({ workId: state.workId, status: state.status, journal: "unavailable" }, 503);
    }
    const terminal = terminalFromEvents(events);
    let status = terminal?.status ?? state.status;
    let verdict = terminal?.verdict ?? null;
    if (!terminal && state.status === "RUNNING" && !this.ctx.container?.running) status = "OUTCOME_UNKNOWN";
    if (status !== state.status) await this.updateState({ status, verdict });
    return json({
      workId: state.workId,
      status,
      verdict,
      approvalRequired: status === "AWAITING_APPROVAL",
      goal: state.workSpec.goal,
      source: state.sourceKind === "connection"
        ? {
            kind: "connection",
            provider: state.connectionProvider,
            ...(state.pendingGitHubRequest ? {
              pending: true,
              owner: state.pendingGitHubRequest.owner,
              repo: state.pendingGitHubRequest.repo,
              branch: state.pendingGitHubRequest.branch,
            } : {}),
          }
        : { kind: state.sourceKind || "fixture" },
      connection: state.connection ?? null,
      fixtureId: state.fixtureId,
      eventCount: events.length,
      lastEvent: events.at(-1)?.type ?? null,
      integrity,
      errorCode: state.errorCode ?? null,
    });
  }

  stream() {
    const encoder = new TextEncoder();
    let lastSequence = 0;
    let terminalResult = null;
    let closed = false;
    let lastHeartbeat = Date.now();
    const startedAt = Date.now();
    const stream = new ReadableStream({
      pull: async (controller) => {
        if (closed) return;
        try {
          const payload = await this.readJournalEvents(lastSequence);
          for (const event of payload.events) {
            if (event.sequence <= lastSequence) continue;
            lastSequence = event.sequence;
            controller.enqueue(encoder.encode(`id: ${event.sequence}\nevent: work\ndata: ${JSON.stringify(event)}\n\n`));
            terminalResult = terminalFromEvents([event]) ?? terminalResult;
          }
          const state = await this.ctx.storage.get("work-state");
          if (terminalResult) {
            controller.enqueue(encoder.encode(`event: status\ndata: ${JSON.stringify({ status: terminalResult.status, verdict: terminalResult.verdict })}\n\n`));
            closed = true;
            controller.close();
            return;
          }
          if (state?.status === "START_FAILED" || (state?.status === "RUNNING" && !this.ctx.container?.running)) {
            const status = state.status === "START_FAILED" ? "START_FAILED" : "OUTCOME_UNKNOWN";
            controller.enqueue(encoder.encode(`event: status\ndata: ${JSON.stringify({ status, errorCode: state.errorCode ?? null })}\n\n`));
            closed = true;
            controller.close();
            return;
          }
          if (Date.now() - startedAt > 10 * 60 * 1000) {
            controller.enqueue(encoder.encode("event: status\ndata: {\"status\":\"STREAM_TIMEOUT\"}\n\n"));
            closed = true;
            controller.close();
            return;
          }
          if (Date.now() - lastHeartbeat > 15_000) {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
            lastHeartbeat = Date.now();
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        } catch {
          controller.enqueue(encoder.encode("event: error\ndata: {\"error\":\"journal_unavailable_or_integrity_failed\"}\n\n"));
          closed = true;
          controller.close();
        }
      },
      cancel: () => { closed = true; },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store, no-transform",
        "x-content-type-options": "nosniff",
      },
    });
  }
}
