import assert from "node:assert/strict";
import test from "node:test";
import {
  recordSpatialObservation,
  buildSpatialHeatmap,
  recordPerformanceSample,
  buildPerformanceHeatmap,
} from "../kernel/reality-maps.mjs";
import { createExperimentContract } from "../kernel/experiment-contract.mjs";
import { createEventStore, sha256 } from "../kernel/store.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const digest = (value) => sha256(value);
const worldSnapshotDigest = digest("game-world-snapshot");
const contract = () => createExperimentContract({
  workId: "work-reality-map",
  experimentId: "experiment-reality-map",
  targetDigest: digest("target"),
  scope: {
    allowedPaths: ["game"],
    allowedDomains: ["docs.example.com"],
    executionCommandIds: [],
    verificationCommandIds: ["ngen.verify-game"],
  },
  providers: {
    researchProviderId: "xai.responses.web_search",
    executionProviderId: "cloudflare.do-container",
    verificationProviderId: "cloudflare.verification-container",
  },
  budgets: {
    maxResearchTasks: 2, maxParallelResearchTasks: 2, maxExecutionAttempts: 3,
    maxDurationMs: 30_000, maxOutputBytes: 16_384,
  },
  holdout: { baselineId: "baseline", candidateId: "candidate", holdoutId: "holdout" },
  stopConditions: {
    stopOnScopeViolation: true, stopOnIsolationFailure: true,
    stopOnUnknownTeardown: true, maxRepeatedFailures: 3,
  },
  createdAt: "2026-12-19T00:00:00.000Z",
});
async function withStore(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ngen-reality-map-"));
  const store = createEventStore(root);
  try { await fn(store); } finally { await rm(root, { recursive: true, force: true }); }
}
const spatial = (sampleId, x, y, eventKind = "player_position") => ({
  sampleId, worldSnapshotDigest, frame: Number(sampleId.replace(/\D/g, "")) || 1,
  x, y, coordinateSystem: "world-xz-meters", eventKind, entityId: "player-1",
});

test("spatial heatmap bins only hash-verified journal observations and preserves source references", async () => {
  await withStore(async (store) => {
    const locked = contract();
    await recordSpatialObservation({ store, contract: locked, observation: spatial("sample-1", 1, 1) });
    await recordSpatialObservation({ store, contract: locked, observation: spatial("sample-2", 1.5, 1.5, "collision") });
    await recordSpatialObservation({ store, contract: locked, observation: spatial("sample-3", 9, 9, "damage") });
    const result = await buildSpatialHeatmap({
      store, contract: locked, worldSnapshotDigest,
      bounds: { minX: 0, maxX: 4, minY: 0, maxY: 4 }, columns: 4, rows: 4,
    });
    assert.equal(result.map.sampleCount, 2);
    assert.equal(result.map.outsideBoundsCount, 1);
    assert.equal(result.map.cells.length, 1);
    assert.equal(result.map.cells[0].count, 2);
    assert.equal(result.map.cells[0].entityCount, 1);
    assert.equal(result.map.cells[0].sourceRefs.length, 2);
    assert.equal(result.map.semantics.emptyCell, "no_observed_samples_not_proven_safe");
    const bytes = await store.getArtifact(result.artifact);
    assert.equal(digest(bytes), result.artifact.digest);
    assert.match(bytes.toString("utf8"), new RegExp(result.map.digest));
  });
});

test("spatial heatmap refuses mixed coordinate systems, world snapshots and invalid bounds", async () => {
  await withStore(async (store) => {
    const locked = contract();
    await recordSpatialObservation({ store, contract: locked, observation: spatial("sample-1", 1, 1) });
    await recordSpatialObservation({
      store, contract: locked,
      observation: { ...spatial("sample-2", 2, 2), coordinateSystem: "screen-pixels" },
    });
    await assert.rejects(() => buildSpatialHeatmap({
      store, contract: locked, worldSnapshotDigest,
      bounds: { minX: 0, maxX: 4, minY: 0, maxY: 4 },
    }), /mixed coordinate systems/i);
    await assert.rejects(() => buildSpatialHeatmap({
      store, contract: locked, worldSnapshotDigest: digest("different-world"),
      bounds: { minX: 0, maxX: 4, minY: 0, maxY: 4 },
    }), /different experiment or world snapshot/i);
    await assert.rejects(() => buildSpatialHeatmap({
      store, contract: locked, worldSnapshotDigest,
      bounds: { minX: 4, maxX: 0, minY: 0, maxY: 4 },
    }), /increasing ranges/i);
  });
});

test("performance heatmap reports p50/p95/p99 and retains exact sample provenance", async () => {
  await withStore(async (store) => {
    const locked = contract();
    for (const [index, frameTimeMs] of [8, 10, 12, 14, 30].entries()) {
      await recordPerformanceSample({
        store, contract: locked,
        sample: {
          sampleId: `perf-${index}`, worldSnapshotDigest, frame: index,
          sceneId: "forest", subsystem: "physics", deviceProfile: "desktop",
          frameTimeMs,
        },
      });
    }
    const result = await buildPerformanceHeatmap({ store, contract: locked, worldSnapshotDigest });
    const cell = result.map.cells[0];
    assert.equal(cell.sampleCount, 5);
    assert.equal(cell.p50Ms, 12);
    assert.equal(cell.p95Ms, 30);
    assert.equal(cell.p99Ms, 30);
    assert.equal(cell.maxMs, 30);
    assert.equal(cell.sourceRefs.length, 5);
  });
});

test("Reality Maps reject unbounded or malformed telemetry before journaling", async () => {
  await withStore(async (store) => {
    const locked = contract();
    await assert.rejects(() => recordSpatialObservation({
      store, contract: locked, observation: { ...spatial("sample-bad", 1, 1), x: Infinity },
    }), /finite and bounded/i);
    await assert.rejects(() => recordPerformanceSample({
      store, contract: locked,
      sample: {
        sampleId: "perf-bad", worldSnapshotDigest, frame: 1,
        sceneId: "forest", subsystem: "physics", deviceProfile: "desktop",
        frameTimeMs: -1,
      },
    }), /frameTimeMs/i);
    assert.deepEqual(await store.readEvents(locked.workId), []);
  });
});
