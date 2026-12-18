# NGEN chat-first console

The Cloudflare Worker serves a chat-first operator console at `/`. The browser never receives the xAI API key. Model requests are proxied server-side to the OpenAI-compatible xAI Chat Completions streaming endpoint.

## Required Worker secrets

Set these secrets on the **NGEN** Worker (not NyaNinja):

```sh
npx wrangler@4 secret put XAI_API_KEY --config cloudflare/wrangler.jsonc
npx wrangler@4 secret put NGEN_OPERATOR_TOKEN --config cloudflare/wrangler.jsonc
```

- `XAI_API_KEY`: the xAI key currently used by NyaNinja. Cloudflare deliberately does not allow reading an existing Worker secret back, so it must be entered again for NGEN; do not put it in `wrangler.jsonc`, GitHub, browser storage or chat.
- `NGEN_OPERATOR_TOKEN`: a new random operator-only bearer token, at least 32 characters. It is entered into the sign-in overlay and held in sessionStorage for that browser tab/session only.
- Optional non-secret `XAI_MODEL` variable defaults to `grok-4-1-fast-reasoning`.

Do not reuse NyaNinja's operator token. NGEN remains a separate Worker and trust boundary.

## Current capability boundary

This milestone provides the visual console, operator authentication, bounded xAI request validation, server-side model proxy and token streaming. The Worker now emits server-originated activity frames inside the same SSE stream, and the UI distinguishes a model response from a real Work lifecycle. The kernel also has a bounded xAI decision adapter (`kernel/xai-decision-adapter.mjs`) implementing the `decide` callback expected by `createBootstrapLoop`; it returns only `PLAN_UPDATE`, `ASK_OWNER`, or allowlisted `PROPOSE_OP` decisions. The trusted Gate still authorizes every operation.

The Worker does **not** yet invoke that Node adapter or connect chat to the Node Work scheduler, Event Journal, GitHub workspace adapter, execution Containers, R2 artifact store or independent verifier. The adapter is a tested kernel component, not a deployed runtime service. Model prose and SSE activity frames are not action receipts or proof.

Next integration must host the Node Work runtime behind an authenticated, typed internal protocol and connect chat proposals to the single canonical NGEN Work/Gate/Event Journal path. The Worker must stream the runtime's actual hash-chained Work events (not client-generated progress), and only the independent verifier may mark a result PASS. Do not duplicate the kernel journal in a second chat-specific store. No client-supplied tool call or shell command is executed by this chat endpoint.

## Security notes

- The API key remains a Worker secret and is never returned by status endpoints.
- The operator token is checked server-side using SHA-256 digests and constant-time byte comparison.
- Request bodies and message counts are bounded; only user/assistant text roles are accepted.
- The xAI response body is streamed through without buffering; the browser renders content chunks as they arrive.
- No arbitrary tool execution, target probing, repository writes or deployment is enabled by this chat-only endpoint.


## xAI Work decision adapter

`kernel/xai-decision-adapter.mjs` provides `createXaiDecisionAdapter({ apiKey, model, fetchImpl, timeoutMs })`, whose returned function matches the `decide` callback consumed by `createBootstrapLoop`. It sends bounded state/evidence context to the xAI Chat Completions API in JSON mode, rejects malformed or oversized responses, and permits only the Work loop's three decision types. Proposed operations are still constrained by `allowedCapabilities`; the existing Gate validates exact paths, compare-and-swap digests, and locked command IDs before any effect.

The adapter is not yet wired into a deployed Node Work host. Do not expose its key to the browser. The Node host must receive `XAI_API_KEY` through its own secret injection mechanism, and the Worker must not assume its secret is automatically available inside a Container.

The current `ngen.activity` SSE frames are request-scoped transport telemetry emitted by the Worker (for example, upstream stream connected/completed). They are not persisted Work events and must never be shown as execution receipts. The eventual Work Activity view must subscribe to the existing canonical kernel Event Journal through the Node runtime bridge; do not create a parallel chat journal. The status endpoint separately reports whether execution/verification Container bindings and R2 snapshot staging are configured, while `workKernelConnected` remains false until the actual bridge exists.
