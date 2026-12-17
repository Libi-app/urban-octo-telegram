/* Libi worker (v14.13): reads a QR code from one camera picture, off the main thread so scanning never stalls the screen.
   Message in: { id, w, h, rgba: ArrayBuffer (w×h×4) }   Message out: { id, text | null } */
import { qrRead } from '../core/qrread.js';
self.onmessage = e => {
  const { id, w, h, rgba } = e.data || {}; let text = null;
  try {
    if (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w * h <= 4e6 && rgba instanceof ArrayBuffer && rgba.byteLength === w * h * 4) {
      const p = new Uint8Array(rgba), g = new Uint8Array(w * h);
      for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (p[j] * 77 + p[j + 1] * 150 + p[j + 2] * 29) >> 8;
      text = qrRead(g, w, h);
    }
  } catch { text = null; }
  self.postMessage({ id, text });
};
