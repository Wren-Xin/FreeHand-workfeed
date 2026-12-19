#!/usr/bin/env node
/**
 * build — emit runnable JavaScript to dist/ from the TypeScript sources in src/.
 *
 * Why this exists: the published package must not hand Node a `.ts` file. npm
 * creates a bin shim that runs `node <pkg>/src/cli.ts`, and because the package
 * lives under node_modules — where Node disables type stripping — that fails with
 * ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING. So we ship plain `.js` under dist/
 * and point bin at it.
 *
 * Zero build dependencies: uses Node's own module.stripTypeScriptTypes (Node
 * >=22.13). The sources use only erasable type syntax (interfaces, annotations),
 * so "strip" mode is sufficient — no enum/namespace/decorator transform needed.
 * Relative `./x.ts` import specifiers are rewritten to `./x.js` so the emitted
 * files import each other as JavaScript.
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const root = fileURLToPath(new URL("..", import.meta.url));
const srcDir = join(root, "src");
const outDir = join(root, "dist");

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const tsFiles = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
for (const file of tsFiles) {
  const code = readFileSync(join(srcDir, file), "utf8");
  let js = stripTypeScriptTypes(code, { mode: "strip" });
  // Rewrite relative .ts specifiers to .js in both static imports and dynamic import().
  js = js
    .replace(/(\bfrom\s*["'])(\.{1,2}\/[^"']+?)\.ts(["'])/g, "$1$2.js$3")
    .replace(/(\bimport\s*\(\s*["'])(\.{1,2}\/[^"']+?)\.ts(["'])/g, "$1$2.js$3");
  const outFile = file.replace(/\.ts$/, ".js");
  writeFileSync(join(outDir, outFile), js);
  console.log(`dist/${outFile}`);
}
console.log(`built ${tsFiles.length} file(s) into dist/`);
