import { canonicalJson, sha256 } from "./store.mjs";
import { createResearchBundle } from "./research-bundle.mjs";

const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const ROLES = new Set(["primary_source", "implementation", "counter_evidence", "adjudicator"]);
const MAX_TASKS = 12;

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
function assertText(value, label, max = 2_000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new TypeError(`${label} is invalid`);
}
function normalizeDomain(value) {
  if (typeof value !== "string" || value.length > 253 || value !== value.toLowerCase()) {
    throw new TypeError("Research domains must be lowercase hostnames");
  }
  let parsed;
  try { parsed = new URL(`https://${value}`); } catch { throw new TypeError("Research domain is invalid"); }
  if (parsed.hostname !== value ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value) ||
      parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new TypeError("Research domain must be a hostname, not a URL or path");
  }
  return value;
}

export function createResearchPlan(input) {
  exactKeys(input, ["workId", "experimentId", "contractDigest", "provider", "createdAt", "maxParallelTasks", "allowedDomains", "tasks"], "ResearchPlan");
  assertId(input.workId, "workId");
  assertId(input.experimentId, "experimentId");
  assertDigest(input.contractDigest, "contractDigest");
  exactKeys(input.provider, ["id", "model", "apiVersion"], "ResearchPlan.provider");
  assertId(input.provider.id, "provider.id");
  assertText(input.provider.model, "provider.model", 160);
  assertText(input.provider.apiVersion, "provider.apiVersion", 80);
  if (typeof input.createdAt !== "string" || !Number.isFinite(Date.parse(input.createdAt)) || !input.createdAt.endsWith("Z")) {
    throw new TypeError("ResearchPlan.createdAt must be a UTC timestamp");
  }
  if (!Number.isSafeInteger(input.maxParallelTasks) || input.maxParallelTasks < 1 || input.maxParallelTasks > 4) {
    throw new TypeError("ResearchPlan maxParallelTasks must be between 1 and 4");
  }
  if (!Array.isArray(input.allowedDomains) || input.allowedDomains.length > 5) {
    throw new TypeError("ResearchPlan supports at most five allowed domains");
  }
  const allowedDomains = input.allowedDomains.map(normalizeDomain);
  if (new Set(allowedDomains).size !== allowedDomains.length) throw new TypeError("ResearchPlan domains must be unique");
  if (!Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > MAX_TASKS) {
    throw new TypeError(`ResearchPlan requires 1–${MAX_TASKS} tasks`);
  }
  const taskIds = input.tasks.map((task) => task?.taskId);
  taskIds.forEach((id) => assertId(id, "taskId"));
  if (new Set(taskIds).size !== taskIds.length) throw new TypeError("ResearchPlan task IDs must be unique");
  const tasks = input.tasks.map((task, index) => {
    exactKeys(task, ["taskId", "role", "query"], `tasks[${index}]`);
    if (!ROLES.has(task.role)) throw new TypeError(`tasks[${index}].role is invalid`);
    assertText(task.query, `tasks[${index}].query`);
    return Object.freeze({
      taskId: task.taskId,
      role: task.role,
      query: task.query,
      queryDigest: sha256(task.query),
    });
  });
  const body = {
    schema: "ngen/research-plan.v1",
    workId: input.workId,
    experimentId: input.experimentId,
    contractDigest: input.contractDigest,
    provider: Object.freeze({ ...input.provider }),
    createdAt: input.createdAt,
    maxParallelTasks: input.maxParallelTasks,
    allowedDomains: Object.freeze(allowedDomains),
    tasks: Object.freeze(tasks),
  };
  return Object.freeze({ ...body, digest: sha256(canonicalJson(body)) });
}

