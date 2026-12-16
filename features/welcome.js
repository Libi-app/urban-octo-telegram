/* Libi feature module: first-run welcome tour and the keyboard-shortcuts sheet. Roadmap Phase 2 · Part 5.
   Loaded only the first time Libi starts (until the tour is finished or skipped), or when asked for again from
   Settings → Help, Ctrl+K or the ? key. Costs nothing otherwise. */
let X = null, ov = null, step = 0, onKey = null;
const DONE_KEY = 'tour.done';
const phone = () => document.documentElement.dataset.lay === 'phone';
const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = mac ? '⌘' : 'Ctrl+';

function steps() {
  return [
    { title: 'Add a model', target: () => [...document.querySelectorAll('label[for=fileInput]')].find(b => b.offsetParent) || document.querySelector('#vEmpty'),
      before: () => X.showView(X.model() ? 'library' : 'viewer'),
      text: phone()
        ? 'Tap here to add a 3D model (GLB, FBX, OBJ, STL and more). Models are kept on this phone in your library and open offline.'
        : 'Drop a 3D file anywhere, or click here. Models are kept on this device in your library (left bar) and open offline.' },
    { title: 'Look around', target: () => document.querySelector('#vtools') || X.renderer.domElement,
      before: async () => { if (!X.model()) await X.openFirst(); else X.showView('viewer'); },
      text: phone()
        ? 'One finger rotates, two fingers pan and zoom, double-tap fits the model. Tools are on the left; the sections at the bottom hold view, scene, material, light and info.'
        : 'Drag to rotate, middle-drag to pan, scroll to zoom, double-click to fit. Measure and pins are on the left; view, scene, material, light and info are on the right.' },
    { title: 'Find anything, undo anything', target: () => [...document.querySelectorAll('.cmdkBtn')].find(b => b.offsetParent),
      text: phone()
        ? 'Tap 🔍 to search every command, model and lighting mood. ↶ undoes your last change.'
        : `${mod}K (or 🔍) searches every command, model and lighting mood. ${mod}Z undoes anything. Press ? any time for all the shortcuts.` },
  ];
}
function ring(el) {
  const r = ov.querySelector('.wt-ring'); if (!el || !el.getBoundingClientRect) { r.hidden = true; return null; }
  const b = el.getBoundingClientRect(); if (!b.width) { r.hidden = true; return null; }
  r.hidden = false; Object.assign(r.style, { left: b.left - 6 + 'px', top: b.top - 6 + 'px', width: b.width + 12 + 'px', height: b.height + 12 + 'px' });
  return b;
}
function place(card, b) {
  const W = innerWidth, H = innerHeight, cw = card.offsetWidth, ch = card.offsetHeight;
  if (phone() || !b) { card.style.left = Math.max(8, (W - cw) / 2) + 'px'; card.style.top = (b && b.top > H / 2 ? 24 : Math.max(24, H - ch - 140)) + 'px'; return; }
  let x = b.right + 16, y = b.top; if (x + cw > W - 12) x = b.left - cw - 16; if (x < 12) { x = Math.max(12, Math.min(W - cw - 12, b.left)); y = b.bottom + 14; }
  card.style.left = x + 'px'; card.style.top = Math.max(12, Math.min(H - ch - 12, y)) + 'px';
}
async function show(i) {
  const S = steps(); step = Math.max(0, Math.min(S.length - 1, i)); const s = S[step];
  try { if (s.before) await s.before(); } catch (e) { X.logErr('welcome step', e); }
  await new Promise(r => setTimeout(r, 250));
  const card = ov.querySelector('.wt-card');
  card.querySelector('.wt-n').textContent = `${step + 1} of ${S.length}`;
  card.querySelector('h2').textContent = s.title;
  card.querySelector('p').textContent = s.text;
  card.querySelector('.wt-back').hidden = step === 0;
  card.querySelector('.wt-next').textContent = step === S.length - 1 ? 'Start using Libi' : 'Next';
  card.querySelectorAll('.wt-dots i').forEach((d, k) => d.classList.toggle('on', k === step));
  place(card, ring(s.target()));
  card.querySelector('.wt-next').focus();
}
function finish() {
  try { localStorage.setItem(DONE_KEY, '1'); } catch {}
  if (ov) ov.remove(); ov = null; if (onKey) window.removeEventListener('keydown', onKey, true); onKey = null;
  window.removeEventListener('resize', relayout);
}
const relayout = () => { if (ov) show(step); };
export function start() {
  if (ov) return; const n = steps().length;
  ov = X.h('div', { class: 'wt-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Welcome to Libi' },
    X.h('div', { class: 'wt-ring', hidden: '' }),
    X.h('div', { class: 'wt-card' },
      X.h('div', { class: 'wt-top' }, X.h('span', { class: 'wt-n' }), X.h('button', { class: 'wt-skip', onclick: finish }, 'Skip tour')),
      X.h('h2'), X.h('p'),
      X.h('div', { class: 'wt-foot' }, X.h('div', { class: 'wt-dots', 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => X.h('i'))),
        X.h('button', { class: 'btn wt-back', onclick: () => show(step - 1) }, 'Back'),
        X.h('button', { class: 'btn primary wt-next', onclick: () => step >= n - 1 ? finish() : show(step + 1) }, 'Next'))));
  document.body.append(ov);
  onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } else if (e.key === 'ArrowRight') { e.preventDefault(); if (step < n - 1) show(step + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); if (step > 0) show(step - 1); } };
  window.addEventListener('keydown', onKey, true); window.addEventListener('resize', relayout);
  show(0);
}

