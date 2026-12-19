# NGEN internal runtime gateways

These five fetch-handler entrypoints are the only network bridge available to the trusted Node Work Container. The runtime factory maps adapter requests to fixed HTTP-only internal hostnames; the Container must have direct Internet access disabled.

| Internal host | Gateway | Trusted destination | Worker-side credential |
|---|---|---|---|
| `xai.internal` | `XaiGateway` | xAI Chat Completions | `XAI_API_KEY` |
| `journal.internal` | `JournalGateway` | Per-Work SQLite Journal DO | `NGEN_WORK_JOURNAL_TOKEN` |
| `snapshot.internal` | `SnapshotGateway` | Existing R2 snapshot handler | `NGEN_SNAPSHOT_INGEST_TOKEN` |
| `execution.internal` | `ExecutionGateway` | NGEN execution Container DO | `NGEN_SNAPSHOT_INGEST_TOKEN` |
| `verification.internal` | `VerificationGateway` | Separate NGEN verification Container DO | `NGEN_SNAPSHOT_INGEST_TOKEN` |

## Credential boundary

The Work DO creates a high-entropy, per-Work bridge token and passes only that token to the Node Container. Each gateway validates the bearer token against its per-Work entrypoint props, verifies the Work ID scope, and injects the relevant Worker secret only on the trusted side of the boundary. The bridge token is not an xAI key and is not accepted by the underlying R2, journal or execution DOs.

The Container must never receive `XAI_API_KEY`, `NGEN_WORK_JOURNAL_TOKEN`, or `NGEN_SNAPSHOT_INGEST_TOKEN`. Repository files and commands run only in the separate execution/verification providers, not in this trusted orchestrator Container.

## Additional controls

- The xAI gateway accepts only the canonical decision system prompt, the configured model, JSON-object response mode, non-streaming requests and a bounded state/evidence/capability envelope. It replaces the bridge token with the xAI secret and never forwards upstream redirects.
- Journal requests are bound to the Work ID in the entrypoint props, URL and request header before reaching the SQLite DO.
- Snapshot reservation and blob operations are bound to the Work ID and attempt ID before reaching the existing R2 handler.
- Execution and verification routes are role-separated, bound to the Work ID, and mapped to the correct per-attempt Durable Object. The two providers cannot be swapped by request input.
- Every request is bounded and unexpected hosts, methods, paths, query strings, roles and credentials fail closed.

## Current boundary

The gateway entrypoints and contract tests are implemented in this branch. They are not yet wired to a running Container or deployed. The next step is the trusted Work Runtime Durable Object and Node Container host, which will register these gateways with outbound HTTP interception, keep Internet egress disabled, and expose an authenticated Work stream to the chat UI.
