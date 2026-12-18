import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { executeInFreshContainer } from "../cloudflare/src/container-execution-core.mjs";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const bytes = new TextEncoder().encode("export const value = 7;\n");
const requestBase = {
  protocolVersion: "ngen.execution.v1", workId: "work-test", attemptId: "123e4567-e89b-42d3-a456-426614174000",
  executionAttempt: 1, deadlineAt: Date.now() + 60_000, commandId: "fixture.test", snapshotRef: "ngen1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  snapshotSha256: "b".repeat(64), env: { CI: "1" }, timeoutMs: 5_000, maxOutputBytes: 1024,
  networkPolicy: "deny", credentialsPolicy: "deny",
};
const registry = { "fixture.test": { executable: "node", args: ["--test"], timeoutMs: 10_000, maxOutputBytes: 1024 } };
const commandDefinitionDigest = hash(JSON.stringify({ executable: "node", args: ["--test"], timeoutMs: 5_000, maxOutputBytes: 1024 }));
const request = { ...requestBase, commandDefinitionDigest };
function readable(text) { return new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); } }); }
function fakeProcess({ stdout = "", stderr = "", exitCode = 0, stdin = false } = {}) {
  const written = [];
  return {
    stdin: stdin ? new WritableStream({ write(chunk) { written.push(Buffer.from(chunk)); } }) : undefined,
    written,
    stdout: readable(stdout), stderr: readable(stderr), exitCode: Promise.resolve(exitCode),
    async output() { return { exitCode, stdout: new ArrayBuffer(0), stderr: new ArrayBuffer(0) }; },
  };
}
function fakeContainer() {
  const calls = []; let running = false, image = null;
  return {
    calls,
    get running() { return running; },
    images: undefined,
    start(options) { calls.push(["start", options]); running = true; image = options.image; },
    async exec(command, options = {}) {
      calls.push(["exec", command, options]);
      if (command[0] === "node" && command[1] === "--version") return fakeProcess();
      if (command[0] === "node" && command[1] === "-e") return fakeProcess({ stdin: true });
      return fakeProcess({ stdout: "tests passed\n" });
    },
    async destroy(reason) { calls.push(["destroy", reason]); running = false; },
    async inspect() { return running ? { image } : null; },
  };
}
async function commandDigestFor(definition, timeoutMs, maxOutputBytes) {
  return hash(JSON.stringify({ executable: definition.executable, args: [...definition.args], timeoutMs, maxOutputBytes }));
}
test("container runner uses a digest-pinned image, no network, verified snapshot and destroys the instance", async () => {
  const container = fakeContainer();
  const image = "registry.cloudflare.com/account/ngen@sha256:" + "c".repeat(64);
  const definition = registry["fixture.test"];
  const input = { ...request, commandDefinitionDigest: await commandDigestFor(definition, request.timeoutMs, request.maxOutputBytes) };
  const snapshot = {
    snapshotRef: input.snapshotRef, workId: input.workId, attemptId: input.attemptId,
    snapshotSha256: input.snapshotSha256,
    entries: [{ path: "src/value.mjs", byteLength: bytes.byteLength, sha256: hash(bytes), executable: false, bytes }],
  };
  const result = await executeInFreshContainer({ container, image, request: input, snapshot, commandRegistry: registry });
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /tests passed/);
  assert.equal(result.receipt.containerDestroyed, true);
  assert.equal(result.receipt.imageDigest, "c".repeat(64));
  assert.equal(container.running, false);
  assert.equal(container.calls[0][1].enableInternet, false);
  assert.equal(container.calls.at(-1)[0], "destroy");
  assert.ok(container.calls.find((call) => call[0] === "exec" && call[1][0] === "node" && call[1][1] === "-e"));
});
test("container runner refuses a command definition digest mismatch before starting", async () => {
  const container = fakeContainer();
  const input = { ...request, commandDefinitionDigest: "0".repeat(64) };
  await assert.rejects(() => executeInFreshContainer({
    container, image: "registry.cloudflare.com/account/ngen@sha256:" + "c".repeat(64),
    request: input, snapshot: { snapshotRef: input.snapshotRef, workId: input.workId, attemptId: input.attemptId, snapshotSha256: input.snapshotSha256, entries: [] },
    commandRegistry: registry,
  }), /digest does not match/i);
  assert.equal(container.calls.length, 0);
});
