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
