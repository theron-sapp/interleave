import { useState } from "react";
import type { Model } from "../src/model.ts";

export default function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>Count {count}</button>;
}

export const model: Model = {
  watch: root => ({ count: Number(root.innerText.split(" ")[1]) }),
  rules: { "Count stays below three": ({ state }) => Number(state.count) < 3 }
};
