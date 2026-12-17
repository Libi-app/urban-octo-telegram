// Writes QR codes made by Libi's own encoder as rows of 0/1, for the reader test and the fake camera. Usage: node qr_codes.mjs OUT.json [text…]
import { qrMatrix } from '../../core/qr.js';
import fs from 'fs';
const [out, ...given] = process.argv.slice(2), texts = given.length ? given : [];
if (!given.length) {
  const base = 'https://libi-app.github.io/urban-octo-telegram/#link=', abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let seed = 7; const rnd = n => { let s = ''; for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) >>> 0; s += abc[seed % 64]; } return s; };
  for (let i = 0; i < 20; i++) texts.push(base + rnd(43) + '&n=' + encodeURIComponent(['Windows PC', 'Android phone', 'Mac', 'iPhone'][i % 4]));
  for (const L of [5, 20, 40, 70, 120, 160, 200]) texts.push(('x' + rnd(300)).slice(0, L));
}
fs.writeFileSync(out, JSON.stringify(texts.map(t => { const q = qrMatrix(t), rows = []; for (let y = 0; y < q.size; y++) { let r = ''; for (let x = 0; x < q.size; x++) r += q.get(x, y) ? '1' : '0'; rows.push(r); } return { t, v: q.version, rows }; })));
