/* Libi feature module: Mesh check (n-gons, holes, non-manifold, flipped faces, duplicates, UV problems).
   Loaded on demand by the feature registry in index.html (roadmap Phase 1 · Part 1) — the first time the View → Mesh check
   group is shown, when "check every model automatically" is on, or when ✦ Libi runs the tool. Until then it costs nothing.
   Everything it needs from the app comes through the context object X (see FX_CTX in index.html). */
import * as THREE from 'three';
let X = null;

/* ===================== v12.4: Mesh check — n-gons, holes, non-manifold, flipped faces, duplicates, UV problems =====================
   Topology is checked in workers/meshcheck.js on welded vertices (UV seams and hard edges are not holes). N-gons are read from the
   original OBJ / FBX file, because every loader turns polygons into triangles; GLB / glTF / STL store triangles only, and Libi says so
   instead of reporting "0 n-gons". Problems are drawn on the model in their own colours; a row frames each spot in turn. */
const MCK = { worker: null, seq: 0, wait: new Map(), res: null, busy: false, prog: '', grp: null, hide: new Set(), idx: {}, auto: (() => { try { return localStorage.getItem('mck.auto') === '1'; } catch { return false; } })() , off: false, xray: (() => { try { return localStorage.getItem('mck.xray') === '1'; } catch { return false; } })() };
/* v14.24: the switch only shows or hides the marks; results are kept (an older "off" setting becomes "marks hidden") */
try { const o = localStorage.getItem('mck.off'); if (o !== null) { if (o === '1') localStorage.setItem('mck.show', '0'); localStorage.removeItem('mck.off'); } MCK.show = localStorage.getItem('mck.show') !== '0'; } catch {}
const MCK_T = [
  ['ngon', 'N-gons (5+ sides)', '#33d1ff', 'face', 'Faces with more than four sides. Fine while modelling, but they triangulate unpredictably in games and can shade badly.'],
  ['open', 'Open edges (holes)', '#ff4d4d', 'edge', 'Edges with only one face — the rim of a hole, or the edge of a one-sided sheet.'],
  ['nonman', 'Non-manifold edges', '#ff3df0', 'edge', 'Edges shared by three or more faces. Booleans, 3D printing and subdivision often fail on these.'],
  ['nmv', 'Non-manifold vertices', '#ff9a3d', 'vert', 'Points where two separate open fans touch (a “bow-tie”).'],
  ['flipped', 'Flipped faces', '#ffb020', 'face', 'Faces wound the opposite way to their neighbours, so their normals point the other way.'],
  ['degen', 'Zero-area faces', '#b36bff', 'face', 'Faces with no area: collapsed edges or repeated points.'],
  ['dup', 'Duplicate vertices', '#ffe14d', 'vert', 'Vertices on top of each other with identical normal and UV — they could be merged.'],
  ['loose', 'Loose vertices', '#9cff57', 'vert', 'Vertices that no face uses.'],
  ['uvZero', 'Collapsed UVs', '#ff7ab6', 'face', 'Faces whose UVs have no area — a texture smears across them.']
];
const mckArr = (a, n) => { if (!a) return null; if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && a.count * a.itemSize === a.array.length) return a.array.slice(); const o = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) o[i * n + k] = a.getComponent ? a.getComponent(i, k) : [a.getX, a.getY, a.getZ][k].call(a, i); return o; };
function mckMeshes() { const L = []; if (!X.model()) return L; X.model().traverse(o => { if (o.isMesh && !X.isOv(o) && !(o.userData && o.userData.ov) && o.geometry && o.geometry.attributes.position) L.push(o); }); return L; }
/* v14.22: Mesh check can be switched off as a whole: no marks, no problem counts (Scene → Parts), no automatic checks. Asking for a
   check (button, command search, ✦ Libi) switches it back on. Remembered on this device. */
