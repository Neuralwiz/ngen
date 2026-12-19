import assert from "node:assert/strict";
import test from "node:test";
import {
  createGitHubConnectionStateToken,
  deleteGitHubAppConnection,
  readGitHubAppConnection,
  readGitHubAppRegistration,
  verifyGitHubConnectionStateToken,
  writeGitHubAppConnection,
  writeGitHubAppRegistration,
} from "../cloudflare/src/github-connection-vault.mjs";

const SECRET = "test-operator-secret-with-at-least-thirty-two-bytes";
const PEM = "-----BEGIN PRIVATE KEY-----\n" + "A".repeat(180) + "\n-----END PRIVATE KEY-----";

class MemoryR2 {
  objects = new Map();

  async get(key) {
    const value = this.objects.get(key);
    if (!value) return null;
    return {
      size: new TextEncoder().encode(value).length,
      async text() { return value; },
    };
  }

  async put(key, value, options = {}) {
    this.objects.set(key, String(value));
    this.lastPutOptions = options;
  }

  async delete(key) {
    this.objects.delete(key);
  }
}

function env() {
  return { NGEN_OPERATOR_TOKEN: SECRET, NGEN_SNAPSHOTS: new MemoryR2() };
}

test("GitHub App credentials are encrypted at rest and unavailable as an installation until verified", async () => {
  const target = env();
  assert.equal(await readGitHubAppRegistration(target), null);
  assert.equal(await readGitHubAppConnection(target), null);

  await writeGitHubAppRegistration(target, {
    appId: 123456,
    slug: "ngen-agent",
    privateKeyPem: PEM,
  });

  const stored = target.NGEN_SNAPSHOTS.objects.get("connections/github-app/v1.enc");
  assert.equal(typeof stored, "string");
  assert.equal(stored.includes(PEM), false);
  assert.equal(stored.includes("123456"), false);

  const registration = await readGitHubAppRegistration(target);
  assert.equal(registration.appId, "123456");
  assert.equal(registration.slug, "ngen-agent");
  assert.equal(registration.privateKeyPem, PEM);
  assert.equal(registration.installationId, null);
  assert.equal(await readGitHubAppConnection(target), null);
});

test("GitHub App installation metadata is stored with the encrypted registration", async () => {
  const target = env();
  await writeGitHubAppRegistration(target, { appId: 123456, slug: "ngen-agent", privateKeyPem: PEM });
  const result = await writeGitHubAppConnection(target, {
    installationId: 654321,
    accountLogin: "neuralwiz",
    repositorySelection: "selected",
    permissions: { contents: "write", pull_requests: "write", metadata: "read" },
  });
  assert.equal(result.installationId, "654321");
  assert.equal(result.accountLogin, "neuralwiz");
  assert.equal(result.repositorySelection, "selected");

  const connection = await readGitHubAppConnection(target);
  assert.equal(connection.appId, "123456");
  assert.equal(connection.installationId, "654321");
  assert.equal(connection.accountLogin, "neuralwiz");
  assert.deepEqual(connection.permissions, { contents: "write", pull_requests: "write", metadata: "read" });
});

test("GitHub App vault fails closed after ciphertext tampering and supports disconnect", async () => {
  const target = env();
  await writeGitHubAppRegistration(target, { appId: 123456, slug: "ngen-agent", privateKeyPem: PEM });
  const stored = target.NGEN_SNAPSHOTS.objects.get("connections/github-app/v1.enc");
  const envelope = JSON.parse(stored);
  envelope.ciphertext = (envelope.ciphertext[0] === "A" ? "B" : "A") + envelope.ciphertext.slice(1);
  target.NGEN_SNAPSHOTS.objects.set("connections/github-app/v1.enc", JSON.stringify(envelope));
  await assert.rejects(() => readGitHubAppRegistration(target), /vault_invalid/i);
  await deleteGitHubAppConnection(target);
  assert.equal(await readGitHubAppRegistration(target), null);
});

test("GitHub connection state tokens are signed, stage-bound, and expire", async () => {
  const now = 1_800_000_000_000;
  const install = await createGitHubConnectionStateToken(SECRET, {
    workId: "connection-github-123",
    stage: "install",
    ttlMs: 120_000,
    now,
  });
  const manifest = await createGitHubConnectionStateToken(SECRET, {
    workId: "connection-github-123",
    stage: "manifest",
    ttlMs: 120_000,
    now,
    nextState: install.token,
  });

  const verified = await verifyGitHubConnectionStateToken(manifest.token, SECRET, {
    stage: "manifest", now: now + 1_000,
  });
  assert.equal(verified.workId, "connection-github-123");
  assert.equal(verified.nextState, install.token);
  assert.equal(await verifyGitHubConnectionStateToken(manifest.token, "wrong-secret-with-at-least-thirty-two-bytes", {
    stage: "manifest", now: now + 1_000,
  }), null);
  assert.equal(await verifyGitHubConnectionStateToken(manifest.token, SECRET, {
    stage: "install", now: now + 1_000,
  }), null);
  assert.equal(await verifyGitHubConnectionStateToken(manifest.token, SECRET, {
    stage: "manifest", now: now + 121_000,
  }), null);
  const parts = manifest.token.split(".");
  const tampered = parts[0] + "." + parts[1] + "." + (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal(await verifyGitHubConnectionStateToken(tampered, SECRET, {
    stage: "manifest", now: now + 1_000,
  }), null);
});
