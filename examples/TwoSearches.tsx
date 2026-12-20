import type { Model } from "../src/model.ts";
import { model as fares } from "./Board.tsx";
export { default } from "./FarePicker.tsx";

/** Explore both destinations and every response order for up to two searches. */
export const model: Model = {
  ...fares,
  allow: (action, history) => action.kind !== "click" || history.filter(a => a.kind === "click").length < 2
};
