import assert from "node:assert/strict";
import test from "node:test";
import { createCloudflareExecutionProvider } from "../cloudflare/execution-provider-client.mjs";
const digest = "d".repeat(64);
function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, async arrayBuffer() {
    return new TextEncoder().encode(JSON.stringify(body)).buffer;
  } };
}
test("Cloudflare provider discovers and pins the deployed image before exposing its identity", async () => {
  const calls = [];
  const provider = await createCloudflareExecutionProvider({
    endpoint: "https://ngen.example",
    token: "x".repeat(48),
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return response({ providerId: "cloudflare.do-container", version: "1.0.0",
        imageRef: "registry.cloudflare.com/account/ngen@sha256:" + digest, imageDigest: digest });
    },
  });
  assert.equal(provider.identity.id, "cloudflare.do-container");
  assert.equal(provider.identity.runtimeDigest, digest);
  assert.equal(provider.capabilities.networkIsolation, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.headers.authorization, "Bearer " + "x".repeat(48));
});
test("Cloudflare provider refuses a mutable or mismatched runtime image", async () => {
  await assert.rejects(() => createCloudflareExecutionProvider({
    endpoint: "https://ngen.example", token: "x".repeat(48),
    fetchImpl: async () => response({ providerId: "cloudflare.do-container", version: "1.0.0",
      imageRef: "node:latest", imageDigest: digest }),
  }), /digest-pinned/i);
});
test("Cloudflare provider does not retry an ambiguous execution request", async () => {
  let calls = 0;
  const provider = await createCloudflareExecutionProvider({
    endpoint: "https://ngen.example", token: "x".repeat(48),
    fetchImpl: async (url, init) => {
      calls += 1;
      if (init.method === "GET") return response({ providerId: "cloudflare.do-container", version: "1.0.0",
        imageRef: "registry.cloudflare.com/account/ngen@sha256:" + digest, imageDigest: digest });
      throw new Error("connection lost after dispatch");
    },
  });
  await assert.rejects(() => provider.execute({ workId: "w", attemptId: "a", deadlineAt: Date.now() + 60_000 }), /connection lost/i);
  assert.equal(calls, 2);
});


test("Cloudflare provider can discover the isolated verification namespace", async () => {
  const calls = [];
  const provider = await createCloudflareExecutionProvider({
    endpoint: "https://ngen.example",
    token: "x".repeat(48),
    role: "verification",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return response({ providerId: "cloudflare.verification-container", version: "1.0.0",
        imageRef: "registry.cloudflare.com/account/ngen-verifier@sha256:" + digest, imageDigest: digest });
    },
  });
  assert.equal(provider.identity.id, "cloudflare.verification-container");
  assert.equal(calls[0].url, "https://ngen.example/internal/v1/verifications/runtime");
});


test("Cloudflare provider sends a fenced cancellation to the role-specific endpoint", async () => {
  const calls = [];
  const attemptId = "123e4567-e89b-42d3-a456-426614174000";
  const provider = await createCloudflareExecutionProvider({
    endpoint: "https://ngen.example",
    token: "x".repeat(48),
    role: "verification",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (init.method === "GET") return response({
        providerId: "cloudflare.verification-container", version: "1.0.0",
        imageRef: "registry.cloudflare.com/account/ngen-verifier@sha256:" + digest, imageDigest: digest,
      });
      return response({
        status: "cancelled",
        workId: "work-1",
        attemptId,
        executionAttempt: 4,
        containerDestroyed: true,
      });
    },
  });
  const result = await provider.cancel({
    workId: "work-1", attemptId, executionAttempt: 4, reason: "verified finding",
  });
  assert.equal(result.status, "cancelled");
  assert.equal(calls[1].url, "https://ngen.example/internal/v1/verifications/cancel");
  assert.equal(calls[1].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    protocolVersion: "ngen.execution.cancel.v1",
    workId: "work-1",
    attemptId,
    executionAttempt: 4,
    reason: "verified finding",
  });
});

test("Cloudflare cancellation is not retried after an ambiguous response", async () => {
  let calls = 0;
  const attemptId = "123e4567-e89b-42d3-a456-426614174000";
  const provider = await createCloudflareExecutionProvider({
    endpoint: "https://ngen.example",
    token: "x".repeat(48),
    fetchImpl: async (url, init) => {
      calls += 1;
      if (init.method === "GET") return response({
        providerId: "cloudflare.do-container", version: "1.0.0",
        imageRef: "registry.cloudflare.com/account/ngen@sha256:" + digest, imageDigest: digest,
      });
      throw new Error("cancel response lost");
    },
  });
  await assert.rejects(() => provider.cancel({
    workId: "work-1", attemptId, executionAttempt: 1, reason: "proof stop",
  }), /cancel response lost/i);
  assert.equal(calls, 2);
});
