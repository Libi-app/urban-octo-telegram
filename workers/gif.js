/* Libi worker: GIF encoder (v14.35, turntable). Our own code: a palette of up to 256 colours per frame (median cut over a
   sample of its pixels), a light 4×4 ordered dither, each pixel mapped to the nearest palette colour (cached per 15-bit colour), LZW-compressed.
   Messages in:  { start, w, h, delay }  then { frame: ArrayBuffer RGBA, i } …  then { finish }
   Messages out: { ack: i } per frame, { blob } at the end, or { error }. */
let W = 0, H = 0, DELAY = 5, parts = [];
const bytes = a => new Uint8Array(a);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v - 7.5) * 0.9), clamp = v => v < 0 ? 0 : v > 255 ? 255 : v | 0;
function header() {
  const b = [], w16 = v => b.push(v & 255, v >> 8 & 255);
  b.push(...'GIF89a'.split('').map(c => c.charCodeAt(0))); w16(W); w16(H); b.push(0x00, 0, 0);   /* no global colour table: each frame has its own */
  b.push(0x21, 0xff, 11, ...'NETSCAPE2.0'.split('').map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0);   /* loop for ever */
  return bytes(b);
}
function medianCut(px, n) {   /* px: Uint8Array of RGB samples → up to n colours */
  let boxes = [{ idx: Uint32Array.from({ length: px.length / 3 }, (_, i) => i) }];
  const range = bx => { let lo = [255, 255, 255], hi = [0, 0, 0]; for (const i of bx.idx) for (let c = 0; c < 3; c++) { const v = px[i * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } bx.r = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]; bx.m = Math.max(...bx.r) * Math.log2(bx.idx.length + 1); return bx; };
  boxes.forEach(range);
  while (boxes.length < n) {
    boxes.sort((a, b) => b.m - a.m); const bx = boxes[0]; if (bx.idx.length < 2 || bx.m === 0) break;
    const c = bx.r.indexOf(Math.max(...bx.r)), s = Array.from(bx.idx).sort((a, b) => px[a * 3 + c] - px[b * 3 + c]), mid = s.length >> 1;
    boxes.splice(0, 1, range({ idx: Uint32Array.from(s.slice(0, mid)) }), range({ idx: Uint32Array.from(s.slice(mid)) }));
  }
  return boxes.map(bx => { let r = 0, g = 0, b = 0; for (const i of bx.idx) { r += px[i * 3]; g += px[i * 3 + 1]; b += px[i * 3 + 2]; } const k = bx.idx.length || 1; return [Math.round(r / k), Math.round(g / k), Math.round(b / k)]; });
}
function lzw(ix, minCode) {   /* GIF's variable-length LZW, emitted in 255-byte sub-blocks */
  const out = [], clear = 1 << minCode, eoi = clear + 1; let size = minCode + 1, next = eoi + 1, dict = new Map(), cur = -1, acc = 0, nb = 0, blk = [];
  const put = code => { acc |= code << nb; nb += size; while (nb >= 8) { blk.push(acc & 255); acc >>>= 8; nb -= 8; if (blk.length === 255) { out.push(255, ...blk); blk = []; } } };
  put(clear);
  for (let i = 0; i < ix.length; i++) {
    const k = ix[i]; if (cur < 0) { cur = k; continue; }
    const key = cur * 4096 + k, hit = dict.get(key);
    if (hit !== undefined) { cur = hit; continue; }
    put(cur); if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; } else { put(clear); dict = new Map(); size = minCode + 1; next = eoi + 1; }
    cur = k;
  }
  if (cur >= 0) put(cur); put(eoi); if (nb > 0) blk.push(acc & 255); if (blk.length) out.push(blk.length, ...blk); out.push(0);
  return out;
}
function frame(rgba) {
  const n = W * H, step = Math.max(1, Math.floor(n / 24000)), sm = new Uint8Array(Math.ceil(n / step) * 3); let s = 0;
  for (let p = 0; p < n; p += step) { sm[s++] = rgba[p * 4]; sm[s++] = rgba[p * 4 + 1]; sm[s++] = rgba[p * 4 + 2]; }
  const pal = medianCut(sm.subarray(0, s), 256), cache = new Int16Array(32768).fill(-1), ix = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const dz = BAYER[((p / W | 0) & 3) * 4 + (p % W & 3)];   /* light ordered dither: smooth skies and gradients don't band */
    const r = clamp(rgba[p * 4] + dz), g = clamp(rgba[p * 4 + 1] + dz), b = clamp(rgba[p * 4 + 2] + dz), key = (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
    let best = cache[key];
    if (best < 0) { let d = Infinity; for (let j = 0; j < pal.length; j++) { const c = pal[j], e = (c[0] - r) ** 2 * 2 + (c[1] - g) ** 2 * 4 + (c[2] - b) ** 2 * 3; if (e < d) { d = e; best = j; } } cache[key] = best; }
    ix[p] = best;
  }
  const bits = 8, size = 1 << bits, ct = []; for (let j = 0; j < size; j++) { const c = pal[j] || [0, 0, 0]; ct.push(c[0], c[1], c[2]); }
  const b = [0x21, 0xf9, 4, 0x04, DELAY & 255, DELAY >> 8 & 255, 0, 0,   /* graphic control: keep the frame, delay in 1/100 s */
    0x2c, 0, 0, 0, 0, W & 255, W >> 8 & 255, H & 255, H >> 8 & 255, 0x80 | (bits - 1), ...ct, bits, ...lzw(ix, bits)];
  return bytes(b);
}
self.onmessage = e => {
  const m = e.data;
  try {
    if (m.start) { W = m.w; H = m.h; DELAY = Math.max(2, m.delay | 0); parts = [header()]; return; }
    if (m.frame) { parts.push(frame(new Uint8Array(m.frame))); self.postMessage({ ack: m.i }); return; }
    if (m.finish) { parts.push(bytes([0x3b])); self.postMessage({ blob: new Blob(parts, { type: 'image/gif' }) }); parts = []; }
  } catch (err) { self.postMessage({ error: String(err && err.message || err) }); }
};
