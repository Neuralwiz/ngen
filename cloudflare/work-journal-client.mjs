import {
  canonicalJson,
  createInternalCapability,
  createJournalEvent,
  normalizeJournalInput,
  verifyJournalEvents,
} from "./work-journal-protocol.mjs";

const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const ID = /^[a-zA-Z0-9._:-]{1,128}$/;

async function readJsonBounded(response, maxBytes = MAX_RESPONSE_BYTES) {
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* response is discarded */ }
        throw new Error("NGEN Work Journal response exceeded its limit");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream already cancelled */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("NGEN Work Journal returned malformed JSON"); }
}

export function createCloudflareEventStore({
  endpoint,
  token,
  workId,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30_000,
} = {}) {
  const base = new URL(endpoint);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash ||
      base.pathname !== "/" || typeof token !== "string" || token.length < 32 ||
      typeof workId !== "string" || !ID.test(workId) ||
      typeof fetchImpl !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 120_000) {
    throw new TypeError("Cloudflare Event Store requires an HTTPS origin, high-entropy operator token, Work ID and bounded fetch settings");
  }
  const route = `/internal/v1/work-journal/${encodeURIComponent(workId)}/events`;
  let cachedEvents = null;
  let initializePromise = null;

  async function request(method, body) {
    let response;
    const capability = await createInternalCapability(token, {
      audience: "worker-journal-proxy", workId,
      scope: method === "GET" ? "journal:read" : "journal:append",
    });
    try {
      response = await fetchImpl(new URL(route, base), {
        method,
        headers: {
          authorization: `Bearer ${capability}`,
          "x-ngen-work-id": workId,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new Error("NGEN Work Journal is unavailable");
    }
    const result = await readJsonBounded(response);
    if (!response.ok) {
      const error = new Error(`NGEN Work Journal rejected the request (HTTP ${response.status}): ${result?.error ?? "unknown_error"}`);
      error.status = response.status;
      error.code = result?.error ?? "journal_request_failed";
      throw error;
    }
    return result;
  }

  async function refresh() {
    const result = await request("GET");
    if (result.workId !== workId || !Array.isArray(result.events)) {
      throw new Error("NGEN Work Journal returned an invalid Work envelope");
    }
    const integrity = await verifyJournalEvents(result.events, workId);
    if (!integrity.valid) throw new Error(`NGEN Work Journal integrity failed: ${integrity.reason}`);
    cachedEvents = result.events.map((event) => structuredClone(event));
    return cachedEvents;
  }

  async function initialize() {
    if (cachedEvents !== null) return;
    if (initializePromise) return initializePromise;
    initializePromise = refresh();
    try { await initializePromise; }
    catch (error) { initializePromise = null; throw error; }
    initializePromise = null;
  }

  async function findIdempotentEvent(input) {
    const events = await refresh();
    const existing = events.find((event) => event.eventId === input.eventId);
    if (!existing) return null;
    const { sequence: _sequence, previousHash: _previousHash, hash: _hash, ...existingInput } = existing;
    const { eventId: _eventId, ...existingComparable } = existingInput;
    const { eventId: _inputId, ...inputComparable } = input;
    if (canonicalJson(existingComparable) !== canonicalJson(inputComparable)) {
      throw new Error("NGEN Work Journal event ID is already bound to different content");
    }
    return existing;
  }

  return Object.freeze({
    initialize,
    async appendEvent(input) {
      await initialize();
      const normalized = normalizeJournalInput(input, workId);
      const previous = cachedEvents.at(-1);
      const expected = await createJournalEvent(normalized, cachedEvents.length + 1, previous?.hash ?? "GENESIS");
      try {
        const result = await request("POST", normalized);
        if (!result.event) throw new Error("NGEN Work Journal omitted the appended event");
        const returned = result.event;
        if (returned.eventId !== expected.eventId ||
            returned.sequence !== expected.sequence ||
            returned.previousHash !== expected.previousHash ||
            returned.hash !== expected.hash) {
          const existing = await findIdempotentEvent(normalized);
          if (existing) return structuredClone(existing);
          throw new Error("NGEN Work Journal append did not match the expected hash-chain head");
        }
        const integrity = await verifyJournalEvents([...cachedEvents, returned], workId);
        if (!integrity.valid) throw new Error(`NGEN Work Journal append failed local verification: ${integrity.reason}`);
        cachedEvents.push(structuredClone(returned));
        return structuredClone(returned);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) throw error;
        try {
          const existing = await findIdempotentEvent(normalized);
          if (existing) return structuredClone(existing);
        } catch (reconcileError) {
          if (reconcileError?.message?.includes("already bound to different content")) throw reconcileError;
        }
        throw error;
      }
    },
    async readEvents(requestedWorkId) {
      if (requestedWorkId !== undefined && requestedWorkId !== workId) {
        throw new TypeError("Cloudflare Event Store cannot read another Work ID");
      }
      return (await refresh()).map((event) => structuredClone(event));
    },
  });
}
