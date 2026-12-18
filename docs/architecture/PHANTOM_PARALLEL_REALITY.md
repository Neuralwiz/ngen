# PHANTOM — Parallel Reality and Evidence Mirror

**Status:** Proposed architecture contract; implementation is intentionally staged.  
**Scope:** NGEN's existing Universal Runtime, Event Journal, Artifact Store, R2 snapshot staging and Verification boundary.  
**Decision:** PHANTOM is a cross-cutting observation/reconstruction/challenge capability, not a second runtime, second journal, autonomous agent or alternate source of truth.

## 1. Purpose

PHANTOM gives NGEN a disciplined way to compare what a user asked for, what the runtime accepted and authorized, what adapters attempted, what the environment was observed to do, what independent verification established, and what the system currently believes.

The output is an evidence-backed account of **reality, belief, and divergence**. A model assertion, planned action, simulation or missing observation must never be promoted into a fact.

The authoritative Work state remains owned by the Universal Runtime; accepted events remain in the Event Journal; bytes remain in the Artifact Store.

## 2. Architectural placement

PHANTOM is a set of consumers and projections over existing NGEN contracts:

- **Universal Runtime:** emits accepted lifecycle and effect events; owns state transitions, permissions, leases, budgets and reconciliation.
- **Event Journal:** canonical ordered record of accepted facts and transitions. PHANTOM does not create a competing journal.
- **Artifact Store / R2:** stores content-addressed snapshots, outputs and evidence blobs under explicit access and retention policy. R2 is blob storage, not the authority for Work state or event ordering.
- **Verifier:** independently evaluates claims against pinned inputs and observations. PHANTOM can request or organize challenges but cannot issue PASS on the verifier's behalf.
- **PHANTOM projections:** reconstruct timelines, compare expected and observed state, run safe simulations and surface divergence. Projections are disposable and rebuildable from canonical inputs.

The first implementation should be a modular package inside the existing deployable system. Do not introduce a new service, database, Durable Object class or agent until a measured isolation, throughput or coordination requirement justifies it.

## 3. Reality model: four distinct evidence classes

| Class | Meaning | May prove a real-world outcome? |
|---|---|---|
| OBSERVED | Direct runtime/tool/environment observation with provenance | Only the specific fact observed |
| RECONSTRUCTED | State derived by replaying accepted events and pinned artifacts | Only to the completeness of event coverage |
| SIMULATED | Result produced in a controlled hypothetical execution | No; never proof of a real effect |
| VERIFIED | A verifier's verdict tied to target digests, rules and evidence | Yes, but only for the stated criteria and scope |

Divergence and unknown are orthogonal findings, not evidence classes:

- **DIVERGENCE:** two comparable claims or states disagree.
- **UNKNOWN:** required evidence is absent, stale, ambiguous or outside instrumentation coverage.

A result may be RECONSTRUCTED + UNKNOWN: the timeline can be replayed while an external effect remains unobserved. Never collapse these distinctions into one confidence score.

## 4. Operating modes

### 4.1 OBSERVE — low-cost event capture

Capture accepted, material events at trusted boundaries:

- user intent reference and normalized constraints;
- plan proposal digest and runtime acceptance/rejection;
- authorization, approval and policy decision references;
- Work/Step/attempt lifecycle transitions;
- operation idempotency keys carried consistently across operation start, settlement, verifier receipt and completion receipt;
- adapter invocation identity and bounded parameter digest;
- precondition and postcondition observations;
- artifact and snapshot references;
- verifier invocation, ruleset identity and verdict;
- a post-verification read of the exact target, recorded as a target observation before a completion receipt;
- timeout, cancellation, retry, lease expiry and reconciliation outcome.

Capture metadata and references by default, not unrestricted prompt text, file contents, credentials, browser bodies or email/document contents. Sensitive raw evidence requires explicit data classification, encryption, access policy and retention decision. Redaction must happen before persistence, not only in the UI.

Observation is not omniscient. Every stream declares instrumentation coverage and known blind spots. PHANTOM must say when an event could have occurred outside the observed boundary.

### 4.2 REPLAY — reconstruct a point-in-time view

Given a Work ID and event sequence/checkpoint, reconstruct Work and Step states, accepted plan and policy decisions, execution attempts and outcomes, artifacts and snapshot identities, verification state, and unresolved or ambiguous effects.

