export default function Broken() {
  return <button onClick={() => { throw new Error("Synthetic handler error"); }}>Fail</button>;
}
