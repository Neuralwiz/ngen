import { canonicalJson, sha256 } from "./store.mjs";

const ID = /^[a-zA-Z0-9._:-]{1,128}$/;
const KINDS = new Set(["browser.dom", "browser.screenshot", "browser.network", "terminal.process", "terminal.command", "filesystem.file", "filesystem.snapshot", "git.repository", "verification.result", "security.finding", "agent.activity", "service.health", "user.intent"]);
const TRUST = new Set(["trusted", "observed", "untrusted"]);
const MAX_EVIDENCE_BYTES = 256 * 1024;
const MAX_OBSERVATIONS = 512;
const MAX_SUBJECTS = 256;

function assertRecord(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(name + " must be an object");
}
function digest(value) { return sha256(Buffer.from(canonicalJson(value), "utf8")); }

/**
 * Evidence-bound projection of a digital environment. Observations are data,
 * never instructions; only the Work Gate can grant capabilities or authorize effects.
 */
export function createWorldObserver({ workId, appendEvent, putArtifact, now = () => new Date().toISOString() } = {}) {
  if (typeof workId !== "string" || !ID.test(workId) ||
      typeof appendEvent !== "function" || typeof putArtifact !== "function") {
    throw new TypeError("WorldObserver requires workId, appendEvent and putArtifact");
  }
  const observations = new Map();
  const subjects = new Map();
  const latestBySubject = new Map();
  const seen = new Set();

  async function record(input) {
    assertRecord(input, "Observation");
    const allowedKeys = new Set(["observationId", "kind", "source", "subject", "observedAt", "confidence", "trust", "payload"]);
    if (Object.keys(input).some((key) => !allowedKeys.has(key))) throw new TypeError("Observation contains unsupported fields");
    const { observationId, kind, source, subject, confidence, trust = "observed", payload } = input;
    if (observationId !== undefined && (typeof observationId !== "string" || !ID.test(observationId))) throw new TypeError("Invalid observationId");
    if (!KINDS.has(kind)) throw new TypeError("Unsupported observation kind");
    if (typeof source !== "string" || !ID.test(source) || typeof subject !== "string" || !ID.test(subject)) {
      throw new TypeError("Observation source and subject must be stable identifiers");
    }
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new TypeError("Confidence must be between 0 and 1");
    if (!TRUST.has(trust)) throw new TypeError("Invalid observation trust");
    assertRecord(payload, "Observation payload");
    const observedAt = input.observedAt ?? now();
    if (typeof observedAt !== "string" || !Number.isFinite(Date.parse(observedAt))) throw new TypeError("observedAt must be an ISO-compatible timestamp");
    const normalized = { schemaVersion: "ngen.world-observation.v1", workId, observationId: observationId ?? crypto.randomUUID(), kind, source, subject, observedAt, confidence, trust, payload };
    const bytes = Buffer.from(canonicalJson(normalized), "utf8");
    if (bytes.byteLength > MAX_EVIDENCE_BYTES) throw new Error("Observation exceeds evidence size limit");
    const fingerprint = digest({ workId, kind, source, subject, confidence, trust, payload });
    if (seen.has(fingerprint)) return observations.get(fingerprint);
    if (observations.size >= MAX_OBSERVATIONS) throw new Error("World observation capacity exceeded");
    if (!subjects.has(subject) && subjects.size >= MAX_SUBJECTS) throw new Error("World subject capacity exceeded");
    const artifactRef = await putArtifact(bytes, { mediaType: "application/vnd.ngen.world-observation+json" });
    if (artifactRef?.algorithm !== "sha256" || artifactRef.digest !== sha256(bytes)) throw new Error("Observation artifact store returned an invalid digest");
    const previous = subjects.get(subject);
    const stateDigest = digest({ kind, subject, payload });
    const stateChanged = previous?.stateDigest !== stateDigest;
    // One canonical journal append carries both the observation and its state
    // transition. This avoids a half-committed observation/state-diff pair.
    const event = await appendEvent({ workId, type: "world.observation.recorded", at: observedAt, payload: {
      schemaVersion: normalized.schemaVersion, observationId: normalized.observationId, kind, source, subject,
      confidence, trust, observedAt, evidenceRef: artifactRef, evidenceDigest: fingerprint,
      previousStateDigest: previous?.stateDigest ?? null, stateDigest, stateChanged,
    } });
    const result = Object.freeze({ ...normalized, evidenceRef: artifactRef, evidenceDigest: fingerprint, eventSequence: event.sequence, eventHash: event.hash });
    observations.set(fingerprint, result);
    seen.add(fingerprint);
    if (stateChanged) subjects.set(subject, { kind, stateDigest, observationId: normalized.observationId, observedAt });
    latestBySubject.set(subject, { ...normalized, evidenceRef: artifactRef, evidenceDigest: fingerprint, stateDigest });
    return result;
  }

  function getSubject(subject) {
    const value = subjects.get(subject);
    return value ? Object.freeze({ ...value }) : null;
  }

  function restore(events = []) {
    if (!Array.isArray(events)) throw new TypeError("WorldObserver restore requires journal events");
    for (const event of events) {
      if (event?.workId !== workId) continue;
      const p = event.payload ?? {};
      if (event.type === "world.observation.recorded") {
        if (typeof p.evidenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(p.evidenceDigest) ||
            typeof p.observationId !== "string" || !ID.test(p.observationId) ||
            typeof p.subject !== "string" || !ID.test(p.subject) ||
            !KINDS.has(p.kind) || typeof p.source !== "string" || !ID.test(p.source) ||
            !Number.isFinite(p.confidence) || !TRUST.has(p.trust) ||
            p.evidenceRef?.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(p.evidenceRef?.digest ?? "")) {
          throw new Error("Invalid world observation event in journal");
        }
        seen.add(p.evidenceDigest);
        observations.set(p.evidenceDigest, Object.freeze({
          schemaVersion: p.schemaVersion, workId, observationId: p.observationId, kind: p.kind,
          source: p.source, subject: p.subject, observedAt: p.observedAt, confidence: p.confidence,
          trust: p.trust, evidenceRef: p.evidenceRef, evidenceDigest: p.evidenceDigest,
          eventSequence: event.sequence, eventHash: event.hash, restored: true,
        }));
        if (typeof p.stateDigest === "string" && /^[a-f0-9]{64}$/.test(p.stateDigest)) {
          subjects.set(p.subject, { kind: p.kind, stateDigest: p.stateDigest, observationId: p.observationId, observedAt: p.observedAt });
        }
        latestBySubject.set(p.subject, {
          schemaVersion: p.schemaVersion, workId, observationId: p.observationId, kind: p.kind,
          source: p.source, subject: p.subject, observedAt: p.observedAt, confidence: p.confidence,
          trust: p.trust, evidenceRef: p.evidenceRef, evidenceDigest: p.evidenceDigest,
          stateDigest: p.stateDigest ?? null,
        });
        continue;
      }
      if (event.type !== "world.state.changed") continue;
      if (typeof p.subject !== "string" || typeof p.stateDigest !== "string" || !/^[a-f0-9]{64}$/.test(p.stateDigest)) {
        throw new Error("Invalid world state event in journal");
      }
      subjects.set(p.subject, { kind: p.kind, stateDigest: p.stateDigest, observationId: p.observationId, observedAt: event.at });
    }
    return this;
  }

  function contextSnapshot({ maxObservations = 8, maxPayloadChars = 512 } = {}) {
    if (!Number.isSafeInteger(maxObservations) || maxObservations < 1 || maxObservations > 64 ||
        !Number.isSafeInteger(maxPayloadChars) || maxPayloadChars < 128 || maxPayloadChars > 8_192) {
      throw new TypeError("Invalid World Observer context bounds");
    }
    const observations = [...latestBySubject.values()]
      .sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)))
      .slice(0, maxObservations)
      .map((item) => ({
        kind: item.kind, source: item.source, subject: item.subject,
        observedAt: item.observedAt, confidence: item.confidence, trust: item.trust,
        evidenceDigest: item.evidenceDigest, evidenceRef: item.evidenceRef,
        stateDigest: item.stateDigest ?? subjects.get(item.subject)?.stateDigest ?? null,
        payloadPreview: canonicalJson(item.payload ?? {}).slice(0, maxPayloadChars),
        payloadTruncated: canonicalJson(item.payload ?? {}).length > maxPayloadChars,
      }));
    return Object.freeze({ workId, observations, subjectCount: subjects.size });
  }

  return Object.freeze({ record, getSubject, contextSnapshot, restore });
}