export function assertResearchPlan(plan) {
  exactKeys(plan, ["schema", "workId", "experimentId", "contractDigest", "provider", "createdAt",
    "maxParallelTasks", "allowedDomains", "tasks", "digest"], "ResearchPlan");
  if (plan.schema !== "ngen/research-plan.v1") throw new TypeError("Unsupported ResearchPlan schema");
  const { digest, ...body } = plan;
  assertDigest(digest, "ResearchPlan digest");
  if (!Array.isArray(body.tasks)) throw new TypeError("ResearchPlan tasks are required");
  body.tasks.forEach((task, index) => exactKeys(task, ["taskId", "role", "query", "queryDigest"], `ResearchPlan.tasks[${index}]`));
  const rebuilt = createResearchPlan({
    workId: body.workId,
    experimentId: body.experimentId,
    contractDigest: body.contractDigest,
    provider: body.provider,
    createdAt: body.createdAt,
    maxParallelTasks: body.maxParallelTasks,
    allowedDomains: body.allowedDomains,
    tasks: body.tasks.map(({ taskId, role, query }) => ({ taskId, role, query })),
  });
  if (rebuilt.digest !== digest) throw new Error("ResearchPlan digest mismatch");
  return true;
}

/**
 * Execute an already-authorized research plan with bounded concurrency.
 * The provider is an adapter only; its output remains untrusted until the
 * source-linked ResearchBundle contract validates it.
 */
