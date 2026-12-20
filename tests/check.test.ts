import { strict as assert } from "node:assert";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { openBrowser, type BrowserSession } from "../src/browser.ts";
import { explore, outcome, signature, violations } from "../src/explore.ts";
import { crossCheck } from "../src/tla.ts";
import type { Options, Run } from "../src/model.ts";

let browser: BrowserSession;
before(async () => { browser = await openBrowser(); });
after(async () => { await browser?.close(); });

function search(file: string, options: Partial<Options> = {}) {
  return explore(browser, resolve(import.meta.dirname, "..", file), { limit: 100, depth: 4, ...options });
}

function proof(run: Run) {
  return crossCheck(run, mkdtempSync(join(tmpdir(), "interleave-test-")));
}

test("finds a shortest counterexample and replays the same four events against the repair", async () => {
  const run = await search("examples/FarePicker.tsx");
  assert.equal(run.nodes.length, 35);
  assert.equal(run.nodes.filter(n => violations(n).length).length, 2);
  assert.deepEqual(run.missing, []);
  assert.ok(run.witness !== null);
  const end = run.nodes[run.witness];
  assert.equal(end.path.length, 4);
  assert.deepEqual(end.state, { Destination: "Paris", Showing: "Tokyo" });
  assert.equal(proof(run).status, 12);
  const fixed = await search("examples/FarePicker.fixed.tsx", { replay: end.path.map(a => a.key) });
  assert.equal(outcome(fixed), "passed");
  assert.deepEqual(fixed.nodes.at(-1)?.state, { Destination: "Paris", Showing: "Paris" });
  assert.equal(proof(fixed).status, 0);
});

test("bare TSX yields two disagreeing timings even though both intermediate clicks look identical", async () => {
  const run = await search("examples/Cart.tsx", { stable: true });
  assert.equal(outcome(run), "failed");
  assert.ok(run.witness !== null && run.timing);
  const first = run.nodes[run.witness], second = run.nodes[run.timing.peers[first.id]];
  assert.notDeepEqual(first.state, second.state);
  assert.deepEqual(first.path.map(a => a.kind), ["click", "click", "timer", "timer"]);
  assert.deepEqual(second.path.map(a => a.kind), ["click", "timer", "click", "timer"]);
  assert.equal(proof(run).status, 12);
  const fixed = await search("examples/Cart.fixed.tsx", { stable: true });
  assert.deepEqual(fixed.nodes.map(signature), run.nodes.map(signature));
  assert.equal(outcome(fixed), "passed");
  assert.equal(proof(fixed).status, 0);
});

test("controlled input, effect cleanup, virtual timers and both fetch outcomes", async () => {
  const run = await search("examples/Lookup.tsx");
  assert.equal(outcome(run), "passed");
  const changed = run.nodes.find(node => node.path.map(a => a.label).join(",") === "blue,gold");
  assert.equal(changed?.pending.length, 1);
  assert.ok(run.nodes.some(n => n.path.map(a => a.kind).join(",") === "fill,timer,fill,reply" &&
    n.state.query === "gold" && n.state.result === null && n.path.at(-1)?.detail === "success"));
  assert.equal(proof(run).status, 0);
});

test("depth, budget, coverage and replay divergence cannot silently certify a search", async () => {
  const run = await search("examples/Counter.tsx", { limit: 1 });
  assert.equal(outcome(run), "inconclusive");
  assert.equal(run.truncated, true);
  assert.equal(proof(run).status, 0);
  assert.equal(outcome(await search("examples/Cart.tsx", { depth: 2, stable: true })), "inconclusive");
  assert.equal(outcome(await search("examples/Lookup.tsx", { depth: 1 })), "inconclusive");
  await assert.rejects(search("examples/Counter.tsx", { replay: ["not enabled"] }), /Unavailable replay/);
  await assert.rejects(search("tests/MissingFixture.tsx"), /exact GET fixture/);
});

test("a real click exception is a violation without a custom rule", async () => {
  const run = await search("tests/Broken.tsx");
  assert.equal(run.witness, 1);
  assert.match(run.nodes[1].error ?? "", /Synthetic handler error/);
  assert.equal(proof(run).status, 12);
});

test("mount failures retain node zero as the witness", async () => {
  const run = await search("tests/Initial.tsx");
  assert.equal(run.witness, 0);
  assert.equal(run.nodes.length, 1);
  assert.equal(proof(run).status, 12);
});
