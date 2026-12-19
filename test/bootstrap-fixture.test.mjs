import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runBootstrapFixture } from "../examples/run-bootstrap-fixture.mjs";

test("bootstrap repairs the known calculator defect and passes the pinned regression test", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-bootstrap-integration-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { result, patchedSource, evidence } = await runBootstrapFixture({ rootDirectory: root });
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.verdict, "PASS");
  assert.match(patchedSource, /return a \+ b/);
  assert.ok(result.evidenceRefs.length >= 2);
  assert.ok(evidence.some((item) => item.content.includes("calculator regression: PASS")));
  assert.ok(evidence.some((item) => item.content.includes('"verdict": "PASS"')));
});
