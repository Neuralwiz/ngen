# Adaptive Engineering Intelligence

**Status:** Architecture extension proposal; not implementation or production acceptance.
**Date:** 2026-12-19
**Parent integration:** integration/adversarial-proof-runtime-2026-12-19 (PR #32).
**Canonical runtime:** Existing Work loop, Gate, Event Journal, Artifact Store, provider and PHANTOM.

## 1. Purpose

NGEN should become an adaptive engineering system that understands a target, builds a candidate, attempts to falsify it, independently adjudicates findings, repairs verified defects, measures verifier strength and improves its strategies under controlled evaluation.

This extends the existing runtime. It is not a second agent platform.

**Central invariant:** every role in one experiment acts against the same immutable experiment identity. Every verdict derives from evidence bound to that identity. Learning may propose changes, but cannot rewrite the rules that judge those changes.

The joined capabilities are:

1. Mutation Intelligence — measure whether tests detect meaningful defects.
2. World Model Intelligence — compare specified, observed and adversarially reached states.
3. Causal Repair Intelligence — distinguish a repair that works from a repair whose causal effect is understood.
4. Failure Intelligence — remember falsified strategies without reusing stale proof.
5. Governed Evolution — evaluate new strategies against paired baselines and private holdouts before human-governed promotion.

## 2. Canonical ownership and reuse

| Concern | Existing owner | Extension |
|---|---|---|
| Work identity, permissions, leases, budgets and cancellation | kernel/loop.mjs, kernel/gate.mjs | Bind every experiment and role to the current Work, attempt and fence |
| Finding stop/adjudication | kernel/adversarial-loop.mjs, kernel/adversarial-policy.mjs, kernel/exploit-receipt.mjs | Feed verified claims into mutation and repair stages |
| Event history | Canonical Event Journal / kernel/store.mjs | Append experiment, mutation, world-model and evaluation events |
| Immutable bytes | Existing Artifact Store and R2 snapshot protocol | Store seeds, traces, state deltas, mutant patches and benchmark reports |
| Independent challenge | Independent verifier + kernel/phantom.mjs | Reconstruct the same contract and verify evidence completeness |
| Remote execution | Existing provider interface and Cloudflare Container candidate | Fresh bounded attempts; separate execution and verification trust domains |
| Research memory | Existing Work/evidence lineage | Store hypotheses and outcomes as typed evidence, not free-form authority |

Do not add another scheduler, journal, artifact namespace, generic memory database or policy authority. New capabilities are adapters and projections over these owners.

## 3. Experiment Contract: the shared spine

Every Blue build, Red campaign, mutation run, verifier replay and Mission Twin trial binds to an immutable Experiment Contract.

### 3.1 Required identity

The canonical contract contains:

- Schema and canonicalization versions.
- Work ID, experiment ID, attempt ID, lease/fence identity and parent experiment reference.
- Exact target snapshot and candidate digest.
- Requirement-set digest and acceptance-criteria digest.
- Scope and authorization digest; explicit target allowlist and network mode.
- Harness, protected test-suite, evaluator and command-registry digests.
- Execution-provider identity and pinned image digest.
- Verifier identity, trust-root version and independent image/evaluator digest.
- Deterministic seed, scenario version, clock policy and environment profile.
- Limits for probes, mutation count, rounds, wall time, CPU, memory, output, artifacts and cost.
- Role grants, protected paths and expiry/terminal-state policy.

The contract is canonicalized and hashed before any effect. Every receipt carries its digest. Any material change creates a new experiment identity; it must not silently mutate a running experiment.

### 3.2 Illustrative wire shape

Conceptual schema only; this is not a currently implemented API.

~~~json
{
  "schemaVersion": "experiment-contract/1",
  "workId": "work-id",
  "experimentId": "experiment-id",
  "attemptId": "attempt-id",
  "target": {
    "snapshotDigest": "sha256:...",
    "candidateDigest": "sha256:..."
  },
  "requirementsDigest": "sha256:...",
  "scopeDigest": "sha256:...",
  "harnessDigest": "sha256:...",
  "evaluatorDigest": "sha256:...",
  "provider": {
    "id": "provider-id",
    "imageDigest": "sha256:..."
  },
  "verifier": {
    "trustRootVersion": "root-version",
    "imageDigest": "sha256:...",
    "evaluatorDigest": "sha256:..."
  },
  "scenario": {
    "version": "scenario-set/1",
    "seed": "deterministic-seed"
  },
  "limits": {
    "maxRounds": 4,
    "maxProbes": 80,
    "maxMutants": 120,
    "maxWallSeconds": 300,
    "maxArtifactBytes": 10485760
  }
}
~~~

Production schema must use strict validation, bounded strings/arrays/numbers, explicit units, canonical serialization and unknown-field rejection. Placeholder IDs and digests are not accepted values.

### 3.3 Contract validation

Before dispatch:

1. Verify current Work is active and the lease/fence is current.
2. Verify scope is explicitly authorized and can only narrow through delegation.
3. Verify target snapshot and referenced artifacts by read-back and digest.
4. Verify command, harness, evaluator, provider and verifier identities against trusted configuration.
5. Reserve budgets before paid or remote effects.
6. Verify execution and verification grants are disjoint and attenuated.
7. Persist contract and dispatch intent to the canonical journal.
8. Only then permit provider execution.

Unknown identity, stale fence, missing artifact, budget ambiguity or unverifiable isolation blocks dispatch.

## 4. Mutation Intelligence

Mutation testing is a verifier-strength experiment. A surviving mutant is evidence of a test gap, not automatically a product defect.

### 4.1 Mutation lifecycle

1. Freeze candidate snapshot and protected test suite.
2. Generate bounded mutants in a disposable, isolated candidate copy.
3. Record each operator, target location, patch digest and parent candidate digest.
4. Reject malformed, out-of-scope or harness/verifier-touching mutants.
5. Run the unchanged trusted test suite against each mutant in a fresh attempt.
6. Classify outcomes as killed, survived, equivalent, invalid, timed out or harness failure.
7. For survivors, propose a minimal distinguishing test.
8. Require that the new test passes on the original candidate and fails on the mutant.
9. Check the test against owner requirements and a trusted oracle/property where available.
10. Preserve accepted tests as immutable regression fixtures and rerun full verification.

The mutation generator must never write the trusted harness, evaluator, policy, trust roots, journal or artifact references. The verifier must not load a model-authored verdict as evidence.

### 4.2 Mutation families

Start with bounded semantic operators:

- Boundary and comparison changes.
- State-transition omissions or substitutions.
- Ordering and idempotency changes.
- Persistence/read-back omissions.
- Retry, timeout and cancellation changes.
- Authorization and scope-check omissions.
- Error swallowing and false-success substitutions.
- Concurrency and stale-fence behavior.

Only operators with explicit applicability rules and deterministic replay are eligible.

### 4.3 Metrics

Report per requirement and mutation family:

- Eligible, killed and surviving mutants.
- Equivalent and invalid mutants.
- Harness failures and timeouts.
- Mutation score over eligible, non-equivalent mutants.
- Test-strength delta versus baseline.
- Cost and elapsed time.

Never count equivalent, invalid or harness-failure outcomes as killed. Never use one aggregate score to hide an uncovered critical requirement. A score is descriptive; acceptance remains requirement- and risk-based.

### 4.4 Harness integrity

Detect attempts to weaken the test rig, including removed/skipped assertions, broadened expectations, swallowed exceptions, disabled tests, changed runner exit semantics, protected-fixture edits and stale/model-authored evidence substitution.

Harness integrity failure blocks the experiment. It is not repairable by changing a score threshold.

## 5. World Model Intelligence

The World Model is a typed, evidence-linked model of system behavior. It is not a free-form diagram and does not become an oracle merely because it is internally consistent.

Maintain three separate projections:

1. **Specified model:** requirements, contracts, invariants and declared transitions.
2. **Observed model:** states and transitions directly observed by trusted runtime probes.
3. **Adversarial model:** additional states/transitions reached by bounded Red campaigns.

Each node and edge records provenance, target and experiment digests, capture method, sequence/time, evidence class and supporting ArtifactRefs.

### 5.1 State and transition contract

A state observation includes a stable state identifier or normalized digest, relevant state variables under redaction policy, invariant results, observation source and exact target/attempt identity.

A transition includes before/after state references, trigger/input reference, expected and observed effect, duration/frame or logical-clock context, matched idle/negative control where ambient activity could explain the effect, and independent replay status.

### 5.2 Evidence levels

Keep these outcomes non-interchangeable:

- input_observed: input delivery was recorded.
- render_observed: visual output was captured.
- state_effect_observed: a trusted state probe observed a change.
- invariant_verified: an independent evaluator checked a named invariant.
- objective_verified: the owner-defined objective was independently satisfied.

A screenshot or input event alone cannot establish gameplay, task completion or a state transition. For game/runtime targets, use game-owned probes, matched idle controls, physics/frame cadence and independent browser replay where available.

### 5.3 Model gap discovery

Compare specified, observed and adversarial projections to identify required transitions never observed, unexpected observed transitions, violated invariants, unusual reachable states, unexplored transition classes and conflicting/stale observations.

A model gap creates a hypothesis and proposed experiment. It does not silently change the requirement or prove a defect.

## 6. Causal Repair Intelligence

A repair is first evaluated as a candidate intervention. Causal attribution requires controlled comparison.

For each verified defect:

1. Preserve original reproducer and baseline candidate digest.
2. Record a typed hypothesis with supporting and contradicting evidence.
3. Identify the smallest discriminating experiment.
4. Create an isolated repair candidate with a new digest.
5. Run original reproducer and targeted tests.
6. Compare against baseline under identical environment, harness and resource policy.
7. Where safe and meaningful, run a counterfactual candidate with the proposed change omitted or altered.
8. Run impact-selected regression tests, then the complete verifier suite.
9. Record whether the repair is verified, merely correlated, inconclusive or regressive.

Do not claim causal certainty when multiple changes were bundled or a counterfactual cannot safely be evaluated. Keep hypotheses separate from findings and findings separate from root-cause conclusions.

## 7. Failure Intelligence and strategy control

Store failures as structured evidence attached to Work lineage:

- Stable normalized failure signature.
- Exact candidate, harness, provider and environment digests.
- Failure stage and classification.
- Attempt/fence and reproduction identity.
- Strategy/operator and its actual outcome.
- Supporting and contradicting hypothesis references.
- Measured progress toward acceptance criteria.
- Cost, time and remaining budget.

Policy:

- Repeated identical failure with no measured progress freezes that strategy for the current Work.
- A changed error message alone is not progress.
- A changed candidate never inherits prior verification.
- A new hypothesis requires a discriminating experiment.
- Stale, unbound, contradictory or missing evidence remains unresolved.
- Repeated stagnation, isolation uncertainty or budget exhaustion stops and reports rather than loops.

Historical failure memory may guide proposal ranking, but never grants permissions or substitutes for current evidence.

## 8. Mission Twin and strategy evolution

Evaluate Blue repair strategies, Red generators, mutation operators, verifier heuristics and provider/model choices using paired trials.

### 8.1 Paired evaluation

- Freeze baseline and candidate strategy versions.
- Run both against the same development cases, snapshots, harness, policy, toolchain and resource budgets.
- Keep a separate private/rotating holdout unavailable to strategy generation.
- Use repeated trials and deterministic seeds where the target permits.
- Report quality, safety, regression, false-positive, coverage, cost and latency metrics.
- Preserve failed and inconclusive trials.

Promotion eligibility requires meaningful holdout improvement and no forbidden regression in safety, correctness or cost limits. A single campaign win or development-only score cannot qualify.

### 8.2 Shadow learning

New strategy weights, probe priors and heuristic versions are written only to a shadow proposal store using existing evidence/artifact infrastructure.

Shadow strategies cannot change verifier trust roots, protected tests, acceptance criteria, scope, capabilities, active policy or execution provider. They cannot promote, merge or deploy themselves.

Promotion is a separate, human-governed action after provenance, baseline, holdout and safety review. The evaluator reports eligibility; it does not authorize promotion.

## 9. Portable Proof Package

A proof package is a portable, verifiable export of one completed Work/experiment lineage.

It contains the canonical Experiment Contract and schema versions; requirement/criteria digests; candidate snapshot references and digests; harness/evaluator/provider/verifier identity statements; event sequence and hash-chain material; required ArtifactRefs with byte lengths and digests; finding, repair, regression and final-verification receipts; trust-root identifiers/signature metadata; and explicit missing evidence/limitations.

The receiving verifier obtains trust roots out-of-band, verifies signatures and payload coverage, reconstructs artifacts, validates event order and independently replays required checks. Inspection and replay are separate operations.

A digest proves byte identity, not event truth. A signature proves a key signed a payload, not that the signer is trustworthy. If trust roots, artifacts, evaluator provenance or replay capability are unavailable, return INCOMPLETE/INCONCLUSIVE rather than VERIFIED.

## 10. Unified lifecycle

~~~text
OWNER REQUIREMENTS
  -> WORK + PERMIT + EXPERIMENT CONTRACT
  -> BASELINE SNAPSHOT + SPECIFIED WORLD MODEL
  -> BLUE CANDIDATE
  -> IMMUTABLE CANDIDATE SNAPSHOT
  -> RED CAMPAIGN + MUTATION AUDIT
  -> CLAIM + MINIMAL REPRODUCER
  -> IMMEDIATE EXPERIMENT STOP
  -> FRESH INDEPENDENT ADJUDICATION
       -> NOT REPRODUCED: bounded continuation if policy permits
       -> INCONCLUSIVE: quarantine and owner handoff
       -> VERIFIED FINDING: repair path
  -> BLUE REPAIR CANDIDATE
  -> ORIGINAL ATTACK AS LOCKED REGRESSION
  -> MUTATION AUDIT OF REGRESSION TEST
  -> TARGETED THEN FULL INDEPENDENT VERIFICATION
  -> PHANTOM RECONSTRUCTION / CHALLENGE
  -> MISSION TWIN DEVELOPMENT + HOLDOUT EVALUATION
  -> HUMAN-GOVERNED SHADOW STRATEGY PROMOTION
  -> PORTABLE PROOF EXPORT
~~~

All phases remain inside one Work identity and its task graph. Each remote execution is a separately fenced attempt. The canonical Gate decides whether an effect is permitted; the independent verifier decides whether criteria are satisfied; PHANTOM checks evidence structure and lineage but does not issue PASS.

## 11. Failure semantics

| Condition | Required result |
|---|---|
| Candidate violates a verified requirement | FAIL / verified finding with reproducer |
| Candidate tests pass but meaningful mutant survives | Test-gap claim; no candidate PASS until risk is resolved |
| Mutant is equivalent or invalid | Excluded from mutation score with explicit classification |
| Harness/evaluator changed or integrity check fails | HARNESS_FAILURE; quarantine |
| Provider teardown cannot be confirmed | INCONCLUSIVE; no retry/resume on stale attempt |
| Missing, stale, contradictory or unbound evidence | INCONCLUSIVE / INCOMPLETE |
| Verifier identity or trust root cannot be authenticated | INCONCLUSIVE |
| Development improves but holdout regresses | Promotion ineligible |
| Strategy changes without measurable improvement | Stagnation; freeze or stop |
| PHANTOM reconstructs a consistent journal but cannot independently replay | Reconstruction only; not VERIFIED |

## 12. Implementation sequence

### P0 — Finish and prove the current integration boundary

- Keep PR #32 draft.
- Resolve CI and review on the latest head.
- Complete durable Mission/Work permit revocation and queued-job cancellation.
- Prove real Cloudflare R2 upload/read-back/reconstruction in an approved disposable bucket.
- Prove real Container isolation, egress denial, image identity, timeout, cancellation and teardown.
- Confirm execution/verifier provenance is genuinely independent; separate classes and Dockerfiles alone are insufficient.
- Keep arbitrary external repository execution blocked until provider acceptance gates pass.

### P1 — Experiment Contract

- Define strict schema, canonicalization, digest and versioning rules.
- Bind current Work, attempt, fence, target, requirements, harness, provider, verifier and budgets.
- Add contract validation before provider dispatch.
- Add stale-contract, digest-mismatch, unknown-field, scope-expansion and budget-reservation tests.

### P2 — Mutation-first vertical slice

- Use only an NGEN-owned deterministic fixture with synthetic data and network disabled.
- Implement a small semantic mutation set.
- Prove trusted harness kills known meaningful mutants.
- Prove a surviving mutant leads to a minimal test that passes the original and fails the mutant.
- Add equivalent/invalid/harness-failure classifications and test-rig tamper tests.
- Persist exact mutant and test artifacts through the canonical Artifact Store.

### P3 — World Model adapter

- Start with one deterministic stateful fixture, then a small browser/game adapter.
- Capture input, state transition, idle control and frame/telemetry evidence separately.
- Compare specified, observed and adversarial state graphs.
- Make every model gap produce a bounded experiment proposal, not an automatic requirement change.

### P4 — Causal repair and Mission Twin

- Preserve original attack as a locked regression.
- Add typed causal hypotheses and discriminating experiments.
- Add paired baseline/candidate trials and a private holdout.
- Require safety/cost/regression constraints in addition to quality improvement.

### P5 — Governed Evolution and proof portability

- Store candidate strategies in shadow only.
- Require repeated holdout wins and explicit human approval for promotion.
- Export a portable proof package and verify it in a separate environment with out-of-band trust roots.

## 13. First complete acceptance benchmark

The first benchmark is a deterministic NGEN-owned stateful game/engineering fixture with synthetic data, no network and a small set of explicit requirements/invariants.

It must prove:

1. Experiment Contract is immutable and all roles bind to its digest.
2. Blue can modify only candidate paths.
3. Red can only observe and provide bounded inputs.
4. A deterministic Red campaign discovers a known defect.
5. A fresh independent verifier reproduces the exact claim.
6. The experiment stops and provider teardown is confirmed before repair.
7. Blue repairs the defect without modifying harness or verifier.
8. Original attack becomes a locked regression.
9. A meaningful mutant demonstrates that the regression test is sensitive.
10. A focused guard test passes the repaired candidate and fails the mutant.
11. World Model evidence distinguishes input delivery from actual state effect.
12. R2 read-back reconstructs every referenced byte and digest.
13. PHANTOM reconstructs the complete event/artifact lineage.
14. Missing receipt, stale attempt, altered artifact, surviving mutant, harness tampering or unconfirmed teardown blocks VERIFIED.
15. A candidate Red/mutation strategy is evaluated against baseline and private holdout without self-promotion.

The benchmark passes only when the full chain is reproduced from fresh attempts and required evidence survives process restart. Mock provider tests remain useful contract tests, but do not count as live isolation or production acceptance.

## 14. Explicit non-goals and safeguards

- No second scheduler, journal, artifact store or authority plane.
- No self-approval, self-merge, self-deploy or automatic trust-root rotation.
- No execution of arbitrary external repositories before isolation acceptance.
- No screenshots, model confidence, code coverage, test count or mutation score alone as proof.
- No mutation worker access to trusted evaluator/harness paths.
- No public-test-only promotion; keep private/rotating holdouts.
- No stealth, human-mimicry or evasion optimization against real third-party anti-fraud systems. Adversarial work remains defensive, synthetic or explicitly authorized.
- No automatic rewriting of owner requirements to make a candidate pass.

## 15. Completion standard

NGEN may claim a capability is implemented only when its code, tests, provider behavior and evidence meet the relevant acceptance criteria. A design document, passing contract double or model-generated explanation is not proof of live capability.

The intended outcome is not an agent that always says it succeeded. It is an engineering system that shows exactly what it attempted, what changed, what failed, what was independently reproduced, what remains unknown and why a result deserves trust.
