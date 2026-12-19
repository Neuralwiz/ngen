import { handleSnapshotStoreRequest, snapshotCapabilityScope } from "./snapshot-store.mjs";
import { createInternalCapability, isAuthorizedGatewayRequest } from "../work-journal-protocol.mjs";
import { XAI_DECISION_DEFAULT_MODEL, XAI_DECISION_SYSTEM_PROMPT } from "../../kernel/xai-decision-adapter.mjs";

export const INTERNAL_GATEWAY_HOSTS = Object.freeze({
  xai: "xai.internal",
  execution: "execution.internal",
  verification: "verification.internal",
  snapshot: "snapshot.internal",
  journal: "journal.internal",
  github: "github.internal",
});

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const validAttemptId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const exactKeys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...expected].sort().join(",");

async function readBoundedBytes(request, maxBytes) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError("request_too_large");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* stream is discarded */ }
        throw new RangeError("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream already cancelled */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function parseJson(bytes) {
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new TypeError("invalid_json"); }
}

function internalRequest(path, method, headers, body) {
  return new Request(`https://ngen.internal${path}`, {
    method,
    headers,
    ...(method === "GET" || method === "HEAD" ? {} : { body }),
  });
}

class InternalGatewayBase {
  constructor(ctx, env, fetchImpl = globalThis.fetch) {
    this.ctx = ctx;
    this.env = env;
    this.props = ctx?.props ?? {};
    this.fetchImpl = fetchImpl;
  }

  async authorize(request) {
    if (typeof this.props.bridgeToken !== "string" || this.props.bridgeToken.length < 32) return false;
    return isAuthorizedGatewayRequest(request, this.props.bridgeToken);
  }

  workScopeMatches(workId) {
    return validWorkId(this.props.workId) && this.props.workId === workId;
  }
}

export class XaiGateway extends InternalGatewayBase {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== INTERNAL_GATEWAY_HOSTS.xai || url.pathname !== "/v1/chat/completions" || url.search) {
      return json({ error: "not_found" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!await this.authorize(request)) return json({ error: "unauthorized" }, 401);
    if (typeof this.env.XAI_API_KEY !== "string" || this.env.XAI_API_KEY.length < 16) {
      return json({ error: "xai_provider_not_configured" }, 503);
    }

    let body;
    let bytes;
    try {
      bytes = await readBoundedBytes(request, 64 * 1024);
      body = parseJson(bytes);
    } catch (error) {
      return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_request" }, error instanceof RangeError ? 413 : 400);
    }
    const model = this.props.model ?? XAI_DECISION_DEFAULT_MODEL;
    if (!exactKeys(body, ["model", "stream", "temperature", "max_tokens", "response_format", "messages"]) ||
        body.model !== model || body.stream !== false || body.temperature !== 0.1 ||
        !Number.isSafeInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > 1_200 ||
        !exactKeys(body.response_format, ["type"]) || body.response_format.type !== "json_object" ||
        !Array.isArray(body.messages) || body.messages.length !== 2 ||
        !exactKeys(body.messages[0], ["role", "content"]) || body.messages[0].role !== "system" ||
        body.messages[0].content !== XAI_DECISION_SYSTEM_PROMPT ||
        !exactKeys(body.messages[1], ["role", "content"]) || body.messages[1].role !== "user" ||
        typeof body.messages[1].content !== "string" || body.messages[1].content.length > 52_000) {
      return json({ error: "xai_decision_request_rejected" }, 400);
    }
    const contextPrefix = "Evaluate this bounded NGEN Work state and return one permitted decision JSON object:\n";
    if (!body.messages[1].content.startsWith(contextPrefix)) return json({ error: "xai_decision_context_rejected" }, 400);
    let context;
    try { context = JSON.parse(body.messages[1].content.slice(contextPrefix.length)); }
    catch { return json({ error: "xai_decision_context_rejected" }, 400); }
    if (!exactKeys(context, ["stateSummary", "recentEvidence", "allowedCapabilities"]) ||
        !context.stateSummary || typeof context.stateSummary !== "object" || Array.isArray(context.stateSummary) ||
        !this.workScopeMatches(context.stateSummary.workId) ||
        typeof context.stateSummary.goal !== "string" || context.stateSummary.goal.length > 2_000 ||
        !Number.isSafeInteger(context.stateSummary.attempt) || context.stateSummary.attempt < 1 ||
        !Array.isArray(context.recentEvidence) || context.recentEvidence.length > 128 ||
        !Array.isArray(context.allowedCapabilities) ||
        !context.allowedCapabilities.every((capability) => ["fs.patch_cas", "exec.run_allowlisted"].includes(capability)) ||
        new Set(context.allowedCapabilities).size !== context.allowedCapabilities.length) {
      return json({ error: "xai_decision_context_rejected" }, 400);
    }

    let upstream;
    try {
      upstream = await this.fetchImpl("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.env.XAI_API_KEY}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: bytes,
        redirect: "manual",
      });
    } catch {
      return json({ error: "xai_upstream_unavailable" }, 502);
    }
    if (upstream.status >= 300 && upstream.status < 400) return json({ error: "xai_redirect_blocked" }, 502);
    if (!upstream.ok) return json({ error: "xai_upstream_error" }, upstream.status);
    if (!upstream.headers.get("content-type")?.includes("application/json")) {
      return json({ error: "xai_invalid_content_type" }, 502);
    }
    try {
      const responseBytes = await readBoundedBytes(upstream, 16 * 1024);
      return new Response(responseBytes, {
        status: upstream.status,
        headers: { ...JSON_HEADERS, "content-type": "application/json; charset=utf-8" },
      });
    } catch {
      return json({ error: "xai_response_too_large_or_invalid" }, 502);
    }
  }
}

