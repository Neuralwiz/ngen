import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { handleSnapshotStoreRequest, readCommittedSnapshot, snapshotCapabilityScope } from "../cloudflare/src/snapshot-store.mjs";
import { createInternalCapability } from "../cloudflare/work-journal-protocol.mjs";
import { createR2WorkspaceSnapshotStore } from "../cloudflare/snapshot-store-client.mjs";
import { createWorkspaceSnapshot, verifyWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";

const TOKEN = "test-only-high-entropy-token-0123456789abcdef";
const WORK_ID = "work-r2-readback-001";

class MemoryR2 {
  objects = new Map();

  async put(key, value, options = {}) {
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.objects.has(key)) return null;
    const bytes = typeof value === "string"
      ? new TextEncoder().encode(value)
      : value instanceof Uint8Array
        ? new Uint8Array(value)
        : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : null;
    if (!bytes) throw new TypeError("Unsupported test object body");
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

async function makeSnapshot(t, fileCount = 2) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-r2-readback-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  for (let index = 0; index < fileCount; index += 1) {
    await writeFile(path.join(root, "src", `file-${index}.txt`), `unique snapshot payload ${index}\n`);
  }
  t.after(() => rm(root, { recursive: true, force: true }));
  return createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });
}

function setup({ tamperBlobRead = false, beforeHandle = null } = {}) {
  const bucket = new MemoryR2();
  const env = { NGEN_SNAPSHOTS: bucket, NGEN_OPERATOR_TOKEN: TOKEN };
  const fetchImpl = async (input, init) => {
    const incoming = input instanceof Request ? input : new Request(input, init);
    const pathname = new URL(incoming.url).pathname;
    let body;
    if (incoming.method === "PUT") body = new Uint8Array(await incoming.arrayBuffer());
    else if (incoming.method === "POST" && pathname === "/internal/v1/snapshots") body = await incoming.json();
    const headers = new Headers(incoming.headers);
    const workId = headers.get("x-ngen-work-id") ?? body?.workId;
    const attemptId = headers.get("x-ngen-attempt-id") ?? body?.attemptId;
    if (workId) headers.set("x-ngen-work-id", workId);
    if (attemptId) headers.set("x-ngen-attempt-id", attemptId);
    const scope = snapshotCapabilityScope(new Request(incoming.url, { method: incoming.method, headers }));
    if (!scope || !workId || !attemptId) throw new Error("snapshot test request missing capability scope");
    const capability = await createInternalCapability(TOKEN, {
      audience: "snapshot-store", workId, attemptId, scope,
    });
    headers.set("authorization", "Bearer " + capability);
    if (body !== undefined && !(body instanceof Uint8Array) && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    const request = new Request(incoming.url, {
      method: incoming.method,
      headers,
      ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
    });
    await beforeHandle?.(request);
    const response = await handleSnapshotStoreRequest(request, env) ?? new Response("not found", { status: 404 });
    if (!tamperBlobRead || request.method !== "GET" || !new URL(request.url).pathname.includes("/blobs/")) return response;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (response.status !== 200 || bytes.length === 0) return new Response(bytes, response);
    bytes[0] ^= 1;
    return new Response(bytes, { status: response.status, headers: response.headers });
  };
  return { bucket, env, fetchImpl };
}

test("R2 client uploads, reads back and reconstructs the exact committed snapshot", async (t) => {
  const snapshot = await makeSnapshot(t);
  const { fetchImpl, bucket } = setup();
  const store = createR2WorkspaceSnapshotStore({
    endpoint: "https://ngen.test/",
    token: TOKEN,
    fetchImpl,
  });
  const context = {
    workId: WORK_ID,
    attemptId: randomUUID(),
    deadlineAt: Date.now() + 60_000,
    maxBytes: snapshot.totalBytes,
  };

  const staged = await store.put(snapshot, context);
  assert.equal(staged.readBackVerified, true);
  assert.equal(staged.snapshotSha256, snapshot.snapshotSha256);

  const reconstructed = await store.get(staged.snapshotRef, context);
  const containerSnapshot = await readCommittedSnapshot(bucket, {
    snapshotRef: staged.snapshotRef,
    workId: context.workId,
    attemptId: context.attemptId,
  });
  const integrity = verifyWorkspaceSnapshot(reconstructed);
  assert.equal(integrity.valid, true);
  assert.equal(reconstructed.snapshotSha256, snapshot.snapshotSha256);
  assert.equal(reconstructed.totalBytes, snapshot.totalBytes);
  assert.equal(containerSnapshot.workId, context.workId);
  assert.equal(containerSnapshot.attemptId, context.attemptId);
  assert.equal(containerSnapshot.snapshotSha256, snapshot.snapshotSha256);
  assert.equal(containerSnapshot.totalBytes, snapshot.totalBytes);
  assert.deepEqual(containerSnapshot.entries.map((entry) => entry.path), snapshot.manifest.entries.map((entry) => entry.path));
  for (const entry of containerSnapshot.entries) {
    assert.deepEqual(Buffer.from(entry.bytes), snapshot.blobs.get(`sha256:${entry.sha256}`));
  }
  await assert.rejects(
    readCommittedSnapshot(bucket, { snapshotRef: staged.snapshotRef, workId: "other-work", attemptId: context.attemptId }),
    /outside Work\/attempt scope/i,
  );
  assert.deepEqual(reconstructed.manifest, snapshot.manifest);
  assert.deepEqual([...reconstructed.blobs.keys()].sort(), [...snapshot.blobs.keys()].sort());
  for (const [blobRef, bytes] of snapshot.blobs) {
    assert.deepEqual(reconstructed.blobs.get(blobRef), bytes);
  }
});

test("R2 read-back remains scoped to the original Work and execution attempt", async (t) => {
  const snapshot = await makeSnapshot(t);
  const { fetchImpl } = setup();
  const store = createR2WorkspaceSnapshotStore({
    endpoint: "https://ngen.test/",
    token: TOKEN,
    fetchImpl,
  });
  const context = {
    workId: WORK_ID,
    attemptId: randomUUID(),
    deadlineAt: Date.now() + 60_000,
    maxBytes: snapshot.totalBytes,
  };
  const staged = await store.put(snapshot, context);

  await assert.rejects(
    store.get(staged.snapshotRef, { ...context, workId: "another-work" }),
    /HTTP 404/,
  );
  await assert.rejects(
    store.get(staged.snapshotRef, { ...context, attemptId: randomUUID() }),
    /HTTP 404/,
  );
});

test("R2 client refuses a read-back whose blob bytes differ from the committed digest", async (t) => {
  const snapshot = await makeSnapshot(t);
  const { fetchImpl } = setup({ tamperBlobRead: true });
  const store = createR2WorkspaceSnapshotStore({
    endpoint: "https://ngen.test/",
    token: TOKEN,
    fetchImpl,
  });
  await assert.rejects(
    store.put(snapshot, {
      workId: WORK_ID,
      attemptId: randomUUID(),
      deadlineAt: Date.now() + 60_000,
      maxBytes: snapshot.totalBytes,
    }),
    /digest or length verification|failed manifest, blob or digest/i,
  );
});

test("R2 blob upload and read-back use bounded parallel transfers", async (t) => {
  const snapshot = await makeSnapshot(t, 7);
  const active = { PUT: 0, GET: 0 };
  const maximum = { PUT: 0, GET: 0 };
  const { fetchImpl } = setup({
    beforeHandle: async (request) => {
      const url = new URL(request.url);
      const method = request.method;
      if (!url.pathname.includes("/blobs/") || !Object.hasOwn(active, method)) return;
      active[method] += 1;
      maximum[method] = Math.max(maximum[method], active[method]);
      await new Promise((resolve) => setTimeout(resolve, 8));
      active[method] -= 1;
    },
  });
  const store = createR2WorkspaceSnapshotStore({ endpoint: "https://ngen.test/", token: TOKEN, fetchImpl });
  const staged = await store.put(snapshot, {
    workId: WORK_ID, attemptId: randomUUID(), deadlineAt: Date.now() + 60_000, maxBytes: snapshot.totalBytes,
  });
  assert.equal(staged.readBackVerified, true);
  assert.ok(maximum.PUT > 1, `expected concurrent uploads, observed ${maximum.PUT}`);
  assert.ok(maximum.GET > 1, `expected concurrent read-back, observed ${maximum.GET}`);
  assert.ok(maximum.PUT <= 4, `upload concurrency exceeded limit: ${maximum.PUT}`);
  assert.ok(maximum.GET <= 4, `read concurrency exceeded limit: ${maximum.GET}`);
});

test("R2 transfer concurrency configuration is strictly bounded", () => {
  const base = { endpoint: "https://ngen.test/", token: TOKEN, fetchImpl: async () => new Response("{}") };
  assert.throws(() => createR2WorkspaceSnapshotStore({ ...base, maxConcurrentTransfers: 0 }), /bounded fetch settings/);
  assert.throws(() => createR2WorkspaceSnapshotStore({ ...base, maxConcurrentTransfers: 9 }), /bounded fetch settings/);
});
