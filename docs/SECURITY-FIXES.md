# Vulnerabilities found and fixed (December 2026 security pass)

Each entry: what was wrong, what an attacker or accident could have done, the fix, and the test that now guards it.
Severity is judged for a local-only app (no server, no accounts): **High** = could lose a user's library or run
someone else's code in Libi; **Medium** = could freeze or crash the tab, or weaken a protection; **Low** = hardening.

| # | Found | Severity | Problem | Fix | Release | Guarded by |
|---|---|---|---|---|---|---|
| 1 | 15 Dec | High (reputation) | The site offered a zip of launcher scripts (.bat/.command) for offline use; Microsoft SmartScreen then listed the address as unsafe | Download removed; no downloads of any kind; Libi moved to a new address | v14.3, v14.5 | `tests/move.py`; site file review |
| 2 | 16 Dec | High | Restore → Replace erased the whole library before writing the backup; a damaged backup could leave nothing | Backup written first; old models removed only after full success; free-space check first | v14.4 | `security.py` (read failure mid-Replace, no space) |
| 3 | 16 Dec | Medium | Backups were trusted as given: unbounded header, file positions outside the file, repeated ids, non-image thumbnails, arbitrary texture records | Whole backup checked before anything is written; limits; problems listed and skipped | v14.4 | `security.py` (tampered, cut-off, oversized backups) |
| 4 | 16 Dec | Low | Three places inserted text as HTML without escaping (performance readout, panel titles, an old pop-up) | Escaped; one shared escape function | v14.4 | `security.py` (script in names, tags, notes, pins, files, collections) |
| 5 | 16 Dec | Medium | File type judged by name only; a renamed file reached the wrong reader | Real type read from the first bytes | v14.6 | `imports.py` (renamed GLB, text, image) |
| 6 | 16 Dec | Medium | 3MF (zip) was unpacked with no size check — a zip bomb could exhaust memory | Declared sizes, file count and growth ratio checked before unpacking | v14.6 | `imports.py` (150 KB → 150 MB bomb, 21,000-file zip) |
| 7 | 16 Dec | Medium | No limits on triangles, parts, nesting or texture size; deep trees could overflow the browser stack | Device-based limits, loop-based scene count, oversized textures scaled down | v14.6 | `imports.py` (1,500-level tree, 10,000 px texture) |
| 8 | 16 Dec | Medium (privacy) | A model could name files on any website; the browser tried to fetch them (blocked by the policy, but attempted) | Unsupplied files get an empty stand-in; a model never makes a network request | v14.6 | `imports.py` (zero requests) |
| 9 | 16 Dec | Medium | An import could run forever with no way out | Cancel button, Escape, 10-minute limit; failed or cancelled imports leave nothing | v14.6 | `imports.py` |
| 10 | 16 Dec | Medium | Third-party code was copied in but not fingerprinted; a changed file would have been used silently | SHA-256 lock, release check, import-map integrity, checked offline cache | v14.7 | `integrity.py` (changed three.js and Libi files refused) |
| 11 | 16 Dec | Low | Unused worker file (`workers/geo.js`) still shipped and cached | Removed | v14.8 | release review |
| 12 | 16 Dec | Medium | Any future HTML-escaping mistake would have let script into the page | Trusted Types: every HTML insertion passes a cleaner; worker scripts only from Libi | v14.8 | `protect.py` |
| 13 | 16 Dec | Low | Libi could be framed by another site (clickjacking); GitHub Pages cannot send the header | Refuses to run inside another site's frame on its github.io addresses | v14.8 | `protect.py` |
| 14 | 16 Dec | Low | Temporary links leaked: screenshots in the image viewer, and one per embedded image in every small-FBX open (a three.js behaviour) | Released on close / collected and released by Libi | v14.8 | `protect.py` (16 opens, flat) |
| 15 | 16 Dec | Low | A malformed message made a background worker go silent, leaving the page waiting | Workers answer with an error | v14.8 | `protect.py` |
| 16 | 16 Dec | Medium | One "storage full" error switched every later save to session-only, silently | Kept for the session with a clear message; later saves still work; dropped connections reopened | v14.9 | `storage.py` |
| 17 | 16 Dec | Medium | A damaged record or database could stop Libi from starting | Records repaired or set aside; Repair offer for a database that will not open; snapshots in separate storage | v14.9 | `storage.py` |
| 18 | 16 Dec | Medium (privacy) | Backups were plain files; anyone with the file could read it | Optional AES-256-GCM password protection, tamper-evident | v14.9 | `storage.py` |
| 19 | 17 Dec | Low | The update notice built its message as HTML from `version.json` | Built from text; release number validated | v14.10 | `protect.py` (script in the note, bad release number) |

## Found by the tests before release (never reached users)

- v14.8: the first HTML cleaner broke DAE and 3MF imports (their XML was cleaned as HTML).
- v14.8: opening a heavy model was slower under the cleaner (246 insertions per open) — results are now remembered.
- v14.9: a healthy model was reported as "repaired" because optional fields were absent.
- v14.9: after storage filled up, the import message still said "Imported" without "this session only".
- S6: on computers without a working graphics card, a 233,000-triangle import keeps the page busy for about 20 seconds
  (software drawing of thumbnails). On real graphics it takes 2.4 s with 0.25 s longest pause. Planned for the Phase 4 speed work.

## Known limits (accepted)

- GitHub Pages cannot send HTTP security headers (HSTS, nosniff, frame-ancestors); github.io already forces HTTPS, and
  Libi sets everything a page can set itself.
- `style-src` keeps `'unsafe-inline'`: Libi sets many inline style values; styles cannot run code under this policy.
- Import-map integrity and Trusted Types need recent browsers (Chrome/Edge 83+/127+, recent Safari and Firefox); older
  browsers keep the other protections.
- The claude.ai preview copy omits the security policy and module fingerprints (claude.ai serves its own copy).
