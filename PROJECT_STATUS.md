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


## Integration reality check (2026-12-19, refreshed)

The default branch remains a preservation/design baseline. The implementation work below exists on separate development branches and must not be described as shipped or production-ready until merged and accepted.

### Active integration candidates

- **Runtime/adversarial foundation:** draft PR [#32](https://github.com/Neuralwiz/ngen/pull/32), head `integration/adversarial-proof-runtime-2026-12-19`, targeting `main`. Its latest observed GitHub Actions run is currently in progress; the PR description records 167 passing tests from an earlier run. The current head is not yet verified by a completed CI run.
- **Unified Work-loop adversarial wiring:** branch `integration/unified-work-loop-2026-12-19`. This is a development branch, not the default branch. Its own status document records synthetic/contract-level coverage and explicitly leaves G2/G3, live R2/Container acceptance and real repository repair open.
- **Chat-first console:** branch `feat/chat-first-console-2026-12-19`; responsive polish is on `feat/premium-console-polish-2026-12-19`, draft PR [#48](https://github.com/Neuralwiz/ngen/pull/48). PR #48 is based on the chat-first branch, not on the runtime integration branch. Its latest observed commit status is pending with no completed status checks.
- **Canonical console/runtime integration:** tracked in [#49](https://github.com/Neuralwiz/ngen/issues/49). A direct merge of the current UI branch into the unified runtime branch is not a safe fast-forward: GitHub compare reports the branches have diverged (38 commits ahead on the UI branch, 108 commits behind the runtime branch). Integrate by a reviewed, conflict-aware port of the console surface into the runtime integration line, not by blindly retargeting or merging the branches.

### Canonical integration order

1. Stabilize and obtain a completed full CI result for PR #32's exact head SHA.
2. Review and reconcile the unified Work-loop changes against the PR #32 runtime contracts; keep one Work identity, one Event Journal and one Artifact Store.
3. Port the chat UI/API as a thin operator client of the canonical Work runtime. Do not copy a second Work loop, event log, or client-authored status model.
4. Add authenticated versioned request and event-stream protocols with replay/resume, idempotency, cancellation and fencing.
5. Prove one deterministic repository fixture end-to-end: accepted Work → policy grant → isolated execution → journaled artifact → independent verifier → replayable receipt.
6. Only after the above passes CI and security review, consider merging to `main`. Live Cloudflare resources, secrets, paid Containers, production deployment and arbitrary untrusted repository execution require separate explicit acceptance.

### Status semantics

- A passing unit/contract suite is not proof of live Cloudflare isolation, R2 durability, real xAI use or successful repository repair.
- Provider excerpts remain unverified until an independent source adjudicator records evidence.
- Synthetic Reality Maps are diagnostic projections, not live game telemetry or a verifier.
- PHANTOM reconstructs/challenges journal evidence; it is not the independent verifier or a live observer.
- Missing, stale, contradictory or unverifiable evidence remains UNKNOWN/INCONCLUSIVE and cannot produce PASS.

This refresh documents the actual branch topology and prevents the default-branch status from implying that development-branch work is already integrated.


### Console polish port status (2026-12-19)

The responsive/accessibility layer and truthful activity semantics have also been ported onto the PR #32 runtime branch, so the chat shell and runtime candidate can be reviewed together rather than treating polish as an isolated UI branch. The port:
- serves `CHAT_CSS + CHAT_POLISH_CSS` from the existing `worker-core.mjs` asset route;
- adds safe-area, touch, focus-visible, reduced-motion and scroll behavior refinements;
- labels the activity surface as REQUEST TRACE and removes wording that implies the runtime is already connected to every visible action;
- adds focused tests and updates the existing control-plane copy assertions.

The current PR #32 branch head has not yet received a completed CI run after these latest commits. The previous completed run remains evidence only for its exact earlier SHA. The console-to-Work event-stream connection is still incomplete: the chat stream remains model transport, while Work prepare/approval/status/events/stream routes exist separately. Do not mark the UI/runtime integration complete until the browser uses those canonical Work routes and renders journal-backed lifecycle receipts.


### Canonical Work console bridge progress (2026-12-19)

On `integration/adversarial-proof-runtime-2026-12-19`, the chat-first console now has an explicit, bounded operator flow for the existing synthetic BOLA/IDOR benchmark:

- The operator can request preparation of the fixed in-memory fixture through authenticated `POST /api/work/prepare`.
- The browser renders the returned fixture scope and limits and requires a separate explicit approval click before calling `POST /api/work/:id/approve`.
- After approval, the browser consumes `GET /api/work/:id/stream` and displays only journal events received from the canonical Work runtime.
- The final UI reports PASS only when the status endpoint returns `COMPLETED`, verdict `PASS`, and `integrity.valid === true`. An interrupted stream is not misreported as an approval failure or successful execution.
- The chat status endpoint now distinguishes `workGatewayConfigured` from `executionToolsConnected`; configuration is not presented as an integrated autonomous agent.

This is deliberately limited to the named synthetic fixture. It does not expose arbitrary repository execution, GitHub cloning, external targets or free-form tool invocation. General-purpose Work planning and repository repair still require the next runtime capability layer and its own scoped approvals.

A browser-script compilation regression test was added because the console embeds JavaScript in a template literal; newline escapes must survive template rendering before the browser can parse the served script.

All of these changes remain on the development integration branch. No completed CI run has yet been observed for its latest head, and no deployment has been made.


The stacked console-only PR #48 has since been closed as superseded. Its responsive polish was ported to the actual runtime Worker entrypoint in PR #32, and the same branch now contains the bounded synthetic Work approval + journal-stream console path. Latest observed development head: `282f86c7dde9902adedc3081d9cbef48e872828d`. No completed CI run exists for this head; no merge or deployment has occurred.
