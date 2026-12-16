/* Libi parse worker (module worker): parses geometry-only formats (OBJ, STL, PLY) off the main thread.
   The loaders in ./loaders are the vendored three.js r187 loaders with their 'three' import pointed at three.core.js
   (module workers can't use the page's import map). Regenerate them with tools/vendor-three.mjs after a three.js update. */
import { OBJLoader } from './loaders/OBJLoader.js';
import { STLLoader } from './loaders/STLLoader.js';
import { PLYLoader } from './loaders/PLYLoader.js';

function packGeo(g, tr) {
  const attrs = {};
  for (const [k, a] of Object.entries(g.attributes)) { attrs[k] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized }; tr.push(a.array.buffer); }
  const index = g.index ? g.index.array : null; if (index) tr.push(index.buffer);
  return { attrs, index, groups: g.groups.map(x => ({ start: x.start, count: x.count, materialIndex: x.materialIndex })) };
}
const packMat = m => ({ type: m.type, name: m.name, color: m.color ? m.color.getHex() : 0xffffff, flatShading: !!m.flatShading, vertexColors: !!m.vertexColors, size: m.size, sizeAttenuation: m.sizeAttenuation });

self.onmessage = e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, { id, kind, buf } = d, tr = [];   /* v14.8: malformed messages get an error reply */
  try {
    if (!(buf instanceof ArrayBuffer) || !['obj', 'stl', 'ply'].includes(kind)) throw new Error('bad input: expected obj, stl or ply bytes');
    if (kind === 'obj') {
      const text = new TextDecoder().decode(buf), faces = (text.match(/^[ \t]*f[ \t]/gm) || []).length, mtllib = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map(m => m[1]);
      const grp = new OBJLoader().parse(text), nodes = [];
      for (const c of grp.children) {
        if (c.isMesh && !c.geometry.attributes.normal) c.geometry.computeVertexNormals();
        nodes.push({ type: c.isMesh ? 'mesh' : c.isLineSegments ? 'line' : 'points', name: c.name, geo: packGeo(c.geometry, tr), mats: (Array.isArray(c.material) ? c.material : [c.material]).map(packMat), multi: Array.isArray(c.material) });
      }
      self.postMessage({ id, nodes, faces, mtllib }, tr);
    } else if (kind === 'stl') {
      const g = new STLLoader().parse(buf); self.postMessage({ id, geo: packGeo(g, tr), hasColors: !!g.hasColors, alpha: g.alpha }, tr);
    } else if (kind === 'ply') {
      const g = new PLYLoader().parse(buf); self.postMessage({ id, geo: packGeo(g, tr) }, tr);
    } else throw new Error('unknown kind ' + kind);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
