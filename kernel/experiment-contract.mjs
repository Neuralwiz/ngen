import { canonicalJson, sha256 } from "./store.mjs";

export const EXPERIMENT_CONTRACT_SCHEMA = "ngen/experiment-contract.v1";
const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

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
function assertIsoDate(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) ||
      !Number.isFinite(Date.parse(value))) throw new TypeError(`${label} must be a UTC ISO-8601 timestamp`);
}
function unique(values, label) {
  if (new Set(values).size !== values.length) throw new TypeError(`${label} must be unique`);
}
function normalizePath(value) {
  if (typeof value !== "string" || !value || value.length > 256 || value.includes("\0") ||
      value.startsWith("/") || value.includes("\\") ||
      value.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new TypeError("Experiment scope paths must be normalized relative paths");
  }
  return value;
}
function normalizeDomain(value) {
  if (typeof value !== "string" || value !== value.toLowerCase() || !HOST.test(value)) {
    throw new TypeError("Experiment scope domains must be lowercase hostnames");
  }
  return value;
}
function normalizeIds(values, label, { min = 0, max = 32 } = {}) {
  if (!Array.isArray(values) || values.length < min || values.length > max) {
    throw new TypeError(`${label} must contain ${min}–${max} entries`);
  }
  values.forEach((value) => assertId(value, label));
  unique(values, label);
  return [...values].sort();
}

export function createExperimentContract(input) {
  exactKeys(input, [
    "workId", "experimentId", "targetDigest", "scope", "providers",
    "budgets", "holdout", "stopConditions", "createdAt",
  ], "ExperimentContract");
  assertId(input.workId, "workId");
  assertId(input.experimentId, "experimentId");
  assertDigest(input.targetDigest, "targetDigest");
  assertIsoDate(input.createdAt, "createdAt");

  exactKeys(input.scope, ["allowedPaths", "allowedDomains", "executionCommandIds", "verificationCommandIds"], "scope");
  if (!Array.isArray(input.scope.allowedPaths)) throw new TypeError("Experiment scope paths must be an array");
  const allowedPaths = input.scope.allowedPaths.map(normalizePath);
  if (allowedPaths.length < 1 || allowedPaths.length > 32) throw new TypeError("Experiment scope requires 1–32 allowed paths");
  unique(allowedPaths, "allowedPaths");
  if (!Array.isArray(input.scope.allowedDomains) || input.scope.allowedDomains.length < 1) {
    throw new TypeError("Experiment Contract must explicitly authorize at least one research domain");
  }
  const allowedDomains = input.scope.allowedDomains.map(normalizeDomain);
  if (allowedDomains.length > 5) throw new TypeError("Experiment scope allows at most five research domains");
  unique(allowedDomains, "allowedDomains");
  const executionCommandIds = normalizeIds(input.scope.executionCommandIds, "executionCommandIds", { max: 16 });
  const verificationCommandIds = normalizeIds(input.scope.verificationCommandIds, "verificationCommandIds", { min: 1, max: 16 });

  exactKeys(input.providers, ["researchProviderId", "executionProviderId", "verificationProviderId"], "providers");
  for (const [key, value] of Object.entries(input.providers)) assertId(value, `providers.${key}`);
  if (input.providers.executionProviderId === input.providers.verificationProviderId) {
    throw new Error("Experiment Contract requires distinct execution and verification providers");
  }

  exactKeys(input.budgets, [
    "maxResearchTasks", "maxParallelResearchTasks", "maxExecutionAttempts",
    "maxDurationMs", "maxOutputBytes",
  ], "budgets");
  const budgetRanges = {
    maxResearchTasks: [1, 12],
    maxParallelResearchTasks: [1, 4],
    maxExecutionAttempts: [1, 20],
    maxDurationMs: [1_000, 120_000],
    maxOutputBytes: [1_024, 65_536],
  };
  for (const [key, [min, max]] of Object.entries(budgetRanges)) {
    const value = input.budgets[key];
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new TypeError(`budgets.${key} must be between ${min} and ${max}`);
    }
  }

  exactKeys(input.holdout, ["baselineId", "candidateId", "holdoutId"], "holdout");
  const holdout = {
    baselineId: input.holdout.baselineId,
    candidateId: input.holdout.candidateId,
    holdoutId: input.holdout.holdoutId,
  };
  Object.entries(holdout).forEach(([key, value]) => assertId(value, `holdout.${key}`));
  unique(Object.values(holdout), "holdout split IDs");

  exactKeys(input.stopConditions, [
    "stopOnScopeViolation", "stopOnIsolationFailure", "stopOnUnknownTeardown", "maxRepeatedFailures",
  ], "stopConditions");
  for (const key of ["stopOnScopeViolation", "stopOnIsolationFailure", "stopOnUnknownTeardown"]) {
    if (input.stopConditions[key] !== true) throw new TypeError(`stopConditions.${key} must be true`);
  }
  if (!Number.isSafeInteger(input.stopConditions.maxRepeatedFailures) ||
      input.stopConditions.maxRepeatedFailures < 1 || input.stopConditions.maxRepeatedFailures > 10) {
    throw new TypeError("stopConditions.maxRepeatedFailures must be between 1 and 10");
  }

  const body = {
    schema: EXPERIMENT_CONTRACT_SCHEMA,
    workId: input.workId,
    experimentId: input.experimentId,
    targetDigest: input.targetDigest,
    scope: Object.freeze({
      allowedPaths: Object.freeze(allowedPaths.sort()),
      allowedDomains: Object.freeze(allowedDomains.sort()),
      executionCommandIds: Object.freeze(executionCommandIds),
      verificationCommandIds: Object.freeze(verificationCommandIds),
    }),
    providers: Object.freeze({ ...input.providers }),
    budgets: Object.freeze({ ...input.budgets }),
    holdout: Object.freeze(holdout),
    stopConditions: Object.freeze({ ...input.stopConditions }),
    createdAt: input.createdAt,
  };
  return deepFreeze({ ...body, digest: sha256(canonicalJson(body)) });
}

