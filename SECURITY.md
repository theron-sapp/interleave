# What Interleave does on your computer

**Run only components, fixtures and dependencies you trust.** Interleave executes JavaScript from the project you point it at, including imports, effects, handlers and model functions. Treat this like running a test suite from that project. Use a disposable, isolated environment without real credentials for code you have not reviewed. A browser-free run still executes code.

This document describes version 0.4.0. Older versions have different safeguards.

## Before a check

- Forking on GitHub creates a remote copy. An ordinary clone downloads files and Git metadata. Interleave has no setup hook that launches it on clone.
- `node src/cli.ts --doctor` works before dependency installation on a supported Node version. It reads package manifests, local browser cache metadata and common executable locations, including a PATH lookup for Bun. It prints availability hints to the terminal. It runs no component or other executable, launches no browser, creates no report and makes no network request. It does not test whether Chromium can actually start with its sandbox. `--help` also exits without starting a check.
- The recommended `npm ci --ignore-scripts --no-audit --no-fund` can contact the configured package registry, populate the npm cache, and **replace the project's node_modules** with the locked dependencies. It skips install scripts. This project has no install, prepare or postinstall hook of its own. Other npm commands and package manager settings can behave differently. See [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/).
- The CLI never installs a browser in response to a missing binary. If you choose to run `npx playwright-core install chromium`, Playwright downloads browser files into its cache. They remain there for future runs. You can instead use an existing Chrome installation or run without a browser.

## Which processes start?

| Command | Where your component runs | Browser images |
| --- | --- | --- |
| `npm run check` or `npm run explore` | Headless Chromium or Chrome by default | One capture per visited history, unless disabled |
| `npm run dual` or `--engine dual` | Restricted Node child for discovery plus a separate Chromium replay or search | Confirmed endpoints, or every history after a browser fallback |
| `npm run vm`, `--engine vm` or `--no-browser` | Restricted Node child only. No Chromium launch, browser fallback or independent confirmation | None |
| `npm run demo` | Browser comparison of two bundled examples | Yes |
| `npm test` | Node test runner, browser and VM checks. The suite also probes an installed Bun and opens a temporary loopback-only listener to check network blocking | Some tests |
| `npm run types` | TypeScript checking without rendering | None |

The npm scripts add an npm process around the CLI. The CLI itself uses Node and one search worker. esbuild can start its native helper. Explicit `--compiler bun` runs an installed Bun for discovery with automatic package installation and automatic .env loading disabled. Dual confirmation always uses an independent esbuild bundle. The parent and compilers run with your ordinary local permissions. They read the entry file, imports, dependencies, styles, configuration and any supplied trace or journey. The await rewrite changes the in-memory bundle. Interleave does not edit your component files.

Every completed search invokes the installed `tla` CLI as a Node subprocess to check the recorded graph. It uses one worker, a 512 MiB V8 old-space limit and a 30-second timeout. Its working directory, HOME and TMPDIR point at the subject's report directory. VM-only mode also performs this local check.

## Browser behavior

- [The launcher](src/browser.ts) announces startup, selects the matching Playwright Chromium when available, otherwise tries Chrome, and requests headless operation and Chromium sandboxing explicitly. Failure to start ends the check. There is no automatic retry with sandboxing disabled. Some locked-down hosts and root-run containers cannot launch a sandboxed browser. Use a supported non-root setup or explicitly choose `--no-browser`.
- Playwright starts a **separate process with a temporary profile**. Interleave does not connect to an existing session, use your usual browser profile, open tabs in your windows or control your desktop mouse and keyboard. Its synthetic events target a test document. You may see processes, CPU, memory and temporary disk use in system monitors. See [Playwright context isolation](https://playwright.dev/docs/browser-contexts) and [launch options](https://playwright.dev/docs/api/class-browsertype#browser-type-launch).
- Each subject gets a fresh offline context. The checker blocks service workers, declines downloads, grants no browser permissions, aborts ordinary routed requests and closes routed WebSockets without connecting upstream. The component runs from a local bundle in a blank document with a restrictive content policy. The browser credential store, desktop, microphone and camera are not inputs.
- Playwright captures the rendered component area inside its page, never a desktop screenshot. `--images none` skips PNG capture. It does **not** turn off the browser. Use `--no-browser` for that.
- The CLI closes contexts and the browser on normal completion and through cleanup on handled errors. Playwright normally removes its temporary profile on close. Forced termination or a crash can leave temporary files or processes behind.

## VM behavior

[The discovery process](src/fast.ts) sends the compiled program through a pipe to a separate Node process running [the renderer](src/fast-worker.ts). It has a 120-second timeout, a 512 MiB V8 old-space limit and bounded output. These are resource limits, not total machine memory limits. The renderer receives only locale, timezone and Windows system-root values from the caller's environment. Browser and Bun helpers receive a [limited set of platform, path and locale settings](src/environment.ts). The main CLI and its build tooling retain the caller's ordinary environment.

The worker starts with Node permissions enabled. Its read grants cover Interleave's source, its package manifest and installed dependencies, including the resolved dependency directory. It gets no file-write, child-process or worker-thread grant. On Node versions supporting `--allow-net`, it also runs without a network grant. On older Node versions the VM relies on the simulator's network controls for ordinary requests. `--doctor` reports which applies. A permission failure never triggers unrestricted in-process rendering.

Happy DOM provides a simulated page with resource loading and navigation disabled, request interception, and blocked socket and event-stream constructors. It cannot reproduce full layout, painting or browser timing. VM results are explicitly unconfirmed. In dual mode a missing, inconclusive or conflicting VM result can cause a full search in Chromium. In VM-only mode there is never a switch to Chromium.

Node explicitly cautions that both [VM contexts](https://nodejs.org/api/vm.html#vm-executing-javascript) and [the permission model](https://nodejs.org/api/permissions.html) are insufficient to contain hostile code. These controls reduce accidental access. They do not make arbitrary repositories safe to execute.

## Network, output and retention

The checker has no telemetry, account, reporting endpoint, automatic updater, background service or hosting step. It does not upload your source or reports. A modeled request resolves from local fixtures. The test listener binds only to 127.0.0.1 on an ephemeral port and closes after the test. Normal checks do not start a web server. These claims cover Interleave's own behavior. Offline pages and VM controls are not a machine-wide firewall for package managers, browser internals, dependencies or arbitrary code.

The CLI creates a unique directory below `runs/` in the current working directory, or below the chosen `--out` directory. It prints the path, outcomes, event labels, watched values and errors to the terminal. Output can include:

- A standalone interactive HTML report with embedded state, JavaScript and optional screenshots. Open it yourself. It needs no server.
- JSON containing histories, action keys, source locations, form inputs, watched values, coverage and replay results.
- TLA+ files, logs, counterexamples, temporary compiler files and caches.

**These files persist until you remove them.** Avoid real client data and secrets. Even with images disabled, reports and terminal logs can contain private content and local paths. Keep them out of source control, public issues, cloud-synced folders and public CI artifacts. The repository ignores its default `runs/` directory. Custom output directories need their own exclusions.

## Reporting a concern

If GitHub offers **Report a vulnerability** under this repository's Security tab, use that private channel. Otherwise request a private contact from the maintainer without posting sensitive details. Include the Interleave version, operating system, Node version, engine and a minimal synthetic reproduction when safe. Never attach raw reports, credentials or private application code to a public issue.
