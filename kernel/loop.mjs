import { createHash } from "node:crypto";
import { canonicalJson } from "./store.mjs";
import { verifyWork } from "./verify.mjs";
import { reconcileWork } from "./reconcile.mjs";
import { createExecutionProvenance } from "./provenance.mjs";
import { createPhantomObserver } from "./phantom.mjs";
import { createAdversarialFindingController } from "./adversarial-loop.mjs";
import { assertExploitReceipt } from "./exploit-receipt.mjs";
import { assertResearchPlan, runResearchMesh } from "./research-mesh.mjs";
import { assertResearchBundle } from "./research-bundle.mjs";
import {
  assertExperimentContract,
  assertResearchPlanWithinExperimentContract,
  assertWorkWithinExperimentContract,
} from "./experiment-contract.mjs";
import {
  recordSpatialObservation,
  buildSpatialHeatmap,
  recordPerformanceSample,
  buildPerformanceHeatmap,
} from "./reality-maps.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const STATES = Object.freeze(["INTAKE", "RESEARCH", "OBSERVE", "DECIDE", "GATE_EXECUTE", "VERIFY", "COMMIT_OR_ROLLBACK"]);

function assertOnlyKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) throw new TypeError(`${label} contains unsupported fields: ${unexpected.join(", ")}`);
}

function assertWork(work) {
  if (!work || typeof work.id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(work.id)) {
    throw new TypeError("Work requires a stable, safe id");
  }
  if (typeof work.goal !== "string" || !work.goal.trim() || work.goal.length > 2_000) throw new TypeError("Work goal must be 1–2,000 characters");
  if (!Array.isArray(work.allowedPaths) || work.allowedPaths.length === 0 || work.allowedPaths.length > 32) throw new TypeError("Work must declare 1–32 allowed paths");
  if (work.readOnlyPaths !== undefined &&
      (!Array.isArray(work.readOnlyPaths) || work.readOnlyPaths.length > 32 ||
       !work.readOnlyPaths.every((item) => typeof item === "string"))) {
    throw new TypeError("Work readOnlyPaths must be a bounded path array");
  }
  if (!Array.isArray(work.observePaths) || work.observePaths.length === 0 || work.observePaths.length > 32) {
    throw new TypeError("Work must declare 1–32 exact files to observe");
  }
  if (!Array.isArray(work.verificationCommandIds) || work.verificationCommandIds.length === 0 || work.verificationCommandIds.length > 16 ||
      !work.verificationCommandIds.every((id) => typeof id === "string") || new Set(work.verificationCommandIds).size !== work.verificationCommandIds.length) {
    throw new TypeError("Verification commands must be locked before DECIDE");
  }
  if (work.sourceProvenance !== undefined && work.sourceProvenance !== null) {
    const source = work.sourceProvenance;
    if (source?.kind === "github") {
      assertOnlyKeys(source, ["kind", "owner", "repo", "ref", "commitSha", "treeSha", "sourceDigest"], "Work.sourceProvenance");
      if (typeof source.owner !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(source.owner) ||
          typeof source.repo !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(source.repo) ||
          typeof source.ref !== "string" || !source.ref || source.ref.length > 256 ||
          !/^[a-f0-9]{40}$/.test(source.commitSha ?? "") ||
          !/^[a-f0-9]{40}$/.test(source.treeSha ?? "") ||
          !/^[a-f0-9]{64}$/.test(source.sourceDigest ?? "")) {
        throw new TypeError("GitHub source provenance must bind owner, repository, ref, commit, tree and source digest");
      }
    } else if (source?.kind === "synthetic-security-fixture") {
      assertOnlyKeys(source, ["kind", "fixtureId", "target"], "Work.sourceProvenance");
      if (typeof source.fixtureId !== "string" || !/^[a-z0-9-]{1,64}$/.test(source.fixtureId) ||
          typeof source.target !== "string" || !source.target || source.target.length > 128) {
        throw new TypeError("Synthetic fixture provenance must bind a fixture ID and target");
      }
    } else {
      throw new TypeError("Work source provenance kind is not supported");
    }
  }
  if (work.executionCommandIds !== undefined &&
      (!Array.isArray(work.executionCommandIds) || work.executionCommandIds.length > 16 ||
       !work.executionCommandIds.every((id) => typeof id === "string") || new Set(work.executionCommandIds).size !== work.executionCommandIds.length)) {
    throw new TypeError("Execution command IDs must be a bounded trusted allowlist");
  }
  if ((work.experimentId === undefined) !== (work.experimentContractDigest === undefined)) {
    throw new TypeError("Research-bound Work must provide both experimentId and experimentContractDigest");
  }
  if (work.experimentId !== undefined &&
      (typeof work.experimentId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(work.experimentId) ||
       typeof work.experimentContractDigest !== "string" || !/^[a-f0-9]{64}$/.test(work.experimentContractDigest))) {
    throw new TypeError("Research-bound Work requires a stable experiment ID and SHA-256 contract digest");
  }
}


