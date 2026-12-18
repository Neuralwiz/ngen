# Cross-project capability archaeology: NGEN adaptation map

**Review date:** 2026-12-19  
**Scope inspected:** `Neuralwiz/sovereign`, `Neuralwiz/serpent-omega`, `Neuralwiz/nyaninja`, `Neuralwiz/Ninja`, and the current NGEN architecture/status.  
**Method:** targeted source and architecture-document inspection on each repository's default branch. This is not a full test run, security audit, backup verification, or proof that every listed subsystem is production-ready.

## Executive conclusion

NGEN should not copy whole subsystems from any sibling repository. It should absorb a small set of high-value *mechanisms* and re-express them through its canonical Work, Capability, Gate, Event Journal, Artifact Store and independent verifier.

The strongest combination is:

1. **Ninja:** deterministic adversarial campaigns, real game-state/playfield proof, runtime observation, measured failure-to-repair routing, stable failure signatures and progressive repair escalation.
2. **Serpent Omega:** mutation testing, reproducible bug claims, test-rig integrity checks, isolated candidate worktrees, targeted verification, full final verification, causal history and stagnation detection.
3. **NyaNinja:** requirement-to-proof traceability, evidence provenance, independent verifier trust roots, adaptive experiment proposals, research memory, paired baseline/holdout evaluation, repair evidence graphs, cost reservations and Mission fencing.
4. **Sovereign:** generator-vs-defender evaluation, multi-session aggregation, gap scanning, calibration/false-positive discipline, shadow-only learning and explicit human-gated promotion. Transfer the evaluation discipline, not stealth/evasion techniques or live anti-fraud bypass behavior.

This yields one coherent loop, not four imported runtimes.

## 1. Highest-value candidates

| Priority | Source | Mechanism | NGEN disposition |
|---|---|---|---|
| P0 | Ninja `src/adversarial-engine.mjs`, `docs/ADVERSARIAL-ENGINE.md` | Deterministic seeded campaign; explicit authorized/isolated target; bounded cases/calls; exact replay before confirmed finding | **ADAPT** as Red campaign planner and claim contract |
| P0 | NyaNinja `docs/architecture/proof-protocol-v1.md`, `proof-trust-bootstrap.md` | Out-of-band trust roots, signed portable proof, exact payload set, replay separate from inspection, explicit INCOMPLETE | **ADAPT** as NGEN portable proof/export contract |
| P0 | Ninja `src/game-playfield-proof.mjs`, `docs/AI-GAME-PLAYTEST.md` | Separate input delivery from actual game-state effect; matched idle negative control; exploration-only status | **ADAPT** as game/runtime invariant adapter |
| P0 | Omega `reality/self-attack.mjs`, `reality/redteam.mjs`, `reality/meta.mjs` | Mutation testing to reveal weak tests; generate a focused guard test for surviving mutant; detect test weakening and swallowed errors | **ADAPT** as verifier-strength gate |
| P0 | NyaNinja `docs/architecture/requirement-to-proof.md` | Owner requirement → committed plan/task → exact artifact/evaluator → independent proof projection | **ADAPT** as universal Work acceptance model |
| P1 | NyaNinja `docs/architecture/mission-twin.md` | Paired baseline/candidate trials on identical protocol plus separate holdout; Pareto constraints for quality/safety/regressions/cost | **ADAPT** as strategy evaluation and promotion eligibility |
| P1 | Ninja `src/repair-controller.mjs`, `docs/KINETIC-INERTIA.md` | Stable failure identity separate from source identity; progressive diagnosis; freeze repeated dead-end strategies | **ADAPT** as bounded repair governor |
| P1 | Omega `surgeon/impact.mjs`, `evolve/loop.mjs` | Dependency impact graph; targeted tests followed by full verify; forked candidate and PR delivery | **ADAPT** for selecting regression scope and candidate isolation |
| P1 | NyaNinja `docs/architecture/repair-evidence-graph.md` | Typed observation/signal/hypothesis graph; stale/unbound evidence remains stale/unbound; supports/contradicts edges | **ADAPT** as evidence reasoning projection |
| P1 | Sovereign `authenticity/loop.py`, `gaps.py`, `duel.py`, `docs/lab/PROOF_LOOP.md` | Repeated adversarial rounds, gap ranking, detector health, multi-session metrics and generator/defender feedback | **ADAPT** as synthetic robustness benchmark |
| P1 | NyaNinja `docs/architecture/autonomous-research-loop-v1.md`, `iterative-research-memory-v1.md` | Independent hypothesis scouts, adversarial reviewer, experiment designer, numeric criteria, preserve falsified/inconclusive results | **ADAPT** later as research planner, not as evidence producer |
| P2 | Omega `immune/genome.mjs`, `immune/transition.mjs` | Error fingerprints, strategy/model outcome statistics, decay/inertia and stage transition | **ADAPT** only after reliable outcome labels and minimum sample counts |
| P2 | Sovereign `docs/twin/PROTOCOL.md`, `crystal_guard.py` | Authoritative server state; separated identities; shadow learning; sacred state read-only and hash-checked | **ADAPT** as immutable baseline and shadow-learning discipline |
| P2 | NyaNinja `docs/architecture/model-cost-control-v1.md` | Reserve before paid calls; reconcile actual usage; no ambiguous automatic retries; no paid fallback | **ADAPT** to NGEN's model/tool budget ledger |

