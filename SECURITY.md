# Security Policy

`freehand-workfeed` is a local, read-side tool for the [FreeHand](https://github.com/microsoft/FreeHand)
agent harness. It has no sandbox, no service, and no network surface of its own: it reads
FreeHand's local CallTrace files, writes a local JSONL journal and a derived digest, and
runs nothing else.

## Trust boundary

- This package runs with the privileges of the user account. It does not isolate, contain,
  or elevate anything — and it does not protect anything either.
- The FreeHand model runs with the same user permissions as this package's files. The
  journal, the digest and the evidence directory are all within the model's reach.
  **Integrity checking here is detection, not prevention**: the first-registered evidence
  hash and the later recomputed comparison make inconsistent history visible; they are not
  a tamper-proof record, and no external trust root is implemented. A same-permission
  process that rewrites the journal and the evidence hashes consistently will not be caught.
- FreeHand itself has no sandbox: its commands run with your permissions and nothing asks
  first. The boundary around the agent is drawn by you (see FreeHand's `docs/security.md`
  and `docs/container.md`); this package sits entirely inside that boundary.

## What the files contain

- **The CallTrace is sensitive.** It holds full request and response bodies — everything
  the model saw, including any secrets that passed through the session. This package reads
  it but never copies request bodies into the journal; blobs stay in the trace, referenced
  by position.
- **The journal** keeps per-call metadata: usage objects, byte counts, latencies, context
  edit counts. Checkpoint claims, `basis` strings and evidence paths are model-written and
  carried over as-is.
- **The digest** is small, derived, and safe to delete; removing it costs nothing.
- Nothing is uploaded, synced, or transmitted. There is no telemetry.

## Reporting a vulnerability

Report privately through GitHub's private vulnerability reporting for this repository.
Never open a public issue. Include the FreeHand version and how the leak reproduces.
