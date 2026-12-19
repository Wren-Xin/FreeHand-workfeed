/**
 * TraceLocator — the ONLY place that knows where FreeHand's CallTrace lives.
 * Mirrors src/freehand/runtime/calltrace.py `trace_dir()` (source-read 2026-12-02, machine-verified 2026-12-19):
 *   - a session dir under $FREEHAND_HOME/sessions/<id> has its trace at $FREEHAND_HOME/trace/<id> ("beside it, never inside")
 *   - any other run root gets a hidden sibling `.<name>.trace`
 * The replay/import code must not hard-code these layouts; everything goes through here.
 */

import { existsSync } from "node:fs";

export interface TracePaths {
  /** directory containing blobs.jsonl and requests.jsonl */
  traceDir: string;
  /** how it was resolved — for diagnostics only */
  via: "trace-dir" | "session-root" | "hidden-sibling";
}

const TRACE_DIRNAME = "trace";
const SESSIONS_DIRNAME = "sessions";

function parentName(p: string): string {
  const norm = p.replace(/[\\/]+$/, "");
  const idx = Math.max(norm.lastIndexOf("/"), norm.lastIndexOf("\\"));
  const parent = idx >= 0 ? norm.slice(0, idx) : "";
  return parent.slice(Math.max(parent.lastIndexOf("/"), parent.lastIndexOf("\\")) + 1);
}

function baseName(p: string): string {
  const norm = p.replace(/[\\/]+$/, "");
  return norm.slice(Math.max(norm.lastIndexOf("/"), norm.lastIndexOf("\\")) + 1);
}

/**
 * Resolve the trace directory for a run rooted at `root`.
 * `root` may be a session directory, any other run directory, or (convenience)
 * a session id given together with `freehandHome`.
 */
export function locateTrace(root: string, freehandHome?: string): TracePaths {
  // convenience: an existing directory that IS a trace dir (contains requests.jsonl) is used as-is
  const direct = join(root, "requests.jsonl");
  if (existsSync(direct)) return { traceDir: root.replace(/[\\/]+$/, ""), via: "trace-dir" };
  if (freehandHome && !root.includes(SESSIONS_DIRNAME) && !root.includes("/") && !root.includes("\\")) {
    // bare session id + home → $FREEHAND_HOME/trace/<id>
    return { traceDir: join(freehandHome, TRACE_DIRNAME, root), via: "session-root" };
  }
  if (parentName(root) === SESSIONS_DIRNAME) {
    // <home>/sessions/<id> → <home>/trace/<id>  (strip the "sessions" level first)
    const norm = root.replace(/[\\/]+$/, "");
    const idx = Math.max(norm.lastIndexOf("/"), norm.lastIndexOf("\\"));
    const sessionsDir = norm.slice(0, idx);
    const idx2 = Math.max(sessionsDir.lastIndexOf("/"), sessionsDir.lastIndexOf("\\"));
    const home = idx2 >= 0 ? sessionsDir.slice(0, idx2) : "";
    return { traceDir: join(home, TRACE_DIRNAME, baseName(root)), via: "session-root" };
  }
  // non-session run root → hidden sibling .<name>.trace
  const norm = root.replace(/[\\/]+$/, "");
  return { traceDir: `${norm.slice(0, Math.max(norm.lastIndexOf("/"), norm.lastIndexOf("\\")) + 1)}.${baseName(root)}.trace`, via: "hidden-sibling" };
}

function join(...parts: string[]): string {
  const merged = parts.map((s, i) => (i === 0 ? s.replace(/[\\/]+$/, "") : s.replace(/^[\\/]+/, "").replace(/[\\/]+$/, ""))).join("/");
  return merged.replace(/\\/g, "/");
}
