import type { ComponentType } from "react";

export type Value = string | number | boolean | null;
export type Watch = Record<string, Value>;
export type Outcome<T> = { resolve: T } | { reject: string };
export type World = {
  request<T>(label: string, outcomes: Record<string, Outcome<T>>): Promise<T>;
};
export type Action = {
  key: string;
  kind: "click" | "fill" | "reply" | "timer" | "resume";
  site?: string;
  label: string;
  detail: string;
  job?: number;
  origin?: number;
};
export type Pending = { id: number; label: string; origin: number; site?: string; phase?: "waiting" | "fulfilled" | "rejected" };
export type AwaitSite = {
  id: string; file: string; line: number; column: number; owner: string; kind: "iteration" | "await";
};
export type AwaitCoverage = AwaitSite & {
  reached: boolean; resumed: boolean; interrupted: boolean; heldInput: boolean; rejected: boolean;
};
export type ReplayCheck = {
  status: "reproduced" | "stress-only" | "inconclusive";
  reason: string;
  results: (Pick<Frame, "state" | "checks" | "error"> & { keys: string[] })[];
};
export type Observation = {
  root: HTMLElement;
  state: Readonly<Watch>;
  history: readonly Action[];
  pending: readonly Pending[];
};
export type Predicate = (frame: Observation) => boolean;
export type Match = { actual: string; expected: string };
export type Model = {
  name?: string;
  inputs?: Record<string, readonly string[]>;
  fetch?: Record<string, Record<string, { body: unknown; status?: number }>>;
  watch?: (root: HTMLElement) => Watch;
  rules?: Record<string, Match | Predicate>;
  cover?: Record<string, Predicate>;
  allow?: (action: Action, history: readonly Action[], root: HTMLElement) => boolean;
  controlName?: (element: HTMLElement) => string | undefined;
  caption?: (action: Action) => string;
};

/** Once the UI displays a non-null value it must agree with the requested value. */
export function matches(actual: string, expected: string): Match {
  return { actual, expected };
}

export type Subject = { default: ComponentType<World>; model?: Model };
export type Frame = {
  name: string;
  state: Watch;
  pending: Pending[];
  choices: Action[];
  rules: Record<string, Match | null>;
  checks: Record<string, boolean>;
  coverage: Record<string, boolean>;
  error: string | null;
  markup: string;
};
export type Visit = Omit<Frame, "markup" | "name" | "rules"> & {
  id: number;
  parent: number | null;
  path: Action[];
  image: string;
};
export type Discovery = {
  engine: "vm" | "browser";
  compiler: "esbuild" | "bun";
  searchMs?: number;
  confirmMs?: number;
  compileMs?: number;
  paths?: number;
  events?: number;
  reused?: number;
  fallback?: string;
  restrictedProcess?: boolean;
  networkPermission?: boolean;
};

export type Options = {
  engine?: "dual" | "browser" | "vm";
  compiler?: "esbuild" | "bun";
  images?: "none";
  depth: number; limit: number; replay?: string[]; otherTiming?: string[]; stable?: boolean;
  awaits?: boolean; awaitRoot?: string; journey?: string[];
};
export type Run = {
  file: string;
  name: string;
  rules: Frame["rules"];
  nodes: Visit[];
  options: Options;
  witness: number | null;
  missing: string[];
  truncated: boolean;
  frontier: number;
  timing?: { peers: Record<number, number>; groups: number };
  awaits?: AwaitCoverage[];
  replayCheck?: ReplayCheck;
  discovery?: Discovery;
};
