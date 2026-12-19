const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const VAULT_KEY = "connections/github-app/v1.enc";
const VAULT_AAD = encoder.encode("NGEN GitHub App connection vault v1");
const STATE_PREFIX = "ngen-gh-state-v1";
const WORK_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;
const NONCE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value, maxLength = 100_000) {
  if (typeof value !== "string" || value.length < 1 || value.length > maxLength ||
      !/^[A-Za-z0-9_-]+$/.test(value)) throw new TypeError("invalid_base64url");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function operatorSecret(env) {
  const secret = env?.NGEN_OPERATOR_TOKEN;
  if (typeof secret !== "string" || secret.length < 32) throw new Error("connection_vault_not_configured");
  return secret;
}

function bucket(env) {
  if (!env?.NGEN_SNAPSHOTS || typeof env.NGEN_SNAPSHOTS.get !== "function" ||
      typeof env.NGEN_SNAPSHOTS.put !== "function") throw new Error("connection_vault_not_configured");
  return env.NGEN_SNAPSHOTS;
}

async function encryptionKey(secret) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: encoder.encode("NGEN-connection-vault-salt-v1"),
    info: encoder.encode("github-app-credentials"),
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function encryptRecord(secret, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: VAULT_AAD, tagLength: 128,
  }, key, plaintext));
  return JSON.stringify({
    version: 1,
    iv: base64UrlEncode(iv),
    ciphertext: base64UrlEncode(ciphertext),
  });
}

async function decryptRecord(secret, raw) {
  if (typeof raw !== "string" || raw.length > 64 * 1024) throw new Error("github_connection_vault_invalid");
  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error("github_connection_vault_invalid"); }
  if (!envelope || envelope.version !== 1 || typeof envelope.iv !== "string" ||
      typeof envelope.ciphertext !== "string") throw new Error("github_connection_vault_invalid");
  try {
    const key = await encryptionKey(secret);
    const plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM",
      iv: base64UrlDecode(envelope.iv, 64),
      additionalData: VAULT_AAD,
      tagLength: 128,
    }, key, base64UrlDecode(envelope.ciphertext, 64 * 1024));
    const value = JSON.parse(decoder.decode(plaintext));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_record");
    return value;
  } catch {
    throw new Error("github_connection_vault_invalid");
  }
}

function validRegistration(value) {
  return value && typeof value === "object" &&
    typeof value.appId === "string" && /^[0-9]{1,20}$/.test(value.appId) &&
    typeof value.slug === "string" && /^[a-z0-9-]{1,100}$/.test(value.slug) &&
    typeof value.privateKeyPem === "string" && value.privateKeyPem.length >= 100 &&
    value.privateKeyPem.length <= 16_384 &&
    (value.installationId === null || (typeof value.installationId === "string" && /^[0-9]{1,20}$/.test(value.installationId)));
}

export async function readGitHubAppRegistration(env) {
  const object = await bucket(env).get(VAULT_KEY);
  if (!object) return null;
  const raw = await object.text();
  const value = await decryptRecord(operatorSecret(env), raw);
  if (!validRegistration(value)) throw new Error("github_connection_vault_invalid");
  return Object.freeze({ ...value });
}

export async function readGitHubAppConnection(env) {
  const value = await readGitHubAppRegistration(env);
  if (!value || !value.installationId ||
      typeof value.accountLogin !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(value.accountLogin)) return null;
  return Object.freeze({ ...value });
}

export async function writeGitHubAppRegistration(env, input) {
  const value = {
    version: 1,
    appId: String(input?.appId ?? ""),
    slug: String(input?.slug ?? ""),
    privateKeyPem: input?.privateKeyPem,
    installationId: null,
    accountLogin: null,
    repositorySelection: null,
    permissions: null,
    createdAt: new Date().toISOString(),
  };
  if (!validRegistration(value)) throw new TypeError("invalid_github_app_registration");
  const raw = await encryptRecord(operatorSecret(env), value);
  await bucket(env).put(VAULT_KEY, raw, {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { kind: "ngen-github-app-credentials", version: "1" },
  });
  return Object.freeze({ appId: value.appId, slug: value.slug, registered: true });
}

