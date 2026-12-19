import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runBootstrapFixture } from "../examples/run-bootstrap-fixture.mjs";

const execFileAsync = promisify(execFile);
const digest = (value) => createHash("sha256").update(value).digest("hex");

test("locked calculator regression kills a semantic mutant without modifying the harness", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-mutation-first-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const { result, workspace } = await runBootstrapFixture({ rootDirectory: root });
  assert.equal(result.verdict, "PASS");

  const candidateSourcePath = path.join(workspace, "src/calculator.mjs");
  const verifierPath = path.join(workspace, "verify-calculator.mjs");
  const candidateSource = await readFile(candidateSourcePath, "utf8");
  const verifierBytes = await readFile(verifierPath);
  const verifierDigest = digest(verifierBytes);

  // The trusted regression must pass on the real candidate before mutation.
  const candidateRun = await execFileAsync(process.execPath, ["verify-calculator.mjs"], {
    cwd: workspace,
    timeout: 5_000,
    maxBuffer: 16 * 1024,
  });
  assert.match(candidateRun.stdout, /calculator regression: PASS/);

  // Mutate only a disposable candidate copy; the protected verifier is copied unchanged.
  const mutantWorkspace = path.join(root, "mutant");
  await cp(workspace, mutantWorkspace, { recursive: true });
  const mutantSourcePath = path.join(mutantWorkspace, "src/calculator.mjs");
  const mutantSource = await readFile(mutantSourcePath, "utf8");
  assert.match(mutantSource, /return a \+ b/);
  await writeFile(mutantSourcePath, mutantSource.replace("return a + b", "return a - b"));

  const mutantVerifierDigest = digest(await readFile(path.join(mutantWorkspace, "verify-calculator.mjs")));
  assert.equal(mutantVerifierDigest, verifierDigest, "mutation must not alter the protected verifier");

  // A meaningful mutant must fail the exact same test command that passed the candidate.
  await assert.rejects(
    () => execFileAsync(process.execPath, ["verify-calculator.mjs"], {
      cwd: mutantWorkspace,
      timeout: 5_000,
      maxBuffer: 16 * 1024,
    }),
    (error) => error && error.code === 1,
  );

  assert.equal(await readFile(candidateSourcePath, "utf8"), candidateSource);
  assert.match(await readFile(mutantSourcePath, "utf8"), /return a - b/);
});
