const encoder = new TextEncoder();
const BLOCK_BYTES = 512;

function writeText(header, offset, length, value) {
  const bytes = encoder.encode(value);
  if (bytes.byteLength > length) throw new Error("Snapshot path cannot be represented in a USTAR header");
  header.set(bytes, offset);
}
function writeOctal(header, offset, length, value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid USTAR numeric field");
  const encoded = value.toString(8).padStart(length - 1, "0");
  if (encoded.length > length - 1) throw new Error("Snapshot value exceeds USTAR field capacity");
  writeText(header, offset, length, encoded + "\0");
}
function splitUstarPath(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") ||
      value.includes("\\") || value.includes("\0") ||
      value.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Unsafe path in committed snapshot");
  }
  if (encoder.encode(value).byteLength <= 100) return { name: value, prefix: "" };
  const parts = value.split("/");
  for (let index = parts.length - 1; index > 0; index -= 1) {
    const prefix = parts.slice(0, index).join("/");
    const name = parts.slice(index).join("/");
    if (encoder.encode(prefix).byteLength <= 155 && encoder.encode(name).byteLength <= 100) return { name, prefix };
  }
  throw new Error("Snapshot path exceeds the supported USTAR path length");
}
function headerFor(entry) {
  const header = new Uint8Array(BLOCK_BYTES);
  const { name, prefix } = splitUstarPath(entry.path);
  writeText(header, 0, 100, name);
  writeOctal(header, 100, 8, entry.executable ? 0o755 : 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, entry.byteLength);
  writeOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = 0x30;
  writeText(header, 257, 6, "ustar\0");
  writeText(header, 263, 2, "00");
  writeText(header, 265, 32, "root");
  writeText(header, 297, 32, "root");
  writeText(header, 345, 155, prefix);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  writeText(header, 148, 8, checksum.toString(8).padStart(6, "0") + "\0 ");
  return header;
}
async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Stream a verified committed snapshot as a minimal USTAR archive. */
export function createSnapshotTarStream(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.entries)) throw new TypeError("A reconstructed committed snapshot is required");
  return new ReadableStream({
    async start(controller) {
      try {
        for (const entry of snapshot.entries) {
          if (!(entry.bytes instanceof Uint8Array) || entry.bytes.byteLength !== entry.byteLength ||
              await sha256(entry.bytes) !== entry.sha256) {
            throw new Error("Snapshot materialization rejected a blob with invalid bytes");
          }
          controller.enqueue(headerFor(entry));
          controller.enqueue(entry.bytes);
          const remainder = entry.byteLength % BLOCK_BYTES;
          if (remainder) controller.enqueue(new Uint8Array(BLOCK_BYTES - remainder));
        }
        controller.enqueue(new Uint8Array(BLOCK_BYTES * 2));
        controller.close();
      } catch (error) { controller.error(error); }
    },
  });
}
