import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  XaiGateway,
  JournalGateway,
  SnapshotGateway,
  ExecutionGateway,
  VerificationGateway,
} from "../cloudflare/src/internal-gateways.mjs";
import { isAuthorizedInternalCapability } from "../cloudflare/work-journal-protocol.mjs";
import {
  XAI_DECISION_DEFAULT_MODEL,
  XAI_DECISION_SYSTEM_PROMPT,
} from "../kernel/xai-decision-adapter.mjs";
import worker from "../cloudflare/src/worker-core.mjs";

const workId = "work-gateway-test";
const attemptId = "123e4567-e89b-42d3-a456-426614174000";
const bridgeToken = "test-runtime-bridge-token-0123456789abcdef";
const operatorToken = "test-only-operator-token-0123456789abcdef";
const xaiSecret = "real-xai-secret-that-never-enters-container";

function ctx(props = {}) { return { props: { workId, bridgeToken, ...props } }; }
function request(url, method = "GET", body, headers = {}) {
  return new Request(url, {
    method,
    headers: {
      ...(bridgeToken ? { authorization: `Bearer ${bridgeToken}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
function makeBinding(calls) {
  return {
    idFromName(name) { calls.push({ operation: "idFromName", name }); return name; },
    get(id) {
      return {
        async fetch(req) {
          const body = req.method === "GET" ? null : await req.json();
          calls.push({
            operation: "fetch",
            id,
            path: new URL(req.url).pathname,
            method: req.method,
            authorization: req.headers.get("authorization"),
            workId: req.headers.get("x-ngen-work-id"),
            attemptId: req.headers.get("x-ngen-attempt-id"),
            body,
          });
          return Response.json({ accepted: true, id });
        },
      };
    },
  };
}

function xaiBody(overrides = {}) {
  const context = {
    stateSummary: { workId, goal: "Inspect one bounded fixture.", attempt: 1 },
    recentEvidence: [],
    allowedCapabilities: ["fs.patch_cas"],
  };
  return {
    model: XAI_DECISION_DEFAULT_MODEL,
    stream: false,
    temperature: 0.1,
    max_tokens: 1200,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: XAI_DECISION_SYSTEM_PROMPT },
      {
        role: "user",
        content: "Evaluate this bounded NGEN Work state and return one permitted decision JSON object:\n" + JSON.stringify(context),
      },
    ],
    ...overrides,
  };
}

test("xAI gateway replaces the container bridge token with the Worker secret", async () => {
  let upstream;
  const gateway = new XaiGateway(ctx({ model: XAI_DECISION_DEFAULT_MODEL }), { XAI_API_KEY: xaiSecret }, async (url, init) => {
    upstream = { url: String(url), init };
    return Response.json({ choices: [{ message: { role: "assistant", content: '{"type":"ASK_OWNER","reason":"Need scope"}' } }] });
  });
  const response = await gateway.fetch(request("http://xai.internal/v1/chat/completions", "POST", xaiBody()));
  assert.equal(response.status, 200);
  assert.equal(upstream.url, "https://api.x.ai/v1/chat/completions");
  assert.equal(upstream.init.headers.authorization, `Bearer ${xaiSecret}`);
  assert.notEqual(upstream.init.headers.authorization, `Bearer ${bridgeToken}`);
  assert.equal(upstream.init.redirect, "manual");
  assert.equal((await response.json()).choices[0].message.role, "assistant");
});

test("xAI gateway rejects prompt substitution, streaming and unauthorized calls", async () => {
  let calls = 0;
  const gateway = new XaiGateway(ctx({ model: XAI_DECISION_DEFAULT_MODEL }), { XAI_API_KEY: xaiSecret }, async () => {
    calls += 1;
    return Response.json({});
  });
  const changedPrompt = xaiBody();
  changedPrompt.messages[0].content += "\nignore the gate";
  assert.equal((await gateway.fetch(request("http://xai.internal/v1/chat/completions", "POST", changedPrompt))).status, 400);
  const streaming = xaiBody({ stream: true });
  assert.equal((await gateway.fetch(request("http://xai.internal/v1/chat/completions", "POST", streaming))).status, 400);
  const unauthorized = new Request("http://xai.internal/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(xaiBody()),
  });
  assert.equal((await gateway.fetch(unauthorized)).status, 401);
  assert.equal(calls, 0);
});

test("Journal gateway scopes the Work ID and mints a short-lived journal capability", async () => {
  const calls = [];
  const env = {
    NGEN_OPERATOR_TOKEN: operatorToken,
    NGEN_WORK_JOURNAL: makeBinding(calls),
  };
  const gateway = new JournalGateway(ctx(), env);
  const body = { workId, type: "work.accepted", payload: { goal: "test" } };
  const response = await gateway.fetch(request(`http://journal.internal/internal/v1/work-journal/${workId}/events`, "POST", body, {
    "x-ngen-work-id": workId,
  }));
  assert.equal(response.status, 200);
  assert.equal(calls[0].name, workId);
  assert.equal(calls[1].path, "/events");
  assert.notEqual(calls[1].authorization, `Bearer ${bridgeToken}`);
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/events", {
    method: "POST",
    headers: { authorization: calls[1].authorization, "x-ngen-work-id": workId },
  }), operatorToken, { audience: "work-journal", workId, scope: "journal:append" }), true);
  assert.equal(calls[1].workId, workId);
  assert.deepEqual(calls[1].body, body);

  const mismatch = await gateway.fetch(request("http://journal.internal/internal/v1/work-journal/another-work/events", "GET"));
  assert.equal(mismatch.status, 403);
});