export class JournalGateway extends InternalGatewayBase {
  async fetch(request) {
    const url = new URL(request.url);
    const match = /^\/internal\/v1\/work-journal\/([^/]+)\/events$/.exec(url.pathname);
    if (url.hostname !== INTERNAL_GATEWAY_HOSTS.journal || !match || url.search) return json({ error: "not_found" }, 404);
    if (request.method !== "GET" && request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!await this.authorize(request)) return json({ error: "unauthorized" }, 401);
    let workId;
    try { workId = decodeURIComponent(match[1]); } catch { return json({ error: "invalid_work_id" }, 400); }
    if (!this.workScopeMatches(workId) || request.headers.get("x-ngen-work-id") !== workId) {
      return json({ error: "work_scope_mismatch" }, 403);
    }
    if (!this.env.NGEN_WORK_JOURNAL || typeof this.env.NGEN_OPERATOR_TOKEN !== "string" ||
        this.env.NGEN_OPERATOR_TOKEN.length < 32) return json({ error: "work_journal_not_configured" }, 503);
    let body;
    if (request.method === "POST") {
      try {
        body = await readBoundedBytes(request, 256 * 1024);
        const payload = parseJson(body);
        if (payload.workId !== workId) return json({ error: "work_scope_mismatch" }, 403);
      } catch (error) {
        return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_request" }, error instanceof RangeError ? 413 : 400);
      }
    }
    const id = this.env.NGEN_WORK_JOURNAL.idFromName(workId);
    const capability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
      audience: "work-journal", workId,
      scope: request.method === "GET" ? "journal:read" : "journal:append",
    });
    return this.env.NGEN_WORK_JOURNAL.get(id).fetch(internalRequest("/events", request.method, {
      authorization: `Bearer ${capability}`,
      "x-ngen-work-id": workId,
      ...(request.method === "POST" ? { "content-type": "application/json" } : {}),
    }, body));
  }
}

export class SnapshotGateway extends InternalGatewayBase {
  constructor(ctx, env, fetchImpl = globalThis.fetch, snapshotHandler = handleSnapshotStoreRequest) {
    super(ctx, env, fetchImpl);
    this.snapshotHandler = snapshotHandler;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== INTERNAL_GATEWAY_HOSTS.snapshot ||
        (url.pathname !== "/internal/v1/snapshots" && !url.pathname.startsWith("/internal/v1/snapshots/")) || url.search) {
      return json({ error: "not_found" }, 404);
    }
    if (!["GET", "POST", "PUT"].includes(request.method)) return json({ error: "method_not_allowed" }, 405);
    if (!await this.authorize(request)) return json({ error: "unauthorized" }, 401);
    if (!this.env.NGEN_SNAPSHOTS || typeof this.env.NGEN_OPERATOR_TOKEN !== "string" ||
        this.env.NGEN_OPERATOR_TOKEN.length < 32) return json({ error: "snapshot_store_not_configured" }, 503);

    let body;
    let workId = request.headers.get("x-ngen-work-id");
    let attemptId = request.headers.get("x-ngen-attempt-id");
    if (request.method === "POST" && url.pathname === "/internal/v1/snapshots") {
      try {
        body = await readBoundedBytes(request, 2 * 1024 * 1024 + 16_384);
        const reservation = parseJson(body);
        workId = reservation.workId;
        attemptId = reservation.attemptId;
      } catch (error) {
        return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_reservation" }, error instanceof RangeError ? 413 : 400);
      }
    }
    if (!this.workScopeMatches(workId) || !validAttemptId(attemptId)) return json({ error: "work_scope_mismatch" }, 403);

