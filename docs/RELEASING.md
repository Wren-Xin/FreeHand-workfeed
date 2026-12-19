# Releasing FreeHand-workfeed

Status: **process definition only — no release has been cut.** `package.json` is still
`0.0.0` and nothing is published to npm. This document is the runbook to follow when a
release is approved.

## Versioning policy (three axes)

| Axis | Where | Changes when |
|---|---|---|
| wire | `schemas/workfeed-event-v4.schema.json`, `v` field | only when line syntax breaks (independent of releases) |
| package | `package.json` `version` | each publish (semver) |
| source | git history | every commit |

The wire version and the package version move independently. A release does not bump the
wire version unless the journal format changed.

## Pre-release gate (all must pass before tagging)

1. `node --experimental-strip-types test/run.mjs` → `ALL SUITES PASS`.
2. `npm run build` → `dist/cli.js` present.
3. `npm pack` → tarball contains `dist/`, `schemas/`, `docs/`, `skills/`, `commands/` and
   `package.json`; no `src/`, no `test/`, no `node_modules/`.
4. Linux clean-install acceptance is green (the `pack-install-run` CI job on node 22.18 and 24,
   or the manual `/tmp` run on the VPS: pack → install into a clean prefix → `--version`,
   `--help`, and all three commands).
5. No uncommitted changes; `main` is the intended release commit.

## Cut a release (steps)

> Steps marked **[you]** must be done by the maintainer personally — they touch npm/GitHub
> credentials and 2FA. An agent can prepare everything up to that point but cannot complete them.

1. Update `CHANGELOG.md`: change the `## [x.y.z] - unreleased` heading to `## [x.y.z] - YYYY-MM-DD`
   and add a fresh `## [next] - unreleased` section above it if work continues.
2. Bump `package.json` `version` to `x.y.z` (must match the CHANGELOG heading).
3. Commit: `git commit -am "chore(release): x.y.z"`.
4. Tag: `git tag -s v0.1.0 -m "v0.1.0"` (signed if a signing key is configured; otherwise
   `git tag v0.1.0`).
5. Push branch and tag: `git push origin main && git push origin v0.1.0`.
6. **Publish with provenance — via CI (recommended).** Pushing the `v*` tag triggers
   `.github/workflows/publish.yml`, which runs the gate, builds, and `npm publish --access public
   --provenance` using the GitHub OIDC token (`id-token: write`). This is the only path that
   produces provenance — a local `npm publish` cannot mint it (no CI provider context). The
   workflow needs either **npm Trusted Publishing** configured for this repo+workflow (no secret),
   or an `NPM_TOKEN` repo secret. **[you]** (one-time setup on the npm/GitHub side).
   - Fallback **[you] local publish (no provenance)**: `npm publish --access public --provenance`
     from a logged-in `npm` session with 2FA — note `--provenance` fails locally with
     `provider: null`; publish without it and say so in the release notes.
7. **[you] GitHub Release**: create a release from tag `v0.1.0`, paste the CHANGELOG section as
   the body. (If the repo is protected, publish through the web UI.)
8. Post-release verification (see below).

## Post-release verification

```
# from a clean directory, install the published package (not the local tarball)
PREFIX="$(mktemp -d)"
npm install --prefix "$PREFIX" --no-audit --no-fund freehand-workfeed@0.1.0
BIN="$PREFIX/node_modules/.bin/freehand-workfeed"
"$BIN" --version                 # -> 0.1.0
"$BIN" --help >/dev/null && echo ok
# end-to-end on a real trace fixture
"$BIN" import --session <sid> --home <freehand-home> --out j.jsonl
"$BIN" replay --journal j.jsonl >/dev/null
"$BIN" digest --journal j.jsonl | head
```

Also confirm on npm: `npm view freehand-workfeed@0.1.0 dist.tarball` downloads and the
provenance attestation is visible (`npm audit signatures` or the package page).

## 2FA / provenance / access

- npm account must have 2FA enabled; publishing requires a granular access token or an
  interactive `npm login` with an OTP. **[you]**
- `--provenance` requires the package repository field to point at a public GitHub repo and the
  publish to run where it can reach the GitHub OIDC token (locally with a logged-in gh, or in CI).
- Consider a `latest`-only dist-tag; do not publish `next`/`beta` unless intended.

## Failure handling

- **Bad version published**: npm allows unpublish within 72h (`npm unpublish freehand-workfeed@0.1.0`);
  after that, deprecate instead: `npm deprecate freehand-workfeed@0.1.0 "reason"`. **[you]**
- **Never re-publish a version number**: bump to a patch (e.g. 0.1.1) and re-run the gate.
- **Tag pushed but publish failed**: delete the local+remote tag (`git push origin :refs/tags/v0.1.0`)
  and re-cut after fixing the cause; do not force-move a tag that others may have fetched.
- **Provenance missing**: do NOT re-publish the same version to add provenance — that collides
  with "never re-publish a version number". Instead, within the 72h unpublish window unpublish the
  version, then re-publish it once with `--provenance` from an environment that can reach the
  GitHub OIDC token. Past the window, deprecate the version and ship a patch (e.g. 0.1.1) with
  provenance. If provenance genuinely cannot be produced, publish WITHOUT it and say so in the
  release notes — an explicitly-accepted unsigned release is better than a version-number collision.
- **CI red after release**: treat `main` as broken; the fix ships in the next patch, not by
  rewriting the released tag.
