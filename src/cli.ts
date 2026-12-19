#!/usr/bin/env node
/**
 * freehand-workfeed CLI — import / replay / digest.
 *
 * Examples:
 *   freehand-workfeed import --session <sid> [--home ~/.freehand] --out workfeed.jsonl [--project .]
 *   freehand-workfeed replay --journal workfeed.jsonl [--evidence-root .]
 *   freehand-workfeed digest --journal workfeed.jsonl [--evidence-root .] [--title mysession]
 */

import { readFileSync } from "node:fs";
import { importTrace } from "./import.ts";
import { replayJournal } from "./replay.ts";
import { renderDigest } from "./digest.ts";

const USAGE = `freehand-workfeed — evidence and feedback for FreeHand sessions

Usage:
  freehand-workfeed import  --session <sid|dir> [--home <freehand-home>] --out <journal.jsonl> [--project <root>]
  freehand-workfeed replay  --journal <journal.jsonl> [--evidence-root <dir>]
  freehand-workfeed digest  --journal <journal.jsonl> [--evidence-root <dir>] [--title <name>]

Options:
  -h, --help      show this help
  -v, --version   print the version and exit`;

function version(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** one-line, prefixed error; usage hint; exit 2 (matches the previous usage contract). */
function fail(msg: string): never {
  console.error(`freehand-workfeed: ${msg}`);
  console.error("run `freehand-workfeed --help` for usage");
  process.exit(2);
}

interface Parsed {
  get(flag: string): string | undefined;
}

/**
 * Parse `--flag value` pairs against an allow-list. Rejects unknown options, stray
 * positional arguments, flags missing a value, and missing required flags — each with
 * a concise message instead of a stack trace.
 */
function parseOptions(rest: string[], allowed: string[], required: string[]): Parsed {
  const vals = new Map<string, string>();
  const consumed = new Set<number>();
  for (const flag of allowed) {
    let i = rest.indexOf(flag);
    while (i >= 0) {
      consumed.add(i);
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("-")) fail(`option ${flag} requires a value`);
      vals.set(flag, value);
      consumed.add(i + 1);
      i = rest.indexOf(flag, i + 1);
    }
  }
  for (let i = 0; i < rest.length; i++) {
    if (consumed.has(i)) continue;
    const t = rest[i];
    if (t.startsWith("-")) fail(`unknown option: ${t}`);
    fail(`unexpected argument: ${t}`);
  }
  for (const r of required) if (!vals.has(r)) fail(`missing required option ${r}`);
  return { get: (flag) => vals.get(flag) };
}

const argv = process.argv.slice(2);
const cmd = argv[0];

if (cmd === undefined || cmd === "-h" || cmd === "--help" || cmd === "help") {
  if (cmd === undefined) {
    console.error(USAGE);
    process.exit(2);
  }
  console.log(USAGE);
  process.exit(0);
}

if (cmd === "-v" || cmd === "--version" || cmd === "version") {
  console.log(version());
  process.exit(0);
}

const rest = argv.slice(1);

// Runtime errors (missing trace, unreadable journal, …) surface as a one-line message
// and exit 1, not a Node stack trace. Argument/usage errors keep exit 2 via fail().
try {
  if (cmd === "import") {
    const o = parseOptions(rest, ["--session", "--home", "--out", "--project"], ["--session", "--out"]);
    const r = importTrace({
      sessionRoot: o.get("--session")!,
      freehandHome: o.get("--home"),
      outPath: o.get("--out")!,
      projectRoot: o.get("--project"),
    });
    console.log(JSON.stringify(r, null, 2));
  } else if (cmd === "replay") {
    const o = parseOptions(rest, ["--journal", "--evidence-root"], ["--journal"]);
    console.log(JSON.stringify(replayJournal(o.get("--journal")!, { evidenceRoot: o.get("--evidence-root") }), null, 2));
  } else if (cmd === "digest") {
    const o = parseOptions(rest, ["--journal", "--evidence-root", "--title"], ["--journal"]);
    process.stdout.write(renderDigest({ journalPath: o.get("--journal")!, evidenceRoot: o.get("--evidence-root"), title: o.get("--title") }));
  } else {
    fail(`unknown command: ${cmd}`);
  }
} catch (err) {
  console.error(`freehand-workfeed: ${(err as Error)?.message ?? err}`);
  process.exit(1);
}