export async function writeGitHubAppConnection(env, input) {
  const current = await readGitHubAppRegistration(env);
  if (!current) throw new Error("github_app_registration_not_found");
  const value = {
    ...current,
    installationId: String(input?.installationId ?? ""),
    accountLogin: String(input?.accountLogin ?? ""),
    repositorySelection: input?.repositorySelection === "all" ? "all" : "selected",
    permissions: input?.permissions && typeof input.permissions === "object" && !Array.isArray(input.permissions)
      ? input.permissions : {},
    connectedAt: new Date().toISOString(),
  };
  if (!validRegistration(value) || !/^[A-Za-z0-9_.-]{1,100}$/.test(value.accountLogin)) {
    throw new TypeError("invalid_github_app_installation");
  }
  const raw = await encryptRecord(operatorSecret(env), value);
  await bucket(env).put(VAULT_KEY, raw, {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { kind: "ngen-github-app-credentials", version: "1" },
  });
  return Object.freeze({
    appId: value.appId,
    slug: value.slug,
    installationId: value.installationId,
    accountLogin: value.accountLogin,
    repositorySelection: value.repositorySelection,
    connectedAt: value.connectedAt,
  });
}

export async function deleteGitHubAppConnection(env) {
  await bucket(env).delete(VAULT_KEY);
  return true;
}

export async function createGitHubConnectionStateToken(secret, {
  workId, stage, ttlMs = 15 * 60_000, nextState,
  now = Date.now(),
} = {}) {
  if (typeof secret !== "string" || secret.length < 32 ||
      typeof workId !== "string" || !WORK_ID_PATTERN.test(workId) ||
      !["manifest", "install"].includes(stage) ||
      !Number.isSafeInteger(ttlMs) || ttlMs < 60_000 || ttlMs > 30 * 60_000 ||
      !Number.isSafeInteger(now) || now < 0 ||
      (nextState !== undefined && (typeof nextState !== "string" || nextState.length > 2_048))) {
    throw new TypeError("invalid_github_connection_state");
  }
  const payload = {
    v: 1,
    aud: "ngen-github-connection",
    workId,
    stage,
    iat: now,
    exp: now + ttlMs,
    nonce: crypto.randomUUID(),
    ...(nextState ? { nextState } : {}),
  };
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const input = STATE_PREFIX + "." + encoded;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {
    name: "HMAC", hash: "SHA-256",
  }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(input)));
  return Object.freeze({ token: input + "." + base64UrlEncode(signature), payload: Object.freeze(payload) });
}

export async function verifyGitHubConnectionStateToken(token, secret, {
  stage, now = Date.now(),
} = {}) {
  if (typeof token !== "string" || token.length > 8_192 ||
      typeof secret !== "string" || secret.length < 32 ||
      !["manifest", "install"].includes(stage)) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== STATE_PREFIX) return null;
  let payload;
  let encodedJson;
  let signature;
  try {
    encodedJson = decoder.decode(base64UrlDecode(parts[1], 4_096));
    payload = JSON.parse(encodedJson);
    signature = base64UrlDecode(parts[2], 128);
  } catch { return null; }
  const keys = payload && typeof payload === "object" && !Array.isArray(payload)
    ? Object.keys(payload).sort().join(",") : "";
  const allowed = ["aud","exp","iat","nonce","stage","v","workId"];
  const allowedWithNext = [...allowed, "nextState"].sort().join(",");
  if ((keys !== allowed.sort().join(",") && keys !== allowedWithNext) ||
      JSON.stringify(payload) !== encodedJson || payload.v !== 1 ||
      payload.aud !== "ngen-github-connection" || payload.stage !== stage ||
      typeof payload.workId !== "string" || !WORK_ID_PATTERN.test(payload.workId) ||
      typeof payload.nonce !== "string" || !NONCE_PATTERN.test(payload.nonce) ||
      (payload.nextState !== undefined && (typeof payload.nextState !== "string" || payload.nextState.length > 2_048)) ||
      !Number.isSafeInteger(payload.iat) || !Number.isSafeInteger(payload.exp)) return null;
  if (!Number.isSafeInteger(now) || payload.iat > now + 5_000 ||
      payload.exp <= now || payload.exp - payload.iat < 60_000 ||
      payload.exp - payload.iat > 30 * 60_000 || payload.exp > now + 30 * 60_000 + 5_000) return null;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {
      name: "HMAC", hash: "SHA-256",
    }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(STATE_PREFIX + "." + parts[1]));
    return valid ? Object.freeze(payload) : null;
  } catch { return null; }
}
