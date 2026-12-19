# NGEN durable Work Event Journal

## Purpose

This is the durable storage adapter for the existing canonical NGEN Work Event Journal. It is not a second journal and it does not create Work objects or execute work. One SQLite-backed Durable Object is addressed per Work ID; the Node kernel keeps the same `appendEvent` / `readEvents` contract through `createCloudflareEventStore()`.

## Contract

- Public Worker route: `/internal/v1/work-journal/{workId}/events`.
- Methods: authenticated `GET` and `POST` only.
- DO identity: `NGEN_WORK_JOURNAL.idFromName(workId)`; the DO rejects attempts to reuse one journal for a different Work ID.
- Event shape and SHA-256 chain use the same canonical JSON fields as `kernel/store.mjs`: `eventId`, `workId`, `type`, `at`, `payload`, `sequence`, `previousHash`, and `hash`.
- Reads verify the complete sequence, predecessor links, unique event IDs and every event hash before returning it.
- Writes are serialized inside the per-Work DO. Event IDs are idempotent: the same ID and same content returns the original event; reusing an ID for different content is rejected.
- Bounds: 256 KiB per event, 10,000 events and 32 MiB total journal data per Work.
- The DO exposes no update/delete operation. PHANTOM and the verifier remain read-only consumers of this journal.

## Node integration

`cloudflare/work-journal-client.mjs` exports `createCloudflareEventStore({ endpoint, token, workId })`. It implements the kernel Event Store's `initialize`, `appendEvent`, and `readEvents` methods, verifies the returned hash chain, and reconciles ambiguous writes by stable event ID.

Compose it with the existing R2 artifact adapter using `createEventArtifactStore({ eventStore, artifactStore })`. Journal metadata and artifact bytes remain separate responsibilities: the journal is SQLite-backed; large evidence bytes remain in the existing content-addressed R2 Artifact Store.

## Secret setup

The Worker requires a dedicated high-entropy secret named `NGEN_WORK_JOURNAL_TOKEN`:

```sh
npx wrangler@4 secret put NGEN_WORK_JOURNAL_TOKEN --config cloudflare/wrangler.jsonc
```

The token is not stored in Wrangler vars or source. The Node runtime will receive it through a separately controlled runtime secret channel; it must never be embedded in the browser or passed to untrusted execution/verification containers.

## Current integration boundary

The DO binding, authenticated Worker route, Node client and contract tests are implemented in this branch. They are **not deployed** and no secret has been created. The bounded xAI decision adapter is implemented in `kernel/xai-decision-adapter.mjs`. The Node Work host does not yet instantiate the full stack; the dependent runtime-composition milestone connects this store, the xAI adapter, the existing R2 Artifact Store and the Cloudflare execution/verification provider clients to `createBootstrapLoop`. Until that host exists, chat responses remain chat-only and do not create Work records.

## Integrity and recovery

The Node client treats a timeout or lost POST response as an ambiguous commit, then reads the journal and reconciles by the caller's stable `eventId`. It does not blindly replay a new event. A conflicting event ID, a broken predecessor link, a duplicate ID, an unexpected sequence, or a hash mismatch fails closed. The Durable Object serializes writes per Work and commits metadata plus the event row without an intervening asynchronous operation.
