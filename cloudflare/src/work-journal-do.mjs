import {
  canonicalJson,
  createJournalEvent,
  isAuthorizedInternalCapability,
  normalizeJournalInput,
  verifyJournalEvents,
  WORK_JOURNAL_MAX_EVENT_BYTES,
  WORK_JOURNAL_MAX_EVENTS,
  WORK_JOURNAL_MAX_TOTAL_BYTES,
} from "../work-journal-protocol.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const validWorkId = (value) => typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);

export class NgenWorkJournal {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS work_journal_meta (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        work_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_journal_events (
        sequence INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        work_id TEXT NOT NULL,
        event_json TEXT NOT NULL,
        event_bytes INTEGER NOT NULL,
        hash TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS work_journal_events_work_id_sequence
        ON work_journal_events(work_id, sequence);
    `);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/events" || !["GET", "POST"].includes(request.method)) {
      return json({ error: "not_found" }, 404);
    }
    const workId = request.headers.get("x-ngen-work-id");
    if (!validWorkId(workId)) return json({ error: "invalid_work_id" }, 400);
    const scope = request.method === "GET" ? "journal:read" : "journal:append";
    if (!await isAuthorizedInternalCapability(request, this.env.NGEN_OPERATOR_TOKEN, {
      audience: "work-journal", workId, scope,
    })) return json({ error: "unauthorized" }, 401);

    if (request.method === "GET") {
      const queryKeys = [...url.searchParams.keys()];
      if (queryKeys.some((key) => key !== "after") || url.searchParams.getAll("after").length > 1) {
        return json({ error: "invalid_journal_query" }, 400);
      }
      const afterRaw = url.searchParams.get("after") ?? "0";
      if (!/^(0|[1-9][0-9]*)$/.test(afterRaw)) return json({ error: "invalid_journal_cursor" }, 400);
      const after = Number(afterRaw);
      if (!Number.isSafeInteger(after) || after > WORK_JOURNAL_MAX_EVENTS) return json({ error: "invalid_journal_cursor" }, 400);
      return this.read(workId, after);
    }
    return this.append(request, workId);
  }

  async read(workId, afterSequence = 0) {
    const meta = this.ctx.storage.sql.exec(
      "SELECT work_id FROM work_journal_meta WHERE singleton = 1",
    ).toArray()[0];
    if (meta && meta.work_id !== workId) return json({ error: "work_journal_scope_conflict" }, 409);
    const rows = this.ctx.storage.sql.exec(
      "SELECT event_json FROM work_journal_events ORDER BY sequence ASC LIMIT ?",
      WORK_JOURNAL_MAX_EVENTS + 1,
    ).toArray();
    if (rows.length > WORK_JOURNAL_MAX_EVENTS) return json({ error: "work_journal_event_limit_exceeded" }, 507);
    let events;
    try { events = rows.map((row) => JSON.parse(row.event_json)); }
    catch { return json({ error: "work_journal_corrupt_json" }, 503); }
    const integrity = await verifyJournalEvents(events, workId);
    if (!integrity.valid) return json({ error: "work_journal_integrity_failed", reason: integrity.reason }, 503);
    return json({
      workId,
      events: events.filter((event) => event.sequence > afterSequence),
      eventCount: events.length,
      lastSequence: events.at(-1)?.sequence ?? 0,
      integrity,
    });
  }

  async append(request, workId) {
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > WORK_JOURNAL_MAX_EVENT_BYTES) {
      return json({ error: "journal_event_too_large" }, 413);
    }
    let bytes;
    try {
      bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > WORK_JOURNAL_MAX_EVENT_BYTES) return json({ error: "journal_event_too_large" }, 413);
    } catch { return json({ error: "invalid_journal_event" }, 400); }
    let input;
    try {
      const decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      input = normalizeJournalInput(decoded, workId);
    } catch (error) {
      return json({ error: "invalid_journal_event", reason: String(error?.message ?? "invalid_event").slice(0, 256) }, 400);
    }

    return this.ctx.blockConcurrencyWhile(async () => {
      const meta = this.ctx.storage.sql.exec(
        "SELECT work_id FROM work_journal_meta WHERE singleton = 1",
      ).toArray()[0];
      if (meta && meta.work_id !== workId) return json({ error: "work_journal_scope_conflict" }, 409);

      const existing = this.ctx.storage.sql.exec(
        "SELECT event_json FROM work_journal_events WHERE event_id = ?",
        input.eventId,
      ).toArray()[0];
      if (existing) {
        let event;
        try { event = JSON.parse(existing.event_json); }
        catch { return json({ error: "work_journal_corrupt_json" }, 503); }
        const { sequence: _sequence, previousHash: _previousHash, hash: _hash, ...existingInput } = event;
        if (canonicalJson(existingInput) !== canonicalJson(input)) {
          return json({ error: "journal_event_id_conflict" }, 409);
        }
        return json({ event, duplicate: true });
      }

      const last = this.ctx.storage.sql.exec(
        "SELECT sequence, hash FROM work_journal_events ORDER BY sequence DESC LIMIT 1",
      ).toArray()[0];
      const sequence = (last?.sequence ?? 0) + 1;
      if (sequence > WORK_JOURNAL_MAX_EVENTS) return json({ error: "work_journal_event_limit_exceeded" }, 507);
      const total = this.ctx.storage.sql.exec(
        "SELECT COALESCE(SUM(event_bytes), 0) AS total_bytes FROM work_journal_events",
      ).toArray()[0]?.total_bytes ?? 0;
      const event = await createJournalEvent(input, sequence, last?.hash ?? "GENESIS");
      const serialized = JSON.stringify(event);
      const eventBytes = new TextEncoder().encode(serialized).byteLength;
      if (eventBytes > WORK_JOURNAL_MAX_EVENT_BYTES) return json({ error: "journal_event_too_large" }, 413);
      if (total + eventBytes > WORK_JOURNAL_MAX_TOTAL_BYTES) return json({ error: "work_journal_byte_limit_exceeded" }, 507);

      if (!meta) {
        this.ctx.storage.sql.exec(
          "INSERT INTO work_journal_meta (singleton, work_id, created_at) VALUES (1, ?, ?)",
          workId,
          new Date().toISOString(),
        );
      }
      this.ctx.storage.sql.exec(
        "INSERT INTO work_journal_events (sequence, event_id, work_id, event_json, event_bytes, hash) VALUES (?, ?, ?, ?, ?, ?)",
        event.sequence,
        event.eventId,
        event.workId,
        serialized,
        eventBytes,
        event.hash,
      );
      return json({ event, duplicate: false });
    });
  }
}
