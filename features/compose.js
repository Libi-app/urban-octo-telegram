/* Libi feature module: Composition (roadmap Phase 6 · Part 1, v14.32): arrange several Library models into a scene.

   - Shares the viewer's canvas, lighting, backdrop and left toolbar. Entering hides the Viewer's model and shows the scene
     (it hangs off the same holder, so the turntable, screenshots and Measure work on it); leaving puts the Viewer back.
   - Each placed model is a copy that shares the loaded model's data: placing the same model 20 times costs about one model.
   - Move / rotate / scale with a gizmo (three.js TransformControls, own copy): W / E / R, snapping, drop to floor, exact numbers.
     Drag the gizmo's middle to move freely; scroll while dragging it to push the model away or closer.
   - Click a model to select it; the outliner lists everything (hide, lock, rename, duplicate, delete).
   - Every change is one step for Libi's undo (Ctrl+Z). The scene is kept as a draft on this device, so a reload brings it back.
   - No physics, scripting or terrain: a layout-and-present tool. Inspection tools stay in Viewer. */
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

let X = null, V = null;
const DRAFT = 'comp.draft';
const C = { items: [], sel: null, src: new Map(), root: null, tc: null, mode: 'translate', snap: false, inside: false, saved: null, mine: null, uid: 1, panel: null, box: null, busy: 0, warned: false, restored: false };
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r3 = v => Math.round(v * 1000) / 1000;

/* ---------------- models ---------------- */
function srcFor(assetId) {   /* each Library model is loaded once; placed copies share its data */
  if (C.src.has(assetId)) return C.src.get(assetId);
  const p = V.loadAsset(assetId).then(({ obj, asset }) => {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj); if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    let tris = 0, skinned = false;
    obj.traverse(o => { if (o.isMesh) { const g = o.geometry; tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0); o.castShadow = o.receiveShadow = true; } if (o.isSkinnedMesh) skinned = true; });
    const c = box.getCenter(new THREE.Vector3());
    return { obj, box, off: new THREE.Vector3(-c.x, -box.min.y, -c.z), size: box.getSize(new THREE.Vector3()), tris: Math.round(tris), skinned, name: asset.name };
  });
  p.catch(() => C.src.delete(assetId));
  C.src.set(assetId, p); return p;
}
function build(s, it) {
  const inner = s.skinned ? SkeletonUtils.clone(s.obj) : s.obj.clone(true);   /* shares geometry and materials */
  inner.position.add(s.off); inner.updateMatrix();
  inner.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.isSkinnedMesh) o.frustumCulled = false; } });
  const g = new THREE.Group(); g.name = it.name; g.userData.compUid = it.uid; g.add(inner);
  it.g = g; it.tris = s.tris; it.size = s.size; return g;
}
async function add(assetId, opts = {}) {
  C.busy++; X.libx.loading(true, 'Adding to the scene');
  try {
    const s = await srcFor(assetId);
    const it = { uid: opts.uid || C.uid++, assetId, name: opts.name || s.name, hidden: false, locked: false }; C.uid = Math.max(C.uid, it.uid + 1);
    const g = build(s, it);
    if (opts.t) setT(g, opts.t);
    else if (C.items.length) {   /* next to what's already there, on the floor */
      const b = sceneBox(), gap = Math.max(0.05, Math.max(s.size.x, s.size.z) * 0.25);
      g.position.set(b.max.x + gap + s.size.x / 2, 0, (b.min.z + b.max.z) / 2);
    }
    C.items.push(it); C.root.add(g);
    if (opts.hidden) { it.hidden = true; g.visible = false; } if (opts.locked) it.locked = true;
    return it;
  } finally { C.busy--; X.libx.loading(false); }
}
function remove(it) {
  if (C.sel === it) select(null);
  it.g.removeFromParent(); C.items.splice(C.items.indexOf(it), 1);
  /* drop the loaded model when nothing uses it any more */
  if (!C.items.some(x => x.assetId === it.assetId)) { const p = C.src.get(it.assetId); C.src.delete(it.assetId); if (p) p.then(s => s.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); })).catch(() => {}); }
}
const getT = g => [...g.position.toArray().map(r3), ...g.quaternion.toArray().map(v => Math.round(v * 1e6) / 1e6), ...g.scale.toArray().map(r3)];
function setT(g, t) { g.position.fromArray(t, 0); g.quaternion.fromArray(t, 3).normalize(); g.scale.fromArray(t, 7); g.updateMatrixWorld(true); }
function sceneBox(visibleOnly = true) {
  const b = new THREE.Box3(); C.root.updateMatrixWorld(true);
  C.items.forEach(it => { if (!visibleOnly || !it.hidden) b.expandByObject(it.g); });
  return b;
}

