/* Libi feature module: Composition (roadmap Phase 6 · Part 1, v14.32–v14.33): arrange several Library models into a scene.

   - Shares the viewer's canvas, lighting, backdrop and left toolbar. Entering hides the Viewer's model and shows the scene
     (it hangs off the same holder, so the turntable, screenshots and Measure work on it); leaving puts the Viewer back.
   - Each placed model is a copy that shares the loaded model's data: placing the same model 20 times costs about one model.
   - Move / rotate / scale with a gizmo (three.js TransformControls, own copy): W / E / R, snapping, drop to floor, exact numbers.
     Drag the gizmo's middle to move freely; scroll while dragging it to push the model away or closer.
   - Select by clicking; Shift or Ctrl adds to the selection (Ctrl+A: everything). The gizmo then moves, turns and scales the
     whole selection around the model you picked last.
   - Phones: drag a selected model with one finger to slide it on the floor; pinch on it to scale it. Elsewhere, fingers move
     the camera as usual.
   - Scenes: Save (Ctrl+S) / Save as / open / rename / delete, kept on this device and in backups. Export a scene as one GLB.
   - Every change is one step for Libi's undo (Ctrl+Z). The open scene is also kept as a draft, so a reload brings it back.
   - No physics, scripting or terrain: a layout-and-present tool. Inspection tools stay in Viewer. */
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

let X = null, V = null;
const DRAFT = 'comp.draft';
const C = { fsel: new Set(), lockScale: (() => { try { return localStorage.getItem('comp.lockScale') === '1'; } catch { return false; } })(), items: [], sel: null, multi: new Set(), src: new Map(), ready: new Map(), root: null, tc: null, mode: 'translate', snap: false, inside: false, saved: null, mine: null, uid: 1, panel: null, boxes: [], warned: false, restored: false, scene: null, savedJson: '[]' };
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r3 = v => Math.round(v * 1000) / 1000;
const sid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/* ---------------- models ---------------- */
function srcFor(assetId) {   /* each Library model is loaded once; placed copies share its data */
  if (C.src.has(assetId)) return C.src.get(assetId);
  const p = V.loadAsset(assetId).then(({ obj, asset }) => {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj); if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    let tris = 0, skinned = false;
    obj.traverse(o => { if (o.isMesh) { const g = o.geometry; tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0); o.castShadow = o.receiveShadow = true; } if (o.isSkinnedMesh) skinned = true; });
    const c = box.getCenter(new THREE.Vector3());
    const s = { obj, box, off: new THREE.Vector3(-c.x, -box.min.y, -c.z), size: box.getSize(new THREE.Vector3()), tris: Math.round(tris), skinned, name: asset.name };
    C.ready.set(assetId, s); return s;
  });
  p.catch(() => { C.src.delete(assetId); C.ready.delete(assetId); });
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
  X.libx.loading(true, 'Adding to the scene');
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
  } finally { X.libx.loading(false); }
}
function remove(it) {
  C.multi.delete(it); if (C.sel === it) C.sel = [...C.multi].pop() || null;
  it.g.removeFromParent(); C.items.splice(C.items.indexOf(it), 1);
  if (!C.items.some(x => x.assetId === it.assetId)) { const p = C.src.get(it.assetId); C.src.delete(it.assetId); C.ready.delete(it.assetId); if (p) p.then(s => s.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); })).catch(() => {}); }
}
const getT = g => [...g.position.toArray().map(r3), ...g.quaternion.toArray().map(v => Math.round(v * 1e6) / 1e6), ...g.scale.toArray().map(r3)];
function setT(g, t) { g.position.fromArray(t, 0); g.quaternion.fromArray(t, 3).normalize(); g.scale.fromArray(t, 7); g.updateMatrixWorld(true); }
function sceneBox(visibleOnly = true) {
  const b = new THREE.Box3(); C.root.updateMatrixWorld(true);
  C.items.forEach(it => { if (!visibleOnly || !it.hidden) b.expandByObject(it.g); });
  return b;
}
const selList = () => C.items.filter(x => C.multi.has(x));

