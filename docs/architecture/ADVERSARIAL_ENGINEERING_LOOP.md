# Adversarial Engineering Loop

**Status:** Target architecture for the NGEN Engineering capability; implementation is partial. This document does not authorize live execution.

## 1. Design objective

NGEN must not treat a model's confidence, a green-looking screenshot or a successful command exit as proof that a candidate works. It must build a candidate, attempt to falsify it within an explicit scope, independently reproduce any claimed failure, repair the root cause and preserve the attack as a regression fixture.

This is one capability of the existing Universal Work Runtime—not another agent platform, scheduler, journal or memory system.

## 2. Canonical ownership

| Responsibility | Owns | Must never own |
|---|---|---|
| Control / Mission | Work identity, scope, budgets, approvals, leases, permits, cancellation, retry and terminal decisions | Candidate execution or self-issued verification |
| Blue Team | Candidate implementation and repair within writable paths | Red harness, protected tests, verifier policy, evidence journal |
| Red Team | Attack hypotheses, input sequences, stress patterns and probe execution inside the exact grant | Candidate writes, harness changes, evidence mutation, scope expansion |
| Independent Verifier | Reproduction, criteria evaluation and PASS/FAIL/INCONCLUSIVE | Candidate writes, planner narrative, self-approved policy changes |
| Evidence | Canonical events, ArtifactRefs, immutable/versioned bytes and provenance | Model-authored truth or mutable "latest" artifacts |
| PHANTOM | Read-only reconstruction, replay and challenge over canonical evidence | Authorization, execution, mutation or PASS verdict |

Blue, Red and Verifier are logical roles. They do not require three autonomous LLMs. A model may propose work for a role, but the runtime enforces role permissions and the verifier owns the verdict.

## 3. One end-to-end cycle

```text
INTAKE
  └─ lock Work, target, scope, criteria, command IDs, budgets and protected paths
OBSERVE
  └─ capture baseline and exact candidate/source digests
BLUE_BUILD
  └─ produce candidate through scoped patch/CAS
SNAPSHOT
  └─ deterministic snapshot → R2 commit → read-back → full reconstruction
RED_PROBE
  └─ fresh isolated instance; read-only candidate + protected harness
CAPTURE
  └─ raw observations and proposed ExploitReceipt
VERIFY_FINDING
  └─ fresh independent verifier replays exact claim against exact digests
  ├─ VERIFIED_FINDING → stop this Red experiment immediately
  ├─ NOT_REPRODUCED → record rejection; continue only inside remaining budget
  └─ INCONCLUSIVE / HARNESS_FAILURE / ISOLATION_FAILURE → fail closed; no PASS
BLUE_REPAIR
  └─ new attempt and candidate digest; repair root cause
REGRESSION
  └─ same attack is a locked verifier test against the repaired candidate
FINAL_VERIFY
  └─ independent criteria + PHANTOM journal challenge
DELIVER or WAIT_FOR_OWNER
```

The current Bootstrap Core states remain the authoritative Work lifecycle. These are semantic phases/roles inside a Work graph, not a second scheduler. A future graph may run independent probes concurrently, but all tasks must inherit the same Work identity and attenuated grants.

## 4. Immutable role boundaries

### Blue Team

- Receives only explicit writable implementation paths.
- Cannot write `snapshotReadOnlyPaths`, verifier files, evaluator definitions, policy, journal or R2 control references.
- Produces a candidate snapshot and patch receipt bound to the exact base digest and new candidate digest.
- Cannot mark its own build or repair verified.

### Red Team

- Receives a read-only candidate snapshot and a protected harness.
- May control inputs, timing, stress sequences, environment stimuli and approved inspection surfaces.
- May not edit candidate files, harness files, verifier files or evidence.
- Every probe is bounded by the Work's scope, budget, deadline, resource policy and network policy.
- No automatic scope expansion. External security testing requires explicit written authorization and a dedicated target allowlist.

### Independent Verifier

