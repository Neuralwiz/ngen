# Project status

**Updated:** 2026-12-18  
**Stage:** Preservation, archaeology and minimum architecture refinement  
**Implementation:** Intentionally not started.

## Verified baseline
- New independent repository; no legacy code imported.
- No application runtime, secrets, database, external integrations or production deployment configured.
- Existing projects remain independent reference systems.
- Platform choices remain provisional until their ADRs are accepted.
- Architecture now defines the minimum invariant contracts and a proposed isolated Engineering vertical slice; this is design work, not an implemented or tested runtime.

## Immediate sequence
1. Preserve and verify reference repositories and critical data.
2. Continue source-level archaeology of NyaNinja, Ninja, Planka and selected projects.
3. Complete the canonical capability inventory with evidence and confidence.
4. Choose a small deterministic repository fixture and known defect for the first vertical slice.
5. Resolve only the architecture decisions required for that slice.
6. Review and accept G0/G1 and G2 before kernel implementation.

## New architecture commitments under G2 review
- Minimal invariant contracts: Work, Event, ArtifactRef, CapabilityContract and VerifyVerdict.
- Event Journal, Materialized State and Artifact Store are distinct logical responsibilities.
- Delegated grants can only attenuate; cryptographic grants still require trusted enforcement.
- Approvals bind to exact effects and parameters, not broad reusable permissions.
- Material transitions carry evidence-linked receipts.
- Deterministic verification proofs are replayable without an LLM.
- Verified successes/failures can become governed regression fixtures; promotion requires baseline, held-out and policy checks.
- First implementation proof is one isolated Engineering slice, not a universal hardcoded workflow.

## Gate status
| Gate | Evidence required | Status |
|---|---|---|
| G0 Preservation | Backup inventory, restore checks, isolation map | Not started |
| G1 Archaeology | Repository maps, component/capability inventory | In progress — preliminary only |
| G2 Minimum architecture | Minimum contracts, threat model, slice acceptance tests, required ADRs | In progress — design refined, not approved |
| G3 Kernel | Tested vertical slice, durable recovery, policy boundary and proof replay | Not started |
| G4 Intelligence | Bounded model-driven planning and adaptation | Not started |
| G5 Capabilities | Contract-compliant useful capabilities | Not started |
| G6 Reality | Benchmark, security, cost and recovery results | Not started |
| G7 Evolution | Isolated, measured, reversible improvement | Not started |

A phase is complete only when evidence is reviewed, risks are explicit and its gate is accepted.

## GitHub work tracking

The initial execution queue is tracked in:
- [#1 Preservation and isolation](https://github.com/Neuralwiz/ngen/issues/1)
- [#2 NyaNinja archaeology](https://github.com/Neuralwiz/ngen/issues/2)
- [#3 Ninja, Planka and selected-project archaeology](https://github.com/Neuralwiz/ngen/issues/3)
- [#4 Canonical capability inventory](https://github.com/Neuralwiz/ngen/issues/4)
- [#5 Benchmark and G2 decision preparation](https://github.com/Neuralwiz/ngen/issues/5)

Reference repository metadata is recorded in [REFERENCE_REPOSITORIES.md](docs/research/REFERENCE_REPOSITORIES.md). This is a scope register only; it is not evidence that the projects have been audited or backed up.

## First-pass archaeology update (2026-12-18)

- Confirmed the initial reference set and recorded repository metadata in docs/research/REFERENCE_REPOSITORIES.md.
- Inspected package manifests for NyaNinja, Ninja and Planka.
- Recorded bounded preliminary findings in docs/research/PRELIMINARY_FINDINGS.md.
- Key finding: the three projects have different Node/tooling baselines and overlapping proof, browser, evaluation and agent-related concerns. NGEN must not copy one project's package manifest or infer architecture from dependencies.
- Source-level archaeology remains open; no implementation has been accepted for reuse.


## NyaNinja core archaeology update (2026-12-18)

A second-pass source-and-test inspection has begun on the NyaNinja core. It identified strong candidates around the RunJournal, durable hydration, capability metadata, task planning, lease/fencing, checkpoints and independent verification. Their dispositions and exact source/test references are recorded in `docs/research/NYANINJA_SOURCE_TRACE.md` and the canonical `docs/research/CAPABILITY_INVENTORY.md`.

- NyaNinja main inspected at `36bbbb3ed4bcd6e3993b4502fc5fb31d478a7d7e`.
- NyaNinja production and source branches remain untouched.
- No source code has been copied into NGEN.
- This is source/test inspection, not a fresh execution of the legacy test suite.
- A focused audit branch is open for review: `research/nyaninja-core-audit-2026-12-18`.
- G0 remains not accepted; G1 remains in progress; G2 remains provisional. Implementation must not bypass preservation, provenance and the required architecture gate.