## 2. Concrete mechanisms to bring into NGEN

### A. Mutation-first verifier hardening

Omega's strongest transferable idea is not merely "run more tests". It deliberately changes the implementation while holding the tests fixed.

Proposed NGEN flow:
1. Blue creates a candidate and candidate tests.
2. A separate mutation worker creates bounded, semantically meaningful mutants in a disposable copy.
3. The trusted verifier runs the immutable candidate test suite against each mutant.
4. A surviving mutant is a **test-gap claim**, not automatically a product bug.
5. Red/verifier creates a minimal test that passes the original candidate and fails the mutant.
6. That test is checked against the owner requirement contract and a trusted reference/oracle where available.
7. Only then can it become a regression fixture.

Measure mutation score by requirement and mutation family, not only a single aggregate. Track equivalent mutants and invalid mutants separately; never count them as killed. Keep mutation worker permissions away from the trusted harness and verifier.

### B. Deterministic campaign + replay

Ninja's adversarial engine already establishes a useful boundary: planner has no side effects; target must explicitly declare authorization, isolation and exact source/artifact identities; the executor is injected; a claim is confirmed only when the same normalized violation reproduces.

NGEN should generalize this to an `ExperimentContract`:
- target/snapshot/artifact digest;
- harness, command registry and verifier digests;
- explicit scope and network mode;
- deterministic seed and scenario version;
- max cases, calls, duration, output and artifact bytes;
- adapter/provider identity and isolation receipt.

For a finding, store the smallest reproducible input and the complete before/after state delta. Reproduction must be in a fresh attempt, not merely a second assertion over the same process state.

### C. Real-world/game state proof, not screenshot theater

Ninja's playfield proof makes a crucial distinction: input events delivered are not proof that the game reacted. Pixel movement alone can also be fooled by ambient animation. Stronger evidence comes from a game-owned state probe and a matched idle control.

For NGEN Game Engineering:
- input delivery receipt;
- state transition receipt;
- render/visibility receipt;
- idle negative control with matched duration;
- physics progress and frame cadence;
- player/object presence and reachability;
- independent browser replay.

Keep evidence levels explicit: `input_observed`, `render_observed`, `state_effect_verified`, `objective_completed`. An exploration agent's actions must never claim level completion.

### D. Failure intelligence that learns without looping

Ninja's Kinetic Inertia separates stable failure identity from source identity. Omega adds stage classification and decaying strategy failure memory.

NGEN should store:
- stable normalized failure signature;
- exact source/candidate digest separately;
- failure stage (assertion, runtime, import, syntax, environment, isolation, verifier);
- strategies already tried and their actual receipts;
- root-cause hypothesis IDs with supports/contradicts evidence;
- retry count, elapsed budget and observed progress.

Policy:
- same signature + no measurable progress => switch strategy;
- repeated identical failed strategy => freeze it for this Work;
- new source never inherits old proof;
- a changed error fingerprint is not automatically progress; it must move toward the acceptance criteria;
- repeated no-progress or budget exhaustion => stop and report.

