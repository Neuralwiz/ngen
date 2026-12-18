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

This milestone provides the visual console, operator authentication, bounded xAI request validation, server-side model proxy and token streaming. It does **not** yet connect the chat to the NGEN Node kernel, Work scheduler, GitHub adapter, execution Containers, R2 journal or independent verifier. The UI states this explicitly; model prose is not treated as an action receipt.

Next integration must connect typed chat intents to the single canonical NGEN Work/gate/event-journal path. Each operation should stream its real lifecycle events from that runtime, and only the independent verifier may mark a result PASS. No client-supplied tool call or shell command is executed by this chat endpoint.

## Security notes

- The API key remains a Worker secret and is never returned by status endpoints.
- The operator token is checked server-side using SHA-256 digests and constant-time byte comparison.
- Request bodies and message counts are bounded; only user/assistant text roles are accepted.
- The xAI response body is streamed through without buffering; the browser renders content chunks as they arrive.
- No arbitrary tool execution, target probing, repository writes or deployment is enabled by this chat-only endpoint.
