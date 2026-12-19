/**
 * digest — render a session's replay facts as a model-readable markdown file.
 *
 * Rules:
 * - Facts only. No scores, no confidence values, no thresholds.
 * - Model-asserted data (boundaries, evidence registrations) is labeled as such.
 * - Sections that have no data are omitted entirely — absence is silence, not zero.
 * - Deterministic: the same journal renders byte-identical output.
 */

import { replayJournal, type ReplayResult } from "./replay.ts";

export interface DigestOptions {
  journalPath: string;
  evidenceRoot?: string;
  title?: string;
}

export function renderDigest(opts: DigestOptions): string {
  const r: ReplayResult = replayJournal(opts.journalPath, { evidenceRoot: opts.evidenceRoot });
  const out: string[] = [];

  out.push(`# Workfeed digest${opts.title ? ` — ${opts.title}` : ""}`);
  out.push("");
  out.push(`> Generated from an append-only journal by replay. Facts only; no scores. Model-asserted data is labeled.`);
  out.push("");

  // session identity
  out.push(`## sessions`);
  for (const s of r.sessions) out.push(`- ${s}`);
  out.push("");

  // model calls (per-call truth; the harness meter is a roll-up, this is the ledger)
  out.push(`## model calls`);
  const u = r.calls.usage;
  const usageParts = Object.keys(u).sort().map((k) => `${k}=${u[k]}`);
  out.push(
    `- calls started: ${r.calls.starts}, responses recorded: ${r.calls.ends}` +
      (r.calls.openCalls ? `, without recorded outcome: ${r.calls.openCalls}` : ""),
  );
  out.push(`- failures (ok:false): ${r.calls.failures}`);
  out.push(`- retried calls (attempt>1): ${r.calls.retries}`);
  if (usageParts.length) out.push(`- usage totals (sum over ok ends): ${usageParts.join(", ")}`);
  if (r.calls.durMsTotal) out.push(`- total ok-end latency: ${r.calls.durMsTotal}ms`);
  out.push("");

  // context edits
  out.push(`## context edits`);
  out.push(`- edits: ${r.ctxEdits.count}, items removed: ${r.ctxEdits.removedTotal}, items added: ${r.ctxEdits.addedTotal}`);
  out.push("");

  // boundary observations — only when the model wrote checkpoints
  if (r.boundaries.count > 0) {
    out.push(`## boundary observations`);
    out.push(`> All items below are model-asserted (checkpoint contract). The framework does not verify claims.`);
    out.push(`- checkpoints: ${r.boundaries.unique}`);
    if (r.boundaries.count > r.boundaries.unique) out.push(`- boundary lines (revision versions): ${r.boundaries.count}`);
    const superseded = r.boundaries.chains.flatMap((c) => c.supersedes.map((s) => ({ from: s, to: c.cpId })));
    if (superseded.length) for (const s of superseded) out.push(`- supersedes: ${s.from} → ${s.to}`);
    if (r.boundaries.revisions.length) {
      out.push(`- edited checkpoints (same cpId, multiple content hashes — visible revisions, fact not verdict):`);
      for (const rv of r.boundaries.revisions) out.push(`  - cp=${rv.cpId} sid=${rv.sid} versions=${rv.versions}`);
    }
    out.push("");
  }

  // evidence integrity — only when evidence was registered
  if (r.evidence.registered > 0 || r.evidence.mismatches.length > 0 || r.evidence.missingFiles.length > 0) {
    out.push(`## evidence integrity`);
    out.push(`> First-registered hash is the anchor (recorded in this importer-written, append-only journal) and recomputed at replay time. The model shares the journal's permission boundary, so this is detection, not prevention: a consistent rewrite of both the evidence file and the journal is not caught.`);
    out.push(`- registered evidence files: ${r.evidence.registered}`);
    for (const m of r.evidence.mismatches)
      out.push(`- evidence mismatch (fact, not verdict): cp=${m.cpId} path=${m.path} registered=${m.registeredSha256} current=${m.currentSha256}`);
    for (const m of r.evidence.missingFiles) out.push(`- evidence missing at replay time: cp=${m.cpId} path=${m.path}`);
    out.push("");
  }

  // notes (unparsed trace records, preserved verbatim by import)
  if (r.notes.count > 0) {
    out.push(`## notes`);
    const kinds = Object.entries(r.notes.kinds).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [k, n] of kinds) out.push(`- kind=${k}: ${n}`);
    out.push("");
  }

  // anomalies
  if (r.anomalies.length > 0) {
    out.push(`## anomalies`);
    for (const a of r.anomalies) out.push(`- ${a}`);
    out.push("");
  }

  return out.join("\n");
}
