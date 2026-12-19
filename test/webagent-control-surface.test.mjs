import test from "node:test";
import assert from "node:assert/strict";
import {
  canTakeOverTask,
  createOperatorHandoffPacket,
  projectWorkStatus,
  projectWorkEvents,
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
  assert.match(WEBAGENT_CONTROL_HTML, /Live browser handoff/);
  assert.match(WEBAGENT_CONTROL_HTML, /I’m done — return to NGEN/);
  assert.match(WEBAGENT_CONTROL_HTML, /Inspect current page/);
  assert.match(WEBAGENT_CONTROL_HTML, /Choose Done or Failed in Live View/);
  assert.match(WEBAGENT_CONTROL_HTML, /browser-inspection/);
  assert.match(WEBAGENT_CONTROL_HTML, /browser-manual-controls/);
  assert.match(WEBAGENT_CONTROL_CSS, /ngen-connection-mode/);
  assert.match(WEBAGENT_CONTROL_JS, /ngen:open-browser-session/);
  assert.match(WEBAGENT_CONTROL_JS, /ngen:browser-session-returned/);
  assert.match(WEBAGENT_CONTROL_CSS, /browser-session/);
  assert.match(WEBAGENT_CONTROL_JS, /browserEndpoint\('start'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /browserEndpoint\('handoff'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /browserEndpoint\('resume'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /browserEndpoint\('inspect'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /trust: observation\.trust/);
  assert.match(WEBAGENT_CONTROL_JS, /independent verification/);
  assert.match(WEBAGENT_CONTROL_HTML, /Submit as complete/);
  assert.match(WEBAGENT_CONTROL_CSS, /handoff-module/);
  assert.match(WEBAGENT_CONTROL_JS, /endpoint\('register'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /endpoint\('lease'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /endpoint\('settle'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /operator-authored-unverified/);
  assert.match(WEBAGENT_CONTROL_JS, /sessionStorage/);
  assert.match(WEBAGENT_CONTROL_JS, /handoff-work-state/);
  assert.match(WEBAGENT_CONTROL_JS, /leaseCredentials:\x27not-exported\x27/);
  assert.doesNotMatch(WEBAGENT_CONTROL_JS, /lease:\{leaseId:activeLease\.leaseId/);
  assert.match(WEBAGENT_CONTROL_JS, /if \(!panel\) return;/);
  assert.match(WEBAGENT_CONTROL_JS, /let moduleNode = document\.getElementById\('handoff-module'\)/);
  assert.match(WEBAGENT_CONTROL_JS, /if \(!moduleNode\)/);
  assert.doesNotMatch(WEBAGENT_CONTROL_JS, /if \(!panel \|\| document\.getElementById\('handoff-module'\)\) return;/);
});

test("work completion requires a PASS verdict and valid integrity", () => {
  assert.equal(projectWorkStatus({ status: "COMPLETED", verdict: "PASS", integrity: { valid: true } }).state, "verified");
  assert.equal(projectWorkStatus({ status: "COMPLETED", verdict: "UNKNOWN", integrity: { valid: true } }).state, "reported");
  assert.equal(projectWorkStatus({ status: "COMPLETED", verdict: "PASS", integrity: { valid: false } }).state, "reported");
  assert.equal(projectWorkStatus({ status: "SOURCE_INSPECTED", integrity: { valid: true }, source: { inspection: { verificationStatus: "PASS", evidenceReadBackVerified: true } } }).state, "verified");
  assert.equal(projectWorkStatus({ status: "SOURCE_INSPECTED", integrity: { valid: false }, source: { inspection: { verificationStatus: "PASS", evidenceReadBackVerified: true } } }).state, "unknown");
  assert.equal(projectWorkStatus({ status: "WAITING_OWNER" }).state, "waiting");
  assert.equal(projectWorkStatus({ status: "OUTCOME_UNKNOWN" }).state, "unknown");
  assert.equal(projectWorkStatus({ status: "AWAITING_CONNECTION", source: { kind: "connection", provider: "github", pending: true, owner: "acme", repo: "demo" } }).label, "Waiting for GitHub approval");
  assert.equal(projectWorkStatus({ status: "COMPLETED", source: { kind: "connection", provider: "github" }, connection: { provider: "github" } }).label, "GitHub connected");
});

test("activity projection keeps only known journal events and omits payloads", () => {
  const rows = projectWorkEvents([
    { sequence: 1, type: "work.started", payload: { secret: "never show" }, at: "2026-12-19T00:00:00.000Z" },
    { sequence: 2, type: "model.private_reasoning", payload: { text: "hidden" } },
    { sequence: 1, type: "work.started" },
    { sequence: 3, type: "agent.task.leased" },
    { sequence: 4, type: "connection.required" },
    { sequence: 5, type: "connection.started" },
    { sequence: 6, type: "connection.completed" },
  ]);
  assert.deepEqual(rows.map(row => row.label), ["Execution started", "Task lease acquired", "GitHub connection required", "GitHub connection started", "GitHub connected"]);
  assert.equal(JSON.stringify(rows).includes("never show"), false);
});
