/* Libi feature module: Game-artist checks (roadmap Phase 5 · Part 3, v14.28).

   Three views a game artist uses before a model goes into an engine:
   - UV checker: a numbered checker pattern on every part. Stretched or squashed squares mean stretched UVs; squares of
     different sizes on neighbouring parts mean uneven texture detail.
   - Texel density: how many texture pixels cover each metre of surface, coloured against a target (blue too few, green on
     target, red too many). Uses each part's own base-colour map size, or a size you pick.
   - Polycount heatmap: where the triangles are. Small, dense triangles are red, large sparse ones blue; the panel lists the
     heaviest parts.

   How it works: each mesh gets a copy drawn exactly on top of it (same vertex data, same depth, drawn after it). The copy adds
   only its own small colour list, so nothing on the model changes and nothing leaks into exports. The numbers are worked out
   once per model, in small slices so the page never freezes, and the colours are redrawn from them when the target changes.
   Off removes every copy, colour list, material and texture. */
import * as THREE from 'three';
let X = null;
const S = { mode: 'off', tile: 8, tex: 'own', target: 512, root: null, over: new Map(), data: new Map(), mats: {}, checker: null, stats: null, busy: false, job: 0, msg: '' };
try { const v = JSON.parse(localStorage.getItem('art.set') || '{}') || {}; if (v.tile >= 1 && v.tile <= 64) S.tile = v.tile; if (v.tex) S.tex = v.tex; if (v.target > 0) S.target = v.target; } catch {}
const save = () => { try { localStorage.setItem('art.set', JSON.stringify({ tile: S.tile, tex: S.tex, target: S.target })); } catch {} };
const TEX = ['own', 512, 1024, 2048, 4096], TARGETS = [128, 256, 512, 1024, 2048];

/* ---------------- colours ---------------- */
function ramp(t, out, o) {   /* 0 blue → 0.5 green → 1 red, through cyan and yellow */
  t = Math.max(0, Math.min(1, t)); const k = [[0.16, 0.36, 0.95], [0.1, 0.78, 0.85], [0.2, 0.78, 0.32], [0.95, 0.82, 0.18], [0.92, 0.26, 0.22]];
  const f = t * 4, i = Math.min(3, Math.floor(f)), u = f - i, a = k[i], b = k[i + 1];
  const L = v => 255 * Math.pow(v, 2.2);   /* vertex colours are linear; the ramp is written in screen colours */
  out[o] = L(a[0] + (b[0] - a[0]) * u); out[o + 1] = L(a[1] + (b[1] - a[1]) * u); out[o + 2] = L(a[2] + (b[2] - a[2]) * u);
}
function checkerTex() {
  if (S.checker) return S.checker;
  const n = 8, px = 64, c = document.createElement('canvas'); c.width = c.height = n * px; const g = c.getContext('2d');
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const h = ((x + y * n) * 360 / (n * n)) | 0; g.fillStyle = (x + y) % 2 ? `hsl(${h},55%,58%)` : '#f1f2f4'; g.fillRect(x * px, y * px, px, px);
    g.fillStyle = (x + y) % 2 ? '#ffffff' : '#3a3f4a'; g.font = 'bold 22px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String.fromCharCode(65 + x) + (n - y), x * px + px / 2, y * px + px / 2);   /* letters and numbers show flipped or mirrored UVs */
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; S.checker = t; return t;
}
function mat(kind) {
  if (S.mats[kind]) return S.mats[kind];
  const m = kind === 'uv' ? new THREE.MeshStandardMaterial({ map: checkerTex(), roughness: 0.85, metalness: 0 })
    : kind === 'none' ? new THREE.MeshStandardMaterial({ color: 0xd63a8a, roughness: 0.9, metalness: 0 })   /* no UVs: magenta, like a missing texture in an engine */
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  m.side = THREE.FrontSide; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;   /* a hair in front of the original: different shaders don't always land on exactly the same depth. Every visible part has a copy, so a copy only ever covers its own surface */
  S.mats[kind] = m; return m;
}