- Runs in a fresh, separate execution trust domain with its own image digest, command registry and evaluator policy.
- Reads the exact candidate snapshot and protected verifier inputs; has no candidate write permission and no R2 credentials.
- Recomputes candidate, harness, scope and artifact digests.
- Replays the claimed input sequence from a clean baseline and records raw results.
- Returns exactly PASS, FAIL or INCONCLUSIVE. Missing, stale, contradictory, truncated or unbound evidence is INCONCLUSIVE.
- Separate Durable Object classes, registries and image definitions improve separation, but do not alone establish an independent trust root. The evaluator source, build provenance and protected test inputs must be pinned and independently governed.

## 5. ExploitReceipt contract

An ExploitReceipt is a claim plus evidence references. It is not a verdict.

Required fields:

- `schemaVersion`, `receiptId`, `workId`, `attemptId`, `claimId`.
- `targetDigest`, `scopeDigest`, `harnessDigest`, `commandDefinitionDigest`.
- `attackSequenceRef`: immutable ArtifactRef for the exact input/stimulus sequence.
- `beforeStateRef` and `afterStateRef`: immutable observations or state digests.
- `runtimeEvidenceRefs`: logs, telemetry, frame/performance samples, screenshots or crash records.
- `observedFailure`: bounded error code and classification.
- `redProviderReceiptRef`, timestamps and producer identity.
- A stable reproduction recipe with all required seeds, clocks and environment inputs.

The independent verifier creates a separate reproduction receipt bound to the same `claimId`, target, scope and harness digests, but a different attempt, producer and trust domain. The structural receipt, read-back and journal helpers are implemented in `kernel/exploit-receipt.mjs`; they do not themselves establish that the finding is real.

A SHA-256 digest proves byte identity only. It does not prove that the claimed event happened, that the screenshot is genuine, or that the producer is trustworthy. The verifier must inspect/replay the underlying evidence.

## 6. Finding classification

Use explicit, non-interchangeable outcomes:

- `VERIFIED_FINDING`: independent replay confirms a defined criterion violation.
- `NOT_REPRODUCED`: the exact claim was replayed and not confirmed.
- `FALSE_POSITIVE`: evidence shows the alleged violation is not a real contract failure.
- `INCONCLUSIVE`: required evidence is missing, ambiguous or stale.
- `HARNESS_FAILURE`: test rig/evaluator failed independently of the candidate.
- `ISOLATION_FAILURE`: execution boundary, network policy or teardown could not be established.

A process crash is not automatically an exploit. A screenshot is not automatically a proof. A failed test harness is not a Blue Team failure.

## 7. Proof-then-stop and cancellation

Stopping applies first to the current experiment, not necessarily to the whole authorized repair Work.

Immediate stop conditions:
1. Emergency stop or owner cancellation.
2. Any out-of-scope access, policy-boundary violation or isolation failure.
3. An independently verified security-boundary crossing.
4. Budget, deadline, round cap or maximum resource limit reached.

The current path records stop intent in the canonical journal, stops the local execution gate, and requests cancellation of the exact Work/attempt through the provider. The Cloudflare Durable Object writes a cancel-before-start tombstone when needed, destroys the container and confirms teardown with `inspect()`. If teardown is not confirmed, the result remains INCONCLUSIVE. Production still requires an atomic durable Mission/Work permit revocation and queued-job cancellation before the system can claim that no later task can dispatch.

A repair may begin only as a new attempt with a new candidate digest, fresh permit and preserved lineage. The same attack becomes a regression case. The system must not continue probing the already-broken target merely to accumulate more findings.

If remote termination cannot be confirmed, the result is `INCONCLUSIVE` / `ISOLATION_FAILURE`; never claim that the process was killed. No retry or resume may reuse the stale attempt/fence.

Bounded completion conditions:
- Maximum Red rounds and maximum probes per round.
- Maximum wall time, compute, memory, output and artifact bytes.
- Stop after no reproducible findings within the authorized budget.
- Stop on repeated identical failure fingerprints without new information.
- Escalate to the owner when criteria, scope, repair trade-offs or evidence remain ambiguous.

