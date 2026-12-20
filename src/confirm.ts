import type { BrowserSession } from "./browser.ts";
import type { Frame, Run, Visit, ReplayCheck } from "./model.ts";
import { observation, timingRule } from "./stability.ts";

/** Replay the same external events twice without injected promises or synthetic resume steps. */
export async function confirm(browser: BrowserSession, file: string, run: Run,
  ready?: Awaited<ReturnType<BrowserSession["subject"]>>): Promise<ReplayCheck | undefined> {
  if ((!run.awaits && run.options.engine !== "dual") || run.witness === null) return;
  const failed = run.nodes[run.witness];
  const peer = run.timing && failed.checks[timingRule] === false ? run.nodes[run.timing.peers[failed.id]] : undefined;
  const tests = peer ? [failed, peer] : [failed];
  const traces = tests.map(n => n.path.filter(a => a.kind !== "resume").map(a => a.key));
  const subject = ready ?? await browser.subject(file);
  const results: ReplayCheck["results"] = [];
  try {
    const last: Frame[] = [];
    for (const keys of traces) {
      const frames = await subject.replay(keys);
      if (JSON.stringify(await subject.replay(keys)) !== JSON.stringify(frames)) {
        return { status: "inconclusive", reason: "Uninstrumented replay diverged.", results };
      }
      const frame = frames[keys.length];
      if (run.discovery?.engine === "vm" && run.options.images !== "none") {
        tests[last.length].image = await subject.snapshot();
      }
      last.push(frame);
      results.push({ keys, state: frame.state, checks: frame.checks, error: frame.error });
    }
    const blocked = peer && last.some(f => f.pending.length || f.error !== null);
    if (blocked) return { status: "inconclusive", reason: "A comparison path did not settle cleanly.", results };
    const sameFailure = peer
      ? observation(last[0]) !== observation(last[1]) && tests.every((n, i) => observation(n) === observation(last[i]))
      : sameRule(failed, last[0]) && (run.discovery?.engine !== "vm" || observation(failed) === observation(last[0]));
    return sameFailure
      ? { status: "reproduced", reason: "The shortest failure repeated without injected pauses.", results }
      : { status: "stress-only", reason: "The shortest failure did not repeat without injected pauses.", results };
  } catch (error) {
    return { status: "inconclusive",
      reason: error instanceof Error ? error.message.split("\n")[0] : "Uninstrumented replay failed.", results };
  } finally {
    await subject.close();
  }
}

function sameRule(node: Visit, actual: Frame) {
  return node.error === actual.error && Object.entries(node.checks).some(([name, held]) =>
    !held && actual.checks[name] === false);
}
