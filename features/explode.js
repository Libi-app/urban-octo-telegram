/* Libi feature module: Exploded view (roadmap Phase 5 · Part 1).
   Parts slide away from the model's centre with a slider, so hidden and inner parts can be seen.
   - Separate meshes move as a whole.
   - Combined meshes are split into their loose pieces (groups of faces that share no vertex, found in workers/pieces.js on welded
     vertices). A wheel, bolt or seat that was merged into one mesh but never welded moves on its own. Welded parts stay one piece.
   - Tiny bits join the nearest bigger part, so the view stays readable (fewer parts on Light quality).
   - Mesh check marks move with their piece, and each part's problems are counted here.
   Nothing on the model changes: separate meshes get their position back, and combined meshes get their own geometry back on
   Collapse, when another model opens, and before anything is exported. While exploded, a combined mesh draws from a temporary
   copy of its positions (normals, UVs and indices are shared, not copied). Loaded the first time View → Exploded view is shown. */
import * as THREE from 'three';
let X = null;
const XP = { worker: null, seq: 0, wait: new Map(), cache: new WeakMap(), parts: [], meshes: new Map(), spread: 0, built: false, busy: false, prog: '', root: null, info: null, raf: 0, mckT: 0,
  split: (() => { try { return localStorage.getItem('xp.split') !== '0'; } catch { return true; } })(), scope: 'all' };
const KM = 1.5;   /* how far parts travel at full spread, in model-centre distances */

/* ---- finding the pieces ---- */
function arr3(a) {   /* positions as a plain Float32Array (copied: the worker takes ownership) */
  if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && a.count * 3 === a.array.length) return a.array.slice();
  const o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } return o;
}
function ask(msg, transfer) {
  if (!XP.worker) { XP.worker = new Worker('workers/pieces.js'); XP.worker.onmessage = e => { const f = XP.wait.get(e.data.id); if (f) { XP.wait.delete(e.data.id); f(e.data); } };
    XP.worker.onerror = e => { X.logErr('pieces worker', e.message || e); XP.wait.forEach(f => f({ error: 'worker failed' })); XP.wait.clear(); }; }
  return new Promise(res => { const id = ++XP.seq; XP.wait.set(id, res); XP.worker.postMessage(Object.assign({ id }, msg), transfer); });
}
async function piecesOf(mesh, g) {
  if (XP.cache.has(g)) return XP.cache.get(g);
  const pos = arr3(g.attributes.position), idx = g.index ? Uint32Array.from(g.index.array.subarray(0, g.index.count)) : null;
  const r = await ask({ pos, idx }, idx ? [pos.buffer, idx.buffer] : [pos.buffer]);
  const out = r.r || null; if (r.error) X.logErr('exploded view pieces', r.error); XP.cache.set(g, out); return out;
}
const splittable = m => !m.isSkinnedMesh && !m.isInstancedMesh && !(m.geometry.morphAttributes && m.geometry.morphAttributes.position && m.geometry.morphAttributes.position.length);
function meshesIn(root) { const L = []; root.traverse(o => { if (o.isMesh && !X.isOv(o) && !(o.userData && o.userData.ov) && o.geometry && o.geometry.attributes.position && o.visible !== false) L.push(o); }); return L; }