/* ---------------- undo, draft, saved scenes ---------------- */
function snapshot() { return JSON.stringify(C.items.map(it => [it.uid, it.assetId, it.name, getT(it.g), it.hidden ? 1 : 0, it.locked ? 1 : 0])); }
async function restore(json) {
  let list = []; try { list = JSON.parse(json || '[]') || []; } catch {}
  if (!Array.isArray(list)) list = [];
  const keep = new Set(list.map(r => r[0]));
  C.items.slice().forEach(it => { if (!keep.has(it.uid)) remove(it); });
  const order = [], missing = [];
  for (const r of list) {
    if (!Array.isArray(r) || r.length < 4) continue;
    const [uid, assetId, name, t, hidden, locked] = r;
    let it = C.items.find(x => x.uid === uid);
    if (!it) { try { it = await add(assetId, { uid, name, t }); } catch (e) { missing.push(name); continue; } }
    it.name = String(name).slice(0, 120); it.g.name = it.name; setT(it.g, t); it.hidden = !!hidden; it.g.visible = !hidden; it.locked = !!locked; order.push(it);
  }
  C.items.length = 0; C.items.push(...order);
  [...C.multi].forEach(x => { if (!C.items.includes(x)) C.multi.delete(x); }); if (C.sel && !C.items.includes(C.sel)) C.sel = [...C.multi].pop() || null;
  attach(); changed(false);
  if (missing.length) X.toast(`Left out ${missing.length === 1 ? '“' + missing[0] + '”' : missing.length + ' models'}: no longer in the Library.`, 'info', 5000);
}
const draftSave = () => { try { localStorage.setItem(DRAFT, JSON.stringify({ v: 2, scene: C.scene, saved: C.savedJson, items: JSON.parse(snapshot()) })); } catch {} };
let commitT = 0;
function commit(label) {
  C.lastLabel = label || C.lastLabel; X.history.commit('comp');
  clearTimeout(commitT); commitT = setTimeout(draftSave, 200);   /* the draft survives a reload */
  title();
}
const dirty = () => snapshot() !== C.savedJson;
const db = () => X.libx.db;
async function scenesList() { const all = await db().all('extras'); return all.filter(x => x && typeof x.id === 'string' && x.id.startsWith('scene:') && x.kind === 'scene').sort((a, b) => (b.at || 0) - (a.at || 0)); }
async function saveScene(asNew) {
  if (!C.items.length) { X.toast('Add a model first.', 'info'); return false; }
  let sc = C.scene;
  if (!sc || asNew) {
    const n = await X.libx.askText(asNew ? 'Save as a new scene' : 'Save scene', sc ? sc.name + ' copy' : 'Scene ' + ((await scenesList()).length + 1), 'Scene name', 'Save'); if (!n) return false;
    sc = { id: 'scene:' + sid(), name: n.slice(0, 120) };
  }
  const json = snapshot(), rec = { id: sc.id, kind: 'scene', name: sc.name, items: json, n: C.items.length, at: Date.now(), assets: [...new Set(C.items.map(i => i.assetId))], look: V.look ? V.look() : undefined, lighting: V.rigGet ? V.rigGet() : undefined, thumb: V.sceneThumb ? await V.sceneThumb() : '', variants: await variantsShown() };   /* v14.34: and its backdrop or picture scene; v14.36: and each model's colourway */
  if ((await db().put('extras', rec)) === false) { X.toast('The browser refused to save the scene.', 'err'); return false; }
  C.scene = sc; C.savedJson = json; draftSave(); panel(); title();
  X.toast(`Saved “${sc.name}”. It’s in the Library under Compositions.`, 'ok', 3000); X.emit('scenesaved', { id: sc.id }); return true;
}
async function openScene(id) {
  const rec = await db().get('extras', id); if (!rec || rec.kind !== 'scene') { X.toast('That scene is gone.', 'err'); return; }
  if (C.items.length && dirty() && !(await X.libx.confirmBox('Open another scene?', 'This scene has changes that aren’t saved. They’ll be lost.', 'Open anyway'))) return;
  C.items.slice().forEach(remove); C.multi.clear(); C.sel = null;
  await X.libx.histQuietRun(() => restore(rec.items));
  C.scene = { id: rec.id, name: rec.name }; C.savedJson = snapshot(); draftSave(); frameAll(); panel(); title();
  if (rec.look && V.setLook) { try { await V.setLook(rec.look); } catch (e) { X.logErr('scene look', e); } }
  if (typeof rec.lighting === 'string' && V.rigSet) V.rigSet(rec.lighting);   /* v14.39: and its lighting */
  if (rec.variants && typeof rec.variants === 'object' && Object.keys(rec.variants).length) { try { const VA = await X.load('variants'); for (const [aid, vid] of Object.entries(rec.variants)) { const s = C.ready.get(aid); if (s) await VA.applyTo(aid, s.obj, vid); } } catch (e) { X.logErr('scene variants', e); } }
}
async function variantsShown() {   /* which colourway each model shows (only those not Original; only if the variants module was used) */
  const VA = X.feature('variants'); if (!VA) return undefined; const out = {};
  for (const [aid, s] of C.ready) { const v = VA.activeOf(s.obj); if (v && v !== 'orig') out[aid] = v; }
  return Object.keys(out).length ? out : undefined;
}
async function newScene() {
  if (C.items.length && dirty() && !(await X.libx.confirmBox('Start a new scene?', 'This scene has changes that aren’t saved. They’ll be lost.', 'Start new'))) return;
  await X.libx.histQuietRun(async () => { C.items.slice().forEach(remove); C.multi.clear(); C.sel = null; });
  C.scene = null; C.savedJson = '[]'; draftSave(); changed(true); attach(); panel(); title();
}
async function scenesDialog() {
  const h = X.h, body = h('div', { class: 'cscenes' });
  let done = () => {};
  const draw = async () => {
    const L = await scenesList(); body.textContent = '';
    if (!L.length) body.append(h('p', { class: 'hint', text: 'No saved scenes yet. Use Save to keep this one.' }));
    L.forEach(r => body.append(h('div', { class: 'cscn' + (C.scene && C.scene.id === r.id ? ' on' : ''), 'data-id': r.id },
      h('div', { class: 'cscm' }, h('b', { text: r.name }), h('span', { class: 'hint', text: `${r.n} model${r.n === 1 ? '' : 's'} · ${X.libx.fmtDateTime ? X.libx.fmtDateTime(r.at) : new Date(r.at).toLocaleString()}` })),
      h('button', { class: 'btn primary', 'data-act': 'open', onclick: async () => { done(); await openScene(r.id); } }, 'Open'),
      h('button', { class: 'btn', 'data-act': 'rename', onclick: async () => { const n = await X.libx.askText('Rename scene', r.name, 'Scene name', 'Rename'); if (n) { r.name = n.slice(0, 120); await db().put('extras', r); if (C.scene && C.scene.id === r.id) { C.scene.name = r.name; draftSave(); panel(); title(); } draw(); } } }, 'Rename'),
      h('button', { class: 'btn danger', 'data-act': 'delete', onclick: async () => { if (!(await X.libx.confirmBox('Delete this scene?', `“${r.name}” will be deleted. The models stay in your Library.`, 'Delete'))) return; await db().delMany([['extras', r.id]]); if (C.scene && C.scene.id === r.id) { C.scene = null; C.savedJson = '[]'; draftSave(); panel(); title(); } draw(); } }, 'Delete'))));
  };
  await draw();
  const p = X.libx.modal({ title: 'Scenes', body, buttons: [{ label: 'New empty scene', value: 'new' }, { label: 'Close', kind: 'primary', value: null }] });
  const ov = [...document.querySelectorAll('.modal-ov')].pop();
  done = () => { const b = ov && [...ov.querySelectorAll('.macts .btn')].find(x => x.textContent === 'Close'); if (b) b.click(); };
  if ((await p) === 'new') newScene();
}
async function exportGLB() { return exportScene('glb'); }
/* v14.44 (owner request): Export… in any of Libi's formats (GLB, glTF, FBX, OBJ, STL, 3MF, STEP) */
async function exportScene(fmt) {
  const vis = C.items.filter(i => !i.hidden); if (!vis.length) { X.toast('Nothing to export: the scene is empty or everything is hidden.', 'info'); return null; }
  const assets = [...new Set(vis.map(i => i.assetId))].map(id => V.asset(id)).filter(Boolean);
  if (!(await V.licenceGate(assets, 'file'))) return null;
  const E = await X.load('export'), title = (C.scene && C.scene.name) || 'Scene';
  if (!fmt) { fmt = await E.pick(`Export “${title}”`, 'The shown models, as placed, in one file (in metres where the format has units).'); if (!fmt) return null; }
  X.libx.loading(true, 'Exporting the scene');
  const out = new THREE.Group(); out.name = title;
  try {
    if (C.tc) C.tc.detach();
    vis.forEach(i => out.add(i.g));   /* borrowed for the export, then put back */
    let r; try { r = await E.exportAs(fmt, out, title, 'm'); }
    finally { C.items.forEach(i => C.root.add(i.g)); attach(); }
    await V.downloadBlob(r.filename, r.blob);
    const buf = fmt === 'glb' ? await r.blob.arrayBuffer() : null;
    C.lastExport = { name: r.filename, bytes: r.blob.size, buf, fmt };
    return { name: r.filename, bytes: r.blob.size };
  } catch (e) { X.logErr('scene export', e); X.toast('Could not export: ' + (e.message || e), 'err'); return null; }
  finally { X.libx.loading(false); X.redraw(); }
}

