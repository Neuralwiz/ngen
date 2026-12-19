import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Workers Previews use isolated R2, Durable Object bindings and Container definitions", async () => {
  const config = JSON.parse(await readFile(new URL("../cloudflare/wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name, "ngen-snapshots");
  assert.equal(config.previews.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name, "ngen-snapshots-preview");
  assert.notEqual(
    config.previews.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name,
    config.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name,
  );
  assert.equal(config.previews.version_metadata.binding, config.version_metadata.binding);
  assert.deepEqual(
    config.previews.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
    config.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );
  assert.deepEqual(
    config.previews.containers.map((container) => container.class_name).sort(),
    config.containers.map((container) => container.class_name).sort(),
  );
  assert.equal(config.exports.NgenWorkRuntime.storage, "sqlite");
});