/* ---- keyboard shortcuts sheet (? key) ---- */
let sheet = null;
const KEYS = () => [
  ['Anywhere', [[mod + 'K', 'Search commands, models and lighting'], [mod + 'Z', 'Undo'], [mac ? '⇧⌘Z' : 'Ctrl+Y', 'Redo'], ['L', 'Open ✦ Libi'], ['?', 'This list']]],
  ['Library', [['/', 'Search the library'], [mod + 'A', 'Select all'], ['Esc', 'Clear the selection']]],
  ['Viewer', [['A / D', 'Previous / next render mode (Studio · Clay · Wireframe · Normals)'], ['F', 'Fit the model to the screen'], ['W', 'Wireframe overlay on / off'], ['G', 'Grid on / off'], ['Space', 'Auto-rotate on / off'], ['Esc', 'Leave a tool, clear the selection'],
    ['Left drag', 'Rotate'], ['Middle drag', 'Pan'], ['Wheel', 'Zoom'], ['Double-click', 'Fit']]],
  ['Lighting (with a light selected)', [['Arrows', 'Aim the light'], ['E', 'Rotate the whole rig'], ['H', 'Hide / show the light'], [mod + 'D', 'Copy the light'], ['Del', 'Delete the light']]],
];
export function shortcuts() {
  if (sheet) { closeSheet(); return; }
  sheet = X.h('div', { class: 'wt-ov ks-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Keyboard shortcuts', onmousedown: e => { if (e.target === sheet) closeSheet(); } },
    X.h('div', { class: 'ks' }, X.h('div', { class: 'ks-h' }, X.h('h2', null, 'Keyboard shortcuts'), X.h('button', { class: 'btn ks-x', 'aria-label': 'Close', onclick: closeSheet }, '✕')),
      ...KEYS().map(([g, rows]) => X.h('section', null, X.h('h3', null, g), ...rows.map(([k, t]) => X.h('div', { class: 'ks-r' }, X.h('kbd', null, k), X.h('span', null, t)))))));
  document.body.append(sheet); sheet.querySelector('.ks-x').focus();
  sheet._k = e => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); closeSheet(); } };
  window.addEventListener('keydown', sheet._k, true);
}
function closeSheet() { if (!sheet) return; window.removeEventListener('keydown', sheet._k, true); sheet.remove(); sheet = null; }

export function mount(ctx) {
  X = ctx;
  return { start, shortcuts, isOpen: () => !!ov, done: () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return true; } } };
}