/* ---------------- selection + gizmo ---------------- */
function boxes() {
  const want = C.inside ? selList().filter(it => !it.hidden) : [];
  while (C.boxes.length < want.length) { const b = new THREE.Box3Helper(new THREE.Box3(), 0x66c0f4); b.userData.ov = 1; b.raycast = () => {}; b.material.depthTest = false; b.material.transparent = true; b.material.opacity = 0.55; b.renderOrder = 998; X.scene.add(b); C.boxes.push(b); }
  C.boxes.forEach((b, i) => { const it = want[i]; b.visible = !!it; if (it) { b.box.setFromObject(it.g); b.material.color.setHex(it === C.sel ? 0x66c0f4 : 0x9fb7cc); } });
}
function attach() {
  const it = C.sel;
  if (C.tc) { if (C.inside && it && !it.locked && !it.hidden && selList().every(x => !x.locked)) { C.tc.attach(it.g); C.tc.enabled = true; } else C.tc.detach(); }
  boxes(); X.redrawView();
}
function select(it, addTo) {
  if (!it) { C.multi.clear(); C.sel = null; }
  else if (addTo) { if (C.multi.has(it) && C.multi.size > 1) { C.multi.delete(it); if (C.sel === it) C.sel = [...C.multi].pop(); } else { C.multi.add(it); C.sel = it; } }
  else { C.multi.clear(); C.multi.add(it); C.sel = it; }
  attach(); panel(); X.emit('compsel');
}
function setMode(m) { C.mode = m; if (C.tc) C.tc.setMode(m); panel(); X.redrawView(); }
function snapSteps() {
  const b = sceneBox(), s = Math.max(0.01, b.isEmpty() ? 1 : b.getSize(new THREE.Vector3()).length());
  return { t: Math.pow(10, Math.floor(Math.log10(s / 20))), r: THREE.MathUtils.degToRad(15), s: 0.1 };
}
function applySnap() { if (!C.tc) return; const k = snapSteps(); C.tc.setTranslationSnap(C.snap ? k.t : null); C.tc.setRotationSnap(C.snap ? k.r : null); C.tc.setScaleSnap(C.snap ? k.s : null); }
let group0 = null;   /* the selection's transforms when a gizmo drag starts */
function makeGizmo() {
  const tc = new TransformControls(X.camera, X.renderer.domElement); tc.setSize(V.isPhone() ? 1.15 : 0.9); tc.setMode(C.mode);
  tc.addEventListener('dragging-changed', e => {
    X.controls.enabled = !e.value; C.dragging = e.value;
    if (e.value) { group0 = C.sel ? { lead: (C.sel.g.updateMatrix(), C.sel.g.matrix.clone()), others: selList().filter(x => x !== C.sel).map(x => [x, (x.g.updateMatrix(), x.g.matrix.clone())]) } : null; }
    else { group0 = null; boxes(); changed(true); const n = C.multi.size; commit({ translate: 'Move', rotate: 'Rotate', scale: 'Scale' }[C.mode] + (n > 1 ? ` ${n} models` : ' “' + (C.sel ? C.sel.name : '') + '”')); }
  });
  tc.addEventListener('objectChange', () => {
    if (group0 && group0.others.length) {   /* the rest of the selection follows the model being dragged */
      C.sel.g.updateMatrix(); const D = C.sel.g.matrix.clone().multiply(group0.lead.clone().invert());
      group0.others.forEach(([x, m0]) => { const m = D.clone().multiply(m0); m.decompose(x.g.position, x.g.quaternion, x.g.scale); x.g.updateMatrixWorld(true); });
    }
    boxes(); fields(); X.redrawView();
  });
  tc.addEventListener('change', () => X.redrawView());
  const helper = tc.getHelper(); helper.userData.ov = 1; X.scene.add(helper); C.helper = helper;
  C.tc = tc; applySnap();
}
const vis = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
function rayAt(e) { const r = X.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), X.camera); return ray; }
function itemAt(e) {
  const ray = rayAt(e), hit = ray.intersectObject(C.root, true).find(h => h.object.isMesh && vis(h.object));
  let it = null; if (hit) { let o = hit.object; while (o && o.userData.compUid === undefined) o = o.parent; it = o && C.items.find(x => x.uid === o.userData.compUid); }
  return { it, ray, hit };
}
function onGizmo(e) {   /* which gizmo handle is under the pointer ('' for none)? */
  if (!C.tc || !C.tc.object || !C.tc._gizmo) return '';
  C.tc.getHelper().updateMatrixWorld(true);
  const h = rayAt(e).intersectObject(C.tc._gizmo.picker[C.mode], true)[0]; return h ? h.object.name || '?' : '';
}
/* click a model to select it (a click, not a drag that orbits) */
let down = null;
function onDown(e) { if (!C.inside || e.button > 0) { down = null; return; } down = { x: e.clientX, y: e.clientY, t: performance.now(), onGizmo: !!(C.tc && C.tc.axis) }; }
function onUp(e) {
  if (!C.inside || !down || down.onGizmo || C.dragging || C.touchUsed) { down = null; C.touchUsed = false; return; }
  const d = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
  if (d > 6 || dt > 600) return;
  if (document.querySelector('#measBtn.on')) return;   /* Measure is picking points */
  select(itemAt(e).it, e.shiftKey || e.ctrlKey || e.metaKey);
}
/* phones: one finger on a selected model slides it on the floor; two fingers on it pinch-scale it */
const T = { pts: new Map(), mode: null };
function onScreenRect(pt) {   /* is a screen point over the selection (its on-screen box, a little generous)? */
  const r = X.renderer.domElement.getBoundingClientRect(), b = new THREE.Box3(); selList().forEach(x => b.expandByObject(x.g)); if (b.isEmpty()) return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) { const p = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(X.camera); const sx = r.left + (p.x + 1) / 2 * r.width, sy = r.top + (1 - p.y) / 2 * r.height; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
  const pad = 24; return pt.x >= x0 - pad && pt.x <= x1 + pad && pt.y >= y0 - pad && pt.y <= y1 + pad;
}
/* v14.41 (owner report: on a phone the camera stopped moving after scaling or rotating a model). Two causes, both fixed:
   1. onTouchUp stops the lift of a finger used for a slide or pinch, and the camera controls listen for lifts on the
      document, so a finger they had already taken (the first finger of a pinch) stayed "down" for them forever: every
      later drag was read as a two-finger gesture around that ghost point. Now they're told about the lift directly.
   2. The gizmo has no pointercancel: a touch the phone cancels mid-drag (system gesture, notification, palm) left it
      dragging, and dragging keeps the camera switched off. A cancel now ends its drag.
   And a safety net: when the first finger of a new touch lands, no gesture can still be going on, so anything left over is cleared. */
