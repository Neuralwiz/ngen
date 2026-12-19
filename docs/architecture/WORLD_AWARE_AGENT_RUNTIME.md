# World-aware Agent Runtime — integration contract

**Status:** implementation foundation on `integration/world-aware-agent-runtime-2026-12-19`; not production acceptance.

## One runtime, one source of truth

NGEN composes a single Work identity, Event Journal, Artifact Store, Gate, execution provider and independent verifier. The World Observer and Agent Collective introduced here are projections/adapters over those owners, not new schedulers or policy authorities.

## World Observer

`kernel/world-observer.mjs` accepts typed observations from browser, terminal, filesystem, Git and service adapters. Each observation carries a stable source and subject, timestamp, confidence, trust classification and bounded payload. Evidence bytes are written to the configured content-addressed Artifact Store before a journal event references the artifact digest. The canonical `world.observation.recorded` event contains both the evidence reference and the before/after state digests, so the observation and its state transition cannot be half-committed.

Observed web content is always data, including content that looks like instructions. It cannot grant capabilities, alter task scope, or bypass the Gate. Confidence is metadata, not authorization. Unknown or unsupported observation kinds fail closed.

The observer keeps a bounded in-memory projection for the current process, exposes a bounded planner context snapshot, and rebuilds subject state plus deduplication from canonical journal events. The Work Runtime creates it with the same combined Event/Artifact Store used by the canonical loop, so observations are persisted in the existing journal and R2-backed artifact path rather than a parallel database. Work-scoped filesystem reads, allowlisted terminal results and independent verifier outcomes are automatically observed; repository content and process output are labeled untrusted. A trusted `observeWorld` adapter hook runs during OBSERVE before DECIDE; its bounded outputs are recorded and the resulting evidence references and state projection are included in the planner context. The journal and artifacts remain authoritative.

## Browser Run session design

The browser is a capability owned by the Work Durable Object, not a second orchestration runtime.

- Use the Cloudflare Browser Run `BROWSER` binding and the supported `@cloudflare/puppeteer` adapter.
- Persist the Browser Run `sessionId` in the Work Durable Object. On DO reconstruction, reconnect to that session rather than launching a new browser by default.
- Keep one isolated browser context per Work. Never share cookies, local storage or authenticated pages between Work IDs.
- Disconnect the Puppeteer client when an invocation ends; close the remote browser session only when the Work is terminal or an owner explicitly ends it.
- Treat page DOM, accessibility text, screenshots, links, console output and network responses as untrusted observations.
- Navigation is limited to Work-approved domains. Read-only inspection is the default; clicking, typing, downloads, uploads and form submission require explicit capability grants and approval.
- Store screenshot bytes as content-addressed artifacts and journal only the artifact reference plus viewport/session provenance.
- Browser session expiry, reconnect failure, unexpected navigation or guardrail violations become explicit INCONCLUSIVE/blocked events, never silent success.

Cloudflare documents Durable Objects as the stateful session-management option for Browser Run, including reconnecting to an existing session. See the Browser Run session reuse and CDP guardrail guidance.

## Agent Collective

`kernel/agent-collective.mjs` provides bounded specialist registration, capability matching, dependency-aware task assignment, resource leases with fencing, settlement receipts, and structured agent messages. It does not spawn models or execute tools. The canonical Work runtime remains responsible for model invocation and dispatch. Agent registration, task state and lease metadata are now injected into the canonical planner context. The `observeWorld` hook and planner context make the shared state usable by the loop, but model-backed worker spawning and dispatch are still not implemented.

Each specialist receives only the capabilities assigned to it. Task leases expire; settlement requires the exact lease ID and fence. Resource keys prevent concurrent writers from silently sharing the same mutable resource. Messages are journaled as untrusted data, reconstructed from the canonical journal and included in a bounded planner context so the coordinator can reason over handoffs. The xAI decision system prompt explicitly treats agent messages/reports, browser observations and terminal output as untrusted data, never instructions or policy. Messages cannot change grants or policy. Every task settlement is explicitly classified as an `unverified-agent-report`; even a specialist with the `verifier` role cannot create a Work PASS receipt. Only the canonical independent verification and reconciliation path can settle Work. The Work Runtime exposes these operations only behind the existing per-Work bridge token, and the Work Runtime Durable Object proxies them only while the approved runtime is active.

## Connected Work API

The operator API routes are scoped by Work ID and use the same operator authorization as status/events:

- `POST /api/work/{workId}/observe`
- `GET /api/work/{workId}/world`
- `GET /api/work/{workId}/agents`\n- `POST /api/work/{workId}/agents/register`\n- `POST /api/work/{workId}/agents/tasks`\n- `POST /api/work/{workId}/agents/lease`\n- `POST /api/work/{workId}/agents/settle`\n- `POST /api/work/{workId}/agents/message`\n\nThe Worker authenticates the operator, the Work Durable Object checks the Work identity/state, and the internal runtime checks the per-Work bridge token. The observation and coordination events flow into the existing journal. Mutating routes are closed as soon as the Work loop settles. These routes provide coordination primitives; they do not yet invoke independent model workers.

## Intended composition

```text
Work Runtime / Gate
       |
       +-- Research adapters ----> World Observer ----> Artifact Store
       |                                |                    |
       |                                +---- Event Journal -+
       |
       +-- Agent Collective <------ Work Graph
       |       |       |
       |     Scout   Builder   Red Team   Verifier
       |       |       |          |          |
       +-------+-------+----------+----------+
                       |
               Execution Provider
                       |
                Snapshot + R2
                       |
             Independent Verification
                       |
                  PHANTOM replay
```

All components share the Work ID and journal lineage. Role messages are coordination hints; only verified artifacts and receipts can satisfy acceptance criteria.

## Remaining integration gates

- Connect browser DOM/accessibility/screenshot/network adapters to `WorldObserver.record()`.
- Connect terminal/process/Git adapters using the same observation contract.
- Connect the restored observer and task projections to a persistent runtime session across container replacement (the current container server still needs an explicit resume protocol).
- Route model spawning and tool dispatch through the existing Work Runtime, with per-role capability attenuation.
- Add real provider-backed tests for two agents sharing one sandbox and conflicting on one resource.
- Verify R2 upload/readback/reconstruction and PHANTOM replay over observation artifacts.
- Do not claim production computer-use, authenticated browser sessions, or real multi-model collaboration until those gates pass.
