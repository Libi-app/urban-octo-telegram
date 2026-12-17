/* Libi — QR code reader (v14.13). Libi's own code, no outside library: reads the codes Libi makes (error correction level M,
   versions 1–10, byte mode) from a camera picture, at an angle, in perspective, with uneven light and some damage.
   Steps: local-contrast black/white → find the three corner squares → orientation and size → bottom-right alignment
   square → perspective → read the grid → format → unmask → codewords → Reed–Solomon error correction → text.
   qrRead(gray: Uint8Array, width, height) → text or null.   Used when the browser can't read QR codes itself. */
const EC_M = [null, [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]],
  [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/* ---- GF(256), polynomial 0x11D ---- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const div = (a, b) => (a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0);
const evalAsc = (p, x) => { let r = 0; for (let i = p.length - 1; i >= 0; i--) r = mul(r, x) ^ p[i]; return r; };

/* Reed–Solomon decode (roots α^0 … α^(ec-1)); returns the data bytes, corrected, or null */
export function rsDecode(cw, ecLen) {
  const n = cw.length, S = new Array(ecLen); let any = 0;
  for (let j = 0; j < ecLen; j++) { let s = 0; for (let k = 0; k < n; k++) s = mul(s, EXP[j]) ^ cw[k]; S[j] = s; any |= s; }
  if (!any) return cw.slice(0, n - ecLen);
  let C = [1], B = [1], L = 0, m = 1, bb = 1;
  for (let r = 0; r < ecLen; r++) {
    let d = S[r]; for (let i = 1; i <= L; i++) d ^= mul(C[i] || 0, S[r - i]);
    if (!d) { m++; continue; }
    const T = C.slice(), coef = div(d, bb);
    while (C.length < B.length + m) C.push(0);
    for (let i = 0; i < B.length; i++) C[i + m] ^= mul(coef, B[i]);
    if (2 * L <= r) { L = r + 1 - L; B = T; bb = d; m = 1; } else m++;
  }
  if (2 * L > ecLen) return null;
  const pos = []; for (let i = 0; i < n; i++) if (!evalAsc(C, EXP[(255 - i) % 255])) pos.push(i);
  if (pos.length !== L) return null;
  const Om = new Array(ecLen).fill(0); for (let i = 0; i < ecLen; i++) for (let j = 0; j < C.length && i + j < ecLen; j++) Om[i + j] ^= mul(S[i], C[j]);
  const D = []; for (let i = 1; i < C.length; i += 2) { D[i - 1] = C[i]; D[i] = 0; }
  const out = cw.slice();
  for (const i of pos) { const Xi = EXP[(255 - i) % 255], den = evalAsc(D, Xi); if (!den) return null; const idx = n - 1 - i; if (idx < 0) return null; out[idx] ^= mul(EXP[i], div(evalAsc(Om, Xi), den)); }
  for (let j = 0; j < ecLen; j++) { let s = 0; for (let k = 0; k < n; k++) s = mul(s, EXP[j]) ^ out[k]; if (s) return null; }
  return out.slice(0, n - ecLen);
}

/* ---- black / white with local contrast (8×8 blocks, each judged against its 5×5 neighbourhood) ---- */
function binarize(g, w, h) {
  const B = 8, bw = Math.ceil(w / B), bh = Math.ceil(h / B), bp = new Float32Array(bw * bh), out = new Uint8Array(w * h);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let sum = 0, mn = 255, mx = 0, n = 0;
    for (let y = by * B; y < Math.min(h, by * B + B); y++) for (let x = bx * B; x < Math.min(w, bx * B + B); x++) { const v = g[y * w + x]; sum += v; if (v < mn) mn = v; if (v > mx) mx = v; n++; }
    let avg = sum / n;
    if (mx - mn <= 24) { avg = mn / 2; if (by > 0 && bx > 0) { const nb = (bp[(by - 1) * bw + bx] + 2 * bp[by * bw + bx - 1] + bp[(by - 1) * bw + bx - 1]) / 4; if (mn < nb) avg = nb; } }
    bp[by * bw + bx] = avg;
  }
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, c = 0;
    for (let yy = Math.max(0, by - 2); yy <= Math.min(bh - 1, by + 2); yy++) for (let xx = Math.max(0, bx - 2); xx <= Math.min(bw - 1, bx + 2); xx++) { s += bp[yy * bw + xx]; c++; }
    const t = s / c;
    for (let y = by * B; y < Math.min(h, by * B + B); y++) for (let x = bx * B; x < Math.min(w, bx * B + B); x++) out[y * w + x] = g[y * w + x] <= t ? 1 : 0;
  }
  return out;
}

