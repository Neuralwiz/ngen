# NGEN

NGEN is an evidence-first intelligent work system. Its core rule is: **models propose; trusted runtime code authorizes, executes and verifies.**

## Current implementation

The first executable component is the minimal Bootstrap Core under `kernel/`. It is a local, single-process prototype for a scoped Engineering work loop:

`INTAKE → OBSERVE → DECIDE → GATE_EXECUTE → VERIFY → COMMIT_OR_ROLLBACK`

Command execution is fail-closed by default: a sandbox provider is required, or an operator must explicitly enable trusted-host execution for a synthetic fixture with a documented reason. The current demo uses the latter; it is not a sandbox and must not run untrusted repositories. The provider interface and its required capabilities are defined in [`kernel/sandbox-provider.mjs`](kernel/sandbox-provider.mjs). When a provider is configured, the gate requires a workspace snapshot store, creates and verifies a bounded content-addressed snapshot, and sends the provider only an opaque snapshot reference and digest—not host paths or command argv. The local snapshotter is in [`kernel/workspace-snapshot.mjs`](kernel/workspace-snapshot.mjs). No production snapshot store, remote transport or Cloudflare adapter exists yet. Verification receipts record the execution mode and snapshot/command digests. Provider observations that exceed the configured combined stdout/stderr byte budget are rejected.

It supports:
- structured planner decisions rather than free-form execution instructions;
- a scoped filesystem read and SHA-256 compare-before-write patch;
- fixed, operator-configured verifier commands (no model-provided shell);
- append-only hash-chained events and content-addressed artifacts;
- PASS / FAIL / INCONCLUSIVE verification results;
- CAS rollback after failed or inconclusive verification;
- fail-closed quarantine of interrupted, non-terminal Work;
- bounded file previews and artifact references instead of unbounded context blobs.

It does **not** yet provide a secure OS sandbox, cross-process durability, automatic recovery of ambiguous effects, Git commit/merge, hosted execution or model-provider integration. The current fixture is synthetic and trusted; do not run arbitrary external repositories or untrusted code through this prototype. See [Bootstrap Core boundary](docs/architecture/BOOTSTRAP_CORE.md).

## Engineering Runtime direction

The proposed next architecture separates four logical security responsibilities: Control, Execution, Verification and Evidence. These are not assumed to be four microservices. The boundary contract and its G2 proposal are documented here:

- [Four-plane Engineering Runtime boundary contract](docs/architecture/ENGINEERING_RUNTIME_BOUNDARIES.md)
- [ADR-001: Four-plane Engineering Runtime boundaries](docs/decisions/ADR-001-ENGINEERING-RUNTIME-BOUNDARIES.md)
- [ADR-002: Cloudflare Containers as the first isolated execution host](docs/decisions/ADR-002-CLOUDFLARE-CONTAINER-EXECUTION-HOST.md)
- [ADR-003: Remote workspace snapshot and execution handoff](docs/decisions/ADR-003-REMOTE-WORKSPACE-SNAPSHOT-CONTRACT.md)

Cloudflare Containers are the proposed first host target, not yet integrated; the decision and validation gates are recorded in ADR-002. The current verifier is a separate process, **not** an independently isolated security domain. A real OS/container/VM sandbox, verifier isolation and protected evidence storage are prerequisites before untrusted repository code can be executed. The first real-repository repair is a later acceptance proof, not something the synthetic fixture already demonstrates.

## Development

Requires Node.js 22.16 or newer.

```sh
npm test
npm run demo:bootstrap
```

The demo copies a known-buggy calculator into a temporary workspace, lets a deterministic test planner propose one hash-guarded patch, runs the fixed regression verifier and prints the evidence receipt. It does not modify the repository.

## Architecture and governance

- [Architecture blueprint](docs/architecture/ARCHITECTURE_BLUEPRINT.md)
- [Bootstrap Core](docs/architecture/BOOTSTRAP_CORE.md)
- [Build constitution](docs/governance/BUILD_CONSTITUTION.md)
- [Project status](PROJECT_STATUS.md)
- [Roadmap](docs/roadmap/ROADMAP.md)

## Cloudflare edge bootstrap

A separate Worker entrypoint lives under `cloudflare/`. It is intentionally an edge control-plane shell, not the Node execution kernel or a sandbox.

- Worker: `ngen-control-plane`
- Hostname: `ngen.cryptchat.chat`
- Health: `/health`
- Explicit runtime state: `/api/status`
- Execution is disabled until a real isolated provider and immutable snapshot store pass their acceptance gates.
- Wrangler configuration is isolated in `cloudflare/wrangler.jsonc`; it does not reuse NyaNinja's Durable Object classes, migrations, R2 bucket, browser binding, rate limiters or container images.

Run locally with `npm run cloudflare:dev`. Deploy only after explicit operator approval with `npm run cloudflare:deploy`.

## R2 snapshot staging (implementation in progress)

The Cloudflare Worker has an authenticated internal snapshot-staging API backed by an R2 binding. The Node adapter is `cloudflare/snapshot-store-client.mjs`; the Worker protocol is `cloudflare/src/snapshot-store.mjs`.

- The API stages bounded, canonical workspace manifests and SHA-256-addressed blobs.
- Blob uploads are verified by digest and length; R2 writes use create-only conditional writes and compare existing bytes on collision.
- Reservations and committed references are bound to a Work ID and execution-attempt UUID. Retrieval requires the same pair.
- The API requires the Worker secret `NGEN_SNAPSHOT_INGEST_TOKEN`; set it with `npx wrangler@4 secret put NGEN_SNAPSHOT_INGEST_TOKEN --config cloudflare/wrangler.jsonc`.
- The Wrangler config declares an isolated bucket named `ngen-snapshots`. The bucket must be created before deployment. No bucket or secret is created by this code change.
- Expired references are denied, but object garbage collection/retention policy is not yet implemented. Do not treat logical expiry as physical deletion.
- This is a staging transport component, not yet a Cloudflare execution provider. Untrusted repository execution remains blocked.
