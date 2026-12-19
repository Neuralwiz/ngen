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
        typeof file.extension !== "string" || typeof file.language !== "string" ||
        typeof file.category !== "string") return fail("inspection_file_manifest_mismatch");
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
      JSON.stringify(summary.topLevelEntries) !== JSON.stringify([...topLevel].sort())) {
    return fail("inspection_summary_mismatch");
  }
  return {
    valid: true,
    reason: null,
    fileCount: report.files.length,
    totalBytes,
    sourceManifestDigest: expectedProvenance.sourceDigest,
  };
}
