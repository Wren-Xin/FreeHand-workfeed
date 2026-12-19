# FreeHand-workfeed wire protocol (v4)

Status: `schemaVersion = 4` — see [../schemas/workfeed-event-v4.schema.json](../schemas/workfeed-event-v4.schema.json). Versioning follows the three-axis policy (wire / package / source) inherited from pi-workfeed.

## What this protocol is

An append-only JSONL journal derived from FreeHand's CallTrace by import. The trace is the
source of truth; the journal is a lossless, replayable projection with attribution added.
Derived digests are computed from the journal by replay, never accumulated in memory.

## Event-semantics split (four ways, never merged)

| Semantics | Event type | Source |
|---|---|---|
| model call | `call` | CallTrace request/response rows |
| context edit | `ctx_edit` | CallTrace edit rows (counts only; hashes stay in the trace) |
| unparsed record | `note` | any other valid trace row, raw preserved |
| task boundary / evidence | `boundary` / `evidence_reg` | reserved (B2/B3) |

pi-workfeed's `turn`/`tool`/`todo` semantics are **not** reused for these: the two journals
may be joined at the digest level, but event types are never mapped across semantics.

## Envelope

Every line: `v` (4), `ts` (epoch ms, non-decreasing), `sid` (trace dir name), `task` (0 until
the boundary contract assigns attribution), `pid` (importer), `t` (type), `key` (idempotency
join, `call:n:phase:attempt` shape — unique within a journal).

## Line syntax

UTF-8 without BOM, one JSON object per line, append-only. Import is **idempotent**: re-running
import against the same journal skips calls already present (matched by `key`).

## Integrity (inherited from pi-workfeed 0.3.0 discipline)

- a trailing line cut by a crash is tolerated and reported (`truncatedTail`), never silent;
- a corrupt line in the middle is reported with its line number, never dropped;
- unknown trace record kinds become `note` lines with the raw record — never discarded;
- failure of a model call is `call` end with `ok:false`; `--json tool_end` carries no
  `isError` field (verified 2026-12-19), so failure classification lives at the call level.

## Known boundaries

- `usage` is the provider's per-call object, passed through verbatim — not normalized, not
  summed; the FreeHand meter line is a roll-up and is only a cross-check, never a source.
- `task` attribution is 0 on all lines until the boundary contract lands (B2). Absence is
  recorded as absence; it is never inferred.
- If FreeHand's `gc` collected a trace, import reports the missing `requests.jsonl` as an
  error — absence of a trace is not an empty journal.
