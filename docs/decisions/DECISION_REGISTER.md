# Architecture Decision Register

## Accepted principles
| ID | Decision |
|---|---|
| P-001 | Keep legacy repositories independent |
| P-002 | One canonical Work Model |
| P-003 | One authoritative runtime |
| P-004 | Capabilities use explicit contracts |
| P-005 | Model proposes; runtime authorizes and executes |
| P-006 | Evidence required for completion claims |
| P-007 | Durable recovery is foundational |
| P-008 | Modular monolith by default |
| P-009 | Self-improvement is isolated and gated |
| P-010 | Freeze only minimum invariant contracts before a vertical slice |
| P-011 | Event Journal, Materialized State and Artifact Store are distinct logical responsibilities |
| P-012 | Delegated authority can only attenuate; trusted boundaries enforce every access |
| P-013 | Approvals bind to exact effects, targets, parameters/version and expiry |
| P-014 | Material transitions carry evidence-linked receipts |
| P-015 | Deterministic verification proofs must be replayable without an LLM |
| P-016 | Promotion is evaluation-driven and cannot trade away policy guarantees |

These are accepted architectural principles. Their concrete implementation remains subject to G2 ADRs and validation.

## Provisional platform candidates
| ID | Candidate | Validation required |
|---|---|---|
| C-001 | TypeScript / ESM | Runtime and tooling compatibility |
| C-002 | Cloudflare Workers | Limits and operational fit |
| C-003 | Durable Objects | State ownership, consistency, contention, cost |
| C-004 | Workflows / Durable Execution | Long-running orchestration and recovery |
| C-005 | R2 | Artifact size, access, retention |
| C-006 | SQLite-backed state | Transaction and concurrency requirements |
| C-007 | Provider-neutral model adapter | Streaming, structured output and tool semantics |
| C-008 | Signed attenuated grants (UCAN/Macaroon-like) | Threat model, enforcement boundary, revocation, replay protection and operational complexity |

These are candidates, not approved deployment commitments. In particular, no token format or Cloudflare execution product is selected by this register.

## Open G2 decisions
Tenant/identity; IDs and schema versioning; event/state transaction boundary; leases/fencing/scheduling; exact approval canonicalization; grant representation and revocation; artifact retention; sandbox and network policy; model interface/routing; capability packaging; audit/privacy; CI/release/rollback; deterministic verifier isolation and replay environment.

Use ADR_TEMPLATE.md for material decisions. Include context, options, decision, consequences, security, validation and revisit trigger. Supersede explicitly; never silently rewrite history.
