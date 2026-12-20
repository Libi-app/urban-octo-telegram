/* Libi feature module: Parts & exploded view (roadmap Phase 5 · Part 1, reworked in v14.21).

   The parts map
   - Every mesh is read once in a worker (workers/pieces.js). Combined meshes are split into their loose pieces (faces that share
     no welded vertex). Then every piece of the model is grouped into a tree of assemblies: pieces that sit together and stay
     compact join first (a tyre, its rim, brake and bolts), so the top of the tree is a handful of meaningful groups instead of
     a thousand shards.
   - The tree is shown in Scene → Parts and in View → Exploded view: about ten groups at the top, each opening into up to eight
     sub-parts, down to single pieces. Names come from the materials and mesh names inside each group.

   Showing parts
   - Nothing changes on the model. While parts are exploded, hidden, isolated or selected, the model is drawn through stand-in
     meshes, one per (mesh × shown part). They share the model's vertex data (only a list of which triangles belong to the part
     is new). The original meshes are moved to a layer that isn't drawn. With everything back to normal the stand-ins are removed.
   - Exploding moves only the shown parts' containers, so dragging the slider is cheap at any model size. Open a part in the tree
     and its sub-parts spread inside it.
   - Mesh check marks follow their part when the slider is let go, and each part shows its count of problems. */
import * as THREE from 'three';
let X = null;
const KM = 1.25, ROWS = 600, SAMPLES = 200000;
const P = { model: null, state: 'idle', prog: '', err: '', items: [], ents: new Map(), fixed: 0, N: 0, A: null, B: null, cost: null, box: null, tris: null, lo: null, hi: null, order: null, root: 0,
  dk: new Map(), par: new Map(), nm: new Map(), open: new Set(), cache: new WeakMap(), worker: null, seq: 0, wait: new Map(), busyP: null, mk: null, mkRes: null };
const V = { grp: null, conts: new Map(), orig: [], made: [], sig: '', front: null, hidden: new Set(), iso: null, sel: null, spread: 0, raf: 0, ghost: null, drag: false, marksT: 0, builds: 0 };

