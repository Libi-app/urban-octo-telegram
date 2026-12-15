# How to add a feature to Libi

*Set up in v13.2 (roadmap Phase 1 · Part 1). Every new feature follows this pattern, so the startup page doesn't grow with each one.*

## 1. Put the feature in its own file
Create `features/<name>.js`, an ES module that exports `mount(ctx)`:

```js
import * as THREE from 'three';
let X = null;                       // the app context, set in mount()

export function mount(ctx) {
  X = ctx;
  X.on('model', () => { /* a model was opened or closed: reset, redraw the UI */ });
  // build the UI inside the feature's home group, e.g. X.$('myBox').innerHTML = …
  return {                          // the feature's API: what the app, commands and ✦ Libi may call
    run() { … },
    async libiRun(args) { return { title: '…', items: [] }; },   // only if it has a ✦ Libi tool
  };
}
```

**What the context (`ctx`) gives a feature.** This is the only way into the app:
- **3D:** `THREE`, `scene`, `camera`, `controls`, `renderer`.
- **State:** `model()` (the open model, or null), `asset()` (its library record), `view()`.
- **Drawing:** `redraw()`, `flyTo(pos, target, ms, ease)`, `overlay.add/remove(group)`, `isOv`, `markOv`.
- **UI helpers:** `$`, `h`, `esc`, `fmtN`, `plural`, `toast`, `logErr`.
- **Data:** `db` (the library database), `core` (Libi Core), `libiRefresh()`.
- **Events:** `on(event, fn)`. Today the only event is `'model'`.
- **Screen homes (`ui`):**
  - `ui.tool({ id, label, title, icon, onClick })` adds a button to the reserved group under the viewer's tool column (Explode, Section cut and so on); `ui.removeTool(id)` takes it away. The group hides itself when empty.
  - `ui.status(id, text, { title, onClick })` shows a small pill in the top bar's status area (Live link, sync and so on); `ui.status(id, null)` removes it.
- **Commands** (v13.8): each entry in `commands` shows up in command search (Ctrl+K) under the feature's title. Give it `{ id, label, run, keywords }`; `keywords` are extra words people might type ("explode", "spread parts"). If the feature has `needsModel`, its commands say "open a model first" when no model is open. `ctx.commands()` returns the whole current list.
- **`history`** (v13.7): every change a feature makes must be undoable with Ctrl+Z / the ↶ buttons.
  - `history.area(name, { get, set, label, scope })` registers something the feature changes. `get()` returns its state as a string; `set(state)` puts a state back (it may be async); `label(before, after)` names the step ("Explode view", "Move section plane"). `scope` is `'model'` (the default: the step is dropped when another model opens), `'lib'` or `'app'`.
  - `history.commit(name)` after each change (`commit(name, true)` waits 0.4 s, for sliders and drags, so one drag is one step). If nothing changed, no step is added.
  - `history.push({ label, undo, redo, scope })` for one-off steps that aren't a simple state, like deleting something.
  - Other homes are set by the layout and need no call: the View / Scene / Material / Light / Info panels hold feature groups (`home`), the stats chip is under the model name, and display modes sit in the camera strip.

If a feature needs something more from the app, add it to `FX_CTX` in `index.html`. Don't reach for app internals directly.

## 2. Declare it in index.html
Next to the Mesh check declaration:

```js
defineFeature({
  id: 'explode', title: 'Exploded view', file: './features/explode.js',
  home: 'explode',          // details.grp[data-g="explode"] in the panel; the feature loads when this group is open and on screen
  needsModel: true,         // only load when a model is open
  autoLoad: () => false,    // optional: load with every model even when its group is closed
  libi: { … },              // optional: a ✦ Libi tool, listed straight away, which loads the feature when run
  commands: [{ id: 'explode.toggle', label: 'Explode the model', run: async () => (await featureLoad('explode')).toggle() }],
});
```

Add the home group to the panel HTML, with a short hint inside to show before the feature loads.

## 3. Make it work offline
Add the file to the install list in `sw.js`. In Phase 1 · Part 2 this becomes automatic.

## 4. Test it
Add to `smoke.py`:
- a check that the feature loads on demand and works;
- a check of its ✦ Libi tool, if it has one.

Then run the release speed check (`diag/bench.js`) and compare with `tools/perf-compare.mjs`.

## Rules
- **Zero cost when off:** nothing runs per frame and nothing is fetched until the feature is used.
- **Heavy work goes in a worker**, in `workers/`.
- **Clean up on `'model'`:** dispose overlays and geometry, and clear lists, so closing a model frees everything.
- **Every change goes through undo** (Phase 2 · Part 2, once it exists).
