# Libi roadmap

*Last updated 16 December 2026 · Current release v14.2 · The owner adds to this plan over time*

**Re-planned 16 Dec 2026 at the owner's request: only what can be finished in 7 days (Wed 16 – Tue 22 Dec).** The day-by-day plan is below. Everything else is kept further down under "Later (not in the 7-day plan)", so nothing is lost.

How to read it: work goes in **phases**, and each phase is split into **parts** ("Phase 1 · Part 2"). A part is one release that can be tested on its own. Phases are grouped into **stages**.

**How the order was chosen (11 Dec 2026):** by what each part **depends on**, not by how easy it is.
- Foundations come first, so later features have a place in the UI, the data and the code structure from the start. Nothing gets built twice.
- A part never moves earlier just because it's easy, if that would force rework later.
- Each part lists what it **needs** (earlier parts) where that matters.

---

## How we work (set 11 December 2026)
1. **One part per update.** Each update is one part, such as "Phase 1 · Part 0", never a whole phase at once. Work on the next part starts only when the owner says **"Next update"**.
2. **Speed and compatibility are checked together on every update.**
   - **Speed:** the Phase 1 Part 0 speed check on desktop (the main target), compared against the previous release, plus the Galaxy A52 floor for the phone layout.
   - **Compatibility:**
     - WebGPU and the WebGL fallback;
     - desktop and phone layouts;
     - the GitHub site and the claude.ai artifact copy;
     - Chrome on the owner's PC.
   - **Every update:** automated tests on desktop and phone layouts plus the live check on the owner's PC. When a part uses something not every browser has, its fallback is built in the same part (for example, a manual "reload" where folder watching isn't available).
   - **Manual device checks only at the end of each stage** (A, B, C and D): Safari (iPhone, iPad, Mac), Firefox and a real phone, four checkpoints in total. Claude's test setup only has Chromium. *(Agreed 14 Dec 2026.)*
   - The owner reports mobile issues as they come up, using "Copy diagnostics" in Settings.
3. **Test run and diagnostics on every update.**
   - Run the automated tests (desktop and phone layouts) and a live run on the owner's PC.
   - Fix any bugs or related issues found before release, and report them.
   - **Every report ends with a short "What you need to do" list** of checks only the owner can do, such as a phone check, a Maya test, Safari or Firefox, or approving an account.
4. **End of each phase:** the report ends with a reminder of what the next phase contains (its parts, in one line each). *(Asked 15 Dec 2026.)*
5. **Release routine:**
   1. seal;
   2. tests;
   3. speed check;
   4. DEVLOG entry;
   5. commit and push;
   6. wait for the GitHub build;
   7. live check on the owner's PC;
   8. publish the artifact;
   9. report.

## Ground rules

**Libi works on its own.**
- **No outside services:** no dependence on Claude, paid services or any online AI.
- **Own copies:** any open-source code or trained model is copied into the project once, with its licence, never downloaded from someone else's site at runtime.
- **Optional add-ons:** extra features, such as AI, are add-ons. With them off or missing, the rest of the app works as before.
- **Cloud is optional too (local-first):** your library always lives on your device first. Libi keeps working offline, syncs when back online, and everything can be exported.
- **No lock-in:** the cloud backend must be open source and able to run on our own server, so no single company can switch Libi off.

**Desktop first, works everywhere.**
- **Libi is a desktop app first.** Windows and Mac computers and laptops are the main target, and features and quality are designed for them.
- **It also supports other devices:** tablets (iPad, Android) and phones (iPhone, Android), with the phone layout.
- **The Galaxy A52 (2021, mid-range) is the floor, not the bar.** It's the weakest device Libi must still run acceptably on: open a typical game-ready model and orbit it smoothly at Balanced quality. Very low-end budget phones are not a target.
- **Never made worse to fit the floor.** Desktop quality and features are never reduced because of weaker devices. Instead, Libi scales:
  - High on desktop;
  - Balanced or Low on weaker devices, chosen automatically and changeable by the user.
- A feature that can't run well on a phone can be desktop-only, with a clear note on phones.

**Light on every device.**
- **No cost until used:** each new feature lives in its own file, loaded only when opened. The app's startup size (the main page is about 650 KB today) must not grow with every feature.
- **Zero cost when off:** a feature that isn't switched on adds no work to each frame.
- **Heavy work off the main thread:** analysis such as diffing, finding loose pieces or texture checks runs in background workers. The heaviest jobs (AI rigging) run on the owner's PC helper or the cloud, never on a phone.
- **Scaled by device:** Libi's Low / Balanced / High graphics levels also decide feature quality. Weaker devices get lighter versions or a clear "not on this device" note, instead of lag.
- **Measured before release:** see "How we work".
- **Weight labels:** each feature part is marked **Light** (no noticeable cost), **Medium** (runs in the background or only when opened) or **Heavy** (reduced on Low, or desktop only).

