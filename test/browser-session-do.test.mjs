import test from "node:test";
import assert from "node:assert/strict";
import { NgenBrowserSession, normalizeBrowserSessionStart } from "../cloudflare/src/browser-session-do.mjs";
import { isAuthorizedInternalCapability } from "../cloudflare/work-journal-protocol.mjs";

const workId = "work-browser-test";
const token = "browser-operator-token-0123456789abcdef";

function harness({ journalOk = true, sessionAlive = true } = {}) {
  const values = new Map();
  const events = [];
  const calls = [];
  let live = sessionAlive;
  let handoffActive = false;
  let target = { id: "target-123", type: "page", title: "Example", url: "https://example.com/login" };
  const browser = {
    async acquire(options) { calls.push({ method: "acquire", options }); return { sessionId: "session-secret-id" }; },
    devtools: {
      async newTarget(sessionId, url) { calls.push({ method: "newTarget", sessionId, url }); return { id: target.id, type: "page", title: "Example", url }; },
      async getTarget(sessionId, targetId) { calls.push({ method: "getTarget", sessionId, targetId }); return live && targetId === target.id ? structuredClone(target) : null; },
    },
    async getLiveView(sessionId, options) { calls.push({ method: "getLiveView", sessionId, options }); return { devtoolsFrontendUrl: "https://live.browser.run/ui/view?jwt=secret" }; },
    async script(code, options) {
      calls.push({ method: "script", code, options });
      if (code.includes("Cloudflare.handoff")) {
        handoffActive = true;
        return Response.json({ success: true, result: { handoffId: "handoff-123" } });
      }
      if (code.includes("Cloudflare.getHandoffState")) {
        return Response.json({ success: true, result: { active: handoffActive, handoffId: handoffActive ? "handoff-123" : null } });
      }
      return Response.json({ success: true, result: {
        title: "Example",
        url: "https://example.com/login",
        text: "Welcome. Signed-in account content is untrusted page text.",
        controls: [{ kind: "button", label: "Continue", disabled: false }],
      } });
    },
    async getSession(sessionId) { return live ? { sessionId } : null; },
    async closeSession(sessionId) { calls.push({ method: "closeSession", sessionId }); live = false; return { status: "closed" }; },
  };
  const journal = {
    idFromName(id) { return id; },
    get(id) {
      return {
        async fetch(request) {
          assert.equal(await isAuthorizedInternalCapability(request, token, {
            audience: "work-journal",
            workId: request.headers.get("x-ngen-work-id"),
            scope: "journal:append",
          }), true);
          const event = await request.json();
          if (!journalOk) return Response.json({ error: "journal_unavailable" }, { status: 503 });
          events.push(event);
          return Response.json({ event });
        },
      };
    },
  };
  const ctx = {
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, structuredClone(value)); },
    },
  };
  const env = {
    NGEN_OPERATOR_TOKEN: token,
    NGEN_WORK_JOURNAL: journal,
    NGEN_BROWSER: browser,
  };
  return { instance: new NgenBrowserSession(ctx, env), values, events, calls, setTarget(value) { target = value; }, setLive(value) { live = value; }, setHandoffActive(value) { handoffActive = value; } };
}

function request(path, { method = "GET", body, work = workId, auth = token } = {}) {
  return new Request("https://ngen.internal" + path, {
    method,
    headers: {
      ...(auth ? { authorization: "Bearer " + auth } : {}),
      "x-ngen-work-id": work,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("Browser Run start enforces HTTPS and exact hostname guardrails", () => {
  const valid = normalizeBrowserSessionStart({
    url: "https://example.com/login?next=profile",
    allowedDomains: ["example.com", "login.example.net"],
    instructions: "Complete the sign-in step.",
  });
  assert.equal(valid.hostname, "example.com");
  assert.deepEqual(valid.allowedDomains, ["example.com", "login.example.net"]);
  assert.throws(() => normalizeBrowserSessionStart({
    url: "http://example.com", allowedDomains: ["example.com"], instructions: "Continue",
  }), /public_https/);
  assert.throws(() => normalizeBrowserSessionStart({
    url: "https://user:pass@example.com", allowedDomains: ["example.com"], instructions: "Continue",
  }), /public_https/);
  assert.throws(() => normalizeBrowserSessionStart({
    url: "https://127.0.0.1", allowedDomains: ["127.0.0.1"], instructions: "Continue",
  }), /public_https|url/);
  assert.throws(() => normalizeBrowserSessionStart({
    url: "https://outside.example", allowedDomains: ["example.com"], instructions: "Continue",
  }), /outside_allowlist/);
});

test("browser session starts once, applies Browser Run guardrails and journals without exposing session IDs", async () => {
  const h = harness();
  const response = await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com/login", allowedDomains: ["example.com"], instructions: "Sign in manually." },
  }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.state, "RUNNING");
  assert.equal(data.hostname, "example.com");
  assert.equal(data.liveViewUrl, "https://live.browser.run/ui/view?jwt=secret");
  assert.equal(JSON.stringify(data).includes("session-secret-id"), false);
  assert.deepEqual(h.calls.find((call) => call.method === "acquire").options.guardrails, { allowedDomains: ["example.com"] });
  assert.equal(h.events[0].type, "browser.session.started");
  assert.equal(h.events[0].payload.hostname, "example.com");
  assert.equal(JSON.stringify(h.events).includes("session-secret-id"), false);
});

test("browser session refuses cross-work access and unauthorized requests", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com", allowedDomains: ["example.com"], instructions: "Inspect." },
  }));
  const wrongWork = await h.instance.fetch(request("/status", { work: "another-work" }));
  assert.equal(wrongWork.status, 403);
  assert.equal((await wrongWork.json()).error, "browser_work_scope_mismatch");
  const denied = await h.instance.fetch(request("/status", { auth: "wrong-token" }));
  assert.equal(denied.status, 401);
});

