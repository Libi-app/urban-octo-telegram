/* Libi feature module: Section cut (roadmap Phase 5 · Part 2, v14.27).

   A plane slices through the model to show the inside. Pick X, Y or Z, slide where it cuts, flip which side is removed and tilt it.
   Where it cuts, the inside is filled with a flat colour (the cut face), so walls read as solid instead of hollow.

   How it works
   - WebGPU: the model's holder (and the parts view's stand-ins, when Scene or Exploded view uses them) are moved into a
     three.js ClippingGroup. WebGL: the model's materials get the plane as a clipping plane, and are given their own planes back
     when the cut is turned off.
   - The cut face is the model's back faces drawn in one flat colour: where the plane opens a closed part, you look at its
     inside, which is exactly the cut. One shared material for every mesh; the copies share the model's vertex data.
   - Nothing on the model changes. Off means off: the clipping group, the planes, the caps and the helper are all removed. */
import * as THREE from 'three';
let X = null;
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const CAPS = { red: 0xd9534f, grey: 0x9aa3ad };
const S = { on: false, axis: 'x', flip: false, at: 0.5, ta: 0, tb: 0, cap: 'red', lo: 0, hi: 1, center: new THREE.Vector3(), size: 1,
  plane: new THREE.Plane(), d: new THREE.Vector3(1, 0, 0), cg: null, holder: null, hIdx: 0, root: null, capMat: null, caps: new Map(), mats: new Map(), helper: null, helpT: 0, meshes: [] };
try { const v = JSON.parse(localStorage.getItem('sec.set') || '{}') || {}; if (AX[v.axis]) S.axis = v.axis; if (CAPS[v.cap] || v.cap === 'off') S.cap = v.cap; } catch {}
const save = () => { try { localStorage.setItem('sec.set', JSON.stringify({ axis: S.axis, cap: S.cap })); } catch {} };

/* ---------------- the plane ---------------- */
function dir() {   /* the side that is cut away points along d */
  const d = AX[S.axis].clone(), u = AX[S.axis === 'y' ? 'x' : 'y'], v = AX[S.axis === 'z' ? 'x' : 'z'];
  d.applyAxisAngle(u, THREE.MathUtils.degToRad(S.ta)).applyAxisAngle(v, THREE.MathUtils.degToRad(S.tb));
  if (S.flip) d.negate(); return d.normalize();
}
function drawn() {   /* what is on screen now: the model's meshes, or the stand-ins of Scene / Exploded view */
  const out = [], m = X.model(); if (!m) return out;
  if (S.meshFor !== m) { S.meshFor = m; S.meshes = []; m.traverse(o => { if (o.isMesh && !X.isOv(o)) S.meshes.push(o); }); }   /* the model's meshes, listed once */
  for (const o of S.meshes) if (o.layers.isEnabled(0)) out.push(o);
  const grab = k => { if (k.userData && k.userData.libiStandins) k.traverse(o => { if (o.isMesh) out.push(o); }); };
  X.scene.children.forEach(grab); if (S.cg) S.cg.children.forEach(grab);
  return out;
}
function bounds() {
  const m = X.model(); if (!m) return; m.updateMatrixWorld(true);
  const b = new THREE.Box3(); drawn().forEach(o => { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); });
  if (b.isEmpty()) b.setFromObject(m);
  b.getCenter(S.center); S.size = b.getSize(new THREE.Vector3()).length() || 1; S.box = b;
}
function place() {
  S.d = dir(); const c = S.box, d = S.d; let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 8; i++) { const p = new THREE.Vector3(i & 1 ? c.max.x : c.min.x, i & 2 ? c.max.y : c.min.y, i & 4 ? c.max.z : c.min.z), t = p.dot(d); lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const pad = (hi - lo) * 0.002; S.lo = lo - pad; S.hi = hi + pad;
  const s = S.lo + S.at * (S.hi - S.lo);
  S.plane.normal.copy(d).negate(); S.plane.constant = s;   /* keeps every point with d·p ≤ s */
  if (S.helper) {
    const p = S.center.clone().addScaledVector(d, s - S.center.dot(d)); S.helper.position.copy(p);
    S.helper.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d); S.helper.scale.setScalar(S.size * 0.55); S.helper.updateMatrixWorld(true);
  }
}
function showHelper() {
  if (!S.helper) return; S.helper.visible = true; clearTimeout(S.helpT);
  S.helpT = setTimeout(() => { if (S.helper) { S.helper.visible = false; X.redraw(); } }, 1500);   /* shown while you move the cut, then out of the way */
}
function makeHelper() {
  const g = new THREE.BufferGeometry(), v = [-1, -1, 0, 1, -1, 0, 1, -1, 0, 1, 1, 0, 1, 1, 0, -1, 1, 0, -1, 1, 0, -1, -1, 0, 0, 0, 0, 0, 0, 0.35];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc9d3e3, transparent: true, opacity: 0.7, depthTest: false }));
  l.renderOrder = 999; l.visible = false; l.raycast = () => {}; l.name = 'Section plane'; X.markOv(l, true); return l;
}