Replay is a pure projection: it must not invoke adapters, resend requests, repeat writes, send messages, publish, deploy or otherwise reproduce external effects. It consumes recorded observations and immutable references only.

A replay is reproducible only when its event range, schema versions, projection version, artifact digests and relevant runtime/verifier versions are pinned. If any dependency is missing, return INCONCLUSIVE with the missing dependency named.

### 4.3 SHADOW — hypothetical execution

Run a candidate plan, patch or recovery strategy against a pinned snapshot in a separate disposable sandbox.

Hard boundaries:

- separate sandbox identity and filesystem from real execution;
- no inherited secrets, credentials, session cookies or production bindings;
- network denied by default; only explicit, narrow test fixtures may be enabled;
- bounded CPU, memory, process count, output, disk and wall time;
- no access to live external accounts or production endpoints;
- deterministic fixtures and pinned tool/runtime versions where possible;
- output labelled SIMULATED and stored separately from real artifacts.

Shadow execution is unavailable when the source snapshot is incomplete, sensitive data is not safely handled, or the required runtime cannot be pinned. It must not silently fall back to the host or real environment.

### 4.4 CHALLENGE — try to falsify completion claims

For each material completion claim, construct a challenge from declared acceptance criteria:

- Does the claimed artifact digest exist?
- Does the artifact match the digest and expected scope?
- Did the required command actually run, or is it merely marked planned?
- Do the tests apply to the exact candidate revision?
- Is the verifier independent of the generator's assertion?
- Does the evidence predate the final change or refer to a different attempt?
- Is there an unresolved external effect or stale lease?
- Does the observed state still match the claimed final state?

The challenge result is a normal verification request with provenance. It does not rewrite runtime state or grant permissions. Missing evidence yields INCONCLUSIVE, not PASS. PHANTOM itself never issues PASS: even a consistent journal challenge remains INCONCLUSIVE until the independent verifier evaluates the exact target and criteria.

## 5. Canonical event envelope

Use the existing Event contract from the Architecture Blueprint. PHANTOM should require these semantics where applicable, without forcing every event to carry every field:

- eventId: globally unique immutable event identity;
- workId, optional stepId and attemptId;
- streamId and monotonic sequence within the authoritative stream;
- eventType and schemaVersion;
- occurredAt (source time) and recordedAt (trusted journal time);
- actor and authority (user, runtime, adapter, verifier, external source);
- causationId, correlationId and optional parent event;
- effectClass and sideEffectStatus when an effect is involved;
- payloadDigest and references to separately stored payload/artifacts;
- instrumentationSource, coverage marker and provenance;
- previousEventHash and eventHash for stream integrity.

Hash a canonical, versioned encoding. Do not hash arbitrary JSON serialization without a defined canonicalization rule. Sequence allocation and append concurrency are owned by the authoritative journal boundary, not by a client clock.

Use separate occurredAt and recordedAt: wall clocks can drift, arrive late or be manipulated. Ordering is determined by stream sequence, not timestamps.

## 6. Integrity and storage model

### 6.1 Event journal

The journal is append-only at the application boundary. Each accepted event links to the previous event hash. Periodically create a checkpoint over a bounded event range (for example, a Merkle root or signed stream-head statement).

A hash chain detects edits only if a trusted checkpoint or independently held head exists. It does not prevent a privileged operator from rewriting the entire chain and recomputing hashes. Stronger tamper evidence requires protected access, retention controls, independent checkpoint custody or an external attestation boundary.

The runtime must define an atomicity strategy between event append and materialized Work-state updates. Do not assume that writing an event to R2 and updating a Durable Object/SQLite row is one transaction. Prefer the existing authoritative transactional journal/state boundary, then publish immutable evidence blobs and references through an outbox/reconciliation pattern. Orphaned blobs are safe to collect only after reference and retention checks.

### 6.2 R2 artifact and snapshot storage

R2 stores immutable content-addressed bytes: workspace snapshots, event payload blobs when justified, verifier output, patch artifacts and checkpoint bundles.

