# ADR-003: Remote workspace snapshot and execution handoff

**Status:** Local snapshotter and provider-reference handoff implemented as prototypes; an authenticated R2 staging protocol and Node client are implemented in a draft branch. Cloudflare resource binding, credentials, deployment and execution-provider integration remain pending.  
**Date:** 2026-12-18  
**Depends on:** ADR-001 (Engineering Runtime boundaries), ADR-002 (Cloudflare execution-host target).  
**Does not authorize:** remote code execution, Cloudflare resource creation, paid-plan changes, deployment, merge or production traffic.

## Context

The current Node execution gate owns a local workspace. Its provider request currently includes `workspaceRoot` and `workingDirectory` host paths. This is usable only by an in-process or same-host provider. It is not a valid remote execution contract:

- A remote container cannot resolve a path on the NGEN control-plane host.
- Serializing that request would disclose host filesystem layout without transferring the referenced files.
- Mounting or sharing the host workspace would collapse the intended control/execution boundary.
- A remote command must be bound to the exact workspace bytes it received, not to a mutable path whose contents can change after authorization.

The Cloudflare adapter must therefore not be implemented by forwarding the current provider request over HTTP or by mounting the control-plane filesystem.

## Decision

Introduce a provider-neutral **Workspace Snapshot Contract** between the Control/Evidence responsibilities and any remote Execution Host.

The first remote execution proof will be snapshot-in, observation-out:

1. The trusted control plane selects a bounded workspace scope.
2. A trusted snapshotter reads only regular files within that scope and creates a deterministic manifest plus content-addressed file blobs.
3. The snapshotter rejects symlinks, special files, path traversal, duplicate normalized paths, and files outside configured size/count/total-byte limits.
4. The manifest is canonicalized and hashed. The resulting SHA-256 is the identity of the exact workspace snapshot.
5. A trusted transfer service stages the manifest and blobs outside the execution container. The remote adapter receives an opaque snapshot reference and expected digest, never a host path.
6. A fresh sandbox materializes the snapshot, verifies every blob and the complete manifest digest, then runs only a trusted, pre-registered command definition.
7. The sandbox returns a bounded observation and output digests. It does not write into the control-plane workspace, journal, policy store or evidence store.
8. The control plane independently validates the receipt and reconciles it against the Work, command definition and snapshot digest.

The first proof does not import arbitrary workspace mutations from the sandbox. Agent-proposed source changes continue to use the gate's scoped compare-and-swap patch path. The next verification run receives a new snapshot of the patched workspace. Build/test scratch changes inside a sandbox are disposable.

## Snapshot format (version 1)

The logical manifest envelope contains:

- `schema: "ngen.workspace-snapshot.v1"`
- `snapshotId`: the derived value `sha256:<manifest digest>`; it is an identity, not an authorization credential
- `entries`: lexicographically sorted records containing:
  - normalized relative POSIX path;
  - byte length;
  - SHA-256 of exact file bytes;
  - normalized executable bit (no arbitrary owner/group permissions);
  - content-addressed blob reference (`sha256:<file digest>`).

The canonical bytes hashed for identity contain only the schema and ordered entries. The derived `snapshotId` is carried in the envelope but is not recursively included in those bytes. This avoids circular identity and ensures identical content produces the same snapshot digest.

The canonical manifest encoding and digest algorithm must be specified in code and covered by cross-runtime test vectors before two implementations are allowed to produce or verify snapshots. JSON object insertion order, locale sorting, platform path separators and implicit Unicode normalization must not affect identity. Version 1 should reject non-canonical or ambiguous paths rather than silently rewrite them.

The snapshot digest is SHA-256 over the canonical manifest bytes (schema plus ordered entries, excluding the derived envelope fields). Every blob is separately checked against its declared length and SHA-256 before materialization. A manifest is not trusted merely because its own digest is valid: path policy, entry count, byte budgets and duplicate-path checks are still enforced.

## Version 1 file policy

- Relative POSIX paths only; reject absolute paths, empty segments where ambiguous, `.`, `..`, NUL, drive prefixes and backslash ambiguity.
- Reject symlinks, hard-link ambiguity, sockets, devices, FIFOs and all non-regular file types.
- Reject duplicate paths after normalization.
- Exclude `.git`, SSH/cloud credential directories, environment files, private keys, credential/token/secret-like paths and configured protected paths.
- Do not follow symlinks while walking the source tree.
- Enforce maximum entry count, per-file bytes, total snapshot bytes, manifest bytes and transfer duration before upload.
- Snapshot creation must fail if a file changes while being read or if its observed size/digest differs from the stable read result. Do not silently produce a mixed-time snapshot.
- The initial implementation may deliberately support a narrow file-type set. Unsupported files fail closed.

The exact numeric limits belong to the Work policy and platform budget; they must not be inferred from provider defaults. The initial local snapshotter uses conservative defaults (3,000 entries, 1 MiB per file, 16 MiB total and 2 MiB manifest) that can be overridden by a trusted caller.

## Remote execution request

The provider-facing request must contain only bounded, serializable values:

