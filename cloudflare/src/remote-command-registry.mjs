export const REMOTE_COMMANDS = Object.freeze({
  "calculator.regression": Object.freeze({
    executable: "node",
    args: Object.freeze(["verify-calculator.mjs"]),
    timeoutMs: 10_000,
    maxOutputBytes: 16 * 1024,
  }),
  "ngen.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
});