/* ---------------- undo + draft ---------------- */
function snapshot() { return JSON.stringify(C.items.map(it => [it.uid, it.assetId, it.name, getT(it.g), it.hidden ? 1 : 0, it.locked ? 1 : 0])); }
async function restore(json) {
  let list = []; try { list = JSON.parse(json || '[]') || []; } catch {}
  const keep = new Set(list.map(r => r[0]));
  C.items.slice().forEach(it => { if (!keep.has(it.uid)) remove(it); });
  const order = [], missing = [];
  for (const [uid, assetId, name, t, hidden, locked] of list) {
    let it = C.items.find(x => x.uid === uid);
    if (!it) { try { it = await add(assetId, { uid, name, t }); } catch (e) { missing.push(name); continue; } }
    it.name = name; it.g.name = name; setT(it.g, t); it.hidden = !!hidden; it.g.visible = !hidden; it.locked = !!locked; order.push(it);
  }
  C.items.length = 0; C.items.push(...order);
  if (C.sel && !C.items.includes(C.sel)) select(null); else attach();
  changed(false);
  if (missing.length) X.toast(`Left out ${missing.length === 1 ? '“' + missing[0] + '”' : missing.length + ' models'}: no longer in the Library.`, 'info', 5000);
}
let commitT = 0;
function commit(label) {
  C.lastLabel = label || C.lastLabel; X.history.commit('comp');
  clearTimeout(commitT); commitT = setTimeout(() => { try { localStorage.setItem(DRAFT, snapshot()); } catch {} }, 200);   /* the draft survives a reload */
}

