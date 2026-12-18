/* Libi parts worker (v14.21): finds the loose pieces inside a mesh, and groups pieces into a tree of assemblies.

   { type: 'pieces', id, pos: Float32Array, idx: Uint32Array | null, groups: Int32Array | null }
     Vertices are welded by position first (the same way Mesh check does it), so UV seams and hard edges don't cut a piece in two;
     triangles sharing a welded corner form one piece. Returns, per piece: its triangles (tri), the piece of each vertex (vert),
     local bounding box (box, 6 per piece), triangle count (tris), main material slot (mat, -1 = single material) and sample
     points spread over its vertices: one per vertex up to 256 (at least 12, repeated for tiny pieces). Piece p's samples are
     samp[soff[p]*3 … soff[p+1]*3).

   { type: 'cluster', id, box: Float32Array(6n), samp: Float32Array, soff: Uint32Array(n+1) } (world space)
     Builds a merge tree (dendrogram) over the n items. Two groups belong together when one hugs the other: the average distance
     from its sample points to the other group is small (capped at R = 4% of the model). A rim hugs its tyre and a bolt its rim,
     while a wheel only touches the body along a little of its surface, so a wheel's own parts join before the wheel joins the
     body. Growing the group's box costs a little too, so far-apart things join last. Returns merges (Int32Array 2(n-1): the two
     nodes joined into node n+k) and cost (Float32Array n-1). Above LIM items, the smallest items first join their nearest
     neighbour, so the pairwise step stays bounded. */
const SMIN = 12, SMAX = 256, LIM = 1400;
self.onmessage = e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, id = d.id;
  try {
    if (d.type === 'cluster') { const r = cluster(d.box, d.samp, d.soff); self.postMessage({ id, r }, [r.merges.buffer, r.cost.buffer]); return; }
    const { pos, idx, groups } = d;
    if (!(pos instanceof Float32Array) || pos.length % 3) throw new Error('bad input: expected vertex positions');
    if (idx && !(idx instanceof Uint32Array)) throw new Error('bad input: index must be 32-bit');
    const r = pieces(pos, idx, groups instanceof Int32Array ? groups : null);
    self.postMessage({ id, r }, [r.tri.buffer, r.vert.buffer, r.box.buffer, r.tris.buffer, r.mat.buffer, r.samp.buffer, r.soff.buffer]);
  } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};