### E. Paired baseline/candidate and hidden holdout

NyaNinja Mission Twin is a particularly valuable design. Candidate and baseline must run against identical snapshots, fixtures, policy, toolchain and resource budgets. A separate holdout cohort tests whether the improvement generalizes.

Use it to evaluate:
- Blue repair strategies;
- Red probe-generation strategies;
- verifier versions;
- test-suite improvements;
- model/provider choices.

Promotion eligibility requires improvement on both development and holdout without worsening safety violations, regressions or cost. The evaluator may report eligibility; it must not self-promote a policy or deploy.

### F. Evidence graph and requirement trace

The NyaNinja evidence graph prevents an observation from silently becoming a root cause. Each hypothesis remains unconfirmed until a discriminating experiment. Requirement-to-proof ensures owner intent is not lost between chat, plan, task and artifact.

NGEN should bind every result to:
`owner requirement -> experiment contract -> capability execution -> observation -> claim -> adjudication -> repair -> regression -> completion proof`.

Evidence nodes must distinguish observed, inferred, synthetic, stale, unbound, contradicted and missing. PHANTOM should independently reconstruct this graph from canonical journal/artifact references.

### G. Shadow learning with explicit promotion

Sovereign's twin protocol has a useful governance pattern: operational learning goes to a shadow state; the canonical/sacred state is not silently rewritten; promotion is explicit, reviewed and backed up.

NGEN can apply this to:
- strategy weights;
- Red probe priors;
- verifier heuristics;
- mutation operators;
- model routing preferences.

A learned strategy stays in shadow until it passes baseline and holdout benchmarks, safety gates and a human-governed promotion. A success on one campaign must not rewrite the trusted verifier or policy.

## 3. What not to copy

- Do not copy entire agent loops, journals, task queues or memory stores. NGEN must remain the canonical owner.
- Do not treat Omega's regex cheat guard as a security boundary. Its own README explicitly says it is not a sandbox and that commands still run on the host. Use it as a static tripwire only; enforce isolation in the provider.
- Do not use a model-generated test, model-generated verifier receipt or a model-selected trust root as independent proof.
- Do not promote from development-only wins or public visible tests; keep private/rotating holdouts.
- Do not equate screenshot/pixel change, event counts, code coverage or test count with working behavior.
- Do not import Sovereign's human-mimicry/evasion generation into a live third-party anti-fraud context. If studying anti-fraud robustness, use explicitly owned synthetic fixtures, defensive metrics, false-positive controls and isolated targets only. Do not optimize agents to evade real-user detection.
- Do not automatically rewrite trusted baselines, verifier code, policy or canonical identity state.

## 4. Recommended NGEN module boundaries

These are logical capabilities within the existing runtime, not a proposal for a second platform:

1. `experiment-contract`: immutable target, scope, budget, toolchain, harness and verifier identities.
2. `campaign-planner`: deterministic seed, scenario selection and bounded adaptive probe proposals.
3. `red-probe-adapter`: input-only / read-only capabilities against an isolated candidate.
4. `exploit-receipt`: canonical minimal reproduction plus content-addressed artifacts.
5. `independent-adjudicator`: separate provider, fresh replay, authenticated outcome.
6. `mutation-auditor`: test-suite strength and harness tamper detection.
7. `repair-governor`: failure signatures, impact analysis, stagnation and strategy switching.
8. `regression-verifier`: original reproduction against repaired immutable candidate.
9. `mission-twin-evaluator`: paired baseline and holdout comparisons; eligibility only.
10. `phantom-completion`: journal/artifact reconstruction and final verdict.

All ten must use the existing Work ID, execution gate, event journal, artifact store, capability registry and budget authority.

## 5. Updated build sequence

### P0 — Make the current proof-stop path real
- Finish the current integration branch CI and review.
- Exercise the actual execution provider, not only fake gate adapters.
- Prove cancel-before-start, active process teardown, permit revocation, queued-job cancellation, stale result rejection and no retry/resume after terminal stop.
- Persist stop receipts before any next stage. Unconfirmed teardown = quarantined + INCONCLUSIVE.

