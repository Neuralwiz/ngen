import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { handleSnapshotStoreRequest, snapshotCapabilityScope } from "../cloudflare/src/snapshot-store.mjs";
import { createInternalCapability } from "../cloudflare/work-journal-protocol.mjs";
import { createR2WorkspaceSnapshotStore } from "../cloudflare/snapshot-store-client.mjs";
import { createWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";

const TOKEN = "test-only-high-entropy-token-0123456789abcdef";
const WORK_ID = "work-test-001";
const ATTEMPT_ID = randomUUID();

class MemoryR2 {
  objects = new Map();

  async put(key, value, options = {}) {
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.objects.has(key)) return null;
    let bytes;
    if (typeof value === "string") bytes = new TextEncoder().encode(value);
    else if (value instanceof Uint8Array) bytes = new Uint8Array(value);
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else throw new TypeError("Unsupported test object body");
    const object = { bytes, size: bytes.byteLength, customMetadata: options.customMetadata ?? {} };
    this.objects.set(key, object);
    return { key, size: object.size, customMetadata: object.customMetadata };
  }

  async get(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    const bytes = new Uint8Array(object.bytes);
    return {
      size: object.size,
      customMetadata: object.customMetadata,
      arrayBuffer: async () => bytes.slice().buffer,
      text: async () => new TextDecoder().decode(bytes),
      body: new Response(bytes).body,
    };
  }

  async head(key) {
    const object = this.objects.get(key);
    return object ? { size: object.size, customMetadata: object.customMetadata } : null;
  }
}

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-r2-staging-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src", "hello.mjs"), "export const hello = 'NGEN';\n");
  t.after(() => rm(root, { recursive: true, force: true }));
  return createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });
}

function setup() {
  const bucket = new MemoryR2();
  const env = { NGEN_SNAPSHOTS: bucket, NGEN_OPERATOR_TOKEN: TOKEN };
  const fetchImpl = async (input, init) => {
    const incoming = input instanceof Request ? input : new Request(input, init);
    const pathname = new URL(incoming.url).pathname;
    const body = incoming.method === "PUT" ? new Uint8Array(await incoming.arrayBuffer())
      : incoming.method === "POST" && pathname === "/internal/v1/snapshots" ? await incoming.json()
      : undefined;
    return call(env, incoming.method, new URL(incoming.url).pathname, {
      body,
      headers: Object.fromEntries(incoming.headers.entries()),
    }) ?? new Response("not found", { status: 404 });
  };
  return { bucket, env, fetchImpl };
}

