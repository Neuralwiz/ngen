import assert from "node:assert/strict";
import { add } from "./src/calculator.mjs";

assert.equal(add(2, 3), 5, "positive addition must return the sum");
assert.equal(add(-4, 7), 3, "mixed-sign addition must return the sum");
process.stdout.write("calculator regression: PASS\n");
