import { Script } from "node:vm";
import { Window } from "happy-dom";
import { explore } from "./explore.ts";
import { within } from "./timeout.ts";
import type { AwaitSite, Discovery, Frame, Options } from "./model.ts";

type Request = { file: string; code: string; sites: AwaitSite[]; options: Options; compileMs: number };
const permissions = process.permission;
const net = process.allowedNodeEnvironmentFlags.has("--allow-net");
if (!permissions || permissions.has("fs.write") || permissions.has("child") || permissions.has("worker") ||
    (net && permissions.has("net"))) {
  throw new Error("Restricted worker permissions are required.");
}

type Path = {
  win: Window;
  steps: AsyncGenerator<Frame, void, string>;
  frames: Frame[];
};

/** React's test act and the scheduler need a task boundary outside the virtual timer queue. */
class TaskChannel {
  port1 = { onmessage: null as (() => void) | null, close() {} };
  port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.()), close() {} };
}

function deny(): never {
  throw new Error("External I/O is outside the fast model.");
}

/** Happy DOM omits blockification of inline items in flex and grid containers. */
function blockifyItems(win: Window) {
  const style = win.getComputedStyle.bind(win);
  win.getComputedStyle = element => {
    const computed = style(element);
    const parent = element.parentElement;
    if (!parent || !["", "inline", "inline-block"].includes(computed.display)) return computed;
    if (!["flex", "inline-flex", "grid", "inline-grid"].includes(style(parent).display)) return computed;
    if (computed.position === "absolute" || computed.position === "fixed") return computed;
    return new Proxy(computed, {
      get(target, key) {
        if (key === "display") return "block";
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  };
}

function createPath(program: Script): Path {
  const win = new Window({
    url: "https://interleave.invalid/",
    settings: {
      disableJavaScriptFileLoading: true, enableJavaScriptEvaluation: false,
      enableCSSFileLoading: false, enableImageFileLoading: false, enableIframePageLoading: false,
      navigation: { disableMainFrameNavigation: true, disableChildFrameNavigation: true, disableChildPageNavigation: true },
      fetch: { interceptor: { beforeAsyncRequest: deny, beforeSyncRequest: deny } }
    }
  });
  blockifyItems(win);
  win.console.timeStamp = () => {};
  Object.assign(win, { AbortSignal, AbortController, structuredClone, MessageChannel: TaskChannel, WebSocket: deny, EventSource: deny, fetch: deny });
  try {
    const steps = program.runInContext(win, { timeout: 5000 });
    return { win, steps, frames: [] };
  } catch (error) {
    void win.happyDOM.close();
    throw error;
  }
}

function fastSubject({code, sites, compileMs, options}: Request) {
  const compiler = options.compiler ?? "esbuild";
  const program = new Script(code, {filename: "interleave-fast.js"});
  const stats = { engine: "vm", compiler, compileMs,
    restrictedProcess: true, networkPermission: net,
    paths: 0, events: 0, reused: 0 } satisfies Discovery;
  const live = new Map<number, Path>();
  const maxLive = 12;
  let rejection = false;
  function onRejection() { rejection = true; }
  process.on("unhandledRejection", onRejection);
  async function release(id: number) {
    const path = live.get(id);
    if (path) {
      live.delete(id);
      await path.win.happyDOM.close();
    }
  }

  /** Consume a live parent exactly once. Siblings and evicted parents always start from mount. */
  async function advance(keys: string[], id: number, parent: number | null) {
    let path = parent === null ? undefined : live.get(parent);
    if (path && parent !== null) {
      live.delete(parent);
      stats.reused++;
    } else {
      if (live.size >= maxLive) await release([...live.keys()].at(-1)!);
      path = createPath(program);
      stats.paths++;
    }
    live.set(id, path);
    for (let i = path.frames.length; i <= keys.length; i++) {
      const next = await within(path.steps.next(keys[i-1]), 10);
      if (rejection) throw new Error("Unhandled promise rejection in the VM search.");
      if (next.done) throw new Error("Unexpected end of path.");
      if (i) stats.events++;
      path.frames.push(structuredClone(next.value));
    }
    return path.frames;
  }

  return {
    stats, sites, advance, release,
    async replay(keys: string[]) {
      try { return await advance(keys, -1, null); }
      finally { await release(-1); }
    },
    async close() {
      try { for (const id of live.keys()) await release(id); }
      finally { process.off("unhandledRejection", onRejection); }
    },
    async snapshot() { return ""; }
  };
}

let input = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) input += chunk;
const request: Request = JSON.parse(input);
const result = await explore({ subject: async () => fastSubject(request) }, request.file, request.options);
process.stdout.write(JSON.stringify(result));
