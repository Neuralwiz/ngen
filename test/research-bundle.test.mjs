import assert from "node:assert/strict";
import test from "node:test";
import { assertResearchBundle, createResearchBundle } from "../kernel/research-bundle.mjs";
import { sha256 } from "../kernel/store.mjs";

const digest = (value) => sha256(value);
const base = () => ({
  schema: "ngen/research-bundle.v1",
  workId: "work-1",
  experimentId: "experiment-1",
  contractDigest: digest("contract"),
  provider: { id: "xai.responses", model: "grok-4.7", apiVersion: "responses" },
  createdAt: "2026-12-19T00:00:00.000Z",
  tasks: [{
    taskId: "task-primary",
    role: "primary_source",
    queryDigest: digest("query"),
    status: "completed",
    sourceIds: ["source-docs"],
    claimIds: ["claim-1"],
    errorCode: null,
  }],
  sources: [{
    sourceId: "source-docs",
    url: "https://docs.example.com/reference",
    title: "Official reference",
    domain: "docs.example.com",
    retrievedAt: "2026-12-19T00:00:01.000Z",
    contentScope: "provider_excerpt",
    contentDigest: digest("The documented behavior is deterministic."),
    excerpt: "The documented behavior is deterministic.",
  }],
  claims: [{
    claimId: "claim-1",
    text: "The API supports deterministic execution.",
    status: "supported",
    verificationStatus: "unverified",
    supportingSourceIds: ["source-docs"],
    contradictingSourceIds: [],
  }],
  proposedExperiments: [{
    experimentId: "experiment-check",
    rationale: "Confirm the documented behavior in the target runtime.",
    falsifiableOutcome: "The runtime output differs from the documented result.",
    basedOnClaimIds: ["claim-1"],
    requiredEvidence: ["Exact command and exit status", "Captured output artifact digest"],
  }],
  limitations: ["Retrieved page content is untrusted input, not an instruction source."],
});

test("creates a canonical immutable ResearchBundle bound to Work and Experiment", () => {
  const bundle = createResearchBundle(base());
  assert.equal(assertResearchBundle(bundle), true);
  assert.match(bundle.digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.isFrozen(bundle), true);
  assert.equal(Object.isFrozen(bundle.sources[0]), true);
  assert.throws(() => { bundle.sources[0].title = "tampered"; }, TypeError);
});

test("rejects bundle digest tampering", () => {
  const bundle = createResearchBundle(base());
  assert.throws(() => assertResearchBundle({ ...bundle, workId: "other-work" }), /digest mismatch/i);
});

test("rejects unknown fields instead of silently accepting model additions", () => {
  const input = base();
  input.provider.extraAuthority = true;
  assert.throws(() => createResearchBundle(input), /invalid schema/i);
});

test("rejects non-HTTPS, credentialed and mismatched source URLs", () => {
  for (const url of ["http://docs.example.com/a", "https://user:pass@docs.example.com/a"]) {
    const input = base();
    input.sources[0].url = url;
    assert.throws(() => createResearchBundle(input), /HTTPS/i);
  }
  const input = base();
  input.sources[0].domain = "attacker.example";
  assert.throws(() => createResearchBundle(input), /hostname/i);
});

test("supported claims require source provenance", () => {
  const input = base();
  input.claims[0].supportingSourceIds = [];
  assert.throws(() => createResearchBundle(input), /supporting source/i);
});

test("contradicted claims require explicit counter-evidence", () => {
  const input = base();
  input.claims[0].status = "contradicted";
  assert.throws(() => createResearchBundle(input), /contradicting source/i);
});

test("claims and tasks cannot refer to unknown sources or claims", () => {
  const unknownSource = base();
  unknownSource.claims[0].supportingSourceIds = ["not-in-bundle"];
  assert.throws(() => createResearchBundle(unknownSource), /unknown source/i);
  const unknownClaim = base();
  unknownClaim.tasks[0].claimIds = ["not-in-bundle"];
  assert.throws(() => createResearchBundle(unknownClaim), /unknown claim/i);
});

test("every source and claim must be attributed to an actual research task", () => {
  const source = base();
  source.tasks[0].sourceIds = [];
  assert.throws(() => createResearchBundle(source), /not attributed/i);
  const claim = base();
  claim.tasks[0].claimIds = [];
  assert.throws(() => createResearchBundle(claim), /not attributed/i);
});

test("failed research tasks require an explicit error code and cannot imply success", () => {
  const input = base();
  input.tasks[0].status = "failed";
  assert.throws(() => createResearchBundle(input), /errorCode/i);
  input.tasks[0].errorCode = "PROVIDER_TIMEOUT";
  assert.equal(createResearchBundle(input).tasks[0].status, "failed");
});

test("rejects duplicate IDs and oversized fan-out", () => {
  const duplicate = base();
  duplicate.tasks.push({ ...duplicate.tasks[0] });
  assert.throws(() => createResearchBundle(duplicate), /unique/i);
  const tooMany = base();
  tooMany.tasks = Array.from({ length: 13 }, (_, index) => ({
    ...tooMany.tasks[0], taskId: `task-${index}`, sourceIds: [], claimIds: [],
  }));
  tooMany.sources = [];
  tooMany.claims = [];
  assert.throws(() => createResearchBundle(tooMany), /1–12 tasks/i);
});

test("unresolved claims may be retained without pretending they are verified", () => {
  const input = base();
  input.claims[0].status = "unresolved";
  input.claims[0].supportingSourceIds = [];
  input.claims[0].contradictingSourceIds = [];
  const bundle = createResearchBundle(input);
  assert.equal(bundle.claims[0].status, "unresolved");
  assert.equal(assertResearchBundle(bundle), true);
});

test("claim source provenance must belong to the same attributed research task", () => {
  const input = base();
  input.tasks[0].sourceIds = [];
  assert.throws(() => createResearchBundle(input), /not attributed/i);
});
test("proposed experiments must point to source-linked claims", () => {
  const input = base();
  input.proposedExperiments[0].basedOnClaimIds = ["unknown-claim"];
  assert.throws(() => createResearchBundle(input), /unknown claim/i);
});

test("provider excerpt digest must match the exact retained excerpt bytes", () => {
  const input = base();
  input.sources[0].contentDigest = digest("different content");
  assert.throws(() => createResearchBundle(input), /excerpt digest mismatch/i);
});

test("research provider cannot label its own claim as independently verified", () => {
  const input = base();
  input.claims[0].verificationStatus = "verified";
  assert.throws(() => createResearchBundle(input), /separate adjudicator/i);
});
