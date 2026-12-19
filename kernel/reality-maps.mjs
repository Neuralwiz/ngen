import { canonicalJson, sha256 } from "./store.mjs";
import { assertExperimentContract } from "./experiment-contract.mjs";

const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const SPATIAL_KINDS = new Set(["player_position", "collision", "damage", "path_visit", "spawn", "interaction", "objective"]);
const MAX_SAMPLES = 20_000;

function assertId(value, label) {
  if (typeof value !== "string" || !ID.test(value)) throw new TypeError(`${label} is invalid`);
}
function assertDigest(value, label) {
  if (typeof value !== "string" || !DIGEST.test(value)) throw new TypeError(`${label} must be a SHA-256 digest`);
}
function assertText(value, label, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new TypeError(`${label} is invalid`);
}
function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== [...keys].sort().join(",")) {
    throw new TypeError(`${label} has an invalid schema`);
  }
}
function assertJournalEvent(event, workId) {
  if (!event || event.workId !== workId || typeof event.hash !== "string" ||
      !Number.isSafeInteger(event.sequence) || event.sequence < 1) {
    throw new Error("Reality Map source is not a valid journal event");
  }
  const { hash, ...body } = event;
  if (sha256(canonicalJson(body)) !== hash) throw new Error("Reality Map source journal hash mismatch");
}
function assertContract(contract) {
  assertExperimentContract(contract);
  return contract;
}
function assertCoordinates(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e9 || Math.abs(y) > 1e9) {
    throw new TypeError("World coordinates must be finite and bounded");
  }
}
function assertBounds(bounds) {
  exactKeys(bounds, ["minX", "maxX", "minY", "maxY"], "bounds");
  const { minX, maxX, minY, maxY } = bounds;
  if (![minX, maxX, minY, maxY].every(Number.isFinite) || minX >= maxX || minY >= maxY) {
    throw new TypeError("Reality Map bounds must have finite increasing ranges");
  }
}
function assertGrid(columns, rows) {
  if (!Number.isSafeInteger(columns) || !Number.isSafeInteger(rows) ||
      columns < 1 || rows < 1 || columns > 64 || rows > 64 || columns * rows > 4096) {
    throw new TypeError("Reality Map grid must be 1–64 cells per axis and at most 4096 cells");
  }
}
function assertSampleEnvelope(payload, contract, worldSnapshotDigest) {
  if (payload.experimentId !== contract.experimentId ||
      payload.contractDigest !== contract.digest ||
      payload.worldSnapshotDigest !== worldSnapshotDigest) {
    throw new Error("Reality Map sample belongs to a different experiment or world snapshot");
  }
}

export async function recordSpatialObservation({ store, contract, observation }) {
  assertContract(contract);
  exactKeys(observation, [
    "sampleId", "worldSnapshotDigest", "frame", "x", "y",
    "coordinateSystem", "eventKind", "entityId",
  ], "Spatial observation");
  assertId(observation.sampleId, "sampleId");
  assertDigest(observation.worldSnapshotDigest, "worldSnapshotDigest");
  if (!Number.isSafeInteger(observation.frame) || observation.frame < 0) throw new TypeError("frame must be a non-negative integer");
  assertCoordinates(observation.x, observation.y);
  assertText(observation.coordinateSystem, "coordinateSystem", 80);
  if (!SPATIAL_KINDS.has(observation.eventKind)) throw new TypeError("Spatial eventKind is unsupported");
  if (observation.entityId !== null) assertId(observation.entityId, "entityId");
  return store.appendEvent({
    workId: contract.workId,
    type: "world.spatial_observation",
    payload: {
      experimentId: contract.experimentId,
      contractDigest: contract.digest,
      ...observation,
    },
  });
}