/* ---------------- what is drawn ---------------- */
function drawn() {
  const out = [], m = X.model(); if (!m) return out;
  if (S.meshFor !== m) { S.meshFor = m; S.meshes = []; m.traverse(o => { if (o.isMesh && !X.isOv(o)) S.meshes.push(o); }); }   /* listed once per model */
  for (const o of S.meshes) if (o.layers.isEnabled(0)) out.push(o);
  const grab = k => { if (k.userData && k.userData.libiStandins) k.traverse(o => { if (o.isMesh) out.push(o); }); else if (k.isClippingGroup) k.children.forEach(grab); };
  X.scene.children.forEach(grab);   /* the parts view's stand-ins (Scene parts, Exploded view), also inside a section cut */
  return out;
}
const vis = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
const srcOf = o => o.userData.libiPart !== undefined && o.userData.libiSrc ? o.userData.libiSrc : o;

/* ---------------- the numbers (per model, sliced so nothing freezes) ---------------- */
const tick = () => new Promise(r => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 50 }) : setTimeout(r, 0)));
function texSize(mesh) {
  if (S.tex !== 'own') return +S.tex;
  const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const m of ms) { const im = m && m.map && m.map.image; const w = im && (im.width || im.naturalWidth); if (w) return Math.max(w, im.height || im.naturalHeight || w); }
  return 2048;   /* no texture yet: judge it as if it had a 2K map */
}
async function analyse(job) {
  const m = X.model(); if (!m) return;
  const inv = new THREE.Matrix4().copy(m.parent ? m.parent.matrixWorld : new THREE.Matrix4()).invert(), mw = new THREE.Matrix4();
  const meshes = []; m.updateMatrixWorld(true); m.traverse(o => { if (o.isMesh && !X.isOv(o) && o.geometry && o.geometry.attributes.position) meshes.push(o); });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let t0 = performance.now();
  for (const o of meshes) {
    if (S.data.has(o)) continue;
    const g = o.geometry, P = g.attributes.position, U = g.attributes.uv, I = g.index, n = I ? I.count / 3 | 0 : P.count / 3 | 0;
    mw.multiplyMatrices(inv, o.matrixWorld); const res = texSize(o);
    const tri = new Float32Array(n), dens = U ? new Float32Array(n) : null; let area = 0;
    for (let t = 0; t < n; t++) {
      const i0 = I ? I.getX(3 * t) : 3 * t, i1 = I ? I.getX(3 * t + 1) : 3 * t + 1, i2 = I ? I.getX(3 * t + 2) : 3 * t + 2;
      a.fromBufferAttribute(P, i0).applyMatrix4(mw); b.fromBufferAttribute(P, i1).applyMatrix4(mw); c.fromBufferAttribute(P, i2).applyMatrix4(mw);
      const A = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() / 2; tri[t] = A; area += A;
      if (dens) {
        const u0 = U.getX(i0), v0 = U.getY(i0), u1 = U.getX(i1) - u0, v1 = U.getY(i1) - v0, u2 = U.getX(i2) - u0, v2 = U.getY(i2) - v0;
        const UA = Math.abs(u1 * v2 - u2 * v1) / 2; dens[t] = A > 1e-12 && UA > 0 ? Math.sqrt(UA / A) * res : 0;   /* texture pixels per metre */
      }
      if ((t & 4095) === 4095 && performance.now() - t0 > 8) { await tick(); if (job !== S.job) return; t0 = performance.now(); }
    }
    S.data.set(o, { tri, dens, area, n, res, uv: !!U, name: o.name || (o.parent && o.parent.name) || 'Mesh' });
  }
}
function summarise() {
  const all = [...S.data.values()]; let tris = 0, area = 0; all.forEach(d => { tris += d.n; area += d.area; });
  /* polycount: triangles per square metre, per part, and per triangle (log scale, middle 90% of triangles) */
  const sizes = []; all.forEach(d => { const step = Math.max(1, d.n / 4000 | 0); for (let i = 0; i < d.n; i += step) if (d.tri[i] > 0) sizes.push(Math.log2(d.tri[i])); });
  sizes.sort((p, q) => p - q); const q = f => sizes.length ? sizes[Math.min(sizes.length - 1, Math.floor(f * sizes.length))] : 0;
  const parts = all.map(d => ({ name: d.name, tris: d.n, per: d.area > 0 ? d.n / d.area : 0, share: tris ? d.n / tris : 0 })).sort((p, r) => r.tris - p.tris).slice(0, 6);
  /* texel density: area-weighted median and middle 80% */
  const dv = []; let noUV = 0, noUVtris = 0; all.forEach(d => { if (!d.dens) { noUV++; noUVtris += d.n; return; } const step = Math.max(1, d.n / 4000 | 0); for (let i = 0; i < d.n; i += step) if (d.dens[i] > 0) dv.push([d.dens[i], d.tri[i] * step]); });
  dv.sort((p, r) => p[0] - r[0]); const tot = dv.reduce((s, v) => s + v[1], 0);
  const wq = f => { let s = 0; for (const v of dv) { s += v[1]; if (s >= f * tot) return v[0]; } return dv.length ? dv[dv.length - 1][0] : 0; };
  let near = 0; dv.forEach(v => { if (v[0] >= S.target / 2 && v[0] <= S.target * 2) near += v[1]; });
  S.stats = { tris, area, lo: q(0.05), hi: q(0.95), parts, med: wq(0.5), p10: wq(0.1), p90: wq(0.9), near: tot ? near / tot : 0, noUV, noUVtris, meshes: all.length };
}
function colours(d, kind) {   /* per-vertex colours from per-triangle values (each vertex takes the average of its triangles) */
  const o = [...S.data.entries()].find(([, v]) => v === d)[0], g = o.geometry, P = g.attributes.position, I = g.index, nv = P.count;
  const sum = new Float32Array(nv), cnt = new Uint16Array(nv), { lo, hi } = S.stats;
  for (let t = 0; t < d.n; t++) {
    let v;
    if (kind === 'poly') v = d.tri[t] > 0 ? 1 - (Math.log2(d.tri[t]) - lo) / ((hi - lo) || 1) : 1;   /* small triangles → red */
    else v = d.dens[t] > 0 ? 0.5 + Math.log2(d.dens[t] / S.target) / 4 : 0;                         /* ¼× target → blue, on target → green, 4× → red */
    for (let k = 0; k < 3; k++) { const i = I ? I.getX(3 * t + k) : 3 * t + k; sum[i] += v; if (cnt[i] < 65535) cnt[i]++; }
  }
  const col = new Uint8Array(nv * 3); for (let i = 0; i < nv; i++) ramp(cnt[i] ? sum[i] / cnt[i] : 0, col, i * 3);
  return new THREE.BufferAttribute(col, 3, true);
}

