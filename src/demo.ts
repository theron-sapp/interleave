import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { run } from "./run.ts";

const here = resolve(import.meta.dirname, "..");
const files = ["FarePicker.tsx", "FarePicker.fixed.tsx"].map(name => resolve(here, "examples", name));
const { results: [original, candidate] } = await run(files, { depth: 4, limit: 250 }, resolve(here, "runs"));
assert.equal(original.verdict, "failed");
assert.equal(candidate.verdict, "passed");
assert.equal(original.truncated || candidate.truncated, false);
assert.notEqual(original.witness, null);
const path = original.nodes[original.witness ?? 0].path;
assert.deepEqual(path.map(a => a.label), ["Tokyo", "Paris", "Paris", "Tokyo"]);
assert.deepEqual(original.nodes.map(n => n.path), candidate.nodes.map(n => n.path));
console.log("Demo reproduced the stale result and checked the repair.");
