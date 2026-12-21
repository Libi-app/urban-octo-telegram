/* Libi feature module: the startup tutorial and the keyboard-shortcuts sheet. Roadmap Phase 2 · Part 5.
   Loaded at startup while "Show the tutorial at startup" is on (Settings → Help), or when asked for from
   Settings → Help, Ctrl+K or the ? key. With the tutorial off it costs nothing. */
let X = null, ov = null, step = 0, onKey = null;
const phone = () => document.documentElement.dataset.lay === 'phone';
const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = mac ? '⌘' : 'Ctrl+';

/* v14.41 (owner request): a short tutorial at every startup, 7 cards for the key features. It points at the real buttons
   where they're on screen and never changes view or opens anything, so Skip leaves Libi exactly as it was.
   Settings → Help → "Show the tutorial at startup" turns it off (and back on). */
const vis = el => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0 ? el : null;
const q = sel => vis(document.querySelector(sel));
function steps() {
  const P = phone();
  return [
    { tag: 'Library', title: 'All your 3D models in one place', target: () => q('#dnav [data-d=lib]') || q('label[for=fileInput]'),
      text: P ? 'Tap Add to bring in GLB, FBX, OBJ, STL and more. Models stay on this phone, open offline, and can be searched, starred and sorted.'
              : 'Drop 3D files anywhere (GLB, FBX, OBJ, STL and more) or click Add. Models stay on this device, open offline, and can be searched, starred and batch-processed.' },
    { tag: 'Viewer', title: 'Inspect any model', target: () => q('#dnav [data-d=viewer]'),
      text: P ? 'One finger rotates, two fingers pan and zoom. Switch between Studio, Clay and Wireframe, measure, pin notes, and check materials and stats.'
              : 'Drag to rotate, scroll to zoom, double-click to fit. Switch Studio, Clay and Wireframe, measure, pin notes, and check materials, faces and textures.' },
    { tag: 'Light', title: 'Light it like a studio', target: () => null,
      text: 'In the Light section, pick a preset (Three-point, Softbox, Golden hour…), add your own lights, and turn the whole set with Turn all lights. Shadows follow the model.' },
    { tag: 'Composition', title: 'Build scenes from several models', target: () => q('#dnav [data-d=comp]'),
      text: 'Arrange models together, set their position, rotation and scale, then press Save scene. Your scenes appear in the Library under Compositions.' },
    { tag: 'Show your work', title: 'Pictures, videos and backdrops', target: () => null,
      text: 'Take high-resolution or transparent screenshots, record a turntable video (MP4 or GIF), and place models on a backdrop, including a picture of your own.' },
    { tag: 'Devices', title: 'Your library on your other devices', target: () => q('#devBtn'),
      text: 'Link your phone or another computer with a code. Models copy straight between your devices, encrypted, with no account and no cloud.' },
    { tag: 'Search & undo', title: 'Find anything, undo anything', target: () => q('.cmdkBtn'),
      text: P ? 'Tap 🔍 to search every command, model and lighting mood. ↶ undoes your last change.'
              : `${mod}K searches every command, model and lighting mood. ${mod}Z undoes any change. Press ? for all the shortcuts.` },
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
  if (phone() || !b) { card.style.left = Math.max(8, (W - cw) / 2) + 'px'; card.style.top = (b ? (b.top > H / 2 ? 24 : Math.max(24, H - ch - 140)) : Math.max(24, phone() ? H - ch - 140 : (H - ch) / 2)) + 'px'; return; }
  let x = b.right + 16, y = b.top; if (x + cw > W - 12) x = b.left - cw - 16; if (x < 12) { x = Math.max(12, Math.min(W - cw - 12, b.left)); y = b.bottom + 14; }
  card.style.left = x + 'px'; card.style.top = Math.max(12, Math.min(H - ch - 12, y)) + 'px';
}
async function show(i) {
  const S = steps(); step = Math.max(0, Math.min(S.length - 1, i)); const s = S[step];
  const card = ov.querySelector('.wt-card');
  card.querySelector('.wt-n').textContent = `${step + 1} of ${S.length}`;
  card.querySelector('.wt-tag').textContent = s.tag;
  card.querySelector('h2').textContent = s.title;
  card.querySelector('p').textContent = s.text;
  card.querySelector('.wt-back').hidden = step === 0;
  card.querySelector('.wt-next').textContent = step === S.length - 1 ? 'Start using Libi' : 'Next';
  card.querySelectorAll('.wt-dots i').forEach((d, k) => d.classList.toggle('on', k === step));
  let t = null; try { t = s.target(); } catch {}
  place(card, ring(t));
  card.querySelector('.wt-next').focus({ preventScroll: true });
}
function finish() {
  if (ov) ov.remove(); ov = null; if (onKey) window.removeEventListener('keydown', onKey, true); onKey = null;
  window.removeEventListener('resize', relayout);
}
const relayout = () => { if (ov) show(step); };
export function start() {
  if (ov) return; const n = steps().length;
  ov = X.h('div', { class: 'wt-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Libi tutorial' },
    X.h('div', { class: 'wt-ring', hidden: '' }),
    X.h('div', { class: 'wt-card' },
      X.h('div', { class: 'wt-top' }, X.h('span', { class: 'wt-n' }), X.h('button', { class: 'wt-skip', onclick: finish }, 'Skip tutorial')),
      X.h('span', { class: 'wt-tag' }), X.h('h2'), X.h('p'),
      X.h('div', { class: 'wt-foot' }, X.h('div', { class: 'wt-dots', 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => X.h('i'))),
        X.h('button', { class: 'btn wt-back', onclick: () => show(step - 1) }, 'Back'),
        X.h('button', { class: 'btn primary wt-next', onclick: () => step >= n - 1 ? finish() : show(step + 1) }, 'Next')),
      X.h('div', { class: 'wt-off' }, X.startupTour() ? 'Shows each time Libi starts. ' : '', X.h('button', { class: 'wt-offb', onclick: () => { finish(); X.openSettings('help'); } }, X.startupTour() ? 'Turn off in Settings' : 'Settings'))));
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
  return { start, shortcuts, isOpen: () => !!ov, step: () => step, count: () => steps().length };
}
