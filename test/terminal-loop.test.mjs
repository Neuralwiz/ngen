import assert from "node:assert/strict";
import test from "node:test";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createEventStore, sha256 } from "../kernel/store.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const digest = (value) => sha256(value);
async function withStore(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-terminal-loop-"));
  const store = createEventStore(root);
  try { await fn(store); } finally { await rm(root, { recursive: true, force: true }); }
}
function createGate({ mode = "test", runResult = {} } = {}) {
  const bytes = Buffer.from("export const ready = true;\n");
  let calls = 0;
  return {
    get calls() { return calls; },
    hasCommand: (id) => ["ngen.node-tests", "ngen.syntax-check", "ngen.bootstrap-demo", "ngen.verify.fixture"].includes(id),
    getCommandMode: (id) => id === "ngen.node-tests" ? mode :
      id === "ngen.syntax-check" ? "inspect" : id === "ngen.bootstrap-demo" ? "replay" : null,
    async beginWork({ allowedPaths }) {
      return { allowedPaths, execution: { id: "execution-provider" }, verification: { id: "verification-provider" } };
    },
    async read(relativePath) {
      return { path: relativePath, bytes, byteLength: bytes.byteLength, sha256: digest(bytes) };
    },
    ensureCapacity() {},
    async runAllowlisted(commandId) {
      calls += 1;
      return {
        commandId, exitCode: 0, signal: null, timedOut: false, spawnError: null,
        outputTruncated: false, executionMode: "container",
        providerIdentity: { id: "fixture-execution-provider" },
        providerReceipt: { receiptId: "receipt-1" },
        workspaceSnapshotRef: "ngen1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        workspaceSnapshotSha256: digest("snapshot"),
        snapshotReadBackVerified: true,
        stdout: "All 196 tests passed.\n",
        stderr: "",
        ...runResult,
      };
    },
    endWork() {},
  };
}
const work = () => ({
  id: "terminal-work",
  goal: "Run the locked test command and preserve its receipt",
  allowedPaths: ["src/app.mjs"],
  observePaths: ["src/app.mjs"],
  executionCommandIds: ["ngen.node-tests"],
  verificationCommandIds: ["ngen.verify.fixture"],
});

test("typed terminal.run executes only a command whose trusted registry mode matches", async () => {
  await withStore(async (store) => {
    const gate = createGate();
    const loop = createBootstrapLoop({ store, gate });
    let calls = 0;
    const result = await loop.run(work(), async ({ stateSummary }) => {
      calls += 1;
      if (calls === 1) {
        return { type: "PROPOSE_OP", operation: {
          capability: "terminal.run", mode: "test", commandId: "ngen.node-tests",
        } };
      }
      assert.equal(stateSummary.lastExecutionResult.terminalMode, "test");
      assert.equal(stateSummary.lastExecutionResult.exitCode, 0);
      return { type: "ASK_OWNER", reason: "Terminal run completed; review the evidence." };
    });
    assert.equal(result.status, "WAITING_OWNER");
    assert.equal(gate.calls, 1);
    const events = await store.readEvents(work().id);
    assert.ok(events.some((event) => event.type === "terminal.command_started" && event.payload.mode === "test"));
    const completed = events.find((event) => event.type === "terminal.command_completed");
    assert.equal(completed.payload.outcome, "completed");
    assert.ok(completed.payload.evidenceRef);
    const artifact = await store.getArtifact(completed.payload.evidenceRef);
    assert.match(artifact.toString("utf8"), /All 196 tests passed/);
  });
});

test("terminal mode cannot relabel a trusted command or escape the Work allowlist", async () => {
  await withStore(async (store) => {
    const gate = createGate();
    const loop = createBootstrapLoop({ store, gate });
    await assert.rejects(() => loop.run(work(), async () => ({
      type: "PROPOSE_OP", operation: {
        capability: "terminal.run", mode: "replay", commandId: "ngen.node-tests",
      },
    })), /trusted command registry definition/i);
    assert.equal(gate.calls, 0);
  });
});

test("terminal command timeout and truncated output remain inconclusive receipts", async () => {
  await withStore(async (store) => {
    const gate = createGate({ runResult: { timedOut: true, exitCode: null, outputTruncated: true } });
    const loop = createBootstrapLoop({ store, gate, maxAttempts: 1, maxDecisions: 1 });
    const result = await loop.run(work(), async () => ({
      type: "PROPOSE_OP", operation: {
        capability: "terminal.run", mode: "test", commandId: "ngen.node-tests",
      },
    }));
    assert.equal(result.status, "WAITING_OWNER");
    const events = await store.readEvents(work().id);
    const completed = events.find((event) => event.type === "terminal.command_completed");
    assert.equal(completed.payload.outcome, "inconclusive");
  });
});
