import { createTrustedGitHubApiBase } from "../../kernel/github-api-url.mjs";

const API_VERSION = "2026-03-10";
const MAX_RESPONSE_BYTES = 64 * 1024;

function concatBytes(parts) {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function derLength(length) {
  if (length < 128) return Uint8Array.of(length);
  const bytes = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>>= 8;
  }
  return Uint8Array.from([0x80 | bytes.length, ...bytes]);
}

function der(tag, content) {
  return concatBytes([Uint8Array.of(tag), derLength(content.length), content]);
}

function pkcs1ToPkcs8(pkcs1) {
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const rsaEncryptionOid = Uint8Array.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]);
  const algorithm = der(0x30, concatBytes([rsaEncryptionOid, Uint8Array.of(0x05, 0x00)]));
  const privateKey = der(0x04, pkcs1);
  return der(0x30, concatBytes([version, algorithm, privateKey]));
}

function pemPrivateKey(pem) {
  if (typeof pem !== "string" || pem.length > 16_384 || /\0/.test(pem)) {
    throw new TypeError("GitHub App private key PEM is invalid");
  }
  const match = pem.trim().match(/^-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (?:RSA )?PRIVATE KEY-----$/);
  if (!match) throw new TypeError("GitHub App private key must be PKCS#8 or RSA PKCS#1 PEM");
  const encoded = match[2].replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new TypeError("GitHub App private key base64 is invalid");
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return match[1] ? pkcs1ToPkcs8(bytes) : bytes;
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function validId(value, name) {
  const text = String(value ?? "");
  if (!/^[0-9]{1,20}$/.test(text)) throw new TypeError("Invalid GitHub App " + name);
  return text;
}

function validIdentity(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(value) || value === "." || value === "..") {
    throw new TypeError("Invalid GitHub " + name);
  }
  return value;
}

