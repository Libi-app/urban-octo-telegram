# Libi tests

These suites drive the real app in a headless browser and check what a user would see. They run on GitHub after every
push (`.github/workflows/tests.yml`) and can be run on any computer with Python, Node and git.

```
python3 -m venv .venv && . .venv/bin/activate
pip install playwright==1.63.0 && python -m playwright install chromium
bash tests/run.sh                      # every suite
bash tests/run.sh security storage     # some suites
LIBI_CHANNEL=msedge bash tests/run.sh  # in Microsoft Edge (python -m playwright install msedge first)
```

`tests/fixtures.py` builds every test file into `.fixtures/`:
- three real models are downloaded from the official three.js r187 release and checked against their SHA-256 (they are not
  stored in this repository);
- Libi's own simple models are in `tests/own/`;
- every broken, oversized and hostile file is generated in `fixtures.py`, so each attack is readable in one place.

| Suite | What it checks |
|---|---|
| security | damaged, oversized and tampered backups; safe Replace; script in names, tags, notes, pins, files and collections; broken GLB, OBJ, FBX, glTF, STL and PLY files |
| imports | every format still imports; real file type from the first bytes; zip bombs; 1,500-level trees; huge textures scaled down; no network requests from a model; Cancel, Escape and the time limit; nothing left after a failure |
| integrity | changed three.js and Libi files are refused by the release check, the browser and the offline cache |
| protect | Trusted Types cleaning; worker-script rules; frame guard; workers answer malformed messages; hostile part names; no leaks over 16 opens |
| storage | password-protected backups (wrong password, changed byte, cut-off, extra data, swapped parts); storage full; dropped connection; damaged records; a database that will not open; snapshots; delete clean-up; erase all |
| move | moving a library from the old address to the new one, and the same-tab fallback |
| smoke | start, import, library, viewer and panels on desktop and phone sizes |
| fixes, undo, cmdk, lgui, welcome | tester fixes, undo/redo, command search, lighting panel, welcome tour |
| sweep | clicks through every panel control looking for errors |
| fmts | every test file of every format opens without errors |

On GitHub the security suites also run in Microsoft Edge (Linux build). The weekly run also asks the OSV vulnerability
database about Libi's third-party code (`tools/osv-scan.mjs`).
