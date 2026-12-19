import assert from "node:assert/strict";
import test from "node:test";
import { createResearchPlan, runResearchMesh } from "../kernel/research-mesh.mjs";
import { assertResearchBundle } from "../kernel/research-bundle.mjs";
import { createEventStore, sha256 } from "../kernel/store.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const digest = (value) => sha256(value);
const providerInfo = { id: "xai.responses", model: "grok-4.7", apiVersion: "responses" };
const planInput = () => ({
  workId: "work-research",
  experimentId: "experiment-research",
  contractDigest: digest("locked-contract"),
  provider: providerInfo,
  createdAt: "2026-12-19T00:00:00.000Z",
  maxParallelTasks: 3,
  allowedDomains: ["docs.example.com", "github.com"],
  tasks: [
    { taskId: "primary", role: "primary_source", query: "Find the official API contract" },
    { taskId: "counter", role: "counter_evidence", query: "Find evidence that could falsify the API claim" },
    { taskId: "implementation", role: "implementation", query: "Find a minimal compatible implementation" },
  ],
});
async function withStore(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-research-mesh-"));
  const store = createEventStore(root);
  try { await fn(store); } finally { await rm(root, { recursive: true, force: true }); }
}
function responseFor(task) {
  const sourceId = `source-${task.taskId}`;
  const claimId = `claim-${task.taskId}`;
  return {
    status: "completed",
    sources: [{
      sourceId, url: `https://docs.example.com/${task.taskId}`, title: `Reference ${task.taskId}`,
      domain: "docs.example.com", retrievedAt: "2026-12-19T00:00:02.000Z",
      contentScope: "provider_excerpt", contentDigest: digest("Bounded source excerpt."), excerpt: "Bounded source excerpt.",
    }],
    claims: [{
      claimId, text: `Evidence claim from ${task.taskId}`, status: "supported",
      verificationStatus: "unverified",
      supportingSourceIds: [sourceId], contradictingSourceIds: [],
    }],
    proposedExperiments: [{
      experimentId: `probe-${task.taskId}`, rationale: "Check the source claim locally.",
      falsifiableOutcome: "The measured behavior conflicts with the claim.",
      basedOnClaimIds: [claimId], requiredEvidence: ["Command receipt", "Output digest"],
    }],
    limitations: [],
    providerResponseId: `resp-${task.taskId}`,
    serverSideToolCalls: 1,
    costInUsdTicks: 10,
  };
}

test("creates a deterministic bounded research plan bound to the active Work contract", () => {
  const plan = createResearchPlan(planInput());
  assert.equal(plan.workId, "work-research");
  assert.equal(plan.tasks.length, 3);
  assert.match(plan.digest, /^[a-f0-9]{64}$/);
  assert.throws(() => createResearchPlan({ ...planInput(), maxParallelTasks: 5 }), /between 1 and 4/i);
  assert.throws(() => createResearchPlan({ ...planInput(), allowedDomains: ["https://docs.example.com/path"] }), /hostname/i);
});

test("rejects plan tampering before any provider or store work", async () => {
  const plan = createResearchPlan(planInput());
  await withStore(async (store) => {
    await assert.rejects(() => runResearchMesh({
      plan: { ...plan, contractDigest: digest("other-contract") },
      provider: { ...providerInfo, searchTask: async () => { throw new Error("must not run"); } },
      store, authorizedMaxParallelTasks: 2,
    }), /digest mismatch/i);
    assert.deepEqual(await store.readEvents("work-research"), []);
  });
});

test("runs independent research tasks in parallel within the authorized concurrency cap and persists one bundle", async () => {
  const plan = createResearchPlan(planInput());
  await withStore(async (store) => {
    let active = 0;
    let peak = 0;
    const provider = {
      ...providerInfo,
      async searchTask({ task }) {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 40));
        active -= 1;
        return responseFor(task);
      },
    };
    const result = await runResearchMesh({ plan, provider, store, authorizedMaxParallelTasks: 2 });
    assert.equal(result.status, "COMPLETED");
    assert.equal(peak, 2);
    assert.equal(result.bundle.sources.length, 3);
    assert.equal(assertResearchBundle(result.bundle), true);
    const events = await store.readEvents("work-research");
    assert.equal(events.filter((event) => event.type === "research.task_started").length, 3);
    assert.equal(events.filter((event) => event.type === "research.task_completed").length, 3);
    assert.equal(events.at(-1).type, "research.bundle_persisted");
    const bytes = await store.getArtifact(result.artifact);
    assert.equal(digest(bytes), result.artifact.digest);
    assert.match(bytes.toString("utf8"), new RegExp(result.bundle.digest));
  });
});

test("provider failures remain explicit partial outcomes and never become successful claims", async () => {
  const plan = createResearchPlan(planInput());
  await withStore(async (store) => {
    const provider = {
      ...providerInfo,
      async searchTask({ task }) {
        if (task.taskId === "counter") throw new Error("rate limited");
        return responseFor(task);
      },
    };
    const result = await runResearchMesh({ plan, provider, store, authorizedMaxParallelTasks: 3 });
    assert.equal(result.status, "PARTIAL");
    assert.equal(result.taskResults.find((task) => task.taskId === "counter").errorCode, "PROVIDER_ERROR");
    assert.equal(result.bundle.tasks.find((task) => task.taskId === "counter").status, "failed");
    assert.equal(result.bundle.claims.some((claim) => claim.claimId === "claim-counter"), false);
    assert.ok(result.bundle.limitations.some((item) => item.includes("counter")));
  });
});

test("provider identity mismatch and excess concurrency are rejected", async () => {
  const plan = createResearchPlan(planInput());
  await withStore(async (store) => {
    const provider = { ...providerInfo, id: "other", searchTask: async () => ({}) };
    await assert.rejects(() => runResearchMesh({ plan, provider, store, authorizedMaxParallelTasks: 1 }), /identity/i);
    await assert.rejects(() => runResearchMesh({
      plan, provider: { ...providerInfo, searchTask: async () => ({}) },
      store, authorizedMaxParallelTasks: 4,
    }), /not authorized/i);
  });
});

test("aborted tasks are recorded as failed rather than omitted or counted as success", async () => {
  const plan = createResearchPlan(planInput());
  const controller = new AbortController();
  controller.abort();
  await withStore(async (store) => {
    const provider = { ...providerInfo, searchTask: async () => { throw new Error("must not run"); } };
    const result = await runResearchMesh({ plan, provider, store, authorizedMaxParallelTasks: 2, signal: controller.signal });
    assert.equal(result.status, "FAILED");
    assert.ok(result.taskResults.every((task) => task.status === "failed" && task.errorCode === "ABORTED"));
  });
});

test("provider output with ungrounded claims fails closed and does not persist a ResearchBundle", async () => {
  const plan = createResearchPlan(planInput());
  await withStore(async (store) => {
    const provider = {
      ...providerInfo,
      async searchTask({ task }) {
        const response = responseFor(task);
        response.claims[0].supportingSourceIds = ["made-up-source"];
        return response;
      },
    };
    const result = await runResearchMesh({ plan, provider, store, authorizedMaxParallelTasks: 2 });
    assert.equal(result.status, "FAILED");
    assert.equal(result.bundle.claims.length, 0);
    assert.ok(result.bundle.tasks.every((task) => task.status === "failed"));
  });
});
