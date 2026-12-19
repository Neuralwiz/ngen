import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createExecutionGate } from "../kernel/gate.mjs";

test("filesystem discovery lists and reads only granted workspace content", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-discovery-"));
  try {
    await mkdir(path.join(root, "repository", "src"), { recursive: true });
    await mkdir(path.join(root, "scratch"), { recursive: true });
    await writeFile(path.join(root, "repository", "README.md"), "project overview");
    await writeFile(path.join(root, "repository", "src", "index.mjs"), "export const ok = true;");
    await writeFile(path.join(root, "repository", ".env"), "SECRET=never-list");
    const outside = path.join(root, "outside.txt");
    await writeFile(outside, "outside");
    await symlink(outside, path.join(root, "repository", "escape"));
    const gate = createExecutionGate({ workspaceRoot: root, allowedPaths: ["scratch"], readOnlyPaths: ["repository"], commands: {}, limits: { maxOperations: 8 } });
    await gate.beginWork({ workId: "discovery-test", allowedPaths: ["scratch"], readOnlyPaths: ["repository"], commandIds: [] });
    const listing = await gate.list("repository");
    assert.equal(listing.path, "repository");
    assert.equal(listing.entries.some((entry) => entry.name === "README.md"), true);
    assert.equal(listing.entries.some((entry) => entry.name === ".env"), false);
    assert.equal(listing.entries.find((entry) => entry.name === "escape")?.kind, "symlink");
    const source = await gate.read("repository/src/index.mjs");
    assert.equal(source.bytes.toString("utf8"), "export const ok = true;");
    await assert.rejects(gate.read("repository/escape"), /Only regular, non-symlink files/);
    await assert.rejects(gate.read("outside.txt"), /outside the Work grant/);
    gate.endWork();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("filesystem discovery enforces bounded directory listings", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-discovery-limit-"));
  try {
    await mkdir(path.join(root, "repository"), { recursive: true });
    for (let i = 0; i < 5; i += 1) await writeFile(path.join(root, "repository", "file-" + i), "x");
    const gate = createExecutionGate({ workspaceRoot: root, allowedPaths: ["scratch"], readOnlyPaths: ["repository"], commands: {} });
    await gate.beginWork({ workId: "discovery-limit", allowedPaths: ["scratch"], readOnlyPaths: ["repository"], commandIds: [] });
    const listing = await gate.list("repository", { maxEntries: 2 });
    assert.equal(listing.entries.length, 2);
    assert.equal(listing.truncated, true);
    await assert.rejects(gate.list("repository", { maxEntries: 201 }), /between 1 and 200/);
    gate.endWork();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
