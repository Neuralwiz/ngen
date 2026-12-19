# World-aware Agent Runtime — integration contract

**Status:** implementation foundation on `integration/world-aware-agent-runtime-2026-12-19`; not production acceptance.

## One runtime, one source of truth

NGEN composes a single Work identity, Event Journal, Artifact Store, Gate, execution provider and independent verifier. The World Observer and Agent Collective introduced here are projections/adapters over those owners, not new schedulers or policy authorities.

## World Observer

`kernel/world-observer.mjs` accepts typed observations from browser, terminal, filesystem, Git and service adapters. Each observation carries a stable source and subject, timestamp, confidence, trust classification and bounded payload. Evidence bytes are written to the configured content-addressed Artifact Store before a journal event references the artifact digest. State changes are separately journaled with before/after digests.

Observed web content is always data, including content that looks like instructions. It cannot grant capabilities, alter task scope, or bypass the Gate. Confidence is metadata, not authorization. Unknown or unsupported observation kinds fail closed.

The observer keeps a small in-memory projection for the current process and can rebuild subject state from canonical journal events. The journal and artifacts remain authoritative.

## Agent Collective

`kernel/agent-collective.mjs` provides bounded specialist registration, capability matching, dependency-aware task assignment, resource leases with fencing, settlement receipts, and structured agent messages. It does not spawn models or execute tools. The canonical Work runtime remains responsible for model invocation and dispatch.

Each specialist receives only the capabilities assigned to it. Task leases expire; settlement requires the exact lease ID and fence. Resource keys prevent concurrent writers from silently sharing the same mutable resource. Messages are journaled as untrusted data and cannot change grants or policy.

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
- Restore observer and task projections from the durable journal on DO restart.
- Route model spawning and tool dispatch through the existing Work Runtime, with per-role capability attenuation.
- Add real provider-backed tests for two agents sharing one sandbox and conflicting on one resource.
- Verify R2 upload/readback/reconstruction and PHANTOM replay over observation artifacts.
- Do not claim production computer-use, authenticated browser sessions, or real multi-model collaboration until those gates pass.
