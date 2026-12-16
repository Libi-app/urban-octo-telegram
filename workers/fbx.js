/* Libi FBX worker (module worker): runs three's FBXLoader off the main thread and sends the result back as plain data plus transferable
   typed arrays. Textures are not loaded here (that needs the page): each texture records the address FBXLoader asked for, and the page
   loads it through its own loading manager. Embedded images (binary FBX) are sent back as bytes.
   Packed: object tree (Group/Object3D/Bone/Mesh/SkinnedMesh/Line/Points/lights/cameras), geometries (attributes, index, groups, morph
   attributes), materials (every plain property, colours, vectors, texture slots), skeletons, animation clips. */
import { Texture, TextureLoader, AnimationClip } from '../vendor/three/build/three.core.js';
import { FBXLoader } from './loaders/FBXLoader.js';

self.window = self.window || { innerWidth: 1, innerHeight: 1 };   // FBXLoader reads the window size for cameras without an aspect ratio
TextureLoader.prototype.load = function (url) { const t = new Texture(); t.userData.__url = (url && /^(blob:|data:)/.test(url)) ? url : (this.path || '') + url; return t; };

const NODE_TYPES = ['SkinnedMesh', 'Mesh', 'LineSegments', 'Line', 'Points', 'Bone', 'PerspectiveCamera', 'OrthographicCamera', 'DirectionalLight', 'PointLight', 'SpotLight', 'AmbientLight', 'HemisphereLight', 'RectAreaLight', 'Group'];
const typeOf = o => NODE_TYPES.find(t => o['is' + t] || o.type === t) || 'Object3D';
const plain = v => { try { return JSON.parse(JSON.stringify(v)); } catch { return {}; } };

async function pack(root) {
  const tr = [], nodes = [], geos = [], mats = [], texs = [], skels = [], gi = new Map(), mi = new Map(), ti = new Map(), si = new Map(), ni = new Map(), blobs = [];
  const attr = a => { const arr = a.isInterleavedBufferAttribute ? Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(i / a.itemSize | 0, i % a.itemSize)) : a.array; tr.push(arr.buffer); return { array: arr, itemSize: a.itemSize, normalized: a.normalized, name: a.name }; };
  const geo = g => {
    if (gi.has(g)) return gi.get(g); const i = geos.length; gi.set(g, i);
    const at = {}; for (const k in g.attributes) at[k] = attr(g.attributes[k]);
    const morph = {}; for (const k in g.morphAttributes) morph[k] = g.morphAttributes[k].map(attr);
    geos.push({ name: g.name, attrs: at, index: g.index ? attr(g.index) : null, groups: g.groups.map(x => ({ start: x.start, count: x.count, materialIndex: x.materialIndex })), morph, morphRel: g.morphTargetsRelative, userData: plain(g.userData) });
    return i;
  };
  const tex = t => {
    if (!t) return -1; if (ti.has(t)) return ti.get(t); const i = texs.length; ti.set(t, i);
    const url = t.userData.__url || '';
    const rec = { url, name: t.name, wrapS: t.wrapS, wrapT: t.wrapT, repeat: t.repeat.toArray(), offset: t.offset.toArray(), center: t.center.toArray(), rotation: t.rotation, colorSpace: t.colorSpace, flipY: t.flipY, channel: t.channel, mapping: t.mapping };
    if (url.startsWith('blob:')) blobs.push(fetch(url).then(r => r.blob()).then(async b => { rec.bytes = await b.arrayBuffer(); rec.type = b.type; rec.url = ''; tr.push(rec.bytes); URL.revokeObjectURL(url); }).catch(() => {}));
    texs.push(rec); return i;
  };
  const mat = m => {
    if (mi.has(m)) return mi.get(m); const i = mats.length; mi.set(m, i); const p = {};
    for (const k of Object.keys(m)) {
      if (k === 'uuid' || k === 'id' || k === 'type' || k === 'version' || k.startsWith('is') || k === 'userData') continue;
      const key = k.startsWith('_') ? k.slice(1) : k, v = m[k];
      if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') p[key] = v;
      else if (v && v.isColor) p[key] = { c: v.getHex() };
      else if (v && v.isVector2) p[key] = { v2: v.toArray() };
      else if (v && v.isTexture) p[key] = { t: tex(v) };
    }
    mats.push({ type: m.type, props: p, userData: plain(m.userData) }); return i;
  };
  root.traverse(o => { ni.set(o, nodes.length); nodes.push(null); });
  root.traverse(o => {
    const t = typeOf(o), n = { type: t, name: o.name, parent: o.parent && ni.has(o.parent) ? ni.get(o.parent) : -1, p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray(), visible: o.visible, castShadow: o.castShadow, receiveShadow: o.receiveShadow, frustumCulled: o.frustumCulled, renderOrder: o.renderOrder, userData: plain(o.userData) };
    if (o.geometry) n.geo = geo(o.geometry);
    if (o.material) { n.multi = Array.isArray(o.material); n.mat = [].concat(o.material).map(mat); }
    if (o.isSkinnedMesh && o.skeleton) {
      if (!si.has(o.skeleton)) { si.set(o.skeleton, skels.length); const inv = new Float32Array(o.skeleton.boneInverses.length * 16); o.skeleton.boneInverses.forEach((m, j) => inv.set(m.elements, j * 16)); tr.push(inv.buffer); skels.push({ bones: o.skeleton.bones.map(b => ni.has(b) ? ni.get(b) : -1), inv }); }
      n.skel = si.get(o.skeleton); n.bindMode = o.bindMode; n.bindMatrix = o.bindMatrix.toArray();
    }
    if (o.isLight) { n.light = {}; for (const k of ['intensity', 'distance', 'decay', 'angle', 'penumbra', 'width', 'height']) if (typeof o[k] === 'number') n.light[k] = o[k]; if (o.color) n.light.color = o.color.getHex(); if (o.groundColor) n.light.groundColor = o.groundColor.getHex(); if (o.target) n.light.target = o.target.position.toArray(); }
    if (o.isCamera) { n.cam = {}; for (const k of ['fov', 'aspect', 'near', 'far', 'zoom', 'left', 'right', 'top', 'bottom', 'focus', 'filmGauge', 'filmOffset']) if (typeof o[k] === 'number') n.cam[k] = o[k]; }
    nodes[ni.get(o)] = n;
  });
  await Promise.all(blobs);
  const anims = (root.animations || []).map(c => AnimationClip.toJSON(c));
  return { msg: { nodes, geos, mats, texs, skels, anims }, tr };
}

self.onmessage = async e => {
  const d = e.data && typeof e.data === 'object' ? e.data : {}, { id, buf } = d;   /* v14.8: malformed messages get an error reply */
  try {
    if (!(buf instanceof ArrayBuffer)) throw new Error('bad input: expected the file bytes');
    const root = new FBXLoader().parse(buf, '');
    const { msg, tr } = await pack(root);
    self.postMessage({ id, ...msg }, tr);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
