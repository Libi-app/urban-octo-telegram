/* Libi feature module: the startup tutorial and the keyboard-shortcuts sheet. Roadmap Phase 2 · Part 5.
   Loaded at startup while "Show the tutorial at startup" is on (Settings → Help), or when asked for from
   Settings → Help, Ctrl+K or the ? key. With the tutorial off it costs nothing. */
let X = null, ov = null, step = 0, onKey = null;
const phone = () => document.documentElement.dataset.lay === 'phone';
const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = mac ? '⌘' : 'Ctrl+';

/* v14.41 (owner request): a short tutorial at every startup, 7 cards for the key features.
   v14.43 (owner request): every card points at its feature, moving between Library and Viewer as needed; the last card is
   ✦ Libi (it opens, so you see what it does); finishing or skipping lands in the Viewer.
   Settings → Help → "Show the tutorial at startup" turns it off (and back on). */
const vis = el => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0 ? el : null;
const q = sel => vis(document.querySelector(sel));
const span = (...sels) => {   /* several buttons as one target (the box around them) */
  const els = sels.map(q).filter(Boolean); if (!els.length) return null;
  return { getBoundingClientRect: () => { const r = els.map(e => e.getBoundingClientRect()), l = Math.min(...r.map(x => x.left)), t = Math.min(...r.map(x => x.top)), R = Math.max(...r.map(x => x.right)), B = Math.max(...r.map(x => x.bottom)); return { left: l, top: t, right: R, bottom: B, width: R - l, height: B - t }; } };
};
const go = v => { if (X.view && X.view() === v) return false; X.showView(v); return true; };
const libi = on => { const b = document.getElementById('libiBtn'), open = b && b.getAttribute('aria-expanded') === 'true'; if (b && open !== on) { b.click(); return true; } return false; };
function steps() {
  const P = phone();
  return [
    { tag: 'Library', title: 'All your 3D models in one place', view: 'lib', target: () => q('#dnav [data-d=lib]') || q('label[for=fileInput]'),
      text: P ? 'Tap Add to bring in GLB, FBX, OBJ, STL and more. Models stay on this phone, open offline, and can be searched, starred and sorted.'
              : 'Drop 3D files anywhere (GLB, FBX, OBJ, STL and more) or click Add. Models stay on this device, open offline, and can be searched, starred and batch-processed.' },
    { tag: 'Viewer', title: 'Inspect any model', view: 'viewer', target: () => q('#dnav [data-d=viewer]'),
      text: P ? 'One finger rotates, two fingers pan and zoom. Switch between Studio, Clay and Wireframe, measure, pin notes, and check materials and stats.'
              : 'Drag to rotate, scroll to zoom, double-click to fit. Switch Studio, Clay and Wireframe, measure, pin notes, and check materials, faces and textures.' },
    { tag: 'Light', title: 'Light it like a studio', view: 'viewer', target: () => q('#rail .ritem[data-sec=light]'),
      text: `${P ? 'Tap' : 'Open'} Light to pick a preset (Three-point, Softbox, Golden hour…), add your own lights, and turn the whole set with Turn all lights. Shadows follow the model.` },
    { tag: 'Composition', title: 'Build scenes from several models', view: 'viewer', target: () => q('#dnav [data-d=comp]'),
      text: 'Arrange your models, or ready-made people and vehicles, then press Save scene. Your scenes appear in the Library under Compositions.' },
    { tag: 'Show your work', title: 'Pictures, videos and backdrops', view: 'viewer', target: () => span('#vtShot', '#vtTurn', '#vtVar', '#vtBg'),
      text: 'Shot takes high-resolution or transparent pictures, Turntable records a video (MP4 or GIF), Variants keeps colourways, and Backdrop puts the model in a scene, even a picture of your own.' },
    { tag: 'Devices', title: 'Your library on your other devices', view: 'lib', target: () => q('#devBtn'),
      text: 'Link your phone or another computer with a code. Models copy straight between your devices, encrypted, with no account and no cloud.' },
    { tag: '✦ Libi', title: 'Ask Libi', view: 'viewer', open: true, target: () => q('#libiBtn'),
      text: `${P ? 'Tap' : 'Click'} ✦ Libi${P ? '' : ' (or press L)'} to see what it can do where you are: find duplicate or unsorted models in the Library, or check a model’s health and materials in the Viewer. Changes ask first and can be undone.` },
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
  let moved = false; try { if (s.view) moved = go(s.view); moved = libi(!!s.open) || moved; } catch (e) { X.logErr('tutorial step', e); }
  if (moved) { await new Promise(r => setTimeout(r, 220)); if (!ov) return; }   /* let the new view settle before pointing at it */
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
function finish() {   /* finished or skipped: close Libi if the tutorial opened it, and land in the Viewer */
  const was = !!ov;
  if (ov) ov.remove(); ov = null; if (onKey) window.removeEventListener('keydown', onKey, true); onKey = null;
  window.removeEventListener('resize', relayout);
  if (was) { try { libi(false); go('viewer'); } catch (e) { X.logErr('tutorial end', e); } }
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
  ['Touch', [['1 finger', 'Rotate'], ['2 fingers', 'Pan and zoom'], ['Double-tap', 'Fit']]],   /* v14.45: from the old Help & shortcuts group */
  ['Files Libi opens', [['3D', 'GLB, glTF, OBJ, STL, PLY, FBX, DAE, 3MF (drop textures with the model)'], ['Export', 'GLB, glTF, FBX, OBJ, STL, 3MF, STEP (a model’s ⋯ → Export…)']]],
];
export function shortcuts() {
  if (sheet) { closeSheet(); return; }
  sheet = X.h('div', { class: 'wt-ov ks-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Key binds', onmousedown: e => { if (e.target === sheet) closeSheet(); } },
    X.h('div', { class: 'ks' }, X.h('div', { class: 'ks-h' }, X.h('h2', null, 'Key binds'), X.h('button', { class: 'btn ks-x', 'aria-label': 'Close', onclick: closeSheet }, '✕')),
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
