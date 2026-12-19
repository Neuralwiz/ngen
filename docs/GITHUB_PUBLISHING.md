# GitHub workspace publication contract

## Current boundary

The GitHub workspace importer reads a repository at an exact commit and produces a pinned workspace snapshot and candidate bundle. It does not expose a writable Git checkout to the execution Container.

The GitHub App connection flow and repository read gateway are now wired into the Worker and Work Runtime. The publisher remains a separate trusted-side primitive and is **not yet wired into the Work Runtime or chat endpoint**. NGEN must not claim that it can publish a repair PR from a chat request until that integration and its real-repository acceptance test are complete.

The one-time connection starts from **API & connections → GitHub**. NGEN opens its isolated browser and sends the user through GitHub's official App Manifest creation and installation flow. The user signs in and approves the app and repository selection; NGEN never reads the password, recovery codes or browser cookies. GitHub returns the app registration and installation callback to the callback-only `workers.dev` origin. The Worker validates signed, expiring, one-time state and verifies the installation through the GitHub App API.

The App private key and installation metadata are encrypted with AES-256-GCM in the existing `NGEN_SNAPSHOTS` R2 bucket at `connections/github-app/v1.enc`. The encryption key is derived from `NGEN_OPERATOR_TOKEN` using HKDF-SHA-256. The public `workers.dev` host rejects every path except the three GitHub manifest/callback/setup endpoints. The custom NGEN domain remains protected by Cloudflare Access.

If a repository task is started before GitHub is connected, Work Runtime persists the original request and work ID with an `AWAITING_CONNECTION` checkpoint. The browser authorization attaches to that same work ID. After GitHub verifies the installation, Work Runtime resumes source inspection and returns the original approval preview; the user does not have to submit the task again.

## Token boundary

`createGitHubAppTokenBroker` mints an installation token for one repository ID at a time. The requested permissions are:

- `contents: write`
- `pull_requests: write`
- GitHub's implicit metadata read permission

The App installation requests repository contents and pull-request write access, plus Actions and Checks read access, and the user can restrict the installation to selected repositories. The read gateway requests a short-lived, repository-scoped read token for source inspection. The publisher can request write permissions only after the Work approval checks pass. It does not request Actions write, administration or secrets permissions. Workflow-file publication requires a separate `github-workflows` approval scope; only then does the broker request `workflows: write`, and the GitHub App itself must have that permission granted.

The private key is decrypted only inside trusted Worker code. Neither the model nor the execution/verification Containers receive the private key or installation token.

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

- Connect the publisher to the Work Durable Object's atomic approval-consumption operation.
- Pass only the short-lived, repository-scoped token to the trusted publisher; never to the model or Container.
- Persist the candidate bundle and approval identity in the canonical Work Journal before publication.
- Connect ordinary natural-language chat intake to the same Work Runtime instead of leaving the composer model-only.
- Add a real-repository acceptance test: pinned import → reproduce defect → patch → isolated tests → independent verification → user approval → draft PR → read-back verification.

Cloudflare deployment already uses Workers Builds from `main` to production. A separate Cloudflare API credential is not required merely to deploy NGEN; account-level Cloudflare API control remains an optional, separate capability.

The user approval must be explicit and bound to the exact candidate digest. No background or model-only approval is sufficient.
