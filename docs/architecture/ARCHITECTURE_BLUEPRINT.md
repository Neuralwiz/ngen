# Architecture Blueprint

**Status:** Design baseline; provisional until G2 approval. The minimum contracts below are the only contracts intended to be frozen before the first vertical slice.

## Product definition

NGEN is a general-purpose intelligent work system. It turns user intent into durable work, composes permitted capabilities, executes through a controlled runtime, observes outcomes, verifies deliverables and returns traceable results.

## Logical architecture

### Intelligence
Interpretation, reasoning, planning, model selection, reflection and proposed adaptation. It uses stable contracts, has no direct access to credentials or execution primitives, and emits structured proposals with assumptions and uncertainty. It cannot authorize or execute.

### Universal Runtime
The single authority for work lifecycle and execution coordination:
- Validate work and step transitions.
- Persist state and material event history.
- Schedule work and manage leases/fencing.
- Enforce budgets, deadlines, cancellation and retry rules.
- Resolve capabilities and invoke approved adapters.
- Record effects, artifacts and evidence references.
- Reconcile ambiguous external outcomes.

### Capability System
A contract catalog and adapter boundary, not a collection of independent agent engines. Candidate families include web, research, engineering, game creation, administration and creative production. Families are product groupings, not privileged subsystems.

### Reality & Trust
Cross-cutting identity, authorization, policy, approval, sandboxing, evidence provenance, verification, audit and retention. These controls are mandatory, not optional tools.

### Evolution
A governed improvement loop that turns verified outcomes and failures into evaluation fixtures, tests candidate changes against stable baselines and promotes only measured, policy-compliant improvements. It cannot modify protected production behavior or authorize its own promotion.

### Durable data foundation
Canonical work state, material event history, artifacts, evidence references, capability metadata and governed user context. Keep three concerns distinct:
- **Event Journal:** append-only record of accepted facts and state transitions.
- **Materialized State:** current queryable state derived from accepted transitions and updated under concurrency control.
- **Artifact Store:** immutable or versioned bytes addressed by digest, with explicit retention and access policy.

These are logical responsibilities, not a requirement for three databases or services. Separate storage technologies require a demonstrated access, scale or isolation need.

## Control plane and execution plane

**Control plane:** validates proposals, applies policy, allocates resources, schedules work and manages approvals.  
**Execution plane:** performs effects through constrained adapters, returns observations and emits evidence.

They may initially be one deployable codebase but have distinct authority and interfaces. Intelligence cannot call adapters directly.

## Universal Work Model

- **Work:** user goal, scope, constraints, owner, lifecycle and completion criteria.
- **Step:** bounded operation, dependencies, input/output contracts, attempts and status.
- **Effect:** attempted or completed interaction with an external or mutable system.
- **Artifact:** durable output such as code, document, report, image, game build or draft.
- **Evidence:** provenance-bearing observation supporting a claim or verification result.

Events, approvals, leases, budgets and capability versions support these entities; they must not become competing work models.

## Minimum invariant contracts

Freeze only these contracts before the first vertical slice. Other schemas should emerge from demonstrated requirements.

### 1. Work

A Work record must carry:
- Stable work ID and schema version.
- User intent, scope and explicit constraints.
- Current lifecycle state and optimistic concurrency version.
- Completion criteria and verification policy.
- Budget/deadline envelope and cancellation state.
- References to its plan, events, artifacts and evidence.

A plan is a proposal until the runtime validates and accepts it. Work state is not inferred from chat history.

### 2. Event

An Event is an immutable record of an accepted fact or transition. Minimum fields:
- Event ID, Work ID and optional Step ID.
- Monotonic sequence within its authoritative stream.
- Event type and schema version.
- Causal parent/correlation reference where applicable.
- Timestamp and actor/authority identity.
- Payload digest and integrity metadata.

The journal is append-only at the application boundary. Hash chaining can make tampering detectable, but does not by itself make storage immutable; access controls, protected retention and independent integrity checks are also required. Event append and corresponding materialized-state update must have a defined atomicity boundary.

