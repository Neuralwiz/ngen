import assert from "node:assert/strict";
import test from "node:test";
import { NgenExecutionContainer, NgenVerificationContainer } from "../cloudflare/src/execution-container-do.mjs";

const TOKEN = "test-only-high-entropy-token-0123456789abcdef";
const executionImage = "registry.cloudflare.com/account/ngen-execution@sha256:" + "a".repeat(64);
const verificationImage = "registry.cloudflare.com/account/ngen-verification@sha256:" + "b".repeat(64);
const env = { NGEN_SNAPSHOT_INGEST_TOKEN: TOKEN };
function context(images) {
  return { container: { images }, storage: { async get() {}, async put() {} } };
}
async function runtime(doInstance) {
  const response = await doInstance.fetch(new Request("https://ngen.internal/runtime", {
    method: "GET",
    headers: { authorization: `Bearer ${TOKEN}` },
  }));
  return { status: response.status, body: await response.json() };
}

test("execution and verification use distinct Durable Object classes and digest-pinned images", async () => {
  const execution = new NgenExecutionContainer(context({ execution: executionImage }), env);
  const verification = new NgenVerificationContainer(context({ verification: verificationImage }), env);
  const executionRuntime = await runtime(execution);
  const verificationRuntime = await runtime(verification);

  assert.equal(executionRuntime.status, 200);
  assert.equal(verificationRuntime.status, 200);
  assert.equal(executionRuntime.body.providerId, "cloudflare.do-container");
  assert.equal(verificationRuntime.body.providerId, "cloudflare.verification-container");
  assert.equal(executionRuntime.body.imageRef, executionImage);
  assert.equal(verificationRuntime.body.imageRef, verificationImage);
  assert.deepEqual(Object.keys(NgenExecutionContainer.commandRegistry), ["ngen.node-tests"]);
  assert.deepEqual(Object.keys(NgenVerificationContainer.commandRegistry), ["ngen.verify-node-tests"]);
  assert.notEqual(NgenExecutionContainer.commandRegistry, NgenVerificationContainer.commandRegistry);
});

test("verification Durable Object refuses an unauthenticated runtime discovery", async () => {
  const verification = new NgenVerificationContainer(context({ verification: verificationImage }), env);
  const response = await verification.fetch(new Request("https://ngen.internal/runtime", { method: "GET" }));
  assert.equal(response.status, 401);
});