function mckSetOff(off) { mckShow(!off); }
function mckShow(on) {
  MCK.show = !!on; try { localStorage.setItem('mck.show', MCK.show ? '1' : '0'); } catch {}
  if (MCK.grp) MCK.grp.visible = MCK.show && (!X.view || X.view() === 'viewer'); X.redraw(); mckRender();
}
async function mckRun(auto) {
  if (MCK.show === false) { if (auto) return; mckShow(true); }   /* v14.45: an automatic check never turns the marks back on */
  if (!X.model() || MCK.busy) return; MCK.busy = true; MCK.res = null; mckClear(); mckRender();
  const meshes = mckMeshes(), out = [];
  try {
    if (!MCK.worker) { MCK.worker = new Worker('workers/meshcheck.js'); MCK.worker.onmessage = e => { const f = MCK.wait.get(e.data.id); if (f) { MCK.wait.delete(e.data.id); f(e.data); } }; MCK.worker.onerror = e => { X.logErr('mesh check worker', e.message || e); MCK.wait.forEach(f => f({ error: 'worker failed' })); MCK.wait.clear(); }; }
    X.model().updateMatrixWorld(true);
    for (let i = 0; i < meshes.length; i++) { const m = meshes[i], g = m.geometry; MCK.prog = `Checking ${i + 1} / ${meshes.length}: ${m.name || 'mesh'}`; mckRender();
      const msg = { pos: mckArr(g.attributes.position, 3), idx: g.index ? Uint32Array.from(g.index.array.subarray(0, g.index.count)) : null, uv: mckArr(g.attributes.uv, 2), nrm: mckArr(g.attributes.normal, 3) };
      const r = await new Promise(res => { const id = ++MCK.seq; MCK.wait.set(id, res); MCK.worker.postMessage(Object.assign({ id }, msg)); });
      out.push({ mesh: m, r: r.r || null, err: r.error || null, neg: m.matrixWorld.determinant() < 0, pos: msg.pos, idx: msg.idx }); }
    let poly = null; try { MCK.prog = 'Reading the polygons from the original file…'; mckRender(); poly = await mckPolys(meshes, out); } catch (e) { X.logErr('mesh check polygons', e); poly = { src: 'err', why: 'Could not read the polygons from the original file: ' + e.message }; }
    MCK.res = { list: out, poly, at: Date.now() };
  } catch (e) { X.logErr('mesh check', e); X.toast('Mesh check failed: ' + e.message); }
  MCK.busy = false; MCK.idx = {}; mckDraw(); mckRender(); X.libiRefresh(); if (X.emit) X.emit('meshcheck');
}
/* polygons as they are in the source file */
async function mckPolys(meshes, out) {
  const a = X.asset(), e = ((a && a.ext) || '').toLowerCase();
  if (!a || !a.id) return { src: 'none', why: 'This model has no source file in the Library, so n-gons cannot be read.' };
  if (['glb', 'gltf', 'stl', '3mf'].includes(e)) return { src: e, why: `${e.toUpperCase()} files store triangles only, so n-gons from before the export cannot be detected.` };
  if (!['obj', 'fbx'].includes(e)) return { src: e, why: 'N-gons are read from OBJ and FBX source files.' };
  const rec = await X.db.get('blobs', a.id), f = rec && rec.files.find(x => x.name.toLowerCase().endsWith('.' + e)); if (!f) return { src: e, why: 'The original file was not found.' };
  const buf = await new Blob([f.data || f.blob]).arrayBuffer(), per = new Map();
  let groups = [];   /* [{ name, sizes: [] }] */
  if (e === 'obj') { let cur = { name: '', sizes: [] }; groups.push(cur);
    for (const line of new TextDecoder().decode(buf).split(/\r?\n/)) { const s = line.trimStart(); if (s.startsWith('f ')) cur.sizes.push(s.slice(2).trim().split(/\s+/).filter(t => t && !t.startsWith('#')).length); else if (/^[og]\s/.test(s)) { if (cur.sizes.length) { cur = { name: s.slice(2).trim(), sizes: [] }; groups.push(cur); } else cur.name = s.slice(2).trim(); } }
    groups = groups.filter(g => g.sizes.length);
    const byOrder = groups.length === meshes.length; meshes.forEach((m, i) => { const g = byOrder ? groups[i] : groups.find(x => x.name === m.name); if (g) per.set(m, g.sizes); }); }
  else { const F = await import('../workers/loaders/FBXLoader.js'); let tree;
    if (F.isFbxFormatBinary(buf)) tree = new F.BinaryParser().parse(buf); else { const txt = F.convertArrayBufferToString(buf); if (!F.isFbxFormatASCII(txt)) throw new Error('unknown FBX format'); tree = new F.TextParser().parse(txt); }
    const G = (tree.Objects && tree.Objects.Geometry) || {}, M = (tree.Objects && tree.Objects.Model) || {}, C = (tree.Connections && tree.Connections.connections) || [], nm = s => THREE.PropertyBinding.sanitizeNodeName(String(s || '').replace(/^Model::/, ''));
    for (const id in G) { const pv = G[id].PolygonVertexIndex && G[id].PolygonVertexIndex.a; if (!pv) continue; const sizes = []; let n = 0; for (const v of pv) { n++; if (v < 0) { sizes.push(n); n = 0; } }
      C.filter(c => String(c[0]) === String(id)).forEach(c => { const mo = M[c[1]]; if (!mo) return; const name = nm(mo.attrName); meshes.filter(m => m.name === name && !per.has(m)).forEach(m => per.set(m, sizes)); }); } }
  /* triangle ranges of each n-gon, checked against the mesh's own triangle count */
  const info = new Map(); let tri = 0, quad = 0, ngon = 0;
  per.forEach((sizes, m) => { const o = out.find(x => x.mesh === m); let t = 0; const ranges = []; let a3 = 0, a4 = 0, a5 = 0;
    sizes.forEach(n => { if (n < 3) return; if (n === 3) a3++; else if (n === 4) a4++; else { a5++; ranges.push([t, t + n - 2]); } t += n - 2; });
    tri += a3; quad += a4; ngon += a5; info.set(m, { a3, a4, a5, ranges: o && o.r && o.r.tris === t ? ranges : null }); });
  if (!per.size) return { src: e, why: 'Could not match the file’s objects to the meshes, so n-gons were not checked.' };
  return { src: e, info, tri, quad, ngon, partial: per.size < meshes.length };
}
/* ---- drawing ---- */
function mckClear() { if (MCK.grp) { X.overlay.remove(MCK.grp); MCK.grp.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); X.scene.remove(MCK.grp); MCK.grp = null; } X.redraw(); }
function mckItems(t) {   /* every problem of one type, as { mesh, kind, ids } per mesh */
  const R = MCK.res; if (!R) return []; const L = [];
  if (t === 'ngon') { const P = R.poly; if (P && P.info) P.info.forEach((v, m) => { if (v.ranges && v.ranges.length) { const ids = []; v.ranges.forEach(([a, b]) => { for (let k = a; k < b; k++) ids.push(k); }); L.push({ mesh: m, ids, groups: v.ranges }); } }); return L; }
  R.list.forEach(x => { if (x.r && x.r[t] && x.r[t].length) L.push({ mesh: x.mesh, ids: x.r[t], x }); }); return L;
}
function mckCount(t) { if (t === 'ngon') { const P = MCK.res && MCK.res.poly; return P && P.info ? P.ngon : null; } return mckItems(t).reduce((s, it) => s + (MCK_T.find(x => x[0] === t)[3] === 'edge' ? it.ids.length / 2 : it.ids.length), 0); }
/* v14.20: the positions the mesh is drawn with right now (an exploded view moves pieces of a combined mesh), else the checked copy */
function mckPos(x) { const a = x.mesh.geometry && x.mesh.geometry.attributes.position; return a && !a.isInterleavedBufferAttribute && a.array instanceof Float32Array && a.count * 3 === x.pos.length ? a.array : x.pos; }
function mckDraw() {
  mckClear(); if (!MCK.res) return; const grp = new THREE.Group(); grp.name = 'libi-meshcheck'; X.markOv(grp, true); grp.renderOrder = 998;
  const xr = !!MCK.xray;
  MCK_T.forEach(([t, , col, kind]) => { mckItems(t).forEach(it => { const x = MCK.res.list.find(y => y.mesh === it.mesh); if (!x || !x.pos) return; const P = mckPos(x), I = x.idx, vi = k => I ? I[k] : k, arr = [];
    /* v14.24: marks sit just above the surface (nudged along its normal) and are hidden behind the model, unless "See through" is on */
    /* normals read through the attribute (it undoes quantized/normalized storage such as Int8 normals, which read raw are up to 127 long) and kept unit length */
    const gN = it.mesh.geometry.attributes.normal, N = !xr && gN && gN.count * 3 === x.pos.length ? gN : null;
    const nv = v => { const a = N.getX(v), b = N.getY(v), c = N.getZ(v), l = Math.hypot(a, b, c); return l > 1e-6 && isFinite(l) ? [a / l, b / l, c / l] : [0, 0, 0]; };
    if (N && !it.mesh.geometry.boundingSphere) it.mesh.geometry.computeBoundingSphere(); const eps = N ? (it.mesh.geometry.boundingSphere.radius || 1) * 0.0015 : 0;
    /* v14.21: while parts are spread apart (features/explode.js) each mark moves with its part */
    const sh = X.markShift ? X.markShift(it.mesh) : null, pt = v => { const o = sh && sh(v), n = N ? nv(v) : null; arr.push(P[v * 3] + (o ? o[0] : 0) + (n ? n[0] * eps : 0), P[v * 3 + 1] + (o ? o[1] : 0) + (n ? n[1] * eps : 0), P[v * 3 + 2] + (o ? o[2] : 0) + (n ? n[2] * eps : 0)); };
    if (kind === 'edge' || kind === 'vert') it.ids.forEach(pt);
    else it.ids.forEach(f => { for (let k = 0; k < 3; k++) pt(vi(f * 3 + k)); });
    if (!arr.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); let o;
    if (kind === 'edge') o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col, depthTest: xr ? false : true, transparent: true, opacity: 0.95, toneMapped: false }));
    else if (kind === 'vert') o = new THREE.Points(g, new THREE.PointsMaterial({ color: col, size: 7, sizeAttenuation: false, depthTest: xr ? false : true, transparent: true, toneMapped: false }));
    else o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }));
    if (kind === 'face' && xr) o.material.depthTest = false;
    o.matrixAutoUpdate = false; o.matrix.copy(it.mesh.matrixWorld); o.userData.t = t; o.renderOrder = 998; o.visible = !MCK.hide.has(t); o.raycast = () => {}; X.markOv(o, true);
    if (!xr) o.layers.set(0);   /* drawn with the model, so the model hides what's behind it; See through draws them on top instead */
    grp.add(o); }); });
  X.scene.add(grp); MCK.grp = grp; X.overlay.add(grp); grp.visible = MCK.show !== false && (!X.view || X.view() === 'viewer'); X.redraw();
}
/* frame the next problem of a type */
function mckGo(t) {
  const L = mckItems(t), kind = MCK_T.find(x => x[0] === t)[3], spots = []; L.forEach(it => { const x = MCK.res.list.find(y => y.mesh === it.mesh), P0 = mckPos(x), I = x.idx, vi = k => I ? I[k] : k, w = it.mesh.matrixWorld;
    const sh = X.markShift ? X.markShift(it.mesh) : null, P = !sh ? P0 : new Proxy(P0, { get: (a, k) => { const i = +k; if (!Number.isInteger(i)) return a[k]; const o = sh(Math.floor(i / 3)); return a[i] + (o ? o[i % 3] : 0); } });
    if (kind === 'face') it.ids.forEach(f => { const c = new THREE.Vector3(); for (let k = 0; k < 3; k++) { const v = vi(f * 3 + k); c.x += P[v * 3] / 3; c.y += P[v * 3 + 1] / 3; c.z += P[v * 3 + 2] / 3; } spots.push(c.applyMatrix4(w)); });
    else if (kind === 'edge') for (let j = 0; j < it.ids.length; j += 2) { const a = it.ids[j], b = it.ids[j + 1]; spots.push(new THREE.Vector3((P[a * 3] + P[b * 3]) / 2, (P[a * 3 + 1] + P[b * 3 + 1]) / 2, (P[a * 3 + 2] + P[b * 3 + 2]) / 2).applyMatrix4(w)); }
    else it.ids.forEach(v => spots.push(new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]).applyMatrix4(w))); });
  if (!spots.length) return; const i = MCK.idx[t] = ((MCK.idx[t] ?? -1) + 1) % spots.length, c = spots[i], D = new THREE.Box3().setFromObject(X.model()).getSize(new THREE.Vector3()).length() || 1;
  const dir = X.camera.position.clone().sub(X.controls.target); if (dir.lengthSq() < 1e-12) dir.set(1, 0.7, 1); X.flyTo(c.clone().add(dir.normalize().multiplyScalar(D * 0.18)), c.clone());
  if (MCK.hide.has(t)) { MCK.hide.delete(t); mckDraw(); } mckRender();
}
/* ---- the View panel block ---- */
function mckRender() {
  const h = X.$('mckBox'); if (!h) return;
  const onoff = `<div class="row mck-onoff"><label for="mckOn">Show problems on the model</label><span class="sw2"><input type="checkbox" role="switch" id="mckOn" aria-label="Show Mesh check marks"${MCK.show === false ? '' : ' checked'}><i></i></span></div>
    <div class="row mck-onoff"><label for="mckXray" title="Also show problems hidden behind or inside the model">See through the model</label><span class="sw2"><input type="checkbox" role="switch" id="mckXray"${MCK.xray ? ' checked' : ''}><i></i></span></div>`;   /* same switches as Grid / Axes */
  if (!X.model()) { h.innerHTML = onoff + '<p class="hint">Open a model to check it.</p>'; mckBind(h); return; }
  if (MCK.busy) { h.innerHTML = `<p class="hint">${X.esc(MCK.prog || 'Checking…')}</p>`; return; }
  const top = onoff;
  const auto = `<label class="row mck-auto"><input type="checkbox" id="mckAuto"${MCK.auto ? ' checked' : ''}> Check every model automatically when it opens</label>`;
  if (!MCK.res) { h.innerHTML = top + `<p class="hint">Finds n-gons, holes, non-manifold geometry, flipped faces, zero-area faces, duplicate and loose vertices, and UV problems, and marks them on the model.</p><div class="aic-btns"><button class="btn primary" id="mckGo">Check mesh</button></div>${auto}`; mckBind(h); return; }
  const R = MCK.res, P = R.poly, tris = R.list.reduce((s, x) => s + (x.r ? x.r.tris : 0), 0), bad = R.list.filter(x => x.err), noUV = R.list.filter(x => x.r && x.r.noUV), neg = R.list.filter(x => x.neg);
  const rows = MCK_T.map(([t, lab, col, , help]) => ({ t, lab, col, help, n: mckCount(t) })), probs = rows.filter(r => r.n), clean = rows.filter(r => r.n === 0);
  const ngRow = P && P.info ? '' : `<div class="mck-r mck-na" title="${X.esc(P ? P.why : '')}"><i style="--c:#33d1ff"></i><span>N-gons</span><em>not checked</em></div><p class="hint">${X.esc(P ? P.why : '')}</p>`;
  h.innerHTML = top + `<p class="mck-sum">${X.plural(R.list.length, 'mesh')} · ${X.fmtN(tris)} triangles${P && P.info ? ` · in the file: ${X.fmtN(P.tri)} tris, ${X.fmtN(P.quad)} quads, ${X.fmtN(P.ngon)} n-gons${P.partial ? ' (some meshes not matched)' : ''}` : ''}</p>
    ${probs.length ? probs.map(r => `<div class="mck-r"><i style="--c:${r.col}"></i><span title="${X.esc(r.help)}">${r.lab}</span><b>${X.fmtN(r.n)}</b>${r.t === 'ngon' && !mckItems('ngon').length ? '' : `<button class="btn mck-eye" data-eye="${r.t}" aria-pressed="${MCK.hide.has(r.t) ? 'false' : 'true'}" title="Show / hide on the model">${MCK.hide.has(r.t) ? 'Hidden' : 'Shown'}</button><button class="btn" data-only="${r.t}" title="Show only this kind of problem">Only</button><button class="btn" data-go="${r.t}" title="Frame the next one">${MCK.idx[r.t] != null ? (MCK.idx[r.t] + 1) + ' / ' : ''}Next ›</button>`}</div><p class="mck-help">${X.esc(r.help)}</p>`).join('') : '<p class="mck-ok">✓ No problems found in the triangles.</p>'}
    ${ngRow}
    ${clean.length ? `<p class="hint">None: ${clean.map(r => r.lab.replace(/ \(.*\)/, '').toLowerCase()).join(', ')}.</p>` : ''}
    ${R.list.some(x => x.r && x.r.dupNA) ? '<p class="hint">Duplicate vertices are only checked on indexed meshes; this file stores every triangle separately, so its corners are always duplicated.</p>' : ''}
    ${noUV.length ? `<p class="mck-warn">No UVs on ${X.plural(noUV.length, 'mesh')}: ${X.esc(noUV.slice(0, 4).map(x => x.mesh.name || 'mesh').join(', '))}${noUV.length > 4 ? '…' : ''} — textures cannot be placed on them.</p>` : ''}
    ${neg.length ? `<p class="mck-warn">Negative scale on ${X.plural(neg.length, 'mesh')}: ${X.esc(neg.slice(0, 4).map(x => x.mesh.name || 'mesh').join(', '))} — faces flip when exported to many tools.</p>` : ''}
    ${bad.length ? `<p class="mck-warn">${X.plural(bad.length, 'mesh')} could not be checked.</p>` : ''}
    <div class="aic-btns"><button class="btn" id="mckGo">Check again</button>${MCK.hide.size ? '<button class="btn" id="mckAll">Show every kind</button>' : ''}<button class="btn" id="mckClose" title="Forget the results">Clear</button></div>${auto}`;
  mckBind(h);
}
function mckBind(h) {
  const g = id => h.querySelector('#' + id);
  if (g('mckGo')) g('mckGo').onclick = mckRun;
  if (g('mckOn')) g('mckOn').onchange = e => mckShow(e.target.checked);
  if (g('mckXray')) g('mckXray').onchange = e => { MCK.xray = e.target.checked; try { localStorage.setItem('mck.xray', MCK.xray ? '1' : '0'); } catch {} mckDraw(); mckRender(); };
  if (g('mckAll')) g('mckAll').onclick = () => { MCK.hide.clear(); if (MCK.grp) MCK.grp.children.forEach(o => { o.visible = true; }); X.redraw(); mckRender(); };
  h.querySelectorAll('[data-only]').forEach(b => b.onclick = () => { const t = b.dataset.only; MCK.hide = new Set(MCK_T.map(x => x[0]).filter(x => x !== t)); if (MCK.grp) MCK.grp.children.forEach(o => { o.visible = !MCK.hide.has(o.userData.t); }); if (MCK.show === false) mckShow(true); X.redraw(); mckRender(); });
  if (g('mckAuto')) g('mckAuto').onchange = e => { MCK.auto = e.target.checked; try { localStorage.setItem('mck.auto', MCK.auto ? '1' : '0'); } catch {} };
  if (g('mckShow')) g('mckShow').onclick = () => { MCK.show = MCK.show === false; if (MCK.grp) MCK.grp.visible = MCK.show; X.redraw(); mckRender(); };
  if (g('mckClose')) g('mckClose').onclick = () => { MCK.res = null; mckClear(); mckRender(); };
  h.querySelectorAll('[data-go]').forEach(b => b.onclick = () => mckGo(b.dataset.go));
  h.querySelectorAll('[data-eye]').forEach(b => b.onclick = () => { const t = b.dataset.eye; if (MCK.hide.has(t)) MCK.hide.delete(t); else MCK.hide.add(t); if (MCK.grp) MCK.grp.children.forEach(o => { o.visible = !MCK.hide.has(o.userData.t); }); X.redraw(); mckRender(); });
}
function mckModelChanged() { MCK.res = null; MCK.idx = {}; mckClear(); mckRender(); if (MCK.auto && MCK.show !== false && X.model()) setTimeout(() => { if (X.model() && !MCK.busy && !MCK.res) mckRun(true); }, 400); }

