import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Worker Previews use per-preview DO and Container isolation without production R2 access", async () => {
  const production = JSON.parse(await readFile(new URL("../cloudflare/wrangler.jsonc", import.meta.url), "utf8"));
  const preview = JSON.parse(await readFile(new URL("../cloudflare/wrangler.preview.jsonc", import.meta.url), "utf8"));
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(production.name, "ngen");
  assert.equal(production.workers_dev, false);
  assert.equal(production.r2_buckets.find((binding) => binding.binding === "NGEN_SNAPSHOTS")?.bucket_name, "ngen-snapshots");
  assert.equal(Object.hasOwn(production, "previews"), false);

  assert.equal(preview.name, production.name);
  assert.equal(preview.workers_dev, true);
  assert.equal(Array.isArray(preview.routes) ? preview.routes.length : 0, 0);
  assert.equal(Object.hasOwn(preview, "r2_buckets"), false);
  assert.equal(Object.hasOwn(preview, "containers"), false);
  assert.deepEqual(Object.keys(preview.exports).sort(), Object.keys(production.exports).sort());

  const previewBindings = preview.previews.durable_objects.bindings;
  assert.deepEqual(
    previewBindings.map((binding) => [binding.name, binding.class_name]),
    production.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );

  assert.deepEqual(
    preview.previews.containers.map((container) => [container.class_name, container.image]),
    [
      ["NgenExecutionContainer", "../container/Dockerfile.execution"],
      ["NgenVerificationContainer", "../container/Dockerfile.verification"],
      ["NgenWorkRuntime", "../container/Dockerfile.work-runtime"],
    ],
  );
  for (const container of preview.previews.containers) {
    assert.equal(Object.hasOwn(container, "scheduling_policy"), false);
    assert.equal(Object.hasOwn(container, "images"), false);
    assert.ok(container.max_instances > 0);
  }

  assert.equal(pkg.scripts["cloudflare:preview-dry-run"].includes("wrangler.preview.jsonc"), true);
  assert.equal(pkg.scripts["cloudflare:deploy-preview"].includes("wrangler.preview.jsonc"), true);
});
