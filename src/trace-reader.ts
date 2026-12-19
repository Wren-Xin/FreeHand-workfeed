/**
 * Tolerant reader for FreeHand's CallTrace (blobs.jsonl + requests.jsonl).
 * Mirrors the semantics of runtime/calltrace.py's Reader, but strictness policy is
 * ours (see docs/schema.md §integrity): a line cut by a crash mid-write is tolerated
 * at EOF and reported; a corrupt line in the middle is reported, never silently dropped.
 */

export interface RequestRec {
  kind: "request";
  n: number;
  ts: number; // seconds (FreeHand writes round(time.time(), 3))
  turn: number;
  frame: string; // blob hash of the request frame
  key: string;
  keep: number;
  add: string[]; // blob hashes of newly added items
  items: number;
  sha: string; // sha256 of the exact request body bytes
  bytes: number;
  cachePoints?: number[];
}

export interface ResponseRec {
  kind: "response";
  n: number;
  ts: number;
  ok: boolean;
  latency_s?: number;
  status?: string | number;
  error?: string;
  output?: string[]; // blob hashes
  usage?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface EditRec {
  kind: "edit";
  ts: number;
  turn: number;
  when: string; // "mid-turn" | ...
  removed: string[];
  added: string[];
  after: string[];
}

export interface NoteRec {
  kind: string; // anything else, e.g. "summary"
  ts?: number;
  [k: string]: unknown;
}

export type TraceRecord = RequestRec | ResponseRec | EditRec | NoteRec;

export interface TraceParseResult {
  records: TraceRecord[];
  /** lines that could not be parsed — line numbers are 1-based over requests.jsonl */
  corrupt: { line: number; text: string }[];
  /** trailing line looked cut mid-write (tolerated, expected after a crash) */
  truncatedTail: boolean;
}

function tryParse(line: string): unknown | undefined {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

export function readTraceText(requestsText: string): TraceParseResult {
  const records: TraceRecord[] = [];
  const corrupt: { line: number; text: string }[] = [];
  let truncatedTail = false;
  const lines = requestsText.split("\n");
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop(); // a trailing newline (or several) is clean EOF
  const lastIdx = lines.length - 1;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const line = raw.trim();
    if (!line) {
      if (i === lastIdx) continue; // clean EOF
      continue; // blank middle line: tolerate, it is not a record
    }
    const obj = tryParse(line);
    if (obj === undefined || typeof obj !== "object" || obj === null) {
      if (i === lastIdx) {
        truncatedTail = true; // expected shape of a crash-cut final line
      } else {
        corrupt.push({ line: lineNo, text: line.slice(0, 120) });
      }
      continue;
    }
    records.push(obj as TraceRecord);
  }
  return { records, corrupt, truncatedTail };
}

/** Reconstruct per-call item lists (keep + add) from request records, in call order. */
export function rebuildCallLists(requests: RequestRec[]): Map<number, string[]> {
  const lists = new Map<number, string[]>();
  let last: string[] = [];
  for (const rec of requests) {
    last = last.slice(0, rec.keep).concat(rec.add);
    lists.set(rec.n, last);
  }
  return lists;
}

/** Group responses by call number, preserving file order. */
export function responsesByCall(responses: ResponseRec[]): Map<number, ResponseRec[]> {
  const map = new Map<number, ResponseRec[]>();
  for (const r of responses) {
    const arr = map.get(r.n) ?? [];
    arr.push(r);
    map.set(r.n, arr);
  }
  return map;
}
