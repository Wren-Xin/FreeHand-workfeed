# FreeHand-workfeed wire protocol (v4)

Status: `schemaVersion = 4` — see [../schemas/workfeed-event-v4.schema.json](../schemas/workfeed-event-v4.schema.json). Versioning follows a three-axis policy (wire / package / source): the wire version changes only when line syntax breaks, independently of package releases and source commits.

## What this protocol is

An append-only JSONL journal derived from FreeHand's CallTrace by import. The trace is the
source of truth; the journal is a replayable projection with attribution added (deliberately
pointer-level — request/response bodies stay in the trace, not copied).
Derived digests are computed from the journal by replay, never accumulated in memory.

## Event-semantics split (four ways, never merged)

| Semantics | Event type | Source |
|---|---|---|
| model call | `call` | CallTrace request/response rows |
| context edit | `ctx_edit` | CallTrace edit rows (counts only; hashes stay in the trace) |
| unparsed record | `note` | any other valid trace row (not request/response/edit), raw preserved |
| task boundary / evidence | `boundary` / `evidence_reg` | model-maintained `.workfeed/checkpoints/` files, registered by import (first-seen evidence hash = integrity anchor) |

Event types are four-way separated on purpose: context, model calls, unparsed records, and
boundary claims never share a type. Consumers may correlate them (e.g. retries between two
boundaries) but must never merge their semantics.

## Envelope

Every line: `v` (4), `ts` (epoch ms, the **source event time** — not a global sort key),
`sid` (trace dir name), `task` (0 until
the boundary contract assigns attribution), `pid` (importer), `t` (type), `key` (idempotency
join, **sid-namespaced** — `call:<sid>:n:phase:attempt` shape — unique within a journal so a
shared multi-session journal never collides two sessions that reuse a call number). The optional
`item` (work item id, ≥1) is reserved and absent on all lines produced today.

**Ordering:** `ts` preserves each event's own timestamp. Import emits per semantic pass
(calls, then context edits, then notes, then boundaries) and a journal may append several
sessions, so **no global non-decreasing order is guaranteed** across the file. Consumers that
need chronological order must sort by `ts` (and `sid`) themselves.

## Line syntax

UTF-8 without BOM, one JSON object per line, append-only. Import is **idempotent**: re-running
import against the same journal skips calls already present (matched by `key`).

## Integrity (inherited from pi-workfeed 0.3.0 discipline)

- a trailing line cut by a crash is tolerated and reported (`truncatedTail`), never silent;
- a corrupt line in the middle is reported with its line number, never dropped;
- unknown trace record kinds become `note` lines with the raw record — never discarded;
- failure of a model call is `call` end with `ok:false`; `--json tool_end` carries no
  `isError` field (verified 2026-12-19), so failure classification lives at the call level.
  On `ok:false` the line always carries `status` (normalized to `"unknown"` when the provider
  gave none) so it stays schema-valid, and preserves the upstream `error` string verbatim when present;
- a checkpoint edited under the same `cpId` is **visible**: the boundary line carries a `cpHash`
  over its semantic payload — claim / basis / supersedes / task **and its evidence references** —
  and the idempotency key includes it, so re-import appends a revision line rather than skipping
  the change. Adding, replacing or deleting an evidence reference is therefore visible too, even
  though the stale `evidence_reg` line stays in the append-only journal (replay reports it as a
  fact, not a verdict).

## Known boundaries

- `usage` is the provider's per-call object, passed through verbatim — not normalized, not
  summed; the FreeHand meter line is a roll-up and is only a cross-check, never a source.
- `task` is 0 on call/ctx_edit/note lines (per-call attribution is not yet defined) and may
  carry the checkpoint's `task` field on `boundary`/`evidence_reg` lines. Absence of
  attribution is recorded as absence; it is never inferred.
- If FreeHand's `gc` collected a trace, import reports the missing `requests.jsonl` as an
  error — absence of a trace is not an empty journal.
