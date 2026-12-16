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

## The 7-day plan (Wed 16 – Tue 22 Dec 2026)
*Each line is one part = one update, in order. "How we work" still applies: one part at a time, tests and speed check every release, and the next part starts when the owner says "Next update". About 3 parts a day, with time left for the owner's checks and fixes.*

| Day | Parts |
|---|---|
| **Wed 16** | 1. **Versions (basic):** each model keeps its last 5 versions on the device; "go back one version". *(Phase 3 Part 1, trimmed: the full version browser is Later.)* |
| **Thu 17** | 2. **Maya Live Link, Libi side:** pick the shared folder, On switch, check once a second, reload keeping the camera, newest save = newest version, status pill, Mesh check badge. 3. **Maya script + "Connect Maya" guide:** `libi_live.py` for Maya 2026/2027, installed by dragging it into Maya. **The owner runs the first real Maya test.** |
| **Fri 18** | 4. **Licence tags** (Light). 5. **Zip / Sketchfab import:** unzip in the browser, import the best format only, connect textures by name. 6. **Library polish:** tidier Manage menu, better empty screens. |
| **Sat 19** | 7. **End of Stage A check:** the owner tries Safari, Firefox and a real phone, and I fix what comes up. 8. **Section cut** (Light). 9. **Exploded view**, including combined meshes (Medium). |
| **Sun 20** | 10. **Game-artist checks + engine preflight** (one panel: tri budget, UVs, scale, naming, texture sizes; Unreal/Unity ready-or-not). 11. **Texture inspector**. 12. **Compare two versions** (side by side and overlay). |
| **Mon 21** | 13. **Better screenshots and backgrounds**. 14. **Turntable export: MP4 and GIF** (MP4 in Chrome/Edge; GIF everywhere). 15. **Presentation mode**. 16. **Material variants**. |
| **Tue 22** | 17. **Batch tools in the library** (rename, tag, export in bulk). 18. **Buffer and final check:** fixes, full test run on desktop and phone, release notes. |

**Risks to the dates, honestly:**
- Each part waits for the owner's check, so days can slip if checks wait.
- The Maya script can only be truly tested on the owner's PC.
- MP4 export depends on the browser (Chrome and Edge yes; Safari and Firefox may get GIF only).
- Part 18 is the buffer.

**Later (not in the 7-day plan):** kept below for after 22 Dec.
- **Phase 4 idea:** updates while modelling, without saving.
- **Phase 6:** progress time-lapse; AR on phones.
- **Stage C (all of it):**
  - Send to Maya/Blender/Unreal, with Libi's own FBX writer and round-trip testing (Phase 7);
  - animation library and retargeting (Phase 8);
  - AI auto-rigging (Phase 9).
- **Stage D (all of it):** cloud library, collaboration and going commercial (Phase 10).
- **Phase 3 Part 1 extras:** the full version browser, keep-how-many setting, and a cloud-ready version format.
- **Why these are Later:** each needs weeks of work, outside tools I can't test here (Blender, Unreal, a GPU for AI), or decisions and budget from the owner (cloud, legal entity).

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
- A one-click "Libi offline" download that opens from a folder on the owner's PC, with no need for GitHub or the internet.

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
- A first-run welcome: a 3-step tour, plus "Try a sample model" in the empty library.
- Keyboard and phone polish left over from earlier to-do lists.

---

## Phase 3: Library foundation ← next
*How models are stored, so the Live link, versions, cloud sync and licences all build on the same base.*

**Part 1: Versions in the library (local)**
- Each model keeps a short version history on the device, with a setting for how many versions to keep.
- Stored in a shape that can sync to the cloud later without being converted.
- *Why here:* the Live link (overwrite on save), version diff and cloud sync all need this. Designing it now avoids moving data around later.

**Part 2: Asset licence tags (Light)**
- Record each model's source and licence (own work, CC0, bought, client-owned).
- Libi warns before exporting or sharing something you're not allowed to.
- It's part of the library's data, so it belongs here; sharing and export later rely on it.

**Part 3: Zip / Sketchfab import revamp**
- Unzip inside the browser and pick the best format in the archive (glTF > FBX > OBJ). **Import the best one only.**
- Connect loose textures to the model automatically by name, then show a short summary of what was connected.
- The licence is recorded on import when the archive includes one.

**Part 4: Library polish**
- A tidier Manage menu and better empty states.

---

# Stage B: Core workflow
*What a 3D artist uses every day.*

