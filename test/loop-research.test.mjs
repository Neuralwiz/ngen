import assert from "node:assert/strict";
import test from "node:test";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { createResearchPlan } from "../kernel/research-mesh.mjs";
import { createExperimentContract } from "../kernel/experiment-contract.mjs";
import { createEventStore, sha256 } from "../kernel/store.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const digest = (value) => sha256(value);
const targetDigest = digest("initial workspace snapshot");
const providerInfo = { id: "xai.responses", model: "grok-4.7", apiVersion: "responses" };
const contract = () => createExperimentContract({
  workId: "work-with-research",
  experimentId: "experiment-1",
  targetDigest,
  scope: {
    allowedPaths: ["src"],
    allowedDomains: ["docs.example.com"],
    executionCommandIds: [],
    verificationCommandIds: ["ngen.verify.fixture"],
  },
  providers: {
    researchProviderId: providerInfo.id,
    executionProviderId: "cloudflare.do-container",
    verificationProviderId: "cloudflare.verification-container",
  },
  budgets: {
    maxResearchTasks: 2,
    maxParallelResearchTasks: 2,
    maxExecutionAttempts: 3,
    maxDurationMs: 120_000,
    maxOutputBytes: 65_536,
  },
  holdout: { baselineId: "baseline-1", candidateId: "candidate-1", holdoutId: "holdout-1" },
  stopConditions: {
    stopOnScopeViolation: true, stopOnIsolationFailure: true,
    stopOnUnknownTeardown: true, maxRepeatedFailures: 3,
  },
  createdAt: "2026-12-19T00:00:00.000Z",
});
const plan = () => createResearchPlan({
  workId: "work-with-research",
  experimentId: "experiment-1",
  contractDigest: contract().digest,
  provider: providerInfo,
  createdAt: "2026-12-19T00:00:00.000Z",
  maxParallelTasks: 2,
  allowedDomains: ["docs.example.com"],
  tasks: [{ taskId: "primary", role: "primary_source", query: "Find the official source for the required API behavior" }],
});
const work = () => ({
  id: "work-with-research",
  experimentId: "experiment-1",
  experimentContractDigest: contract().digest,
  targetDigest,
  goal: "Inspect the source-backed implementation requirement",
  allowedPaths: ["src/app.mjs"],
  observePaths: ["src/app.mjs"],
  verificationCommandIds: ["ngen.verify.fixture"],
});
const provider = {
  ...providerInfo,
  async searchTask({ task }) {
    const sourceId = "source-primary";
    const claimId = "claim-primary";
    return {
      status: "completed",
      sources: [{
        sourceId, url: "https://docs.example.com/api", title: "Official API",
        domain: "docs.example.com", retrievedAt: "2026-12-19T00:00:01.000Z",
        contentScope: "provider_excerpt", contentDigest: digest("The API requires a stable identifier."), excerpt: "The API requires a stable identifier.",
      }],
      claims: [{
        claimId, text: "The API requires a stable identifier.", status: "supported",
        verificationStatus: "unverified",
        supportingSourceIds: [sourceId], contradictingSourceIds: [],
      }],
      proposedExperiments: [{
        experimentId: "probe-primary", rationale: "Check identifier stability in the fixture.",
        falsifiableOutcome: "The same input produces different identifiers.",
        basedOnClaimIds: [claimId], requiredEvidence: ["Two execution receipts"],
      }],
      limitations: [],
      providerResponseId: "resp-primary",
      serverSideToolCalls: 1,
      costInUsdTicks: 10,
    };
  },
};
function gateStub() {
  const bytes = Buffer.from("export const value = 1;\n");
  let beginCalls = 0;
  let lastBudget = null;
  return {
    get beginCalls() { return beginCalls; },
    get lastBudget() { return lastBudget; },
    hasCommand: (id) => id === "ngen.verify.fixture",
    getProviderIdentities: () => ({
      execution: "cloudflare.do-container",
      verification: "cloudflare.verification-container",
    }),
    async beginWork({ allowedPaths, budget }) {
      beginCalls += 1;
      lastBudget = budget;
      return { allowedPaths, execution: { id: "exec-fixture" }, verification: { id: "verify-fixture" } };
    },
    async read(relativePath) {
      return { path: relativePath, bytes, byteLength: bytes.byteLength, sha256: digest(bytes) };
    },
    endWork() {},
  };
}
async function withStore(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-research-loop-"));
  const store = createEventStore(root);
  try { await fn(store); } finally { await rm(root, { recursive: true, force: true }); }
}