## 8. R2 and PHANTOM: one evidence chain

R2 is the immutable byte store, not the Work authority or verifier.

Use the existing content-addressed snapshot protocol for exact workspace snapshots and generic evidence artifacts. `cloudflare/r2-artifact-store-client.mjs` adapts each artifact to a one-file workspace snapshot; `createEventArtifactStore()` composes that R2 byte store with the existing canonical Event Journal. This deliberately reuses one bucket, one blob namespace and one snapshot contract rather than creating a parallel evidence API. It creates one small manifest per artifact (a future batching optimization), while content-addressed blobs deduplicate identical bytes. Use scoped immutable references and explicit retention. Do not create another journal or put R2 credentials in any Container.

Required R2 lifecycle:

1. Snapshot/ArtifactRef validated locally.
2. Reserve exact Work + attempt + digest + byte budget.
3. Upload all content-addressed blobs with create-only writes.
4. Commit the scoped reference only after all expected blobs are present.
5. Read the committed reference back from R2.
6. Reconstruct the canonical manifest and every byte.
7. Recompute lengths and SHA-256 digests.
8. Only then pass the opaque reference to the provider.
9. Verifier independently reads/reconstructs the same bytes and binds them to its receipt.

The existing snapshot client `put()` performs a read-back reconstruction, and the generic Artifact Store adapter reads each ArtifactRef back and verifies exact bytes before returning it. Current tests use in-memory R2 contract doubles; a live Cloudflare R2 test is still required before claiming the storage boundary works in production. Add lifecycle/GC for expired reservations and orphaned blobs without deleting referenced evidence.

PHANTOM reads the existing canonical journal and validates sequence/hash-chain continuity, operation pairing, completion claims, Red finding lifecycle, stop-request/enforcement pairing and verifier-resume order. It blocks completion on unconfirmed teardown, missing stop enforcement, unauthorized resume, unadjudicated/inconclusive claims or a verified finding without a later regression resolution bound to the final candidate. It checks receipt bindings and event order; it does not cryptographically authenticate external providers or reproduce a finding. Its evidence classes must remain explicit:

- OBSERVED: directly captured by a trusted runtime/provider.
- RECONSTRUCTED: derived from stored bytes/events with digest checks.
- SIMULATED: generated by a model or test simulation.
- VERIFIED: accepted by the independent verifier.

PHANTOM may report divergence, missing coverage or inconsistency. It never issues PASS and never replaces an independent filesystem/runtime observation. A caller-supplied digest is not trusted observation unless its producer and capture method are authenticated.

## 9. Provider architecture

Keep the kernel provider-neutral. The first provider candidate remains Cloudflare Durable Object Containers, with one fresh container per attempt, outbound Internet disabled, no credentials, exact image digest, bounded resource/time/output limits and confirmed destruction.

Before production acceptance:
- Execution and verification now have separate command registries and separate Dockerfile build definitions. They still share the Worker source repository and need independently pinned evaluator provenance.
- Verify that the runtime image actually started matches the configured digest.
- Add explicit `/cancel` or equivalent provider cancellation keyed by Work, attempt and fence.
- Make cancellation idempotent and race-safe with start, result, artifact upload and completion.
- Use `container.exec({ signal })` for process cancellation and `container.destroy()` for whole-container termination. A process signal alone does not kill descendants; container destruction is the stronger boundary.
- Confirm teardown by inspecting the container after destruction.
- Persist attempt state before side effects; ambiguous outcomes are reconciled, never blindly retried.
- Validate current Cloudflare account eligibility, limits, pricing and preview/beta behavior in a disposable environment.

## 10. Acceptance gates

### A. Contract and role tests
- Blue cannot patch candidate-protected harness/verifier paths.
- Red cannot patch candidate, harness, verifier or evidence.
- Verifier cannot write candidate or invoke execution registry.
- Unknown command, role, scope or schema is rejected.
- Delegated scope can only narrow.