/* ---------------- the copies drawn on top ---------------- */
function clearOver() { S.over.forEach(c => { c.removeFromParent(); if (c.geometry.userData.artOwn) c.geometry.dispose(); }); S.over.clear(); }
function colourGeo(src, kind) {   /* one coloured copy of each source geometry, shared by the model mesh and its stand-ins */
  S.cgeo = S.cgeo || new Map(); const key = src.geometry; let g = S.cgeo.get(key);
  if (!g) {
    const d = S.data.get(src); if (!d) return null;
    g = new THREE.BufferGeometry(); for (const k of ['position', 'normal']) if (src.geometry.attributes[k]) g.setAttribute(k, src.geometry.attributes[k]);
    g.setAttribute('color', colours(d, kind)); g.userData.artOwn = true; g.userData.color = g.attributes.color; S.cgeo.set(key, g);
  }
  return g;
}
function dropGeos() { if (S.cgeo) S.cgeo.forEach(g => g.dispose()); S.cgeo = null; }
function sync() {   /* each drawn frame while a check is on: copies follow their meshes (moved parts, hidden parts, stand-ins) */
  if (S.mode === 'off' || S.busy || (S.mode !== 'uv' && !S.stats)) return;
  const seen = new Set();
  for (const o of drawn()) {
    if (o.isSkinnedMesh || o.isInstancedMesh || o.morphTargetInfluences || !o.geometry) continue;
    const src = S.data.has(o) ? o : srcOf(o); let c = S.over.get(o);
    if (!c) {
      let g, m;
      if (S.mode === 'uv') { g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) if (o.geometry.attributes[k]) g.setAttribute(k, o.geometry.attributes[k]); m = o.geometry.attributes.uv ? mat('uv') : mat('none'); g.userData.artOwn = true; }
      else { const d = S.data.get(src); if (!d || (S.mode === 'texel' && !d.dens)) { g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position); if (o.geometry.attributes.normal) g.setAttribute('normal', o.geometry.attributes.normal); g.userData.artOwn = true; m = mat('none'); }
        else { const cg = colourGeo(src, S.mode === 'poly' ? 'poly' : 'texel'); g = new THREE.BufferGeometry(); for (const k in cg.attributes) g.setAttribute(k, cg.attributes[k]); g.userData.artOwn = true; m = mat('heat'); } }
      if (o.geometry.index) g.setIndex(o.geometry.index); g.groups = []; g.boundingSphere = o.geometry.boundingSphere; g.boundingBox = o.geometry.boundingBox;
      c = new THREE.Mesh(g, m); c.matrixAutoUpdate = false; c.raycast = () => {}; c.castShadow = false; c.receiveShadow = false; c.frustumCulled = o.frustumCulled;
      c.renderOrder = (o.renderOrder || 0) + 2; c.userData.artCopy = true; c.userData.ov = 1; c.name = 'Check copy'; S.over.set(o, c); S.root.add(c);
    }
    if (o.geometry.index && c.geometry.index !== o.geometry.index) c.geometry.setIndex(o.geometry.index);
    c.matrixWorld.copy(o.matrixWorld); c.visible = vis(o); seen.add(o);
  }
  S.over.forEach((c, o) => { if (!seen.has(o)) { c.removeFromParent(); c.geometry.dispose(); S.over.delete(o); } });
}

