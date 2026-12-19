import { createGitHubWorkspaceAdapter } from "../kernel/github-workspace.mjs";
import { createGitHubReadTransport } from "./github-read-transport.mjs";

/**
 * Materialize a repository at one immutable commit through the Work-scoped
 * Cloudflare gateway. The container receives only its per-Work bridge token;
 * GitHub App credentials and installation tokens remain in the Worker.
 */
export async function createGitHubWorkspaceBootstrap({
  owner,
  repo,
  branch,
  commitSha,
  workId,
  bridgeToken,
  fetchImpl = globalThis.fetch,
  workspaceParent,
  limits,
} = {}) {
  if (typeof branch !== "string" || !branch.trim() || branch.length > 256 ||
      /[\r\n\0]/.test(branch)) {
    throw new TypeError("A bounded Git branch/ref is required");
  }
  if (typeof commitSha !== "string" || !/^[a-f0-9]{40}$/.test(commitSha)) {
    throw new TypeError("A full pinned Git commit SHA is required");
  }

  const gatewayFetch = createGitHubReadTransport({
    owner, repo, workId, bridgeToken, fetchImpl,
  });
  const adapter = createGitHubWorkspaceAdapter({
    // The adapter requires an authorization value, but gatewayFetch replaces
    // it before any request leaves the container.
    token: "ngen-work-gateway-credential-placeholder",
    fetchImpl: gatewayFetch,
    ...(limits ? { limits } : {}),
  });

  let workspace;
  try {
    workspace = await adapter.loadRepository({
      owner,
      repo,
      ref: branch,
      expectedCommitSha: commitSha,
      ...(workspaceParent ? { workspaceParent } : {}),
    });
    if (workspace.owner !== owner || workspace.repo !== repo ||
        workspace.ref !== branch || workspace.commitSha !== commitSha ||
        workspace.sourceProvenance?.kind !== "github" ||
        workspace.sourceProvenance.commitSha !== commitSha ||
        !/^[a-f0-9]{40}$/.test(workspace.treeSha ?? "") ||
        !/^[a-f0-9]{64}$/.test(workspace.sourceDigest ?? "")) {
      throw new Error("github_workspace_source_identity_mismatch");
    }
    let disposed = false;
    return Object.freeze({
      workspace,
      sourceProvenance: workspace.sourceProvenance,
      async dispose() {
        if (disposed) return false;
        disposed = true;
        await adapter.disposeWorkspace(workspace);
        return true;
      },
    });
  } catch (error) {
    if (workspace) await adapter.disposeWorkspace(workspace).catch(() => {});
    throw error;
  }
}