- Use create-only conditional writes for immutable keys.
- Verify digest and byte length on ingress and when materializing evidence for a verifier.
- Treat a timeout after upload as an ambiguous outcome; reconcile by retrying the same idempotent conditional write and checking exact bytes/metadata.
- Bind references to Work, attempt, tenant/owner, purpose and expiry/retention policy.
- Keep temporary reservations, committed snapshots and durable evidence as distinct lifecycle classes.
- Logical reference expiry is not physical deletion. Garbage collection must account for references, retention holds, audit requirements and concurrent readers.
- Do not store raw conversation history or secrets by default.

R2's strong consistency and atomic conditional writes are useful for content-addressed storage, but they do not supply event-stream ordering, multi-object transactions, access policy by themselves or proof that an artifact is correct.

### 6.3 PHANTOM projections

Timelines, state graphs, divergence indexes and comparison summaries are derived data. They may be cached or rebuilt. They are never authoritative and must always link back to the event range, source artifacts and projection version used to create them.

## 7. Divergence model

Compare only claims with compatible scope and provenance:

- **Intent ↔ accepted plan:** plan omits or changes a user constraint.
- **Plan ↔ authorization:** a proposed action exceeds the granted scope.
- **Authorization ↔ execution:** adapter attempted an action outside the grant or after expiry.
- **Execution ↔ observation:** tool reported success but target state does not show the expected change.
- **Observation ↔ verification:** observed output exists but does not satisfy acceptance criteria.
- **Verification ↔ current state:** artifact changed after it was verified.
- **Current state ↔ reconstructed state:** event coverage is incomplete or a transition is missing.

A divergence finding contains compared subjects, scope, source references, detection rule/version, severity, confidence rationale, and recommended next safe action. It must not auto-correct. The runtime decides whether to pause, reconcile, request approval or continue.

## 8. Safety and privacy invariants

1. PHANTOM is read-only against canonical Work state.
2. Simulation never has production credentials or live side-effect authority.
3. Replay never replays effects.
4. A simulation result cannot satisfy a real-world completion criterion.
5. A model cannot edit, delete or rewrite accepted events.
6. No event is silently fabricated to fill a gap; inferred events are explicitly labelled as inference.
7. Secret-bearing values and sensitive content are redacted before durable capture.
8. User data is tenant/owner scoped; cross-Work references are denied unless explicitly authorized.
9. Retention and deletion are first-class policy decisions; immutable evidence does not mean indefinite retention of personal data.
10. Unknown external outcomes are reconciled before another potentially duplicating attempt.
11. PHANTOM cannot authorize itself, promote a candidate, merge code or deploy.
12. All PHANTOM operations are bounded, budgeted and themselves journaled without recursively mirroring the mirror.

## 9. Opportunities unlocked

### A. Reality Drift detection
Show where intent, plan, execution, evidence and final state diverged. This is the earliest useful feature because it can prevent false completion claims without autonomous simulation.

### B. Safe recovery rehearsal
Before a retry or rollback, reconstruct the last known state and simulate candidate recovery paths. The runtime still authorizes the chosen real action.

### C. Regression memory
Turn verified failures and successful repairs into replayable, privacy-safe fixtures. Compare a new candidate against a stable baseline and holdout tasks. This feeds the governed Evolution loop without allowing self-promotion.

### D. Causal debugging
Correlate a failure with the exact attempt, lease, snapshot, adapter version, policy decision and verifier evidence. Distinguish root-cause evidence from temporal coincidence.

### E. Capability reliability profiles
Measure observed failure classes, ambiguity rates, verification coverage and recovery outcomes per capability/version. Do not reduce trust to one opaque score; expose sample size, scope and confidence limitations.

### F. Change impact forecasting
Compare a proposed change against recorded dependency and behavior evidence, then run shadow tests on affected fixtures. Predictions remain predictions until real verification.

### G. Reproducible incident investigation
Produce a portable evidence bundle with pinned event ranges, digests, redaction manifest, verifier rules and a replay recipe. A reviewer can independently inspect what happened without access to the model's hidden reasoning.

### H. Human-operable control surface
Give the operator one concise timeline: requested, authorized, attempted, observed, verified, unresolved. Every row links to evidence and makes unknowns visible instead of hiding them behind progress language.

## 10. Delivery sequence and acceptance gates

