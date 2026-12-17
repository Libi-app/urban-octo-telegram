# Security policy — Libi

Libi is a 3D asset library and viewer that runs entirely in your browser: https://libi-app.github.io/urban-octo-telegram/.
There is no Libi server, no account and no sign-in. Models you open stay in your browser's storage on your device.

## Reporting a vulnerability

Please report security problems **privately**:

1. Open https://github.com/Libi-app/urban-octo-telegram/security/advisories/new ("Report a vulnerability").
2. Describe what you found, how to reproduce it (a sample file helps), and which browser and device you used.

Do not open a public issue for a security problem. For anything that is not a security problem, use
https://github.com/Libi-app/urban-octo-telegram/issues.

What to expect:
- an acknowledgement within **3 working days**;
- an assessment within **10 working days**, with a fix date for confirmed problems;
- credit in the changelog if you want it.

Please give us a reasonable chance to fix a problem before you talk about it publicly, and test only against your own
copy and your own files: Libi has no servers, so there is nothing of ours to scan.

## Supported versions

Only the **current release** at the address above is supported. Libi updates itself: when a new version is published, an
open Libi shows a notice ("New version … ready" or, for security fixes, a red "Security update … ready"), and the next
reload uses it. Older copies kept offline should be reloaded while online.

| Version | Supported |
|---|---|
| Latest release (see `CHANGELOG.md`) | ✅ |
| Anything older | ❌ — reload Libi to update |
| The old address huangswork-ops.github.io/Huangs/ | Kept only so libraries can be moved; use the new address |

## What is in scope

- Opening or importing a model, texture, archive or backup file that makes Libi run code, contact another site, leak data,
  crash, hang the tab, or damage the saved library.
- Anything that gets script into Libi's page (cross-site scripting), including through names, tags, notes or file contents.
- Weaknesses in password-protected backups (`docs/DATA.md` describes the format).
- A changed third-party file that Libi would load without noticing.

Out of scope: problems that need an attacker to already control your device or browser, browser bugs that are not caused
by Libi, and the old address's Microsoft Defender SmartScreen listing (being handled with Microsoft).

## How Libi protects you

A short summary — the details and tests are in `docs/SECURITY-FIXES.md`, `docs/DATA.md` and `tests/README.md`.

- **Nothing outside Libi runs.** A strict Content Security Policy allows only Libi's own files; Trusted Types make every
  piece of inserted HTML pass a cleaner; text is never run as code; Libi refuses to run inside another site's frame.
- **Every file Libi loads is fingerprinted.** Third-party code (three.js r187 and the libraries it bundles) is copied into
  the repository, listed with its SHA-256 in `deps.lock.json`, and checked at release, by the browser and by the offline cache.
- **Imported files are checked before use.** Real file type from the first bytes, size/texture/triangle/part/nesting limits,
  zip-bomb guard for 3MF, no network requests from a model, Cancel and a 10-minute limit, nothing left behind on failure.
- **Your data stays local and recoverable.** Backups are checked in full before anything is written; Replace never removes
  anything until the restore succeeded; optional AES-256-GCM password protection; automatic snapshots; damaged records are
  repaired or set aside; "Erase all Libi data" removes everything.
- **Every change is tested.** About 470 automated checks run on GitHub after every push, in Chromium and Microsoft Edge,
  plus a weekly vulnerability scan of the third-party code.

## Hosting

Libi is served by GitHub Pages over HTTPS. GitHub Pages does not let a site set its own HTTP security headers, so Libi sets
what a page can set for itself (Content Security Policy, Trusted Types, referrer policy) and guards against framing in code.
