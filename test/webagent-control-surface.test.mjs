import test from "node:test";
import assert from "node:assert/strict";
import {
  canTakeOverTask,
  createOperatorHandoffPacket,
  WEBAGENT_CONTROL_HTML,
  WEBAGENT_CONTROL_CSS,
  WEBAGENT_CONTROL_JS,
} from "../cloudflare/src/webagent-control-surface.mjs";

test("human takeover only claims queued tasks or expired fenced leases", () => {
  const now = 100_000;
  assert.equal(canTakeOverTask({ state: "queued" }, now), true);
  assert.equal(canTakeOverTask({ state: "leased", leaseExpiresAt: now - 1 }, now), true);
  assert.equal(canTakeOverTask({ state: "leased", leaseExpiresAt: now + 1 }, now), false);
  assert.equal(canTakeOverTask({ state: "completed" }, now), false);
  assert.equal(canTakeOverTask(null, now), false);
});

test("operator handoff packet preserves scope and explicitly requires verification", () => {
  const packet = createOperatorHandoffPacket({
    workId: "work-123",
    task: { taskId: "task-1", title: "Inspect runtime", state: "leased", requiredCapabilities: ["inspect"] },
    report: "Reviewed the source and found one issue.",
    createdAt: "2026-12-19T00:00:00.000Z",
  });
  assert.equal(packet.protocol, "ngen.operator-handoff.v1");
  assert.equal(packet.trust, "operator-authored-unverified");
  assert.equal(packet.verification, "required");
  assert.equal(packet.task.taskId, "task-1");
  assert.throws(() => createOperatorHandoffPacket({ workId: "../bad", task: { taskId: "x", title: "x" } }), /work ID/);
});

test("takeover surface is isolated and uses existing journaled agent APIs", () => {
  assert.match(WEBAGENT_CONTROL_HTML, /Takeover &amp; handoff/);
  assert.match(WEBAGENT_CONTROL_HTML, /Submit as complete/);
  assert.match(WEBAGENT_CONTROL_CSS, /handoff-module/);
  assert.match(WEBAGENT_CONTROL_JS, /\/agents\/register/);
  assert.match(WEBAGENT_CONTROL_JS, /\/agents\/lease/);
  assert.match(WEBAGENT_CONTROL_JS, /\/agents\/settle/);
  assert.match(WEBAGENT_CONTROL_JS, /operator-authored-unverified/);
  assert.match(WEBAGENT_CONTROL_JS, /sessionStorage/);
});
