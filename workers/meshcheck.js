/* Libi mesh check — runs off the main thread so big models stay smooth.
   Input: one mesh's positions (+ index, uv, normal). Vertices are first welded by position (so UV seams and hard edges, which split
   vertices on purpose, are not reported as holes), then the triangle topology is checked:
     open edges (one face), non-manifold edges (3+ faces), non-manifold vertices (two open fans meeting), faces wound against their
     neighbours (flipped normals), zero-area faces, coincident vertices with identical data (could be merged), vertices no face uses,
     missing UVs and faces whose UVs collapse to nothing. Returns indices only; the page draws them. */
self.onmessage = e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, { id, pos, idx, uv, nrm } = d;   /* v14.8: malformed messages get an error reply */
  try { if (!(pos instanceof Float32Array) || pos.length % 3) throw new Error('bad input: expected vertex positions'); self.postMessage({ id, r: check(pos, idx, uv, nrm) }); }
  catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
function check(pos, idx, uv, nrm) {
  const nV = pos.length / 3, T = ((idx ? idx.length : nV) / 3) | 0, I = idx ? k => idx[k] : k => k;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < nV; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z; }
  const diag = Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 1, q = 99999 / diag;
  /* weld by position */
  const wid = new Int32Array(nV), first = [], map = new Map(); let W = 0;
  for (let i = 0; i < nV; i++) { const k = (Math.round((pos[i * 3] - x0) * q) * 100003 + Math.round((pos[i * 3 + 1] - y0) * q)) * 100003 + Math.round((pos[i * 3 + 2] - z0) * q);
    let w = map.get(k); if (w === undefined) { w = W++; map.set(k, w); first.push(i); } wid[i] = w; }
  /* coincident vertices that carry the same normal and UV: true duplicates (a seam would differ in UV or normal) */
  const dup = [], seen = new Map();   /* only meaningful for indexed meshes: loaders that store every triangle separately duplicate all corners on purpose */
  if (idx) for (let i = 0; i < nV; i++) { const r = v => Math.round(v * 1000); const key = wid[i] + '|' + (uv ? r(uv[i * 2]) + ',' + r(uv[i * 2 + 1]) : '') + '|' + (nrm ? r(nrm[i * 3] * 10) + ',' + r(nrm[i * 3 + 1] * 10) + ',' + r(nrm[i * 3 + 2] * 10) : ''); if (seen.has(key)) dup.push(i); else seen.set(key, i); }
  /* faces: area, degenerate, vertices used */
  const used = new Uint8Array(nV), degen = [], eps = (diag * 1e-6) ** 2, uvZero = [];
  const area2 = (a, b, c) => { const ax = pos[b * 3] - pos[a * 3], ay = pos[b * 3 + 1] - pos[a * 3 + 1], az = pos[b * 3 + 2] - pos[a * 3 + 2], bx = pos[c * 3] - pos[a * 3], by = pos[c * 3 + 1] - pos[a * 3 + 1], bz = pos[c * 3 + 2] - pos[a * 3 + 2]; return Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx); };
  let uvArea = 0;
  for (let t = 0; t < T; t++) { const a = I(t * 3), b = I(t * 3 + 1), c = I(t * 3 + 2); used[a] = used[b] = used[c] = 1;
    const A = area2(a, b, c); if (wid[a] === wid[b] || wid[b] === wid[c] || wid[a] === wid[c] || A <= eps) degen.push(t);
    else if (uv) { const ua = Math.abs((uv[b * 2] - uv[a * 2]) * (uv[c * 2 + 1] - uv[a * 2 + 1]) - (uv[c * 2] - uv[a * 2]) * (uv[b * 2 + 1] - uv[a * 2 + 1])); uvArea += ua; if (ua < 1e-12) uvZero.push(t); } }
  const loose = []; for (let i = 0; i < nV; i++) if (!used[i] && first[wid[i]] === i) loose.push(i);
  /* edges on welded vertices: count faces and remember their direction */
  const E = new Map(), eA = [], eB = [], eN = [], eF0 = [], eF1 = [], eD0 = [], eD1 = [], dg = new Set(degen);
  for (let t = 0; t < T; t++) { if (dg.has(t)) continue; const v = [wid[I(t * 3)], wid[I(t * 3 + 1)], wid[I(t * 3 + 2)]];
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], lo = a < b ? a : b, hi = a < b ? b : a, key = lo * W + hi; let e = E.get(key);
      if (e === undefined) { e = eA.length; E.set(key, e); eA.push(lo); eB.push(hi); eN.push(0); eF0.push(-1); eF1.push(-1); eD0.push(0); eD1.push(0); }
      const n = eN[e]++, dir = a === lo ? 1 : -1; if (n === 0) { eF0[e] = t; eD0[e] = dir; } else if (n === 1) { eF1[e] = t; eD1[e] = dir; } } }
  const open = [], nonman = [], openDeg = new Int32Array(W);
  for (let e = 0; e < eA.length; e++) { if (eN[e] === 1) { open.push(first[eA[e]], first[eB[e]]); openDeg[eA[e]]++; openDeg[eB[e]]++; } else if (eN[e] >= 3) nonman.push(first[eA[e]], first[eB[e]]); }
  const nmv = []; for (let w = 0; w < W; w++) if (openDeg[w] > 2) nmv.push(first[w]);
  /* winding: neighbours across a shared edge should run it in opposite directions; per connected patch, the minority is "flipped" */
  const adj = new Map(); const link = (f, g, same) => { (adj.get(f) || adj.set(f, []).get(f)).push(g, same); };
  for (let e = 0; e < eA.length; e++) if (eN[e] === 2) { const same = eD0[e] === eD1[e] ? 1 : 0; link(eF0[e], eF1[e], same); link(eF1[e], eF0[e], same); }
  const ori = new Int8Array(T), flipped = [];
  for (let s = 0; s < T; s++) { if (ori[s] || dg.has(s)) continue; ori[s] = 1; const comp = [s], st = [s]; let pos1 = 1;
    while (st.length) { const f = st.pop(), L = adj.get(f); if (!L) continue; for (let j = 0; j < L.length; j += 2) { const g = L[j], want = L[j + 1] ? -ori[f] : ori[f]; if (!ori[g]) { ori[g] = want; comp.push(g); st.push(g); if (want === 1) pos1++; } } }
    if (comp.length > 1) { const minor = pos1 * 2 >= comp.length ? -1 : 1; comp.forEach(f => { if (ori[f] === minor) flipped.push(f); }); } }
  return { dupNA: !idx, tris: T, verts: nV, welded: W, open, nonman, nmv, flipped, degen, dup, loose, noUV: !uv, uvZero: uv && uvArea > 0 ? uvZero : [], uvAllZero: !!uv && uvArea === 0 };
}
