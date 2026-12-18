import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createWorkspaceSnapshot,
  verifyWorkspaceSnapshot,
  WORKSPACE_SNAPSHOT_SCHEMA,
} from "../kernel/workspace-snapshot.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-workspace-snapshot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("snapshot is deterministic, sorted and content-addressed", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src", "nested"), { recursive: true });
  await writeFile(path.join(root, "src", "z.mjs"), "export const z = 1;\n");
  await writeFile(path.join(root, "src", "nested", "a.mjs"), "export const a = 1;\n");
  await mkdir(path.join(root, ".git"));
  await writeFile(path.join(root, ".git", "config"), "must be excluded");

  const first = await createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });
  const second = await createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });

  assert.equal(first.manifest.schema, WORKSPACE_SNAPSHOT_SCHEMA);
  assert.equal(first.snapshotSha256, second.snapshotSha256);
  assert.deepEqual(first.manifest.entries.map((entry) => entry.path), ["src/nested/a.mjs", "src/z.mjs"]);
  assert.equal(verifyWorkspaceSnapshot(first).valid, true);
});

test("snapshot rejects traversal, backslashes, ambiguous Unicode and overlapping scopes", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"), { recursive: true });
  for (const invalid of ["../outside", "src\\file.mjs", "src/e\u0301.mjs"]) {
    await assert.rejects(
      () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: [invalid] }),
      /relative POSIX|travers|canonical Unicode/i,
    );
  }
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src", "src/nested"] }),
    /overlap/i,
  );
});

test("snapshot rejects symlinks instead of following them", async (t) => {
  const root = await fixture(t);
  const outside = await fixture(t);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(outside, "secret.txt"), "not inside workspace");
  await symlink(path.join(outside, "secret.txt"), path.join(root, "src", "linked.txt"));
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] }),
    /symlink/i,
  );
});

test("snapshot rejects sensitive and protected paths", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", ".env"), "SECRET=bad");
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] }),
    /denied by policy/i,
  );
  await rm(path.join(root, "src", ".env"));
  await writeFile(path.join(root, "src", "generated.mjs"), "export {};");
  await assert.rejects(
    () => createWorkspaceSnapshot({
      workspaceRoot: root,
      allowedPaths: ["src"],
      protectedPaths: ["src/generated.mjs"],
    }),
    /denied by policy/i,
  );
});

test("snapshot rejects hard-linked files", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"));
  const file = path.join(root, "src", "original.txt");
  await writeFile(file, "same inode");
  await link(file, path.join(root, "src", "alias.txt"));
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] }),
    /hard-link/i,
  );
});

test("snapshot enforces entry, file, total and manifest budgets", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", "a.txt"), "12345");
  await writeFile(path.join(root, "src", "b.txt"), "67890");
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"], limits: { maxEntries: 1 } }),
    /entry limit/i,
  );
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"], limits: { maxFileBytes: 4 } }),
    /per-file/i,
  );
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"], limits: { maxTotalBytes: 9 } }),
    /total byte limit/i,
  );
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"], limits: { maxManifestBytes: 10 } }),
    /manifest exceeds/i,
  );
});

test("verification detects altered blob bytes and altered manifest bytes", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", "a.txt"), "verified bytes");
  const snapshot = await createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });

  const firstEntry = snapshot.manifest.entries[0];
  const changedBlobs = new Map(snapshot.blobs);
  changedBlobs.set(firstEntry.blobRef, Buffer.from("tampered"));
  assert.throws(
    () => verifyWorkspaceSnapshot({ ...snapshot, blobs: changedBlobs }),
    /blob failed digest/i,
  );
  assert.throws(
    () => verifyWorkspaceSnapshot({ ...snapshot, manifestBytes: Buffer.from("{}") }),
    /canonical|digest/i,
  );
  const orphanBlobs = new Map(snapshot.blobs);
  orphanBlobs.set(`sha256:${"f".repeat(64)}`, Buffer.from("orphan"));
  assert.throws(
    () => verifyWorkspaceSnapshot({ ...snapshot, blobs: orphanBlobs }),
    /unreferenced or missing blobs/i,
  );
  assert.throws(
    () => verifyWorkspaceSnapshot({
      ...snapshot,
      manifest: { ...snapshot.manifest, unboundMetadata: "not hashed" },
    }),
    /unknown or missing fields/i,
  );
});

test("snapshot refuses a symlink as the selected scope", async (t) => {
  const root = await fixture(t);
  const outside = await fixture(t);
  await mkdir(path.join(outside, "src"));
  await writeFile(path.join(outside, "src", "a.txt"), "outside");
  await symlink(path.join(outside, "src"), path.join(root, "src"));
  await assert.rejects(
    () => createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] }),
    /symlink/i,
  );
});

test("snapshot canonical encoding matches the cross-runtime golden vector", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src", "hello.txt"), "hello");
  const snapshot = await createWorkspaceSnapshot({ workspaceRoot: root, allowedPaths: ["src"] });
  assert.equal(snapshot.snapshotSha256, "e4e45dad5560960babee3a36ad9aded818897e3087528861d84843a5a6dc8401");
  assert.equal(snapshot.manifest.entries[0].sha256, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
});


test("snapshot includes sealed read-only paths while protecting them from mutation policy", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, "src"), { recursive: true });
  await mkdir(path.join(root, "test"), { recursive: true });
  await writeFile(path.join(root, "src", "candidate.mjs"), "export const candidate = true;\n");
  await writeFile(path.join(root, "test", "acceptance.test.mjs"), "assert.equal(true, true);\n");

  const snapshot = await createWorkspaceSnapshot({
    workspaceRoot: root,
    allowedPaths: ["src"],
    protectedPaths: ["test"],
    readOnlyPaths: ["test"],
  });
  assert.deepEqual(snapshot.manifest.entries.map((entry) => entry.path), [
    "src/candidate.mjs",
    "test/acceptance.test.mjs",
  ]);
  assert.deepEqual(snapshot.readOnlyPaths, ["test"]);
  assert.equal(verifyWorkspaceSnapshot(snapshot, {
    protectedPaths: ["test"],
    readOnlyPaths: ["test"],
  }).valid, true);
  assert.throws(() => verifyWorkspaceSnapshot(snapshot, { protectedPaths: ["test"] }), /denied by policy/i);
  await assert.rejects(() => createWorkspaceSnapshot({
    workspaceRoot: root,
    allowedPaths: ["src", "test"],
    protectedPaths: ["test"],
  }), /denied by policy/i);
  await assert.rejects(() => createWorkspaceSnapshot({
    workspaceRoot: root,
    allowedPaths: ["src"],
    protectedPaths: [],
    readOnlyPaths: ["test"],
  }), /must also be protected/i);
  await assert.rejects(() => createWorkspaceSnapshot({
    workspaceRoot: root,
    allowedPaths: ["src"],
    protectedPaths: ["test"],
    readOnlyPaths: ["test/acceptance.test.mjs"],
  }), /overlap/i);
});
