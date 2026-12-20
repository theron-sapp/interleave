# Interleave

A bounded model checker for React TSX. Give it a component and a depth. It explores enabled actions with React, returns a shortest failing history and can verify the result in Chromium. The HTML report lets you replay the history, change one event, inspect screenshots and compare a repair.

Inspired by [TLA-ts](https://github.com/aidenybai/tla-ts). Interleave runs React itself and uses the pinned `tla` executable to check a finite TLA+ graph of what React did. The distinction matters when interpreting a green result.

## Before you run it

**Use only trusted code and synthetic data.** Interleave executes the component, imported modules and test harness. [What it does on your computer](SECURITY.md) covers every mode, process, file, network control and cleanup limit.

| Mode | Browser behavior | Result |
| --- | --- | --- |
| `--doctor` | No browser, no component, no report | Read-only local setup information |
| `--engine browser` (default) | Temporary, headless Chromium or Chrome | Browser search with per-step images |
| `--engine dual` | Restricted Node discovery and a separate headless browser | Confirmation or a full browser search |
| `--no-browser` or `--engine vm` | Restricted Node process only, even on failure | Unconfirmed model results without screenshots |

Interleave never attaches to your existing browser. It requests Chromium sandboxing and stops if the browser cannot start. It does not install a browser automatically. Reports remain on disk in `runs/` or your chosen `--out` folder. They can contain sensitive values. Use `--images none` to skip image capture while retaining browser verification.

## Start without a browser

Use Node 22.18 or newer with native TypeScript stripping. You can inspect the setup before installing dependencies.

```sh
git clone https://github.com/theron-sapp/interleave.git
cd interleave
node src/cli.ts --doctor
npm ci --ignore-scripts --no-audit --no-fund
npm run vm -- examples/TwoSearches.tsx --awaits --workers=1
```

This example intentionally exits **12**. It finds a stale fare in a simulated DOM. The CLI and HTML report mark VM-only results as unconfirmed. A clean run means only that the model's supplied checks held within its bounds. Recheck failures and layout-sensitive behavior with a browser when possible. Use `npm run doctor` to inspect the installed setup later.

## Try the two races in Chromium

With the dependencies installed and Chrome or the matching Playwright Chromium available, run the following command.

```sh
npm run demo -- --workers=1
```

If neither browser is installed, the optional local download is `npx playwright-core install chromium`. The checker uses the pinned Chromium build when present and otherwise tries Chrome.

Open the printed `index.html` directly. No server is needed. Press **Replay**. In step four, Paris is selected but the fare shown is for Tokyo. Press **Swap replies**. Both screens now show Paris. The original accepts every completion. The candidate only accepts the newest request ID. Click a graph node or choose a next event to fork the replay. Arrow keys scrub the current trace. **Trace JSON** exports the selected prefix. **TLA+ model** shows the spec, config and value table.

Now try a component that imports nothing except React.

```sh
npm run check -- examples/Cart.tsx --against examples/Cart.fixed.tsx --stable --workers=1
```

This command intentionally exits **12**. Two fast clicks leave one item in the cart. Let the first timer fire between clicks and the total is two. **Switch timing** toggles the pair. Both histories participate in the same failed equality. The checker cannot decide which quantity is correct. A functional state update makes the two outcomes agree.

The demo script exits zero only when it reproduces the expected failure, checks the repair and matches their action trees. The ordinary CLI reports a failure in either version.

## Explore every await

```sh
npm run explore -- examples/Interrupt.tsx --workers=1
npm run check -- examples/TwoSearches.tsx --awaits --workers=1
```

`explore` enables `--awaits --stable`. The first example deliberately reports **stress-only**. Load awaits an already fulfilled promise. Interleave can hold its continuation and click Edit in the gap. A normal browser drains those microtasks before the next click, so the effect disappears on replay. The second example reports **reproduced**. Paris can finish before Tokyo with no artificial pause. Both exit 12.

During bundling, the TypeScript parser locates each explicit `await` in local TS, TSX, JS and JSX modules, including imported helpers. Each execution gets a distinct pending job. The operand runs once. When it settles, **Resume** competes with clicks, edits, timers, replies and other continuations. A rejection returns to the original catch or finally block. A `for await…of` loop pauses on iterator steps, including an available iterator return on early exit. All edits happen in memory.

Use **Inspect awaits** in the report to jump to an example at a file, line and column. `awaits.json` distinguishes sites found in bundled sources, reached at runtime, resumed, interrupted by input while pending, interrupted after settlement (`heldInput`), and observed rejecting. An interrupted site may still be waiting for its operand. A rejection can be handled successfully. Unused imports, tree-shaken code and paths outside the input model can appear as unreached. No reached sites, an entirely unresumed site or a blocked leaf with no available action count as missing coverage.

In browser-backed await searches, Interleave drops resume steps and replays the external events twice against a clean bundle, including both orders of a timing pair. Check `replay-check.json` before treating a failure as an app bug.

| Replay | Meaning |
| --- | --- |
| reproduced | The rule failed again, or both differing observations matched their originals. The same modeled service responses and React test environment still apply. |
| stress-only | The shortest failure did not repeat. Holding continuations can allow unrealistic input between microtasks. |
| inconclusive | A replay diverged, could not run, or failed to settle for a timing comparison. |

The report checks one shortest failure this way. Ties favor histories with fewer events while a continuation was ready. Investigate other failures separately. Use an ordinary browser with real timers to verify user impact. The [two-search harness](examples/TwoSearches.tsx) limits the demo to two clicks while exploring every available response and resume order. If you count outstanding requests in a predicate, filter out pending jobs with a `site`. Those jobs track continuations.

### Narrow a large search

```sh
npm run check -- examples/FarePicker.tsx --journey runs/check-XXXXXX/original/trace.json --workers=1
npm run check -- examples/FarePicker.tsx --replay runs/check-YYYYYY/original/trace.json --workers=1
```

Replace the first path with a saved trace for that component, and the second with the guided run’s trace. A journey takes the primary trace's external events in order, discards old resume keys, and branches between the oldest ready continuation and the next enabled click or edit. Other ready work drains before the next reply or timer. A guide can stop with requests still waiting. Include the replies needed to check recovery. Exact replay follows the recorded keys, including resumes and any paired timing. Source edits can change location keys.

The default depth is 8 in await mode and 64 for a guided journey. Each resume costs one step. Adjust `--depth` and `--limit` as needed. `--await-root path/to/app` enables instrumentation only under that directory, which keeps harnesses outside the search. Dependencies in `node_modules` and Interleave's runtime are excluded. Top-level await, async disposal and work started at module initialization are outside the model. Promise callbacks without an explicit await run normally. For a component without custom rules, use `explore` to compare settled observations. A matching result cannot establish correctness of transient UI.

## Dual engine

Try the same race with either discovery compiler. Use a trusted component. Both commands need Chromium or Chrome. The second also needs a local Bun executable.

```sh
npm run dual -- examples/TwoSearches.tsx --workers=1
npm run dual -- examples/TwoSearches.tsx --compiler bun --workers=1
```

Both examples should exit **12**. Look for **Discovery · vm** and **Uninstrumented replay · reproduced** in the output. Open the HTML file to inspect the shortest failure, switch timings and see the confirmed browser screenshots.

`npm run dual` turns on `--engine dual --awaits --stable`. For a model with its own rules, or a search that should use only ordinary events, choose the switches individually. Multiple files in one invocation share a Chromium process. Each has its own report, contexts and React roots.

```sh
npm run check -- examples/TwoSearches.tsx --engine dual --awaits --compiler bun --workers=1
npm run check -- examples/Cart.tsx examples/Cart.fixed.tsx --engine dual --stable --workers=1
npm run check -- examples/TwoSearches.tsx --engine browser --awaits --workers=1
```

### How the engines cooperate

1. **Compile.** The TypeScript parser locates suspension points. The chosen compiler bundles real React and application code into a program that yields a frame at each modeled step. The default compiler is esbuild. With `--compiler bun`, a local Bun child uses `Bun.build` to compile the discovery program. The orchestrator stays on Node.
2. **Explore.** A separate Node process with restricted permissions compiles the program once with the V8 Script API. A new Happy DOM window and VM context own each live path. The scheduler consumes a suspended generator exactly once for a child. A sibling starts from mount and replays its own history. The engine keeps at most 12 live paths, favoring earlier queued parents. Eviction costs a replay. It never merges two histories because they display the same text. Breadth-first order, depth and prefix budgets still apply.
3. **Confirm.** While the VM searches, Interleave prepares a separate esbuild bundle of the original source in offline Chromium. It removes artificial resume actions and replays a shortest failing trace twice in fresh documents. A stability comparison needs both orders to match. A failed domain rule must fail again with the same watched state. Browser screenshots come from the confirmed endpoints. Other nodes show observations. Use `--images none` to skip PNG capture.
4. **Fall back.** If discovery finds no violation, hits its prefix budget, misses a required goal, encounters a runtime error, fails to reproduce a candidate or leaves another failed rule unconfirmed, Chromium searches the selected scope. The report names the reason. A VM-only pass cannot certify a search. The original `--engine browser` mode keeps screenshots at each prefix by default.
5. **Check the graph.** The TLA+ checker independently checks the recorded graph, including shortest failure length. The graph also includes discovery statistics, replay checks and the actual compiler used. A VM endpoint check does not establish browser equivalence of every intermediate state. Recheck important cases with a browser-only search and independent user interactions.

The VM executes actual component logic and React hooks against a simulated DOM. It omits application stylesheets, layout and painting. React testing utilities, the action model, synthetic timers and service fixtures still apply in the independent browser replay. Use `model.controlName(element)` to derive a stable action label from DOM content when CSS affects text wrapping. Return undefined for ordinary controls. Keep predicates and watches independent of layout when possible. Use browser mode directly for geometry, styles and detailed visual playback.

Only use these modes on **trusted local code**. Node permissions and the VM cannot safely contain arbitrary untrusted programs. See the [security and privacy guide](SECURITY.md). No production app or data is required. Happy DOM is an MIT-licensed npm dependency with no service cost. The optional Bun path was tested with Bun 1.3.13. Install it separately if needed. A requested but missing Bun executable is an error.

## Check your own component

Use a trusted, browser-bundleable TSX file with a default export. For a component with required props, providers or a named export, create an adjacent harness that imports it and supplies synthetic inputs. A file that only exports a component gets the render and unhandled event error check. Add `--stable` to search for timing differences without writing an assertion.

```sh
npm run check -- /absolute/path/to/Component.tsx --depth 5 --limit 200 --stable --workers=1
npm run check -- examples/Lookup.tsx --workers=1
npm run check -- examples/Counter.tsx --depth 3 --workers=1
```

For domain-specific checks, export `model` alongside the default component. Here is a small harness for a search component that takes a loader. The helper imports assume the harness lives under `examples/`. Change the paths when it lives elsewhere.

```tsx
import { matches, type Model, type World } from "../src/model.ts";
import Search from "./Search.tsx";

export default function Harness({ request }: World) {
  return <Search load={(term: string) => request<string>(term, {
    found: { resolve: term },
    offline: { reject: "Offline" }
  })} />;
}

export const model: Model = {
  inputs: { "input": ["one", "two"] },
  watch: root => ({
    query: root.querySelector("input")?.value ?? null,
    result: root.querySelector("output")?.textContent || null
  }),
  rules: {
    "Only display the active query": matches("result", "query"),
    "At most two requests": ({ pending }) => pending.length <= 2
  },
  cover: {
    "A result appeared": ({ state }) => state.result !== null
  }
};
```

- **Actions** include enabled native buttons, role buttons, checkboxes and radio inputs. Fill actions set the entire value of a uniquely matched input or textarea and dispatch an input event. Supply finite domains under `inputs`. Each request outcome creates a separate next action. Every pending request may finish next.
- **Scope** can be narrowed with `model.allow(action, history, root)` for external actions. Resumes stay enabled. Use `model.caption(action)` to change labels while preserving replay keys. History includes resumes. Filter by event kind when counting user inputs.
- **Timers** use a virtual queue for function-based `setTimeout` and `clearTimeout`. Only the earliest timer is enabled, with ties in creation order. The clock advances on a timer event. Clicks and replies may interleave with it. Wall clocks and randomness remain real.
- **Fetch** supports exact GET URLs through `model.fetch`. Each named response contains a JSON body and optional status. [Lookup.tsx](examples/Lookup.tsx) uses actual controlled input, effect cleanup, delayed fetch and 503 responses. Model cancellation or rejected promises through the injected `request` prop. Missing fixtures, intervals and animation frames encountered during modeled events are unsupported.
- **Observations** are synchronous. Watch values are strings, booleans, finite numbers or null. The default observation is the root's rendered text. `matches(actual, expected)` accepts a null actual value as empty. Combine it with a coverage goal to catch a permanently blank screen. A custom predicate receives the current DOM root, watched state, action history and pending work. Keep watches and predicates pure.
- **Stability** groups settled histories by ordered click and fill keys and the multiset of completion keys. Request IDs, labels and outcomes are part of the keys. Timers use creation ID and relative delay. Different observations in a group violate the rule. Use this when timing independence is desired. A deliberate last-completion-wins UI may legitimately differ. No comparable histories means inconclusive.

## Reproduce and inspect

Each run creates a unique directory under `runs/` or the directory passed to `--out`. The HTML contains the recorded state and any captured images. Each subject also gets `trace.json`, `graph.json`, `Interleave.tla`, `Interleave.cfg`, `legend.json` and `tla.log`. The graph records all visited prefixes. The trace stores action keys for the shortest failure, or one example when no failure was found. A timing pair includes both orders.

```sh
npm run check -- examples/FarePicker.fixed.tsx --replay runs/check-XXXXXX/original/trace.json --workers=1
```

Replace the example directory with the one printed by the demo. VM-only traces can be rechecked by replaying them with a browser. A replay checks only the recorded actions. Unavailable actions make it inconclusive. A full comparison explores each file independently, joins by action keys and reports unmatched histories. Keep the rule implementation and fixtures shared when comparing two versions. The tool cannot establish equivalence of arbitrary JS predicates.

| Exit | Meaning |
| --- | --- |
| 0 | Supplied checks held within the chosen depth or replay, with all requested coverage reached. |
| 12 | A rule failed in the explored model, including a stress-only failure. Check the replay status. A node budget cut can still leave other histories unexamined. |
| 2 | Inconclusive. Examples include a budget cut without a violation, missing coverage, divergent replay, unsupported behavior or a checker disagreement. |

## What the result covers

1. In browser mode, esbuild bundles the TSX with a single React 19 development runtime. Each prefix starts in a fresh document, in one offline browser context per subject. A mount or event runs inside React `act`. Observation follows that event and its flushed updates. Intermediate commits inside the step are outside the model.
2. Breadth-first exploration keeps different histories separate even if their markup matches. Replayed ancestors must agree on DOM, form state, action choices, pending jobs and predicates. The checker repeats the failure and any paired timing, or the final prefix on a passing run. This can detect some nondeterminism. It cannot establish determinism of every leaf.
3. Each graph node is a history. Stored edges link each history to its explored extensions. Leaves stutter in the exported model. Declarative matches and timing comparisons become TLA+ equalities over encoded observations. Custom predicates and error checks become sets of failing node IDs. The independent check verifies reachability on this graph, including a shortest failing path length or a complete distinct-node count. A custom predicate's semantics still come from JavaScript.
4. Defaults are four events and 250 prefixes. **Passing is bounded evidence.** The checker does not prove arbitrary React code, compile hooks into symbolic TLA+, model every browser scheduling choice or check unbounded liveness. Open leaves, limited inputs, mocked outcomes and the observation function define the scope. Search cost grows quickly with branching.

Use synthetic data and trusted source. The browser runs offline with external resources blocked. This tool executes code and is unsuitable as a sandbox for untrusted files. Avoid module-level side effects, storage, real clocks, network APIs outside the provided fixtures, server components, portals and arbitrary external tasks. Clicks are programmatic and checks use the mounted root. Screenshots capture up to 600 × 480 pixels. Traces, screenshots and local logs may contain rendered content or local paths. Review them before sharing.

## Verify the tool

```sh
node --v8-pool-size=1 node_modules/typescript/bin/tsc --noEmit
node --test --test-concurrency=1 tests/*.test.ts
```

The tests start headless Chromium and a temporary loopback listener for network checks. The suite compares VM and browser graphs, checks browser fallback and exercises real React renders, swapped completions, timer races, input changes, effect cleanup, fetch outcomes, replay divergence, missing coverage, bounded search, mount failures, click errors and TLA+ agreement.
