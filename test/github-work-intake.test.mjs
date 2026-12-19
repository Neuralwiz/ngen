import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubWorkIntake } from "../runtime/github-work-intake.mjs";

const COMMIT = "a".repeat(40);
const SOURCE_DIGEST = "b".repeat(64);

function fixture() {
  const calls = { broker: [], loads: [], disposed: [] };
  const intake = createGitHubWorkIntake({
    tokenBroker: {
      async getReadOnlyInstallationToken(input) {
        calls.broker.push(input);
        return {
          token: "short-lived-read-only-token",
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          owner: input.owner,
          repo: input.repo,
          purpose: "read",
          permissions: { contents: "read" },
        };
      },
    },
    workspaceAdapterFactory: async ({ token }) => ({
      async loadRepository(input) {
        calls.loads.push({ ...input, token });
        return {
          owner: input.owner,
          repo: input.repo,
          ref: input.ref,
          commitSha: COMMIT,
          treeSha: "c".repeat(40),
          sourceDigest: SOURCE_DIGEST,
          sourceProvenance: { kind: "github", commitSha: COMMIT },
          fileCount: 3,
          totalBytes: 120,
          workspaceRoot: "/tmp/ngen-test-workspace",
        };
      },
      async disposeWorkspace(workspace) { calls.disposed.push(workspace.workspaceRoot); },
    }),
    makeId: () => "123e4567-e89b-42d3-a456-426614174000",
  });
  return { intake, calls };
}

function input(overrides = {}) {
  return {
    workId: "work-github-1",
    goal: "Inspect and propose a bounded repair plan.",
    owner: "acme",
    repo: "demo",
    branch: "main",
    commitSha: COMMIT,
    allowedPaths: ["src"],
    readOnlyPaths: ["test", "README.md"],
    observePaths: ["src", "test", "README.md"],
    budget: { maxOperations: 20, maxDurationMs: 120_000 },
    ...overrides,
  };
}

test("GitHub intake binds a read-only token to exact repository, branch, commit and scope", async () => {
  const { intake, calls } = fixture();
  const prepared = await intake.prepare(input());
  assert.equal(calls.broker.length, 1);
  assert.deepEqual(calls.broker[0], { owner: "acme", repo: "demo" });
  assert.equal(calls.loads[0].ref, "main");
  assert.equal(calls.loads[0].expectedCommitSha, COMMIT);
  assert.equal(prepared.status, "AWAITING_APPROVAL");
  assert.equal(prepared.approvalRequired, true);
  assert.equal(prepared.source.commitSha, COMMIT);
  assert.equal(prepared.scope.executionEnabled, false);
  assert.equal(prepared.scope.repositoryWritesEnabled, false);
  assert.equal(prepared.inventory.sourceDigest, SOURCE_DIGEST);
});

test("approval is bound to the exact one-use Work ID, approval ID and scope hash", async () => {
  const { intake } = fixture();
  const prepared = await intake.prepare(input());
  await assert.rejects(() => intake.approve({
    workId: prepared.workId,
    approvalId: prepared.approvalId,
    specHash: "f".repeat(64),
  }), /approval_mismatch/i);
  const approved = await intake.approve({
    workId: prepared.workId,
    approvalId: prepared.approvalId,
    specHash: prepared.specHash,
  });
  assert.equal(approved.status, "APPROVED_READ_ONLY");
  assert.equal(approved.executionAllowed, false);
  assert.equal(approved.repositoryWritesAllowed, false);
  await assert.rejects(() => intake.approve({
    workId: prepared.workId,
    approvalId: prepared.approvalId,
    specHash: prepared.specHash,
  }), /already_used/i);
});

test("GitHub intake requires a full commit SHA and rejects scope overlap", async () => {
  const { intake, calls } = fixture();
  await assert.rejects(() => intake.prepare(input({ commitSha: "main" })), /full 40-character commit SHA/i);
  await assert.rejects(() => intake.prepare(input({ readOnlyPaths: ["src/private"] })), /must not overlap/i);
  assert.equal(calls.broker.length, 0);
});

test("GitHub intake rejects a ref that resolves to a different commit and disposes partial workspace", async () => {
  const { intake, calls } = fixture();
  const bad = createGitHubWorkIntake({
    tokenBroker: {
      async getReadOnlyInstallationToken(input) {
        return {
          token: "token", expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          owner: input.owner, repo: input.repo, purpose: "read", permissions: { contents: "read" },
        };
      },
    },
    workspaceAdapterFactory: async () => ({
      async loadRepository(input) {
        return {
          owner: input.owner, repo: input.repo, ref: input.ref, commitSha: "d".repeat(40),
          treeSha: "e".repeat(40), sourceDigest: SOURCE_DIGEST,
          sourceProvenance: { kind: "github", commitSha: "d".repeat(40) },
          workspaceRoot: "/tmp/ngen-bad-workspace",
        };
      },
      async disposeWorkspace(workspace) { calls.disposed.push(workspace.workspaceRoot); },
    }),
  });
  await assert.rejects(() => bad.prepare(input()), /does not match the requested pinned source/i);
  assert.deepEqual(calls.disposed, ["/tmp/ngen-bad-workspace"]);
});

test("dispose tears down the prepared workspace", async () => {
  const { intake, calls } = fixture();
  const prepared = await intake.prepare(input());
  assert.equal(await intake.dispose(prepared.workId), true);
  assert.deepEqual(calls.disposed, ["/tmp/ngen-test-workspace"]);
  assert.equal(await intake.dispose(prepared.workId), false);
});
