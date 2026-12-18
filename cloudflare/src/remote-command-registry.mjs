export const REMOTE_COMMANDS = Object.freeze({
  "ngen.node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
});
