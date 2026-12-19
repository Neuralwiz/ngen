import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { handleGitHubConnectionRequest } from "../cloudflare/src/github-connection-api.mjs";
import {
  readGitHubAppConnection,
  verifyGitHubConnectionStateToken,
} from "../cloudflare/src/github-connection-vault.mjs";

const HOST = "ngen.planka.workers.dev";
const OPERATOR_TOKEN = "test-operator-token-that-is-at-least-thirty-two-bytes";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 0x10001 });
const PRIVATE_KEY_PEM = privateKey.export({ type: "pkcs8", format: "pem" });

class MemoryR2 {
  objects = new Map();
  async get(key) {
    const value = this.objects.get(key);
    return value === undefined ? null : { size: value.length, async text() { return value; } };
  }
  async put(key, value) { this.objects.set(key, String(value)); }
  async delete(key) { this.objects.delete(key); }
}

function harness({ pendingWorkId = null, completeStatus = null } = {}) {
  const calls = [];
  const consumed = new Set();
  const bucket = new MemoryR2();
  const browserStub = {
    async fetch(request) {
      const body = await request.json();
      calls.push({ kind: "browser-start", body, workId: request.headers.get("x-ngen-work-id") });
      return new Response(JSON.stringify({
        sessionId: "browser-session-1",
        state: "RUNNING",
        liveViewUrl: "https://browser.example/live/1",
      }), { status: 201, headers: { "content-type": "application/json" } });
    },
  };
  const env = {
    NGEN_OPERATOR_TOKEN: OPERATOR_TOKEN,
    NGEN_PUBLIC_CALLBACK_HOST: HOST,
    NGEN_WORK_RUNTIME: {},
    NGEN_WORK_JOURNAL: {},
    NGEN_SNAPSHOTS: bucket,
    NGEN_BROWSER_SESSIONS: {
      idFromName: (name) => name,
      get: () => browserStub,
    },
  };
  const dependencies = {
    env,
    authorizeOperator: async () => null,
    workRuntimeStub: () => ({}),
    forwardWorkRuntime: async (_stub, path, method, workId, _token, body) => {
      calls.push({ kind: "work-runtime", path, method, workId, body });
      if (path === "/connection-complete" && completeStatus) {
        return new Response(JSON.stringify(completeStatus), {
          status: 201, headers: { "content-type": "application/json" },
        });
      }
      if (path === "/status" && pendingWorkId && workId === pendingWorkId) {
        return new Response(JSON.stringify({
          workId,
          status: "AWAITING_CONNECTION",
          source: { kind: "connection", provider: "github", pending: true },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (path === "/consume-connection-state") {
        const key = body.stage + ":" + body.nonce;
        if (consumed.has(key)) return new Response(JSON.stringify({ error: "already_used" }), { status: 409 });
        consumed.add(key);
      }
      return new Response(JSON.stringify({ ok: true, workId }), {
        status: path === "/prepare-connection" ? 201 : 200,
        headers: { "content-type": "application/json" },
      });
    },
    fetchImpl: async (url, init = {}) => {
      const target = String(url);
      if (target.startsWith("https://api.github.com/app-manifests/") && init.method === "POST") {
        return new Response(JSON.stringify({
          id: 123456,
          slug: "ngen-agent",
          pem: PRIVATE_KEY_PEM,
        }), { status: 201, headers: { "content-type": "application/json" } });
      }
      if (target === "https://api.github.com/app/installations/654321") {
        return new Response(JSON.stringify({
          id: 654321,
          app_id: 123456,
          account: { login: "neuralwiz", type: "Organization" },
          repository_selection: "selected",
          permissions: { contents: "write", pull_requests: "write", actions: "read", checks: "read" },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ message: "not found" }), {
        status: 404, headers: { "content-type": "application/json" },
      });
    },
  };
  return { env, dependencies, calls, consumed };
}

test("GitHub connection starts a durable Work checkpoint and a restricted browser session", async () => {
  const h = harness();
  const response = await handleGitHubConnectionRequest(
    new Request("https://ngen.cryptchat.chat/api/connections/github/start", { method: "POST", body: "{}" }),
    h.env,
    h.dependencies,
  );
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.match(body.workId, /^connection-github-/);
  assert.equal(body.browserSession.state, "RUNNING");
  const prepare = h.calls.find(call => call.path === "/prepare-connection");
  assert.equal(prepare.body.provider, "github");
  const browser = h.calls.find(call => call.kind === "browser-start");
  assert.equal(new URL(browser.body.url).hostname, HOST);
  assert.deepEqual(browser.body.allowedDomains.slice(0, 2), [HOST, "github.com"]);
  assert.match(browser.body.instructions, /passwords.*only on GitHub/i);
});

test("GitHub manifest callback creates an app, then installation callback verifies and stores it", async () => {
  const h = harness({ completeStatus: { status: "AWAITING_APPROVAL", approvalRequired: true, resumed: true } });
  const start = await handleGitHubConnectionRequest(
    new Request("https://ngen.cryptchat.chat/api/connections/github/start", { method: "POST", body: "{}" }),
    h.env,
    h.dependencies,
  );
  const { workId } = await start.json();
  const browserStart = h.calls.find(call => call.kind === "browser-start");
  const manifestUrl = new URL(browserStart.body.url);
  const manifestState = manifestUrl.searchParams.get("state");
  const manifestPayload = await verifyGitHubConnectionStateToken(manifestState, OPERATOR_TOKEN, { stage: "manifest" });
  assert.equal(manifestPayload.workId, workId);
  const installState = manifestPayload.nextState;

  const manifest = await handleGitHubConnectionRequest(
    new Request(manifestUrl),
    h.env,
    h.dependencies,
  );
  assert.equal(manifest.status, 200);
  const manifestHtml = await manifest.text();
  assert.match(manifestHtml, /https:\/\/github\.com\/settings\/apps\/new/);
  assert.match(manifest.headers.get("content-security-policy"), /form-action https:\/\/github\.com/);
  assert.match(manifestHtml, /name="manifest"/);
  assert.match(manifestHtml, /pull_requests/);

  const callback = await handleGitHubConnectionRequest(
    new Request(`https://${HOST}/api/connections/github/callback?code=one-time-code&state=${encodeURIComponent(manifestState)}`),
    h.env,
    h.dependencies,
  );
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get("location"), /github\.com\/apps\/ngen-agent\/installations\/new/);
  assert.match(callback.headers.get("location"), /state=/);

  const setup = await handleGitHubConnectionRequest(
    new Request(`https://${HOST}/api/connections/github/setup?installation_id=654321&setup_action=install&state=${encodeURIComponent(installState)}`),
    h.env,
    h.dependencies,
  );
  assert.equal(setup.status, 200);
  const setupHtml = await setup.text();
  assert.match(setupHtml, /GitHub connected/);
  assert.match(setupHtml, /neuralwiz/);
  assert.match(setupHtml, /original repository task has resumed/);

  const connection = await readGitHubAppConnection(h.env);
  assert.equal(connection.appId, "123456");
  assert.equal(connection.installationId, "654321");
  assert.equal(connection.accountLogin, "neuralwiz");
  assert.equal(connection.repositorySelection, "selected");
  assert.equal(h.calls.filter(call => call.path === "/consume-connection-state").length, 2);
  assert.equal(h.calls.filter(call => call.path === "/connection-complete").length, 1);
});

test("public callback handler rejects expired state and never exposes other workers.dev routes", async () => {
  const h = harness();
  const response = await handleGitHubConnectionRequest(
    new Request(`https://${HOST}/api/connections/github/manifest?state=invalid`),
    h.env,
    h.dependencies,
  );
  assert.equal(response.status, 200);
  assert.match(await response.text(), /invalid or expired/);

  const hidden = await handleGitHubConnectionRequest(
    new Request(`https://${HOST}/api/chat/status`),
    h.env,
    h.dependencies,
  );
  assert.equal(hidden, null);
});


test("GitHub authorization attaches to an existing pending repository work ID", async () => {
  const pendingWorkId = "work-pending-github-123";
  const h = harness({ pendingWorkId });
  const response = await handleGitHubConnectionRequest(
    new Request("https://ngen.cryptchat.chat/api/connections/github/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workId: pendingWorkId }),
    }),
    h.env,
    h.dependencies,
  );
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.workId, pendingWorkId);
  assert.equal(h.calls.some(call => call.path === "/status"), true);
  assert.equal(h.calls.some(call => call.path === "/prepare-connection"), false);
  assert.equal(h.calls.find(call => call.kind === "browser-start").workId, pendingWorkId);
});
