const CANONICAL_GITHUB_API_ORIGIN = "https://api.github.com";

export function createTrustedGitHubApiBase(apiBaseUrl = CANONICAL_GITHUB_API_ORIGIN + "/") {
  let apiBase;
  try {
    apiBase = new URL(apiBaseUrl);
  } catch {
    throw new TypeError("GitHub API base URL must be the canonical api.github.com HTTPS origin");
  }
  if (apiBase.protocol !== "https:" || apiBase.origin !== CANONICAL_GITHUB_API_ORIGIN ||
      apiBase.pathname !== "/" || apiBase.username || apiBase.password || apiBase.search || apiBase.hash) {
    throw new TypeError("GitHub API base URL must be the canonical api.github.com HTTPS origin");
  }
  return apiBase;
}
