import test from "node:test";
import assert from "node:assert/strict";
import { smokePreview } from "../scripts/smoke-preview.mjs";

test("staging smoke check validates health and runtime status without requiring production secrets", async () => {
  const calls = [];
  const result = await smokePreview({
    baseUrl: "https://ngen-preview.example.workers.dev",
    attempts: 1,
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === "/health") return new Response(JSON.stringify({
        ok: true, service: "ngen", state: "edge-online", version: "preview-version", executionEnabled: false,
      }), { status: 200 });
      return new Response(JSON.stringify({
        service: "NGEN", architecture: "approval-gated-work-runtime", version: "preview-version",
        model: { operatorAuthConfigured: false },
        planes: { workKernel: "container-runtime-awaiting-secrets" },
      }), { status: 200 });
    },
  });
  assert.deepEqual(calls, ["/health", "/api/status"]);
  assert.deepEqual(result, {
    ok: true, version: "preview-version", state: "edge-online",
    executionEnabled: false, workKernel: "container-runtime-awaiting-secrets",
    operatorAuthConfigured: false,
  });
});

test("staging smoke check retries startup but rejects non-HTTPS targets", async () => {
  let calls = 0;
  const result = await smokePreview({
    baseUrl: "https://ngen-preview.example.workers.dev",
    attempts: 2,
    delayMs: 0,
    fetchImpl: async (url) => {
      calls += 1;
      if (new URL(url).pathname === "/health" && calls === 1) return new Response("warming", { status: 503 });
      if (new URL(url).pathname === "/health") return new Response(JSON.stringify({ ok: true, service: "ngen", state: "edge-online", version: "v1" }), { status: 200 });
      return new Response(JSON.stringify({ service: "NGEN", architecture: "approval-gated-work-runtime", version: "v1", model: {}, planes: { workKernel: "awaiting-secrets" } }), { status: 200 });
    },
  });
  assert.equal(result.ok, true);
  await assert.rejects(smokePreview({ baseUrl: "http://ngen-preview.example.workers.dev", attempts: 1 }), /preview_smoke_url_invalid/);
  await assert.rejects(smokePreview({ attempts: 0 }), /preview_smoke_configuration_invalid/);
});
