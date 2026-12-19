import { createGitHubAppTokenBroker } from "./github-app-auth.mjs";
import { readGitHubAppConnection } from "./github-connection-vault.mjs";
import { createTrustedGitHubApiBase } from "../../kernel/github-api-url.mjs";
import { isAuthorizedGatewayRequest } from "../work-journal-protocol.mjs";

const API_ORIGIN = "https://api.github.com";
const MAX_RESPONSE_BYTES = 2_250_000;
const JSON_HEADERS = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

function validIdentity(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(value) && value !== "." && value !== "..";
}

function validWorkId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
}

function validSha(value) {
  return typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
}

function allowedGitHubPath(url, owner, repo) {
  if (url.origin !== API_ORIGIN || url.username || url.password || url.hash) return false;
  const prefix = "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/";
  if (!url.pathname.startsWith(prefix)) return false;
  const suffix = url.pathname.slice(prefix.length);
  if (/^commits\/(?:[A-Za-z0-9_.%+-]|%[0-9A-Fa-f]{2})+$/.test(suffix)) {
    return url.search === "";
  }
  if (/^git\/trees\/[a-f0-9]{40}$/.test(suffix)) {
    return url.search === "?recursive=1";
  }
  if (/^git\/blobs\/[a-f0-9]{40}$/.test(suffix)) {
    return url.search === "";
  }
  return false;
}

async function readBounded(response) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new RangeError("github_response_too_large");
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        try { await reader.cancel(); } catch {}
        throw new RangeError("github_response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Per-Work GitHub read proxy. The installation token and App private key remain
 * inside this Worker entrypoint. The Work container receives only bounded
 * GitHub API responses for its single pinned repository.
 */
export class GitHubReadGateway {
  constructor(ctx, env, {
    fetchImpl = globalThis.fetch,
    tokenBrokerFactory = createGitHubAppTokenBroker,
    now = () => Date.now(),
  } = {}) {
    this.ctx = ctx;
    this.env = env;
    this.props = ctx?.props ?? {};
    this.fetchImpl = fetchImpl;
    this.tokenBrokerFactory = tokenBrokerFactory;
    this.now = now;
    if (typeof this.now !== "function") throw new TypeError("GitHub read gateway requires a clock function");
    this.tokenPromise = null;
    this.tokenExpiresAt = 0;
  }

  async installationToken() {
    const now = this.now();
    if (!Number.isFinite(now)) throw new Error("github_read_gateway_clock_invalid");
    if (this.tokenPromise && this.tokenExpiresAt === 0) return this.tokenPromise;
    if (this.tokenPromise && this.tokenExpiresAt > now + 30_000) return this.tokenPromise;

    const pending = (async () => {
      const { owner, repo } = this.props;
      if (!validIdentity(owner) || !validIdentity(repo)) throw new Error("github_work_repository_scope_invalid");
      let connection;
      try { connection = await readGitHubAppConnection(this.env); } catch {
        throw new Error("github_app_credentials_not_configured");
      }
      if (!connection) throw new Error("github_app_credentials_not_configured");
      const broker = this.tokenBrokerFactory({
        appId: connection.appId,
        installationId: connection.installationId,
        privateKeyPem: connection.privateKeyPem,
        fetchImpl: this.fetchImpl,
      });
      return broker.getReadOnlyInstallationToken({ owner, repo });
    })();
    this.tokenPromise = pending;
    this.tokenExpiresAt = 0;
    try {
      const issued = await pending;
      const expiresAt = Date.parse(issued?.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= this.now() + 30_000) {
        throw new Error("github_installation_token_expired");
      }
      if (this.tokenPromise === pending) this.tokenExpiresAt = expiresAt;
      return issued;
    } catch (error) {
      if (this.tokenPromise === pending) {
        this.tokenPromise = null;
        this.tokenExpiresAt = 0;
      }
      throw error;
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const { owner, repo, workId, bridgeToken } = this.props;
    if (url.hostname !== "github.internal" || url.username || url.password || url.hash) {
      return json({ error: "not_found" }, 404);
    }
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    if (!validWorkId(workId) || request.headers.get("x-ngen-work-id") !== workId ||
        typeof bridgeToken !== "string" || bridgeToken.length < 32 ||
        !await isAuthorizedGatewayRequest(request, bridgeToken)) {
      return json({ error: "unauthorized" }, 401);
    }
    if (!validIdentity(owner) || !validIdentity(repo) || !allowedGitHubPath(
      new URL(API_ORIGIN + url.pathname + url.search), owner, repo,
    )) {
      return json({ error: "github_repository_scope_violation" }, 403);
    }

    let issued;
    try {
      issued = await this.installationToken();
    } catch (error) {
      const message = String(error?.message ?? "");
      const status = message === "github_app_credentials_not_configured" ? 503 : 502;
      return json({ error: status === 503 ? message : "github_token_issuance_failed" }, status);
    }
    if (issued.owner !== owner || issued.repo !== repo || issued.purpose !== "read" ||
        issued.permissions?.contents !== "read" ||
        Object.keys(issued.permissions ?? {}).some((key) => key !== "contents" && key !== "metadata")) {
      return json({ error: "github_token_scope_invalid" }, 502);
    }
    let upstream;
    try {
      const target = new URL(url.pathname + url.search, createTrustedGitHubApiBase());
      upstream = await this.fetchImpl(target, {
        method: "GET",
        redirect: "error",
        headers: {
          authorization: "Bearer " + issued.token,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "NGEN-GitHubReadGateway/0.1",
        },
      });
    } catch {
      return json({ error: "github_upstream_unavailable" }, 502);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel();
      return json({ error: "github_redirect_blocked" }, 502);
    }
    let bytes;
    try {
      bytes = await readBounded(upstream);
    } catch {
      return json({ error: "github_response_too_large" }, 502);
    }
    return new Response(bytes, {
      status: upstream.status,
      headers: {
        ...JSON_HEADERS,
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
      },
    });
  }
}
