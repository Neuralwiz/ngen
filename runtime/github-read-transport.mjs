const API_ORIGIN = "https://api.github.com";
const INTERNAL_ORIGIN = "https://github.internal";

function validIdentity(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(value) &&
    value !== "." && value !== "..";
}

function validWorkId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
}

function allowedPath(url, owner, repo) {
  if (url.origin !== API_ORIGIN || url.username || url.password || url.hash) return false;
  const prefix = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/`;
  if (!url.pathname.startsWith(prefix)) return false;
  const suffix = url.pathname.slice(prefix.length);
  if (/^commits\/(?:[A-Za-z0-9_.%+-]|%[0-9A-Fa-f]{2})+$/.test(suffix)) return url.search === "";
  if (/^git\/trees\/[a-f0-9]{40}$/.test(suffix)) return url.search === "?recursive=1";
  if (/^git\/blobs\/[a-f0-9]{40}$/.test(suffix)) return url.search === "";
  return false;
}

/**
 * Adapts the GitHub workspace adapter's normal api.github.com GET calls to
 * the Work-scoped Worker gateway. No App token or private key enters the
 * container; the gateway owns installation-token issuance.
 */
export function createGitHubReadTransport({
  owner,
  repo,
  workId,
  bridgeToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!validIdentity(owner) || !validIdentity(repo) || !validWorkId(workId) ||
      typeof bridgeToken !== "string" || bridgeToken.length < 32 ||
      /[\r\n]/.test(bridgeToken) || typeof fetchImpl !== "function") {
    throw new TypeError("A valid repository, Work identity and gateway credential are required");
  }

  return async (input, init = {}) => {
    const source = input instanceof Request ? input : new Request(input, init);
    const url = new URL(source.url);
    if (source.method !== "GET" || !allowedPath(url, owner, repo)) {
      throw new Error("github_read_transport_scope_violation");
    }
    const headers = new Headers(source.headers);
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
    headers.set("authorization", `Bearer ${bridgeToken}`);
    headers.set("x-ngen-work-id", workId);
    headers.set("accept", "application/vnd.github+json");
    headers.set("x-github-api-version", "2022-11-28");
    headers.set("user-agent", "NGEN-GitHubWorkspaceAdapter/0.1");
    const target = new URL(url.pathname + url.search, INTERNAL_ORIGIN);
    return fetchImpl(new Request(target, {
      method: "GET",
      headers,
      redirect: "error",
      signal: init.signal ?? source.signal,
    }));
  };
}
