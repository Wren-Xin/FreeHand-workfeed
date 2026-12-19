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
}
