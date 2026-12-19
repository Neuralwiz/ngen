import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("dedicated staging Worker isolates R2 and Container state from production", async () => {
  const production = JSON.parse(await readFile(new URL("../cloudflare/wrangler.jsonc", import.meta.url), "utf8"));
  const preview = JSON.parse(await readFile(new URL("../cloudflare/wrangler.preview.jsonc", import.meta.url), "utf8"));
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(production.name, "ngen");
  assert.equal(production.workers_dev, false);
  assert.equal(preview.name, "ngen-preview");
  assert.equal(preview.workers_dev, true);
  assert.equal(preview.vars.NGEN_ENVIRONMENT, "preview");
  assert.equal(Array.isArray(preview.routes) ? preview.routes.length : 0, 0);
  assert.equal(Object.hasOwn(preview, "previews"), false);

  const productionBucket = production.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name;
  const previewBucket = preview.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name;
  assert.equal(productionBucket, "ngen-snapshots");
  assert.equal(previewBucket, "ngen-snapshots-preview");
  assert.notEqual(previewBucket, productionBucket);

  assert.deepEqual(
    preview.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
    production.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );
  assert.deepEqual(
    preview.exports,
    production.exports,
  );
  assert.deepEqual(
    preview.containers.map((container) => container.class_name).sort(),
    production.containers.map((container) => container.class_name).sort(),
  );
  for (const container of preview.containers) {
    assert.equal(container.scheduling_policy, "durable_object");
    assert.ok(container.images && Object.keys(container.images).length > 0);
    for (const image of Object.values(container.images)) assert.ok(image.dockerfile);
  }

  assert.equal(pkg.scripts["cloudflare:preview-dry-run"].includes("wrangler.preview.jsonc"), true);
  assert.equal(pkg.scripts["cloudflare:deploy-preview"].includes("deploy --config cloudflare/wrangler.preview.jsonc"), true);
  assert.equal(pkg.scripts["cloudflare:deploy-preview"].includes("wrangler preview"), false);
});
