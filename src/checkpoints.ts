/**
 * checkpoints — the boundary-contract producer side of import.
 *
 * Reads the model-maintained checkpoint directory (append-only files under
 * `<projectRoot>/.workfeed/checkpoints/`) and the evidence files it references,
 * and emits journal lines:
 *   boundary     — one per checkpoint file (id, cpHash, claim, supersedes, task, basis,
 *                  evidence). The key is namespaced by sid AND a content hash over
 *                  claim/basis/supersedes/task/evidence, so editing any of them — including
 *                  adding, replacing or deleting an evidence reference — under the same id
 *                  appends a revision line instead of being skipped. An unchanged
 *                  re-import stays idempotent.
 *   evidence_reg — one per referenced evidence file, with the content hash computed
 *                  by import at registration time. The FIRST registration is the
 *                  anchor; later re-imports keep the first-seen key (idempotency),
 *                  so the journal — not the model-editable checkpoint file — is
 *                  what later integrity checks compare against.
 *
 * Everything read here is untrusted input (FreeHand treats repo content as such):
 * files that fail to parse are reported, never guessed at, never rewritten.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export interface CheckpointDirOptions {
  projectRoot: string; // directory containing .workfeed/
  sid: string;
  pid: number;
}

export interface CheckpointScan {
  boundaryLines: { obj: Record<string, unknown>; key: string }[];
  evidenceLines: { obj: Record<string, unknown>; key: string }[];
  badFiles: { file: string; reason: string }[];
  missingEvidence: { cpId: string; path: string }[];
  checkedpointsDirUsed: string;
}

export interface CheckpointFile {
  v?: number;
  id?: string;
  task?: number;
  claim?: string;
  basis?: unknown;
  supersedes?: unknown;
  evidence?: { path?: unknown }[];
  ts?: string;
  [k: string]: unknown;
}

export function checkpointDirOf(projectRoot: string): string {
  return join(resolve(projectRoot), ".workfeed", "checkpoints");
}

export function scanCheckpoints(opts: CheckpointDirOptions): CheckpointScan {
  const dir = checkpointDirOf(opts.projectRoot);
  const scan: CheckpointScan = {
    boundaryLines: [],
    evidenceLines: [],
    badFiles: [],
    missingEvidence: [],
    checkedpointsDirUsed: dir,
  };
  if (!existsSync(dir)) return scan;

  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    const abs = join(dir, file);
    let cp: CheckpointFile;
    try {
      cp = JSON.parse(readFileSync(abs, "utf8")) as CheckpointFile;
    } catch (err) {
      scan.badFiles.push({ file, reason: `unparseable JSON: ${(err as Error).message}` });
      continue;
    }
    if (typeof cp.id !== "string" || !cp.id) {
      scan.badFiles.push({ file, reason: "missing id" });
      continue;
    }
    const tsSec = typeof cp.ts === "string" ? Date.parse(cp.ts) / 1000 : 0;
    const ts = Number.isFinite(tsSec) ? Math.round(tsSec * 1000) : 0;
    const task = typeof cp.task === "number" ? cp.task : 0;
    const claim = typeof cp.claim === "string" ? cp.claim : undefined;
    const supersedes = Array.isArray(cp.supersedes) ? cp.supersedes.filter((s): s is string => typeof s === "string") : [];
    const basis = Array.isArray(cp.basis) ? cp.basis.filter((b): b is string => typeof b === "string") : [];
    // Normalized evidence reference set (valid string paths, deduped, sorted) — order
    // changes are not a semantic edit, but adding / replacing / removing a reference is.
    const evidencePaths = [...new Set(
      (Array.isArray(cp.evidence) ? cp.evidence : [])
        .map((ev) => (typeof ev?.path === "string" ? ev.path : undefined))
        .filter((p): p is string => !!p),
    )].sort();
    // Content hash over the semantic payload (claim/basis/supersedes/task AND the
    // evidence references), so a model editing any of them under the same id produces a
    // DIFFERENT key. Re-import then appends a revision line instead of silently skipping
    // it — including deleting or replacing an evidence reference, which is otherwise
    // invisible because the stale evidence_reg line stays in the append-only journal.
    const cpHash = createHash("sha256")
      .update(JSON.stringify({ claim: claim ?? null, basis, supersedes, task, evidence: evidencePaths }))
      .digest("hex")
      .slice(0, 16);
    scan.boundaryLines.push({
      obj: {
        v: 4, ts, sid: opts.sid, task, pid: opts.pid, t: "boundary",
        cpId: cp.id,
        cpHash,
        claim,
        supersedes,
        basis,
        evidence: evidencePaths,
        source: file,
      },
      key: `boundary:${opts.sid}:${cp.id}:${cpHash}`,
    });

    if (Array.isArray(cp.evidence)) {
      for (const ev of cp.evidence) {
        const rel = typeof ev?.path === "string" ? ev.path : undefined;
        if (!rel) {
          scan.badFiles.push({ file, reason: "evidence entry missing path" });
          continue;
        }
        const absEv = resolve(opts.projectRoot, rel);
        if (!existsSync(absEv)) {
          scan.missingEvidence.push({ cpId: cp.id, path: rel });
          continue;
        }
        const sha256 = createHash("sha256").update(readFileSync(absEv)).digest("hex");
        scan.evidenceLines.push({
          obj: {
            v: 4, ts, sid: opts.sid, task, pid: opts.pid, t: "evidence_reg",
            cpId: cp.id, path: rel, sha256, source: file,
          },
          key: `evidence_reg:${opts.sid}:${cp.id}:${rel}`,
        });
      }
    }
  }
  return scan;
}
