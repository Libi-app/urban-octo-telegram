/* Libi — release speed check (roadmap Phase 1 · Part 0). Not part of the app's UI and never loaded by normal use.
   Run in the live app on the reference PC:   const b = await import('./diag/bench.js'); await b.runBench(window.__viewer)
   It builds a fixed test scene (nothing is added to the library), measures it, then closes it and restores the quality setting.
   Results are saved as docs/perf/<release>.json and compared with tools/perf-compare.mjs.
   Works with the browser tab hidden: frames are drawn directly and timed until the graphics card has finished them. */
import * as THREE from 'three';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
const r1 = x => Math.round(x * 10) / 10;

/* The fixed test scene: 60 parts, 6 materials, 1.92 million triangles (a heavy game-ready asset). */
function testScene(parts = 60, seg = [400, 40]) {
  const g = new THREE.Group(); g.name = 'libi-bench';
  const mats = [...Array(6)].map((_, i) => new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 6, 0.5, 0.5), roughness: 0.5, metalness: i % 2 }));
  for (let i = 0; i < parts; i++) { const m = new THREE.Mesh(new THREE.TorusKnotGeometry(0.3, 0.1, seg[0], seg[1]), mats[i % 6]); m.name = 'part' + i; m.position.set((i % 10) - 4.5, Math.floor(i / 10) * 0.9, 0); g.add(m); }
  return g;
}

async function finish(V) {   /* wait until the graphics card has finished the submitted frame */
  const R = V.renderer, b = R.backend;
  if (b && b.device && b.device.queue) { await b.device.queue.onSubmittedWorkDone(); return; }   /* WebGPU */
  const gl = (b && b.gl) || (R.getContext && R.getContext());                                     /* WebGL fallback */
  if (gl) { const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
}
async function frameUntilDrawn(V, maxMs = 3000) { const t0 = performance.now(); while (performance.now() - t0 < maxMs) { if (V.perf.tickOnce() === 'drawn') { await finish(V); return performance.now() - t0; } await sleep(16); } return performance.now() - t0; }
/* the background optimiser (lighter copies of heavy models) restarts when the quality level changes; timing frames while it
   works gives noisy numbers, so wait for it to finish first */
async function optimiserIdle(V, maxMs = 30000) { const t0 = performance.now(); while (V.perf.OPT.state === 'building' && performance.now() - t0 < maxMs) await sleep(250); return Math.round(performance.now() - t0); }
async function timedFrames(V, n) {
  const ts = [], axis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) { V.camera.position.applyAxisAngle(axis, 0.04); V.controls.update(); const t = performance.now(); V.perf.draw(); await finish(V); ts.push(performance.now() - t); }
  return { medianMs: r1(median(ts)), p95Ms: r1(pct(ts, 0.95)) };
}

