import { createBootstrapLoop } from "./loop.mjs";
import { createXaiResponsesResearchProvider } from "./xai-responses-research-provider.mjs";

export function createNgenRuntime({
  store,
  gate,
  env = {},
  authorizeResearch = null,
  xaiModel = "grok-4.7",
  xaiTimeoutMs = 45_000,
  fetchImpl = globalThis.fetch,
  ...loopOptions
} = {}) {
  if (!store || !gate) throw new TypeError("NGEN runtime requires the shared Event/Artifact Store and Execution Gate");
  if (authorizeResearch !== null && typeof authorizeResearch !== "function") {
    throw new TypeError("authorizeResearch must be a trusted policy function");
  }
  const apiKey = env.XAI_API_KEY;
  const researchProvider = typeof apiKey === "string" && apiKey.length
    ? createXaiResponsesResearchProvider({
      apiKey,
      model: xaiModel,
      timeoutMs: xaiTimeoutMs,
      fetchImpl,
    })
    : null;
  if (researchProvider && typeof authorizeResearch !== "function") {
    throw new Error("xAI is configured but no trusted Research authorization policy was supplied");
  }
  const loop = createBootstrapLoop({
    ...loopOptions,
    store,
    gate,
    researchProvider,
    authorizeResearch,
  });
  const capabilities = Object.freeze({
    research: Boolean(researchProvider),
    researchProviderId: researchProvider?.id ?? null,
    researchModel: researchProvider?.model ?? null,
    typedTerminal: typeof gate.runAllowlisted === "function" && typeof gate.getCommandMode === "function",
    realityMaps: true,
  });
  return Object.freeze({ loop, capabilities });
}