    if (body === undefined && request.method !== "GET") {
      try { body = await readBoundedBytes(request, 1_048_576 + 16_384); }
      catch (error) { return json({ error: "request_too_large" }, 413); }
    }
    const headers = new Headers(request.headers);
    headers.set("x-ngen-work-id", workId);
    headers.set("x-ngen-attempt-id", attemptId);
    const scope = snapshotCapabilityScope(new Request(url, { method: request.method, headers }));
    if (!scope) return json({ error: "snapshot_route_scope_invalid" }, 404);
    const capability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
      audience: "snapshot-store", workId, attemptId, scope,
    });
    headers.set("authorization", `Bearer ${capability}`);
    const internal = internalRequest(url.pathname + url.search, request.method, headers, body);
    const response = await this.snapshotHandler(internal, this.env);
    return response ?? json({ error: "not_found" }, 404);
  }
}

async function forwardProviderRequest(request, env, props, role) {
  const host = role === "verification" ? INTERNAL_GATEWAY_HOSTS.verification : INTERNAL_GATEWAY_HOSTS.execution;
  const prefix = role === "verification" ? "/internal/v1/verifications" : "/internal/v1/executions";
  const url = new URL(request.url);
  if (url.hostname !== host || url.search) return json({ error: "not_found" }, 404);
  if (!await isAuthorizedGatewayRequest(request, props?.bridgeToken)) return json({ error: "unauthorized" }, 401);
  const binding = role === "verification" ? env.NGEN_VERIFICATION : env.NGEN_EXECUTION;
  if (!binding || typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32) {
    return json({ error: `${role}_provider_not_configured` }, 503);
  }

  let method;
  let targetPath;
  let id;
  let body;
  let workId;
  let attemptId;
  let capabilityScope;
  if (request.method === "GET" && url.pathname === prefix + "/runtime") {
    method = "GET";
    targetPath = "/runtime";
    workId = role === "verification" ? "ngen-verifier-runtime-metadata" : "ngen-runtime-metadata";
    capabilityScope = "provider:runtime";
    id = binding.idFromName(workId);
  } else if (request.method === "POST" &&
      (url.pathname === prefix || url.pathname === prefix + "/cancel")) {
    try {
      body = await readBoundedBytes(request, 32 * 1024);
      const payload = parseJson(body);
      if (!validWorkId(payload.workId) || payload.workId !== props?.workId || !validAttemptId(payload.attemptId)) {
        return json({ error: "work_scope_mismatch" }, 403);
      }
      if (url.pathname === prefix + "/cancel" &&
          (payload.protocolVersion !== "ngen.execution.cancel.v1" ||
           !Number.isSafeInteger(payload.executionAttempt) || payload.executionAttempt < 1 ||
           typeof payload.reason !== "string" || !payload.reason.trim() || payload.reason.length > 256)) {
        return json({ error: "invalid_cancel_request" }, 400);
      }
      method = "POST";
      targetPath = url.pathname.endsWith("/cancel") ? "/cancel" : "/run";
      workId = payload.workId;
      attemptId = payload.attemptId;
      capabilityScope = targetPath === "/cancel" ? "provider:cancel" : "provider:run";
      id = binding.idFromName(`${payload.workId}:${payload.attemptId}`);
    } catch (error) {
      return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_provider_request" }, error instanceof RangeError ? 413 : 400);
    }
  } else {
    return json({ error: "not_found" }, 404);
  }

  const capability = await createInternalCapability(env.NGEN_OPERATOR_TOKEN, {
    audience: role === "verification" ? "verification-provider" : "execution-provider",
    workId, ...(attemptId ? { attemptId } : {}), scope: capabilityScope,
  });
  return binding.get(id).fetch(internalRequest(targetPath, method, {
    authorization: `Bearer ${capability}`,
    "x-ngen-work-id": workId,
    ...(attemptId ? { "x-ngen-attempt-id": attemptId } : {}),
    ...(method === "POST" ? { "content-type": "application/json" } : {}),
  }, body));
}

export class ExecutionGateway extends InternalGatewayBase {
  fetch(request) { return forwardProviderRequest(request, this.env, this.props, "execution"); }
}

export class VerificationGateway extends InternalGatewayBase {
  fetch(request) { return forwardProviderRequest(request, this.env, this.props, "verification"); }
}
