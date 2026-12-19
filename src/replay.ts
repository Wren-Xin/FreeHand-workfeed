/**
 * replay — aggregate an append-only workfeed journal into session facts.
 *
 * Three boundary facts are reported separately and never merged into a
 * composite "quality" metric (framework makes zero inferences; correlations
 * between facts and outcomes are a hypothesis for later data, not a feature):
 *   1. checkpoint count + supersedes chains (from `boundary` events, if any)
 *   2. model-call failures (call.end ok:false)
 *   3. retries (call.end attempt > 1)
 *
 * Evidence integrity: the FIRST import that observes an evidence file's sha256
 * registers it; later replays recompute the current file hash against the
 * first-seen value. A mismatch is recorded as a fact (anomaly), not a verdict.
 * Absent data is reported as absent — nothing is inferred to fill gaps.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface ReplayResult {
  sessions: string[];
  calls: {
    starts: number;
    ends: number;
    failures: number;
    retries: number;
    openCalls: number; // start without any recorded end (crash/cut short)
    usage: Record<string, number>; // summed numeric usage fields across ok ends
    durMsTotal: number;
  };
  ctxEdits: { count: number; removedTotal: number; addedTotal: number };
  notes: { count: number; kinds: Record<string, number> };
  boundaries: {
    count: number;
    chains: { cpId: string; supersedes: string[]; claim?: string }[];
  };
  evidence: {
    registered: number;
    mismatches: { cpId: string; path: string; registeredSha256: string; currentSha256: string }[];
    missingFiles: { cpId: string; path: string }[];
  };
  anomalies: string[];
  corruptJournalLines: number;
}

interface JournalLine {
  v: number;
  ts: number;
  sid: string;
  t: string;
  key?: string;
  // call
  phase?: string;
  n?: number;
  attempt?: number;
  ok?: boolean;
  usage?: Record<string, unknown>;
  durMs?: number;
  // ctx_edit
  removed?: number;
  added?: number;
  // boundary
  cpId?: string;
  claim?: string;
  supersedes?: string[];
  // evidence_reg
  path?: string;
  sha256?: string;
  [k: string]: unknown;
}

function parseJournal(journalPath: string, anomalies: string[], corruptRef: { n: number }): JournalLine[] {
  if (!existsSync(journalPath)) {
    // absence of a journal is not an empty ledger — same discipline as import's missing trace
    throw new Error(`journal not found: ${journalPath} (import first, then replay)`);
  }
  const out: JournalLine[] = [];
  const text = readFileSync(journalPath, "utf8");
  const lines = text.split("\n");
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop(); // trailing blank lines are not data
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s) continue;
    try {
      const e = JSON.parse(s) as JournalLine;
      if (typeof e.t !== "string") throw new Error("missing t");
      out.push(e);
    } catch {
      corruptRef.n++;
      anomalies.push(`journal line ${i + 1} unparseable; skipped (line preserved on disk, not rewritten)`);
    }
  }
  return out;
}

function sumUsage(lines: JournalLine[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const e of lines) {
    if (!e.usage) continue;
    for (const [k, v] of Object.entries(e.usage)) {
      if (typeof v === "number") total[k] = (total[k] ?? 0) + v;
    }
  }
  return total;
}

function fileSha256(p: string): string | undefined {
  try {
    return createHash("sha256").update(readFileSync(p)).digest("hex");
  } catch {
    return undefined;
  }
}

export function replayJournal(journalPath: string, opts?: { evidenceRoot?: string }): ReplayResult {
  const anomalies: string[] = [];
  const corruptRef = { n: 0 };
  const lines = parseJournal(journalPath, anomalies, corruptRef);

  const starts = lines.filter((l) => l.t === "call" && l.phase === "start");
  const ends = lines.filter((l) => l.t === "call" && l.phase === "end");
  const okEnds = ends.filter((l) => l.ok === true);
  // retries: attempts beyond the first within the same call
  const attemptCount = new Map<number, number>();
  for (const e of ends) {
    if (typeof e.n !== "number" || typeof e.attempt !== "number") continue;
    attemptCount.set(e.n, Math.max(attemptCount.get(e.n) ?? 0, e.attempt));
  }
  let retries = 0;
  for (const [, a] of attemptCount) if (a > 1) retries++;
  const endCalls = new Set(ends.map((l) => l.n));
  const openCalls = starts.filter((l) => !endCalls.has(l.n)).length;

  const edits = lines.filter((l) => l.t === "ctx_edit");
  const notes = lines.filter((l) => l.t === "note");
  const noteKinds: Record<string, number> = {};
  for (const n of notes) {
    const k = String(n.kind ?? "unknown");
    noteKinds[k] = (noteKinds[k] ?? 0) + 1;
  }

  // boundary facts — model-asserted; the framework does not verify claims
  const boundaryLines = lines.filter((l) => l.t === "boundary");
  const chains = boundaryLines.map((l) => ({
    cpId: String(l.cpId ?? ""),
    supersedes: Array.isArray(l.supersedes) ? l.supersedes.map(String) : [],
    claim: typeof l.claim === "string" ? l.claim : undefined,
  }));

  // evidence integrity — first-seen registration is the anchor (the journal,
  // not the model-editable checkpoint file). Recompute current file hash.
  const evidenceRoot = resolve(opts?.evidenceRoot ?? ".");
  const evidenceLines = lines.filter((l) => l.t === "evidence_reg");
  const firstSeen = new Map<string, JournalLine>();
  for (const e of evidenceLines) {
    const k = `${e.cpId ?? ""}:${e.path ?? ""}`;
    if (!firstSeen.has(k)) firstSeen.set(k, e);
  }
  const mismatches: ReplayResult["evidence"]["mismatches"] = [];
  const missingFiles: ReplayResult["evidence"]["missingFiles"] = [];
  for (const [, e] of firstSeen) {
    const abs = resolve(evidenceRoot, String(e.path));
    const cur = fileSha256(abs);
    if (cur === undefined) missingFiles.push({ cpId: String(e.cpId), path: String(e.path) });
    else if (cur !== e.sha256)
      mismatches.push({ cpId: String(e.cpId), path: String(e.path), registeredSha256: String(e.sha256), currentSha256: cur });
  }
  if (mismatches.length) anomalies.push(`evidence integrity: ${mismatches.length} file(s) differ from first-registered hash (fact, not verdict)`);
  if (missingFiles.length) anomalies.push(`evidence integrity: ${missingFiles.length} file(s) missing at replay time`);

  const sids = [...new Set(lines.map((l) => l.sid))].filter(Boolean);

  return {
    sessions: sids as string[],
    calls: {
      starts: starts.length,
      ends: ends.length,
      failures: ends.filter((l) => l.ok === false).length,
      retries,
      openCalls,
      usage: sumUsage(okEnds),
      durMsTotal: okEnds.reduce((a, l) => a + (typeof l.durMs === "number" ? l.durMs : 0), 0),
    },
    ctxEdits: {
      count: edits.length,
      removedTotal: edits.reduce((a, l) => a + (typeof l.removed === "number" ? l.removed : 0), 0),
      addedTotal: edits.reduce((a, l) => a + (typeof l.added === "number" ? l.added : 0), 0),
    },
    notes: { count: notes.length, kinds: noteKinds },
    boundaries: { count: boundaryLines.length, chains },
    evidence: { registered: firstSeen.size, mismatches, missingFiles },
    anomalies,
    corruptJournalLines: corruptRef.n,
  };
}
