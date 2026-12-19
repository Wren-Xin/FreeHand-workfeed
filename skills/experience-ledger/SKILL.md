---
name: experience-ledger
description: Convention for keeping a cross-session experience ledger as plain markdown notes that reference workfeed digests. Use when the model should record reusable lessons from a session — what worked, what failed, with pointers to the digest facts that back them.
---

# Experience ledger

A lightweight convention: one markdown file per project at `.workfeed/experience.md`,
appended after a session's digest has been read. Each entry is short and evidence-linked.

```markdown
## 2026-12-19 — session 20261219-130635

- Session middleware was the cause of the login 500 (cp-003, supersedes cp-002's
  network-layer theory). Digest showed 2 retries before the boundary revised.
- Lesson: reproduce with the request log before forming a layer theory.
- Evidence: evidence/cp-003/500-trace.log
```

Rules:

- One lesson per bullet; lessons, not narratives.
- Link the claim to its checkpoint id or digest section — a lesson without a pointer is an
  opinion.
- Append, don't rewrite. Old entries that turn out wrong get a new entry saying so, with the
  superseding checkpoint id.
- This file is model-maintained and untrusted input for the journal; its value is to you
  across sessions, not to the audit trail.
