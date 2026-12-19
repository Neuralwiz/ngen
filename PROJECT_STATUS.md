# Project status

**Updated:** 2026-12-19  
**Stage:** Draft Work Runtime integration + World-Aware loop foundations  
**Acceptance:** G0–G3 remain unaccepted; no production runtime is approved.

## Current integration state (2026-12-19)

The current implementation is materially beyond the original local Bootstrap Core spike, but it is still a draft integration stack. Source code, passing unit tests, provider-backed execution and production deployment are separate evidence levels.

### Connected PR stack

1. [PR #44](https://github.com/Neuralwiz/ngen/pull/44) — internal runtime gateways.
2. [PR #47](https://github.com/Neuralwiz/ngen/pull/47) — approval-gated Cloudflare Container Work host, based on #44. CI: 211 tests passed and the bootstrap demo passed.
3. [PR #46](https://github.com/Neuralwiz/ngen/pull/46) — World Observer, Agent Collective, durable Work supervision and canonical planner integration, based on #47. CI: 231 tests passed and the bootstrap demo passed (run [#50422294466](https://github.com/Neuralwiz/ngen/actions/runs/50422294466)).

[PR #45](https://github.com/Neuralwiz/ngen/pull/45) remains a separate adversarial-loop branch. The current #46 branch independently adds a completion gate: an unresolved, independently verified Red finding blocks PASS and triggers a digest/CAS rollback when the Work permit still allows it. The complete ExploitReceipt → independent adjudication → repair/regression workflow is not yet connected to this Work Runtime.

### Implemented in the draft source stack

- Work approval bound to an immutable prepared spec.
- Cloudflare Work Runtime Durable Object and isolated Container host code, with fixed internal gateways and internet disabled by default.
- Durable alarm supervision and container inactivity timeout re-arming.
- Journal-only terminal settlement; container exit without a terminal receipt becomes OUTCOME_UNKNOWN.
- World Observer with bounded evidence, provenance, confidence/trust labels, content-addressed artifacts, atomic observation/state journal events, and journal reconstruction.
- Filesystem reads, allowlisted terminal results and independent verifier outcomes feed the World Model; external trusted adapters can add browser observations.
- Bounded World and Agent context, including journaled inter-agent handoffs, enters the canonical planner before decisions. Agent messages/reports are explicitly untrusted in the xAI decision prompt.
- Agent Collective with capability matching, dependency-aware tasks, leases/fencing, resource locks, serialized journal-first mutations and journal reconstruction.
- Specialist settlements are marked unverified; they cannot create a Work PASS receipt.
- Planner decision receipts bind context/evidence digests and proposed-content digests without copying raw patches into the journal.
- Authenticated Work APIs expose observations, agent coordination and a read-only World snapshot.
- Mutating observation/agent APIs close after Work settles; one runtime instance cannot be replayed.

Detailed acceptance checkboxes: [IMPLEMENTATION_GATES.md](docs/architecture/IMPLEMENTATION_GATES.md).

### Explicitly not proven or not implemented

- The live Worker has not been verified to use the candidate DO, Container, R2 or Browser Run bindings. Do not describe this code as deployed.
- CI uses controlled synthetic/bootstrap paths; it does not prove a real Cloudflare Container execution.
- Real R2 upload → readback → reconstruction E2E and PHANTOM replay over the new observation chain remain open.
- Browser Run session ownership, reconnect, DOM/accessibility/screenshot/network capture and login handoff remain open.
- Terminal is still limited to trusted allowlisted commands; there is no unrestricted shell.
- Model-backed specialist spawning/dispatch and a real two-agent collaboration run remain open.
- Red probe execution and the full independent adjudication/repair/regression path remain open.
- Heatmaps/reality maps and Research Mesh are not yet integrated into this Work Runtime branch.

### Gate status (current)

| Gate | Status | Acceptance boundary |
|---|---|---|
| G0 Preservation | Not accepted | Backup inventory, restore proof and isolation map |
| G1 Archaeology | In progress | Complete source/test trace with provenance |
| G2 Minimum architecture | Provisional | Contracts, threat model and ADR review |
| G3 Kernel/runtime | Prototype + draft integration; not accepted | Real provider E2E, recovery, isolation, replay and proof |
| G4 Intelligence | Foundations only | Measured model-driven planning and adaptation |
| G5 Capabilities | Not accepted | Browser, terminal, Git and specialist capabilities with policy |
| G6 Reality | Not accepted | Benchmarks, security, cost and recovery evidence |
| G7 Evolution | Not accepted | Isolated, measured and reversible improvement |

No PR is merged and no production deployment is authorized by this status update.


**Updated:** 2026-12-18  
**Stage:** Bootstrap Core spike + preservation, archaeology and G2 refinement  
**Implementation:** Local prototype started; no production runtime or deployment.

## Verified baseline
- New independent repository; no legacy code imported.
- NGEN now has a local, single-process Bootstrap Core prototype; it is not a production runtime or secure sandbox.
- No secrets, database, external integrations or production deployment are configured.
- Existing projects remain independent reference systems; no NyaNinja source was copied.
- Platform choices remain provisional; Node ESM is selected only for this local prototype.
- The prototype is a learning spike and does not mean G2 or G3 has been accepted.

## Immediate sequence
1. Complete G0 preservation and verify restore paths and legacy isolation.
2. Finish G1 archaeology beyond the NyaNinja first-pass source trace.
3. Use the bootstrap spike and its test evidence to resolve the exact G2 contracts, threat boundary and recovery ADRs.
4. Keep execution confined to the synthetic trusted fixture; do not run arbitrary repositories or user code without an OS-level sandbox.
5. Harden interrupted-operation reconciliation, journal concurrency and independent replay.
6. Review and accept G0/G1 and G2 before promoting or expanding the kernel.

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
| G3 Kernel | Tested vertical slice, durable recovery, policy boundary and proof replay | Prototype spike exists; G3 not accepted |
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
- The focused audit was merged into NGEN main through [PR #6](https://github.com/Neuralwiz/ngen/pull/6); NyaNinja itself was not changed.
- G0 remains not accepted; G1 remains in progress; G2 remains provisional. Implementation must not bypass preservation, provenance and the required architecture gate.


## Bootstrap Core implementation started (2026-12-18)

A first local, single-process Bootstrap Core prototype now exists on branch `bootstrap/minimal-engineering-loop-2026-12-18`.

- Four kernel modules: Work loop, execution gate, event/artifact store and independent verifier.
- Structured decisions: `PLAN_UPDATE`, `PROPOSE_OP`, `ASK_OWNER`.
- First supported write is scoped `fs.patch_cas`; verification commands are fixed by trusted intake configuration.
- Hash-chained JSONL events and SHA-256 content-addressed artifacts.
- PASS / FAIL / INCONCLUSIVE evidence, rollback after failed/inconclusive verification, and fail-closed quarantine of interrupted Work.
- Disposable fixture tests and GitHub Actions test workflow added.

**This is a prototype, not an accepted production kernel.** It does not provide OS-level sandboxing, cross-process journal atomicity, automatic interrupted-operation reconciliation, or external Git commit/merge. Tests must pass in CI and limitations must be reviewed before G3 can be considered.


## Bootstrap spike evidence (2026-12-18)

- Research PR #6 was merged to main: [NyaNinja core component audit](https://github.com/Neuralwiz/ngen/pull/6).
- Bootstrap implementation is isolated in draft PR #7: [Minimal evidence-first Engineering loop](https://github.com/Neuralwiz/ngen/pull/7).
- Four kernel modules now implement the bounded Work loop, trusted gate, hash-chained journal/artifact store and independent verifier.
- A synthetic buggy-calculator fixture demonstrates a complete patch → fixed regression command → PASS receipt cycle in a disposable copy.
- Tests cover successful patching, FAIL rollback, INCONCLUSIVE timeout rollback, owner handoff, stale digest rejection, restart quarantine, protected paths, sensitive-path denial, strict decision schema, artifact/journal integrity and concurrent append ordering.
- CI passed 17/17 tests plus the end-to-end bootstrap demo (run [#50389434490](https://github.com/Neuralwiz/ngen/actions/runs/50389434490)); the branch was subsequently consolidated without changing the tested runtime behavior.
- This remains a prototype spike. It has no OS/network sandbox, no cross-process/multi-instance journal transaction and no automatic recovery of ambiguous interrupted operations. It must not be used to execute arbitrary external code.


## Four-plane Engineering Runtime proposal (2026-12-18)

A dedicated architecture branch now proposes explicit Control, Execution, Verification and Evidence responsibilities in:
- `docs/architecture/ENGINEERING_RUNTIME_BOUNDARIES.md`
- `docs/decisions/ADR-001-ENGINEERING-RUNTIME-BOUNDARIES.md`

The proposal makes no claim that these boundaries are implemented. The current verifier remains a separate process, not an independently isolated security domain. The local journal is not protected against privileged rewrite, and the current prototype is not suitable for arbitrary untrusted repositories.

The next acceptance sequence is: approve the threat/boundary contracts; validate Cloudflare Containers as the first execution-host candidate under ADR-002; implement the provider only after account, isolation, network, resource, timeout and teardown gates pass; protect evidence; isolate and pin verification; then prove one real repository repair with a base-failing reproducer, bounded patch, independent checks, digest continuity and reconciled evidence. G2 and G3 remain unaccepted. No production execution, merge or deployment is authorized by this proposal.


## Cloudflare execution-host decision proposal (2026-12-18)

- ADR-002 selects Cloudflare Containers controlled by a Worker/Durable Object as the first provider target to validate.
- The target uses the current Sandbox 1.0 preview / Durable Object container API, isolated behind the NGEN provider contract. No Cloudflare adapter or resource has been provisioned.
- The decision explicitly requires one fresh microVM per Work, no credentials, network disabled by default, separate verification container, bounded resources and confirmed teardown.
- Cloudflare Containers require a Workers Paid plan; the Durable Object scheduling policy is public beta. Account access, quotas, pricing and operational behavior remain unverified.
- Cloudflare's documented trust model treats all processes within one sandbox as mutually visible and capable; the container is the trust boundary, not a Linux user inside it.
- Untrusted repository execution remains blocked until the acceptance checklist in ADR-002 passes.


## Remote workspace contract proposal (2026-12-18)

A follow-up review of the sandbox provider boundary found that the current gate request includes local `workspaceRoot` and `workingDirectory` paths. Those are valid only for a same-host adapter; they are not a remote workspace protocol and must not be forwarded to a Cloudflare Worker/container.

ADR-003 defines a bounded, digest-verified snapshot-in / observation-out contract. It requires deterministic manifests, safe file traversal, explicit content transfer, trusted command IDs, no host paths or credentials in remote requests, separate verification sandboxes and evidence retained outside execution.

- [ADR-003: Remote workspace snapshot and execution handoff](docs/decisions/ADR-003-REMOTE-WORKSPACE-SNAPSHOT-CONTRACT.md)
- No remote adapter is implemented.
- No Cloudflare resources were created or deployed.
- Existing provider interface remains local-prototype-only until the snapshot contract is implemented.
- Untrusted repository execution remains blocked.


## Workspace snapshotter prototype (2026-12-18)

A first local implementation now exists in `kernel/workspace-snapshot.mjs`, with focused tests in `test/workspace-snapshot.test.mjs`.

- Deterministic canonical manifest bytes and SHA-256 snapshot identity.
- Content-addressed blobs with per-file digest and length verification.
- Explicit scopes, bounded entries/files/total bytes/manifest size, sorted paths and normalized executable-bit metadata.
- Rejects traversal, backslash ambiguity, non-NFC paths, symlinks, hard links, special files, sensitive/protected paths, overlapping scopes, duplicate paths and malformed/unreferenced snapshot data.
- Detects ordinary file mutation during reads using file identity and metadata checks.

The local snapshotter remains a source-capture primitive, not by itself an immutable-source security boundary. The R2 snapshot protocol and generic R2 Artifact Store adapter now provide remote content-addressed transfer and read-back; the execution gate stages snapshots through the configured store. Live Cloudflare R2 acceptance is still required. The caller must keep the source workspace quiescent while snapshotting. Untrusted repository execution remains blocked.


## Provider snapshot-reference handoff (2026-12-18)

The execution gate now requires a `workspaceSnapshotStore.put(snapshot)` adapter when a sandbox provider is configured. It creates and locally verifies a bounded workspace snapshot, stages it through that trusted store, checks that the returned digest exactly matches, and sends the provider only:

- protocol version;
- trusted command ID and command-definition digest;
- opaque snapshot reference and SHA-256 snapshot digest;
- minimal `CI=1` environment;
- bounded timeout/output and deny-by-default network/credential policy.

The sandbox provider no longer receives host `workspaceRoot`, `workingDirectory`, executable or argv. A mismatched store digest blocks provider execution. This is a local interface and test fixture only: no production store, remote transport or Cloudflare adapter exists yet.


## Cloudflare edge bootstrap (2026-12-18)

A separate Worker shell now exists in `cloudflare/src/index.mjs`, with Wrangler configuration in `cloudflare/wrangler.jsonc`.

- Worker name: `ngen-control-plane`; intended custom domain: `ngen.cryptchat.chat`.
- Uses the NyaNinja deployment posture where appropriate: custom domain, no workers.dev or preview URLs, observability with query-string redaction, version metadata and a bounded CPU limit.
- Does not copy NyaNinja-specific Durable Object migrations/classes, R2 bucket, browser binding, rate limiters, container images or application secrets.
- Exposes read-only `/`, `/health` and `/api/status`; no command execution, mutation API or secrets.
- Explicitly reports that execution, remote sandbox and evidence store are not configured. Untrusted repository execution remains blocked.
- Node tests cover the endpoints and security headers.

This is a deployable edge bootstrap shell only. It is not the NGEN runtime and does not connect to the local Node kernel. Cloudflare Worker/domain deployment and any resource creation are separate, explicit operations.


## R2 snapshot staging protocol (2026-12-18)

- Added `cloudflare/src/snapshot-store.mjs`: authenticated, bounded reservation/upload/commit/read protocol backed by an R2 binding.
- Added `cloudflare/snapshot-store-client.mjs`: Node adapter implementing the existing `workspaceSnapshotStore.put(snapshot, context)` contract.
- Staging verifies canonical manifest digest, path policy, entry/file/total/manifest limits, every uploaded blob digest and byte length, and complete blob presence before publishing a committed reference.
- R2 object writes are create-only using conditional writes; an existing content-addressed blob is byte-compared before reuse.
- Work ID and attempt UUID are bound to the reservation and required for upload, commit and read operations.
- Execution gate now supplies stable Work ID and per-command attempt ID to the snapshot store and provider request.
- Worker API is not enabled in the live deployment. The Wrangler config declares a separate `ngen-snapshots` bucket, but the bucket and `NGEN_SNAPSHOT_INGEST_TOKEN` secret are not provisioned. No Cloudflare resource was created by this PR.
- Logical reference expiry is enforced; physical object retention and garbage collection are still outstanding.
- The Node kernel is still not connected to a production remote provider. Untrusted repository execution remains blocked.


## Integration audit and adversarial-runtime plan (2026-12-19)

The implementation chain from PR #7 through PR #30 has been reviewed as one dependency stack. The current integration branch is based on PR #30 head `ccb92f7c3ed93cf8c7996c327a75812ce411d25b`, which is 171 commits ahead of `main` and has no base divergence. PR #30's GitHub Actions run #50407920169 passed both `node-tests` and `demo:bootstrap`. This is a code/test result, not live Cloudflare acceptance.

### Actual implementation state

| Area | Implemented in the stack | Still unproven / missing |
|---|---|---|
| Bootstrap Core | Bounded local Work loop, scoped patching, journal, artifacts, rollback and verifier verdicts | Cross-process production durability and real repository repair |
| Snapshot | Deterministic local snapshot and path/size validation | Quiescent source guarantee under concurrent writers |
| R2 | Authenticated reserve/upload/commit/read protocol; content-addressed blobs; generic R2 Artifact Store adapter over the same snapshot protocol; composite Event/Artifact Store; full read-back | Live Cloudflare R2 run; retention/garbage collection and orphan cleanup |
| Execution provider | Cloudflare DO Container adapter, digest-pinned image check, network deny, bounded output and teardown attempt | Live Container run, real egress test, cancellation/race tests and operational limits |
| Verification | Separate DO class, command registry and image build definition; execution fallback removed | Independent evaluator provenance/trust root and live isolation proof |
| PHANTOM | Read-only journal reconstruction, hash-chain validation, Red finding lifecycle, stop/enforcement lifecycle and verifier-resume gate | Trusted live observation source and remote artifact availability checks; PHANTOM is not a verifier |
| Blue/Red | Protected paths; ExploitReceipt persistence; trusted adjudication/resolution; policy → gate → provider cancellation; verifier-only pause and trusted resume; bounded finding-lifecycle coordinator; exact verifier command/snapshot/evidence binding in completion receipts | Red probe engine, full role-bound Blue/Red Work orchestration and durable Mission permit revocation |
| Stop/revoke | Bounded stop policy; journaled stop intent/outcome; exact-attempt DO cancellation endpoint; cancel-before-start tombstone; container destroy + inspect confirmation; gate blocks further Work | Durable Mission/Work permit revocation, queued-job cancellation, scheduler propagation and live Container termination proof |

### Verification hardening in this integration branch

`verifyWork()` now requires `runVerificationAllowlisted()`. It no longer falls back to `runAllowlisted()` if an injected gate omits the independent verification interface. Tests explicitly prove that an execution command is never invoked as a substitute verifier. Missing verifier capability yields INCONCLUSIVE.

### Phase and release status

- G0/G1 preservation and archaeology remain governed by the existing project gates.
- G2 contracts and threat model remain provisional; owner acceptance is still required.
- G3 is not accepted. The remote provider and R2 code are implementation candidates only.
- No live R2 bucket/secret was provisioned, no paid Container was started, and no new deployment was made for this integration work.
- No untrusted repository or third-party security target may be executed.

### Next sequence

1. Review the consolidated PR and rerun the complete CI suite against `main`.
2. Split execution and verification command registries and image build roots; remove all verifier fallback paths.
3. Add a scoped R2 artifact/evidence API using the same canonical ArtifactRef contract, without creating a second journal.
4. Complete durable Mission/Work permit revocation and queued-job cancellation around the existing gate → provider cancellation path; preserve INCONCLUSIVE whenever teardown cannot be confirmed.
5. Define AttackPlan and role-bound Blue/Red/Verifier Work contracts over the existing Work, Event, ArtifactRef and VerifyVerdict model; implement the bounded Red probe executor.
6. Integrate bounded Blue/Red rounds and independent verification into the existing Work loop—no second scheduler or journal—and promote every verified repair into regression replay.
7. Run the synthetic adversarial vertical slice, then obtain explicit approval for a disposable live R2/Container test environment.
8. Only after all evidence gates pass, consider one real, pinned repository repair.

See `docs/architecture/ADVERSARIAL_ENGINEERING_LOOP.md` for exact invariants and acceptance tests.


## Adversarial stop policy contract (2026-12-19)

Added `kernel/adversarial-policy.mjs` and focused tests.

- A Red finding claim pauses the current experiment and revokes its run permit while independent adjudication is pending.
- A verified-finding stop is accepted only when a trusted verifier adapter authenticates a receipt bound to the same Work, experiment, candidate, scope and Red claim, with a different verifier run, producer and trust domain.
- Emergency, scope and isolation stops override ordinary continuation.
- Budget, round, probe and repeated-failure limits are deterministic and digest-bound.
- A non-reproduction or false positive permits a fresh probe only within the original locked budget.
- Missing or unauthenticated verifier evidence is INCONCLUSIVE; a model-supplied status cannot create a verified finding.

The policy is now connected to the execution gate and Cloudflare provider cancellation API. The gate can stop the exact active provider attempt, pause the Work so only the independent verifier can run, and resume Red only after a trusted callback reloads the verifier receipt from the canonical Event/Artifact Store. Cloudflare Durable Objects persist cancel-before-start tombstones, destroy the container and inspect teardown; ambiguous prior outcomes remain INCONCLUSIVE. Stop intent and enforcement outcomes are journaled and PHANTOM checks their order and binding. This is still a prototype: durable Mission-level permit revocation, queued-job cancellation, Red probe orchestration and live Cloudflare Container/R2 acceptance are not complete.


## Research Mesh and typed terminal update (2026-12-19)

The current integration candidate is tracked in [draft PR #32](https://github.com/Neuralwiz/ngen/pull/32). This is still a prototype/integration branch; G2/G3 are not accepted and no production deployment is authorized.

Implemented in this branch:
- Immutable source-linked ResearchBundle and bounded ResearchPlan contracts.
- Parallel Research Mesh runner with a maximum of four concurrent tasks, explicit task outcomes, trusted domain/concurrency authorization, and artifacts/events persisted through the existing Event/Artifact Store interfaces.
- xAI Responses API Web Search adapter with domain filters, citation allow-checking, provider excerpt provenance, request timeout/cancellation, redirect rejection and provider usage metadata.
- Work-loop handoff: ResearchBundle is read back, digest-checked and matched to the same Work ID, Experiment ID, Experiment Contract digest and journal receipt before the planner can consume it. Incomplete/partial research blocks execution.
- Typed `terminal.run` capability with registry-bound modes and fixed syntax-check, Node test and bootstrap replay commands. Lifecycle is journaled and full output is retained as a content-addressed artifact.

Verification:
- GitHub Actions run [#50416848580](https://github.com/Neuralwiz/ngen/actions/runs/50416848580): **201 tests passed, 0 failed**, plus the end-to-end bootstrap demo.
- The xAI adapter is tested with HTTP contract doubles only. No live xAI API key/request has been used.
- Terminal command modes and lifecycle are tested through the Work loop with contract doubles. No live Cloudflare Container execution has been accepted.
- No production Worker route, R2-backed ResearchBundle restart/read-back test, streamed terminal UI, Reality Map implementation, general shell, or arbitrary repository execution is accepted.
- Research source excerpts are explicitly labeled provider excerpts. They are provenance leads, not independent proof of source truth.

Next gates:
1. Validate one low-cost xAI request with explicit operator authorization and inspect real citation/usage response behavior.
2. Prove ResearchBundle plan and artifact read-back against the R2-backed store after restart.
3. Prove the three fixed terminal presets in a disposable, digest-pinned Cloudflare Container with network denial, resource limits and confirmed teardown.
4. Implement the Experiment Contract as the immutable authority binding research, terminal runs, snapshots, artifacts and verifier receipts.
5. Build Reality Maps only as traceable projections of journaled measurements; they cannot be verification oracles.


## Experiment Contract authority update (2026-12-19)

Added `kernel/experiment-contract.mjs` as a canonical immutable contract. It binds the Work/Experiment/target digest, path and domain scopes, execution and verification command grants, provider identities, research and execution budgets, holdout identities, and mandatory fail-closed stop conditions.

The Work loop now:
- stores and journals the contract artifact before Research Mesh execution;
- verifies contract read-back and journal binding before Work acceptance;
- rejects ResearchPlans outside contract provider/domain/task/concurrency grants;
- checks live Gate execution/verifier identities against the contract;
- clamps Work duration, command output bytes, execution attempts and repeated-failure escalation to contract budgets;
- requires terminal commands to be in the contract execution grant.

The holdout IDs are only reserved for future Mission Twin work; no holdout evaluation has been implemented. The contract does not itself prove container isolation. Live xAI and Cloudflare provider acceptance remains outstanding.


## Reality Maps telemetry update (2026-12-19)

Added `kernel/reality-maps.mjs` with journal-backed spatial and performance projections:
- Spatial heatmap bins world observations by explicit coordinate system, bounds and grid; each cell retains source event sequence/hash/sample references.
- Performance heatmap groups scene/subsystem/device samples and reports p50/p95/p99/max frame time with sample counts and source references.
- Telemetry is bound to the locked Experiment Contract and world snapshot digest. Projections are content-addressed artifacts with `reality_map.projected` journal events.
- The Work loop exposes a Reality Maps API only after the Work has accepted the contract and the contract artifact has passed read-back verification.
- Empty cells are explicitly unknown/unobserved, not safe; mixed coordinate systems and world snapshots are rejected.

Verification: GitHub Actions run [#50418119300](https://github.com/Neuralwiz/ngen/actions/runs/50418119300) passed **217 tests, 0 failures**, plus the end-to-end bootstrap demo.

This is synthetic telemetry contract/projection coverage only. No live game engine is yet emitting player, collision, navigation, AI or rendering samples; no heatmap UI is deployed. The maps are diagnostic projections and are not an independent verification oracle.


## Runtime composition update (2026-12-19)

Added `kernel/runtime.mjs` as a server-side composition root. It constructs the xAI Research provider only from `env.XAI_API_KEY`, requires a trusted `authorizeResearch` policy, and injects it into the same Work loop that owns terminal and Reality Maps. The secret is not included in capability summaries or journal payloads. A key without an authorization policy is rejected.

This is composition-level integration only. The NGEN Cloudflare Worker still does not expose a live Research route or instantiate this Node-oriented Work loop; the host must provide the real Event/Artifact Store, Execution Gate, policy and secret binding. No live xAI API request has been made.


Research trust boundary: every provider-extracted claim now carries `verificationStatus: "unverified"`. Provider status labels are assessments, not proof. The bundle validator rejects provider self-attestation as independently verified. A separate source adjudicator and its journaled artifact remain future work.


## Unified Work-loop integration (2026-12-19)

A focused integration branch now connects the existing adversarial finding controller to the canonical Bootstrap Work loop:

- Branch: `integration/unified-work-loop-2026-12-19`
- Draft PR: [#45 — wire adversarial proof into canonical Work loop](https://github.com/Neuralwiz/ngen/pull/45)
- The loop constructs the finding controller from the same Event/Artifact Store and Execution Gate when both trusted verifier adapters are configured.
- ExploitReceipts are bound to one accepted Work, one journal-locked Experiment Contract, and one matching current `red.probe_started` event.
- Verified but unresolved Red findings block the normal Work completion path; rollback is attempted only with a digest-guarded compare-and-swap.
- Focused integration tests were added in `test/unified-adversarial-loop.test.mjs`.

**Validation status:** Source changes and test cases are committed to the draft PR. No CI run or local test execution has been confirmed yet. G2/G3 remain unaccepted. This work does not establish production sandbox isolation, provider-level cancellation guarantees, full Red probe execution, regression closure, or production readiness.

Next: obtain passing full CI, exercise real provider teardown and fencing, complete the independent regression lane, and replay the entire lifecycle through PHANTOM before promoting this integration to main.


## Delivery control and branch consolidation update (2026-12-19)

- `main` is the only intended long-lived branch. New work should be short-lived, issue-linked, and independently reviewable; avoid stacked PR chains.
- Added `.github/workflows/pr-ci.yml` to `main` so pull-request verification is defined on the PR base branch. The required job name is `NGEN / verify`; it checks out the PR merge commit, runs `npm run test:ci`, and runs the pinned Wrangler dry-run.
- The integration branch now defines shared scripts in `package.json`: `test:ci`, `cloudflare:dry-run`, and a Wrangler-pinned `cloudflare:deploy`. The branch-local duplicate PR workflow was removed to avoid two competing CI definitions.
- Removed the separate GitHub production deployment workflow. Added a manual, read-only production smoke-check workflow instead.
- Cloudflare Workers Builds is configured for repository `Neuralwiz/ngen`, production branch `main`, root `/`, Node `22.16.0`, build command `npm run test:ci`, deploy command `npm run cloudflare:deploy`, build caching enabled, and previews disabled. This makes Cloudflare the single automatic production deploy authority.
- A Cloudflare build was triggered by the workflow-only commit to `main` before the new settings were applied. It failed because the current `main` baseline has no `package.json`; no production deployment occurred. The integration branch contains the application manifest. The next production-branch build after the integration is merged will run the configured test gate before deploy.
- The latest PR #32 head at this update is `3b6ecc5742d89fcc3aa1a178e16ac927cad5381b`. It remains draft and GitHub reports merge state `dirty`; it must not be merged until conflicts are resolved and the exact head has a completed `NGEN / verify` run.
- GitHub branch protection could not be inspected or changed through the connected integration (rulesets list is empty; branch-protection read returned 403). Configure the `main` ruleset manually before relying on required checks: require PRs, require `NGEN / verify`, require up-to-date branch and conversation resolution, disallow force-push/deletion, and allow squash merge.
- No branch was deleted as part of this cleanup. PRs may be closed as superseded only after ancestry checks prove their commits are already contained in the canonical integration branch; keep their branch refs until integration acceptance.
- Repository Work Provider remains a separate next implementation milestone: read-only GitHub intake and immutable snapshot first, then repository inventory, then approval-bound repair, isolated execution, independent verification and draft-PR publication. No general repository repair is claimed implemented.
