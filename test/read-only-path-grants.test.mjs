import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createExecutionGate } from "../kernel/gate.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("Gate permits observation from read-only paths but never patch writes there", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-readonly-grants-"));
  try {
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "tests"), { recursive: true });
    await writeFile(path.join(root, "src", "api.mjs"), "export const version = 1;\n");
    await writeFile(path.join(root, "tests", "api.test.mjs"), "assert secure behavior;\n");

    const gate = createExecutionGate({
      workspaceRoot: root,
      allowedPaths: ["src"],
      readOnlyPaths: ["tests"],
      limits: { maxOperations: 8, maxDurationMs: 30_000 },
    });
    const grant = await gate.beginWork({
      workId: "readonly-grant-test",
      allowedPaths: ["src"],
      readOnlyPaths: ["tests"],
    });
    assert.deepEqual(grant.allowedPaths, ["src"]);
    assert.deepEqual(grant.readOnlyPaths, ["tests"]);

    const observed = await gate.read("tests/api.test.mjs");
    assert.equal(observed.bytes.toString("utf8"), "assert secure behavior;\n");
    await assert.rejects(
      gate.patchCas({
        path: "tests/api.test.mjs",
        expectedSha256: observed.sha256,
        content: "tampered test;\n",
      }),
      /outside the Work grant/,
    );

    const source = await gate.read("src/api.mjs");
    const patched = await gate.patchCas({
      path: "src/api.mjs",
      expectedSha256: source.sha256,
      content: "export const version = 2;\n",
    });
    assert.equal(patched.applied, true);
    assert.equal(await readFile(path.join(root, "src", "api.mjs"), "utf8"), "export const version = 2;\n");
    assert.equal(await readFile(path.join(root, "tests", "api.test.mjs"), "utf8"), "assert secure behavior;\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Gate rejects overlapping or out-of-grant read-only path scopes", () => {
  assert.throws(() => createExecutionGate({
    workspaceRoot: process.cwd(),
    allowedPaths: ["src"],
    readOnlyPaths: ["src/tests"],
  }), /overlaps a writable root grant/);
  const gate = createExecutionGate({
    workspaceRoot: process.cwd(),
    allowedPaths: ["src"],
    readOnlyPaths: ["tests"],
  });
  assert.rejects(
    gate.beginWork({
      workId: "readonly-out-of-scope",
      allowedPaths: ["src"],
      readOnlyPaths: ["docs"],
    }),
    /exceeds gate grant/,
  );
});