/* ---- corner squares: 1:1:3:1:1 dark/light/dark/light/dark ---- */
const ratioOk = (r, tol = 0.5) => { const t = r[0] + r[1] + r[2] + r[3] + r[4]; if (t < 7) return false; const m = t / 7, v = m * tol; return Math.abs(m - r[0]) < v && Math.abs(m - r[1]) < v && Math.abs(3 * m - r[2]) < 3 * v && Math.abs(m - r[3]) < v && Math.abs(m - r[4]) < v; };
function crossCheck(bin, w, h, cx, cy, dx, dy, maxRun) {   // runs along a line through (cx, cy); returns [centre offset, total] or null
  const at = (k) => { const x = Math.round(cx + dx * k), y = Math.round(cy + dy * k); return x < 0 || y < 0 || x >= w || y >= h ? -1 : bin[y * w + x]; };
  const r = [0, 0, 0, 0, 0]; let k = 0;
  while (at(k) === 1) { r[2]++; k--; } if (at(k) === -1) return null;
  while (at(k) === 0 && r[1] <= maxRun) { r[1]++; k--; } if (at(k) === -1 || r[1] > maxRun) return null;
  while (at(k) === 1 && r[0] <= maxRun) { r[0]++; k--; } if (r[0] > maxRun) return null;
  k = 1; while (at(k) === 1) { r[2]++; k++; } if (at(k) === -1) return null;
  const start2 = k; while (at(k) === 0 && r[3] <= maxRun) { r[3]++; k++; } if (at(k) === -1 || r[3] > maxRun) return null;
  while (at(k) === 1 && r[4] <= maxRun) { r[4]++; k++; } if (r[4] > maxRun) return null;
  if (!ratioOk(r, 0.7)) return null;
  return [start2 - r[2] / 2, r[0] + r[1] + r[2] + r[3] + r[4]];
}
function findFinders(bin, w, h) {
  const cands = [], step = Math.max(1, Math.floor(h / 400));
  for (let y = 0; y < h; y += step) {
    const r = [0, 0, 0, 0, 0]; let cur = 0;
    for (let x = 0; x < w; x++) {
      const dark = bin[y * w + x] === 1;
      if (dark) { if (cur & 1) cur++; r[cur]++; }
      else if (cur & 1) r[cur]++;
      else if (cur === 0 && r[0] === 0) continue;   // light before the first dark run
      else if (cur === 4) { if (ratioOk(r)) check(x, y, r.slice()); r[0] = r[2]; r[1] = r[3]; r[2] = r[4]; r[3] = 1; r[4] = 0; cur = 3; }
      else { cur++; r[cur]++; }
    }
    if (cur === 4 && ratioOk(r)) check(w, y, r.slice());
  }
  function check(xEnd, y, r) {
    const tot = r[0] + r[1] + r[2] + r[3] + r[4], cx = xEnd - r[4] - r[3] - r[2] / 2;
    const v = crossCheck(bin, w, h, cx, y, 0, 1, tot); if (!v) return;
    const cy = y + v[0]; const hz = crossCheck(bin, w, h, cx, cy, 1, 0, tot); if (!hz) return;
    const cx2 = cx + hz[0], m = (tot + v[1] + hz[1]) / 21;
    for (const c of cands) if (Math.abs(c.x - cx2) <= m * 1.5 && Math.abs(c.y - cy) <= m * 1.5 && Math.abs(c.m - m) <= Math.max(1, c.m * 0.6)) { const n = c.n + 1; c.x = (c.x * c.n + cx2) / n; c.y = (c.y * c.n + cy) / n; c.m = (c.m * c.n + m) / n; c.n = n; return; }
    cands.push({ x: cx2, y: cy, m, n: 1 });
  }
  return cands;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function pickThree(cands) {
  const list = cands.filter(c => c.n >= 2).sort((a, b) => b.n - a.n).slice(0, 12), out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (let k = j + 1; k < list.length; k++) {
    const p = [list[i], list[j], list[k]], ms = p.map(q => q.m), mm = (ms[0] + ms[1] + ms[2]) / 3;
    if (Math.max(...ms) > Math.min(...ms) * 1.8) continue;
    const d = [[dist(p[1], p[2]), 0], [dist(p[0], p[2]), 1], [dist(p[0], p[1]), 2]].sort((a, b) => a[0] - b[0]);
    const [a, b, c] = d.map(x => x[0]); if (a < mm * 8) continue;
    const score = Math.abs(c * c - a * a - b * b) / (c * c) + Math.abs(a - b) / b * 0.5 + (Math.max(...ms) - Math.min(...ms)) / mm * 0.3 + 1.5 / Math.min(p[0].n, p[1].n, p[2].n);   // shape, and how many rows saw each square
    out.push({ score, tl: p[d[2][1]], o: p.filter((_, q) => q !== d[2][1]), m: mm });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, 6);
}

/* ---- homography from 4 point pairs ---- */
function homography(src, dst) {
  const A = [], bv = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); bv.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); bv.push(v); }
  const n = 8; for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-12) return null; [A[c], A[p]] = [A[p], A[c]]; [bv[c], bv[p]] = [bv[p], bv[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; bv[r] -= f * bv[c]; } }
  const h = bv.map((v, i) => v / A[i][i]);
  return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
}
function findAlign(bin, w, h, ex, ey, m) {   // a small dark square in a light ring, near (ex, ey)
  const R = Math.max(6, Math.round(m * 9)), lim = m * 2.2, found = [];
  const run = (x, y, dx, dy, want) => { let n = 0; while (n < lim * 2) { const xx = Math.round(x + dx * n), yy = Math.round(y + dy * n); if (xx < 0 || yy < 0 || xx >= w || yy >= h || bin[yy * w + xx] !== want) break; n++; } return n; };
  for (let y = Math.max(0, Math.round(ey - R)); y <= Math.min(h - 1, Math.round(ey + R)); y++) for (let x = Math.max(0, Math.round(ex - R)); x <= Math.min(w - 1, Math.round(ex + R)); x++) {
    if (bin[y * w + x] !== 1) continue;
    const l = run(x, y, -1, 0, 1), r = run(x, y, 1, 0, 1), cw = l + r - 1; if (cw < m * 0.5 || cw > m * 1.6) continue;
    const u = run(x, y, 0, -1, 1), d = run(x, y, 0, 1, 1), ch = u + d - 1; if (ch < m * 0.5 || ch > m * 1.6) continue;
    const cx = x + (r - l) / 2, cy = y + (d - u) / 2;
    const ok = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => { const o = (dx ? cw : ch) / 2 + 0.5; const wr = run(cx + dx * o, cy + dy * o, dx, dy, 0); if (wr < m * 0.5 || wr > m * 1.7) return false; const br = run(cx + dx * (o + wr), cy + dy * (o + wr), dx, dy, 1); return br >= m * 0.5; });   // the dark outer ring may touch dark data squares
    if (!ok) continue;
    const dd = Math.hypot(cx - ex, cy - ey); if (!found.some(f => Math.hypot(f.x - cx, f.y - cy) < m)) found.push({ x: cx, y: cy, d: dd });
  }
  return found.sort((a, b) => a.d - b.d).slice(0, 3);   // the nearest few: perspective can move it a long way
}

