import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile, unlink, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGitHubWorkspaceAdapter } from "../kernel/github-workspace.mjs";
import { createEventStore } from "../kernel/store.mjs";
import { createWorkspaceSnapshot } from "../kernel/workspace-snapshot.mjs";

const COMMIT = "a".repeat(40);
const TREE = "b".repeat(40);
const TOKEN = "github-token-for-tests-only";
const gitBlobSha = (bytes) => createHash("sha1")
  .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])).digest("hex");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json" },
});

function fixture(entries = null, overrides = {}) {
  const files = new Map([
    ["src/value.mjs", Buffer.from("export const value = 1;\n")],
    ["src/old.mjs", Buffer.from("export const oldValue = true;\n")],
  ]);
  const blobs = new Map([...files].map(([filePath, bytes]) => {
    const sha = gitBlobSha(bytes);
    return [sha, { sha, size: bytes.length, encoding: "base64", content: bytes.toString("base64") }];
  }));
  const treeEntries = entries ?? [...files].map(([filePath, bytes]) => ({
    path: filePath, mode: "100644", type: "blob", sha: gitBlobSha(bytes), size: bytes.length,
  }));
  const calls = [];
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed.toString(), method: init.method, authorization: init.headers.authorization });
    assert.equal(init.method, "GET");
    assert.equal(init.headers.authorization, `Bearer ${TOKEN}`);
    if (parsed.pathname.endsWith(`/repos/acme/demo/commits/main`)) {
      return json({ sha: overrides.commitSha ?? COMMIT, commit: { tree: { sha: TREE } } });
    }
    if (parsed.pathname.endsWith(`/repos/acme/demo/git/trees/${TREE}`)) {
      return json({ truncated: overrides.truncated ?? false, tree: treeEntries });
    }
    const match = parsed.pathname.match(/\/repos\/acme\/demo\/git\/blobs\/([a-f0-9]{40})$/);
    if (match) {
      const blob = blobs.get(match[1]);
      if (overrides.tamperBlob) return json({ ...blob, sha: "f".repeat(40) });
      return json(blob ?? {}, blob ? 200 : 404);
    }
    throw new Error(`Unexpected GitHub API path: ${parsed.pathname}`);
  };
  return { files, blobs, treeEntries, calls, fetchImpl };
}

test("imports a pinned GitHub commit, verifies Git blob SHA-1, and builds a read-only candidate bundle", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-adapter-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({
    owner: "acme", repo: "demo", ref: "main", expectedCommitSha: COMMIT, workspaceParent: root,
  });
  assert.equal(workspace.commitSha, COMMIT);
  assert.equal(workspace.treeSha, TREE);
  assert.equal(workspace.sourceProvenance.kind, "github");
  assert.equal(workspace.sourceProvenance.commitSha, COMMIT);
  assert.equal(workspace.fileCount, 2);
  assert.equal(await readFile(path.join(workspace.workspaceRoot, "src/value.mjs"), "utf8"), "export const value = 1;\n");

  await writeFile(path.join(workspace.workspaceRoot, "src/value.mjs"), "export const value = 2;\n");
  await unlink(path.join(workspace.workspaceRoot, "src/old.mjs"));
  await writeFile(path.join(workspace.workspaceRoot, "src/new.mjs"), "export const added = true;\n");
  const candidate = await adapter.createCandidateBundle({ workspace });
  assert.equal(candidate.schemaVersion, "ngen.github-candidate.v1");
  assert.equal(candidate.source.baseCommitSha, COMMIT);
  assert.deepEqual(candidate.changes.map((change) => [change.path, change.action]), [
    ["src/new.mjs", "add"],
    ["src/old.mjs", "delete"],
    ["src/value.mjs", "modify"],
  ]);
  assert.match(candidate.candidateDigest, /^[a-f0-9]{64}$/);
  assert.ok(fake.calls.every((call) => call.method === "GET"));
  assert.equal(await adapter.disposeWorkspace(workspace), true);
  await assert.rejects(() => adapter.createCandidateBundle({ workspace }), /live workspace/i);
});

test("rejects a moved Git ref before reading any repository blobs", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-moved-ref-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  await assert.rejects(() => adapter.loadRepository({
    owner: "acme", repo: "demo", ref: "main", expectedCommitSha: "c".repeat(40), workspaceParent: root,
  }), /ref moved/i);
  assert.equal(fake.calls.length, 1);
});