test("Research Mesh is authorized and consumed by the same Work loop and journal", async () => {
  await withStore(async (store) => {
    const gate = gateStub();
    const loop = createBootstrapLoop({
      store, gate, researchProvider: provider,
      async authorizeResearch({ plan: requested }) {
        return {
          status: "authorized",
          maxParallelTasks: 1,
          allowedDomains: requested.allowedDomains,
        };
      },
    });
    const lockedContract = contract();
    const research = await loop.research(work(), plan(), { contract: lockedContract });
    assert.equal(research.status, "COMPLETED");
    const worldSnapshotDigest = digest("world-state-after-bootstrap");
    await assert.rejects(() => loop.reality.recordSpatialObservation({
      contract: lockedContract,
      observation: {
        sampleId: "spatial-before-acceptance", worldSnapshotDigest, frame: 1,
        x: 1, y: 1, coordinateSystem: "world-xz-meters",
        eventKind: "player_position", entityId: "player",
      },
    }), /Work-accepted/i);
    let received;
    const result = await loop.run(work(), async ({ stateSummary, recentEvidence }) => {
      received = { stateSummary, recentEvidence };
      return { type: "ASK_OWNER", reason: "Owner review after research" };
    }, {
      researchArtifact: research.artifact,
      experimentContractArtifact: research.contractArtifact,
    });
    assert.equal(result.status, "WAITING_OWNER");
    assert.equal(gate.beginCalls, 1);
    assert.equal(gate.lastBudget.maxDurationMs, lockedContract.budgets.maxDurationMs);
    assert.equal(gate.lastBudget.maxOutputBytes, lockedContract.budgets.maxOutputBytes);
    assert.equal(received.stateSummary.researchContext.bundleDigest, research.bundle.digest);
    assert.equal(received.stateSummary.researchContext.trustBoundary, "untrusted_source_derived_context_not_authority");
    assert.ok(received.recentEvidence.some((ref) => ref.digest === research.artifact.digest));
    const events = await store.readEvents(work().id);
    const accepted = events.find((event) => event.type === "work.accepted");
    assert.equal(accepted.payload.experimentContractDigest, lockedContract.digest);
    assert.equal(accepted.payload.experimentContractArtifact.digest, research.contractArtifact.digest);
    assert.equal(accepted.payload.researchBundleDigest, research.bundle.digest);
    assert.equal(accepted.payload.researchArtifact.digest, research.artifact.digest);
    assert.ok(events.some((event) => event.type === "work.transition" && event.payload.state === "RESEARCH"));

    await loop.reality.recordSpatialObservation({
      contract: lockedContract,
      observation: {
        sampleId: "spatial-after-acceptance", worldSnapshotDigest, frame: 10,
        x: 1, y: 2, coordinateSystem: "world-xz-meters",
        eventKind: "player_position", entityId: "player",
      },
    });
    const spatial = await loop.reality.spatialHeatmap({
      contract: lockedContract, worldSnapshotDigest,
      bounds: { minX: 0, maxX: 4, minY: 0, maxY: 4 }, columns: 4, rows: 4,
    });
    assert.equal(spatial.map.sampleCount, 1);
    assert.equal(spatial.map.cells[0].sourceRefs.length, 1);
    await loop.reality.recordPerformanceSample({
      contract: lockedContract,
      sample: {
        sampleId: "performance-after-acceptance", worldSnapshotDigest, frame: 10,
        sceneId: "fixture-scene", subsystem: "physics", deviceProfile: "test-runner",
        frameTimeMs: 16.7,
      },
    });
    const performance = await loop.reality.performanceHeatmap({ contract: lockedContract, worldSnapshotDigest });
    assert.equal(performance.map.cells[0].p95Ms, 16.7);
    const mapEvents = await store.readEvents(work().id);
    assert.equal(mapEvents.filter((event) => event.type === "reality_map.projected").length, 2);
  });
});

test("Research authorization cannot be widened by a model-generated plan", async () => {
  await withStore(async (store) => {
    let providerCalls = 0;
    const untrustedProvider = { ...provider, async searchTask() { providerCalls += 1; return provider.searchTask(...arguments); } };
    const loop = createBootstrapLoop({
      store, gate: gateStub(), researchProvider: untrustedProvider,
      async authorizeResearch() {
        return { status: "authorized", maxParallelTasks: 1, allowedDomains: ["official.example.com"] };
      },
    });
    await assert.rejects(() => loop.research(work(), plan(), { contract: contract() }), /outside the authorized scope/i);
    assert.equal(providerCalls, 0);
    assert.deepEqual(await store.readEvents(work().id), []);
  });
});

test("partial research cannot silently authorize Work execution", async () => {
  await withStore(async (store) => {
    const gate = gateStub();
    const partialProvider = {
      ...provider,
      async searchTask({ task }) {
        const response = await provider.searchTask({ task });
        return { ...response, status: "partial" };
      },
    };
    const loop = createBootstrapLoop({
      store, gate, researchProvider: partialProvider,
      async authorizeResearch({ plan: requested }) {
        return { status: "authorized", maxParallelTasks: 1, allowedDomains: requested.allowedDomains };
      },
    });
    const research = await loop.research(work(), plan(), { contract: contract() });
    const result = await loop.run(work(), async () => ({ type: "ASK_OWNER" }), {
      researchArtifact: research.artifact,
      experimentContractArtifact: research.contractArtifact,
    });
    assert.equal(result.status, "INCONCLUSIVE");
    assert.equal(result.verdict, "INCONCLUSIVE");
    assert.equal(gate.beginCalls, 0);
  });
});

test("Research refuses to start when the live execution or verifier provider differs from the contract", async () => {
  await withStore(async (store) => {
    const gate = gateStub();
    gate.getProviderIdentities = () => ({
      execution: "unexpected.execution.provider",
      verification: "cloudflare.verification-container",
    });
    let providerCalls = 0;
    const guardedProvider = {
      ...provider,
      async searchTask() { providerCalls += 1; return provider.searchTask(...arguments); },
    };
    const loop = createBootstrapLoop({
      store, gate, researchProvider: guardedProvider,
      async authorizeResearch({ plan: requested }) {
        return { status: "authorized", maxParallelTasks: 1, allowedDomains: requested.allowedDomains };
      },
    });
    await assert.rejects(() => loop.research(work(), plan(), { contract: contract() }), /provider identity differs/i);
    assert.equal(providerCalls, 0);
    assert.deepEqual(await store.readEvents(work().id), []);
  });
});