### 3. ArtifactRef

An ArtifactRef identifies bytes independently of a filename or storage location:
- Algorithm and digest (SHA-256 initially).
- Byte length and media/content type.
- Immutable object/version reference.
- Producer Work/Step and creation event.
- Provenance, sensitivity classification and retention policy.

The digest verifies content identity, not correctness, safety or provenance by itself. Storage authorization and lifecycle remain explicit.

### 4. CapabilityContract

Every capability version declares:
- Stable identity, version and operation names.
- Input/output schemas and compatibility behavior.
- Effect types and side-effect classification.
- Required permissions and supported attenuation.
- Idempotency, timeout, cancellation and reconciliation semantics.
- Resource, budget and network requirements.
- Evidence emitted and supported verification methods.
- Recovery/compensation behavior and known limitations.

Discovery is not authorization. A contract describes what the adapter can actually guarantee, not merely what it advertises.

### 5. VerifyVerdict

A verifier returns one of:
- **PASS:** stated criteria are satisfied by sufficient evidence.
- **FAIL:** evidence demonstrates a criterion was not met.
- **INCONCLUSIVE:** evidence is missing, ambiguous, stale or not independently checkable.

The verdict references target digest(s), runner receipt(s), observations, verifier identity/version, ruleset version and evidence. A model-generated assertion is not, by itself, verification.

## Dynamic planning

Represent work as a dependency graph, not a fixed pipeline. Steps may be sequential, parallel, conditional or waiting. Intelligence proposes graph changes; runtime validates dependencies, cycles, budget, permissions and history before applying them. Completed steps are not silently rewritten.

DAG is a useful representation for dependencies, not the entire execution semantics. The work graph must also support waits, external signals, bounded iteration, interruption, resume and replanning. No capability family owns a separate workflow engine.

## Capability attenuation and delegation

Permissions are grants over concrete resources and operations, not broad role labels. Every grant has an issuer, subject, scope, constraints, expiry, audience and revocation/validity policy.

When work is delegated, the child grant must be an attenuation of the parent grant: it may narrow operations, resources, network destinations, time and budget, but it MUST NOT widen them. A delegated specialist, sandbox, script or adapter cannot mint authority or convert model instructions into grants.

Use a signed, tamper-evident grant/delegation representation where it materially improves enforcement. UCAN- or Macaroon-like designs are candidates, not an implementation mandate. Cryptographic tokens do not replace enforcement: every resource access must be checked at a trusted boundary, with replay protection, expiry, audience binding, revocation strategy and bounded delegation depth. Secrets are never embedded in bearer grants.

Approvals are bound to the exact effect: capability and operation, target, normalized parameters or their digest, relevant artifact/version, scope, expiry and one-time/replay policy. A material change invalidates the approval. Approval is not a reusable general permission.

## Effects and proof-carrying transitions

Classify effects as read-only, reversible write, consequential write, irreversible or unknown. Unknown defaults to deny or explicit approval. Record target, authorization, approval, idempotency, attempt, correlation ID, outcome and evidence.

Every material transition that consumes meaningful budget, changes durable state or affects an external system must carry a transition receipt. The receipt links:
- Prior state/version and proposed transition.
- Policy decision and applicable grant/approval.
- Capability and adapter version.
- Input and target digests where applicable.
- Execution receipt and observed outcome.
- Resulting artifact/evidence references.
- Verification requirement and status.

A receipt makes a transition auditable; it does not automatically make the transition correct. Verification remains a separate decision. Do not promise exactly-once execution across external systems; use idempotency and reconciliation where possible.

## Verification and replay

Separate generation/execution from judgment. Prefer deterministic checks: hashes, schemas, policy assertions, tests, bounded diffs, HTTP outcomes and DOM assertions. For checks requiring broader interpretation, use an independently configured verifier that receives the target and evidence, not the generator's hidden reasoning or self-assessment.

