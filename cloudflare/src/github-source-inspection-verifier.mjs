const safePath = (value) => typeof value === "string" && value.length > 0 &&
  value.length <= 1024 && !value.startsWith("/") && !value.includes("\\") &&
  !value.includes("\0") && value.normalize("NFC") === value &&
  !/^[a-zA-Z]:/.test(value) && value.split("/").every((part) => part && part !== "." && part !== "..");
const sensitivePath = (value) => value.toLowerCase().split("/").some((part) =>
  part === ".git" || part === ".ssh" || part === ".aws" || part === ".azure" ||
  part === ".env" || part.startsWith(".env.") || part === "secrets" ||
  part === "credentials" || /(^|[-_.])(credential|credentials|secret|token)([-_.]|$)/i.test(part) ||
  /\.(pem|key|p12|pfx)$/i.test(part)
);
const increment = (map, key) => { map[key] = (map[key] ?? 0) + 1; };
const sorted = (value) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
const extensionOf = (filePath) => {
  const name = filePath.split("/").at(-1);
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index).toLowerCase() : "[no-extension]";
};
const languageOf = (extension) => ({
  ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascript",
  ".ts": "typescript", ".tsx": "typescript", ".py": "python", ".rs": "rust", ".go": "go",
  ".java": "java", ".kt": "kotlin", ".swift": "swift", ".rb": "ruby", ".php": "php",
  ".cs": "csharp", ".cpp": "cpp", ".cc": "cpp", ".c": "c", ".h": "c-header",
  ".hpp": "cpp-header", ".html": "html", ".css": "css", ".scss": "scss", ".sql": "sql",
  ".sh": "shell", ".json": "json", ".yml": "yaml", ".yaml": "yaml", ".toml": "toml",
  ".md": "markdown", ".mdx": "markdown", ".xml": "xml",
})[extension] ?? "other";
const categoryOf = (filePath) => {
  const lower = filePath.toLowerCase();
  if (/(^|\/)(test|tests|spec|specs|__tests__)(\/|$)|\.(test|spec)\.[^.]+$/.test(lower)) return "test";
  if (/(^|\/)(docs|documentation)(\/|$)|(^|\/)(readme|changelog|contributing)(\.|$)/.test(lower)) return "documentation";
  if (/(^|\/)(\.github|\.devcontainer|config|configs)(\/|$)|\.(json|ya?ml|toml|ini)$/.test(lower)) return "configuration";
  if (/\.(mjs|cjs|js|jsx|ts|tsx|py|rs|go|java|kt|swift|rb|php|cs|cpp|cc|c|h|hpp)$/.test(lower)) return "source";
  return "other";
};

/**
 * Independent Worker-side consistency verifier. It does not trust the
 * container's summary: it recomputes inventory aggregates and binds every
 * reported path/blob/size/mode to the approved GitHub manifest.
 */
