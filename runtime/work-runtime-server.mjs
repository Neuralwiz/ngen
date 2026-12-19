import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { mkdir, rm, cp, copyFile } from "node:fs/promises";
import path from "node:path";
import { createWorkRuntime } from "./work-runtime.mjs";
import { createGitHubWorkspaceBootstrap } from "./github-workspace-bootstrap.mjs";
import { inspectGitHubWorkspace } from "./github-source-inspection.mjs";
import { REMOTE_EXECUTION_COMMANDS } from "../cloudflare/src/remote-command-registry.mjs";
import { REMOTE_VERIFICATION_COMMANDS } from "../cloudflare/src/verification-command-registry.mjs";
import { canonicalJson, isAuthorizedGatewayRequest } from "../cloudflare/work-journal-protocol.mjs";

const PORT = 8080;
const WORK_ID = process.env.NGEN_WORK_ID;
const BRIDGE_TOKEN = process.env.NGEN_WORK_BRIDGE_TOKEN;
const FIXTURE_ID = process.env.NGEN_WORK_FIXTURE_ID;
const WORK_MODE = process.env.NGEN_WORK_MODE || "fixture";
const SOURCE_OWNER = process.env.NGEN_SOURCE_OWNER;
const SOURCE_REPO = process.env.NGEN_SOURCE_REPO;
const SOURCE_BRANCH = process.env.NGEN_SOURCE_BRANCH;
const SOURCE_COMMIT_SHA = process.env.NGEN_SOURCE_COMMIT_SHA;
const SOURCE_EXPECTED_DIGEST = process.env.NGEN_SOURCE_EXPECTED_DIGEST;
const SOURCE_GOAL = process.env.NGEN_SOURCE_GOAL;
const SOURCE_ALLOWED_PATHS = JSON.parse(process.env.NGEN_SOURCE_ALLOWED_PATHS || "[]");
const SOURCE_READ_ONLY_PATHS = JSON.parse(process.env.NGEN_SOURCE_READ_ONLY_PATHS || "[]");
let githubWorkspace = null;
let sourceInspection = null;
let sourceInspectionPromise = null;
const MODEL = process.env.NGEN_MODEL || "grok-4-1-fast-reasoning";
const WORKSPACE_ROOT = process.env.NGEN_WORK_ROOT || "/workspace";
const CONTROL_PLANE_ORIGIN = process.env.NGEN_CONTROL_PLANE_ORIGIN || "https://ngen.cryptchat.chat";
const MAX_REQUEST_BYTES = 256 * 1024;

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function sendJson(response, status, value) {
  response.writeHead(status, jsonHeaders);
  response.end(JSON.stringify(value));
}

async function readBody(request, maximum = MAX_REQUEST_BYTES) {
  const declared = Number(request.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maximum) throw new RangeError("request_too_large");
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.byteLength;
    if (total > maximum) throw new RangeError("request_too_large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, total);
}

function toWebRequest(request, body) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers.set(name, value);
  }
  return new Request(`http://container${request.url}`, {
    method: request.method,
    headers,
    ...(request.method === "GET" || request.method === "HEAD" ? {} : { body }),
  });
}

function exactKeys(value, expected) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}

