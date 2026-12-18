# Project status

**Updated:** 2026-12-18  
**Stage:** Preservation and archaeology  
**Implementation:** Intentionally not started.

## Verified baseline
- New independent repository; no legacy code imported.
- No application runtime, secrets, database, external integrations or production deployment configured.
- Existing projects remain independent reference systems.
- Platform choices remain provisional until their ADRs are accepted.

## Immediate sequence
1. Preserve and verify reference repositories and critical data.
2. Inventory NyaNinja, Ninja, Planka and selected related projects.
3. Classify reusable implementations and document evidence.
4. Define benchmark tasks and thresholds before implementation.
5. Resolve architecture decisions affecting security, state and recovery.
6. Approve G0/G1 and then G2 before building the kernel.

## Gate status
| Gate | Evidence required | Status |
|---|---|---|
| G0 Preservation | Backup inventory, restore checks, isolation map | Not started |
| G1 Archaeology | Repository maps, component/capability inventory | Not started |
| G2 Architecture | Approved contracts, threat model, ADRs, benchmark | Not started |
| G3 Kernel | Tested runtime, durable recovery, policy boundary | Not started |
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