- protocol version;
- Work ID and unique execution-attempt ID;
- opaque snapshot reference and expected snapshot SHA-256;
- trusted command ID and command-definition digest;
- deadline and explicit resource budget;
- network policy identifier (deny by default);
- output byte limit.

It must not contain:

- host `workspaceRoot`, `workingDirectory`, home directory or arbitrary host paths;
- host environment variables, secrets, credentials or ambient bindings;
- model-authored shell strings or arbitrary executable/argv values;
- write handles to the event journal, artifact store, policy or verifier definitions.

The remote Worker/DO maps a command ID to an operator-configured immutable command definition. The exact executable and argv digest are included in the receipt. The initial proof uses a prebuilt image and no runtime package downloads.

## Result and evidence contract

The remote result is an observation, not a verdict. It must include:

- protocol version, Work ID and attempt ID;
- snapshot digest and command-definition digest;
- provider adapter version and pinned image/runtime identity;
- sandbox/run identity and the effective network/resource policy;
- process start/finish state, exit code, signal, timeout and output-truncation state;
- bounded stdout/stderr references and SHA-256 digests;
- explicit process termination and container teardown observations.

The trusted host adapter signs or authenticates the receipt at the host boundary where supported. The NGEN Evidence Plane records the receipt outside the sandbox. Platform metadata is not described as cryptographic attestation unless the platform supplies verifiable attestation for the exact property.

A missing receipt, mismatched digest, malformed output, unconfirmed termination or uncertain side effect yields **INCONCLUSIVE**. It never becomes PASS and is never automatically replayed.

## Verification workspace

Verification runs in a separate fresh sandbox from execution. It receives:

- the exact target snapshot digest;
- read-only source materialization for the verifier's input;
- a verifier definition pinned and authorized outside the candidate sandbox;
- only the minimum runtime and resource policy required.

The verifier cannot mutate the source snapshot, access candidate sandbox state, write evidence, or alter the command registry. If the platform cannot enforce the required read-only input boundary, that limitation must be explicit and the first proof remains blocked until an equivalent trusted control is implemented.

## Migration from the current provider interface

The first local implementation now covers part of this sequence:

1. `kernel/workspace-snapshot.mjs` creates deterministic, bounded snapshots and verifies canonical manifest bytes plus every content-addressed blob.
2. `createExecutionGate` requires a `workspaceSnapshotStore.put(snapshot)` adapter whenever a sandbox provider is configured. The store receives only snapshot bytes/metadata, not a host path.
3. The provider receives protocol version, trusted command ID and definition digest, opaque snapshot reference, snapshot digest, bounded environment and execution policy. It no longer receives `workspaceRoot`, `workingDirectory`, executable or argv.
4. Tests prove that a mismatched staged digest blocks provider execution and that host paths and command implementation details are absent from the provider request.

Still required:

5. Provision the dedicated R2 bucket and secret only after operator approval; deploy the staging Worker and validate the live API.
6. Add cross-runtime golden test vectors and adversarial tests for concurrent directory mutation, transfer interruption, missing blobs, timeout and ambiguous teardown.
7. Bind the real provider receipt to Work/attempt identity and reconcile it in the Evidence Plane.
8. Implement and validate the Cloudflare Worker/DO execution provider behind the provider-neutral contract.

Until these steps are complete, the current provider interface is a local prototype contract only. It must not be serialized as a remote API, and no Cloudflare execution provider may be configured.

## Acceptance gates

- [x] Canonical snapshot encoding has a fixed cross-runtime golden test vector verified by both the Node snapshotter and Cloudflare Worker protocol.
- [x] Authenticated R2 staging protocol verifies manifest identity, blob digests, byte lengths and Work/attempt scoping.
- [ ] R2 bucket provisioning, secret configuration, deployment and retention/garbage collection are validated.
- [ ] Snapshotter rejects traversal, symlinks, special files, duplicates and sensitive paths.
- [ ] Snapshot creation is bounded and detects concurrent source mutation.
- [ ] Every blob and complete manifest digest is verified before execution.
- [ ] Remote request contains no host paths, host environment or credentials.
- [ ] Command ID resolves only to a trusted immutable command definition.
- [ ] Fresh sandbox per Work/attempt; network denied by default.
- [ ] Execution and verification use separate fresh sandboxes.
- [ ] Output, duration, process count, disk and memory are bounded.
- [ ] Cancellation, process termination and container teardown are independently reconciled.
- [ ] Receipt binds Work, attempt, snapshot, command, runtime, policy and output digests.
- [ ] Evidence remains outside the sandbox and can be replay-verified.
- [ ] No paid resource creation or deployment occurs without explicit approval.

## Consequences

This adds a deliberate staging step and may increase transfer time and storage cost. In exchange, the remote execution boundary becomes portable, auditable and independent of the control-plane host filesystem. It also creates a clean seam for alternative providers later without changing the NGEN kernel's authorization model.

The current local fixture can continue to run only through its explicit trusted-host opt-in. The remote provider remains unimplemented, and arbitrary untrusted repository execution remains blocked.