/* ---------------- reading the meshes ---------------- */
function ask(msg, transfer) {
  if (!P.worker) { P.worker = new Worker('workers/pieces.js'); P.worker.onmessage = e => { const f = P.wait.get(e.data.id); if (f) { P.wait.delete(e.data.id); f(e.data); } };
    P.worker.onerror = e => { X.logErr('parts worker', e.message || e); P.wait.forEach(f => f({ error: 'worker failed' })); P.wait.clear(); }; }
  return new Promise(res => { const id = ++P.seq; P.wait.set(id, res); P.worker.postMessage(Object.assign({ id }, msg), transfer); });
}
function arr3(a) {
  if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && a.count * 3 === a.array.length) return a.array.slice();
  const o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } return o;
}
async function piecesOf(m) {
  const g = m.geometry; if (P.cache.has(g)) return P.cache.get(g);
  const pos = arr3(g.attributes.position), idx = g.index ? Uint32Array.from(g.index.array.subarray(0, g.index.count)) : null;
  const groups = Array.isArray(m.material) && g.groups.length > 1 ? Int32Array.from(g.groups.flatMap(x => [x.start, x.count, x.materialIndex || 0])) : null;
  const tr = [pos.buffer]; if (idx) tr.push(idx.buffer); if (groups) tr.push(groups.buffer);
  const r = await ask({ type: 'pieces', pos, idx, groups }, tr);
  if (r.error) { X.logErr('parts', r.error); P.cache.set(g, null); return null; } P.cache.set(g, r.r); return r.r;
}
/* a readable name from a mesh or material name ('' when it is only numbers or a default) */
const clean = s => { if (!s) return ''; let t = String(s).replace(/\.(fbx|obj|glb|gltf|dae|3ds|max|blend)$/i, '').replace(/#\s*\d*/g, ' ').replace(/([._\s-]+\d+)+$/g, '').replace(/[_.]+/g, ' ')
  .replace(/\b(mat|mtl|material|materials|mesh|object|obj|node|geo|geometry|polysurface\d*|group|default|defaultmaterial|primitive|submesh|shape)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /^[\d\s-]+$/.test(t) || t.length < 2) return ''; return t[0].toUpperCase() + t.slice(1); };
const visibleChain = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

async function analyze() {
  const model = X.model(); if (!model) return;
  if (P.model === model && (P.state === 'ready' || P.state === 'busy')) return P.busyP;
  reset(); P.model = model; P.state = 'busy'; P.prog = 'Finding parts…'; P.t0 = performance.now(); drawAll();
  P.busyP = (async () => {
    try {
      model.updateMatrixWorld(true);
      const meshes = []; model.traverse(o => { if (o.isMesh && !X.isOv(o) && !(o.userData && o.userData.ov) && o.geometry && o.geometry.attributes.position && o.geometry.attributes.position.count) meshes.push(o); });
      const items = []; let fixed = 0, t0 = performance.now(); const c8 = new THREE.Vector3();
      for (let i = 0; i < meshes.length; i++) { const m = meshes[i];
        if (m.isSkinnedMesh || m.isInstancedMesh) { fixed++; continue; }   /* animated or instanced: left as they are */
        if (performance.now() - t0 > 120) { P.prog = `Finding parts: ${i + 1} of ${meshes.length} meshes`; drawAll(); t0 = performance.now(); }
        const r = await piecesOf(m); if (P.model !== X.model()) return; if (!r) continue;
        const e = { mesh: m, r, item0: items.length }; P.ents.set(m, e);
        const mats = Array.isArray(m.material) ? m.material : [m.material], mw = m.matrixWorld, mn = clean(m.name) || clean(m.parent && m.parent !== model ? m.parent.name : '');
        for (let p = 0; p < r.n; p++) {
          const b = new Float32Array(6).fill(Infinity); b[3] = b[4] = b[5] = -Infinity;
          for (let k = 0; k < 8; k++) { c8.set(r.box[p * 6 + (k & 1 ? 3 : 0)], r.box[p * 6 + 1 + (k & 2 ? 3 : 0)], r.box[p * 6 + 2 + (k & 4 ? 3 : 0)]).applyMatrix4(mw);
            b[0] = Math.min(b[0], c8.x); b[1] = Math.min(b[1], c8.y); b[2] = Math.min(b[2], c8.z); b[3] = Math.max(b[3], c8.x); b[4] = Math.max(b[4], c8.y); b[5] = Math.max(b[5], c8.z); }
          const ns = r.soff[p + 1] - r.soff[p], s = new Float32Array(ns * 3); for (let k = 0; k < ns; k++) { c8.fromArray(r.samp, (r.soff[p] + k) * 3).applyMatrix4(mw); c8.toArray(s, k * 3); }
          if (!isFinite(b[0])) { b.fill(0); }
          const mat = mats[r.mat[p] >= 0 ? r.mat[p] : 0] || mats[0];
          items.push({ e, p, tris: r.tris[p], box: b, samp: s, meshName: mn, matName: clean(mat && mat.name) });
        }
      }
      P.items = items; P.fixed = fixed; const N = P.N = items.length;
      if (!N) { P.state = 'ready'; P.root = -1; return; }
      P.prog = `Grouping ${X.fmtN(N)} pieces…`; drawAll();
      /* every piece's sample points, thinned evenly if there are more than SAMPLES in all (each piece keeps at least 12) */
      let tot = 0; items.forEach(it => { tot += it.samp.length / 3; }); const keep = Math.min(1, SAMPLES / Math.max(1, tot));
      const cnt = items.map(it => { const c = it.samp.length / 3; return Math.min(c, Math.max(12, Math.round(c * keep))); }), soff = new Uint32Array(N + 1); cnt.forEach((c, i) => { soff[i + 1] = soff[i] + c; });
      const box = new Float32Array(N * 6), samp = new Float32Array(soff[N] * 3);
      items.forEach((it, i) => { box.set(it.box, i * 6); const c = it.samp.length / 3, k = cnt[i]; for (let j = 0; j < k; j++) { const src = Math.floor((j + 0.5) * c / k); samp[(soff[i] + j) * 3] = it.samp[src * 3]; samp[(soff[i] + j) * 3 + 1] = it.samp[src * 3 + 1]; samp[(soff[i] + j) * 3 + 2] = it.samp[src * 3 + 2]; } it.samp = null; });
      const tg = performance.now(), res = await ask({ type: 'cluster', box, samp, soff }, [box.buffer, samp.buffer, soff.buffer]); if (P.model !== X.model()) return;
      if (res.error) throw new Error(res.error);
      buildTree(res.r.merges, res.r.cost); adjLoad();
      P.state = 'ready'; P.ms = { all: Math.round(performance.now() - P.t0), group: Math.round(performance.now() - tg) };
    } catch (e) { P.state = 'error'; P.err = String(e.message || e); X.logErr('parts', e); }
    finally { P.busyP = null; if (P.model === X.model()) { sync(); drawAll(); } }
  })();
  return P.busyP;
}
function buildTree(M, C) {
  const N = P.N, K = C.length, T = N + Math.max(K, 0);
  let A = new Int32Array(T).fill(-1), B = new Int32Array(T).fill(-1), cost = Array.from(C);
  for (let k = 0; k < K; k++) { A[N + k] = M[k * 2]; B[N + k] = M[k * 2 + 1]; }
  /* if anything was left unjoined, join the leftovers at the top */
  const hasPar = new Uint8Array(T); for (let t = N; t < T; t++) { hasPar[A[t]] = 1; hasPar[B[t]] = 1; }
  const roots = []; for (let t = 0; t < T; t++) if (!hasPar[t]) roots.push(t);
  let all = T; if (roots.length > 1) { const extra = roots.length - 1, A2 = new Int32Array(T + extra), B2 = new Int32Array(T + extra); A2.set(A); B2.set(B);
    let cur = roots[0]; for (let i = 1; i < roots.length; i++) { A2[all] = cur; B2[all] = roots[i]; cost.push(1e9); cur = all++; } A = A2; B = B2; }
  P.A = A; P.B = B; P.cost = Float64Array.from(cost); P.root = all - 1;
  const box = P.box = new Float64Array(all * 6), tris = P.tris = new Float64Array(all);
  P.items.forEach((it, i) => { box.set(it.box, i * 6); tris[i] = it.tris; });
  for (let t = N; t < all; t++) { const a = A[t], b = B[t]; tris[t] = tris[a] + tris[b]; for (let k = 0; k < 3; k++) { box[t * 6 + k] = Math.min(box[a * 6 + k], box[b * 6 + k]); box[t * 6 + 3 + k] = Math.max(box[a * 6 + 3 + k], box[b * 6 + 3 + k]); } }
  /* leaves in tree order: each node covers one run of this list */
  const order = P.order = new Int32Array(N), lo = P.lo = new Int32Array(all), hi = P.hi = new Int32Array(all); let at = 0;
  const st = [[P.root, 0]]; while (st.length) { const top = st[st.length - 1], n = top[0];
    if (n < N) { lo[n] = at; order[at++] = n; hi[n] = at; st.pop(); continue; }
    if (top[1] === 0) { lo[n] = at; top[1] = 1; st.push([A[n], 0]); } else if (top[1] === 1) { top[1] = 2; st.push([B[n], 0]); } else { hi[n] = at; st.pop(); } }
  P.nm.set(P.root, (X.asset() && X.asset().name) || 'Model');
}

/* ---------------- the tree as shown ---------------- */
function dkids(n) {
  if (P.dk.has(n)) return P.dk.get(n);
  let L = [];
  if (n >= P.N) { L = [n]; const cap = n === P.root ? 10 : 8;
    while (L.length < cap) { let bi = -1, bc = -Infinity; for (let i = 0; i < L.length; i++) { const x = L[i]; if (x >= P.N && P.cost[x - P.N] > bc) { bc = P.cost[x - P.N]; bi = i; } }
      if (bi < 0 || (bc <= 1e-9 && L.length >= 2)) break; const x = L[bi]; L.splice(bi, 1, P.A[x], P.B[x]); }
    L.sort((a, b) => P.tris[b] - P.tris[a]); }
  P.dk.set(n, L); L.forEach(c => P.par.set(c, n));
  const raw = L.map(label), seen = new Map(); raw.forEach(s => seen.set(s, (seen.get(s) || 0) + 1)); const num = new Map();
  L.forEach((c, i) => { const s = raw[i]; if (seen.get(s) > 1) { const k = (num.get(s) || 0) + 1; num.set(s, k); P.nm.set(c, `${s} ${k}`); } else P.nm.set(c, s); });
  return L;
}
function label(n) {
  if (n < P.N) { const it = P.items[n]; return it.meshName || it.matName || 'Piece'; }
  const t = new Map(); let tot = 0;
  for (let i = P.lo[n]; i < P.hi[n]; i++) { const it = P.items[P.order[i]], w = it.tris + 1; tot += w; const k = it.matName || it.meshName; if (k) t.set(k, (t.get(k) || 0) + w); }
  const s = [...t.entries()].sort((a, b) => b[1] - a[1]); if (!s.length) return 'Part';
  if (s.length === 1 || s[0][1] >= 0.6 * tot) return s[0][0];
  return `${s[0][0]} & ${s[1][0]}${s.length > 2 ? ' …' : ''}`;
}
const nameOf = n => P.nm.get(n) || label(n);
const kidsOf = n => P.state === 'ready' && n >= 0 ? dkids(n) : [];
/* v14.23 — how the model comes apart, CAD style (like an exploded view in SOLIDWORKS, already sorted into assemblies):
   - the part tree is exploded XS.detail levels deep below the exploded root (the whole model, or the part selected in Scene → Parts);
   - in each assembly the biggest part (its base: body shell, crankcase, rim) stays put and the others move out of it;
   - style 'axes': each moves along the model's X, Y or Z, out through the nearest face of the base; parts inside the base lift out
     upwards (or take the clearly shorter way out); parts going the same way queue one behind another so they never overlap;
     style 'out': straight away from the base's centre (radial, like an engine's cylinders);
   - every move is measured: at full spread the part clears its base, and the part ahead of it, by a gap;
   - assembly order: the slider moves the big assemblies first, then their sub-parts follow. */
const XS = { style: (() => { try { return localStorage.getItem('xp.style') === 'out' ? 'out' : 'axes'; } catch { return 'axes'; } })(),
  detail: (() => { try { const d = +localStorage.getItem('xp.detail'); return d >= 1 && d <= 4 ? d : 3; } catch { return 3; } })(), scope: 'all', lay: null, key: '',
  guides: (() => { try { return localStorage.getItem('xp.guides') !== '0'; } catch { return true; } })(),
  adj: new Map(), adjV: 0, pick: null };   /* v14.26: per-part adjustments { dir: 'x+'…'z-' | null (auto), k: distance × } and the part picked to adjust */
const DIRS = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'], dirAxis = d => ({ ax: 'xyz'.indexOf(d[0]), sg: d[1] === '+' ? 1 : -1 });
function adjKey() { const a = X.asset && X.asset(); return a && a.id ? 'xp.adj.' + a.id : null; }
function adjLoad() {
  XS.adj = new Map(); XS.adjV++; const k = adjKey(); if (!k) return;
  try { const o = JSON.parse(localStorage.getItem(k) || '{}'); for (const [n, v] of Object.entries(o)) { const id = +n; if (!(id >= 0 && id < P.lo.length) || v.p !== P.hi[id] - P.lo[id]) continue;   /* skip anything that no longer matches */
    XS.adj.set(id, { dir: DIRS.includes(v.d) ? v.d : null, k: Math.max(0, Math.min(4, +v.k || 1)) }); } } catch {}
}
function adjSave() { const k = adjKey(); if (!k) return; const o = {}; XS.adj.forEach((v, n) => { if (v.dir || v.k !== 1) o[n] = { d: v.dir, k: +v.k.toFixed(3), p: P.hi[n] - P.lo[n] }; });
  try { if (Object.keys(o).length) localStorage.setItem(k, JSON.stringify(o)); else localStorage.removeItem(k); } catch {} }
function setAdj(n, patch, save = true) { const cur = XS.adj.get(n) || { dir: null, k: 1 }; const v = { ...cur, ...patch }; if (!v.dir && Math.abs(v.k - 1) < 1e-6) XS.adj.delete(n); else XS.adj.set(n, v); XS.adjV++; XS.key = ''; if (save) adjSave(); }
/* v14.24: a selected part is what explodes. It stays exactly where it is (its own base holds still) and the rest of the model is
   hidden while it's exploded, so the part being studied never moves away. With nothing selected the whole model explodes. */
const xroot = () => V.sel !== null ? V.sel : P.root;
const holds = (a, b) => P.lo[a] <= P.lo[b] && P.hi[b] <= P.hi[a];   /* a's part of the tree holds b */
const detailCap = () => X.quality() === 'light' ? Math.min(XS.detail, 2) : XS.detail;
function frontier(exploding = V.spread > 0) {
  const F = []; if (P.root < 0) return F; const R = xroot(), cap = detailCap();
  const walk = (n, d) => {   /* d: levels below the exploded root, or -1 outside it */
    const k = dkids(n), inR = d >= 0, onPath = !inR && n !== R && holds(n, R);
    if (k.length && (n === P.root || P.open.has(n) || onPath || (inR && exploding && d < cap))) k.forEach(c => walk(c, inR ? d + 1 : c === R ? 0 : -1)); else F.push(n); };
  walk(P.root, P.root === R ? 0 : -1); return F;
}
const bx = (n, k) => P.box[n * 6 + k];
const vol = n => Math.max(1e-12, (bx(n, 3) - bx(n, 0)) * (bx(n, 4) - bx(n, 1)) * (bx(n, 5) - bx(n, 2))) + P.tris[n] * 1e-12;
const dia = n => Math.hypot(bx(n, 3) - bx(n, 0), bx(n, 4) - bx(n, 1), bx(n, 5) - bx(n, 2));
/* where each shown part goes at full spread, relative to its assembly (computed once per tree shape, style and root) */
function layout(F = V.front || []) {
  const R = xroot(), key = `${XS.style}|${R}|${XS.adjV}|${F.join(',')}`;
  if (XS.key === key && XS.lay) return XS.lay;
  const rel = new Map(), lvl = new Map(), bases = new Set(); let L = 0; const fset = new Set(F);
  const visit = (n, d) => {
    if (fset.has(n)) return; const k = dkids(n); if (k.length < 2 || !F.some(f => f !== n && holds(n, f))) return;
    let base = k[0]; for (const c of k) if (vol(c) > vol(base)) base = c; bases.add(base);
    const D = dia(n) || 1, gapOf = c => 0.04 * D + 0.15 * dia(c), cn = centre(n), cr = centre(P.root);   /* drawing-like spacing: close, never touching */
    if (XS.style === 'out') {
      const cb = centre(base), hb = [0, 1, 2].map(a => (bx(base, a + 3) - bx(base, a)) / 2);
      for (const c of k) { if (c === base) continue; const cc = centre(c), dir = cc.clone().sub(cb), ad = XS.adj.get(c); if (dir.lengthSq() < (D * 1e-4) ** 2) dir.set(0, 1, 0); dir.normalize();
        if (ad && ad.dir) { const { ax, sg } = dirAxis(ad.dir); dir.set(0, 0, 0).setComponent(ax, sg); }   /* chosen by hand */
        const da = [Math.abs(dir.x), Math.abs(dir.y), Math.abs(dir.z)], hc = [0, 1, 2].map(a => (bx(c, a + 3) - bx(c, a)) / 2);
        const supB = cb.dot(dir) + hb[0] * da[0] + hb[1] * da[1] + hb[2] * da[2], infC = cc.dot(dir) - hc[0] * da[0] - hc[1] * da[1] - hc[2] * da[2];
        rel.set(c, dir.multiplyScalar(Math.max(0, supB - infC) + gapOf(c))); }
    } else {
      const lanes = new Map();
      for (const c of k) { if (c === base) continue;
        const cc = centre(c), cb = centre(base), inside = [0, 1, 2].every(a => cc.getComponent(a) > bx(base, a) && cc.getComponent(a) < bx(base, a + 3));
        let ax = 1, sg = 1;
        /* v14.25.2: a part inside leaves through the side it sits nearest to (relative to its base's centre, in units of the base's
           half-size), so the model opens out along all of X, Y and Z instead of piling up above it. Only parts sitting dead in the
           middle (within 15% of the centre on every axis) take the shortest way out, preferring outwards from the model, then up. */
        let rmax = 0; if (inside) for (let a = 0; a < 3; a++) { const h = Math.max((bx(base, a + 3) - bx(base, a)) / 2, D * 1e-3), r = (cc.getComponent(a) - cb.getComponent(a)) / h; if (Math.abs(r) > rmax) { rmax = Math.abs(r); ax = a; sg = r >= 0 ? 1 : -1; } }
        if (inside && rmax >= 0.15) { /* chosen above */ }
        else if (inside) { let best = Infinity;   /* the shortest way out, preferring up */
          for (let a = 0; a < 3; a++) for (const g of [1, -1]) { const out = g > 0 ? bx(base, a + 3) - bx(c, a) : bx(c, a + 3) - bx(base, a), off = (cn.getComponent(a) - cr.getComponent(a)) * g;
            /* prefer the side that faces away from the model's centre (a rim leaves its tyre outwards, not into the car), then up */
            const w = out * (off > dia(P.root) * 0.02 ? 0.6 : 1) * (a === 1 ? (g > 0 ? 0.55 : 2.5) : 1); if (w < best) { best = w; ax = a; sg = g; } } }   /* parts inside lift out of the top, as in a drawing; never down through the floor */
        else { let best = -1; for (let a = 0; a < 3; a++) { const h = Math.max((bx(base, a + 3) - bx(base, a)) / 2, D * 1e-3), r = Math.abs(cc.getComponent(a) - cb.getComponent(a)) / h; if (r > best) { best = r; ax = a; sg = cc.getComponent(a) >= cb.getComponent(a) ? 1 : -1; } } }
        { const ad = XS.adj.get(c); if (ad && ad.dir) ({ ax, sg } = dirAxis(ad.dir)); }   /* a direction chosen by hand wins */
        const key2 = ax * 2 + (sg > 0 ? 0 : 1); if (!lanes.has(key2)) lanes.set(key2, []); lanes.get(key2).push(c); }
      lanes.forEach((L2, key2) => { const ax = key2 >> 1, sg = key2 & 1 ? -1 : 1, lo = n2 => sg > 0 ? bx(n2, ax) : -bx(n2, ax + 3), hi = n2 => sg > 0 ? bx(n2, ax + 3) : -bx(n2, ax);
        L2.sort((a, b) => lo(a) - lo(b)); const placed = [];
        for (const c of L2) {
          let need = hi(base) - lo(c) + gapOf(c);   /* clear the base */
          for (const [p, dp] of placed) { const cross = [0, 1, 2].filter(a => a !== ax).every(a => bx(c, a) < bx(p, a + 3) && bx(p, a) < bx(c, a + 3)); if (cross) need = Math.max(need, hi(p) + dp - lo(c) + gapOf(c)); }   /* and whatever is ahead of it in the same lane */
          need = Math.max(need, 0); placed.push([c, need]); const v = new THREE.Vector3(); v.setComponent(ax, sg * need); rel.set(c, v); } });
    }
    rel.set(base, new THREE.Vector3());
    for (const c of k) { const ad = XS.adj.get(c); if (ad && c !== base && rel.has(c)) rel.get(c).multiplyScalar(ad.k); }   /* distance set by hand (drag or slider) */
    k.forEach(c => { lvl.set(c, d + 1); L = Math.max(L, d + 1); visit(c, d + 1); });
  };
  visit(R, 0);
  XS.lay = { R, rel, lvl, bases, L: Math.max(1, L) }; XS.key = key; return XS.lay;
}
/* the part a tap or drag works on: the part itself, or, if it's the main part of its assembly (which stays), that assembly */
function movable(n) { const lay = layout(); let x = n; while (x !== undefined && x !== lay.R && (lay.bases.has(x) || !lay.rel.has(x))) x = P.par.get(x); return x === undefined || x === lay.R ? null : x; }
/* how far along its move a part at level l is, for the slider's value: level 1 starts first, deeper levels follow and all arrive at 1 */
function stage(l, L) { const s = V.spread, k = 0.6, t = Math.max(0, Math.min(1, s * (1 + k * (L - 1)) - k * (l - 1))); return t * t * (3 - 2 * t); }
function offsetOf(n, lay = layout(), full = false) {
  const v = new THREE.Vector3(); if (!full && V.spread <= 0) return v;
  for (let x = n; x !== undefined && x !== lay.R; x = P.par.get(x)) { if (x === P.root) return new THREE.Vector3(); const r = lay.rel.get(x); if (r) v.addScaledVector(r, full ? 1 : stage(lay.lvl.get(x) || 1, lay.L)); }
  return v;
}
/* the box the selected part (or the model) fills once fully exploded: the camera frames this once, so dragging never leaves the view */
function fullExtent(n) {
  const F = frontier(true), lay = layout(F), b = new THREE.Box3(), t = new THREE.Box3();
  for (const f of F) { if (!within(f, n)) continue; const o = offsetOf(f, lay, true); t.min.set(bx(f, 0), bx(f, 1), bx(f, 2)).add(o); t.max.set(bx(f, 3), bx(f, 4), bx(f, 5)).add(o); b.union(t); }
  XS.key = ''; return b.isEmpty() ? null : b;
}
function within(n, anc) { for (let x = n; x !== undefined; x = P.par.get(x)) { if (x === anc) return true; if (x === P.root) break; } return n === anc; }
const centre = n => new THREE.Vector3((P.box[n * 6] + P.box[n * 6 + 3]) / 2, (P.box[n * 6 + 1] + P.box[n * 6 + 4]) / 2, (P.box[n * 6 + 2] + P.box[n * 6 + 5]) / 2);
function offsets() { return offsetOf; }

/* ---------------- stand-in meshes ---------------- */
const needed = () => P.state === 'ready' && P.root >= 0 && (V.spread > 0 || V.hidden.size > 0 || V.iso !== null || V.sel !== null);
function sync() {
  if (!needed()) { if (V.grp) drop(); X.redraw(); return; }
  const F = frontier(), sig = F.join(','); if (!V.grp || sig !== V.sig) build(F);
  place(); look(); X.redraw();
}
function build(F) {
  drop(); X.clearSel();
  const g = new THREE.Group(); g.name = 'libi-parts'; const fi = new Int32Array(P.N).fill(-1);
  F.forEach((f, k) => { for (let i = P.lo[f]; i < P.hi[f]; i++) fi[P.order[i]] = k; const c = new THREE.Group(); c.userData.node = f; g.add(c); V.conts.set(f, c); });
  P.model.updateMatrixWorld(true);
  P.ents.forEach(e => {
    const m = e.mesh, r = e.r; if (!visibleChain(m) || !m.layers.isEnabled(0)) return;
    const pf = new Int32Array(r.n); let one = true; for (let p = 0; p < r.n; p++) { pf[p] = fi[e.item0 + p]; if (pf[p] !== pf[0]) one = false; }
    if (one) add(V.conts.get(F[pf[0]]), m, m.geometry, false);
    else {
      const g0 = m.geometry, T = r.tri.length, ix = g0.index, multi = Array.isArray(m.material) && g0.groups.length > 1, tm = multi ? new Uint8Array(T) : null;
      if (multi) g0.groups.forEach(gr => { const s = gr.start / 3 | 0, c = gr.count / 3 | 0; for (let t = s; t < Math.min(T, s + c); t++) tm[t] = Math.min(255, gr.materialIndex || 0); });
      const per = new Map(); for (let t = 0; t < T; t++) { const k = pf[r.tri[t]] * 256 + (tm ? tm[t] : 0); let L = per.get(k); if (!L) per.set(k, L = []); L.push(t); }
      const byF = new Map(); per.forEach((L, k) => { const f = Math.floor(k / 256); let a = byF.get(f); if (!a) byF.set(f, a = []); a.push([k % 256, L]); });
      if (!g0.boundingSphere) g0.computeBoundingSphere(); if (!g0.boundingBox) g0.computeBoundingBox();
      byF.forEach((parts, f) => { parts.sort((a, b) => a[0] - b[0]); let n = 0; parts.forEach(([, L]) => { n += L.length; });
        const idx = new Uint32Array(n * 3), geo = new THREE.BufferGeometry(); let o = 0;
        parts.forEach(([mi, L]) => { const s = o; for (const t of L) for (let k = 0; k < 3; k++) idx[o++] = ix ? ix.getX(t * 3 + k) : t * 3 + k; if (multi) geo.addGroup(s, o - s, mi); });
        for (const k in g0.attributes) geo.setAttribute(k, g0.attributes[k]); geo.setIndex(new THREE.BufferAttribute(idx, 1));
        geo.boundingSphere = g0.boundingSphere.clone(); geo.boundingBox = g0.boundingBox.clone(); geo.name = (g0.name || 'part') + ' (part)';
        add(V.conts.get(F[f]), m, geo, true); });
    }
    m.layers.disable(0); m.layers.enable(3); V.orig.push(m);   /* the original stays in the model, just not drawn */
  });
  g.userData.libiStandins = true;   /* v14.27: Section cut moves this group into its clipping group, so it may not be a child of the scene */
  X.scene.add(g); V.grp = g; V.sig = F.join(','); V.front = F; V.builds++;
}
function add(c, m, geo, made) {
  const px = new THREE.Mesh(geo, m.material); px.matrixAutoUpdate = false; px.matrix.copy(m.matrixWorld);
  px.castShadow = m.castShadow; px.receiveShadow = m.receiveShadow; px.renderOrder = m.renderOrder; px.frustumCulled = m.frustumCulled;
  px.userData.libiPart = c.userData.node; px.userData.libiSrc = m; px.userData.mat = m.material; px.name = m.name; c.add(px); if (made) V.made.push(geo);
}
function drop() {
  bpDrop();
  if (V.grp) { V.grp.removeFromParent(); V.grp = null; } V.conts.clear(); V.sig = ''; V.front = null;
  V.made.forEach(g => { for (const k of Object.keys(g.attributes)) g.deleteAttribute(k); g.dispose(); }); V.made = [];   /* frees only our triangle lists, never the model's data */
  V.orig.forEach(m => { m.layers.disable(3); m.layers.enable(0); }); V.orig = [];
}
function place() { V.conts.forEach((c, f) => { c.position.copy(offsetOf(f)); }); if (V.bp) { bpTrails(); posLabels(); } }
function look() {
  if (!V.ghost) V.ghost = new THREE.MeshBasicMaterial({ color: 0xa9bfd6, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  V.conts.forEach((c, f) => {
    let vis = true; for (let x = f; x !== undefined; x = P.par.get(x)) { if (V.hidden.has(x)) { vis = false; break; } if (x === P.root) break; }
    if (V.iso !== null && !within(f, V.iso)) vis = false;
    const inSel = V.sel === null || within(f, V.sel);
    if (!inSel && V.spread > 0) vis = false;   /* exploding a selected part: only that part is shown */
    c.visible = vis; const gh = !inSel;
    c.children.forEach(px => { if (!px.isMesh) return; px.material = gh ? V.ghost : px.userData.mat; px.castShadow = !gh && (px.userData.cast ?? (px.userData.cast = px.castShadow)); px.renderOrder = gh ? 2 : 0; });
  });
  bpScene();
}
/* ---------------- guides (v14.25) ----------------
   The exploded-drawing conventions, on the model's own materials: dashed lines from each part back to where it belongs, and
   numbered callouts that match the parts list in View → Exploded view. (v14.24's navy blueprint colouring is gone: it hid the
   textures; the layout is what makes it read like a drawing.) */
const bpOn = () => XS.guides && V.spread > 0 && !!V.grp;
function bpMat() {
  if (!V.bp) V.bp = { trail: new THREE.LineDashedMaterial({ color: 0xc9d3e3, dashSize: 1, gapSize: 0.6, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false })   /* quiet, and hidden behind parts like everything else */, trails: null };
  return V.bp;
}
function bpScene() { if (!bpOn() && !V.bp) return; bpMat(); bpTrails(); bpLabels(); }
function bpTrails() {
  const B = V.bp; if (!B) return; const on = bpOn();
  if (!on) { if (B.trails) B.trails.visible = false; return; }
  const F = V.front || [], pts = [];
  for (const f of F) { const c = V.conts.get(f); if (!c || !c.visible || c.position.lengthSq() < 1e-12) continue; const a = centre(f); pts.push(a.x, a.y, a.z, a.x + c.position.x, a.y + c.position.y, a.z + c.position.z); }
  if (!B.trails || B.trails.parent !== V.grp) { const g = new THREE.BufferGeometry(); B.trails = new THREE.LineSegments(g, B.trail); B.trails.frustumCulled = false; B.trails.raycast = () => {}; B.trails.renderOrder = 997; V.grp.add(B.trails); }
  const g = B.trails.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); B.trails.computeLineDistances(); B.trails.visible = pts.length > 0;
  const D = dia(xroot()) || 1; B.trail.dashSize = D * 0.012; B.trail.gapSize = D * 0.008;
}
/* numbered callouts on the exploded part's own parts, matching the list in the panel */
function bpCallouts() { if (!bpOn()) return []; const R = xroot(); return dkids(R).filter(c => { const k = V.conts.get(c); return !k || k.visible; }).slice(0, 12); }
function bpLabels() {
  let host = document.getElementById('xpLabels'); const list = bpCallouts();
  if (!list.length) { if (host) host.textContent = ''; return; }
  if (!host) { const stage = (X.renderer && X.renderer.domElement && X.renderer.domElement.parentElement) || document.getElementById('stage'); if (!stage) return; host = X.h('div', { id: 'xpLabels', class: 'xp-labels' }); stage.append(host); }
  if (host.childElementCount !== list.length || host.dataset.sig !== list.join(',')) { host.textContent = ''; host.dataset.sig = list.join(',');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'xp-lead'); host.append(svg);
    list.forEach((c, i) => { const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'), dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.setAttribute('r', '2.5'); ln.dataset.node = dot.dataset.node = c; svg.append(ln, dot);
      host.append(X.h('button', { class: 'xp-call', title: nameOf(c) + ' — pick it to adjust', 'data-node': c, text: String(i + 1), onclick: () => pickPart(c) })); }); }
  host.querySelectorAll('.xp-call').forEach(b => b.classList.toggle('on', +b.dataset.node === XS.pick));
  posLabels();
}
/* v14.26 leader lines: each number sits a little out from its part (away from the middle of the exploded view, on screen), with a
   thin line and a dot leading to the part, like the callouts in a parts manual */
function posLabels() {
  const host = document.getElementById('xpLabels'); if (!host || !host.childElementCount) return; const cv = X.renderer && X.renderer.domElement; if (!cv) return;
  const r = cv.getBoundingClientRect(), hr = host.getBoundingClientRect(), lay = layout(), R = xroot();
  const toPx = v => { const p = v.clone().project(X.camera); return { x: (p.x + 1) / 2 * r.width + r.left - hr.left, y: (1 - p.y) / 2 * r.height + r.top - hr.top, z: p.z, ok: p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 }; };
  const mid = toPx(centre(R).add(offsetOf(R, lay))), lines = new Map(); host.querySelectorAll('.xp-lead [data-node]').forEach(e => { const n = +e.dataset.node; if (!lines.has(n)) lines.set(n, []); lines.get(n).push(e); });
  const LEAD = 56;
  host.querySelectorAll('.xp-call').forEach(el => { const n = +el.dataset.node, a = toPx(centre(n).add(offsetOf(n, lay))); let ux = a.x - mid.x, uy = a.y - mid.y; const l = Math.hypot(ux, uy); if (l < 1) { ux = 0; uy = -1; } else { ux /= l; uy /= l; }
    const cx = Math.max(12, Math.min(hr.width - 12, a.x + ux * LEAD)), cy = Math.max(12, Math.min(hr.height - 12, a.y + uy * LEAD)), vis = a.ok;
    el.style.display = vis ? '' : 'none'; el.style.transform = `translate(${cx - 11}px, ${cy - 11}px)`;
    const [ln, dot] = lines.get(n) || []; if (ln) { ln.setAttribute('x1', cx); ln.setAttribute('y1', cy); ln.setAttribute('x2', a.x); ln.setAttribute('y2', a.y); ln.style.display = vis ? '' : 'none'; ln.classList.toggle('on', n === XS.pick); }
    if (dot) { dot.setAttribute('cx', a.x); dot.setAttribute('cy', a.y); dot.style.display = vis ? '' : 'none'; dot.classList.toggle('on', n === XS.pick); } });
}
/* picking a part to adjust (a number, a row in the panel, or a tap on the part) */
function pickPart(n) { XS.pick = n === null || XS.pick === n ? null : n; look(); X.redrawView(); drawAll(); const host = document.getElementById('xpLabels'); if (host) host.querySelectorAll('.xp-call').forEach(b => b.classList.toggle('on', +b.dataset.node === XS.pick)); posLabels(); }
/* dragging a part in the view along its line changes how far it comes out (Spread decides how much of that is shown) */
const DR = { on: false, n: null, k0: 1, sx: 0, sy: 0, dir: null, len: 1, moved: false, ray: null };
function hitPart(e) {
  if (!V.grp || V.spread <= 0) return null; const cv = X.renderer.domElement, r = cv.getBoundingClientRect();
  if (!DR.ray) DR.ray = new THREE.Raycaster(); DR.ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), X.camera);
  const hit = DR.ray.intersectObject(V.grp, true).find(x => x.object.isMesh && x.object.parent && x.object.parent.visible && x.object.material !== V.ghost); return hit ? hit.object.userData.libiPart : null;
}
function dragStart(e) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; const f = hitPart(e); if (f === null || f === undefined) return;
  const n = movable(f); if (n === null) return;   /* the main part stays; let the camera turn instead */
  e.stopPropagation(); e.preventDefault();
  const lay = layout(), rl = lay.rel.get(n), st = stage(lay.lvl.get(n) || 1, lay.L), cur = (XS.adj.get(n) || { k: 1 }).k, unit = rl.clone().divideScalar(cur || 1).multiplyScalar(st);
  const c0 = centre(n).add(offsetOf(n, lay)), cv = X.renderer.domElement, r = cv.getBoundingClientRect(), pr = v => { const p = v.clone().project(X.camera); return [(p.x + 1) / 2 * r.width, (1 - p.y) / 2 * r.height]; };
  const a = pr(c0), b = pr(c0.clone().add(unit)); let dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); if (len < 3) { dx = 0; dy = -1; len = 120; } else { dx /= len; dy /= len; }
  Object.assign(DR, { on: true, n, k0: cur, sx: e.clientX, sy: e.clientY, dir: [dx, dy], len, moved: false });
  if (X.controls) X.controls.enabled = false; try { cv.setPointerCapture(e.pointerId); } catch {} cv.style.cursor = 'grabbing';
}
function dragMove(e) {
  const cv = X.renderer && X.renderer.domElement; if (!cv) return;
  if (!DR.on) { if (V.grp && V.spread > 0 && e.buttons === 0) { const f = hitPart(e); cv.style.cursor = f !== null && f !== undefined && movable(f) !== null ? 'grab' : ''; } return; }
  const mx = e.clientX - DR.sx, my = e.clientY - DR.sy; if (!DR.moved && Math.hypot(mx, my) < 4) return; DR.moved = true;
  const k = Math.max(0, Math.min(4, DR.k0 + (mx * DR.dir[0] + my * DR.dir[1]) / DR.len));
  setAdj(DR.n, { k }, false); XS.pick = DR.n; place(); X.redrawView(); posLabels(); e.stopPropagation();
}
function dragEnd(e) {
  if (!DR.on) return; const cv = X.renderer.domElement; DR.on = false; cv.style.cursor = ''; if (X.controls) X.controls.enabled = true; try { cv.releasePointerCapture(e.pointerId); } catch {}
  if (DR.moved) { adjSave(); sync(); marksSoon(0); } else pickPart(DR.n === XS.pick ? null : DR.n);
  drawAll(); e.stopPropagation();
}
function bpDrop() { const B = V.bp; if (!B) return; if (B.trails) { B.trails.geometry.dispose(); B.trails = null; } const host = document.getElementById('xpLabels'); if (host) host.textContent = ''; }
function reset() { drop(); P.model = null; P.state = 'idle'; P.items = []; P.ents = new Map(); P.N = 0; P.root = -1; P.dk = new Map(); P.par = new Map(); P.nm = new Map(); P.open = new Set(); P.mk = null; P.mkRes = null;
  V.hidden = new Set(); V.iso = null; V.sel = null; V.spread = 0; XS.pick = null; XS.adj = new Map(); XS.adjV++; }

