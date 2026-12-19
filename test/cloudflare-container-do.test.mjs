import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { NgenExecutionContainer, NgenVerificationContainer } from "../cloudflare/src/execution-container-do.mjs";
import { createInternalCapability } from "../cloudflare/work-journal-protocol.mjs";

const TOKEN = "test-only-high-entropy-token-0123456789abcdef";
const executionImage = "registry.cloudflare.com/account/ngen-execution@sha256:" + "a".repeat(64);
const verificationImage = "registry.cloudflare.com/account/ngen-verification@sha256:" + "b".repeat(64);
const env = { NGEN_OPERATOR_TOKEN: TOKEN };
function context(images) {
  return { container: { images }, storage: { async get() {}, async put() {} } };
}
async function runtime(doInstance) {
  const audience = doInstance.constructor.capabilityAudience;
  const workId = audience === "verification-provider" ? "ngen-verifier-runtime-metadata" : "ngen-runtime-metadata";
  const capability = await createInternalCapability(TOKEN, {
    audience, workId, scope: "provider:runtime",
  });
  const response = await doInstance.fetch(new Request("https://ngen.internal/runtime", {
    method: "GET",
    headers: { authorization: `Bearer ${capability}`, "x-ngen-work-id": workId },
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
  assert.deepEqual(Object.keys(NgenExecutionContainer.commandRegistry), [
    "ngen.github.node-tests", "ngen.node-tests", "ngen.syntax-check", "ngen.bootstrap-demo", "ngen.bola-readonly-probe",
  ]);
  assert.deepEqual(Object.keys(NgenVerificationContainer.commandRegistry), ["ngen.github.node-tests", "ngen.verify-node-tests"]);
  assert.notEqual(NgenExecutionContainer.commandRegistry, NgenVerificationContainer.commandRegistry);
});

test("verification Durable Object refuses an unauthenticated runtime discovery", async () => {
  const verification = new NgenVerificationContainer(context({ verification: verificationImage }), env);
  const response = await verification.fetch(new Request("https://ngen.internal/runtime", { method: "GET" }));
  assert.equal(response.status, 401);
});


const workId = "work-cancel-1";
const attemptId = "123e4567-e89b-42d3-a456-426614174000";
function statefulContext({ state = null, container = {} } = {}) {
  const values = new Map(state ? [["execution-attempt", state]] : []);
  return {
    container,
    values,
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, value); },
    },
    async blockConcurrencyWhile(callback) { return callback(); },
  };
}
async function requestDigest(definition, timeoutMs, maxOutputBytes) {
  const payload = JSON.stringify({
    executable: definition.executable,
    args: [...definition.args],
    timeoutMs,
    maxOutputBytes,
  });
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function executionPayload() {
  const definition = NgenExecutionContainer.commandRegistry["ngen.node-tests"];
  const timeoutMs = 1_000;
  return {
    protocolVersion: "ngen.execution.v1",
    workId,
    attemptId,
    executionAttempt: 1,
    deadlineAt: Date.now() + 60_000,
    commandId: "ngen.node-tests",
    commandDefinitionDigest: await requestDigest(definition, timeoutMs, definition.maxOutputBytes),
    snapshotRef: `ngen1_${"a".repeat(32)}`,
    snapshotSha256: "b".repeat(64),
    env: { CI: "1" },
    timeoutMs,
    maxOutputBytes: definition.maxOutputBytes,
    networkPolicy: "deny",
    credentialsPolicy: "deny",
  };
}
async function cancelRequest(reason = "independent verifier confirmed a boundary violation", identity = {}) {
  const payload = {
    protocolVersion: "ngen.execution.cancel.v1",
    workId: identity.workId ?? workId,
    attemptId: identity.attemptId ?? attemptId,
    executionAttempt: identity.executionAttempt ?? 1,
    reason,
  };
  const capability = await createInternalCapability(TOKEN, {
    audience: "execution-provider", workId: payload.workId, attemptId: payload.attemptId, scope: "provider:cancel",
  });
  return new Request("https://ngen.internal/cancel", {
    method: "POST",
    headers: {
      authorization: `Bearer ${capability}`,
      "x-ngen-work-id": payload.workId,
      "x-ngen-attempt-id": payload.attemptId,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}
function destroyableContainer({ failDestroy = false, remainRunning = false } = {}) {
  return {
    running: true,
    destroyCalls: 0,
    async destroy() {
      this.destroyCalls += 1;
      if (failDestroy) throw new Error("destroy_failed");
      if (!remainRunning) this.running = false;
    },
    async inspect() { return this.running ? { status: "running" } : null; },
  };
}

test("cancel-before-start writes a tombstone that fences a later run request", async () => {
  const container = destroyableContainer();
  const ctx = statefulContext({ container: { ...container, images: { execution: executionImage }, startCalls: 0 } });
  const instance = new NgenExecutionContainer(ctx, env);
  const cancelled = await instance.fetch(await cancelRequest());
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).status, "cancelled_before_start");
  assert.equal(ctx.values.get("execution-attempt").state, "cancelled");
  assert.equal(ctx.values.get("execution-attempt").cancelledBeforeStart, true);
  assert.equal(ctx.container.destroyCalls, 1);

  const runPayload = await executionPayload();
  const runCapability = await createInternalCapability(TOKEN, {
    audience: "execution-provider", workId, attemptId, scope: "provider:run",
  });
  const run = await instance.fetch(new Request("https://ngen.internal/run", {
    method: "POST",
    headers: {
      authorization: `Bearer ${runCapability}`,
      "x-ngen-work-id": workId,
      "x-ngen-attempt-id": attemptId,
      "content-type": "application/json",
    },
    body: JSON.stringify(runPayload),
  }));
  assert.equal(run.status, 409);
  assert.equal((await run.json()).error, "execution_cancelled");
});

test("cancel destroys a running container and is idempotent", async () => {
  const container = destroyableContainer();
  const ctx = statefulContext({
    state: { state: "running", workId, attemptId, executionAttempt: 1, payloadHash: "x", startedAt: Date.now() },
    container,
  });
  const instance = new NgenExecutionContainer(ctx, env);
  const first = await instance.fetch(await cancelRequest());
  assert.equal(first.status, 200);
  assert.equal((await first.json()).status, "cancelled");
  assert.equal(container.destroyCalls, 1);
  assert.equal(ctx.values.get("execution-attempt").state, "cancelled");
  assert.equal(ctx.values.get("execution-attempt").containerDestroyed, true);

  const second = await instance.fetch(await cancelRequest());
  assert.equal(second.status, 200);
  assert.equal((await second.json()).status, "already_cancelled");
  assert.equal(container.destroyCalls, 1);
});

test("cancel identity mismatch cannot destroy another attempt", async () => {
  const container = destroyableContainer();
  const ctx = statefulContext({
    state: { state: "running", workId: "other-work", attemptId, executionAttempt: 1 },
    container,
  });
  const instance = new NgenExecutionContainer(ctx, env);
  const response = await instance.fetch(await cancelRequest());
  assert.equal(response.status, 409);
  assert.equal(container.destroyCalls, 0);
});

test("cancellation preserves an unknown execution outcome even after container teardown", async () => {
  const container = destroyableContainer();
  const ctx = statefulContext({
    state: { state: "inconclusive", workId, attemptId, executionAttempt: 1, reason: "prior outcome unknown" },
    container,
  });
  const instance = new NgenExecutionContainer(ctx, env);
  const response = await instance.fetch(await cancelRequest());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "stopped_outcome_unknown");
  assert.equal(ctx.values.get("execution-attempt").state, "inconclusive");
  assert.equal(ctx.values.get("execution-attempt").containerDestroyed, true);
});

test("failed container teardown is inconclusive and never reported as cancelled", async () => {
  const container = destroyableContainer({ failDestroy: true, remainRunning: true });
  const ctx = statefulContext({
    state: { state: "running", workId, attemptId, executionAttempt: 1 },
    container,
  });
  const instance = new NgenExecutionContainer(ctx, env);
  const response = await instance.fetch(await cancelRequest());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "cancellation_unconfirmed");
  assert.equal(ctx.values.get("execution-attempt").state, "inconclusive");
  assert.equal(ctx.values.get("execution-attempt").containerDestroyed, false);
});

test("completed attempts cannot be retroactively cancelled", async () => {
  const container = destroyableContainer();
  const ctx = statefulContext({
    state: { state: "completed", workId, attemptId, executionAttempt: 1 },
    container,
  });
  const instance = new NgenExecutionContainer(ctx, env);
  const response = await instance.fetch(await cancelRequest());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "attempt_already_completed");
  assert.equal(container.destroyCalls, 0);
});
