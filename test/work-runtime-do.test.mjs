import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { NgenWorkRuntime } from "../cloudflare/src/work-runtime-do.mjs";
import { isAuthorizedInternalCapability } from "../cloudflare/work-journal-protocol.mjs";
import { writeGitHubAppConnection, writeGitHubAppRegistration } from "../cloudflare/src/github-connection-vault.mjs";

const workId = "work-runtime-do-test";
const operatorToken = "test-operator-token-0123456789abcdef";
const xaiKey = "test-xai-api-key-0123456789abcdef";
const bridgeHeader = `Bearer ${operatorToken}`;
const image = `registry.example/ngen/work-runtime@sha256:${"a".repeat(64)}`;

const vaultObjects = new Map();
const vaultBucket = {
  async get(key) {
    const value = vaultObjects.get(key);
    return value === undefined ? null : { async text() { return value; } };
  },
  async put(key, value) { vaultObjects.set(key, String(value)); },
};
const vaultEnv = { NGEN_OPERATOR_TOKEN: operatorToken, NGEN_SNAPSHOTS: vaultBucket };
await writeGitHubAppRegistration(vaultEnv, {
  appId: "123456", slug: "ngen-test", privateKeyPem: "x".repeat(120),
});
await writeGitHubAppConnection(vaultEnv, {
  installationId: "654321", accountLogin: "acme", repositorySelection: "selected",
  permissions: { contents: "write", pull_requests: "write" },
});
const encryptedGitHubConnection = vaultObjects.get("connections/github-app/v1.enc");

function makeInspectionPayload(state) {
  const files = state.sourceManifest.files.map((entry) => {
    const extension = entry.path.endsWith(".mjs") ? ".mjs" : entry.path.endsWith(".json") ? ".json" : ".md";
    const language = extension === ".mjs" ? "javascript" : extension === ".json" ? "json" : "markdown";
    const category = entry.path.startsWith("test/") ? "test" :
      entry.path.startsWith("docs/") ? "documentation" :
      entry.path === "package.json" ? "configuration" : "source";
    return { ...entry, sha256: "f".repeat(64), extension, language, category };
  });
  const countBy = (field) => {
    const counts = Object.create(null);
    for (const file of files) counts[file[field]] = (counts[file[field]] ?? 0) + 1;
    return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  };
  const report = {
    schemaVersion: "ngen.github-source-inspection.v1",
    workId,
    source: {
      kind: "github", owner: state.sourceProvenance.owner, repo: state.sourceProvenance.repo,
      ref: state.sourceProvenance.ref, commitSha: state.sourceProvenance.commitSha,
      treeSha: state.sourceProvenance.treeSha,
      sourceManifestDigest: state.sourceProvenance.sourceDigest,
    },
    policy: {
      readOnly: true, repositoryCodeExecuted: false, dependencyInstallAttempted: false,
      networkAccessFromContainer: false, findingsAreStaticInventoryOnly: true,
    },
    summary: {
      fileCount: files.length,
      totalBytes: files.reduce((sum, file) => sum + file.byteLength, 0),
      topLevelEntries: [...new Set(files.map((file) => file.path.split("/")[0]))].sort(),
      extensionCounts: countBy("extension"),
      languageCounts: countBy("language"),
      categoryCounts: countBy("category"),
      packageManifests: [],
      testFiles: files.filter((file) => file.category === "test").map((file) => file.path),
      configurationFiles: files.filter((file) => file.category === "configuration").map((file) => file.path),
    },
    analysis: {
      method: "bounded-static-pattern-scan.v1",
      status: "HEURISTIC_NOT_EXECUTED",
      importEdges: [],
      entrypointCandidates: files.filter((file) => ["index.mjs", "index.js", "main.mjs", "main.js", "app.mjs", "server.mjs", "cli.mjs"].includes(file.path.split("/").at(-1))).map((file) => ({ path: file.path, reasons: ["conventional-entrypoint-filename"] })),
      limitations: ["fixture only"],
    },
    files,
  };
  const reportBytes = Buffer.from(JSON.stringify(report));
  return {
    workId, sourceManifestDigest: state.sourceProvenance.sourceDigest,
    reportDigest: createHash("sha256").update(reportBytes).digest("hex"),
    report, reportBytes: reportBytes.byteLength, readOnly: true, repositoryCodeExecuted: false,
  };
}

