import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { replayJournal } from "../src/replay.ts";
import { renderDigest } from "../src/digest.ts";
import { importTrace } from "../src/import.ts";

export const name = "replay";
export async function run() {
  const assert = (await import("node:assert/strict")).default;

const FIXTURE = fileURLToPath(new URL("./fixtures/trace", import.meta.url));
const SID = "20261219-130635-e4a74a";

function traceHome() {
  const home = mkdtempSync(join(tmpdir(), "fhwf-home-"));
  cpSync(FIXTURE, join(home, "trace", SID), { recursive: true });
  return home;
}

function mk() {
  return mkdtempSync(join(tmpdir(), "fhwf-"));
}

const ENV = (sid, ts) => ({ v: 4, ts, sid, task: 0, pid: 1, t: "call" });
const line = (o) => JSON.stringify(o);

  // CASE: replay: real-trace journal — three facts counted separately
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  const r1 = importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal });
  assert.equal(r1.emitted, 8);
  const r = replayJournal(journal);
  assert.equal(r.calls.starts, 4);
  assert.equal(r.calls.ends, 4);
  assert.equal(r.calls.failures, 0);
  assert.equal(r.calls.retries, 0);
  assert.ok(Object.keys(r.calls.usage).length > 0, "usage summed from per-call truth");
  }

  // CASE: replay: failures and retries are independent facts
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  const base = [
    line({ ...ENV("s1", 1), phase: "start", n: 1, turn: 0, items: 1, newItems: 1, bytes: 10, key: "call:1:start" }),
    line({ ...ENV("s1", 2), phase: "end", n: 1, attempt: 1, ok: false, status: 500, key: "call:1:end:1" }),
    line({ ...ENV("s1", 3), phase: "end", n: 1, attempt: 2, ok: true, key: "call:1:end:2" }),
    line({ ...ENV("s1", 4), phase: "start", n: 2, turn: 1, items: 2, newItems: 1, bytes: 20, key: "call:2:start" }),
    // no end for call 2 → open call
  ].join("\n");
  writeFileSync(journal, base + "\n");
  const r = replayJournal(journal);
  assert.equal(r.calls.failures, 1);
  assert.equal(r.calls.retries, 1);
  assert.equal(r.calls.openCalls, 1);
  // failure and retry counted on the same call must not be double-summed elsewhere
  assert.equal(r.calls.ends, 2);
  }

  // CASE: replay: boundary facts are model-asserted, supersedes chain preserved, absence silent
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  const base = [
    line({ v: 4, ts: 1, sid: "s1", task: 0, pid: 1, t: "boundary", cpId: "cp-001", claim: "first", supersedes: [], key: "boundary:cp-001" }),
    line({ v: 4, ts: 2, sid: "s1", task: 0, pid: 1, t: "boundary", cpId: "cp-002", claim: "revised", supersedes: ["cp-001"], key: "boundary:cp-002" }),
  ].join("\n");
  writeFileSync(journal, base + "\n");
  const r = replayJournal(journal);
  assert.equal(r.boundaries.count, 2);
  assert.deepEqual(r.boundaries.chains[1], { cpId: "cp-002", supersedes: ["cp-001"], claim: "revised" });
  assert.equal(r.calls.starts, 0); // no call data — reported as zero, not invented
  const d = renderDigest({ journalPath: journal });
  assert.ok(d.includes("## boundary observations"));
  assert.ok(d.includes("cp-001 → cp-002"));
  assert.ok(d.includes("model-asserted"));
  assert.ok(!d.includes("## evidence integrity"), "evidence section omitted when nothing registered");
  assert.ok(!d.includes("## anomalies"), "no anomalies section when clean");
  }

  // CASE: replay: evidence integrity — anchor is first-seen journal hash; tamper detected as fact
  {  const dir = mk();
  const evRoot = join(dir, "proj");
  mkdirSync(join(evRoot, "evidence"), { recursive: true });
  const evPath = join(evRoot, "evidence", "out.txt");
  writeFileSync(evPath, "original-content");

  const journal = join(dir, "journal.jsonl");
  const sha = createHash("sha256").update(readFileSync(evPath)).digest("hex");
  writeFileSync(journal, line({ v: 4, ts: 1, sid: "s1", task: 0, pid: 1, t: "evidence_reg", cpId: "cp-001", path: "evidence/out.txt", sha256: sha, key: "evidence:cp-001:evidence/out.txt" }) + "\n");

  // clean pass — no mismatch
  let r = replayJournal(journal, { evidenceRoot: evRoot });
  assert.equal(r.evidence.mismatches.length, 0);
  assert.equal(r.evidence.registered, 1);

  // tamper the file, recompute nothing — replay compares against the journal anchor
  writeFileSync(evPath, "tampered");
  r = replayJournal(journal, { evidenceRoot: evRoot });
  assert.equal(r.evidence.mismatches.length, 1);
  assert.equal(r.evidence.mismatches[0].cpId, "cp-001");
  assert.notEqual(r.evidence.mismatches[0].currentSha256, sha);
  assert.ok(r.anomalies.some((a) => a.startsWith("evidence integrity:")));
  const d = renderDigest({ journalPath: journal, evidenceRoot: evRoot });
  assert.ok(d.includes("evidence mismatch (fact, not verdict)"));
  assert.ok(!d.includes("confidence"), "digest never invents a confidence score");
  }

  // CASE: replay: evidence file missing at replay time is reported, not inferred
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  writeFileSync(journal, line({ v: 4, ts: 1, sid: "s1", task: 0, pid: 1, t: "evidence_reg", cpId: "cp-001", path: "evidence/gone.txt", sha256: "ab".repeat(32), key: "evidence:cp-001:evidence/gone.txt" }) + "\n");
  const r = replayJournal(journal, { evidenceRoot: join(dir, "proj") });
  assert.equal(r.evidence.missingFiles.length, 1);
  assert.equal(r.evidence.mismatches.length, 0);
  }

  // CASE: digest: deterministic — same journal, byte-identical output
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal });
  const a = renderDigest({ journalPath: journal });
  const b = renderDigest({ journalPath: journal });
  assert.equal(a, b);
  assert.ok(a.includes("# Workfeed digest"));
  assert.ok(a.includes("## model calls"));
  assert.ok(a.includes("usage totals"));
  assert.ok(!a.includes("## boundary observations"), "empty boundary data stays silent");
  }

  // CASE: digest: corrupt journal line reported as anomaly, parsing continues
  {  const dir = mk();
  const journal = join(dir, "journal.jsonl");
  const good = line({ ...ENV("s1", 1), phase: "start", n: 1, turn: 0, items: 1, newItems: 1, bytes: 1, key: "call:1:start" });
  writeFileSync(journal, `${good}\n{broken json\n`);
  const r = replayJournal(journal);
  assert.equal(r.calls.starts, 1);
  assert.equal(r.corruptJournalLines, 1);
  const d = renderDigest({ journalPath: journal });
  assert.ok(d.includes("unparseable"));
  }

}
