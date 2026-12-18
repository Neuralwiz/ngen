# Implementation Sequence

This sequence is authorized only after G2 approval.

## First end-to-end kernel slice
1. Create Work with explicit completion criteria.
2. Persist Work and one Step with versioned state.
3. Produce a validated plan proposal.
4. Ask runtime to authorize a harmless read-only capability.
5. Execute through one adapter.
6. Record observation and evidence.
7. Verify the completion criterion.
8. Deliver result linked to evidence.
9. Restart and prove durable correctness.

## Expand correctness before breadth
Add dependent Steps and graph validation; concurrent workers and fencing; idempotent requests; ambiguous-effect reconciliation; budget/deadline/cancellation; artifact integrity; approval-gated writes; failure injection and recovery.

## Add intelligence after runtime boundary exists
Provider adapter; structured proposal schema; planner and capability discovery; dynamic graph generation; bounded observe/replan; model routing and usage accounting.

## Add capabilities by evidence-backed priority
Each capability ships with contract tests, permission declarations, failure semantics, verification and an end-to-end benchmark task.

No production environment or live external effect before G6, explicit authorization and operational ownership.
