# NGEN implementation gates

This is the operational acceptance checklist for the World-Aware Agent Runtime.
A checked item means code exists and its stated local/CI evidence has passed. It does
not imply that the production Worker is deployed or that a live provider has been
exercised.

## Kernel and shared state

- [x] Versioned World Observation contract with bounded payloads, provenance,
  confidence and trust labels.
- [x] Observation bytes stored as content-addressed artifacts and referenced from
  the canonical Work journal.
- [x] Observation and state transition committed as one canonical journal event.
- [x] World projection and observation deduplication rebuilt from journal events.
- [x] Bounded World Observer context and Agent Collective state injected into canonical planner decisions.
- [x] Trusted `observeWorld` hook runs before DECIDE and records bounded outputs through the World Observer.
- [x] Work-scoped file reads, allowlisted terminal results and independent verifier outcomes automatically enter the World Model.
- [x] Repository/file contents and terminal output are explicitly marked untrusted evidence.
- [x] Observation and agent mutation APIs close when the Work settles; one Work runtime instance cannot be replayed.
- [x] Observation envelopes reject unknown fields and validate artifact references.
- [x] Agent settlements are labeled unverified reports and cannot create Work PASS receipts.
- [x] Planner decisions journal context/evidence digests and proposed-content digests without copying raw patches into decision receipts.
- [x] Canonical completion is blocked by unresolved independently verified Red findings; safe CAS rollback is attempted and failure remains INCONCLUSIVE.
- [x] Specialist registry, dependency-aware tasks, leases, fencing and resource locks.
- [x] Agent mutations serialized; journal append succeeds before in-memory state changes.
- [x] Agent/task/lease/message projections rebuilt from the canonical journal.
- [x] Inter-agent messages remain untrusted, survive journal reconstruction and enter bounded planner context.
- [x] Work-scoped operator-authenticated routes connected through Worker, Work DO,
  and the internal runtime bridge.
- [x] Read-only World snapshot is exposed through the authenticated Work API.

## Runtime lifecycle and proof

- [x] Work approval remains bound to the exact prepared spec hash.
- [x] Runtime starts with outbound internet disabled and fixed internal gateway hosts.
- [x] Durable Object alarm supervision implemented for long-running container work.
- [x] Container inactivity timeout re-armed after Durable Object reconstruction.
- [x] Durable alarm keeps long-running Work alive and settles only from canonical journal receipts.
- [x] A stopped container without a terminal journal receipt becomes OUTCOME_UNKNOWN.
- [x] A container's self-reported terminal state cannot settle Work without journal proof.
- [x] Latest CI run passes: 231 tests and end-to-end bootstrap demo (run [#50422294466](https://github.com/Neuralwiz/ngen/actions/runs/50422294466)).
- [ ] Full PHANTOM replay reconstructs observations, agent actions, artifacts and final verdict.
- [ ] Real R2 upload -> readback -> reconstruction E2E passes against the deployed bucket.
- [ ] Real Cloudflare Container E2E passes with the digest-pinned image and actual DO lifecycle.

## World-aware computer capabilities

- [ ] Browser Run session manager is owned by the Work Durable Object, with a durable session ID and reconnect protocol.
- [ ] Browser navigation is restricted to Work-approved domains and read-only mode is the default.
- [ ] Browser DOM and accessibility-tree adapter emits World Observations.
- [ ] Screenshot adapter emits bounded image artifacts with viewport/session provenance.
- [ ] Browser network and console adapter records errors and request/response evidence.
- [ ] Terminal/process adapter emits command lifecycle and bounded output evidence.
- [ ] Filesystem and Git adapters emit snapshots, diffs and commit provenance.
- [ ] Session/login handoff is persistent, explicit and approval-gated.
- [ ] Prompt-injection and cross-origin tests prove page content cannot expand grants.

## Agent execution and collaboration

- [ ] Canonical scheduler dispatches real model-backed specialist workers.
- [ ] Model routing selects provider/model from task capability, quality and budget.
- [ ] At least two real agents collaborate in one isolated Work and share observations/artifacts.
- [ ] Red Team can block or invalidate a proposed result through journaled findings.
- [ ] Independent Verifier can reproduce the result without trusting Builder claims.
- [ ] Conflicting writes, expired leases, worker crashes and retries are tested end-to-end.
- [ ] Single-agent baseline is benchmarked against multi-agent execution; parallelism is earned by evidence.

## Production acceptance

- [ ] Wrangler config, image digests, DO bindings, R2 bucket and secrets are present in Cloudflare.
- [ ] Live Worker architecture confirms the expected bindings after deployment.
- [ ] Production smoke test proves approval -> container -> journal -> artifact -> verification.
- [ ] No production deployment until all mandatory runtime/security gates pass.

## Current evidence boundary

The latest verified code CI run (commit `b92b42bedee480dc7724a05aa8ce7433230fc940`) passed 231 tests and the end-to-end bootstrap demo (run [#50422294466](https://github.com/Neuralwiz/ngen/actions/runs/50422294466)). This run includes durable alarm supervision, journal projection recovery, filesystem/terminal/verifier observations in planner context, strict observation envelopes, journaled inter-agent handoffs in planner context, untrusted-agent prompt boundaries, unverified specialist settlements, decision provenance receipts, unresolved-Red completion gating, post-settlement API closure, and the authenticated read-only World snapshot route.

The live Cloudflare Worker inspection on 2026-12-19 showed the older deployment still
serving 100% traffic and only the version-metadata binding. It did not show the Work
Durable Objects, Containers or R2 binding from the candidate source configuration.
Therefore none of the new runtime capabilities are to be described as live production
capabilities until deployment and real provider tests confirm them.
