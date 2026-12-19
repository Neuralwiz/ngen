import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubPublisher } from "../cloudflare/src/github-publisher.mjs";

const owner = "acme";
const repoName = "demo";
const baseCommitSha = "a".repeat(40);
const baseTreeSha = "b".repeat(40);
const baseBlobSha = "c".repeat(40);
const candidateContent = Buffer.from("export const fixed = true;\n").toString("base64");

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function digest(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function makeCandidate(overrides = {}) {
  const fileBytes = Buffer.from(candidateContent, "base64");
  const unsigned = {
    schemaVersion: "ngen.github-candidate.v1",
    source: {
      kind: "github",
      owner,
      repo: repoName,
      ref: "main",
      baseCommitSha,
      treeSha: baseTreeSha,
      sourceDigest: "d".repeat(64),
    },
    changeCount: 1,
    changedBytes: fileBytes.byteLength,
    changes: [{
      path: "src/app.mjs",
      action: "modify",
      baseBlobSha,
      sha256: await digest(fileBytes),
      byteLength: fileBytes.byteLength,
      mode: "100644",
      contentBase64: candidateContent,
    }],
    ...overrides,
  };
  return { ...unsigned, candidateDigest: await digest(stableJson(unsigned)) };
}

function approval(candidateDigest, scopes = []) {
  return { approvalId: "approval-12345678", workId: "work-123", status: "approved", candidateDigest, scopes };
}

function mockGitHub({ baseSha = baseCommitSha, baseBlob = baseBlobSha, pullBaseSha = baseCommitSha } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, method, body, headers: new Headers(init.headers), authorization: new Headers(init.headers).get("authorization") });
    let payload;
    if (method === "GET" && url.pathname.endsWith("/git/ref/heads/main")) {
      payload = { object: { sha: baseSha } };
    } else if (method === "GET" && url.pathname.includes("/git/commits/")) {
      payload = { tree: { sha: baseTreeSha } };
    } else if (method === "GET" && url.pathname.endsWith("/git/trees/" + baseTreeSha)) {
      payload = { truncated: false, tree: [{ path: "src/app.mjs", type: "blob", mode: "100644", sha: baseBlob }] };
    } else if (method === "POST" && url.pathname.endsWith("/git/blobs")) {
      payload = { sha: "e".repeat(40) };
    } else if (method === "POST" && url.pathname.endsWith("/git/trees")) {
      payload = { sha: "f".repeat(40) };
    } else if (method === "POST" && url.pathname.endsWith("/git/commits")) {
      payload = { sha: "1".repeat(40) };
    } else if (method === "POST" && url.pathname.endsWith("/git/refs")) {
      payload = { ref: body.ref };
    } else if (method === "DELETE" && url.pathname.includes("/git/refs/heads/")) {
      payload = {};
    } else if (method === "POST" && url.pathname.endsWith("/pulls")) {
      payload = { number: 7, html_url: "https://github.com/acme/demo/pull/7", draft: true, base: { sha: pullBaseSha }, head: { sha: "1".repeat(40) } };
    } else if (method === "PATCH" && url.pathname.endsWith("/pulls/7")) {
      payload = { state: "closed" };
    } else {
      throw new Error("Unexpected GitHub request: " + method + " " + url.pathname);
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { calls, fetchImpl };
}

function publisher(fetchImpl) {
  return createGitHubPublisher({
    token: "github_installation_token_for_tests_0123456789",
    fetchImpl,
  });
}

test("publisher creates a digest-pinned draft PR only after one-time approval and journal start", async () => {
  const candidate = await makeCandidate();
  const { calls, fetchImpl } = mockGitHub();
  const events = [];
  let consumed = 0;
  const result = await publisher(fetchImpl).publishCandidate({
    owner,
    repo: repoName,
    baseBranch: "main",
    baseCommitSha,
    workId: "work-123",
    candidate,
    approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async (input) => {
      consumed += 1;
      assert.equal(input.candidateDigest, candidate.candidateDigest);
      assert.equal(input.baseCommitSha, baseCommitSha);
      return true;
    },
    appendEvent: async (event) => events.push(event),
    title: "Repair null guard",
    body: "Reproduced and verified.",
  });

  assert.equal(result.status, "PUBLISHED_DRAFT_PR");
  assert.equal(result.pullRequestNumber, 7);
  assert.equal(result.candidateDigest, candidate.candidateDigest);
  assert.equal(consumed, 1);
  assert.deepEqual(events.map((event) => event.type), [
    "github.publish_started",
    "github.candidate_branch_created",
    "github.pull_request_created",
  ]);
  const pull = calls.find((call) => call.path.endsWith("/pulls"));
  assert.equal(pull.body.draft, true);
  assert.equal(pull.body.base, "main");
  assert.match(pull.body.head, /^ngen\/repair\/work-123-/);
  assert.equal(pull.authorization, "Bearer github_installation_token_for_tests_0123456789");
  assert.equal(pull.headers.get("x-github-api-version"), "2026-03-10");
  assert.equal(calls.some((call) => call.method === "PUT" || call.path.includes("/merge")), false);
});

