/**
 * import — CallTrace → append-only workfeed JSONL (wire v4).
 *
 * Semantics (docs/schema.md): FreeHand-native event types, per the four-way
 * event-semantics split (context / filesystem / tool-execution / model-call must
 * never share one event type):
 *   call      — one model-call attempt (request→response pair; retries are separate lines)
 *   ctx_edit  — one transcript edit (counts only; blob hashes stay in the trace, pointer not copy)
 *   note      — an unparsed trace record (request/response/edit are parsed types and
 *               never become notes; raw line preserved; never dropped)
 * Task attribution is 0 until the boundary contract lands; `item` is absent.
 *
 * Idempotency: each emitted line carries a join key that is namespaced by `sid`,
 * so a shared multi-session journal never collides two sessions that happen to
 * reuse the same call number / checkpoint id; re-importing the same session skips
 * lines already present in the target journal.
 */

import { locateTrace } from "./trace-locator.ts";
import { readTraceText, rebuildCallLists, responsesByCall, type RequestRec, type ResponseRec } from "./trace-reader.ts";
import { scanCheckpoints } from "./checkpoints.ts";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export interface ImportOptions {
  sessionRoot: string; // session dir or bare session id
  freehandHome?: string;
  outPath: string; // target workfeed JSONL
  projectRoot?: string; // directory containing .workfeed/ (boundary contract producer side)
  pid?: number; // writer pid (defaults to process.pid)
}

export interface ImportResult {
  sid: string;
  outPath: string;
  emitted: number;
  skipped: number; // already in journal (idempotent)
  corrupt: { line: number; text: string }[];
  truncatedTail: boolean;
  notes: number;
  boundaries: number;
  evidenceRegs: number;
  badCheckpoints: { file: string; reason: string }[];
  missingEvidence: { cpId: string; path: string }[];
}

const WIRE_V = 4;

function envelope(t: string, tsSec: number, sid: string, pid: number, task = 0): Record<string, unknown> {
  return { v: WIRE_V, ts: Math.round(tsSec * 1000), sid, task, pid, t };
}

/** keys already present in the journal — sid-namespaced, e.g. call:<sid>:n:attempt */
function existingKeys(journalPath: string): Set<string> {
  const keys = new Set<string>();
  if (!existsSync(journalPath)) return keys;
  for (const line of readFileSync(journalPath, "utf8").split("\n")) {
    const s = line.trim();
    if (!s) continue;
    try {
      const e = JSON.parse(s);
      if (e && typeof e.key === "string") keys.add(e.key);
    } catch {
      /* a damaged journal line is not this module's problem to fix; skip */
    }
  }
  return keys;
}

