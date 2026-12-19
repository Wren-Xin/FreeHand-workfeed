import { importTrace } from "../src/import.ts";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const name = "import";

const FIXTURE = fileURLToPath(new URL("./fixtures/trace", import.meta.url));
const SID = "20261219-130635-e4a74a";

/** stage the real fixture under a temp home as <home>/trace/<sid>/, as FreeHand lays it out */
function stageHome() {
  const home = mkdtempSync(join(tmpdir(), "fhwf-home-"));
  cpSync(FIXTURE, join(home, "trace", SID), { recursive: true });
  return home;
}

export async function run() {
  // 1. import the real-machine fixture (2026-12-19 VPS run, deepseek-flash)
  const home = stageHome();
  const dir = mkdtempSync(join(tmpdir(), "fhwf-"));
  try {
    const out = join(dir, "workfeed-test.jsonl");
    const r1 = importTrace({ sessionRoot: SID, freehandHome: home, outPath: out, pid: 4242 });

    // 2 calls (n=1, n=2), one attempt each → 2 starts + 2 ends; no edits/notes in this fixture
    assert.equal(r1.emitted, 8, `expected 8 emitted lines, got ${r1.emitted}`);
    assert.equal(r1.skipped, 0);
    assert.equal(r1.corrupt.length, 0);
    assert.equal(r1.truncatedTail, false);
    assert.equal(r1.sid, SID);

    const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    for (const e of lines) {
      assert.equal(e.v, 4);
      assert.equal(e.pid, 4242);
      assert.equal(e.task, 0);
      assert.equal(typeof e.key, "string");
      assert.equal(e.sid, SID);
    }
    const start1 = lines.find((e) => e.t === "call" && e.phase === "start" && e.n === 1);
    const end1 = lines.find((e) => e.t === "call" && e.phase === "end" && e.n === 1);
    assert.ok(start1 && end1);
    assert.equal(start1.items, 1);
    assert.equal(end1.ok, true);
    assert.equal(typeof end1.durMs, "number");
    assert.ok(end1.usage && typeof end1.usage === "object");
    // ts is the source event time. Import emits per semantic pass and a journal may
    // append multiple sessions, so a global non-decreasing order is NOT guaranteed and
    // NOT asserted here — only that each line carries an integer epoch-ms timestamp.
    for (const e of lines) assert.ok(Number.isInteger(e.ts) && e.ts >= 0, "ts present as epoch ms");
    const keys = new Set(lines.map((e) => e.key));
    assert.equal(keys.size, lines.length);

    // 2. idempotency: importing again emits nothing new
    const r2 = importTrace({ sessionRoot: SID, freehandHome: home, outPath: out, pid: 4242 });
    assert.equal(r2.emitted, 0, `re-import must be idempotent, emitted ${r2.emitted}`);
    assert.equal(r2.skipped, 8);
    assert.equal(readFileSync(out, "utf8").trim().split("\n").length, lines.length);

    // 3. corrupt middle line reported; truncated tail tolerated
    const corruptDir = mkdtempSync(join(tmpdir(), "fhwf-corrupt-"));
    try {
      const traceDir = join(corruptDir, "trace", "sid-corrupt");
      mkdirSync(traceDir, { recursive: true });
      const good1 = '{"n":1,"kind":"request","ts":1.0,"turn":0,"frame":"f","key":"input","keep":0,"add":[],"items":0,"sha":"s","bytes":1}\n';
      writeFileSync(join(traceDir, "requests.jsonl"), good1 + '{"n":2,"kind":"resp\n');
      writeFileSync(join(traceDir, "blobs.jsonl"), "");
      const out2 = join(corruptDir, "j.jsonl");
      const r3 = importTrace({ sessionRoot: "sid-corrupt", freehandHome: corruptDir, outPath: out2, pid: 1 });
      assert.equal(r3.truncatedTail, true, "trailing cut line must be reported as truncatedTail");
      const j = readFileSync(out2, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.equal(j.length, 1);
      assert.equal(j[0].t, "call");
      assert.equal(j[0].phase, "start");
      // middle-corrupt: a bad line between two good ones
      writeFileSync(join(traceDir, "requests.jsonl"), good1 + "not-json\n" + good1.replace('"n":1', '"n":2'));
      const r4 = importTrace({ sessionRoot: "sid-corrupt", freehandHome: corruptDir, outPath: join(corruptDir, "j2.jsonl"), pid: 1 });
      assert.equal(r4.corrupt.length, 1);
      assert.equal(r4.corrupt[0].line, 2);
    } finally {
      rmSync(corruptDir, { recursive: true, force: true });
    }

    // 4. missing trace (gc collected it) → loud error, not an empty journal
    const emptyHome = mkdtempSync(join(tmpdir(), "fhwf-empty-"));
    try {
      assert.throws(() => importTrace({ sessionRoot: "sid-gone", freehandHome: emptyHome, outPath: join(dir, "x.jsonl"), pid: 1 }), /no requests\.jsonl/);
    } finally {
      rmSync(emptyHome, { recursive: true, force: true });
    }

    // 5. an `edit` record must become ctx_edit ONLY — never also a note(kind:"edit").
    //    Guards the four-way event-semantics split (context edit vs unparsed record).
    const editHome = mkdtempSync(join(tmpdir(), "fhwf-edit-"));
    try {
      const traceDir = join(editHome, "trace", "sid-edit");
      mkdirSync(traceDir, { recursive: true });
      const reqLine = '{"n":1,"kind":"request","ts":1.0,"turn":0,"frame":"f","key":"i","keep":0,"add":[],"items":0,"sha":"s","bytes":1}\n';
      const editLine = '{"kind":"edit","ts":1.5,"turn":0,"when":"mid-turn","removed":["a"],"added":["b"],"after":["b"]}\n';
      writeFileSync(join(traceDir, "requests.jsonl"), reqLine + editLine);
      writeFileSync(join(traceDir, "blobs.jsonl"), "");
      const outE = join(editHome, "j.jsonl");
      importTrace({ sessionRoot: "sid-edit", freehandHome: editHome, outPath: outE, pid: 1 });
      const elines = readFileSync(outE, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.equal(elines.filter((e) => e.t === "ctx_edit").length, 1, "one ctx_edit emitted");
      assert.equal(elines.filter((e) => e.t === "note" && e.kind === "edit").length, 0, "edit must not be re-imported as a note");
    } finally {
      rmSync(editHome, { recursive: true, force: true });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}
