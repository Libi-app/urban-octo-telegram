# Release, deployment and verification checklist

The site is published by GitHub Pages from the `main` branch of `Libi-app/urban-octo-telegram`
(https://libi-app.github.io/urban-octo-telegram/). The old repository `huangswork-ops/Huangs` receives the same commits so
its address can keep offering the library move.

## Release channels

| Channel | What it is | Where |
|---|---|---|
| **Stable** | A version that passed every step below, including the GitHub test run and the live check | GitHub **Release** (e.g. `libi-14.10`), tagged on `main`; announced in `CHANGELOG.md` |
| **Testing** | Work in progress: a commit on `main` between releases, or a build marked **pre-release** on GitHub | the claude.ai preview copy; GitHub pre-releases (`v14.11-test.1`) |

Users only ever see a new version when `version.json` changes, which happens only in a stable release, so in-between
commits (tests, documents) do not prompt anyone to update. A security fix sets `"security": true` and a one-line `note` in
`version.json`, which shows users a red "Security update … ready" notice.

## Every release

1. **Change** — one part per update.
2. **Seal** — `node tools/seal.mjs` (security policy hashes, module fingerprints, offline list). Refuses if a third-party file differs from `deps.lock.json`.
3. **Test locally** — `bash tests/run.sh` (all suites must pass; the runner fails on any FAIL line).
4. **Speed check** — on the owner's PC, fresh page, 2 runs, best counts; `node tools/perf-compare.mjs <previous> <new>`.
   Blocking: frame time > 25 % and ≥ 2 ms worse; open/file read > 10 % and ≥ 20 ms; first frame > 50 % and ≥ 50 ms;
   startup size > 5 % and ≥ 5 KB; any new freeze over 50 ms; any leak. Frame-time flags are settled with the same-page A/B (`diag/ab.js`).
5. **Write it down** — `DEVLOG.md` entry; `CHANGELOG.md` entry (Security section for anything security-related).
6. **Version** — `<meta name="release">` and `version.json` (`release`, optional `security` and `note`).
7. **Commit and push** — with the required trailers; push to `Libi-app/urban-octo-telegram` and `huangswork-ops/Huangs`.
8. **GitHub checks** — the `Tests` workflow must be green (release checks, OSV scan, six test groups in Chromium and Edge);
   both Pages builds must succeed (`gh run list`). If a Pages build is stuck behind another, re-run it.
9. **Live check** — open both addresses in a real browser on the owner's PC: right version, 0 errors in Libi's log, the
   changed feature works, the old address shows the move bar.
10. **Publish** — update the claude.ai preview copy (without the security policy and fingerprints).
11. **Release** — the owner creates the GitHub Release in the repository's **Releases → Draft a new release**: tag `libi-X.Y`
    on `main` (e.g. `libi-14.11`), title "Libi X.Y", notes = that version's `CHANGELOG.md` section. A testing build uses a tag like
    `libi-X.Y-test.1` with "Set as a pre-release" ticked. (Claude's sessions are not allowed to create releases.)
12. **Report** — what changed, what was tested, what could not be tested, and what the owner needs to do.

## If something goes wrong after release

- Fix forward if the fix is small and tested; otherwise revert the commit, seal, push, and confirm both Pages builds.
- A security problem: fix, release with `"security": true` and a note, record it in `docs/SECURITY-FIXES.md` and the
  Security section of `CHANGELOG.md`, and credit the reporter if they want it.

## Third-party updates

Dependabot opens a pull request when three.js releases a new version (merging it alone changes nothing Libi runs).
Update with `node tools/vendor-three.mjs`, run all tests, approve with `node tools/deps.mjs --approve` (rewrites
`deps.lock.json`, `sbom.cdx.json` and `docs/DEPENDENCIES.md`), set the version in `package.json`, and release as above.
