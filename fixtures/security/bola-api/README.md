# NGEN BOLA / IDOR proof fixture

This is a deliberately vulnerable, fully synthetic API target for the first
NGEN security-research benchmark. It is not connected to a real service.

## Target contract

- Route: `GET /documents/{documentId}`
- Identity input: synthetic `x-user-id` request header
- Actors: `alice` and `bob`
- Objects: `doc-alice` and `doc-bob`
- Intended policy: an authenticated actor may read only the document they own.
- Deliberate defect: the default target checks authentication but omits the
  object-owner authorization check.

The vulnerable behavior is intentional benchmark data. The implementation is
in `src/api.mjs`; it uses only in-memory synthetic records and the Node Web
Request/Response APIs.

## Reproduction

A BOLA condition exists in this fixture when Bob requests Alice's document
and receives the document body rather than a denial. The protected reference
mode (`createDocumentApi({ enforceOwnership: true })`) demonstrates the
expected fixed behavior: the same cross-owner request returns 404, while
Alice can still read her own document.

The executable contract tests are in
`test/security/bola-api.test.mjs`.

## Safety and evidence limits

- No socket is opened and no external network request is made.
- No real credentials, customer data or third-party targets are used.
- The fixture demonstrates the defect in this exact synthetic implementation.
  It does not prove that any external product has the same defect.
- A benchmark test passing proves that the fixture behaves as specified. It
  does not, by itself, prove that NGEN autonomously discovered the issue.
- Future Red probes must be read-only, scoped to this fixture, and unable to
  modify the target, protected verifier or evidence store.
