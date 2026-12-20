import { useEffect, useState } from "react";
import { matches, type Model } from "../src/model.ts";

export default function Lookup() {
  const [query, type] = useState("");
  const [result, show] = useState("");

  useEffect(() => {
    show("");
    if (!query) return;
    let current = true;
    const timer = setTimeout(async () => {
      const response = await fetch("/lookup/" + query);
      const value = response.ok ? await response.json() : "Unavailable";
      if (current) show(value);
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  return <label>Find a color
    <input value={query} onChange={event => type(event.target.value)} />
    <output>{result}</output>
  </label>;
}

export const model: Model = {
  inputs: { input: ["blue", "gold"] },
  fetch: {
    "/lookup/blue": { success: { body: "blue" }, unavailable: { status: 503, body: null } },
    "/lookup/gold": { success: { body: "gold" }, unavailable: { status: 503, body: null } }
  },
  watch(root) {
    const display = root.querySelector("output")?.textContent;
    return {
      query: root.querySelector("input")?.value ?? null,
      result: display && display !== "Unavailable" ? display : null,
      unavailable: display === "Unavailable"
    };
  },
  rules: { "The result matches the input": matches("result", "query") },
  cover: {
    "A successful lookup": ({ state }) => state.result !== null,
    "An unavailable lookup": ({ state }) => state.unavailable === true
  }
};
