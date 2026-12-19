import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";

const MAX_FILES = 3_000;
const MAX_FILE_BYTES = 1_048_576;
const MAX_TOTAL_BYTES = 16_777_216;
const MAX_REPORT_BYTES = 2_097_152;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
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
const stableStat = (stat) => [stat.dev, stat.ino, stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");

async function readVerifiedFile(root, entry) {
  if (!safePath(entry.path) || sensitivePath(entry.path) ||
      !Number.isSafeInteger(entry.byteLength) || entry.byteLength < 0 ||
      entry.byteLength > MAX_FILE_BYTES || !/^[a-f0-9]{64}$/.test(entry.sha256 ?? "") ||
      !/^[a-f0-9]{40}$/.test(entry.gitBlobSha ?? "")) {
    throw new Error("source_manifest_entry_invalid");
  }
  let current = root;
  for (const segment of entry.path.split("/")) {
    current = path.join(current, segment);
    const info = await lstat(current, { bigint: true });
    if (info.isSymbolicLink()) throw new Error("source_workspace_symlink_denied");
  }
  const absolute = path.resolve(root, ...entry.path.split("/"));
  if (!absolute.startsWith(root + path.sep)) throw new Error("source_workspace_path_escape");
  const handle = await open(absolute, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.nlink > 1n || before.size > BigInt(MAX_FILE_BYTES) ||
        stableStat(before) !== stableStat(await lstat(absolute, { bigint: true }))) {
      throw new Error("source_workspace_file_changed");
    }
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    if (stableStat(before) !== stableStat(after) || bytes.byteLength !== entry.byteLength ||
        sha256(bytes) !== entry.sha256) {
      throw new Error("source_workspace_content_integrity_failed");
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

function extensionOf(filePath) {
  const name = path.posix.basename(filePath);
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index).toLowerCase() : "[no-extension]";
}

function languageOf(extension) {
  const languages = {
    ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".jsx": "javascript", ".ts": "typescript", ".tsx": "typescript",
    ".py": "python", ".rs": "rust", ".go": "go", ".java": "java",
    ".kt": "kotlin", ".swift": "swift", ".rb": "ruby", ".php": "php",
    ".cs": "csharp", ".cpp": "cpp", ".cc": "cpp", ".c": "c",
    ".h": "c-header", ".hpp": "cpp-header", ".html": "html",
    ".css": "css", ".scss": "scss", ".sql": "sql", ".sh": "shell",
    ".json": "json", ".yml": "yaml", ".yaml": "yaml", ".toml": "toml",
    ".md": "markdown", ".mdx": "markdown", ".xml": "xml",
  };
  return languages[extension] ?? "other";
}

function categoryOf(filePath) {
  const lower = filePath.toLowerCase();
  if (/(^|\/)(test|tests|spec|specs|__tests__)(\/|$)|\.(test|spec)\.[^.]+$/.test(lower)) return "test";
  if (/(^|\/)(docs|documentation)(\/|$)|(^|\/)(readme|changelog|contributing)(\.|$)/.test(lower)) return "documentation";
  if (/(^|\/)(\.github|\.devcontainer|config|configs)(\/|$)|\.(json|ya?ml|toml|ini)$/.test(lower)) return "configuration";
  if (/\.(mjs|cjs|js|jsx|ts|tsx|py|rs|go|java|kt|swift|rb|php|cs|cpp|cc|c|h|hpp)$/.test(lower)) return "source";
  return "other";
}

function summarizePackageManifest(filePath, bytes) {
  if (filePath !== "package.json") return null;
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { path: filePath, parseStatus: "invalid_shape" };
    const scripts = value.scripts && typeof value.scripts === "object" && !Array.isArray(value.scripts)
      ? Object.keys(value.scripts).sort().slice(0, 100) : [];
    const dependencyCount = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
      .reduce((sum, key) => sum + (value[key] && typeof value[key] === "object" && !Array.isArray(value[key]) ? Object.keys(value[key]).length : 0), 0);
    return {
      path: filePath,
      parseStatus: "parsed",
      name: typeof value.name === "string" ? value.name.slice(0, 160) : null,
      version: typeof value.version === "string" ? value.version.slice(0, 80) : null,
      packageManager: typeof value.packageManager === "string" ? value.packageManager.slice(0, 80) : null,
      nodeEngine: typeof value.engines?.node === "string" ? value.engines.node.slice(0, 80) : null,
      scriptNames: scripts,
      dependencyCount,
      dependencies: Object.fromEntries(
        ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
          .flatMap((key) => Object.entries(value[key] && typeof value[key] === "object" && !Array.isArray(value[key]) ? value[key] : {}))
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(0, 250)
          .map(([name, version]) => [name, typeof version === "string" ? version.slice(0, 120) : "[non-string]"]),
      ),
      main: typeof value.main === "string" ? value.main.slice(0, 240) : null,
      module: typeof value.module === "string" ? value.module.slice(0, 240) : null,
      bin: typeof value.bin === "string" ? value.bin.slice(0, 240) : value.bin && typeof value.bin === "object" ? Object.keys(value.bin).sort().slice(0, 40) : null,
    };
  } catch {
    return { path: filePath, parseStatus: "invalid_json" };
  }
}

function resolveLocalImport(importer, specifier, knownPaths) {
  if (!specifier.startsWith(".")) return [];
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));
  const candidates = [base, ...[".mjs", ".cjs", ".js", ".jsx", ".ts", ".tsx", ".json"].map((ext) => base + ext),
    ...["index.mjs", "index.cjs", "index.js", "index.ts", "index.tsx"].map((name) => path.posix.join(base, name))];
  return [...new Set(candidates.filter((candidate) => knownPaths.has(candidate)))].sort();
}