async function prepareWorkspace() {
  if (WORK_MODE === "github-source") {
    if (!Array.isArray(SOURCE_ALLOWED_PATHS) || !Array.isArray(SOURCE_READ_ONLY_PATHS) ||
        SOURCE_ALLOWED_PATHS.length < 1 || SOURCE_ALLOWED_PATHS.length > 64 ||
        SOURCE_READ_ONLY_PATHS.length > 64 ||
        typeof SOURCE_EXPECTED_DIGEST !== "string" || !/^[a-f0-9]{64}$/.test(SOURCE_EXPECTED_DIGEST)) {
      throw new Error("github_source_configuration_invalid");
    }
    githubWorkspace = await createGitHubWorkspaceBootstrap({
      owner: SOURCE_OWNER, repo: SOURCE_REPO, branch: SOURCE_BRANCH,
      commitSha: SOURCE_COMMIT_SHA, workId: WORK_ID, bridgeToken: BRIDGE_TOKEN,
      includePaths: [...SOURCE_ALLOWED_PATHS, ...SOURCE_READ_ONLY_PATHS],
      expectedSourceDigest: SOURCE_EXPECTED_DIGEST,
      workspaceParent: WORKSPACE_ROOT,
    });
    return;
  }
  if (WORK_MODE !== "fixture" || FIXTURE_ID !== "bola-api") throw new Error("unsupported_fixture");
  await rm(WORKSPACE_ROOT, { recursive: true, force: true });
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  const fixtureSource = "/app/fixtures/security/bola-api";
  const fixtureTarget = path.join(WORKSPACE_ROOT, "fixtures/security/bola-api");
  await mkdir(path.dirname(fixtureTarget), { recursive: true });
  await cp(fixtureSource, fixtureTarget, { recursive: true });
  const testTarget = path.join(WORKSPACE_ROOT, "test/security/bola-api.test.mjs");
  await mkdir(path.dirname(testTarget), { recursive: true });
  await copyFile("/app/test/security/bola-api.test.mjs", testTarget);
}

function createRuntime(githubWorkSpec = null) {
  if (WORK_MODE === "github-source") {
    if (!githubWorkspace || !githubWorkSpec) throw new Error("github_execution_spec_required");
    const commands = { ...REMOTE_EXECUTION_COMMANDS, ...REMOTE_VERIFICATION_COMMANDS };
    return createWorkRuntime({
      endpoint: CONTROL_PLANE_ORIGIN,
      bridgeToken: BRIDGE_TOKEN,
      workId: WORK_ID,
      workspaceRoot: githubWorkspace.workspace.workspaceRoot,
      allowedPaths: githubWorkSpec.allowedPaths,
      readOnlyPaths: githubWorkSpec.readOnlyPaths,
      observePaths: githubWorkSpec.observePaths,
      protectedPaths: githubWorkSpec.readOnlyPaths,
      snapshotReadOnlyPaths: githubWorkSpec.readOnlyPaths,
      commands,
      executionCommandIds: githubWorkSpec.executionCommandIds,
      verificationCommandIds: githubWorkSpec.verificationCommandIds,
      sourceProvenance: githubWorkspace.sourceProvenance,
      limits: githubWorkSpec.budget,
      maxAttempts: 8,
      maxDecisions: 12,
      model: MODEL,
    });
  }
  return createWorkRuntime({
    endpoint: CONTROL_PLANE_ORIGIN,
    bridgeToken: BRIDGE_TOKEN,
    workId: WORK_ID,
    workspaceRoot: WORKSPACE_ROOT,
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
    commands: {
      "ngen.bola-readonly-probe": {
        executable: "node",
        args: ["fixtures/security/bola-api/probe.mjs"],
        timeoutMs: 15_000,
        maxOutputBytes: 16 * 1024,
      },
      "ngen.verify-node-tests": {
        executable: "node",
        args: ["--test"],
        timeoutMs: 90_000,
        maxOutputBytes: 64 * 1024,
      },
    },
    executionCommandIds: ["ngen.bola-readonly-probe"],
    verificationCommandIds: ["ngen.verify-node-tests"],
    sourceProvenance: {
      kind: "synthetic-security-fixture",
      fixtureId: "bola-api",
      target: "in-memory-bola-api",
    },
    limits: { maxOperations: 16, maxDurationMs: 120_000 },
    maxAttempts: 3,
    maxDecisions: 6,
    model: MODEL,
  });
}

if (typeof WORK_ID !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(WORK_ID) ||
    typeof BRIDGE_TOKEN !== "string" || BRIDGE_TOKEN.length < 32) {
  throw new Error("work_runtime_identity_not_configured");
}

await prepareWorkspace();
let runtime = WORK_MODE === "github-source" ? null : createRuntime();
let providerStatus = runtime ? await runtime.status() : null;

