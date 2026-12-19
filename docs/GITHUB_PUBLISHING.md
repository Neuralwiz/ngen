# GitHub workspace publication contract

## Current boundary

The GitHub workspace importer reads a repository at an exact commit and produces a pinned workspace snapshot and candidate bundle. It does not expose a writable Git checkout to the execution Container.

The publisher and GitHub App token broker in `cloudflare/src/` are the trusted-side publication primitives. They are tested independently, but are **not yet wired into the Work Runtime or chat endpoint**. Until that integration is complete, NGEN must not claim that it can publish a repair PR from a chat request.

## Token boundary

`createGitHubAppTokenBroker` mints an installation token for one repository ID at a time. The requested permissions are:

- `contents: write`
- `pull_requests: write`
- GitHub's implicit metadata read permission

It does not request Actions write, administration or secrets permissions. Workflow-file publication requires a separate `github-workflows` approval scope; only then does the broker request `workflows: write`, and the GitHub App itself must have that permission granted. The private key remains in the trusted Worker environment. The execution Container must never receive the GitHub App private key or installation token.

## Publication invariants

`createGitHubPublisher` requires all of the following:

1. A candidate bundle with a verified SHA-256 digest and exact source owner, repository, base commit and tree.
2. Every changed path is normalized and checked against protected paths; file bytes, byte lengths and SHA-256 digests are revalidated.
3. Every modified or deleted file still has the exact base Git blob SHA. Added paths must not already exist.
4. Symlinks and unsupported Git file modes are rejected.
5. A durable, one-time `verifyAndConsumeApproval` callback validates and consumes the approval before GitHub writes. The approval binds Work ID, repository, base branch, base commit, candidate digest and any required elevated scopes.
6. Workflow, Cloudflare infrastructure, Container and dependency-manifest changes require explicit additional scopes.
7. The publisher creates a unique candidate branch and a **draft pull request**. It verifies the returned PR base and head commit against the approved values and closes the PR/deletes the branch if those values do not match.
8. The publisher never merges a PR or writes directly to the target branch.
9. Journal events are required for publication start, branch creation and PR creation. If the PR exists but its final journal receipt cannot be recorded, the result is `INCONCLUSIVE`, not success.

## Remaining integration work

- Connect the token broker to Worker secrets for a GitHub App ID, installation ID and private key.
- Connect the publisher to the Work Durable Object's atomic approval-consumption operation.
- Pass only the short-lived, repository-scoped token to the trusted publisher; never to the model or Container.
- Persist the candidate bundle and approval identity in the canonical Work Journal before publication.
- Add a real-repository acceptance test: pinned import → reproduce defect → patch → isolated tests → independent verification → user approval → draft PR → read-back verification.

The user approval must be explicit and bound to the exact candidate digest. No background or model-only approval is sufficient.