function makeHarness({ configured = true, journalEvents = [], githubConnected = true } = {}) {
  const values = new Map();
  const evidence = new Map();
  const journalReceipts = [];
  const background = [];
  const intercepts = [];
  const exportProps = [];
  const proxiedPaths = [];
  let startOptions;
  let inactivityTimeout;
  let runtimeState = "READY";
  const alarms = [];
  let githubConnectionReady = githubConnected;
  const container = {
    images: { workRuntime: image },
    running: false,
    async interceptOutboundHttp(host, binding) { intercepts.push({ host, binding }); },
    async start(options) { startOptions = options; this.running = true; },
    async setInactivityTimeout(value) { inactivityTimeout = value; },
    getTcpPort(port) {
      assert.equal(port, 8080);
      return {
        async fetch(url, init = {}) {
          const pathname = new URL(url).pathname;
          proxiedPaths.push(pathname);
          if (pathname === "/health") return Response.json({ ready: true, workId });
          if (pathname === "/status") return Response.json({ workId, runState: runtimeState });
          if (pathname === "/source/status") {
            const state = values.get("work-state");
            return Response.json({ workId, ready: true, readOnly: true, executionEnabled: false, sourceProvenance: state.sourceProvenance, sourceManifestDigest: state.sourceProvenance.sourceDigest, fileCount: state.sourceManifest.files.length, totalBytes: state.sourceManifest.totalBytes });
          }
          if (pathname === "/source/inspect") {
            const state = values.get("work-state");
            return Response.json(makeInspectionPayload(state));
          }
          if (pathname === "/execution/prepare") {
            const payload = JSON.parse(init.body);
            return Response.json({
              workId, ready: true, executionEnabled: true,
              networkAccess: false, credentialsAccess: false,
              executionCommandIds: payload.executionCommandIds,
              verificationCommandIds: payload.verificationCommandIds,
              commandContracts: payload.commandContracts,
              providerStatus: {
                executionProvider: { id: "cloudflare.do-container", version: "1.0.0", runtimeDigest: "a".repeat(64) },
                verificationProvider: { id: "cloudflare.verification-container", version: "1.0.0", runtimeDigest: "b".repeat(64) },
              },
            });
          }
          if (pathname === "/run") {
            runtimeState = "RUNNING";
            return new Response(JSON.stringify({ accepted: true }), { status: 202 });
          }
          return Response.json({ error: "not_found" }, { status: 404 });
        },
      };
    },
  };
  const ctx = {
    container,
    exports: Object.fromEntries(["XaiGateway", "JournalGateway", "SnapshotGateway", "ExecutionGateway", "VerificationGateway", "GitHubReadGateway"].map((name) => [
      name,
      ({ props }) => {
        exportProps.push({ name, props });
        if (name === "GitHubReadGateway") return {
          async fetch(request) {
            const url = new URL(request.url);
            if (url.pathname.endsWith("/commits/main")) return Response.json({
              sha: "a".repeat(40), commit: { tree: { sha: "b".repeat(40) } },
            });
            if (url.pathname.endsWith("/git/trees/" + "b".repeat(40))) return Response.json({
              truncated: false,
              tree: [
                { type: "blob", path: "src/index.mjs", sha: "c".repeat(40), size: 12, mode: "100644" },
                { type: "blob", path: "docs/README.md", sha: "d".repeat(40), size: 8, mode: "100644" },
                { type: "blob", path: "test/index.test.mjs", sha: "f".repeat(40), size: 16, mode: "100644" },
                { type: "blob", path: "package.json", sha: "1".repeat(40), size: 20, mode: "100644" },
                { type: "blob", path: ".env", sha: "e".repeat(40), size: 3, mode: "100644" },
              ],
            });
            return Response.json({ error: "not_found" }, { status: 404 });
          },
        };
        return { fetch() {} };
      },
    ])),
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, structuredClone(value)); },
      async delete(key) { return values.delete(key); },
      async setAlarm(timestamp) { alarms.push(timestamp); },
    },
    async blockConcurrencyWhile(callback) { return callback(); },
    waitUntil(promise) { background.push(promise); },
  };
  const env = {
    NGEN_OPERATOR_TOKEN: configured ? operatorToken : undefined,
    XAI_API_KEY: configured ? xaiKey : undefined,
    NGEN_WORK_JOURNAL: configured ? {
      idFromName(name) { return name; },
      get(id) {
        return {
          async fetch(request) {
            assert.equal(await isAuthorizedInternalCapability(request, operatorToken, {
              audience: "work-journal", workId: id,
              scope: request.method === "GET" ? "journal:read" : "journal:append",
            }), true);
            if (request.method === "POST") {
              const input = await request.json();
              if (typeof input.eventId !== "string" || !input.eventId ||
                  typeof input.type !== "string" || !input.type ||
                  !input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) {
                return Response.json({ error: "invalid_journal_event" }, { status: 400 });
              }
              const event = {
                ...input, at: input.at ?? "2026-12-19T00:00:00.000Z",
                sequence: journalReceipts.length + 1,
                previousHash: journalReceipts.at(-1)?.hash ?? "GENESIS",
                hash: "9".repeat(64),
              };
              journalReceipts.push(event);
              return Response.json({ event, duplicate: false });
            }
            const after = Number(new URL(request.url).searchParams.get("after") ?? "0");
            const events = [...journalEvents, ...journalReceipts].filter((event) => event.sequence > after);
            return Response.json({
              workId: id,
              events,
              eventCount: events.length,
              lastSequence: events.at(-1)?.sequence ?? 0,
              integrity: { valid: true },
            });
          },
        };
      },
    } : undefined,
    NGEN_SNAPSHOTS: configured ? {
      async put(key, bytes) { evidence.set(key, Buffer.from(bytes)); return { key }; },
      async get(key) {
        if (key === "connections/github-app/v1.enc") return githubConnectionReady ? { async text() { return encryptedGitHubConnection; } } : null;
        const bytes = evidence.get(key);
        return bytes ? { async arrayBuffer() { return Uint8Array.from(bytes).buffer; } } : null;
      },
    } : undefined,
    NGEN_EXECUTION: configured ? {} : undefined,
    NGEN_VERIFICATION: configured ? {} : undefined,
  };
  return {
    runtime: new NgenWorkRuntime(ctx, env),
    ctx, env, values, evidence, journalReceipts, background, intercepts, exportProps, proxiedPaths,
    get startOptions() { return startOptions; },
    get inactivityTimeout() { return inactivityTimeout; },
    get alarms() { return alarms; },
    set runtimeState(value) { runtimeState = value; },
    connectGitHub() { githubConnectionReady = true; },
  };
}

