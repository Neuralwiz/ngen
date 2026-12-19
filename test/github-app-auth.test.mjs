import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, verify } from "node:crypto";
import { createGitHubAppTokenBroker } from "../cloudflare/src/github-app-auth.mjs";

const now = 1_800_000_000_000;
const appId = "123456";
const installationId = "654321";

function keys(format = "pkcs8") {
  const pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: format, format: "pem" },
  });
  return pair;
}

function decodeJwt(jwt) {
  const [header, payload, signature] = jwt.split(".");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
    payload: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    signingInput: header + "." + payload,
    signature: Buffer.from(signature, "base64url"),
  };
}

function mockGitHub(publicKey, {
  permissions = { contents: "read" },
  expectedPermissions = permissions,
  expiresAt = new Date(now + 3_600_000).toISOString(),
  repositoryInstallation = {
    id: Number(installationId),
    app_id: Number(appId),
    account: { login: "acme", type: "Organization" },
    repository_selection: "selected",
  },
  issuedRepositories = [{ id: 987654, name: "demo", full_name: "acme/demo" }],
} = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, method, headers, body });
    assert.equal(headers.get("x-github-api-version"), "2026-03-10");
    if (method === "GET" && url.pathname === "/repos/acme/demo/installation") {
      const auth = headers.get("authorization");
      assert.match(auth, /^Bearer /);
      const jwt = decodeJwt(auth.slice("Bearer ".length));
      assert.deepEqual(jwt.header, { alg: "RS256", typ: "JWT" });
      assert.equal(jwt.payload.iss, appId);
      assert.equal(jwt.payload.iat, Math.floor(now / 1000) - 60);
      assert.equal(jwt.payload.exp, Math.floor(now / 1000) + 480);
      assert.equal(verify("RSA-SHA256", Buffer.from(jwt.signingInput), publicKey, jwt.signature), true);
      return new Response(JSON.stringify(repositoryInstallation), { status: 200 });
    }
    if (method === "GET" && url.pathname === "/app/installations/" + installationId) {
      const auth = headers.get("authorization");
      assert.match(auth, /^Bearer /);
      const jwt = decodeJwt(auth.slice("Bearer ".length));
      assert.equal(jwt.payload.iss, appId);
      assert.equal(verify("RSA-SHA256", Buffer.from(jwt.signingInput), publicKey, jwt.signature), true);
      return new Response(JSON.stringify({
        id: Number(installationId),
        app_id: Number(appId),
        account: { login: "acme", type: "Organization" },
        repository_selection: "selected",
        permissions: { contents: "write", pull_requests: "write" },
      }), { status: 200 });
    }
    if (method === "POST" && url.pathname === "/app/installations/" + installationId + "/access_tokens") {
      assert.match(headers.get("authorization"), /^Bearer /);
      assert.deepEqual(body.repositories, ["demo"]);
      assert.deepEqual(body.permissions, expectedPermissions);
      return new Response(JSON.stringify({
        token: "ghs_repository_scoped_installation_token_123456789",
        expires_at: expiresAt,
        repositories: issuedRepositories,
        permissions,
      }), { status: 201 });
    }
    throw new Error("Unexpected GitHub App request: " + method + " " + url.pathname);
  };
  return { calls, fetchImpl };
}

test("GitHub App broker signs a short-lived JWT and requests a single-repository installation token", async () => {
  const pair = keys("pkcs8");
  const { calls, fetchImpl } = mockGitHub(pair.publicKey);
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  const result = await broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" });
  assert.equal(result.repositoryId, 987654);
  assert.equal(result.owner, "acme");
  assert.equal(result.repo, "demo");
  assert.equal(result.token, "ghs_repository_scoped_installation_token_123456789");
  assert.deepEqual(result.permissions, { contents: "read" });
  assert.equal(calls.length, 2);
});

test("GitHub App broker accepts the RSA PKCS#1 PEM format downloaded by GitHub", async () => {
  const pair = keys("pkcs1");
  const { fetchImpl } = mockGitHub(pair.publicKey);
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  const result = await broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" });
  assert.equal(result.repositoryId, 987654);
});

test("GitHub App broker requests workflow-write only when the matching elevated approval scope is present", async () => {
  const pair = keys("pkcs8");
  const permissions = { contents: "write", pull_requests: "write", workflows: "write" };
  const { calls, fetchImpl } = mockGitHub(pair.publicKey, { permissions, expectedPermissions: permissions });
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  const result = await broker.getPublisherInstallationToken({
    owner: "acme",
    repo: "demo",
    approvalScopes: ["github-publish", "github-workflows"],
  });
  assert.equal(result.permissions.workflows, "write");
  assert.deepEqual(calls[1].body.permissions, permissions);
});

