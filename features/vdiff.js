/* Libi feature module: Version diff (roadmap Phase 5 · Part 5, v14.31).
   Compare an earlier version of a model with the current one: added geometry in green, removed in red (a see-through ghost of
   the old version), parts that moved in yellow, and everything else in plain grey so the changes stand out.
   The old version is read from its saved files (Versions keeps them), both models are flattened to triangles in their own
   space, and workers/vdiff.js matches them in the background, once per pair. On Light quality, or with Unchanged switched
   off, only the changes are drawn. Nothing on the model changes; Done puts the model back. */
import * as THREE from 'three';
let X = null, S = null;
const C = { worker: null, wait: new Map(), seq: 0, cache: new Map(), on: null };
const COL = { same: 0x9aa0a8, added: 0x37c86a, moved: 0xf2c230, removed: 0xe5484d };

function worker() {
  if (!C.worker) { C.worker = new Worker('workers/vdiff.js'); C.worker.onmessage = e => { const f = C.wait.get(e.data.id); if (f) { C.wait.delete(e.data.id); f(e.data); } }; }
  return C.worker;
}
function run(a, b, q) { const id = ++C.seq; return new Promise(r => { C.wait.set(id, r); worker().postMessage({ id, a, b, q }, [a.buffer, b.buffer]); }); }

/* every triangle of a model, in the model's own space (so the viewer's centring doesn't count as a change) */
function triangles(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), parts = []; let n = 0;
  root.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || (o.userData && o.userData.ov)) return;
    const g = o.geometry, P = g.attributes.position, I = g.index, k = I ? I.count : P.count; if (k < 3) return;
    m.multiplyMatrices(inv, o.matrixWorld); const out = new Float32Array((k / 3 | 0) * 9);
    for (let i = 0; i < (k / 3 | 0) * 3; i++) { v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
    parts.push(out); n += out.length;
  });
  const all = new Float32Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return all;
}
function meshOf(t, pick, colour, opts = {}) {   /* a flat-shaded mesh of the picked triangles */
  const n = pick.length; if (!n) return null;
  const pos = new Float32Array(n * 9); for (let j = 0; j < n; j++) pos.set(t.subarray(pick[j] * 9, pick[j] * 9 + 9), j * 9);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.75, metalness: 0, side: THREE.DoubleSide, ...opts });
  const me = new THREE.Mesh(g, m); me.raycast = () => {}; me.userData.ov = 1; me.castShadow = !opts.transparent; return me;
}

async function compare(id, n) {
  const a = S.lib.assets.find(x => x.id === id), v = a && await S.db.get('versions', `${id}~${n}`); if (!a || !v) { X.toast('That version isn’t saved on this device.', 'err'); return null; }
  stop();
  if (!S.currentAsset() || S.currentAsset().id !== id) await S.openAsset(id);
  const root = X.model(); if (!root) return null;
  const key = `${id}|${n}|${a.version || 1}`;
  let res = C.cache.get(key);
  S.loading(true, `Comparing version ${n} with the current version`);
  try {
    if (!res) {
      const files = v.files.map(f => new File([f.data], f.name, { type: f.type || '' })), main = files.find(f => f.name === v.from.mainName) || files[0];
      const { obj } = await S.jobRun(j => S.parseModel(main, files.filter(f => f !== main), j));
      const ta = triangles(obj), tb = triangles(root);
      obj.traverse(o => { if (o.geometry) o.geometry.dispose(); });   /* only its triangles are kept */
      const box = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(tb.length ? tb : ta, 3)), q = Math.max(1e-7, box.getSize(new THREE.Vector3()).length() * 1e-5);
      const keepA = ta.slice(), keepB = tb.slice();   /* the worker takes the originals */
      const out = await run(ta, tb, q); if (out.error) throw new Error(out.error);
      res = { ta: keepA, tb: keepB, ...out, n, version: a.version || 1, name: a.name };
      C.cache.clear(); C.cache.set(key, res);   /* one pair kept: comparing again is instant */
    }
    show(res, root);
    return state();
  } catch (e) { X.logErr('version diff', e); X.toast('Could not compare: ' + (e.message || e), 'err'); stop(); return null; }
  finally { S.loading(false); }
}