**Libi will be commercial.**
- Only licences that allow commercial use (no "non-commercial" sources).
- The app moves off GitHub Pages before launch, because GitHub's rules don't allow Pages to be used as a commercial software service.
- Check the "Libi" name for trademarks.

---

## The 7-day plan (Wed 16 – Tue 22 Dec 2026) — re-planned 16 Dec
*Each numbered item is one part = one update, in order. "How we work" still applies: one part at a time, tests and a speed check on every release, and the next part starts when the owner says "Next update". About 2–3 parts a day, leaving time for the owner's checks and fixes.*

**Done first (16 Dec, v14.3): fixes from a tester's first try**, ahead of part 1:
- the red "reported as unsafe" page (link page rebuilt, launcher-script download and old site copy removed);
- default camera view again;
- material Edit button;
- no offline download;
- footer with Settings only;
- starts in the viewer with "Insert model here";
- Clear removes pins too, plus a hide/show-all-pins button;
- multi-delete;
- no measurements in Info;
- no lag at the top and bottom of the orbit;
- a Reset lighting button;
- no numbers on the side sections.

| Day | Parts |
|---|---|
| **Wed 16** | 1. **Versions (basic):** importing a model with the same name again, or "Replace file…", adds a new version; the last 5 are kept; "go back one version". |
| **Thu 17** | 2. **Licence tags** (Light). 3. **Zip / Sketchfab import:** unzip in the browser, import the best format only, connect textures by name. 4. **Library polish:** tidier Manage menu, better empty screens. |
| **Fri 18** | 5. **Move models between devices: send file.** Select models, then "Send to another device" packs them into one file (with textures, pins, notes, lighting). Send it by email, Drive, USB or the phone's share sheet; open it on the other device to add them, without duplicates. 6. **Move models between devices: sync folder.** On Chrome or Edge on a computer, pick a folder inside OneDrive, Google Drive, Dropbox or iCloud Drive. Libi keeps your models there and picks up models added by your other computers. No account and no Libi server. |
| **Sat 19** | 7. **End of Stage A check:** the owner tries Safari, Firefox and a real phone, and I fix what comes up. 8. **Section cut** (Light). 9. **Exploded view,** including combined meshes (Medium). |
| **Sun 20** | 10. **Game-artist checks and engine check** (one panel: triangle budget, UVs, scale, naming, texture sizes; ready for Unreal or Unity?). 11. **Texture inspector.** 12. **Compare two versions** (side by side and overlay). |
| **Mon 21** | 13. **Better screenshots and backgrounds.** 14. **Turntable export: MP4 and GIF** (MP4 in Chrome and Edge; GIF everywhere). 15. **Presentation mode.** |
| **Tue 22** | 16. **Material variants.** 17. **Batch tools in the library** (rename, tag and export many at once). 18. **Buffer and final check:** fixes, a full test run on desktop and phone, release notes. |

**Risks to the dates, honestly:**
- Each part waits for the owner's check.
- The sync folder (part 6) works on computers only: phone browsers can't watch a folder, so phones use the send file (part 5).
- MP4 export works in Chrome and Edge; Safari and Firefox may get GIF only.
- Part 18 is the buffer. If time runs short, parts 15–17 go first.

**Phones and tablets (v14.50):** a mobile test run now ships with every release (`tests/mobile.py`, real touch on a phone and a tablet). Fixed in v14.50: pins, tools under an open panel, the camera after a missed touch, Advanced viewers, menus and Settings.

**Big scenes (v14.51):** zoom heads for the pointer and reaches any spot of a large map (owner request).

**Textures beside a model (v14.52):** dropped folders and Substance Painter exports are connected by name; linked TGA textures are read (owner report).

**Export and library tidiness (v14.53):** every texture exports (FBX zip with a textures folder for engines), the optimized copy exports without losing the original, and copies of a model combine into one (owner requests).

**Later (not in the 7-day plan, kept below):**
- AR on phones (Phase 6 Part 6).
- The full version browser (Phase 3 Part 1 extras).
- Send to Maya, Blender and Unreal, with Libi's own FBX writer (Phase 7).
- The full cloud for one person's own devices: an account and automatic sync to phones (Phase 10). **No collaboration** (owner, 16 Dec 2026). It needs a backend choice and a running budget from the owner; parts 5–6 cover moving models between devices until then.