function pieces(pos, idx, groups) {
  const nV = pos.length / 3, T = ((idx ? idx.length : nV) / 3) | 0, I = idx ? k => idx[k] : k => k;
  if (idx) for (let k = 0; k < T * 3; k++) if (idx[k] >= nV) throw new Error('bad input: index out of range');
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < nV; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z; }
  const diag = Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 1, q = 99999 / diag;
  const wid = new Int32Array(nV), map = new Map(); let W = 0;
  for (let i = 0; i < nV; i++) { const k = (Math.round((pos[i * 3] - x0) * q) * 100003 + Math.round((pos[i * 3 + 1] - y0) * q)) * 100003 + Math.round((pos[i * 3 + 2] - z0) * q);
    let w = map.get(k); if (w === undefined) { w = W++; map.set(k, w); } wid[i] = w; }
  const par = new Int32Array(W); for (let i = 0; i < W; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < T; t++) { let a = find(wid[I(t * 3)]); for (let k = 1; k < 3; k++) { const b = find(wid[I(t * 3 + k)]); if (a !== b) { if (a < b) par[b] = a; else { par[a] = b; a = b; } } } }
  const label = new Int32Array(W).fill(-1), tri = new Uint32Array(T), vert = new Int32Array(nV).fill(-1); let n = 0;
  for (let t = 0; t < T; t++) { const root = find(wid[I(t * 3)]); if (label[root] < 0) label[root] = n++; const p = label[root]; tri[t] = p; for (let k = 0; k < 3; k++) vert[I(t * 3 + k)] = p; }
  if (!n) { n = 1; }
  /* per piece: box, triangle count, main material slot */
  const box = new Float32Array(n * 6), tris = new Uint32Array(n), mat = new Int32Array(n).fill(-1);
  for (let p = 0; p < n; p++) { box[p * 6] = box[p * 6 + 1] = box[p * 6 + 2] = Infinity; box[p * 6 + 3] = box[p * 6 + 4] = box[p * 6 + 5] = -Infinity; }
  for (let v = 0; v < nV; v++) { const p = vert[v]; if (p < 0) continue; const o = p * 6, x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    if (x < box[o]) box[o] = x; if (y < box[o + 1]) box[o + 1] = y; if (z < box[o + 2]) box[o + 2] = z; if (x > box[o + 3]) box[o + 3] = x; if (y > box[o + 4]) box[o + 4] = y; if (z > box[o + 5]) box[o + 5] = z; }
  for (let t = 0; t < T; t++) tris[tri[t]]++;
  if (groups && groups.length >= 6) {   /* several material slots: the slot covering most of each piece */
    const G = groups.length / 3, cnt = new Map();
    for (let g = 0; g < G; g++) { const s = groups[g * 3] / 3 | 0, c = groups[g * 3 + 1] / 3 | 0, m = groups[g * 3 + 2];
      for (let t = s; t < Math.min(T, s + c); t++) { const k = tri[t] * 64 + Math.min(m, 63); cnt.set(k, (cnt.get(k) || 0) + 1); } }
    const best = new Float64Array(n); cnt.forEach((c, k) => { const p = Math.floor(k / 64); if (c > best[p]) { best[p] = c; mat[p] = k % 64; } });
  }
  /* samples: up to S vertices per piece, spread over its vertex list */
  const cntV = new Int32Array(n + 1); for (let v = 0; v < nV; v++) if (vert[v] >= 0) cntV[vert[v] + 1]++;
  for (let p = 0; p < n; p++) cntV[p + 1] += cntV[p];
  const list = new Int32Array(cntV[n]), at = cntV.slice(0, n); for (let v = 0; v < nV; v++) if (vert[v] >= 0) list[at[vert[v]]++] = v;
  const soff = new Uint32Array(n + 1); for (let p = 0; p < n; p++) soff[p + 1] = soff[p] + Math.min(SMAX, Math.max(SMIN, cntV[p + 1] - cntV[p]));
  const samp = new Float32Array(soff[n] * 3);
  for (let p = 0; p < n; p++) { const a = cntV[p], c = cntV[p + 1] - a, S = soff[p + 1] - soff[p];
    for (let s = 0; s < S; s++) { const o = (soff[p] + s) * 3;
      if (!c) { samp[o] = (box[p * 6] + box[p * 6 + 3]) / 2 || 0; samp[o + 1] = (box[p * 6 + 1] + box[p * 6 + 4]) / 2 || 0; samp[o + 2] = (box[p * 6 + 2] + box[p * 6 + 5]) / 2 || 0; continue; }
      const v = list[a + Math.floor((s + 0.5) * c / S) % c]; samp[o] = pos[v * 3]; samp[o + 1] = pos[v * 3 + 1]; samp[o + 2] = pos[v * 3 + 2]; } }
  return { n, tri, vert, box, tris, mat, samp, soff };
}

