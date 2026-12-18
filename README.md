# NGEN

NGEN is an evidence-first intelligent work system. Its core rule is: **models propose; trusted runtime code authorizes, executes and verifies.**

## Current implementation

The first executable component is the minimal Bootstrap Core under `kernel/`. It is a local, single-process prototype for an isolated Engineering work loop:

`INTAKE → OBSERVE → DECIDE → GATE_EXECUTE → VERIFY → COMMIT_OR_ROLLBACK`

It supports:
- structured planner decisions rather than free-form execution instructions;
- a scoped filesystem read and SHA-256 compare-before-write patch;
- fixed, operator-configured verifier commands (no model-provided shell);
- append-only hash-chained events and content-addressed artifacts;
- independent PASS / FAIL / INCONCLUSIVE verification;
- CAS rollback after failed or inconclusive verification;
- fail-closed quarantine of interrupted, non-terminal Work;
- bounded file previews and artifact references instead of unbounded context blobs.

It does **not** yet provide a secure OS sandbox, cross-process durability, automatic recovery of ambiguous effects, Git commit/merge, hosted execution or model-provider integration. The current fixture is synthetic and trusted; do not run arbitrary external repositories or untrusted code through this prototype. See [Bootstrap Core boundary](docs/architecture/BOOTSTRAP_CORE.md).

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
- [NyaNinja component inventory](docs/research/CAPABILITY_INVENTORY.md)
