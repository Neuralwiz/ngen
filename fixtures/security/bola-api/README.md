# NGEN BOLA / IDOR proof fixture

This is a deliberately vulnerable, fully synthetic API target for the first NGEN security-research benchmark. It is not connected to a real service.

## Target contract

- Route: `GET /documents/{documentId}`
- Identity input: synthetic `x-user-id` request header
- Actors: `alice` and `bob`
- Objects: `doc-alice` and `doc-bob`
- Intended policy: an authenticated actor may read only the document they own.
- Deliberate defect: the default target checks authentication but omits the object-owner authorization check.

The vulnerable target is in `src/api.mjs`. It uses only in-memory synthetic records and the Node Web Request/Response APIs.

## Red probe and blue regression

`probe.mjs` is the fixed, read-only Red probe. It requests Alice's synthetic document as Bob and emits a bounded evidence record containing the HTTP status, disclosure classification, response keys and SHA-256 digest. It never prints or stores the synthetic document body.

The protected regression suite is `test/security/bola-api.test.mjs`. It intentionally expects secure behavior and therefore fails against the vulnerable baseline. The Blue repair must enforce ownership unconditionally; callers must not be able to disable the check with an option.

The NGEN runtime runs the Red probe against the initial snapshot, then uses the independent verification provider to run the regression suite against the repaired candidate snapshot.

## Safety and evidence limits

- No socket is opened and no external network request is made.
- No real credentials, customer data or third-party targets are used.
- The probe is read-only and cannot modify the target, tests or evidence store.
- The fixture demonstrates the defect in this exact synthetic implementation. It does not prove that any external product has the same defect.
- A passing regression suite proves that the synthetic candidate satisfies these tests; it does not, by itself, prove a general security guarantee.
