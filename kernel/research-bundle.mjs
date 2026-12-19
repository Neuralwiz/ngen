import { canonicalJson, sha256 } from "./store.mjs";

export const RESEARCH_BUNDLE_SCHEMA = "ngen/research-bundle.v1";
const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const ROLES = new Set(["primary_source", "implementation", "counter_evidence", "adjudicator"]);
const TASK_STATUSES = new Set(["completed", "partial", "failed"]);
const CLAIM_STATUSES = new Set(["supported", "contradicted", "unresolved"]);
const MAX_TASKS = 12;
const MAX_SOURCES = 80;
const MAX_CLAIMS = 120;
const MAX_EXPERIMENTS = 24;
const MAX_TEXT = 4_000;

function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== [...keys].sort().join(",")) {
    throw new TypeError(`${label} has an invalid schema`);
  }
}
function assertId(value, label) {
  if (typeof value !== "string" || !ID.test(value)) throw new TypeError(`${label} is invalid`);
}
function assertDigest(value, label) {
  if (typeof value !== "string" || !DIGEST.test(value)) throw new TypeError(`${label} must be a SHA-256 digest`);
}
function assertText(value, label, max = MAX_TEXT) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`${label} must be a non-empty string of at most ${max} characters`);
  }
}
function assertUnique(values, label) {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} must be unique`);
}
function assertIsoDate(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) ||
      !Number.isFinite(Date.parse(value))) throw new TypeError(`${label} must be a UTC ISO-8601 timestamp`);
}
function validateResearchBody(body) {
  exactKeys(body, [
    "schema", "workId", "experimentId", "contractDigest", "provider",
    "createdAt", "tasks", "sources", "claims", "proposedExperiments", "limitations",
  ], "ResearchBundle");
  if (body.schema !== RESEARCH_BUNDLE_SCHEMA) throw new TypeError("Unsupported ResearchBundle schema");
  assertId(body.workId, "workId");
  assertId(body.experimentId, "experimentId");
  assertDigest(body.contractDigest, "contractDigest");
  assertIsoDate(body.createdAt, "createdAt");

  exactKeys(body.provider, ["id", "model", "apiVersion"], "provider");
  assertId(body.provider.id, "provider.id");
  assertText(body.provider.model, "provider.model", 160);
  assertText(body.provider.apiVersion, "provider.apiVersion", 80);

  if (!Array.isArray(body.tasks) || body.tasks.length < 1 || body.tasks.length > MAX_TASKS) {
    throw new TypeError(`ResearchBundle must contain 1–${MAX_TASKS} tasks`);
  }
  if (!Array.isArray(body.sources) || body.sources.length > MAX_SOURCES) {
    throw new TypeError(`ResearchBundle supports at most ${MAX_SOURCES} sources`);
  }
  if (!Array.isArray(body.claims) || body.claims.length > MAX_CLAIMS) {
    throw new TypeError(`ResearchBundle supports at most ${MAX_CLAIMS} claims`);
  }
  if (!Array.isArray(body.proposedExperiments) || body.proposedExperiments.length > MAX_EXPERIMENTS) {
    throw new TypeError(`ResearchBundle supports at most ${MAX_EXPERIMENTS} proposed experiments`);
  }
  if (!Array.isArray(body.limitations) || body.limitations.length > 32) {
    throw new TypeError("ResearchBundle limitations must be a bounded array");
  }
  body.limitations.forEach((value, index) => assertText(value, `limitations[${index}]`, 500));

  const taskIds = body.tasks.map((task) => task?.taskId);
  taskIds.forEach((id, index) => assertId(id, `tasks[${index}].taskId`));
  assertUnique(taskIds, "task IDs");
  for (const [index, task] of body.tasks.entries()) {
    exactKeys(task, ["taskId", "role", "queryDigest", "status", "sourceIds", "claimIds", "errorCode"], `tasks[${index}]`);
    if (!ROLES.has(task.role)) throw new TypeError(`tasks[${index}].role is invalid`);
    assertDigest(task.queryDigest, `tasks[${index}].queryDigest`);
    if (!TASK_STATUSES.has(task.status)) throw new TypeError(`tasks[${index}].status is invalid`);
    if (!Array.isArray(task.sourceIds) || task.sourceIds.length > MAX_SOURCES ||
        !Array.isArray(task.claimIds) || task.claimIds.length > MAX_CLAIMS) {
      throw new TypeError(`tasks[${index}] references must be bounded arrays`);
    }
    task.sourceIds.forEach((id) => assertId(id, "task sourceId"));
    task.claimIds.forEach((id) => assertId(id, "task claimId"));
    assertUnique(task.sourceIds, "task source IDs");
    assertUnique(task.claimIds, "task claim IDs");
    if (task.errorCode !== null && (typeof task.errorCode !== "string" || !/^[A-Z0-9_]{1,64}$/.test(task.errorCode))) {
      throw new TypeError(`tasks[${index}].errorCode is invalid`);
    }
    if (task.status === "failed" && task.errorCode === null) throw new TypeError("Failed research tasks require an errorCode");
    if (task.status !== "failed" && task.errorCode !== null) throw new TypeError("Only failed research tasks may carry an errorCode");
  }

  const sourceIds = body.sources.map((source) => source?.sourceId);
  sourceIds.forEach((id, index) => assertId(id, `sources[${index}].sourceId`));
  assertUnique(sourceIds, "source IDs");
  const sourceSet = new Set(sourceIds);
  for (const [index, source] of body.sources.entries()) {
    exactKeys(source, ["sourceId", "url", "title", "domain", "retrievedAt", "contentScope", "contentDigest", "excerpt"], `sources[${index}]`);
    let url;
    try { url = new URL(source.url); } catch { throw new TypeError(`sources[${index}].url is invalid`); }
    if (url.protocol !== "https:" || url.username || url.password) throw new TypeError("Research sources must be credential-free HTTPS URLs");
    assertText(source.title, `sources[${index}].title`, 500);
    if (typeof source.domain !== "string" || source.domain.toLowerCase() !== url.hostname.toLowerCase() ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(source.domain)) {
      throw new TypeError(`sources[${index}].domain must match the source URL hostname`);
    }
    assertIsoDate(source.retrievedAt, `sources[${index}].retrievedAt`);
    if (source.contentScope !== "provider_excerpt") {
      throw new TypeError(`sources[${index}].contentScope must be provider_excerpt until full-document artifacts are supported`);
    }
    assertDigest(source.contentDigest, `sources[${index}].contentDigest`);
    assertText(source.excerpt, `sources[${index}].excerpt`, 2_000);
    if (sha256(source.excerpt) !== source.contentDigest) {
      throw new Error(`sources[${index}] excerpt digest mismatch`);
    }
  }

  const claimIds = body.claims.map((claim) => claim?.claimId);
  claimIds.forEach((id, index) => assertId(id, `claims[${index}].claimId`));
  assertUnique(claimIds, "claim IDs");
  const claimSet = new Set(claimIds);
  for (const [index, claim] of body.claims.entries()) {
    exactKeys(claim, ["claimId", "text", "status", "verificationStatus", "supportingSourceIds", "contradictingSourceIds"], `claims[${index}]`);
    assertText(claim.text, `claims[${index}].text`, 1_000);
    if (!CLAIM_STATUSES.has(claim.status)) throw new TypeError(`claims[${index}].status is invalid`);
    if (claim.verificationStatus !== "unverified") {
      throw new TypeError("Research provider claims must remain unverified until a separate adjudicator checks the sources");
    }
    for (const field of ["supportingSourceIds", "contradictingSourceIds"]) {
      if (!Array.isArray(claim[field]) || claim[field].length > MAX_SOURCES) throw new TypeError(`claims[${index}].${field} must be a bounded array`);
      claim[field].forEach((id) => {
        assertId(id, `claims[${index}].${field} entry`);
        if (!sourceSet.has(id)) throw new Error(`Claim references unknown source: ${id}`);
      });
      assertUnique(claim[field], `claims[${index}].${field}`);
    }
    if (claim.status === "supported" && claim.supportingSourceIds.length === 0) {
      throw new Error("Supported claims require at least one supporting source");
    }
    if (claim.status === "contradicted" && claim.contradictingSourceIds.length === 0) {
      throw new Error("Contradicted claims require at least one contradicting source");
    }
  }

  for (const task of body.tasks) {
    for (const id of task.sourceIds) {
      if (!sourceSet.has(id)) throw new Error(`Task references unknown source: ${id}`);
    }
    for (const id of task.claimIds) {
      if (!claimSet.has(id)) throw new Error(`Task references unknown claim: ${id}`);
    }
  }
  for (const source of body.sources) {
    if (!body.tasks.some((task) => task.sourceIds.includes(source.sourceId))) {
      throw new Error(`Source is not attributed to a research task: ${source.sourceId}`);
    }
  }
  for (const claim of body.claims) {
    const ownerTasks = body.tasks.filter((task) => task.claimIds.includes(claim.claimId));
    if (ownerTasks.length === 0) throw new Error(`Claim is not attributed to a research task: ${claim.claimId}`);
    const attributedSources = new Set(ownerTasks.flatMap((task) => task.sourceIds));
    for (const sourceId of [...claim.supportingSourceIds, ...claim.contradictingSourceIds]) {
      if (!attributedSources.has(sourceId)) {
        throw new Error(`Claim source is not part of its attributed research task: ${sourceId}`);
      }
    }
  }

  const experimentIds = body.proposedExperiments.map((experiment) => experiment?.experimentId);
  experimentIds.forEach((id, index) => assertId(id, `proposedExperiments[${index}].experimentId`));
  assertUnique(experimentIds, "proposed experiment IDs");
  for (const [index, experiment] of body.proposedExperiments.entries()) {
    exactKeys(experiment, ["experimentId", "rationale", "falsifiableOutcome", "basedOnClaimIds", "requiredEvidence"], `proposedExperiments[${index}]`);
    if (!Array.isArray(experiment.basedOnClaimIds) || experiment.basedOnClaimIds.length < 1 || experiment.basedOnClaimIds.length > MAX_CLAIMS) {
      throw new TypeError("Proposed experiments must reference 1–120 research claims");
    }
    experiment.basedOnClaimIds.forEach((id) => {
      assertId(id, "basedOnClaimIds entry");
      if (!claimSet.has(id)) throw new Error(`Proposed experiment references unknown claim: ${id}`);
    });
    assertUnique(experiment.basedOnClaimIds, "proposed experiment claim references");
    assertText(experiment.rationale, `proposedExperiments[${index}].rationale`, 1_000);
    assertText(experiment.falsifiableOutcome, `proposedExperiments[${index}].falsifiableOutcome`, 1_000);
    if (!Array.isArray(experiment.requiredEvidence) || experiment.requiredEvidence.length < 1 || experiment.requiredEvidence.length > 16) {
      throw new TypeError("Proposed experiments require 1–16 evidence requirements");
    }
    experiment.requiredEvidence.forEach((item) => assertText(item, "requiredEvidence entry", 300));
  }
  return body;
}

export function createResearchBundle(input) {
  const body = structuredClone(input);
  validateResearchBody(body);
  const digest = sha256(canonicalJson(body));
  return deepFreeze({ ...body, digest });
}

export function assertResearchBundle(bundle) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) throw new TypeError("ResearchBundle is required");
  const { digest, ...body } = bundle;
  assertDigest(digest, "ResearchBundle digest");
  validateResearchBody(body);
  if (sha256(canonicalJson(body)) !== digest) throw new Error("ResearchBundle digest mismatch");
  return true;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
