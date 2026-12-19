# Unified Work Loop Integration

**Status:** Integration implementation on `integration/unified-work-loop-2026-12-19`; not merged, not production-approved.
**Canonical owner:** `kernel/loop.mjs`
**Canonical journal and artifacts:** the Work Event/Artifact Store supplied to `createBootstrapLoop()`.

## Purpose

Connect the adversarial finding/adjudication lifecycle to the existing Bootstrap Work loop without introducing another scheduler, Work model, journal, or artifact ledger.

## What changed

- `createBootstrapLoop()` can now construct the adversarial finding controller from the same `store` and `gate` as the normal Work loop.
- The integration is opt-in and requires both trusted adapters: `verifyFinding` and `verifyAdjudicationReceipt`. Supplying only one is rejected.
- The loop exposes `loop.adversarial.handleExploitReceipt()` as a capability boundary, not as a second scheduler.
- A claim is accepted only when its Work has one accepted record, one matching journal-locked Experiment Contract, and one current `red.probe_started` event after the latest stop/resume control event.
- The receipt's Work, Experiment, target, scope, attempt, Red producer/trust domain, harness and command-definition digests must match the locked contract and probe-start provenance.
- The normal Work completion path checks the canonical journal for independently verified but unresolved Red findings. Such a finding blocks completion; if the current patch is still the exact observed candidate, the loop attempts a compare-and-swap rollback. If safe rollback cannot be proven, the result remains INCONCLUSIVE and newer workspace bytes are preserved.

## Required Red probe-start event

Before a Red adapter executes a probe, it must append `red.probe_started` to the canonical Work journal with:

- `attemptId`, `redRunId`, `redProducerId`, `redTrustDomain`
- `targetDigest`, `scopeDigest`
- `harnessDigest`, `commandDefinitionDigest`

The later ExploitReceipt must match these values exactly. A probe cannot be accepted after a terminal stop; a resumed experiment requires a new probe-start event after the durable resume authorization.

## Trust boundaries

- Model-generated receipts are claims, never findings.
- The trusted finding verifier must independently reproduce the behavior after Red teardown is confirmed.
- The trusted adjudication adapter authenticates the exact verifier receipt.
- The existing gate remains responsible for cancellation, permit revocation, provider teardown and fenced resume.
- The integration does not itself implement a Red probe runner, a provider-level cancellation guarantee, or regression execution.

## Explicit non-goals

This change does not declare the local prototype a secure sandbox, does not enable arbitrary repository execution, does not merge integration branches, and does not deploy anything.

## Required validation before merge

1. Run the full `npm test` suite and the bootstrap end-to-end demo.
2. Confirm the new unified integration tests pass.
3. Exercise a real provider cancellation/teardown receipt and prove that unknown teardown quarantines the attempt.
4. Implement and independently verify the regression receipt path before a verified finding can be considered resolved.
5. Run PHANTOM reconstruction over the full claim → pause → teardown → adjudication → stop → repair → regression lifecycle.
6. Review branch reconciliation and the remaining R2 reconstruction/provider work before promoting to `main`.

A successful unit test of the controller is not evidence of production isolation or a completed end-to-end adversarial engineering loop.
