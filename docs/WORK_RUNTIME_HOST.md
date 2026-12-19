# NGEN approval-gated Work Runtime host

## Purpose

This layer makes the existing kernel callable as one bounded Work from the operator API. It does not create a second planner, executor or journal. It hosts the existing `createBootstrapLoop` composition in a trusted Node Container and delegates all repository execution and independent verification to the separate provider Containers.

## Operator flow

1. `POST /api/work/prepare` accepts a goal and the fixed fixture ID `bola-api`. The Worker creates a Work ID and the Work Runtime DO stores an immutable scope and approval hash.
2. The response is an approval card: synthetic target, goal, writable paths, observed paths, exact command IDs, resource budget and no-external-target/no-internet boundary.
3. `POST /api/work/{workId}/approve` requires the operator bearer token plus the exact approval ID and spec hash. No Work Container starts before this request.
4. After approval, the Work Runtime DO registers five fixed outbound HTTP intercepts, starts the pinned runtime image with Internet disabled, waits for an authenticated health response, and submits the approved Work.
5. `GET /api/work/{workId}/stream` streams only verified Event Journal entries and a terminal status. `/status` and `/events` provide non-streaming views.

## First benchmark: synthetic BOLA / IDOR

The only enabled fixture is `bola-api`, an in-memory synthetic API with two actors and two documents.

- Red probe: `ngen.bola-readonly-probe`, fixed command, read-only, no external network, bounded output. It records status, classification, response keys and a SHA-256 digest; it never prints the synthetic document body.
- Blue regression: `ngen.verify-node-tests`, executed by the separate verification provider against the candidate snapshot.
- Writable scope: `fixtures/security/bola-api/src` only.
- Observation scope: the fixture README, API source, fixed probe and regression test.
- Budget: 16 operations, 120 seconds, at most 3 attempts and 6 model decisions.

The regression suite intentionally fails on the vulnerable baseline. The model must remove the owner-check bypass, not merely change a default flag. The initial Red result is journaled against the initial snapshot; the independent verifier checks the candidate snapshot after the repair.

## Credential and execution boundaries

The Node Work Runtime Container receives only:
- Work ID;
- a random 256-bit per-Work bridge token;
- fixed fixture ID and model name;
- workspace path and control-plane origin.

It does **not** receive `XAI_API_KEY`, `NGEN_WORK_JOURNAL_TOKEN`, `NGEN_SNAPSHOT_INGEST_TOKEN`, or `NGEN_OPERATOR_TOKEN`.

The five WorkerEntrypoint gateways validate the bridge token and Work ID, then inject the relevant Worker secret on the trusted side. The Container has `enableInternet: false`; its only outbound destinations are the five fixed HTTP hosts documented in [Internal Gateways](INTERNAL_GATEWAYS.md).

The trusted Node Container orchestrates the model, Gate, R2 snapshot store and journal. It does not run repository code. The Red probe runs in the isolated execution provider; the Blue regression suite runs in the distinct verification provider. A verifier PASS is not inferred from model text.

## API and state semantics

- `AWAITING_APPROVAL`: scope prepared; no Container started.
- `APPROVED_STARTING`: explicit approval accepted; Container startup in progress.
- `RUNNING`: authenticated Node server accepted the Work.
- `COMPLETED / PASS`: derived only from the kernel's `work.completed` event after independent verification and post-verification target re-observation.
- `WAITING_OWNER`, `FAILED`, `INCONCLUSIVE`: distinct non-PASS outcomes.
- `START_FAILED`: startup or launch did not complete.
- `OUTCOME_UNKNOWN`: Container stopped without a terminal journal event. This must never be shown as success.

The Event Journal supports `?after={sequence}` for streaming. The Durable Object verifies the complete hash chain before returning the requested tail.

## Deployment prerequisites and current status

The Worker configuration now declares the `NgenWorkRuntime` Durable Object and `workRuntime` Container image. Required Worker secrets are `NGEN_OPERATOR_TOKEN`, `XAI_API_KEY`, `NGEN_WORK_JOURNAL_TOKEN`, and `NGEN_SNAPSHOT_INGEST_TOKEN`. The R2 bucket and execution, verification, journal and Work Runtime bindings must also exist.

**Not deployed:** no secrets have been created, no Container image has been built or pushed, and no Work has been executed through the UI. Cloudflare's Dockerfile image build requires a Docker-compatible build engine. To avoid requiring Docker Desktop/WSL on the operator's machine, the production path should build and push the image from a CI runner to the Cloudflare Container Registry, then deploy the digest-pinned image. The local Dockerfile build is not a deployment proof.

The chat UI still needs the explicit Prepare → Approve & Run control and a renderer for these Work events. The backend API and stream are implemented separately so the UI can consume real receipts rather than simulated progress.