export function importTrace(opts: ImportOptions): ImportResult {
  const loc = locateTrace(opts.sessionRoot, opts.freehandHome);
  const sid = loc.via === "session-root" ? require_bare_or_dir(opts.sessionRoot, loc.traceDir) : require_bare_or_dir(opts.sessionRoot, loc.traceDir);
  const requestsPath = join(loc.traceDir, "requests.jsonl");
  const blobsPath = join(loc.traceDir, "blobs.jsonl");
  if (!existsSync(requestsPath)) {
    throw new Error(`no requests.jsonl under ${loc.traceDir} (gc may have collected this trace, or the session predates trace recording)`);
  }
  void blobsPath; // blobs are only needed for full body rebuilds; import stays pointer-level by design

  const parsed = readTraceText(readFileSync(requestsPath, "utf8"));
  const requests = parsed.records.filter((r): r is RequestRec => (r as { kind?: string }).kind === "request");
  const responses = parsed.records.filter((r): r is ResponseRec => (r as { kind?: string }).kind === "response");
  // `edit` records are parsed into ctx_edit below, so they must not also fall through
  // to note — the four-way event-semantics split keeps context edits and unparsed
  // records as distinct types; a note(kind:"edit") would double-count and blur that.
  const notes = parsed.records.filter((r) => r.kind !== "request" && r.kind !== "response" && r.kind !== "edit");
  const lists = rebuildCallLists(requests);
  const byCall = responsesByCall(responses);

  const seen = existingKeys(opts.outPath);
  const pid = opts.pid ?? process.pid;
  const lines: string[] = [];
  let emitted = 0;
  let skipped = 0;

  const push = (obj: Record<string, unknown>, key: string) => {
    if (seen.has(key)) {
      skipped++;
      return;
    }
    seen.add(key);
    lines.push(JSON.stringify({ ...obj, key }));
    emitted++;
  };

  for (const req of requests) {
    // call start
    push({ ...envelope("call", req.ts, sid, pid), phase: "start", n: req.n, turn: req.turn, items: req.items, newItems: req.add.length, bytes: req.bytes },
      `call:${sid}:${req.n}:start`);
    // responses (attempts) — each is its own end line. A failure (ok:false) must be
    // schema-valid: the wire requires `status` on ok:false, so when the provider gave
    // none we normalize it to "unknown"; the upstream `error` string is preserved verbatim.
    const outs = byCall.get(req.n) ?? [];
    outs.forEach((res, idx) => {
      const usage = (res.usage ?? {}) as Record<string, unknown>;
      const ok = res.ok === true;
      const hasStatus = typeof res.status === "string" || typeof res.status === "number";
      const status = hasStatus ? res.status : ok ? undefined : "unknown";
      push({
        ...envelope("call", res.ts, sid, pid),
        phase: "end",
        n: req.n,
        attempt: idx + 1,
        ok,
        durMs: typeof (res as { latency_s?: unknown }).latency_s === "number" ? Math.round((res as { latency_s: number }).latency_s * 1000) : undefined,
        status,
        error: typeof res.error === "string" ? res.error : undefined,
        usage: Object.keys(usage).length ? usage : undefined,
      }, `call:${sid}:${req.n}:end:${idx + 1}`);
    });
    if (outs.length === 0) {
      // request with no recorded outcome (crash/cut short): start exists, end absent — data quality handles it
    }
  }

  // context edits — counts only (pointer to trace for hashes)
  for (const rec of parsed.records) {
    if ((rec as { kind?: string }).kind !== "edit") continue;
    const e = rec as { ts: number; turn: number; when: string; removed: string[]; added: string[]; after: string[] };
    push({ ...envelope("ctx_edit", e.ts, sid, pid), turn: e.turn, when: e.when, removed: e.removed.length, added: e.added.length, after: e.after.length },
      `ctx_edit:${sid}:${e.ts}:${e.turn}:${e.when}:${e.removed.length}:${e.added.length}`);
  }

  // unparsed-but-valid records (summaries etc.) — raw preserved
  for (const n of notes) {
    const ts = typeof (n as { ts?: number }).ts === "number" ? (n as { ts: number }).ts : 0;
    push({ ...envelope("note", ts, sid, pid), kind: n.kind, raw: n },       `note:${sid}:${n.kind}:${ts}`);
  }

  // boundary contract producer side — model-maintained checkpoint files are untrusted
  // input; import registers them as journal facts (first-seen evidence hash = anchor)
  let badCheckpoints: { file: string; reason: string }[] = [];
  let missingEvidence: { cpId: string; path: string }[] = [];
  let boundaries = 0;
  let evidenceRegs = 0;
  if (opts.projectRoot) {
    const cps = scanCheckpoints({ projectRoot: opts.projectRoot, sid, pid });
    for (const b of cps.boundaryLines) push(b.obj, b.key);
    for (const e of cps.evidenceLines) push(e.obj, e.key);
    boundaries = cps.boundaryLines.length;
    evidenceRegs = cps.evidenceLines.length;
    badCheckpoints = cps.badFiles;
    missingEvidence = cps.missingEvidence;
  }

  if (lines.length) {
    mkdirSync(join(opts.outPath, ".."), { recursive: true });
    writeFileSync(opts.outPath, lines.join("\n") + "\n", { flag: "a", encoding: "utf8" });
  }

  return {
    sid,
    outPath: opts.outPath,
    emitted,
    skipped,
    corrupt: parsed.corrupt,
    truncatedTail: parsed.truncatedTail,
    notes: notes.length,
    boundaries,
    evidenceRegs,
    badCheckpoints,
    missingEvidence,
  };
}

/** the sid of a trace is the trace dir's own name */
function require_bare_or_dir(sessionRoot: string, traceDir: string): string {
  const norm = traceDir.replace(/[\\/]+$/, "");
  const name = norm.slice(Math.max(norm.lastIndexOf("/"), norm.lastIndexOf("\\")) + 1);
  void sessionRoot;
  return name;
}
