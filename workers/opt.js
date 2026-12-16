/* Libi optimizer worker (module worker): runs optBuildCore off the main thread. */
import { BufferGeometry, BufferAttribute } from '../vendor/three/build/three.core.js';
import { optBuildCore } from './opt-core.js';
self.onmessage = async e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, { id, attrs, index, groups, mats, keep } = d;   /* v14.8: malformed messages get an error reply */
  try {
    if (!attrs || typeof attrs !== 'object' || !attrs.position || !Array.isArray(groups)) throw new Error('bad input: expected a geometry');
    const g = new BufferGeometry();
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, new BufferAttribute(a.array, a.itemSize, a.normalized));
    if (index) g.setIndex(new BufferAttribute(index, 1)); groups.forEach(x => g.addGroup(x.start, x.count, x.materialIndex));
    const out = await optBuildCore(g, mats, keep, (f, lbl) => self.postMessage({ id, prog: [f, lbl] }));
    if (!out) { self.postMessage({ id, geo: null }); return; }
    const tr = [], pa = {};
    for (const [k, a] of Object.entries(out.attributes)) { pa[k] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized }; tr.push(a.array.buffer); }
    const ix = out.index.array; tr.push(ix.buffer);
    self.postMessage({ id, geo: { attrs: pa, index: ix, groups: out.groups.map(x => ({ start: x.start, count: x.count, materialIndex: x.materialIndex })) }, stat: out.userData.optStat }, tr);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
