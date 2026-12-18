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

These are candidates, not approved deployment commitments.

## Open G2 decisions
Tenant/identity; IDs and schema versioning; event/state transaction boundary; leases/fencing/scheduling; effect taxonomy and approval binding; artifact retention; sandbox and network policy; model interface/routing; capability packaging; audit/privacy; CI/release/rollback.

Use ADR_TEMPLATE.md for material decisions. Include context, options, decision, consequences, security, validation and revisit trigger. Supersede explicitly; never silently rewrite history.
