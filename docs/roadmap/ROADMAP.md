# Roadmap and phase gates

The roadmap is evidence-gated, not date-driven. The goal is to learn from a real end-to-end slice early without skipping preservation, security or architecture decisions. Parallel work is allowed only where dependencies and preservation boundaries are respected.

## Phase 0 — Preservation
Inventory repositories, production resources, databases, assets, configuration and deployment metadata. Verify critical backups and restore paths. Map GitHub, Cloudflare, domains, secrets and database boundaries.
**G0 exit:** critical backups verified or accepted risk recorded; legacy production isolated from NGEN; ownership and access boundaries known.

## Phase 1 — Archaeology
Map NyaNinja, Ninja, Planka and selected projects. Inventory components, dependencies, tests, CI, security, state models and operations. Classify candidates KEEP, ADAPT, MERGE, REBUILD, RETIRE or INVESTIGATE with evidence and confidence.
**G1 exit:** every in-scope repository inventoried or explicitly excluded; high-value candidates reviewed; overlap and unknowns visible.

## Phase 2 — Minimum architecture
Approve the minimum invariant contracts: Work, Event, ArtifactRef, CapabilityContract and VerifyVerdict. Define the threat model and trust boundaries, exact-action approval semantics, grant attenuation requirements, event/state atomicity, artifact integrity and the first vertical-slice fixture. Record unresolved implementation choices as explicit ADRs; do not speculatively design every future capability.
**G2 exit:** critical safety, data-integrity and recovery decisions for the first slice are resolved; contracts and acceptance tests are reviewable; no competing runtime or authority model exists.

## Phase 3 — Kernel through a vertical slice

A narrowly scoped pre-G2 prototype spike may be used to test assumptions with synthetic, trusted fixtures. Such a spike is not G3 implementation acceptance and must not execute arbitrary external code. The durable kernel build and any expansion beyond the spike remain gated on G2 approval.

Build only the kernel surface required by the isolated Engineering slice: durable Work/Step transitions; Event Journal and materialized state; capability invocation and policy; scoped/attenuated grants; bounded execution; leases/fencing/idempotency; content-addressed artifacts/evidence; deterministic verification and replay; recovery and failure-injection tests.
First slice: repo.snapshot → build.run → probe.run → patch.propose/apply (isolated CAS workspace) → verify.replay → deliver. No production deployment or external repository mutation.
**G3 exit:** the complete slice survives restart; stale workers are fenced; duplicate/ambiguous effects are reconciled; child authority cannot exceed parent authority; verifier is independent; deterministic proof replay requires no LLM; PASS/FAIL/INCONCLUSIVE are tested.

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
Generate improvement hypotheses from evidence, test isolated candidates against fixed baselines and held-out tasks, run security/compatibility/regression checks, require authorized promotion and preserve rollback. Verified successes and failures may become privacy-reviewed, secret-scrubbed fixtures.
**G7 exit:** improvement cannot self-authorize, self-promote or weaken policy; no critical policy regression is accepted in exchange for aggregate score gains.

Testing, observability, security and cost measurement begin in Phase 3, not at the end. The current Bootstrap Core prototype is exploratory evidence only; it does not satisfy G2 or G3 by itself. Platform choices remain provisional until the first-slice workload provides evidence.
