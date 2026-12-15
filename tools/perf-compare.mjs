// Libi release speed check — compare two results from diag/bench.js.
//   node tools/perf-compare.mjs docs/perf/v13.1.1.json docs/perf/v13.2.json
// A result file holds { runs: [ ... ] } — each release is measured twice and the best of the runs counts.
// Limits (set 14 Dec 2026 after measuring the owner's laptop, whose built-in graphics vary by up to ~30% between runs):
//   frame time: worse by more than 25% AND at least 2 ms · open / file read: 10% and at least 20 ms
//   first frame after opening: best of 6 openings (v13.6 on), worse by more than 50% AND at least 50 ms
//   startup page size: 5% and at least 5 KB · freezes over 50 ms: any new one · leaks: any count that doesn't return to its start
import fs from 'fs';
const best = f => {
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), runs = j.runs || [j], r = structuredClone(runs[0]);
  const min = (get, set) => { const v = runs.map(get).filter(x => x != null); if (v.length) set(Math.min(...v)); };
  min(x => x.open?.showMs, v => r.open.showMs = v); min(x => x.open?.firstFrameMs, v => r.open.firstFrameMs = v); min(x => x.parse?.ms, v => r.parse.ms = v);
  for (const m of ['light', 'balanced', 'quality']) { min(x => x.frame?.[m]?.medianMs, v => r.frame[m].medianMs = v); min(x => x.frame?.[m]?.p95Ms, v => r.frame[m].p95Ms = v); }
  min(x => x.freezes?.over50ms, v => r.freezes.over50ms = v); min(x => x.freezes?.worstMs, v => r.freezes.worstMs = v);
  r.memory = { ...(r.memory || {}), leaked: [...new Set(runs.flatMap(x => x.memory?.leaked || []))] };
  return r;
};
const [a, b] = process.argv.slice(2).map(best);
const rows = [];
const add = (name, x, y, { limit = 0.10, minAbs = 20, unit = 'ms', lowerIsBetter = true } = {}) => {
  if (x == null || y == null) { rows.push([name, x ?? '–', y ?? '–', '', 'n/a']); return; }
  const d = y - x, rel = x ? d / x : 0, worse = lowerIsBetter ? d > 0 : d < 0;
  const bad = worse && Math.abs(rel) > limit && Math.abs(d) >= minAbs;
  rows.push([name, `${x} ${unit}`, `${y} ${unit}`, `${d >= 0 ? '+' : ''}${(rel * 100).toFixed(1)}%`, bad ? 'WORSE' : worse && Math.abs(rel) > limit ? 'noise' : 'ok']);
};
add('Startup page size', a.startup?.pageBytesUncompressed && Math.round(a.startup.pageBytesUncompressed / 1024), b.startup?.pageBytesUncompressed && Math.round(b.startup.pageBytesUncompressed / 1024), { limit: 0.05, minAbs: 5, unit: 'KB' });
add('Open heavy scene', a.open?.showMs, b.open?.showMs);
add('First frame (best of 6 opens)', a.open?.firstFrameMs, b.open?.firstFrameMs, { limit: 0.5, minAbs: 50 });   /* set 15 Dec 2026: one reading ranged 92–498 ms for the same code */
add('Read 320K-tri GLB', a.parse?.ms, b.parse?.ms);
for (const m of ['light', 'balanced', 'quality']) {
  add(`Frame time ${m} (median)`, a.frame?.[m]?.medianMs, b.frame?.[m]?.medianMs, { limit: 0.25, minAbs: 2 });
  add(`Frame time ${m} (95%)`, a.frame?.[m]?.p95Ms, b.frame?.[m]?.p95Ms, { limit: 0.25, minAbs: 3 });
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
