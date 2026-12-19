# ADR-001: Four-plane Engineering Runtime boundaries

**Status:** Proposed — requires G2 review and owner acceptance  
**Date:** 2026-12-18  
**Scope:** First real repository-repair vertical slice

## Context

The Bootstrap Core proves a bounded local patch/verify loop, but its execution and verifier processes share the host security domain. Its local journal and artifact store are also not protected from a sufficiently privileged process. Promoting this prototype by renaming modules or adding more process boundaries would overstate its guarantees.

NGEN needs explicit authority separation before it executes untrusted repository code.

## Decision proposal

Adopt four logical security responsibilities:

1. **Control Plane** owns Work acceptance, policy, capability grants, exact-effect approvals, budgets, cancellation and retry authorization.
2. **Execution Plane** owns repository snapshot/workspace operations and process effects, but only through a host-enforced OS/container/VM isolation provider for untrusted code.
3. **Verification Plane** owns pinned verification policy and PASS/FAIL/INCONCLUSIVE judgment against exact target digests. It is separately constrained and cannot modify the candidate or trust generator claims.
4. **Evidence Plane** owns append-only event history, content-addressed artifacts, provenance, observations, receipts and reconciliation. Execution cannot rewrite evidence.

These are logical boundaries, not four required services. Prefer a modular monolith until independent deployment or storage is justified by a concrete threat or operational requirement.

## Enforcement rules

- The model proposes; trusted control code authorizes; adapters enforce.
- Delegated grants only attenuate. Approval is bound to the exact effect and expires.
- Untrusted execution receives no host credentials, control-plane state or evidence-store write access.
- Network is disabled by default and externally enforced.
- The verifier uses trusted, pinned criteria and toolchain identity, recomputes target digests and returns INCONCLUSIVE for missing or ambiguous evidence.
- A separate child process is not an independent security domain.
- Missing sandbox enforcement means fail closed; no local-process fallback for untrusted repositories.
- Ambiguous effects are reconciled before any retry.
- Completion requires evidence reconciliation, not merely a historical success event.

## Consequences

**Positive**
- Authority and evidence ownership become reviewable.
- The system can state precisely which guarantees are enforced and which are only asserted.
- A real repair can be audited from immutable base snapshot through patch and verifier result.

**Costs / limitations**
- A real sandbox provider and adversarial tests are prerequisites to untrusted-code execution.
- Independent verification needs its own protected environment and pinned verifier inputs.
- Durable evidence requires a defined atomicity and access-control boundary.
- The first real repair milestone is delayed until these prerequisites are satisfied; the synthetic fixture remains useful but cannot substitute for it.

## Alternatives considered

- **One process with module-level separation:** simplest, but no meaningful boundary against compromised or malicious repository code.
- **Separate child processes only:** improves fault separation but shares host privileges, filesystem and often credentials; insufficient.
- **Four microservices immediately:** adds network, identity, deployment and consistency complexity without proving stronger isolation by itself.
- **Run untrusted code in the current temporary workspace:** rejected; temporary directories and command allowlists do not prevent host access or network/credential abuse.

## Validation required before acceptance

- Threat model covering malicious build scripts, dependency lifecycle scripts, symlink/path escape, process spawning, resource exhaustion, network exfiltration, credential discovery, workspace tampering and evidence tampering.
- Host-enforced sandbox tests for filesystem, process, network, secrets and resource limits.
- Verifier isolation and replay tests, including wrong target digest, changed criteria, output truncation, timeout, signal and verifier substitution.
- Crash/fault-injection tests across effect intent, effect settlement, artifact write and terminal receipt.
- A real pinned repository defect with a reproducer that fails on base and passes on the exact patched digest.
- Reviewed proof bundle and explicit G2/G3 gate acceptance.

## Revisit triggers

Revisit if the selected host cannot enforce required isolation, if the verifier must share writable state with execution, if evidence storage cannot provide the required atomicity, or if operational measurements justify a different deployment boundary.

See [Engineering Runtime boundary contract](../architecture/ENGINEERING_RUNTIME_BOUNDARIES.md).
