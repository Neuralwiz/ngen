# Universal Work Model

## Purpose
One canonical representation for every user-directed task, from a conversational answer to a multi-day project.

## Core entities
**Work:** immutable ID, owner/tenant, intent, success criteria, constraints, priority, lifecycle, timestamps, version and provenance.

**Step:** ID, parent Work, operation, dependencies, input/output schema references, capability requirement, status, attempts, deadline, lease/fencing data and result references.

**Effect:** target, operation, side-effect class, policy decision, approval, idempotency key, attempt, external correlation, outcome and reconciliation status.

**Artifact:** ID, type, storage reference, content hash, size, producing step, version, timestamps and access policy.

**Evidence:** subject, claim/check, source, observation time, method, result, integrity reference and verifier identity/version.

## Relationships
- One Work has many Steps.
- Steps form a directed dependency graph; cycles are rejected unless a bounded loop construct is explicitly designed.
- Steps may request Effects and produce/reference Artifacts.
- Evidence supports claims about Steps, Effects, Artifacts or Work completion.
- Events record material transitions; they do not replace canonical state.

## Invariants
1. Every Step belongs to exactly one Work.
2. Mutations are authorized and version-checked.
3. A Step is not ready until declared dependencies are satisfied.
4. Unknown and not_run never satisfy success.
5. An Effect is not successful merely because it was requested.
6. Artifact identity and content integrity are tracked separately.
7. Evidence corrections create superseding records; evidence is not silently rewritten.
8. Work completion requires verified criteria or an explicit authorized waiver.

## Graph adaptation
Planner proposes changes. Runtime validates dependencies, acyclicity, budget, permissions and immutable history. Changed assumptions create new versions or replacement steps with lineage; completed work is not silently rewritten.

## Schema evolution
Machine-readable schemas live under schemas/, carry explicit versions and have compatibility tests. Final fields, IDs, tenancy and persistence semantics are G2 decisions.