**Removed from the plan (owner's decision, 16 Dec 2026):** Maya Live Link (old Phase 4, including updates while modelling), animation library (old Phase 8), AI auto-rigging (old Phase 9), progress time-lapse (old Phase 6 Part 3).

---

# Stage A: Foundations
*Measured, independent, and with a clear structure for every later feature.*

## Phase 0: Health check ✓ (done, v13.0)
*A full test run and diagnosis of the current app before the roadmap starts.*
- **Tested:**
  - about 120 controls in every viewer panel, on desktop and phone layouts;
  - every ✦ Libi tool;
  - all 8 file formats (FBX, GLB, OBJ, PLY, STL text and binary, Collada, 3MF);
  - memory over 16 model opens;
  - console warnings;
  - render speed on the owner's PC.
- **Fixed:**
  - one bad save could switch the whole app to memory-only saving for the session;
  - an unknown graphics level crashed the settings;
  - "2 meshs" in the materials list.
- **Cleaned:**
  - dead code from removed features (smart-collection editing, AI lighting leftovers, an old sample loader);
  - about 4.5 KB of unused styles;
  - unused outside permissions.

---

## Phase 1: Speed, independence and structure ✓ (done, v13.1–v13.5)

**Part 0: Speed check on every release** ✓ *done in v13.1*
- A fixed speed test run on the owner's PC with each release:
  - startup size;
  - time to open the sample models;
  - frame rate during a scripted camera orbit, at Low and High;
  - freezes longer than 50 ms;
  - memory after opening and closing models.
- Results are saved with each release in `docs/perf/<release>.json` (two runs; the best counts) and compared with `tools/perf-compare.mjs`.
- **Limits that block a release:**
  - frame time more than 25% *and* at least 2 ms worse. The owner's laptop graphics vary by up to about 30% between runs, so a 10% limit would block releases for no reason;
  - opening and file-read times more than 10% worse;
  - the first frame after opening (best of 6 openings) more than 50% *and* at least 50 ms worse. A single reading ranged from 92 to 498 ms for the same code, so it's sampled 6 times and given a wider limit. *(Set 15 Dec 2026.)*
  - startup size more than 5% bigger;
  - any new freeze over 50 ms;
  - any leak, meaning a geometry, texture, scene object or optimiser item that doesn't return to its starting count.
  - **If a frame time flags, it's settled by a same-page A/B** (`diag/ab.js`) before anything is changed: the old and new release are each measured on a fresh page with the same method (8 interleaved rounds, the median counts), and any suspect part of the new release is switched on and off inside one page. Run-to-run noise on the reference laptop is ±2–3 ms, as big as the limit, so a single best-of-two can flag a change that isn't there. *(Set 15 Dec 2026.)*
- **Baseline (v13.1.1, owner's PC, Intel Iris Xe, WebGPU):**
  - frame time on a 1.92M-triangle scene: Low 5.8 ms, Medium 8.5 ms, High 8.3 ms;
  - opening it: 165 ms, with the first frame in 157 ms;
  - no freezes over 50 ms;
  - no leaks;
  - startup page: 643 KB (193 KB compressed).
- **Always run on a fresh page** with nothing else done first. Heavy work just before (such as building the offline zip) leaves the browser busy and skews the numbers. *(Learned in v13.4.)*
- The test itself is `diag/bench.js`. It runs in the live app with a fixed 1.92M-triangle scene, adds nothing to the library, and works even when the browser pane is hidden.
- Every few releases, a quick check on the baseline phone (a Galaxy A52, or a phone of similar speed) by the owner, because phone graphics can't be measured remotely.
- **A "Copy diagnostics" button in Settings:** device, browser, graphics card, graphics level and recent errors in one block of text. Phone, Safari and Firefox problems can then be reported and fixed, even though Claude can't run those devices.
- **Starting numbers from the Phase 0 health check (owner's PC, WebGPU, 1024×768, 1.2M-triangle test scene):** about 21 ms per frame on High, 15.5 ms on Medium and 9.5 ms on Low. Startup page 655 KB, loaded in about 0.2 s. Memory stayed flat across 16 model opens.

**Part 1: Feature modules (load on demand)** ✓ *done in v13.2: see `docs/FEATURES.md`*
- Set up the structure every future feature uses:
  - each feature is its own file, loaded the first time it's opened;
  - it registers its button, panel and keyboard shortcut in one place.
- Move one existing tool, such as Mesh check, into this structure to prove it works.
- *Why first:* without it, every new feature makes startup slower. Moving features over later would mean rework.

**Part 2: Fully offline** ✓ *done in v13.3*
- Save every loader, worker and feature module the first time Libi opens. Today a format's loader is only saved the first time that format is opened, so a never-opened format fails offline.
- Show an "Offline ready ✓" mark in Settings.
- *Needs:* Part 1, so the list of modules to save is known.

**Part 3: Remove unused outside permissions** ✓ *done in v13.0; made permanent in v13.3 (the seal tool's template had put them back), with a test that fails if any outside website is ever allowed again*
- The leftover Wikipedia, Wiktionary and Wikidata permissions are removed. The app makes no outside requests.

**Part 4: Run without the website** ✓ *done in v13.4*
- A one-click "Libi offline" download that opens from a folder on the owner's PC, with no need for GitHub or the internet. *(Removed in v14.3 at the owner's request: offline use is through the browser itself; the download held launcher scripts, which security filters distrust.)*

**Part 5: Protect the library** ✓ *done in v13.5*
- A gentle reminder every couple of weeks to save a library backup (`.a3dlib`), because clearing browser data would erase the library.
- Show when the last backup was made.

---

## Phase 2: UI foundation ✓ *done (v13.6–v14.0)*
*Decides where every future feature lives, so later parts slot in instead of reshuffling the screen.*

**Part 1: Layout plan and viewer controls** ✓ *done in v13.6 (plan approved 15 Dec 2026)*
- Fixed homes for future tools:
  - the left tool bar: measure, pins, explode, section cut;
  - right-panel sections;
  - a status area, for things like the Live link pill;
  - a "Send to" menu.
- Measure, Add pin, Clear and Screenshot become icon buttons with tooltips.
- Display modes (Studio, Clay, Wireframe, Normals) become one-tap buttons instead of a dropdown.
- A slimmer stats bar: one small "16K tris" chip that expands on tap.

**Part 2: Undo and redo for everything** ✓ *done in v13.7*
- One shared history that every change goes through: materials, lights, pins, visibility, and later explode and variants.
- *Why early:* every later editing feature plugs into it. Adding undo afterwards means touching every feature again.

**Part 3: Command search (Ctrl+K)** ✓ *done in v13.8*
- Type "wireframe", "golden hour" or "health" to jump to anything.
- Feature modules (Phase 1 Part 1) add their own commands automatically.

**Part 4: Lighting UI** ✓ *done in v13.9*
- Presets as picture tiles showing a preview of each mood, instead of a text list.
- A quick mood strip of 5–6 favourite presets along the bottom of the viewer.
- A simpler Lighting panel: presets and lights first, with Rotate whole rig, Directions and the keyboard hints under "Advanced".

**Part 5: Consistency, first run, keyboard and phone polish** ✓ *done in v14.0*
- One name everywhere: the viewer header still says "Universal 3D Viewer".
- A first-run welcome: a 3-step tour, plus "Try a sample model" in the empty library. *Since v14.41 (owner request): a 7-card tutorial of the key features at every startup, with Skip, and an off switch in Settings → Help. v14.43: every card points at its feature, the last is ✦ Libi, and it ends in the Viewer.*
- Keyboard and phone polish left over from earlier to-do lists.

---

## Security pass (added 16 Dec 2026, before Phase 3, owner's request; replaced by the "Libi Security Upgrade Requirements", 16 Dec evening)
Reference: Paradigm 3D Viewer. Rules: keep every feature and format, never weaken the CSP or browser protections, no new outside services, nothing called "secure" without a test, GitHub Pages unless a move is justified.

**Done**
- **S1 ✓ (v14.4):** safe Restore → Replace, full backup check up front, escaped HTML spots, bad-file test set (diag/security.py, 36 checks). Covers most of requirement 8.
- **New address ✓ (v14.5–14.5.3):** https://libi-app.github.io/urban-octo-telegram/ (Edge lists the old address as unsafe). One-click library move plus a file fallback. Covers part of requirement 14.

**Order from 16 Dec, 21:08:** the owner's "Libi – Security improvements checklist" (Priorities 1–7) is now the plan. The 14 upgrade requirements are covered inside it. The Microsoft review comes last, once everything else is in.

- **S2 ✓ (v14.6) — Priority 1, imported file protection:**
  - real file type read from the first bytes;
  - size limits set by device (2 GB, or 1 GB on low-memory devices; asks above 400 / 150 MB);
  - texture side limit (8192, or 4096 on low-memory devices, never above what the graphics card allows; larger ones are scaled down);
  - triangle limits (warning at 10 M / 3 M, refusal at 100 M / 30 M), part limit (200,000) and nesting limit (1,000 levels);
  - 3MF zip-bomb guard (declared sizes, file count, packing ratio);
  - nothing fetched from the network;
  - Cancel button and Escape, plus a 10-minute time limit;
  - failed imports leave nothing behind;
  - storage check before an import.
  - Tests: diag/imports.py (30 checks).
- **S3 ✓ (v14.7) — Priority 2, dependency security:**
  - SHA-256 for every vendor file, with a list of approved versions and hashes, checked by the seal tool on every release;
  - remove unused vendor files;
  - check three.js for updates and known vulnerabilities;
  - Dependabot through a small package.json that names the three.js version;
  - an SBOM (CycloneDX).
- **S4 ✓ (v14.8) — Priority 3, browser and application protection:**
  - review the CSP and add what a page can set itself (no hosting headers on GitHub Pages);
  - Trusted Types against cross-site scripting;
  - a check that all model metadata and user text is handled as plain text;
  - an audit of temporary object URLs being released;
  - a test that geometry, materials and textures are released (leak test over many opens);
  - background workers handling bad input.
- **S5 ✓ (v14.9) — Priority 4, backup and local storage:**
  - a maximum backup size;
  - handling of storage-full and failed-write cases;
  - recovery when the library database is damaged;
  - restore from an earlier backup (backup history);
  - an audit that deleting a model removes all its files;
  - password-protected backups and "Erase all Libi data".
- **S6 ✓ (v14.9.1) — Priority 5, automated security testing:**
  - GitHub Actions running the bad-file, import, backup, storage-quota and CSP tests on every push;
  - automatic dependency scans.
- **S7 ✓ (v14.10) — Priority 6, documents and maintenance:**
  - SECURITY.md with how to report a problem;
  - security.txt;
  - what Libi stores and what happens to imported files;
  - the dependency inventory;
  - a security changelog;
  - stable and testing releases;
  - security notices.
- **S8 — Priority 7, Edge and SmartScreen:**
  - HTTPS everywhere, no redirects or outside requests;
  - a full Edge test (the owner clicks, I watch the screen and write the report);
  - check that downloaded backups/screenshots don't trigger warnings;
  - check the SmartScreen status of both addresses;
  - the Microsoft review request (form prepared, the owner submits);
  - retest after Microsoft replies.
  - ✓ *closed 17 Dec 2026 by the owner's check: Edge opens the new address without a warning. The Microsoft review for the old address and a written Edge report stay optional.*

## Phase 3: Library foundation ✓
*How models are stored, so versions, moving between devices, cloud sync later and licences all build on the same base.*

**Part 1: Versions in the library (local) ✓** *(done, v14.16)* Since v14.49 the add button says "from a file…" and that the file is copied in (owner request).
- Each model keeps a short version history on the device, with a setting for how many versions to keep.
- Stored in a shape that can sync to the cloud later without being converted.
- *Why here:* comparing versions, moving models between devices and cloud sync later all need this. Designing it now avoids moving data around later.

**Part 2: Asset licence tags (Light) ✓** *(done, v14.18)*
- Record each model's source and licence (own work, CC0, bought, client-owned).
- Libi warns before exporting or sharing something you're not allowed to.
- It's part of the library's data, so it belongs here; sharing and export later rely on it.

**Part 3: Zip / Sketchfab import revamp ✓** *(done, v14.18)*
- Unzip inside the browser and pick the best format in the archive (glTF > FBX > OBJ). **Import the best one only.**
- Connect loose textures to the model automatically by name, then show a short summary of what was connected.
- The licence is recorded on import when the archive includes one.

**Part 4: Library polish ✓** *(done, v14.19)*
- A tidier Manage menu and better empty states.
- The model ⋯ menu is grouped (Organize / File, Delete last). The library footer stays Settings only (v14.3 decision after a tester's first try), so no footer Manage menu: Backup & restore and Storage stay in Settings → Library. Empty views say why they're empty and offer Clear search / Clear filters / Show all models / Search all models.

---

## Phase 4: Your library on all your devices ✓ (added 16 Dec 2026, replaces the removed Maya Live Link; changed 17 Dec 2026)
*Like linking WhatsApp to a computer: show a QR code, scan it with the phone, and the library appears there. Models go directly between your own devices, encrypted, with no account. A tiny relay (Cloudflare, free) only introduces the devices. **Personal only:** your models, your devices, with no collaboration (owner, 16 Dec 2026). The owner allowed this one outside service on 17 Dec 2026.*

**Part 1: Linking by QR code ✓** *(done, v14.12–v14.13; owner linked his own phone on 17 Dec 2026: "it works")*
- **Library → Devices:** one device shows a code, the other scans it with the camera inside Libi (or the phone's own camera). It confirms "Link this device?" and the library comes across.
- Edits, new models, deletions and collections stay in step both ways, by themselves, whenever both have Libi open. Changes made while apart are merged.
- Private: models go directly device to device, encrypted. The relay (Cloudflare, owner's account) only passes encrypted notes. A code works for 10 minutes and can be shown again.
- *Replaced the v14.11 Sync folder (owner: setting up a cloud folder is too complicated, and phones couldn't use it).*

**Part 2: Living with linked devices ✓** *(done, v14.14)*
- Name your devices yourself (shown on your other devices).
- See progress while a big library comes across (on the Devices button and in the Devices window).
- Phones get every model's picture and details first, and fetch a model's files when you open it, so a phone's space isn't filled. Computers keep everything. Each device can switch between "keep all models here" and "bring models when opened".

**Part 3: Across different networks ✓** *(done, v14.15; owner chose the free route through Libi's own relay over paid TURN)*
- Some networks block direct connections. Decide whether to add a paid relay that passes the encrypted data through when that happens.

**Dropped:** "Send file" (a file you email to yourself) is covered by linking; Backup & restore still makes files when needed.

---

# Stage B: Core workflow
*What a 3D artist uses every day.*

## Phase 5: Inspection tools ✓ *done (v14.20–v14.31)*
*Checking work, including hidden and inner parts, live while modelling.*
*Needs: Phase 2 (tool homes).*

**Part 1: Exploded view, works on combined models too (Medium) ✓** *(done, v14.20; reworked through v14.26: parts grouped into assemblies, CAD-style layout along X/Y/Z, a selected part explodes in place, guide and leader lines with numbered parts, adjust any part by hand)*
- **Separate meshes:** parts slide apart from the model's centre with a slider, so hidden and inner parts become visible.
- **Fully combined models:** even when everything is one merged mesh, Libi finds the loose pieces inside it: groups of faces that don't share vertices, such as a wheel, bolt or seat that was combined but never welded. Each piece explodes on its own.
  - This uses the same welded-topology analysis Mesh check already runs in the background.
  - Pieces that really were welded together stay as one, because there's nothing to separate.
  - Tiny bits, such as many small bolts, are grouped so the view stays readable, especially on Low.
- **From the Scene section:** pick any group in the hierarchy to explode only that group, or just its children, while the rest stays put or fades to a ghost like the existing tap-to-focus.
- **Errors on each piece:** Mesh check results (n-gons, holes, flipped faces and so on) are marked on each exploded piece, with a count per piece in the Scene list. Hidden inner meshes can be checked too.
- A "Collapse" button returns everything to its place. Nothing is changed on the model itself.

**Part 2: Section cut (Light)** ✓ *done in v14.27* Since v14.48 (owner request) the cut-away part casts no shadow, so light reaches inside.
- A clipping plane that slices through the model to show the inside. It can be moved and rotated, with a coloured cap where it cuts.

**Part 3: Game-artist checks (Light to Medium)** ✓ *done in v14.28*
- A UV checker pattern, a texel density view, and a polycount heatmap showing where the heavy parts are.
- These pair with Model health and Mesh check.

**Part 4: Texture inspector (Light to Medium)** ✓ *done in v14.29*
- View each map and channel, catch wrong colour settings (such as a normal map set as colour), find duplicates, and see memory per map.
- Textures are previewed at reduced size, and nothing is decoded until the inspector is opened.

**Part 5: Version diff (Medium)** ✓ *done in v14.31*
- Compare two saves: green for added geometry, red for removed, yellow for moved.
- The comparison runs in a background worker, once per pair. On Low it shows changed parts only.
- *Needs:* Phase 3 Part 1 (versions).

---

## Phase 6: Composition and showing work ← next
*Owner's idea (20 Dec 2026), agreed after Phase 5: build scenes from several models, like a level in Unreal or a layout in Maya. Every way of showing work (turntables, presentation shots, picture scenes) lives in Composition. It stays a layout-and-present tool: no physics, scripting or terrain. Inspection tools stay in Viewer.*

**Part 1: Composition tab: place models in a scene (Medium)** ✓ *done in v14.32–v14.33. Scenes are saved under Composition → Scenes… and in backups. Since v14.40 (owner request) they also show in the Library sidebar under **Compositions**, with a picture (Save scene in Composition); collections moved into + Add….*
- A **Composition** tab next to Viewer (Library · Viewer · Composition · Libi).
- Add models from the Library. The same model can be placed many times, and copies share their data in memory, so a row of 20 identical chairs costs about one chair.
- **Move, rotate and scale** with a gizmo, like Maya and Unreal:
  - X / Y / Z handles, and W / E / R to switch tools;
  - snapping (grid, 15°, scale steps), drop to floor, exact numbers in the side panel.
- **Free move:**
  - desktop: hold the gizmo's middle and drag to slide the model; scroll while holding to push it nearer or farther;
  - phone: tap to select, X / Y / Z handles as on desktop, hold the middle and drag to move, pinch to scale. A pinch that starts on the selected model scales it; anywhere else it zooms the camera.
- **Outliner:** a list of everything in the scene (rename, hide, lock, duplicate, delete, multi-select), with undo and redo for every change.
- **Saving:** scenes are saved in the Library as their own items. A scene stores where each model goes, not copies of the models, so it stays small. It can be exported as one GLB.
- A triangle total for the whole scene, with a warning when it gets heavy for phones.
- **The left toolbar** (Measure, Pin, Clear, Pins | Shot, Turntable, Backdrop) is in Composition too, in the same place as in Viewer.

**Part 2: Scene look (Light to Medium)** ✓ *done in v14.34 (picture scenes built in code rather than downloaded photos: no downloads possible from the build machine)*
- Backdrops (done in v14.30) and lighting per scene.
- **Picture scenes:** 360° environments that both light the model and show behind it, own copies of free CC0 photos from Poly Haven, 1K, downloaded only when first picked. A photo studio, a showroom or garage, overcast outdoors and a sunset. A blur slider and a ground shadow.

**Part 3: Showing it (Medium)** ✓ *done in v14.35 (turntable MP4 and GIF frame by frame; screenshots work in Composition; presentation mode Later)*
- **Turntable video** in Composition too (it also stays in Viewer → View, owner's choice), upgraded to MP4 and GIF, recorded frame by frame so every frame is smooth.
- **Presentation mode** — *Later (owner's decision, 21 Dec 2026)*: save camera shots in order and play them with smooth moves, like slides in 3D.
- **Screenshots:** high resolution and transparent, from Composition too.

**Since v14.42 (owner requests):** ready-made people and vehicles (made in Libi) and five more environments; Composition's scene panel is the right toolbar's Scene section; Measure and Pins are Viewer-only.

**Since v14.44 (owner request):** export from the Library (⋯ → Export…) and Composition in GLB, glTF, FBX, OBJ, STL, 3MF and STEP. Alembic is still to do.

**Part 4: Material variants (Light)** ✓ *done in v14.36 (left toolbar → Variants; Viewer and Composition; saved per model, in backups and in scenes)*
- Save colourways and switch them with one tap. Switching only swaps material settings; the model isn't reloaded.
- It becomes a client configurator in Phase 10.

**Part 5: Batch tools in the Library** ✓ *done in v14.37 (Batch ▾ in the selection bar: Check against a budget, Optimise, Convert to GLB, Rename, Download as zip; old files kept under Versions)*
- Optimise, convert or check many models at once.

**Part 6: AR on phones (Medium, phones that support AR only)** — *Later*
- Place the model (or a whole composition) in your room through the phone camera.

---

# Stage C: Pipeline — *Later (not in the 7-day plan)*
*Phases 8 and 9 (animation library, AI auto-rigging) were removed on 16 Dec 2026.*
*Moving work between Libi and other programs, and animating it.*

## Phase 7: Send to Maya, Blender and Unreal
*One click in Libi sends the model, with its animations, into another program.*
*Note: the Maya parts below assumed the removed Live Link script and need re-planning if this phase is picked up.*
*Engine preflight moved here from Phase 5 (owner's decision, 20 Dec 2026): it's only worth doing together with Send to.*

**Part 0: Engine preflight check (Light)**
- Before sending to Unreal or Unity, check names (SM_, SK_, T_), pivot, scale units, forward axis and texture sizes, with one-click fixes where possible.
- It reuses Model health measurements and runs only when asked.

**How it works**
- A **Send to ▸ Maya / Blender / Unreal** button (its home is set in Phase 2). Libi writes the model into a shared "inbox" folder on the owner's PC.
- A small add-on in each program, set up once, imports whatever arrives.
- Everything is local and offline, and the receiving program has to be open.

**Part 1: Send to button + Blender**
- Blender imports glTF/GLB natively, animations included, and Libi already writes GLB.
- A small Blender add-on watches the inbox and imports.
- The same add-on can later give Blender a Live link too.

**Part 2: Libi's own FBX writer**
- Needed because Maya can't import glTF without a third-party plugin (mostly paid), and Unreal's glTF animation import is still unreliable. three.js has no FBX writer, so we write our own.
- Built in three steps:
  1. static meshes, materials and textures;
  2. skinned meshes (skeleton and skin weights);
  3. animation clips.

**Part 3: Maya receiving and comments in Maya**
- Added to the same `libi_live.py` from Phase 4, so there's still one install. It imports FBX from the inbox.
- **Comments in Maya (Light):** a pin made in Libi shows in Maya at the same spot, as a locator with the note.

**Part 4: Unreal**
- An editor Python script (one-time setup: enable Unreal's Python Editor Script plugin) imports the file.
- It **places the model into the open level** in front of the editor camera, and imports the animations as animation sequences.
- Format: GLB for static models, FBX for animated ones.

**Part 5: Round-trip testing**
- Animated human, animal and vehicle models are sent to all three programs and checked: scale, orientation, materials, bones and clip length.

---

# Stage D: Cloud and business — *Later (not in the 7-day plan)*
*Built last on purpose: it sits on top of a finished local app, and its data shape was prepared in Phase 3.*

## Phase 10: Cloud library and collaboration
*Your models on every device, and teams working on the same models, like Canva for 3D. Local-first: everything still works offline.*

**Part 1: Decide the backend (no code yet)**
- Pick an open-source backend that can run on our own server later. Supabase is the leading candidate: accounts, a database, file storage and live updates in one, and it can be self-hosted.
- Compare storage and bandwidth costs: 3D files are large, and download traffic usually costs more than storage.
- Choose new hosting for the app.

**Part 2: Accounts and your own devices**
- Sign in with email, Google or Apple.
- The library syncs between your devices, using the version format from Phase 3. Each device keeps a local copy for offline use.
- A storage meter, plus "keep on this device" / "cloud only" per model to save space on phones.

**Part 3: Workspaces, invites and roles**
- A workspace (team) with an owner who invites people by email or link, with an optional expiry.
- **Roles:** Owner, Editor (upload and change), Commenter (annotate only), Viewer.
- **Share links for clients:** view-only, with no account needed. Optional settings: no download, a watermark, a password. Licence tags (Phase 3) are respected.

**Part 4: Upgrade the existing pins and notes for teams**
*Libi already has 3D pins with a note and a done tick, stored on the model. This part builds on them; it isn't a new feature.*
- **Saved camera view:** each pin remembers the view it was made from, and clicking it flies everyone there.
- **Who and when:** each pin shows its author and time.
- **Replies and @mentions:** a pin becomes a short thread, and the existing done tick becomes "Resolve".
- **Draw-over markup:** sketch on the screen, saved with that pin's view.
- **Measurements in pins:** attach a measurement to a pin so others see the same numbers.
- **Sync:** pins sync through the workspace, and Commenters can add pins without being able to edit the model.
- **No data lost:** existing pins carry over unchanged.

**Part 5: Live together**
- See who's online, with their name and colour on the model where they're looking.
- **Follow mode:** one person presents, and everyone's camera follows theirs. It pairs with Presentation mode (Phase 6).

**Part 6: Reviews and approvals**
- **Review status:** In review → Changes requested → Approved, with who approved and when.
- Version compare and diff (Phase 5) work across the team.
- An activity feed and notifications (in the app and by email).

**Part 7: Client features**
- **Configurator links:** material variants (Phase 6) shared as a link clients can try.
- **Embed on websites (Light):** a code snippet that puts a small, view-only Libi player on a portfolio or shop page. It loads only the viewer.

**Part 8: Going commercial**
- Plans: Free (small storage, few collaborators), Pro and Team. Payments through a payment provider.
- **Legal:**
  - terms of service and a privacy policy, covering Singapore's PDPA and the EU's GDPR for overseas users;
  - account deletion and data export;
  - a way to report abuse.
- **Security:**
  - private by default;
  - files encrypted in storage;
  - permissions checked on the server, not just in the app.
- Move hosting off GitHub Pages, and check the trademark.

---

## Waiting on the owner
1. **Blender and Unreal versions,** for Phase 7 (Later).
2. **Budget for running the cloud,** and rough team sizes you expect, for Phase 10 (Later).
3. **Company or sole-proprietor details** when going commercial: payments, terms and privacy policy need a legal owner.
4. A **Galaxy A52 or a phone of similar speed** for the occasional phone check, and Safari, Firefox and a phone for the Stage A check (Sat 19).
5. ~~Personal or commercial use~~: **commercial** (decided 11 Dec 2026).
6. ~~Maya version, own animations and rigs, graphics card, helper program~~: no longer needed (Maya Live Link, animation and AI rigging removed 16 Dec 2026).