## Phase 4: Maya Live Link
*Save in Maya and the model updates in Libi a second or two later.*
*Needs: Phase 2 (status area), Phase 3 Part 1 (versions).*

**Part 1: Libi side**
- A "Live link" option in the Viewer: pick the shared folder once, and Libi checks it about once a second.
- When the file changes, Libi reloads the model and keeps the camera, lighting and open panels as they were.
- **Library:** one entry per Maya scene name. Each save becomes its newest version, shown as the current model. A new name in Maya (Save As) makes a new entry.
- Mesh check runs after each update, with a badge if it finds problems such as n-gons.
- A status pill: "Live · car_v2 · updated 2s ago" or "Waiting for Maya…".

**Part 2: Maya script and the switch in Libi**
- `libi_live.py` for Maya 2026 and 2027. It uses only standard `maya.cmds` and the built-in FBX exporter.
- **Setup is one drag into Maya's viewport.** It installs itself and loads on every Maya start. A web page can't install anything in Maya, so this one step is unavoidable.
- **The on/off switch is in Libi:** Libi writes `libi-live.json` into the shared folder. On each save, Maya checks it and exports `<scene name>.fbx` only when it's on. When it's off, the script does nothing.
- A "Connect Maya" guide in Libi has the download and a short animation of the drag.

**Part 3: Testing and release**
- Simulated saves in a browser, then a live test on the owner's PC.
- The Maya script is checked for correct syntax only; its first real run is the owner's.
- Limits:
  - folder watching needs Chrome or Edge on a computer, so it works on the GitHub site but probably not inside the claude.ai artifact;
  - updates happen on save, not on every edit.

**Later (ideas, not decided)**
- Optional updates while modelling, without saving. Maya would export a few seconds after you stop working, and this would be off by default.

---

## Phase 5: Inspection tools
*Checking work, including hidden and inner parts, live while modelling.*
*Needs: Phase 2 (tool homes), Phase 4 (live use).*

**Part 1: Exploded view, works on combined models too (Medium)**
- **Separate meshes:** parts slide apart from the model's centre with a slider, so hidden and inner parts become visible.
- **Fully combined models:** even when everything is one merged mesh, Libi finds the loose pieces inside it: groups of faces that don't share vertices, such as a wheel, bolt or seat that was combined but never welded. Each piece explodes on its own.
  - This uses the same welded-topology analysis Mesh check already runs in the background.
  - Pieces that really were welded together stay as one, because there's nothing to separate.
  - Tiny bits, such as many small bolts, are grouped so the view stays readable, especially on Low.
- **From the Scene section:** pick any group in the hierarchy to explode only that group, or just its children, while the rest stays put or fades to a ghost like the existing tap-to-focus.
- **Errors on each piece:** Mesh check results (n-gons, holes, flipped faces and so on) are marked on each exploded piece, with a count per piece in the Scene list. Hidden inner meshes can be checked too.
- **Works with the Live link:** after a Maya save, the explode settings and the selected group stay as they were.
- A "Collapse" button returns everything to its place. Nothing is changed on the model itself.

**Part 2: Section cut (Light)**
- A clipping plane that slices through the model to show the inside. It can be moved and rotated, with a coloured cap where it cuts.

**Part 3: Game-artist checks (Light to Medium)**
- A UV checker pattern, a texel density view, and a polycount heatmap showing where the heavy parts are.
- These pair with Model health and Mesh check.

**Part 4: Texture inspector (Light to Medium)**
- View each map and channel, catch wrong colour settings (such as a normal map set as colour), find duplicates, and see memory per map.
- Textures are previewed at reduced size, and nothing is decoded until the inspector is opened.

**Part 5: Version diff (Medium)**
- Compare two saves: green for added geometry, red for removed, yellow for moved.
- The comparison runs in a background worker, once per pair. On Low it shows changed parts only.
- *Needs:* Phase 3 Part 1 (versions).

**Part 6: Engine preflight check (Light)**
- Before sending to Unreal or Unity, check names (SM_, SK_, T_), pivot, scale units, forward axis and texture sizes, with one-click fixes where possible.
- It reuses Model health measurements and runs only when asked. It also feeds Phase 7's "Send to".

---

## Phase 6: Showing work
*Sharing what you made, locally, before the cloud exists.*

**Part 1: Better screenshots and backgrounds (Light)**
- Transparent and high-resolution screenshots.
- Background choices: gradient, solid colour, or a photo-style environment.

