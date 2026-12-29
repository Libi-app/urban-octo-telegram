# Changelog

Notable changes to Libi, newest first. **Security** sections list fixes and protections (details in
`docs/SECURITY-FIXES.md`). Stable releases are GitHub Releases with the same number; the full engineering log is `DEVLOG.md`.
Report security problems privately — see `SECURITY.md`.

## 14.54 — 29 Dec 2026
### Fixed
- **Only the base colour was applied** (owner report). When a model linked some of its textures itself (often just the base colour), the other pictures beside it (normal, roughness, metallic, emissive, opacity, height) were ignored. Every picture the model doesn't use itself is now matched to its material by name, without replacing what the model linked. Metallic, AO and displacement links, and the PBR slots 3ds Max and Maya write into FBX, are now recognised too.

## 14.53 — 28 Dec 2026
### Added (owner requests)
- **Export with every texture.** Base colour, normal, roughness, metallic, AO, emissive and opacity now travel with the model, named `<material>_<map>.png`. FBX downloads as a zip with the .fbx and a `textures` folder, all linked inside the FBX, ready for Unreal, Unity or Blender. Untick "Textures as separate files" for one .fbx with them inside. OBJ links them all in its MTL. GLB and glTF can add them as files. glTF's packed roughness/metallic picture is split into one picture each.
- **Export the optimized copy.** The Export window offers Original or Optimized when a model has an optimized copy, and Performance has **Export optimized…**. The original stays in your library.
- **One model, not copies.** Importing the same file again opens the one you have instead of adding a copy. A changed file with the same name becomes the model's newest version automatically, with **Keep as a separate model** to undo. Copies already in the library are listed on Home with **Combine copies**: identical ones merge, changed ones become versions, and collections, favourites and tags are kept.

## 14.52 — 28 Dec 2026
### Fixed
- **Textures beside a model** (owner report). Dropping a folder, or a model with its pictures, left the model grey when the model file itself links no textures, which is typical of Substance Painter exports. The pictures are now connected by name, each texture set to its own material (base colour, normal, roughness, metallic…), as zip imports already did.
- **TGA textures** a model links (common in game assets) are read instead of being skipped.
- **Zoom into big scenes:** steady scrolling no longer stalls short of a small object far away.

## 14.51 — 28 Dec 2026
### Changed
- **Zoom right into big scenes** (owner request). On a large environment map you can now zoom up to any spot, not just the middle. Scroll or pinch heads for whatever is under the pointer or between your fingers, and zoom goes far closer than before without the close-up being cut away. Settings → **Zoom toward the pointer** turns it off.

## 14.50 — 23 Dec 2026
### Fixed (phones and tablets, owner report and a mobile test run)
- **Pins:** the note no longer closes when you tap its text box. Save, Cancel and other dialog buttons are 44 px tall on touch screens, and the note stays above the on-screen keyboard.
- **Backdrop:** with a bottom panel open, the left tools (Backdrop, Variants, Turntable, Shot) were covered. The tool column now ends above the panel and scrolls. On landscape phones it stays clear of the top bar.
- **Camera:** if the phone never reported a finger lifting (an edge swipe, a notification), the camera stopped responding until a refresh. The next touch now clears it.
- **Advanced viewers:** opens with every section closed, closes them when you close it, and scrolls its list into view.
- **Menus:** a model card's ⋯ menu stays on screen, above the phone's tab bar.
- **Settings:** a close button pinned at the top.

## 14.49 — 22 Dec 2026
### Changed
- **Versions: clearer wording** (owner request). The button is now "Add a new version from a file…", with a line under it: the file is copied into Libi and your folder isn't changed. An earlier version's "Download" is now "Save a copy".

## 14.48 — 22 Dec 2026
### Changed
- **Section cuts let the light in** (owner request): the part you cut away no longer casts a shadow, so the light shines into the model and its insides are lit. The shadow follows the cut as you move it.

## 14.47 — 22 Dec 2026
### Fixed
- **Variants kept jumping back to the top** (owner report): clicking outside the panel closed it, so it reopened at the top. It now stays open, scrolled where you left it, until you close it (its ×, the Variants button or Esc), so you can work on the model beside it.

## 14.46 — 22 Dec 2026
### Changed
- **✦ Libi reaches every feature** (owner request): Link a phone or computer, Scan a link code, Import models, Back up or restore, Settings, Key binds and Show the tutorial (everywhere); Measure, Pin a note and Light (Viewer); Light (Composition); New collection (Library). They run the same commands as Ctrl+K.

