// Writes the Content-Security-Policy <meta> into index.html and app/index.html.
// Inline scripts are allowed only by their SHA-256 hash, so injected code cannot run.
// Run before every commit:  node tools/seal.mjs
// For the claude.ai artifact copy (its sandbox adds its own scripts):  node tools/seal.mjs --strip index.html out.html
import fs from 'fs'; import crypto from 'crypto'; import path from 'path'; import { fileURLToPath } from 'url'; import { buildPrecache } from './precache.mjs'; import { checkDeps } from './deps.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RE_META = /<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, RE_RELAY = /<meta name="libi-relay"[^>]*>\n?/;
/* v14.12: the relay that introduces linked devices (relay/RELAY_URL): allowed in connect-src and handed to the page */
const RELAY = (() => { try { const u = new URL(fs.readFileSync(path.join(root, 'relay', 'RELAY_URL'), 'utf8').trim()); return u.protocol === 'wss:' ? u.origin.replace(/^https?/, 'wss') : ''; } catch { return ''; } })();
function csp(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  return ["default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "media-src 'self' blob:", "font-src 'self' data:", `connect-src 'self' data: blob:${RELAY && /features\/link\.js/.test(html) ? ' ' + RELAY : ''}`, "worker-src 'self' blob:", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "upgrade-insecure-requests",
    ...(/createPolicy\('default'/.test(html) ? ["require-trusted-types-for 'script'", "trusted-types default libi-parse"] : [])].join('; ');
}
/* v14.7 (S3): every module the page can load gets its SHA-256 in the import map (browsers refuse a module whose bytes differ),
   and every <link rel="modulepreload"> carries the same integrity. */
const walkJs = d => fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walkJs(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []) : [];
const sri = f => 'sha256-' + crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('base64');
function integrity(html) {
  const files = ['vendor/three', 'core', 'features', 'diag', 'workers'].flatMap(walkJs).map(f => f.split(path.sep).join('/')).sort();
  const map = Object.fromEntries(files.map(f => ['./' + f, sri(f)]));
  /* v14.14.1: Libi's own modules get an address that changes with their content (./features/link.js → ./features/link.js?v=…),
     so a browser can never pair a new page with a copy of a module it cached minutes earlier (GitHub Pages lets browsers keep
     files for 10 minutes; the fingerprint check then refused the old copy). The import map applies to every module the page
     loads, nested imports included. three.js keeps plain addresses: it only changes with an upgrade. */
  const own = files.filter(f => !f.startsWith('vendor/')), ver = f => map['./' + f].slice(7).replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  for (const f of own) map[`./${f}?v=${ver(f)}`] = map['./' + f];
  html = html.replace(/<script type="importmap">\n?([\s\S]*?)<\/script>/, (m, body) => {
    const j = JSON.parse(body); j.integrity = map;
    for (const k of Object.keys(j.imports)) if (/^\.\/(core|features|diag|workers)\//.test(k)) delete j.imports[k];
    for (const f of own) j.imports['./' + f] = `./${f}?v=${ver(f)}`;
    const lines = ['{ "imports": {', Object.entries(j.imports).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n'), '}, "integrity": {',
      Object.entries(map).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n'), '} }'];
    return '<script type="importmap">\n' + lines.join('\n') + '\n</script>';
  });
  return html.replace(/<link rel="modulepreload" href="([^"]+)"(?: integrity="[^"]*")?>/g, (m, href) => map[href] ? `<link rel="modulepreload" href="${href}" integrity="${map[href]}">` : m);
}
export function seal(html) {
  let bare = (html.includes('<script type="importmap">') ? integrity(html) : html).replace(RE_META, '').replace(RE_RELAY, '');
  const relayMeta = RELAY && /features\/link\.js/.test(bare) ? `<meta name="libi-relay" content="${RELAY}">\n` : '';
  return bare.replace('<head>\n', '<head>\n' + `<meta http-equiv="Content-Security-Policy" content="${csp(bare)}">\n` + relayMeta);
}
export const strip = html => html.replace(RE_META, '');   /* keeps the relay address */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--check') {   /* CI: fail if a release was not sealed (policy, fingerprints and offline list must match the files) */
    const bad = [];
    if (!checkDeps().ok) bad.push('third-party files differ from deps.lock.json');
    for (const f of ['index.html', 'app/index.html']) { const a = fs.readFileSync(path.join(root, f), 'utf8'); if (seal(a) !== a) bad.push(f + ' is not sealed (run node tools/seal.mjs)'); }
    if (!buildPrecache(true).same) bad.push('precache.json is out of date (run node tools/seal.mjs)');
    console.log(bad.length ? 'SEAL CHECK FAILED\n  ' + bad.join('\n  ') : 'seal check: index.html, app/index.html and precache.json match the files'); process.exit(bad.length ? 1 : 0);
  }
  if (process.argv[2] === '--strip') fs.writeFileSync(process.argv[4], strip(fs.readFileSync(process.argv[3], 'utf8')));
  else if (!checkDeps().ok) { console.error('Not sealed: a third-party file differs from deps.lock.json. Check it, then run node tools/deps.mjs --approve if the change is intended.'); process.exit(1); }
  else for (const f of ['index.html', 'app/index.html']) {
    const p = path.join(root, f), a = fs.readFileSync(p, 'utf8'), b = seal(a);
    if (a !== b) { fs.writeFileSync(p, b); console.log('sealed', f); } else console.log('already sealed', f);
  }
  if (process.argv[2] !== '--strip' && process.argv[2] !== '--check') buildPrecache();   /* the offline file list always matches what is in the repository */
}