export function assertExperimentContract(contract) {
  exactKeys(contract, [
    "schema", "workId", "experimentId", "targetDigest", "scope", "providers",
    "budgets", "holdout", "stopConditions", "createdAt", "digest",
  ], "ExperimentContract");
  if (contract.schema !== EXPERIMENT_CONTRACT_SCHEMA) throw new TypeError("Unsupported ExperimentContract schema");
  const { digest, ...body } = contract;
  assertDigest(digest, "ExperimentContract digest");
  const rebuilt = createExperimentContract({
    workId: body.workId,
    experimentId: body.experimentId,
    targetDigest: body.targetDigest,
    scope: body.scope,
    providers: body.providers,
    budgets: body.budgets,
    holdout: body.holdout,
    stopConditions: body.stopConditions,
    createdAt: body.createdAt,
  });
  if (rebuilt.digest !== digest) throw new Error("ExperimentContract digest mismatch");
  return true;
}

export function assertWorkWithinExperimentContract(work, contract) {
  assertExperimentContract(contract);
  if (work?.id !== contract.workId || work?.experimentId !== contract.experimentId ||
      work?.experimentContractDigest !== contract.digest || work?.targetDigest !== contract.targetDigest) {
    throw new Error("Work identity or target does not match the immutable Experiment Contract");
  }
  const allowedPaths = contract.scope.allowedPaths;
  if (!Array.isArray(work.allowedPaths) || work.allowedPaths.some((value) =>
    !allowedPaths.some((scope) => value === scope || value.startsWith(`${scope}/`)))) {
    throw new Error("Work paths exceed the Experiment Contract scope");
  }
  if (!Array.isArray(work.observePaths) || work.observePaths.some((value) =>
    !allowedPaths.some((scope) => value === scope || value.startsWith(`${scope}/`)) ||
    !work.allowedPaths.some((scope) => value === scope || value.startsWith(`${scope}/`)))) {
    throw new Error("Work observation paths exceed the Experiment Contract or Work scope");
  }
  const execution = work.executionCommandIds ?? [];
  if (!Array.isArray(execution) || execution.some((value) => !contract.scope.executionCommandIds.includes(value))) {
    throw new Error("Work execution commands exceed the Experiment Contract scope");
  }
  if (!Array.isArray(work.verificationCommandIds) ||
      work.verificationCommandIds.some((value) => !contract.scope.verificationCommandIds.includes(value))) {
    throw new Error("Work verification commands exceed the Experiment Contract scope");
  }
  return true;
}

export function assertResearchPlanWithinExperimentContract(plan, contract) {
  assertExperimentContract(contract);
  if (plan?.workId !== contract.workId || plan?.experimentId !== contract.experimentId ||
      plan?.contractDigest !== contract.digest ||
      plan?.provider?.id !== contract.providers.researchProviderId) {
    throw new Error("ResearchPlan is not bound to the Experiment Contract identity or provider");
  }
  if (!Array.isArray(plan.tasks) || plan.tasks.length > contract.budgets.maxResearchTasks ||
      plan.maxParallelTasks > contract.budgets.maxParallelResearchTasks) {
    throw new Error("ResearchPlan exceeds the Experiment Contract research budget");
  }
  if (!Array.isArray(plan.allowedDomains) || plan.allowedDomains.length === 0 ||
      plan.allowedDomains.some((domain) => !contract.scope.allowedDomains.includes(domain))) {
    throw new Error("ResearchPlan domains exceed the Experiment Contract scope");
  }
  return true;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
