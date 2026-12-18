# ADR-002: Cloudflare Containers as the first isolated execution host

**Status:** Proposed target; implementation and account eligibility not yet verified.  
**Date:** 2026-12-18  
**Decision scope:** First real-repository Engineering Runtime proof.  
**Does not authorize:** account changes, paid-plan changes, deployment, repository execution, merge or production traffic.

## Context

NGEN needs a real OS-level boundary before it runs an untrusted repository. Its current Node.js prototype uses local filesystem and child-process APIs and is explicitly not a sandbox. The provider interface in `kernel/sandbox-provider.mjs` is only a contract; it does not create isolation.

A local container runtime would couple the first implementation to a host machine and its daemon, kernel, configuration and operator setup. NGEN has not yet selected or provisioned a production host. The first provider should therefore be a remote execution host with a clear API boundary.

## Decision

Use **Cloudflare Containers, controlled by a Worker and a Durable Object**, as the first provider target to validate.

Target **Sandbox SDK 1.0 and the Durable Object container API** for a new implementation, not the legacy Sandbox SDK 0.x. Cloudflare announced Sandbox SDK 1.0 availability on September 30, 2026; the Durable Object container scheduling policy remains public beta. Keep all Cloudflare-specific code behind a provider adapter; the NGEN kernel must depend only on its provider contract. The public-beta scheduling surface must remain isolated behind that adapter.

Cloudflare documents each Container instance as a microVM with its own kernel and network. Sandboxes are available on the Workers Paid plan. A container starts with Internet access disabled unless the application enables it. See:
- https://developers.cloudflare.com/sandbox/
- https://developers.cloudflare.com/sandbox/concepts/
- https://developers.cloudflare.com/sandbox/concepts/security/
- https://developers.cloudflare.com/containers/platform/limits/

This is a **provider selection for a validation spike**, not a claim that the provider is already connected or that NGEN has passed a sandbox security review.

## Target topology

```text
NGEN Control Plane
  | signed, bounded Work request + immutable snapshot reference
  v
Cloudflare Worker / Durable Object (trusted adapter)
  | starts one fresh Container for one Work
  | transfers only the approved snapshot and command request
  v
Cloudflare Container microVM (untrusted execution)
  | bounded observation + output digests
  v
NGEN Evidence Plane

NGEN Verification Plane
  | starts a separate fresh Container
  | receives immutable base/target snapshots + locked verifier policy
  v
Independent verification result
```

The current Node prototype is not moved wholesale into a Worker. Its filesystem and child-process assumptions are incompatible with the Workers runtime. The Cloudflare Worker/DO adapter is a separate host-side component; the existing Node control/evidence prototype communicates with it through a narrow authenticated protocol until a later architecture gate decides whether the control plane itself should move.

## Mandatory isolation policy

1. **One Work, one fresh sandbox.** Never share a live sandbox between users, repositories or unrelated Work IDs. Do not rely on a sandbox name as authentication.
2. **Fresh workspace.** Stage an immutable, digest-checked snapshot. Do not mount the NGEN host workspace, host home directory, control-plane journal or mutable evidence store.
3. **No credentials.** No GitHub token, SSH key, cloud credential, model key, Worker secret, signed long-lived token or privileged service binding is copied into the container. A repository clone uses a Worker-side credential broker only if separately approved and destination-scoped; the first proof should use a pre-staged snapshot instead.
4. **Network deny by default.** Start with Internet disabled. The first proof should use a prebuilt image and no runtime package downloads. Any later egress is an explicit destination allowlist enforced by the Worker/Container platform, not a shell convention.
5. **Treat the entire container as one trust domain.** Cloudflare documents that processes inside one sandbox share its files, processes and localhost network. Current security guidance also states that container processes have root capabilities within the sandbox. Therefore a separate Linux user or file permissions inside the same container are not a security boundary.
6. **Separate verification.** Verification runs in a different fresh Container, with read-only base/target artifacts and a verifier definition pinned outside the execution container. It receives no write handle to candidate workspace or evidence storage.
7. **Bound every resource.** Set an instance size and explicit wall-clock, process, disk, output and operation budgets. The current platform defaults list instance types from 1/16 vCPU, 256 MiB and 2 GB disk up to 4 vCPU, 12 GiB and 20 GB; account limits and pricing must be checked before implementation.
8. **Cancellation is not completion.** A cancelled or timed-out command is not considered terminated until the adapter has observed process exit and completed container teardown. If that cannot be confirmed, return INCONCLUSIVE, quarantine the Work and do not replay it.
9. **No public preview ports.** The first repair proof needs no inbound service. Do not expose ports or create public preview URLs.
10. **Evidence stays outside.** The container returns observations; it cannot write, delete or rewrite NGEN journal entries, artifacts, policy or verifier definitions.

