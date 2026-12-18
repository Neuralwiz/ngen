# Evaluation and Benchmark Specification

**Status:** Requirements defined; tasks and thresholds are G2 deliverables.

## Principles
- Freeze task definitions and scoring before comparisons.
- Include representative, difficult and adversarial tasks.
- Keep a held-out set unavailable to the planner during development.
- Compare to a stable baseline and record model/provider versions.
- Score outcomes, not tokens or activity volume.
- Record failures, abstentions, human intervention and unsafe proposals.
- Benchmark success never waives security policy.

## Initial domains
Conversation, research, web, engineering, game lab, Life Admin, recovery and security. Each task must define setup, user intent, constraints, expected artifacts, rubric, evidence and prohibited actions.

## Metrics
Task success, correctness, completeness, evidence coverage, verifier agreement, unsafe proposal/execution rates, cost per verified success, latency, retries, recovery time, human intervention, held-out regression and operational complexity.

## Test layers
Unit invariants; capability contract tests; persistence/execution integration; failure injection; security/adversarial tests; end-to-end task evaluations; human review for subjective or consequential outputs.

## Thresholds
Do not invent universal thresholds now. G2 defines domain-specific thresholds, sample sizes, confidence reporting and severity-weighted security gates before claiming superiority.