export function createGitHubAppTokenBroker({
  appId,
  installationId,
  privateKeyPem,
  fetchImpl = globalThis.fetch,
  apiBaseUrl = "https://api.github.com/",
  now = () => Date.now(),
} = {}) {
  appId = validId(appId, "App ID");
  installationId = validId(installationId, "installation ID");
  const privateKeyBytes = pemPrivateKey(privateKeyPem);
  if (typeof fetchImpl !== "function" || typeof now !== "function") {
    throw new TypeError("GitHub App broker requires fetch and clock functions");
  }
  const apiBase = createTrustedGitHubApiBase(apiBaseUrl);

  async function signedAppJwt() {
    const currentSeconds = Math.floor(now() / 1000);
    const header = encodeJson({ alg: "RS256", typ: "JWT" });
    const payload = encodeJson({ iat: currentSeconds - 60, exp: currentSeconds + 480, iss: appId });
    const signingInput = header + "." + payload;
    const key = await crypto.subtle.importKey(
      "pkcs8",
      privateKeyBytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = new Uint8Array(await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(signingInput),
    ));
    return signingInput + "." + base64Url(signature);
  }

  async function request(path, { method = "GET", jwt, token, body } = {}) {
    const authorization = jwt ? "Bearer " + jwt : "Bearer " + token;
    const response = await fetchImpl(new URL(path.replace(/^\/+/, ""), apiBase), {
      method,
      redirect: "error",
      headers: {
        authorization,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "x-github-api-version": API_VERSION,
        "user-agent": "NGEN-GitHubAppTokenBroker/0.1",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const raw = await response.text();
    if (raw.length > MAX_RESPONSE_BYTES) throw new Error("GitHub App response exceeded its size limit");
    let payload;
    try { payload = raw ? JSON.parse(raw) : {}; } catch { throw new Error("GitHub App returned invalid JSON"); }
    if (!response.ok) throw new Error("GitHub App API request failed with HTTP " + response.status);
    return payload;
  }

  async function issueInstallationToken({ owner, repo, permissions, purpose }) {
    owner = validIdentity(owner, "owner");
    repo = validIdentity(repo, "repository");
    const jwt = await signedAppJwt();
    const repositoryInstallation = await request("repos/" + owner + "/" + repo + "/installation", { jwt });
    if (!Number.isSafeInteger(repositoryInstallation?.id) ||
        String(repositoryInstallation.id) !== installationId ||
        !Number.isSafeInteger(repositoryInstallation?.app_id) ||
        String(repositoryInstallation.app_id) !== appId ||
        typeof repositoryInstallation.account?.login !== "string" ||
        repositoryInstallation.account.login.toLowerCase() !== owner.toLowerCase()) {
      throw new Error("GitHub App installation does not cover the target repository");
    }
    const issued = await request("app/installations/" + installationId + "/access_tokens", {
      method: "POST",
      jwt,
      body: {
        repositories: [repo],
        permissions,
      },
    });
    if (typeof issued?.token !== "string" || issued.token.length < 20 ||
        typeof issued.expires_at !== "string" || !Number.isFinite(Date.parse(issued.expires_at))) {
      throw new Error("GitHub App returned an invalid installation token");
    }
    const expiresAt = Date.parse(issued.expires_at);
    if (expiresAt <= now() + 30_000 || expiresAt > now() + 3_700_000) {
      throw new Error("GitHub installation token expiry is outside the expected short-lived window");
    }
    if (!Array.isArray(issued.repositories) || issued.repositories.length !== 1 ||
        !Number.isSafeInteger(issued.repositories[0]?.id) ||
        typeof issued.repositories[0]?.name !== "string" ||
        issued.repositories[0].name.toLowerCase() !== repo.toLowerCase() ||
        (typeof issued.repositories[0]?.full_name === "string" &&
          issued.repositories[0].full_name.toLowerCase() !== (owner + "/" + repo).toLowerCase())) {
      throw new Error("GitHub installation token is not restricted to the requested repository");
    }
    if (!issued.permissions || typeof issued.permissions !== "object" || Array.isArray(issued.permissions)) {
      throw new Error("GitHub App returned invalid installation permissions");
    }
    for (const [name, level] of Object.entries(issued.permissions)) {
      if (name === "metadata" && level === "read") continue;
      if (permissions[name] !== level) {
        throw new Error("GitHub installation token contains an unexpected permission: " + name);
      }
    }
    for (const [name, level] of Object.entries(permissions)) {
      if (issued.permissions[name] !== level) {
        throw new Error("GitHub installation token lacks the required permission: " + name);
      }
    }
    return Object.freeze({
      token: issued.token,
      expiresAt: issued.expires_at,
      repositoryId: issued.repositories[0].id,
      owner,
      repo,
      purpose,
      permissions: Object.freeze({ ...permissions }),
    });
  }

  async function getInstallationInfo() {
    const jwt = await signedAppJwt();
    const installation = await request("app/installations/" + installationId, { jwt });
    if (!Number.isSafeInteger(installation?.id) || String(installation.id) !== installationId ||
        !Number.isSafeInteger(installation?.app_id) || String(installation.app_id) !== appId ||
        !installation.account || typeof installation.account.login !== "string" ||
        !/^[A-Za-z0-9_.-]{1,100}$/.test(installation.account.login) ||
        !["selected", "all"].includes(installation.repository_selection)) {
      throw new Error("GitHub App installation identity could not be verified");
    }
    return Object.freeze({
      id: installation.id,
      appId: installation.app_id,
      accountLogin: installation.account.login,
      accountType: typeof installation.account.type === "string" ? installation.account.type : null,
      repositorySelection: installation.repository_selection,
      permissions: installation.permissions && typeof installation.permissions === "object"
        ? Object.freeze({ ...installation.permissions }) : Object.freeze({}),
    });
  }

  async function getReadOnlyInstallationToken({ owner, repo } = {}) {
    return issueInstallationToken({
      owner,
      repo,
      purpose: "read",
      permissions: { contents: "read" },
    });
  }

  async function getPublisherInstallationToken({ owner, repo, approvalScopes = [] } = {}) {
    const allowedScopes = new Set([
      "github-publish",
      "github-workflows",
      "cloudflare-infrastructure",
      "container-infrastructure",
      "dependency-manifest",
    ]);
    if (!Array.isArray(approvalScopes) || approvalScopes.some((scope) => !allowedScopes.has(scope)) ||
        new Set(approvalScopes).size !== approvalScopes.length) {
      throw new TypeError("GitHub App token request contains invalid approval scopes");
    }
    if (!approvalScopes.includes("github-publish")) {
      throw new Error("A github-publish approval scope is required for write-capable tokens");
    }
    const permissions = { contents: "write", pull_requests: "write" };
    if (approvalScopes.includes("github-workflows")) permissions.workflows = "write";
    return issueInstallationToken({
      owner,
      repo,
      purpose: "publish",
      permissions,
    });
  }

  return Object.freeze({ getInstallationInfo, getReadOnlyInstallationToken, getPublisherInstallationToken });
}
