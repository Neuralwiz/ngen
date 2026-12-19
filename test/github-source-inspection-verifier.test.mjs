import test from "node:test";
import assert from "node:assert/strict";
import { verifyGitHubSourceInspection } from "../cloudflare/src/github-source-inspection-verifier.mjs";

const manifest = {
  files: [
    { path: "README.md", byteLength: 4, gitBlobSha: "a".repeat(40), mode: "100644" },
    { path: "src/index.mjs", byteLength: 8, gitBlobSha: "b".repeat(40), mode: "100644" },
  ],
};
const provenance = {
  owner: "acme", repo: "demo", ref: "main", commitSha: "c".repeat(40),
  treeSha: "d".repeat(40), sourceDigest: "e".repeat(64),
};
const report = () => ({
  schemaVersion: "ngen.github-source-inspection.v1",
  workId: "work-1",
  source: { kind: "github", ...provenance, sourceManifestDigest: provenance.sourceDigest },
  policy: {
    readOnly: true, repositoryCodeExecuted: false, dependencyInstallAttempted: false,
    networkAccessFromContainer: false, findingsAreStaticInventoryOnly: true,
  },
  summary: {
    fileCount: 2, totalBytes: 12, topLevelEntries: ["README.md", "src"],
    extensionCounts: { ".md": 1, ".mjs": 1 },
    languageCounts: { javascript: 1, markdown: 1 },
    categoryCounts: { documentation: 1, source: 1 },
    packageManifests: [],
    testFiles: [],
    configurationFiles: [],
  },
  analysis: { method: "bounded-static-pattern-scan.v1", status: "HEURISTIC_NOT_EXECUTED", importEdges: [], entrypointCandidates: [], limitations: [] },
  files: [
    { path: "README.md", byteLength: 4, gitBlobSha: "a".repeat(40), sha256: "1".repeat(64), mode: "100644", extension: ".md", language: "markdown", category: "documentation" },
    { path: "src/index.mjs", byteLength: 8, gitBlobSha: "b".repeat(40), sha256: "2".repeat(64), mode: "100644", extension: ".mjs", language: "javascript", category: "source" },
  ],
});

test("independent verifier binds every file and recomputes aggregate inventory", () => {
  const result = verifyGitHubSourceInspection({ report: report(), expectedManifest: manifest, expectedProvenance: provenance, expectedWorkId: "work-1" });
  assert.equal(result.valid, true);
  assert.equal(result.fileCount, 2);
  assert.equal(result.totalBytes, 12);
});

test("independent verifier rejects altered source identity, policy, file data and summaries", () => {
  const wrongCommit = report();
  wrongCommit.source.commitSha = "f".repeat(40);
  assert.equal(verifyGitHubSourceInspection({ report: wrongCommit, expectedManifest: manifest, expectedProvenance: provenance, expectedWorkId: "work-1" }).reason, "inspection_source_identity_mismatch");

  const executed = report();
  executed.policy.repositoryCodeExecuted = true;
  assert.equal(verifyGitHubSourceInspection({ report: executed, expectedManifest: manifest, expectedProvenance: provenance, expectedWorkId: "work-1" }).reason, "inspection_policy_mismatch");

  const altered = report();
  altered.files[1].gitBlobSha = "f".repeat(40);
  assert.equal(verifyGitHubSourceInspection({ report: altered, expectedManifest: manifest, expectedProvenance: provenance, expectedWorkId: "work-1" }).reason, "inspection_file_manifest_mismatch");

  const badSummary = report();
  badSummary.summary.totalBytes = 999;
  assert.equal(verifyGitHubSourceInspection({ report: badSummary, expectedManifest: manifest, expectedProvenance: provenance, expectedWorkId: "work-1" }).reason, "inspection_summary_mismatch");
});
