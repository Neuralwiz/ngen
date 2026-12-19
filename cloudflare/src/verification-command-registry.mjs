export const REMOTE_VERIFICATION_COMMANDS = Object.freeze({
  "ngen.verify-node-tests": Object.freeze({
    executable: "node",
    args: Object.freeze(["--test"]),
    timeoutMs: 90_000,
    maxOutputBytes: 64 * 1024,
  }),
});
