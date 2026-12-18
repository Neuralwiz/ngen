# NyaNinja Source Trace — First Pass

**Snapshot:** 2026-12-18, default branch main  
**Scope:** Entry point and selected runtime files  
**Status:** Preliminary trace; not a full code, security or test audit.

## Confirmed entry point

The current Wrangler configuration points to `src/runner/worker.mjs` as the Worker entry point. The entry module delegates request handling to `src/runner/worker-api.mjs` and exports several Durable Object classes, including RepairCoordinator, NyaNinjaExecutionAgent, NyaNinjaRepairSandbox and NyaNinjaChatRunHost. It also exports the Agents SDK InternalHostRouter.

Source: [worker.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/runner/worker.mjs)  
Configuration: [wrangler.jsonc](https://github.com/Neuralwiz/nyaninja/blob/main/wrangler.jsonc)

## Worker API integration hotspot

At the inspected HEAD, `src/runner/worker-api.mjs` has:
- 496,088 characters / 7,406 lines.
- 99 static import/export-from module references.
- 51 top-level function declarations, eight exported.
- Imports spanning chat contracts/policy, project memory/activity, assets and game systems, research experiments, runtime/tool registry, workspace/build, GitHub integration, repair/sandbox and browser adapters.
- Request routing and handler logic extending through the file.

Source: [worker-api.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/runner/worker-api.mjs)  
Blob SHA at inspection: `56eef7a25b9106f9cec81dee5531d764653bbe82`

Interpretation: this file is a substantial integration hotspot and a useful target for architectural archaeology. Size alone does not prove that every responsibility should be split. NGEN should learn which invariants and boundaries are present, then design its own contracts independently.

## Selected supporting modules

| Module | Observed size | First-pass signal |
|---|---:|---|
| `src/runner/runtime-factory.mjs` | 3,717 chars / 78 lines | Composes project runtime over durable journal/idempotency/checkpoint/task stores; hydration is described as mandatory before append |
| `src/runner/mission-runner-runtime-binding.mjs` | 10,445 chars / 196 lines | Validates capability bindings, repository snapshots and job resolution |
| `src/core/runtime.mjs` | 21,366 chars / 417 lines | Runtime composition imports scheduler/dispatcher, concurrency budget, agent loop, workspace, bot profiles, repair and learning-related modules |
| `src/core/tool-registry.mjs` | 9,471 chars / 159 lines | Defines tool argument validation, risk classes, approval policies and idempotency modes |
| `src/core/chat-mission-recovery.mjs` | 3,229 chars / 61 lines | Resolves whether durable chat work can start, resume or must be blocked |

Sources:
- [runtime-factory.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/runner/runtime-factory.mjs)
- [mission-runner-runtime-binding.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/runner/mission-runner-runtime-binding.mjs)
- [runtime.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/core/runtime.mjs)
- [tool-registry.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/core/tool-registry.mjs)
- [chat-mission-recovery.mjs](https://github.com/Neuralwiz/nyaninja/blob/main/src/core/chat-mission-recovery.mjs)

## Candidate lessons to validate

1. Durable hydration, idempotency, checkpointing and recovery belong in the kernel's correctness model.
2. Tool risk, approval and idempotency metadata should be explicit contract data, not prompt conventions.
3. Runtime composition and request routing need separate ownership; avoid a single API module becoming the implicit home for every capability.
4. Repository/workspace, browser, repair, game and research concerns should enter through capability contracts rather than being imported directly into a central request handler.
5. The existing code may contain valuable working invariants; do not rebuild them from memory or discard them based on file size.

## Not yet established

- Whether all imports are active in production paths.
- Which submodules are duplicated, obsolete or authoritative.
- Whether state transitions are transactionally safe under all failure modes.
- Actual test coverage and test quality for each invariant.
- Current production commit and configuration drift.
- Full threat model and sandbox guarantees.

## Next review

Trace the Worker API's major request families into their owning modules; inspect runtime factory, durable stores, journal, tool registry and executor boundaries; compare declared contracts with tests; record each finding with source line ranges and a KEEP/ADAPT/MERGE/REBUILD/RETIRE/INVESTIGATE recommendation. No source code is to be copied into NGEN at this stage.


## Second-pass core audit — 2026-12-18

**Reference baseline:** `Neuralwiz/nyaninja` `main` at `36bbbb3ed4bcd6e3993b4502fc5fb31d478a7d7e`.  
**Inspected source blobs:** journal `35b90af811a44419e56b00880f6799616a766df3`; tool registry `720d039022b73a0f26c068fccbb7cda95385f573`; runtime factory `d41dac3ef5749a64a26537e03ef32d911241b606`; task graph `6c59e732a9753567e9de021685c7a46c8dd1a5c3`; mission scheduler `1d7c0d0925b722dff627941108bb59941b9f0ad6`; checkpoint store `ab141872e68961d2997c8871d757b1c18908fcd7`; replay projection `b27f89ac9147e3356339d8419f7d68b49e1fd95f`.

### Journal and durable composition

- `src/core/journal.mjs` implements a serialized append path, canonicalized JSON payloads, a SHA-256 predecessor chain, bounded payloads, hydration and full-chain verification.
- `src/runner/runtime-factory.mjs` explicitly hydrates the journal before composing the runtime. Its comment identifies the restart failure it prevents: resetting the chain tip to GENESIS.
- `src/core/durable-object-journal-store.mjs` uses a SQLite-backed Durable Object KV store and a synchronous transaction for append-only writes.
- `test/durable-object-journal-store.test.mjs` contains focused coverage for restart hydration, pagination, namespace isolation, idempotency recovery and concurrent runtime appends.

**Disposition: ADAPT.** Keep the invariants: hydrate before append, append-only receipts, sequence/hash verification, bounded data and a storage-level atomic append boundary. Do not copy the Cloudflare adapter into the kernel. NGEN must define a storage-neutral journal interface and prove its atomicity semantics for the selected backend. Hash-chain integrity proves record consistency, not that a recorded outcome is true.

### Capability metadata and task planning

- `src/core/tool-registry.mjs` registers versioned operations with input/output schemas, risk, effects, approval policy, idempotency mode, timeout and concurrency constraints. Parallel execution is restricted to read-risk tools.
- The registry itself is not the authorizer. Its own comment correctly leaves the final decision to a trusted authorizer.
- `src/core/mission-task-graph.mjs` compiles an untrusted plan against trusted capability profiles, checks permission/risk ceilings and dependency integrity, then produces a stable topological order and digest.
- `test/mission-task-graph.test.mjs` covers escalation rejection, approval inheritance, dependency verification, malformed state, stable plan identity and immutability.

**Disposition: ADAPT.** Carry forward explicit capability/effect metadata and the separation between discovery, registration and authorization. Re-express the useful planning invariants against NGEN's Work and CapabilityContract definitions; do not import the NyaNinja-specific plan schema or bot-profile model.

### Scheduler, idempotency and recovery

- `src/core/mission-task-scheduler.mjs` requires trusted authorization and independent verification adapters, claims durable task leases, validates dependency result digests and keeps ambiguous execution outcomes as `unknown` rather than replaying them.
- Its tests cover approval before lease/execution, duplicate and ambiguous outcomes, cancellation, stale generation fencing, dependency digest mismatch, verification failures and live concurrency limits.
- `src/core/durable-object-mission-run-lease-store.mjs` and its test suite cover generation/attempt ownership, takeover evidence, stale-owner fencing, renewal/settlement, continuation authorization and replay prevention.
- `src/core/chat-mission-recovery.mjs` resolves whether an interrupted chat run can resume or must block; its tests explicitly prevent unknown outcomes from silently starting a fresh execution.

**Disposition: INVESTIGATE → ADAPT selectively.** The safety behavior is valuable, but the scheduler and lease store are too broad and product-shaped to transplant wholesale. First extract the smallest lease/fence and operation-reconciliation invariants needed by the isolated Engineering slice. Chat-specific recovery should become ordinary Work lifecycle/recovery semantics, not a second NGEN subsystem.

### Checkpoints, replay and verification

- `src/core/durable-object-agent-checkpoint-store.mjs` provides bounded, digest-checked checkpoints with version-based compare-and-swap and explicit legacy-unverified status.
- `src/core/mission-replay-projection.mjs` verifies journal-chain integrity while deliberately returning `outcomeVerification: not_asserted`; it does not confuse an intact journal with a proven outcome.
- `src/core/repair-verification-orchestrator.mjs` binds build/browser evidence to a source revision and requires an independent verifier, but it is tied to NyaNinja's repair/build pipeline.

**Disposition: ADAPT the invariants; REBUILD the orchestration.** Checkpoint size/depth limits, CAS, integrity digests, and the separation of chain integrity from outcome verification are strong lessons. NGEN's verifier must be independent of the producer and operate on pinned artifacts/rules. Do not port the repair-specific orchestrator as a universal workflow.

### Integration hotspot

The Worker API imports these modules and many unrelated product adapters. Its current size and responsibilities make it a poor migration unit. Preserve the existing source and extract only narrow, test-backed contracts into NGEN.

### Provenance and reuse boundary

The NyaNinja root directory currently has no `LICENSE` file. Public visibility alone is not a reuse license. Before copying source verbatim, confirm the relevant files are owned by the account or otherwise licensed for reuse, and preserve third-party notices. Architectural learning and independent reimplementation of behavior remain distinct from copying code.

### Audit confidence and limits

This is a source-and-test inspection, not an execution of NyaNinja's test suite. Test names and assertions were inspected for representative areas, but no claim is made here that every current-main test passed in this session. Production wiring, storage semantics under real Cloudflare deployment, and the complete threat model still need separate verification.

### Recommended transfer order

1. Journal invariants and a storage adapter contract.
2. Artifact identity and immutable artifact references.
3. Capability metadata separated from authorization.
4. A minimal lease/fence boundary only when the first slice requires it.
5. Independent deterministic verification and replay.
6. Only then compose a small Engineering work loop.

No NyaNinja source has been changed or copied by this audit.
