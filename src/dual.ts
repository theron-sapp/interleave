import type { BrowserSession } from "./browser.ts";
import { confirm } from "./confirm.ts";
import { explore, violations } from "./explore.ts";
import { timingRule } from "./stability.ts";
import type { Options, Run } from "./model.ts";

/** VM-only verdicts describe the simulation. Dual runs require Chromium evidence. */
export async function check(browser: BrowserSession | undefined, file: string, options: Options): Promise<Run> {
  const started = performance.now();
  if (options.engine === "vm") {
    const { fastEngine } = await import("./fast.ts");
    const result = await explore(fastEngine, file, {...options, images: "none"});
    result.discovery!.searchMs = Math.round(performance.now() - started);
    return result;
  }
  if (!browser) throw new Error("A browser session is required for this engine.");
  let fallback: string | undefined;
  if (options.engine === "dual") {
    /** Stage the clean bundle during discovery. No component code runs there until replay. */
    const staged = browser.subject(file).then(subject => ({ subject }), error => ({ error }));
    let consumed = false;
    try {
      const { fastEngine } = await import("./fast.ts");
      const candidate = await explore(fastEngine, file, options);
      const stats = candidate.discovery!;
      stats.searchMs = Math.round(performance.now() - started);
      if (candidate.witness === null) fallback = "No VM failure. Checking the full scope in Chromium.";
      else if (candidate.missing.length || candidate.truncated) fallback = "Incomplete VM search.";
      else if (candidate.nodes.some(node => node.error !== null)) fallback = "VM reported a runtime error.";
      else {
        const verify = performance.now();
        const prepared = await staged;
        if ("error" in prepared) throw prepared.error;
        consumed = true;
        candidate.replayCheck = await confirm(browser, file, candidate, prepared.subject);
        stats.confirmMs = Math.round(performance.now() - verify);
        const rules = new Set(candidate.nodes.flatMap(violations));
        if (candidate.replayCheck?.status === "reproduced") {
          if (candidate.replayCheck.results.length === 2) rules.delete(timingRule);
          for (const result of candidate.replayCheck.results) {
            for (const [name, holds] of Object.entries(result.checks)) if (!holds) rules.delete(name);
          }
        }
        if (candidate.replayCheck?.status !== "reproduced") fallback = "Chromium could not confirm the VM failure.";
        else if (rules.size) fallback = "A further rule needs a Chromium search.";
        else return candidate;
      }
    } catch (error) {
      if (options.compiler === "bun" && (error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error("Bun was requested but is unavailable. Install Bun or choose --compiler esbuild.");
      }
      fallback = "VM unavailable. " + String(error).split("\n")[0].slice(0,220);
    } finally {
      if (!consumed) {
        const prepared = await staged;
        if ("subject" in prepared) await prepared.subject.close();
      }
    }
  }
  const run = await explore(browser, file, options);
  const verify = performance.now();
  run.replayCheck = await confirm(browser, file, run);
  if (fallback) {
    run.discovery = {engine: "browser", compiler: "esbuild", fallback,
      searchMs: Math.round(verify - started), confirmMs: Math.round(performance.now() - verify)};
  }
  return run;
}