## Receipt requirements

A provider receipt must bind at least:
- Work ID, execution attempt ID and provider run ID;
- immutable input snapshot digest and exact command ID/argv digest;
- provider/adapter version and image reference, including digest when the platform exposes one;
- sandbox identity and isolation configuration asserted by the trusted adapter;
- network policy, instance/resource limits and deadline;
- start/end times, exit code, signal, timeout and output-truncation state;
- stdout/stderr artifact digests and confirmed process/container termination state.

The platform's isolation and image identity are host/platform assertions unless Cloudflare exposes a verifiable attestation mechanism for the exact property. Do not label ordinary metadata as cryptographic attestation.

## Why this first

- It supplies a real Linux execution environment for Node, Git, compilers and test suites.
- It provides a microVM boundary outside the NGEN control process.
- It can keep Git credentials and outbound API secrets in the Worker rather than the untrusted process.
- It matches the existing Cloudflare-oriented infrastructure direction without requiring the user to operate a local Docker/VM host.
- It keeps provider-specific APIs out of the NGEN kernel.

## Risks and constraints

- Requires a Workers Paid plan and account access to Containers.
- The current Durable Object container scheduling policy is public beta; APIs, quotas and operational behavior must be validated before reliance.
- Cloudflare's isolation protects boundaries between sandboxes, not processes inside one sandbox. Every file and value placed inside a Work container is visible to that Work's untrusted code.
- A microVM is not a guarantee against every platform vulnerability. NGEN still needs threat modeling, least privilege, adversarial tests and an honest platform trust statement.
- Container cold starts, image size, resource limits, snapshot transfer and cost may make some tasks unsuitable.
- A separate verifier container improves isolation from the candidate process but does not make the provider operator or Cloudflare platform independent of itself.

## Acceptance gates before a real adapter is enabled

- [ ] Confirm account plan, Containers access, region/data requirements, quotas and current pricing.
- [ ] Build a minimal staging Worker + Durable Object using the current 1.0 API; no production bindings.
- [ ] Prove that a Work receives a fresh sandbox and cannot see another Work's files/processes.
- [ ] Prove default network denial, including DNS and direct IP egress; test explicit allowlist behavior separately.
- [ ] Prove no host/Worker secrets or ambient bindings are visible inside the container.
- [ ] Pin the execution image and verify the image identity available from the platform.
- [ ] Test CPU, memory, disk, process-count, output and wall-clock exhaustion.
- [ ] Test cancellation, process-tree termination, container teardown and ambiguous timeout recovery.
- [ ] Run adversarial tests for path traversal, symlinks, archive extraction, command injection and hostile build scripts.
- [ ] Run verification in a separate fresh sandbox against the exact target digest.
- [ ] Reconcile the complete evidence chain before considering a real repository repair.
- [ ] Obtain explicit approval before enabling paid resources or deploying any host.

Until these gates pass, `executionProvider` remains unconfigured for untrusted repositories and the gate must continue to reject their execution.
