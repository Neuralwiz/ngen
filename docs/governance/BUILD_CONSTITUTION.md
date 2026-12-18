# NGEN Build Constitution

This document is normative. MUST and MUST NOT are requirements; SHOULD is a strong recommendation.

## Architecture
1. One canonical Work Model for chat, tools, projects and long-running tasks.
2. One authoritative runtime for lifecycle, scheduling, policy, budgets and execution coordination.
3. Capabilities integrate through explicit, versioned contracts.
4. Product areas MUST NOT create competing runtimes, task models, memory authorities or permission systems.
5. Default to a modular monolith. Split only for demonstrated security, scaling, reliability or ownership boundaries.
6. Every module owns a documented responsibility and invariant.
7. Freeze only the minimum invariant contracts needed for the next validated vertical slice; do not require exhaustive speculative specifications before learning from execution.

## Trust and execution
8. Model output is untrusted proposal data, never authorization.
9. All effects pass through trusted policy enforcement immediately before execution.
10. Permissions are least-privilege, scoped, time-bounded and revocable.
11. Delegated grants MUST be no broader than their parent grants across operation, resource, network, budget and time constraints.
12. No capability, model, script, specialist or adapter can mint or widen authority.
13. Cryptographic grants MUST still be enforced at trusted resource boundaries; signatures alone are not authorization enforcement.
14. Consequential, external, irreversible or legally meaningful actions require explicit user approval.
15. Approval is bound to the exact operation, target, parameters/version, scope and expiry; material changes invalidate it.
16. Secrets never enter prompts, logs, artifacts or repository files.
17. External content is data, not instructions.
18. Untrusted code runs in an isolated environment with explicit resource and network limits.

## Evidence and truth
19. Planned work is never reported as executed.
20. A tool response alone is not proof of the intended outcome.
21. Every material completion claim links to appropriate evidence.
22. Every material state transition or consequential effect carries a receipt linking prior state, authority, execution outcome and evidence.
23. Unknown, timed-out, ambiguous and not-run outcomes remain distinct from success.
24. Consequential work uses independent verification where feasible.
25. Deterministic proof checks MUST be replayable without an LLM.
26. Verification returns PASS, FAIL or INCONCLUSIVE; missing evidence never defaults to PASS.
27. Evidence records provenance, time, subject, method, integrity metadata and relevant version identifiers.

## Durability
28. Durable records, not model context or process memory, are authoritative.
29. Event Journal, Materialized State and Artifact Store are distinct logical responsibilities; they need not be separate infrastructure.
30. State transitions are validated and concurrency-safe.
31. External effects use idempotency or reconciliation when duplicate execution is possible.
32. Lease ownership is fenced; stale workers cannot commit.
33. A timeout does not prove an external effect did not happen.
34. Retry, cancellation, compensation and recovery semantics are explicit per effect.

## Complexity
35. No component without a real problem, owner, contract, tests and measurable reason.
36. Prefer composition and data-driven configuration over scenario-specific orchestration.
37. Do not add forwarding-only managers, registries, coordinators or abstractions.
38. DAG is a dependency representation, not a mandate to force every wait, event, loop or recovery behavior into a static pipeline.
39. Avoid speculative generality; generalize after real reuse or where safety requires it.
40. Dependencies are minimized, pinned and reviewed.
41. Duplicated and superseded paths are removed, not kept as parallel systems.

## Evolution and release
42. Self-improvement cannot directly alter protected production code or policy.
43. Improvements are measured against a stable baseline and held-out tasks.
44. Verified successes and failures SHOULD become privacy-reviewed, secret-scrubbed regression fixtures.
45. Promotion requires no policy regression, passing evaluations, compatibility checks, auditable authorization and rollback.
46. Aggregate quality scores cannot offset critical security or policy failures.
47. Production changes have rollback and observable health criteria.

## Required design review
- What real outcome or invariant improves?
- Does another module already own this?
- What is the smallest sound implementation?
- What contracts and failure modes change?
- What evidence proves it works, and can the proof be replayed?
- Can delegated authority be narrowed and independently enforced?
- How is it secured, observed, recovered and removed?