function show(res, root) {
  const light = X.quality && X.quality() === 'light';   /* Light quality: draw the changes only */
  const grp = new THREE.Group(); grp.name = 'Version diff'; grp.userData.ov = 1; grp.matrixAutoUpdate = false; grp.matrix.copy(root.matrix);
  const same = [], add = [], mov = []; for (let i = 0; i < res.nb.length; i++) (res.nb[i] === 0 ? same : res.nb[i] === 1 ? add : mov).push(i);
  const M = {
    same: light ? null : meshOf(res.tb, same, COL.same),
    added: meshOf(res.tb, add, COL.added, { emissive: COL.added, emissiveIntensity: 0.25 }),
    moved: meshOf(res.tb, mov, COL.moved, { emissive: COL.moved, emissiveIntensity: 0.2 }),
    removed: meshOf(res.ta, res.ra, COL.removed, { transparent: true, opacity: 0.38, depthWrite: false, emissive: COL.removed, emissiveIntensity: 0.3 }),
  };
  if (M.removed) M.removed.renderOrder = 5;
  Object.values(M).forEach(m => m && grp.add(m));
  root.parent.add(grp); root.visible = false;
  C.on = { res, grp, M, root, showSame: !light, showRemoved: true, light };
  bar(); X.redraw(); X.emit('vdiff');
}
function stop() {
  const o = C.on; C.on = null;
  if (o) { o.grp.removeFromParent(); Object.values(o.M).forEach(m => { if (m) { m.geometry.dispose(); m.material.dispose(); } }); if (o.root) o.root.visible = true; X.redraw(); }
  const b = document.getElementById('cmpBar'); if (b) b.remove();
}
const fmt = n => n.toLocaleString('en-US');
function bar() {
  const o = C.on; if (!o) return; const c = o.res.counts, h = X.h;
  const old = document.getElementById('cmpBar'); if (old) old.remove();
  const dot = (col, txt, t) => h('span', { class: 'cmpk', title: t }, h('i', { style: `background:#${col.toString(16).padStart(6, '0')}` }), txt);
  const sw = (label, on, fn) => h('label', { class: 'cmpsw' }, h('input', { type: 'checkbox', checked: on || undefined, onchange: e => fn(e.target.checked) }), label);
  const none = !c.added && !c.removed && !c.movedParts;
  const b = h('div', { id: 'cmpBar', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'cmph' }, h('b', { text: `Version ${o.res.n} → current (version ${o.res.version})` }), h('span', { class: 'hint', text: `${fmt(c.oldTris)} → ${fmt(c.newTris)} triangles` })),
    none ? h('div', { class: 'cmpk', text: 'No changes to the geometry.' })
      : h('div', { class: 'cmpks' }, dot(COL.added, `${fmt(c.added)} added`, 'Triangles only in the current version'), dot(COL.removed, `${fmt(c.removed)} removed`, 'Triangles only in the old version (see-through)'),
          dot(COL.moved, `${c.movedParts} part${c.movedParts === 1 ? '' : 's'} moved`, 'Same shape, somewhere else'), dot(COL.same, `${fmt(c.same)} unchanged`, '')),
    h('div', { class: 'cmpacts' },
      o.light ? h('span', { class: 'hint', text: 'Light quality: changes only' }) : sw('Unchanged', o.showSame, v => { o.showSame = v; if (o.M.same) o.M.same.visible = v; X.redraw(); }),
      sw('Removed', o.showRemoved, v => { o.showRemoved = v; if (o.M.removed) o.M.removed.visible = v; X.redraw(); }),
      h('button', { class: 'btn primary', id: 'cmpDone', onclick: () => stop() }, 'Done')));
  document.body.append(b);
}
function state() { const o = C.on; return o ? { on: true, counts: o.res.counts, n: o.res.n, light: o.light, meshes: Object.fromEntries(Object.entries(o.M).map(([k, m]) => [k, m ? { tris: m.geometry.attributes.position.count / 3, visible: m.visible } : null])), modelHidden: !o.root.visible } : { on: false }; }

export function mount(ctx) {
  X = ctx; S = ctx.libx;
  X.on('model', () => { if (C.on && X.model() !== C.on.root) stop(); });
  return { compare, stop, state, libiRun: async () => ({ ok: true, text: 'Open Versions on a model and choose Compare next to an earlier version.' }) };
}
