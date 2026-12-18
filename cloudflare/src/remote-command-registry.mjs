export const REMOTE_COMMANDS = Object.freeze({
  "calculator.regression": Object.freeze({
    executable: "node",
    args: Object.freeze(["verify-calculator.mjs"]),
    maxTimeoutMs: 10_000,
    maxOutputBytes: 16 * 1024,
  }),
  "ngen.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    maxTimeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
});