async function call(env, method, pathname, { body, headers = {}, token = TOKEN } = {}) {
  const normalizedHeaders = new Headers(headers);
  const workId = normalizedHeaders.get("x-ngen-work-id") ?? body?.workId;
  const attemptId = normalizedHeaders.get("x-ngen-attempt-id") ?? body?.attemptId;
  if (workId) normalizedHeaders.set("x-ngen-work-id", workId);
  if (attemptId) normalizedHeaders.set("x-ngen-attempt-id", attemptId);
  if (token) {
    let authorization = token;
    if (token === TOKEN && workId && attemptId) {
      const probe = new Request(`https://ngen.test${pathname}`, { method, headers: normalizedHeaders });
      const scope = snapshotCapabilityScope(probe);
      if (!scope) throw new Error("snapshot test request has no capability scope");
      authorization = await createInternalCapability(TOKEN, {
        audience: "snapshot-store", workId, attemptId, scope,
      });
    }
    normalizedHeaders.set("authorization", `Bearer ${authorization}`);
  }
  if (body !== undefined && !(body instanceof Uint8Array)) normalizedHeaders.set("content-type", "application/json");
  const request = new Request(`https://ngen.test${pathname}`, {
    method,
    headers: normalizedHeaders,
    body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  return handleSnapshotStoreRequest(request, env);
}

async function reserve(env, snapshot, overrides = {}) {
  const response = await call(env, "POST", "/internal/v1/snapshots", {
    body: {
      workId: WORK_ID,
      attemptId: ATTEMPT_ID,
      deadlineAt: Date.now() + 60_000,
      maxBytes: snapshot.totalBytes,
      manifest: snapshot.manifest,
      ...overrides,
    },
  });
  return { response, body: await response.json() };
}

test("R2 staging is authenticated, immutable and bound to Work and attempt", async (t) => {
  const snapshot = await fixture(t);
  const { bucket, env } = setup();
  const reservation = await reserve(env, snapshot);
  assert.equal(reservation.response.status, 200);
  const ref = reservation.body.snapshotRef;
  assert.match(ref, /^ngen1_[a-f0-9]{32}$/);

  for (const digest of reservation.body.blobDigests) {
    const bytes = snapshot.blobs.get(`sha256:${digest}`);
    const uploaded = await call(env, "PUT", `/internal/v1/snapshots/${ref}/blobs/${digest}`, {
      body: new Uint8Array(bytes),
      headers: {
        "x-ngen-byte-length": String(bytes.byteLength),
        "x-ngen-work-id": WORK_ID,
        "x-ngen-attempt-id": ATTEMPT_ID,
      },
    });
    assert.equal(uploaded.status, 200);
  }

  const committed = await call(env, "POST", `/internal/v1/snapshots/${ref}/commit`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(committed.status, 200);
  assert.equal((await committed.json()).snapshotSha256, snapshot.snapshotSha256);

  const manifest = await call(env, "GET", `/internal/v1/snapshots/${ref}/manifest`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(manifest.status, 200);
  assert.deepEqual(await manifest.json(), snapshot.manifest);

  const digest = reservation.body.blobDigests[0];
  const blob = await call(env, "GET", `/internal/v1/snapshots/${ref}/blobs/${digest}`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(blob.status, 200);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), new Uint8Array(snapshot.blobs.get(`sha256:${digest}`)));

  const wrongWork = await call(env, "GET", `/internal/v1/snapshots/${ref}/manifest`, {
    headers: { "x-ngen-work-id": "different-work", "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(wrongWork.status, 404);
  assert.ok(bucket.objects.size >= 4);
});

test("R2 read-back rejects a committed reference whose metadata no longer matches its contract", async (t) => {
  const snapshot = await fixture(t);
  const { bucket, env } = setup();
  const reservation = await reserve(env, snapshot);
  const ref = reservation.body.snapshotRef;
  for (const digest of reservation.body.blobDigests) {
    const bytes = snapshot.blobs.get(`sha256:${digest}`);
    const uploaded = await call(env, "PUT", `/internal/v1/snapshots/${ref}/blobs/${digest}`, {
      body: new Uint8Array(bytes),
      headers: {
        "x-ngen-byte-length": String(bytes.byteLength),
        "x-ngen-work-id": WORK_ID,
        "x-ngen-attempt-id": ATTEMPT_ID,
      },
    });
    assert.equal(uploaded.status, 200);
  }
  const committed = await call(env, "POST", `/internal/v1/snapshots/${ref}/commit`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(committed.status, 200);

  const key = `refs/v1/${ref}.json`;
  const stored = JSON.parse(new TextDecoder().decode(bucket.objects.get(key).bytes));
  stored.manifestKey = "manifests/sha256/" + "f".repeat(64) + ".json";
  bucket.objects.get(key).bytes = new TextEncoder().encode(JSON.stringify(stored));

  const response = await call(env, "GET", `/internal/v1/snapshots/${ref}/manifest`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(response.status, 404);
});

test("R2 staging rejects unauthenticated requests before storage effects", async (t) => {
  const snapshot = await fixture(t);
  const { bucket, env } = setup();
  const result = await reserve(env, snapshot);
  assert.equal(result.response.status, 200);
  const before = bucket.objects.size;
  const response = await call(env, "POST", "/internal/v1/snapshots", {
    token: "wrong-token",
    body: { workId: WORK_ID, attemptId: randomUUID(), deadlineAt: Date.now() + 10_000, maxBytes: 0, manifest: snapshot.manifest },
  });
  assert.equal(response.status, 401);
  assert.equal(bucket.objects.size, before);
});

test("R2 staging refuses altered or incomplete blobs and never publishes a manifest", async (t) => {
  const snapshot = await fixture(t);
  const { env } = setup();
  const reservation = await reserve(env, snapshot);
  const ref = reservation.body.snapshotRef;
  const digest = reservation.body.blobDigests[0];
  const original = new Uint8Array(snapshot.blobs.get(`sha256:${digest}`));
  const alteredBytes = new Uint8Array(original);
  alteredBytes[0] = alteredBytes[0] ^ 1;
  const altered = await call(env, "PUT", `/internal/v1/snapshots/${ref}/blobs/${digest}`, {
    body: alteredBytes,
    headers: {
      "x-ngen-byte-length": String(original.byteLength),
      "x-ngen-work-id": WORK_ID,
      "x-ngen-attempt-id": ATTEMPT_ID,
    },
  });
  assert.equal(altered.status, 422);
  const commit = await call(env, "POST", `/internal/v1/snapshots/${ref}/commit`, {
    headers: { "x-ngen-work-id": WORK_ID, "x-ngen-attempt-id": ATTEMPT_ID },
  });
  assert.equal(commit.status, 409);
});

test("Node snapshot adapter completes the exact authenticated R2 staging protocol", async (t) => {
  const snapshot = await fixture(t);
  const { fetchImpl } = setup();
  const seen = [];
  const recordingFetch = async (url, init) => {
    seen.push({ url: String(url), method: init.method, headers: init.headers });
    return fetchImpl(url, init);
  };
  const store = createR2WorkspaceSnapshotStore({
    endpoint: "https://ngen.test/",
    token: TOKEN,
    fetchImpl: recordingFetch,
  });
  const result = await store.put(snapshot, {
    workId: WORK_ID,
    attemptId: randomUUID(),
    deadlineAt: Date.now() + 60_000,
    maxBytes: snapshot.totalBytes,
  });
  assert.equal(result.snapshotSha256, snapshot.snapshotSha256);
  assert.match(result.snapshotRef, /^ngen1_[a-f0-9]{32}$/);
  assert.equal(seen[0].method, "POST");
  assert.ok(seen.some((item) => item.method === "PUT"));
  const commitIndex = seen.findIndex((item) => item.url.endsWith("/commit"));
  assert.ok(commitIndex > 0);
  assert.equal(seen[commitIndex].method, "POST");
  assert.ok(seen.slice(commitIndex + 1).some((item) => item.method === "GET"));
  assert.equal(seen.at(-1).method, "GET");
  assert.ok(seen.every((item) => !item.url.includes("workspaceRoot")));
});

test("Cloudflare Worker accepts the shared cross-runtime canonical snapshot vector", async () => {
  const { env } = setup();
  const fileSha = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
  const snapshotSha = "e4e45dad5560960babee3a36ad9aded818897e3087528861d84843a5a6dc8401";
  const manifest = {
    schema: "ngen.workspace-snapshot.v1",
    snapshotId: `sha256:${snapshotSha}`,
    entries: [{
      path: "src/hello.txt",
      byteLength: 5,
      sha256: fileSha,
      executable: false,
      blobRef: `sha256:${fileSha}`,
    }],
  };
  const result = await reserve(env, {
    manifest,
    snapshotSha256: snapshotSha,
    totalBytes: 5,
    blobs: new Map([[ `sha256:${fileSha}`, Buffer.from("hello") ]]),
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.snapshotSha256, snapshotSha);
});