/* ---------------- selection + gizmo ---------------- */
function attach() {
  const it = C.sel;
  if (!C.tc) return;
  if (it && !it.locked && !it.hidden) { C.tc.attach(it.g); C.tc.enabled = true; } else C.tc.detach();
  if (C.box) { C.box.visible = !!(it && !it.hidden); if (it) { C.box.box.setFromObject(it.g); } }
  X.redrawView();
}
function select(it) { C.sel = it || null; attach(); panel(); }
function setMode(m) { C.mode = m; if (C.tc) C.tc.setMode(m); panel(); X.redrawView(); }
function snapSteps() {
  const b = sceneBox(), s = Math.max(0.01, b.isEmpty() ? 1 : b.getSize(new THREE.Vector3()).length());
  const step = Math.pow(10, Math.floor(Math.log10(s / 20)));   /* about 1/20 of the scene, rounded to 1, 0.1, 0.01 … */
  return { t: step, r: THREE.MathUtils.degToRad(15), s: 0.1 };
}
function applySnap() { if (!C.tc) return; const k = snapSteps(); C.tc.setTranslationSnap(C.snap ? k.t : null); C.tc.setRotationSnap(C.snap ? k.r : null); C.tc.setScaleSnap(C.snap ? k.s : null); }
function makeGizmo() {
  const tc = new TransformControls(X.camera, X.renderer.domElement); tc.setSize(X.comp.isPhone() ? 1.15 : 0.9); tc.setMode(C.mode);
  tc.addEventListener('dragging-changed', e => {
    X.controls.enabled = !e.value; C.dragging = e.value;
    if (!e.value) { if (C.sel) { C.sel.g.updateMatrixWorld(true); if (C.box) C.box.box.setFromObject(C.sel.g); } changed(true); commit({ translate: 'Move', rotate: 'Rotate', scale: 'Scale' }[C.mode] + ' “' + (C.sel ? C.sel.name : '') + '”'); }
  });
  tc.addEventListener('objectChange', () => { if (C.box && C.sel) C.box.box.setFromObject(C.sel.g); fields(); X.redrawView(); });
  tc.addEventListener('change', () => X.redrawView());
  const helper = tc.getHelper(); helper.userData.ov = 1; X.scene.add(helper); C.helper = helper;
  C.tc = tc; applySnap();
  C.box = new THREE.Box3Helper(new THREE.Box3(), 0x66c0f4); C.box.userData.ov = 1; C.box.visible = false; C.box.raycast = () => {}; C.box.material.depthTest = false; C.box.material.transparent = true; C.box.material.opacity = 0.55; C.box.renderOrder = 998; X.scene.add(C.box);
}
/* click a model to select it (a click, not a drag that orbits) */
let down = null;
function onDown(e) { if (!C.inside || e.button > 0) { down = null; return; } down = { x: e.clientX, y: e.clientY, t: performance.now(), onGizmo: !!(C.tc && C.tc.axis) }; }
function onUp(e) {
  if (!C.inside || !down || down.onGizmo || C.dragging) { down = null; return; }
  const d = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
  if (d > 6 || dt > 600) return;
  if (document.querySelector('.vtools .vt.on#measBtn')) return;   /* Measure is picking points */
  const r = X.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), X.camera);
  const hit = ray.intersectObject(C.root, true).find(h => h.object.isMesh && vis(h.object));
  let it = null; if (hit) { let o = hit.object; while (o && o.userData.compUid === undefined) o = o.parent; it = o && C.items.find(x => x.uid === o.userData.compUid); }
  select(it);
}
const vis = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
/* scroll while holding the gizmo's middle: push the model away or bring it closer */
function onWheel(e) {
  if (!C.inside || !C.dragging || !C.sel || C.mode !== 'translate' || !C.tc || C.tc.axis !== 'XYZ') return;
  e.preventDefault(); e.stopPropagation();
  const dir = new THREE.Vector3(); X.camera.getWorldDirection(dir);
  const k = (X.comp.home ? X.comp.home.size : 1) * 0.0015 * Math.sign(e.deltaY) * Math.min(60, Math.abs(e.deltaY));
  C.sel.g.position.addScaledVector(dir, -k); C.sel.g.updateMatrixWorld(true); if (C.box) C.box.box.setFromObject(C.sel.g); fields(); X.redrawView();
}
function onKey(e) {
  if (!C.inside || e.ctrlKey && !/^[dD]$/.test(e.key) || e.metaKey || e.altKey) return;
  const t = e.target; if (t && (t.closest('input, textarea, select, [contenteditable]') || t.closest('.modal-ov'))) return;
  const k = e.key.toLowerCase(), it = C.sel;
  if (k === 'w' || k === 'e' || k === 'r') { setMode({ w: 'translate', e: 'rotate', r: 'scale' }[k]); e.preventDefault(); e.stopPropagation(); return; }
  if (!it) return;
  if (k === 'delete' || k === 'backspace') { act('delete'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'd' && e.ctrlKey) { act('duplicate'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'f') { act('focus'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'escape') { select(null); e.stopPropagation(); }
}

/* ---------------- actions ---------------- */
async function act(what, it = C.sel) {
  if (!it) return;
  if (what === 'delete') { const n = it.name; remove(it); changed(true); commit(`Remove “${n}”`); }
  else if (what === 'duplicate') {
    const t = getT(it.g), b = new THREE.Box3().setFromObject(it.g), w = b.max.x - b.min.x; t[0] = r3(t[0] + w * 1.1);
    const c = await add(it.assetId, { name: it.name, t }); select(c); changed(true); commit(`Duplicate “${it.name}”`);
  }
  else if (what === 'floor') { const b = new THREE.Box3().setFromObject(it.g); it.g.position.y -= b.min.y; it.g.updateMatrixWorld(true); attach(); fields(); changed(true); commit(`Drop “${it.name}” to the floor`); }
  else if (what === 'reset') { it.g.quaternion.identity(); it.g.scale.set(1, 1, 1); it.g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(it.g); it.g.position.y -= b.min.y; attach(); fields(); changed(true); commit(`Reset “${it.name}”`); }
  else if (what === 'focus') { const b = new THREE.Box3().setFromObject(it.g), c = b.getCenter(new THREE.Vector3()), r = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 0.01), dir = X.camera.position.clone().sub(X.controls.target).normalize(); X.flyTo(c.clone().addScaledVector(dir, r * 2.6), c); }
  else if (what === 'hide') { it.hidden = !it.hidden; it.g.visible = !it.hidden; attach(); changed(true); commit(`${it.hidden ? 'Hide' : 'Show'} “${it.name}”`); }
  else if (what === 'lock') { it.locked = !it.locked; attach(); panel(); commit(`${it.locked ? 'Lock' : 'Unlock'} “${it.name}”`); }
  else if (what === 'rename') { const n = await X.libx.askText('Rename in this scene', it.name, 'Name', 'Rename'); if (n && n !== it.name) { it.name = n; it.g.name = n; panel(); commit('Rename to “' + n + '”'); } }
  else if (what === 'viewer') { V.openAsset(it.assetId); }
}
async function pickModel() {
  const S = X.libx, list = S.lib.assets.slice().sort((a, b) => (b.lastOpenedAt || b.importedAt || 0) - (a.lastOpenedAt || a.importedAt || 0));
  if (!list.length) { X.toast('Your Library is empty. Import a model first.', 'info'); return; }
  const q = X.h('input', { type: 'search', placeholder: 'Search your Library', 'aria-label': 'Search your Library', class: 'cmpq' }), grid = X.h('div', { class: 'cmpgrid', role: 'list' });
  let chosen = null;
  const draw = () => { grid.textContent = ''; const t = q.value.trim().toLowerCase();
    list.filter(a => !t || a.name.toLowerCase().includes(t)).slice(0, 120).forEach(a => {
      const th = S.thumbURLs.get(a.id), u = th && (th.hero || Object.values(th)[0]);
      grid.append(X.h('button', { class: 'cmpcard', role: 'listitem', title: 'Add ' + a.name, 'data-id': a.id, onclick: () => { chosen = a.id; ov && ov.querySelector('.macts .btn.primary') && ov.querySelector('.macts .btn.primary').click(); } },
        u ? X.h('img', { src: u, alt: '' }) : X.h('i'), X.h('span', { text: a.name })));
    }); };
  q.oninput = draw; draw();
  let ov = null; const p = S.modal({ title: 'Add a model to the scene', body: X.h('div', { class: 'cmpadd' }, q, grid), buttons: [{ label: 'Cancel', value: null }, { label: 'Add', kind: 'primary hidden-act', value: () => chosen }] });
  ov = document.querySelector('.modal-ov:last-of-type');
  const id = await p; if (!id) return;
  try { const it = await add(id); select(it); changed(true); commit(`Add “${it.name}”`); if (C.items.length === 1) frameAll(); sizeHint(it); }
  catch (e) { X.toast('Could not add it: ' + (e.message || e), 'err'); }
}
function sizeHint(it) {   /* models from different sources often use different units (cm vs m): say so when one is far bigger or smaller */
  const others = C.items.filter(x => x !== it && x.size); if (!others.length || !it.size) return;
  const L = v => Math.max(v.x, v.y, v.z) || 1e-9, mine = L(it.size), typ = others.map(x => L(x.size)).sort((a, b) => a - b)[others.length >> 1], k = mine / typ;
  if (k > 20 || k < 1 / 20) X.toast(`“${it.name}” is about ${k > 1 ? Math.round(k) + '× bigger' : Math.round(1 / k) + '× smaller'} than the rest (it may use other units). Type a scale such as ${k > 1 ? (Math.pow(10, -Math.round(Math.log10(k)))) : Math.pow(10, Math.round(Math.log10(1 / k)))} under Scale.`, 'info', 9000);
}
function frameAll() { const b = sceneBox(); if (b.isEmpty()) return; const c = b.getCenter(new THREE.Vector3()); V.frameBox(b, true, new THREE.Vector3(c.x, (b.max.y + b.min.y) / 2, c.z)); X.redraw(); }

/* after a change: totals, lights and shadows fitted to the scene, the panel */
function changed(structural) {
  const b = sceneBox(), size = b.isEmpty() ? new THREE.Vector3(1, 1, 1) : b.getSize(new THREE.Vector3());
  const tris = C.items.reduce((n, it) => n + (it.hidden ? 0 : it.tris || 0), 0);
  C.stats = { name: 'Composition', bytes: 0, st: { tris, verts: 0, meshes: 0, mats: 0, hasPoints: false }, size };
  if (C.inside) {
    V.curStats = C.stats; V.COMPX.count = C.items.length;
    if (structural) { if (!b.isEmpty()) { const c = b.getCenter(new THREE.Vector3()); V.frameBox(b, false, new THREE.Vector3(c.x, (b.max.y + b.min.y) / 2, c.z)); } V.applyRig(); applySnap(); }
    title(); V.vEmptySync();
    const lim = V.perfParams().label === 'light' || V.isPhone() ? 1.5e6 : 6e6;
    if (tris > lim && !C.warned) { C.warned = true; X.toast(`This scene has ${fmt(tris)} triangles: heavy for phones. Hide models you don't need, or use optimized copies.`, 'info', 7000); }
  }
  panel(); X.redraw();
}
function title() {
  const n = C.items.length, tris = C.stats ? C.stats.st.tris : 0;
  const st = document.getElementById('subtitle'); if (st) st.textContent = 'Composition';
  const chip = document.getElementById('triChip'), tn = document.getElementById('triN');
  if (chip && tn) { chip.hidden = !n; tn.textContent = fmt(tris); chip.title = `${n} model${n === 1 ? '' : 's'} · ${tris.toLocaleString('en-US')} triangles`; }
}

/* ---------------- the panel ---------------- */
function fields() {
  const p = C.panel, it = C.sel; if (!p || !it) return;
  const e = new THREE.Euler().setFromQuaternion(it.g.quaternion, 'XYZ'), v = { px: it.g.position.x, py: it.g.position.y, pz: it.g.position.z, rx: THREE.MathUtils.radToDeg(e.x), ry: THREE.MathUtils.radToDeg(e.y), rz: THREE.MathUtils.radToDeg(e.z), sx: it.g.scale.x, sy: it.g.scale.y, sz: it.g.scale.z };
  p.querySelectorAll('[data-f]').forEach(inp => { if (document.activeElement !== inp) inp.value = String(Math.round(v[inp.dataset.f] * (inp.dataset.f[0] === 'r' ? 10 : 1000)) / (inp.dataset.f[0] === 'r' ? 10 : 1000)); });
}
function fromFields() {
  const p = C.panel, it = C.sel; if (!p || !it) return;
  const g = k => { const x = parseFloat(p.querySelector(`[data-f="${k}"]`).value); return isFinite(x) ? x : 0; };
  it.g.position.set(g('px'), g('py'), g('pz'));
  it.g.quaternion.setFromEuler(new THREE.Euler(...['rx', 'ry', 'rz'].map(k => THREE.MathUtils.degToRad(g(k))), 'XYZ'));
  it.g.scale.set(...['sx', 'sy', 'sz'].map(k => Math.max(1e-4, g(k)) * (g(k) < 0 ? -1 : 1)));
  it.g.updateMatrixWorld(true); attach(); changed(true); commit(`Edit “${it.name}”`);
}
const ICON = {
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.4-1"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
};
function panel() {
  let p = C.panel; if (!p) return;
  const n = C.items.length, it = C.sel, phone = V.isPhone();
  const tool = (m, label, key) => `<button data-m="${m}" class="${C.mode === m ? 'on' : ''}" aria-pressed="${C.mode === m}" title="${label} (${key})">${label}</button>`;
  const row = x => `<div class="crow${x === it ? ' on' : ''}${x.hidden ? ' off' : ''}" data-uid="${x.uid}" role="option" aria-selected="${x === it}" tabindex="0"><span class="cnm" title="${esc(x.name)}">${esc(x.name)}</span><em>${fmt(x.tris || 0)}</em>
    <button class="cic" data-a="hide" aria-label="${x.hidden ? 'Show' : 'Hide'} ${esc(x.name)}" title="${x.hidden ? 'Show' : 'Hide'}">${x.hidden ? ICON.eyeOff : ICON.eye}</button>
    <button class="cic${x.locked ? ' lk' : ''}" data-a="lock" aria-label="${x.locked ? 'Unlock' : 'Lock'} ${esc(x.name)}" title="${x.locked ? 'Unlock (it can move again)' : 'Lock (so it can’t be moved by accident)'}">${x.locked ? ICON.lock : ICON.unlock}</button></div>`;
  const num = (f, lab, unit, step) => `<label class="cnum"><span>${lab}</span><input type="number" step="${step}" data-f="${f}" aria-label="${unit} ${lab}"></label>`;
  p.innerHTML = `<div class="cph"><b>Scene</b><span class="hint">${n ? `${n} model${n === 1 ? '' : 's'}` : ''}</span>${phone ? `<button class="cic cexp" data-a="expand" aria-label="${p.classList.contains('open') ? 'Show less' : 'Show the scene list'}" aria-expanded="${p.classList.contains('open')}">${p.classList.contains('open') ? '▾' : '▴'}</button>` : ''}</div>
    <div class="cpacts"><button class="btn primary" data-a="add">+ Add model</button><button class="btn" data-a="frame" ${n ? '' : 'disabled'} title="Fit the whole scene in view">Frame all</button></div>
    ${it ? `<div class="ctools"><div class="scnseg ctool" role="radiogroup" aria-label="Tool">${tool('translate', 'Move', 'W')}${tool('rotate', 'Rotate', 'E')}${tool('scale', 'Scale', 'R')}</div>
      <label class="csnap" title="Snap to steps: ${snapSteps().t} m, 15°, ×0.1"><span class="sw2"><input type="checkbox" data-a="snap" ${C.snap ? 'checked' : ''}><i></i></span>Snap</label></div>` : ''}
    <div class="clist" role="listbox" aria-label="Models in the scene">${n ? C.items.map(row).join('') : '<p class="hint">Add models from your Library to build a scene. Each one is placed next to the last, on the floor.</p>'}</div>
    ${it ? `<div class="csel"><div class="csh"><b title="${esc(it.name)}">${esc(it.name)}</b>${it.locked ? '<span class="hint">locked</span>' : ''}</div>
      <div class="cgrid"><span>Position</span>${num('px', 'X', 'Position', 0.01)}${num('py', 'Y', 'Position', 0.01)}${num('pz', 'Z', 'Position', 0.01)}
        <span>Rotation°</span>${num('rx', 'X', 'Rotation', 1)}${num('ry', 'Y', 'Rotation', 1)}${num('rz', 'Z', 'Rotation', 1)}
        <span>Scale</span>${num('sx', 'X', 'Scale', 0.01)}${num('sy', 'Y', 'Scale', 0.01)}${num('sz', 'Z', 'Scale', 0.01)}</div>
      <div class="cacts"><button class="btn" data-a="floor" title="Put it on the floor">Drop to floor</button><button class="btn" data-a="duplicate" title="Duplicate (Ctrl+D)">Duplicate</button><button class="btn" data-a="focus" title="Look at it (F)">Focus</button>
        <button class="btn" data-a="reset" title="Undo its rotation and scale">Reset</button><button class="btn" data-a="rename">Rename</button><button class="btn" data-a="viewer" title="Open this model in Viewer">Open in Viewer</button><button class="btn danger" data-a="delete" title="Remove from the scene (Delete)">Remove</button></div></div>` : ''}
    <p class="hint ctip">${phone ? 'Tap a model to select it. Drag an arrow to move along it, or hold the middle and drag to move freely.' : 'Click a model to select it. Drag the gizmo’s middle to move freely; scroll while dragging to push it away or closer. W / E / R switch tools.'}</p>`;
  p.querySelectorAll('[data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
  p.querySelectorAll('[data-a]').forEach(b => {
    const a = b.dataset.a;
    if (a === 'snap') { b.onchange = () => { C.snap = b.checked; applySnap(); }; return; }
    b.onclick = e => {
      e.stopPropagation();
      if (a === 'add') return pickModel(); if (a === 'frame') return frameAll();
      if (a === 'expand') { p.classList.toggle('open'); panel(); return; }
      const r = b.closest('.crow'), x = r ? C.items.find(y => y.uid === +r.dataset.uid) : C.sel; act(a, x);
    };
  });
  p.querySelectorAll('.crow').forEach(r => { r.onclick = () => select(C.items.find(y => y.uid === +r.dataset.uid)); r.ondblclick = () => act('rename', C.items.find(y => y.uid === +r.dataset.uid)); r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.click(); } }; });
  p.querySelectorAll('[data-f]').forEach(inp => { inp.onchange = fromFields; });
  fields();
}

/* ---------------- entering and leaving ---------------- */
async function enter() {
  if (C.inside) return; C.inside = true;
  const holder = V.holder, m = V.currentModel;
  C.saved = { pos: holder.position.clone(), rot: holder.rotation.y, stats: V.curStats, home: V.home, cam: X.camera.position.clone(), tgt: X.controls.target.clone(), near: X.camera.near, far: X.camera.far, minD: X.controls.minDistance, maxD: X.controls.maxDistance, model: m, modelVis: m ? m.visible : true };
  if (m) m.visible = false;
  holder.position.set(0, 0, 0); holder.rotation.y = 0; holder.updateMatrixWorld(true);
  if (!C.root) { C.root = new THREE.Group(); C.root.name = 'Composition'; V.COMPX.root = C.root; makeGizmo(); }
  holder.add(C.root); C.root.visible = true;
  if (!C.panel) { C.panel = X.h('aside', { class: 'cpanel', id: 'compPanel', 'aria-label': 'Scene' }); document.body.append(C.panel); }
  C.panel.hidden = false; if (C.helper) C.helper.visible = true;
  if (!C.restored) { C.restored = true; let d = null; try { d = localStorage.getItem(DRAFT); } catch {} if (d && d !== '[]') { await X.libx.histQuietRun(() => restore(d)); X.history.commit('comp'); } }
  V.COMPX.count = C.items.length; changed(false);
  if (C.mine) { X.camera.position.copy(C.mine.cam); X.controls.target.copy(C.mine.tgt); V.home = C.mine.home; X.camera.near = C.mine.near; X.camera.far = C.mine.far; X.camera.updateProjectionMatrix(); X.controls.minDistance = C.mine.minD; X.controls.maxDistance = C.mine.maxD; X.controls.update(); V.rebuildHelpers(C.mine.home ? C.mine.home.size : 2); V.applyRig(); }
  else if (C.items.length) { frameAll(); V.applyRig(); }
  else { V.frameBox(new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1.2, 1)), true, new THREE.Vector3(0, 0.6, 0)); V.applyRig(); }
  attach(); panel(); title(); V.vEmptySync(); X.redraw();
}
function leave() {
  if (!C.inside) return; C.inside = false;
  C.mine = { cam: X.camera.position.clone(), tgt: X.controls.target.clone(), home: V.home, near: X.camera.near, far: X.camera.far, minD: X.controls.minDistance, maxD: X.controls.maxDistance };
  if (C.tc) C.tc.detach(); if (C.helper) C.helper.visible = false; if (C.box) C.box.visible = false;
  C.root.removeFromParent(); if (C.panel) C.panel.hidden = true;
  const s = C.saved, holder = V.holder; C.saved = null;
  if (s) {
    holder.position.copy(s.pos); holder.rotation.y = s.rot; holder.updateMatrixWorld(true);
    const m = V.currentModel; if (m) m.visible = m === s.model ? s.modelVis : true;
    V.curStats = m === s.model ? s.stats : V.curStats; V.home = m === s.model ? s.home : V.home;
    if (m === s.model) { X.camera.position.copy(s.cam); X.controls.target.copy(s.tgt); X.camera.near = s.near; X.camera.far = s.far; X.camera.updateProjectionMatrix(); X.controls.minDistance = s.minD; X.controls.maxDistance = s.maxD; X.controls.update(); }
    V.rebuildHelpers(V.home ? V.home.size : 2);
  }
  X.controls.enabled = true; V.applyRig(); V.renderStats();
  const st = document.getElementById('subtitle'); if (st) st.textContent = V.currentModel && V.curStats ? V.curStats.name : 'No model loaded';
  X.redraw();
}