/* group a mesh's pieces into parts: the biggest stay on their own, small ones join the nearest big one */
function groupPieces(g, r, cap) {
  const P = g.attributes.position, n = r.n, b = new Float32Array(n * 6).fill(Infinity); for (let p = 0; p < n; p++) { b[p * 6 + 3] = b[p * 6 + 4] = b[p * 6 + 5] = -Infinity; }
  for (let v = 0; v < r.vert.length; v++) { const p = r.vert[v]; if (p < 0) continue; const x = P.getX(v), y = P.getY(v), z = P.getZ(v), o = p * 6;
    if (x < b[o]) b[o] = x; if (y < b[o + 1]) b[o + 1] = y; if (z < b[o + 2]) b[o + 2] = z; if (x > b[o + 3]) b[o + 3] = x; if (y > b[o + 4]) b[o + 4] = y; if (z > b[o + 5]) b[o + 5] = z; }
  const size = p => Math.hypot(b[p * 6 + 3] - b[p * 6], b[p * 6 + 4] - b[p * 6 + 1], b[p * 6 + 5] - b[p * 6 + 2]) || 0;
  const ctr = p => [(b[p * 6] + b[p * 6 + 3]) / 2, (b[p * 6 + 1] + b[p * 6 + 4]) / 2, (b[p * 6 + 2] + b[p * 6 + 5]) / 2];
  let all = 0; for (let p = 0; p < n; p++) all = Math.max(all, size(p));
  const order = [...Array(n).keys()].sort((p, q) => size(q) - size(p));
  const major = order.filter((p, i) => i < cap && size(p) >= all * 0.04); if (!major.length) major.push(order[0]);
  const partOf = new Int32Array(n).fill(-1); major.forEach((p, i) => { partOf[p] = i; });
  const mc = major.map(ctr);
  let tiny = 0; for (let p = 0; p < n; p++) { if (partOf[p] >= 0) continue; tiny++; const c = ctr(p); let best = 0, bd = Infinity;
    mc.forEach((m, i) => { const d = (m[0] - c[0]) ** 2 + (m[1] - c[1]) ** 2 + (m[2] - c[2]) ** 2; if (d < bd) { bd = d; best = i; } }); partOf[p] = best;
    const o = major[best] * 6; for (let k = 0; k < 3; k++) { b[o + k] = Math.min(b[o + k], b[p * 6 + k]); b[o + 3 + k] = Math.max(b[o + 3 + k], b[p * 6 + 3 + k]); } }
  return { parts: major.map(p => ({ c: new THREE.Vector3(...ctr(p)) })), partOf, tiny };
}

async function build() {
  if (XP.busy || !X.model()) return; XP.busy = true; collapse(true); XP.parts = []; XP.meshes.clear(); XP.built = false; render();
  const sel = XP.scope === 'sel' ? X.selected() : null, root = sel || X.model(); XP.root = root;
  const cap = X.quality() === 'light' ? 24 : 64; let found = 0, tiny = 0, combined = 0, skipped = 0;
  try {
    X.model().updateMatrixWorld(true); const list = meshesIn(root);
    for (let i = 0; i < list.length; i++) { const m = list[i], g = m.geometry;
      let r = null;
      if (XP.split && splittable(m)) { XP.prog = `Finding loose pieces ${i + 1} / ${list.length}: ${m.name || 'mesh'}`; render(); r = await piecesOf(m, g); if (!X.model()) return; }
      else if (XP.split && !splittable(m)) skipped++;
      if (r && r.n > 1) { const G = groupPieces(g, r, cap); combined++; found += G.parts.length; tiny += G.tiny;
        const e = { mesh: m, orig: g, r, partOf: G.partOf, parts: [], xgeo: null };
        G.parts.forEach((p, k) => { const part = { mesh: m, kind: 'piece', k, entry: e, local: p.c, world: p.c.clone().applyMatrix4(m.matrixWorld), name: `${m.name || 'mesh'} · piece ${k + 1}` }; e.parts.push(part); XP.parts.push(part); });
        XP.meshes.set(m, e); }
      else { if (!g.boundingBox) g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3());
        XP.parts.push({ mesh: m, kind: 'mesh', world: c.applyMatrix4(m.matrixWorld), name: m.name || 'mesh' }); }
    }
    const box = new THREE.Box3(); XP.parts.forEach(p => box.expandByPoint(p.world)); const rb = new THREE.Box3().setFromObject(root);
    XP.center = (rb.isEmpty() ? box : rb).getCenter(new THREE.Vector3());
    XP.info = { parts: XP.parts.length, meshes: XP.parts.filter(p => p.kind === 'mesh').length, pieces: found, combined, tiny, skipped, sel: sel ? (sel.name || 'selected group') : '' };
    XP.built = true;
  } catch (e) { X.logErr('exploded view', e); X.toast('Exploded view failed: ' + e.message, 'err'); }
  finally { XP.busy = false; XP.prog = ''; }
  apply(); render();
}

