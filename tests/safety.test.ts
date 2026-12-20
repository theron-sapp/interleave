import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { openBrowser } from "../src/browser.ts";
import { explore } from "../src/explore.ts";
import { fastEngine } from "../src/fast.ts";

const cli = resolve(import.meta.dirname, "../src/cli.ts");
const file = resolve(import.meta.dirname, "../examples/TwoSearches.tsx");
const scratch = () => mkdtempSync(join(tmpdir(), "interleave-safety-"));

function invoke(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args, "--workers=1"], {
    cwd, encoding: "utf8", timeout: 45000, env: { ...process.env, DEBUG: "pw:browser" }
  });
}

test("doctor is read-only, works without a subject and never starts Chromium", () => {
  const dir = scratch();
  const result = invoke(dir, "--doctor");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Chromium/);
  assert.match(result.stdout, /--no-browser/);
  assert.match(result.stdout, /trusted/i);
  assert.doesNotMatch(result.stderr, /<launching>/);
  assert.deepEqual(readdirSync(dir), []);
});

test("explicit browser-free mode cannot fall back, take screenshots or claim confirmation", () => {
  const dir = scratch();
  const result = invoke(dir, file, "--no-browser", "--awaits");
  assert.equal(result.status, 12, result.stderr);
  assert.doesNotMatch(result.stderr, /<launching>/);
  assert.match(result.stdout, /VM only/);
  assert.doesNotMatch(result.stdout, /Chromium replay/);
  const run = result.stdout.match(/Run directory (.+)/)![1];
  const graph = JSON.parse(readFileSync(join(run, "original/graph.json"), "utf8"));
  assert.equal(graph.options.engine, "vm");
  assert.equal(graph.discovery.engine, "vm");
  assert.equal(graph.discovery.restrictedProcess, true);
  assert.equal(graph.replayCheck, undefined);
  assert.ok(graph.images.every((image: string) => !image));
  assert.match(readFileSync(join(run, "index.html"), "utf8"), /VM only/);
  const pass = invoke(dir, resolve(import.meta.dirname, "../examples/Counter.tsx"), "--engine", "vm", "--depth", "1");
  assert.equal(pass.status, 0, pass.stderr);
  assert.doesNotMatch(pass.stderr, /<launching>/);
  const conflict = invoke(dir, file, "--engine", "dual", "--no-browser");
  assert.equal(conflict.status, 2);
  assert.doesNotMatch(conflict.stderr, /<launching>/);
});

test("a real headless launch requests the sandbox and cleans up its temporary profile", () => {
  const result = invoke(scratch(), file, "--depth", "0");
  assert.equal(result.status, 2, result.stderr);
  const launches = result.stderr.split("\n").filter(line => line.includes("<launching>"));
  assert.equal(launches.length, 1);
  assert.match(launches[0], /--headless/);
  assert.doesNotMatch(launches[0], /--no-sandbox\b/);
  const profile = launches[0].match(/--user-data-dir=(.+?) --/)?.[1];
  assert.ok(profile?.includes("playwright"));
  assert.equal(existsSync(profile!), false);
});

test("neither renderer contacts a local HTTP or WebSocket canary", async () => {
  let connections = 0;
  const server = createServer((_req, res) => { res.end("unexpected"); });
  server.on("connection", socket => { connections++; socket.destroy(); });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const host = "127.0.0.1:" + address.port;
    const demo = join(scratch(), "Offline.tsx");
    writeFileSync(demo, `
      export default function Offline() {
        return <button onClick={event => {
          event.currentTarget.textContent = "Attempted";
          const target = "http://${host}/fixture";
          void fetch(target).then(r => r.json()).then(body => document.querySelector("button").textContent = body.label);
          const image = new Image();
          image.src = target + "/image";
          try { new WebSocket("ws://${host}/updates"); } catch {}
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", target + "/xhr");
            xhr.onerror = () => {};
            xhr.send();
          } catch {}
        }}>Start</button>
      }
      export const model = {
        allow: (a, history) => a.kind === "reply" || history.length === 0,
        fetch: { "http://${host}/fixture": { ok: { body: { label: "Local reply" } } } }
      };`);
    const browser = await openBrowser();
    try {
      for (const engine of [browser, fastEngine]) {
        const run = await explore(engine, demo, { depth: 2, limit: 5, images: "none" });
        assert.deepEqual(run.nodes.map(node => node.state.text), ["Start","Attempted","Local reply"]);
        assert.equal(run.witness, null);
      }
    } finally { await browser.close(); }
    assert.equal(connections, 0);
  } finally { server.close(); }
});
