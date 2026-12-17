/* Libi loose pieces: finds the separate pieces inside one mesh (groups of faces that share no vertex), for the exploded view.
   Vertices are welded by position first, the same way Mesh check does it, so UV seams and hard edges (which split vertices on
   purpose) don't cut a piece in two. Pieces that really are welded together stay one piece.
   Input: { id, pos: Float32Array, idx: Uint32Array | null }.
   Output: { id, r: { n, tri: Uint32Array (piece of each triangle), vert: Int32Array (piece of each vertex, -1 when unused) } }. */
self.onmessage = e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, { id, pos, idx } = d;
  try {
    if (!(pos instanceof Float32Array) || pos.length % 3) throw new Error('bad input: expected vertex positions');
    if (idx && !(idx instanceof Uint32Array)) throw new Error('bad input: index must be 32-bit');
    const r = pieces(pos, idx); self.postMessage({ id, r }, [r.tri.buffer, r.vert.buffer]);
  } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
function pieces(pos, idx) {
  const nV = pos.length / 3, T = ((idx ? idx.length : nV) / 3) | 0, I = idx ? k => idx[k] : k => k;
  if (idx) for (let k = 0; k < T * 3; k++) if (idx[k] >= nV) throw new Error('bad input: index out of range');
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < nV; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z; }
  const diag = Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 1, q = 99999 / diag;
  /* weld by position */
  const wid = new Int32Array(nV), map = new Map(); let W = 0;
  for (let i = 0; i < nV; i++) { const k = (Math.round((pos[i * 3] - x0) * q) * 100003 + Math.round((pos[i * 3 + 1] - y0) * q)) * 100003 + Math.round((pos[i * 3 + 2] - z0) * q);
    let w = map.get(k); if (w === undefined) { w = W++; map.set(k, w); } wid[i] = w; }
  /* union the welded corners of every triangle */
  const par = new Int32Array(W); for (let i = 0; i < W; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) { if (a < b) par[b] = a; else par[a] = b; } };
  for (let t = 0; t < T; t++) { const a = wid[I(t * 3)], b = wid[I(t * 3 + 1)], c = wid[I(t * 3 + 2)]; join(a, b); join(b, c); }
  /* number the pieces in order of first appearance */
  const label = new Int32Array(W).fill(-1), tri = new Uint32Array(T), vert = new Int32Array(nV).fill(-1); let n = 0;
  for (let t = 0; t < T; t++) { const root = find(wid[I(t * 3)]); if (label[root] < 0) label[root] = n++; const p = label[root]; tri[t] = p; for (let k = 0; k < 3; k++) vert[I(t * 3 + k)] = p; }
  return { n, tri, vert };
}
