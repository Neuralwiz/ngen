import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createSnapshotTarStream } from "../cloudflare/src/snapshot-materializer.mjs";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function collect(stream) {
  const reader = stream.getReader(), chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value)); length += value.byteLength;
  }
  return Buffer.concat(chunks, length);
}
function parseTar(bytes) {
  const files = []; let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, end) => header.subarray(start, end).toString("utf8").replace(/\0.*$/s, "");
    const name = field(0, 100), prefix = field(345, 500);
    const size = Number.parseInt(field(124, 136).trim() || "0", 8);
    const mode = Number.parseInt(field(100, 108).trim() || "0", 8);
    const start = offset + 512;
    files.push({ path: prefix ? prefix + "/" + name : name, mode, bytes: bytes.subarray(start, start + size) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}
test("snapshot materializer streams exact bytes and normalized executable mode", async () => {
  const content = new TextEncoder().encode("export const answer = 42;\n");
  const archive = await collect(createSnapshotTarStream({ entries: [{
    path: "src/deep/answer.mjs", byteLength: content.byteLength,
    sha256: sha256(content), executable: true, bytes: content,
  }] }));
  const files = parseTar(archive);
  assert.equal(files.length, 1);
  assert.equal(files[0].path, "src/deep/answer.mjs");
  assert.equal(files[0].mode, 0o755);
  assert.deepEqual(files[0].bytes, Buffer.from(content));
  assert.equal(archive.length % 512, 0);
});
test("snapshot materializer rejects bytes that do not match the committed digest", async () => {
  const content = new TextEncoder().encode("tampered");
  const stream = createSnapshotTarStream({ entries: [{
    path: "src/file.txt", byteLength: content.byteLength,
    sha256: "0".repeat(64), executable: false, bytes: content,
  }] });
  await assert.rejects(() => collect(stream), /invalid bytes/i);
});
test("snapshot materializer rejects traversal and ambiguous paths", async () => {
  const content = new Uint8Array();
  const stream = createSnapshotTarStream({ entries: [{
    path: "../outside.txt", byteLength: 0,
    sha256: sha256(content), executable: false, bytes: content,
  }] });
  await assert.rejects(() => collect(stream), /unsafe path/i);
});
