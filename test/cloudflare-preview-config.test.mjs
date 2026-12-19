import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("dedicated Preview Worker uses isolated R2, Durable Objects and Container definitions", async () => {
  const production = JSON.parse(await readFile(new URL("../cloudflare/wrangler.jsonc", import.meta.url), "utf8"));
  const preview = JSON.parse(await readFile(new URL("../cloudflare/wrangler.preview.jsonc", import.meta.url), "utf8"));
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(production.name, "ngen");
  assert.equal(production.workers_dev, false);
  assert.equal(production.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name, "ngen-snapshots");
  assert.equal(Object.hasOwn(production, "previews"), false);

  assert.equal(preview.name, "ngen-preview");
  assert.equal(preview.workers_dev, true);
  assert.equal(Array.isArray(preview.routes) ? preview.routes.length : 0, 0);
  assert.equal(preview.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name, "ngen-snapshots-preview");
  assert.notEqual(
    preview.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name,
    production.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name,
  );
  assert.equal(preview.version_metadata.binding, production.version_metadata.binding);
  assert.deepEqual(
    preview.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
    production.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );
  assert.deepEqual(
    preview.containers.map((container) => container.class_name).sort(),
    production.containers.map((container) => container.class_name).sort(),
  );
  assert.deepEqual(preview.exports, production.exports);
  assert.equal(pkg.scripts["cloudflare:preview-dry-run"].includes("wrangler.preview.jsonc"), true);
  assert.equal(pkg.scripts["cloudflare:deploy-preview"].includes("wrangler.preview.jsonc"), true);
});
