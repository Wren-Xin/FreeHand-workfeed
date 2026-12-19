# Contributing

This is a small, single-maintainer package. Reports and patches are welcome. For
anything beyond a typo fix, open an issue first so the direction is agreed before code.

- **Bugs** — use the bug report template. Include the FreeHand version, Node version and
  the `## anomalies` section of the digest; that is what makes a report diagnosable.
- **Security** — see [SECURITY.md](SECURITY.md). Report privately; never open a public
  issue for a vulnerability.

## Before a pull request

```bash
node --experimental-strip-types test/run.mjs     # what `npm test` calls; ends with ALL SUITES PASS
npm pack --dry-run
```

Both must pass. Notes on the things that are easy to get wrong:

- `test/run.mjs` holds a hardcoded suite list — register a new test file there or
  `npm test` will not run it.
- `test/schema-docs.test.mjs` enforces that `docs/schema.md` and
  `schemas/workfeed-event-v4.schema.json` agree (event types, envelope keys, version) and
  that no process artifacts leak into public files. If it fails, fix the drift, not the test.
- The wire version is a contract. Adding a field or event type is a wire-version decision,
  not a patch; discuss it before writing code. FreeHand itself is Alpha and its trace
  format moves — path resolution belongs in `src/trace-locator.ts` and nowhere else.
- The tarball ships an exact file set (`package.json` → `files`: `src`, `schemas`, `docs`,
  `skills`, `commands`). No `test/`.
- Framework inferences are a design violation, not a shortcut: absent data stays absent,
  model-asserted data is labeled as such, and separate facts are never merged into scores.
- Do not edit `CHANGELOG.md` — release notes are written by the maintainer.

## 版本与发布

wire / package / source 三轴版本独立演进，只有 wire 版是对外契约；发布清单与版本规则随
首个 Release 文档补齐。发版动作（tag / npm publish）由维护者执行。