let runState = WORK_MODE === "github-source" ? "SOURCE_READY" : "READY";
let runSummary = null;
let runPromise = null;

const server = createServer(async (request, response) => {
  let body = Buffer.alloc(0);
  try {
    if (request.method !== "GET" && request.method !== "HEAD") body = await readBody(request);
    const webRequest = toWebRequest(request, body);
    if (!await isAuthorizedGatewayRequest(webRequest, BRIDGE_TOKEN)) {
      return sendJson(response, 401, { error: "unauthorized" });
    }
    const url = new URL(request.url, "http://container");

    if (request.method === "GET" && url.pathname === "/health") {
      return sendJson(response, 200, { ok: true, ready: true, workId: WORK_ID, mode: WORK_MODE, ...(WORK_MODE === "github-source" ? { sourceProvenance: githubWorkspace.sourceProvenance } : { fixtureId: FIXTURE_ID }) });
    }

    if (request.method === "GET" && url.pathname === "/source/status") {
      if (WORK_MODE !== "github-source" || !githubWorkspace) return sendJson(response, 404, { error: "github_source_not_loaded" });
      return sendJson(response, 200, {
        workId: WORK_ID, ready: true, readOnly: true, executionEnabled: false,
        sourceProvenance: githubWorkspace.sourceProvenance,
        sourceManifestDigest: githubWorkspace.sourceManifestDigest,
        fileCount: githubWorkspace.workspace.fileCount,
        totalBytes: githubWorkspace.workspace.totalBytes,
      });
    }

    if (request.method === "POST" && url.pathname === "/source/inspect") {
      if (WORK_MODE !== "github-source" || !githubWorkspace) return sendJson(response, 404, { error: "github_source_not_loaded" });
      let payload;
      try { payload = JSON.parse(body.toString("utf8")); }
      catch { return sendJson(response, 400, { error: "invalid_json" }); }
      if (!exactKeys(payload, ["workId", "sourceManifestDigest"]) ||
          payload.workId !== WORK_ID || payload.sourceManifestDigest !== githubWorkspace.sourceManifestDigest) {
        return sendJson(response, 409, { error: "source_inspection_identity_mismatch" });
      }
      if (!sourceInspectionPromise) {
        sourceInspectionPromise = inspectGitHubWorkspace({ workspace: githubWorkspace.workspace, workId: WORK_ID })
          .then((result) => { sourceInspection = result; return result; })
          .catch((error) => { sourceInspectionPromise = null; throw error; });
      }
      try {
        const result = await sourceInspectionPromise;
        return sendJson(response, 200, {
          workId: WORK_ID,
          sourceManifestDigest: githubWorkspace.sourceManifestDigest,
          reportDigest: result.reportDigest,
          report: result.report,
          reportBytes: result.reportBytes.byteLength,
          readOnly: true,
          repositoryCodeExecuted: false,
        });
      } catch (error) {
        return sendJson(response, 422, { error: String(error?.message ?? "source_inspection_failed").slice(0, 120) });
      }
    }

    if (request.method === "POST" && url.pathname === "/execution/prepare") {
      if (WORK_MODE !== "github-source" || !githubWorkspace) return sendJson(response, 404, { error: "github_source_not_loaded" });
      if (runtime) return sendJson(response, 409, { error: "github_execution_already_prepared" });
      let payload;
      try { payload = JSON.parse(body.toString("utf8")); }
      catch { return sendJson(response, 400, { error: "invalid_json" }); }
      if (!exactKeys(payload, ["workId", "goal", "allowedPaths", "readOnlyPaths", "observePaths", "budget", "executionCommandIds", "verificationCommandIds", "commandContracts"]) ||
          payload.workId !== WORK_ID || payload.goal !== SOURCE_GOAL ||
          typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 2000 ||
          !Array.isArray(payload.allowedPaths) || payload.allowedPaths.length < 1 || payload.allowedPaths.length > 64 ||
          !Array.isArray(payload.readOnlyPaths) || payload.readOnlyPaths.length > 64 ||
          !Array.isArray(payload.observePaths) || payload.observePaths.length < 1 || payload.observePaths.length > 64 ||
          !payload.budget || typeof payload.budget !== "object" || Array.isArray(payload.budget) ||
          !exactKeys(payload.budget, ["maxOperations", "maxDurationMs"]) ||
          !Number.isSafeInteger(payload.budget.maxOperations) || payload.budget.maxOperations < 1 || payload.budget.maxOperations > 16 ||
          !Number.isSafeInteger(payload.budget.maxDurationMs) || payload.budget.maxDurationMs < 1000 || payload.budget.maxDurationMs > 120000 ||
          JSON.stringify(payload.executionCommandIds) !== JSON.stringify(["ngen.github.node-tests"]) ||
          JSON.stringify(payload.verificationCommandIds) !== JSON.stringify(["ngen.github.node-tests"]) ||
          !payload.commandContracts || !exactKeys(payload.commandContracts, ["execution", "verification"])) {
        return sendJson(response, 400, { error: "github_execution_spec_invalid" });
      }
      const commandDigest = (definition) => createHash("sha256").update(canonicalJson(definition)).digest("hex");
      const executionContract = payload.commandContracts.execution;
      const verificationContract = payload.commandContracts.verification;
      const githubTestCommand = "ngen.github.node-tests";
      const validContract = (contract, registry) => contract && exactKeys(contract, ["id", "definition", "digest"]) &&
        contract.id === githubTestCommand &&
        JSON.stringify(contract.definition) === JSON.stringify(registry[githubTestCommand]) &&
        contract.digest === commandDigest(registry[githubTestCommand]);
      if (!validContract(executionContract, REMOTE_EXECUTION_COMMANDS) ||
          !validContract(verificationContract, REMOTE_VERIFICATION_COMMANDS)) {
        return sendJson(response, 409, { error: "github_execution_command_contract_mismatch" });
      }
      const within = (value, scopes) => scopes.some((scope) => value === scope || value.startsWith(scope + "/"));
      if (payload.allowedPaths.some((scope) => !within(scope, SOURCE_ALLOWED_PATHS)) ||
          payload.readOnlyPaths.some((scope) => !within(scope, SOURCE_READ_ONLY_PATHS)) ||
          payload.observePaths.some((filePath) => !within(filePath, [...payload.allowedPaths, ...payload.readOnlyPaths])) ||
          payload.readOnlyPaths.some((readScope) => payload.allowedPaths.some((writeScope) =>
            readScope === writeScope || readScope.startsWith(writeScope + "/") || writeScope.startsWith(readScope + "/")))) {
        return sendJson(response, 403, { error: "github_execution_scope_exceeded" });
      }
      try {
        runtime = createRuntime(payload);
        providerStatus = await runtime.status();
        runState = "READY";
        return sendJson(response, 200, {
          workId: WORK_ID, ready: true, executionEnabled: true,
          networkAccess: false, credentialsAccess: false,
          executionCommandIds: payload.executionCommandIds,
          verificationCommandIds: payload.verificationCommandIds,
          commandContracts: payload.commandContracts,
          providerStatus,
        });
      } catch (error) {
        runtime = null;
        providerStatus = null;
        return sendJson(response, 503, { error: String(error?.message ?? "github_execution_runtime_unavailable").slice(0, 120) });
      }
    }

    if (request.method === "GET" && url.pathname === "/status") {
      return sendJson(response, 200, {
        workId: WORK_ID,
        ...(WORK_MODE === "github-source" ? { mode: WORK_MODE, sourceProvenance: githubWorkspace.sourceProvenance, sourceManifestDigest: githubWorkspace.sourceManifestDigest, fileCount: githubWorkspace.workspace.fileCount, totalBytes: githubWorkspace.workspace.totalBytes, inspection: sourceInspection ? { status: "completed", reportDigest: sourceInspection.reportDigest, summary: sourceInspection.report.summary } : { status: "not_started" }, executionEnabled: Boolean(runtime) } : { fixtureId: FIXTURE_ID }),
        runState,
        runSummary,
        providerStatus,
      });
    }

    if (request.method === "POST" && url.pathname === "/run") {
      if (!runtime) return sendJson(response, 409, { error: "github_source_mode_is_read_only" });
      if (runPromise) return sendJson(response, 409, { error: "work_already_started", runState });
      let payload;
      try { payload = JSON.parse(body.toString("utf8")); }
      catch { return sendJson(response, 400, { error: "invalid_json" }); }
      if (!exactKeys(payload, ["workId", "goal", "allowedPaths", "readOnlyPaths", "observePaths", "budget"]) ||
          payload.workId !== WORK_ID || typeof payload.goal !== "string" || payload.goal.length > 2_000 ||
          !Array.isArray(payload.allowedPaths) || !Array.isArray(payload.readOnlyPaths) || !Array.isArray(payload.observePaths) ||
          !payload.budget || typeof payload.budget !== "object" || Array.isArray(payload.budget)) {
        return sendJson(response, 400, { error: "invalid_work_request" });
      }

      runState = "RUNNING";
      runPromise = runtime.run({
        id: WORK_ID,
        goal: payload.goal,
        allowedPaths: payload.allowedPaths,
        readOnlyPaths: payload.readOnlyPaths,
        observePaths: payload.observePaths,
        budget: payload.budget,
      }).then((result) => {
        runState = result.result?.status ?? "COMPLETED";
        runSummary = {
          status: result.result?.status ?? "UNKNOWN",
          verdict: result.result?.verdict ?? "INCONCLUSIVE",
          attempts: result.result?.attempts ?? null,
          eventCount: result.events?.length ?? null,
        };
      }).catch((error) => {
        runState = "INCONCLUSIVE";
        runSummary = {
          status: "INCONCLUSIVE",
          errorCode: typeof error?.code === "string" ? error.code.slice(0, 80) : error?.name ?? "runtime_error",
        };
      });
      return sendJson(response, 202, { accepted: true, workId: WORK_ID, runState });
    }

    if (request.method === "GET" && url.pathname === "/agents") {
      if (!runtime) return sendJson(response, 409, { error: "github_source_mode_is_read_only" });
      return sendJson(response, 200, runtime.getAgentSnapshot());
    }

    if (request.method === "GET" && url.pathname === "/world") {
      if (!runtime) return sendJson(response, 409, { error: "github_source_mode_is_read_only" });
      return sendJson(response, 200, runtime.getWorldSnapshot());
    }

    if (request.method === "POST" && ["/observe", "/agents/register", "/agents/tasks", "/agents/lease", "/agents/settle", "/agents/message"].includes(url.pathname)) {
      if (!runtime) return sendJson(response, 409, { error: "github_source_mode_is_read_only" });
      let payload;
      try { payload = JSON.parse(body.toString("utf8")); }
      catch { return sendJson(response, 400, { error: "invalid_json" }); }
      try {
        let result;
        if (url.pathname === "/observe") result = await runtime.recordObservation(payload);
        else if (url.pathname === "/agents/register") result = await runtime.registerAgent(payload);
        else if (url.pathname === "/agents/tasks") result = await runtime.createAgentTask(payload);
        else if (url.pathname === "/agents/lease") result = await runtime.leaseAgentTask(payload);
        else if (url.pathname === "/agents/settle") result = await runtime.settleAgentTask(payload);
        else result = await runtime.sendAgentMessage(payload);
        return sendJson(response, 200, result);
      } catch (error) {
        const message = String(error?.message ?? "runtime_action_rejected").slice(0, 500);
        return sendJson(response, 409, { error: "runtime_action_rejected", reason: message });
      }
    }

    return sendJson(response, 404, { error: "not_found" });
  } catch (error) {
    return sendJson(response, error instanceof RangeError ? 413 : 400, {
      error: error instanceof RangeError ? "request_too_large" : "request_failed",
    });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  process.stdout.write("NGEN_WORK_RUNTIME_READY\n");
});

process.on("SIGTERM", () => server.close(() => process.exit(0)));
