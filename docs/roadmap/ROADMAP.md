# Roadmap and phase gates

The roadmap is evidence-gated, not date-driven. Parallel work is allowed only where dependencies and preservation boundaries are respected.

## Phase 0 — Preservation
Inventory repositories, production resources, databases, assets, configuration and deployment metadata. Verify critical backups and restore paths. Map GitHub, Cloudflare, domains, secrets and database boundaries.
**G0 exit:** critical backups verified or accepted risk recorded; legacy production isolated from NGEN; ownership and access boundaries known.

## Phase 1 — Archaeology
Map NyaNinja, Ninja, Planka and selected projects. Inventory components, dependencies, tests, CI, security, state models and operations. Classify candidates KEEP, ADAPT, MERGE, REBUILD, RETIRE or INVESTIGATE with evidence and confidence.
**G1 exit:** every in-scope repository inventoried or explicitly excluded; high-value candidates reviewed; overlap and unknowns visible.

## Phase 2 — Architecture
Approve blueprint, Work Model, capability schemas, threat model, permissions, persistence/events/leases/recovery, platform ADRs, benchmark and implementation plan.
**G2 exit:** no unresolved critical decision affecting security, data integrity or recovery; every module owns a distinct invariant; contract tests specified.

## Phase 3 — Kernel
Build in order: schema/invariants; durable Work/Step transitions; event/audit; capability invocation and policy; budgets/deadlines/cancellation; leases/fencing/idempotency; artifact/evidence references; recovery/reconciliation; failure-injection tests.
**G3 exit:** restart recovery, concurrency, stale-worker fencing and duplicate requests tested; no policy bypass; ambiguous effects stay unknown until reconciled.

## Phase 4 — Intelligence
Provider-neutral model interface; structured intent/plan proposals; capability discovery; graph generation/validation; bounded observe-reflect-replan; cost-aware routing.
**G4 exit:** planner cannot execute or authorize; invalid plans rejected; adaptation respects budget, policy and user constraints.

## Phase 5 — Capabilities
Prioritize by archaeology and benchmark evidence. Candidate sequence: read-only research; isolated engineering; browser interaction; game creation composition; preparation-first Life Admin; creative capabilities.
**G5 exit:** every capability passes contract, security, failure and verification tests; no second work model/runtime.

## Phase 6 — Reality and validation
Held-out benchmarks, independent verification, adversarial tests, recovery/fault injection, cost/latency/quality comparison, operational runbooks and observability.
**G6 exit:** release thresholds met; limitations documented; critical risks closed; rollback and incident response rehearsed.

## Phase 7 — Evolution
Generate improvement hypotheses from evidence, test isolated candidates against fixed baselines and held-out tasks, run security/compatibility/regression checks, require authorized promotion and preserve rollback.
**G7 exit:** improvement cannot self-authorize, self-promote or weaken policy.

Testing, observability, security and cost measurement begin in Phase 3, not at the end.
