import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import { bundle } from "./browser.ts";
import { bunBundle } from "./bun.ts";
import type { Options, Run } from "./model.ts";

/** Keep compilation and report writing outside the renderer. Send the program over stdin. */
async function search(file: string, options: Options): Promise<Run> {
  const start = performance.now();
  const {code, sites} = options.compiler === "bun" ? await bunBundle(file, options) : await bundle(file, options, true);
  const compileMs = Math.round(performance.now() - start);
  const root = resolve(import.meta.dirname, "..");
  const modules = resolve(root, "node_modules");
  const allowed = new Set([import.meta.dirname, resolve(root, "package.json"), modules, realpathSync(modules)]);
  const args = [
    "--permission", "--max-old-space-size=512", "--v8-pool-size=1",
    ...[...allowed].map(dir => "--allow-fs-read=" + dir),
    resolve(import.meta.dirname, "fast-worker.ts"), "--workers=1"
  ];
  const output = await new Promise<string>((complete, reject) => {
    const worker = execFile(process.execPath, args, {
      cwd: root, env: {TZ: process.env.TZ, SystemRoot: process.env.SystemRoot, LANG: process.env.LANG},
      encoding: "utf8", timeout: 120000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024
    }, (error, stdout, stderr) => {
      if (!error) return complete(stdout);
      const message = stderr.split("\n").find(line => /^\w*Error/.test(line));
      reject(new Error("Restricted VM did not finish. " + (message?.slice(0,240) ?? error.code ?? "Worker stopped.")));
    });
    worker.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      /** An early exit can close stdin before Node reports the actual startup error on stderr. */
      if (error.code !== "EPIPE") reject(error);
    });
    worker.stdin?.end(JSON.stringify({ code, sites, file: basename(file), compileMs, options }));
  });
  const run: Run = JSON.parse(output);
  if (run.discovery?.restrictedProcess !== true || run.file !== basename(file) || !Array.isArray(run.nodes)) {
    throw new Error("Invalid VM search result.");
  }
  return run;
}

export const fastEngine = { search };
