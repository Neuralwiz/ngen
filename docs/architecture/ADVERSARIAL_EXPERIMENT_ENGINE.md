# Adversarial Experiment Engine

Status: architecture plan / implementation in progress
Canonical owner: NGEN Work + execution gate
Journal: existing hash-chained Work Event Store
Artifacts: existing Artifact Store with R2-backed read-back verification

## Purpose

Turn Blue/Red iteration into one bounded, independently verified experiment lifecycle. The system must prove what ran, against which immutable candidate and authorized scope, what failed, whether the failure was independently reproduced, whether execution was actually stopped, and whether a repair survives the original regression.

This is not a multi-agent voting system. A model's confidence, a second model's agreement, a screenshot, or a SHA-256 digest alone never establishes correctness.

## Non-negotiable invariants

1. One stable Work ID and one Experiment ID bind every candidate, probe, receipt, adjudication, stop, repair, and regression.
2. The target digest, harness digest, command-registry digest, scope digest, budgets, deadline, and allowed capabilities are locked before execution.
3. Blue may change candidate code/configuration only. It cannot change the harness, command registry, verifier, policy, trust roots, or evidence validator.
4. Red may control probe inputs, timing, stress patterns, and permitted observations only. It cannot write candidate files, alter the test rig, or access verifier secrets.
5. Red and verifier run in distinct execution attempts and trust domains. Verification-provider identity must differ from Red/execution-provider identity.
6. All untrusted execution is network-denied and credential-denied by default, with bounded CPU/time/output/artifact budgets and a fixed authorized target scope.
7. A Red claim immediately pauses Red execution. It does not itself establish a finding.
8. No verifier run begins until the Red provider confirms container teardown. An unconfirmed teardown is an isolation failure and makes the result inconclusive.
9. Only a trusted verifier adapter can authenticate an adjudication receipt. The verifier must inspect artifact bytes and independently reproduce the claimed behavior.
10. A verified finding causes immediate terminal experiment stop and run-permit revocation. No further Red probe may start.
11. Resume after a non-finding requires an authenticated, claim-bound adjudication, durable journal evidence, and a fresh fenced execution attempt.
12. A verified finding is unresolved until a separate regression verifier passes the original attack sequence against the repaired target digest.
13. Missing evidence, unavailable providers, stale leases, unknown outcomes, timeouts, truncated output, and incomplete teardown are never PASS.
14. Stop and cancellation operations are idempotent and fenced by Work ID, attempt ID, execution-attempt number, and provider identity.
15. PHANTOM independently reconstructs the lifecycle from the canonical journal and artifact references. It does not trust a controller's summary.

## Canonical lifecycle

`INTAKE -> BLUE_CANDIDATE -> CANDIDATE_LOCKED -> RED_PROBE -> CLAIM_OR_BUDGET_STOP`

A claim branches to:

`RED_PAUSED -> RED_TEARDOWN_CONFIRMED -> INDEPENDENT_ADJUDICATION`

Adjudication outcomes:

- `verified_finding`: `TERMINAL_STOP -> BLUE_REPAIR -> REGRESSION -> PHANTOM`
- `false_positive` or `not_reproduced`: `DURABLE_RESUME_AUTHORIZATION -> FRESH_RED_ATTEMPT`
- `inconclusive`: `TERMINAL_STOP -> OWNER_REVIEW`

Any scope violation, isolation failure, emergency stop, exhausted budget, round limit, or stagnation limit is terminal. A scope violation or isolation failure stops the whole Work, not merely the current probe.

## Canonical contracts

### Experiment Contract

Must bind:
- `workId`, `experimentId`
- `targetDigest`, `harnessDigest`, `commandRegistryDigest`, `scopeDigest`
- execution and verification provider identities / image digests
- explicit authorized target and network policy
- max rounds, probes, time, output bytes, artifact bytes, and retry budget
- immutable policy version and verifier version

No implicit scope expansion or unbounded model-generated commands.

### ExploitReceipt

The existing `ngen.exploit-receipt.v1` is the canonical Red claim artifact. It should include:
- exact candidate and harness identity
- attack-sequence artifact
- before/after state artifacts
- runtime/telemetry evidence
- screenshot/video references when applicable
- observed failure classification and bounded error details
- Red run, producer, provider and trust-domain identity
- timestamps and canonical evidence digest

Every ArtifactRef must be uploaded, read back, byte-length checked, and SHA-256 checked before a claim can advance.

### AdjudicationReceipt

Must bind the exact ExploitReceipt digest, claim ID, Work/Experiment IDs, target and scope digests, verifier run/provider/trust domain, reproduction outcome, and independently captured evidence. The verifier adapter authenticates the receipt; fields supplied by the model are untrusted.

### Stop receipt

A stop request is not a stop. A terminal stop is accepted only with:
- matching fenced Work/attempt identity
- permit revocation acknowledged
- provider cancellation acknowledgement
- container teardown confirmation
- durable stop-enforcement event