/* ---------------- Mesh check together ---------------- */
const KINDS = { ngon: 'face', open: 'edge', nonman: 'edge', nmv: 'vert', flipped: 'face', degen: 'face', dup: 'vert', loose: 'vert', uvZero: 'face' };
function problems() {   /* per shown node: number of Mesh check problems inside it (null when Mesh check hasn't run) */
  const a = X.feature('meshcheck'), R = a && a.state ? a.state().res : null; if (!R || P.state !== 'ready') return null;
  if (P.mkRes === R && P.mk) return P.mk;
  const per = new Float64Array(P.N);
  for (const x of R.list) { const e = P.ents.get(x.mesh); if (!e || !x.r) continue; const r = e.r;
    for (const t in KINDS) { const ids = x.r[t]; if (!ids || !ids.length) continue; const k = KINDS[t];
      if (k === 'face') ids.forEach(f => { per[e.item0 + r.tri[f]]++; });
      else if (k === 'edge') for (let j = 0; j < ids.length; j += 2) { const p = r.vert[ids[j]]; if (p >= 0) per[e.item0 + p]++; }
      else ids.forEach(v => { const p = r.vert[v]; if (p >= 0) per[e.item0 + p]++; }); } }
  const pre = new Float64Array(P.N + 1); for (let i = 0; i < P.N; i++) pre[i + 1] = pre[i] + per[P.order[i]];
  P.mk = n => pre[P.hi[n]] - pre[P.lo[n]]; P.mkRes = R; return P.mk;
}
/* marks drawn by Mesh check use this to follow their part (see features/meshcheck.js) */
function markShift(mesh) {
  if (!V.grp || V.spread <= 0 || !V.front) return null; const e = P.ents.get(mesh); if (!e) return null;
  const inv = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld).invert(), fi = new Map(); V.front.forEach((f, k) => { for (let i = P.lo[f]; i < P.hi[f]; i++) fi.set(P.order[i], f); });
  const loc = new Map(); return v => { const p = e.r.vert[v]; if (p < 0) return null; const f = fi.get(e.item0 + p); if (f === undefined) return null;
    if (!loc.has(f)) loc.set(f, V.conts.get(f).position.clone().applyMatrix3(inv).toArray()); return loc.get(f); };
}
function marksSoon(ms = 150) { clearTimeout(V.marksT); V.marksT = setTimeout(() => { const a = X.feature('meshcheck'); if (a && a.redraw) a.redraw(); if (a && a.marks) a.marks(true); }, ms); }

