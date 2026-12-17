/* Libi — QR code maker (v14.12). Libi's own code, no outside library. Byte mode, error correction level M, versions 1–10
   (up to 213 bytes: plenty for a link). Follows ISO/IEC 18004; every size is checked in the tests by decoding the result.
   qrMatrix(text) → { size, get(x, y) }      qrSvg(text, { px, margin }) → an SVG string (dark modules as one path) */
const EC_M = [null, [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]],
  [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/* ---- Reed–Solomon over GF(256), polynomial 0x11D ---- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsDivisor(n) { let r = [1]; for (let i = 0; i < n; i++) { const next = new Array(r.length + 1).fill(0); for (let j = 0; j < r.length; j++) { next[j] ^= r[j]; next[j + 1] ^= mul(r[j], EXP[i]); } r = next; } return r.slice(1); }
function rsRemainder(data, div) { const res = new Array(div.length).fill(0); for (const b of data) { const f = b ^ res.shift(); res.push(0); for (let i = 0; i < div.length; i++) res[i] ^= mul(div[i], f); } return res; }

function codewords(bytes) {
  let ver = 0;
  for (let v = 1; v <= 10; v++) { const cap = EC_M[v][1].reduce((s, [n, k]) => s + n * k, 0); if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) { ver = v; break; } }
  if (!ver) throw new Error('text too long for a QR code');
  const [ecLen, groups] = EC_M[ver], cap = groups.reduce((s, [n, k]) => s + n * k, 0);
  const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let p = 0; data.length < cap; p ^= 1) data.push(p ? 0x11 : 0xEC);
  const blocks = [], div = rsDivisor(ecLen); let k = 0;
  for (const [n, len] of groups) for (let i = 0; i < n; i++) { const d = data.slice(k, k + len); k += len; blocks.push({ d, e: rsRemainder(d, div) }); }
  const out = [], maxD = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.e[i]);
  return { ver, out };
}

function bch(v, gen, genBits) { let r = v << (genBits - 1); for (let i = 31; i >= genBits - 1; i--) if ((r >>> i) & 1) r ^= gen << (i - genBits + 1); return r; }

export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text)), { ver, out } = codewords(bytes), size = ver * 4 + 17;
  const m = new Uint8Array(size * size), fn = new Uint8Array(size * size);
  const set = (x, y, v, f = 1) => { m[y * size + x] = v ? 1 : 0; if (f) fn[y * size + x] = 1; };
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= size || y >= size) continue; const d = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const al = ALIGN[ver];
  for (const ay of al) for (const ax of al) { if ((ax === 6 && ay === 6) || (ax === 6 && ay === al[al.length - 1]) || (ax === al[al.length - 1] && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
  const format = mask => { const v = (0 << 3) | mask, b = ((v << 10) | bch(v, 0x537, 11)) ^ 0x5412;   // level M = 00
    for (let i = 0; i <= 5; i++) set(8, i, (b >>> i) & 1); set(8, 7, (b >>> 6) & 1); set(8, 8, (b >>> 7) & 1); set(7, 8, (b >>> 8) & 1);
    for (let i = 9; i < 15; i++) set(14 - i, 8, (b >>> i) & 1);
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, (b >>> i) & 1); for (let i = 8; i < 15; i++) set(8, size - 15 + i, (b >>> i) & 1);
    set(8, size - 8, 1); };
  format(0);
  if (ver >= 7) { const b = (ver << 12) | bch(ver, 0x1F25, 13); for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3), v = (b >>> i) & 1; set(a, c, v); set(c, a, v); } }
  let i = 0; const total = out.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) { const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y * size + x] && i < total) { m[y * size + x] = (out[i >>> 3] >>> (7 - (i & 7))) & 1; i++; } } }
  const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = k => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y * size + x] && MASKS[k](x, y)) m[y * size + x] ^= 1; };
  const penalty = () => { let p = 0; const at = (x, y) => m[y * size + x];
    for (let pass = 0; pass < 2; pass++) for (let a = 0; a < size; a++) { let run = 1; const line = [];
      for (let b = 0; b < size; b++) line.push(pass ? at(a, b) : at(b, a));
      for (let b = 1; b <= size; b++) { if (b < size && line[b] === line[b - 1]) run++; else { if (run >= 5) p += 3 + run - 5; run = 1; } }
      const s = line.join(''); for (const pat of ['10111010000', '00001011101']) { let k = s.indexOf(pat); while (k >= 0) { p += 40; k = s.indexOf(pat, k + 1); } } }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = at(x, y); if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) p += 3; }
    let dark = 0; for (const v of m) dark += v; p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p; };
  let best = 0, bestP = Infinity;
  for (let k = 0; k < 8; k++) { apply(k); format(k); const p = penalty(); if (p < bestP) { bestP = p; best = k; } apply(k); }
  apply(best); format(best);
  return { size, version: ver, mask: best, get: (x, y) => m[y * size + x] === 1 };
}

export function qrSvg(text, { px = 6, margin = 4, dark = '#000', light = '#fff' } = {}) {
  const q = qrMatrix(text), n = q.size + margin * 2; let d = '';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) d += `M${x + margin} ${y + margin}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * px}" height="${n * px}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
