---
name: checkpoint-contract
description: Task-boundary and evidence contract for FreeHand sessions. Teaches the model to write append-only checkpoint files at subtask boundaries and register evidence files with content hashes, so import can anchor them into the workfeed journal. Use when working on multi-step tasks where verifiable progress matters.
---

# Checkpoint contract

You maintain your own task boundaries. This skill describes a file convention that lets an
importer turn those boundaries into verifiable journal facts. Nothing here is enforced by the
harness — it only works if you actually write the files.

## Where

```
<project>/.workfeed/checkpoints/cp-NNN.json      one file per boundary, never edited after writing
<project>/evidence/<cpId>/...                    evidence files referenced by checkpoints
```

Append-only means: to revise a boundary, write a NEW file with a new id and a `supersedes`
list pointing at the old ones. Editing an old file breaks the audit trail and will be visible
in the journal.

## Checkpoint file

```json
{
  "v": 1,
  "id": "cp-007",
  "task": 1,
  "claim": "login 500 reproduced; cause narrowed to the session middleware",
  "basis": ["tests/session_test.py output FAIL", "trace grep of middleware stack"],
  "evidence": [{ "path": "evidence/cp-007/500-trace.log" }],
  "supersedes": ["cp-006"],
  "ts": "2026-12-19T13:06:35Z"
}
```

Rules:

- `claim` and `basis` are separate. A claim without recorded basis is weaker; write the basis
  you actually have, not the basis you wish you had.
- `evidence` entries are paths relative to the project root. Point at files that genuinely
  support the claim: a failing test output, a diff, a commit hash written to a file, a
  reproducible script. The importer hashes them at registration time; that hash, recorded in
  the journal, is the anchor later integrity checks compare against. If you change an evidence
  file after registration, the mismatch is recorded as a fact — register a new file instead.
- Write a checkpoint when a subtask boundary is reached: a diagnosis made, a fix landed, a
  decision taken. Don't write one per tool call.
- If you stop using an earlier conclusion, supersede it explicitly. Withdrawn conclusions that
  stay unreplaced are how wrong decisions survive.

The framework does not verify your claims. What it does is make them checkable after the fact.
That is the value: write checkpoints you would be comfortable rereading.
