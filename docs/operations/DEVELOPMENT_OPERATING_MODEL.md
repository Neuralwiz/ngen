# NGEN Development Operating Model

**Status:** Proposed operating standard  
**Scope:** All NGEN repository work, from research through release  
**Authority:** This document operationalizes the Build Constitution; it does not override it.

## 1. One shared source of truth

Every work item MUST identify:
- repository and target branch;
- immutable base commit SHA;
- one accountable owner/coordinator;
- the canonical Work/issue/PR reference;
- intended outcome and explicit non-goals;
- affected contracts, modules and files;
- acceptance checks, risk class and required approval;
- expected artifacts and rollback/recovery path.

The current Git tree and durable GitHub records are authoritative. Chat summaries, agent memory, branch names and status prose are navigation aids, not proof.

Before changing code, refresh the target branch SHA, open PRs, relevant CI runs and changed files. If the base moved, reconcile before writing.

## 2. Work item lifecycle

Use this lifecycle consistently:

1. **Discover** — inspect the repository, tests, ownership and existing implementation before proposing a change.
2. **Specify** — write the problem, evidence, constraints, acceptance criteria and failure cases.
3. **Plan** — choose the smallest coherent change and identify dependencies and parallel-safe boundaries.
4. **Authorize** — classify effects; obtain explicit approval for external, irreversible, production or otherwise consequential actions.
5. **Implement** — work on a named branch from a recorded base SHA. Keep changes scoped and reviewable.
6. **Verify** — run focused checks, full required CI and independent checks appropriate to the risk.
7. **Review** — inspect the complete diff, contract compatibility, security, docs, observability and rollback.
8. **Integrate** — merge only after required checks and human approval; never deploy implicitly.
9. **Learn** — record actual outcome, regressions, reusable lessons and privacy/secret-scrubbed fixtures.

A task is not complete because an agent says it is complete. It is complete only when its acceptance criteria are supported by inspectable evidence.

## 3. Branch and PR discipline

- `main` is the protected integration baseline, not a scratchpad.
- Use one canonical integration branch for a coherent runtime effort. Do not maintain competing implementations of Work, journal, policy or artifact ownership.
- Feature branches MUST be short-lived, named for one purpose and based on a recorded SHA.
- A PR MUST describe: problem, approach, changed contracts, tests/evidence, risks, migration/compatibility and rollback.
- Draft PRs remain draft until their stated acceptance criteria are met.
- Stacked PRs MUST declare their parent/base dependency. Do not retarget or merge divergent branches merely to make the graph look simpler.
- Close or mark superseded work explicitly; do not silently abandon stale branches or leave duplicate active proposals.
- Avoid unrelated formatting, dependency churn and opportunistic refactors in functional PRs.

## 4. CI and evidence rules

- Required CI must run against the exact PR head SHA being reviewed.
- A previous green run does not validate a newer commit.
- Pending, skipped, cancelled, stale or missing checks are not green.
- CI success proves only the checks actually executed. Unit tests do not prove live Cloudflare isolation, R2 durability, external provider connectivity, arbitrary-repository safety or production behavior.
- Record the check name, commit SHA, result and relevant artifact/log reference.
- Verification verdicts are PASS, FAIL or INCONCLUSIVE. Missing, ambiguous, stale or contradictory evidence is INCONCLUSIVE.
- Production readiness additionally requires environment-specific acceptance, security review, health signals and a rollback plan.

## 5. Parallel agent coordination

Parallel work is allowed only when ownership boundaries are explicit.

- Assign one writer per file/contract area at a time.
- Parallelize independent research, test design, review and disjoint modules; serialize shared runtime, schema and integration changes.
- Agents receive a bounded task packet: base SHA, scope, constraints, acceptance tests and output format.
- Agents MUST NOT merge, deploy, change secrets/permissions, or perform external/irreversible effects unless explicitly authorized.
- Every agent reports changed files, commit SHA, commands run, results, known gaps and evidence links.
- A coordinator reconciles all work against the canonical branch and rejects duplicate or conflicting ownership.

## 6. Change sizing and efficiency

Prefer one vertical slice that proves a complete user-visible outcome over broad layers of unfinished abstractions.

Before adding a component, answer:
1. What concrete failure or outcome does it address?
2. Which existing component owns this responsibility?
3. What is the smallest change that proves the value?
4. Which invariant or contract changes?
5. How will failure, cancellation, retry and recovery behave?
6. What deterministic evidence will prove it?

Do not create a new manager, registry, scheduler, journal, state store or abstraction unless a demonstrated need and owner exist. Remove superseded paths after safe migration rather than preserving parallel systems indefinitely.

## 7. Required task packet

Use this template in issues and agent assignments:

```text
Goal:
Current state / evidence:
Base repository + branch + SHA:
In scope:
Out of scope:
Owner:
Dependencies:
Contracts and files:
Risk / authority required:
Acceptance criteria:
Tests and independent verification:
Expected artifacts:
Rollback / recovery:
Result: PASS | FAIL | INCONCLUSIVE
Evidence links:
Remaining gaps:
```

## 8. Release gates

No merge or deployment is implied by implementation completion.

- **PR ready:** scoped diff, reviewable description, required CI green for exact SHA.
- **Merge eligible:** contract/security review complete, dependencies reconciled, human approval obtained, branch protections satisfied.
- **Deploy eligible:** explicit deployment approval, environment configuration verified, smoke/health checks defined, rollback ready.
- **Production claim:** only after observed production evidence supports the exact claim.

If branch protection cannot be inspected or changed through the available integration, report that limitation and require a manual repository-settings check. Never claim protection is enabled based only on a workflow file.

## 9. Current NGEN priority

The immediate priority is not adding more capabilities. It is proving one canonical end-to-end Engineering Work:

accepted intent → authenticated canonical Work → policy decision and exact approval → isolated repository snapshot/execution → durable artifact upload and readback → independent verifier → replayable evidence receipt → operator delivery.

Until this is proven, arbitrary untrusted repository execution and production deployment remain out of scope.
