import type { Action, Pending } from "./model.ts";
import type { Choice } from "./schedule.ts";

type Gate = Pending & { site: string; phase: "waiting" | "fulfilled" | "rejected"; resume?: Choice };

/** Jobs stay blocked on their operand. Only settled operands expose a continuation choice. */
export function interruptions() {
  const active = new Map<number, Gate>();
  const visits = new Map<string, number>();
  let next = 0;
  let step = 0;

  function wait<T>(site: string, operand: T | PromiseLike<T>) {
    const occurrence = (visits.get(site) ?? 0) + 1;
    visits.set(site, occurrence);
    const id = -(++next);
    const label = site.split("/").at(-1) ?? site;
    const gate: Gate = { id, site, label, origin: step, phase: "waiting" };
    active.set(id, gate);
    return new Promise<{ value: Awaited<T> }>((resolve, reject) => {
      function ready(phase: "fulfilled" | "rejected", complete: () => void) {
        gate.phase = phase;
        const action: Action = {
          kind: "resume", key: JSON.stringify(["resume", site, occurrence, phase]),
          label, site, origin: gate.origin, job: id, detail: phase
        };
        gate.resume = { action, fire() { active.delete(id); complete(); } };
      }
      Promise.resolve(operand).then(
        value => ready("fulfilled", () => resolve({ value })),
        reason => ready("rejected", () => reject(reason))
      );
    });
  }

  function iterate<T>(site: string, iterable: AsyncIterable<T> | Iterable<T>) {
    return {
      [Symbol.asyncIterator]() {
        const asyncIterator = Symbol.asyncIterator in Object(iterable);
        const original = asyncIterator
          ? (iterable as AsyncIterable<T>)[Symbol.asyncIterator]()
          : (iterable as Iterable<T>)[Symbol.iterator]();
        async function advance(method: "next" | "return") {
          const entry = method === "next" ? original.next() : original.return?.() ?? { done: true, value: undefined };
          if (asyncIterator) return entry;
          const result = await entry;
          return { done: result.done, value: await result.value };
        }
        async function checked(method: "next" | "return") {
          return (await wait(site, advance(method))).value;
        }
        return {
          next: () => checked("next"),
          ...(original.return ? { return: () => checked("return") } : {})
        };
      }
    };
  }

  return {
    wait, iterate,
    begin(index: number) { step = index; },
    pending(): Pending[] {
      return [...active.values()].map(({id, label, origin, site, phase}) => ({id, label, origin, site, phase}));
    },
    choices(): Choice[] {
      return Array.from(active.values()).flatMap(gate => gate.resume ? [gate.resume] : []);
    }
  };
}
