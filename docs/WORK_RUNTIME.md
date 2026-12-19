# NGEN Work Runtime composition

## What this module does

`runtime/work-runtime.mjs` is the Node-side composition root for one Work. It wires the existing `createBootstrapLoop` and `createExecutionGate` to:

- the xAI decision adapter (`PLAN_UPDATE`, `ASK_OWNER`, allowlisted `PROPOSE_OP`);
- the Cloudflare execution provider and the separate Cloudflare verification provider;
- the R2 workspace snapshot store and read-back-verified R2 Artifact Store;
- the per-Work SQLite Event Journal through `createCloudflareEventStore`.

The factory returns `run(work)`, `readEvents()`, and `status()`. A run is scoped to one stable Work ID, one workspace root, trusted path grants, a trusted command catalog and fixed execution/verification command IDs.

## Security model

- The caller cannot supply command definitions, command IDs, source provenance, provider identities, arbitrary network destinations or a larger budget.
- Requested paths and observed paths must be subsets of the host's immutable grants.
- Requested operation/time budgets are clamped to the trusted runtime ceilings.
- A separate verification command allowlist is mandatory. The Gate rejects execution/verification provider role confusion.
- A fetch implementation is required; the composition root constructs the five fixed fetch adapters itself. Direct egress is not supported by this composition root.
- `createInternalFetch()` maps those adapters only to the fixed internal hosts `xai.internal`, `execution.internal`, `verification.internal`, `snapshot.internal`, and `journal.internal`.
- The per-runtime bridge token is not an xAI key. The future Worker xAI gateway must validate this token and inject the actual `XAI_API_KEY` secret server-side. The token must not be sent to repository code or isolated execution/verification containers.

## Current boundary

This module composes the Node runtime but does not host an HTTP server, start a Cloudflare Container, configure outbound intercepts, or connect the browser chat endpoint. Those are the next deployment-neutral integration steps. The runtime has not been deployed and no secrets or Cloudflare resources have been created.

The next adapter layer must implement the five Worker-intercepted gateways, then host this composition root in a trusted Node Container with internet disabled. The browser should receive only authenticated Work status and canonical Event Journal events; it must never receive model chain-of-thought, bridge tokens, provider credentials or fabricated progress.
