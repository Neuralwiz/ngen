import test from "node:test";
import assert from "node:assert/strict";
import { CHAT_HTML } from "../cloudflare/src/chat-ui.mjs";
import { CHAT_POLISH_CSS } from "../cloudflare/src/chat-polish.mjs";

test("premium console layer preserves mobile safe areas and touch sizing", () => {
  assert.match(CHAT_POLISH_CSS, /env\(safe-area-inset-bottom\)/);
  assert.match(CHAT_POLISH_CSS, /font-size:16px/);
  assert.match(CHAT_POLISH_CSS, /@media\(max-width:720px\)/);
});

test("premium console layer includes keyboard focus and reduced-motion support", () => {
  assert.match(CHAT_POLISH_CSS, /:focus-visible/);\n  assert.match(CHAT_POLISH_CSS, /\.live-badge\\{color:#91a0b4\\}/);
  assert.match(CHAT_POLISH_CSS, /prefers-reduced-motion:reduce/);
});

test("console labels request transport telemetry honestly", () => {
  assert.match(CHAT_HTML, /REQUEST TRACE/);
  assert.doesNotMatch(CHAT_HTML, /<i><\/i> LIVE/);
  assert.match(CHAT_HTML, /evidence when connected/);
});