### PHANTOM-0 — contract and vocabulary
- Freeze evidence classes, operating modes, divergence semantics and privacy defaults.
- Map existing Event Journal, ArtifactRef, snapshot and verifier contracts.
- Identify missing instrumentation at trusted boundaries.
- No new storage service and no production behavior change.

**Accept when:** architecture review confirms PHANTOM consumes existing contracts and has no competing authority.

### PHANTOM-1 — observe and explain
- Add typed event-source coverage metadata.
- Build a deterministic timeline projection from existing journal events.
- Add a claim/evidence comparison report with explicit UNKNOWN and DIVERGENCE.
- Add schema and projection version pinning.

**Accept when:** a synthetic Work can be reconstructed after restart; missing events are surfaced; replay causes zero adapter calls; every displayed fact links to source evidence; the real bootstrap loop exposes a read-only inspect operation; operation, verification and completion receipts share one idempotency key; a post-verification target observation is required before completion can be considered internally consistent.

### PHANTOM-2 — integrity and R2 evidence bundles
- Connect the existing R2 snapshot staging adapter only after its protocol passes adversarial review and real live integration tests.
- Add immutable event/evidence bundle references and checkpoint verification.
- Define retention, tombstones, garbage collection and access controls before durable raw evidence is enabled.

**Accept when:** upload timeout, duplicate upload, tampered bytes, expired reference, cross-Work access and partial commit tests all behave fail-closed; a reviewer can verify a bundle from pinned digests.

### PHANTOM-3 — challenge verifier
- Convert completion criteria into deterministic challenge checks.
- Verify the exact artifact/revision and evidence range.
- Keep verifier isolation as a separate security prerequisite; a separate process alone is not an independent trust domain.

**Accept when:** deliberately false completion claims are rejected or marked INCONCLUSIVE, and a model assertion alone can never produce PASS.

### PHANTOM-4 — isolated shadow execution
- Add a disposable, network-denied execution environment using the approved sandbox provider.
- Run candidate patches and recovery strategies against pinned snapshots.
- Keep simulated artifacts and receipts separate from real execution artifacts.

**Accept when:** shadow cannot reach credentials or production endpoints, cannot modify real workspace state, and all results remain SIMULATED until a real execution is separately verified.

### PHANTOM-5 — governed learning loop
- Promote only privacy-safe, verified fixtures into baseline/holdout evaluation sets.
- Compare candidate system versions using stable task suites and explicit regression thresholds.
- Require human/operator authorization for protected production promotion.

**Accept when:** improvement claims are reproducible, regression checks are independent, and PHANTOM has no self-promotion authority.

## 11. Non-goals and rejected shortcuts

- Not a second NGEN instance running continuously beside the first.
- Not a recursive copy of every prompt, token, file and tool payload.
- Not a new event-sourcing rewrite of every subsystem.
- Not a dashboard that treats green status as proof.
- Not a generic confidence score that hides missing evidence.
- Not automatic replay of external effects.
- Not a shadow environment that quietly shares host credentials or network.
- Not an immutable-storage claim based only on SHA-256 or R2 object naming.
- Not an excuse to add Durable Objects, Containers or paid resources before a tested need exists.

## 12. First vertical slice

The first practical PHANTOM demonstration should use the existing synthetic bootstrap fixture:

1. Create a Work with one explicit regression criterion.
2. Record accepted plan, policy decision, attempt, snapshot reference, patch artifact and verifier result.
3. Build the PHANTOM timeline from the journal.
4. Deliberately inject one false claim (for example, mark a patch as applied while preserving the original file digest).
5. Confirm PHANTOM reports a plan/execution or execution/observation divergence and does not report completion.
6. Replay the timeline after process restart and compare its projection digest.
7. Confirm replay made no external calls and that a missing observation yields INCONCLUSIVE.

This is a contract test, not proof of production sandbox isolation or a real-repository repair. The first genuine repository repair remains a separate acceptance milestone.

---

**Decision summary:** Adopt PHANTOM as a cross-cutting, evidence-bound capability over the existing Runtime, Journal, Artifact Store and Verifier. Build OBSERVE and REPLAY first; add CHALLENGE next; permit SHADOW only after isolated execution is real. Keep canonical reality singular and every hypothetical world explicitly labelled.
