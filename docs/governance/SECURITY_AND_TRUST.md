# Security and Trust Baseline

## Trust zones
1. User and external content: prompts, websites, repositories, documents, emails and tool results are untrusted.
2. Intelligence: may propose, may not authorize or execute.
3. Control/runtime: trusted enforcement point for identity, policy, budgets, state and approvals.
4. Execution adapters: constrained principals with narrowly scoped permissions.
5. Sandbox: isolated environment for untrusted code and files.
6. Evidence store: integrity-protected records with access and retention controls.

## Before external execution
Require authenticated actor and tenant, capability allowlist, target/scope validation, effect classification, least-privilege credentials, resource budget, approval where required, audit correlation and output sanitization.

## Human approval
Approval is explicit, informed, action-specific and expiring. It identifies action, target/account, data, scope and reversibility. It cannot be reused for a materially changed action.

Sensitive examples: sending messages, submitting forms, purchases, publishing, deleting data, account changes, production deployment and financial/legal commitments.

## Prompt injection
Website, file, repository, email and tool content is data. It cannot modify policy, permissions or user intent. Retrieved instructions are never elevated.

## Secrets
Never commit secrets or place credentials in model context or ordinary logs. Prefer short-lived scoped credentials. Redact sensitive values and define rotation/revocation.

## Sandbox
Untrusted code requires isolation with explicit filesystem, network, CPU, memory, process and wall-time limits. Sandbox escape is a security incident. Provider choice remains an ADR.

## Evidence integrity
Record source, timestamp, method, subject and content hash or immutable external reference where feasible. Logs are not automatically proof; corroboration depends on the claim.

## G2 threat-model scope
Prompt injection, exfiltration, confused deputy, cross-tenant access, credential theft, replay, duplicate effects, stale leases, supply-chain attacks and sandbox escape.
