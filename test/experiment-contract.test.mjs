import assert from "node:assert/strict";
import test from "node:test";
import {
  createExperimentContract,
  assertExperimentContract,
  assertWorkWithinExperimentContract,
  assertResearchPlanWithinExperimentContract,
} from "../kernel/experiment-contract.mjs";
import { createResearchPlan } from "../kernel/research-mesh.mjs";
import { sha256 } from "../kernel/store.mjs";

const digest = (value) => sha256(value);
const input = () => ({
  workId: "work-contract",
  experimentId: "experiment-contract",
  targetDigest: digest("target-snapshot"),
  scope: {
    allowedPaths: ["src", "test"],
    allowedDomains: ["docs.example.com", "github.com"],
    executionCommandIds: ["ngen.node-tests", "ngen.syntax-check"],
    verificationCommandIds: ["ngen.verify-node-tests"],
  },
  providers: {
    researchProviderId: "xai.responses.web_search",
    executionProviderId: "cloudflare.do-container",
    verificationProviderId: "cloudflare.verification-container",
  },
  budgets: {
    maxResearchTasks: 8,
    maxParallelResearchTasks: 3,
    maxExecutionAttempts: 5,
    maxDurationMs: 90_000,
    maxOutputBytes: 65_536,
  },
  holdout: { baselineId: "baseline-1", candidateId: "candidate-1", holdoutId: "holdout-1" },
  stopConditions: {
    stopOnScopeViolation: true,
    stopOnIsolationFailure: true,
    stopOnUnknownTeardown: true,
    maxRepeatedFailures: 3,
  },
  createdAt: "2026-12-19T00:00:00.000Z",
});
const work = (contract) => ({
  id: contract.workId,
  experimentId: contract.experimentId,
  experimentContractDigest: contract.digest,
  targetDigest: contract.targetDigest,
  allowedPaths: ["src"],
  observePaths: ["src/index.mjs"],
  executionCommandIds: ["ngen.node-tests"],
  verificationCommandIds: ["ngen.verify-node-tests"],
});
const plan = (contract) => createResearchPlan({
  workId: contract.workId,
  experimentId: contract.experimentId,
  contractDigest: contract.digest,
  provider: { id: contract.providers.researchProviderId, model: "grok-4.7", apiVersion: "responses.v1" },
  createdAt: "2026-12-19T00:00:00.000Z",
  maxParallelTasks: 2,
  allowedDomains: ["docs.example.com"],
  tasks: [{ taskId: "primary", role: "primary_source", query: "Find the primary API specification" }],
});

test("creates a canonical immutable contract binding Work, target, providers, scope and budgets", () => {
  const contract = createExperimentContract(input());
  assert.equal(assertExperimentContract(contract), true);
  assert.match(contract.digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.isFrozen(contract.scope.allowedPaths), true);
  assert.deepEqual(contract.scope.allowedPaths, ["src", "test"]);
});

test("rejects contract digest tampering and unknown authority fields", () => {
  const contract = createExperimentContract(input());
  assert.throws(() => assertExperimentContract({ ...contract, targetDigest: digest("other") }), /digest mismatch/i);
  const invalid = input();
  invalid.scope.arbitraryShell = true;
  assert.throws(() => createExperimentContract(invalid), /invalid schema/i);
});

test("requires distinct execution and verification trust providers and fail-closed stop conditions", () => {
  const same = input();
  same.providers.verificationProviderId = same.providers.executionProviderId;
  assert.throws(() => createExperimentContract(same), /distinct execution and verification/i);
  const unsafe = input();
  unsafe.stopConditions.stopOnUnknownTeardown = false;
  assert.throws(() => createExperimentContract(unsafe), /must be true/i);
});

test("rejects path traversal, wildcard domains and duplicate scope grants", () => {
  for (const badPath of ["../secret", "/etc/passwd", "src/../secret", "src\\secret"]) {
    const invalid = input();
    invalid.scope.allowedPaths = [badPath];
    assert.throws(() => createExperimentContract(invalid), /normalized relative paths/i);
  }
  const wildcard = input();
  wildcard.scope.allowedDomains = ["*.example.com"];
  assert.throws(() => createExperimentContract(wildcard), /lowercase hostnames/i);
  const duplicate = input();
  duplicate.scope.allowedPaths = ["src", "src"];
  assert.throws(() => createExperimentContract(duplicate), /unique/i);
});

test("Work and ResearchPlan cannot widen the immutable Experiment Contract", () => {
  const contract = createExperimentContract(input());
  assert.equal(assertWorkWithinExperimentContract(work(contract), contract), true);
  assert.equal(assertResearchPlanWithinExperimentContract(plan(contract), contract), true);
  assert.throws(() => assertWorkWithinExperimentContract({
    ...work(contract), allowedPaths: ["src", "secrets"],
  }, contract), /exceed the Experiment Contract scope/i);
  assert.throws(() => assertWorkWithinExperimentContract({
    ...work(contract), observePaths: ["secrets/token.txt"],
  }, contract), /observation paths exceed/i);
  assert.throws(() => assertResearchPlanWithinExperimentContract({
    ...plan(contract), allowedDomains: ["attacker.example.com"],
  }, contract), /domains exceed/i);
  assert.throws(() => assertResearchPlanWithinExperimentContract({
    ...plan(contract), maxParallelTasks: 4,
  }, contract), /research budget/i);
});