/* ---------------- turning it on and off ---------------- */
function on() {
  const m = X.model(); if (!m || S.on) return; S.on = true;
  const W = X.webgpu && X.webgpu();
  bounds();
  S.root = new THREE.Group(); S.root.name = 'Section caps'; S.root.userData.ov = 1;
  S.root.updateMatrixWorld = function () { tick(); };   /* runs once per drawn frame, after the model (it is kept last): caps follow their meshes */
  S.capMat = new THREE.MeshBasicMaterial({ color: CAPS[S.cap] || CAPS.red, side: THREE.BackSide });   /* no depth nudge (it leaked red along outer edges): caps use the mesh's own vertices, so they land on exactly the same depth and win by drawing after it */
  if (W && W.ClippingGroup) {
    S.holder = m.parent; const sc = X.scene; S.hIdx = sc.children.indexOf(S.holder);
    S.cg = new W.ClippingGroup(); S.cg.name = 'Section cut'; S.cg.clippingPlanes = [S.plane]; S.cg.clipShadows = true;   /* v14.48 (owner request): the cut-away part casts no shadow, so light reaches inside */
    sc.remove(S.holder); S.cg.add(S.holder); sc.add(S.cg); sc.children.splice(sc.children.indexOf(S.cg), 1); sc.children.splice(Math.max(0, S.hIdx), 0, S.cg);
    S.cg.add(S.root);
  } else {
    X.renderer.localClippingEnabled = true; S.capMat.clippingPlanes = [S.plane]; X.scene.add(S.root);
  }
  S.helper = makeHelper(); X.scene.add(S.helper);
  place(); showHelper(); X.redraw(); X.emit('section');
}
function off() {
  if (!S.on) return; S.on = false; clearTimeout(S.helpT);
  S.caps.forEach(c => c.removeFromParent()); S.caps.clear();
  if (S.root) S.root.removeFromParent(); S.root = null;
  if (S.cg) {   /* put everything back where it was */
    const sc = X.scene, kids = [...S.cg.children];
    kids.forEach(k => { if (k === S.holder) return; S.cg.remove(k); if (k.userData && k.userData.libiStandins) sc.add(k); });
    S.cg.remove(S.holder); const i = sc.children.indexOf(S.cg); sc.remove(S.cg); sc.add(S.holder);
    if (i >= 0) { sc.children.splice(sc.children.indexOf(S.holder), 1); sc.children.splice(i, 0, S.holder); }
    S.cg = null; S.holder = null;
  }
  S.mats.forEach((planes, mat) => { mat.clippingPlanes = planes; mat.clipShadows = !!mat.userData.secClipShadows0; delete mat.userData.secClipShadows0; mat.needsUpdate = true; }); S.mats.clear();
  if (X.renderer && 'localClippingEnabled' in X.renderer && !X.webgpu()) X.renderer.localClippingEnabled = false;
  if (S.capMat) { try { S.capMat.dispose(); } catch (e) { X.logErr('section caps', e); } S.capMat = null; }
  if (S.helper) { S.helper.removeFromParent(); try { S.helper.geometry.dispose(); S.helper.material.dispose(); } catch (e) { X.logErr('section helper', e); } S.helper = null; }
  X.redraw(); X.emit('section');
}
const solid = mat => { const a = Array.isArray(mat) ? mat : [mat]; return a.some(x => x && !(x.transparent && x.opacity < 0.99) && !(x.transmission > 0) && x.visible !== false); };
function tick() {   /* each drawn frame while the cut is on */
  if (!S.on) return;
  const par = S.root.parent, late = par && par.children[par.children.length - 1] !== S.root, loose = S.cg && X.scene.children.some(k => k.userData && k.userData.libiStandins);
  if ((late || loose) && !S.fixing) { S.fixing = true; queueMicrotask(() => {   /* never re-parent while three.js is walking the scene */
    S.fixing = false; if (!S.on) return; const p = S.root.parent; if (p) { p.remove(S.root); p.add(S.root); }   /* caps last, so they read this frame's positions */
    if (S.cg) X.scene.children.filter(k => k.userData && k.userData.libiStandins).forEach(k => S.cg.add(k));   /* the parts view's stand-ins are cut too */
    X.redraw(); }); }
  const list = drawn(), seen = new Set();
  if (!S.cg) { const m = X.model(), h = m && m.parent; if (h) h.children.forEach(k => { if (k !== m) k.traverse(o => { if (o.isMesh && o.userData.artCopy) (Array.isArray(o.material) ? o.material : [o.material]).forEach(mt => { if (mt && !S.mats.has(mt)) { S.mats.set(mt, mt.clippingPlanes); mt.userData.secClipShadows0 = mt.clipShadows; mt.clipShadows = true; mt.clippingPlanes = [S.plane]; mt.needsUpdate = true; } }); }); }); }   /* Game-artist check copies are cut too (WebGL) */
  for (const o of list) {
    if (!S.cg) (Array.isArray(o.material) ? o.material : [o.material]).forEach(mt => { if (mt && !S.mats.has(mt) && mt !== S.capMat) { S.mats.set(mt, mt.clippingPlanes); mt.userData.secClipShadows0 = mt.clipShadows; mt.clipShadows = true; mt.clippingPlanes = [S.plane]; mt.needsUpdate = true; } });
    if (S.cap === 'off' || o.isSkinnedMesh || o.isInstancedMesh || o.morphTargetInfluences || !solid(o.material)) continue;
    let c = S.caps.get(o);
    if (!c) { c = new THREE.Mesh(o.geometry, S.capMat); c.matrixAutoUpdate = false; c.raycast = () => {}; c.castShadow = c.receiveShadow = false; c.frustumCulled = o.frustumCulled; c.userData.secCap = true; c.name = 'Section cap'; c.renderOrder = (o.renderOrder || 0) + 1; S.caps.set(o, c); S.root.add(c); }   /* drawn with the model (layer 0), not as an overlay */
    c.geometry = o.geometry; c.matrixWorld.copy(o.matrixWorld); c.visible = vis(o); seen.add(o);
  }
  S.caps.forEach((c, o) => { if (!seen.has(o)) { c.removeFromParent(); S.caps.delete(o); } });
}
const vis = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

