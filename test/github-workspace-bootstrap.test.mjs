import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGitHubWorkspaceBootstrap } from "../runtime/github-workspace-bootstrap.mjs";

const sha1 = (bytes) => createHash("sha1").update(Buffer.concat([
  Buffer.from(`blob ${bytes.length}\0`), bytes,
])).digest("hex");

test("bootstrap materializes only the pinned GitHub source through the per-Work gateway", async () => {
  const bytes = Buffer.from("export const answer = 42;\n");
  const blobSha = sha1(bytes);
  const commitSha = "a".repeat(40);
  const treeSha = "b".repeat(40);
  const calls = [];
  const parent = await mkdtemp(path.join(os.tmpdir(), "ngen-bootstrap-test-"));
  const fetchImpl = async (request) => {
    const url = new URL(request.url);
    calls.push({
      url: url.toString(),
      workId: request.headers.get("x-ngen-work-id"),
      auth: request.headers.get("authorization"),
    });
    if (url.pathname === "/repos/acme/demo/commits/main") {
      return Response.json({ sha: commitSha, commit: { tree: { sha: treeSha } } });
    }
    if (url.pathname === `/repos/acme/demo/git/trees/${treeSha}`) {
      return Response.json({ truncated: false, tree: [{
        type: "blob", path: "src/index.mjs", sha: blobSha, size: bytes.length, mode: "100644",
      }] });
    }
    if (url.pathname === `/repos/acme/demo/git/blobs/${blobSha}`) {
      return Response.json({ sha: blobSha, size: bytes.length, encoding: "base64", content: bytes.toString("base64") });
    }
    return new Response("unexpected endpoint", { status: 404 });
  };

  const canonicalize = (value) => Array.isArray(value) ? value.map(canonicalize) :
    value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])])) : value;
  const approvedManifest = {
    schemaVersion: "ngen.github-source-manifest.v1",
    owner: "acme", repo: "demo", ref: "main", commitSha, treeSha,
    files: [{ path: "src/index.mjs", gitBlobSha: blobSha, byteLength: bytes.length, mode: "100644" }],
    totalBytes: bytes.length,
  };
  const expectedSourceDigest = createHash("sha256").update(JSON.stringify(canonicalize(approvedManifest))).digest("hex");

  try {
    const prepared = await createGitHubWorkspaceBootstrap({
      owner: "acme", repo: "demo", branch: "main", commitSha,
      workId: "work-123", bridgeToken: "x".repeat(64),
      includePaths: ["src"], expectedSourceDigest,
      fetchImpl, workspaceParent: parent,
    });
    assert.equal(prepared.workspace.commitSha, commitSha);
    assert.equal(prepared.workspace.treeSha, treeSha);
    assert.equal(prepared.workspace.fileCount, 1);
    assert.equal(prepared.sourceManifestDigest, expectedSourceDigest);
    assert.equal(await readFile(path.join(prepared.workspace.workspaceRoot, "src/index.mjs"), "utf8"), bytes.toString());
    assert.equal(calls.length, 3);
    assert.ok(calls.every((call) => call.url.startsWith("https://github.internal/")));
    assert.ok(calls.every((call) => call.workId === "work-123"));
    assert.ok(calls.every((call) => call.auth === "Bearer " + "x".repeat(64)));
    assert.equal(await prepared.dispose(), true);
    assert.equal(await prepared.dispose(), false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("bootstrap refuses a branch that no longer resolves to the approved commit", async () => {
  const parent = await mkdtemp(path.join(os.tmpdir(), "ngen-bootstrap-test-"));
  try {
    await assert.rejects(createGitHubWorkspaceBootstrap({
      owner: "acme", repo: "demo", branch: "main", commitSha: "a".repeat(40),
      workId: "work-123", bridgeToken: "x".repeat(64), workspaceParent: parent,
      fetchImpl: async () => Response.json({
        sha: "c".repeat(40), commit: { tree: { sha: "b".repeat(40) } },
      }),
    }), /expectedCommitSha/);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