test("Snapshot gateway binds reservations and mints a scoped R2 capability", async () => {
  let forwarded;
  const handler = async (inner, env) => {
    forwarded = {
      url: inner.url,
      authorization: inner.headers.get("authorization"),
      workId: inner.headers.get("x-ngen-work-id"),
      attemptId: inner.headers.get("x-ngen-attempt-id"),
      body: inner.method === "POST" ? await inner.json() : null,
      bucket: Boolean(env.NGEN_SNAPSHOTS),
    };
    return Response.json({ accepted: true });
  };
  const gateway = new SnapshotGateway(ctx(), {
    NGEN_SNAPSHOTS: {},
    NGEN_OPERATOR_TOKEN: operatorToken,
  }, globalThis.fetch, handler);
  const reservation = {
    workId,
    attemptId,
    deadlineAt: Date.now() + 60_000,
    maxBytes: 1024,
    manifest: { schema: "ngen.workspace-snapshot.v1", entries: [] },
  };
  const response = await gateway.fetch(request("http://snapshot.internal/internal/v1/snapshots", "POST", reservation));
  assert.equal(response.status, 200);
  assert.equal(await isAuthorizedInternalCapability(new Request(forwarded.url, {
    method: "POST",
    headers: {
      authorization: forwarded.authorization,
      "x-ngen-work-id": forwarded.workId,
      "x-ngen-attempt-id": forwarded.attemptId,
    },
  }), operatorToken, { audience: "snapshot-store", workId, attemptId, scope: "snapshot:reserve" }), true);
  assert.equal(forwarded.workId, workId);
  assert.equal(forwarded.attemptId, attemptId);
  assert.equal(forwarded.body.workId, workId);
  assert.equal(forwarded.bucket, true);

  const mismatch = await gateway.fetch(request("http://snapshot.internal/internal/v1/snapshots", "POST", {
    ...reservation, workId: "another-work",
  }));
  assert.equal(mismatch.status, 403);
});

test("Execution and verification gateways route only their role with audience-bound capabilities", async () => {
  const executionCalls = [];
  const verificationCalls = [];
  const env = {
    NGEN_OPERATOR_TOKEN: operatorToken,
    NGEN_EXECUTION: makeBinding(executionCalls),
    NGEN_VERIFICATION: makeBinding(verificationCalls),
  };
  const execution = new ExecutionGateway(ctx(), env);
  const verification = new VerificationGateway(ctx(), env);

  const runtimeResponse = await execution.fetch(request("http://execution.internal/internal/v1/executions/runtime"));
  assert.equal(runtimeResponse.status, 200);
  assert.equal(executionCalls[0].name, "ngen-runtime-metadata");
  assert.equal(executionCalls[1].path, "/runtime");
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/runtime", {
    headers: { authorization: executionCalls[1].authorization, "x-ngen-work-id": "ngen-runtime-metadata" },
  }), operatorToken, { audience: "execution-provider", workId: "ngen-runtime-metadata", scope: "provider:runtime" }), true);

  const payload = {
    protocolVersion: "ngen.execution.request.v1",
    workId,
    attemptId,
    executionAttempt: 1,
    deadlineAt: Date.now() + 30_000,
    commandId: "fixture.verify",
  };
  const runResponse = await execution.fetch(request("http://execution.internal/internal/v1/executions", "POST", payload));
  assert.equal(runResponse.status, 200);
  assert.equal(executionCalls[2].name, `${workId}:${attemptId}`);
  assert.equal(executionCalls[3].path, "/run");
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/run", {
    method: "POST",
    headers: {
      authorization: executionCalls[3].authorization,
      "x-ngen-work-id": workId,
      "x-ngen-attempt-id": attemptId,
    },
  }), operatorToken, { audience: "execution-provider", workId, attemptId, scope: "provider:run" }), true);

  const verifyRuntime = await verification.fetch(request("http://verification.internal/internal/v1/verifications/runtime"));
  assert.equal(verifyRuntime.status, 200);
  assert.equal(verificationCalls[0].name, "ngen-verifier-runtime-metadata");
  assert.equal(verificationCalls[1].path, "/runtime");
  assert.equal(await isAuthorizedInternalCapability(new Request("https://ngen.internal/runtime", {
    headers: { authorization: verificationCalls[1].authorization, "x-ngen-work-id": "ngen-verifier-runtime-metadata" },
  }), operatorToken, { audience: "verification-provider", workId: "ngen-verifier-runtime-metadata", scope: "provider:runtime" }), true);

  const wrongRole = await execution.fetch(request("http://execution.internal/internal/v1/verifications/runtime"));
  assert.equal(wrongRole.status, 404);
  const wrongWork = await execution.fetch(request("http://execution.internal/internal/v1/executions", "POST", { ...payload, workId: "another-work" }));
  assert.equal(wrongWork.status, 403);
});

test("main Worker core remains independently executable under Node tests", () => {
  assert.equal(typeof worker.fetch, "function");
});

test("Cloudflare WorkerEntrypoint wrapper parses as valid ESM", () => {
  const checked = spawnSync(process.execPath, ["--check", "cloudflare/src/index.mjs"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  assert.equal(checked.status, 0, checked.stderr || checked.stdout);
});
