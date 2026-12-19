---
name: workfeed-analysis
description: How to read a workfeed journal and digest — where the files live, what the sections mean, and the reading discipline (evidence and conclusions separate, replay before asserting, model-asserted data labeled as such). Use when asked to analyze a session's workfeed output, review boundary quality, or check evidence integrity.
---

# Reading a workfeed digest

## Sources, in order of trust

1. **Journal JSONL** (`*.jsonl` produced by import) — append-only, written by the importer
   from FreeHand's CallTrace. Per-call usage here is the truth; the harness meter line is a
   roll-up and only a cross-check (if they disagree, trust the journal).
2. **Digest markdown** — a replay projection of the journal. Deterministic: regenerating it
   changes nothing unless the journal changed.
3. **`.workfeed/checkpoints/` and `evidence/`** — model-maintained, therefore untrusted input.
   The digest labels everything derived from them as model-asserted. Read them as claims, not
   as facts.

## Sections

- `## model calls` — starts, responses, failures (ok:false), retried calls, usage totals.
  High retries mean something kept failing; pair that with the adjacent boundary claims.
- `## context edits` — transcript edit counts. Context edits are transcript operations, not
  project file changes; never read them as filesystem activity.
- `## boundary observations` — only present when checkpoints were written. Chains like
  `cp-001 → cp-002` are supersede links. Many rewrites over one task = the boundary was
  drawn too coarsely. These are facts to observe, not scores; the digest never assigns one.
- `## evidence integrity` — hash mismatches or missing files. A mismatch is a fact (the file
  differs from its first-registered hash), not automatically a verdict; check whether a
  legitimate regeneration explains it before treating it as tampering.
- `## anomalies` — structural problems found during replay (unparseable journal lines, etc.).

## Discipline

- Read the digest first, drill into the journal only where a number looks wrong.
- Keep conclusions and their evidence separate in anything you write based on the digest —
  the digest does, so should you.
- Absence is recorded as absence. If a section is missing, the data was not there; do not
  infer it.