/* ---------------- the panel (View → Section cut) ---------------- */
function panel() {
  const h = X.$('secBox'); if (!h) return;
  if (!X.model()) { h.innerHTML = '<p class="hint">Open a model to cut through it.</p>'; return; }
  if (!h.querySelector('#secOn')) {
    h.innerHTML = `<p class="hint">Slices through the model so you can see inside. The cut face is filled so walls look solid. Nothing on the model changes.</p>
      <div class="row mck-onoff"><label for="secOn">Cut through the model</label><span class="sw2"><input type="checkbox" role="switch" id="secOn"><i></i></span></div>
      <div id="secCtl">
      <div class="row xp-row"><span>Direction</span><div class="scnseg" id="secAxis" role="radiogroup" aria-label="Cut direction"><button data-v="x" role="radio" title="Cut across X (left / right)">X</button><button data-v="y" role="radio" title="Cut across Y (top / bottom)">Y</button><button data-v="z" role="radio" title="Cut across Z (front / back)">Z</button></div>
        <button class="tbtn" id="secFlip" title="Remove the other side" aria-label="Flip which side is removed"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg></button></div>
      <label class="row xp-row"><span>Cut at</span><input type="range" id="secAt" min="0" max="1000" step="1" aria-label="Where the cut is"><em id="secAtV" class="xp-v"></em></label>
      <label class="row xp-row"><span>Tilt</span><input type="range" id="secTa" min="-60" max="60" step="1" aria-label="Tilt the cut one way"><em id="secTaV" class="xp-v"></em></label>
      <label class="row xp-row"><span>Turn</span><input type="range" id="secTb" min="-60" max="60" step="1" aria-label="Tilt the cut the other way"><em id="secTbV" class="xp-v"></em></label>
      <div class="row xp-row"><span>Cut face</span><div class="scnseg" id="secCap" role="radiogroup" aria-label="Cut face colour"><button data-v="red" role="radio" title="Fill the cut in red, like a CAD section">Red</button><button data-v="grey" role="radio" title="Fill the cut in grey">Grey</button><button data-v="off" role="radio" title="Leave the cut open (see the inside of walls)">Open</button></div></div>
      <div class="aic-btns"><button class="btn" id="secReset">Reset</button></div></div>`;
    const g = id => h.querySelector('#' + id);
    g('secOn').onchange = e => { e.target.checked ? on() : off(); panel(); };
    h.querySelectorAll('#secAxis button').forEach(b => b.onclick = () => set({ axis: b.dataset.v }));
    g('secFlip').onclick = () => set({ flip: !S.flip });
    let raf = 0; const live = (k, f) => e => { const v = f(+e.target.value); if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = 0; set({ [k]: v }, true); }); };
    g('secAt').oninput = live('at', v => v / 1000); g('secTa').oninput = live('ta', v => v); g('secTb').oninput = live('tb', v => v);
    ['secAt', 'secTa', 'secTb'].forEach(id => g(id).onchange = () => X.redraw());
    h.querySelectorAll('#secCap button').forEach(b => b.onclick = () => set({ cap: b.dataset.v }));
    g('secReset').onclick = () => set({ axis: 'x', flip: false, at: 0.5, ta: 0, tb: 0 });
  }
  const g = id => h.querySelector('#' + id);
  g('secOn').checked = S.on; g('secCtl').hidden = !S.on;
  h.querySelectorAll('#secAxis button').forEach(b => { const o = b.dataset.v === S.axis; b.classList.toggle('on', o); b.setAttribute('aria-checked', o); });
  h.querySelectorAll('#secCap button').forEach(b => { const o = b.dataset.v === S.cap; b.classList.toggle('on', o); b.setAttribute('aria-checked', o); });
  g('secFlip').classList.toggle('on', S.flip); g('secFlip').setAttribute('aria-pressed', S.flip);
  g('secAt').value = String(Math.round(S.at * 1000)); g('secTa').value = String(S.ta); g('secTb').value = String(S.tb);
  g('secAtV').textContent = Math.round(S.at * 100) + '%'; g('secTaV').textContent = S.ta + '°'; g('secTbV').textContent = S.tb + '°';
}
function set(p, live) {
  if ('axis' in p && AX[p.axis]) S.axis = p.axis; if ('flip' in p) S.flip = !!p.flip;
  if ('at' in p) S.at = Math.max(0, Math.min(1, +p.at || 0)); if ('ta' in p) S.ta = Math.max(-60, Math.min(60, Math.round(+p.ta || 0))); if ('tb' in p) S.tb = Math.max(-60, Math.min(60, Math.round(+p.tb || 0)));
  if ('cap' in p && (CAPS[p.cap] || p.cap === 'off')) { S.cap = p.cap; if (S.capMat && CAPS[S.cap]) S.capMat.color.setHex(CAPS[S.cap]); if (S.cap === 'off') { S.caps.forEach(c => c.removeFromParent()); S.caps.clear(); } }
  save();
  if (S.on) { place(); showHelper(); live ? X.redraw() : X.redraw(); }
  panel(); return state();
}
function state() {
  return { on: S.on, axis: S.axis, flip: S.flip, at: S.at, tilt: [S.ta, S.tb], cap: S.cap, normal: S.plane.normal.toArray().map(v => +v.toFixed(4)), constant: +S.plane.constant.toFixed(5),
    range: [S.lo, S.hi], engine: S.cg ? 'webgpu' : 'webgl', caps: [...S.caps.values()].filter(c => c.visible).length, clipped: S.mats.size,
    helper: !!(S.helper && S.helper.visible), wrapped: !!S.cg };
}

export function mount(ctx) {
  X = ctx;
  X.on('model', () => { off(); S.meshFor = null; panel(); });
  panel();
  return {
    on: v => { (v === false ? off : on)(); panel(); return state(); },
    off: () => { off(); panel(); return state(); },
    set, state, toggle: () => { S.on ? off() : on(); panel(); return state(); },
    libiRun: async () => { const d = document.querySelector('details.grp[data-g="section"]'); if (d) d.open = true; on(); panel(); return { ok: true, text: 'Section cut is on. Move “Cut at” to slide it through the model.' }; },
  };
}