export async function buildSpatialHeatmap({
  store, contract, worldSnapshotDigest, bounds, columns = 32, rows = 32,
}) {
  assertContract(contract);
  assertDigest(worldSnapshotDigest, "worldSnapshotDigest");
  assertBounds(bounds);
  assertGrid(columns, rows);
  const events = await store.readEvents(contract.workId);
  const observations = events.filter((event) => event.type === "world.spatial_observation");
  if (observations.length > MAX_SAMPLES) throw new Error(`Spatial heatmap exceeds ${MAX_SAMPLES} source samples`);
  const coordinateSystems = new Set();
  const sampleIds = new Set();
  const cells = new Map();
  let outsideBoundsCount = 0;
  let acceptedSamples = 0;
  for (const event of observations) {
    assertJournalEvent(event, contract.workId);
    const sample = event.payload;
    exactKeys(sample, ["experimentId", "contractDigest", "sampleId", "worldSnapshotDigest", "frame",
      "x", "y", "coordinateSystem", "eventKind", "entityId"], "Spatial journal sample");
    assertSampleEnvelope(sample, contract, worldSnapshotDigest);
    assertId(sample.sampleId, "sampleId");
    if (sampleIds.has(sample.sampleId)) throw new Error("Spatial sample IDs must be unique within a Work");
    sampleIds.add(sample.sampleId);
    if (sample.entityId !== null) assertId(sample.entityId, "entityId");
    if (!Number.isSafeInteger(sample.frame) || sample.frame < 0) throw new Error("Spatial sample frame is invalid");
    assertCoordinates(sample.x, sample.y);
    assertText(sample.coordinateSystem, "coordinateSystem", 80);
    if (!SPATIAL_KINDS.has(sample.eventKind)) throw new Error("Spatial sample event kind is invalid");
    coordinateSystems.add(sample.coordinateSystem);
    if (sample.x < bounds.minX || sample.x > bounds.maxX || sample.y < bounds.minY || sample.y > bounds.maxY) {
      outsideBoundsCount += 1;
      continue;
    }
    const column = Math.min(columns - 1, Math.floor(((sample.x - bounds.minX) / (bounds.maxX - bounds.minX)) * columns));
    const row = Math.min(rows - 1, Math.floor(((sample.y - bounds.minY) / (bounds.maxY - bounds.minY)) * rows));
    const key = `${column}:${row}`;
    const cell = cells.get(key) ?? { column, row, count: 0, eventKinds: {}, entityIds: new Set(), sourceRefs: [] };
    cell.count += 1;
    cell.eventKinds[sample.eventKind] = (cell.eventKinds[sample.eventKind] ?? 0) + 1;
    if (sample.entityId !== null) cell.entityIds.add(sample.entityId);
    cell.sourceRefs.push({ sequence: event.sequence, eventHash: event.hash, sampleId: sample.sampleId, frame: sample.frame });
    cells.set(key, cell);
    acceptedSamples += 1;
  }
  if (coordinateSystems.size > 1) throw new Error("Spatial samples use mixed coordinate systems; refusing to merge incompatible maps");
  const body = {
    schema: "ngen/reality-map.spatial.v1",
    workId: contract.workId,
    experimentId: contract.experimentId,
    contractDigest: contract.digest,
    worldSnapshotDigest,
    coordinateSystem: [...coordinateSystems][0] ?? null,
    bounds: { ...bounds },
    grid: { columns, rows, origin: "minX-minY" },
    sampleCount: acceptedSamples,
    outsideBoundsCount,
    sourceEventCount: observations.length,
    cells: [...cells.values()].sort((a, b) => a.row - b.row || a.column - b.column).map((cell) => ({
      column: cell.column,
      row: cell.row,
      count: cell.count,
      eventKinds: cell.eventKinds,
      entityCount: cell.entityIds.size,
      sourceRefs: cell.sourceRefs,
    })),
    semantics: {
      emptyCell: "no_observed_samples_not_proven_safe",
      outsideBounds: "sampled_but_excluded_from_grid",
      sourceOfTruth: "hash_verified_work_journal_events",
    },
  };
  const map = Object.freeze({ ...body, digest: sha256(canonicalJson(body)) });
  const artifact = await store.putArtifact(Buffer.from(canonicalJson(map)), {
    mediaType: "application/vnd.ngen.reality-map+json",
  });
  await store.appendEvent({
    workId: contract.workId,
    type: "reality_map.projected",
    payload: {
      mapType: "spatial",
      mapDigest: map.digest,
      artifactDigest: artifact.digest,
      sourceEventCount: observations.length,
      sampleCount: acceptedSamples,
      outsideBoundsCount,
    },
  });
  return Object.freeze({ map, artifact });
}

