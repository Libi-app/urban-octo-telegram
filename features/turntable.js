/* Libi feature module: turntable video, frame by frame (roadmap Phase 6 · Part 3, v14.35).

   Each frame is posed, drawn and captured in turn, then encoded, so the video is perfectly smooth even when the device is
   slow (the old live recording dropped frames when drawing fell behind).
   - MP4: the browser's own H.264 encoder (WebCodecs), written into an .mp4 file by the small writer below (our own code).
   - GIF: frames go to workers/gif.js (our own encoder: a palette per frame by median cut, LZW), so the page stays responsive.
     480 px wide at up to 20 fps (15 fps for long ones), looping.
   Cancel stops at the next frame. Nothing here runs unless a recording is started. */
let X = null, cancelFlag = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- a minimal MP4 (ISO BMFF) writer: one H.264 video track ---------------- */
function box(type, ...parts) {
  const body = parts.flat(), len = 8 + body.reduce((n, p) => n + p.byteLength, 0), out = new Uint8Array(len), dv = new DataView(out.buffer);
  dv.setUint32(0, len); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let o = 8; for (const p of body) { out.set(p instanceof Uint8Array ? p : new Uint8Array(p.buffer || p), o); o += p.byteLength; } return out;
}
const u8 = (...v) => new Uint8Array(v), u16 = v => u8(v >> 8 & 255, v & 255), u32 = v => u8(v >>> 24 & 255, v >> 16 & 255, v >> 8 & 255, v & 255);
const str = s => new Uint8Array([...s].map(c => c.charCodeAt(0))), zeros = n => new Uint8Array(n), full = (type, ver, flags, ...p) => box(type, u8(ver, flags >> 16 & 255, flags >> 8 & 255, flags & 255), ...p);
const MATRIX = [u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)];
function mp4({ w, h, fps, samples, avcC }) {
  const n = samples.length, durMs = Math.round(n * 1000 / fps), sizes = samples.map(s => s.data.byteLength), mdatLen = sizes.reduce((a, b) => a + b, 0);
  const keys = samples.map((s, i) => s.key ? i + 1 : 0).filter(Boolean);
  const moov = off => box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x00010000), u16(0x0100), zeros(10), ...MATRIX, zeros(24), u32(2)),
    box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durMs), zeros(8), u16(0), u16(0), u16(0), u16(0), ...MATRIX, u32(w << 16), u32(h << 16)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(fps), u32(n), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('Libi video\0')),
        box('minf',
          full('vmhd', 0, 1, zeros(8)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(h), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x0018), u16(0xffff), box('avcC', avcC))),
            full('stts', 0, 0, u32(1), u32(n), u32(1)),
            full('stss', 0, 0, u32(keys.length), ...keys.map(u32)),
            full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
            full('stsz', 0, 0, u32(0), u32(n), ...sizes.map(u32)),
            full('stco', 0, 0, u32(1), u32(off)))))));
  const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
  const m0 = moov(0), off = ftyp.byteLength + m0.byteLength + 8;   /* moov's size doesn't depend on the offset it holds */
  const mdatHead = new Uint8Array(8); new DataView(mdatHead.buffer).setUint32(0, 8 + mdatLen); mdatHead.set(str('mdat'), 4);
  return new Blob([ftyp, moov(off), mdatHead, ...samples.map(s => s.data)], { type: 'video/mp4' });
}

