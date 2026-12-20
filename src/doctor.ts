import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";

function executable(path: string) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch { return false; }
}

/** Inspect local metadata only. Do not load dependencies, run programs or print the user's paths. */
export function doctor() {
  const base = resolve(import.meta.dirname, "..");
  const modules = join(base, "node_modules");
  const manifest = JSON.parse(readFileSync(join(base, "package.json"), "utf8"));
  const missing = Object.keys(manifest.dependencies).filter(name => !existsSync(join(modules, name, "package.json")));
  const windows = process.platform === "win32";
  const mac = process.platform === "darwin";
  const bun = (process.env.PATH ?? "").split(delimiter).some(dir => dir && executable(join(dir, windows ? "bun.exe" : "bun")));
  const chrome = windows
    ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
        .some(dir => dir && executable(join(dir, "Google/Chrome/Application/chrome.exe")))
    : executable(mac ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/opt/google/chrome/chrome");
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const defaultCache = mac ? join(homedir(), "Library/Caches") : windows ? process.env.LOCALAPPDATA :
    process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  const root = cache === "0" ? join(modules, "playwright-core/.local-browsers") :
    cache || join(defaultCache || homedir(), "ms-playwright");
  let chromium = false;
  try {
    const info = JSON.parse(readFileSync(join(modules, "playwright-core/browsers.json"), "utf8"));
    const pinned = info.browsers.find((entry: {name: string}) => entry.name === "chromium");
    chromium = Boolean(pinned && existsSync(join(root, "chromium-" + pinned.revision)));
  } catch { /* Missing browser metadata is reported below. */ }

  console.log("Interleave", manifest.version, "· local inspection only · no component, browser, network or report");
  console.log("Node", process.version, "· required", manifest.engines.node);
  console.log("Dependency manifests", missing.length ? "missing " + missing.join(", ") : "found");
  console.log("Playwright Chromium cache", chromium ? "detected" : "not detected", "· Chrome", chrome ? "found" : "not found");
  console.log("Bun (optional)", bun ? "on PATH" : "not found", "· esbuild is the default compiler");
  console.log("Browser and dual request headless Chromium sandboxing and offline pages. Availability and sandbox startup are untested.");
  console.log("--no-browser runs the VM only, without screenshots, fallback or browser confirmation.");
  console.log("VM child network permission enforcement", process.allowedNodeEnvironmentFlags.has("--allow-net") ? "supported" : "unavailable on this Node");
  console.log("Use only trusted code. Checks write local reports under runs/ or --out. See SECURITY.md.");
}