/* ---- moving the parts ---- */
const _m3 = new THREE.Matrix3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
function offsetOf(p) { return _v.copy(p.world).sub(XP.center).multiplyScalar(XP.spread * KM); }
function apply() {
  if (!XP.built) return; const s = XP.spread;
  if (s <= 0) { collapse(true); return; }
  X.model().updateMatrixWorld(true);
  for (const p of XP.parts) { if (p.kind !== 'mesh') continue; const m = p.mesh;
    if (!p.orig) { p.orig = m.position.clone(); p.origW = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld); }
    _w.copy(p.origW).add(offsetOf(p)); if (m.parent) { m.parent.updateMatrixWorld(true); m.parent.worldToLocal(_w); } m.position.copy(_w); m.updateMatrixWorld(true); }
  XP.meshes.forEach(e => {
    const m = e.mesh, src = e.orig.attributes.position, V = src.count;
    if (!e.xgeo) { const g = new THREE.BufferGeometry(); for (const k in e.orig.attributes) if (k !== 'position') g.setAttribute(k, e.orig.attributes[k]);
      if (e.orig.index) g.setIndex(e.orig.index); e.orig.groups.forEach(gr => g.addGroup(gr.start, gr.count, gr.materialIndex)); g.drawRange = { ...e.orig.drawRange };
      e.base = arr3(src); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3)); g.name = (e.orig.name || '') + ' (exploded)'; g.userData.libiExplode = true; e.xgeo = g; }
    _m3.setFromMatrix4(m.matrixWorld).invert();
    const off = e.parts.map(p => offsetOf(p).applyMatrix3(_m3).toArray()), a = e.xgeo.attributes.position.array, B = e.base, vp = e.r.vert, po = e.partOf;
    for (let v = 0; v < V; v++) { const pc = vp[v], o = pc < 0 ? null : off[po[pc]];
      a[v * 3] = B[v * 3] + (o ? o[0] : 0); a[v * 3 + 1] = B[v * 3 + 1] + (o ? o[1] : 0); a[v * 3 + 2] = B[v * 3 + 2] + (o ? o[2] : 0); }
    e.xgeo.attributes.position.needsUpdate = true; e.xgeo.computeBoundingBox(); e.xgeo.computeBoundingSphere();
    if (m.geometry !== e.xgeo) m.geometry = e.xgeo;   /* while exploded the level-of-detail copies leave this mesh alone (they only swap the original) */
  });
  X.redraw(); marksSoon();
}
/* everything back where it was; keep = keep the analysis (the slider went to 0), otherwise forget it */
function collapse(keep) {
  XP.parts.forEach(p => { if (p.kind === 'mesh' && p.orig) { p.mesh.position.copy(p.orig); p.mesh.updateMatrixWorld(true); p.orig = null; } });
  XP.meshes.forEach(e => { if (e.mesh.geometry === e.xgeo) e.mesh.geometry = e.orig; if (e.xgeo) { e.xgeo.dispose(); e.xgeo = null; e.base = null; } });
  if (!keep) { XP.spread = 0; }
  if (X && X.model()) { X.redraw(); marksSoon(); }
}
const exploded = () => XP.built && XP.spread > 0;
function marksSoon() { clearTimeout(XP.mckT); XP.mckT = setTimeout(() => { const a = X.feature('meshcheck'); if (a && a.redraw) a.redraw(); render(); }, 120); }

