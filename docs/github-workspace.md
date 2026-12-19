# GitHub repository workspaces

NGEN imports a repository at a pinned Git commit into a temporary host workspace. The adapter is read-only against GitHub: it uses only authenticated GET requests and never pushes, creates branches, opens pull requests, or merges.

## Safe repair composition

```js
import { createGitHubWorkspaceAdapter } from "../kernel/github-workspace.mjs";
import { createExecutionGate } from "../kernel/gate.mjs";
import { createBootstrapLoop } from "../kernel/loop.mjs";
import { REMOTE_COMMANDS, createCloudflareExecutionProvider } from "../cloudflare/execution-provider-client.mjs";

const github = createGitHubWorkspaceAdapter({
  token: process.env.GITHUB_TOKEN,
});

const outcome = await github.withRepositoryWorkspace({
  owner: "OWNER",
  repo: "REPOSITORY",
  ref: "main",
  expectedCommitSha: "FULL_40_CHARACTER_COMMIT_SHA",
}, async (workspace) => {
  const executionProvider = await createCloudflareExecutionProvider({
    endpoint: process.env.NGEN_CONTROL_PLANE_URL,
    token: process.env.NGEN_SNAPSHOT_INGEST_TOKEN,
  });
  const verificationProvider = await createCloudflareExecutionProvider({
    endpoint: process.env.NGEN_CONTROL_PLANE_URL,
    token: process.env.NGEN_SNAPSHOT_INGEST_TOKEN,
    role: "verification",
  });

  const gate = createExecutionGate({
    workspaceRoot: workspace.workspaceRoot,
    allowedPaths: ["src"],
    protectedPaths: ["test"],
    snapshotReadOnlyPaths: ["test"],
    commands: REMOTE_COMMANDS,
    executionProvider,
    verificationProvider,
    workspaceSnapshotStore,
  });
  const loop = createBootstrapLoop({ store, gate });

  const workWithSource = { ...work, sourceProvenance: workspace.sourceProvenance };
  const mission = await loop.run(workWithSource, decide);
  if (mission.verdict !== "PASS") return { mission, candidate: null };

  const candidate = await github.createCandidateBundle({ workspace });
  const candidateReceipt = await github.recordCandidateBundle({
    store,
    workId: work.id,
    candidate,
    workspace,
  });
  return { mission, candidate, candidateReceipt };
});
```

The example intentionally leaves `workspaceSnapshotStore`, `store`, `work`, and `decide` to the host application. They are trusted dependencies and must be configured by the operator.

## Import and evidence rules

- Resolve the requested ref to a full commit SHA before materializing files. Optionally require an expected SHA to prevent a moved branch from changing the source.
- Read the recursive Git tree and reject truncated trees, symlinks, submodules, path traversal, sensitive paths, unsupported file modes, oversized files and oversized workspaces.
- Verify every downloaded blob against its Git SHA-1 object identity before writing it.
- Keep the GitHub token in the host adapter. It is never passed to execution or verification containers.
- The temporary workspace is removed in a `finally` block by `withRepositoryWorkspace`.
- A candidate bundle contains only bounded file changes, references the exact base commit and carries a SHA-256 digest.
- Candidate generation is local and read-only with respect to GitHub. It does not publish or submit anything.

A successful NGEN verification result is necessary but not sufficient to publish a change. The candidate bundle is a review artifact; a separate, explicitly authorized GitHub write action must be designed and approved before any branch or pull request is created.


## GitHub App least-privilege tokens

Use `getReadOnlyInstallationToken({ owner, repo })` for repository intake. It requests a token scoped to the resolved repository ID with `contents: read` only. The workspace adapter performs GET-only API requests and verifies the returned Git blob identities before materializing files.

Use `getPublisherInstallationToken({ owner, repo, approvalScopes })` only inside trusted server-side publishing code. It refuses to mint a write-capable token unless the trusted caller supplies the `github-publish` scope; it grants `contents: write` and `pull_requests: write`, and grants `workflows: write` only when `github-workflows` is separately included. The publisher must still validate and atomically consume the Work approval before creating a branch or draft PR.

Never expose either token or the token broker directly to model output, repository content, browser code or an execution/verification Container. The broker and all credential-bearing adapters accept only the canonical `https://api.github.com/` origin by default; custom API hosts are rejected to prevent credentials or signed app JWTs being forwarded to an attacker-controlled HTTPS endpoint. GitHub Enterprise support requires a separately reviewed explicit host allowlist.
