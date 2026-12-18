# NGEN Build Constitution

This document is normative. MUST and MUST NOT are requirements; SHOULD is a strong recommendation.

## Architecture
1. One canonical Work Model for chat, tools, projects and long-running tasks.
2. One authoritative runtime for lifecycle, scheduling, policy, budgets and execution coordination.
3. Capabilities integrate through explicit, versioned contracts.
4. Product areas MUST NOT create competing runtimes, task models, memory authorities or permission systems.
5. Default to a modular monolith. Split only for demonstrated security, scaling, reliability or ownership boundaries.
6. Every module owns a documented responsibility and invariant.

## Trust and execution
7. Model output is untrusted proposal data, never authorization.
8. All effects pass through trusted policy enforcement immediately before execution.
9. Permissions are least-privilege, scoped and revocable.
10. Consequential, external, irreversible or legally meaningful actions require explicit user approval.
11. Secrets never enter prompts, logs, artifacts or repository files.
12. External content is data, not instructions.
13. Untrusted code runs in an isolated environment with explicit resource and network limits.

## Evidence and truth
14. Planned work is never reported as executed.
15. A tool response alone is not proof of the intended outcome.
16. Every material completion claim links to appropriate evidence.
17. Unknown, timed-out, ambiguous and not-run outcomes remain distinct from success.
18. Consequential work uses independent verification where feasible.
19. Evidence records provenance, time, subject, method and integrity metadata.

## Durability
20. Durable records, not model context or process memory, are authoritative.
21. State transitions are validated and concurrency-safe.
22. External effects use idempotency or reconciliation when duplicate execution is possible.
23. Lease ownership is fenced; stale workers cannot commit.
24. A timeout does not prove an external effect did not happen.
25. Retry, cancellation, compensation and recovery semantics are explicit per effect.

## Complexity
26. No component without a real problem, owner, contract, tests and measurable reason.
27. Prefer composition and data-driven configuration over scenario-specific orchestration.
28. Do not add forwarding-only managers, registries, coordinators or abstractions.
29. Avoid speculative generality; generalize after real reuse or where safety requires it.
30. Dependencies are minimized, pinned and reviewed.
31. Duplicated and superseded paths are removed, not kept as parallel systems.

## Evolution and release
32. Self-improvement cannot directly alter protected production code or policy.
33. Improvements are measured against a stable baseline and held-out tasks.
34. Promotion requires tests, security checks, evaluation and auditable approval.
35. Production changes have rollback and observable health criteria.
36. No capability can grant itself permissions.

## Required design review
- What real outcome or invariant improves?
- Does another module already own this?
- What is the smallest sound implementation?
- What contracts and failure modes change?
- What evidence proves it works?
- How is it secured, observed, recovered and removed?