export async function runBench(V, opts = {}) {
  const out = { release: V.info().release, when: new Date().toISOString(), visible: document.visibilityState };
  const q0 = V.perf.PERF.mode, info = V.info();
  out.env = { renderer: info.renderer, canvas: info.canvas, pixelRatio: info.pixelRatio, ua: navigator.userAgent, threads: navigator.hardwareConcurrency };
  try { if (navigator.gpu && info.renderer === 'WebGPU') { const a = await navigator.gpu.requestAdapter(), i = a && a.info; if (i) out.env.gpu = [i.vendor, i.architecture, i.description].filter(Boolean).join(' · '); } } catch {}

  /* 1. startup: the page itself and everything fetched before the test began */
  const nav = performance.getEntriesByType('navigation')[0], res = performance.getEntriesByType('resource');
  out.startup = { pageKB: nav ? Math.round(nav.transferSize / 1024) : null, pageBytesUncompressed: nav ? nav.decodedBodySize : null, readyMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    filesFetched: res.length, fetchedKB: Math.round(res.reduce((s, e) => s + (e.transferSize || 0), 0) / 1024) };

  /* 2. open the heavy test scene: time to show it and draw the first frame */
  let t = performance.now(); V.testShow(testScene(), 'Speed check'); const showMs = performance.now() - t;
  const firstFrameMs = await frameUntilDrawn(V, 8000);
  out.open = { triangles: 0, showMs: Math.round(showMs), firstFrameMs: Math.round(firstFrameMs) };
  V.scene.traverse(o => { if (o.isMesh && o.parent && o.parent.name === 'libi-bench') out.open.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });

  /* 3. file reading speed: a 320K-triangle GLB made in memory, read by the same loader the app uses */
  try {
    const [{ GLTFExporter }, { GLTFLoader }] = await Promise.all([import('../vendor/three/examples/jsm/exporters/GLTFExporter.js'), import('../vendor/three/examples/jsm/loaders/GLTFLoader.js')]);
    const glb = await new GLTFExporter().parseAsync(testScene(10, [400, 40]), { binary: true });
    t = performance.now(); await new GLTFLoader().parseAsync(glb, ''); out.parse = { glbKB: Math.round(glb.byteLength / 1024), ms: Math.round(performance.now() - t) };
  } catch (e) { out.parse = { error: String(e && e.message || e) }; }

  /* 4. frame time at each quality level (the user's setting is restored afterwards).
     Laptop graphics change speed to save power, so one measurement can be twice as slow as the next. Each level is measured in
     3 interleaved rounds and the best round counts; all rounds are kept for information. */
  out.frame = {}; const rounds = opts.rounds || 3, modes = ['light', 'balanced', 'quality'], all = { light: [], balanced: [], quality: [] };
  for (let rd = 0; rd < rounds; rd++) for (const mode of modes) {
    V.setQuality(mode); await sleep(600); const optMs = await optimiserIdle(V); await frameUntilDrawn(V); await timedFrames(V, 5);
    all[mode].push({ ...(await timedFrames(V, opts.frames || 30)), optimiserMs: optMs });
  }
  for (const mode of modes) { const best = all[mode].reduce((a, b) => (b.medianMs < a.medianMs ? b : a)); out.frame[mode] = { medianMs: best.medianMs, p95Ms: best.p95Ms, rounds: all[mode].map(r => r.medianMs) }; }
  V.setQuality(q0); await sleep(300);

  /* 5. freezes: lighting changes that need new shaders, drawn the way the app draws (with the background-compile guard) */
  const long = []; let po = null;
  try { po = new PerformanceObserver(l => l.getEntries().forEach(e => long.push(e.duration))); po.observe({ type: 'longtask', buffered: false }); } catch {}
  const presets = ['neon', 'storm', 'campfire', 'winter', 'threepoint'], waits = [];
  for (const k of presets) { V.loadLightPreset(k); waits.push(Math.round(await frameUntilDrawn(V, 4000))); await sleep(200); }
  if (po) po.disconnect();
  out.freezes = { over50ms: long.length, worstMs: Math.round(Math.max(0, ...long)), lightingSwitchMs: waits, note: po ? '' : 'long-task timing not supported in this browser' };

  /* 6. memory: open and close the heavy scene 5 times. A web page can't force the browser's clean-up, so the browser's memory
     figure is for information only. The pass/fail check counts things that must return to where they started. */
  const heap = () => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
  const counts = () => { const m = (V.renderer.info && V.renderer.info.memory) || {}; let objs = 0; V.scene.traverse(() => objs++); return { geometries: m.geometries ?? null, textures: m.textures ?? null, sceneObjects: objs, optimiserItems: (V.perf.OPT.entries || []).length + (V.perf.OPT.all || []).length, lodItems: (V.perf.LOD.entries || []).length }; };
  V.clearViewer(); await sleep(800); await frameUntilDrawn(V); const c0 = counts(), h0 = heap();
  const ff = [out.open.firstFrameMs];
  for (let i = 0; i < 5; i++) { V.testShow(testScene(), 'Speed check'); ff.push(Math.round(await frameUntilDrawn(V, 8000))); await optimiserIdle(V, 8000); V.clearViewer(); await sleep(300); }
  /* the first frame after opening varies a lot on this laptop (92–498 ms for the same code), so 6 openings are timed and the best counts */
  out.open.firstFrameSamples = ff; out.open.firstFrameMs = Math.min(...ff);
  await sleep(1000); await frameUntilDrawn(V); const c1 = counts();
  const leaked = Object.keys(c0).filter(k => c0[k] != null && c1[k] != null && c1[k] > c0[k]);
  out.memory = { before: c0, after: c1, leaked, heapStartMB: h0, heapEndMB: heap(), note: 'heap figures are information only (browser clean-up timing varies)' };
  return out;
}
