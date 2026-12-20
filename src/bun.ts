import { childEnvironment } from "./environment.ts";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import type { Options, AwaitSite } from "./model.ts";

/** Bun compiles the discovery program only. Node owns the search and Chromium verifier. */
export async function bunBundle(file: string, options: Options): Promise<{code: string; sites: AwaitSite[]}> {
  const request = {file: resolve(file), root: options.awaitRoot && resolve(options.awaitRoot), awaits: options.awaits};
  const output = await new Promise<string>((complete, reject) => {
    const child = execFile("bun", ["--no-env-file", "--no-install", resolve(import.meta.dirname, "bun-build.mjs"), "--workers=1"], {
      encoding: "utf8", maxBuffer: 80 * 1024 * 1024, timeout: 30000,
      env: {...childEnvironment(), GOMAXPROCS:"1", BUN_JSC_numberOfGCMarkers:"1",
        BUN_JSC_numberOfDFGCompilerThreads:"1", BUN_JSC_numberOfFTLCompilerThreads:"1", BUN_CONFIG_MAX_THREADS:"1"}
    }, (error, stdout) => error ? reject(error) : complete(stdout));
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.stdin?.end(JSON.stringify(request));
  });
  return JSON.parse(output);
}