export function createBootstrapLoop({
  store, gate, worldObserver = null, agentCollective = null, observeWorld = null,
  maxAttempts = 3, maxDecisions = 6, maxObservedBytes = 1_048_576,
  hostReportedProvenance = {}, researchProvider = null, authorizeResearch = null,
  verifyFinding = null, verifyAdjudicationReceipt = null,
}) {
  if (!store || !gate) throw new TypeError("A durable store and trusted execution gate are required");
  if (observeWorld !== null && typeof observeWorld !== "function") throw new TypeError("observeWorld must be a trusted adapter function");
  for (const [name, value] of Object.entries({ maxAttempts, maxDecisions, maxObservedBytes })) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`${name} must be a positive safe integer`);
  }

  if ((verifyFinding === null) !== (verifyAdjudicationReceipt === null)) {
    throw new TypeError("Adversarial integration requires both independent finding and adjudication verifiers");
  }
  const executionProvenance = createExecutionProvenance({ hostReported: hostReportedProvenance });
  const phantomObserver = createPhantomObserver({ store });
  const adversarialController = verifyFinding === null ? null : createAdversarialFindingController({
    store, gate, verifyFinding, verifyAdjudicationReceipt,
  });

  function assertGateProviderIdentity(contract) {
    if (typeof gate.getProviderIdentities !== "function") {
      throw new Error("Execution Gate does not expose provider identity for Experiment Contract verification");
    }
    const actual = gate.getProviderIdentities();
    if (actual?.execution !== contract.providers.executionProviderId ||
        actual?.verification !== contract.providers.verificationProviderId) {
      throw new Error("Execution or verification provider identity differs from the Experiment Contract");
    }
    return true;
  }

  async function assertLockedContract(contract) {
    assertExperimentContract(contract);
    assertGateProviderIdentity(contract);
    const events = await store.readEvents(contract.workId);
    const lock = events.find((event) => event.type === "experiment.contract_locked" &&
      event.payload.contractDigest === contract.digest);
    const accepted = events.find((event) => event.type === "work.accepted" &&
      event.payload.experimentContractDigest === contract.digest);
    if (!lock || !accepted || accepted.payload.experimentContractArtifact?.digest !== lock.payload.artifactDigest) {
      throw new Error("Reality Maps require a Work-accepted, journal-locked Experiment Contract");
    }
    const bytes = await store.getArtifact({ algorithm: "sha256", digest: lock.payload.artifactDigest });
    const persisted = JSON.parse(Buffer.from(bytes).toString("utf8"));
    assertExperimentContract(persisted);
    if (persisted.digest !== contract.digest) throw new Error("Reality Map contract read-back mismatch");
    return true;
  }

  const reality = Object.freeze({
    recordSpatialObservation: async ({ contract, observation }) => {
      await assertLockedContract(contract);
      return recordSpatialObservation({ store, contract, observation });
    },
    spatialHeatmap: async (args) => {
      await assertLockedContract(args.contract);
      return buildSpatialHeatmap({ store, ...args });
    },
    recordPerformanceSample: async ({ contract, sample }) => {
      await assertLockedContract(contract);
      return recordPerformanceSample({ store, contract, sample });
    },
    performanceHeatmap: async (args) => {
      await assertLockedContract(args.contract);
      return buildPerformanceHeatmap({ store, ...args });
    },
  });

  async function research(work, plan, { contract, signal } = {}) {
    assertWork(work);
    if (!researchProvider || typeof authorizeResearch !== "function") {
      throw new Error("Research Mesh is not configured with a trusted provider and authorization policy");
    }
    assertResearchPlan(plan);
    assertExperimentContract(contract);
    assertWorkWithinExperimentContract(work, contract);
    assertResearchPlanWithinExperimentContract(plan, contract);
    assertGateProviderIdentity(contract);
    const previous = await store.readEvents(work.id);
    if (previous.length) throw new Error("Research cannot start after Work journal activity; use a new Work ID");
    const authorization = await authorizeResearch({
      work,
      contract,
      plan,
      taskCount: plan.tasks.length,
      requestedMaxParallelTasks: plan.maxParallelTasks,
      requestedAllowedDomains: plan.allowedDomains,
    });
    if (!authorization || authorization.status !== "authorized" ||
        !Number.isSafeInteger(authorization.maxParallelTasks) ||
        !Array.isArray(authorization.allowedDomains)) {
      throw new Error("Trusted policy did not authorize this research plan");
    }
    if (plan.allowedDomains.some((domain) => !authorization.allowedDomains.includes(domain))) {
      throw new Error("Research plan contains a domain outside the authorized scope");
    }
    const contractArtifact = await store.putArtifact(Buffer.from(canonicalJson(contract)), {
      mediaType: "application/vnd.ngen.experiment-contract+json",
    });
    await store.appendEvent({
      workId: work.id,
      type: "experiment.contract_locked",
      payload: {
        experimentId: contract.experimentId,
        contractDigest: contract.digest,
        targetDigest: contract.targetDigest,
        artifactDigest: contractArtifact.digest,
      },
    });
    const result = await runResearchMesh({
      plan, provider: researchProvider, store,
      authorizedMaxParallelTasks: authorization.maxParallelTasks,
      signal,
    });
    return Object.freeze({ ...result, contractArtifact });
  }

  async function handleExploitReceipt(receipt, decisionContext) {
    if (!adversarialController) {
      return Object.freeze({ status: "unavailable", verdict: "INCONCLUSIVE", stage: "configuration", reason: "Independent adversarial verifier adapters are not configured." });
    }
    assertExploitReceipt(receipt);
    if (!decisionContext || typeof decisionContext !== "object" || Array.isArray(decisionContext)) {
      throw new TypeError("A bounded adversarial decision context is required");
    }
    const events = await store.readEvents(receipt.workId);
    const acceptedEvents = events.filter((event) => event.type === "work.accepted");
    if (acceptedEvents.length !== 1 || events.some((event) =>
      ["work.completed", "work.stopped", "work.inconclusive", "work.escalated"].includes(event.type))) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "work_binding", reason: "ExploitReceipt is not attached to one active, non-terminal Work." });
    }
    const latestControlEvent = [...events].reverse().find((event) =>
      ["adversarial.stop_enforced", "adversarial.resume_authorized"].includes(event.type));
    if (latestControlEvent?.type === "adversarial.stop_enforced") {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "terminal_stop", reason: "The prior adversarial attempt has not been durably authorized to resume." });
    }
    const accepted = acceptedEvents[0].payload ?? {};
    const contractRef = accepted.experimentContractArtifact;
    const lockedEvents = events.filter((event) => event.type === "experiment.contract_locked" &&
      event.payload?.contractDigest === accepted.experimentContractDigest &&
      event.payload?.artifactDigest === contractRef?.digest);
    if (lockedEvents.length !== 1) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "contract_lock", reason: "The Experiment Contract has no unique matching journal lock." });
    }
    const lastControlIndex = events.reduce((latest, event, index) =>
      ["adversarial.stop_enforced", "adversarial.resume_authorized"].includes(event.type) ? index : latest, -1);
    const probeEvents = events.map((event, index) => ({ event, index })).filter(({ event, index }) =>
      event.type === "red.probe_started" && index > lastControlIndex &&
      index > events.indexOf(lockedEvents[0]) &&
      event.payload?.attemptId === receipt.attemptId &&
      event.payload?.redRunId === receipt.redRunId);
    if (probeEvents.length !== 1) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "probe_provenance", reason: "ExploitReceipt has no unique, current, journaled Red probe start." });
    }
    const probe = probeEvents[0].event.payload ?? {};
    if (probe.redProducerId !== receipt.redProducerId ||
        probe.redTrustDomain !== receipt.redTrustDomain ||
        probe.targetDigest !== receipt.targetDigest ||
        probe.scopeDigest !== receipt.scopeDigest ||
        probe.harnessDigest !== receipt.harnessDigest ||
        probe.commandDefinitionDigest !== receipt.commandDefinitionDigest) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "probe_provenance", reason: "ExploitReceipt differs from its journaled Red probe provenance." });
    }
    if (!contractRef) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "contract_binding", reason: "Work has no matching journal-accepted Experiment Contract artifact." });
    }
    let contract;
    try {
      const bytes = await store.getArtifact(contractRef);
      contract = JSON.parse(Buffer.from(bytes).toString("utf8"));
      assertExperimentContract(contract);
    } catch (error) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "contract_readback", reason: `Experiment Contract read-back failed: ${String(error.message ?? error)}` });
    }
    const scopeDigest = sha256(canonicalJson(contract.scope));
    if (contract.workId !== receipt.workId || contract.experimentId !== receipt.experimentId ||
        contract.targetDigest !== receipt.targetDigest || scopeDigest !== receipt.scopeDigest ||
        accepted.experimentContractDigest !== contract.digest ||
        accepted.experimentContractArtifact?.digest !== contractRef.digest) {
      return Object.freeze({ status: "inconclusive", verdict: "INCONCLUSIVE", stage: "contract_binding", reason: "ExploitReceipt identity, target or scope differs from the immutable Work contract." });
    }
    const requiredCounters = ["round", "maxRounds", "probesUsed", "maxProbes", "budgetRemaining", "repeatedFailureCount"];
    for (const key of requiredCounters) {
      if (!Number.isSafeInteger(decisionContext[key]) || decisionContext[key] < 0) {
        throw new TypeError(`Adversarial decision context requires a non-negative integer ${key}`);
      }
    }
    if (decisionContext.maxRounds < 1 || decisionContext.maxRounds > 20 ||
        decisionContext.maxProbes < 1 || decisionContext.maxProbes > 100 ||
        decisionContext.round > decisionContext.maxRounds ||
        decisionContext.probesUsed > decisionContext.maxProbes ||
        decisionContext.budgetRemaining > contract.budgets.maxDurationMs) {
      throw new Error("Adversarial decision context exceeds the locked Work budget");
    }
    return adversarialController.handleExploitReceipt(receipt, {
      ...decisionContext,
      workId: contract.workId,
      experimentId: contract.experimentId,
      targetDigest: contract.targetDigest,
      scopeDigest,
      maxRepeatedFailures: contract.stopConditions.maxRepeatedFailures,
    });
  }

  async function hasUnresolvedVerifiedFinding(workId) {
    const events = await store.readEvents(workId);
    const verified = new Set(events.filter((event) => event.type === "red.finding_adjudicated" &&
      event.payload?.status === "verified_finding").map((event) => event.payload?.claimId).filter(Boolean));
    const resolved = new Set(events.filter((event) => event.type === "red.finding_resolved")
      .map((event) => event.payload?.claimId).filter(Boolean));
    return [...verified].some((claimId) => !resolved.has(claimId));
  }

  async function transition(workId, state, payload = {}) {
    return store.appendEvent({ workId, type: "work.transition", payload: { state, ...payload } });
  }

  async function hasUnresolvedVerifiedFinding(workId) {
    const events = await store.readEvents(workId);
    const verified = new Set(events.filter((event) =>
      event.type === "red.finding_adjudicated" && event.payload?.status === "verified_finding"
    ).map((event) => event.payload?.claimId).filter(Boolean));
    const resolved = new Set(events.filter((event) => event.type === "red.finding_resolved")
      .map((event) => event.payload?.claimId).filter(Boolean));
    return [...verified].some((claimId) => !resolved.has(claimId));
  }

  async function recordDecision({ workId, attempt, decisionNumber, decision, stateSummary, recentEvidence, allowedCapabilities }) {
    const operation = decision.operation ?? {};
    const evidenceRefs = recentEvidence
      .filter((ref) => ref?.algorithm === "sha256" && /^[a-f0-9]{64}$/.test(ref.digest ?? ""))
      .map((ref) => ({ algorithm: ref.algorithm, digest: ref.digest }));
    await store.appendEvent({
      workId,
      type: "decision.recorded",
      payload: {
        attempt,
        decisionNumber,
        decisionType: decision.type,
        contextDigest: sha256(canonicalJson({ stateSummary, recentEvidence, allowedCapabilities })),
        decisionDigest: sha256(canonicalJson(decision)),
        evidenceRefs,
        worldObservationDigests: (stateSummary.worldContext?.observations ?? []).map((item) => item.evidenceDigest).filter(Boolean),
        agentTaskIds: (stateSummary.agentContext?.tasks ?? []).map((item) => item.taskId),
        proposedCapability: operation.capability ?? null,
        proposedPath: operation.path ?? null,
        commandId: operation.commandId ?? null,
        proposedContentDigest: typeof operation.content === "string"
          ? sha256(Buffer.from(operation.content, "utf8"))
          : null,
      },
    });
  }

  async function run(work, decide, { researchArtifact = null, experimentContractArtifact = null } = {}) {
    assertWork(work);
    if (typeof decide !== "function") throw new TypeError("A structured decision adapter is required");
    const previousEvents = await store.readEvents(work.id);
    const researchEvents = previousEvents.filter((event) => event.type.startsWith("research."));
    const contractEvents = previousEvents.filter((event) => event.type === "experiment.contract_locked");
    const preWorkEvents = previousEvents.filter((event) =>
      event.type.startsWith("research.") || event.type === "experiment.contract_locked");
    const nonResearchEvents = previousEvents.filter((event) => !preWorkEvents.includes(event));
    let researchBundle = null;
    let experimentContract = null;

    if (experimentContractArtifact !== null) {
      try {
        const bytes = await store.getArtifact(experimentContractArtifact);
        experimentContract = JSON.parse(Buffer.from(bytes).toString("utf8"));
        assertExperimentContract(experimentContract);
        assertWorkWithinExperimentContract(work, experimentContract);
        assertGateProviderIdentity(experimentContract);
      } catch (error) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: `Experiment Contract read-back or integrity check failed: ${String(error.message ?? error)}` };
      }
      const contractPersisted = contractEvents.some((event) =>
        event.payload.contractDigest === experimentContract.digest &&
        event.payload.artifactDigest === experimentContractArtifact.digest);
      if (!contractPersisted) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Experiment Contract is not bound to the Work journal." };
      }
    } else if (work.experimentContractDigest || contractEvents.length > 0 || researchArtifact !== null) {
      return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Work requires a read-back-verified Experiment Contract artifact." };
    }

    if (researchArtifact !== null) {
      if (!experimentContract || !/^[a-f0-9]{64}$/.test(researchArtifact.digest ?? "")) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Research artifact is not bound to a verified Experiment Contract." };
      }
      try {
        const bytes = await store.getArtifact(researchArtifact);
        researchBundle = JSON.parse(Buffer.from(bytes).toString("utf8"));
        assertResearchBundle(researchBundle);
      } catch (error) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: `ResearchBundle read-back or integrity check failed: ${String(error.message ?? error)}` };
      }
      const persisted = researchEvents.some((event) =>
        event.type === "research.bundle_persisted" &&
        event.payload.bundleDigest === researchBundle.digest &&
        event.payload.artifactDigest === researchArtifact.digest);
      if (!persisted || researchBundle.workId !== work.id ||
          researchBundle.experimentId !== work.experimentId ||
          researchBundle.contractDigest !== experimentContract.digest) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "ResearchBundle does not match the journaled Work and Experiment Contract." };
      }
      if (researchBundle.tasks.some((task) => task.status !== "completed")) {
        return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Required research is incomplete; failed or partial research cannot silently authorize execution." };
      }
    } else if (researchEvents.length > 0) {
      return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Work has prior research journal activity but no verified ResearchBundle reference was supplied." };
    }
    if (nonResearchEvents.some((event) => event.type === "work.completed")) {
      // A historical completion receipt is not proof that the workspace still
      // matches it. Reconcile current bytes and artifacts before reporting PASS.
      const reconciled = await reconcileWork({ store, gate, work });
      if (reconciled.status === "COMPLETED" && reconciled.verdict === "PASS") {
        return { ...reconciled, recovered: true };
      }
      return {
        status: "INCONCLUSIVE",
        verdict: "INCONCLUSIVE",
        recovered: true,
        reason: reconciled.reason ?? "Historical completion could not be reconciled with current workspace state.",
        reconciliation: reconciled,
        events: previousEvents,
      };
    }
    if (nonResearchEvents.length > 0) {
      return {
        status: "INCONCLUSIVE",
        verdict: "INCONCLUSIVE",
        reason: "This Work ID already has non-research journal history but no completed receipt. Explicit recovery is required; no operation was replayed.",
        events: previousEvents,
      };
    }

    const executionCommandIds = [...(work.executionCommandIds ?? [])];
    const verificationCommandIds = [...work.verificationCommandIds];
    for (const commandId of [...executionCommandIds, ...verificationCommandIds]) {
      if (!gate.hasCommand(commandId)) throw new Error(`Verification command is not trusted: ${commandId}`);
    }

    const attemptLimit = experimentContract
      ? Math.min(maxAttempts, experimentContract.budgets.maxExecutionAttempts)
      : maxAttempts;
    const workBudget = {
      ...(work.budget ?? {}),
      ...(experimentContract ? {
        maxDurationMs: experimentContract.budgets.maxDurationMs,
        maxOutputBytes: experimentContract.budgets.maxOutputBytes,
      } : {}),
    };
    const grant = await gate.beginWork({
      workId: work.id,
      allowedPaths: work.allowedPaths,
      readOnlyPaths: work.readOnlyPaths ?? [],
      commandIds: [...new Set([...executionCommandIds, ...verificationCommandIds])],
      executionCommandIds,
      verificationCommandIds,
      budget: workBudget,
    });
    let attempts = 0;
    let decisions = 0;
    let lastFailureSignature = null;
    let repeatedFailureCount = 0;
    let lastResult;
    let lastExecutionResult = null;

    try {
      await store.appendEvent({
          workId: work.id,
          type: "work.accepted",
          payload: {
            goal: work.goal,
            allowedPaths: grant.allowedPaths,
            readOnlyPaths: grant.readOnlyPaths ?? [],
            executionCommandIds,
            verificationCommandIds,
            executionProvider: grant.execution,
            verificationProvider: grant.verification,
            snapshotReadOnlyPaths: grant.snapshotReadOnlyPaths ?? [],
            protectedPaths: grant.protectedPaths ?? [],
            snapshotLimits: grant.snapshotLimits ?? {},
            sourceProvenance: work.sourceProvenance ?? null,
            budget: workBudget,
            experimentContractDigest: experimentContract?.digest ?? null,
            experimentContractArtifact: experimentContractArtifact ?? null,
            researchPlanDigest: researchEvents.find((event) => event.type === "research.plan_locked")?.payload.planDigest ?? null,
            researchBundleDigest: researchBundle?.digest ?? null,
            researchArtifact: researchArtifact ?? null,
            verificationLockedAtIntake: true,
            executionProvenance: executionProvenance.manifest,
            executionProvenanceDigest: executionProvenance.digest,
          },
        });
      await transition(work.id, "INTAKE", { goal: work.goal });
      if (researchBundle) {
        await transition(work.id, "RESEARCH", {
          status: "reused_verified_bundle",
          bundleDigest: researchBundle.digest,
          sourceCount: researchBundle.sources.length,
          claimCount: researchBundle.claims.length,
        });
      }

      while (decisions < maxDecisions && attempts < attemptLimit) {
        await transition(work.id, "OBSERVE", { attempt: attempts + 1 });
        const observed = [];
        let observedBytes = 0;
        let previewBudget = 16 * 1024;
        for (const relativePath of work.observePaths) {
          const file = await gate.read(relativePath);
          observedBytes += file.byteLength;
          if (observedBytes > maxObservedBytes) throw new Error("Observed input exceeds the Work context budget");
          const artifactRef = await store.putArtifact(file.bytes, { mediaType: "application/octet-stream" });
          const previewBytes = Math.min(8 * 1024, previewBudget, file.byteLength);
          previewBudget -= previewBytes;
          observed.push({
            path: file.path,
            sha256: file.sha256,
            byteLength: file.byteLength,
            artifactRef,
            preview: file.bytes.subarray(0, previewBytes).toString("utf8"),
            previewTruncated: file.byteLength > previewBytes,
          });
        }
        if (worldObserver?.record) {
          for (const file of observed) {
            await worldObserver.record({
              kind: "filesystem.file",
              source: "work-gate",
              subject: "file-" + sha256(file.path).slice(0, 32),
              confidence: 1,
              trust: "untrusted",
              payload: {
                path: file.path,
                sha256: file.sha256,
                byteLength: file.byteLength,
                artifactRef: file.artifactRef,
                preview: file.preview.slice(0, 512),
                previewTruncated: file.previewTruncated || file.preview.length > 512,
              },
            });
          }
        }
        if (observeWorld) {
          const worldInputs = await observeWorld({
            workId: work.id,
            goal: work.goal,
            attempt: attempts + 1,
            observedFiles: observed.map(({ preview: _preview, previewTruncated: _truncated, ...metadata }) => metadata),
          });
          if (!Array.isArray(worldInputs) || worldInputs.length > 32) {
            throw new TypeError("World observer adapter must return at most 32 observations");
          }
          if (worldInputs.length && !worldObserver?.record) {
            throw new Error("World observations were returned without a configured World Observer");
          }
          for (const input of worldInputs) await worldObserver.record(input);
        }

        await store.appendEvent({
          workId: work.id,
          type: "observation.recorded",
          payload: {
            attempt: attempts + 1,
            observedFiles: observed.map(({ preview: _preview, previewTruncated: _truncated, ...metadata }) => metadata),
          },
        });
        const worldContext = worldObserver?.contextSnapshot?.() ?? { workId: work.id, observations: [], subjectCount: 0 };
        const agentContext = agentCollective?.contextSnapshot?.() ?? { agents: [], tasks: [] };
        const stateSummary = {
          workId: work.id,
          worldContext,
          agentContext,
          goal: work.goal,
          attempt: attempts + 1,
          observedFiles: observed,
          allowedExecutionCommandIds: executionCommandIds,
          allowedVerificationCommandIds: verificationCommandIds,
          allowedPaths: grant.allowedPaths,
          readOnlyPaths: grant.readOnlyPaths ?? [],
          snapshotReadOnlyPaths: grant.snapshotReadOnlyPaths ?? [],
          protectedPaths: grant.protectedPaths ?? [],
          snapshotLimits: grant.snapshotLimits ?? {},
          sourceProvenance: work.sourceProvenance ?? null,
          previousVerdict: lastResult?.verdict ?? null,
          lastExecutionResult,
          experimentContract: experimentContract ? {
            digest: experimentContract.digest,
            targetDigest: experimentContract.targetDigest,
            scope: experimentContract.scope,
            providers: experimentContract.providers,
            budgets: experimentContract.budgets,
          } : null,
          researchContext: researchBundle ? {
            trustBoundary: "untrusted_source_derived_context_not_authority",
            bundleDigest: researchBundle.digest,
            sources: researchBundle.sources,
            claims: researchBundle.claims,
            proposedExperiments: researchBundle.proposedExperiments,
            limitations: researchBundle.limitations,
          } : null,
        };

        await transition(work.id, "DECIDE", { decisionNumber: decisions + 1 });
        const decisionContext = {
          stateSummary,
          recentEvidence: [
            ...(lastResult?.evidenceRefs ?? []),
            ...(lastExecutionResult?.evidenceRef ? [lastExecutionResult.evidenceRef] : []),
            ...(researchArtifact ? [researchArtifact] : []),
            ...worldContext.observations.map((observation) => observation.evidenceRef).filter(Boolean),
          ],
          allowedCapabilities: [
            "fs.list",
            "fs.read",
            "fs.patch_cas",
            ...(executionCommandIds.length > 0 ? ["exec.run_allowlisted", "terminal.run"] : []),
          ],
        };
        const decision = await decide(decisionContext);
        decisions += 1;

        if (!decision || !["PLAN_UPDATE", "PROPOSE_OP", "ASK_OWNER"].includes(decision.type)) {
          throw new TypeError("Decision must be PLAN_UPDATE, PROPOSE_OP or ASK_OWNER");
        }
        if (decision.type === "PLAN_UPDATE") {
          assertOnlyKeys(decision, ["type", "summary"], "PLAN_UPDATE");
          if (decision.summary !== undefined && typeof decision.summary !== "string") throw new TypeError("PLAN_UPDATE summary must be text");
          await recordDecision({ workId: work.id, attempt: attempts + 1, decisionNumber: decisions, decision, ...decisionContext });
          await store.appendEvent({ workId: work.id, type: "plan.updated", payload: { summary: String(decision.summary ?? "").slice(0, 1000) } });
          continue;
        }
        if (decision.type === "ASK_OWNER") {
          assertOnlyKeys(decision, ["type", "reason"], "ASK_OWNER");
          if (decision.reason !== undefined && typeof decision.reason !== "string") throw new TypeError("ASK_OWNER reason must be text");
          await recordDecision({ workId: work.id, attempt: attempts + 1, decisionNumber: decisions, decision, ...decisionContext });
          await store.appendEvent({ workId: work.id, type: "work.waiting_owner", payload: { reason: String(decision.reason ?? "Owner input required").slice(0, 1000) } });
          return { status: "WAITING_OWNER", verdict: "INCONCLUSIVE", reason: decision.reason ?? "Owner input required" };
        }

        assertOnlyKeys(decision, ["type", "operation"], "PROPOSE_OP");
        const operation = decision.operation;
        await recordDecision({ workId: work.id, attempt: attempts + 1, decisionNumber: decisions, decision, ...decisionContext });
        assertOnlyKeys(operation, ["capability", "path", "expectedSha256", "content", "commandId", "mode", "maxEntries"], "PROPOSE_OP.operation");
        if (operation?.capability === "fs.list" || operation?.capability === "fs.read") {
          const listing = operation.capability === "fs.list";
          assertOnlyKeys(operation, listing ? ["capability", "path", "maxEntries"] : ["capability", "path"], listing ? "fs.list operation" : "fs.read operation");
          if (typeof operation.path !== "string" || !operation.path || (listing && (!Number.isSafeInteger(operation.maxEntries) || operation.maxEntries < 1 || operation.maxEntries > 200))) throw new TypeError("Invalid filesystem discovery operation");
          gate.ensureCapacity(1);
          const idempotencyKey = sha256(canonicalJson({ workId: work.id, attempt: attempts + 1, capability: operation.capability, path: operation.path, ...(listing ? { maxEntries: operation.maxEntries } : {}) }));
          await store.appendEvent({ workId: work.id, type: "operation.started", payload: { idempotencyKey, capability: operation.capability, path: operation.path, ...(listing ? { maxEntries: operation.maxEntries } : {}) } });
          try {
            const result = listing ? await gate.list(operation.path, { maxEntries: operation.maxEntries }) : await gate.read(operation.path);
            let evidenceRef;
            let evidenceDigest;
            let preview;
            let byteLength;
            if (listing) {
              const serialized = JSON.stringify({ schemaVersion: "ngen.filesystem-list.v1", workId: work.id, ...result });
              evidenceDigest = sha256(serialized);
              byteLength = Buffer.byteLength(serialized);
              evidenceRef = await store.putArtifact(serialized, { mediaType: "application/vnd.ngen.filesystem-list+json" });
              preview = serialized.slice(0, 8_000);
            } else {
              evidenceDigest = result.sha256;
              byteLength = result.byteLength;
              evidenceRef = await store.putArtifact(result.bytes, { mediaType: "application/octet-stream" });
              try { preview = new TextDecoder("utf-8", { fatal: true }).decode(result.bytes).slice(0, 8_000); }
              catch { preview = "[Binary file: content stored as evidence; UTF-8 preview unavailable]"; }
            }
            await store.appendEvent({ workId: work.id, type: "operation.settled", payload: { idempotencyKey, capability: operation.capability, path: operation.path, outcome: "observed", evidenceRef, evidenceDigest, byteLength, ...(listing ? { entryCount: result.entries.length, truncated: result.truncated } : {}) } });
            lastExecutionResult = { capability: operation.capability, outcome: "observed", path: operation.path, preview, evidenceRef, evidenceDigest, byteLength, ...(listing ? { entryCount: result.entries.length, truncated: result.truncated } : {}) };
            if (worldObserver?.record) await worldObserver.record({ kind: listing ? "filesystem.directory" : "filesystem.file", source: "execution-gate", subject: "path-" + sha256(operation.path).slice(0, 32), confidence: 1, trust: "untrusted", payload: { capability: operation.capability, path: operation.path, evidenceRef, evidenceDigest, byteLength, preview: preview.slice(0, 512), ...(listing ? { entryCount: result.entries.length, truncated: result.truncated } : {}) } });
          } catch (error) {
            const reason = String(error?.message ?? "filesystem_observation_failed").slice(0, 500);
            await store.appendEvent({ workId: work.id, type: "operation.settled", payload: { idempotencyKey, capability: operation.capability, path: operation.path, outcome: "inconclusive", error: reason } });
            lastExecutionResult = { capability: operation.capability, outcome: "inconclusive", path: operation.path, error: reason };
          }
          attempts += 1;
          continue;
        }
        if (operation?.capability === "exec.run_allowlisted" || operation?.capability === "terminal.run") {
          const terminal = operation.capability === "terminal.run";
          assertOnlyKeys(operation, terminal ? ["capability", "commandId", "mode"] : ["capability", "commandId"],
            terminal ? "terminal.run operation" : "exec.run_allowlisted operation");
          if (typeof operation.commandId !== "string" || !executionCommandIds.includes(operation.commandId)) {
            throw new TypeError("Execution command is not in the Work's locked execution allowlist");
          }
          if (terminal && (experimentContract &&
              !experimentContract.scope.executionCommandIds.includes(operation.commandId))) {
            throw new TypeError("Terminal command is outside the immutable Experiment Contract scope");
          }
          if (terminal && (!["inspect", "test", "replay"].includes(operation.mode) ||
              typeof gate.getCommandMode !== "function" || gate.getCommandMode(operation.commandId) !== operation.mode)) {
            throw new TypeError("Terminal mode must match the trusted command registry definition");
          }
          try {
            gate.ensureCapacity(1);
          } catch (error) {
            const reason = String(error.message ?? error).slice(0, 1000);
            await store.appendEvent({ workId: work.id, type: "work.stopped", payload: { status: "WAITING_OWNER", reason, beforeEffect: true } });
            return { status: "WAITING_OWNER", verdict: "INCONCLUSIVE", reason };
          }
          const idempotencyKey = sha256(canonicalJson({
            workId: work.id,
            attempt: attempts + 1,
            capability: operation.capability,
            commandId: operation.commandId,
            ...(terminal ? { terminalMode: operation.mode } : {}),
          }));
          await transition(work.id, "GATE_EXECUTE", {
            capability: operation.capability, commandId: operation.commandId,
            ...(terminal ? { terminalMode: operation.mode } : {}),
          });
          if (terminal) {
            await store.appendEvent({
              workId: work.id,
              type: "terminal.command_started",
              payload: { idempotencyKey, mode: operation.mode, commandId: operation.commandId },
            });
          }
          await store.appendEvent({
            workId: work.id,
            type: "operation.started",
            payload: { idempotencyKey, capability: operation.capability, commandId: operation.commandId },
          });
          let result;
          try {
            result = await gate.runAllowlisted(operation.commandId);
          } catch (error) {
            const reason = String(error?.message ?? "execution_outcome_unknown").slice(0, 1_000);
            await store.appendEvent({
              workId: work.id,
              type: "operation.settled",
              payload: { idempotencyKey, capability: operation.capability, commandId: operation.commandId, outcome: "inconclusive", error: reason },
            });
            lastExecutionResult = { commandId: operation.commandId, outcome: "inconclusive", error: reason,
              ...(terminal ? { terminalMode: operation.mode } : {}) };
            if (terminal) await store.appendEvent({
              workId: work.id, type: "terminal.command_failed",
              payload: { idempotencyKey, mode: operation.mode, commandId: operation.commandId, outcome: "inconclusive" },
            });
            if (worldObserver?.record) {
              await worldObserver.record({
                kind: "terminal.command", source: "execution-gate",
                subject: "command-" + sha256(operation.commandId).slice(0, 32),
                confidence: 0.5, trust: "untrusted",
                payload: { commandId: operation.commandId, outcome: "inconclusive", error: reason },
              });
            }
            attempts += 1;
            continue;
          }
          const outcome = result.timedOut || result.spawnError || result.exitCode === null || result.outputTruncated
            ? "inconclusive"
            : result.exitCode === 0 ? "completed" : "completed_nonzero";
          // Persist the provider receipt in the hash-chained journal before the
          // optional, larger output artifact. Artifact storage failure must not
          // erase proof that the external execution already occurred.
          await store.appendEvent({
            workId: work.id,
            type: "operation.settled",
            payload: {
              idempotencyKey, capability: operation.capability, commandId: operation.commandId,
              outcome, exitCode: result.exitCode, timedOut: result.timedOut,
              spawnError: result.spawnError, outputTruncated: result.outputTruncated,
              providerIdentity: result.providerIdentity ?? null,
              providerReceipt: result.providerReceipt ?? null,
              workspaceSnapshotRef: result.workspaceSnapshotRef ?? null,
              workspaceSnapshotSha256: result.workspaceSnapshotSha256 ?? null,
              snapshotReadBackVerified: result.snapshotReadBackVerified ?? false,
            },
          });
          let evidenceRef = null;
          let evidenceError = null;
          try {
            evidenceRef = await store.putArtifact(JSON.stringify({
              schemaVersion: 1,
              workId: work.id,
              commandId: result.commandId,
              exitCode: result.exitCode,
              signal: result.signal,
              timedOut: result.timedOut,
              spawnError: result.spawnError,
              outputTruncated: result.outputTruncated,
              executionMode: result.executionMode,
              providerIdentity: result.providerIdentity ?? null,
              providerReceipt: result.providerReceipt ?? null,
              workspaceSnapshotRef: result.workspaceSnapshotRef ?? null,
              workspaceSnapshotSha256: result.workspaceSnapshotSha256 ?? null,
              snapshotReadBackVerified: result.snapshotReadBackVerified ?? false,
              stdout: result.stdout,
              stderr: result.stderr,
            }, null, 2), { mediaType: "application/vnd.ngen.execution-result+json" });
            await store.appendEvent({
              workId: work.id,
              type: "operation.evidence_stored",
              payload: { idempotencyKey, commandId: operation.commandId, evidenceRef },
            });
          } catch (error) {
            evidenceError = String(error?.message ?? "execution_evidence_storage_failed").slice(0, 1_000);
            await store.appendEvent({
              workId: work.id,
              type: "operation.evidence_failed",
              payload: { idempotencyKey, commandId: operation.commandId, error: evidenceError },
            });
          }
          if (terminal) await store.appendEvent({
            workId: work.id,
            type: "terminal.command_completed",
            payload: {
              idempotencyKey, mode: operation.mode, commandId: operation.commandId, outcome,
              exitCode: result.exitCode, evidenceRef, evidenceError,
            },
          });
          lastExecutionResult = {
            commandId: operation.commandId, outcome, exitCode: result.exitCode,
            ...(terminal ? { terminalMode: operation.mode } : {}),
            timedOut: result.timedOut, spawnError: result.spawnError,
            outputTruncated: result.outputTruncated,
            stdoutPreview: String(result.stdout ?? "").slice(0, 8_000),
            stderrPreview: String(result.stderr ?? "").slice(0, 4_000),
            ...(evidenceRef ? { evidenceRef } : {}),
            ...(evidenceError ? { evidenceError } : {}),
            workspaceSnapshotSha256: result.workspaceSnapshotSha256 ?? null,
            snapshotReadBackVerified: result.snapshotReadBackVerified ?? false,
          };
          if (worldObserver?.record) {
            await worldObserver.record({
              kind: "terminal.command", source: "execution-gate",
              subject: "command-" + sha256(operation.commandId).slice(0, 32),
              confidence: outcome === "completed" ? 1 : 0.5,
              trust: "untrusted",
              payload: {
                commandId: operation.commandId, outcome, exitCode: result.exitCode,
                timedOut: result.timedOut, spawnError: result.spawnError,
                outputTruncated: result.outputTruncated,
                evidenceRef, evidenceError,
                stdoutPreview: lastExecutionResult.stdoutPreview,
                stderrPreview: lastExecutionResult.stderrPreview,
              },
            });
          }
          attempts += 1;
          continue;
        }
        assertOnlyKeys(operation, ["capability", "path", "expectedSha256", "content"], "fs.patch_cas operation");
        if (!operation || operation.capability !== "fs.patch_cas" ||
            typeof operation.path !== "string" || typeof operation.content !== "string" ||
            !/^[a-f0-9]{64}$/.test(operation.expectedSha256 ?? "")) {
          throw new TypeError("Only a complete fs.patch_cas proposal is accepted by this bootstrap slice");
        }
        const observedFile = observed.find((file) => file.path === operation.path);
        if (!observedFile || observedFile.sha256 !== operation.expectedSha256) {
          await store.appendEvent({ workId: work.id, type: "operation.rejected", payload: { reason: "Proposal does not match the observed base digest", path: operation.path } });
          lastResult = { verdict: "FAIL", evidenceRefs: [] };
          attempts += 1;
          continue;
        }

        const before = await gate.read(operation.path);
        const beforeRef = await store.putArtifact(before.bytes, { mediaType: "application/octet-stream" });
        const proposedBytes = Buffer.from(operation.content);
        const proposedRef = await store.putArtifact(proposedBytes, { mediaType: "text/plain; charset=utf-8" });
        // Check that the patch, every locked verifier, and a read+CAS rollback fit before writing intent.
        try {
          gate.ensureCapacity(3 + verificationCommandIds.length);
        } catch (error) {
          const reason = String(error.message ?? error).slice(0, 1000);
          await store.appendEvent({ workId: work.id, type: "work.stopped", payload: { status: "WAITING_OWNER", reason, beforeEffect: true } });
          return { status: "WAITING_OWNER", verdict: "INCONCLUSIVE", reason };
        }
        const idempotencyKey = sha256(canonicalJson({
          workId: work.id,
          attempt: attempts + 1,
          path: operation.path,
          expectedSha256: operation.expectedSha256,
          proposedSha256: proposedRef.digest,
        }));

        await transition(work.id, "GATE_EXECUTE", { capability: operation.capability, path: operation.path });
        await store.appendEvent({
          workId: work.id,
          type: "operation.started",
          payload: { idempotencyKey, capability: operation.capability, path: operation.path, expectedSha256: operation.expectedSha256, proposedSha256: proposedRef.digest, beforeArtifact: beforeRef },
        });

        const applied = await gate.patchCas({
          path: operation.path,
          expectedSha256: operation.expectedSha256,
          content: proposedBytes,
        });
        if (!applied.applied) {
          await store.appendEvent({ workId: work.id, type: "operation.settled", payload: { idempotencyKey, outcome: "conflict", currentSha256: applied.currentSha256 } });
          lastResult = { verdict: "FAIL", evidenceRefs: [] };
          attempts += 1;
          continue;
        }
        await store.appendEvent({ workId: work.id, type: "operation.settled", payload: { idempotencyKey, outcome: "applied", resultSha256: applied.sha256, proposedArtifact: proposedRef } });

        await transition(work.id, "VERIFY", { targetDigest: applied.sha256 });
        try {
          lastResult = await verifyWork({
            gate,
            store,
            workId: work.id,
            commandIds: verificationCommandIds,
            targetDigest: applied.sha256,
            idempotencyKey,
          });
        } catch (error) {
          lastResult = {
            verdict: "INCONCLUSIVE",
            reason: "Verifier or evidence storage failed",
            observations: [{ outcome: "not_run", error: String(error.message ?? error) }],
            evidenceRefs: [],
          };
        }
        await store.appendEvent({
          workId: work.id,
          type: "verification.completed",
          payload: { idempotencyKey, verdict: lastResult.verdict, targetDigest: applied.sha256, evidenceRefs: lastResult.evidenceRefs },
        });
        if (worldObserver?.record) {
          await worldObserver.record({
            kind: "verification.result",
            source: "independent-verifier",
            subject: "verification-" + sha256(idempotencyKey).slice(0, 32),
            confidence: lastResult.verdict === "INCONCLUSIVE" ? 0.5 : 1,
            trust: "observed",
            payload: {
              verdict: lastResult.verdict,
              targetDigest: applied.sha256,
              evidenceRefs: lastResult.evidenceRefs ?? [],
              observationCount: lastResult.observations?.length ?? 0,
            },
          });
        }

        await transition(work.id, "COMMIT_OR_ROLLBACK", { verdict: lastResult.verdict });
        if (lastResult.verdict === "PASS") {
          // Re-observe the exact target after verification. A verifier's successful
          // command is not enough if the workspace changed before completion.
          const committedObservation = await gate.read(operation.path);
          await store.appendEvent({
            workId: work.id,
            type: "target.observed",
            payload: { idempotencyKey, path: operation.path, sha256: committedObservation.sha256 },
          });
          if (committedObservation.sha256 !== applied.sha256) {
            const reason = "Target content changed after verification; preserving the newer state and requiring owner reconciliation.";
            await store.appendEvent({ workId: work.id, type: "work.inconclusive", payload: { reason, idempotencyKey } });
            return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason, targetDigest: applied.sha256, observedDigest: committedObservation.sha256, evidenceRefs: lastResult.evidenceRefs };
          }
          if (await hasUnresolvedVerifiedFinding(work.id)) {
            const reason = "An unresolved independently verified Red finding blocks Work completion.";
            let rollback = null;
            try {
              const current = await gate.read(operation.path);
              if (current.sha256 === applied.sha256) {
                const original = await store.getArtifact(beforeRef);
                rollback = await gate.patchCas({ path: operation.path, expectedSha256: applied.sha256, content: original });
              }
            } catch {
              // Red may already have stopped/revoked the Work permit. Never
              // bypass that stop merely to perform a best-effort rollback.
            }
            if (rollback?.applied) {
              await store.appendEvent({ workId: work.id, type: "operation.rolled_back", payload: {
                idempotencyKey, restoredSha256: rollback.sha256,
                verificationVerdict: "INCONCLUSIVE", reason: "unresolved_verified_red_finding",
              } });
            }
            await store.appendEvent({ workId: work.id, type: "work.inconclusive", payload: {
              reason,
              idempotencyKey,
              rollback: rollback?.applied ? "verified" : "not_performed_or_unconfirmed",
            } });
            return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason, evidenceRefs: lastResult.evidenceRefs };
          }
          await store.appendEvent({
            workId: work.id,
            type: "work.completed",
            payload: {
              idempotencyKey,
              status: "verified",
              targetDigest: committedObservation.sha256,
              evidenceRefs: lastResult.evidenceRefs,
              executionProvenanceDigest: executionProvenance.digest,
              sourceProvenance: work.sourceProvenance ?? null,
              verificationCommandIds,
              verificationCommandCount: lastResult.observations?.length ?? 0,
              verificationCommandId: lastResult.observations?.at(-1)?.commandId ?? null,
              verificationExecutionMode: lastResult.observations?.at(-1)?.executionMode ?? "unknown",
              verificationTrustedHostReason: lastResult.observations?.at(-1)?.trustedHostReason ?? null,
              verificationProviderId: lastResult.observations?.at(-1)?.providerIdentity?.id ?? null,
              verificationProviderRuntimeDigest: lastResult.observations?.at(-1)?.providerIdentity?.runtimeDigest ?? null,
              verificationReceiptSha256: lastResult.observations?.at(-1)?.providerReceipt?.receiptSha256 ?? null,
              verificationCommandDefinitionDigest: lastResult.observations?.at(-1)?.commandDefinitionDigest ?? null,
              verificationEvidenceRefDigest: lastResult.observations?.at(-1)?.evidenceRef?.digest ?? null,
              verificationSnapshotRef: lastResult.observations?.at(-1)?.workspaceSnapshotRef ?? null,
              verificationSnapshotSha256: lastResult.observations?.at(-1)?.workspaceSnapshotSha256 ?? null,
              verificationAttemptId: lastResult.observations?.at(-1)?.attemptId ?? null,
              verificationExecutionAttempt: lastResult.observations?.at(-1)?.executionAttempt ?? null,
              verificationTargetPath: operation.path,
              verificationTargetSha256: committedObservation.sha256,
              delivery: "isolated-workspace-only; no git commit or external write",
            },
          });
          return { status: "COMPLETED", verdict: "PASS", targetDigest: committedObservation.sha256, evidenceRefs: lastResult.evidenceRefs, executionProvenanceDigest: executionProvenance.digest, attempts: attempts + 1 };
        }

        const signature = sha256(canonicalJson({
          verdict: lastResult.verdict,
          observations: lastResult.observations?.map((item) => ({ commandId: item.commandId, exitCode: item.exitCode, timedOut: item.timedOut })) ?? [],
        }));
        repeatedFailureCount = signature === lastFailureSignature ? repeatedFailureCount + 1 : 1;
        lastFailureSignature = signature;

        const verificationWasInconclusive = lastResult.verdict === "INCONCLUSIVE";
        let rollback;
        try {
          const current = await gate.read(operation.path);
          if (current.sha256 !== applied.sha256) {
            await store.appendEvent({ workId: work.id, type: "rollback.blocked", payload: { reason: "Workspace changed after patch; refusing to overwrite newer content", expectedSha256: applied.sha256, currentSha256: current.sha256 } });
            return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Rollback CAS failed; newer workspace content was preserved", evidenceRefs: lastResult.evidenceRefs };
          }
          const original = await store.getArtifact(beforeRef);
          rollback = await gate.patchCas({ path: operation.path, expectedSha256: applied.sha256, content: original });
          if (!rollback.applied) {
            return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Rollback CAS failed", evidenceRefs: lastResult.evidenceRefs };
          }
        } catch (error) {
          await store.appendEvent({ workId: work.id, type: "rollback.blocked", payload: { reason: String(error.message ?? error).slice(0, 1000) } });
          return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", reason: "Rollback could not be proven; workspace requires owner inspection", evidenceRefs: lastResult.evidenceRefs };
        }
        await store.appendEvent({
          workId: work.id,
          type: "operation.rolled_back",
          payload: { idempotencyKey, restoredSha256: rollback.sha256, failureSignature: signature, verificationVerdict: lastResult.verdict },
        });
        attempts += 1;

        if (verificationWasInconclusive) {
          await store.appendEvent({ workId: work.id, type: "work.inconclusive", payload: { reason: "Verification was inconclusive; patch was rolled back", evidenceRefs: lastResult.evidenceRefs } });
          return { status: "INCONCLUSIVE", verdict: "INCONCLUSIVE", evidenceRefs: lastResult.evidenceRefs, attempts };
        }

        const repeatedFailureLimit = experimentContract?.stopConditions.maxRepeatedFailures ?? 3;
        if (repeatedFailureCount >= repeatedFailureLimit) {
          await store.appendEvent({ workId: work.id, type: "work.escalated", payload: {
            reason: `${repeatedFailureLimit} equivalent verification failures; strategy change or owner review required`,
            failureSignature: signature, repeatedFailureLimit,
          } });
          return { status: "WAITING_OWNER", verdict: "FAIL", reason: "Repeated equivalent verification failure; owner review required", evidenceRefs: lastResult.evidenceRefs, attempts };
        }
      }

      const status = lastResult?.verdict === "FAIL" ? "FAILED" : "WAITING_OWNER";
      await store.appendEvent({ workId: work.id, type: "work.stopped", payload: {
        status, reason: "Bounded decision or attempt budget exhausted",
        attempts, attemptLimit, maxDecisions,
      } });
      return { status, verdict: lastResult?.verdict ?? "INCONCLUSIVE", evidenceRefs: lastResult?.evidenceRefs ?? [], attempts, decisions };
    } finally {
      gate.endWork();
    }
  }

  return Object.freeze({
    run,
    research,
    reality,
    adversarial: Object.freeze({ handleExploitReceipt }),
    reconcile: (work) => reconcileWork({ store, gate, work }),
    inspect: ({ workId, observedTargetDigest } = {}) =>
      phantomObserver.inspectWork({ workId, observedTargetDigest }),
    states: STATES,
  });
}