/* ---- the grid ---- */
function fnMap(ver) {
  const size = ver * 4 + 17, fn = new Uint8Array(size * size), set = (x, y) => { if (x >= 0 && y >= 0 && x < size && y < size) fn[y * size + x] = 1; };
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) set(cx + dx, cy + dy);
  for (let i = 0; i < size; i++) { set(i, 6); set(6, i); }
  const al = ALIGN[ver];
  for (const ay of al) for (const ax of al) { if ((ax === 6 && ay === 6) || (ax === 6 && ay === al[al.length - 1]) || (ax === al[al.length - 1] && ay === 6)) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy); }
  for (let i = 0; i <= 8; i++) { set(8, i); set(i, 8); } for (let i = 0; i < 8; i++) { set(size - 1 - i, 8); set(8, size - 1 - i); }
  if (ver >= 7) for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c); set(c, a); }
  return fn;
}
const FORMATS = (() => { const out = []; for (let v = 0; v < 32; v++) { let r = v << 10; for (let i = 14; i >= 10; i--) if ((r >>> i) & 1) r ^= 0x537 << (i - 10); out.push([((v << 10) | r) ^ 0x5412, v]); } return out; })();
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
const pop = v => { let c = 0; while (v) { c += v & 1; v >>>= 1; } return c; };