function apiRequest(path, method, body, token = operatorToken) {
  return new Request(`https://work.internal${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "x-ngen-work-id": workId,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("GitHub source preparation pins the commit and persists a scoped manifest for explicit approval", async () => {
  const h = makeHarness();
  const response = await h.runtime.fetch(apiRequest("/prepare-github", "POST", {
    workId, goal: "Inspect this repository and identify a reproducible defect.",
    owner: "acme", repo: "demo", branch: "main",
    allowedPaths: ["src"], readOnlyPaths: ["docs", "test", "package.json"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
  }));
  assert.equal(response.status, 201);
  const approval = await response.json();
  assert.equal(approval.status, "AWAITING_APPROVAL");
  assert.equal(approval.source.commitSha, "a".repeat(40));
  assert.equal(approval.source.fileCount, 4);
  assert.equal(approval.scope.sourceProvenance.kind, "github");
  assert.deepEqual(approval.scope.writablePaths, ["src"]);
  assert.deepEqual(approval.scope.readOnlyPaths, ["docs", "package.json", "test"]);
  assert.equal("bridgeToken" in approval, false);
  const state = h.values.get("work-state");
  assert.equal(state.sourceManifest.files.some((file) => file.path === ".env"), false);
  assert.equal(state.sourceProvenance.sourceDigest.length, 64);
  assert.ok(h.exportProps.some((entry) => entry.name === "GitHubReadGateway" &&
    entry.props.workId === workId && entry.props.owner === "acme" && entry.props.repo === "demo"));
  const approved = await h.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: approval.approvalId, specHash: approval.specHash,
  }));
  assert.equal(approved.status, 202);
  assert.equal((await approved.json()).status, "APPROVED_STARTING");
  await Promise.all(h.background);
  assert.equal(h.values.get("work-state").status, "SOURCE_INSPECTED");
  assert.equal(h.journalReceipts.length, 1);
  assert.equal(h.journalReceipts[0].type, "source.inspection.completed");
  assert.equal(h.journalReceipts[0].payload.verification.status, "PASS");
  assert.equal(h.evidence.size, 1);
  assert.ok(h.proxiedPaths.includes("/source/inspect"));
  assert.equal(h.proxiedPaths.includes("/run"), false);
  assert.equal(h.startOptions.enableInternet, false);
  assert.equal(h.startOptions.env.NGEN_WORK_MODE, "github-source");
  assert.equal(h.startOptions.env.NGEN_SOURCE_COMMIT_SHA, "a".repeat(40));
  assert.equal(h.startOptions.env.NGEN_SOURCE_EXPECTED_DIGEST, state.sourceProvenance.sourceDigest);
  assert.equal(h.startOptions.env.NGEN_SOURCE_GOAL, "Inspect this repository and identify a reproducible defect.");
  assert.equal("NGEN_MODEL" in h.startOptions.env, false);
  assert.deepEqual(h.intercepts.map((item) => item.host), ["github.internal"]);
  assert.ok(h.exportProps.some((entry) => entry.name === "GitHubReadGateway"));
  const status = await h.runtime.fetch(apiRequest("/status", "GET"));
  const statusPayload = await status.json();
  assert.equal(statusPayload.status, "SOURCE_INSPECTED");
  assert.equal(statusPayload.source.materialized, true);
  assert.equal(statusPayload.source.inspected, true);
  assert.equal(statusPayload.source.inspection.verificationStatus, "PASS");
  assert.equal(statusPayload.source.inspection.analysis.status, "HEURISTIC_NOT_EXECUTED");
  assert.equal(statusPayload.source.inspection.analysis.method, "bounded-static-pattern-scan.v1");
  assert.equal(statusPayload.eventCount, 1);
  assert.equal(statusPayload.lastEvent, "source.inspection.completed");
  assert.equal(statusPayload.integrity.valid, true);
  assert.equal(statusPayload.source.commitSha, "a".repeat(40));
  const evidenceResponse = await h.runtime.fetch(apiRequest("/evidence", "GET"));
  assert.equal(evidenceResponse.status, 200);
  const evidencePayload = await evidenceResponse.json();
  assert.equal(evidencePayload.verification.status, "PASS");
  assert.equal(evidencePayload.report.schemaVersion, "ngen.github-source-inspection.v1");
  assert.equal(evidencePayload.reportDigest, statusPayload.source.inspection.reportDigest);

  const executionPlan = await h.runtime.fetch(apiRequest("/prepare-execution", "POST", {
    allowedPaths: ["src"],
    readOnlyPaths: ["docs", "package.json", "test"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
    executionCommandIds: ["ngen.github.node-tests"],
    verificationCommandIds: ["ngen.github.node-tests"],
  }));
  assert.equal(executionPlan.status, 201);
  const plan = await executionPlan.json();
  assert.equal(plan.status, "AWAITING_EXECUTION_APPROVAL");
  assert.equal(plan.approvalRequired, true);
  assert.deepEqual(plan.scope.executionCommands, ["ngen.github.node-tests"]);
  assert.deepEqual(plan.scope.verificationCommands, ["ngen.github.node-tests"]);
  assert.equal(plan.scope.networkAccess, false);
  assert.equal(plan.scope.credentialsAccess, false);
  assert.equal(plan.scope.githubWrites, false);
  assert.equal(plan.scope.testPolicy, "node-test-runner-no-dependency-install");
  assert.equal(plan.scope.dependencyInstallAllowed, false);
  assert.equal(plan.scope.packageManagerCommandsAllowed, false);
  assert.equal(plan.scope.verificationProviderDistinct, true);
  assert.equal(plan.scope.commandContracts.execution.definition.executable, "node");
  assert.deepEqual(plan.scope.commandContracts.execution.definition.args, ["--test"]);
  assert.equal(plan.scope.commandContracts.execution.digest.length, 64);
  assert.equal(plan.scope.commandContracts.verification.digest.length, 64);
  const duplicatePlanResponse = await h.runtime.fetch(apiRequest("/prepare-execution", "POST", {
    allowedPaths: ["src"],
    readOnlyPaths: ["docs", "package.json", "test"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
    executionCommandIds: ["ngen.github.node-tests"],
    verificationCommandIds: ["ngen.github.node-tests"],
  }));
  assert.equal(duplicatePlanResponse.status, 200);
  const duplicatePlan = await duplicatePlanResponse.json();
  assert.equal(duplicatePlan.duplicate, true);
  assert.equal(duplicatePlan.approvalId, plan.approvalId);
  assert.equal(duplicatePlan.specHash, plan.specHash);

  const wrongExecutionApproval = await h.runtime.fetch(apiRequest("/approve-execution", "POST", {
    workId, approvalId: plan.approvalId, specHash: "0".repeat(64),
  }));
  assert.equal(wrongExecutionApproval.status, 404);

  const executionApproved = await h.runtime.fetch(apiRequest("/approve-execution", "POST", {
    workId, approvalId: plan.approvalId, specHash: plan.specHash,
  }));
  assert.equal(executionApproved.status, 202);
  await Promise.all(h.background);
  assert.equal(h.values.get("work-state").status, "RUNNING");
  assert.ok(h.proxiedPaths.includes("/execution/prepare"));
  assert.ok(h.proxiedPaths.includes("/run"));
  assert.deepEqual(h.intercepts.map((item) => item.host).sort(), [
    "execution.internal", "github.internal", "journal.internal", "snapshot.internal",
    "verification.internal", "xai.internal",
  ]);
  const runningStatusResponse = await h.runtime.fetch(apiRequest("/status", "GET"));
  assert.equal(runningStatusResponse.status, 200);
  const runningStatus = await runningStatusResponse.json();
  assert.equal(runningStatus.status, "RUNNING");
  assert.equal(runningStatus.eventCount, 3);
  assert.equal(runningStatus.lastEvent, "work.execution_provider_prepared");
  assert.equal(runningStatus.integrity.valid, true);
  assert.equal(runningStatus.execution.providerStatus.identities.execution.id, "cloudflare.do-container");
  assert.equal(runningStatus.execution.providerStatus.identities.verification.id, "cloudflare.verification-container");
  const duplicateApproval = await h.runtime.fetch(apiRequest("/approve-execution", "POST", {
    workId, approvalId: plan.approvalId, specHash: plan.specHash,
  }));
  assert.equal(duplicateApproval.status, 202);
  assert.equal((await duplicateApproval.json()).duplicate, true);
  assert.equal(h.journalReceipts.length, 3);
});

test("GitHub source preparation rejects branch movement and overlapping scopes", async () => {
  const h = makeHarness();
  const invalid = await h.runtime.fetch(apiRequest("/prepare-github", "POST", {
    workId, goal: "Inspect repository.", owner: "acme", repo: "demo", branch: "main",
    commitSha: "f".repeat(40), allowedPaths: ["src"], readOnlyPaths: [],
    observePaths: ["src"], budget: { maxOperations: 2, maxDurationMs: 5000 },
  }));
  assert.equal(invalid.status, 409);
  assert.equal((await invalid.json()).error, "github_ref_commit_mismatch");

  const overlap = await h.runtime.fetch(apiRequest("/prepare-github", "POST", {
    workId, goal: "Inspect repository.", owner: "acme", repo: "demo", branch: "main",
    commitSha: "a".repeat(40), allowedPaths: ["src"], readOnlyPaths: ["src/private"],
    observePaths: ["src/index.mjs"], budget: { maxOperations: 2, maxDurationMs: 5000 },
  }));
  assert.equal(overlap.status, 400);
  assert.equal((await overlap.json()).error, "repository_scope_overlap");
});

test("Work preparation requires configured secrets and an immutable synthetic scope", async () => {
  const missing = makeHarness({ configured: false });
  const denied = await missing.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  assert.equal(denied.status, 503);
  assert.equal((await denied.json()).error, "operator_auth_not_configured");

  const h = makeHarness();
  const response = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  assert.equal(response.status, 201);
  const approval = await response.json();
  assert.equal(approval.status, "AWAITING_APPROVAL");
  assert.equal(approval.approvalRequired, true);
  assert.deepEqual(approval.scope.writablePaths, ["fixtures/security/bola-api/src"]);
  assert.deepEqual(approval.scope.readOnlyPaths, [
    "fixtures/security/bola-api/README.md",
    "fixtures/security/bola-api/probe.mjs",
    "test/security/bola-api.test.mjs",
  ]);
  assert.deepEqual(approval.scope.executionCommands, ["ngen.bola-readonly-probe"]);
  assert.deepEqual(approval.scope.verificationCommands, ["ngen.verify-node-tests"]);
  assert.equal(approval.scope.internetAccess, false);
  assert.equal(approval.scope.externalTargets, false);
  assert.equal("bridgeToken" in approval, false);
});

test("Work approval is bound to the exact spec and starts an internet-disabled Container", async () => {
  const h = makeHarness();
  const prepared = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Prove the synthetic BOLA defect and repair it.", fixtureId: "bola-api",
  }));
  const approval = await prepared.json();

  const wrong = await h.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: approval.approvalId, specHash: "0".repeat(64),
  }));
  assert.equal(wrong.status, 404);

  const accepted = await h.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: approval.approvalId, specHash: approval.specHash,
  }));
  assert.equal(accepted.status, 202);
  assert.equal((await accepted.json()).status, "APPROVED_STARTING");
  await Promise.all(h.background);

  assert.equal(h.startOptions.image, image);
  assert.equal(h.startOptions.enableInternet, false);
  assert.equal(h.startOptions.env.NGEN_WORK_ID, workId);
  assert.equal(h.startOptions.env.NGEN_WORK_FIXTURE_ID, "bola-api");
  assert.equal(h.startOptions.env.NGEN_WORK_BRIDGE_TOKEN.length, 64);
  for (const secret of ["XAI_API_KEY", "NGEN_WORK_JOURNAL_TOKEN", "NGEN_SNAPSHOT_INGEST_TOKEN", "NGEN_OPERATOR_TOKEN"]) {
    assert.equal(secret in h.startOptions.env, false);
  }
  assert.equal(h.inactivityTimeout, 5 * 60 * 1000);
  assert.deepEqual(h.intercepts.map((item) => item.host).sort(), [
    "execution.internal", "journal.internal", "snapshot.internal", "verification.internal", "xai.internal",
  ]);
  assert.equal(h.exportProps.length, 5);
  assert.ok(h.exportProps.every((item) => item.props.workId === workId && item.props.bridgeToken.length === 64));
});

test("Work stream emits only journaled events and closes on an independently recorded terminal event", async () => {
  const event = {
    sequence: 1,
    eventId: "event-completed",
    workId,
    type: "work.completed",
    at: "2026-12-19T00:00:00.000Z",
    payload: { verdict: "PASS" },
    previousHash: "GENESIS",
    hash: "b".repeat(64),
  };
  const h = makeHarness({ journalEvents: [event] });
  const prepared = await h.runtime.fetch(apiRequest("/prepare", "POST", {
    workId, goal: "Verify the synthetic fixture.", fixtureId: "bola-api",
  }));
  assert.equal(prepared.status, 201);
  const response = await h.runtime.fetch(apiRequest("/stream", "GET"));
  assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = response.body.getReader();
  let text = "";
  const decoder = new TextDecoder();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value);
  }
  assert.match(text, /event: work/);
  assert.match(text, /work\.completed/);
  assert.match(text, /event: status/);
  assert.match(text, /"verdict":"PASS"/);
});


test("Work Durable Object rearms container timeout and durable alarm after reconstruction", async () => {
  const h = makeHarness();
  h.values.set("work-state", { workId, status: "RUNNING", bridgeToken: "a".repeat(64), workSpec: { goal: "test" } });
  h.ctx.container.running = true;
  const restarted = new NgenWorkRuntime(h.ctx, h.env);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.inactivityTimeout, 5 * 60 * 1000);
  assert.equal(h.alarms.length, 1);
  assert.ok(h.alarms[0] > Date.now());
  assert.equal(typeof restarted.alarm, "function");
});

test("Work alarm keeps a running process alive and schedules the next durable check", async () => {
  const h = makeHarness();
  h.values.set("work-state", { workId, status: "RUNNING", bridgeToken: "a".repeat(64), workSpec: { goal: "test" } });
  h.runtimeState = "RUNNING";
  const runtime = new NgenWorkRuntime(h.ctx, h.env);
  h.ctx.container.running = true;
  await runtime.alarm();
  assert.equal(h.inactivityTimeout, 5 * 60 * 1000);
  assert.equal(h.alarms.length, 1);
  assert.equal(h.values.get("work-state").status, "RUNNING");
});

test("Work alarm settles only from the journal and never trusts a container PASS claim alone", async () => {
  const event = {
    sequence: 1, eventId: "event-completed", workId, type: "work.completed",
    at: "2026-12-19T00:00:00.000Z", payload: { status: "verified", verdict: "PASS" },
    previousHash: "GENESIS", hash: "c".repeat(64),
  };
  const h = makeHarness({ journalEvents: [event] });
  h.values.set("work-state", { workId, status: "RUNNING", bridgeToken: "a".repeat(64), workSpec: { goal: "test" } });
  h.runtimeState = "COMPLETED";
  const runtime = new NgenWorkRuntime(h.ctx, h.env);
  h.ctx.container.running = true;
  await runtime.alarm();
  assert.equal(h.values.get("work-state").status, "COMPLETED");
  assert.equal(h.values.get("work-state").verdict, "PASS");
  assert.equal(h.alarms.length, 0);
});

test("Work alarm reports INCONCLUSIVE when container exits without a terminal journal receipt", async () => {
  const h = makeHarness();
  h.values.set("work-state", { workId, status: "RUNNING", bridgeToken: "a".repeat(64), workSpec: { goal: "test" } });
  h.ctx.container.running = false;
  const runtime = new NgenWorkRuntime(h.ctx, h.env);
  await runtime.alarm();
  assert.equal(h.values.get("work-state").status, "OUTCOME_UNKNOWN");
  assert.equal(h.values.get("work-state").verdict, "INCONCLUSIVE");
  assert.equal(h.values.get("work-state").errorCode, "container_stopped_without_terminal_receipt");
});


test("Work Durable Object proxies read-only World snapshots only while the approved runtime is active", async () => {
  const h = makeHarness();
  h.values.set("work-state", { workId, status: "RUNNING", bridgeToken: "a".repeat(64), workSpec: { goal: "test" } });
  h.ctx.container.running = true;
  const response = await h.runtime.fetch(apiRequest("/world", "GET"));
  assert.equal(response.status, 404); // Internal container stub returns not_found after proving the route was proxied.
  assert.ok(h.proxiedPaths.includes("/world"));
  const stopped = makeHarness();
  stopped.values.set("work-state", { workId, status: "COMPLETED", bridgeToken: "a".repeat(64) });
  stopped.ctx.container.running = true;
  const denied = await stopped.runtime.fetch(apiRequest("/world", "GET"));
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).error, "work_runtime_not_running");
});

test("GitHub execution refuses zero-test snapshots and writable test suites", async () => {
  const noTests = makeHarness();
  const preparedNoTests = await noTests.runtime.fetch(apiRequest("/prepare-github", "POST", {
    workId, goal: "Inspect repository.", owner: "acme", repo: "demo", branch: "main",
    commitSha: "a".repeat(40), allowedPaths: ["src"], readOnlyPaths: ["docs"],
    observePaths: ["src/index.mjs", "docs/README.md"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
  }));
  const noTestsApproval = await preparedNoTests.json();
  await noTests.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: noTestsApproval.approvalId, specHash: noTestsApproval.specHash,
  }));
  await Promise.all(noTests.background);
  const noTestsPlan = await noTests.runtime.fetch(apiRequest("/prepare-execution", "POST", {
    allowedPaths: ["src"], readOnlyPaths: ["docs"],
    observePaths: ["src/index.mjs", "docs/README.md"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
    executionCommandIds: ["ngen.github.node-tests"],
    verificationCommandIds: ["ngen.github.node-tests"],
  }));
  assert.equal(noTestsPlan.status, 400);
  assert.equal((await noTestsPlan.json()).error, "github_node_tests_require_pinned_test_files");

  const writableTests = makeHarness();
  const preparedWritable = await writableTests.runtime.fetch(apiRequest("/prepare-github", "POST", {
    workId, goal: "Inspect repository.", owner: "acme", repo: "demo", branch: "main",
    commitSha: "a".repeat(40), allowedPaths: ["src", "test"], readOnlyPaths: ["docs", "package.json"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
  }));
  const writableApproval = await preparedWritable.json();
  await writableTests.runtime.fetch(apiRequest("/approve", "POST", {
    workId, approvalId: writableApproval.approvalId, specHash: writableApproval.specHash,
  }));
  await Promise.all(writableTests.background);
  const writablePlan = await writableTests.runtime.fetch(apiRequest("/prepare-execution", "POST", {
    allowedPaths: ["src", "test"], readOnlyPaths: ["docs", "package.json"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
    executionCommandIds: ["ngen.github.node-tests"],
    verificationCommandIds: ["ngen.github.node-tests"],
  }));
  assert.equal(writablePlan.status, 400);
  assert.equal((await writablePlan.json()).error, "github_test_files_must_be_read_only");
});


test("GitHub connection work persists a checkpoint and consumes manifest/install state only once", async () => {
  const h = makeHarness();
  const connectionWorkId = "connection-github-test-1";
  const request = (path, method, body) => new Request("https://work.internal" + path, {
    method,
    headers: {
      authorization: bridgeHeader,
      "x-ngen-work-id": connectionWorkId,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const prepared = await h.runtime.fetch(request("/prepare-connection", "POST", {
    workId: connectionWorkId, provider: "github", goal: "Connect GitHub",
  }));
  assert.equal(prepared.status, 201);
  assert.equal((await prepared.json()).status, "AWAITING_CONNECTION");

  const manifestState = {
    workId: connectionWorkId,
    nonce: "123e4567-e89b-42d3-a456-426614174000",
    stage: "manifest",
  };
  const consumed = await h.runtime.fetch(request("/consume-connection-state", "POST", manifestState));
  assert.equal(consumed.status, 200);
  const replay = await h.runtime.fetch(request("/consume-connection-state", "POST", manifestState));
  assert.equal(replay.status, 409);

  const installState = {
    workId: connectionWorkId,
    nonce: "123e4567-e89b-42d3-a456-426614174001",
    stage: "install",
  };
  assert.equal((await h.runtime.fetch(request("/consume-connection-state", "POST", installState))).status, 200);

  const completed = await h.runtime.fetch(request("/connection-complete", "POST", {
    workId: connectionWorkId,
    provider: "github",
    accountLogin: "acme",
    appSlug: "ngen-agent",
    installationId: "654321",
    repositorySelection: "selected",
  }));
  assert.equal(completed.status, 200);
  const result = await completed.json();
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.connection.accountLogin, "acme");

  const status = await h.runtime.fetch(request("/status", "GET"));
  const statusBody = await status.json();
  assert.equal(statusBody.status, "COMPLETED");
  assert.equal(statusBody.goal, "Connect GitHub");
  assert.equal(statusBody.eventCount, 2);
});


test("GitHub repository work resumes from the same durable checkpoint after App authorization", async () => {
  const h = makeHarness({ configured: true, githubConnected: false });
  const request = {
    workId,
    goal: "Inspect this repository and identify a reproducible defect.",
    owner: "acme",
    repo: "demo",
    branch: "main",
    allowedPaths: ["src"],
    readOnlyPaths: ["docs", "test", "package.json"],
    observePaths: ["src/index.mjs", "docs/README.md", "test/index.test.mjs", "package.json"],
    budget: { maxOperations: 8, maxDurationMs: 30000 },
  };
  const prepared = await h.runtime.fetch(apiRequest("/prepare-github", "POST", request));
  assert.equal(prepared.status, 202);
  const pending = await prepared.json();
  assert.equal(pending.status, "AWAITING_CONNECTION");
  assert.equal(pending.connectionRequired, true);
  assert.equal(pending.workId, workId);

  const pendingStatus = await h.runtime.fetch(apiRequest("/status", "GET"));
  const pendingBody = await pendingStatus.json();
  assert.equal(pendingBody.status, "AWAITING_CONNECTION");
  assert.equal(pendingBody.source.pending, true);
  assert.equal(pendingBody.source.owner, "acme");
  assert.equal(pendingBody.source.repo, "demo");

  h.connectGitHub();
  const completed = await h.runtime.fetch(apiRequest("/connection-complete", "POST", {
    workId,
    provider: "github",
    accountLogin: "acme",
    appSlug: "ngen-agent",
    installationId: "654321",
    repositorySelection: "selected",
  }));
  assert.equal(completed.status, 201);
  const approval = await completed.json();
  assert.equal(approval.status, "AWAITING_APPROVAL");
  assert.equal(approval.approvalRequired, true);
  assert.equal(approval.resumed, true);
  assert.equal(approval.workId, workId);
  assert.equal(approval.source.commitSha, "a".repeat(40));

  const resumedState = h.values.get("work-state");
  assert.equal(resumedState.sourceKind, "github");
  assert.equal(resumedState.status, "AWAITING_APPROVAL");
  assert.equal(resumedState.connection.accountLogin, "acme");

  const status = await h.runtime.fetch(apiRequest("/status", "GET"));
  const statusBody = await status.json();
  assert.equal(statusBody.status, "AWAITING_APPROVAL");
  assert.equal(statusBody.approvalId, approval.approvalId);
  assert.equal(statusBody.specHash, approval.specHash);
  assert.deepEqual(statusBody.scope.writablePaths, ["src"]);
  assert.deepEqual(statusBody.scope.readOnlyPaths, ["docs", "package.json", "test"]);
  assert.equal(statusBody.source.branch, "main");
  assert.equal(statusBody.source.commitSha, "a".repeat(40));
  assert.deepEqual(h.journalReceipts.map(event => event.type), ["connection.required", "connection.completed"]);
});
