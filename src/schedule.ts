import type { Action, Model, Outcome, Pending, World } from "./model.ts";
import { interruptions } from "./interrupt.ts";

export type Choice = { action: Action; fire: () => void };
type Job = Pending & { due?: number; choices: Choice[] };

export function scheduler(model: Model) {
  const browser: Window = window;
  const jobs = new Map<number, Job>();
  const gates = interruptions();
  Object.assign(globalThis, { __interleaveClock: gates });
  let nextId = 0;
  let step = 0;
  let time = 0;
  let gap = "";
  function unsupported(message: string): never {
    gap = message;
    throw new Error(message);
  }

  function request<T>(label: string, outcomes: Record<string, Outcome<T>>) {
    if (!Object.keys(outcomes).length) unsupported("A request needs at least one outcome.");
    const id = ++nextId;
    const origin = step;
    return new Promise<T>((resolve, reject) => {
      const choices = Object.entries(outcomes).map(([detail, result]): Choice => ({
        action: { kind: "reply", key: JSON.stringify(["reply", id, label, detail]), label, detail, job: id, origin },
        fire() {
          jobs.delete(id);
          if ("reject" in result) reject(new Error(result.reject));
          else resolve(result.resolve);
        }
      }));
      jobs.set(id, { id, label, origin, choices });
    });
  }

  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (init?.signal || input instanceof Request) {
      unsupported("Model cancellable fetches and Request objects explicitly with the request prop.");
    }
    const fixtures = model.fetch?.[url];
    if (method !== "GET" || !fixtures) unsupported("Provide an exact GET fixture in model.fetch for " + url);
    const options = Object.entries(fixtures).map(([key, { body, status }]) =>
      [key, { resolve: Response.json(body, { status: status ?? 200 }) }]);
    return request<Response>(url, Object.fromEntries(options));
  };

  browser.setTimeout = (handler: TimerHandler, ms = 0, ...args: unknown[]) => {
    if (typeof handler !== "function") return unsupported("Only function timers are supported.");
    const id = ++nextId;
    const origin = step;
    const delay = Math.max(0, Number(ms) || 0);
    if (!Number.isFinite(delay)) return unsupported("A finite timer delay is required.");
    const due = time + delay;
    const label = due + " ms";
    const action: Action = { key: JSON.stringify(["timer", id, delay]), kind: "timer", label, detail: "Fire timer", job: id, origin };
    jobs.set(id, { id, origin, label, due, choices: [{ action, fire() {
      jobs.delete(id);
      time = due;
      handler(...args);
    } }] });
    return id;
  };
  browser.clearTimeout = (id) => { if (id !== undefined && jobs.get(id)?.due !== undefined) jobs.delete(id); };
  browser.setInterval = () => unsupported("Use finite setTimeout steps instead of setInterval.");
  window.requestAnimationFrame = () => unsupported("Animation frames are outside this model.");

  return {
    world: { request } satisfies World,
    begin(index: number) { step = index; gates.begin(index); },
    pending(): Pending[] {
      if (gap) throw new Error(gap);
      return [...Array.from(jobs.values(), ({ id, label, origin }) => ({ id, label, origin })), ...gates.pending()];
    },
    choices(): Choice[] {
      const pending = [...jobs.values()];
      const timers = pending.filter(job => job.due !== undefined);
      const first = timers.sort((a, b) => (a.due ?? 0) - (b.due ?? 0))[0];
      return [...gates.choices(), ...pending.filter(job => job.due === undefined || job === first).flatMap(job => job.choices)];
    }
  };
}

function enabled(element: HTMLElement) {
  return !element.matches(":disabled, [aria-disabled=true]") && !element.closest("[inert], [hidden]") &&
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    getComputedStyle(element).pointerEvents !== "none";
}

export function controls(root: HTMLElement, inputs: Model["inputs"], controlName?: Model["controlName"]): Choice[] {
  const choices: Choice[] = [];
  const counts = new Map<string, number>();
  for (const button of root.querySelectorAll<HTMLElement>('button,[role="button"],input[type=button],input[type=checkbox],input[type=radio]')) {
    const label = controlName?.(button) || button.getAttribute("aria-label") || button.innerText?.trim() ||
      (button instanceof HTMLInputElement && (button.labels?.[0]?.innerText || button.value)) || "Button";
    const occurrence = (counts.get(label) ?? 0) + 1;
    counts.set(label, occurrence);
    if (!enabled(button)) continue;
    const key = JSON.stringify(["click", label, occurrence]);
    choices.push({ action: { key, kind: "click", label, detail: "Click" }, fire: () => button.click() });
  }
  for (const [selector, values] of Object.entries(inputs ?? {})) {
    const found = root.querySelectorAll(selector);
    if (found.length > 1) throw new Error("Ambiguous input selector " + selector);
    const input = found.item(0);
    if (!input) continue;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
      throw new Error("Expected an input or textarea for " + selector);
    }
    if (input.readOnly || !enabled(input)) continue;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (!setter) throw new Error("No value setter for " + selector);
    for (const label of new Set(values)) {
      if (label === input.value) continue;
      const key = JSON.stringify(["fill", selector, label]);
      choices.push({ action: { key, kind: "fill", label, detail: selector }, fire() {
        setter.call(input, label);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } });
    }
  }
  return choices;
}
