# Preliminary Archaeology Findings

**Snapshot:** 2026-12-18  
**Evidence inspected:** package.json from NyaNinja, Ninja and Planka on their default branches.  
**Confidence:** High for the manifest facts below; low for conclusions about complete runtime architecture. This is a first-pass signal, not completed archaeology.

## Repository-level signals

### NyaNinja
- ESM package; Node engine declares >=22.16.
- Uses Node's built-in test runner.
- Manifest exposes a broad script surface for integrity, experiments, repair proofs, proof bundles, browser/game proofs, Studio smoke tests and WebAgent proofs.
- Direct dependencies include Cloudflare Codemode, Agents SDK and AI SDK.
- Signal: substantial existing investment in proof-oriented workflows, repair/evaluation experiments and browser/game verification. Need source-level review to determine which pieces are coherent, duplicated or safe to adapt.

### Ninja
- ESM package; Node engine pins 22.16.0.
- Uses Node's built-in test runner with experimental SQLite.
- Manifest exposes build, syntax, hash, release, game replay, UI smoke, staging and production verification scripts.
- Uses Wrangler and Cloudflare Puppeteer integration.
- Signal: useful reference for release gates, game replay, static/game build and operational verification. Need inspect state model and execution boundaries before reuse.

### Planka
- ESM package; Node engine declares >=24.
- TypeScript/Vite application with Vitest and Playwright.
- Manifest includes Cloudflare Vite plugin, Cloudflare Sandbox, Agents SDK, MCP SDK, AI SDK, browser/E2E evaluation, project atlas and system dashboard scripts.
- Signal: useful reference for typed application boundaries, browser testing, sandbox integration, MCP integration and project/system observability. Need inspect whether these represent one coherent design or multiple overlapping subsystems.

## Cross-project observations

1. All three are ESM, but they do not share one Node engine policy or test/tooling baseline.
2. They contain meaningful test, evaluation, browser and release automation. Preserve the lessons and task fixtures before selecting any implementation for NGEN.
3. Similar capabilities appear across repositories (agent/runtime, browser, evaluation, project/task tracking, build/release). Their overlap must be mapped from source before any KEEP/ADAPT/MERGE decision.
4. Dependency names alone do not prove architectural fit, security or production suitability.
5. The first NGEN implementation should not copy a package manifest from any one reference project.

## Next source-level questions

- Where is the actual runtime entry point and canonical state owner in each project?
- Which code owns policy and permission enforcement?
- Are task/mission/work models duplicated?
- Which browser, terminal and sandbox paths share contracts?
- How are durable state, leases, retries, fencing and external side effects handled?
- Which tests prove user outcomes versus internal implementation details?
- Which proof/evaluation scripts are deterministic and safe to run offline?
- Which dependencies are actually used in production paths?

## Required next step

Continue archaeology from representative entry points and tests, attach file/commit references to findings, then classify candidates. Do not copy code or infer runtime design from package metadata alone.
