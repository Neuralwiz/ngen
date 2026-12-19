# NGEN

> An evidence-first intelligent work system: one Work model, one runtime, composable capabilities, isolated execution and independently checked outcomes.

**Current state:** implementation candidate in an integration branch; not yet merged or approved for untrusted repository execution.

## The core rule

**Models propose. Trusted control code authorizes. Constrained providers execute. Independent verifiers judge. The evidence journal records what actually happened.**

NGEN is a clean-generation project. NyaNinja, Ninja, Planka and other repositories remain independent reference systems. Their code is not imported by default.

## One coherent runtime

The target architecture has four logical security responsibilities, not four competing orchestration systems:

1. **Control:** owns Work identity, scope, capabilities, approvals, budgets, leases, cancellation and retry decisions.
2. **Execution:** runs an exact, bounded snapshot through an isolated provider. Blue Team may change only granted implementation paths; Red Team may probe but cannot change the candidate or protected harness.
3. **Verification:** independently reproduces claims against exact candidate and criteria digests. It alone may issue PASS, FAIL or INCONCLUSIVE.
4. **Evidence:** owns the canonical event journal and artifact references. PHANTOM reads and challenges this evidence; it never becomes a second journal or verifier.

The Event Journal, Materialized State and Artifact Store are distinct responsibilities, not automatically separate services. One canonical Work and one authoritative runtime coordinate them.

## Current implementation candidate

