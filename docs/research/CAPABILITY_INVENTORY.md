# Canonical Capability and Component Inventory

**Snapshot:** 2026-12-18  
**Primary reference:** [Neuralwiz/nyaninja](https://github.com/Neuralwiz/nyaninja)  
**Inspected baseline:** `main` at `36bbbb3ed4bcd6e3993b4502fc5fb31d478a7d7e`.  
**Purpose:** Record evidence-backed reuse candidates for NGEN. This is not a declaration that the components are approved, production-safe or portable.

## Disposition vocabulary

- **ADAPT** — preserve a proven invariant or narrow implementation after redesign against NGEN contracts.
- **INVESTIGATE** — evidence is promising but behavior, production wiring or failure semantics need deeper review.
- **REBUILD** — retain the lesson, but implement against NGEN's boundaries rather than transplanting the old implementation.
- **RETIRE** — do not create an equivalent standalone subsystem; fold the useful behavior into a canonical NGEN owner.
- **HOLD** — not in the first implementation slice.

## High-value candidates

| Capability / component | NyaNinja source | Evidence inspected | Disposition | NGEN treatment |
|---|---|---|---|---|
| Append-only run journal | `src/core/journal.mjs` | `test/durable-object-journal-store.test.mjs`, `test/mission-causal-journal.test.mjs`, `test/receipt.test.mjs` | ADAPT | Preserve hydration-before-append, sequence integrity, bounded receipts and atomic append semantics. Design a storage-neutral Event Journal contract. |
| Durable journal adapter | `src/core/durable-object-journal-store.mjs` | `test/durable-object-journal-store.test.mjs` | ADAPT | Reuse behavior only after backend selection; do not couple the kernel to Durable Object KV. |
| Runtime hydration/composition | `src/runner/runtime-factory.mjs` | `test/durable-object-journal-store.test.mjs` | REBUILD | Keep composition thin and require durable state hydration before accepting work. Avoid NyaNinja-specific coordinator and project stores. |
| Capability/tool metadata | `src/core/tool-registry.mjs` | `test/approval-gate.test.mjs`, `test/mission-task-scheduler.test.mjs` | ADAPT | Versioned operation contracts, risk/effect metadata, idempotency and approval requirements. Registration is never authorization. |
| Task plan compiler | `src/core/mission-task-graph.mjs` | `test/mission-task-graph.test.mjs` | ADAPT | Compile untrusted plans against trusted profiles; enforce risk/permission ceilings, stable identity and dependency integrity. Use NGEN Work/Step contracts. |
| Task scheduler | `src/core/mission-task-scheduler.mjs` | `test/mission-task-scheduler.test.mjs` | INVESTIGATE | Keep verified dependency gating, authorization-before-claim, unknown-outcome quarantine and stale-generation checks. Do not transplant the entire scheduler before the first slice proves its needs. |
| Mission run lease/fencing | `src/core/durable-object-mission-run-lease-store.mjs` | `test/durable-object-mission-run-lease-store.test.mjs` | INVESTIGATE | Strong safety tests for generation ownership, stale-worker rejection and takeover evidence. Extract minimum semantics; defer implementation until durable execution backend is chosen. |
| Agent checkpoints | `src/core/durable-object-agent-checkpoint-store.mjs` | `test/durable-object-agent-checkpoint-store.test.mjs` | ADAPT | Preserve bounded payload, digest verification, CAS versioning and explicit legacy-unverified state. |
| Idempotency store | `src/core/durable-object-agent-idempotency-store.mjs` | `test/durable-object-agent-idempotency-store.test.mjs` | INVESTIGATE | Preserve started/completed/unknown distinctions and evidence-backed reconciliation; define semantics per effect, not one universal retry rule. |
| Mission replay projection | `src/core/mission-replay-projection.mjs` | `test/mission-replay-projection.test.mjs` | ADAPT | Separate journal integrity from outcome verification; replay deterministic proof from pinned evidence. |
| Repair verification | `src/core/repair-verification-orchestrator.mjs` | `test/repair-verification-orchestrator.test.mjs` | REBUILD | Reuse exact revision/artifact binding and independent-verifier principles, not its NyaNinja repair-specific workflow. |
| Chat recovery | `src/core/chat-mission-recovery.mjs` | `test/chat-mission-recovery.test.mjs` | RETIRE | Fold resumability, unknown outcomes and terminal persistence into the single NGEN Work lifecycle. Do not create a chat-only recovery engine. |
| Runtime composition | `src/core/runtime.mjs` | `test/mission-task-scheduler.test.mjs` and runtime integration tests | INVESTIGATE | Understand dependency composition and state ownership; do not port its pattern engine, specialist bridge or product concerns as a package. |
| GitHub runner binding | `src/runner/mission-runner-runtime-binding.mjs` | Runner executor and repository snapshot tests | HOLD | Potential future adapter pattern for pinned repository snapshots and evaluator digests; not required for the first local fixture. |
| Worker API | `src/runner/worker-api.mjs` | Source trace and imports | HOLD | Do not copy or split into NGEN. Treat as a map to the real owning modules, not a migration unit. |

## What the evidence says

### Strongest immediate lessons

1. **Durability begins before execution.** A runtime must hydrate its authoritative journal before appending new events.
2. **The storage boundary must serialize writes.** Local promise sequencing is not enough across workers; the backing store must provide atomic append/CAS behavior.
3. **An intact receipt is not a true outcome.** Hash-chain verification and independent result verification are different claims.
4. **Capability discovery is not permission.** Trusted profiles and authorization must constrain model-authored plans immediately before effects.
5. **Unknown means reconcile, not retry.** Ambiguous external outcomes must not be replayed as if nothing happened.
6. **Verification gates dependencies.** A task that completed but has no valid independent PASS cannot unlock downstream work.
7. **Stale workers need fencing.** Lease expiry alone is not proof that the old executor stopped; ownership changes must be generation-bound.
8. **Checkpoint recovery needs integrity and concurrency control.** Bounded, digest-checked CAS checkpoints are a useful baseline.

## First NGEN transfer target

The first target should be deliberately smaller than the full NyaNinja Mission runtime:

- one canonical Work identity and lifecycle;
- one append-only Event Journal behind an atomic storage interface;
- content-addressed ArtifactRef;
- one capability contract with explicit effects and permission requirements;
- one isolated local Engineering fixture;
- one deterministic verifier that can replay without a model;
- one delivery receipt that links source digest, changed artifact digest and verification evidence.

Do not import model routing, specialist agents, game systems, browser automation, Cloudflare bindings or self-improvement into this first slice.

## Reuse and provenance safeguards

NyaNinja is public but its root currently has no LICENSE file. Before copying source verbatim, confirm file authorship and third-party rights; preserve notices and provenance. Prefer a clean NGEN implementation of verified invariants when provenance is uncertain or the old code is coupled to product-specific types.

## Confidence

This inventory is a first focused source/test review, not a complete security audit and not a fresh run of NyaNinja's tests. Each row remains provisional until exact behavior, failure cases, production wiring and NGEN-specific tests are reviewed.