export function verifyGitHubSourceInspection({ report, expectedManifest, expectedProvenance, expectedWorkId } = {}) {
  const fail = (reason) => ({ valid: false, reason });
  if (!report || typeof report !== "object" || report.schemaVersion !== "ngen.github-source-inspection.v1" ||
      report.workId !== expectedWorkId || !Array.isArray(report.files) ||
      !report.summary || typeof report.summary !== "object" || !report.policy || typeof report.policy !== "object") {
    return fail("inspection_envelope_invalid");
  }
  if (!expectedManifest || !Array.isArray(expectedManifest.files) ||
      report.source?.sourceManifestDigest !== expectedProvenance?.sourceDigest ||
      report.source?.commitSha !== expectedProvenance?.commitSha ||
      report.source?.treeSha !== expectedProvenance?.treeSha ||
      report.source?.owner !== expectedProvenance?.owner ||
      report.source?.repo !== expectedProvenance?.repo ||
      report.source?.ref !== expectedProvenance?.ref) return fail("inspection_source_identity_mismatch");
  if (report.policy.readOnly !== true || report.policy.repositoryCodeExecuted !== false ||
      report.policy.dependencyInstallAttempted !== false || report.policy.networkAccessFromContainer !== false ||
      report.policy.findingsAreStaticInventoryOnly !== true) return fail("inspection_policy_mismatch");
  if (report.files.length !== expectedManifest.files.length || report.files.length > 3_000) {
    return fail("inspection_file_count_mismatch");
  }

  let totalBytes = 0;
  let previousPath = "";
  const extensions = Object.create(null);
  const languages = Object.create(null);
  const categories = Object.create(null);
  const topLevel = new Set();
  for (let index = 0; index < report.files.length; index += 1) {
    const file = report.files[index];
    const expected = expectedManifest.files[index];
    if (!file || !expected || !safePath(file.path) || sensitivePath(file.path) ||
        (previousPath && file.path <= previousPath) || file.path !== expected.path ||
        file.gitBlobSha !== expected.gitBlobSha || file.byteLength !== expected.byteLength ||
        file.mode !== expected.mode || !/^[a-f0-9]{64}$/.test(file.sha256 ?? "") ||
        file.extension !== extensionOf(file.path) ||
        file.language !== languageOf(extensionOf(file.path)) ||
        file.category !== categoryOf(file.path)) return fail("inspection_file_manifest_mismatch");
    previousPath = file.path;
    totalBytes += file.byteLength;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > 16_777_216) return fail("inspection_byte_budget_exceeded");
    increment(extensions, file.extension);
    increment(languages, file.language);
    increment(categories, file.category);
    topLevel.add(file.path.split("/")[0]);
  }
  const summary = report.summary;
  if (summary.fileCount !== report.files.length || summary.totalBytes !== totalBytes ||
      JSON.stringify(summary.extensionCounts) !== JSON.stringify(sorted(extensions)) ||
      JSON.stringify(summary.languageCounts) !== JSON.stringify(sorted(languages)) ||
      JSON.stringify(summary.categoryCounts) !== JSON.stringify(sorted(categories)) ||
      JSON.stringify(summary.topLevelEntries) !== JSON.stringify([...topLevel].sort()) ||
      JSON.stringify(summary.testFiles) !== JSON.stringify(report.files.filter((file) => file.category === "test").map((file) => file.path)) ||
      JSON.stringify(summary.configurationFiles) !== JSON.stringify(report.files.filter((file) => file.category === "configuration").map((file) => file.path))) {
    return fail("inspection_summary_mismatch");
  }
  const analysis = report.analysis;
  if (!analysis || analysis.method !== "bounded-static-pattern-scan.v1" ||
      analysis.status !== "HEURISTIC_NOT_EXECUTED" || !Array.isArray(analysis.importEdges) ||
      !Array.isArray(analysis.entrypointCandidates) || !Array.isArray(analysis.limitations)) {
    return fail("inspection_analysis_envelope_invalid");
  }
  const knownPaths = new Set(report.files.map((file) => file.path));
  for (const edge of analysis.importEdges) {
    if (!edge || !knownPaths.has(edge.from) || typeof edge.specifier !== "string" ||
        !["static-import", "re-export", "dynamic-import-literal", "commonjs-require", "python-import", "go-import"].includes(edge.kind) ||
        edge.specifier.length < 1 || edge.specifier.length > 512 ||
        edge.resolution !== (edge.specifier.startsWith(".") ? "relative-candidate" : "external-or-builtin") ||
        !Array.isArray(edge.resolvedPaths) || edge.resolvedPaths.some((target) => !knownPaths.has(target))) {
      return fail("inspection_analysis_reference_invalid");
    }
  }
  for (const candidate of analysis.entrypointCandidates) {
    if (!candidate || !knownPaths.has(candidate.path) || !Array.isArray(candidate.reasons) ||
        candidate.reasons.some((reason) => typeof reason !== "string" || reason.length > 120)) {
      return fail("inspection_entrypoint_reference_invalid");
    }
  }
  return {
    valid: true,
    reason: null,
    fileCount: report.files.length,
    totalBytes,
    sourceManifestDigest: expectedProvenance.sourceDigest,
  };
}
