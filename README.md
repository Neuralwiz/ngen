# NGEN

> A general-purpose intelligent work system: one intelligence, one runtime, composable capabilities, evidence-grounded execution.

**Status:** Foundation / pre-implementation  
**Architecture posture:** Documentation-first, modular monolith, capability-oriented, policy-enforced.

NGEN is a clean-generation project. Existing projects (NyaNinja, Ninja, Planka and related experiments) remain independent reference systems. Nothing is imported or migrated by default.

## Start here

1. [Project status](PROJECT_STATUS.md)
2. [Development operating model](docs/operations/DEVELOPMENT_OPERATING_MODEL.md)
2. [Build constitution](docs/governance/BUILD_CONSTITUTION.md)
3. [Architecture blueprint](docs/architecture/ARCHITECTURE_BLUEPRINT.md)
4. [Architecture maps](docs/architecture/ARCHITECTURE_MAP.md)
5. [Roadmap and gates](docs/roadmap/ROADMAP.md)
6. [Decision register](docs/decisions/DECISION_REGISTER.md)
7. [Benchmark specification](docs/evaluation/BENCHMARK_SPECIFICATION.md)

## The system in one sentence

NGEN turns user intent into durable work, dynamically composes permitted capabilities, executes through a controlled runtime, observes real outcomes, verifies evidence, and delivers traceable artifacts.

## Non-negotiable architecture

- One canonical Work Model and one authoritative runtime.
- Capabilities are composable, versioned contracts, not independent product-specific engines.
- Intelligence proposes; trusted runtime code authorizes and executes.
- Delegated authority can only narrow, never expand.
- Approvals bind to exact actions, targets and parameters.
- Material transitions carry evidence-linked receipts.
- Deterministic verification can be replayed without an LLM.
- No success claim without sufficient evidence.
- Self-improvement is isolated, measured, policy-gated and reversible.
- Existing repositories are reference material, not inherited architecture.

## First proof, not a hardcoded product workflow

The first implementation target is a narrow, isolated Engineering vertical slice: repository snapshot → build → probe → bounded patch → independent verification replay → delivery. It is an architecture test fixture, not a special workflow engine or a limitation on future task composition.

## Current research

- [Reference repository register](docs/research/REFERENCE_REPOSITORIES.md)
- [Preliminary findings](docs/research/PRELIMINARY_FINDINGS.md)
- [NyaNinja source trace](docs/research/NYANINJA_SOURCE_TRACE.md)

## Repository map

- docs/architecture — system model, boundaries and minimum contracts.
- docs/governance — constitution, change control and security principles.
- docs/roadmap — phases, gates and acceptance criteria.
- docs/research — archaeology and capability inventory.
- docs/evaluation — benchmark design and quality gates.
- docs/decisions — architecture decision records and open decisions.
- schemas, src and tests — intentionally deferred until G2 is accepted.

## Current phase

Preservation, archaeology and minimum architecture refinement. No production runtime, deployment, secrets or external side effects are configured.

See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the exact next actions and exit criteria.