/* ---- Mesh check results per part ---- */
const KINDS = { ngon: 'face', open: 'edge', nonman: 'edge', nmv: 'vert', flipped: 'face', degen: 'face', dup: 'vert', loose: 'vert', uvZero: 'face' };
const LABEL = { ngon: 'n-gons', open: 'open edges', nonman: 'non-manifold edges', nmv: 'non-manifold vertices', flipped: 'flipped faces', degen: 'zero-area faces', dup: 'duplicate vertices', loose: 'loose vertices', uvZero: 'collapsed UVs' };
function problems() {
  const a = X.feature('meshcheck'), S = a && a.state ? a.state() : null, R = S && S.res; if (!R || !XP.built) return null;
  const per = new Map(), add = (part, t, n) => { if (!part || !n) return; const o = per.get(part) || {}; o[t] = (o[t] || 0) + n; per.set(part, o); };
  for (const x of R.list) { if (!x.r) continue; const e = XP.meshes.get(x.mesh), whole = XP.parts.find(p => p.kind === 'mesh' && p.mesh === x.mesh);
    for (const t in KINDS) { const ids = x.r[t]; if (!ids || !ids.length) continue; const kind = KINDS[t];
      if (!e) { add(whole, t, kind === 'edge' ? ids.length / 2 : ids.length); continue; }
      if (kind === 'face') ids.forEach(f => add(e.parts[e.partOf[e.r.tri[f]]], t, 1));
      else if (kind === 'edge') for (let j = 0; j < ids.length; j += 2) { const pc = e.r.vert[ids[j]]; if (pc >= 0) add(e.parts[e.partOf[pc]], t, 1); }
      else ids.forEach(v => { const pc = e.r.vert[v]; if (pc >= 0) add(e.parts[e.partOf[pc]], t, 1); }); } }
  return [...per.entries()].map(([part, c]) => ({ part, c, n: Object.values(c).reduce((s, v) => s + v, 0) })).sort((p, q) => q.n - p.n);
}
function framePart(part) {
  const at = part.world.clone(); if (exploded()) at.add(offsetOf(part)); const D = new THREE.Box3().setFromObject(X.model()).getSize(new THREE.Vector3()).length() || 1;
  const dir = X.camera.position.clone().sub(X.controls.target); if (dir.lengthSq() < 1e-12) dir.set(1, 0.7, 1); X.flyTo(at.clone().add(dir.normalize().multiplyScalar(D * 0.3)), at);
}