**Part 2: Turntable export upgrade (Medium: on demand only, and phones record at lower resolution)**
- Libi already has a turntable recorder (View → Turntable video), but it saves WebM, which many apps and social sites don't accept.
- Upgrade it to MP4 and GIF, recorded frame by frame like the Libi ad, so every frame is smooth even on slower devices.

**Part 3: Progress time-lapse (Medium, desktop first)** — *Later*
- The Live link keeps a small snapshot of each save, and Libi turns them into a time-lapse video.
- It only records while the Live link is on. Making the video is on demand.
- *Needs:* Part 2 (the recorder), Phase 4.

**Part 4: Material variants (Light)**
- Save colourways and switch them with one tap. Switching only swaps material settings; the model isn't reloaded.
- It becomes a client configurator in Phase 10.

**Part 5: Presentation mode (Light)**
- Save camera shots in order and play them with smooth moves, like slides in 3D.
- It works with Follow mode in Phase 10.

**Part 6: AR on phones (Medium, phones that support AR only)** — *Later*
- Place the model in your room through the phone camera.

**Part 7: Batch tools in the Library**
- Optimise, convert or check many models at once.

---

# Stage C: Pipeline — *Later (not in the 7-day plan)*
*Moving work between Libi and other programs, and animating it.*

## Phase 7: Send to Maya, Blender and Unreal
*One click in Libi sends the model, with its animations, into another program.*
*Needs: Phase 4 (shared-folder link and Maya script), Phase 5 Part 6 (preflight).*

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

## Phase 8: Animation library (no AI training)
*Needs: Phase 2 Part 2 (undo), Phase 3 (library). Send to (Phase 7) can then carry these animations into other programs.*

**Part 1: Clip library and retargeting**
- Ready-made clips stored inside Libi, tagged by kind: human, quadruped, bird and so on.
- Map a model's skeleton to one standard skeleton, recognising Mixamo, Maya HumanIK, Unreal and Unity bone names, so any clip plays on any matching rig.
- **Clip sources:**
  - the owner's own Maya animations (best and safest);
  - open-licence packs, licence checked one by one; CC0 and CC BY are fine, "non-commercial" sources are not.

**Part 2: Simple rules for things that don't walk (Light)**
- **Vehicles and machines:** wheels spin, rotors turn, doors swing on their hinges.
- **Trees and plants:** wind sway done on the graphics card.

**Part 3: Find clips by typing (Medium: the model loads only when used)**
- Type "walk, then wave" and a small language model running in the browser (about 20–30 MB, stored in the project) finds and blends the right clips.
- It's offline and uses no outside AI.

---

## Phase 9: AI auto-rigging (open source, on the owner's PC)
*Needs: Phase 8 (clips to play on the new rigs). Waiting on the owner's graphics card details.*

**Part 1: Local helper with an open-source rigging model**
- **Model:** start with **UniRig** (SIGGRAPH 2025, Tsinghua and Tripo), which predicts a skeleton and skin weights for humans, animals and objects. Its successor, SkinTokens, is an alternative to evaluate.
- **Licences** must be checked first. Code and trained model files are kept as our own copy.
- **Hardware:** it needs an NVIDIA graphics card with at least 8 GB of graphics memory, so it runs in a small helper program on the owner's PC, not in the browser. A cloud server is the fallback only if the PC can't run it, and it costs money.

**Part 2: Auto-rig in Libi**
- An "Auto-rig" button sends the mesh to the helper.
- Libi shows the skeleton it creates so the owner can adjust bones, then saves it into the model.

**Part 3: Fine-tune on the owner's rigs**
- Teach the rigging model the owner's style using rigs made in Maya.

**Part 4 (optional): New motion**
- Train a model on the clip library that creates motions it hasn't seen, such as "limp nervously".
- Only if earlier parts leave real gaps.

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
- **Live Maya updates for the team:** an artist's Maya save (Phase 4) appears for everyone in the workspace.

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
1. **Windows or Mac, and Maya version,** for Phase 4.
2. **Blender and Unreal versions,** for Phase 7.
3. **Own Maya animations and rigged models,** for Phases 8 and 9. Include hard ones to test against.
4. **Graphics card model,** for Phase 9: Windows Task Manager → Performance → GPU.
5. **OK to install a helper program** on the PC (Phase 9).
6. **Budget for running the cloud,** and rough team sizes you expect, for Phase 10.
7. **Company or sole-proprietor details** when going commercial: payments, terms and privacy policy need a legal owner.
8. A **Galaxy A52 or a phone of similar speed** for the occasional phone check.
9. ~~Personal or commercial use~~: **commercial** (decided 11 Dec 2026).
