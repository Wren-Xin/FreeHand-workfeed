#!/usr/bin/env node
/**
 * freehand-workfeed CLI — import / replay / digest.
 *
 * Examples:
 *   freehand-workfeed import --session <sid> [--home ~/.freehand] --out workfeed.jsonl [--project .]
 *   freehand-workfeed replay --journal workfeed.jsonl [--evidence-root .]
 *   freehand-workfeed digest --journal workfeed.jsonl [--evidence-root .] [--title mysession]
 */

import { importTrace } from "./import.ts";
import { replayJournal } from "./replay.ts";
import { renderDigest } from "./digest.ts";

function usage(): never {
  console.error(`Usage:
  freehand-workfeed import  --session <sid|dir> [--home <freehand-home>] --out <journal.jsonl> [--project <root>]
  freehand-workfeed replay  --journal <journal.jsonl> [--evidence-root <dir>]
  freehand-workfeed digest  --journal <journal.jsonl> [--evidence-root <dir>] [--title <name>]`);
  process.exit(2);
}

function argOf(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const [cmd, ...argv] = process.argv.slice(2);

if (cmd === "import") {
  const session = argOf(argv, "--session");
  const out = argOf(argv, "--out");
  if (!session || !out) usage();
  const r = importTrace({
    sessionRoot: session!,
    freehandHome: argOf(argv, "--home"),
    outPath: out!,
    projectRoot: argOf(argv, "--project"),
  });
  console.log(JSON.stringify(r, null, 2));
} else if (cmd === "replay") {
  const journal = argOf(argv, "--journal");
  if (!journal) usage();
  console.log(JSON.stringify(replayJournal(journal!, { evidenceRoot: argOf(argv, "--evidence-root") }), null, 2));
} else if (cmd === "digest") {
  const journal = argOf(argv, "--journal");
  if (!journal) usage();
  process.stdout.write(renderDigest({ journalPath: journal!, evidenceRoot: argOf(argv, "--evidence-root"), title: argOf(argv, "--title") }));
} else {
  usage();
}