function freeCamera() {
  const oc = X.controls; if (!oc) return;
  if (C.tc && C.tc.dragging) { try { C.tc.pointerUp({ button: 0 }); } catch {} }
  if (oc._pointers && oc._pointers.length) { oc._pointers.length = 0; try { oc.domElement.ownerDocument.removeEventListener('pointermove', oc._onPointerMove); oc.domElement.ownerDocument.removeEventListener('pointerup', oc._onPointerUp); } catch {} oc.state = -1; }
  C.dragging = false; T.mode = null; oc.enabled = true;
}
function onTouchDown(e) {
  if (!C.inside || e.pointerType !== 'touch') return;
  if (!T.pts.size && !C.dragging) { const oc = X.controls; if (!oc.enabled || (oc._pointers && oc._pointers.length) || T.mode) { C.freed = (C.freed || 0) + 1; freeCamera(); } }   /* first finger: nothing can be mid-gesture */
  T.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (T.mode) { if (T.mode === 'slide' && T.pts.size === 2) startPinch(); e.stopPropagation(); e.preventDefault(); return; }
  if (!C.sel || selList().some(x => x.locked)) return;
  if (T.pts.size === 2 && [...T.pts.values()].some(onScreenRect)) {   /* a second finger with either one on the selection: pinch-scale it, whoever had the first finger */
    if (C.tc && C.tc.dragging) { try { C.tc.pointerUp({ button: 0 }); } catch {} }
    X.controls.enabled = false; C.touchUsed = true; startPinch(); e.stopPropagation(); e.preventDefault(); return;
  }
  const gh = T.pts.size === 1 ? onGizmo(e) : '';
  if (T.pts.size !== 1 || (gh && !(C.mode === 'translate' && /^(XY|YZ|XZ)$/.test(gh)))) return;   /* arrows, the middle, rotate and scale handles: the gizmo. Its floor/wall squares cover small models on a phone, and do what the slide does anyway */
  const { it, ray } = itemAt(e); if (!it || !C.multi.has(it)) return;
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -C.sel.g.position.y), p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, p)) return;
  T.mode = 'slide'; T.plane = plane; T.start = p.clone(); T.pos0 = selList().map(x => [x, x.g.position.clone(), x.g.scale.clone()]); C.touchUsed = true;
  X.controls.enabled = false; e.stopPropagation(); e.preventDefault();
}
function startPinch() { const [a, b] = [...T.pts.values()]; T.mode = 'pinch'; T.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1; T.pos0 = selList().map(x => [x, x.g.position.clone(), x.g.scale.clone()]); }
function onTouchMove(e) {
  if (!T.mode || e.pointerType !== 'touch' || !T.pts.has(e.pointerId)) return;
  T.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.stopPropagation(); e.preventDefault();
  if (T.mode === 'slide' && T.pts.size === 1) {
    const p = new THREE.Vector3(); if (!rayAt(e).ray.intersectPlane(T.plane, p)) return;
    const d = p.sub(T.start); if (C.snap) { const k = snapSteps().t; d.x = Math.round(d.x / k) * k; d.z = Math.round(d.z / k) * k; }
    T.pos0.forEach(([x, p0]) => { x.g.position.set(p0.x + d.x, p0.y, p0.z + d.z); x.g.updateMatrixWorld(true); });
  } else if (T.mode === 'pinch' && T.pts.size >= 2) {
    const [a, b] = [...T.pts.values()]; let k = Math.hypot(a.x - b.x, a.y - b.y) / T.d0; k = Math.max(0.05, Math.min(20, k)); if (C.snap) k = Math.max(0.1, Math.round(k * 10) / 10);
    T.pos0.forEach(([x, , s0]) => { x.g.scale.copy(s0).multiplyScalar(k); x.g.updateMatrixWorld(true); });
  }
  boxes(); fields(); X.redrawView();
}
function onTouchUp(e) {
  if (e.pointerType !== 'touch') return;
  T.pts.delete(e.pointerId);
  if (e.type === 'pointercancel' && !T.pts.size && C.tc && C.tc.dragging) { try { C.tc.pointerUp({ button: 0 }); } catch {} }   /* the gizmo ignores cancels */
  if (!T.mode) return; e.stopPropagation();
  const oc = X.controls; if (oc._pointers && oc._pointers.includes(e.pointerId)) { try { oc._onPointerUp(e); } catch { freeCamera(); } }   /* the lift we just stopped: the camera controls had this finger */
  if (T.pts.size === 0) { const m = T.mode; T.mode = null; X.controls.enabled = true; changed(true); const n = C.multi.size; commit((m === 'pinch' ? 'Scale' : 'Move') + (n > 1 ? ` ${n} models` : ` “${C.sel ? C.sel.name : ''}”`)); }
}
/* scroll while holding the gizmo's middle: push the model away or bring it closer */
function onWheel(e) {
  if (!C.inside || !C.dragging || !C.sel || C.mode !== 'translate' || !C.tc || C.tc.axis !== 'XYZ') return;
  e.preventDefault(); e.stopPropagation();
  const dir = new THREE.Vector3(); X.camera.getWorldDirection(dir);
  const k = (V.home ? V.home.size : 1) * 0.0015 * Math.sign(e.deltaY) * Math.min(60, Math.abs(e.deltaY));
  selList().forEach(x => { x.g.position.addScaledVector(dir, -k); x.g.updateMatrixWorld(true); });
  if (group0) { group0.lead = (C.sel.g.updateMatrix(), C.sel.g.matrix.clone()); group0.others = group0.others.map(([x]) => [x, (x.g.updateMatrix(), x.g.matrix.clone())]); }
  boxes(); fields(); X.redrawView();
}
function onKey(e) {
  if (!C.inside || e.altKey) return;
  const t = e.target; if (t && (t.closest('input, textarea, select, [contenteditable]') || t.closest('.modal-ov'))) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 's') { e.preventDefault(); e.stopPropagation(); saveScene(e.shiftKey); return; }
  if (mod && k === 'a') { e.preventDefault(); e.stopPropagation(); C.multi = new Set(C.items.filter(x => !x.hidden)); C.sel = [...C.multi].pop() || null; attach(); panel(); return; }
  if (mod && k !== 'd') return;
  if (!mod && (k === 'w' || k === 'e' || k === 'r')) { setMode({ w: 'translate', e: 'rotate', r: 'scale' }[k]); e.preventDefault(); e.stopPropagation(); return; }
  if (!C.sel) return;
  if (k === 'delete' || k === 'backspace') { act('delete'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'd' && mod) { act('duplicate'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'f' && !mod) { act('focus'); e.preventDefault(); e.stopPropagation(); }
  else if (k === 'escape') { select(null); e.stopPropagation(); }
}

/* ---------------- actions (on the whole selection where it makes sense) ---------------- */
async function act(what, it) {
  const many = it ? (C.multi.has(it) ? selList() : [it]) : selList(); if (!many.length) return;
  const one = many.length === 1 ? many[0] : null, label = one ? `“${one.name}”` : `${many.length} models`;
  if (what === 'delete') { many.forEach(remove); attach(); changed(true); commit(`Remove ${label}`); }
  else if (what === 'duplicate') {
    const b = new THREE.Box3(); many.forEach(x => b.expandByObject(x.g)); const w = b.max.x - b.min.x, made = [];
    for (const x of many) { const t = getT(x.g); t[0] = r3(t[0] + w * 1.1); made.push(await add(x.assetId, { name: x.name, t })); }
    C.multi = new Set(made); C.sel = made[made.length - 1]; attach(); changed(true); commit(`Duplicate ${label}`);
  }
  else if (what === 'floor') { many.forEach(x => { const b = new THREE.Box3().setFromObject(x.g); x.g.position.y -= b.min.y; x.g.updateMatrixWorld(true); }); attach(); fields(); changed(true); commit(`Drop ${label} to the floor`); }
  else if (what === 'reset') { many.forEach(x => { x.g.quaternion.identity(); x.g.scale.set(1, 1, 1); x.g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(x.g); x.g.position.y -= b.min.y; x.g.updateMatrixWorld(true); }); attach(); fields(); changed(true); commit(`Reset ${label}`); }
  else if (what === 'focus') { const b = new THREE.Box3(); many.forEach(x => b.expandByObject(x.g)); const c = b.getCenter(new THREE.Vector3()), r = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 0.01), dir = X.camera.position.clone().sub(X.controls.target).normalize(); X.flyTo(c.clone().addScaledVector(dir, r * 2.6), c); }
  else if (what === 'hide') { const to = !many[0].hidden; many.forEach(x => { x.hidden = to; x.g.visible = !to; }); attach(); changed(true); commit(`${to ? 'Hide' : 'Show'} ${label}`); }
  else if (what === 'lock') { const to = !many[0].locked; many.forEach(x => { x.locked = to; }); attach(); panel(); commit(`${to ? 'Lock' : 'Unlock'} ${label}`); }
  else if (what === 'rename' && one) { const n = await X.libx.askText('Rename in this scene', one.name, 'Name', 'Rename'); if (n && n !== one.name) { one.name = n.slice(0, 120); one.g.name = one.name; panel(); commit('Rename to “' + one.name + '”'); } }
  else if (what === 'viewer' && one) { V.openAsset(one.assetId); }
}
const RM_ICON = {   /* v14.42: ready-made items, drawn as simple outlines */
  sedan: '<path d="M2 15h20v-3l-3-1-3-4H8L5 11l-3 1z"/><circle cx="7" cy="16" r="2"/><circle cx="17" cy="16" r="2"/>',
  suv: '<path d="M2 16h20v-4l-2-1-2-5H6L4 11l-2 1z"/><circle cx="7" cy="16.5" r="2.2"/><circle cx="17" cy="16.5" r="2.2"/>',
  pickup: '<path d="M2 15h20v-4h-8V7H9L6 11H2z"/><circle cx="6.5" cy="16" r="2"/><circle cx="17.5" cy="16" r="2"/>',
  scooter: '<circle cx="5.5" cy="16" r="2.5"/><circle cx="18.5" cy="16" r="2.5"/><path d="M8 16h7l2-9h2M15 16l-2-5H8"/>',
  bicycle: '<circle cx="5.5" cy="15.5" r="3.5"/><circle cx="18.5" cy="15.5" r="3.5"/><path d="M5.5 15.5L10 8h6l2.5 7.5M10 8l2 7.5h-6.5M9 6h3M16 8l-1-3h2"/>',
  standing: '<circle cx="12" cy="4" r="2"/><path d="M12 7v8M8 10h8M12 15l-3 6M12 15l3 6"/>',
  walking: '<circle cx="12" cy="4" r="2"/><path d="M12 7l-1 8M8 11l3-3 4 3M11 15l-4 5M11 15l4 2 1 4"/>',
  sitting: '<circle cx="10" cy="4" r="2"/><path d="M10 7v7h6v7M10 10l4 2M4 14h12M5 14v7"/>',
  waving: '<circle cx="12" cy="4" r="2"/><path d="M12 7v8M12 9l-4 2M12 9l4-5M12 15l-3 6M12 15l3 6"/>',
  child: '<circle cx="12" cy="8" r="2"/><path d="M12 11v5M9 13h6M12 16l-2 5M12 16l2 5"/>',
};
async function pickModel() {
  const S = X.libx, list = S.lib.assets.slice().sort((a, b) => (b.lastOpenedAt || b.importedAt || 0) - (a.lastOpenedAt || a.importedAt || 0));
  let tab = list.some(a => !a.readyMade) ? 'lib' : 'ready', chosen = null, ov = null;
  const q = X.h('input', { type: 'search', placeholder: 'Search your Library', 'aria-label': 'Search your Library', class: 'cmpq' }), grid = X.h('div', { class: 'cmpgrid', role: 'list' });
  const tabs = X.h('div', { class: 'scnseg cmptabs', role: 'tablist' });
  const pick = id => { chosen = id; const b = ov && ov.querySelector('.macts .btn.primary'); if (b) b.click(); };
  const RM = [   /* the list lives in readymade.js, which loads only when one is picked; names here match it */
    ['Vehicles', [['sedan', 'Sedan'], ['suv', 'SUV'], ['pickup', 'Pickup truck'], ['scooter', 'Scooter'], ['bicycle', 'Bicycle']]],
    ['People', [['standing', 'Person standing'], ['walking', 'Person walking'], ['sitting', 'Person sitting'], ['waving', 'Person waving'], ['child', 'Child']]]];
  const draw = () => {
    grid.textContent = ''; tabs.querySelectorAll('button').forEach(b => { const on = b.dataset.t === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    q.hidden = tab !== 'lib';
    if (tab === 'ready') {
      for (const [grp, items] of RM) {
        grid.append(X.h('div', { class: 'cmpgrp', text: grp }));
        for (const [id, name] of items) {
          const have = list.find(a => a.readyMade === id), th = have && S.thumbURLs.get(have.id), u = th && (th.hero || Object.values(th)[0]);
          const ic = X.h('i', { class: 'cmpic' }); if (!u) ic.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${RM_ICON[id]}</svg>`;
          grid.append(X.h('button', { class: 'cmpcard', role: 'listitem', title: 'Add ' + name, 'data-rm': id, onclick: () => pick('rm:' + id) }, u ? X.h('img', { src: u, alt: '' }) : ic, X.h('span', { text: name })));
        }
      }
      grid.append(X.h('p', { class: 'hint cmpnote', text: 'Made in Libi: stylised, real-world sizes. The first time you add one it’s saved to your Library, tagged Ready-made.' }));
      return;
    }
    const t = q.value.trim().toLowerCase(), shown = list.filter(a => !t || a.name.toLowerCase().includes(t)).slice(0, 120);
    if (!shown.length) grid.append(X.h('p', { class: 'hint cmpnote', text: list.length ? 'Nothing matches.' : 'Your Library is empty. Import a model, or pick one from Ready-made.' }));
    shown.forEach(a => {
      const th = S.thumbURLs.get(a.id), u = th && (th.hero || Object.values(th)[0]);
      grid.append(X.h('button', { class: 'cmpcard', role: 'listitem', title: 'Add ' + a.name, 'data-id': a.id, onclick: () => pick(a.id) },
        u ? X.h('img', { src: u, alt: '' }) : X.h('i'), X.h('span', { text: a.name })));
    }); };
  for (const [t, label] of [['lib', 'Your Library'], ['ready', 'Ready-made']]) tabs.append(X.h('button', { role: 'tab', 'data-t': t, onclick: () => { tab = t; draw(); } }, label));
  q.oninput = draw; draw();
  const p = S.modal({ title: 'Add a model to the scene', body: X.h('div', { class: 'cmpadd' }, tabs, q, grid), buttons: [{ label: 'Cancel', value: null }, { label: 'Add', kind: 'primary hidden-act', value: () => chosen }] });
  ov = [...document.querySelectorAll('.modal-ov')].pop();
  let id = await p; if (!id) return;
  try {
    if (id.startsWith('rm:')) {   /* a ready-made one: made and saved to the Library the first time */
      const R = await X.load('readymade'), rid = id.slice(3), was = S.lib.assets.some(a => a.readyMade === rid);
      if (!was) X.toast('Making it…', 'info', 1500);
      const a = await R.asset(rid); if (!a) throw new Error('it could not be made');
      id = a.id;
    }
    const it = await add(id); select(it); changed(true); commit(`Add “${it.name}”`); if (C.items.length === 1) frameAll(); sizeHint(it);
  }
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
  C.stats = { name: 'Composition', bytes: 0, st: { tris, verts: 0, meshes: 0, mats: 0, hasPoints: false }, size, center: b.isEmpty() ? null : b.getCenter(new THREE.Vector3()) };   /* v14.39: lights centre on the scene */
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
  if (!C.inside) return;
  const n = C.items.length, tris = C.stats ? C.stats.st.tris : 0;
  const st = document.getElementById('subtitle'); if (st) st.textContent = (C.scene ? C.scene.name : 'Composition') + (n && dirty() ? ' •' : '');
  const chip = document.getElementById('triChip'), tn = document.getElementById('triN');
  if (chip && tn) { chip.hidden = !n; tn.textContent = fmt(tris); chip.title = `${n} model${n === 1 ? '' : 's'} · ${tris.toLocaleString('en-US')} triangles`; }
}

/* ---------------- the panel ---------------- */
function fields() {
  const p = C.panel, it = C.sel; if (!p || !it || C.multi.size > 1) return;
  const e = new THREE.Euler().setFromQuaternion(it.g.quaternion, 'XYZ'), v = { px: it.g.position.x, py: it.g.position.y, pz: it.g.position.z, rx: THREE.MathUtils.radToDeg(e.x), ry: THREE.MathUtils.radToDeg(e.y), rz: THREE.MathUtils.radToDeg(e.z), sx: it.g.scale.x, sy: it.g.scale.y, sz: it.g.scale.z };
  p.querySelectorAll('[data-f]').forEach(inp => { if (document.activeElement !== inp) inp.value = String(Math.round(v[inp.dataset.f] * (inp.dataset.f[0] === 'r' ? 10 : 1000)) / (inp.dataset.f[0] === 'r' ? 10 : 1000)); });
}
function fromFields(edited) {
  const p = C.panel, it = C.sel; if (!p || !it) return;
  if (edited) {   /* v14.39: the edited value goes to every selected field; with Scale linked, the other axes keep their proportions */
    const src = p.querySelector(`[data-f="${edited}"]`), val = parseFloat(src && src.value);
    if (isFinite(val)) {
      if (C.fsel.size > 1 && C.fsel.has(edited)) p.querySelectorAll('[data-f]').forEach(o => { if (C.fsel.has(o.dataset.f)) o.value = String(val); });
      else if (C.lockScale && edited[0] === 's') { const old = it.g.scale[edited[1]], k = Math.abs(old) > 1e-9 ? val / old : 1; ['x', 'y', 'z'].forEach(a => { if ('s' + a !== edited) { const o = p.querySelector(`[data-f="s${a}"]`); if (o) o.value = String(Math.round(it.g.scale[a] * k * 1e4) / 1e4); } }); }
    }
  }
  const g = k => { const x = parseFloat(p.querySelector(`[data-f="${k}"]`).value); return isFinite(x) ? x : 0; };
  it.g.position.set(g('px'), g('py'), g('pz'));
  it.g.quaternion.setFromEuler(new THREE.Euler(...['rx', 'ry', 'rz'].map(k => THREE.MathUtils.degToRad(g(k))), 'XYZ'));
  it.g.scale.set(...['sx', 'sy', 'sz'].map(k => { const v = g(k); return Math.abs(v) < 1e-4 ? 1e-4 : v; }));
  it.g.updateMatrixWorld(true); attach(); changed(true); commit(`Edit “${it.name}”`);
}
const ICON = {
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.4-1"/></svg>',
  chain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
};
function panel() {
  const p = C.panel; if (!p) return;
  const ae = document.activeElement, foc = ae && ae.dataset && ae.dataset.f && p.contains(ae) ? ae.dataset.f : null;   /* v14.39: typing goes on in the same field after a redraw */
  const n = C.items.length, it = C.sel, phone = V.isPhone(), many = C.multi.size > 1, open = p.classList.contains('open');
  const tool = (m, label, key) => `<button data-m="${m}" class="${C.mode === m ? 'on' : ''}" aria-pressed="${C.mode === m}" title="${label} (${key})">${label}</button>`;
  const row = x => `<div class="crow${C.multi.has(x) ? ' on' : ''}${x === it ? ' lead' : ''}${x.hidden ? ' off' : ''}" data-uid="${x.uid}" role="option" aria-selected="${C.multi.has(x)}" tabindex="0"><span class="cnm" title="${esc(x.name)}">${esc(x.name)}</span><em>${fmt(x.tris || 0)}</em>
    <button class="cic" data-a="hide" aria-label="${x.hidden ? 'Show' : 'Hide'} ${esc(x.name)}" title="${x.hidden ? 'Show' : 'Hide'}">${x.hidden ? ICON.eyeOff : ICON.eye}</button>
    <button class="cic${x.locked ? ' lk' : ''}" data-a="lock" aria-label="${x.locked ? 'Unlock' : 'Lock'} ${esc(x.name)}" title="${x.locked ? 'Unlock (it can move again)' : 'Lock (so it can’t be moved by accident)'}">${x.locked ? ICON.lock : ICON.unlock}</button></div>`;
  const num = (f, lab, unit, step) => `<label class="cnum${C.fsel.has(f) ? ' fsel' : ''}"><span>${lab}</span><input type="number" step="${step}" data-f="${f}" aria-label="${unit} ${lab}"></label>`;
  const rowb = (r, lab) => `<button class="crowb" data-row="${r}" title="Select X, Y and Z of ${lab.replace('°', '')} to set them together">${lab}</button>`;   /* v14.39 */
  const name = C.scene ? C.scene.name : 'Unsaved scene';
  p.innerHTML = `<div class="cph"><b class="cscname" title="${esc(name)}">${esc(name)}</b>${n && dirty() ? '<span class="cdirty" title="Changes not saved">●</span>' : ''}<span class="hint">${n ? `${n} model${n === 1 ? '' : 's'}` : ''}</span>${phone ? `<button class="cic cexp" data-a="expand" aria-label="${open ? 'Show less' : 'Show the scene list'}" aria-expanded="${open}">${open ? '▾' : '▴'}</button>` : ''}</div>
    <div class="cpacts"><button class="btn primary" data-a="add">+ Add model</button><button class="btn" data-a="frame" ${n ? '' : 'disabled'} title="Fit the whole scene in view">Frame all</button></div>
    <div class="cpacts cfile"><button class="btn" data-a="save" ${n ? '' : 'disabled'} title="Save this scene on this device (Ctrl+S). It shows in the Library under Compositions.">Save scene</button><button class="btn" data-a="scenes" title="Open, rename or delete saved scenes">Scenes…</button><button class="btn" data-a="export" ${n ? '' : 'disabled'} title="Download the scene as GLB, glTF, FBX, OBJ, STL, 3MF or STEP">Export…</button></div>
    ${it ? `<div class="ctools"><div class="scnseg ctool" role="radiogroup" aria-label="Tool">${tool('translate', 'Move', 'W')}${tool('rotate', 'Rotate', 'E')}${tool('scale', 'Scale', 'R')}</div>
      <label class="csnap" title="Snap to steps: ${snapSteps().t} m, 15°, ×0.1"><span class="sw2"><input type="checkbox" data-a="snap" ${C.snap ? 'checked' : ''}><i></i></span>Snap</label></div>` : ''}
    <div class="clist" role="listbox" aria-multiselectable="true" aria-label="Models in the scene">${n ? C.items.map(row).join('') : '<p class="hint">Add models from your Library to build a scene. Each one is placed next to the last, on the floor.</p>'}</div>
    ${it ? `<div class="csel"><div class="csh"><b title="${many ? '' : esc(it.name)}">${many ? C.multi.size + ' models selected' : esc(it.name)}</b>${!many && it.locked ? '<span class="hint">locked</span>' : ''}</div>
      ${many ? '<p class="hint">The gizmo moves, turns and scales them together around the one you picked last.</p>' : `<div class="cgrid">${rowb('p', 'Position')}${num('px', 'X', 'Position', 0.01)}${num('py', 'Y', 'Position', 0.01)}${num('pz', 'Z', 'Position', 0.01)}
        ${rowb('r', 'Rotation°')}${num('rx', 'X', 'Rotation', 1)}${num('ry', 'Y', 'Rotation', 1)}${num('rz', 'Z', 'Rotation', 1)}
        <span class="clab">${rowb('s', 'Scale')}<button class="clink${C.lockScale ? ' on' : ''}" data-a="lockscale" aria-pressed="${C.lockScale}" title="${C.lockScale ? 'Proportions kept: changing one axis scales the others too. Click to unlink.' : 'Link X, Y and Z: changing one axis scales the others by the same amount'}" aria-label="Keep proportions">${ICON.chain}</button></span>${num('sx', 'X', 'Scale', 0.01)}${num('sy', 'Y', 'Scale', 0.01)}${num('sz', 'Z', 'Scale', 0.01)}</div>
        <p class="hint cfhint">${C.fsel.size > 1 ? `${C.fsel.size} fields selected: type once to set them all · Esc clears` : 'Ctrl or Shift + click fields to change several at once; click Position, Rotation or Scale for all three.'}</p>`}
      <div class="cacts"><button class="btn" data-a="floor" title="Put it on the floor">Drop to floor</button><button class="btn" data-a="duplicate" title="Duplicate (Ctrl+D)">Duplicate</button><button class="btn" data-a="focus" title="Look at it (F)">Focus</button>
        <button class="btn" data-a="reset" title="Undo its rotation and scale">Reset</button>${many ? '' : '<button class="btn" data-a="rename">Rename</button><button class="btn" data-a="viewer" title="Open this model in Viewer">Open in Viewer</button>'}<button class="btn danger" data-a="delete" title="Remove from the scene (Delete)">Remove</button></div></div>` : ''}
    <p class="hint ctip">${phone ? 'Tap a model to select it. Drag it with one finger to slide it on the floor, pinch on it to scale it, or use the gizmo’s arrows.' : 'Click a model to select it (Shift or Ctrl adds more). Drag the gizmo’s middle to move freely; scroll while dragging to push it away or closer. W / E / R switch tools.'}</p>`;
  p.querySelectorAll('[data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
  p.querySelectorAll('[data-a]').forEach(b => {
    const a = b.dataset.a;
    if (a === 'snap') { b.onchange = () => { C.snap = b.checked; applySnap(); }; return; }
    b.onclick = e => {
      e.stopPropagation();
      if (a === 'add') return pickModel(); if (a === 'frame') return frameAll();
      if (a === 'save') return saveScene(false); if (a === 'scenes') return scenesDialog(); if (a === 'export') return exportScene();
      if (a === 'expand') { p.classList.toggle('open'); panel(); return; }
      if (a === 'lockscale') { C.lockScale = !C.lockScale; try { localStorage.setItem('comp.lockScale', C.lockScale ? '1' : '0'); } catch {} panel(); return; }
      const r = b.closest('.crow'), x = r ? C.items.find(y => y.uid === +r.dataset.uid) : null; act(a, x);
    };
  });
  p.querySelectorAll('.crow').forEach(r => { const x = () => C.items.find(y => y.uid === +r.dataset.uid);
    r.onclick = e => select(x(), e.shiftKey || e.ctrlKey || e.metaKey); r.ondblclick = () => act('rename', x()); r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(x(), e.shiftKey || e.ctrlKey); } }; });
  /* v14.39: several fields at once. Ctrl/Shift/⌘+click adds or removes a field; a row's name selects its X, Y and Z; typing
     in any selected field shows in the others and sets them all. A plain click on a field outside the selection clears it. */
  const mark = () => { p.querySelectorAll('[data-f]').forEach(i => i.closest('.cnum').classList.toggle('fsel', C.fsel.has(i.dataset.f))); const h = p.querySelector('.cfhint'); if (h) h.textContent = C.fsel.size > 1 ? `${C.fsel.size} fields selected: type once to set them all · Esc clears` : 'Ctrl or Shift + click fields to change several at once; click Position, Rotation or Scale for all three.'; };
  p.querySelectorAll('[data-f]').forEach(inp => {
    inp.onchange = () => fromFields(inp.dataset.f);
    inp.onpointerdown = e => { const f = inp.dataset.f;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); if (!C.fsel.size) { const a = document.activeElement; if (a && a.dataset && a.dataset.f && a !== inp) C.fsel.add(a.dataset.f); }
        C.fsel.has(f) ? C.fsel.delete(f) : C.fsel.add(f); mark(); inp.focus(); inp.select(); }
      else if (!C.fsel.has(f) && C.fsel.size) { C.fsel.clear(); mark(); } };
    inp.oninput = () => { if (C.fsel.size > 1 && C.fsel.has(inp.dataset.f)) p.querySelectorAll('[data-f]').forEach(o => { if (o !== inp && C.fsel.has(o.dataset.f)) o.value = inp.value; }); };
    inp.onkeydown = e => { if (e.key === 'Escape' && C.fsel.size) { e.preventDefault(); e.stopPropagation(); C.fsel.clear(); fields(); mark(); } };
  });
  p.querySelectorAll('.crowb').forEach(b => { b.onclick = e => { const r = b.dataset.row, keys = ['x', 'y', 'z'].map(a => r + a);
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) C.fsel.clear(); keys.forEach(k => C.fsel.add(k)); mark();
      const i = p.querySelector(`[data-f="${keys[0]}"]`); if (i) { i.focus(); i.select(); } }; });
  fields();
  if (foc) { const f = p.querySelector(`[data-f="${foc}"]`); if (f) f.focus(); }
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
  if (!C.restored) {
    C.restored = true; let d = null; try { d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch {}
    if (d) { const items = Array.isArray(d) ? d : d.items; if (!Array.isArray(d)) { C.scene = d.scene && typeof d.scene.id === 'string' && /^scene:\w+$/.test(d.scene.id) ? { id: d.scene.id, name: String(d.scene.name || 'Scene').slice(0, 120) } : null; }
      if (Array.isArray(items) && items.length) { await X.libx.histQuietRun(() => restore(JSON.stringify(items))); X.history.commit('comp'); }
      C.savedJson = !Array.isArray(d) && typeof d.saved === 'string' ? d.saved : '[]'; }
  }
  V.COMPX.count = C.items.length; changed(false);
  if (C.mine) { X.camera.position.copy(C.mine.cam); X.controls.target.copy(C.mine.tgt); V.home = C.mine.home; X.camera.near = C.mine.near; X.camera.far = C.mine.far; X.camera.updateProjectionMatrix(); X.controls.minDistance = C.mine.minD; X.controls.maxDistance = C.mine.maxD; X.controls.update(); V.rebuildHelpers(C.mine.home ? C.mine.home.size : 2); V.applyRig(); }
  else if (C.items.length) { frameAll(); V.applyRig(); }
  else { V.frameBox(new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1.2, 1)), true, new THREE.Vector3(0, 0.6, 0)); V.applyRig(); }
  attach(); panel(); title(); V.vEmptySync(); X.redraw(); X.emit('composition');
}
function leave() {
  if (!C.inside) return; C.inside = false;
  C.mine = { cam: X.camera.position.clone(), tgt: X.controls.target.clone(), home: V.home, near: X.camera.near, far: X.camera.far, minD: X.controls.minDistance, maxD: X.controls.maxDistance };
  if (C.tc) C.tc.detach(); if (C.helper) C.helper.visible = false; boxes();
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
  X.redraw(); X.emit('composition');
}

export function mount(ctx) {
  X = ctx; V = ctx.comp;
  X.history.area('comp', { scope: 'comp', get: snapshot, set: async v => { await restore(v); draftSave(); }, label: () => C.lastLabel || 'Composition change' });
  const el = X.renderer.domElement, host = el.parentElement;
  el.addEventListener('pointerdown', onDown, true); el.addEventListener('pointerup', onUp, true);
  host.addEventListener('pointerdown', onTouchDown, true); host.addEventListener('pointermove', onTouchMove, true); host.addEventListener('pointerup', onTouchUp, true); host.addEventListener('pointercancel', onTouchUp, true);
  host.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('keydown', onKey, true);
  X.on('model', () => { if (!C.inside) return; const m = V.currentModel; if (m) m.visible = false; if (C.saved) { C.saved.model = m; C.saved.modelVis = true; C.saved.stats = V.curStats; C.saved.home = V.home; C.saved.pos = V.holder.position.clone(); C.saved.cam = X.camera.position.clone(); C.saved.tgt = X.controls.target.clone(); } V.holder.position.set(0, 0, 0); });
  const find = uid => C.items.find(x => x.uid === uid);
  return {
    enter, leave, add: async (id, o) => { const it = await add(id, o); changed(true); commit(`Add “${it.name}”`); if (C.items.length === 1) frameAll(); return it.uid; },
    select: (uid, addTo) => select(find(uid), addTo), act: (a, uid) => act(a, uid ? find(uid) : null), mode: setMode, snap: v => { C.snap = !!v; applySnap(); panel(); },
    move: (uid, t) => { const it = find(uid); if (!it) return; setT(it.g, t); attach(); changed(true); commit(`Move “${it.name}”`); },
    frameAll, save: asNew => saveScene(asNew), open: id => openScene(id), newScene, scenes: scenesList, exportGLB, exportAs: fmt => exportScene(fmt), dialog: scenesDialog, lastExport: () => C.lastExport || null,
    clear: async () => { C.items.slice().forEach(remove); changed(true); commit('Clear the scene'); },
    renamed: (id, name) => { if (C.scene && C.scene.id === id) { C.scene.name = name; draftSave(); title(); panel(); } },   /* v14.40: renamed or deleted from the Library */
    deleted: id => { if (C.scene && C.scene.id === id) { C.scene = null; draftSave(); title(); panel(); } },
    root: () => C.root, gizmo: () => C.tc, variantTarget: () => { const it = C.sel, s = it && C.ready.get(it.assetId); return s ? { root: s.obj, assetId: it.assetId, name: it.name } : null; }, sceneName: () => C.scene ? C.scene.name : 'scene', assetsShown: () => [...new Set(C.items.filter(i => !i.hidden).map(i => i.assetId))],
    helpers: on => { if (C.helper) C.helper.visible = !!on && C.inside; if (on) boxes(); else C.boxes.forEach(b => { b.visible = false; }); X.redrawView(); },   /* hidden while a turntable records */ backupText: async () => { const b = X.backupBlob ? await X.backupBlob(false) : null; return b ? b.text() : ''; },   /* tests: are scenes in a backup? */
    state: () => ({ inside: C.inside, items: C.items.map(it => ({ uid: it.uid, assetId: it.assetId, name: it.name, t: getT(it.g), hidden: it.hidden, locked: it.locked, tris: it.tris, world: new THREE.Box3().setFromObject(it.g).min.toArray().map(r3) })),
      sel: C.sel ? C.sel.uid : null, multi: selList().map(x => x.uid), mode: C.mode, snap: C.snap, attached: !!(C.tc && C.tc.object), loaded: C.src.size, tris: C.stats ? C.stats.st.tris : 0,
      scene: C.scene, dirty: dirty(), shared: (() => { const s = new Set(); C.root && C.root.traverse(o => { if (o.isMesh) s.add(o.geometry.uuid); }); return s.size; })() }),
  };
}