/* ---------------- what the user does ---------------- */
function select(n) {
  V.sel = V.sel === n ? null : n; sync();
  if (V.sel !== null) { const b = fullExtent(V.sel); frame(b, V.sel); }   /* framed once for the whole explode: dragging never moves the camera */
  sync(); marksSoon(); drawAll();
}
function frame(b, n) {
  if (!b) { focus(n, true); return; } const c = b.getCenter(new THREE.Vector3()), d = b.getSize(new THREE.Vector3()).length() || 1;
  const dir = X.camera.position.clone().sub(X.controls.target); if (dir.lengthSq() < 1e-12) dir.set(1, 0.7, 1);
  const fov = (X.camera.fov || 45) * Math.PI / 180; X.flyTo(c.clone().add(dir.normalize().multiplyScalar(d / 2 / Math.tan(fov / 2) * 1.4 + 0.001)), c);
}
function focus(n, quiet) {
  if (n === null || n === undefined || P.root < 0) return; const off = offsets()(n), c = centre(n).add(off);
  const d = Math.hypot(P.box[n * 6 + 3] - P.box[n * 6], P.box[n * 6 + 4] - P.box[n * 6 + 1], P.box[n * 6 + 5] - P.box[n * 6 + 2]) || 1;
  const dir = X.camera.position.clone().sub(X.controls.target); if (dir.lengthSq() < 1e-12) dir.set(1, 0.7, 1);
  X.flyTo(c.clone().add(dir.normalize().multiplyScalar(d * 2.2 + 0.001)), c); if (!quiet) drawAll();
}
function isolate(n) { V.iso = V.iso === n ? null : n; sync(); drawAll(); }
function hide(n) { if (V.hidden.has(n)) V.hidden.delete(n); else V.hidden.add(n); sync(); drawAll(); }
function showAll() { V.hidden.clear(); V.iso = null; sync(); drawAll(); }
function toggle(n) { if (P.open.has(n)) P.open.delete(n); else P.open.add(n); if (V.grp) { sync(); marksSoon(); } drawAll(); }
function setSpread(s, live) {
  const was = V.spread > 0; V.spread = Math.max(0, Math.min(1, +s || 0));
  if (P.state !== 'ready') { analyze(); return; }
  if (live && V.grp && was === V.spread > 0) { place(); X.redrawView(); return; }   /* the parts shown only change when exploding starts or stops */   /* while dragging: only move the parts; shadows catch up when it's let go */
  sync();
}