## 14.45 — 21 Dec 2026
### Changed
- **Default background is a dark grey** (#1f2227) instead of near-black (owner request). It applies to the Dark backdrop Libi opens on, the first Background swatch, and Settings → Default viewport background. If yours was the old default it moves to the new one; a colour you picked yourself stays. The old near-black is still the second swatch.
- **View: Scene merged into Display** (owner request). Render mode, Wireframe, Brightness, Background, Grid, Axes, Auto-rotate and Rotation speed are now one group.
- **Advanced viewers** (owner request): the old "Composition" heading in View is now one collapsible group, arrow down when closed and up when open, holding Mesh check, Game-artist checks, Exploded view, Section cut and Performance. It starts closed; Ctrl+K "Go to …" opens it.
- **Turntable video and Screenshot live on the left toolbar only** (owner request): their Shot and Turntable pop-ups already had every setting, so the copies on the right are gone. Ctrl+K "Go to Turntable video / Screenshot" opens the pop-up.
- **Key binds in Settings** (owner request): Settings → Help → **Key binds** (or the ? key) shows every key, plus touch gestures and the file formats Libi opens and exports.
- **The Library opens on Home** every time you go to it (owner request). Ctrl+K "Show all models" and other direct links still open their own view; a search typed on Home shows results from the whole Library; a device joining a link shows All, where its models arrive.
- **✦ Libi tab cleaned up** (owner request): "List bones and animations" is gone. New: Export, Screenshot, Turntable, Backdrop and Variants in the Viewer; a Composition section (ready-made models, Save scene, Export, Backdrop); "Show my compositions" in the Library. Its tools open the real controls.
### Fixed
- **Home's "Most complex models" shelf** could throw an error for older models without a vertex count.
- **Mesh check marks came back after you switched them off** (owner report): with "Check every model automatically" on, reopening a model re-ran the check and turned the marks back on. They also showed in Composition. Now off stays off, and the marks only show in the Viewer.
### Removed
- **Edges only / Verts only** in the topology options (owner request): the Faces, Edges and Verts buttons next to them do the same. Reset stays.
- **Help & shortcuts** in View (owner request): its contents are in Key binds.

## 14.44 — 21 Dec 2026
### Added
- **Export in seven formats** (owner request): a model's ⋯ menu in the Library has **Export…**, and Composition's Export GLB is now **Export…**. Pick:
  - **GLB / glTF**: materials, textures and animation; in metres.
  - **FBX** (binary 7.4): meshes, materials and textures embedded, with the model's units. For Maya, 3ds Max, Blender, Unity and Unreal.
  - **OBJ**: a zip with the OBJ, its MTL and the textures as PNG.
  - **STL**: binary, in millimetres, for 3D printing.
  - **3MF**: with colours and the model's units, Z up, for 3D printing.
  - **STEP** (AP214): the surface as flat faces, for CAD tools. It's a mesh in STEP form, not smooth CAD surfaces, and large models make large files.
  - The file is made on this device. A Library export is the model as imported (saved material edits and variants aren't applied).
  - **Not yet: Alembic.**
### Changed
- **Hiding the side menu folds everything away** (owner request): Light (or any section), Composition's Scene panel and the lighting mood strip close with it. Showing the menu again opens what was open.

## 14.43 — 21 Dec 2026
### Changed
- **Startup tutorial** (owner request):
  - Every card now points at its feature: Light points at the Light button, and Show your work at Shot, Turntable, Variants and Backdrop. To do that it shows each one where it lives (Library for the Library and Devices, Viewer for the rest).
  - The last card is now **✦ Libi**: it opens Libi's panel so you see what it can do where you are (find duplicates in the Library, check a model in the Viewer).
  - Finishing or skipping the tutorial brings you to the Viewer, with Libi's panel closed.

## 14.42 — 21 Dec 2026
### Added
- **Ready-made people and vehicles** (Composition → + Add model → Ready-made): Sedan, SUV, Pickup truck, Scooter, Bicycle; Person standing, walking, sitting and waving, and a Child. Made in Libi (stylised, real-world sizes, on the floor, facing front). The first time you add one it's saved to your Library, tagged Ready-made, so scenes, backups and linked devices treat it like any model. With an empty Library the picker opens on Ready-made.
- **Five more environments** (Backdrop → Picture scenes): City street, Park, Parking garage, Desert road and Night city. Like the others they sit behind the model and light it. Made in Libi, offline.
### Changed
- **Composition is cleaner** (owner requests):
  - The left toolbar keeps Shot, Turntable, Variants and Backdrop; Measure, Pin, Clear and Pins stay in Viewer.
  - The scene panel (models, Save scene, Scenes…) is now **Scene** in the right toolbar, next to Light. They take turns; close both and the view is clear. On a phone it sits above the toolbar instead of covering it.
- **The accent colour follows Settings → Dashboard colours**: tabs, primary buttons and highlights take the preset's colour (Emerald → green, Magenta → pink…). Cyan keeps Libi's blue.
- **Library thumbnails show what you see**: picking or editing a variant in the Viewer redraws the model's thumbnail; Original puts it back. Thumbnails wait for textures that arrive as separate files, and on WebGPU a warm-up draw makes sure textures are in. A textured model's older thumbnail is redrawn once, the next time you open it.
### Fixed
- **Composition: no way to bring the side menu back.** After hiding it (›), its show tab was under the scene panel. The panel now leaves room for it and the tab sits on top.

## 14.41 — 21 Dec 2026
### Fixed
- **Phones: the camera stopped moving in Composition** after you pinch-scaled, slid or rotated a model (owner report). Lifting the fingers wasn't passed on to the camera, so it kept a "ghost finger" down and read every later drag as a two-finger gesture. A touch the phone cancelled during a gizmo drag could also leave the camera switched off. Both are fixed, and the next touch now clears anything left over.
### Changed
- **A short tutorial at every startup** (owner request): 7 cards on the key features (Library, Viewer, Light, Composition, Show your work, Devices, Search & undo), each pointing at its button. It never changes view or opens anything.
  - **Skip tutorial** closes it for this time; it shows again next startup.
  - **Settings → Help → Show the tutorial at startup** turns it off (and back on). The card's "Turn off in Settings" link goes straight there. "Show the tutorial now" is in Settings and Ctrl+K.

## 14.40 — 21 Dec 2026
### Changed
- **Compositions in the Library** (owner request). The sidebar's "My collections" group is now **Compositions**: the scenes you saved in Composition, each with a small picture and its model count.
  - Click one to open it in Composition; ⋯ has Open in Composition, Rename… and Delete… (deleting a scene never deletes its models).
  - With none yet, "No compositions yet" (and the group's +) takes you to Composition.
- **Save scene.** Composition's Save button is now "Save scene". It asks for a name the first time, and the toast says where to find it. Ctrl+S still works.
- **Collections moved into "+ Add…".** The menu lists your collections (pick one to open it) and New collection. Nothing about existing collections changes; they still show in search and on each model's ⋯ menu.
- Backups carry each scene's picture.
### Fixed
- **Linking on a slow, busy computer** could switch to the relay at 6 seconds while the direct connection was just finishing. If the direct path is already found, it now gets up to 12 seconds; when no direct path is found, the relay still takes over at 6.

## 14.39 — 21 Dec 2026
### Fixed
- **Shadows match the model.** With a low sun (Dawn, Golden hour, Autumn…), most of a model's shadow was cut off: a car's body or a chair's seat cast nothing or a straight-edged slab, and only thin shadows from the legs or wheels showed. The sun's shadow now covers the model and its whole cast across the floor, and it stays attached at any sun height. Spotlights reach the floor too.
### Added
- **Turn all lights** (Light → above the Lights list): a slider plus ↺ / ↻ buttons that turn every light together by 45°. Tilt and roll are one tap away, and so is Turn in view (E). It used to be hidden under Advanced as "Rotate whole rig". Picking another preset keeps the turn.
- **Lighting in Composition.** The side menu shows Light there: presets, your own lights, Turn all lights and shadows all light the scene. The Composition panel moves aside; on a phone the two take turns.
  - Lighting set in Composition belongs to the scene: Save scene keeps it, and opening the scene brings it back. It's in backups too.
  - It never changes a model's own saved lighting, and the Viewer's lighting comes back when you leave Composition.
- **Edit several number fields at once** (Composition, owner request):
  - Ctrl/Shift+click fields to select several; type once to set them all (the others follow as you type).
  - Click Position, Rotation or Scale to select its X, Y and Z.
  - The 🔗 chain on Scale keeps proportions: change one axis and the others scale with it.
  - Esc clears the selection; it's all one undo step.
- **Your own picture as the backdrop** (Backdrop → Your picture → Add yours…, or drop a picture on the panel):
  - **A 360° panorama** (twice as wide as tall) surrounds the model and lights it.
  - **An ordinary photo** fills the background without being stretched; it starts sharp, has its own Blur, and can light the model if you turn that on.
  - It's kept on this device to pick again, and can be changed or removed (✕). Libi still opens on Dark.
### Changed
- Light presets keep your Turn all lights setting.

## 14.38.1 — 21 Dec 2026
### Fixed
- Light → Presets: in groups with a long preset name (Style: "Cinematic teal & orange"), that tile's column grew, the other shrank to half its size, and the list could scroll sideways. Tiles are now always equal; a long name ends in "…" and shows in full on hover.

## 14.38 — 21 Dec 2026
### Changed
- **Linking devices is much faster.** Measured over a typical home connection (80 ms round trip, 20 Mbit/s) with 40 models (19 MB):
  - **Direct:** the first model shows after 0.7 s (it was 12.7 s) and all 40 after 1.6 s (it was 12.9 s). All files arrive in 10 s.
  - **Through the relay:** the first model shows after 6.7 s (it was 25.8 s) and all 40 after 7.9 s (it was 26 s).
  - **Phone (brings files when opened):** all 40 show after 1.6 s (it was 4.3 s).
  
  How:
  - **Pictures first.** New models arrive as their pictures and details first, newest first, so the Library fills within seconds. Their files follow, and you can open any model meanwhile; it comes straight away if needed.
  - **Several at a time.** Up to 4 models (3 files) are in flight at once instead of one, within a 48 MB memory budget, so a phone never holds several big models at once.
  - **Models show as they arrive.** The Library used to update only when the whole sync was done.
  - **Faster connecting.** Libi stops waiting for network addresses once a usable one is found. If a direct connection can't be made, it switches to the relay after 6 s instead of 12.
### Added
- **A progress screen while linking.** It shows in the Library from the moment you press Link: "Connecting to …", "Comparing your library with …", then "Bringing your library from … · 12 of 40 models · pictures first, files next", with a progress bar and placeholder cards, then the files in MB.
  - On an empty library it fills the screen; otherwise it's a bar above your models.
  - The sending device shows "Sending … to …" and asks you to keep Libi open.
  - With reduced motion turned on, the spinner and shimmer stay still.

## 14.37.1 — 21 Dec 2026
### Fixed
- **Composition now draws its 3D view.** The panel, list and tools worked, but the scene itself was never drawn, so it looked empty. Clicking a model in the view to select it didn't work either. Found while filming the showcase video.
- The stats chip showed the number of faces but called them "tris" (a 4,080-triangle chair read "2K tris"). It now says "faces", like the rest of Libi.
- Library cards said "1 faces". They now say "1 face".
- The model name at the top left was hard to read over bright picture scenes such as Sunset. It now gets the same dark backing as the stats chip.

## 14.37 — 21 Dec 2026
### Added
- **Batch tools in the Library** (Phase 6 Part 5): select models, then **Batch ▾** (also in Ctrl+K as "Batch: …"):
  - **Check:** reads each model and compares it with a budget (Phone & web, Desktop real-time, or No limits). It reports triangles, draw calls, textures and the largest texture, GPU memory, file size, missing files, textured parts without UVs, and odd units. Results can go to a CSV, and **Select the ones to fix** picks the models with problems.
  - **Optimise:** keeps 50%, 25% or 10% of the triangles in parts over 2,000, and/or shrinks textures to at most 2048 or 1024 px. Animated (skinned) parts and shape keys are left alone. Example from the tests: a 120k-triangle OBJ went to 30k triangles and from 3.9 MB to 534 KB.
  - **Convert to GLB:** FBX, OBJ, glTF with its files, STL and the rest each become one GLB, with the same triangles. Models already in GLB are skipped. Results can also be downloaded as a zip, leaving the Library as it was.
  - **Rename:** add text before or after, replace text, or number the models, with a preview. Ctrl+Z undoes it.
  - **Download files (zip):** each model's files go in their own folder.
- **Optimise and Convert are safe:**
  - Each new file is read back and checked before it is saved: same parts, triangles as expected, no texture or animation lost, same size in space.
  - The old file is kept under **Versions**. If Settings keeps no versions, Libi asks first.
  - Material edits are baked into the new file.
  - A model that can't be read is reported and left alone; the rest are still done.
### Changed
- "Rebuild thumbnails" moved into Batch ▾.
### Fixed
- The selection bar could show the word "null" when you weren't inside a collection.

## 14.36 — 21 Dec 2026
### Added
- **Material variants (colourways)** (Phase 6 Part 4; left toolbar → Variants, or Ctrl+K → "Variants"):
  - **+ New variant** starts from what you see. Change each material's colour, roughness and metallic right in the panel, and the model updates as you go.
  - **One tap switches** between Original and your variants. Only material values change, so it's instant and nothing reloads.
  - **Your model stays as it is.** Variants are kept apart from the model's own material edits. Rename or delete them at any time.
  - **Saved.** Variants are kept per model on this device and go into backups. A restored backup is checked value by value.
- **In Composition,** Variants works on the selected model and changes every copy of it. A saved scene remembers which variant each model shows.
### Changed
- The left toolbar order is now Shot, Turntable, Variants, Backdrop.

## 14.35 — 21 Dec 2026
### Added
- **Turntable video in MP4 and GIF** (Phase 6 Part 3; left toolbar → Turntable, or View → Turntable video):
  - **Frame by frame:** every frame is drawn exactly, then encoded, so the video is perfectly smooth even on a slow device, and you get every frame you asked for.
  - **MP4:** H.264, plays everywhere. Uses the browser's own video encoder. Where a browser has none, MP4 shows as unavailable and GIF is picked.
  - **GIF:** loops, for chats and web pages. 480 px wide at 20 fps, or 360 px at 15 fps for long ones, lightly dithered so skies and gradients don't band.
  - **WebM** (live recording) is still there.
- **The turntable works in Composition,** recording the whole scene with the gizmo hidden.
### Changed
- Presentation mode is marked "Later" in the plan (owner's decision).

## 14.34 — 21 Dec 2026
### Added
- **Picture scenes** (Phase 6 Part 2; Backdrop button → Picture scenes, or Ctrl+K → Backdrop: …):
  - **Photo studio:** big softboxes in a grey studio.
  - **Showroom:** a dark hall with ceiling light strips, great reflections on cars.
  - **Overcast:** outdoors under a bright cloudy sky.
  - **Sunset:** low warm sun, deep blue sky.
  - Each one shows behind the model and **lights it**, so the reflections match what's behind (switch "Lights the model" off to keep only the picture). **Blur** sets how soft it is.
  - Built inside Libi, not downloaded: tiny, and they work offline.
- **A saved Composition scene keeps its look:** its backdrop or picture scene, blur and lighting choice.
### Changed
- On pictures and gradients, the model name and the triangle chip get a backing so they stay readable.
- The Backdrop picker scrolls on short screens and stays on screen when its controls appear.

## 14.33 — 21 Dec 2026
### Added
- **Composition, completed (Phase 6 Part 1):**
  - **Scenes:** Save (Ctrl+S, asks for a name the first time) and Scenes… to open, rename or delete scenes or start a new one. The panel and title show the scene's name, with ● / • while there are unsaved changes.
    - Scenes are kept on this device and included in backups.
    - A scene stores where each model goes, not copies of the models.
  - **Export GLB:** the shown models in one file, under the scene's name. The licence check runs first.
  - **Multi-select:** Shift or Ctrl click, or Ctrl+A. The gizmo moves, turns and scales them together, as one undo step. Drop to floor, Duplicate, Hide, Lock, Reset and Remove work on the whole selection.
  - **Phones:**
    - drag a selected model with one finger to slide it along the floor;
    - put two fingers down with either one on the selected model and pinch to scale it;
    - fingers anywhere else still move the camera;
    - the gizmo's arrows and middle work as before.

## 14.32 — 21 Dec 2026
### Added
- **Composition** (new tab beside Viewer; Phase 6 Part 1, first release): arrange Library models into a scene.
  - **+ Add model** picks from your Library with pictures and search. Each model lands on the floor beside the last.
  - The same model placed many times shares its data, so 20 chairs cost about one chair.
  - **Move / Rotate / Scale** with a gizmo (W / E / R).
    - Drag the gizmo's middle to move freely; scroll while dragging to push the model away or closer.
    - **Snap** uses steps that fit the scene, 15° and ×0.1.
    - Exact numbers for position, rotation and scale.
  - **Select** a model by clicking it. The scene list hides, locks, renames, duplicates (Ctrl+D) and removes (Delete) models, plus Drop to floor, Reset, Focus (F) and Open in Viewer.
  - Every change can be undone (Ctrl+Z).
  - The scene is kept on this device, so a reload brings it back.
  - The same lighting, backdrop and left toolbar as Viewer: Measure, Shot, Turntable and Backdrop work on the scene. Pins will come with saved scenes.
  - Adding a model far bigger or smaller than the rest (other units) says so and suggests a scale.
  - The Viewer comes back exactly as you left it.
  - On phones the scene panel sits above the tabs and folds open with ▴.
### Fixed
- On a phone, with the Libi panel open, only Libi is lit in the bottom bar (the Viewer tab was lit too).

## 14.31 — 20 Dec 2026
### Added
- **Version diff** (Versions → Compare next to an earlier version, "Compare with current" while viewing an old one, or Ctrl+K → Compare versions):
  - added geometry is green, removed is a see-through red ghost, parts that moved are yellow, and the rest is grey;
  - a bar shows the counts, with switches for Unchanged and Removed, and Done;
  - on Light quality only the changes are drawn, and comparing the same pair again is instant.
### Changed
- **Left toolbar** is grouped: annotations (Measure, Pin, Clear, Pins), then presentation tools (Shot, Turntable, Backdrop).
  - **Turntable** and **Shot** open beside the toolbar with the same controls as View → Turntable video and View → Screenshot, which stay in View too.
- **Backdrops last for the visit:** Libi always opens on Dark.

## 14.30 — 20 Dec 2026
### Added
- **Backdrops:** a Backdrop button on the left toolbar opens a picker. Dark stays the default.
  - **Dark:** the default.
  - **Vignette:** dark with a soft glow behind the model.
  - **Classic:** a blue-grey gradient like Maya's viewport.
  - **Neutral grey:** for judging colours and materials.
  - **Studio light:** a light sweep.
  - **White:** for product shots.
  - **Warm:** a brown gradient.
  - **Blurred studio:** the studio room the model is lit by, softly blurred.
  - **Your colour:** any colour you pick.
- Each backdrop on screen matches its tile. Gradients are dithered so they don't band. The choice is remembered.
- Also in Ctrl+K ("Backdrop: …").
- On light backdrops the model name and counts switch to dark text, and the grid to its light colours.

## 14.29 — 20 Dec 2026
### Added
- **Texture inspector** (Material → Textures, or Ctrl+K → Texture inspector). The Textures list now also:
  - catches wrong colour settings: a colour map set as data (looks too light) or a data map set as colour (shades wrongly);
  - catches a normal map used as base colour, and a picture in the normal slot that isn't a normal map;
  - finds the same picture loaded twice, and says how much memory it wastes;
  - shows the memory each map takes on the graphics card, and the total in the header;
  - has a ⚠ Problems filter, and the preview shows the colour setting and the map's warnings next to the R / G / B / A channel buttons.
### Changed
- Nothing in the Textures list is drawn until you open it, and thumbnails are drawn one at a time in idle moments. Before, every thumbnail was drawn each time a model opened.

## 14.28 — 20 Dec 2026
### Added
- **Game-artist checks** (View → Game-artist checks, or Ctrl+K → UV checker / Texel density / Polycount heatmap):
  - **UV checker:** a numbered, lettered checker on every part, with a Squares slider. Stretched squares mean stretched UVs; mirrored letters mean flipped UVs. Parts with no UVs show magenta and are counted.
  - **Texel density:** texture pixels per metre, coloured against a target (128 to 2K px/m): blue too few, green on target, red too many. Uses each part's own texture size, or 512 / 1K / 2K / 4K. Shows the typical value, the range and how much of the surface is near target.
  - **Polycount heatmap:** small, dense triangles in red, large sparse ones in blue, with the total, the surface area and the heaviest parts.
  - Works with exploded parts and the section cut. Nothing on the model changes, and Off removes everything.

## 14.27 — 20 Dec 2026
### Added
- **Section cut** (View → Section cut, or Ctrl+K → Section cut): a plane slices through the model so you can see inside.
  - Direction X, Y or Z, with Flip to remove the other side.
  - Cut at (where it slices), Tilt and Turn (up to 60° each way).
  - The cut face is filled in red or grey so walls read as solid, or left Open.
  - Works with Scene parts and the exploded view (exploded parts are cut too). Turns off when another model opens.
  - Nothing loads until you open it, and turning it off removes everything it added.

## 14.26.1 — 20 Dec 2026
### Security
- **Scan a code camera, checked and tightened.** Libi asks only for a plain picture (at most 1280×720, 30 frames a second, no microphone, no torch, zoom or focus settings) and never touches screen brightness or other phone settings. The camera now also turns off by itself when Libi goes to the background or after 2 minutes without a code, as well as on Cancel and when a code is found.
### Fixed
- Exploded view: the parts panel marks the part that stays before Spread is moved.

## 14.26 — 18 Dec 2026
### Added
- **Exploded view:**
  - Leader lines from each number to its part.
  - Adjust any part by hand: drag it in the view to bring it closer or push it further, or pick it and choose its direction (X, Y, Z) and distance. Adjustments are remembered for each model.
  - A parts panel matching the rest of Libi: where you are (with Up), a row per part with Adjust and Explode-into buttons, and an adjust card.

## 14.25.2 — 18 Dec 2026
### Changed
- The exploded view opens out in all directions: parts inside another leave through the side they sit on (left, right, front, back, up or down) instead of mostly upwards. For a spherical spread, choose Style → Outward.

## 14.25.1 — 18 Dec 2026
### Changed
- The exploded view's dashed guide lines are fainter and hide behind parts, so they no longer cover the model.

## 14.25 — 18 Dec 2026
### Changed
- The exploded view keeps the model's own materials and textures; the blue blueprint colouring is gone. The drawing-style layout, dashed guide lines and numbered parts stay, with a switch to turn the lines and numbers off.

## 14.24.2 — 18 Dec 2026
### Fixed
- Mesh check's problem list overlapped in a narrow panel; the buttons now wrap under each name.

## 14.24.1 — 18 Dec 2026
### Fixed
- Mesh check marks floated off some models (those that store their normals compressed, like the F40).

## 14.24 — 18 Dec 2026
### Changed
- **Exploded view, blueprint style:**
  - Select a part and it explodes on its own, staying exactly where it is, while the rest of the model hides. The camera frames it once and doesn't move as you drag.
  - Blueprint look: outlines on navy, dashed lines back to where each part belongs, and numbered parts matching a list in the panel.
  - Tighter spacing, and parts inside lift out of the top.
- **Mesh check:**
  - Marks no longer show through the model; turn on "See through the model" to see hidden ones.
  - The switch just hides or shows the marks and keeps the results.
  - "Only" shows one kind of problem at a time.

## 14.23 — 18 Dec 2026
### Changed
- **Exploded view now works like a CAD exploded view:**
  - In every assembly the main part stays and the rest slide out along X, Y or Z, clear of each other.
  - Big assemblies come out first, then their parts.
  - Detail sets how many levels come apart. Style switches between Along axes and Outward (radial).
  - Explode can take just the part you selected in Scene → Parts, with the rest shown see-through.

## 14.22 — 18 Dec 2026
### Added
- **Mesh check on/off switch** (View → Mesh check, or search "Turn Mesh check off"). Off: no marks on the model, no problem counts in Scene → Parts, and no automatic checks. Asking for a check turns it back on.

## 14.21.2 — 18 Dec 2026
### Fixed
- Dragging the Spread slider stalled for about a second every few steps on integrated graphics. Shadows now update when you let go, and the exposure and spin-speed sliders no longer redraw shadows at all.

## 14.21.1 — 18 Dec 2026
### Fixed
- Working out a big model's parts was slow (about 26 s for a detailed car). It's now many times faster.

## 14.21 — 18 Dec 2026
### Changed
- **Exploded view is smooth and makes sense on whole models.**
  - Libi now groups the pieces into parts: a wheel's tyre, rim, brake and bolts stay together, even when the file stored all tyres in one mesh and all metal in another. The model spreads as about ten parts instead of confetti.
  - Open a part to spread its own parts.
  - Dragging the slider only moves the parts, so it no longer stalls.
- **Scene → Parts** (new, the default): the same parts as a list. Tap one in the list or in the 3D view to select it (the rest turns see-through), and use Focus, Isolate, hide, and Mesh check counts per part.
- **Scene → File** reads better: objects named only by numbers show what they're made of, and groups nested one inside another show as one row.

## 14.20 — 18 Dec 2026
### Added
- **Exploded view** (View → Exploded view, or command search): slide the parts apart to see hidden and inner parts.
  - Combined meshes are split into their loose pieces; welded parts stay together.
  - Tiny bits move with the nearest part.
  - Mesh check's marks move with their piece, and the panel lists each part's problems.
  - Can explode only the group picked in Scene.
  - Nothing on the model changes; Collapse puts everything back.
### Fixed
- **Linked devices:** if one message got lost while reconnecting, "bringing your libraries into step…" could wait up to 15 minutes. Libi now notices a minute of silence and connects again by itself.

## 14.19 — 18 Dec 2026 (released in 14.20)
### Changed
- **Model menu** (⋯ on a model) is grouped: Open and Find similar first, then Organize, File, and Delete on its own at the bottom. Long menus scroll on small screens.
- **Empty views explain themselves:** a search or filters with no results name what hid the models and offer Clear search / Clear filters, and inside a collection "Search all models (n)". Empty favorites, recently opened, a collection or a smart collection each say how to fill them. "No collections yet" also offers starter collections.
- Phase 3 (Library foundation) is complete.

## 14.18 — 18 Dec 2026
### Added
- **Zip import:** drop a zip (for example a Sketchfab download). Libi imports the best model format inside, named after the zip, connects loose textures by name, and fills in the licence from the licence file.

## 14.17 — 18 Dec 2026 (released in 14.18)
### Added
- **Licence tags** (model menu → Licence…): record where a model came from and its licence. Libi asks before a client's model, or a bought model's files, leave the app, and reminds you to credit Creative Commons authors.

## 14.16 — 18 Dec 2026
### Added
- **Versions** (model menu → Versions…): add a new version of a model; earlier versions stay on your device, and you can view, restore, download or delete them. Importing a file with the same name offers to make it a new version.
- Settings → Library → how many earlier versions to keep (default 5).
### Changed
- Linked devices now receive a model's new files when a new version is added.

## 14.15.2 — 17 Dec 2026
### Security
- Closed the last way an old, replayed connection message could interrupt a link.

## 14.15.1 — 17 Dec 2026
### Security
- Old connection messages sent again by someone in the middle are ignored, so they can't interrupt a link.

## 14.15 — 17 Dec 2026
### Added
- Linked devices now work across different networks (mobile data, office Wi-Fi). When a direct connection isn't possible, Libi sends your models through its relay, encrypted by your devices so the relay can't read them. Devices shows "through Libi's relay (slower)" when this is used.

## 14.14.2 — 17 Dec 2026
### Fixed
- Right after an update, parts that load on demand (Devices, command search, mesh check, welcome tour) could fail to load until the browser's 10-minute cache ran out.

## 14.14.1 — 17 Dec 2026
### Fixed
- The Devices window no longer runs off the side of the screen on computers.

## 14.14 — 17 Dec 2026
### Added
- Phones get every model's picture and details first and bring a model's files when you open it, so they don't fill up. Each device can choose **Keep all models here** or **Bring models when opened** (Library → Devices).
- Progress while models move between devices, and a dot on the Devices button while it's busy.
- **Rename** your devices (Library → Devices).
### Fixed
- Linked devices retry by themselves if a connection doesn't work at the first try.
- Two models arriving at the same moment could be refused.

## 14.13 — 17 Dec 2026
### Added
- **Scan a code**: a camera inside Libi (Library → Devices), like WhatsApp's "Link a device". Point it at the code on your other device and it links. Works on iPhone and Android.
- **Devices** button in the Library: your linked devices, Scan a code and Show a code in one place.
### Changed
- A link code no longer disappears after Done: it stays active for 10 minutes and can be shown again from Devices. New code makes a fresh one.

## 14.12.1 — 17 Dec 2026
### Fixed
- An error that repeated every 15 seconds after closing the Link a phone or computer dialog.

## 14.12 — 17 Dec 2026
### Added
- **Linked devices** (Settings → Library): show a QR code, scan it with your phone's camera, and your library appears on the phone. It stays in step, both ways, whenever both have Libi open. Models go directly between your devices, encrypted; Libi's relay only introduces them.
### Removed
- The Sync folder from 14.11 (replaced by Linked devices). A folder set up in 14.11 is forgotten; its files stay where they are.
### Security
- Notes passed through the relay are encrypted with a key from the QR code (the relay can't read or change them). A code only works while it's shown. Everything received is treated as untrusted, like a restored backup.

## 14.11 — 17 Dec 2026
### Added
- **Sync folder** (Settings → Library, Chrome and Edge on computers): keep your library in a OneDrive, Google Drive, Dropbox or iCloud Drive folder and use it from all your computers. Edits, deletions and collections travel both ways.
### Changed
- Storage… and Erase all Libi data moved to a new **Data & privacy** section in Settings.
### Security
- Everything read from the sync folder is treated as untrusted: cleaned like a restored backup, file names confined to the model's folder, sizes limited, and only used once complete.

## 14.10 — 17 Dec 2026 · stable
### Security
- The update notice is built from text, not HTML, and only accepts a plain version number. Security releases now show a red "Security update … ready" notice with a one-line note.
### Added
- `SECURITY.md` (how to report a problem, what is in scope, supported versions), an updated `security.txt`.
- `docs/DATA.md` — everything Libi stores and what happens to an opened file; `docs/DEPENDENCIES.md` — third-party inventory, generated from the lock; `docs/SECURITY-FIXES.md`; `docs/RELEASE-CHECKLIST.md` (stable and testing channels).
- The privacy statement now lists snapshots, set-aside records, password backups and Erase all.

## 14.9.1 — 17 Dec 2026
### Added
- Automated tests on GitHub after every push, weekly and on demand: about 470 checks in Chromium and Microsoft Edge, release checks, and a vulnerability scan of the third-party code. No third-party actions; read-only token.

## 14.9 — 16 Dec 2026
### Security
- Optional **password-protected backups** (AES-256-GCM, PBKDF2-SHA-256 600,000 rounds, tamper-evident parts).
- Damaged library records are repaired or set aside instead of stopping Libi; a database that will not open can be repaired.
- Storage-full is handled per save (clear message, later saves still work); dropped storage connections are reopened.
- Backups over 16 GB (4 GB on low-memory devices) are refused up front.
### Added
- Automatic snapshots of the library's details (daily and before big changes, last 10 kept) with **Put back**.
- **Erase all Libi data** in Settings → Library.

## 14.8 — 16 Dec 2026
### Security
- **Trusted Types**: every piece of HTML inserted into the page passes a cleaner; worker scripts only from Libi; text never runs as code.
- Libi refuses to run inside another site's frame on its own addresses.
- Fixed temporary-link leaks (screenshot viewer; embedded images in small FBX files).
- Background workers answer malformed messages with an error.
### Removed
- An unused worker file.

## 14.7 — 16 Dec 2026
### Security
- Every third-party file is listed with its SHA-256 (`deps.lock.json`) and checked at release, by the browser (import-map integrity) and by the offline cache. Software bill of materials (`sbom.cdx.json`). Dependabot watches three.js.

## 14.6 — 16 Dec 2026
### Security
- Real file type checked from the first bytes; size, texture, triangle, part and nesting limits; 3MF zip-bomb guard; models never make network requests; Cancel, Escape and a 10-minute limit; failed imports leave nothing behind.

## 14.5 — 16 Dec 2026
### Changed
- **New address: https://libi-app.github.io/urban-octo-telegram/.** The old address offers a one-click library move (or a backup file).
### Added
- Privacy statement (`privacy.html`).

## 14.4 — 16 Dec 2026
### Security
- Restore → Replace no longer erases first; backups are checked in full before anything is written.
- Text that was inserted as HTML without escaping in three places is now escaped.

## 14.3 — 16 Dec 2026
### Security
- Removed the offline download (a zip with launcher scripts) that led Microsoft SmartScreen to list the old address.
### Changed
- Fixes from the first outside tester (start screen, pins, materials, lighting reset, bulk delete, camera).

Earlier versions: see `DEVLOG.md`.
