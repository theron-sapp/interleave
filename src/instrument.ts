import { readFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Plugin } from "esbuild";
import ts from "typescript";
import type { AwaitSite } from "./model.ts";

function loader(file: string): "tsx" | "jsx" | "ts" | "js" {
  switch (extname(file)) {
    case ".tsx": return "tsx";
    case ".jsx": return "jsx";
    case ".ts": case ".mts": case ".cts": return "ts";
    default: return "js";
  }
}

function enclosingName(node: ts.Node, source: ts.SourceFile): string {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!ts.isFunctionLike(parent)) continue;
    if (parent.name) return parent.name.getText(source);
    const declaration = parent.parent;
    if (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) {
      return declaration.name.getText(source);
    }
    if (ts.isJsxExpression(declaration) && ts.isJsxAttribute(declaration.parent)) {
      return declaration.parent.name.getText(source);
    }
  }
  return "(anonymous)";
}

/** Insert around original AST ranges so nested awaits, JSX, generics and comments keep their meaning. */
export function instrument(text: string, file: string) {
  const kind = loader(file);
  const script = { jsx: ts.ScriptKind.JSX, tsx: ts.ScriptKind.TSX, ts: ts.ScriptKind.TS, js: ts.ScriptKind.JS };
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, script[kind]);
  const additions = new Map<number, string>();
  const sites: AwaitSite[] = [];
  function insert(pos: number, value: string) {
    additions.set(pos, (additions.get(pos) ?? "") + value);
  }
  function visit(node: ts.Node) {
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing) {
      throw new Error("Async disposal is outside the scheduler in " + file);
    }
    const iteration = ts.isForOfStatement(node) && node.awaitModifier;
    if (!ts.isAwaitExpression(node) && !iteration) {
      ts.forEachChild(node, visit);
      return;
    }
    const start = (iteration || node).getStart(source);
    const { line, character } = source.getLineAndCharacterOfPosition(start);
    const id = [file, line + 1, character + 1].join(":");
    sites.push({ id, file, line: line + 1, column: character + 1, owner: enclosingName(node, source),
      kind: iteration ? "iteration" : "await" });
    const operand = node.expression;
    if (!iteration) insert(start, "(");
    const method = iteration ? "iterate" : "wait";
    insert(operand.getStart(source), " globalThis.__interleaveClock." + method + "(" + JSON.stringify(id) + ",(");
    ts.forEachChild(node, visit);
    insert(operand.end, iteration ? "))" : "))).value");
  }
  visit(source);
  let contents = "";
  let offset = 0;
  for (const [pos, inserted] of [...additions].sort(([a], [b]) => a - b)) {
    contents += text.slice(offset, pos) + inserted;
    offset = pos;
  }
  return { contents: contents + text.slice(offset), sites, loader: kind };
}

function under(root: string, file: string) {
  const name = relative(root, file);
  return name !== ".." && !name.startsWith(".." + sep) && !isAbsolute(name);
}

export function awaitPlugin(entry: string, root?: string) {
  const base = root ? resolve(root) : dirname(resolve(entry));
  const sites: AwaitSite[] = [];
  const plugin: Plugin = {
    name: "interleave-await",
    setup(build) {
      build.onLoad({filter: /\.[cm]?[jt]sx?$/}, async ({path}) => {
        if (path.split(sep).includes("node_modules") || under(import.meta.dirname, path) ||
            (root && !under(base, path))) return;
        const source = await readFile(path, "utf8");
        if (!source.includes("await")) return;
        const result = instrument(source, relative(base, path).split(sep).join("/") || basename(path));
        sites.push(...result.sites);
        return { contents: result.contents, loader: result.loader, resolveDir: dirname(path) };
      });
    }
  };
  return { plugin, sites };
}
