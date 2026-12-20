import { within } from "./timeout.ts";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { childEnvironment } from "./environment.ts";
import type { Frame, Options, Discovery, AwaitSite } from "./model.ts";
import { awaitPlugin } from "./instrument.ts";

const local = createRequire(import.meta.url);
const source = import.meta.dirname;
process.env.GOMAXPROCS = "1";

export async function bundle(file: string, options: Partial<Options>, fast = false) {
  const instrumentation = awaitPlugin(file, options.awaitRoot);
  const result = await build({
    plugins: options.awaits ? [instrumentation.plugin] : [],
    stdin: {
      contents: `import { mount, transitions } from "./mount.tsx";
        import * as subject from ${JSON.stringify(resolve(file))};
        export const run = keys => mount(subject, keys);
        export const start = () => transitions(subject);`,
      resolveDir: source, loader: "ts"
    },
    platform: "browser", bundle: true, write: false, format: "iife", globalName: "Interleave",
    jsx: "automatic", target: "chrome120", outfile: "app.js",
    alias: {
      react: resolve(local.resolve("react/package.json"), ".."),
      "react-dom": resolve(local.resolve("react-dom/package.json"), "..")
    },
    define: { "process.env.NODE_ENV": '"development"' }
  });
  if (fast) return {code: result.outputFiles[0].text + "\n;Interleave.start()", sites: instrumentation.sites.sort((a,b) => a.id.localeCompare(b.id)) };
  const css = result.outputFiles.find(file => file.path.endsWith(".css"))?.text ?? "";
  const code = `Object.assign(document.head.appendChild(document.createElement("style")), {textContent:${JSON.stringify(css)}});\n` +
    result.outputFiles[0].text;
  return { code, sites: instrumentation.sites.sort((a,b) => a.id.localeCompare(b.id)) };
}

const pageTemplate = `<!doctype html><meta charset=utf-8>
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
  <style>body{margin:0;background:white;font:16px system-ui}#mount{display:flow-root;min-height:1px}</style><body></body>`;

export type SearchSession = {
  subject(file: string, options: Options): Promise<{
    sites: AwaitSite[];
    close(): Promise<void>;
    replay(keys: string[]): Promise<Frame[]>;
    snapshot(): Promise<string>;
    advance?(keys: string[], id: number, parent: number | null): Promise<Frame[]>;
    release?(id: number): Promise<void>;
    stats?: Discovery;
  }>;
};

export async function openBrowser() {
  const { chromium } = await import("playwright-core");
  console.log("Starting temporary headless Chromium with sandboxing requested and an offline context.");
  const browser = await chromium.launch({
    chromiumSandbox: true,
    env: childEnvironment(),
    channel: existsSync(chromium.executablePath()) ? "chromium" : "chrome",
    headless: true
  }).catch((error: Error) => {
    throw new Error("Sandboxed Chromium could not start. Use --doctor or explicitly select --no-browser. " +
      error.message.split("\n")[0]);
  });
  return {
    close: () => browser.close(),
    async subject(file: string, options: Partial<Options> = {}) {
      const { code, sites } = await bundle(file, options);
      const context = await browser.newContext({
        acceptDownloads: false, permissions: [],
        offline: true, serviceWorkers: "block", viewport: { width: 600, height: 480 }, reducedMotion: "reduce"
      });
      await context.route("**/*", route => route.abort());
      await context.routeWebSocket(/.*/, route => route.close());
      const page = await context.newPage();
      await page.addInitScript({ content: "globalThis.__interleaveRun = keys => {\n" + code + "\nreturn Interleave.run(keys);\n};" });
      return {
        sites,
        close: () => context.close(),
        async replay(keys: string[]): Promise<Frame[]> {
          await page.goto("about:blank");
          await page.setContent(pageTemplate);
          return within(page.evaluate<Frame[]>("globalThis.__interleaveRun(" + JSON.stringify(keys) + ")"), 10);
        },
        async snapshot() {
          const height = await page.locator("#mount").evaluate(node => node.getBoundingClientRect().height);
          const image = await page.screenshot({
            type: "png", clip: { x: 0, y: 0, width: 600, height: Math.max(1, Math.min(480, Math.ceil(height))) },
            timeout: 5000
          });
          return "data:image/png;base64," + image.toString("base64");
        }
      };
    }
  };
}

export type BrowserSession = Awaited<ReturnType<typeof openBrowser>>;
