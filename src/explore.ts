import { basename } from "node:path";
import type { SearchSession } from "./browser.ts";
import type { Action, AwaitSite, Frame, Options, Run, Visit } from "./model.ts";
import { compareTimings, timingRule } from "./stability.ts";

type Prefix = { ancestors: number[]; path: Action[] };

export function violations(node: Visit) {
  return Object.keys(node.checks).filter(name => !node.checks[name]);
}

export function outcome(run: Run) {
  if (run.witness !== null) return "failed";
  if (run.truncated || run.missing.length) return "inconclusive";
  return "passed";
}

export function signature(node: Pick<Visit, "path">) {
  return JSON.stringify(node.path.map(action => action.key));
}

function coverage(sites: AwaitSite[], nodes: Visit[]) {
  const reached = new Set<string>();
  const resumed = new Set<string>();
  const interrupted = new Set<string>();
  const held = new Set<string>();
  const rejected = new Set<string>();
  for (const node of nodes) {
    for (const job of node.pending) {
      if (!job.site) continue;
      reached.add(job.site);
      if (job.phase === "rejected") rejected.add(job.site);
    }
    const action = node.path.at(-1);
    if (action?.site) resumed.add(action.site);
    if (node.parent !== null && (action?.kind === "click" || action?.kind === "fill")) {
      for (const job of nodes[node.parent].pending) {
        if (!job.site) continue;
        interrupted.add(job.site);
        if (job.phase !== "waiting") held.add(job.site);
      }
    }
  }
  return sites.map(site => ({ ...site, reached: reached.has(site.id), resumed: resumed.has(site.id),
    interrupted: interrupted.has(site.id), heldInput: held.has(site.id), rejected: rejected.has(site.id) }));
}

function verify(frames: Frame[], ancestors: number[], records: string[]) {
  for (const [step, id] of ancestors.entries()) {
    if (JSON.stringify(frames[step]) !== records[id]) {
      throw new Error("Non-deterministic replay at step " + step + " (node " + id + "). Check clocks, randomness and external state.");
    }
  }
}

function restrict(choices: Action[], path: Action[], options: Options) {
  if (options.journey) {
    const count = path.filter(item => item.kind !== "resume").length;
    const next = choices.find(a => a.key === options.journey?.[count]);
    const ready = choices.find(a => a.kind === "resume");
    if (!ready) return next ? [next] : [];
    return next && (next.kind === "click" || next.kind === "fill") ? [ready, next] : [ready];
  }
  if (!options.replay) {
    if (!options.awaits) return choices;
    return [...choices.filter(a => a.kind === "resume"), ...choices.filter(a => a.kind !== "resume")];
  }
  const allowed = new Set<string>();
  for (const trace of [options.replay, options.otherTiming]) {
    if (trace && path.every((a, i) => trace[i] === a.key)) allowed.add(trace[path.length]);
  }
  const enabled = choices.filter(action => allowed.has(action.key));
  if (!allowed.size || allowed.size !== enabled.length) throw new Error("Unavailable replay action at step " + (path.length + 1));
  return enabled;
}

/** Break ties at a given depth in favor of paths that let ready continuations run immediately. */
function byFewestPauses(nodes: Visit[]) {
  const pauses: number[] = [];
  for (const node of nodes) {
    const parent = node.parent;
    if (parent === null) {
      pauses.push(0);
      continue;
    }
    const held = node.path.at(-1)?.kind !== "resume" && nodes[parent].choices.some(a => a.kind === "resume");
    pauses.push(pauses[parent] + Number(held));
  }
  return nodes.toSorted((a, b) => a.path.length - b.path.length || pauses[a.id] - pauses[b.id]);
}

export async function explore(browser: SearchSession | { search(file: string, options: Options): Promise<Run> }, file: string, options: Options): Promise<Run> {
  if ("search" in browser) return browser.search(file, options);
  const subject = await browser.subject(file, options);
  const nodes: Visit[] = [];
  const records: string[] = [];
  const queue: Prefix[] = [{ ancestors: [], path: [] }];
  const depth = options.replay?.length ?? options.depth;
  let truncated = false;
  let frontier = 0;
  let initial: Frame | undefined;
  try {
    for (const [id, { ancestors, path }] of queue.entries()) {
      const keys = path.map(item => item.key);
      const frames = subject.advance ? await subject.advance(keys, id, ancestors.at(-1) ?? null) : await subject.replay(keys);
      verify(frames, ancestors, records);
      const current = frames[path.length];
      initial ??= current;
      records.push(JSON.stringify(current));
      const { state, checks, coverage, choices, pending, error } = current;
      const image = options.images === "none" ? "" : await subject.snapshot();
      const node = { id, parent: ancestors.at(-1) ?? null, path, state, checks, coverage, choices, pending, error, image };
      nodes.push(node);
      if (path.length === depth) {
        await subject.release?.(id);
        if (options.journey ? restrict(choices, path, options).length : choices.length) frontier++;
        continue;
      }
      const enabled = restrict(choices, path, options);
      if (!enabled.length) await subject.release?.(id);
      for (const action of enabled) {
        if (queue.length >= options.limit) {
          truncated = true;
          break;
        }
        queue.push({ ancestors: [...ancestors, id], path: [...path, action] });
      }
    }
    if (!initial) throw new Error("No render recorded.");
    const rules = { ...initial.rules };
    if (options.stable && timingRule in rules) throw new Error("Reserved rule name " + timingRule);
    const ranked = options.awaits ? byFewestPauses(nodes) : nodes;
    const timing = options.stable ? compareTimings(ranked) : undefined;
    if (timing) rules[timingRule] = null;
    const witness = ranked.find(node => violations(node).length)?.id ?? null;
    const verifyId = witness ?? nodes.length - 1;
    for (const id of [verifyId, timing?.peers[verifyId]]) {
      if (id === undefined) continue;
      const confirm = queue[id];
      verify(await subject.replay(confirm.path.map(action => action.key)), [...confirm.ancestors, id], records);
    }
    const missing = Object.keys(initial.coverage).filter(key => !nodes.some(node => node.coverage[key]));
    if (options.journey && !nodes.some(n => n.path.filter(a => a.kind !== "resume").length === options.journey?.length &&
      !n.pending.some(job => job.site && job.phase !== "waiting"))) missing.push("Complete guided journey");
    if (timing && !timing.groups) missing.push("Two settled histories with the same actions");
    const awaits = options.awaits ? coverage(subject.sites, nodes) : undefined;
    if (awaits && !awaits.some(site => site.reached)) missing.push("No instrumented await reached");
    if (awaits?.some(site => site.reached && !site.resumed)) missing.push("Some reached awaits never resumed");
    if (awaits && nodes.some(n => !n.error && !n.choices.length && n.pending.some(p => p.site))) {
      missing.push("Blocked await with no modeled completion");
    }
    return { name: initial.name, rules, file: basename(file), nodes, options: { ...options, depth },
      witness, missing, truncated, frontier, timing, awaits, discovery: subject.stats };
  } finally {
    await subject.close();
  }
}
