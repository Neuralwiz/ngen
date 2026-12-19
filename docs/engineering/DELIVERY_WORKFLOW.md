# NGEN delivery workflow

**Purpose:** keep one authoritative source of truth for code, tests, releases and live verification. This policy deliberately favors a small number of short-lived branches over stacked PR chains.

## 1. Branch model

- `main` is the only long-lived branch. It must represent the latest reviewed, CI-green, deployable source.
- Create each work branch from the latest `main`: `feat/<issue>-short-name`, `fix/<issue>-short-name`, `security/<issue>-short-name`, `docs/<issue>-short-name` or `chore/<issue>-short-name`.
- One branch and one PR should represent one independently reviewable vertical slice. Keep PRs small enough to understand; split broad work by user-visible or contract-complete outcomes, not arbitrary file counts.
- PRs target `main`. Do not create multi-level stacks by default. If a dependency truly requires a stack, document the dependency in both PRs, keep it to one parent/child level, and merge the parent first.
- Never force-push or delete an unmerged branch as a cleanup shortcut. Merged branches may be deleted automatically; stale unmerged branches must be inventoried and either continued, explicitly superseded, or closed with their commits preserved.

## 2. Pull-request lifecycle

Every PR must:
1. Link exactly one primary tracking issue (additional references are fine).
2. State the problem, acceptance criteria, scope boundaries and rollback/removal path.
3. Identify the existing owner for Work, journal, artifacts, policy, execution and verification before adding a new subsystem.
4. Pass the required `NGEN / verify` check on the exact PR head.
5. Resolve review conversations and document any accepted residual risk.
6. Be marked ready only when the slice is reviewable and its evidence is current.

Use **Squash and merge** for a concise, one-commit-per-slice history. Delete the merged head branch. Do not merge based on a previous SHA's green run.

## 3. CI and release authority

There are two deliberately separate checks:

### GitHub Actions — PR CI

On every PR and every push to `main`, the unique required job `NGEN / verify` runs:
- `npm run test:ci` (Node tests, security fixture suite and bootstrap demo)
- `npm run cloudflare:dry-run` (pinned Wrangler version, Worker and Container bundle validation)

The check belongs to the exact commit SHA. A result from an earlier SHA is not transferable.

### Cloudflare Workers Builds — production deploy

Cloudflare Workers Builds is the **only automatic production deploy authority**:
- repository: `Neuralwiz/ngen`
- production branch: `main`
- root directory: `/`
- Node: `22.16.0`
- build command: `npm run test:ci`
- deploy command: `npm run cloudflare:deploy`
- preview builds: disabled until a separate preview environment proves safe isolation for Durable Objects, Containers and R2.
- build watch paths: include `*`; exclude `*.md`, `docs/*` and `.github/*` so documentation/workflow-only commits do not start a production build.

Cloudflare runs the test command before its deploy command. A failed test prevents the deploy step. Wrangler's production deploy builds/publishes the configured Container images as part of the deployment. Do not add a second automatic GitHub deploy workflow.

The GitHub Actions workflow `NGEN production smoke check` is read-only and manually dispatched after a Cloudflare deployment. It checks the public health contract; it does not prove full Work execution.

## 4. Release evidence record

For each production release, record in the tracking issue or release note:
- merged PR and merge commit SHA;
- successful GitHub CI run URL for the merged SHA;
- Cloudflare Workers Build ID, source branch and build outcome;
- deployed Worker version/deployment ID;
- production smoke-check run and observed version;
- any runtime acceptance checks not yet performed.

Never translate a unit-test PASS into a claim that R2 durability, Container isolation, GitHub cloning, repository repair or independent verification works live. Unknown or missing evidence stays UNKNOWN/INCONCLUSIVE.

## 5. Work tracking and anti-forgetting rules

- The GitHub issue is the durable backlog item; the PR is the proposed implementation; the CI run is code evidence; the Cloudflare build/deployment is release evidence.
- Keep one clearly identified current milestone and a short ordered next-up queue in `PROJECT_STATUS.md`. Do not create duplicate issue trackers or parallel status documents.
- Update the issue and `PROJECT_STATUS.md` when a slice is merged, deferred, blocked or superseded.
- Close a PR as superseded only after comparing its head to the canonical integration branch and confirming its commits are already included. Preserve its branch until the integration is merged and accepted.
- Review open PRs and stale branches weekly. Never delete a branch merely because its PR is closed.
- Do not use PR comments, issue text or model-generated summaries as proof of tests or deployment; link the actual run and SHA.

## 6. GitHub repository guardrails

Configure a ruleset or branch-protection rule for `main`:
- require pull requests; prohibit direct pushes, force pushes and deletion;
- require the `NGEN / verify` status check and require the branch to be up to date;
- require conversation resolution;
- require linear history and allow squash merge;
- do not require a human review count if the repository is operated by a single maintainer and that would deadlock merges; use independent automated review as additional evidence, not as a substitute for CI;
- do not allow bypass except a documented break-glass recovery.

These are GitHub repository settings, not files in the repository. Verify that the rule is active before relying on it.

## 7. Repository Work Provider implementation sequence

Build on the existing canonical Work, policy, execution, journal, Artifact Store and verifier. Do not add another agent loop or journal.

1. **Read-only repository intake:** authenticated GitHub identity, repository/ref selection, explicit allowlist, immutable commit SHA, bounded snapshot and provenance.
2. **Repository understanding:** deterministic inventory of language, manifests, dependencies, tests, entry points and architecture; produce an evidence-linked problem map with confidence and unknowns.
3. **Repair proposal:** candidate patch and exact file/command scope; no writes or shell execution before a separate approval bound to the immutable plan.
4. **Isolated repair execution:** execute only through the selected isolated provider against the approved snapshot; record command receipts, diff and artifacts.
5. **Independent verification:** verifier receives exact candidate and criteria digests, reproduces tests without trusting builder claims, and returns PASS/FAIL/INCONCLUSIVE.
6. **GitHub handoff:** create a new branch and PR only after verification; never push directly to the target branch. Human approval remains required for merge and external side effects.

Each stage must have its own acceptance tests and failure/recovery cases. General repository repair is not considered implemented until the complete path is proven against a real test repository and the live Cloudflare providers.
