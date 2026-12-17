// Reads every picture listed in DIR/cases.json with Libi's QR reader; prints a JSON summary. Usage: node qr_read.mjs DIR
import { qrRead } from '../../core/qrread.js';
import fs from 'fs'; import path from 'path';
const D = process.argv[2], cases = JSON.parse(fs.readFileSync(path.join(D, 'cases.json'), 'utf8')); let ok = 0, wrong = 0, worst = 0, sum = 0;
for (const c of cases) { const buf = fs.readFileSync(c.f), hdr = buf.toString('latin1', 0, 30).split(/\s+/), w = +hdr[1], h = +hdr[2], off = buf.length - w * h;
  const t0 = performance.now(), r = qrRead(new Uint8Array(buf.buffer, buf.byteOffset + off, w * h), w, h), dt = performance.now() - t0; sum += dt; worst = Math.max(worst, dt);
  if (r === c.t) ok++; else if (r !== null) wrong++; }
console.log(JSON.stringify({ n: cases.length, ok, wrong, avgMs: +(sum / cases.length).toFixed(1), worstMs: Math.round(worst) }));
