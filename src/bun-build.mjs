import { createRequire } from "node:module";
import { resolve } from "node:path";
import { awaitPlugin } from "./instrument.ts";

const local = createRequire(import.meta.url);
const plugins = [];
const request = await Bun.stdin.json();
const instrumentation = awaitPlugin(request.file, request.root);
const define = { "process.env.NODE_ENV": '"development"' };
const bundle = await Bun.build({
  entrypoints: [resolve(import.meta.dirname, "bun-entry.js")],
  target: "browser", format: "iife", splitting: false,
  define, throw: false,
  plugins: [{
    name: "interleave-compiler",
    setup(build) {
      build.onResolve({filter:/^interleave-target$/}, () => ({ path:request.file }));
      build.onResolve({filter:/^react(-dom)?(\/.*)?$/}, args => ({path:local.resolve(args.path)}));
      build.onLoad({filter:/\.css$/}, () => ({contents:"",loader:"js"}));
      for (const plugin of plugins) {
        plugin.setup({
          initialOptions: {define},
          onResolve: (options, resolve) => build.onResolve(options, args => resolve({...args, resolveDir:args.importer}))
        });
      }
      if (request.awaits) instrumentation.plugin.setup({
        onLoad: (options, load) => build.onLoad(options, async args => {
          const result = await load(args);
          if (result) return { contents:result.contents, loader:result.loader };
        })
      });
    }
  }]
});
if (!bundle.success) {
  for (const log of bundle.logs.slice(0, 6)) console.error(log.message);
  process.exit(1);
}
const js = bundle.outputs.find(output => output.kind === "entry-point");
if (!js) throw new Error("Missing Bun entry point.");
const code = (await js.text()) + "\n;globalThis.__startInterleave()";
await Bun.write(Bun.stdout,JSON.stringify({code,sites:instrumentation.sites.sort((a,b)=>a.id.localeCompare(b.id))}));
