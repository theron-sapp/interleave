import type { Action, Visit } from "./model.ts";

export const timingRule = "The same actions settle on the same result";

export function experiment(path: Action[]) {
  const inputs: string[] = [];
  const completions: string[] = [];
  for (const action of path) {
    if (action.kind === "click" || action.kind === "fill") inputs.push(action.key);
    else completions.push(action.key);
  }
  return JSON.stringify([inputs, completions.sort()]);
}

export function observation(node: Pick<Visit, "state">) {
  return JSON.stringify(Object.entries(node.state).sort(([left], [right]) => left.localeCompare(right)));
}

/** Pair settled histories with identical inputs and the same multiset of completions. */
export function compareTimings(nodes: Visit[]) {
  const buckets = new Map<string, Visit[]>();
  const peers: Record<number, number> = {};
  let groups = 0;
  for (const node of nodes) {
    if (node.error !== null || node.pending.length) continue;
    const id = experiment(node.path);
    const group = buckets.get(id) ?? [];
    group.push(node);
    buckets.set(id, group);
  }
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    groups++;
    const first = group[0];
    const result = observation(first);
    const other = group.find(node => observation(node) !== result);
    for (const node of group) {
      const different = observation(node) !== result;
      const peer = different ? first : other ?? (node === first ? group[1] : first);
      peers[node.id] = peer.id;
      node.checks[timingRule] = !other;
    }
  }
  return { peers, groups };
}
