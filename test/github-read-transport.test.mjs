import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubReadTransport } from "../runtime/github-read-transport.mjs";

function fixture(fetchImpl = async (request) => new Response(JSON.stringify({
  url: request.url,
  authorization: request.headers.get("authorization"),
  workId: request.headers.get("x-ngen-work-id"),
}), { headers: { "content-type": "application/json" } })) {
  return createGitHubReadTransport({
    owner: "acme", repo: "demo", workId: "work-1",
    bridgeToken: "b".repeat(64), fetchImpl,
  });
}

test("GitHub workspace GET requests are routed through the per-Work gateway", async () => {
  const calls = [];
  const fetchImpl = async (request) => {
    calls.push(request);
    return new Response("{}", { status: 200 });
  };
  const transport = fixture(fetchImpl);
  const response = await transport("https://api.github.com/repos/acme/demo/commits/main", {
    method: "GET",
    headers: { authorization: "Bearer placeholder-adapter-token" },
  });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://github.internal/repos/acme/demo/commits/main");
  assert.equal(calls[0].headers.get("authorization"), "Bearer " + "b".repeat(64));
  assert.equal(calls[0].headers.get("x-ngen-work-id"), "work-1");
});

test("recursive tree and blob reads are permitted only for the configured repository", async () => {
  const calls = [];
  const transport = fixture(async (request) => { calls.push(request.url); return new Response("{}"); });
  await transport("https://api.github.com/repos/acme/demo/git/trees/" + "a".repeat(40) + "?recursive=1");
  await transport("https://api.github.com/repos/acme/demo/git/blobs/" + "b".repeat(40));
  assert.equal(calls.length, 2);
});

test("transport rejects other repositories, endpoints, query variants and write methods before fetch", async () => {
  let calls = 0;
  const transport = fixture(async () => { calls += 1; return new Response("{}"); });
  const denied = [
    ["https://api.github.com/repos/acme/other/commits/main", { method: "GET" }],
    ["https://api.github.com/repos/acme/demo/issues", { method: "GET" }],
    ["https://api.github.com/repos/acme/demo/git/trees/" + "a".repeat(40) + "?recursive=0", { method: "GET" }],
    ["https://api.github.com/repos/acme/demo/commits/main", { method: "POST" }],
    ["https://attacker.example/repos/acme/demo/commits/main", { method: "GET" }],
  ];
  for (const [url, init] of denied) await assert.rejects(transport(url, init), /scope_violation/);
  assert.equal(calls, 0);
});

test("transport requires a sufficiently strong per-Work bridge token", () => {
  assert.throws(() => createGitHubReadTransport({
    owner: "acme", repo: "demo", workId: "work-1", bridgeToken: "short",
  }), /credential/);
});