/* ---------------- drawing the lists ---------------- */
const SVG = { eye: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  off: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c7 0 11 7 11 7a18 18 0 0 1-3.2 4M6.6 6.6A17.6 17.6 0 0 0 1 12s4 7 11 7a10.4 10.4 0 0 0 5.4-1.6"/></svg>',
  iso: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>' };
function treeInto(host) {
  if (!host) return; host.textContent = '';
  const msg = (t, cls = 'hint') => host.append(X.h('p', { class: cls, style: 'margin:6px 4px', text: t }));
  if (!X.model()) { msg('Open a model to see its parts.'); return; }
  if (P.model !== X.model() || P.state === 'idle') { analyze(); msg('Finding parts…'); return; }
  if (P.state === 'busy') { msg(P.prog || 'Finding parts…'); return; }
  if (P.state === 'error') { msg('Couldn’t work out the parts: ' + P.err, 'hint err'); return; }
  if (P.root < 0) { msg('This model has no meshes to split into parts.'); return; }
  const mk = problems(); let rows = 0, more = 0;
  const row = (n, depth) => {
    if (rows >= ROWS) { more++; return; } rows++;
    const kids = dkids(n), open = n === P.root || P.open.has(n), hid = V.hidden.has(n), cnt = mk ? mk(n) : 0;
    const r = X.h('div', { class: 'tnode pnode' + (V.sel === n ? ' sel' : '') + (hid ? ' off' : '') + (n === P.root ? ' proot' : ''), style: `padding-left:${4 + Math.min(depth, 5) * 14 + Math.max(0, depth - 5) * 5}px`, 'data-node': n,
        onclick: () => { if (n !== P.root) select(n); } },
      kids.length && n !== P.root ? X.h('button', { class: 'tcaret', title: open ? 'Close' : 'Open into its parts', onclick: e => { e.stopPropagation(); toggle(n); } }, open ? '▾' : '▸') : X.h('span', { class: 'tcaret' }),
      X.h('span', { class: 'tname', text: nameOf(n), title: `${nameOf(n)} · ${X.plural(P.hi[n] - P.lo[n], 'piece')}` }),
      cnt ? X.h('span', { class: 'pbad', title: 'Mesh check problems in this part', text: X.fmtN(cnt) }) : null,
      X.h('span', { class: 'tcnt', text: X.fmtN(P.tris[n]), title: 'triangles' }));
    if (n !== P.root) { const iso = X.h('button', { class: 'tbtn' + (V.iso === n ? ' on' : ''), title: V.iso === n ? 'Show the rest again' : 'Isolate — show only this', onclick: e => { e.stopPropagation(); isolate(n); } }); iso.innerHTML = SVG.iso;
      const eye = X.h('button', { class: 'tbtn' + (hid ? ' on' : ''), title: hid ? 'Show' : 'Hide', onclick: e => { e.stopPropagation(); hide(n); } }); eye.innerHTML = hid ? SVG.off : SVG.eye; r.append(iso, eye); }
    host.append(r); if (open) kids.forEach(k => row(k, n === P.root ? 0 : depth + 1));
  };
  row(P.root, 0);
  if (more) msg(`…and ${X.fmtN(more)} more. Close some parts to see them.`);
  if (P.fixed) msg(P.fixed === 1 ? '1 animated or instanced mesh stays as it is.' : `${X.fmtN(P.fixed)} animated or instanced meshes stay as they are.`);
}
function sceneInfo(dl) {
  if (!dl) return; dl.textContent = ''; const n = V.sel; const add = (k, v) => dl.append(X.h('dt', { text: k }), X.h('dd', { text: v }));
  if (n === null || P.state !== 'ready') { add('—', 'Nothing selected'); return; }
  const mats = new Set(), meshes = new Set(); for (let i = P.lo[n]; i < P.hi[n]; i++) { const it = P.items[P.order[i]]; meshes.add(it.e.mesh); if (it.matName) mats.add(it.matName); }
  const mk = problems(), sz = [0, 1, 2].map(k => P.box[n * 6 + 3 + k] - P.box[n * 6 + k]);
  add('Name', nameOf(n)); add('Pieces', X.fmtN(P.hi[n] - P.lo[n])); add('Meshes', X.fmtN(meshes.size)); add('Triangles', X.fmtN(P.tris[n]));
  add('Materials', mats.size ? [...mats].slice(0, 5).join(', ') + (mats.size > 5 ? ` +${mats.size - 5}` : '') : '—'); add('Size', X.fmtSize(sz));
  if (mk) add('Mesh check', mk(n) ? X.fmtN(mk(n)) + ' problems' : 'No problems');
}
function panel() {   /* View → Exploded view */
  const h = X.$('xpBox'); if (!h) return;
  if (!h.querySelector('#xpSpread')) {
    h.innerHTML = `<p class="hint">Takes the model apart like a CAD exploded view: in every assembly the main part stays and the rest slide out of it, big assemblies first, then their parts. Nothing on the model changes.</p>
      <label class="row xp-row"><span>Spread</span><input type="range" id="xpSpread" min="0" max="100" step="1" value="${Math.round(V.spread * 100)}" aria-label="Spread"></label>
      <div class="row xp-row"><span>Style</span><div class="scnseg" id="xpStyle" role="radiogroup" aria-label="Exploded view style"><button data-v="axes" role="radio" title="Each part slides along X, Y or Z, out of the part it sits in">Along axes</button><button data-v="out" role="radio" title="Each part moves straight away from the centre of its assembly, like an engine's cylinders">Outward</button></div></div>
      <label class="row xp-row"><span>Detail</span><input type="range" id="xpDetail" min="1" max="4" step="1" value="${XS.detail}" aria-label="Levels of parts that come apart"><em id="xpDetailV" class="xp-v"></em></label>
      <div class="row mck-onoff"><label for="xpGuides" title="Dashed lines back to where each part belongs, and numbered parts matching the list below">Guide lines and numbers</label><span class="sw2"><input type="checkbox" role="switch" id="xpGuides"${XS.guides ? ' checked' : ''}><i></i></span></div>
      <div class="xp-sec"><div class="xp-crumb" id="xpCrumb" aria-label="What is exploding"></div><div class="xp-parts" id="xpParts" role="list"></div><div class="xp-adj" id="xpAdj"></div></div>
      <p class="hint" id="xpStat"></p><div class="tree xp-tree" id="xpTree"></div>
      <div class="aic-btns"><button class="btn" id="xpCollapse">Collapse</button></div>`;
    const sl = h.querySelector('#xpSpread'), mc = () => X.feature('meshcheck');
    sl.addEventListener('pointerdown', () => { V.drag = true; const a = mc(); if (a && a.marks) a.marks(false); });   /* marks catch up when the slider is let go */
    sl.oninput = e => { const v = e.target.value / 100; if (V.raf) cancelAnimationFrame(V.raf); V.raf = requestAnimationFrame(() => { V.raf = 0; setSpread(v, V.drag && !!V.grp); syncCollapse(); }); };
    sl.onchange = e => { V.drag = false; setSpread(e.target.value / 100, false); marksSoon(0); syncCollapse(); };
    h.querySelector('#xpCollapse').onclick = () => { sl.value = 0; setSpread(0); marksSoon(0); syncCollapse(); };
    h.querySelectorAll('#xpStyle button').forEach(b => b.onclick = () => { XS.style = b.dataset.v; try { localStorage.setItem('xp.style', XS.style); } catch {} XS.key = ''; sync(); marksSoon(); drawAll(); });
    h.querySelector('#xpDetail').oninput = e => { XS.detail = +e.target.value; try { localStorage.setItem('xp.detail', String(XS.detail)); } catch {} sync(); marksSoon(); drawAll(); };
    h.querySelector('#xpGuides').onchange = e => { XS.guides = e.target.checked; try { localStorage.setItem('xp.guides', XS.guides ? '1' : '0'); } catch {} sync(); drawAll(); };
  }
  h.querySelectorAll('#xpStyle button').forEach(b => { const on = b.dataset.v === XS.style; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  const dv = h.querySelector('#xpDetailV'); if (dv) dv.textContent = ['', 'Assemblies', 'Sub-assemblies', 'Parts', 'Every piece'][XS.detail] + (detailCap() < XS.detail ? ' (2 on Light)' : '');
  { const gs = h.querySelector('#xpGuides'); if (gs) gs.checked = XS.guides; }
  partsUI(h);
  const st = h.querySelector('#xpStat');
  st.textContent = P.state === 'ready' && P.root >= 0 ? (V.front && V.spread > 0 ? `${X.plural(V.front.length, 'part')} coming apart, from ${X.plural(P.N, 'piece')}.` : `${X.plural(P.N, 'piece')} in ${X.plural(dkids(P.root).length, 'group')} at the top.`) : '';
  treeInto(h.querySelector('#xpTree')); syncCollapse();
}
/* v14.26: the parts section of View → Exploded view — where you are (Whole model › Wheel 1, with Up), the parts of what's
   exploding as rows (number, name, Adjust, Explode into), and the adjust card for the picked part */
const ICON = { adj: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/></svg>',
  into: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M3 3l3 3M21 3l-3 3M3 21l3-3M21 21l-3-3"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>' };
function goTo(n) { if (n === P.root) { if (V.sel !== null) select(V.sel); } else if (n !== V.sel) select(n); XS.pick = null; drawAll(); }
function partsUI(h) {
  const cr = h.querySelector('#xpCrumb'), pl = h.querySelector('#xpParts'), aj = h.querySelector('#xpAdj'); if (!cr || !pl || !aj) return;
  cr.textContent = ''; pl.textContent = ''; aj.textContent = ''; if (P.state !== 'ready' || P.root < 0) return;
  const R = xroot(), path = []; for (let x = R; x !== undefined; x = x === P.root ? undefined : P.par.get(x)) path.unshift(x);
  const up = R === P.root ? null : (P.par.get(R) ?? P.root), upB = X.h('button', { class: 'btn xp-up', title: up === null ? 'Already the whole model' : 'Up to ' + (up === P.root ? 'the whole model' : nameOf(up)), onclick: () => up !== null && goTo(up) }); upB.innerHTML = ICON.up; upB.disabled = up === null;
  const trail = X.h('div', { class: 'xp-path' }); path.forEach((n, i) => { if (i) trail.append(X.h('span', { class: 'xp-sep', text: '›' })); trail.append(X.h('button', { class: 'xp-crumbb' + (n === R ? ' on' : ''), text: n === P.root ? 'Whole model' : nameOf(n), title: n === R ? 'Exploding this' : 'Explode this instead', onclick: () => goTo(n) })); });
  cr.append(upB, trail);
  const lay = layout(V.spread > 0 && V.front ? V.front : frontier(true)), kids = dkids(R);   /* the main part is known even before Spread is moved */
  if (!kids.length) { pl.append(X.h('p', { class: 'hint', text: 'This part is a single piece — nothing to take apart.' })); }
  kids.slice(0, 30).forEach((c, i) => {
    const base = lay && lay.bases.has(c), adj = XS.adj.get(c), picked = XS.pick === c;
    const row = X.h('div', { class: 'xp-prow' + (picked ? ' on' : ''), role: 'listitem', 'data-node': c, title: base ? 'The main part — it stays where it is' : 'Pick to adjust',
        onclick: () => { if (!base) pickPart(c); } },
      X.h('span', { class: 'xp-num', text: i < 12 ? String(i + 1) : '·' }),
      X.h('span', { class: 'tname', text: nameOf(c) }),
      base ? X.h('span', { class: 'xp-tag', text: 'stays' }) : adj ? X.h('span', { class: 'xp-tag xp-tag-adj', text: 'adjusted', title: (adj.dir ? 'Direction ' + adj.dir.toUpperCase() + ' · ' : '') + Math.round(adj.k * 100) + '% distance' }) : null);
    const bA = X.h('button', { class: 'tbtn' + (picked ? ' on' : ''), title: base ? 'The main part stays put' : picked ? 'Done adjusting' : 'Adjust this part', 'aria-pressed': picked ? 'true' : 'false', onclick: e => { e.stopPropagation(); if (!base) pickPart(c); } }); bA.innerHTML = ICON.adj; bA.disabled = !!base;
    const bI = X.h('button', { class: 'tbtn', title: dkids(c).length ? 'Explode just this part' : 'A single piece', onclick: e => { e.stopPropagation(); goTo(c); } }); bI.innerHTML = ICON.into; bI.disabled = !dkids(c).length;
    row.append(bA, bI); pl.append(row);
  });
  if (kids.length > 30) pl.append(X.h('p', { class: 'hint', text: `…and ${kids.length - 30} more.` }));
  /* the adjust card */
  const n = XS.pick; if (n === null || !lay || !lay.rel.has(n) || lay.bases.has(n) || !within(n, R) || n === R) { if (n === null && V.spread > 0) aj.append(X.h('p', { class: 'hint', text: 'Pick a part (a row, its number, or the part itself) to adjust it — or drag a part in the view along its line.' })); return; }
  const a = XS.adj.get(n) || { dir: null, k: 1 }, r0 = lay.rel.get(n), axAuto = [0, 1, 2].reduce((b, k) => Math.abs(r0.getComponent(k)) > Math.abs(r0.getComponent(b)) ? k : b, 0);
  const autoD = r0.lengthSq() > 0 ? 'XYZ'[axAuto] + (r0.getComponent(axAuto) >= 0 ? '+' : '−') : '';
  const head = X.h('div', { class: 'xp-adjh' }, X.h('b', { text: nameOf(n) }), X.h('button', { class: 'tbtn', title: 'Done', 'aria-label': 'Done adjusting', text: '×', onclick: () => pickPart(null) }));
  const seg = X.h('div', { class: 'scnseg xp-dirs', role: 'radiogroup', 'aria-label': 'Direction' });
  [['auto', a.dir ? 'Auto' : `Auto${autoD && XS.style === 'axes' ? ' ' + autoD : ''}`], ...DIRS.map(d => [d, d[0].toUpperCase() + (d[1] === '+' ? '+' : '−')])].forEach(([v, t]) => {
    const on = v === 'auto' ? !a.dir : a.dir === v; seg.append(X.h('button', { class: on ? 'on' : '', role: 'radio', 'aria-checked': on ? 'true' : 'false', text: t, title: v === 'auto' ? 'Let Libi choose' : 'Move along ' + t, onclick: () => { setAdj(n, { dir: v === 'auto' ? null : v }); sync(); marksSoon(); drawAll(); } })); });
  const pct = X.h('em', { class: 'xp-v', text: Math.round(a.k * 100) + '%' });
  const dist = X.h('input', { type: 'range', min: '0', max: '400', step: '5', value: String(Math.round(a.k * 100)), 'aria-label': 'Distance' });
  dist.oninput = () => { setAdj(n, { k: +dist.value / 100 }, false); pct.textContent = dist.value + '%'; place(); X.redrawView(); posLabels(); };
  dist.onchange = () => { adjSave(); sync(); marksSoon(0); drawAll(); };
  const nAdj = XS.adj.size;
  aj.append(head,
    X.h('div', { class: 'row xp-row' }, X.h('span', { text: 'Direction' }), seg),
    X.h('label', { class: 'row xp-row' }, X.h('span', { text: 'Distance' }), dist, pct),
    X.h('div', { class: 'aic-btns' }, X.h('button', { class: 'btn', text: 'Reset this part', disabled: !XS.adj.has(n) || undefined, onclick: () => { XS.adj.delete(n); XS.adjV++; XS.key = ''; adjSave(); sync(); marksSoon(0); drawAll(); } }),
      X.h('button', { class: 'btn', text: nAdj ? `Reset all (${nAdj})` : 'Reset all', disabled: !nAdj || undefined, onclick: () => { XS.adj.clear(); XS.adjV++; XS.key = ''; adjSave(); sync(); marksSoon(0); drawAll(); } })),
    X.h('p', { class: 'hint', text: V.spread > 0 ? 'Tip: drag the part in the view along its line to set the distance.' : 'Drag Spread to see the change.' }));
}
function syncCollapse() { const b = X.$('xpCollapse'), s = X.$('xpSpread'); if (b) b.disabled = !(V.spread > 0); if (s && !V.drag) s.value = String(Math.round(V.spread * 100)); }
let drawQ = 0;
function drawAll() { if (drawQ) return; drawQ = requestAnimationFrame(() => { drawQ = 0; panel(); X.sceneRender(); }); }

export function mount(ctx) {
  X = ctx;
  X.markShift = markShift;
  if (X.controls && X.controls.addEventListener) X.controls.addEventListener('change', () => { if (V.bp && bpOn()) posLabels(); });   /* callouts follow the camera */
  { const cv = X.renderer && X.renderer.domElement, par = cv && cv.parentElement; if (cv && par) {   /* drag a part to set its distance; tap to pick it (capture: before the camera controls) */
    par.addEventListener('pointerdown', dragStart, true); cv.addEventListener('pointermove', dragMove); par.addEventListener('pointerup', dragEnd, true); par.addEventListener('pointercancel', dragEnd, true); } }
  X.on('model', () => { reset(); drawAll(); });
  X.on('clearSel', () => { if (V.sel !== null) { V.sel = null; sync(); drawAll(); } });
  X.on('meshcheck', () => { P.mk = null; drawAll(); });
  drawAll();
  return {
    /* Scene → Parts (index.html calls these when that view is showing) */
    sceneTree: host => treeInto(host), sceneInfo: dl => sceneInfo(dl),
    btns: () => ({ focus: V.sel !== null, iso: V.sel !== null || V.iso !== null, isoLabel: V.iso !== null && (V.sel === null || V.sel === V.iso) ? 'Exit isolate' : 'Isolate', all: V.hidden.size > 0 || V.iso !== null }),
    focus: () => focus(V.sel), isolate: () => { if (V.sel !== null) isolate(V.sel); else { V.iso = null; sync(); drawAll(); } }, showAll,
    expandAll: () => { if (P.state !== 'ready') return; let c = 0; const walk = (n, d) => { const k = dkids(n); if (!k.length || d > 3 || c > 300) return; if (n !== P.root) P.open.add(n); c += k.length; k.forEach(x => walk(x, d + 1)); }; walk(P.root, 0); sync(); drawAll(); },
    collapseAll: () => { P.open.clear(); sync(); drawAll(); },
    active: () => !!V.grp,
    pick(ray) {   /* a tap in the 3D view while parts are shown */
      if (!V.grp) return false; if (V.sel !== null) { select(V.sel); return true; }
      const hit = ray.intersectObject(V.grp, true).find(x => x.object.parent && x.object.parent.visible);
      if (!hit) return false; select(hit.object.userData.libiPart); return true; },
    pickModel(ray) {   /* the same, before any stand-ins are shown: find which part the tapped triangle belongs to */
      if (P.state !== 'ready' || P.root < 0) return false;
      const hit = ray.intersectObject(P.model, true).find(x => x.object.isMesh && P.ents.has(x.object) && x.faceIndex != null); if (!hit) return false;
      const e = P.ents.get(hit.object), it = e.item0 + e.r.tri[hit.faceIndex]; const f = frontier().find(n => { for (let i = P.lo[n]; i < P.hi[n]; i++) if (P.order[i] === it) return true; return false; });
      if (f === undefined) return false; select(f); return true; },
    /* View → Exploded view, command search, Libi, tests */
    style: v => { XS.style = v === 'out' ? 'out' : 'axes'; XS.key = ''; sync(); drawAll(); }, detail: d => { XS.detail = Math.max(1, Math.min(4, d | 0)); sync(); drawAll(); }, scope: v => { XS.scope = v === 'sel' ? 'sel' : 'all'; sync(); drawAll(); },
    guides: on => { XS.guides = !!on; sync(); drawAll(); },
    pick: n => pickPart(n), adjust: (n, o = {}) => { const patch = {}; if ('dir' in o) patch.dir = o.dir === 'auto' ? null : o.dir; if ('k' in o) patch.k = o.k; setAdj(n, patch); sync(); drawAll(); }, resetAdjust: () => { XS.adj.clear(); XS.adjV++; XS.key = ''; adjSave(); sync(); drawAll(); },
    movable: n => movable(n),
    screen: n => { const lay = layout(), rl = lay.rel.get(n); if (!rl) return null; const cv = X.renderer.domElement, r = cv.getBoundingClientRect(), c0 = centre(n).add(offsetOf(n, lay));
      const pr = v => { const p = v.clone().project(X.camera); return [(p.x + 1) / 2 * r.width + r.left, (1 - p.y) / 2 * r.height + r.top]; }, a = pr(c0), b = pr(c0.clone().add(rl.clone().normalize().multiplyScalar(dia(n) || 1)));
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: a[0], y: a[1], dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l }; },
    off: n => offsetOf(n).toArray(),
    state: () => ({ state: P.state, spread: V.spread, style: XS.style, guides: bpOn(), pick: XS.pick, adj: [...XS.adj.entries()].map(([n, v]) => ({ n, dir: v.dir, k: v.k })), callouts: bpCallouts().length, trails: V.bp && V.bp.trails && V.bp.trails.visible ? V.bp.trails.geometry.attributes.position.count / 2 : 0, background: X.scene.background && X.scene.background.isColor ? X.scene.background.getHexString() : null, detail: XS.detail, xroot: P.root >= 0 ? xroot() : null, exploded: V.spread > 0 && !!V.grp, standIns: !!V.grp, pieces: P.N, fixed: P.fixed, top: P.state === 'ready' && P.root >= 0 ? dkids(P.root).map(n => ({ n, name: nameOf(n), pieces: P.hi[n] - P.lo[n], tris: P.tris[n] })) : [],
      sel: V.sel, iso: V.iso, hidden: [...V.hidden], open: [...P.open], frontier: V.front ? V.front.slice() : null, builds: V.builds, ms: P.ms || null, hiddenOriginals: V.orig.length, standInGeometries: V.made.length,
      parts: V.grp ? [...V.conts.entries()].map(([n, c]) => ({ n, name: nameOf(n), off: c.position.toArray(), visible: c.visible, ghost: c.children.some(px => px.material === V.ghost), meshes: c.children.length })) : [] }),
    box: n => Array.from(P.box.subarray(n * 6, n * 6 + 6)),
    extent: n => { const b = fullExtent(n === undefined ? xroot() : n); return b ? [...b.min.toArray(), ...b.max.toArray()] : null; },
    async ready() { await analyze(); while (P.busyP) await P.busyP; return P.state; },
    kids: n => kidsOf(n === undefined ? P.root : n).map(k => ({ n: k, name: nameOf(k), pieces: P.hi[k] - P.lo[k], tris: P.tris[k] })),
    async set(spread) { await this.ready(); setSpread(spread); marksSoon(0); drawAll(); return this.state(); },
    open: n => { if (!P.open.has(n)) toggle(n); }, select, hide, isolateNode: n => isolate(n),
    collapse: () => { setSpread(0); marksSoon(0); drawAll(); },
    async libiRun() { const d = document.querySelector('details.grp[data-g="explode"]'); if (d) d.open = true; await this.set(0.6); const s = this.state();
      return { title: 'Exploded view', items: s.top.slice(0, 6).map(t => ({ text: t.name, sub: X.plural(t.pieces, 'piece') })), note: 'Drag Spread in View → Exploded view. Open a part to spread its own parts. Collapse puts everything back.' }; },
  };
}
