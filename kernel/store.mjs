import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function canonicalJson(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError("Event payload must contain JSON values only");
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${entries.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function eventHash(event) {
  const { hash: _hash, ...body } = event;
  return sha256(canonicalJson(body));
}

export function createEventStore(rootDirectory, { maxArtifactBytes = 4 * 1024 * 1024, maxEventBytes = 256 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxArtifactBytes) || maxArtifactBytes <= 0 ||
      !Number.isSafeInteger(maxEventBytes) || maxEventBytes <= 0) {
    throw new TypeError("Store size limits must be positive safe integers");
  }
  const root = path.resolve(rootDirectory);
  const artifactDirectory = path.join(root, "artifacts");
  const journalPath = path.join(root, "events.jsonl");
  let events = [];
  let previousHash = "GENESIS";
  let queue = Promise.resolve();
  let initialized = false;
  let initializationPromise = null;

  async function initialize() {
    if (initialized) return;
    if (initializationPromise) return initializationPromise;
    initializationPromise = (async () => {
      events = [];
      previousHash = "GENESIS";
      await mkdir(artifactDirectory, { recursive: true, mode: 0o700 });
      let raw = "";
      try {
        raw = await readFile(journalPath, "utf8");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        try {
          const handle = await open(journalPath, "wx", 0o600);
          await handle.sync();
          await handle.close();
        } catch (createError) {
          if (createError.code !== "EEXIST") throw createError;
          raw = await readFile(journalPath, "utf8");
        }
      }

      const lines = raw.split("\n");
      if (lines.at(-1) === "") lines.pop();
      for (const [index, line] of lines.entries()) {
        if (!line) throw new Error(`Empty journal record at line ${index + 1}`);
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          throw new Error(`Corrupt journal JSON at line ${index + 1}`);
        }
        if (event.sequence !== index + 1) throw new Error(`Journal sequence gap at line ${index + 1}`);
        if (event.previousHash !== previousHash) throw new Error(`Journal predecessor mismatch at line ${index + 1}`);
        if (event.hash !== eventHash(event)) throw new Error(`Journal hash mismatch at line ${index + 1}`);
        events.push(event);
        previousHash = event.hash;
      }
      initialized = true;
    })();
    try {
      await initializationPromise;
    } catch (error) {
      initializationPromise = null;
      throw error;
    }
  }

  async function appendEvent(input) {
    await initialize();
    const write = async () => {
      const body = {
        eventId: input.eventId ?? randomUUID(),
        workId: input.workId,
        type: input.type,
        at: input.at ?? new Date().toISOString(),
        payload: input.payload ?? {},
        sequence: events.length + 1,
        previousHash,
      };
      if (typeof body.workId !== "string" || !body.workId) throw new TypeError("Event workId is required");
      if (typeof body.type !== "string" || !body.type) throw new TypeError("Event type is required");
      const event = { ...body, hash: eventHash(body) };
      if (Buffer.byteLength(JSON.stringify(event), "utf8") > maxEventBytes) throw new Error("Event exceeds the configured size limit");
      const handle = await open(journalPath, "a", 0o600);
      try {
        await handle.writeFile(`${JSON.stringify(event)}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      events.push(event);
      previousHash = event.hash;
      return event;
    };
    const pending = queue.then(write, write);
    queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async function putArtifact(value, metadata = {}) {
    await initialize();
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
    if (bytes.byteLength > maxArtifactBytes) throw new Error("Artifact exceeds the configured size limit");
    const digest = sha256(bytes);
    const destination = path.join(artifactDirectory, digest);
    try {
      const existing = await readFile(destination);
      if (sha256(existing) !== digest) throw new Error("Existing artifact failed digest verification");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const temporary = path.join(artifactDirectory, `.${digest}.${randomUUID()}.tmp`);
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        await rename(temporary, destination);
      } catch (renameError) {
        await rm(temporary, { force: true });
        if (renameError.code !== "EEXIST") throw renameError;
      }
    }
    return {
      algorithm: "sha256",
      digest,
      byteLength: bytes.byteLength,
      mediaType: metadata.mediaType ?? "application/octet-stream",
      storageKey: digest,
    };
  }

  async function getArtifact(reference) {
    await initialize();
    if (!reference || reference.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(reference.digest ?? "")) {
      throw new TypeError("Invalid ArtifactRef");
    }
    const bytes = await readFile(path.join(artifactDirectory, reference.digest));
    if (sha256(bytes) !== reference.digest) throw new Error("Artifact digest mismatch");
    if (reference.byteLength !== undefined && bytes.byteLength !== reference.byteLength) {
      throw new Error("Artifact length mismatch");
    }
    return bytes;
  }

  async function readEvents(workId) {
    await initialize();
    return events.filter((event) => workId === undefined || event.workId === workId).map((event) => structuredClone(event));
  }

  return Object.freeze({ initialize, appendEvent, putArtifact, getArtifact, readEvents });
}

export { canonicalJson, sha256 };


/**
 * Compose one canonical Event Journal with a pluggable content-addressed
 * Artifact Store. Events remain in eventStore; only artifact bytes are routed
 * through artifactStore (for example, the R2-backed adapter).
 */
export function createEventArtifactStore({ eventStore, artifactStore } = {}) {
  if (!eventStore || typeof eventStore.appendEvent !== "function" ||
      typeof eventStore.readEvents !== "function" ||
      !artifactStore || typeof artifactStore.putArtifact !== "function" ||
      typeof artifactStore.getArtifact !== "function") {
    throw new TypeError("EventArtifactStore requires one Event Store and one Artifact Store");
  }
  return Object.freeze({
    ...(typeof eventStore.initialize === "function"
      ? { initialize: (...args) => eventStore.initialize(...args) }
      : {}),
    appendEvent: (...args) => eventStore.appendEvent(...args),
    readEvents: (...args) => eventStore.readEvents(...args),
    putArtifact: (...args) => artifactStore.putArtifact(...args),
    getArtifact: (...args) => artifactStore.getArtifact(...args),
  });
}