export function mount(ctx) {
  X = ctx; V = ctx.comp;
  X.history.area('comp', { scope: 'comp', get: snapshot, set: async v => { await restore(v); try { localStorage.setItem(DRAFT, snapshot()); } catch {} }, label: () => C.lastLabel || 'Composition change' });
  const el = X.renderer.domElement;
  el.addEventListener('pointerdown', onDown, true); el.addEventListener('pointerup', onUp, true);
  el.parentElement.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('keydown', onKey, true);
  X.on('model', () => { if (!C.inside) return; const m = V.currentModel; if (m) m.visible = false; if (C.saved) { C.saved.model = m; C.saved.modelVis = true; C.saved.stats = V.curStats; C.saved.home = V.home; C.saved.pos = V.holder.position.clone(); C.saved.cam = X.camera.position.clone(); C.saved.tgt = X.controls.target.clone(); } V.holder.position.set(0, 0, 0); });
  return {
    enter, leave, add: async (id, o) => { const it = await add(id, o); changed(true); commit(`Add “${it.name}”`); if (C.items.length === 1) frameAll(); return it.uid; },
    select: uid => select(C.items.find(x => x.uid === uid)), act: (a, uid) => act(a, uid ? C.items.find(x => x.uid === uid) : C.sel), mode: setMode, snap: v => { C.snap = !!v; applySnap(); panel(); },
    move: (uid, t) => { const it = C.items.find(x => x.uid === uid); if (!it) return; setT(it.g, t); attach(); changed(true); commit(`Move “${it.name}”`); },
    frameAll, clear: async () => { C.items.slice().forEach(remove); changed(true); commit('Clear the scene'); },
    state: () => ({ inside: C.inside, items: C.items.map(it => ({ uid: it.uid, assetId: it.assetId, name: it.name, t: getT(it.g), hidden: it.hidden, locked: it.locked, tris: it.tris, world: new THREE.Box3().setFromObject(it.g).min.toArray().map(r3) })),
      sel: C.sel ? C.sel.uid : null, mode: C.mode, snap: C.snap, attached: !!(C.tc && C.tc.object), loaded: C.src.size, tris: C.stats ? C.stats.st.tris : 0, shared: (() => { const s = new Set(); C.root && C.root.traverse(o => { if (o.isMesh) s.add(o.geometry.uuid); }); return s.size; })() }),
  };
}