test("rejects truncated trees, symlinks, submodules, traversal paths and sensitive files", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-reject-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cases = [
    { name: "truncated tree", fake: fixture(null, { truncated: true }), pattern: /truncated/i },
    { name: "symlink", fake: fixture([{ path: "src/link", mode: "120000", type: "blob", sha: "d".repeat(40), size: 4 }]), pattern: /unsupported Git file mode/i },
    { name: "submodule", fake: fixture([{ path: "vendor/lib", mode: "160000", type: "commit", sha: "d".repeat(40) }]), pattern: /submodules are not materialized/i },
    { name: "traversal", fake: fixture([{ path: "../outside", mode: "100644", type: "blob", sha: "d".repeat(40), size: 1 }]), pattern: /path traversal/i },
    { name: "secret", fake: fixture([{ path: ".env", mode: "100644", type: "blob", sha: "d".repeat(40), size: 1 }]), pattern: /sensitive path/i },
    { name: "git metadata", fake: fixture([{ path: ".git/config", mode: "100644", type: "blob", sha: "d".repeat(40), size: 1 }]), pattern: /sensitive path/i },
    { name: "cloud credentials", fake: fixture([{ path: ".aws/credentials", mode: "100644", type: "blob", sha: "d".repeat(40), size: 1 }]), pattern: /sensitive path/i },
    { name: "drive path", fake: fixture([{ path: "C:/outside", mode: "100644", type: "blob", sha: "d".repeat(40), size: 1 }]), pattern: /invalid relative path/i },
  ];
  for (const item of cases) {
    const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: item.fake.fetchImpl });
    await assert.rejects(() => adapter.loadRepository({
      owner: "acme", repo: "demo", ref: "main", workspaceParent: root,
    }), item.pattern, item.name);
  }
});

test("rejects Git blob bytes that do not match the pinned Git object SHA", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-bad-blob-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture(null, { tamperBlob: true });
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  await assert.rejects(() => adapter.loadRepository({
    owner: "acme", repo: "demo", ref: "main", workspaceParent: root,
  }), /blob response identity mismatch/i);
});

test("candidate export refuses symbolic links and never writes to GitHub", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-symlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({ owner: "acme", repo: "demo", ref: "main", workspaceParent: root });
  await symlink("/etc/passwd", path.join(workspace.workspaceRoot, "src/link"));
  await assert.rejects(() => adapter.createCandidateBundle({ workspace }), /symbolic link/i);
  assert.ok(fake.calls.every((call) => call.method === "GET"));
  await adapter.disposeWorkspace(workspace);
});

test("enforces file and total-byte limits before blob materialization", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-limits-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({
    token: TOKEN, fetchImpl: fake.fetchImpl,
    limits: { maxFiles: 1, maxFileBytes: 16, maxTotalBytes: 32 },
  });
  await assert.rejects(() => adapter.loadRepository({
    owner: "acme", repo: "demo", ref: "main", workspaceParent: root,
  }), /workspace limit/i);
});


test("withRepositoryWorkspace always disposes its temporary workspace", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-with-workspace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  let materializedRoot;
  await assert.rejects(() => adapter.withRepositoryWorkspace({
    owner: "acme", repo: "demo", ref: "main", workspaceParent: root,
  }, async (workspace) => {
    materializedRoot = workspace.workspaceRoot;
    throw new Error("mission callback failed");
  }), /mission callback failed/i);
  await assert.rejects(() => readFile(path.join(materializedRoot, "src/value.mjs")), { code: "ENOENT" });
});

test("includePaths materializes only the explicitly selected repository areas", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-include-paths-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({
    owner: "acme", repo: "demo", ref: "main", includePaths: ["src/value.mjs"], workspaceParent: root,
  });
  assert.deepEqual(workspace.files.map((file) => file.path), ["src/value.mjs"]);
  assert.equal(workspace.fileCount, 1);
  await adapter.disposeWorkspace(workspace);
});


function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
  return value;
}
const canonicalJson = (value) => JSON.stringify(canonicalValue(value));

test("records a candidate only after verified completion and exact source/target reconciliation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-record-candidate-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({ owner: "acme", repo: "demo", ref: "main", workspaceParent: root });
  const targetBytes = Buffer.from("export const value = 2;\n");
  await writeFile(path.join(workspace.workspaceRoot, "src/value.mjs"), targetBytes);
  const candidate = await adapter.createCandidateBundle({ workspace });
  await mkdir(path.join(workspace.workspaceRoot, "test"));
  const snapshot = await createWorkspaceSnapshot({ workspaceRoot: workspace.workspaceRoot, allowedPaths: ["src"], protectedPaths: ["test"], readOnlyPaths: ["test"] });
  const store = createEventStore(path.join(root, "journal"));
  const workId = "work-candidate-recording";
  await store.appendEvent({
    workId, type: "work.accepted",
    payload: {
      allowedPaths: ["src"],
      snapshotReadOnlyPaths: ["test"],
      protectedPaths: ["test"],
      snapshotLimits: {},
      sourceProvenance: workspace.sourceProvenance,
    },
  });
  await store.appendEvent({
    workId, type: "work.completed",
    payload: {
      status: "verified",
      targetDigest: sha256(targetBytes),
      verificationTargetPath: "src/value.mjs",
      verificationTargetSha256: sha256(targetBytes),
      verificationSnapshotSha256: snapshot.snapshotSha256,
      sourceProvenance: workspace.sourceProvenance,
    },
  });
  const recorded = await adapter.recordCandidateBundle({ store, workId, candidate, workspace });
  assert.equal(recorded.candidateDigest, candidate.candidateDigest);
  const events = await store.readEvents(workId);
  const event = events.find((item) => item.type === "github.candidate_prepared");
  assert.equal(event.payload.baseCommitSha, COMMIT);
  assert.equal(event.payload.verificationTargetSha256, sha256(targetBytes));
  assert.ok(event.payload.artifactRef);
  await adapter.disposeWorkspace(workspace);
});

