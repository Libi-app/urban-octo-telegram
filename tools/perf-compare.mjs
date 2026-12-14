// Libi release speed check — compare two results from diag/bench.js.
//   node tools/perf-compare.mjs docs/perf/v13.0.json docs/perf/v13.1.json
// Prints a table and exits with code 1 when something is more than 10% worse (startup size: more than 5% bigger).
// Small absolute changes are ignored (frame times under 0.5 ms, other times under 20 ms), so normal noise doesn't block a release.
import fs from 'fs';
const [a, b] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
const rows = [];
const add = (name, x, y, { limit = 0.10, minAbs = 20, unit = 'ms', lowerIsBetter = true } = {}) => {
  if (x == null || y == null) { rows.push([name, x ?? '–', y ?? '–', '', 'n/a']); return; }
  const d = y - x, rel = x ? d / x : 0, worse = lowerIsBetter ? d > 0 : d < 0;
  const bad = worse && Math.abs(rel) > limit && Math.abs(d) >= minAbs;
  rows.push([name, `${x} ${unit}`, `${y} ${unit}`, `${d >= 0 ? '+' : ''}${(rel * 100).toFixed(1)}%`, bad ? 'WORSE' : worse && Math.abs(rel) > limit ? 'noise' : 'ok']);
};
add('Startup page size', a.startup?.pageBytesUncompressed && Math.round(a.startup.pageBytesUncompressed / 1024), b.startup?.pageBytesUncompressed && Math.round(b.startup.pageBytesUncompressed / 1024), { limit: 0.05, minAbs: 5, unit: 'KB' });
add('Open heavy scene', a.open?.showMs, b.open?.showMs);
add('First frame', a.open?.firstFrameMs, b.open?.firstFrameMs);
add('Read 320K-tri GLB', a.parse?.ms, b.parse?.ms);
for (const m of ['light', 'balanced', 'quality']) {
  add(`Frame time ${m} (median)`, a.frame?.[m]?.medianMs, b.frame?.[m]?.medianMs, { minAbs: 0.5 });
  add(`Frame time ${m} (95%)`, a.frame?.[m]?.p95Ms, b.frame?.[m]?.p95Ms, { minAbs: 0.5 });
}
add('Freezes over 50 ms', a.freezes?.over50ms, b.freezes?.over50ms, { limit: 0, minAbs: 1, unit: '' });
add('Worst freeze', a.freezes?.worstMs, b.freezes?.worstMs, { minAbs: 30 });
// memory: things that must return to their starting count after closing models (a growing count is a leak)
const leakA = (a.memory?.leaked || []).length, leakB = (b.memory?.leaked || []).length;
rows.push(['Leaks after 5 opens', a.memory?.leaked ? (leakA ? a.memory.leaked.join(', ') : 'none') : '–', b.memory?.leaked ? (leakB ? b.memory.leaked.join(', ') : 'none') : '–', '', leakB ? 'WORSE' : 'ok']);
const w = [28, 14, 14, 9, 6];
console.log(['Measure', a.release, b.release, 'Change', ''].map((c, i) => String(c).padEnd(w[i])).join(' '));
rows.forEach(r => console.log(r.map((c, i) => String(c).padEnd(w[i])).join(' ')));
const fails = rows.filter(r => r[4] === 'WORSE');
console.log(fails.length ? `\n${fails.length} measure(s) more than the limit worse — fix before release.` : '\nNo measure is worse than the limit.');
process.exit(fails.length ? 1 : 0);