### B. R2 tests
- Exact upload → commit → read-back → reconstruction round-trip.
- Wrong Work/attempt, expired ref, malformed ref and cross-Work read denied.
- Missing, altered, oversized or metadata-mismatched blob rejected.
- Conditional-write collision byte-compared; no overwrite.
- Partial upload cannot commit.
- Retry is idempotent; orphan cleanup never deletes referenced content.
- Live R2 run in a disposable test bucket, with the exact provider-visible snapshot digest recorded.

### C. Container tests
- Fresh execution and verification containers use different image digests and command registries.
- No host paths, secrets, R2 binding or ambient credentials enter the container.
- Public egress is actually denied.
- Timeout, explicit cancel and proof-stop destroy the whole container.
- Race tests: cancel before start, during snapshot materialization, during command, after result, repeated cancel and result-after-cancel.
- Unknown execution outcome cannot be blindly retried.
- Teardown failure is INCONCLUSIVE and blocks promotion.

### D. Verifier and evidence tests
- Verifier recomputes candidate, scope, harness, command and artifact digests.
- No execution-provider fallback.
- A stale or reused receipt is rejected.
- A forged screenshot or changed output cannot satisfy the verifier.
- PHANTOM hash-chain tampering, missing artifact and stale observation are detected.
- PASS requires the exact locked criteria and complete evidence.

### E. Adversarial vertical slice
Use a synthetic game/engineering fixture with deliberate, harmless defects. Blue produces a candidate. Red finds one reproducible issue. The verifier reproduces it. The experiment stops. Blue repairs the root cause. The exact attack is replayed as a regression. A clean final verifier passes. The entire chain survives process/Worker restart and PHANTOM reconstructs it from the canonical journal and R2 artifacts.

## 11. Implementation order

1. Consolidate PR #7–30 into one reviewable integration branch and make README/status truthful.
2. Remove verifier fallback and split verifier trust roots.
3. Finish the generic ArtifactRef/R2 evidence path and retention.
4. Implement durable permit revocation and race-safe provider cancellation.
5. Add AttackPlan and independent reproduction. ExploitReceipt, canonical journal persistence, trusted adjudication/resolution and the journal-backed resume verifier now exist in `kernel/exploit-receipt.mjs`; generic R2 artifact storage composes with the same Event Journal. The stop policy is connected to `kernel/gate.mjs` and the Cloudflare cancellation endpoint, but the Red probe executor and role-bound Work orchestration are still missing.
6. Integrate Blue/Red roles into the existing bounded Work loop; do not create a second scheduler.
7. Implement proof-then-stop, bounded rounds and regression promotion.
8. Demonstrate the full synthetic vertical slice with failure injection and restart.
9. Only then run live R2/Container acceptance in an explicitly approved disposable Cloudflare environment.
10. After acceptance, move to one pinned real-repository repair. No broad autonomous security testing until scope authorization is explicit.

## 12. Current truth

The implementation stack now includes local Bootstrap Core, R2 snapshot and generic Artifact Store adapters, Container execution and cancellation endpoints, separate DO classes/registries/images, locked command grants, content-bound ExploitReceipt persistence, trusted adjudication and regression receipts, a bounded finding-lifecycle coordinator, gate-level pause/stop/resume enforcement and PHANTOM lifecycle challenges. Each successful verifier command is now journaled with its exact output ArtifactRef; the completion receipt binds the final command to its accepted provider, immutable snapshot, attempt, command-definition digest and receipt digest. PHANTOM checks those fields against the command observation and the shared evidence list. These are still prototypes, not a production-grade adversarial engineering loop.

No live R2 read-back, live Container isolation/termination proof, production verifier trust root, Red Team probe runtime, durable Mission-level permit revocation, queued-job cancellation or real repository repair has been accepted. Keep G2/G3 open until the evidence above exists.
