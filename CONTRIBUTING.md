# Contributing to NGEN

NGEN is developed through short-lived, independently reviewable vertical slices. `main` is the only long-lived branch and must remain the reviewed release source.

Before architecture changes: read the Constitution, check Blueprint and Decision Register, search for an existing owner/contract, state the problem and evidence, and add an ADR for material decisions.

Implementation changes require typed validated boundaries, invariant and failure tests, explicit permission/effect classification, evidence and observability, no secrets or personal data in fixtures, and updated documentation.

## Branch and pull request workflow

- Start from the latest `main`; use one branch and one PR per independently reviewable slice.
- Target `main` directly. Avoid stacked PR chains; if a parent/child dependency is unavoidable, document it and keep it to one level.
- Link a primary GitHub issue, state acceptance criteria and scope boundaries, and include rollback/recovery notes.
- Do not mark a PR ready or merge it using test results from an older commit SHA.
- Merge with **Squash and merge** after required CI succeeds and conversations are resolved. Delete the branch after merge.
- Never delete an unmerged branch as cleanup. Close a PR as superseded only after proving its commits are included in the canonical integration branch; preserve the branch until the integration is accepted.

See [Delivery Workflow](docs/engineering/DELIVERY_WORKFLOW.md) for the full CI, Cloudflare release and Repository Work Provider process.

## Pull request checklist

- [ ] Problem and intended outcome explicit.
- [ ] Existing responsibility/overlap checked; canonical Work, journal and Artifact Store reused.
- [ ] Smallest viable change selected.
- [ ] Contract and compatibility considered.
- [ ] Security and failure modes reviewed.
- [ ] Tests and evidence included for the exact PR head SHA.
- [ ] Docs, ADRs and tracking issue updated.
- [ ] Rollback/removal path understood.