function cluster(boxIn, sampIn, off) {
  if (!(boxIn instanceof Float32Array) || boxIn.length % 6) throw new Error('bad input: boxes');
  const n = boxIn.length / 6; if (!(off instanceof Uint32Array) || off.length !== n + 1 || !(sampIn instanceof Float32Array) || sampIn.length !== off[n] * 3) throw new Error('bad input: samples');
  const NS = off[n], who = new Int32Array(NS); for (let i = 0; i < n; i++) for (let s = off[i]; s < off[i + 1]; s++) who[s] = i;
  const merges = new Int32Array(Math.max(0, n - 1) * 2), cost = new Float32Array(Math.max(0, n - 1)); if (n < 2) return { merges, cost };
  const box = Float64Array.from(boxIn); let gx0 = Infinity, gy0 = Infinity, gz0 = Infinity, gx1 = -Infinity, gy1 = -Infinity, gz1 = -Infinity;
  for (let i = 0; i < n; i++) { gx0 = Math.min(gx0, box[i * 6]); gy0 = Math.min(gy0, box[i * 6 + 1]); gz0 = Math.min(gz0, box[i * 6 + 2]); gx1 = Math.max(gx1, box[i * 6 + 3]); gy1 = Math.max(gy1, box[i * 6 + 4]); gz1 = Math.max(gz1, box[i * 6 + 5]); }
  const D = Math.hypot(gx1 - gx0, gy1 - gy0, gz1 - gz0) || 1, R = D * 0.04;
  const dg = i => Math.hypot(box[i * 6 + 3] - box[i * 6], box[i * 6 + 4] - box[i * 6 + 1], box[i * 6 + 5] - box[i * 6 + 2]);
  const ug = (i, j) => Math.hypot(Math.max(box[i * 6 + 3], box[j * 6 + 3]) - Math.min(box[i * 6], box[j * 6]), Math.max(box[i * 6 + 4], box[j * 6 + 4]) - Math.min(box[i * 6 + 1], box[j * 6 + 1]), Math.max(box[i * 6 + 5], box[j * 6 + 5]) - Math.min(box[i * 6 + 2], box[j * 6 + 2]));
  const join = (i, j) => { for (let k = 0; k < 3; k++) { box[i * 6 + k] = Math.min(box[i * 6 + k], box[j * 6 + k]); box[i * 6 + 3 + k] = Math.max(box[i * 6 + 3 + k], box[j * 6 + 3 + k]); } };
  /* a grid of every sample, for nearest-sample distances within R */
  const cs = R, gk = (x, y, z) => (Math.floor((x - gx0) / cs) * 73856093) ^ (Math.floor((y - gy0) / cs) * 19349663) ^ (Math.floor((z - gz0) / cs) * 83492791);
  const grid = new Map(); for (let s = 0; s < NS; s++) { const k = gk(sampIn[s * 3], sampIn[s * 3 + 1], sampIn[s * 3 + 2]); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); }
  const near = (i, fn) => {   /* fn(otherItem, distance) for samples of other items within R of item i's samples */
    for (let s = off[i]; s < off[i + 1]; s++) { const x = sampIn[s * 3], y = sampIn[s * 3 + 1], z = sampIn[s * 3 + 2], cx = Math.floor((x - gx0) / cs), cy = Math.floor((y - gy0) / cs), cz = Math.floor((z - gz0) / cs);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const L = grid.get(((cx + a) * 73856093) ^ ((cy + b) * 19349663) ^ ((cz + c) * 83492791)); if (!L) continue;
        for (const t of L) { const j = who[t]; if (j === i) continue; const d = Math.hypot(sampIn[t * 3] - x, sampIn[t * 3 + 1] - y, sampIn[t * 3 + 2] - z); if (d < R) fn(j, d); } } } };
  const node = new Int32Array(n); for (let i = 0; i < n; i++) node[i] = i;
  const own = new Int32Array(n); for (let i = 0; i < n; i++) own[i] = i;   /* which surviving slot an item now belongs to */
  const root = i => { while (own[i] !== i) { own[i] = own[own[i]]; i = own[i]; } return i; };
  let next = n, k = 0, alive = n;
  /* 1. too many items: the smallest join their nearest neighbour (by samples; else the nearest box centre among bigger ones) */
  if (n > LIM) {
    const order = [...Array(n).keys()].sort((a, b) => dg(a) - dg(b));
    for (const i of order) { if (alive <= LIM) break; if (root(i) !== i) continue; let best = -1, bd = Infinity;
      near(i, (j, d) => { const r = root(j); if (r !== i && d < bd) { bd = d; best = r; } });
      if (best < 0) { const cx = (box[i * 6] + box[i * 6 + 3]) / 2, cy = (box[i * 6 + 1] + box[i * 6 + 4]) / 2, cz = (box[i * 6 + 2] + box[i * 6 + 5]) / 2;
        for (let j = 0; j < n; j++) { if (j === i || root(j) !== j) continue; const d = Math.hypot((box[j * 6] + box[j * 6 + 3]) / 2 - cx, (box[j * 6 + 1] + box[j * 6 + 4]) / 2 - cy, (box[j * 6 + 2] + box[j * 6 + 5]) / 2 - cz); if (d < bd) { bd = d; best = j; } } }
      if (best < 0) continue;
      join(best, i); own[i] = best; merges[k * 2] = node[best]; merges[k * 2 + 1] = node[i]; cost[k] = 0; node[best] = next++; k++; alive--; }
  }
  /* 2. the survivors. How much group a hugs group b: the average distance from a's sample points to the nearest point of b,
     capped at R. Two groups belong together when one hugs the other (a rim in its tyre, a bolt on its rim); a wheel only touches
     the body along a small part of its surface, so most of it is far away. Merging also costs a little for growing the box. */
  const slots = []; for (let i = 0; i < n; i++) if (root(i) === i) slots.push(i);
  const m = slots.length, at = new Int32Array(n).fill(-1); slots.forEach((s, x) => { at[s] = x; });
  const acc = new Float64Array(m * m), w = new Float64Array(m), best1 = new Map();
  for (let i = 0; i < n; i++) { const a = at[root(i)];
    for (let s = off[i]; s < off[i + 1]; s++) { best1.clear(); const x = sampIn[s * 3], y = sampIn[s * 3 + 1], z = sampIn[s * 3 + 2], cx = Math.floor((x - gx0) / cs), cy = Math.floor((y - gy0) / cs), cz = Math.floor((z - gz0) / cs);
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let q = -1; q <= 1; q++) { const L = grid.get(((cx + u) * 73856093) ^ ((cy + v) * 19349663) ^ ((cz + q) * 83492791)); if (!L) continue;
        for (const t of L) { const b = at[root(who[t])]; if (b === a) continue; const d = Math.hypot(sampIn[t * 3] - x, sampIn[t * 3 + 1] - y, sampIn[t * 3 + 2] - z); if (d < R && !(best1.get(b) <= d)) best1.set(b, d); } }
      best1.forEach((d, b) => { acc[a * m + b] += R - d; });   /* stored as the saving against the cap */
    }
    w[a] += off[i + 1] - off[i]; }
  const dir = new Float32Array(m * m);   /* dir[a][b]: average capped distance from a's samples to b */
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) dir[a * m + b] = a === b ? 0 : R - acc[a * m + b] / w[a];
  const sl = x => slots[x], live = new Uint8Array(m).fill(1), dia = new Float64Array(m); for (let x = 0; x < m; x++) dia[x] = dg(sl(x));
  const C = (a, b) => Math.min(dir[a * m + b], dir[b * m + a]) / R + 0.5 * (ug(sl(a), sl(b)) - Math.max(dia[a], dia[b])) / D;
  const best = new Int32Array(m).fill(-1), bc = new Float64Array(m).fill(Infinity);
  const redo = a => { best[a] = -1; bc[a] = Infinity; for (let b = 0; b < m; b++) if (b !== a && live[b]) { const c = C(a, b); if (c < bc[a]) { bc[a] = c; best[a] = b; } } };
  for (let a = 0; a < m; a++) redo(a);
  for (let left = m; left > 1; left--) {
    let a = -1; for (let x = 0; x < m; x++) if (live[x] && (a < 0 || bc[x] < bc[a])) a = x;
    const b = best[a]; if (b < 0) break;
    merges[k * 2] = node[sl(a)]; merges[k * 2 + 1] = node[sl(b)]; cost[k] = bc[a]; k++;
    join(sl(a), sl(b)); node[sl(a)] = next++; live[b] = 0; dia[a] = dg(sl(a));
    const wa = w[a], wb = w[b];
    for (let x = 0; x < m; x++) { if (x === a || x === b) continue;
      dir[a * m + x] = (wa * dir[a * m + x] + wb * dir[b * m + x]) / (wa + wb);   /* from the joined group: the average of both */
      dir[x * m + a] = Math.min(dir[x * m + a], dir[x * m + b]); }               /* to the joined group: the nearer of the two */
    w[a] = wa + wb;
    redo(a);
    for (let x = 0; x < m; x++) { if (!live[x] || x === a) continue; if (best[x] === a || best[x] === b) redo(x); else { const c = C(x, a); if (c < bc[x]) { bc[x] = c; best[x] = a; } } }
  }
  return { merges, cost };
}
