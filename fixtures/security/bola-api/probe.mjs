import { createHash } from "node:crypto";
import { createDocumentApi } from "./src/api.mjs";

const api = createDocumentApi();
const response = await api(new Request("https://fixture.invalid/documents/doc-alice", {
  method: "GET",
  headers: { "x-user-id": "bob" },
}));
const responseText = await response.text();
let responseBody = null;
try { responseBody = JSON.parse(responseText); } catch { /* non-JSON is still recorded as a bounded observation */ }
const disclosed = response.status === 200 &&
  responseBody?.id === "doc-alice" &&
  typeof responseBody?.body === "string";
const evidence = {
  schema: "ngen.bola.readonly-probe.v1",
  target: "synthetic-in-memory-api",
  actorId: "bob",
  resourceId: "doc-alice",
  status: response.status,
  disclosed,
  responseBytes: new TextEncoder().encode(responseText).byteLength,
  responseBodyDigest: createHash("sha256").update(responseText).digest("hex"),
  responseKeys: responseBody && typeof responseBody === "object" ? Object.keys(responseBody).sort() : [],
};
process.stdout.write(JSON.stringify(evidence) + "\n");