/* ---- feature interface (used by the registry) ---- */
export function mount(ctx) {
  X = ctx;
  X.on('model', mckModelChanged);   /* a model was opened or closed */
  mckModelChanged();                 /* set up for the model that is open right now */
  return {
    run: mckRun, state: () => MCK, setOff: mckSetOff, isOff: () => MCK.show === false, show: mckShow, redraw: () => { if (MCK.res) mckDraw(); }, marks: on => { if (MCK.grp) { MCK.grp.visible = !!on && MCK.show !== false; X.redraw(); } }, viewChanged: v => { if (MCK.grp) { MCK.grp.visible = v === 'viewer' && MCK.show !== false; X.redraw(); } },
    /* ✦ Libi tool */
    async libiRun() { await mckRun(); const R = MCK.res; if (!R) return { title: 'Mesh check failed', items: [] }; const items = MCK_T.map(([t, lab]) => ({ t, lab, n: mckCount(t) })).filter(x => x.n).map(x => ({ text: x.lab + ': ' + X.fmtN(x.n), sub: 'marked on the model — View → Mesh check frames each one' }));
      return { title: items.length ? 'Mesh problems found' : 'No mesh problems found', items, note: R.poly && !R.poly.info ? R.poly.why : 'Counts are measured on the triangles; n-gons come from the original file.' }; },
  };
}
