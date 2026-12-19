import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inspectGitHubWorkspace } from "../runtime/github-source-inspection.mjs";
import { verifyGitHubSourceInspection } from "../cloudflare/src/github-source-inspection-verifier.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const gitBlobSha = (bytes) => createHash("sha1").update(Buffer.concat([Buffer.from("blob " + bytes.length + "\0"), bytes])).digest("hex");

async function fixture(t, files = {
  "package.json": JSON.stringify({ name: "sample", version: "1.2.3", scripts: { test: "node --test", build: "node build.mjs" }, dependencies: { a: "1" } }),
  "src/index.mjs": 'import { helper } from "./helper.mjs";\nexport const answer = helper();\n',
  "src/helper.mjs": "export const helper = () => 42;\n",
  "test/index.test.mjs": "import test from 'node:test';\n",
  "README.md": "# Sample\n",
}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-inspection-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entries = [];
  for (const [filePath, value] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const bytes = Buffer.from(value);
    const target = path.join(root, ...filePath.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
    entries.push({ path: filePath, byteLength: bytes.length, sha256: sha256(bytes), gitBlobSha: gitBlobSha(bytes), mode: "100644" });
  }
  return {
    workspace: {
      workspaceRoot: root, files: entries, owner: "acme", repo: "sample",
      ref: "main", commitSha: "a".repeat(40), treeSha: "b".repeat(40), sourceDigest: "c".repeat(64),
    },
    workId: "inspection-test",
    root,
  };
}

test("read-only inspection creates a deterministic, pinned repository map", async (t) => {
  const input = await fixture(t);
  const result = await inspectGitHubWorkspace(input);
  const replay = await inspectGitHubWorkspace(input);
  assert.equal(replay.reportDigest, result.reportDigest);
  assert.equal(result.report.schemaVersion, "ngen.github-source-inspection.v1");
  assert.equal(result.report.workId, input.workId);
  assert.equal(result.report.policy.readOnly, true);
  assert.equal(result.report.policy.repositoryCodeExecuted, false);
  assert.equal(result.report.summary.fileCount, 5);
  assert.equal(result.report.summary.totalBytes, input.workspace.files.reduce((sum, file) => sum + file.byteLength, 0));
  assert.deepEqual(result.report.summary.languageCounts, { javascript: 3, json: 1, markdown: 1 });
  assert.equal(result.report.summary.packageManifests[0].name, "sample");
  assert.deepEqual(result.report.summary.packageManifests[0].scriptNames, ["build", "test"]);
  assert.deepEqual(result.report.summary.packageManifests[0].dependencies, { a: "1" });
  assert.equal(result.report.analysis.status, "HEURISTIC_NOT_EXECUTED");
  assert.deepEqual(result.report.analysis.importEdges.filter((edge) => edge.from === "src/index.mjs").map((edge) => edge.resolvedPaths), [["src/helper.mjs"]]);
  assert.ok(result.report.analysis.entrypointCandidates.some((candidate) => candidate.path === "src/index.mjs"));
  assert.deepEqual(result.report.summary.testFiles, ["test/index.test.mjs"]);
  assert.equal(Object.hasOwn(result.report, "generatedAt"), false);
  assert.match(result.reportDigest, /^[a-f0-9]{64}$/);

  const verified = verifyGitHubSourceInspection({
    report: result.report,
    expectedManifest: { files: input.workspace.files },
    expectedProvenance: {
      sourceDigest: input.workspace.sourceDigest, commitSha: input.workspace.commitSha,
      treeSha: input.workspace.treeSha, owner: input.workspace.owner, repo: input.workspace.repo, ref: input.workspace.ref,
    },
    expectedWorkId: input.workId,
  });
  assert.equal(verified.valid, true, verified.reason);
});

test("independent verifier rejects forged file classification and unsafe graph references", async (t) => {
  const input = await fixture(t);
  const { report } = await inspectGitHubWorkspace(input);
  const forgedClassification = structuredClone(report);
  forgedClassification.files[0].language = "rust";
  assert.equal(verifyGitHubSourceInspection({
    report: forgedClassification, expectedManifest: { files: input.workspace.files },
    expectedProvenance: { sourceDigest: input.workspace.sourceDigest, commitSha: input.workspace.commitSha, treeSha: input.workspace.treeSha, owner: input.workspace.owner, repo: input.workspace.repo, ref: input.workspace.ref },
    expectedWorkId: input.workId,
  }).valid, false);
  const forgedGraph = structuredClone(report);
  forgedGraph.analysis.importEdges[0].resolvedPaths = ["../../outside.mjs"];
  assert.equal(verifyGitHubSourceInspection({
    report: forgedGraph, expectedManifest: { files: input.workspace.files },
    expectedProvenance: { sourceDigest: input.workspace.sourceDigest, commitSha: input.workspace.commitSha, treeSha: input.workspace.treeSha, owner: input.workspace.owner, repo: input.workspace.repo, ref: input.workspace.ref },
    expectedWorkId: input.workId,
  }).valid, false);
});

test("inspection fails closed when a materialized file changes after source pinning", async (t) => {
  const input = await fixture(t);
  await writeFile(path.join(input.root, "src/index.mjs"), "tampered");
  await assert.rejects(inspectGitHubWorkspace(input), /source_workspace_content_integrity_failed/);
});

test("inspection rejects symlinks, sensitive paths and malformed work identity", async (t) => {
  const input = await fixture(t);
  await rm(path.join(input.root, "src/index.mjs"));
  await symlink(path.join(input.root, "README.md"), path.join(input.root, "src/index.mjs"));
  await assert.rejects(inspectGitHubWorkspace(input), /source_workspace_symlink_denied/);
  await assert.rejects(inspectGitHubWorkspace({ ...input, workId: "../other" }), /github_source_inspection_identity_invalid/);
  const sensitive = await fixture(t, { ".env": "DO_NOT_READ" });
  await assert.rejects(inspectGitHubWorkspace(sensitive), /source_manifest_entry_invalid/);
});

test("inspection enforces the declared aggregate byte budget", async (t) => {
  const input = await fixture(t);
  await assert.rejects(inspectGitHubWorkspace({ ...input, maxTotalBytes: 1 }), /source_inspection_byte_budget_exceeded/);
});
