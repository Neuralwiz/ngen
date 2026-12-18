# Capability Contract

A capability is a versioned declaration plus an implementation adapter. Its declaration can be inspected before invocation.

## Required contract fields
- Stable ID and version.
- Purpose and supported operations.
- Input and output schemas.
- Required permissions and scopes.
- Side-effect classification.
- Resource estimates and hard limits.
- Dependencies and environment requirements.
- Timeout, cancellation and retry semantics.
- Idempotency and reconciliation strategy.
- Evidence emitted and verification procedure.
- Compatibility and deprecation policy.

## Invocation protocol
1. Intelligence proposes operation and arguments.
2. Runtime validates capability version and input schema.
3. Policy evaluates actor, tenant, target, scope, effect class and context.
4. Required approval is obtained and bound to the exact action.
5. Runtime allocates budget, lease and execution context.
6. Adapter executes in its constrained environment.
7. Runtime records outcome, correlation and evidence.
8. Verifier checks the success criteria.
9. Runtime updates canonical Work/Step state.

## Rules
- Discovery is not permission.
- Metadata is validated; it is not trusted merely because it is registered.
- A capability cannot grant itself permissions.
- Adapters cannot mutate canonical work state outside runtime contracts.
- Retries respect operation semantics; ambiguous effects require reconciliation.
- Version changes are explicit and auditable.
- Missing verification means unverified, not successful.

Potential families: conversation, web, research, engineering, game creation, personal administration and creative production. These do not imply separate agents or engines.