/* ---- the View panel block ---- */
function render() {
  const h = X.$('xpBox'); if (!h) return;
  if (!X.model()) { h.innerHTML = '<p class="hint">Open a model to explode it.</p>'; return; }
  if (XP.busy) { h.innerHTML = `<p class="hint">${X.esc(XP.prog || 'Finding parts…')}</p>`; return; }
  const sel = X.selected(), I = XP.info, pr = problems();
  h.innerHTML = `<p class="hint">Slide the parts apart to see hidden and inner parts. Nothing on the model changes.</p>
    <label class="row xp-row"><span>Spread</span><input type="range" id="xpSpread" min="0" max="100" step="1" value="${Math.round(XP.spread * 100)}" aria-label="Spread"></label>
    <label class="row"><input type="checkbox" id="xpSplit"${XP.split ? ' checked' : ''}> Split combined meshes into their loose pieces</label>
    <label class="row xp-row"><span>Explode</span><select id="xpScope"><option value="all"${XP.scope === 'all' ? ' selected' : ''}>The whole model</option><option value="sel"${XP.scope === 'sel' ? ' selected' : ''}${sel ? '' : ' disabled'}>${sel ? 'Only ' + X.esc(sel.name || 'the selected group') : 'Only the group selected in Scene'}</option></select></label>
    ${I ? `<p class="xp-sum" id="xpSum">${X.plural(I.parts, 'part')}${I.sel ? ' in ' + X.esc(I.sel) : ''}: ${I.meshes ? X.plural(I.meshes, 'separate mesh') : ''}${I.meshes && I.pieces ? ', ' : ''}${I.pieces ? `${X.plural(I.pieces, 'piece')} found inside ${X.plural(I.combined, 'combined mesh')}` : ''}${I.tiny ? ` (${X.plural(I.tiny, 'tiny bit')} moved with the nearest part)` : ''}.</p>` : ''}
    ${I && I.skipped ? `<p class="hint">${X.plural(I.skipped, 'animated mesh', 'animated meshes')} moved as a whole (skinned or morphing meshes aren't split).</p>` : ''}
    ${pr ? (pr.length ? `<p class="xp-h">Mesh check problems by part</p>${pr.slice(0, 8).map((x, i) => `<div class="xp-p"><span title="${X.esc(Object.entries(x.c).map(([t, n]) => n + ' ' + LABEL[t]).join(', '))}">${X.esc(x.part.name)}</span><b>${X.fmtN(Math.round(x.n))}</b><button class="btn" data-xpgo="${i}">Show</button></div>`).join('')}${pr.length > 8 ? `<p class="hint">…and ${pr.length - 8} more parts.</p>` : ''}` : '<p class="hint">Mesh check found no problems in these parts.</p>') : '<p class="hint">Run Mesh check to see each part\'s problems here; its marks move with the parts.</p>'}
    <div class="aic-btns"><button class="btn" id="xpCollapse"${exploded() ? '' : ' disabled'}>Collapse</button></div>`;
  const g = id => h.querySelector('#' + id);
  g('xpSpread').oninput = e => { XP.spread = e.target.value / 100; if (!XP.built) { if (XP.spread > 0) build(); return; } if (!XP.raf) XP.raf = requestAnimationFrame(() => { XP.raf = 0; apply(); const c = g('xpCollapse'); if (c) c.disabled = !exploded(); }); };
  g('xpSplit').onchange = e => { XP.split = e.target.checked; try { localStorage.setItem('xp.split', XP.split ? '1' : '0'); } catch {} rebuild(); };
  g('xpScope').onchange = e => { XP.scope = e.target.value; rebuild(); };
  g('xpCollapse').onclick = () => { collapse(); render(); };
  h.querySelectorAll('[data-xpgo]').forEach(b => b.onclick = () => { const x = pr[+b.dataset.xpgo]; if (x) framePart(x.part); });
}
function rebuild() { const s = XP.spread; collapse(); XP.built = false; XP.info = null; XP.spread = s; if (s > 0) build(); else render(); }
function reset() { collapse(); XP.parts = []; XP.meshes.clear(); XP.built = false; XP.info = null; XP.spread = 0; XP.scope = 'all'; render(); }

export function mount(ctx) {
  X = ctx;
  X.on('model', reset);             /* another model opened (or the viewer was cleared) */
  X.on('beforeExport', () => { if (exploded()) { collapse(); render(); } });   /* exports always get the model as it really is */
  X.on('sceneSel', () => { if (XP.scope === 'sel') rebuild(); else render(); });
  render();
  return {
    state: () => ({ spread: XP.spread, built: XP.built, exploded: exploded(), info: XP.info, parts: XP.parts.map(p => ({ kind: p.kind, name: p.name })), problems: (problems() || []).map(x => ({ name: x.part.name, n: x.n, c: x.c })) }),
    async set(spread, opts = {}) { if (opts.split !== undefined) XP.split = !!opts.split; if (opts.scope) XP.scope = opts.scope; if (opts.split !== undefined || opts.scope) { collapse(); XP.built = false; }
      XP.spread = Math.max(0, Math.min(1, +spread || 0)); if (!XP.built && XP.spread > 0) await build(); else { apply(); render(); } return this.state(); },
    collapse: () => { collapse(); render(); },
    async libiRun() { await this.set(0.6); const d = document.querySelector('details.grp[data-g="explode"]'); if (d) d.open = true; const I = XP.info;
      return { title: 'Exploded view', items: I ? [{ text: X.plural(I.parts, 'part'), sub: I.pieces ? `${X.plural(I.pieces, 'piece')} found inside ${X.plural(I.combined, 'combined mesh')}` : 'separate meshes' }] : [], note: 'Use the Spread slider in View → Exploded view. Collapse puts everything back.' }; },
  };
}