A verification replay must run from pinned inputs, artifacts, verifier rules and relevant tool/runtime versions. It must be possible to re-check the proof without invoking an LLM when the proof consists of deterministic checks. If a check depends on nondeterministic external state, preserve the original observation and label replay as evidence revalidation rather than pretending the external world can be recreated.

## First vertical slice: isolated Engineering

The first end-to-end architecture test is a deliberately narrow, local/repository-scoped workflow:

1. **repo.snapshot** — create a read-only, content-addressed snapshot and manifest.
2. **build.run** — execute a declared build/test command in an isolated workspace with bounded resources.
3. **probe.run** — run a deterministic probe against the build or test output and preserve observations.
4. **patch.propose/apply** — propose a bounded patch; policy checks scope and diff limits; apply only to an isolated working copy using compare-and-swap against the expected base digest.
5. **verify.replay** — independently run the declared checks against the resulting digest and produce a replayable verdict.
6. **deliver** — return the diff, artifacts, receipts, verdict and limitations. No production deployment or external repository mutation is part of this first slice.

This sequence is a test fixture, not a hardcoded universal workflow. The runtime must support other valid graph shapes. Start with one small, deterministic fixture repository and one known defect. Keep the patch application isolated and require a passing verifier before calling the slice successful.

### Vertical-slice acceptance criteria

- Work and every accepted transition survive process restart.
- Event, materialized state and artifact references remain consistent.
- Duplicate requests do not create duplicate effects; ambiguous outcomes remain unknown until reconciled.
- A stale worker cannot commit after lease/fence ownership changes.
- Every write is scoped to the isolated workspace and passes policy.
- Child grants are no broader than parent grants.
- The verifier does not trust the generator's claim.
- The verification proof can be replayed without an LLM.
- PASS, FAIL and INCONCLUSIVE are all tested.
- A complete delivery links exact artifact digests, diff, receipts and verdict.

## Evaluation-driven evolution

Every verified failure and useful success may become a versioned fixture, subject to privacy, licensing and secret-scrubbing review. Fixtures record task intent, permitted scope, starting artifact, expected properties, evaluation method and provenance.

A capability, model-routing rule or planner change progresses through experimental → evaluated → eligible → default. Promotion requires:
- No policy or security regression.
- Required correctness and reliability thresholds.
- Comparison against the current baseline on fixed fixtures.
- Held-out evaluation to detect overfitting.
- Cost/latency measurement and compatibility checks.
- Auditable human/authorized release approval and rollback path.

Aggregate score cannot compensate for a critical policy violation. Candidate improvements never self-promote.

## Status semantics

At minimum: proposed, ready, running, succeeded, failed, blocked, cancelled, unknown and not_run. Unknown and not_run never satisfy success criteria.

## Persistence and recovery

Durable state is authoritative. Persist transitions transactionally, use version checks, fence stale workers, checkpoint long-running work, make retries operation-specific, reconcile uncertain effects before retrying, support cancellation, hash durable artifacts and define retention/deletion before production.

## Intelligence and model routing

Use a provider-neutral interface for requests, structured outputs, proposals, streaming and usage metadata. Route by task difficulty, quality, latency, context, availability and cost. Validate model output and apply policy before action.

## Memory and knowledge

Distinguish user-provided context, work history, retrieved knowledge, observations, verified facts, hypotheses and lessons. Track provenance and freshness. Memory is not authority and cannot silently override current instructions or evidence.

## Security boundaries

Threat model prompt injection, malicious files/sites, credential exposure, tool abuse, cross-tenant access, sandbox escape, supply-chain compromise, replay, stale workers and data exfiltration.

## Deployment posture

Modular monolith by default. Workers, Durable Objects, Workflows and R2 are candidate Cloudflare building blocks, not irrevocable choices. Decide only after workload, consistency, execution duration, isolation, region and cost requirements are documented.

## First-kernel non-goals

No multi-agent prerequisite, custom foundation model, separate runtime per capability, speculative microservices, autonomous privilege escalation, automatic production self-modification, premature marketplace or UI-first development.
