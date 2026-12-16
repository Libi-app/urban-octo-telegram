// Vulnerability scan of Libi's third-party code (security checklist, Priority 2 and 5).
// Asks the public OSV database (https://osv.dev, which includes GitHub's advisory database) about every component in
// deps.lock.json that has an exact npm version. Runs in GitHub Actions on every push and weekly; needs network access.
//   node tools/osv-scan.mjs        exit code 1 if any known vulnerability affects the versions Libi ships
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'deps.lock.json'), 'utf8'));
const pkgs = [], skipped = [];
for (const c of lock.components) {
  const m = /^pkg:npm\/([^@]+)@([\w.\-]+)$/.exec(c.purl || '');
  if (m) pkgs.push({ c, name: m[1], version: m[2] }); else skipped.push(c.name);
}
const res = await fetch('https://api.osv.dev/v1/querybatch', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ queries: pkgs.map(p => ({ package: { ecosystem: 'npm', name: p.name }, version: p.version })) }) });
if (!res.ok) { console.error('OSV query failed: HTTP ' + res.status); process.exit(2); }
const out = (await res.json()).results || [];
let found = 0;
pkgs.forEach((p, i) => {
  const v = (out[i] && out[i].vulns) || [];
  found += v.length;
  console.log(`${v.length ? 'VULNERABLE' : 'ok        '}  ${p.name}@${p.version}${v.length ? '  ' + v.map(x => x.id).join(', ') : ''}`);
});
if (skipped.length) console.log(`not checkable by version (no npm release pinned; reviewed by hand with each three.js update): ${skipped.join(', ')}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Dependency scan\n${found ? `**${found} known vulnerabilit${found === 1 ? 'y' : 'ies'} found.**` : 'No known vulnerabilities in ' + pkgs.map(p => `${p.name}@${p.version}`).join(', ') + '.'}\n`);
process.exit(found ? 1 : 0);
