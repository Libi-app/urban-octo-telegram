// Dependency lock (security checklist, Priority 2).
// Every third-party file Libi ships is listed with its SHA-256 in deps.lock.json. A file that changes without being approved stops
// the release: tools/seal.mjs runs the check before it seals anything.
//   node tools/deps.mjs              check the vendored files against deps.lock.json (exit code 1 on any difference)
//   node tools/deps.mjs --approve    after a deliberate update (tools/vendor-three.mjs): record the files as approved and
//                                    rewrite sbom.cdx.json (the software bill of materials, CycloneDX 1.5)
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = p => p.split(path.sep).join('/');
const walk = d => fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');

/* What each third-party part is. Files are matched by path prefix; the first match wins. */
export const COMPONENTS = [
  { id: 'fflate', name: 'fflate', version: '0.8.3', license: 'MIT', purl: 'pkg:npm/fflate@0.8.3', url: 'https://github.com/101arrowz/fflate', files: ['vendor/three/examples/jsm/libs/fflate.module.js'] },
  { id: 'meshoptimizer', name: 'meshoptimizer (decoder, simplifier)', version: '1.1', license: 'MIT', purl: 'pkg:github/zeux/meshoptimizer@v1.1', url: 'https://github.com/zeux/meshoptimizer', files: ['vendor/three/examples/jsm/libs/meshopt_'] },
  { id: 'draco', name: 'Draco 3D decoder', version: 'as bundled with three.js r187', license: 'Apache-2.0', purl: 'pkg:github/google/draco', url: 'https://github.com/google/draco', files: ['vendor/three/examples/jsm/libs/draco/'] },
  { id: 'basis', name: 'Basis Universal transcoder', version: 'as bundled with three.js r187', license: 'Apache-2.0', purl: 'pkg:github/BinomialLLC/basis_universal', url: 'https://github.com/BinomialLLC/basis_universal', files: ['vendor/three/examples/jsm/libs/basis/'] },
  { id: 'ktx-parse', name: 'ktx-parse', version: 'as bundled with three.js r187', license: 'MIT', purl: 'pkg:npm/ktx-parse', url: 'https://github.com/donmccurdy/KTX-Parse', files: ['vendor/three/examples/jsm/libs/ktx-parse.module.js'] },
  { id: 'zstddec', name: 'zstddec', version: 'as bundled with three.js r187', license: 'MIT AND BSD-3-Clause', purl: 'pkg:npm/zstddec', url: 'https://github.com/donmccurdy/zstddec', files: ['vendor/three/examples/jsm/libs/zstddec.module.js'] },
  { id: 'three', name: 'three.js', version: '0.187.0 (r187)', license: 'MIT', purl: 'pkg:npm/three@0.187.0', url: 'https://github.com/mrdoob/three.js/tree/r187', files: ['vendor/three/', 'workers/loaders/'] },
];
const SKIP = /(^|\/)README[^/]*$|\.DS_Store$/;
export const lockedFiles = () => [...walk('vendor'), ...walk('workers/loaders')].map(rel).filter(f => !SKIP.test(f)).sort();
const compOf = f => COMPONENTS.find(c => c.files.some(p => f.startsWith(p)));

export function checkDeps({ quiet = false } = {}) {
  const lockPath = path.join(root, 'deps.lock.json');
  if (!fs.existsSync(lockPath)) return { ok: false, problems: ['deps.lock.json is missing — run node tools/deps.mjs --approve after checking the vendored files'] };
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')), now = lockedFiles(), problems = [];
  for (const f of now) { if (!lock.files[f]) problems.push('not approved: ' + f); else if (lock.files[f] !== sha(f)) problems.push('changed: ' + f); }
  for (const f of Object.keys(lock.files)) if (!now.includes(f)) problems.push('missing: ' + f);
  for (const f of now) if (!compOf(f)) problems.push('no component listed for: ' + f);
  if (!quiet) console.log(problems.length ? 'DEPENDENCY CHECK FAILED\n  ' + problems.join('\n  ') : `dependencies: ${now.length} files match deps.lock.json`);
  return { ok: !problems.length, problems };
}

function approve() {
  const files = {}; for (const f of lockedFiles()) files[f] = sha(f);
  const lock = { note: 'Approved third-party files and their SHA-256. Written by node tools/deps.mjs --approve; checked before every release.', approvedAt: new Date().toISOString().slice(0, 10),
    components: COMPONENTS.map(({ files: _f, ...c }) => c), files };
  fs.writeFileSync(path.join(root, 'deps.lock.json'), JSON.stringify(lock, null, 1) + '\n');
  const sbom = { bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
    metadata: { timestamp: new Date().toISOString(), component: { type: 'application', name: 'Libi', description: 'Browser-based 3D asset library and viewer', licenses: [{ license: { name: 'Proprietary' } }] } },
    components: COMPONENTS.map(c => ({ type: 'library', 'bom-ref': c.id, name: c.name, version: c.version, licenses: [{ expression: c.license }], purl: c.purl, externalReferences: [{ type: 'vcs', url: c.url }],
      components: Object.keys(files).filter(f => compOf(f) === c).map(f => ({ type: 'file', name: f, hashes: [{ alg: 'SHA-256', content: files[f] }] })) })) };
  fs.writeFileSync(path.join(root, 'sbom.cdx.json'), JSON.stringify(sbom, null, 1) + '\n');
  console.log(`approved ${Object.keys(files).length} files; wrote deps.lock.json and sbom.cdx.json`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { if (process.argv[2] === '--approve') approve(); else process.exit(checkDeps().ok ? 0 : 1); }
