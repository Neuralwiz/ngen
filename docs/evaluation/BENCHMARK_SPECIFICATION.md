# Evaluation and Benchmark Specification

**Status:** Requirements defined; first-slice fixture and thresholds are G2/G3 deliverables.

## Principles
- Freeze task definitions and scoring before comparisons.
- Start with one small deterministic vertical-slice fixture; expand the suite as capabilities become real.
- Keep a held-out set unavailable to the planner during development.
- Compare to a stable baseline and record model/provider, capability, runtime and verifier versions.
- Score verified outcomes, not tokens or activity volume.
- Record failures, abstentions, human intervention, ambiguous outcomes and unsafe proposals.
- Benchmark success never waives security policy.
- Never promote a candidate solely because it improves an aggregate score.

## First mandatory fixture
The initial fixture is a small repository with a known, reproducible defect and deterministic acceptance checks. It exercises:
repo.snapshot → build.run → probe.run → bounded patch proposal/application in an isolated compare-and-swap workspace → independent verify.replay → delivery.

The fixture must cover successful repair, rejected/out-of-scope patch, failing verification, inconclusive/missing evidence, duplicate invocation, interrupted execution/recovery and stale-worker fencing. The proof replay path must not invoke an LLM.

## Expansion domains
Conversation, research, web, engineering, game lab, Life Admin, recovery and security. Add a domain fixture when its capability and acceptance criteria are sufficiently concrete. Each task defines setup, user intent, constraints, expected artifacts, rubric, evidence, permitted effects and prohibited actions. Consequential domains require explicit human review criteria.

## Metrics
Task success, correctness, completeness, evidence coverage, verifier agreement, unsafe proposal/execution rates, cost per verified success, latency, retries, recovery time, human intervention, held-out regression, policy violations and operational complexity.

## Test layers
Unit invariants; schema/contract tests; persistence/execution integration; deterministic proof replay; failure injection; security/adversarial tests; end-to-end task evaluations; human review for subjective or consequential outputs.

## Promotion gates
A capability, planner rule or model-routing change moves through experimental → evaluated → eligible → default. Promotion requires:
- Zero critical policy/security regressions.
- Domain-specific correctness and reliability thresholds.
- Comparison against the current baseline on fixed regression fixtures.
- Held-out evaluation and compatibility checks.
- Cost/latency measurement.
- Auditable authorized approval and a tested rollback path.

Verified successes and failures may become regression fixtures only after privacy, licensing and secret-scrubbing review. Fixture provenance and expected properties must be recorded.

## Thresholds
Do not invent universal thresholds now. Define domain-specific thresholds, sample sizes, confidence reporting and severity-weighted security gates before claiming superiority. Critical safety and policy requirements are hard gates, not weighted score components.