function analyzeStaticSource(filePath, bytes, knownPaths) {
  const text = bytes.toString("utf8");
  if (text.includes("\0") || text.includes("\uFFFD")) return [];
  const extension = extensionOf(filePath);
  const edges = [];
  const add = (specifier, kind) => {
    if (typeof specifier !== "string" || !specifier || specifier.length > 512) return;
    edges.push({
      from: filePath, specifier, kind,
      resolution: specifier.startsWith(".") ? "relative-candidate" : "external-or-builtin",
      resolvedPaths: resolveLocalImport(filePath, specifier, knownPaths),
    });
  };
  if ([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"].includes(extension)) {
    const patterns = [
      { re: /\bimport\s+(?:[^"'()]*?\s+from\s*)?["']([^"']+)["']/g, kind: "static-import" },
      { re: /\bexport\s+[^"']*?\s+from\s*["']([^"']+)["']/g, kind: "re-export" },
      { re: /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g, kind: "dynamic-import-literal" },
      { re: /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g, kind: "commonjs-require" },
    ];
    for (const { re, kind } of patterns) for (const match of text.matchAll(re)) add(match[1], kind);
  } else if (extension === ".py") {
    for (const match of text.matchAll(/^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/gm)) add(match[1] ?? match[2], "python-import");
  } else if (extension === ".go") {
    for (const match of text.matchAll(/\bimport\s+(?:\w+\s+)?["']([^"']+)["']/g)) add(match[1], "go-import");
  }
  return edges;
}

function candidateEntrypoints(files, packageManifests) {
  const paths = new Set(files.map((file) => file.path));
  const candidates = new Map();
  const add = (filePath, reason) => {
    if (typeof filePath === "string" && paths.has(filePath)) {
      const current = candidates.get(filePath) ?? [];
      current.push(reason);
      candidates.set(filePath, current);
    }
  };
  for (const file of files) {
    if (/(^|\/)(index|main|app|server|cli)\.(mjs|cjs|js|jsx|ts|tsx|py|go|rs)$/.test(file.path)) add(file.path, "conventional-entrypoint-filename");
  }
  for (const manifest of packageManifests) {
    for (const field of ["main", "module"]) {
      const value = manifest[field];
      if (typeof value === "string") {
        const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(manifest.path), value));
        add(normalized, "package-json-" + field);
        if (!path.posix.extname(normalized)) for (const ext of [".mjs", ".cjs", ".js", ".ts"]) add(normalized + ext, "package-json-" + field);
      }
    }
  }
  return [...candidates].sort(([a], [b]) => a.localeCompare(b)).map(([filePath, reasons]) => ({ path: filePath, reasons: [...new Set(reasons)].sort() }));
}

/**
 * Deterministic, read-only repository inventory. It never imports, evaluates,
 * installs, or executes repository code. Every local file is re-hashed against
 * the pinned GitHub materialization manifest before it contributes to a report.
 */
export async function inspectGitHubWorkspace({ workspace, workId, maxFiles = MAX_FILES, maxTotalBytes = MAX_TOTAL_BYTES } = {}) {
  if (!workspace || typeof workspace.workspaceRoot !== "string" ||
      !Array.isArray(workspace.files) || workspace.files.length < 1 ||
      workspace.files.length > Math.min(maxFiles, MAX_FILES) ||
      typeof workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(workId) ||
      !/^[a-f0-9]{40}$/.test(workspace.commitSha ?? "") ||
      !/^[a-f0-9]{64}$/.test(workspace.sourceDigest ?? "")) {
    throw new TypeError("github_source_inspection_identity_invalid");
  }
  const root = await realpath(path.resolve(workspace.workspaceRoot));
  const entries = [...workspace.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  let totalBytes = 0;
  const extensions = Object.create(null);
  const languages = Object.create(null);
  const categories = Object.create(null);
  const topLevel = new Set();
  const packageManifests = [];
  const files = [];
  const knownPaths = new Set(entries.map((entry) => entry.path));
  const importEdges = [];

  for (const entry of entries) {
    totalBytes += entry.byteLength;
    if (totalBytes > Math.min(maxTotalBytes, MAX_TOTAL_BYTES)) throw new Error("source_inspection_byte_budget_exceeded");
    const bytes = await readVerifiedFile(root, entry);
    const extension = extensionOf(entry.path);
    const language = languageOf(extension);
    const category = categoryOf(entry.path);
    extensions[extension] = (extensions[extension] ?? 0) + 1;
    languages[language] = (languages[language] ?? 0) + 1;
    categories[category] = (categories[category] ?? 0) + 1;
    topLevel.add(entry.path.split("/")[0]);
    const packageManifest = summarizePackageManifest(entry.path, bytes);
    if (packageManifest) packageManifests.push(packageManifest);
    importEdges.push(...analyzeStaticSource(entry.path, bytes, knownPaths));
    files.push({
      path: entry.path,
      byteLength: entry.byteLength,
      sha256: entry.sha256,
      gitBlobSha: entry.gitBlobSha,
      mode: entry.mode,
      extension,
      language,
      category,
    });
  }

  const sortedCounts = (value) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  const report = {
    schemaVersion: "ngen.github-source-inspection.v1",
    workId,
    source: {
      kind: "github",
      owner: workspace.owner,
      repo: workspace.repo,
      ref: workspace.ref,
      commitSha: workspace.commitSha,
      treeSha: workspace.treeSha,
      sourceManifestDigest: workspace.sourceDigest,
    },
    policy: {
      readOnly: true,
      repositoryCodeExecuted: false,
      dependencyInstallAttempted: false,
      networkAccessFromContainer: false,
      findingsAreStaticInventoryOnly: true,
    },
    summary: {
      fileCount: files.length,
      totalBytes,
      topLevelEntries: [...topLevel].sort(),
      extensionCounts: sortedCounts(extensions),
      languageCounts: sortedCounts(languages),
      categoryCounts: sortedCounts(categories),
      packageManifests,
      testFiles: files.filter((file) => file.category === "test").map((file) => file.path),
      configurationFiles: files.filter((file) => file.category === "configuration").map((file) => file.path),
    },
    analysis: {
      method: "bounded-static-pattern-scan.v1",
      status: "HEURISTIC_NOT_EXECUTED",
      importEdges: importEdges.sort((a, b) => a.from.localeCompare(b.from) || a.specifier.localeCompare(b.specifier) || a.kind.localeCompare(b.kind)),
      entrypointCandidates: candidateEntrypoints(files, packageManifests),
      limitations: ["regex-based parsing; not a language-complete parser", "relative import resolution is candidate-only", "external packages are not installed or executed", "findings require independent source-level confirmation"],
    },
    files,
  };
  const reportBytes = Buffer.from(JSON.stringify(report), "utf8");
  if (reportBytes.byteLength > MAX_REPORT_BYTES) throw new Error("source_inspection_report_too_large");
  return Object.freeze({ report, reportBytes, reportDigest: sha256(reportBytes) });
}