test("handoff issues a short-lived Live View URL and records explicit human return without claiming verification", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com/login", allowedDomains: ["example.com"], instructions: "Sign in manually." },
  }));
  const view = await h.instance.fetch(request("/view"));
  assert.equal(view.status, 200);
  assert.equal((await view.json()).liveViewUrl, "https://live.browser.run/ui/view?jwt=secret");
  assert.equal(h.events.length, 1);
  const handoff = await h.instance.fetch(request("/handoff", {
    method: "POST",
    body: { instructions: "Complete login, then return here." },
  }));
  assert.equal(handoff.status, 200);
  const data = await handoff.json();
  assert.equal(data.state, "WAITING_FOR_HUMAN");
  assert.equal(data.liveViewUrl.includes("jwt=secret"), true);
  assert.equal(h.events.at(-1).payload.instructionProvided, true);
  assert.equal(JSON.stringify(h.events).includes("Complete login"), false);
  const premature = await h.instance.fetch(request("/resume", {
    method: "POST", body: { outcome: "done" },
  }));
  assert.equal(premature.status, 409);
  assert.equal((await premature.json()).error, "browser_handoff_still_active");
  h.setHandoffActive(false);
  const resumed = await h.instance.fetch(request("/resume", {
    method: "POST", body: { outcome: "done" },
  }));
  assert.equal(resumed.status, 200);
  const result = await resumed.json();
  assert.equal(result.state, "OPERATOR_RETURNED");
  assert.equal(result.resumedSameSession, true);
  assert.equal(result.agentVerification, "required");
  assert.equal(result.verification, "pending_agent_verification");
  assert.equal(h.events.at(-1).type, "browser.handoff.returned");
  assert.equal(h.events.at(-1).payload.handoffId, "handoff-123");
  assert.equal(h.events.at(-1).payload.cloudflareHandoffActive, false);
});

test("browser session rejects a resumed page outside its immutable allowlist", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com/login", allowedDomains: ["example.com"], instructions: "Sign in manually." },
  }));
  await h.instance.fetch(request("/handoff", {
    method: "POST", body: { instructions: "Complete login." },
  }));
  h.setHandoffActive(false);
  h.setTarget({ id: "target-123", type: "page", title: "Unexpected", url: "https://outside.example/" });
  const response = await h.instance.fetch(request("/resume", { method: "POST", body: { outcome: "done" } }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "browser_target_outside_guardrails");
});

test("browser session closure is only reported after Browser Run confirms the session is gone", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com", allowedDomains: ["example.com"], instructions: "Inspect the page." },
  }));
  const response = await h.instance.fetch(request("/close", { method: "POST" }));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.closed, true);
  assert.equal(data.closureVerified, true);
  assert.equal(h.events.at(-1).type, "browser.session.closed");
});

test("browser session fails closed if the durable work journal cannot record session ownership", async () => {
  const h = harness({ journalOk: false });
  const response = await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com", allowedDomains: ["example.com"], instructions: "Inspect the page." },
  }));
  assert.equal(response.status, 503);
  assert.equal(h.calls.some((call) => call.method === "closeSession"), true);
  const stored = h.values.get("browser-session");
  assert.equal(stored.state, "FAILED");
  assert.equal(stored.sessionId, null);
});

test("read-only browser inspection reuses the same session and journals only a content digest", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com/login", allowedDomains: ["example.com"], instructions: "Inspect the page." },
  }));
  const response = await h.instance.fetch(request("/inspect", { method: "POST", body: {} }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.observation.title, "Example");
  assert.equal(data.observation.text, "Welcome. Signed-in account content is untrusted page text.");
  assert.equal(data.observation.trust, "untrusted_page_content");
  assert.equal(data.observation.independentVerification, "required");
  assert.match(data.observation.textSha256, /^[a-f0-9]{64}$/);
  const scriptCall = h.calls.find((call) => call.method === "script");
  assert.equal(scriptCall.options.sessionId, "session-secret-id");
  assert.equal(scriptCall.options.targetId, "target-123");
  assert.equal(scriptCall.options.library, "playwright");
  assert.doesNotMatch(scriptCall.code, /element\.value/);
  const event = h.events.at(-1);
  assert.equal(event.type, "browser.page.observed");
  assert.equal(event.payload.textSha256, data.observation.textSha256);
  assert.equal(event.payload.sourceTrust, "untrusted_page_content");
  assert.equal(JSON.stringify(h.events).includes("Signed-in account content"), false);
});

test("read-only browser inspection rejects an out-of-allowlist page", async () => {
  const h = harness();
  await h.instance.fetch(request("/start", {
    method: "POST",
    body: { url: "https://example.com", allowedDomains: ["example.com"], instructions: "Inspect." },
  }));
  const scriptCall = h.calls.find((call) => call.method === "script");
  h.instance.env.NGEN_BROWSER.script = async () => Response.json({ success: true, result: {
    title: "Outside", url: "https://outside.example/", text: "Do not trust this", controls: [],
  } });
  const response = await h.instance.fetch(request("/inspect", { method: "POST", body: {} }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "browser_target_outside_guardrails");
  assert.equal(h.events.some((event) => event.type === "browser.page.observed"), false);
});
