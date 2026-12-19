# Changelog

## [0.1.1] - 2026-12-20

Added:

- **Publish workflow** (`.github/workflows/publish.yml`): on a `v*` tag push (or manual
  dispatch) it runs the full gate, builds, and `npm publish --access public --provenance` using
  the GitHub OIDC token (`id-token: write`) — the path that actually produces provenance, which a
  local publish cannot. Supports npm Trusted Publishing (no secret) or an `NPM_TOKEN` secret, and
  verifies the published version by installing it from the registry. `docs/RELEASING.md` updated.

## [0.1.0] - 2026-12-20

Initial public cut. Everything below is live and covered by the test suite
(`node --experimental-strip-types test/run.mjs`, 6 suites).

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
- **CLI UX**: `--help`/`-h`, `--version`/`-v`, unknown-option / unknown-command /
  missing-required / flag-missing-value checks, and concise one-line error output instead
  of stack traces.
- **Skills and command**: `checkpoint-contract`, `workfeed-analysis`, `experience-ledger`
  (standard Agent Skills format) and a `/workfeed` slash command.
- **CI**: test workflow (Node 22/23/24 matrix + `npm pack` manifest check) and a
  `pack-install-run` job that, on Linux (Node 22.18 and 24), builds, runs the full suite,
  packs the tarball, installs it into a clean prefix and exercises `--version`, `--help`
  and all three commands through the installed bin.
- **Release process**: `docs/RELEASING.md` runbook (versioning axes, pre-release gate,
  tag/publish/GitHub-Release steps, npm provenance + 2FA, post-release verification,
  failure handling). Process defined only — no release cut.

Fixed (pre-release hardening):

- **Installed CLI could not start**: the published `bin` pointed at `src/cli.ts`, which Node
  refuses with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` when the package is installed under
  `node_modules` (type stripping is disabled there). Added a zero-dependency build
  (`scripts/build.mjs`, Node's `stripTypeScriptTypes`) that emits `dist/*.js` and rewrites
  `.ts` specifiers; `bin`/`files`/`prepare` now target `dist/cli.js`. CI gained a
  `pack-install-run` job that packs the tarball, installs it into a clean prefix on Linux
  and runs the installed CLI end-to-end (Node matrix widened to 22/23/24).
- **Multi-session silent data loss**: idempotency and replay aggregation keys now include
  `sid`, so a shared journal no longer drops calls/checkpoints that reuse a call number or
  `cpId`.
- **Checkpoint edits were invisible**: `boundary` lines carry a `cpHash` of their semantic
  payload and the key includes it, so editing a checkpoint under the same id appends a
  visible revision (replay reports it as a fact) instead of being skipped.
- **Failed calls were schema-invalid**: `call` end lines with `ok:false` now always carry
  `status` (normalized to `"unknown"` when the provider gave none) and preserve the upstream
  `error`. Added `test/schema-validate.test.mjs`, which validates emitted lines against the
  real schema's required sets, consts and the `ok:false -> status` conditional.
- **Test suites failed on Windows**: fixture paths resolved via `new URL().pathname`
  (percent-encoded) now use `fileURLToPath`.
- **`edit` records were double-imported**: the `note` filter excluded `request`/`response`
  but not `edit`, so one trace edit produced both a `ctx_edit` and a `note(kind:"edit")`,
  inflating note counts and blurring the four-way event-semantics split. `edit` is now
  excluded from notes, with a regression test.
- **Overstated timestamp ordering**: the docs/schema promised a journal-wide non-decreasing
  `ts`, which does not hold — import emits per semantic pass (calls, edits, notes, boundaries)
  and a journal may append several sessions. The guarantee is relaxed to "preserve the source
  event time; no global ordering" (sort by `ts`/`sid` if a chronological view is needed).
- **Deleting/replacing a checkpoint's evidence references was invisible**: `cpHash` covered
  claim/basis/supersedes/task but not the evidence list, so removing a reference left the same
  key and the re-import was skipped (the stale `evidence_reg` line stayed, no revision). The
  normalized evidence reference set is now part of `cpHash` and recorded on the boundary line,
  with add / replace / remove regression tests.

Verified on real sessions (Ubuntu 24.04, FreeHand 0.1.6 containerized, `deepseek-flash`):
headless session, resume continuation with `freehand trace --verify` 4/4, re-import
idempotency, gc orphan handling, and a digest↔usage cross-check that matched the result
event exactly. The multi-model matrix is not yet covered.