test("publisher rejects a stale base commit before creating any Git objects", async () => {
  const candidate = await makeCandidate();
  const { calls, fetchImpl } = mockGitHub({ baseSha: "9".repeat(40) });
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {},
  }), /base branch moved|no longer matches/i);
  assert.equal(calls.some((call) => call.method === "POST" && call.path.includes("/git/blobs")), false);
});

test("publisher rejects an unapproved or replayed approval before contacting GitHub", async () => {
  const candidate = await makeCandidate();
  const { calls, fetchImpl } = mockGitHub();
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => false,
    appendEvent: async () => {},
  }), /approval is invalid/i);
  assert.equal(calls.length, 0);
});

test("publisher rejects path traversal and secret-bearing paths", async () => {
  const unsafe = await makeCandidate({
    changes: [{
      path: "../.env",
      action: "modify",
      baseBlobSha,
      sha256: "a".repeat(64),
      byteLength: 0,
      mode: "100644",
      contentBase64: "",
    }],
    changedBytes: 0,
  });
  const { calls, fetchImpl } = mockGitHub();
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate: unsafe, approval: approval(unsafe.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {},
  }), /path/i);
  assert.equal(calls.length, 0);
});

test("publisher refuses to publish a candidate whose base blob identity changed", async () => {
  const candidate = await makeCandidate();
  const { calls, fetchImpl } = mockGitHub({ baseBlob: "9".repeat(40) });
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {},
  }), /base blob changed/i);
  assert.equal(calls.some((call) => call.method === "POST" && call.path.endsWith("/git/blobs")), false);
});

test("publisher refuses high-risk workflow changes without a separate approval scope", async () => {
  const candidate = await makeCandidate({
    changes: [{
      path: ".github/workflows/test.yml",
      action: "add",
      sha256: await digest(Buffer.from(candidateContent, "base64")),
      byteLength: Buffer.from(candidateContent, "base64").byteLength,
      mode: "100644",
      contentBase64: candidateContent,
    }],
  });
  const { calls, fetchImpl } = mockGitHub();
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {},
  }), /additional explicit user approval scopes/i);
  assert.equal(calls.length, 0);
});

test("publisher closes a draft PR if GitHub reports a different approved base commit", async () => {
  const candidate = await makeCandidate();
  const { calls, fetchImpl } = mockGitHub({ pullBaseSha: "9".repeat(40) });
  await assert.rejects(() => publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {},
  }), /did not preserve the approved base/i);
  assert.equal(calls.some((call) => call.method === "PATCH" && call.path.endsWith("/pulls/7")), true);
  assert.equal(calls.some((call) => call.method === "DELETE" && call.path.includes("/git/refs/heads/")), true);
});

test("publisher reports inconclusive if the PR exists but its journal receipt cannot be recorded", async () => {
  const candidate = await makeCandidate();
  const { fetchImpl } = mockGitHub();
  let events = 0;
  const result = await publisher(fetchImpl).publishCandidate({
    owner, repo: repoName, baseBranch: "main", baseCommitSha, workId: "work-123",
    candidate, approval: approval(candidate.candidateDigest),
    verifyAndConsumeApproval: async () => true,
    appendEvent: async () => {
      events += 1;
      if (events === 3) throw new Error("journal unavailable");
    },
  });
  assert.equal(result.status, "INCONCLUSIVE");
  assert.equal(result.pullRequestNumber, 7);
});


test("GitHub publisher rejects non-canonical API origins before sending an installation token", () => {
  assert.throws(() => createGitHubPublisher({
    token: "ghs_" + "a".repeat(32),
    apiBaseUrl: "https://attacker.example/",
    fetchImpl: async () => { throw new Error("must not send installation token"); },
  }), /canonical api\\.github\\.com HTTPS origin/i);
});
