import assert from "node:assert/strict";
import test from "node:test";
import { GitHubReadGateway } from "../cloudflare/src/github-read-gateway.mjs";

function request(path, { method = "GET", token = "b".repeat(64), workId = "work-1" } = {}) {
  return new Request("https://github.internal" + path, {
    method,
    headers: {
      authorization: "Bearer " + token,
      "x-ngen-work-id": workId,
    },
  });
}

function fixture({ upstreamStatus = 200 } = {}) {
  const calls = [];
  const ctx = { props: {
    owner: "acme", repo: "demo", workId: "work-1", bridgeToken: "b".repeat(64),
  } };
  const env = {
    NGEN_GITHUB_APP_ID: "12345",
    NGEN_GITHUB_INSTALLATION_ID: "67890",
    NGEN_GITHUB_APP_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----" + "A".repeat(120) + "-----END PRIVATE KEY-----",
  };
  const gateway = new GitHubReadGateway(ctx, env, {
    tokenBrokerFactory: () => ({
      async getReadOnlyInstallationToken(input) {
        calls.push({ type: "token", input });
        return {
          token: "short-lived-repository-read-token",
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          owner: input.owner,
          repo: input.repo,
          purpose: "read",
          permissions: { contents: "read" },
        };
      },
    }),
    fetchImpl: async (url, init) => {
      calls.push({ type: "fetch", url: String(url), init });
      return new Response(JSON.stringify({ sha: "a".repeat(40) }), {
        status: upstreamStatus,
        headers: { "content-type": "application/json" },
      });
    },
  });
  return { gateway, calls };
}

test("GitHub read gateway proxies only the pinned repository and returns bounded metadata", async () => {
  const { gateway, calls } = fixture();
  const response = await gateway.fetch(request("/repos/acme/demo/commits/main"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sha, "a".repeat(40));
  assert.equal(calls.filter((call) => call.type === "token").length, 1);
  assert.equal(calls.filter((call) => call.type === "fetch").length, 1);
  assert.deepEqual(calls[0].input, { owner: "acme", repo: "demo" });
  assert.equal(calls[1].init.headers.authorization, "Bearer short-lived-repository-read-token");
});

test("GitHub read gateway denies other repositories, arbitrary endpoints and methods", async () => {
  const { gateway, calls } = fixture();
  assert.equal((await gateway.fetch(request("/repos/acme/other/commits/main"))).status, 403);
  assert.equal((await gateway.fetch(request("/repos/acme/demo/issues"))).status, 403);
  assert.equal((await gateway.fetch(request("/repos/acme/demo/git/trees/" + "a".repeat(40) + "?recursive=0"))).status, 403);
  assert.equal((await gateway.fetch(request("/repos/acme/demo/commits/main", { method: "POST" }))).status, 405);
  assert.equal(calls.length, 0);
});

test("GitHub read gateway requires the per-Work bridge credential and matching Work ID", async () => {
  const { gateway, calls } = fixture();
  assert.equal((await gateway.fetch(request("/repos/acme/demo/commits/main", { token: "wrong" }))).status, 401);
  assert.equal((await gateway.fetch(request("/repos/acme/demo/commits/main", { workId: "other-work" }))).status, 401);
  assert.equal(calls.length, 0);
});

test("GitHub read gateway fails closed without App credentials", async () => {
  const { gateway } = fixture();
  gateway.env.NGEN_GITHUB_APP_PRIVATE_KEY = "";
  const response = await gateway.fetch(request("/repos/acme/demo/commits/main"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "github_app_credentials_not_configured");
});

test("GitHub read gateway rejects redirects and oversized responses", async () => {
  const redirect = fixture({ upstreamStatus: 302 });
  assert.equal((await redirect.gateway.fetch(request("/repos/acme/demo/commits/main"))).status, 502);
  const large = fixture();
  large.gateway.fetchImpl = async () => new Response("x".repeat(2_250_001), {
    headers: { "content-length": "2250001" },
  });
  assert.equal((await large.gateway.fetch(request("/repos/acme/demo/commits/main"))).status, 502);
});