/* ---------------- turning a check on and off ---------------- */
async function setMode(mode) {
  if (!['off', 'uv', 'texel', 'poly'].includes(mode)) return state();
  const job = ++S.job; clearOver(); dropGeos(); S.mode = mode;
  if (mode === 'off') { teardown(); panel(); X.redraw(); X.emit('artist'); return state(); }
  const m = X.model(); if (!m) { S.mode = 'off'; panel(); return state(); }
  if (!S.root) {
    S.root = new THREE.Group(); S.root.name = 'Artist checks'; S.root.userData.ov = 1;
    S.root.updateMatrixWorld = function () { sync(); };   /* last child of the model's holder: runs after the model each drawn frame */
  }
  const holder = m.parent; if (S.root.parent !== holder) holder.add(S.root);
  if (mode !== 'uv' && (!S.stats || S.statsFor !== m || S.statsTex !== S.tex)) {
    S.busy = true; S.msg = 'Working it out…'; panel();
    if (S.statsFor !== m || S.statsTex !== S.tex) S.data.clear();
    const t0 = performance.now(); await analyse(job); if (job !== S.job) return state();
    summarise(); S.statsFor = m; S.statsTex = S.tex; S.ms = Math.round(performance.now() - t0); S.busy = false; S.msg = '';
  }
  if (mode === 'uv' && (!S.stats || S.statsFor !== m)) {   /* UV checker needs only the counts: parts without UVs */
    let noUV = 0, meshes = 0; m.traverse(o => { if (o.isMesh && !X.isOv(o)) { meshes++; if (!o.geometry.attributes.uv) noUV++; } }); S.uvInfo = { noUV, meshes };
  }
  if (S.checker) S.checker.repeat.set(S.tile, S.tile);
  panel(); X.redraw(); X.emit('artist'); return state();
}
function teardown() {
  S.job++; S.busy = false; clearOver(); dropGeos();
  if (S.root) { S.root.removeFromParent(); S.root = null; }
  Object.values(S.mats).forEach(m => m.dispose()); S.mats = {}; if (S.checker) { S.checker.dispose(); S.checker = null; }
}
function recolour() { if (S.mode === 'texel' || S.mode === 'poly') { summarise(); clearOver(); dropGeos(); X.redraw(); } panel(); }

