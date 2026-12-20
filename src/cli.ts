#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { dirname, resolve } from "node:path";
import { run } from "./run.ts";
import { openBrowser } from "./browser.ts";

const usage = `interleave Component.tsx [More.tsx ...] [--against Other.tsx] [--depth 4] [--limit 250]
           [--awaits] [--await-root directory] [--stable] [--replay trace.json | --journey trace.json]
           [--engine browser|dual] [--compiler esbuild|bun] [--images none]
           [--out runs] [--workers=1]

Search uses one browser and one worker. Exit 12 means a violation in either
subject, 2 means inconclusive, 0 means all supplied checks held within bounds.`;

function integer(value: string, name: string, min: number) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min) {
    throw new Error(name + " must be an integer of at least " + min);
  }
  return Number(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(part => typeof part === "string");
}

function readTrace(file: string) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  const replay: unknown = data?.actions;
  const otherTiming: unknown = data?.otherTiming;
  if (data?.version !== 1 || !strings(replay) || (otherTiming !== undefined &&
      (!strings(otherTiming) || otherTiming.length !== replay.length))) throw new Error("Invalid trace file");
  if (data.awaitRoot !== undefined && typeof data.awaitRoot !== "string") throw new Error("Invalid await root");
  return { replay, otherTiming, awaits: data.awaits === true, root: data.awaitRoot as string | undefined };
}

try {
  const string = { type: "string" } as const;
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { engine: string, compiler: string, images: string, depth: string, limit: string, out: string, against: string, replay: string, journey: string, workers: string,
      stable: { type: "boolean" }, awaits: { type: "boolean" }, "await-root": string, help: { type: "boolean", short: "h" } }
  });
  if (values.help) {
    console.log(usage);
  } else {
    if (!positionals.length || (values.against && positionals.length !== 1)) throw new Error(usage);
    if (values.workers && values.workers !== "1") throw new Error("Only --workers=1 is supported.");
    if (values.replay && values.depth) throw new Error("A replay determines its own depth.");
    if (values.replay && values.journey) throw new Error("Choose exact replay or a guided journey.");
    const {engine, compiler, images} = values;
    if (engine !== undefined && engine !== "dual" && engine !== "browser") throw new Error("Choose --engine dual or browser.");
    if (compiler !== undefined && compiler !== "esbuild" && compiler !== "bun") throw new Error("Choose --compiler esbuild or bun.");
    if (compiler && engine !== "dual") throw new Error("Compiler selection requires --engine dual.");
    if (images !== undefined && images !== "none") throw new Error("Use --images none to skip captures.");
    const trace = values.replay ? readTrace(values.replay) : undefined;
    const guide = values.journey ? readTrace(values.journey) : undefined;
    const journey = guide?.replay.filter(key => JSON.parse(key)[0] !== "resume");
    const awaits = Boolean(values.awaits || values["await-root"] || trace?.awaits || journey);
    if (trace && awaits && !trace.awaits) throw new Error("Use --journey to explore a trace recorded without --awaits.");
    const root = trace?.root ?? guide?.root;
    const awaitRoot = values["await-root"] ?? (root ? resolve(dirname(positionals[0]), root) : undefined);
    const depth = integer(values.depth ?? (journey ? "64" : awaits ? "8" : "4"), "depth", 0);
    const limit = integer(values.limit ?? "250", "limit", 1);
    if (trace && trace.replay.length >= limit) throw new Error("Increase --limit to include the full replay.");
    const stable = values.stable || Boolean(trace?.otherTiming);
    const session = await openBrowser();
    const verdicts = new Set<string>();
    try {
      for (const file of positionals) {
        const files = values.against ? [file, values.against] : [file];
        const { results } = await run(files, { depth, limit, replay: trace?.replay, otherTiming: trace?.otherTiming,
          stable, awaits, awaitRoot, journey, engine, compiler, images }, values.out, session);
        for (const result of results) verdicts.add(result.verdict);
      }
    } finally {
      await session.close();
    }
    process.exitCode = verdicts.has("failed") ? 12 : verdicts.has("inconclusive") ? 2 : 0;
  }
} catch (error) {
  console.error("Inconclusive ·", error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