### P1 — Add the Experiment Contract and deterministic Red campaign
- Lock target, scope, harness, command registry, provider and budget digests.
- Port the safe bounded campaign shape from Ninja.
- Use deterministic seeds and replayable minimal inputs.
- Keep the first target as an intentionally vulnerable NGEN-owned fixture with synthetic data and network disabled.

### P2 — Add mutation-first verification
- Mutate candidate behavior in a disposable worktree/container.
- Prove the trusted harness detects meaningful mutants.
- Reject patches that weaken assertions, skip tests, suppress errors or modify trusted verifier paths.
- Build requirement-specific mutation coverage and a private holdout.

### P3 — Build the real game/runtime adapter
- State effect vs input delivery; idle controls; physics and render health; collision and state-machine probes.
- Convert every confirmed finding into a permanent regression fixture.
- Use screenshots as supporting evidence, not the sole oracle.

### P4 — Repair governor and Mission Twin
- Add stable failure signatures and bounded strategy memory.
- Use dependency impact to choose targeted tests, then full verification.
- Compare candidate vs baseline on development and holdout under identical budgets.

### P5 — Research and governed evolution
- Add independent hypothesis scouts and adversarial reviewer as proposal-only roles.
- Select next experiments by explicit knowledge-gap coverage and declared cost; do not claim information gain without a statistical model.
- Learn only in shadow; promote only after holdout, safety, provenance and human approval gates.

## 6. First vertical-slice acceptance benchmark

Build a deliberately vulnerable, deterministic game/runtime fixture owned by NGEN. It should have a small set of declared invariants, a known baseline defect, and a private holdout.

The benchmark must demonstrate:
1. Blue produces a candidate and cannot modify the harness/verifier.
2. Red receives only bounded input/observation capabilities.
3. Red discovers a defect and stores a minimal attack sequence plus state/telemetry artifacts.
4. R2 upload/readback/reconstruction reproduces every artifact digest.
5. A distinct verifier reproduces the defect in a fresh isolated attempt.
6. The gate stops Red and the provider confirms teardown before adjudication advances.
7. Blue repairs the root cause without editing the test rig.
8. The original exploit becomes a locked regression test.
9. The independent regression verifier passes on the repaired candidate.
10. A mutation auditor proves the regression test fails against a relevant mutant.
11. PHANTOM reconstructs every transition and returns VERIFIED only when all required receipts are present.
12. A deliberate missing receipt, mismatched digest, surviving mutant, stale attempt or unconfirmed stop returns FAIL/INCONCLUSIVE.

## 7. Research notes

Recent independent research reinforces why mutation-first verification should be P0/P2 rather than a future nicety:

- TestSuiteBench (2026-10) reports that even frontier agents struggled to generate strong repository-scale suites from specifications, with mutation scores below 60% in the reported setup. [Paper](https://arxiv.org/abs/2610.13065)
- "Who Verifies the Builder?" (2026-10) argues for a structurally independent assurance plane and reports that fresh-context verification plus mutation/property-based testing found faults missed by builders' own tests. [Paper](https://arxiv.org/abs/2610.28667)
- SWE-Mutation (ACL Findings 2026) shows that realistic mutants expose substantial gaps in generated test suites. [Paper](https://aclanthology.org/2026.findings-acl.1976/)
- PROBE (ASE 2026) demonstrates that surviving semantic variants can guide focused test augmentation. [Paper](https://doi.org/10.1145/3832783.3837534)

These papers support the design direction; they do not prove NGEN's implementation works.

## 8. Confidence and remaining archaeology

High confidence: the inspected source/docs contain the mechanisms described above.

Medium confidence: the mechanisms are good NGEN adaptation candidates. They still need source/test-level dependency review, trust-boundary review and a real isolated end-to-end benchmark.

Not established by this pass:
- complete repository coverage;
- test results for the inspected source revisions;
- current production deployment health;
- portability of each mechanism without refactoring;
- licensing/provenance approval for any code copy.

Default disposition is **ADAPT the ideas, not copy the implementations**. Keep the existing NGEN canonical contracts and accept each capability only after a measured vertical-slice proof.
