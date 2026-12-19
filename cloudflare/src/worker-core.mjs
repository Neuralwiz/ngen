import { handleSnapshotStoreRequest, isAuthorizedSnapshotRequest } from "./snapshot-store.mjs";
import { NgenExecutionContainer, NgenVerificationContainer } from "./execution-container-do.mjs";
import { NgenWorkJournal } from "./work-journal-do.mjs";
import { NgenWorkRuntime } from "./work-runtime-do.mjs";
import { handleChatRequest } from "./chat-api.mjs";
import { GITHUB_CONNECTION_PUBLIC_PATHS, handleGitHubConnectionRequest } from "./github-connection-api.mjs";
import { isAuthorizedAccessRequest } from "./access-auth.mjs";
import { CHAT_HTML, CHAT_CSS, CHAT_JS } from "./chat-ui.mjs";
import { CHAT_POLISH_CSS } from "./chat-polish.mjs";
import { WEBAGENT_CONTROL_HTML, WEBAGENT_CONTROL_CSS, WEBAGENT_CONTROL_JS } from "./webagent-control-surface.mjs";
import { createInternalCapability, isAuthorizedInternalCapability } from "../work-journal-protocol.mjs";

export { NgenExecutionContainer, NgenVerificationContainer, NgenWorkJournal, NgenWorkRuntime };

const VERSION = "0.2.0-chat-console";
const WEBAGENT_CHAT_HTML = CHAT_HTML.replace('<div class="proof-card">', WEBAGENT_CONTROL_HTML + '<div class="proof-card">');

const securityHeaders = Object.freeze({
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cache-control": "no-store",
});

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...securityHeaders,
    },
  });
}

async function readBoundedJson(request, maxBytes = 8 * 1024) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError("request_too_large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new RangeError("request_too_large");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function validWorkId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
}

function exactKeys(value, expected) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}

async function authorizeOperator(request, env, ctx) {
  const authorized = typeof ctx?.accessAuth === "function"
    ? await ctx.accessAuth(request, env)
    : await isAuthorizedAccessRequest(request, env);
  if (!authorized) return json({ error: "access_session_required" }, 401);
  if (typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32) return json({ error: "internal_runtime_auth_not_configured" }, 503);
  return null;
}

function workRuntimeStub(env, workId) {
  if (!env.NGEN_WORK_RUNTIME) return null;
  return env.NGEN_WORK_RUNTIME.get(env.NGEN_WORK_RUNTIME.idFromName(workId));
}

