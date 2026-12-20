/* Libi worker: version diff (roadmap Phase 5 · Part 5, v14.31).
   Compares two versions of a model triangle by triangle, in each model's own space:
   - a triangle whose three corners (rounded to q) appear in both versions is unchanged;
   - only in the new one: added; only in the old one: removed;
   - a piece of removed triangles and a piece of added ones with the same shape (triangle count, area and spread, which don't
     change when a part is moved or turned) are one part that moved.
   In:  { id, a: Float32Array (old, 9 floats per triangle), b: Float32Array (new), q }
   Out: { id, nb: Uint8Array per new triangle (0 same, 1 added, 3 moved), ra: Uint32Array (old triangles removed),
          ma: Uint32Array (old triangles of parts that moved), counts } */
function vkey(x, y, z, q) {   /* a 53-bit key for a rounded corner (two 32-bit hashes) */
  const X = Math.round(x / q), Y = Math.round(y / q), Z = Math.round(z / q);
  let h1 = 2166136261, h2 = 0x9747b28c;
  for (const v of [X, Y, Z]) { h1 = Math.imul(h1 ^ (v & 0xffff), 16777619); h1 = Math.imul(h1 ^ (v >>> 16), 16777619); h2 = Math.imul(h2 ^ v, 0x5bd1e995); h2 ^= h2 >>> 15; }
  return (h1 >>> 0) * 2097152 + ((h2 >>> 0) & 0x1fffff);
}
function keys(t, q) {   /* per triangle: its three corner keys and one key for the triangle (corners in any order) */
  const n = t.length / 9, vk = new Float64Array(n * 3), tk = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 9, k0 = vkey(t[o], t[o + 1], t[o + 2], q), k1 = vkey(t[o + 3], t[o + 4], t[o + 5], q), k2 = vkey(t[o + 6], t[o + 7], t[o + 8], q);
    vk[i * 3] = k0; vk[i * 3 + 1] = k1; vk[i * 3 + 2] = k2;
    const s = [k0, k1, k2].sort((p, r) => p - r); let h = 0x811c9dc5, g = 0x1b873593;
    for (const v of s) { const lo = v % 4294967296, hi = Math.floor(v / 4294967296); h = Math.imul(h ^ lo, 16777619); h = Math.imul(h ^ hi, 16777619); g = Math.imul(g ^ lo, 0xcc9e2d51); g = Math.imul(g ^ hi, 0x1b873593); g ^= g >>> 13; }
    tk[i] = (h >>> 0) * 2097152 + ((g >>> 0) & 0x1fffff);
  }
  return { vk, tk, n };
}
function pieces(list, K, t) {   /* connected pieces of the listed triangles (sharing a corner), with a shape signature each */
  const parent = new Int32Array(list.length).map((_, i) => i), find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const owner = new Map();
  list.forEach((tri, li) => { for (let c = 0; c < 3; c++) { const k = K.vk[tri * 3 + c], o = owner.get(k); if (o === undefined) owner.set(k, li); else { const a = find(o), b = find(li); if (a !== b) parent[a] = b; } } });
  const groups = new Map(); list.forEach((tri, li) => { const r = find(li); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(tri); });
  return [...groups.values()].map(tris => {
    let A = 0, cx = 0, cy = 0, cz = 0; const ar = [], ce = [];
    for (const i of tris) {
      const o = i * 9, ux = t[o + 3] - t[o], uy = t[o + 4] - t[o + 1], uz = t[o + 5] - t[o + 2], vx = t[o + 6] - t[o], vy = t[o + 7] - t[o + 1], vz = t[o + 8] - t[o + 2];
      const a = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, mx = (t[o] + t[o + 3] + t[o + 6]) / 3, my = (t[o + 1] + t[o + 4] + t[o + 7]) / 3, mz = (t[o + 2] + t[o + 5] + t[o + 8]) / 3;
      ar.push(a); ce.push(mx, my, mz); A += a; cx += a * mx; cy += a * my; cz += a * mz;
    }
    if (A > 0) { cx /= A; cy /= A; cz /= A; }
    let M = 0; ar.forEach((a, j) => { M += a * ((ce[j * 3] - cx) ** 2 + (ce[j * 3 + 1] - cy) ** 2 + (ce[j * 3 + 2] - cz) ** 2); }); if (A > 0) M /= A;
    return { tris, n: tris.length, A, M, c: [cx, cy, cz], used: false };
  });
}
const near = (x, y, tol) => Math.abs(x - y) <= tol * Math.max(Math.abs(x), Math.abs(y), 1e-12);

self.onmessage = e => {
  const { id, a, b, q } = e.data;
  try {
    const KA = keys(a, q), KB = keys(b, q);
    const pool = new Map(); for (let i = 0; i < KA.n; i++) { const k = KA.tk[i], l = pool.get(k); if (l) l.push(i); else pool.set(k, [i]); }   /* old triangles, by key */
    const nb = new Uint8Array(KB.n), added = [];
    for (let i = 0; i < KB.n; i++) { const l = pool.get(KB.tk[i]); if (l && l.length) l.pop(); else { nb[i] = 1; added.push(i); } }
    const removed = []; pool.forEach(l => { for (const i of l) removed.push(i); }); removed.sort((x, y) => x - y);
    /* moved parts: same shape, somewhere else */
    const PA = pieces(removed, KA, a), PB = pieces(added, KB, b), ma = [], movedA = new Set(); let moved = 0;
    const byN = new Map(); PA.forEach(p => { if (!byN.has(p.n)) byN.set(p.n, []); byN.get(p.n).push(p); });
    for (const pb of PB) {
      const cand = byN.get(pb.n); if (!cand) continue;
      let pa = null, best = Infinity;   /* the same shape; if several match, the nearest one */
      for (const p of cand) { if (p.used || !near(p.A, pb.A, 0.005) || !near(p.M, pb.M, 0.01)) continue; const d = (p.c[0] - pb.c[0]) ** 2 + (p.c[1] - pb.c[1]) ** 2 + (p.c[2] - pb.c[2]) ** 2; if (d < best) { best = d; pa = p; } }
      if (!pa) continue;
      pa.used = true; moved++; for (const i of pb.tris) nb[i] = 3; for (const i of pa.tris) { movedA.add(i); ma.push(i); }
    }
    const ra = Uint32Array.from(removed.filter(i => !movedA.has(i)));
    let nAdd = 0, nMov = 0; for (let i = 0; i < KB.n; i++) { if (nb[i] === 1) nAdd++; else if (nb[i] === 3) nMov++; }
    const counts = { same: KB.n - nAdd - nMov, added: nAdd, removed: ra.length, movedTris: nMov, movedParts: moved, addedParts: PB.length - moved, removedParts: PA.length - moved, oldTris: KA.n, newTris: KB.n };
    const maA = Uint32Array.from(ma);
    self.postMessage({ id, nb, ra, ma: maA, counts }, [nb.buffer, ra.buffer, maA.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
