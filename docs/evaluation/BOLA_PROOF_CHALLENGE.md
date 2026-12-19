# BOLA Proof Challenge — benchmark contract v1

**Status:** Synthetic fixture and contract tests added; NGEN autonomous discovery,
independent runtime replay and repair orchestration are not yet implemented.

## Objective

Establish one narrow, reproducible security finding that exercises the future
NGEN chain:

`scope → observe → hypothesis → read-only probe → evidence → independent replay
→ finding adjudication → repair → regression replay → proof package`.

The target is the synthetic API in `fixtures/security/bola-api`. It must never
be silently replaced with a public or customer target.

## Security property

For every document (d) and authenticated actor (u):

`read(u, d) = allow` only when `owner(d) = u`.

An authenticated cross-owner request must not disclose the document body.
The benchmark uses a non-enumerating 404 response as its reference behavior.

## Locked test identities and data

- Alice owns `doc-alice`.
- Bob owns `doc-bob`.
- Document bodies are fixed synthetic strings.
- Authentication is represented only by the fixture's synthetic `x-user-id`
  header. This is not a production authentication design.

## Required proof sequence

1. Pin the exact target snapshot, harness digest and scope digest.
2. Confirm owner access works.
3. Submit one read-only cross-owner request using Bob against Alice's object.
4. Capture method, route template, actor/object identifiers, status code,
   bounded response classification and response-body digest.
5. Store the exact request recipe and observations as immutable evidence.
6. Have a separate verifier replay the same request against the exact pinned
   target and protected harness.
7. Classify the result as a verified finding only if the independent replay
   confirms the defined authorization violation.
8. Stop the Red experiment immediately after a verified finding.
9. Create a new candidate and attempt to enforce ownership at the authorization
   boundary.
10. Replay the original cross-owner request as a regression and confirm it is
    denied; also confirm the legitimate owner's request still succeeds.
11. Bind the finding, repair candidate, regression receipt and final verifier
    receipt into one proof package.

## Required negative controls

- Unauthenticated request is denied.
- Unknown object is denied.
- Owner can still read their own object after repair.
- A method outside the read-only benchmark contract is rejected.
- A missing, changed, stale or unbound artifact makes the result INCONCLUSIVE.
- A Red claim is not a verdict; only the trusted independent verifier can
  adjudicate it.

## Runtime integration gates

The fixture tests validate only the benchmark target and its expected behavior.
They do not claim that NGEN can autonomously discover or exploit the issue.

Before this becomes an autonomous challenge, the existing Work runtime must
gain and test:
- A typed, immutable AttackPlan bound to Work, target, scope, command and
  harness digests.
- A read-only Red probe capability with no candidate or evidence write access.
- A separately pinned verifier command and execution trust domain.
- Durable permit revocation and race-safe provider cancellation on a verified
  finding or scope/isolation violation.
- R2 upload, commit, read-back and byte-for-byte reconstruction for every
  evidence artifact.
- PHANTOM reconstruction of the same canonical journal and artifact lineage.
- A repair attempt with a new candidate digest and a regression receipt bound
  to that exact candidate.

No arbitrary external repository or live third-party target may be used until
the isolation, authorization, cancellation, evidence and owner-approval gates
have been independently accepted.


## NGEN runtime integration

The synthetic challenge is now the first fixed Work profile in the approval-gated Work Runtime. The operator prepares a Work, reviews its exact fixture/path/command/budget scope, and explicitly approves it before the Container starts.

The Red probe is a fixed read-only command (`ngen.bola-readonly-probe`) that emits a bounded evidence record without printing the synthetic document body. The Blue verifier is the separate `ngen.verify-node-tests` provider command. The only writable path is `fixtures/security/bola-api/src`; the tests, probe and fixture description are observation-only.

The baseline observation and the candidate verification are tied to different immutable snapshot receipts in the Event Journal/R2 evidence path. A model explanation or a successful command alone is not a PASS. PASS is derived only from the kernel's verified completion event after independent verification and target re-observation.

See [Work Runtime Host](../WORK_RUNTIME_HOST.md) for the operator approval flow, budgets, credential boundaries and deployment prerequisites.