export async function recordPerformanceSample({ store, contract, sample }) {
  assertContract(contract);
  exactKeys(sample, [
    "sampleId", "worldSnapshotDigest", "frame", "sceneId", "subsystem",
    "deviceProfile", "frameTimeMs",
  ], "Performance sample");
  assertId(sample.sampleId, "sampleId");
  assertDigest(sample.worldSnapshotDigest, "worldSnapshotDigest");
  if (!Number.isSafeInteger(sample.frame) || sample.frame < 0) throw new TypeError("frame must be a non-negative integer");
  for (const field of ["sceneId", "subsystem", "deviceProfile"]) assertText(sample[field], field, 128);
  if (!Number.isFinite(sample.frameTimeMs) || sample.frameTimeMs < 0 || sample.frameTimeMs > 60_000) {
    throw new TypeError("frameTimeMs must be between 0 and 60000");
  }
  return store.appendEvent({
    workId: contract.workId,
    type: "world.performance_sample",
    payload: { experimentId: contract.experimentId, contractDigest: contract.digest, ...sample },
  });
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

export async function buildPerformanceHeatmap({ store, contract, worldSnapshotDigest }) {
  assertContract(contract);
  assertDigest(worldSnapshotDigest, "worldSnapshotDigest");
  const events = await store.readEvents(contract.workId);
  const samples = events.filter((event) => event.type === "world.performance_sample");
  if (samples.length > MAX_SAMPLES) throw new Error(`Performance heatmap exceeds ${MAX_SAMPLES} source samples`);
  const groups = new Map();
  const sampleIds = new Set();
  for (const event of samples) {
    assertJournalEvent(event, contract.workId);
    const sample = event.payload;
    exactKeys(sample, ["experimentId", "contractDigest", "sampleId", "worldSnapshotDigest",
      "frame", "sceneId", "subsystem", "deviceProfile", "frameTimeMs"], "Performance journal sample");
    assertSampleEnvelope(sample, contract, worldSnapshotDigest);
    assertId(sample.sampleId, "sampleId");
    if (sampleIds.has(sample.sampleId)) throw new Error("Performance sample IDs must be unique within a Work");
    sampleIds.add(sample.sampleId);
    if (!Number.isSafeInteger(sample.frame) || sample.frame < 0 ||
        !Number.isFinite(sample.frameTimeMs) || sample.frameTimeMs < 0 || sample.frameTimeMs > 60_000) {
      throw new Error("Performance sample measurements are invalid");
    }
    for (const field of ["sceneId", "subsystem", "deviceProfile"]) assertText(sample[field], field, 128);
    const key = `${sample.sceneId}\0${sample.subsystem}\0${sample.deviceProfile}`;
    const group = groups.get(key) ?? {
      sceneId: sample.sceneId, subsystem: sample.subsystem, deviceProfile: sample.deviceProfile,
      values: [], sourceRefs: [],
    };
    group.values.push(sample.frameTimeMs);
    group.sourceRefs.push({ sequence: event.sequence, eventHash: event.hash, sampleId: sample.sampleId, frame: sample.frame });
    groups.set(key, group);
  }
  const cells = [...groups.values()].map((group) => {
    const values = group.values.sort((a, b) => a - b);
    return {
      sceneId: group.sceneId,
      subsystem: group.subsystem,
      deviceProfile: group.deviceProfile,
      sampleCount: values.length,
      p50Ms: percentile(values, 0.50),
      p95Ms: percentile(values, 0.95),
      p99Ms: percentile(values, 0.99),
      maxMs: values.at(-1),
      sourceRefs: group.sourceRefs,
    };
  }).sort((a, b) => a.sceneId.localeCompare(b.sceneId) || a.subsystem.localeCompare(b.subsystem) || a.deviceProfile.localeCompare(b.deviceProfile));
  const body = {
    schema: "ngen/reality-map.performance.v1",
    workId: contract.workId,
    experimentId: contract.experimentId,
    contractDigest: contract.digest,
    worldSnapshotDigest,
    sampleCount: samples.length,
    cells,
    semantics: {
      statistic: "nearest_rank_percentiles",
      emptyGroup: "no_samples_not_zero_latency",
      sourceOfTruth: "hash_verified_work_journal_events",
    },
  };
  const map = Object.freeze({ ...body, digest: sha256(canonicalJson(body)) });
  const artifact = await store.putArtifact(Buffer.from(canonicalJson(map)), {
    mediaType: "application/vnd.ngen.reality-map+json",
  });
  await store.appendEvent({
    workId: contract.workId,
    type: "reality_map.projected",
    payload: {
      mapType: "performance",
      mapDigest: map.digest,
      artifactDigest: artifact.digest,
      sourceEventCount: samples.length,
      sampleCount: samples.length,
    },
  });
  return Object.freeze({ map, artifact });
}