/* ---------------- the panel (View → Game-artist checks) ---------------- */
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function legend(lo, mid, hi) { return `<div class="art-leg" aria-hidden="true"><i></i><span>${lo}</span><span>${mid}</span><span>${hi}</span></div>`; }
function panel() {
  const h = X.$('artBox'); if (!h) return;
  if (!X.model()) { h.innerHTML = '<p class="hint">Open a model to check it.</p>'; return; }
  const seg = `<div class="scnseg art-modes" role="radiogroup" aria-label="Check">${[['off', 'Off', 'Show the model normally'], ['uv', 'UV checker', 'A numbered checker pattern: stretched squares mean stretched UVs'], ['texel', 'Texel density', 'Texture pixels per metre of surface, against a target'], ['poly', 'Polycount', 'Where the triangles are: red is dense']].map(([v, t, tip]) => `<button data-v="${v}" role="radio" aria-checked="${S.mode === v}" class="${S.mode === v ? 'on' : ''}" title="${tip}">${t}</button>`).join('')}</div>`;
  let body = '';
  if (S.busy) body = `<p class="hint" id="artMsg">${S.msg}</p>`;
  else if (S.mode === 'uv') {
    const u = S.uvInfo || { noUV: 0, meshes: 0 };
    body = `<label class="row xp-row"><span>Squares</span><input type="range" id="artTile" min="1" max="32" step="1" value="${S.tile}" aria-label="How many squares across the UV space"><em class="xp-v">${S.tile}×${S.tile}</em></label>
      <p class="hint">Squares should look square and the same size everywhere. Stretched squares mean stretched UVs; mirrored letters mean flipped UVs.${u.noUV ? ` <b class="art-warn">${u.noUV} of ${u.meshes} parts have no UVs (magenta).</b>` : ''}</p>`;
  } else if (S.mode === 'texel' && S.stats) {
    const s = S.stats;
    body = `<div class="row xp-row"><span>Texture</span><div class="scnseg" id="artTex" role="radiogroup" aria-label="Texture size used">${TEX.map(v => `<button data-v="${v}" role="radio" aria-checked="${String(S.tex) === String(v)}" class="${String(S.tex) === String(v) ? 'on' : ''}" title="${v === 'own' ? 'Each part’s own base-colour map (2K if it has none)' : v + ' × ' + v + ' map on every part'}">${v === 'own' ? 'Own' : v >= 1024 ? v / 1024 + 'K' : v}</button>`).join('')}</div></div>
      <div class="row xp-row"><span>Target</span><div class="scnseg" id="artTgt" role="radiogroup" aria-label="Target pixels per metre">${TARGETS.map(v => `<button data-v="${v}" role="radio" aria-checked="${S.target === v}" class="${S.target === v ? 'on' : ''}" title="${v} pixels per metre (${(v / 100).toFixed(2)} per cm)">${v >= 1024 ? v / 1024 + 'K' : v}</button>`).join('')}</div></div>
      ${legend('¼×', 'target', '4×')}
      <dl class="art-stats"><dt>Typical</dt><dd id="artMed" title="Half the surface has more, half has less">${fmt(s.med)} px/m</dd><dt>Most of it</dt><dd>${fmt(s.p10)} – ${fmt(s.p90)} px/m</dd><dt>Near target</dt><dd>${Math.round(s.near * 100)}% of the surface</dd></dl>
      <p class="hint">Pixels per metre, taking 1 unit as 1 metre. Blue parts look blurry next to red ones.${s.noUV ? ` <b class="art-warn">${s.noUV} parts have no UVs (magenta).</b>` : ''}</p>`;
  } else if (S.mode === 'poly' && S.stats) {
    const s = S.stats;
    body = `${legend('sparse', '', 'dense')}
      <dl class="art-stats"><dt>Triangles</dt><dd id="artTris">${fmt(s.tris)}</dd><dt>Surface</dt><dd>${s.area >= 1 ? s.area.toFixed(1) : s.area.toPrecision(2)} m²</dd></dl>
      <div class="art-sub">Heaviest parts</div>
      <ol class="art-parts">${s.parts.map(p => `<li><span class="tname" title="${esc(p.name)}">${esc(p.name)}</span><em>${fmt(p.tris)}</em><i style="--w:${Math.max(2, Math.round(p.share * 100))}%"></i></li>`).join('')}</ol>
      <p class="hint">Red areas use many small triangles. Fine for close-ups; worth thinning if nobody will see them up close.</p>`;
  } else body = '<p class="hint">Checks a game artist runs before export. Nothing on the model changes.</p>';
  h.innerHTML = seg + body;
  h.querySelectorAll('.art-modes button').forEach(b => b.onclick = () => setMode(b.dataset.v));
  const t = h.querySelector('#artTile'); if (t) t.oninput = e => { S.tile = +e.target.value; save(); if (S.checker) S.checker.repeat.set(S.tile, S.tile); e.target.nextElementSibling.textContent = S.tile + '×' + S.tile; X.redrawView(); };
  h.querySelectorAll('#artTex button').forEach(b => b.onclick = () => { S.tex = b.dataset.v === 'own' ? 'own' : +b.dataset.v; save(); setMode('texel'); });
  h.querySelectorAll('#artTgt button').forEach(b => b.onclick = () => { S.target = +b.dataset.v; save(); recolour(); });
}
function state() {
  return { mode: S.mode, busy: S.busy, copies: S.over.size, visible: [...S.over.values()].filter(c => c.visible).length, tile: S.tile, tex: S.tex, target: S.target, ms: S.ms,
    stats: S.stats && { tris: S.stats.tris, med: Math.round(S.stats.med), p10: Math.round(S.stats.p10), p90: Math.round(S.stats.p90), near: +S.stats.near.toFixed(3), noUV: S.stats.noUV, meshes: S.stats.meshes, parts: S.stats.parts.map(p => [p.name, p.tris]) },
    uvInfo: S.uvInfo || null, attached: !!(S.root && S.root.parent), checker: !!S.checker };
}

export function mount(ctx) {
  X = ctx;
  X.on('model', () => { S.meshFor = null; teardown(); S.mode = 'off'; S.stats = null; S.statsFor = null; S.uvInfo = null; S.data.clear(); panel(); });
  panel();
  return {
    set: m => setMode(m), off: () => setMode('off'), state,
    target: v => { S.target = +v || 512; save(); recolour(); return state(); },
    texture: v => { S.tex = v === 'own' ? 'own' : +v; save(); return setMode(S.mode === 'texel' ? 'texel' : S.mode); },
    tile: v => { S.tile = Math.max(1, Math.min(32, +v | 0)); save(); if (S.checker) S.checker.repeat.set(S.tile, S.tile); X.redrawView(); panel(); return state(); },
    libiRun: async (args = {}) => { const d = document.querySelector('details.grp[data-g="artist"]'); if (d) d.open = true; const st = await setMode(args.mode || 'uv'); return { ok: true, text: st.mode === 'poly' ? `Polycount heatmap on: ${fmt(st.stats.tris)} triangles; red is dense.` : st.mode === 'texel' ? `Texel density on: typically ${fmt(st.stats.med)} px/m.` : 'UV checker on.' }; },
  };
}
