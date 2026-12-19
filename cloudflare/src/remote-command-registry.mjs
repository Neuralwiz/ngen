export const REMOTE_EXECUTION_COMMANDS = Object.freeze({
  "ngen.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
  "ngen.bola-readonly-probe": Object.freeze({
    executable: "node",
    args: Object.freeze(["fixtures/security/bola-api/probe.mjs"]),
    timeoutMs: 15_000,
    maxOutputBytes: 16 * 1024,
  }),
});
