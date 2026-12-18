import { canonicalJson, sha256 } from "./store.mjs";

const DIGEST = /^[a-f0-9]{64}$/;
const HOST_FIELDS = ["runnerImageDigest", "lockfileSha256", "environmentDigest"];

export function createExecutionProvenance({ hostReported = {} } = {}) {
  if (!hostReported || typeof hostReported !== "object" || Array.isArray(hostReported)) {
    throw new TypeError("Host-reported execution metadata must be an object");
  }
  const unknown = Object.keys(hostReported).filter((key) => !HOST_FIELDS.includes(key));
  if (unknown.length) throw new TypeError(`Unsupported host-reported provenance fields: ${unknown.join(", ")}`);

  const reported = {};
  for (const field of HOST_FIELDS) {
    const value = hostReported[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !DIGEST.test(value)) {
      throw new TypeError(`${field} must be a lowercase SHA-256 digest`);
    }
    reported[field] = value;
  }

  const manifest = Object.freeze({
    schemaVersion: 1,
    evidenceClass: "runtime-observed-plus-host-reported",
    runtimeObserved: Object.freeze({
      nodeVersion: process.version,
      nodeAbi: process.versions.modules,
      platform: process.platform,
      architecture: process.arch,
      executable: process.execPath,
    }),
    hostReported: Object.freeze(reported),
    limitations: Object.freeze([
      "Host-reported digests are assertions supplied by the trusted host; this module does not independently attest them.",
      "Runtime fields describe this Node process and do not prove container, VM, kernel, network, or secret isolation.",
      "No dependency tree or lockfile is hashed unless the trusted host supplies its digest.",
    ]),
  });
  const digest = sha256(canonicalJson(manifest));
  return Object.freeze({ manifest, digest });
}
