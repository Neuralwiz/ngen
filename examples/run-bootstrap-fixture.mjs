import { cp, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createExecutionGate } from "../kernel/gate.mjs";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createEventStore } from "../kernel/store.mjs";

const fixtureRoot = fileURLToPath(new URL("../fixtures/engineering/buggy-calculator/", import.meta.url));

export async function runBootstrapFixture({ rootDirectory } = {}) {
  const ownsRoot = !rootDirectory;
  const root = rootDirectory ?? await mkdtemp(path.join(os.tmpdir(), "ngen-bootstrap-demo-"));
  const workspace = path.join(root, "workspace");
  const stateDirectory = path.join(root, "state");
  await mkdir(root, { recursive: true });
  await cp(fixtureRoot, workspace, { recursive: true });

  const store = createEventStore(stateDirectory);
  const gate = createExecutionGate({
    workspaceRoot: workspace,
    allowedPaths: ["src"],
    protectedPaths: ["verify-calculator.mjs"],
    commands: {
      "calculator.regression": {
        executable: process.execPath,
        args: ["verify-calculator.mjs"],
        timeoutMs: 10_000,
        maxOutputBytes: 16 * 1024,
      },
    },
    limits: { maxOperations: 8, maxDurationMs: 30_000 },
  });
  const verifyManifest = {
    schemaVersion: 1,
    commands: [{
      commandId: "calculator.regression",
      definitionSha256: gate.getCommandDigest("calculator.regression"),
    }],
  };
  const loop = createBootstrapLoop({ store, gate, verifyManifest, maxAttempts: 1, maxDecisions: 2 });

  try {
    const result = await loop.run({
      id: "bootstrap-calculator-demo",
      goal: "Repair the known addition defect and prove it with the locked regression test",
      allowedPaths: ["src"],
      observePaths: ["src/calculator.mjs"],
      verificationCommandIds: ["calculator.regression"],
      budget: { maxOperations: 8, maxDurationMs: 30_000 },
    }, async ({ stateSummary }) => {
      const observed = stateSummary.observedFiles.find((file) => file.path === "src/calculator.mjs");
      if (!observed?.preview.includes("return a - b")) {
        return { type: "ASK_OWNER", reason: "The known defect was not found in the observed source" };
      }
      return {
        type: "PROPOSE_OP",
        operation: {
          capability: "fs.patch_cas",
          path: "src/calculator.mjs",
          expectedSha256: observed.sha256,
          content: "export function add(a, b) {\n  return a + b;\n}\n",
        },
      };
    });

    const patchedSource = await readFile(path.join(workspace, "src/calculator.mjs"), "utf8");
    const evidence = await Promise.all((result.evidenceRefs ?? []).map(async (reference) => ({
      reference,
      content: (await store.getArtifact(reference)).toString("utf8"),
    })));
    return { result, patchedSource, evidence, workspace: ownsRoot ? null : workspace, stateDirectory: ownsRoot ? null : stateDirectory };
  } finally {
    if (ownsRoot) await rm(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { result, patchedSource, evidence } = await runBootstrapFixture();
  process.stdout.write(`${JSON.stringify({ result, patchedSource, evidence }, null, 2)}\n`);
  if (result.verdict !== "PASS") process.exitCode = 1;
}
