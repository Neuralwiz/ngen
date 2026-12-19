# NGEN production release gates

## Current release posture

The consolidated integration branch is still a draft pull request against `main`. Do not promote it to production merely because CI is green.

The CI workflow now verifies:
- Node unit and integration tests.
- The isolated BOLA challenge fixture.
- The bootstrap evidence loop.
- Wrangler configuration and all declared Container images through `wrangler deploy --dry-run`.

The production workflow is deliberately **manual-only**. It runs only when dispatched against `main` with `confirm_production=yes`, repeats the verification steps, deploys the Worker, and checks `https://ngen.cryptchat.chat/api/status`.

## GitHub Actions configuration

Before a production dispatch, configure:

- Repository secret `CLOUDFLARE_API_TOKEN` with the minimum permissions required to deploy the NGEN Worker.
- Repository variable `CLOUDFLARE_ACCOUNT_ID` for the Cloudflare account.

The workflow uses the GitHub `production` environment. Configure required reviewers there before enabling production dispatch for routine use.

## Worker runtime secrets

The deployed Worker needs its runtime secrets configured independently of the GitHub Actions deployment token. The current Worker code reads:

- `XAI_API_KEY` — xAI chat provider.
- `NGEN_OPERATOR_TOKEN` — operator authentication.
- `NGEN_WORK_JOURNAL_TOKEN` — journal gateway authentication.
- `NGEN_SNAPSHOT_INGEST_TOKEN` — snapshot ingestion authentication.

The GitHub App token broker and publisher primitives are implemented and tested, but not yet wired to Work Runtime. Their future secret inputs are the GitHub App ID, installation ID and private key; do not add these until the approval-consumption route is integrated.

Never commit secret values to Git, workflow YAML, fixtures or logs.

## Infrastructure already provisioned

The `ngen-snapshots` R2 bucket has been created. The Wrangler configuration declares its `NGEN_SNAPSHOTS` binding and the required Durable Object/Container classes. A successful dry-run proves that the configuration and Container images can be built; it does not prove that the production Worker has those bindings or secrets live.

## Required live acceptance before promotion

1. Deploy to a separate staging Worker with isolated Durable Objects and snapshot storage.
2. Verify chat authentication and xAI streaming.
3. Verify R2 upload → read-back → reconstruction and corruption detection.
4. Verify a real Container starts with the intended network restrictions.
5. Import a real GitHub repository at a pinned commit, reproduce a known defect, and run tests in the Container.
6. Verify independent adjudication and a durable journal receipt.
7. Exercise one-time approval and draft-PR publication against a test repository.
8. Verify live health and deployment version metadata.
9. Only then enable protected-main promotion and production deployment.

Unknown, skipped, timed-out or unverified steps must remain non-passing.
