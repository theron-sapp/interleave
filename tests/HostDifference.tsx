import type { Model } from "../src/model.ts";

/** Layout-dependent checks must be repeated in a browser before reporting a pass or a failure. */
export default function HostDifference() {
  return <output style={{ display: "block", width: 120 }}>Ready</output>;
}

export const model: Model = {
  watch: root => ({ width: root.querySelector("output")!.getBoundingClientRect().width }),
  rules: { "Layout has width": ({ state }) => state.width === 120 }
};
