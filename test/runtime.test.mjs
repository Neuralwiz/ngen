import assert from "node:assert/strict";
import test from "node:test";
import { createNgenRuntime } from "../kernel/runtime.mjs";
import { createEventStore } from "../kernel/store.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

async function withStore(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-runtime-"));
  const store = createEventStore(root);
  try { await fn(store); } finally { await rm(root, { recursive: true, force: true }); }
}
function gateStub() {
  return {
    hasCommand: () => true,
    getCommandMode: () => "test",
    getProviderIdentities: () => ({
      execution: "cloudflare.do-container",
      verification: "cloudflare.verification-container",
    }),
    async beginWork() { return { allowedPaths: ["src"] }; },
    async read() { return { bytes: Buffer.from(""), byteLength: 0, sha256: "a".repeat(64) }; },
    async runAllowlisted() { return { exitCode: 0 }; },
    ensureCapacity() {},
    endWork() {},
  };
}

test("runtime composes the shared Work loop without exposing or requiring an xAI key", async () => {
  await withStore(async (store) => {
    const runtime = createNgenRuntime({ store, gate: gateStub(), env: {} });
    assert.equal(runtime.capabilities.research, false);
    assert.equal(runtime.capabilities.researchProviderId, null);
    assert.equal(runtime.capabilities.typedTerminal, true);
    assert.equal(runtime.capabilities.realityMaps, true);
    assert.equal(typeof runtime.loop.run, "function");
    await assert.rejects(() => runtime.loop.research({
      id: "work-runtime", goal: "Use the configured research runtime",
      allowedPaths: ["src"], observePaths: ["src/app.mjs"],
      verificationCommandIds: ["ngen.verify.fixture"],
    }, {}), /not configured/i);
  });
});

test("runtime composes xAI Responses provider only from the server-side secret binding", async () => {
  await withStore(async (store) => {
    const runtime = createNgenRuntime({
      store,
      gate: gateStub(),
      env: { XAI_API_KEY: "xai-server-side-test-key-123456789" },
      authorizeResearch: async () => ({ status: "authorized", maxParallelTasks: 1, allowedDomains: ["docs.example.com"] }),
      fetchImpl: async () => { throw new Error("fetch must not occur during composition"); },
    });
    assert.equal(runtime.capabilities.research, true);
    assert.equal(runtime.capabilities.researchProviderId, "xai.responses.web_search");
    assert.equal(runtime.capabilities.researchModel, "grok-4.7");
    assert.equal(JSON.stringify(runtime.capabilities).includes("xai-server-side-test-key"), false);
  });
});

test("runtime refuses xAI activation without a trusted authorization policy", async () => {
  await withStore(async (store) => {
    assert.throws(() => createNgenRuntime({
      store, gate: gateStub(), env: { XAI_API_KEY: "xai-server-side-test-key-123456789" },
    }), /trusted Research authorization policy/i);
  });
});
