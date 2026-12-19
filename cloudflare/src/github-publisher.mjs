const API_VERSION = "2022-11-28";
const MAX_CHANGES = 128;
const MAX_CHANGED_BYTES = 384 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function hex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

function decodeBase64(value) {
  if (typeof value !== "string" || value.length > MAX_CHANGED_BYTES * 2 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new TypeError("Candidate file content must be bounded base64");
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function safePath(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512 ||
      value.startsWith("/") || value.includes("\\") || value.includes("\0")) {
    throw new TypeError("Candidate path is invalid");
  }
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.length > 255)) {
    throw new TypeError("Candidate path escapes its repository");
  }
  const lower = value.toLowerCase();
  if (parts.some((part) => part.toLowerCase() === ".git" || part.toLowerCase() === "node_modules") ||
      /(^|\/)(\.env(?:\..*)?|\.npmrc|\.pypirc|credentials(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|id_rsa|id_ed25519)(\/|$)/i.test(value) ||
      /\.(?:pem|key|p12|pfx|keystore)$/i.test(lower)) {
    throw new TypeError("Candidate path is protected from publication");
  }
  return value;
}

function boundedText(value, name, maximum, required = false) {
  if (typeof value !== "string" || value.length > maximum || (required && value.trim().length === 0) || /[\0]/.test(value)) {
    throw new TypeError("Invalid " + name);
  }
  return value;
}

function validateIdentity(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(value) || value === "." || value === "..") {
    throw new TypeError("Invalid GitHub " + name);
  }
  return value;
}

