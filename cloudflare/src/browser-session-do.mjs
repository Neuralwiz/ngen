import { createInternalCapability, isAuthorizedGatewayRequest } from "../work-journal-protocol.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const validHost = (value) => typeof value === "string" &&
  value.length <= 253 &&
  !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value);
const validAllowedHost = (value) => {
  const host = typeof value === "string" && value.startsWith("*.") ? value.slice(2) : value;
  return validHost(host);
};
const hostMatches = (hostname, allowed) => allowed.some((entry) =>
  entry.startsWith("*.") ? hostname.endsWith("." + entry.slice(2)) : hostname === entry);
const exactKeys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...expected].sort().join(",");
const nowIso = () => new Date().toISOString();

async function readJson(request, maxBytes = 8 * 1024) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError("request_too_large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new RangeError("request_too_large");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export function normalizeBrowserSessionStart(input) {
  if (!exactKeys(input, ["url", "allowedDomains", "instructions"])) {
    throw new TypeError("invalid_browser_start");
  }
  if (typeof input.url !== "string" || input.url.length > 2_048) throw new TypeError("invalid_browser_url");
  let url;
  try { url = new URL(input.url); } catch { throw new TypeError("invalid_browser_url"); }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !validHost(url.hostname) || url.hostname === "localhost" ||
      url.hostname.endsWith(".local") || url.hostname.endsWith(".internal")) {
    throw new TypeError("browser_url_must_be_public_https");
  }
  const supplied = input.allowedDomains ?? [url.hostname];
  if (!Array.isArray(supplied) || supplied.length < 1 || supplied.length > 50) {
    throw new TypeError("invalid_browser_allowlist");
  }
  const allowedDomains = [...new Set(supplied.map((entry) => String(entry).toLowerCase().replace(/\.$/, "")))];
  if (!allowedDomains.every(validAllowedHost) || !hostMatches(url.hostname, allowedDomains)) {
    throw new TypeError("browser_url_outside_allowlist");
  }
  if (typeof input.instructions !== "string" || !input.instructions.trim() || input.instructions.length > 500) {
    throw new TypeError("invalid_browser_instructions");
  }
  return Object.freeze({
    url: url.toString(),
    hostname: url.hostname.toLowerCase(),
    origin: url.origin,
    allowedDomains,
    instructions: input.instructions.trim(),
  });
}

function publicState(state, target = null) {
  if (!state) return { available: true, state: "IDLE", message: "No browser session is attached to this Work." };
  return {
    available: true,
    state: state.state,
    hostname: state.hostname,
    origin: state.origin,
    targetTitle: typeof target?.title === "string" ? target.title.slice(0, 180) : null,
    targetOrigin: typeof target?.url === "string" ? (() => { try { return new URL(target.url).origin; } catch { return null; } })() : null,
    startedAt: state.startedAt,
    handoffRequestedAt: state.handoffRequestedAt ?? null,
    operatorReturnedAt: state.operatorReturnedAt ?? null,
    operatorOutcome: state.operatorOutcome ?? null,
    verification: state.verification ?? "not_started",
    lastError: state.lastError ?? null,
  };
}