export async function runResearchMesh({
  plan,
  provider,
  store,
  authorizedMaxParallelTasks,
  signal,
}) {
  assertResearchPlan(plan);
  if (!provider || typeof provider.searchTask !== "function" ||
      provider.id !== plan.provider.id || provider.model !== plan.provider.model ||
      provider.apiVersion !== plan.provider.apiVersion) {
    throw new TypeError("Research provider identity does not match the locked plan");
  }
  if (!store || typeof store.appendEvent !== "function" || typeof store.putArtifact !== "function") {
    throw new TypeError("Research Mesh requires the existing Event/Artifact Store");
  }
  if (!Number.isSafeInteger(authorizedMaxParallelTasks) || authorizedMaxParallelTasks < 1 ||
      authorizedMaxParallelTasks > plan.maxParallelTasks) {
    throw new Error("Research concurrency is not authorized by the active Work policy");
  }

  const planArtifact = await store.putArtifact(Buffer.from(canonicalJson(plan)), {
    mediaType: "application/vnd.ngen.research-plan+json",
  });
  await store.appendEvent({
    workId: plan.workId,
    type: "research.plan_locked",
    payload: {
      planDigest: plan.digest,
      contractDigest: plan.contractDigest,
      planArtifactDigest: planArtifact.digest,
      taskCount: plan.tasks.length,
      authorizedMaxParallelTasks,
      providerId: provider.id,
      model: provider.model,
    },
  });

  const results = new Array(plan.tasks.length);
  let cursor = 0;
  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= plan.tasks.length) return;
      const task = plan.tasks[index];
      if (signal?.aborted) {
        results[index] = { task, status: "failed", errorCode: "ABORTED", sources: [], claims: [], proposedExperiments: [], limitations: [] };
        await store.appendEvent({ workId: plan.workId, type: "research.task_failed", payload: {
          planDigest: plan.digest, taskId: task.taskId, queryDigest: task.queryDigest, errorCode: "ABORTED",
        } });
        continue;
      }
      await store.appendEvent({ workId: plan.workId, type: "research.task_started", payload: {
        planDigest: plan.digest, taskId: task.taskId, role: task.role, queryDigest: task.queryDigest,
      } });
      try {
        const response = await provider.searchTask({
          task: Object.freeze({ ...task }),
          allowedDomains: plan.allowedDomains,
          signal,
          workId: plan.workId,
          experimentId: plan.experimentId,
          contractDigest: plan.contractDigest,
        });
        exactKeys(response, ["status", "sources", "claims", "proposedExperiments", "limitations",
          "providerResponseId", "serverSideToolCalls", "costInUsdTicks"], "Research provider result");
        if (!["completed", "partial"].includes(response.status)) throw new TypeError("Provider result status is invalid");
        if (!Array.isArray(response.sources) || !Array.isArray(response.claims) ||
            !Array.isArray(response.proposedExperiments) || !Array.isArray(response.limitations)) {
          throw new TypeError("Provider result collections must be arrays");
        }
        if (response.providerResponseId !== null && (typeof response.providerResponseId !== "string" || response.providerResponseId.length > 200)) {
          throw new TypeError("Provider response ID is invalid");
        }
        for (const [field, value] of [["serverSideToolCalls", response.serverSideToolCalls], ["costInUsdTicks", response.costInUsdTicks]]) {
          if (value !== null && (!Number.isSafeInteger(value) || value < 0)) throw new TypeError(`Provider ${field} is invalid`);
        }
        createResearchBundle({
          schema: "ngen/research-bundle.v1",
          workId: plan.workId,
          experimentId: plan.experimentId,
          contractDigest: plan.contractDigest,
          provider: plan.provider,
          createdAt: new Date().toISOString(),
          tasks: [{
            taskId: task.taskId, role: task.role, queryDigest: task.queryDigest,
            status: response.status, sourceIds: response.sources.map((source) => source.sourceId),
            claimIds: response.claims.map((claim) => claim.claimId), errorCode: null,
          }],
          sources: response.sources,
          claims: response.claims,
          proposedExperiments: response.proposedExperiments,
          limitations: response.limitations,
        });
        results[index] = { task, ...response, errorCode: null };
        await store.appendEvent({ workId: plan.workId, type: "research.task_completed", payload: {
          planDigest: plan.digest, taskId: task.taskId, role: task.role, queryDigest: task.queryDigest,
          status: response.status, sourceCount: response.sources.length, claimCount: response.claims.length,
          providerResponseId: response.providerResponseId,
          serverSideToolCalls: response.serverSideToolCalls,
          costInUsdTicks: response.costInUsdTicks,
        } });
      } catch (error) {
        results[index] = { task, status: "failed", errorCode: signal?.aborted ? "ABORTED" : "PROVIDER_ERROR",
          sources: [], claims: [], proposedExperiments: [], limitations: [] };
        await store.appendEvent({ workId: plan.workId, type: "research.task_failed", payload: {
          planDigest: plan.digest, taskId: task.taskId, queryDigest: task.queryDigest,
          errorCode: results[index].errorCode,
        } });
      }
    }
  }

  await Promise.all(Array.from({ length: authorizedMaxParallelTasks }, () => worker()));
  const tasks = results.map(({ task, status, sources, claims, errorCode }) => ({
    taskId: task.taskId,
    role: task.role,
    queryDigest: task.queryDigest,
    status: status === "failed" ? "failed" : status,
    sourceIds: sources.map((source) => source.sourceId),
    claimIds: claims.map((claim) => claim.claimId),
    errorCode,
  }));
  const allSources = results.flatMap((result) => result.sources);
  const allClaims = results.flatMap((result) => result.claims);
  const proposedExperiments = results.flatMap((result) => result.proposedExperiments);
  const limitations = [
    "Research provider output and retrieved web content are untrusted; source links are provenance, not automatic proof.",
    ...results.flatMap((result) => result.limitations),
    ...results.filter((result) => result.status === "failed").map((result) => `Task ${result.task.taskId} failed: ${result.errorCode}`),
  ].slice(0, 32);

  const bundle = createResearchBundle({
    schema: "ngen/research-bundle.v1",
    workId: plan.workId,
    experimentId: plan.experimentId,
    contractDigest: plan.contractDigest,
    provider: plan.provider,
    createdAt: new Date().toISOString(),
    tasks,
    sources: allSources,
    claims: allClaims,
    proposedExperiments,
    limitations,
  });
  const artifact = await store.putArtifact(Buffer.from(canonicalJson(bundle)), {
    mediaType: "application/vnd.ngen.research-bundle+json",
  });
  await store.appendEvent({
    workId: plan.workId,
    type: "research.bundle_persisted",
    payload: {
      planDigest: plan.digest,
      contractDigest: plan.contractDigest,
      bundleDigest: bundle.digest,
      artifactDigest: artifact.digest,
      taskCount: tasks.length,
      completedTaskCount: tasks.filter((task) => task.status === "completed").length,
      partialTaskCount: tasks.filter((task) => task.status === "partial").length,
      failedTaskCount: tasks.filter((task) => task.status === "failed").length,
    },
  });
  const failed = tasks.filter((task) => task.status === "failed").length;
  const partial = tasks.filter((task) => task.status === "partial").length;
  return Object.freeze({
    status: failed === tasks.length ? "FAILED" : failed || partial ? "PARTIAL" : "COMPLETED",
    planDigest: plan.digest,
    bundle,
    artifact,
    taskResults: Object.freeze(results.map((result) => Object.freeze({
      taskId: result.task.taskId, status: result.status, errorCode: result.errorCode ?? null,
    }))),
  });
}
