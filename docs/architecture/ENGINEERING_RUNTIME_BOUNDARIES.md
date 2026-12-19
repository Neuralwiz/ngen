# Engineering Runtime — four-plane boundary contract

**Status:** Proposed G2 contract; not an implemented sandbox or accepted G3 runtime.  
**Scope:** First real repository-repair vertical slice. No production deployment, merge or external write.

NGEN's Engineering Runtime is one controlled work lifecycle with four distinct security responsibilities. These are authority boundaries, not a requirement to deploy four services. A modular monolith is acceptable only while the interfaces prevent one plane from silently inheriting another plane's authority.

## Non-negotiable flow

`intent → control authorization → isolated execution → independent verification → evidence reconciliation → owner-facing result`

The model may interpret, plan and propose. It cannot grant itself permissions, choose arbitrary executables, weaken verifier policy, write evidence, or declare its own work successful.

A plane may return facts or proposals to another plane; it may not assume the other's authority.

## 1. Control Plane — authority and policy

**Owns:** Work identity and lifecycle policy, accepted scope, capability grants, approval binding, budgets, deadlines, cancellation, retry policy and the decision to accept or reject a proposed effect.

**May:**
- Convert owner intent into a bounded Work contract with explicit acceptance criteria.
- Resolve a proposal against an allowlisted capability and an attenuated grant.
- Bind approval to the exact operation, normalized target, parameters/digest, artifact version and expiry.
- Reserve and account for operation, time, output, storage and compute budgets.
- Stop or quarantine work when authority, budget or outcome is ambiguous.

**Must not:**
- Execute repository code or perform workspace writes itself.
- Treat model output, a capability catalogue entry or a signed token as enforcement.
- Widen a delegated grant or silently change accepted criteria after execution begins.

**Trust root:** The trusted host/operator configuration and policy implementation. Model-produced plans are untrusted input.

## 2. Execution Plane — constrained effects

**Owns:** Repository snapshot/worktree lifecycle, patch application, build/test process launch, resource limits, process termination and execution observations.

**Required boundary for untrusted repositories:** A real OS/container/VM isolation provider must enforce, at minimum:
- A dedicated unprivileged identity and isolated filesystem view.
- Read-only input snapshot plus a separate writable scratch/workspace area.
- No host home directory, SSH agent, Git credentials, cloud credentials, secrets or control-plane journal mounts.
- Network disabled by default; any exception is explicit, destination-scoped and enforced outside the child process.
- CPU, memory, process-count, disk, file-size and wall-clock limits.
- A killable process tree and bounded stdout/stderr capture.
- Immutable/pinned runtime and toolchain identity, or explicit reporting that identity is only host-asserted.

A child process, Node worker, command allowlist, temporary directory or separate verifier process is **not** by itself a security sandbox. The execution gate now rejects command execution by default when no provider is configured. A provider must declare filesystem isolation, no host credentials, network isolation, resource limits, process-tree termination, bounded output and a pinned runtime digest. The gate forwards only a minimal `CI=1` environment to the provider; host process environment and command-specific custom environment variables are not forwarded. These declarations are a configuration contract, not independent runtime attestation; a real provider still needs adversarial host-level validation. The only host-process path is an explicit trusted-fixture opt-in with a documented operator reason. If the required isolation provider is missing or cannot prove its configured boundary, execution of untrusted code must fail closed. There is no silent fallback to the local-process prototype.

The execution adapter returns observations and receipts; it cannot set the final verification verdict.

## 3. Verification Plane — independent judgment

**Owns:** Verification policy, pinned verifier identity/version, execution of checks against a specific target digest, interpretation of raw check results and the PASS/FAIL/INCONCLUSIVE verdict.

Requirements:
- Receive the target snapshot/digest and the accepted criteria from trusted control/evidence records—not the generator's narrative.
- Use verifier commands and parameters fixed by trusted intake or an independently approved policy. A patch proposal cannot replace its own verifier.
- Run in a separately constrained environment with no write access to the candidate workspace or control-plane state.
- Recompute target digests and preserve raw exit status, signal, timeout, truncation and output digests.
- Treat missing, stale, truncated, contradictory or unverifiable evidence as INCONCLUSIVE. Unknown is never PASS.
- Bind every verdict to target digest(s), criteria digest, verifier/toolchain identity and evidence references.

A separate process on the same host is a useful process boundary, but is not yet an independent security domain. Until the verifier has independently enforced isolation and a protected verifier definition, describe it as a separate verifier process—not an isolated verification plane.

## 4. Evidence Plane — durable facts and receipts

**Owns:** Append-only event history, content-addressed artifacts, provenance records, verifier observations, transition receipts and reconciliation.

Requirements:
- Store immutable/versioned artifacts by cryptographic digest, not by mutable filename alone.
- Bind each receipt to Work/step identity, causal sequence, actor/authority, capability version, input and output digests, policy decision, execution outcome and verification evidence.
- Validate event ordering, hash links, artifact availability and current workspace state before accepting completion.
- Keep model claims, host assertions, runtime observations and independently verified facts explicitly distinguished.
- Protect journal and artifact storage from the execution identity. The executor must not rewrite its own evidence.
- Make tampering detectable, and state honestly whether storage is merely append-only by application convention or protected by an independently enforced immutable/transactional store.

