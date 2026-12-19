import {
  createGitHubConnectionStateToken,
  readGitHubAppRegistration,
  verifyGitHubConnectionStateToken,
  writeGitHubAppConnection,
  writeGitHubAppRegistration,
} from "./github-connection-vault.mjs";
import { createGitHubAppTokenBroker } from "./github-app-auth.mjs";

export const GITHUB_CONNECTION_PUBLIC_PATHS = new Set([
  "/api/connections/github/manifest",
  "/api/connections/github/callback",
  "/api/connections/github/setup",
]);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

function validWorkId(value) { return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value); }

function validHost(value) {
  return typeof value === "string" && /^[a-z0-9.-]{1,253}$/.test(value) && !value.startsWith(".") && !value.endsWith(".");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function htmlPage(title, message, detail = "") {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeDetail = escapeHtml(detail);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${safeTitle} · NGEN</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080b12;color:#e8eef8;font:16px/1.6 system-ui,sans-serif;padding:24px}main{width:min(560px,100%);padding:32px;border:1px solid #29364a;border-radius:20px;background:#101827}h1{font-size:28px;letter-spacing:-.04em;margin:0 0 12px}p{color:#aab8ca}a{color:#9fc2ff;text-decoration:none}a:hover{text-decoration:underline}.mark{font-size:11px;letter-spacing:.16em;color:#8fb7ff;font-weight:700;margin-bottom:26px}</style></head><body><main><div class="mark">NGEN / SECURE CONNECTION</div><h1>${safeTitle}</h1><p>${safeMessage}</p>${safeDetail ? `<p>${safeDetail}</p>` : ""}<p><a href="https://ngen.cryptchat.chat/">Return to NGEN</a></p></main></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}

function manifestPage(manifest, state) {
  const nonceBytes = crypto.getRandomValues(new Uint8Array(18));
  let nonceBinary = "";
  for (const byte of nonceBytes) nonceBinary += String.fromCharCode(byte);
  const nonce = btoa(nonceBinary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const encodedManifest = escapeHtml(JSON.stringify(manifest));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect GitHub · NGEN</title></head><body><form id="ngen-github-manifest" action="https://github.com/settings/apps/new?state=${encodeURIComponent(state)}" method="post"><input type="hidden" name="manifest" value="${encodedManifest}"><noscript><button type="submit">Continue to GitHub</button></noscript></form><script nonce="${nonce}">document.getElementById("ngen-github-manifest").submit();</script></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; form-action https://github.com; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}

async function readGitHubJson(response, maxBytes = 64 * 1024) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new Error("github_response_too_large");
  }
  const raw = await response.text();
  if (raw.length > maxBytes) throw new Error("github_response_too_large");
  let value;
  try { value = raw ? JSON.parse(raw) : {}; } catch { throw new Error("github_invalid_json"); }
  if (!response.ok) throw new Error("github_manifest_conversion_failed");
  return value;
}

async function consumeConnectionState({ env, workRuntimeStub, forwardWorkRuntime }, payload, stage) {
  const stub = workRuntimeStub(env, payload.workId);
  if (!stub) return false;
  const response = await forwardWorkRuntime(
    stub,
    "/consume-connection-state",
    "POST",
    payload.workId,
    env.NGEN_OPERATOR_TOKEN,
    { workId: payload.workId, nonce: payload.nonce, stage },
  );
  return response.ok;
}

async function completeConnection({ env, workRuntimeStub, forwardWorkRuntime }, payload, installation, registration) {
  const stub = workRuntimeStub(env, payload.workId);
  if (!stub) return false;
  const response = await forwardWorkRuntime(
    stub,
    "/connection-complete",
    "POST",
    payload.workId,
    env.NGEN_OPERATOR_TOKEN,
    {
      workId: payload.workId,
      provider: "github",
      accountLogin: installation.accountLogin,
      appSlug: registration.slug,
      installationId: String(installation.id),
      repositorySelection: installation.repositorySelection,
    },
  );
  if (!response.ok) return null;
  try { return await response.json(); } catch { return { status: "COMPLETED" }; }
}

export async function handleGitHubConnectionRequest(request, env, {
  authorizeOperator,
  workRuntimeStub,
  forwardWorkRuntime,
  fetchImpl = globalThis.fetch,
  ctx,
} = {}) {
  const url = new URL(request.url);
  const host = env.NGEN_PUBLIC_CALLBACK_HOST;
  const isCallbackHost = validHost(host) && url.hostname === host;

  if (url.pathname === "/api/connections/github/start") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const authError = await authorizeOperator?.(request, env, ctx);
    if (authError) return authError;
    if (!env.NGEN_WORK_RUNTIME || !env.NGEN_BROWSER_SESSIONS ||
        !env.NGEN_WORK_JOURNAL || !env.NGEN_SNAPSHOTS ||
        typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32 ||
        !validHost(host)) {
      return json({ error: "github_connection_setup_not_configured" }, 503);
    }
    let input;
    try { input = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((key) => key !== "workId") ||
        (input.workId !== undefined && !validWorkId(input.workId))) {
      return json({ error: "invalid_connection_request" }, 400);
    }
    const resumeWorkId = input.workId ?? null;
    const workId = resumeWorkId || "connection-github-" + crypto.randomUUID();
    const stub = workRuntimeStub?.(env, workId);
    if (!stub) return json({ error: "work_runtime_not_configured" }, 503);
    if (resumeWorkId) {
      const statusResponse = await forwardWorkRuntime(
        stub, "/status", "GET", workId, env.NGEN_OPERATOR_TOKEN,
      );
      if (!statusResponse.ok) return statusResponse;
      let status;
      try { status = await statusResponse.json(); } catch { return json({ error: "pending_work_status_invalid" }, 502); }
      if (status.status !== "AWAITING_CONNECTION" ||
          status.source?.kind !== "connection" || status.source?.provider !== "github" ||
          status.source?.pending !== true) {
        return json({ error: "work_not_waiting_for_github_connection" }, 409);
      }
    } else {
      const prepared = await forwardWorkRuntime(
        stub, "/prepare-connection", "POST", workId, env.NGEN_OPERATOR_TOKEN,
        { workId, provider: "github", goal: "Connect GitHub" },
      );
      if (!prepared.ok) return prepared;
    }

    const installState = await createGitHubConnectionStateToken(env.NGEN_OPERATOR_TOKEN, {
      workId, stage: "install", ttlMs: 15 * 60_000,
    });
    const manifestState = await createGitHubConnectionStateToken(env.NGEN_OPERATOR_TOKEN, {
      workId, stage: "manifest", ttlMs: 15 * 60_000, nextState: installState.token,
    });
    const startUrl = `https://${host}/api/connections/github/manifest?state=${encodeURIComponent(manifestState.token)}`;
    const browserId = env.NGEN_BROWSER_SESSIONS.idFromName(workId);
    const browser = env.NGEN_BROWSER_SESSIONS.get(browserId);
    const browserResponse = await browser.fetch(new Request("https://ngen.internal/start", {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.NGEN_OPERATOR_TOKEN,
        "x-ngen-work-id": workId,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: startUrl,
        allowedDomains: [
          host,
          "github.com",
          "api.github.com",
          "*.githubassets.com",
          "*.githubusercontent.com",
        ],
        instructions: "Sign in to GitHub in this browser. Review the NGEN Agent name, permissions and repository selection before approving. Enter passwords and recovery codes only on GitHub; never share them in NGEN chat. When GitHub reports the installation is complete, return to NGEN and choose Done.",
      }),
    }));
    if (!browserResponse.ok) {
      return json({ error: "github_browser_session_start_failed" }, 502);
    }
    let browserSession;
    try { browserSession = await browserResponse.json(); }
    catch { return json({ error: "github_browser_session_invalid_response" }, 502); }
    return json({ workId, browserSession }, 201);
  }

  if (!isCallbackHost || !GITHUB_CONNECTION_PUBLIC_PATHS.has(url.pathname)) return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  if (typeof env.NGEN_OPERATOR_TOKEN !== "string" || env.NGEN_OPERATOR_TOKEN.length < 32 ||
      !env.NGEN_SNAPSHOTS || typeof fetchImpl !== "function") {
    return htmlPage("Connection unavailable", "NGEN's secure connection vault is not configured. Return to NGEN and try again.");
  }

  if (url.pathname === "/api/connections/github/manifest") {
    const state = url.searchParams.get("state");
    const payload = await verifyGitHubConnectionStateToken(state, env.NGEN_OPERATOR_TOKEN, { stage: "manifest" });
    if (!payload?.nextState) return htmlPage("Connection expired", "The GitHub authorization link is invalid or expired. Start again from NGEN.");
    const installPayload = await verifyGitHubConnectionStateToken(payload.nextState, env.NGEN_OPERATOR_TOKEN, { stage: "install" });
    if (!installPayload || installPayload.workId !== payload.workId) {
      return htmlPage("Connection expired", "The GitHub installation state is invalid. Start again from NGEN.");
    }
    const manifest = {
      name: "NGEN Agent",
      url: "https://ngen.cryptchat.chat",
      description: "Approval-gated repository work and verified delivery by NGEN.",
      redirect_url: `https://${host}/api/connections/github/callback`,
      setup_url: `https://${host}/api/connections/github/setup?state=${encodeURIComponent(payload.nextState)}`,
      public: false,
      default_permissions: {
        contents: "write",
        pull_requests: "write",
        actions: "read",
        checks: "read",
      },
      default_events: [],
    };
    return manifestPage(manifest, state);
  }

  if (url.pathname === "/api/connections/github/callback") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (url.searchParams.has("error")) {
      return htmlPage("GitHub authorization cancelled", "No GitHub credentials were stored. You can restart the connection from NGEN.");
    }
    if (typeof code !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(code)) {
      return htmlPage("GitHub authorization failed", "GitHub did not return a valid one-time app creation code.");
    }
    const payload = await verifyGitHubConnectionStateToken(state, env.NGEN_OPERATOR_TOKEN, { stage: "manifest" });
    const installPayload = payload?.nextState
      ? await verifyGitHubConnectionStateToken(payload.nextState, env.NGEN_OPERATOR_TOKEN, { stage: "install" })
      : null;
    if (!payload || !installPayload || installPayload.workId !== payload.workId) {
      return htmlPage("Connection expired", "The GitHub authorization state is invalid or expired. Start again from NGEN.");
    }
    if (!await consumeConnectionState({ env, workRuntimeStub, forwardWorkRuntime }, payload, "manifest")) {
      return htmlPage("Connection already used", "This GitHub authorization response has already been processed. Start again from NGEN if needed.");
    }
    let app;
    try {
      const response = await fetchImpl(
        "https://api.github.com/app-manifests/" + encodeURIComponent(code) + "/conversions",
        {
          method: "POST",
          redirect: "error",
          headers: {
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "NGEN-GitHub-App-Setup/1.0",
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
      app = await readGitHubJson(response);
    } catch {
      return htmlPage("GitHub app creation failed", "NGEN could not securely exchange GitHub's one-time app creation code. Start again from NGEN.");
    }
    if (!Number.isSafeInteger(app?.id) || app.id < 1 ||
        typeof app.slug !== "string" || !/^[a-z0-9-]{1,100}$/.test(app.slug) ||
        typeof app.pem !== "string" || app.pem.length < 100 || app.pem.length > 16_384) {
      return htmlPage("GitHub app response invalid", "GitHub returned an incomplete app registration. No connection was activated.");
    }
    try {
      await writeGitHubAppRegistration(env, { appId: app.id, slug: app.slug, privateKeyPem: app.pem });
    } catch {
      return htmlPage("Secure storage unavailable", "NGEN could not store the app credentials securely. No credentials were exposed in chat.");
    }
    const installUrl = `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new?state=${encodeURIComponent(payload.nextState)}`;
    return Response.redirect(installUrl, 302);
  }

  if (url.pathname === "/api/connections/github/setup") {
    const installationId = url.searchParams.get("installation_id");
    const setupAction = url.searchParams.get("setup_action");
    const state = url.searchParams.get("state");
    const payload = await verifyGitHubConnectionStateToken(state, env.NGEN_OPERATOR_TOKEN, { stage: "install" });
    if (!payload || !/^[0-9]{1,20}$/.test(installationId ?? "") ||
        !["install", "update"].includes(setupAction ?? "")) {
      return htmlPage("GitHub installation invalid", "The GitHub installation callback was incomplete or expired. Start again from NGEN.");
    }
    let registration;
    let installation;
    try {
      registration = await readGitHubAppRegistration(env);
      if (!registration) throw new Error("github_app_registration_missing");
      const broker = createGitHubAppTokenBroker({
        appId: registration.appId,
        installationId,
        privateKeyPem: registration.privateKeyPem,
        fetchImpl,
      });
      installation = await broker.getInstallationInfo();
      if (String(installation.id) !== installationId) throw new Error("github_installation_mismatch");
    } catch {
      return htmlPage("GitHub installation could not be verified", "NGEN could not verify the app installation. No repository work will start until the connection is valid.");
    }
    if (!await consumeConnectionState({ env, workRuntimeStub, forwardWorkRuntime }, payload, "install")) {
      return htmlPage("Installation already processed", "This GitHub installation response has already been processed.");
    }
    try {
      await writeGitHubAppConnection(env, {
        installationId,
        accountLogin: installation.accountLogin,
        repositorySelection: installation.repositorySelection,
        permissions: installation.permissions,
      });
    } catch {
      return htmlPage("Secure storage unavailable", "NGEN could not store the verified installation securely. No repository work will start.");
    }
    const completed = await completeConnection(
      { env, workRuntimeStub, forwardWorkRuntime },
      payload,
      installation,
      registration,
    );
    const detail = `Connected to ${installation.accountLogin}. Repository access: ${installation.repositorySelection}.`;
    const resumedTask = completed?.status === "AWAITING_APPROVAL" && completed.approvalRequired === true;
    return htmlPage(
      "GitHub connected",
      detail,
      resumedTask
        ? "Your original repository task has resumed and is waiting for your approval in NGEN. Return to the same NGEN chat."
        : completed
          ? "The connection checkpoint is complete. Return to NGEN; repository work can now start."
          : "The GitHub connection is stored securely. Return to NGEN; the connection checkpoint will be reconciled.",
    );
  }

  return null;
}
