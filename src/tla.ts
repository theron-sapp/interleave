import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Run, Value } from "./model.ts";
import { observation, timingRule } from "./stability.ts";

const cli = join(createRequire(import.meta.url).resolve("tla/package.json"), "../dist/cli.js");

export function moduleFor(run: Run) {
  const edges = run.nodes.map(() => new Array<number>());
  for (const { id, parent } of run.nodes) {
    if (parent !== null) edges[parent].push(id);
  }
  const targets = edges.map((children, id) => "{" + (children.length ? children.join(", ") : id) + "}");
  const lines = [
    "---- MODULE Interleave ----", "EXTENDS Naturals", "VARIABLE node", "",
    "Targets == <<" + targets.join(", ") + ">>",
    "Init == node = 0", "Next == node' \\in Targets[node + 1]", ""
  ];
  const values = new Map<Value, number>([[null, 0]]);
  function encode(value: Value) {
    if (!values.has(value)) values.set(value, values.size);
    return values.get(value);
  }
  function column(field: string) {
    return "<<" + run.nodes.map(node => encode(node.state[field] ?? null)).join(", ") + ">>[node + 1]";
  }
  const config = ["INIT Init", "NEXT Next"];
  for (const [index, [label, match]] of Object.entries(run.rules).entries()) {
    const name = "Rule" + index;
    config.push("INVARIANT " + name);
    if (label === timingRule && run.timing) {
      const results = run.nodes.map(node => encode(observation(node)));
      const alternatives = run.nodes.map(node => (run.timing?.peers[node.id] ?? node.id) + 1);
      lines.push("Results == <<" + results.join(", ") + ">>",
        "Alternative == <<" + alternatives.join(", ") + ">>[node + 1]",
        name + " == Results[node + 1] = Results[Alternative]");
    } else if (match) {
      lines.push("Actual" + index + " == " + column(match.actual),
        "Expected" + index + " == " + column(match.expected),
        `${name} == Actual${index} = 0 \\/ Actual${index} = Expected${index}`);
    } else {
      const bad = run.nodes.filter(node => node.checks[label] === false).map(node => node.id);
      lines.push(name + " == node \\notin {" + bad.join(", ") + "}");
    }
  }
  return {
    spec: [...lines, "====", ""].join("\n"),
    cfg: config.join("\n") + "\n",
    legend: { values: [...values.keys()], rules: Object.keys(run.rules) }
  };
}

export function crossCheck(run: Run, dir: string) {
  const { spec, cfg, legend } = moduleFor(run);
  writeFileSync(join(dir, "Interleave.tla"), spec);
  writeFileSync(join(dir, "Interleave.cfg"), cfg);
  writeFileSync(join(dir, "legend.json"), JSON.stringify(legend, null, 2));
  const child = spawnSync(process.execPath, [
    "--max-old-space-size=512", cli, "-workers", "1", "-seed", "42", "-fp", "1", "Interleave.tla"
  ], { cwd: dir, timeout: 30000, encoding: "utf8", stdio: "pipe", env: { HOME: dir, TMPDIR: dir } });
  const status = child.status;
  const output = child.stdout + child.stderr + (child.error?.message ?? "");
  writeFileSync(join(dir, "tla.log"), output);
  const expected = run.witness === null ? 0 : 12;
  const count = Number(output.match(/([\d,]+) distinct states? found/)?.[1].replaceAll(",", ""));
  const steps = [...output.matchAll(/^\s*node = (\d+)\s*$/gm)].map(hit => Number(hit[1]));
  const last = run.nodes[steps.at(-1) ?? -1];
  const agrees = run.witness === null
    ? count === run.nodes.length && output.includes("No error has been found")
    : /invariant .*violated/i.test(output) && last && Object.values(last.checks).includes(false) &&
      last.path.length === run.nodes[run.witness].path.length &&
      steps.every((id, i) => run.nodes[id]?.parent === (i ? steps[i - 1] : null));
  if (status !== expected || !agrees) {
    throw new Error("TLA+ cross-check inconclusive. Expected " + expected + ", received " + status + ". See " + join(dir, "tla.log"));
  }
  return { spec, cfg, legend, status, output };
}