A hash chain detects some changes; it does not make a journal immutable if the same actor can rewrite the entire chain. A digest proves byte identity, not correctness or provenance.

## Authority matrix

| Action | Control | Execution | Verification | Evidence |
|---|---|---|---|---|
| Accept Work / grant capability | Owns | — | — | Records receipt |
| Apply repository patch | Authorizes | Owns | — | Records before/after |
| Run build or tests | Authorizes policy | Runs in sandbox | May independently rerun | Stores observations |
| Select verifier policy | Approves/pins | Cannot change | Enforces | Stores policy digest |
| Issue verdict | — | Supplies raw observations | Owns | Stores verdict receipt |
| Declare Work complete | Accepts verified transition | Cannot declare | Supplies verdict | Reconciles and records |
| Modify evidence history | No direct rewrite | Denied | Denied | Trusted store only |

## Cross-plane invariants

1. **No ambient authority:** each adapter receives only the resources and operations required for its step.
2. **Attenuation only:** delegated permissions are a strict subset of the parent grant, including paths, operations, network, time and budget.
3. **No self-approval:** the model, executor and generated code cannot authorize their own effects.
4. **No self-verification:** generator output and execution success are not proof of correctness.
5. **Digest continuity:** the exact source snapshot, patch result and verifier target are connected by recorded digests.
6. **Fail closed:** missing isolation, budget exhaustion, lost evidence, ambiguous effects or verifier failure cannot become PASS.
7. **No automatic replay of ambiguous effects:** reconcile first; retry only when the capability contract proves it safe and policy explicitly permits it.
8. **Protected control/evidence:** untrusted execution cannot modify kernel, policy, verifier definitions, credentials or evidence storage.
9. **Bounded effects:** every operation has explicit resource limits, timeout and a defined outcome/reconciliation contract.
10. **Honest claims:** report the actual enforcement mechanism and its limits, not the intended architecture.

## First real repository-repair proof

The first G3 candidate must be a real, independently reproducible defect in a repository—not only the synthetic calculator fixture. It must be selected and pinned before the repair begins.

The proof package must include:

1. Repository identity, immutable base commit, clean snapshot manifest and license/scope review.
2. A failing regression test or deterministic reproducer that fails on the pinned base.
3. An accepted Work contract: exact goal, allowed paths, protected paths, criteria, verifier IDs, resource budget and deadline.
4. A patch limited to the authorized paths, with before/after diff and digest receipts.
5. Execution in the enforced sandbox; no credentials and no unapproved network access.
6. Verification performed from the pinned criteria and verifier definition against the exact resulting digest. The verification environment must not trust the generator's report.
7. A final reconciliation that checks event order, artifact integrity, target digest and workspace state.
8. A reviewable report containing PASS/FAIL/INCONCLUSIVE, reproduction result, patch, raw test outcomes, provenance, resource usage and limitations.

**Acceptance rule:** PASS only if the original reproducer fails on the base, passes on the patched target, all required independent checks pass, the target digest matches the verified artifact, and evidence reconciliation succeeds. A test that passes without proving it fails on the base is insufficient. A successful patch with missing isolation or incomplete evidence is INCONCLUSIVE, not a success.

No merge, push to the target repository, release or deployment is part of this proof. Delivery is a reviewable patch and evidence bundle.

## Implementation gates

- **G2 — contracts and threat model:** approve this boundary, capability/effect taxonomy, grant/approval binding, verifier trust model, evidence atomicity and recovery ADRs.
- **G3a — trusted host boundary:** implement and test the host-side Control and Evidence interfaces; enforce protected paths and fail-closed adapter selection.
- **G3b — isolated execution:** implement a real OS/container/VM provider and adversarial tests for filesystem, process, network, credentials, resource exhaustion and process-tree cleanup. No untrusted repository execution before this gate.
- **G3c — independent verification:** pin verifier inputs/toolchain, enforce separate write-denied isolation, replay proofs and test tampered/truncated/mismatched evidence.
- **G3d — real repair:** complete the proof package above on a pinned real repository defect; preserve all receipts and publish limitations.
- **G3 acceptance:** review the threat model, CI, fault-injection results, recovery behavior and proof bundle. Passing unit tests alone does not accept G3.

## Current implementation truth

The existing `kernel/loop.mjs`, `gate.mjs`, `sandbox-provider.mjs`, `verify.mjs`, `store.mjs`, `reconcile.mjs` and `provenance.mjs` are a local prototype. They provide useful policy checks, scoped patching, a fail-closed sandbox-provider interface, an explicitly opt-in trusted-host path used only by the synthetic fixture, a separate verifier process, hash-chained local events, artifacts and reconciliation. They do **not** yet provide OS-level sandboxing, independent verification isolation, cross-process journal transactions, immutable evidence storage or production distributed fencing. The current synthetic fixture is not the real-repository proof described above.

Do not rename these limitations away. Promote only the guarantees that are implemented and tested.
