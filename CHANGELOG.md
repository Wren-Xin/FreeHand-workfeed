# Changelog

## [0.1.0] - unreleased

Initial public cut. Everything below is live and covered by the test suite
(`node --experimental-strip-types test/run.mjs`, 12 suites).

Added:

- **Import adapter** over FreeHand's official CallTrace (`src/import.ts`): replays
  `requests.jsonl` into an append-only JSONL journal (wire v4). Idempotent by `key`
  (`call:n:phase:attempt`); tolerant reading (a tail line cut by a crash is reported,
  a corrupt middle line is reported with its line number, unknown trace record kinds
  are preserved as `note` lines). A trace collected by `gc` is an error, not an empty
  journal.
- **Wire v4** (`schemas/workfeed-event-v4.schema.json` + `docs/schema.md`): FreeHand-native
  event types — `call` (one model-call attempt; per-call `usage` passed through verbatim),
  `ctx_edit` (transcript edit counts; hashes stay in the trace), `note` (unparsed record,
  raw preserved), `boundary` / `evidence_reg` (the boundary contract). Four-way event
  semantics never merge; failure classification lives at the call level because `--json`
  `tool_end` carries no `isError` (verified 2026-12-19).
- **Replay + digest** (`src/replay.ts`, `src/digest.ts`): deterministic, model-readable
  markdown. Facts only, no scores, no thresholds. Sections with no data are omitted.
  Three boundary facts reported separately (checkpoint chains / call failures / retries),
  never merged into a composite metric. `## evidence integrity` recomputes evidence hashes
  against the first-seen registration; `## anomalies` reports structural findings.
- **Boundary contract** (`src/checkpoints.ts` + `skills/checkpoint-contract`): the model
  writes append-only checkpoint files under `.workfeed/checkpoints/` (revision = new file
  + `supersedes`) and registers evidence files; import hashes them at first registration
  and anchors them in the journal. Integrity checking is detection, not prevention — the
  model shares the journal's permission boundary, and no external trust root is claimed.
- **CLI** (`src/cli.ts`): `import`, `replay`, `digest`. Node >= 22.18.0 (native type
  stripping; verified on 22.21.1).
- **Skills and command**: `checkpoint-contract`, `workfeed-analysis`, `experience-ledger`
  (standard Agent Skills format) and a `/workfeed` slash command.
- **CI**: test workflow (Node 23/24 matrix + `npm pack` manifest check).

Verified on real sessions (Ubuntu 24.04, FreeHand 0.1.6 containerized, `deepseek-flash`):
headless session, resume continuation with `freehand trace --verify` 4/4, re-import
idempotency, gc orphan handling, and a digest↔usage cross-check that matched the result
event exactly. The multi-model matrix is not yet covered.
