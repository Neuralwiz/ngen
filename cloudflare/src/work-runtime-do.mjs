import {
  canonicalJson,
  isAuthorizedGatewayRequest,
  sha256Hex,
} from "../work-journal-protocol.mjs";
import { INTERNAL_GATEWAY_HOSTS } from "./internal-gateways.mjs";
import { XAI_DECISION_DEFAULT_MODEL } from "../../kernel/xai-decision-adapter.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const WORK_HEARTBEAT_MS = 60 * 1000;
const validApprovalId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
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
    fixture: {
      id: state.fixtureId,
      label: "Synthetic BOLA / IDOR API",
      target: "in-memory test fixture only",
    },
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
  if (typeof env.NGEN_WORK_JOURNAL_TOKEN !== "string" || env.NGEN_WORK_JOURNAL_TOKEN.length < 32) missing.push("NGEN_WORK_JOURNAL_TOKEN");
  if (typeof env.NGEN_SNAPSHOT_INGEST_TOKEN !== "string" || env.NGEN_SNAPSHOT_INGEST_TOKEN.length < 32) missing.push("NGEN_SNAPSHOT_INGEST_TOKEN");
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
    if (!["/prepare", "/approve", "/status", "/events", "/stream", "/observe", "/world", "/agents", "/agents/register", "/agents/tasks", "/agents/lease", "/agents/settle", "/agents/message"].includes(url.pathname)) {
      return json({ error: "not_found" }, 404);
    }
    if (url.search) return json({ error: "unexpected_query" }, 400);
    if (typeof this.env.NGEN_OPERATOR_TOKEN !== "string" || this.env.NGEN_OPERATOR_TOKEN.length < 32) {
      return json({ error: "operator_auth_not_configured" }, 503);
    }
    if (!await isAuthorizedGatewayRequest(request, this.env.NGEN_OPERATOR_TOKEN)) {
      return json({ error: "unauthorized" }, 401);
    }
    if (url.pathname !== "/prepare") {
      const state = await this.ctx.storage.get("work-state");
      if (!state) return json({ error: "work_not_found" }, 404);
      if (request.headers.get("x-ngen-work-id") !== state.workId) return json({ error: "work_scope_mismatch" }, 403);
    }

    if (url.pathname === "/prepare" && request.method === "POST") return this.prepare(request);
    if (url.pathname === "/approve" && request.method === "POST") return this.approve(request);
    if (url.pathname === "/status" && request.method === "GET") return this.status();
    if (url.pathname === "/events" && request.method === "GET") return this.events();
    if (url.pathname === "/stream" && request.method === "GET") return this.stream();
    if ((url.pathname === "/agents" || url.pathname === "/world") && request.method === "GET") return this.proxyRuntime(request);
    if (["/observe", "/agents/register", "/agents/tasks", "/agents/lease", "/agents/settle", "/agents/message"].includes(url.pathname) && request.method === "POST") return this.proxyRuntime(request);
    return json({ error: "method_not_allowed" }, 405);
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
      const missing = missingRuntimeConfiguration(this.env, this.ctx);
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
    try {
      const container = this.ctx.container;
      const image = container?.images?.workRuntime;
      if (!image || !/@sha256:[a-f0-9]{64}$/i.test(String(image))) throw new Error("work_runtime_image_not_pinned");
      const props = { workId: state.workId, bridgeToken: state.bridgeToken, model: XAI_DECISION_DEFAULT_MODEL };
      const bindings = [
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
            NGEN_WORK_FIXTURE_ID: state.fixtureId,
            NGEN_MODEL: XAI_DECISION_DEFAULT_MODEL,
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
      if (nodeStatus.runState !== "READY") {
        await this.updateState({ status: "RUNNING", startedAt: state.startedAt ?? new Date().toISOString() });
        return;
      }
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
        status: "START_FAILED",
        errorCode: typeof error?.message === "string" ? error.message.slice(0, 80) : "work_runtime_start_failed",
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
    if (!this.env.NGEN_WORK_JOURNAL || typeof this.env.NGEN_WORK_JOURNAL_TOKEN !== "string") {
      throw new Error("work_journal_not_configured");
    }
    const id = this.env.NGEN_WORK_JOURNAL.idFromName(state.workId);
    const response = await this.env.NGEN_WORK_JOURNAL.get(id).fetch(new Request(
      `https://ngen.internal/events?after=${after}`,
      {
        headers: {
          authorization: `Bearer ${this.env.NGEN_WORK_JOURNAL_TOKEN}`,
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

  async status() {
    const state = await this.ctx.storage.get("work-state");
    if (!state) return json({ error: "work_not_found" }, 404);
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
