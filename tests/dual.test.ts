import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { openBrowser, type BrowserSession } from "../src/browser.ts";
import { check } from "../src/dual.ts";
import { explore, outcome } from "../src/explore.ts";
import { fastEngine } from "../src/fast.ts";
import type { Options, Run } from "../src/model.ts";

const file = (name: string) => resolve(import.meta.dirname, name + ".tsx");
const options: Options = {engine:"dual",depth:8,limit:100,awaits:true};
let browser: BrowserSession;
before(async () => { browser = await openBrowser(); });
after(async () => { await browser.close(); });

function graph(run: Run) {
  return { nodes: run.nodes.map(({image,...state}) => state), witness: run.witness, timing:run.timing,
    awaits:run.awaits, missing:run.missing, frontier:run.frontier, truncated:run.truncated };
}

test("VM and Chromium produce the same graph with repeated calls to one site", async () => {
  const target = file("../examples/TwoSearches");
  const actual = await check(browser, target, options);
  assert.equal(actual.discovery?.engine,"vm");
  assert.ok(actual.discovery?.reused);
  assert.equal(actual.replayCheck?.status,"reproduced");
  assert.match(actual.nodes[actual.witness!].image, /^data:image\/png/);
  const reference = await explore(browser,target,{...options,engine:"browser",images:"none"});
  assert.deepEqual(graph(actual), graph(reference));
});

test("a fork with no held promises replays both timings and captures the endpoints", async () => {
  const result = await check(browser,file("../examples/Cart"),{...options,depth:4,awaits:false,stable:true});
  assert.equal(result.discovery?.engine,"vm");
  assert.equal(result.replayCheck?.status,"reproduced");
  assert.equal(result.replayCheck?.results.length,2);
  assert.equal(result.nodes.filter(n=>n.image).length,2);
});

test("a speculative layout failure cannot turn into a false positive", async () => {
  const target=file("HostDifference");
  const opts={...options,awaits:false,images:"none" as const};
  assert.equal(outcome(await explore(fastEngine,target,opts)),"failed");
  const result=await check(browser,target,opts);
  assert.equal(result.discovery?.engine,"browser");
  assert.equal(outcome(result),"passed");
});

test("a VM pass requires a browser search, including rejected awaits and iteration", async () => {
  const result=await check(browser,file("AwaitCases"),{...options,depth:14,images:"none"});
  assert.equal(result.discovery?.engine,"browser");
  assert.match(result.discovery?.fallback ?? "", /No VM failure/);
  assert.equal(outcome(result),"passed");
  assert.ok(result.awaits?.some(a=>a.rejected));
});

test("holding a microtask cannot become a browser-confirmed race", async () => {
  const result = await check(browser,file("../examples/Interrupt"),{...options,stable:true,images:"none"});
  assert.equal(result.discovery?.engine,"browser");
  assert.equal(result.replayCheck?.status,"stress-only");
});

test("a budget cut visits exactly the admitted prefixes", async () => {
  const target=file("../examples/TwoSearches");
  const opts={...options,limit:5,images:"none" as const};
  const result=await explore(fastEngine,target,opts);
  assert.equal(result.truncated,true);
  assert.equal(result.nodes.length,5);
  assert.deepEqual(graph(result),graph(await explore(browser,target,opts)));
  assert.equal((await check(browser,target,opts)).discovery?.engine,"browser");
});

if (spawnSync("bun",["--version"]).status === 0) {
  test("Bun builds the same full search as esbuild and Chromium confirms it", async () => {
    const target=file("../examples/TwoSearches");
    const opts={...options,stable:true,images:"none" as const};
    const actual=await check(browser,target,{...opts,compiler:"bun"});
    assert.equal(actual.discovery?.compiler,"bun");
    assert.equal(actual.replayCheck?.status,"reproduced");
    assert.deepEqual(graph(actual),graph(await explore(fastEngine,target,opts)));
  });
}