function requiredApprovalScopes(candidate) {
  const scopes = new Set();
  for (const change of candidate.changes) {
    const path = change.path.toLowerCase();
    if (path.startsWith(".github/workflows/") || path.startsWith(".github/actions/")) scopes.add("github-workflows");
    if (path === "wrangler.toml" || path === "wrangler.jsonc" || path === "cloudflare/wrangler.toml" || path === "cloudflare/wrangler.jsonc") scopes.add("cloudflare-infrastructure");
    if (path.startsWith("container/") || path.startsWith("dockerfile")) scopes.add("container-infrastructure");
    if (["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(path)) scopes.add("dependency-manifest");
  }
  return [...scopes].sort();
}

async function validateCandidate(candidate, { owner, repo, baseCommitSha }) {
  if (!isRecord(candidate) || candidate.schemaVersion !== "ngen.github-candidate.v1" ||
      !isRecord(candidate.source) || candidate.source.kind !== "github" ||
      candidate.source.owner !== owner || candidate.source.repo !== repo ||
      candidate.source.baseCommitSha !== baseCommitSha ||
      !/^[a-f0-9]{40}$/.test(candidate.source.treeSha ?? "") ||
      !/^[a-f0-9]{64}$/.test(candidate.source.sourceDigest ?? "") ||
      !/^[a-f0-9]{64}$/.test(candidate.candidateDigest ?? "") ||
      !Array.isArray(candidate.changes) || candidate.changes.length < 1 ||
      candidate.changes.length > MAX_CHANGES || candidate.changeCount !== candidate.changes.length ||
      !Number.isSafeInteger(candidate.changedBytes) || candidate.changedBytes < 0 ||
      candidate.changedBytes > MAX_CHANGED_BYTES) {
    throw new TypeError("Candidate bundle identity or limits are invalid");
  }
  const { candidateDigest, ...unsigned } = candidate;
  if (await sha256(new TextEncoder().encode(stableJson(unsigned))) !== candidateDigest) {
    throw new Error("Candidate bundle digest does not match its contents");
  }
  const seen = new Set();
  let changedBytes = 0;
  for (const change of candidate.changes) {
    if (!isRecord(change)) throw new TypeError("Candidate change must be an object");
    const path = safePath(change.path);
    if (seen.has(path)) throw new Error("Candidate contains duplicate paths");
    seen.add(path);
    if (!["add", "modify", "delete"].includes(change.action)) throw new Error("Unsupported candidate action");
    if (change.action === "add" && change.baseBlobSha !== undefined) throw new Error("Added file cannot have a base blob");
    if (change.action !== "add" && !/^[a-f0-9]{40}$/.test(change.baseBlobSha ?? "")) throw new Error("Candidate base blob identity is missing");
    if (change.action === "delete") {
      if (change.contentBase64 !== undefined || change.sha256 !== null || change.byteLength !== 0) throw new Error("Deleted file metadata is invalid");
      continue;
    }
    if (!["100644", "100755"].includes(change.mode) ||
        !Number.isSafeInteger(change.byteLength) || change.byteLength < 0 ||
        !/^[a-f0-9]{64}$/.test(change.sha256 ?? "")) {
      throw new Error("Candidate file metadata is invalid");
    }
    const bytes = decodeBase64(change.contentBase64);
    if (bytes.byteLength !== change.byteLength || await sha256(bytes) !== change.sha256) {
      throw new Error("Candidate file digest or length is invalid");
    }
    changedBytes += bytes.byteLength;
    if (changedBytes > MAX_CHANGED_BYTES) throw new Error("Candidate change-set exceeds the byte limit");
  }
  if (changedBytes !== candidate.changedBytes) throw new Error("Candidate changedBytes does not match file contents");
  return candidate;
}

export function createGitHubPublisher({
  token,
  fetchImpl = globalThis.fetch,
  apiBaseUrl = "https://api.github.com/",
} = {}) {
  if (typeof token !== "string" || token.trim() !== token || token.length < 20 || token.length > 4_096 || /[\r\n]/.test(token)) {
    throw new TypeError("A short-lived GitHub installation token is required");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  const apiBase = new URL(apiBaseUrl);
  if (apiBase.protocol !== "https:" || apiBase.username || apiBase.password || apiBase.search || apiBase.hash) {
    throw new TypeError("GitHub API base URL must be a clean HTTPS URL");
  }

  async function request(path, { method = "GET", body, allow404 = false } = {}) {
    const response = await fetchImpl(new URL(path.replace(/^\/+/, ""), apiBase), {
      method,
      redirect: "error",
      headers: {
        authorization: "Bearer " + token,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "x-github-api-version": API_VERSION,
        "user-agent": "NGEN-GitHubPublisher/0.1",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (allow404 && response.status === 404) return null;
    const raw = await response.text();
    if (raw.length > MAX_JSON_BYTES) throw new Error("GitHub API response exceeded its size limit");
    let payload;
    try { payload = raw ? JSON.parse(raw) : {}; } catch { throw new Error("GitHub API returned invalid JSON"); }
    if (!response.ok) throw new Error("GitHub API request failed with HTTP " + response.status + ": " + path);
    return payload;
  }

  async function readBase(owner, repo, baseBranch) {
    const branchPath = baseBranch.split("/").map(encodeURIComponent).join("/");
    const ref = await request("repos/" + owner + "/" + repo + "/git/ref/heads/" + branchPath);
    const commitSha = ref?.object?.sha;
    if (!/^[a-f0-9]{40}$/.test(commitSha ?? "")) throw new Error("GitHub base branch returned an invalid commit");
    const commit = await request("repos/" + owner + "/" + repo + "/git/commits/" + commitSha);
    const treeSha = commit?.tree?.sha;
    if (!/^[a-f0-9]{40}$/.test(treeSha ?? "")) throw new Error("GitHub base commit returned an invalid tree");
    const tree = await request("repos/" + owner + "/" + repo + "/git/trees/" + treeSha + "?recursive=1");
    if (tree?.truncated === true || !Array.isArray(tree?.tree)) throw new Error("GitHub base tree is truncated or invalid");
    return { commitSha, treeSha, entries: new Map(tree.tree.filter((entry) => entry.type === "blob").map((entry) => [entry.path, entry])) };
  }

  async function deleteBranch(owner, repo, branchName) {
    const path = "repos/" + owner + "/" + repo + "/git/refs/heads/" + branchName.split("/").map(encodeURIComponent).join("/");
    await request(path, { method: "DELETE", allow404: true });
  }

  async function publishCandidate({
    owner,
    repo,
    baseBranch,
    baseCommitSha,
    workId,
    candidate,
    approval,
    verifyAndConsumeApproval,
    appendEvent,
    title,
    body = "",
  } = {}) {
    owner = validateIdentity(owner, "owner");
    repo = validateIdentity(repo, "repository");
    baseBranch = boundedText(baseBranch, "base branch", 255, true);
    workId = boundedText(workId, "Work ID", 128, true);
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(workId)) throw new TypeError("Invalid Work ID");
    if (!/^[a-f0-9]{40}$/.test(baseCommitSha ?? "")) throw new TypeError("Invalid base commit SHA");
    if (!isRecord(approval) || typeof approval.approvalId !== "string" || approval.approvalId.length < 8 ||
        approval.workId !== workId || approval.status !== "approved") {
      throw new Error("A matching user approval is required");
    }
    if (typeof verifyAndConsumeApproval !== "function" || typeof appendEvent !== "function") {
      throw new TypeError("Atomic approval consumption and journal recording are required");
    }
    await validateCandidate(candidate, { owner, repo, baseCommitSha });
    const requiredScopes = requiredApprovalScopes(candidate);
    if (requiredScopes.some((scope) => !Array.isArray(approval.scopes) || !approval.scopes.includes(scope))) {
      throw new Error("Candidate requires additional explicit user approval scopes: " + requiredScopes.join(", "));
    }
    const approved = await verifyAndConsumeApproval({
      approvalId: approval.approvalId, workId, owner, repo, baseBranch, baseCommitSha,
      candidateDigest: candidate.candidateDigest, requiredScopes,
    });
    if (approved !== true) throw new Error("User approval is invalid, expired, mismatched or already consumed");
    await appendEvent({
      workId,
      type: "github.publish_started",
      payload: { approvalId: approval.approvalId, owner, repo, baseBranch, baseCommitSha, candidateDigest: candidate.candidateDigest },
    });

    const base = await readBase(owner, repo, baseBranch);
    if (base.commitSha !== baseCommitSha || base.treeSha !== candidate.source.treeSha) {
      throw new Error("GitHub base branch moved or no longer matches the verified workspace snapshot");
    }

    const treeEntries = [];
    for (const change of candidate.changes) {
      const current = base.entries.get(change.path);
      if (change.action === "add") {
        if (current) throw new Error("Candidate add path already exists in the base tree: " + change.path);
      } else if (!current || current.sha !== change.baseBlobSha || !["100644", "100755"].includes(current.mode)) {
        throw new Error("Candidate base blob changed or uses an unsupported Git mode: " + change.path);
      }
      if (change.action === "delete") {
        treeEntries.push({ path: change.path, mode: current.mode, type: "blob", sha: null });
      } else {
        const blob = await request("repos/" + owner + "/" + repo + "/git/blobs", {
          method: "POST",
          body: { content: change.contentBase64, encoding: "base64" },
        });
        if (!/^[a-f0-9]{40}$/.test(blob?.sha ?? "")) throw new Error("GitHub did not return a valid blob identity");
        treeEntries.push({ path: change.path, mode: change.mode, type: "blob", sha: blob.sha });
      }
    }

    const tree = await request("repos/" + owner + "/" + repo + "/git/trees", {
      method: "POST",
      body: { base_tree: base.treeSha, tree: treeEntries },
    });
    if (!/^[a-f0-9]{40}$/.test(tree?.sha ?? "")) throw new Error("GitHub did not return a valid candidate tree");
    const commit = await request("repos/" + owner + "/" + repo + "/git/commits", {
      method: "POST",
      body: {
        message: "NGEN repair: " + (boundedText(title || "verified candidate", "title", 120, true)),
        tree: tree.sha,
        parents: [baseCommitSha],
      },
    });
    if (!/^[a-f0-9]{40}$/.test(commit?.sha ?? "")) throw new Error("GitHub did not return a valid candidate commit");

    const branchName = "ngen/repair/" + workId.replace(/[^A-Za-z0-9._-]/g, "-") + "-" + candidate.candidateDigest.slice(0, 12);
    await request("repos/" + owner + "/" + repo + "/git/refs", {
      method: "POST",
      body: { ref: "refs/heads/" + branchName, sha: commit.sha },
    });
    try {
      await appendEvent({
        workId,
        type: "github.candidate_branch_created",
        payload: { owner, repo, branchName, baseCommitSha, commitSha: commit.sha, candidateDigest: candidate.candidateDigest },
      });
      const currentBase = await readBase(owner, repo, baseBranch);
      if (currentBase.commitSha !== baseCommitSha) throw new Error("GitHub base branch moved before pull request creation");
      const pull = await request("repos/" + owner + "/" + repo + "/pulls", {
        method: "POST",
        body: {
          title: boundedText(title || "NGEN verified repair", "title", 256, true),
          body: boundedText(body, "pull request body", 30_000) +
            "\n\nNGEN evidence\n- Work: " + workId +
            "\n- Base commit: " + baseCommitSha +
            "\n- Candidate SHA-256: " + candidate.candidateDigest +
            "\n- User approval: " + approval.approvalId +
            "\n- Merge policy: human review required; NGEN does not merge.",
          head: branchName,
          base: baseBranch,
          draft: true,
        },
      });
      if (!Number.isSafeInteger(pull?.number) || typeof pull?.html_url !== "string") {
        throw new Error("GitHub pull request response is incomplete");
      }
      const finalBase = await readBase(owner, repo, baseBranch);
      const exactPull = pull.draft === true && pull.base?.sha === baseCommitSha &&
        pull.head?.sha === commit.sha && finalBase.commitSha === baseCommitSha;
      if (!exactPull) {
        await request("repos/" + owner + "/" + repo + "/pulls/" + pull.number, { method: "PATCH", body: { state: "closed" } }).catch(() => {});
        await deleteBranch(owner, repo, branchName).catch(() => {});
        throw new Error("GitHub pull request did not preserve the approved base, head and draft state");
      }
      try {
        await appendEvent({
          workId,
          type: "github.pull_request_created",
          payload: { owner, repo, branchName, baseBranch, baseCommitSha, commitSha: commit.sha, candidateDigest: candidate.candidateDigest, pullRequestNumber: pull.number, pullRequestUrl: pull.html_url },
        });
      } catch {
        return Object.freeze({ status: "INCONCLUSIVE", reason: "pull_request_created_but_journal_receipt_failed", branchName, commitSha: commit.sha, pullRequestNumber: pull.number, pullRequestUrl: pull.html_url, candidateDigest: candidate.candidateDigest });
      }
      return Object.freeze({ status: "PUBLISHED_DRAFT_PR", branchName, commitSha: commit.sha, pullRequestNumber: pull.number, pullRequestUrl: pull.html_url, candidateDigest: candidate.candidateDigest });
    } catch (error) {
      if (error?.message?.includes("base branch moved")) await deleteBranch(owner, repo, branchName).catch(() => {});
      throw error;
    }
  }

  return Object.freeze({ publishCandidate });
}