test("GitHub App broker refuses unknown or duplicate approval scopes before requesting a token", async () => {
  const pair = keys("pkcs8");
  const { calls, fetchImpl } = mockGitHub(pair.publicKey);
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  await assert.rejects(() => broker.getPublisherInstallationToken({ owner: "acme", repo: "demo", approvalScopes: ["actions-write"] }), /invalid approval scopes/i);
  await assert.rejects(() => broker.getPublisherInstallationToken({ owner: "acme", repo: "demo", approvalScopes: ["github-publish", "github-workflows", "github-workflows"] }), /invalid approval scopes/i);
  assert.equal(calls.length, 0);
});

test("GitHub App broker rejects an installation token with broader or insufficient permissions", async () => {
  const pair = keys("pkcs8");
  const { fetchImpl } = mockGitHub(pair.publicKey, { permissions: { contents: "read", pull_requests: "write" }, expectedPermissions: { contents: "write", pull_requests: "write" } });
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  await assert.rejects(() => broker.getPublisherInstallationToken({ owner: "acme", repo: "demo", approvalScopes: ["github-publish"] }), /permission/i);
});

test("GitHub App broker rejects a token with an invalid expiry window", async () => {
  const pair = keys("pkcs8");
  const { fetchImpl } = mockGitHub(pair.publicKey, { expiresAt: new Date(now + 10_000).toISOString() });
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  await assert.rejects(() => broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" }), /expiry/i);
});

test("GitHub App broker rejects malformed identities and private keys", async () => {
  const pair = keys("pkcs8");
  assert.throws(() => createGitHubAppTokenBroker({
    appId: "not-an-id", installationId, privateKeyPem: pair.privateKey,
  }), /App ID/i);
  assert.throws(() => createGitHubAppTokenBroker({
    appId, installationId, privateKeyPem: "not a PEM key",
  }), /private key/i);
});


test("GitHub App broker rejects non-canonical API origins before sending signed credentials", () => {
  const pair = keys("pkcs8");
  assert.throws(() => createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    apiBaseUrl: "https://attacker.example/",
    fetchImpl: async () => { throw new Error("must not send signed JWT"); },
    now: () => now,
  }), /canonical api.github.com HTTPS origin/i);
});


test("read-only GitHub token rejects an unexpected write permission", async () => {
  const pair = keys("pkcs8");
  const { fetchImpl } = mockGitHub(pair.publicKey, {
    permissions: { contents: "write" },
    expectedPermissions: { contents: "read" },
  });
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  await assert.rejects(
    () => broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" }),
    /unexpected permission/i,
  );
});

test("publisher token cannot be requested without the explicit github-publish scope", async () => {
  const pair = keys("pkcs8");
  const { calls, fetchImpl } = mockGitHub(pair.publicKey);
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  await assert.rejects(
    () => broker.getPublisherInstallationToken({ owner: "acme", repo: "demo" }),
    /github-publish approval scope/i,
  );
  assert.equal(calls.length, 0);
});


test("GitHub App broker verifies the installation identity and repository selection", async () => {
  const pair = keys("pkcs8");
  const { calls, fetchImpl } = mockGitHub(pair.publicKey);
  const broker = createGitHubAppTokenBroker({
    appId,
    installationId,
    privateKeyPem: pair.privateKey,
    fetchImpl,
    now: () => now,
  });
  const result = await broker.getInstallationInfo();
  assert.equal(result.id, Number(installationId));
  assert.equal(result.appId, Number(appId));
  assert.equal(result.accountLogin, "acme");
  assert.equal(result.repositorySelection, "selected");
  assert.deepEqual(result.permissions, { contents: "write", pull_requests: "write" });
  assert.equal(calls.length, 1);
});


test("GitHub App broker refuses repositories outside the configured installation", async () => {
  const pair = keys("pkcs8");
  const { calls, fetchImpl } = mockGitHub(pair.publicKey, {
    repositoryInstallation: {
      id: 999999,
      app_id: Number(appId),
      account: { login: "acme", type: "Organization" },
      repository_selection: "selected",
    },
  });
  const broker = createGitHubAppTokenBroker({
    appId, installationId, privateKeyPem: pair.privateKey, fetchImpl, now: () => now,
  });
  await assert.rejects(
    () => broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" }),
    /does not cover the target repository/i,
  );
  assert.equal(calls.length, 1);
});

test("GitHub App broker rejects an installation token that includes a different repository", async () => {
  const pair = keys("pkcs8");
  const { fetchImpl } = mockGitHub(pair.publicKey, {
    issuedRepositories: [{ id: 111111, name: "other", full_name: "acme/other" }],
  });
  const broker = createGitHubAppTokenBroker({
    appId, installationId, privateKeyPem: pair.privateKey, fetchImpl, now: () => now,
  });
  await assert.rejects(
    () => broker.getReadOnlyInstallationToken({ owner: "acme", repo: "demo" }),
    /not restricted to the requested repository/i,
  );
});
