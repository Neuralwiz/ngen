export const WORK_JOURNAL_MAX_EVENT_BYTES = 256 * 1024;
export const WORK_JOURNAL_MAX_EVENTS = 10_000;
export const WORK_JOURNAL_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const encoder = new TextEncoder();
const EVENT_KEYS = ["eventId", "workId", "type", "at", "payload", "sequence", "previousHash", "hash"];

export function canonicalJson(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError("Journal data must contain JSON values only");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

export async function sha256Hex(value) {
  const bytes = value instanceof Uint8Array ? value : encoder.encode(String(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function isAuthorizedGatewayRequest(request, expectedToken) {
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (typeof expectedToken !== "string" || expectedToken.length < 32 ||
      typeof supplied !== "string" || supplied.length < 1) return false;
  const [expected, actual] = await Promise.all([sha256Hex(expectedToken), sha256Hex(supplied)]);
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  }
  return difference === 0;
}

export const isAuthorizedJournalRequest = isAuthorizedGatewayRequest;

export function normalizeJournalInput(input, expectedWorkId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Journal event must be an object");
  const allowed = ["eventId", "workId", "type", "at", "payload"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new TypeError("Journal event contains unsupported fields");
  const workId = input.workId ?? expectedWorkId;
  if (typeof workId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(workId) || workId !== expectedWorkId) {
    throw new TypeError("Journal event Work ID does not match its journal");
  }
  const eventId = input.eventId ?? crypto.randomUUID();
  if (typeof eventId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(eventId)) {
    throw new TypeError("Journal event ID is invalid");
  }
  if (typeof input.type !== "string" || !/^[a-z][a-z0-9._-]{0,127}$/.test(input.type)) {
    throw new TypeError("Journal event type is invalid");
  }
  const at = input.at ?? new Date().toISOString();
  if (typeof at !== "string" || at.length > 64 || !Number.isFinite(Date.parse(at))) {
    throw new TypeError("Journal event timestamp is invalid");
  }
  const payload = input.payload ?? {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Journal event payload must be an object");
  }
  const normalized = { eventId, workId, type: input.type, at, payload };
  if (encoder.encode(JSON.stringify(normalized)).byteLength > WORK_JOURNAL_MAX_EVENT_BYTES) {
    throw new RangeError("Journal event exceeds the configured byte limit");
  }
  canonicalJson(normalized);
  return normalized;
}

export async function createJournalEvent(input, sequence, previousHash = "GENESIS") {
  if (!Number.isSafeInteger(sequence) || sequence < 1 ||
      !(previousHash === "GENESIS" || /^[a-f0-9]{64}$/.test(previousHash))) {
    throw new TypeError("Journal sequence or predecessor hash is invalid");
  }
  const body = { ...input, sequence, previousHash };
  return Object.freeze({ ...body, hash: await sha256Hex(canonicalJson(body)) });
}

export async function verifyJournalEvents(events, expectedWorkId) {
  if (!Array.isArray(events) || events.length > WORK_JOURNAL_MAX_EVENTS) {
    return { valid: false, reason: "event_count_invalid", lastSequence: 0, lastHash: "GENESIS" };
  }
  let previousHash = "GENESIS";
  const eventIds = new Set();
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || typeof event !== "object" || Array.isArray(event) ||
        Object.keys(event).sort().join(",") !== [...EVENT_KEYS].sort().join(",") ||
        event.workId !== expectedWorkId ||
        event.sequence !== index + 1 ||
        event.previousHash !== previousHash ||
        typeof event.eventId !== "string" || eventIds.has(event.eventId) ||
        typeof event.type !== "string" || typeof event.at !== "string" ||
        !event.payload || typeof event.payload !== "object" || Array.isArray(event.payload) ||
        !/^[a-f0-9]{64}$/.test(event.hash ?? "")) {
      return { valid: false, reason: "event_shape_or_chain_invalid", lastSequence: index, lastHash: previousHash };
    }
    const { hash, ...body } = event;
    if (await sha256Hex(canonicalJson(body)) !== hash) {
      return { valid: false, reason: "event_hash_mismatch", lastSequence: index, lastHash: previousHash };
    }
    eventIds.add(event.eventId);
    previousHash = hash;
  }
  return { valid: true, reason: null, lastSequence: events.length, lastHash: previousHash };
}
