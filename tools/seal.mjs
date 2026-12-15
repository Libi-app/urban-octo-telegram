// Writes the Content-Security-Policy <meta> into index.html and app/index.html.
// Inline scripts are allowed only by their SHA-256 hash, so injected code cannot run.
// Run before every commit:  node tools/seal.mjs
// For the claude.ai artifact copy (its sandbox adds its own scripts):  node tools/seal.mjs --strip index.html out.html
import fs from 'fs'; import crypto from 'crypto'; import path from 'path'; import { fileURLToPath } from 'url'; import { buildPrecache } from './precache.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RE_META = /<meta http-equiv="Content-Security-Policy"[^>]*>\n?/;
function csp(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  return ["default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "media-src 'self' blob:", "font-src 'self' data:", "connect-src 'self' data: blob:", "worker-src 'self' blob:", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
}
export function seal(html) {
  const bare = html.replace(RE_META, '');
  return bare.replace('<head>\n', '<head>\n' + `<meta http-equiv="Content-Security-Policy" content="${csp(bare)}">\n`);
}
export const strip = html => html.replace(RE_META, '');
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--strip') fs.writeFileSync(process.argv[4], strip(fs.readFileSync(process.argv[3], 'utf8')));
  else for (const f of ['index.html', 'app/index.html']) {
    const p = path.join(root, f), a = fs.readFileSync(p, 'utf8'), b = seal(a);
    if (a !== b) { fs.writeFileSync(p, b); console.log('sealed', f); } else console.log('already sealed', f);
  }
  if (process.argv[2] !== '--strip') buildPrecache();   /* the offline file list always matches what is in the repository */
}
