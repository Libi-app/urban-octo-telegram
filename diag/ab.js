/* Libi — same-page A/B speed test. Not part of the app's UI and never loaded by normal use.
   Run-to-run noise on the reference laptop is ±2–3 ms, which is as large as the changes we look for. This test compares
   variants inside ONE page, switching between them every round, so the noise hits every variant equally.
   A variant is a CSS snippet and/or a setup function that is applied, measured, then undone.
     const ab = await import('./diag/ab.js');
     await ab.runAB(window.__viewer, [{ name: 'as is' }, { name: 'no chip', css: '#triChip{display:none!important}' }], { mode: 'light' })
   Returns per variant: the median of the per-round medians, and every round's median. */
import * as THREE from 'three';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const r2 = x => Math.round(x * 100) / 100;

function testScene(parts = 60, seg = [400, 40]) {   /* the same 1.92M-triangle scene as bench.js */
  const g = new THREE.Group(); g.name = 'libi-ab';
  const mats = [...Array(6)].map((_, i) => new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 6, 0.5, 0.5), roughness: 0.5, metalness: i % 2 }));
  for (let i = 0; i < parts; i++) { const m = new THREE.Mesh(new THREE.TorusKnotGeometry(0.3, 0.1, seg[0], seg[1]), mats[i % 6]); m.name = 'part' + i; m.position.set((i % 10) - 4.5, Math.floor(i / 10) * 0.9, 0); g.add(m); }
  return g;
}
async function finish(V) {
  const R = V.renderer, b = R.backend;
  if (b && b.device && b.device.queue) { await b.device.queue.onSubmittedWorkDone(); return; }
  const gl = (b && b.gl) || (R.getContext && R.getContext());
  if (gl) { const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
}
async function frames(V, n) {
  const ts = [], axis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) { V.camera.position.applyAxisAngle(axis, 0.04); V.controls.update(); const t = performance.now(); V.perf.draw(); await finish(V); ts.push(performance.now() - t); await sleep(4); }
  return median(ts);
}

export async function runAB(V, variants, opts = {}) {
  const mode = opts.mode || 'light', rounds = opts.rounds || 10, n = opts.frames || 30, ownScene = opts.scene !== false;
  const before = V.perf.PERF.mode;
  if (ownScene) { V.testShow(testScene(), 'A/B test'); await sleep(500); }
  V.setQuality(mode); await sleep(600);
  for (let t0 = performance.now(); V.perf.OPT.state === 'building' && performance.now() - t0 < 30000;) await sleep(250);
  await frames(V, 10);   /* warm-up */
  const res = variants.map(v => ({ name: v.name, rounds: [] }));
  for (let r = 0; r < rounds; r++) {
    const order = r % 2 ? [...variants.keys()].reverse() : [...variants.keys()];   /* alternate the order so neither variant always goes first */
    for (const i of order) {
      const v = variants[i]; let st = null, undo = null;
      if (v.css) { st = document.createElement('style'); st.textContent = v.css; document.head.append(st); }
      if (v.setup) undo = await v.setup(V);
      await sleep(150); await frames(V, 3);
      res[i].rounds.push(r2(await frames(V, n)));
      if (st) st.remove(); if (typeof undo === 'function') await undo();
    }
  }
  if (ownScene) V.clearViewer();
  V.setQuality(before);
  return { mode, rounds, frames: n, results: res.map(x => ({ name: x.name, medianMs: r2(median(x.rounds)), rounds: x.rounds })) };
}