If the provider cannot confirm teardown, record `INCONCLUSIVE`, quarantine the attempt, and prohibit resume.

### Regression receipt

Must bind:
- original claim and original attack-sequence digest
- repaired candidate digest
- unchanged trusted harness and verifier digests
- fresh independent regression run and trust domain
- PASS evidence, runtime state and artifact read-back receipts

A regression receipt cannot be generated by Blue or by the same runtime that applied the repair.

## Role capabilities

| Capability | Blue | Red | Independent verifier |
|---|---:|---:|---:|
| Read locked candidate | yes | yes | yes |
| Modify candidate code/config | yes | no | no |
| Choose probe inputs/timing | no | yes | controlled replay only |
| Modify harness/registry/policy | no | no | no |
| Access verifier secrets | no | no | trusted adapter only |
| Declare a finding | no | claim only | adjudicates |
| Authorize resume | no | no | trusted policy + gate |
| Mark regression PASS | no | no | regression verifier |

The verifier is not a second Red agent and must not share Red's provider identity, mutable workspace, credentials, or process.

## Integration strategy

Do not create a second Work engine, second journal, or parallel artifact ledger. Integrate the adversarial lifecycle into the existing `kernel/loop.mjs`, `kernel/gate.mjs`, `kernel/store.mjs`, `kernel/exploit-receipt.mjs`, and `kernel/phantom.mjs`.

The current `kernel/adversarial-loop.mjs` is a first lifecycle controller. It must remain an orchestration adapter over the canonical gate and stores, not become an alternate scheduler.

The next integration work is to add an explicit, locked adversarial experiment contract and a bounded Red-probe adapter to the existing Work lifecycle. Red must receive an immutable candidate snapshot and structured probe-input channel; it must not receive repository write capability. The verifier gets a separate provider and allowlisted replay commands.

## Required test gates

### Contract and isolation
- exact-schema rejection and digest tampering
- candidate/harness/registry/scope digest mismatch
- Blue write attempt against harness/validator rejected
- Red write attempt rejected
- network and credential denial verified at provider boundary
- cross-Work and stale-attempt fencing rejected

### Adversarial gameplay / runtime
- corner clipping, high-frequency input, input queue saturation
- state-machine spam, camera lock, stuck geometry, deadlock/infinite loop
- FPS collapse, physics stall, invisible or missing player, invalid state transitions
- telemetry gaps, delayed and jittered inputs, phase-shifted patterns
- false-positive challenge cases where the harness itself is faulty

These are generated from the target's observed mechanics and contracts, not hardcoded to one game genre.

### Evidence and adjudication
- artifact upload/readback/reconstruction byte-for-byte
- claim cannot advance with missing or mismatched artifacts
- verifier must reproduce the failure from the saved attack sequence
- false-positive and not-reproduced outcomes require authenticated verifier receipts
- same producer, run, provider or trust domain cannot self-verify

### Stop, resume and recovery
- stop racing with new claim, heartbeat, result and artifact upload
- queued and running jobs cancelled
- permit revocation and container teardown
- cancellation timeout -> quarantine + INCONCLUSIVE
- duplicate stop is idempotent
- no retry/resume after terminal stop
- non-finding resume requires durable authorization and a fresh fenced attempt
- crash between authorization and resume is recoverable without implicit resume

### Repair and completion
- original exploit sequence becomes immutable regression input
- repaired target digest differs from vulnerable candidate
- regression verifier runs independently
- PHANTOM rejects missing, duplicated, reordered or mismatched lifecycle events
- unresolved verified finding always blocks completion

## Delivery phases

1. **Finish and stabilize current proof/stop lifecycle.** Resolve CI, test real gate/provider behavior, and ensure journal persistence is required before verifier or resume.
2. **Bind stop to provider fencing.** Make cancellation, permit revocation, queued-job rejection, process teardown, and retry prevention one tested operation.
3. **Integrate into existing Work loop.** Add locked Experiment Contract and Red-probe capability without widening Blue/Red write access.
4. **Complete R2 evidence chain.** Upload -> readback -> reconstruct -> verify digests for every artifact class.
5. **Build independent verifier and regression lane.** Separate provider, immutable replay, authenticated adjudication and regression receipts.
6. **Enable bounded adaptive Red generation.** Derive probes from target observations and prior evidence; hard cap every dimension and stop on stagnation.
7. **PHANTOM completion gate.** Only a fully reconciled lifecycle can be reported complete.

## Current implementation boundary

Implemented on the integration branch: adversarial stop policy, claim/adjudication binding, ExploitReceipt artifacts, PHANTOM lifecycle reconstruction, an initial pause/verify/stop controller, and focused lifecycle tests.

Not yet proven end-to-end: production Work-loop integration, a real Red input/probe adapter, provider-level permit revocation across every queued/running operation, crash-safe resume handshake, a full independent replay verifier, and final-candidate regression execution.

No production deployment or automatic merge is authorized by this document.
