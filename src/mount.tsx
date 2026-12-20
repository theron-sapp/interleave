import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Action, Frame, Model, Observation, Subject, Watch } from "./model.ts";
import { controls, scheduler } from "./schedule.ts";

function nextTask() {
  return new Promise<void>(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function readState(root: HTMLElement, model: Model): Watch {
  const state = model.watch ? model.watch(root) : { text: root.innerText };
  if (!state || typeof state !== "object" || Array.isArray(state) || state instanceof Promise) {
    throw new Error("watch must synchronously return a record.");
  }
  for (const [key, value] of Object.entries(state)) {
    if (value === null || typeof value === "boolean" || typeof value === "string" || Number.isFinite(value)) continue;
    throw new Error("watch must return finite numbers, strings, booleans or null. Check " + key);
  }
  return Object.freeze({ ...state });
}

function test(model: Model, frame: Observation, error: string | null) {
  const checks: Record<string, boolean> = { "Render and events succeed": error === null };
  const coverage: Record<string, boolean> = {};
  const rules: Frame["rules"] = { "Render and events succeed": null };
  for (const [name, predicate] of Object.entries(model.rules ?? {})) {
    if (name in checks) throw new Error("Reserved rule name " + name);
    rules[name] = typeof predicate === "function" ? null : predicate;
    if (error !== null) continue;
    if (typeof predicate === "function") {
      checks[name] = predicate(frame);
    } else {
      const { actual, expected } = predicate;
      if (!Object.hasOwn(frame.state, actual) || !Object.hasOwn(frame.state, expected)) {
        throw new Error("Missing watch value in " + name);
      }
      checks[name] = frame.state[actual] === null || frame.state[actual] === frame.state[expected];
    }
    if (typeof checks[name] !== "boolean") throw new Error("Expected a boolean for " + name);
  }
  for (const [name, predicate] of Object.entries(model.cover ?? {})) {
    coverage[name] = error === null && predicate(frame);
    if (typeof coverage[name] !== "boolean") throw new Error("Expected boolean coverage for " + name);
  }
  return { checks, coverage, rules };
}

/** One live path owns its React root, module closures and pending continuations. */
export async function* transitions({ default: Component, model = {} }: Subject): AsyncGenerator<Frame, void, string> {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = document.createElement("div");
  root.id = "mount";
  document.body.append(root);
  const clock = scheduler(model);
  const react = createRoot(root);
  const history: Action[] = [];
  let error: string | null = null;
  function capture(reason: unknown) {
    error ??= reason instanceof Error ? reason.message || reason.name : String(reason);
  }
  window.addEventListener("error", event => capture(event.error ?? event.message));
  window.addEventListener("unhandledrejection", event => capture(event.reason));
  document.addEventListener("submit", event => event.preventDefault());
  let fire = () => react.render(<Component {...clock.world} />);
  for (let step = 0; ; step++) {
    clock.begin(step);
    try {
      await act(async () => { fire(); });
      await nextTask();
    } catch (reason) {
      capture(reason);
    }
    const pending = clock.pending();
    const available = error !== null ? [] : [...controls(root, model.inputs, model.controlName), ...clock.choices()];
    const choices = available.filter(({ action }) => action.kind === "resume" || (model.allow?.(action, history, root) ?? true))
      .map(item => ({ ...item, action: { ...item.action, label: model.caption?.(item.action) ?? item.action.label } }));
    const state = error !== null ? {} : readState(root, model);
    const verdict = test(model, { root, state, pending, history: [...history] }, error);
    const form = Array.from(root.querySelectorAll("input,textarea,select"), input =>
      input instanceof HTMLInputElement ? [input.value, input.checked] : input instanceof HTMLTextAreaElement ||
        input instanceof HTMLSelectElement ? input.value : null);
    const key = yield {
      name: model.name ?? Component.displayName ?? Component.name ?? "Component",
      state, pending, error, ...verdict,
      choices: choices.map(item => item.action),
      markup: JSON.stringify([root.innerHTML, form])
    };
    const next = choices.find(item => item.action.key === key);
    if (!next) throw new Error("Replay diverged at step " + (step + 1) + " for " + key);
    history.push(next.action);
    fire = next.fire;
  }
}

export async function mount(subject: Subject, keys: string[]) {
  const steps = transitions(subject);
  const frames: Frame[] = [];
  for (let i = 0; i <= keys.length; i++) {
    const next = await steps.next(keys[i - 1]);
    if (next.done) throw new Error("Path ended early.");
    frames.push(next.value);
  }
  return frames;
}