function decodeGrid(get, ver) {
  const size = ver * 4 + 17;
  let f1 = 0, f2 = 0;
  for (let i = 0; i <= 5; i++) f1 |= get(8, i) << i; f1 |= get(8, 7) << 6; f1 |= get(8, 8) << 7; f1 |= get(7, 8) << 8; for (let i = 9; i < 15; i++) f1 |= get(14 - i, 8) << i;
  for (let i = 0; i < 8; i++) f2 |= get(size - 1 - i, 8) << i; for (let i = 8; i < 15; i++) f2 |= get(8, size - 15 + i) << i;
  let best = null; for (const [word, v] of FORMATS) for (const f of [f1, f2]) { const d = pop(word ^ f); if (!best || d < best.d) best = { d, v }; }
  if (!best || best.d > 3) return null;
  const ecl = best.v >> 3, mask = best.v & 7; if (ecl !== 0) return null;   // Libi's codes are level M
  const fn = fnMap(ver), [ecLen, groups] = EC_M[ver], total = groups.reduce((s, [n, k]) => s + n * (k + ecLen), 0), cw = new Array(total).fill(0);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) { const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (fn[y * size + x] || i >= total * 8) continue; const bit = get(x, y) ^ (MASKS[mask](x, y) ? 1 : 0); if (bit) cw[i >>> 3] |= 0x80 >>> (i & 7); i++; } }
  const blocks = []; for (const [n, k] of groups) for (let q = 0; q < n; q++) blocks.push({ k, d: [] });
  let p = 0; const maxD = Math.max(...blocks.map(b => b.k));
  for (let r = 0; r < maxD; r++) for (const b of blocks) if (r < b.k) b.d.push(cw[p++]);
  for (let r = 0; r < ecLen; r++) for (const b of blocks) b.d.push(cw[p++]);
  const data = []; for (const b of blocks) { const ok = rsDecode(b.d, ecLen); if (!ok) return null; data.push(...ok); }
  let bp = 0; const read = n => { let v = 0; for (let q = 0; q < n; q++) { const byte = data[(bp >>> 3)]; if (byte === undefined) return -1; v = (v << 1) | ((byte >>> (7 - (bp & 7))) & 1); bp++; } return v; };
  const bytes = [];
  for (;;) { const mode = read(4); if (mode <= 0) break; if (mode !== 4) return null; const n = read(ver < 10 ? 8 : 16); if (n < 0) return null; for (let q = 0; q < n; q++) { const b = read(8); if (b < 0) return null; bytes.push(b); } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); } catch { return null; }
}

export function qrRead(gray, w, h) {
  const bin = binarize(gray, w, h), at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi < 0 || yi < 0 || xi >= w || yi >= h ? 0 : bin[yi * w + xi]; };
  for (const t of pickThree(findFinders(bin, w, h))) {
    const tl = t.tl; let [tr, bl] = t.o; const cross = (tr.x - tl.x) * (bl.y - tl.y) - (tr.y - tl.y) * (bl.x - tl.x); if (cross < 0) [tr, bl] = [bl, tr];
    /* module size measured along the lines between the squares (rows cut a turned square at a slant and read it too wide) */
    const along = (p, q) => { const d = dist(p, q), ux = (q.x - p.x) / d, uy = (q.y - p.y) / d, r = crossCheck(bin, w, h, p.x, p.y, ux, uy, t.m * 8); return r ? r[1] / 7 : 0; };
    const ms = [along(tl, tr), along(tr, tl), along(tl, bl), along(bl, tl)].filter(Boolean), m = ms.length ? ms.reduce((a, b) => a + b) / ms.length : t.m;
    const est = (dist(tl, tr) + dist(tl, bl)) / 2 / m + 7;
    const dims = [21, 25, 29, 33, 37, 41, 45, 49, 53, 57].filter(d => Math.abs(d - est) <= Math.max(4.5, est * 0.12)).sort((a, b) => Math.abs(a - est) - Math.abs(b - est));
    for (const dim of dims) {
      const ver = (dim - 17) / 4;
      const affine = (mx, my) => { const a = (mx - 3.5) / (dim - 7), b = (my - 3.5) / (dim - 7); return [tl.x + (tr.x - tl.x) * a + (bl.x - tl.x) * b, tl.y + (tr.y - tl.y) * a + (bl.y - tl.y) * b]; };
      const tries = [];
      if (ver >= 2) { const [ex, ey] = affine(dim - 6.5, dim - 6.5); for (const al of findAlign(bin, w, h, ex, ey, (dist(tl, tr) + dist(tl, bl)) / 2 / (dim - 7))) tries.push([[dim - 6.5, dim - 6.5], [al.x, al.y]]); }
      tries.push([[dim - 3.5, dim - 3.5], [tr.x + bl.x - tl.x, tr.y + bl.y - tl.y]]);
      for (const [src4, dst4] of tries) {
        const H = homography([[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5], src4], [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], dst4]); if (!H) continue;
        const text = decodeGrid((x, y) => { const [u, v] = H(x + 0.5, y + 0.5); return at(u, v); }, ver);
        if (text !== null) return text;
      }
    }
  }
  return null;
}
