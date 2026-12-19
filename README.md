# FreeHand-workfeed

[![test](https://github.com/Wren-Xin/FreeHand-workfeed/actions/workflows/test.yml/badge.svg)](https://github.com/Wren-Xin/FreeHand-workfeed/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/Wren-Xin/FreeHand-workfeed/blob/main/LICENSE)

I built FreeHand-workfeed because [FreeHand](https://github.com/microsoft/FreeHand) matches an idea I care about: give the model more control over its own work. FreeHand provides the runtime. This project adds evidence and feedback, so the model can read what happened, check the basis of earlier claims and carry useful experience into later work.

The intended reader is primarily the model. The tool does not prescribe a workflow or inject one.

## What it does

FreeHand-workfeed reads the CallTrace that FreeHand already records. It produces:

- an append-only JSONL journal of model calls, retries, token usage and context edits;
- a Markdown digest for model or human review;
- JSON replay data for scripts and other tools;
- records of task checkpoints and evidence-file hashes.

It does not collect a second copy of the session, upload data or add telemetry.

## Requirements

- Node.js 22.18.0 or newer
- FreeHand 0.1.6
- Linux is the tested platform. Real-session verification used Ubuntu 24.04; macOS and Windows are not currently verified.

FreeHand is still Alpha. After upgrading it, run the import and replay checks again before relying on old assumptions about its trace format.

## Install

```bash
npm install -g freehand-workfeed
```

## Usage

Import a session, then generate a Markdown digest or JSON replay data:

```bash
freehand-workfeed import \
  --session <session-id> \
  --home ~/.freehand \
  --out workfeed.jsonl \
  --project .

freehand-workfeed digest \
  --journal workfeed.jsonl \
  --evidence-root . \
  --title my-session > digest.md

freehand-workfeed replay \
  --journal workfeed.jsonl \
  --evidence-root . > replay.json
```

Use `--home` with a bare session ID. `--project` is only needed when importing checkpoints. `--evidence-root` defaults to the current directory.

`--session` accepts:

- a session ID, used together with `--home`;
- a session directory under `sessions/`;
- a directory containing `requests.jsonl` directly.

Import is idempotent, so it is safe to run again after a session or resume. Multiple sessions can share one journal; their keys are session-scoped. Do not run concurrent imports into the same file.

Use `freehand-workfeed --help` for the full command syntax.

## Checkpoints and evidence

Checkpoints connect session activity with claims about the work. A checkpoint records what the model concluded, the basis for that conclusion and any supporting files.

```text
<project>/.workfeed/checkpoints/cp-NNN.json
<project>/evidence/<cpId>/...
```

Example:

```json
{
  "v": 1,
  "id": "cp-007",
  "task": 1,
  "claim": "The login 500 came from the session middleware",
  "basis": ["tests/session_test.py output FAIL"],
  "evidence": [
    { "path": "evidence/cp-007/500-trace.log" }
  ],
  "supersedes": ["cp-006"],
  "ts": "2026-12-19T13:06:35Z"
}
```

Use a new checkpoint with `supersedes` when revising an earlier conclusion. If an existing checkpoint is edited, the next import records its changed content as a revision.

For each evidence reference, import records the file's SHA-256 hash. Replay then checks the current file and reports missing files and hash mismatches.

Here, trustworthy evidence means that its source is identifiable and later changes can be checked. It does not mean that a model-written claim is automatically true. The tool keeps claims separate from their basis and does not turn them into a quality score.

This is not a tamper-proof audit log. The model, the journal and the evidence files normally share the same user permissions. A process that can rewrite all of them consistently can also rewrite the apparent history.

## Journal and digest

The journal uses wire format v4.

| Type | Contents |
| --- | --- |
| `call` | Model-call start and end, attempts, status, latency and provider usage |
| `ctx_edit` | Counts for transcript items removed, added and retained |
| `note` | Other valid CallTrace records, preserved as raw JSON |
| `boundary` | Checkpoint claims and revision information |
| `evidence_reg` | Evidence paths and their first-registered hashes |

The `usage` object is copied from the provider response without normalization. Call failures are represented by `ok: false`. Task attribution is not inferred beyond what checkpoints explicitly provide.

A short digest looks like this:

```text
# Workfeed digest — smoke-b4

## sessions
- trace

## model calls
- calls started: 1, responses recorded: 1
- failures (ok:false): 0
- retried calls (attempt>1): 0
- usage totals (sum over ok ends): input_tokens=736, output_tokens=42, total_tokens=778

## context edits
- edits: 0, items removed: 0, items added: 0
```

The digest is rebuilt from the journal each time. It can be deleted and regenerated without changing the journal.

See [docs/schema.md](docs/schema.md) for the format notes and [schemas/workfeed-event-v4.schema.json](schemas/workfeed-event-v4.schema.json) for the JSON Schema.

## For model readers

Read the digest before the journal. Start with these sections, when present:

1. `anomalies`
2. `boundary observations`
3. `evidence integrity`
4. `model calls` and `context edits`

Drill into the journal when you need an exact event or value. Treat checkpoint claims as model-written statements, not verified facts. If a section or field is absent, treat it as not recorded rather than filling in the gap.

The bundled `workfeed-analysis` skill describes this reading process. `experience-ledger` provides a plain Markdown convention for carrying evidence-linked lessons into later sessions.

## Skills and slash command

The repository includes three Agent Skills and a `/workfeed` command:

- `checkpoint-contract`
- `workfeed-analysis`
- `experience-ledger`

From a source checkout, install them for your FreeHand user with:

```bash
mkdir -p ~/.freehand/skills ~/.freehand/commands
cp -r skills/* ~/.freehand/skills/
cp commands/workfeed.md ~/.freehand/commands/
```

FreeHand lists the skills to the model, which reads them when relevant. The slash command inserts `commands/workfeed.md` as a prompt.

## Privacy

CallTrace contains full model requests and responses, including any credentials or private code passed through the session. The journal does not copy request bodies, but it still contains usage, paths, checkpoint text and raw non-standard trace records. Digests can also contain sensitive paths and claims.

Treat these files as private by default. Do not attach a raw trace to a public issue. The tool has no telemetry and does not upload or sync files.

## Current limits

- Only FreeHand 0.1.6 has been tested.
- There is no cost calculation; provider usage is only summed where numeric fields are available.
- There is no external signing or independent trust root.
- Concurrent writers to one journal are not serialized.
- Real-session coverage currently uses one provider configuration, not a multi-provider compatibility matrix.

## Development

```bash
npm test
npm run build
npm pack --dry-run
```

The test runner currently contains six suites. CI also packs and installs the tarball on Linux with Node 22.18 and 24, then runs the installed CLI.

Real-session checks were run on Ubuntu 24.04 with FreeHand 0.1.6 in a container. They covered headless use, resume, repeated imports, trace garbage collection and a comparison between journal usage and the session result event.

## Acknowledgements

This is an independent project and is not endorsed by Microsoft. The CallTrace adapter follows FreeHand's MIT-licensed source and documentation.

Related project: [pi-workfeed](https://github.com/Wren-Xin/pi-workfeed).

## License

MIT. See [LICENSE](LICENSE).
