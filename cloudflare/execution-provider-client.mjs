export { REMOTE_EXECUTION_COMMANDS } from "./src/remote-command-registry.mjs";
export { REMOTE_VERIFICATION_COMMANDS } from "./src/verification-command-registry.mjs";

import { REQUIRED_SANDBOX_CAPABILITIES } from "../kernel/sandbox-provider.mjs";

const isDigest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
async function readJsonBounded(response, maxBytes = 128 * 1024) {
  let bytes;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("NGEN execution host response exceeded its limit");
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  } else {
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error("NGEN execution host response exceeded its limit");
  }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("NGEN execution host returned malformed JSON"); }
}

/**
 * Create the Node-side provider adapter after reading the deployed, digest-pinned
 * image identity from the Worker. Requests are never automatically retried.
 */
export async function createCloudflareExecutionProvider({
  endpoint,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = 150_000,
  role = "execution",
} = {}) {
  const base = new URL(endpoint);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash ||
      base.pathname !== "/" || typeof token !== "string" || token.length < 32 ||
      typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 10_000) {
    throw new TypeError("Cloudflare execution provider requires an HTTPS origin, high-entropy token and bounded fetch settings");
  }
  if (role !== "execution" && role !== "verification") throw new TypeError("Provider role must be execution or verification");
  const route = role === "verification" ? "/internal/v1/verifications" : "/internal/v1/executions";
  const expectedProviderId = role === "verification" ? "cloudflare.verification-container" : "cloudflare.do-container";
  const headers = { authorization: `Bearer ${token}` };
  const runtimeResponse = await fetchImpl(new URL(route + "/runtime", base), {
    method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  if (!runtimeResponse.ok) throw new Error(`Cloudflare execution runtime discovery failed (HTTP ${runtimeResponse.status})`);
  const runtime = await readJsonBounded(runtimeResponse, 16 * 1024);
  if (runtime.providerId !== expectedProviderId || runtime.version !== "1.0.0" ||
      !isDigest(runtime.imageDigest) ||
      typeof runtime.imageRef !== "string" || !runtime.imageRef.endsWith(`@sha256:${runtime.imageDigest}`)) {
    throw new Error("Cloudflare execution host did not report a digest-pinned supported runtime");
  }
  const identity = Object.freeze({
    id: runtime.providerId,
    version: runtime.version,
    runtimeDigest: runtime.imageDigest,
  });
  const capabilities = Object.freeze(Object.fromEntries(REQUIRED_SANDBOX_CAPABILITIES.map((name) => [name, true])));

  return Object.freeze({
    identity,
    capabilities,
    async execute(input) {
      if (!Number.isSafeInteger(input?.deadlineAt) || input.deadlineAt <= Date.now()) {
        throw new Error("Cloudflare execution request has no live Work deadline");
      }
      const remainingMs = input.deadlineAt - Date.now();
      const response = await fetchImpl(new URL(route, base), {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(input),
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(timeoutMs, remainingMs + 5_000)),
      });
      const result = await readJsonBounded(response);
      if (!response.ok) {
        throw new Error(`Cloudflare execution returned HTTP ${response.status}: ${result?.error ?? "unknown_error"}`);
      }
      if (result.workId !== input.workId || result.attemptId !== input.attemptId ||
          result.receipt?.imageDigest !== identity.runtimeDigest ||
          result.receipt?.imageRef !== runtime.imageRef) {
        throw new Error("Cloudflare execution response does not match the discovered runtime and requested attempt");
      }
      return result;
    },
  });
}
