export const REMOTE_EXECUTION_COMMANDS = Object.freeze({
  "ngen.github.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
  "ngen.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
  "ngen.syntax-check": Object.freeze({
    executable: "node",
    args: Object.freeze(["--check", "kernel/loop.mjs"]),
    terminalMode: "inspect",
    timeoutMs: 15_000,
    maxOutputBytes: 16 * 1024,
  }),
  "ngen.bootstrap-demo": Object.freeze({
    executable: "node",
    args: Object.freeze(["examples/run-bootstrap-fixture.mjs"]),
    terminalMode: "replay",
    timeoutMs: 30_000,
    maxOutputBytes: 32 * 1024,
  }),
  "ngen.bola-readonly-probe": Object.freeze({
    executable: "node",
    args: Object.freeze(["fixtures/security/bola-api/probe.mjs"]),
    timeoutMs: 15_000,
    maxOutputBytes: 16 * 1024,
  }),
});