/* the frame as the encoder wants it: even width and height, at most 1920 px on the long side */
function sizer(src, maxLong, even = true) {
  const k = Math.min(1, maxLong / Math.max(src.width, src.height)); let w = Math.round(src.width * k), h = Math.round(src.height * k);
  if (even) { w -= w % 2; h -= h % 2; }
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d', { willReadFrequently: !even }); g.imageSmoothingQuality = 'high';
  return { w, h, c, grab: () => { g.drawImage(src, 0, 0, w, h); return g; } };
}
async function pickAvc(w, h, fps, bitrate) {
  for (const codec of ['avc1.640033', 'avc1.640028', 'avc1.4D0028', 'avc1.42E01F']) {
    const cfg = { codec, width: w, height: h, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality' };
    try { const r = await VideoEncoder.isConfigSupported(cfg); if (r && r.supported) return cfg; } catch {}
  }
  return null;
}

async function recordMP4(o, H) {
  const n = Math.max(2, Math.round(o.dur * o.fps)), sz = sizer(H.canvas, 1920);
  const cfg = await pickAvc(sz.w, sz.h, o.fps, Math.round(o.mbps * 1e6)); if (!cfg) throw new Error('this browser has no H.264 encoder. Pick GIF or WebM.');
  const samples = []; let avcC = null, fail = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); samples.push({ data: d, key: chunk.type === 'key' }); if (meta && meta.decoderConfig && meta.decoderConfig.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description.buffer ? meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset || 0, (meta.decoderConfig.description.byteOffset || 0) + meta.decoderConfig.description.byteLength) : meta.decoderConfig.description); }, error: e => { fail = e; } });
  enc.configure(cfg);
  for (let i = 0; i < n; i++) {
    if (cancelFlag || !H.stillHere()) { try { enc.close(); } catch {} throw new Error('Cancelled.'); }
    if (fail) throw fail;
    H.pose(i / n); H.draw(); sz.grab();   /* a frame for every step of the turn, however long it takes to draw */
    const vf = new VideoFrame(sz.c, { timestamp: Math.round(i * 1e6 / o.fps), duration: Math.round(1e6 / o.fps) });
    enc.encode(vf, { keyFrame: i % (o.fps * 2) === 0 }); vf.close();
    H.progress(i / n, 'Recording');
    while (enc.encodeQueueSize > 3) await sleep(4);
    if (i % 2 === 1) await sleep(0);   /* let the page breathe */
  }
  H.progress(1, 'Finishing'); await enc.flush(); enc.close(); if (fail) throw fail;
  if (!avcC || !samples.length) throw new Error('the encoder gave no video.');
  return { blob: mp4({ w: sz.w, h: sz.h, fps: o.fps, samples, avcC }), name: `${o.name}_turntable_${o.dur}s.mp4`, frames: samples.length, size: [sz.w, sz.h] };
}
async function recordGIF(o, H) {
  const fps = o.dur > 10 ? 15 : Math.min(20, o.fps), n = Math.max(2, Math.round(o.dur * fps)), sz = sizer(H.canvas, o.dur > 12 ? 360 : 480, false);
  const w = new Worker('workers/gif.js'); let done = null, fail = null;
  const result = new Promise((res, rej) => { done = res; fail = rej; });
  w.onmessage = e => { if (e.data.error) fail(new Error(e.data.error)); else if (e.data.blob) done(e.data.blob); else if (e.data.ack !== undefined) H.progress(0.5 + 0.5 * (e.data.ack + 1) / n, 'Making the GIF'); };
  w.onerror = e => fail(new Error(e.message || 'GIF encoder failed'));
  w.postMessage({ start: true, w: sz.w, h: sz.h, delay: Math.round(100 / fps) });
  try {
    for (let i = 0; i < n; i++) {
      if (cancelFlag || !H.stillHere()) throw new Error('Cancelled.');
      H.pose(i / n); H.draw(); const g = sz.grab(), im = g.getImageData(0, 0, sz.w, sz.h);
      w.postMessage({ frame: im.data.buffer, i }, [im.data.buffer]);
      H.progress(0.5 * (i + 1) / n, 'Recording');
      if (i % 2 === 1) await sleep(0);
    }
    w.postMessage({ finish: true });
    const blob = await result;
    return { blob, name: `${o.name}_turntable_${o.dur}s.gif`, frames: n, size: [sz.w, sz.h], fps };
  } finally { w.terminate(); }
}

export function mount(ctx) {
  X = ctx;
  return {
    async record(o, hooks) { cancelFlag = false; return o.fmt === 'gif' ? recordGIF(o, hooks) : recordMP4(o, hooks); },
    cancel: () => { cancelFlag = true; },
    mp4,   /* tests: the writer on its own */
  };
}
