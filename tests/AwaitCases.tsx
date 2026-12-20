import { useState } from "react";
import type { World, Model } from "../src/model.ts";
import { readResult } from "./awaitHelper.ts";

export default function AwaitCases({request}: World) {
  const [started,start]=useState(false);
  const [answer,show]=useState("");
  async function run() {
    start(true);
    const outputs: string[] = [];
    try {
      const value = await (await readResult(() => request<string>("Pick", {
        ok: {resolve:"ok"}, failed:{reject:"refused"}
      }))).toUpperCase();
      for await (const item of [Promise.resolve(value), "two"]) outputs.push(item);
    } catch(error) {
      outputs.push(error instanceof Error ? error.message : "unknown");
    } finally {
      outputs.push(await Promise.resolve("finally"));
      show(outputs.join("/"));
    }
  }
  return <><button disabled={started} onClick={run}>Run</button><output>{answer}</output></>;
}
export const model: Model = {
  watch: root => ({ answer:root.querySelector("output")?.textContent ?? "" }),
  cover: { ok:({state})=>state.answer==="OK/two/finally", refused:({state})=>state.answer==="refused/finally" }
};
