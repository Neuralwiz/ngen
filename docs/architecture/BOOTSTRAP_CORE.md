# Bootstrap Core — first implementation boundary

**Status:** Initial executable prototype; not yet a production sandbox or accepted G3 implementation.

## Objective

Prove that NGEN can observe a pinned local workspace, accept one structured change proposal, enforce a narrow grant, apply a compare-before-write patch, run an independently configured verifier, and return a durable evidence-linked result.

The first slice is deliberately local and single-process. Its only end-to-end fixture is synthetic, authored test code—not an arbitrary external repository. It is not a general-purpose agent, hosted service, multi-tenant runtime or secure execution sandbox.

## Runtime boundary

- `kernel/loop.mjs`: bounded Work state machine. The planner is an injected decision adapter; the loop accepts only `PLAN_UPDATE`, `PROPOSE_OP` and `ASK_OWNER`.
- `kernel/gate.mjs`: trusted path/command gate. Model proposals cannot supply executables, shell strings, command arguments, environment variables or expanded grants.
- `kernel/store.mjs`: append-only JSONL event journal with sequence/hash-chain validation and SHA-256 content-addressed artifacts.
- `kernel/verify.mjs`: runs only verifier command IDs fixed in Work intake and emits evidence artifacts plus PASS/FAIL/INCONCLUSIVE.

## Safety boundary and current limitations

1. The workspace must be a disposable isolated copy. The prototype does not provide OS-level filesystem, process, network or credential isolation.
2. Allowlisted commands are trusted operator configuration. An allowlisted process can do anything its OS identity permits; command allowlisting is not a sandbox.
3. Journal serialization is single-process and requires exactly one EventStore instance per journal directory. The JSONL append path is not a distributed transaction, multi-instance coordinator or cross-process lock. The hash chain detects content changes relative to the stored chain but is not tamper-proof against an actor who can rewrite the entire journal. This prototype has no separate Materialized State store; Work status is derived from journal events.
4. Patch CAS checks the expected digest immediately before atomic replacement and re-reads immediately before rename. It assumes the isolated workspace has no uncoordinated concurrent writers; it is not a filesystem-wide compare-and-swap primitive. File reads and patches are bounded by configured size limits.
5. A Work ID with journal history but no completed receipt is quarantined as INCONCLUSIVE. The prototype never blindly replays an operation. Explicit evidence-based recovery is a follow-up requirement.
6. Local artifacts and journal files rely on host filesystem permissions; encryption, retention/garbage collection and multi-user access control are not implemented.
7. A PASS marks the isolated workspace result verified. It does not create a Git commit, merge a branch, deploy or write to an external repository.
8. Automatic rollback is attempted after FAIL or INCONCLUSIVE verification. If the workspace changed after the patch, rollback is refused rather than overwriting newer content.

## Two-zone bootstrap rule

When the target is NGEN itself, the running kernel and the writable target must be separate:
- Load L0 kernel code from the trusted host checkout.
- Give the Work only a disposable L1 copy/worktree as its workspace.
- Grant only the exact L1 directories required for the task.
- Keep `kernel/`, `.github/workflows/`, `test/`, package/runtime manifests and verifier definitions outside the write grant; also list them in `protectedPaths` as defense in depth.
- Never let the active run rewrite the code, policy or verifier that authorizes that same run.

The current gate's default deny rules block common secret locations and credential-like filenames. This is a conservative path heuristic, not secret scanning; do not grant files containing credentials to the observation layer.

## Verifier identity boundary

The bootstrap loop requires a trusted `verifyManifest` supplied by the host, outside the writable Work workspace. Each manifest entry pins a command ID to a SHA-256 digest of its complete trusted command definition: executable, fixed arguments, explicit environment, timeout and output limit. A Work may select only commands present in that manifest, and the gate rejects definition drift before the first workspace effect.

The manifest is stored as a content-addressed artifact. Its digest is included in the Work acceptance event, verification verdict artifact and completion receipt. This establishes verifier identity and provenance; it does not by itself establish verifier independence. Production independence still requires the manifest, verifier code, runner image and policy to be protected by a separate host/runner boundary that the candidate workspace cannot modify.

## Decision contract

The gate counts workspace reads, patches and verifier commands against the Work operation budget. Before recording an operation intent, the loop checks that the patch, all locked verifier commands and a read+CAS rollback fit within the remaining budget. The decision adapter receives only a compact state summary, evidence references and allowed capability names. The current slice accepts a single `fs.patch_cas` operation. The verifier is selected at intake and cannot be changed by the decision adapter.

## Run locally

Requires Node.js 22.16 or newer.

```sh
npm test
npm run demo:bootstrap
```

The test suite creates disposable fixture workspaces and checks PASS, FAIL with rollback, inconclusive timeout rollback, owner handoff, stale digest rejection, restart quarantine, idempotent terminal reads, path/command denial, protected paths, strict decision schemas and journal tamper detection. A separate synthetic calculator repository demonstrates the full loop: a known addition defect is patched in a disposable copy and verified by a pinned Node test. Run it with `npm run demo:bootstrap`.

## Promotion requirements

Before calling this a production bootstrap kernel, add:
- an OS/container/VM sandbox with network and secret isolation before executing any untrusted repository code;
- cross-process atomic journal/state semantics and durable operation reconciliation;
- immutable verifier/toolchain identities and pinned environment images;
- a crash-recovery protocol for every supported effect;
- security, fault-injection, concurrency and held-out benchmark coverage;
- reviewed G2 ADRs and an accepted G3 gate.
