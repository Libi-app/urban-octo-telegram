// Writes precache.json: every file Libi may need, so the service worker can save all of it the first time Libi opens and every
// file format, feature and worker works offline (roadmap Phase 1 · Part 2). Run automatically by tools/seal.mjs.
//   app: the app's own files (re-saved when they change; network-first while online)
//   lib: the vendored three.js files (saved once per three.js release; cache-first)
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = d => fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
const rel = p => p.split(path.sep).join('/');
const SKIP = /(^|\/)(LICENSE|README[^/]*|\.DS_Store)$|\.map$/;
export function buildPrecache(dry = false) {
  const app = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
    ...['core', 'features', 'workers'].flatMap(walk), 'diag/diagnostics.js'].map(rel).filter(f => !SKIP.test(f) && fs.existsSync(path.join(root, f)));
  const lib = walk('vendor').map(rel).filter(f => !SKIP.test(f));
  const size = f => fs.statSync(path.join(root, f)).size;
  const h = crypto.createHash('sha256'); [...app, ...lib].forEach(f => h.update(f + ':' + crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex') + '\n'));
  const sha = {}; [...app, ...lib].forEach(f => { sha[f] = 'sha256-' + crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('base64'); });   /* v14.7: the offline cache stores a file only if it matches */
  const out = { version: h.digest('hex').slice(0, 12), app: ['./', ...app], lib, sha, bytes: [...app, ...lib].reduce((s, f) => s + size(f), 0), files: app.length + lib.length + 1 };
  const p = path.join(root, 'precache.json'), txt = JSON.stringify(out, null, 1) + '\n';
  if (dry) return { same: fs.existsSync(p) && fs.readFileSync(p, 'utf8') === txt };
  if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== txt) { fs.writeFileSync(p, txt); console.log(`precache.json: ${out.files} files, ${(out.bytes / 1048576).toFixed(1)} MB`); }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) buildPrecache();
