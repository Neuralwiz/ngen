import test from "node:test";
import assert from "node:assert/strict";
import { REMOTE_EXECUTION_COMMANDS } from "../cloudflare/src/remote-command-registry.mjs";
import { REMOTE_VERIFICATION_COMMANDS } from "../cloudflare/src/verification-command-registry.mjs";

test("BOLA Red probe is a fixed, bounded, read-only allowlisted command", () => {
  assert.deepEqual(REMOTE_EXECUTION_COMMANDS["ngen.bola-readonly-probe"], {
    executable: "node",
    args: ["fixtures/security/bola-api/probe.mjs"],
    timeoutMs: 15_000,
    maxOutputBytes: 16 * 1024,
  });
});

test("BOLA Blue verifier uses the independent Node test command", () => {
  assert.deepEqual(REMOTE_VERIFICATION_COMMANDS["ngen.verify-node-tests"], {
    executable: "node",
    args: ["--test"],
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  });
});

test("GitHub repository tests are a fixed, bounded command in both isolated providers", () => {
  const expected = {
    executable: "node",
    args: ["--test"],
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  };
  assert.deepEqual(REMOTE_EXECUTION_COMMANDS["ngen.github.node-tests"], expected);
  assert.deepEqual(REMOTE_VERIFICATION_COMMANDS["ngen.github.node-tests"], expected);
});
