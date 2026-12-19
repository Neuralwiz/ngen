import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { CHAT_HTML, CHAT_JS } from "../cloudflare/src/chat-ui.mjs";
import { CHAT_POLISH_CSS } from "../cloudflare/src/chat-polish.mjs";

test("premium console layer preserves mobile safe areas and touch sizing", () => {
  assert.match(CHAT_POLISH_CSS, /env\(safe-area-inset-bottom\)/);
  assert.match(CHAT_POLISH_CSS, /font-size:16px/);
  assert.match(CHAT_POLISH_CSS, /@media\(max-width:720px\)/);
});

test("premium console layer includes keyboard focus and reduced-motion support", () => {
  assert.match(CHAT_POLISH_CSS, /:focus-visible/);
  assert.match(CHAT_POLISH_CSS, /prefers-reduced-motion:reduce/);
});

test("console labels request transport telemetry honestly", () => {
  assert.match(CHAT_HTML, /LIVE WORKSPACE/);
  assert.doesNotMatch(CHAT_HTML, /<i><\/i> LIVE/);
  assert.match(CHAT_HTML, /what was said, what ran, and what was proven/);
});

test("console exposes explicit synthetic and GitHub source approval paths", () => {
  assert.doesNotMatch(CHAT_HTML, /Benchmark/);
  assert.match(CHAT_HTML, /Repository/);
  assert.match(CHAT_HTML, /API &amp; connections/);
  assert.match(CHAT_HTML, /Settings/);
  assert.match(CHAT_HTML, /menu-toggle/);
  assert.match(CHAT_HTML, /GitHub uses a one-time app installation/);
  assert.match(CHAT_HTML, /Cloudflare Deploy/);
  assert.match(CHAT_HTML, /github-connect-button/);
  assert.doesNotMatch(CHAT_HTML, /target="_blank"/);
  assert.match(CHAT_HTML, /repo-modal/);
  assert.match(CHAT_JS, /\/api\/work\/prepare/);
  assert.match(CHAT_JS, /Approve this exact run/);
  assert.match(CHAT_JS, /\/api\/work\//);
  assert.match(CHAT_JS, /status\.integrity\?\.valid===true&&status\.status==='COMPLETED'&&status\.verdict==='PASS'/);
  assert.match(CHAT_JS, /No external target or repository is accessed/);
  assert.ok(CHAT_JS.includes('/api/work/prepare-github'));
  assert.match(CHAT_JS, /followGitHubInspection/);
  assert.match(CHAT_JS, /connectionRequired===true/);
  assert.match(CHAT_JS, /ngen.pendingGithubWorkId/);
  assert.match(CHAT_JS, /showResumedGitHubApproval/);
  assert.match(CHAT_JS, /startGitHubConnection\(result.workId\)/);
  assert.match(CHAT_JS, /SOURCE_INSPECTED/);
  assert.match(CHAT_JS, /R2 SHA-256/);
});

test("served browser JavaScript remains syntactically valid after template rendering", () => {
  assert.doesNotThrow(() => new Script(CHAT_JS));
});

test("mobile navigation consolidates workspace actions behind one menu", () => {
  assert.match(CHAT_HTML, /id="menu-toggle"/);
  assert.match(CHAT_HTML, /id="activity-toggle"/);
  assert.match(CHAT_HTML, /id="inspect-github"/);
  assert.match(CHAT_HTML, /id="settings-button"/);
  assert.doesNotMatch(CHAT_HTML, /id="run-fixture"/);
  assert.match(CHAT_JS, /function closeMenu\(\)/);
  assert.match(CHAT_JS, /refreshConnectionStatus/);
});