test("refuses to record a candidate when Work is unverified or candidate content was tampered", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-candidate-tamper-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({ owner: "acme", repo: "demo", ref: "main", workspaceParent: root });
  const targetBytes = Buffer.from("export const value = 2;\n");
  await writeFile(path.join(workspace.workspaceRoot, "src/value.mjs"), targetBytes);
  const candidate = await adapter.createCandidateBundle({ workspace });
  await mkdir(path.join(workspace.workspaceRoot, "test"));
  const snapshot = await createWorkspaceSnapshot({ workspaceRoot: workspace.workspaceRoot, allowedPaths: ["src"], protectedPaths: ["test"], readOnlyPaths: ["test"] });
  const store = createEventStore(path.join(root, "journal"));
  const workId = "work-unverified-candidate";
  await store.appendEvent({
    workId, type: "work.accepted",
    payload: { allowedPaths: ["src"], snapshotReadOnlyPaths: ["test"], protectedPaths: ["test"], snapshotLimits: {}, sourceProvenance: workspace.sourceProvenance },
  });
  await assert.rejects(() => adapter.recordCandidateBundle({ store, workId, candidate, workspace }), /verified Work completion/i);

  await store.appendEvent({
    workId, type: "work.completed",
    payload: {
      status: "verified", targetDigest: sha256(targetBytes),
      verificationTargetPath: "src/value.mjs", verificationTargetSha256: sha256(targetBytes),
      verificationSnapshotSha256: snapshot.snapshotSha256,
      sourceProvenance: workspace.sourceProvenance,
    },
  });
  const tampered = JSON.parse(JSON.stringify(candidate));
  tampered.changes[0].contentBase64 = Buffer.from("tampered bytes").toString("base64");
  const { candidateDigest, ...unsigned } = tampered;
  tampered.candidateDigest = sha256(Buffer.from(canonicalJson(unsigned)));
  await assert.rejects(() => adapter.recordCandidateBundle({ store, workId, candidate: tampered, workspace }), /content digest mismatch/i);
  await adapter.disposeWorkspace(workspace);
});


test("refuses a candidate workspace changed after the exact verifier snapshot", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-github-post-verification-change-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fake = fixture();
  const adapter = createGitHubWorkspaceAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  const workspace = await adapter.loadRepository({ owner: "acme", repo: "demo", ref: "main", workspaceParent: root });
  const targetBytes = Buffer.from("export const value = 2;\n");
  await writeFile(path.join(workspace.workspaceRoot, "src/value.mjs"), targetBytes);
  await mkdir(path.join(workspace.workspaceRoot, "test"));
  const verifiedSnapshot = await createWorkspaceSnapshot({
    workspaceRoot: workspace.workspaceRoot,
    allowedPaths: ["src"], protectedPaths: ["test"], readOnlyPaths: ["test"],
  });
  const store = createEventStore(path.join(root, "journal"));
  const workId = "work-post-verification-change";
  await store.appendEvent({
    workId, type: "work.accepted",
    payload: {
      allowedPaths: ["src"], snapshotReadOnlyPaths: ["test"],
      protectedPaths: ["test"], snapshotLimits: {},
      sourceProvenance: workspace.sourceProvenance,
    },
  });
  await store.appendEvent({
    workId, type: "work.completed",
    payload: {
      status: "verified", targetDigest: sha256(targetBytes),
      verificationTargetPath: "src/value.mjs", verificationTargetSha256: sha256(targetBytes),
      verificationSnapshotSha256: verifiedSnapshot.snapshotSha256,
      sourceProvenance: workspace.sourceProvenance,
    },
  });
  await writeFile(path.join(workspace.workspaceRoot, "src/old.mjs"), "changed after verification\n");
  const candidate = await adapter.createCandidateBundle({ workspace });
  await assert.rejects(
    () => adapter.recordCandidateBundle({ store, workId, candidate, workspace }),
    /no longer matches the exact snapshot/i,
  );
  await adapter.disposeWorkspace(workspace);
});


test("rejects non-canonical API origins before sending the repository token", () => {
  assert.throws(() => createGitHubWorkspaceAdapter({
    token: TOKEN,
    apiBaseUrl: "https://attacker.example/",
    fetchImpl: async () => { throw new Error("must not send credentials"); },
  }), /canonical api\\.github\\.com HTTPS origin/i);
});
