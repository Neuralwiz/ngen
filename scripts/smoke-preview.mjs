import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_PREVIEW_URL = "https://ngen-preview.planka.workers.dev";
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

export async function smokePreview({
  baseUrl = process.env.NGEN_PREVIEW_URL || DEFAULT_PREVIEW_URL,
  fetchImpl = globalThis.fetch,
  attempts = 12,
  delayMs = 1500,
} = {}) {
  if (typeof fetchImpl !== "function" || !Number.isInteger(attempts) || attempts < 1 || attempts > 30) {
    throw new TypeError("preview_smoke_configuration_invalid");
  }
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" || base.username || base.password) {
    throw new TypeError("preview_smoke_url_invalid");
  }
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const healthResponse = await fetchImpl(new URL("/health", base), { headers: { accept: "application/json" }, redirect: "error" });
      if (!healthResponse.ok) throw new Error("preview_health_http_" + healthResponse.status);
      const health = await healthResponse.json();
      if (health.ok !== true || health.service !== "ngen" || health.state !== "edge-online" || typeof health.version !== "string") {
        throw new Error("preview_health_contract_invalid");
      }
      const statusResponse = await fetchImpl(new URL("/api/status", base), { headers: { accept: "application/json" }, redirect: "error" });
      if (!statusResponse.ok) throw new Error("preview_status_http_" + statusResponse.status);
      const status = await statusResponse.json();
      if (status.service !== "NGEN" || status.architecture !== "approval-gated-work-runtime" || typeof status.version !== "string" ||
          !status.model || !status.planes || typeof status.planes.workKernel !== "string") {
        throw new Error("preview_status_contract_invalid");
      }
      return Object.freeze({
        ok: true,
        version: health.version,
        state: health.state,
        executionEnabled: health.executionEnabled === true,
        workKernel: status.planes.workKernel,
        operatorAuthConfigured: status.model.operatorAuthConfigured === true,
      });
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await sleep(delayMs);
    }
  }
  throw new Error("preview_smoke_failed:" + String(lastError?.message ?? "unknown"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  smokePreview().then((result) => {
    process.stdout.write(JSON.stringify(result) + "\n");
  }).catch((error) => {
    process.stderr.write(String(error?.message ?? error) + "\n");
    process.exitCode = 1;
  });
}
