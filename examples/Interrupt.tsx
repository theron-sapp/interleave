import { useState } from "react";

export default function Interrupt() {
  const [value, show] = useState("Initial");
  const [started, start] = useState(false);
  const [edited, edit] = useState(false);

  async function load() {
    start(true);
    const copy = await Promise.resolve("Remote");
    show(copy);
  }

  return <section style={{ padding: 20, fontSize: 24 }}>
    <h3>{value}</h3>
    <button disabled={started} onClick={load}>Load</button>
    <button disabled={!started || edited} onClick={() => { edit(true); show("Local"); }}>Edit</button>
  </section>;
}
