import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { openBrowser, type BrowserSession } from "./browser.ts";
import { outcome, signature, violations } from "./explore.ts";
import type { Options, Run, Visit } from "./model.ts";
import { crossCheck } from "./tla.ts";
import { check } from "./dual.ts";

const template = (name: string) => readFileSync(join(import.meta.dirname, "../report", name), "utf8");

function print(run: Run) {
  const { file, nodes, witness, options, frontier } = run;
  console.log("\n" + file, "·", outcome(run).toUpperCase(), options.replay ? "· trace replay" : "",
    "·", nodes.length, "prefixes · depth", options.depth, "·", frontier, "open at depth bound");
  console.log("  TLA+ agrees on the recorded graph ·", Object.keys(run.rules).length, "rules");
  if (run.timing) console.log("  Comparable groups of settled histories ·", run.timing.groups);
  if (run.discovery) {
    const d = run.discovery;
    if (options.engine === "vm") {
      console.log("  VM only ·", d.compiler, "·", d.searchMs, "ms · unconfirmed, no browser was launched.");
    } else console.log("  Discovery ·", d.engine, d.compiler, "·", d.searchMs, "ms · Chromium replay", d.confirmMs, "ms");
    if (d.fallback) console.log("  Browser fallback ·", d.fallback);
  }
  if (run.awaits) {
    const sites = run.awaits;
    console.log("  Await stress test ·", sites.length, "sites found ·", sites.filter(s => s.reached).length, "reached ·",
      sites.filter(s => s.resumed).length, "resumed ·", sites.filter(s => s.interrupted).length, "with intervening input");
  }
  if (run.replayCheck) console.log("  Uninstrumented replay ·", run.replayCheck.status, "·", run.replayCheck.reason);
  if (Object.keys(run.rules).length === 1) console.log("  Only render and event errors were checked. Add rules or use --stable.");
  if (run.truncated) console.log("  Node limit hit. Search incomplete.");
  if (run.missing.length) console.log("  Unreached goals:", run.missing.join(", "));
  if (witness === null) return;
  const end = nodes[witness];
  console.log("  Shortest failure ·", violations(end).join(", "), end.error ?? "");
  let next: Visit | undefined = end;
  const steps = [];
  while (next) {
    const action = next.path.at(-1);
    const label = action ? [action.kind, action.label, action.kind === "reply" || action.kind === "resume" ? action.detail : ""].join(" ").trim() : "mount";
    steps.unshift("   " + next.path.length + "  " + label.padEnd(26) + " " + JSON.stringify(next.state));
    next = next.parent === null ? undefined : nodes[next.parent];
  }
  console.log(steps.join("\n"));
  const other = run.timing && nodes[run.timing.peers[witness]];
  if (other) console.log("  Other timing ·", other.path.map(a => a.kind + " " + a.label).join(" → "), JSON.stringify(other.state));
}

export function pack(run: Run) {
  const { nodes, ...rest } = run;
  const images = [...new Set(nodes.map(node => node.image))];
  return {
    ...rest, verdict: outcome(run), images,
    nodes: nodes.map(({ image, ...node }) => ({ ...node, image: images.indexOf(image) }))
  };
}

function save(run: Run, dir: string) {
  mkdirSync(dir);
  const { output, ...proof } = crossCheck(run, dir);
  const data = { ...pack(run), proof };
  const target = run.nodes[run.witness ?? Number(Object.keys(run.timing?.peers ?? {})[0] ?? run.nodes.length - 1)];
  const other = run.timing && run.nodes[run.timing.peers[target.id]];
  const trace = { version: 1, actions: target.path.map(a => a.key), otherTiming: other?.path.map(a => a.key),
    awaits: run.options.awaits || undefined, awaitRoot: run.options.awaitRoot };
  if (run.awaits) writeFileSync(join(dir, "awaits.json"), JSON.stringify(run.awaits, null, 2));
  if (run.replayCheck) writeFileSync(join(dir, "replay-check.json"), JSON.stringify(run.replayCheck, null, 2));
  writeFileSync(join(dir, "trace.json"), JSON.stringify(trace, null, 2));
  writeFileSync(join(dir, "graph.json"), JSON.stringify(data));
  print(run);
  return data;
}

export async function run(files: string[], options: Options, out?: string, session?: BrowserSession) {
  const base = resolve(out ?? "runs");
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(base, "check-"));
  console.log("Run directory", dir);
  const browser = options.engine === "vm" ? undefined : session ?? await openBrowser();
  const results = [];
  try {
    for (const file of files) {
      const result = await check(browser, file, options);
      if (options.awaitRoot) result.options.awaitRoot = relative(dirname(resolve(file)), resolve(options.awaitRoot)) || ".";
      results.push(save(result, join(dir, results.length ? "candidate" : "original")));
    }
  } finally {
    if (!session) await browser?.close();
  }
  const [original, candidate] = results;
  if (candidate) {
    const paths = new Set(candidate.nodes.map(signature));
    const same = original.nodes.filter(node => paths.has(signature(node))).length;
    console.log("\nShared histories", same, "· original only", original.nodes.length - same,
      "· candidate only", candidate.nodes.length - same);
    if (JSON.stringify(original.rules) !== JSON.stringify(candidate.rules)) {
      console.log("Rule definitions differ. Inspect each result individually.");
    }
  }
  const json = JSON.stringify(results).replaceAll("<", "\\u003c");
  const html = template("report.html").replace("/*STYLE*/", () => template("report.css"))
    .replace("/*APP*/", () => template("report.js")).replace("/*DATA*/", () => json);
  const report = join(dir, "index.html");
  writeFileSync(report, html);
  console.log("Report", report);
  return { dir, results };
}
