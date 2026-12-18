# Project Archaeology

**Status:** Investigation protocol; no legacy repository has yet been audited in this workspace.

## Initial scope
- NyaNinja — advanced agent/runtime implementation.
- Ninja — prior product and implementation reference.
- Planka — product, workflow and interface reference.
- Other projects only when a concrete capability or lesson justifies inclusion.

## Method
1. Confirm canonical URL, owner, visibility, default branch and archive status.
2. Record current commit and relevant release/deployment reference.
3. Map top-level structure and runtime entry points.
4. Identify state, persistence, execution, policy, tool contracts and UI boundaries.
5. Inventory tests, CI, deployment and runbooks.
6. Identify security controls and known gaps.
7. Trace duplicate responsibilities.
8. Select representative implementations for source review.
9. Inspect tests and behavior only in a safe isolated environment.
10. Record findings with source paths, commit references and confidence.

## Classification
| Class | Meaning | Admission rule |
|---|---|---|
| KEEP | Fits new contracts | Correctness, security and maintenance evidence |
| ADAPT | Valuable but needs boundary changes | Refactor scope understood |
| MERGE | Overlapping implementations | One canonical owner selected |
| REBUILD | Idea valuable, implementation unsuitable | Requirements and lessons captured |
| RETIRE | Obsolete, unsafe or redundant | Impact and reason recorded |
| INVESTIGATE | Evidence insufficient | Specific unanswered questions and next test |

## Required candidate record
Repository/path/commit/license; problem and capability; owner/dependencies; tests and observed results; security/permission implications; data assumptions; maintenance cost; failures/limits; classification/rationale; confidence and missing evidence.

Never infer correctness from code presence or a green test count alone. Preserve ideas even when implementation is rejected. Do not connect NGEN to legacy production resources during archaeology.
