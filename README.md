# FreeHand-workfeed

[![test](https://github.com/Wren-Xin/FreeHand-workfeed/actions/workflows/test.yml/badge.svg)](https://github.com/Wren-Xin/FreeHand-workfeed/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/Wren-Xin/FreeHand-workfeed/blob/main/LICENSE)

A read-side evidence and feedback layer for [FreeHand](https://github.com/microsoft/FreeHand), Microsoft's minimalist agent harness. FreeHand-workfeed replays the official CallTrace into an append-only JSONL journal, aggregates a model-readable digest, and anchors model-written evidence with content hashes — attribution and feedback on top of a trace FreeHand already records, with no collection code of our own.

中文简介：FreeHand-workfeed 是 FreeHand 编码 agent 的证据与反馈层。FreeHand 已把每次模型调用的完整请求与响应记入外置 CallTrace，本件不复采、不重记，只做读取：把 trace 重放为追加式 JSONL 账（wire v4），聚合出模型可读的 digest（调用、失败、重试、边界观察、证据完整性各节分列），并把模型在任务边界自写自登记的证据文件以内容哈希锚进账本。安装与用法见文末[中文速用](#中文速用)。

**Contents:** [How it works](#how-it-works) · [Install](#install) · [The boundary contract](#the-boundary-contract) · [What the digest looks like](#what-the-digest-looks-like) · [Privacy](#privacy) · [Limitations](#limitations) · [Verification](#verification) · [中文速用](#中文速用) · [License](#license)

## How it works

FreeHand records every model call — full request and response, content-addressed, verified by its own `freehand trace --verify`. What it does not give you is a question-answering layer on top: usage is a per-session roll-up, the trace format is internal, and nothing correlates calls with the task boundaries the model crossed. That correlation is where this project lives.

```text
FreeHand session ── CallTrace (official: requests.jsonl + blobs.jsonl)
  │
  └─ import ────────────────► JSONL journal   (append-only, wire v4, idempotent)
                               workfeed.jsonl
  │
  ├─ model-written checkpoints ─► boundary / evidence_reg lines (first-seen hash = anchor)
  │
  └─ replay ────────────────► digest          (derived: rebuilt, never authoritative)
                               facts only, no scores
  │
  ▼  read by the model, with the bundled skills
"where did the retries cluster, and does any evidence no longer match its hash"
```

The arrows only go one way. Import writes the journal from the trace; the digest is computed from the journal by replay, never accumulated in memory; checkpoint files are read as untrusted input and registered into the journal, never trusted directly. That is why re-importing the same trace emits nothing new, and why the digest of a journal this process never saw is still byte-identical on every rebuild.

Every line carries the envelope `v · ts · sid · task · pid · t · key`; the `key` makes import idempotent (`call:5:end:2` is the same line no matter how many times you import). Here are two real lines, verbatim from a real session (session id shortened, nothing else edited):

```json
{"v":4,"ts":1766139995000,"sid":"<sid>","task":0,"pid":4242,"t":"call","phase":"start","n":1,"turn":0,"items":4,"newItems":4,"bytes":1261,"key":"call:1:start"}
{"v":4,"ts":1766139996500,"sid":"<sid>","task":0,"pid":4242,"t":"call","phase":"end","n":1,"attempt":1,"ok":true,"durMs":1451,"usage":{"input_tokens":736,"output_tokens":42,"total_tokens":778},"key":"call:1:end:1"}
```

- `usage` is the provider's per-call object, passed through verbatim. FreeHand's meter line is a roll-up; if the two disagree, the journal is the source.
- Failure is `phase:"end"` with `ok:false`. FreeHand's `--json` stream carries no `isError` on `tool_end` (verified 2026-12-19), so failure classification happens at the call level, never at tool level.
- `task` is 0 on call lines and may carry the checkpoint's own task index on boundary lines; attribution beyond that is not inferred.

The field tables, per-type rules and envelope requirements live in [`docs/schema.md`](docs/schema.md); the machine-checkable twin is [`schemas/workfeed-event-v4.schema.json`](schemas/workfeed-event-v4.schema.json), and `test/schema-docs.test.mjs` fails if the prose and the schema drift apart.

## Install

| Requirement | Support statement |
|---|---|
| Node.js | 22.18.0 or newer. The CLI and test suites import TypeScript sources directly, relying on Node's native type stripping; it shipped unflagged in 22.18 (the test command's `--experimental-strip-types` is kept only for older 22.x). Verified on 22.21.1: the full suite (with the flag) and the CLI (without it) both pass, so Node 22 LTS works and 23.6 is not required |
| FreeHand | 0.1.6 tested on Ubuntu 24.04. Alpha releases move; see [Limitations](#limitations) |
| OS | Windows 11 (development) and Ubuntu 24.04 (real-session verification). macOS untested |

```bash
npm i -g freehand-workfeed
```

### Usage

```bash
freehand-workfeed import --session <sid> [--home ~/.freehand] --out workfeed.jsonl [--project .]
freehand-workfeed digest --journal workfeed.jsonl [--evidence-root .] [--title <name>]
freehand-workfeed replay --journal workfeed.jsonl [--evidence-root .]
```

`--session` accepts a bare session id (with `--home`), a session directory under `sessions/`, or a trace directory directly. Import is idempotent: run it after every session, or again after a resume — it appends only what is new.

The `skills/` directory ships three standard Agent Skills files (`checkpoint-contract`, `workfeed-analysis`, `experience-ledger`) and `commands/workfeed.md` ships a `/workfeed` slash command. Copy the skills into `~/.freehand/skills/` (or the project's `.agents/skills/`) and the command into `~/.freehand/commands/`; FreeHand tells the model they exist, and the model decides when to use them — no injection, in keeping with FreeHand's design.

## The boundary contract

FreeHand gives the model no todo tool and no task tracker — by design. What it does give is a writable filesystem. This project turns that into a lightweight contract the model maintains itself:

```text
<project>/.workfeed/checkpoints/cp-NNN.json    one file per boundary, never edited after writing
<project>/evidence/<cpId>/...                  evidence files the checkpoints reference
```

A checkpoint is a claim with its basis kept separate, plus optional evidence references and an explicit `supersedes` list:

```json
{
  "v": 1, "id": "cp-007", "task": 1,
  "claim": "login 500 reproduced; cause narrowed to the session middleware",
  "basis": ["tests/session_test.py output FAIL"],
  "evidence": [{ "path": "evidence/cp-007/500-trace.log" }],
  "supersedes": ["cp-006"], "ts": "2026-12-19T13:06:35Z"
}
```

Rules, and why they are what they are:

- **Append-only.** To revise a boundary the model writes a new file with `supersedes` pointing at the old one. Editing an old file breaks the audit trail — and is visible in the journal. Revision counts become countable facts instead of guesses.
- **The journal is the anchor, not a trust root.** Evidence files live on disk where the model can reach them, so a hash recorded in a model-editable checkpoint proves nothing — a model that changed a file can recompute that hash too. Instead, import computes each evidence file's hash at first registration and records it in the journal, which is importer-written and append-only. Be precise about what this buys you, because it is less than tamper-proofing: the model runs with the same user permissions as the journal, so it *can* edit the journal file. What the design guarantees is the difference between three things, and the digest never blurs them:
  1. the **first-registered hash** — what import observed when the evidence was first seen;
  2. **later differences** — a replay that finds the current file (or journal) inconsistent with that first observation reports `evidence mismatch` as a fact;
  3. **tamper-proof records under an external trust root** — *not implemented*. Nothing here prevents a same-permission process from rewriting history; it only makes undetected rewriting harder (append-only + first-seen + recomputation), and a sophisticated edit that also updates the journal consistently will not be caught.
  Reading the first two as the third is the one mistake this section exists to prevent.
- **Framework makes zero inferences.** Checkpoints, claims and supersede links are model-asserted and labeled as such in the digest. Absence is recorded as absence. Three boundary facts are reported separately — checkpoint count and chains, call failures, retries — and never merged into a composite "quality" metric; whether those facts correlate with outcomes is a hypothesis for accumulated data, not a built-in score.
- **Framework makes zero inferences.** Checkpoints, claims and supersede links are model-asserted and labeled as such in the digest. Absence is recorded as absence. Three boundary facts are reported separately — checkpoint count and chains, call failures, retries — and never merged into a composite "quality" metric; whether those facts correlate with outcomes is a hypothesis for accumulated data, not a built-in score.

## What the digest looks like

One real headless session (`deepseek-flash`, one prompt): rebuilt offline from the journal. Sections with no data are omitted entirely — absence is silence, not zero.

```text
# Workfeed digest — smoke-b4

> Generated from an append-only journal by replay. Facts only; no scores. Model-asserted data is labeled.

## sessions
- trace

## model calls
- calls started: 1, responses recorded: 1
- failures (ok:false): 0
- retried calls (attempt>1): 0
- usage totals (sum over ok ends): input_tokens=736, output_tokens=42, total_tokens=778
```

The `usage totals` line is the cross-check point: it matched the session's `--json` result event exactly (736/42) on the run above. Sections `## boundary observations` and `## evidence integrity` appear once the model writes checkpoints and evidence; the latter reports `evidence mismatch (fact, not verdict)` lines when a registered file no longer matches its first-seen hash, and `evidence missing at replay time` when a registered file is gone.

## Privacy

A CallTrace contains everything the model saw — full request and response bodies, including any secrets that passed through the session. The journal and digest inherit that exposure: the journal keeps token counts and byte counts per call but does not copy request bodies (blobs stay in the trace, referenced by position), while a digest is small and derived and can be deleted freely. Treat the trace, the journal and any shared digest as sensitive; do not attach a trace from a session with credentials in it to a public issue.

## Limitations

- **FreeHand is Alpha.** The trace layout and record format have drifted between 0.1.x releases (the docs and the source disagreed once already; the source won, machine-verified 2026-12-19). Path resolution is isolated in one module, but every FreeHand upgrade needs a re-run of the smoke matrix before you trust a new import.
- **No cost model.** Provider usage objects are passed through verbatim and summed; pricing is left to you.
- **No external trust root.** Journal and evidence live under the same user permissions as the model; integrity checking is detection (first-seen hash vs. recomputation), not prevention. If you need tamper-proof records, that requires an independent permission boundary or external signing, which this project deliberately does not add yet.
- **Attribution is shallow by design.** Per-call task attribution does not exist until the model writes checkpoints; the framework does not guess.
- **One producer, one writer.** Import assumes a single journal per output path; concurrent imports to the same file are not serialized.

## Verification

Reproduce the suite yourself from a git checkout:

```bash
node --experimental-strip-types test/run.mjs     # ends with ALL SUITES PASS (12 suites)
```

The suites run against fixtures, and a fixture can only prove the code matches our description of FreeHand's trace format. Real sessions were therefore run end to end on Ubuntu 24.04 (FreeHand 0.1.6, containerized, `deepseek-flash`): headless session, resume continuation (trace appended, `freehand trace --verify` 4/4), re-import idempotency, gc orphan handling, and a digest↔usage cross-check that matched the result event exactly. The multi-model format matrix is not yet covered — only one provider key was available.

## 中文速用

- 安装：`npm i -g freehand-workfeed`（Node ≥ 23.6）。
- 三条命令：`import`（trace → 追加式 JSONL，幂等）、`digest`（模型可读摘要）、`replay`（聚合事实，JSON 输出）。`--session` 接会话 id、会话目录或 trace 目录，跑完会话或 resume 之后随时重跑。
- 边界契约：模型在子任务边界写 `.workfeed/checkpoints/cp-NNN.json`（修订＝新文件 + `supersedes`），证据文件放 `evidence/` 并在 checkpoint 里登记路径；import 首次登记即算哈希入账，事后复算，对不上记 `evidence mismatch`（事实陈述，不是判决）。**注意**：账本与模型同属一个用户权限边界——本件提供的是「首见哈希 + 事后对账」的**发现能力**，不是防篡改；外部信任根（独立权限主体或外部签名）尚未实现，不要把前者误当后者。
- 三个 skills 拷进 `~/.freehand/skills/`，`commands/workfeed.md` 拷进 `~/.freehand/commands/` 即得 `/workfeed` 命令；FreeHand 只告知不注入，用不用模型自己定。
- 敏感性：trace 里有模型看过的全部原文（含可能经过会话的密钥）；journal 只留用量与字节数、不复制请求体，digest 可随删。别把带凭据会话的 trace 贴公开 issue。

## Acknowledgements

Independent of microsoft/FreeHand; neither project endorses this one. The read adapter is based on FreeHand's MIT-licensed source and docs; if its prompt or code is ever derived, its copyright notice will be retained per MIT. The evidence-ledger approach follows the same line as [pi-workfeed](https://github.com/Wren-Xin/pi-workfeed) (collection → attribution → feedback for the pi agent); this project drops the collection step — FreeHand's official CallTrace already does it — so the work concentrates on attribution and feedback.

## License

MIT — see [LICENSE](LICENSE).
