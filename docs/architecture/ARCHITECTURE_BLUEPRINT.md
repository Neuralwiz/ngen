# Architecture Blueprint

**Status:** Design baseline; provisional until G2 approval.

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

### Durable data foundation
Canonical work state, material event history, artifacts, evidence references, capability metadata and governed user context. Separate storage technologies require a demonstrated access, scale or isolation need.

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

## Dynamic planning
Represent work as a dependency graph, not a fixed pipeline. Steps may be sequential, parallel, conditional or waiting. Intelligence proposes graph changes; runtime validates dependencies, cycles, budget, permissions and history before applying them. Completed steps are not silently rewritten.

## Status semantics
At minimum: proposed, ready, running, succeeded, failed, blocked, cancelled, unknown and not_run. Unknown and not_run never satisfy success criteria.

## Capability contract
Every capability version declares identity, operations, input/output schemas, permissions, side-effect class, resource limits, dependencies, timeout/cancellation/retry semantics, idempotency/reconciliation, evidence emitted, verification and compatibility policy.

Discovery is not authorization. Runtime policy evaluates every invocation in context.

## Effects and correctness
Classify effects as read-only, reversible write, consequential write, irreversible or unknown. Unknown defaults to deny or explicit approval. Record target, authorization, approval, idempotency, attempt, correlation ID, outcome and evidence. Do not promise exactly-once execution across external systems; use idempotency and reconciliation where possible.

## Persistence and recovery
Durable state is authoritative. Persist transitions transactionally, use version checks, fence stale workers, checkpoint long-running work, make retries operation-specific, reconcile uncertain effects before retrying, support cancellation, hash durable artifacts and define retention/deletion before production.

## Intelligence and model routing
Use a provider-neutral interface for requests, structured outputs, proposals, streaming and usage metadata. Route by task difficulty, quality, latency, context, availability and cost. Validate model output and apply policy before action.

## Memory and knowledge
Distinguish user-provided context, work history, retrieved knowledge, observations, verified facts, hypotheses and lessons. Track provenance and freshness. Memory is not authority and cannot silently override current instructions or evidence.

## Verification and delivery
Define completion criteria and verification plan. Use independent verification for consequential work. Delivery includes artifacts, result, limitations and evidence references.

## Security boundaries
Threat model prompt injection, malicious files/sites, credential exposure, tool abuse, cross-tenant access, sandbox escape, supply-chain compromise, replay, stale workers and data exfiltration.

## Deployment posture
Modular monolith by default. Workers, Durable Objects, Workflows and R2 are candidate Cloudflare building blocks, not irrevocable choices. Decide only after workload, consistency, execution duration, isolation, region and cost requirements are documented.

## First-kernel non-goals
No multi-agent prerequisite, custom foundation model, separate runtime per capability, speculative microservices, autonomous privilege escalation, automatic production self-modification, premature marketplace or UI-first development.