The stacked implementation work is being consolidated in [draft PR #32](https://github.com/Neuralwiz/ngen/pull/32). It includes the Bootstrap Core and the follow-on work represented by PRs #7–30. The current PR is still a draft and has not been merged or deployed.

- `kernel/loop.mjs`: bounded evidence-first Engineering loop with structured decisions, CAS patching, verification and rollback.
- `kernel/gate.mjs`: scoped reads/writes, protected paths, fixed command IDs, execution/verification command grants and fail-closed provider selection.
- `kernel/store.mjs`: local prototype Event Journal and content-addressed artifact store.
- `kernel/workspace-snapshot.mjs`: deterministic, bounded, content-addressed workspace snapshots.
- `cloudflare/src/snapshot-store.mjs` and `cloudflare/snapshot-store-client.mjs`: authenticated R2 staging, scoped commit/read and full client-side read-back reconstruction before a snapshot is accepted.
- `cloudflare/r2-artifact-store-client.mjs` + `createEventArtifactStore()`: route ExploitReceipt, verifier, regression and runtime evidence bytes through the same R2 snapshot protocol while retaining one canonical Event Journal.
- `cloudflare/src/snapshot-materializer.mjs`: verified snapshot reconstruction into a bounded archive for a container.
- `cloudflare/src/execution-container-do.mjs`: separate execution and verification Durable Object container classes.
- `kernel/phantom.mjs`: deterministic, read-only reconstruction and challenge over the existing journal, including unresolved Red findings and the required regression-resolution lifecycle.
- `kernel/adversarial-policy.mjs`: deterministic bounded policy plus `enforceAdversarialStopDecision()`, which journals stop intent/outcome and drives the gate pause/stop path.
- `verifyWork()` and PHANTOM bind every verifier command observation to its stored output artifact, accepted provider identity, immutable snapshot and attempt receipt; `work.completed` repeats the final verifier binding so PHANTOM can reject stale or mismatched completion claims.
- `kernel/gate.mjs`: cancels the exact active provider attempt, blocks writes/Red execution during independent verification, and resumes Red only after a trusted callback reloads and authenticates the journaled verifier receipt.
- `kernel/exploit-receipt.mjs`: content-bound ExploitReceipt claims, artifact read-back verification, persistence into the existing Work journal, trusted adjudication and regression-resolution records.
- `kernel/research-bundle.mjs`, `kernel/research-mesh.mjs` and `kernel/xai-responses-research-provider.mjs`: bounded parallel research, source-linked immutable bundles and an xAI Responses API web-search adapter. The Work loop can consume a read-back-verified bundle only after trusted domain/concurrency authorization; provider claims remain explicitly unverified until a separate source adjudicator checks them. Live xAI credentials and deployed integration are not yet configured.
- `terminal.run` in `kernel/loop.mjs`: typed inspect/test/replay operations bound to trusted command-registry metadata, with journaled lifecycle events and output artifacts. Initial presets are syntax check, Node tests and bootstrap replay; this is deliberately not a free-form shell or live terminal UI.
- `kernel/experiment-contract.mjs`: immutable Work/Experiment/target binding for paths, domains, command grants, provider identities, execution budgets, holdout identities and fail-closed stop conditions. The Research-to-Work handoff reads this contract back before execution.
- `kernel/reality-maps.mjs`: journal-derived spatial and performance heatmap projections with source-event drill-down, snapshot binding, coordinate-system checks and explicit unknown/empty semantics. Synthetic telemetry is tested; live game-engine instrumentation and UI are not yet connected.
- `kernel/runtime.mjs`: server-side composition root that reads the xAI key from `env.XAI_API_KEY`, requires a trusted research authorization policy, and injects the provider into the shared Work loop without exposing the secret.

## What is not yet proven

- The R2 snapshot and generic Artifact Store adapters are tested with in-memory contract doubles. No live upload/read-back/reconstruction run against a provisioned Cloudflare bucket has been completed; artifact retention/garbage collection also remains open.
- The Container provider is exercised through test doubles. No live container isolation, network-denial, cancellation or teardown acceptance run has been completed.
- Execution and verification have separate Durable Object classes, but the current draft still shares a command registry and Dockerfile recipe. This is not yet a sufficiently independent verifier trust root.
- The remote registry currently exposes only the NGEN Node test command. A real Red Team probe registry and domain adapters do not exist yet.
- PHANTOM validates finding, stop/enforcement and verifier-resume lifecycles in the canonical journal. It does not independently observe the live filesystem or runtime.
- The policy → gate → Cloudflare provider cancellation path now exists and is covered by contract tests. Durable Mission-level permit revocation, queued-job cancellation, role-bound Blue/Red orchestration, a real Red probe engine and live provider acceptance remain incomplete.
- The local JSONL journal and local artifact store are prototype storage, not a production multi-process evidence service.

**Do not run untrusted repositories or external security targets.** No production deployment, paid Container allocation, R2 bucket provisioning or secret creation is authorized by this implementation branch.

## The adversarial engineering loop

The intended cycle is:

`Blue candidate → immutable snapshot → Red probes → Exploit Receipt → independent reproduction → stop current experiment → Blue repair → regression replay`

- Blue cannot edit the Red harness, protected test paths or verifier definitions.
- Red can control test inputs and stress patterns within the exact authorized scope, but cannot rewrite the candidate or evidence.
- The verifier recomputes candidate/scope digests and reproduces the alleged failure. A model claim or screenshot alone is never a finding.
- A verified boundary violation stops the current experiment immediately. The current gate blocks further Work operations and requests cancellation of the exact provider attempt; production still needs durable Mission-level permit revocation and queued-job cancellation. A repair is a new, separately authorized attempt.
- Budgets, maximum rounds, repeated-failure detection and explicit INCONCLUSIVE states prevent endless loops.

See [Adversarial Engineering Loop](docs/architecture/ADVERSARIAL_ENGINEERING_LOOP.md) for the architecture, contracts, implementation sequence and acceptance gates.

## Development and verification

Requires Node.js 22.16 or newer. Use the same scripts locally and in CI:

```sh
npm run test:ci
npm run cloudflare:dry-run
```

The CI test script runs the Node suite, security fixture suite and bootstrap demo. The dry-run validates the Worker and configured Container images without publishing them. Wrangler is pinned to `4.172.1` for repeatable CI/deploy behavior.

The synthetic calculator demo is a trusted fixture, not a sandbox validation.

## Delivery and releases

- GitHub Actions runs the required `NGEN / verify` check for pull requests.
- Cloudflare Workers Builds is the sole automatic production deployment path and listens only to `main`. Its build step reruns `npm run test:ci`; its deploy step runs `npm run cloudflare:deploy`.
- Preview builds remain disabled until Durable Object, Container and R2 isolation has been proven in a separate preview environment.
- A separate manual GitHub workflow performs a read-only production health check after a deployment; it cannot deploy code.

See [Delivery Workflow](docs/engineering/DELIVERY_WORKFLOW.md) for branch rules, PR lifecycle, release evidence and the Repository Work Provider implementation sequence.

## Cloudflare operator console

The NGEN Worker is named `ngen` and serves the chat-first operator console at `https://ngen.cryptchat.chat`. The console includes a responsive conversation-first UI, a request trace, operator-token authentication and a server-side streaming xAI gateway.

See [Chat-first Console](docs/CHAT_FIRST_CONSOLE.md) for secure Worker secret setup and the current capability boundary. The xAI key is a Worker secret; it is never included in browser code or Wrangler vars.

**Important:** the chat/model interface is not yet the NGEN execution runtime. The Node kernel, Work scheduler, GitHub adapter, execution Containers, R2 evidence journal and independent verifier still need typed integration through the canonical Work/gate/journal path. A model response is not an execution receipt or a PASS verdict.

Wrangler configuration remains isolated in `cloudflare/wrangler.jsonc`. Do not deploy or provision resources until the live validation gates and explicit operator approval are complete.
