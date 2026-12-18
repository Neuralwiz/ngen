const REQUIRED_CAPABILITIES = Object.freeze([
  "filesystemIsolation",
  "noHostCredentials",
  "networkIsolation",
  "resourceLimits",
  "processTreeTermination",
  "boundedOutput",
  "pinnedRuntime",
]);

const isDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function assertSandboxProvider(provider) {
  if (!provider || typeof provider !== "object" || typeof provider.execute !== "function") {
    throw new TypeError("Sandbox provider must implement execute(request)");
  }
  const identity = provider.identity;
  if (!identity || typeof identity !== "object" ||
      typeof identity.id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(identity.id) ||
      typeof identity.version !== "string" || !identity.version.trim() ||
      !isDigest(identity.runtimeDigest)) {
    throw new TypeError("Sandbox provider identity requires a stable id, version and pinned runtime SHA-256 digest");
  }
  const capabilities = provider.capabilities;
  if (!capabilities || typeof capabilities !== "object" ||
      REQUIRED_CAPABILITIES.some((name) => capabilities[name] !== true)) {
    throw new Error(`Sandbox provider is missing required enforced capabilities: ${REQUIRED_CAPABILITIES.filter((name) => capabilities?.[name] !== true).join(", ")}`);
  }
  return Object.freeze({ id: identity.id, version: identity.version, runtimeDigest: identity.runtimeDigest });
}

export function sandboxProviderSummary(provider) {
  const identity = assertSandboxProvider(provider);
  return Object.freeze({
    ...identity,
    requiredCapabilities: [...REQUIRED_CAPABILITIES],
    trustNote: "Provider declarations are configuration assertions, not independent runtime attestation.",
  });
}

export const REQUIRED_SANDBOX_CAPABILITIES = REQUIRED_CAPABILITIES;
