export default function MissingFixture() {
  return <button onClick={() => { void fetch("/unspecified").catch(() => undefined); }}>Try</button>;
}