export class NgenBrowserSession {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async appendJournal(workId, type, payload) {
    if (!this.env.NGEN_WORK_JOURNAL || typeof this.env.NGEN_OPERATOR_TOKEN !== "string" ||
        this.env.NGEN_OPERATOR_TOKEN.length < 32) {
      throw new Error("browser_journal_not_configured");
    }
    const capability = await createInternalCapability(this.env.NGEN_OPERATOR_TOKEN, {
      audience: "work-journal", workId, scope: "journal:append",
    });
    const stub = this.env.NGEN_WORK_JOURNAL.get(this.env.NGEN_WORK_JOURNAL.idFromName(workId));
    const response = await stub.fetch(new Request("https://ngen.internal/events", {
      method: "POST",
      headers: {
        authorization: "Bearer " + capability,
        "x-ngen-work-id": workId,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        eventId: "browser-" + crypto.randomUUID(),
        workId,
        type,
        at: nowIso(),
        payload,
      }),
    }));
    if (!response.ok) throw new Error("browser_journal_append_failed");
    return response.json();
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (!["/start", "/status", "/view", "/handoff", "/resume", "/inspect", "/close"].includes(url.pathname) ||
        url.search || (["/status", "/view"].includes(url.pathname) ? request.method !== "GET" : request.method !== "POST")) {
      return json({ error: "not_found_or_method_not_allowed" }, 404);
    }
    if (typeof this.env.NGEN_OPERATOR_TOKEN !== "string" || this.env.NGEN_OPERATOR_TOKEN.length < 32 ||
        !await isAuthorizedGatewayRequest(request, this.env.NGEN_OPERATOR_TOKEN)) {
      return json({ error: "unauthorized" }, 401);
    }
    const workId = request.headers.get("x-ngen-work-id");
    if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
    if (!this.env.NGEN_BROWSER) return json({ error: "browser_run_not_configured" }, 503);
    if (request.method === "POST" && url.pathname !== "/close") {
      try {
        const input = await readJson(request);
        if (url.pathname === "/start") return this.start(workId, input);
        if (url.pathname === "/inspect") return this.inspect(workId, input);
        if (url.pathname === "/handoff") return this.handoff(workId, input);
        if (url.pathname === "/resume") return this.resume(workId, input);
      } catch (error) {
        const status = error instanceof RangeError ? 413 :
          error instanceof SyntaxError || error instanceof TypeError ? 400 : 503;
        return json({ error: String(error?.message ?? "browser_request_failed").slice(0, 96) }, status);
      }
    }
    if (url.pathname === "/close" && request.method === "POST") return this.close(workId);
    if (url.pathname === "/status" && request.method === "GET") return this.status(workId);
    if (url.pathname === "/view" && request.method === "GET") return this.view(workId);
    return json({ error: "method_not_allowed" }, 405);
  }

  async start(workId, input) {
    let spec;
    try { spec = normalizeBrowserSessionStart(input); }
    catch (error) { return json({ error: error.message }, 400); }
    const existing = await this.ctx.storage.get("browser-session");
    if (existing && existing.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (existing && !["CLOSED", "EXPIRED", "FAILED"].includes(existing.state)) {
      return json({ error: "browser_session_already_active", state: existing.state }, 409);
    }
    let session;
    try {
      session = await this.env.NGEN_BROWSER.acquire({
        keepAlive: 600_000,
        targets: true,
        guardrails: { allowedDomains: spec.allowedDomains },
      });
      if (!session?.sessionId) throw new Error("browser_session_id_missing");
      const target = await this.env.NGEN_BROWSER.devtools.newTarget(session.sessionId, spec.url);
      if (!target?.id) throw new Error("browser_target_missing");
      const state = {
        workId,
        sessionId: session.sessionId,
        targetId: target.id,
        hostname: spec.hostname,
        origin: spec.origin,
        allowedDomains: spec.allowedDomains,
        state: "RUNNING",
        startedAt: nowIso(),
        expiresAt: Date.now() + 600_000,
        verification: "not_started",
      };
      await this.ctx.storage.put("browser-session", state);
      try {
        await this.appendJournal(workId, "browser.session.started", {
          provider: "cloudflare.browser-run",
          hostname: spec.hostname,
          allowedDomains: spec.allowedDomains,
          guardrails: "enforced",
        });
      } catch (error) {
        await this.env.NGEN_BROWSER.closeSession(session.sessionId).catch(() => null);
        await this.ctx.storage.put("browser-session", { ...state, sessionId: null, state: "FAILED", lastError: "journal_unavailable" });
        throw error;
      }
      const liveView = await this.liveView(session.sessionId, target.id);
      return json({ ...publicState(state, target), liveViewUrl: liveView, expiresAt: state.expiresAt });
    } catch (error) {
      if (session?.sessionId) {
        try { await this.env.NGEN_BROWSER.closeSession(session.sessionId); } catch { /* fail closed; no ID is exposed */ }
        const stored = await this.ctx.storage.get("browser-session");
        if (stored?.sessionId === session.sessionId) {
          const failed = { ...stored, sessionId: null, state: "FAILED", lastError: "browser_start_failed" };
          await this.ctx.storage.put("browser-session", failed);
          try {
            await this.appendJournal(workId, "browser.session.failed", {
              provider: "cloudflare.browser-run",
              hostname: stored.hostname,
              reason: "live_view_or_start_failed",
            });
          } catch { /* a failed journal must never be replaced with a success claim */ }
        }
      }
      return json({ error: String(error?.message ?? "browser_start_failed").slice(0, 96) }, 503);
    }
  }

  async liveView(sessionId, targetId) {
    const view = await this.env.NGEN_BROWSER.getLiveView(sessionId, {
      targetId,
      mode: "tab",
      expiresInMs: 300_000,
    });
    if (typeof view?.devtoolsFrontendUrl !== "string" ||
        !view.devtoolsFrontendUrl.startsWith("https://live.browser.run/")) {
      throw new Error("browser_live_view_unavailable");
    }
    return view.devtoolsFrontendUrl;
  }

  async readTarget(state) {
    const session = await this.env.NGEN_BROWSER.getSession(state.sessionId);
    if (!session) return null;
    return this.env.NGEN_BROWSER.devtools.getTarget(state.sessionId, state.targetId);
  }

  async runPageCdp(state, command, params = {}) {
    const code = command === "Cloudflare.handoff"
      ? `async ({ page }) => {
          const cdp = await page.context().newCDPSession(page);
          try { return await cdp.send("Cloudflare.handoff", { instructions: ${JSON.stringify(params.instructions)}, timeout: 600000 }); }
          finally { await cdp.detach(); }
        }`
      : `async ({ page }) => {
          const cdp = await page.context().newCDPSession(page);
          try { return await cdp.send("Cloudflare.getHandoffState"); }
          finally { await cdp.detach(); }
        }`;
    const response = await this.env.NGEN_BROWSER.script(code, {
      sessionId: state.sessionId,
      targetId: state.targetId,
      library: "playwright",
      timeout: 15_000,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success || !payload.result || typeof payload.result !== "object") {
      throw new Error("browser_handoff_protocol_failed");
    }
    return payload.result;
  }

  async status(workId) {
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state) return json(publicState(null));
    try {
      const target = await this.readTarget(state);
      if (!target) {
        const expired = { ...state, state: "EXPIRED", sessionId: null, verification: "not_started" };
        await this.ctx.storage.put("browser-session", expired);
        return json(publicState(expired));
      }
      return json(publicState(state, target));
    } catch {
      return json({ ...publicState(state), state: "UNKNOWN", lastError: "browser_status_unavailable" }, 503);
    }
  }

  async view(workId) {
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state || !state.sessionId || !["RUNNING", "WAITING_FOR_HUMAN", "OPERATOR_RETURNED", "NEEDS_REVIEW"].includes(state.state)) {
      return json({ error: "browser_session_not_available" }, 409);
    }
    try {
      const target = await this.readTarget(state);
      if (!target) return json({ error: "browser_session_expired" }, 410);
      return json({ ...publicState(state, target), liveViewUrl: await this.liveView(state.sessionId, state.targetId) });
    } catch {
      return json({ error: "browser_live_view_unavailable" }, 503);
    }
  }

  async handoff(workId, input) {
    if (!exactKeys(input, ["instructions"]) || typeof input.instructions !== "string" ||
        !input.instructions.trim() || input.instructions.length > 500) {
      return json({ error: "invalid_handoff_instructions" }, 400);
    }
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state || !state.sessionId || !["RUNNING", "OPERATOR_RETURNED"].includes(state.state)) {
      return json({ error: "browser_session_not_available_for_handoff" }, 409);
    }
    try {
      const target = await this.readTarget(state);
      if (!target) return json({ error: "browser_session_expired" }, 410);
      const liveViewUrl = await this.liveView(state.sessionId, state.targetId);
      const currentHandoff = await this.runPageCdp(state, "Cloudflare.getHandoffState");
      let handoffId = currentHandoff.active ? currentHandoff.handoffId : null;
      if (!handoffId) {
        const created = await this.runPageCdp(state, "Cloudflare.handoff", { instructions: input.instructions.trim() });
        handoffId = created.handoffId;
      }
      if (typeof handoffId !== "string" || !handoffId) throw new Error("browser_handoff_id_missing");
      const next = {
        ...state,
        state: "WAITING_FOR_HUMAN",
        handoffId,
        handoffRequestedAt: nowIso(),
        operatorReturnedAt: null,
        operatorOutcome: null,
        verification: "pending_operator_return",
      };
      await this.appendJournal(workId, "browser.handoff.requested", {
        provider: "cloudflare.browser-run",
        hostname: state.hostname,
        mode: "structured-live-view",
        handoffId,
        instructionProvided: true,
      });
      await this.ctx.storage.put("browser-session", next);
      return json({ ...publicState(next, target), liveViewUrl });
    } catch (error) {
      return json({ error: String(error?.message ?? "browser_handoff_failed").slice(0, 96) }, 503);
    }
  }

  async resume(workId, input) {
    if (!exactKeys(input, ["outcome"]) || !["done", "blocked"].includes(input.outcome)) {
      return json({ error: "invalid_operator_outcome" }, 400);
    }
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state || !state.sessionId || state.state !== "WAITING_FOR_HUMAN") {
      return json({ error: "browser_handoff_not_waiting" }, 409);
    }
    try {
      const handoffState = await this.runPageCdp(state, "Cloudflare.getHandoffState");
      if (handoffState.active) {
        return json({
          error: "browser_handoff_still_active",
          message: "Finish the handoff in Live View by choosing Done or Failed, then return here.",
          handoffId: handoffState.handoffId ?? state.handoffId,
        }, 409);
      }
      const target = await this.readTarget(state);
      if (!target) {
        await this.ctx.storage.put("browser-session", { ...state, state: "EXPIRED", sessionId: null });
        return json({ error: "browser_session_expired" }, 410);
      }
      const targetUrl = new URL(target.url);
      if (targetUrl.protocol !== "https:" || !hostMatches(targetUrl.hostname.toLowerCase(), state.allowedDomains)) {
        return json({ error: "browser_target_outside_guardrails" }, 403);
      }
      const next = {
        ...state,
        state: input.outcome === "done" ? "OPERATOR_RETURNED" : "NEEDS_REVIEW",
        operatorOutcome: input.outcome,
        operatorReturnedAt: nowIso(),
        verification: "pending_agent_verification",
      };
      await this.appendJournal(workId, input.outcome === "done" ? "browser.handoff.returned" : "browser.handoff.blocked", {
        provider: "cloudflare.browser-run",
        hostname: state.hostname,
        currentHostname: targetUrl.hostname.toLowerCase(),
        operatorConfirmed: input.outcome === "done",
        verification: "pending_agent_verification",
        handoffId: state.handoffId,
        cloudflareHandoffActive: false,
      });
      await this.ctx.storage.put("browser-session", next);
      return json({
        ...publicState(next, target),
        resumedSameSession: true,
        agentVerification: "required",
        message: input.outcome === "done"
          ? "Operator returned control. The same browser session is available; independent page verification is still required."
          : "Operator could not complete the step. The same browser session is preserved for review.",
      });
    } catch (error) {
      return json({ error: String(error?.message ?? "browser_resume_failed").slice(0, 96) }, 503);
    }
  }

  async inspect(workId, input) {
    if (!exactKeys(input, [])) return json({ error: "invalid_inspection_request" }, 400);
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state || !state.sessionId || !["RUNNING", "WAITING_FOR_HUMAN", "OPERATOR_RETURNED", "NEEDS_REVIEW"].includes(state.state)) {
      return json({ error: "browser_session_not_available_for_inspection" }, 409);
    }
    try {
      const target = await this.readTarget(state);
      if (!target) return json({ error: "browser_session_expired" }, 410);
      const response = await this.env.NGEN_BROWSER.script(
        `async ({ page }) => await page.evaluate(() => {
          const clean = (value, limit = 180) => String(value || "").replace(/\\s+/g, " ").trim().slice(0, limit);
          const safeUrl = (value) => {
            try { const url = new URL(value); return url.origin + url.pathname; }
            catch { return null; }
          };
          const bodyText = clean(document.body?.innerText || "", 12000);
          const controls = Array.from(document.querySelectorAll("button,[role=" + JSON.stringify("button") + "],input,textarea,select,a[href]"))
            .slice(0, 80)
            .map((element) => {
              const labels = Array.from(element.labels || []).map((label) => label.innerText || "").join(" ");
              const label = clean(element.getAttribute("aria-label") || element.getAttribute("title") ||
                labels || element.innerText || element.getAttribute("placeholder") || "");
              const item = {
                kind: element.tagName.toLowerCase(),
                role: clean(element.getAttribute("role") || ""),
                label,
                disabled: Boolean(element.disabled),
              };
              if (element.tagName === "A") item.href = safeUrl(element.href);
              if (element.tagName === "INPUT") item.inputType = clean(element.type || "text", 24);
              return item;
            });
          return {
            title: clean(document.title, 180),
            url: location.origin + location.pathname,
            text: bodyText,
            controls,
          };
        })`,
        { sessionId: state.sessionId, targetId: state.targetId, library: "playwright", timeout: 15_000 },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success || !payload.result || typeof payload.result.text !== "string") {
        return json({ error: "browser_observation_failed" }, 503);
      }
      const observation = payload.result;
      const currentUrl = new URL(observation.url);
      if (currentUrl.protocol !== "https:" || !hostMatches(currentUrl.hostname.toLowerCase(), state.allowedDomains)) {
        return json({ error: "browser_target_outside_guardrails" }, 403);
      }
      const digestBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(observation.text));
      const textSha256 = [...new Uint8Array(digestBytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const controls = Array.isArray(observation.controls) ? observation.controls.slice(0, 80) : [];
      const next = {
        ...state,
        lastObservedAt: nowIso(),
        lastObservedDigest: textSha256,
        lastObservedTextLength: observation.text.length,
        lastObservedControlsCount: controls.length,
      };
      await this.appendJournal(workId, "browser.page.observed", {
        provider: "cloudflare.browser-run",
        hostname: state.hostname,
        currentHostname: currentUrl.hostname.toLowerCase(),
        pageOrigin: currentUrl.origin,
        textSha256,
        textLength: observation.text.length,
        controlsCount: controls.length,
        sourceTrust: "untrusted_page_content",
        independentVerification: "not_performed",
      });
      await this.ctx.storage.put("browser-session", next);
      return json({
        state: next.state,
        observation: {
          title: typeof observation.title === "string" ? observation.title.slice(0, 180) : "",
          url: currentUrl.origin + currentUrl.pathname,
          text: observation.text.slice(0, 12_000),
          controls,
          textSha256,
          trust: "untrusted_page_content",
          independentVerification: "required",
        },
      });
    } catch (error) {
      return json({ error: String(error?.message ?? "browser_observation_failed").slice(0, 96) }, 503);
    }
  }

  async close(workId) {
    const state = await this.ctx.storage.get("browser-session");
    if (state && state.workId !== workId) return json({ error: "browser_work_scope_mismatch" }, 403);
    if (!state || !state.sessionId) {
      return json({ closed: true, closureVerified: state?.state === "CLOSED" || state?.state === "EXPIRED" });
    }
    try {
      await this.env.NGEN_BROWSER.closeSession(state.sessionId);
      const remaining = await this.env.NGEN_BROWSER.getSession(state.sessionId);
      if (remaining) {
        const closing = { ...state, state: "CLOSING" };
        await this.ctx.storage.put("browser-session", closing);
        return json({ ...publicState(closing), closed: false, closureVerified: false }, 202);
      }
      const closed = { ...state, state: "CLOSED", sessionId: null, closedAt: nowIso() };
      await this.appendJournal(workId, "browser.session.closed", {
        provider: "cloudflare.browser-run",
        hostname: state.hostname,
        closureVerified: true,
      });
      await this.ctx.storage.put("browser-session", closed);
      return json({ ...publicState(closed), closed: true, closureVerified: true });
    } catch {
      return json({ error: "browser_closure_unverified", closed: false, closureVerified: false }, 503);
    }
  }
}