function forwardWorkRuntime(stub, path, method, workId, operatorToken, body) {
  return stub.fetch(new Request("https://ngen.internal" + path, {
    method,
    headers: {
      authorization: "Bearer " + operatorToken,
      "x-ngen-work-id": workId,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
}


function page(version) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>NGEN — Verified Autonomous Execution</title>
<style>
:root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#080b12;color:#edf2fa}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:28px;background:radial-gradient(ellipse at 50% 0%,#17243a 0,transparent 58%),#080b12}
main{width:min(720px,100%);border:1px solid #263449;border-radius:22px;padding:clamp(26px,6vw,48px);background:linear-gradient(145deg,rgba(18,27,42,.96),rgba(10,15,24,.98));box-shadow:0 28px 90px #0008}
.mark{display:inline-flex;align-items:center;gap:10px;color:#a8c8ff;font-size:12px;letter-spacing:.18em;font-weight:700}
.dot{width:8px;height:8px;border-radius:50%;background:#76d6a5;box-shadow:0 0 16px #76d6a588}
h1{font-size:clamp(42px,8vw,64px);letter-spacing:-.065em;margin:28px 0 8px;line-height:1}
h1 span{color:#8bb7ff}p{color:#9eacc0;line-height:1.7;max-width:560px}
.rule{height:1px;background:#263449;margin:32px 0}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.item{border:1px solid #27364b;border-radius:13px;padding:15px;background:#0b111c}
.label{font-size:11px;color:#8192a9;text-transform:uppercase;letter-spacing:.12em}
.value{font-size:14px;margin-top:8px;color:#e3ebf7;font-weight:600}
.note{font-size:12px;color:#7f8ea3;margin-top:26px}
a{color:#9fc2ff;text-decoration:none}a:hover{text-decoration:underline}
@media(max-width:520px){.grid{grid-template-columns:1fr}}
</style>
</head>
<body><main>
<div class="mark"><span class="dot"></span> NGEN / CONTROL PLANE</div>
<h1>Work with<br><span>proof.</span></h1>
<p>NGEN is an evidence-first system for verified autonomous execution. Models may propose. Trusted runtime code must authorize, execute and independently verify.</p>
<div class="rule"></div>
<div class="grid">
<div class="item"><div class="label">Edge gateway</div><div class="value">Online</div></div>
<div class="item"><div class="label">Execution</div><div class="value">Disabled — not yet isolated</div></div>
<div class="item"><div class="label">Verification</div><div class="value">Local prototype only</div></div>
<div class="item"><div class="label">Evidence</div><div class="value">Remote store not configured</div></div>
</div>
<p class="note">Bootstrap endpoint · ${version} · <a href="/health">health</a> · <a href="/api/status">runtime status</a></p>
</main></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      ...securityHeaders,
    },
  });
}


async function forwardWorkJournalRequest(request, env, workId) {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const scope = request.method === "GET" ? "journal:read" : "journal:append";
  if (!await isAuthorizedInternalCapability(request, env.NGEN_OPERATOR_TOKEN, {
    audience: "worker-journal-proxy", workId, scope,
  })) return json({ error: "unauthorized" }, 401);
  if (!env.NGEN_WORK_JOURNAL) return json({ error: "work_journal_not_configured" }, 503);
  let body;
  if (request.method === "POST") {
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > 256 * 1024) return json({ error: "request_too_large" }, 413);
    body = await request.arrayBuffer();
    if (body.byteLength > 256 * 1024) return json({ error: "request_too_large" }, 413);
  }
  const id = env.NGEN_WORK_JOURNAL.idFromName(workId);
  const capability = await createInternalCapability(env.NGEN_OPERATOR_TOKEN, {
    audience: "work-journal", workId, scope,
  });
  return env.NGEN_WORK_JOURNAL.get(id).fetch(new Request("https://ngen.internal/events", {
    method: request.method,
    headers: {
      authorization: "Bearer " + capability,
      "x-ngen-work-id": workId,
      ...(request.method === "POST" ? { "content-type": "application/json" } : {}),
    },
    ...(request.method === "POST" ? { body } : {}),
  }));
}

async function forwardCancellation(request, env, role) {
  const binding = role === "verification" ? env.NGEN_VERIFICATION : env.NGEN_EXECUTION;
  if (!binding || typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32) {
    return json({ error: `${role}_provider_not_configured` }, 503);
  }
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 8_192) return json({ error: "request_too_large" }, 413);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > 8_192) return json({ error: "request_too_large" }, 413);
  let payload;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (payload?.protocolVersion !== "ngen.execution.cancel.v1" ||
        typeof payload.workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(payload.workId) ||
        typeof payload.attemptId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.attemptId)) {
      throw new Error("invalid_cancel_identity");
    }
  } catch { return json({ error: "invalid_cancel_request" }, 400); }
  if (!await isAuthorizedInternalCapability(request, env.NGEN_OPERATOR_TOKEN, {
    audience: "worker-cancel-proxy", workId: payload.workId, attemptId: payload.attemptId, scope: "provider:cancel",
  })) return json({ error: "unauthorized" }, 401);
  const id = binding.idFromName(`${payload.workId}:${payload.attemptId}`);
  const capability = await createInternalCapability(env.NGEN_OPERATOR_TOKEN, {
    audience: role === "verification" ? "verification-provider" : "execution-provider",
    workId: payload.workId, attemptId: payload.attemptId, scope: "provider:cancel",
  });
  return binding.get(id).fetch(new Request("https://ngen.internal/cancel", {
    method: "POST",
    headers: {
      authorization: "Bearer " + capability,
      "x-ngen-work-id": payload.workId,
      "x-ngen-attempt-id": payload.attemptId,
      "content-type": "application/json",
    },
    body: bytes,
  }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const version = env.CF_VERSION_METADATA?.id || VERSION;
    if (url.hostname.endsWith(".workers.dev") &&
        (url.hostname !== env.NGEN_PUBLIC_CALLBACK_HOST || !GITHUB_CONNECTION_PUBLIC_PATHS.has(url.pathname))) {
      return json({ error: "not_found" }, 404);
    }
    const githubConnectionResponse = await handleGitHubConnectionRequest(request, env, {
      authorizeOperator,
      workRuntimeStub,
      forwardWorkRuntime,
      ctx,
    });
    if (githubConnectionResponse) return githubConnectionResponse;
    const chatResponse = await handleChatRequest(request, env);
    if (chatResponse) return chatResponse;
    if (request.method === "GET" && url.pathname === "/assets/app.css") {
      return new Response(CHAT_CSS + CHAT_POLISH_CSS + WEBAGENT_CONTROL_CSS, { headers: { "content-type": "text/css; charset=utf-8", ...securityHeaders } });
    }
    if (request.method === "GET" && url.pathname === "/assets/app.js") {
      return new Response(CHAT_JS + "\n" + WEBAGENT_CONTROL_JS, { headers: { "content-type": "text/javascript; charset=utf-8", ...securityHeaders } });
    }
    // Binding presence alone is not enough: reject empty/placeholder-length
    // credentials before advertising the Work gateway as configured.
    const workRuntimeConfigured = Boolean(
      env.NGEN_WORK_RUNTIME && env.NGEN_WORK_JOURNAL && env.NGEN_SNAPSHOTS &&
      env.NGEN_EXECUTION && env.NGEN_VERIFICATION &&
      typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32 &&
      typeof env.XAI_API_KEY === "string" && env.XAI_API_KEY.length >= 16
    );

    if (url.pathname === "/api/work/prepare-github" && request.method === "POST") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let input;
      try { input = await readBoundedJson(request, 16 * 1024); }
      catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      if (!(exactKeys(input, ["goal","owner","repo","branch","commitSha","allowedPaths","readOnlyPaths","observePaths","budget"]) || exactKeys(input, ["goal","owner","repo","branch","allowedPaths","readOnlyPaths","observePaths","budget"]))) return json({ error: "invalid_github_work_request" }, 400);
      const workId = crypto.randomUUID();
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/prepare-github", "POST", workId, env.NGEN_OPERATOR_TOKEN, { ...input, workId });
    }
    if (url.pathname === "/api/work/prepare" && request.method === "POST") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let input;
      try { input = await readBoundedJson(request); }
      catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      if (!exactKeys(input, ["goal", "fixtureId"]) ||
          typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 2_000 ||
          (input.fixtureId !== undefined && input.fixtureId !== "bola-api")) {
        return json({ error: "invalid_work_request" }, 400);
      }
      const workId = crypto.randomUUID();
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/prepare", "POST", workId, env.NGEN_OPERATOR_TOKEN, {
        workId, goal: input.goal.trim(), fixtureId: "bola-api",
      });
    }

    const approveMatch = /^\/api\/work\/([^/]+)\/approve$/.exec(url.pathname);
    if (approveMatch && request.method === "POST") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(approveMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      let input;
      try { input = await readBoundedJson(request); }
      catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      if (!exactKeys(input, ["approvalId", "specHash"])) return json({ error: "invalid_approval_request" }, 400);
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/approve", "POST", workId, env.NGEN_OPERATOR_TOKEN, { ...input, workId });
    }

    const prepareExecutionMatch = /^\/api\/work\/([^/]+)\/prepare-execution$/.exec(url.pathname);
    if (prepareExecutionMatch && request.method === "POST") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(prepareExecutionMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      let body;
      try { body = await readBoundedJson(request, 16 * 1024); }
      catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      if (!exactKeys(body, ["allowedPaths", "readOnlyPaths", "observePaths", "budget", "executionCommandIds", "verificationCommandIds"])) {
        return json({ error: "invalid_github_execution_spec" }, 400);
      }
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/prepare-execution", "POST", workId, env.NGEN_OPERATOR_TOKEN, body);
    }

    const approveExecutionMatch = /^\/api\/work\/([^/]+)\/approve-execution$/.exec(url.pathname);
    if (approveExecutionMatch && request.method === "POST") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(approveExecutionMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      let body;
      try { body = await readBoundedJson(request); }
      catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      if (!exactKeys(body, ["approvalId", "specHash"])) return json({ error: "invalid_execution_approval_request" }, 400);
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/approve-execution", "POST", workId, env.NGEN_OPERATOR_TOKEN, { ...body, workId });
    }

    const workReadMatch = /^\/api\/work\/([^/]+)\/(status|events|stream|evidence)$/.exec(url.pathname);
    if (workReadMatch && request.method === "GET") {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(workReadMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      return forwardWorkRuntime(stub, "/" + workReadMatch[2], "GET", workId, env.NGEN_OPERATOR_TOKEN);
    }

    const browserSessionMatch = /^\/api\/work\/([^/]+)\/browser\/(start|status|view|handoff|resume|inspect|close)$/.exec(url.pathname);
    if (browserSessionMatch) {
      const action = browserSessionMatch[2];
      const expectedMethod = ["status", "view"].includes(action) ? "GET" : "POST";
      if (request.method !== expectedMethod) return json({ error: "method_not_allowed" }, 405);
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(browserSessionMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      const workStub = workRuntimeStub(env, workId);
      if (!workStub) return json({ error: "work_runtime_not_configured" }, 503);
      const workStatus = await forwardWorkRuntime(workStub, "/status", "GET", workId, env.NGEN_OPERATOR_TOKEN);
      if (!workStatus.ok) return workStatus;
      if (!env.NGEN_BROWSER_SESSIONS) return json({ error: "browser_session_runtime_not_configured" }, 503);
      let body;
      if (["start", "handoff", "resume", "inspect"].includes(action)) {
        try { body = await readBoundedJson(request, 8 * 1024); }
        catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      } else if (action === "close" && Number(request.headers.get("content-length") || 0) > 0) {
        return json({ error: "unexpected_close_body" }, 400);
      }
      const stub = env.NGEN_BROWSER_SESSIONS.get(env.NGEN_BROWSER_SESSIONS.idFromName(workId));
      return stub.fetch(new Request("https://ngen.internal/" + action, {
        method: expectedMethod,
        headers: {
          authorization: "Bearer " + env.NGEN_OPERATOR_TOKEN,
          "x-ngen-work-id": workId,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }));
    }

    const worldAgentMatch = /^\/api\/work\/([^/]+)\/(observe|world|agents|agents\/register|agents\/tasks|agents\/lease|agents\/settle|agents\/message)$/.exec(url.pathname);
    if (worldAgentMatch && (((worldAgentMatch[2] === "agents" || worldAgentMatch[2] === "world") && request.method === "GET") ||
        (["observe", "agents/register", "agents/tasks", "agents/lease", "agents/settle", "agents/message"].includes(worldAgentMatch[2]) && request.method === "POST"))) {
      const authError = await authorizeOperator(request, env, ctx);
      if (authError) return authError;
      let workId;
      try { workId = decodeURIComponent(worldAgentMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
      const stub = workRuntimeStub(env, workId);
      if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
      let body;
      if (request.method === "POST") {
        try { body = await readBoundedJson(request, worldAgentMatch[2] === "observe" ? 256 * 1024 : 32 * 1024); }
        catch (error) { return json({ error: error instanceof RangeError ? "request_too_large" : "invalid_json" }, error instanceof RangeError ? 413 : 400); }
      }
      return forwardWorkRuntime(stub, "/" + worldAgentMatch[2], request.method, workId, env.NGEN_OPERATOR_TOKEN, body);
    }

    const journalMatch = /^\/internal\/v1\/work-journal\/([^/]+)\/events$/.exec(url.pathname);
    if (journalMatch) {
      let workId;
      try { workId = decodeURIComponent(journalMatch[1]); }
      catch { return json({ error: "invalid_work_id" }, 400); }
      if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(workId)) return json({ error: "invalid_work_id" }, 400);
      return forwardWorkJournalRequest(request, env, workId);
    }
    if (url.pathname === "/internal/v1/executions/cancel" && request.method === "POST") {
      return forwardCancellation(request, env, "execution");
    }
    if (url.pathname === "/internal/v1/verifications/cancel" && request.method === "POST") {
      return forwardCancellation(request, env, "verification");
    }
    if (url.pathname === "/internal/v1/executions/runtime" && request.method === "GET") {
      if (!await isAuthorizedSnapshotRequest(request, env)) return json({ error: "unauthorized" }, 401);
      if (!env.NGEN_EXECUTION) return json({ error: "execution_provider_not_configured" }, 503);
      const id = env.NGEN_EXECUTION.idFromName("ngen-runtime-metadata");
      return env.NGEN_EXECUTION.get(id).fetch(new Request("https://ngen.internal/runtime", {
        method: "GET",
        headers: request.headers,
      }));
    }


    if (url.pathname === "/internal/v1/verifications/runtime" && request.method === "GET") {
      if (!await isAuthorizedSnapshotRequest(request, env)) return json({ error: "unauthorized" }, 401);
      if (!env.NGEN_VERIFICATION) return json({ error: "verification_provider_not_configured" }, 503);
      const id = env.NGEN_VERIFICATION.idFromName("ngen-verifier-runtime-metadata");
      return env.NGEN_VERIFICATION.get(id).fetch(new Request("https://ngen.internal/runtime", {
        method: "GET", headers: request.headers,
      }));
    }

    if (url.pathname === "/internal/v1/verifications" && request.method === "POST") {
      if (!await isAuthorizedSnapshotRequest(request, env)) return json({ error: "unauthorized" }, 401);
      if (!env.NGEN_VERIFICATION) return json({ error: "verification_provider_not_configured" }, 503);
      const declared = Number(request.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 32_768) return json({ error: "request_too_large" }, 413);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 32_768) return json({ error: "request_too_large" }, 413);
      let identity;
      try {
        const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        if (typeof payload?.workId !== "string" || typeof payload?.attemptId !== "string") throw new Error("invalid_identity");
        identity = `${payload.workId}:${payload.attemptId}`;
      } catch { return json({ error: "invalid_verification_request" }, 400); }
      const id = env.NGEN_VERIFICATION.idFromName(identity);
      return env.NGEN_VERIFICATION.get(id).fetch(new Request("https://ngen.internal/run", {
        method: "POST", headers: request.headers, body: bytes,
      }));
    }

    if (url.pathname === "/internal/v1/executions" && request.method === "POST") {
      if (!await isAuthorizedSnapshotRequest(request, env)) return json({ error: "unauthorized" }, 401);
      if (!env.NGEN_EXECUTION) return json({ error: "execution_provider_not_configured" }, 503);
      const declared = Number(request.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 32_768) return json({ error: "request_too_large" }, 413);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 32_768) return json({ error: "request_too_large" }, 413);
      let identity;
      try {
        const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        if (typeof payload?.workId !== "string" || typeof payload?.attemptId !== "string") throw new Error("invalid_identity");
        identity = `${payload.workId}:${payload.attemptId}`;
      } catch { return json({ error: "invalid_execution_request" }, 400); }
      const id = env.NGEN_EXECUTION.idFromName(identity);
      return env.NGEN_EXECUTION.get(id).fetch(new Request("https://ngen.internal/run", {
        method: "POST",
        headers: request.headers,
        body: bytes,
      }));
    }

    const snapshotResponse = await handleSnapshotStoreRequest(request, env);
    if (snapshotResponse) return snapshotResponse;

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "method_not_allowed" }, 405);
    }

    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "ngen",
        version,
        state: "edge-online",
        executionEnabled: workRuntimeConfigured,
      });
    }

    if (url.pathname === "/api/status") {
      return json({
        service: "NGEN",
        version,
        architecture: "approval-gated-work-runtime",
        model: {
          provider: "xai",
          configured: typeof env.XAI_API_KEY === "string" && env.XAI_API_KEY.length > 0,
          operatorAuthConfigured: typeof env.NGEN_OPERATOR_TOKEN === "string" && env.NGEN_OPERATOR_TOKEN.length >= 32,
          executionToolsConnected: false,
        },
        planes: {
          control: "edge-bootstrap-online",
          execution: env.NGEN_EXECUTION ? "container-provider-configured" : "not-configured",
          verification: env.NGEN_VERIFICATION ? "container-provider-configured" : "local-prototype",
          workKernel: workRuntimeConfigured
            ? "approval-gated-container-runtime-configured"
            : env.NGEN_WORK_RUNTIME
              ? "container-runtime-awaiting-secrets-or-bindings"
              : "not-configured",
          journal: env.NGEN_WORK_JOURNAL && env.NGEN_OPERATOR_TOKEN ? "durable-object-sqlite-configured" : "not-configured",
          evidence: env.NGEN_SNAPSHOTS && env.NGEN_OPERATOR_TOKEN ? "r2-snapshot-staging-configured" : "remote-store-not-configured",
        },
        safety: {
          untrustedRepositoryExecution: "blocked",
          remoteSandbox: env.NGEN_EXECUTION && env.NGEN_VERIFICATION
            ? "separate-execution-and-verification-containers"
            : "not-configured",
          productionMutations: "not-enabled",
        },
      });
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return request.method === "HEAD"
        ? new Response(null, { headers: { "content-type": "text/html; charset=utf-8", ...securityHeaders } })
        : new Response(WEBAGENT_CHAT_HTML, { headers: { "content-type": "text/html; charset=utf-8", ...securityHeaders } });
    }

    return json({ error: "not_found" }, 404);
  },
};
