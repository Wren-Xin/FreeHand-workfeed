import { mkdtempSync, writeFileSync, mkdirSync, cpSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { scanCheckpoints, checkpointDirOf } from "../src/checkpoints.ts";
import { importTrace } from "../src/import.ts";
import { replayJournal } from "../src/replay.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/trace", import.meta.url));
const SID = "20261219-130635-e4a74a";

export const name = "checkpoints";
export async function run() {
  const assert = (await import("node:assert/strict")).default;

  function traceHome() {
    const home = mkdtempSync(join(tmpdir(), "fhwf-home-"));
    cpSync(FIXTURE, join(home, "trace", SID), { recursive: true });
    return home;
  }

  function mkProject(withCheckpoints) {
    const proj = mkdtempSync(join(tmpdir(), "fhwf-proj-"));
    mkdirSync(join(proj, ".workfeed", "checkpoints"), { recursive: true });
    mkdirSync(join(proj, "evidence", "cp-001"), { recursive: true });
    const evPath = join(proj, "evidence", "cp-001", "out.txt");
    writeFileSync(evPath, "repro-output-v1");
    if (withCheckpoints) {
      writeFileSync(
        join(proj, ".workfeed", "checkpoints", "cp-001.json"),
        JSON.stringify({
          v: 1, id: "cp-001", task: 1,
          claim: "repro built",
          basis: ["out.txt content"],
          evidence: [{ path: "evidence/cp-001/out.txt" }],
          supersedes: [],
          ts: "2026-12-19T13:10:00Z",
        }) + "\n",
      );
      writeFileSync(
        join(proj, ".workfeed", "checkpoints", "cp-002.json"),
        JSON.stringify({
          v: 1, id: "cp-002", task: 1,
          claim: "fix landed",
          basis: ["out.txt content v2"],
          evidence: [{ path: "evidence/cp-001/out.txt" }],
          supersedes: ["cp-001"],
          ts: "2026-12-19T13:12:00Z",
        }) + "\n",
      );
    }
    return proj;
  }

  // CASE: scan — two checkpoints, one evidence file referenced twice, one registration each
  {
    const proj = mkProject(true);
    const s = scanCheckpoints({ projectRoot: proj, sid: SID, pid: 7 });
    assert.equal(s.boundaryLines.length, 2);
    assert.equal(s.evidenceLines.length, 2); // registered per referencing checkpoint
    const sha = createHash("sha256").update(readFileSync(join(proj, "evidence", "cp-001", "out.txt"))).digest("hex");
    assert.equal(s.evidenceLines[0].obj.sha256, sha);
    assert.equal(s.boundaryLines[1].obj.supersedes[0], "cp-001");
    assert.equal(s.boundaryLines[0].obj.task, 1);
  }

  // CASE: import end-to-end with projectRoot — journal carries boundary + evidence_reg; idempotent
  {
    const proj = mkProject(true);
    const journal = join(proj, "workfeed.jsonl");
    const r1 = importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    assert.equal(r1.boundaries, 2);
    assert.equal(r1.evidenceRegs, 2);
    const r2 = importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    assert.equal(r2.emitted, 0, "re-import appends nothing");
    assert.equal(r2.skipped, r1.emitted);
    const r = replayJournal(journal, { evidenceRoot: proj });
    assert.equal(r.boundaries.count, 2);
    assert.equal(r.evidence.registered, 2); // anchor is per (cpId, path) first-seen pair
    assert.ok(r.evidence.registered >= 1);
    assert.equal(r.evidence.mismatches.length, 0);
  }

  // CASE: tamper after registration — replay flags mismatch against journal anchor
  {
    const proj = mkProject(true);
    const journal = join(proj, "workfeed.jsonl");
    importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    writeFileSync(join(proj, "evidence", "cp-001", "out.txt"), "tampered-after-registration");
    const r = replayJournal(journal, { evidenceRoot: proj });
    assert.equal(r.evidence.mismatches.length, 2); // both cp-001 and cp-002 anchor the same tampered file
    assert.ok(r.evidence.mismatches.every((m) => m.currentSha256 !== m.registeredSha256));
    assert.ok(r.anomalies.some((a) => a.startsWith("evidence integrity:")));
  }

  // CASE: unparseable checkpoint and missing evidence are reported, never guessed
  {
    const proj = mkProject(false);
    writeFileSync(join(proj, ".workfeed", "checkpoints", "cp-bad.json"), "{nope");
    writeFileSync(
      join(proj, ".workfeed", "checkpoints", "cp-009.json"),
      JSON.stringify({ v: 1, id: "cp-009", evidence: [{ path: "evidence/gone.txt" }] }) + "\n",
    );
    const journal = join(proj, "workfeed.jsonl");
    const r = importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    assert.equal(r.boundaries, 1); // cp-009 registered; cp-bad skipped with reason
    assert.equal(r.badCheckpoints.length, 1);
    assert.equal(r.missingEvidence.length, 1);
    const s = replayJournal(journal, { evidenceRoot: proj });
    assert.equal(s.evidence.missingFiles.length, 0, "evidence absent at import time was never registered, so replay cannot miss it — the gap lives in import-level missingEvidence");
    assert.equal(r.missingEvidence.length, 1);
    const cpDir = checkpointDirOf(proj);
    assert.ok(cpDir.endsWith(".workfeed" + String.fromCharCode(92) + "checkpoints") || cpDir.endsWith(".workfeed/checkpoints"));
  }

  // CASE: evidence registered at import, deleted before replay — replay reports it missing
  {
    const proj = mkProject(true);
    const journal = join(proj, "workfeed.jsonl");
    importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    const fs = await import("node:fs");
    fs.unlinkSync(join(proj, "evidence", "cp-001", "out.txt"));
    const r = replayJournal(journal, { evidenceRoot: proj });
    assert.equal(r.evidence.missingFiles.length, 2);
    assert.equal(r.evidence.mismatches.length, 0);
  }

  // CASE: checkpoint without .workfeed dir — import with projectRoot on a bare project is a no-op
  {
    const proj = mkdtempSync(join(tmpdir(), "fhwf-bare-"));
    const journal = join(proj, "workfeed.jsonl");
    const r = importTrace({ sessionRoot: SID, freehandHome: traceHome(), outPath: journal, projectRoot: proj, pid: 7 });
    assert.equal(r.boundaries, 0);
    assert.equal(r.evidenceRegs, 0);
  }

  // CASE: evidence-reference edits (add / replace / remove) are visible as revisions
  {
    const proj = mkdtempSync(join(tmpdir(), "fhwf-evrev-"));
    const home = traceHome();
    mkdirSync(join(proj, ".workfeed", "checkpoints"), { recursive: true });
    mkdirSync(join(proj, "evidence"), { recursive: true });
    for (const n of ["a", "b", "c", "d"]) writeFileSync(join(proj, "evidence", n + ".txt"), n);
    const cpPath = join(proj, ".workfeed", "checkpoints", "cp-e.json");
    const journal = join(proj, "j.jsonl");
    const writeCp = (paths) => writeFileSync(cpPath, JSON.stringify({ v: 1, id: "cp-e", task: 1, claim: "c", basis: [], supersedes: [], evidence: paths.map((p) => ({ path: p })), ts: "2026-12-19T13:00:00Z" }));
    const doImport = () => importTrace({ sessionRoot: SID, freehandHome: home, outPath: journal, projectRoot: proj, pid: 7 });

    writeCp(["evidence/a.txt", "evidence/b.txt"]);
    doImport();
    assert.equal(replayJournal(journal, { evidenceRoot: proj }).boundaries.revisions.length, 0, "single version, no revision yet");

    writeCp(["evidence/a.txt", "evidence/b.txt", "evidence/c.txt"]); // add
    assert.ok(doImport().emitted >= 1, "adding an evidence reference emits a revision");

    writeCp(["evidence/a.txt", "evidence/d.txt"]); // replace b->d (and drop c)
    assert.ok(doImport().emitted >= 1, "replacing evidence references emits a revision");

    writeCp(["evidence/a.txt"]); // remove d
    assert.ok(doImport().emitted >= 1, "removing an evidence reference emits a revision");

    const r = replayJournal(journal, { evidenceRoot: proj });
    assert.equal(r.boundaries.revisions.length, 1, "one cpId revised");
    assert.equal(r.boundaries.revisions[0].versions, 4, "four distinct evidence sets recorded");
    assert.ok(r.anomalies.some((a) => a.startsWith("checkpoint revision:")));
  }
}
