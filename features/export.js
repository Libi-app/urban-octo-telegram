/* Libi feature module: export a model or a scene in other formats (v14.44, owner request: "export through a wide range of
   formats"). Library → a model's ⋯ → Export…, and Composition → Export…
   GLB / glTF use three.js's exporter (already in Libi). The others are written here, from the model as it is drawn:
     OBJ  .zip with OBJ + MTL + every texture (PNG)    FBX  binary FBX 7.4: every texture embedded, or (default) a zip with a textures folder
   v14.53: every texture travels (normal, roughness, metallic, AO, emissive, opacity, height), named <material>_<map>.png.
     STL  binary, millimetres (3D printing)             3MF  meshes with colours and the model's units (3D printing)
     STEP faceted surfaces (every triangle a flat face; CAD tools import it as a surface model, not smooth CAD geometry)
   Loaded only when an export starts. */
let X = null, THREE = null;

export const FORMATS = [
  { id: 'glb', name: 'GLB', ext: 'glb', tip: 'glTF binary: one file with materials, textures and animation. Best for the web, Blender, Unity, Unreal' },
  { id: 'gltf', name: 'glTF', ext: 'gltf', tip: 'The same as GLB in one readable .gltf file (data embedded)' },
  { id: 'fbx', name: 'FBX', ext: 'fbx', tip: 'For Maya, 3ds Max, Blender, Unity and Unreal: meshes, materials and every texture (binary FBX 7.4). With textures as files: a zip with the .fbx and a textures folder; unzip it and import the .fbx' },
  { id: 'obj', name: 'OBJ', ext: 'zip', tip: 'OBJ + MTL + every texture (base colour, normal, roughness, metallic…) in a zip. Opens in almost every 3D program' },
  { id: 'stl', name: 'STL', ext: 'stl', tip: 'For 3D printing: the shape only, in millimetres' },
  { id: '3mf', name: '3MF', ext: '3mf', tip: 'For 3D printing with colours and real units (Bambu, Prusa, Cura)' },
  { id: 'step', name: 'STEP', ext: 'step', tip: 'For CAD (Fusion, SolidWorks, FreeCAD): the surface as flat faces, a mesh rather than smooth CAD surfaces' },
];
/* textures as separate files by default where an engine import needs them (FBX), off where the file already holds them */
const TEX_DEFAULT = { glb: false, gltf: false, fbx: true, obj: true, stl: false, '3mf': false, step: false };
const TEX_OPT = new Set(['glb', 'gltf', 'fbx']), TEX_CHOICE = {};   /* what the export window last said, per format */
const PER_M = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 };
const unitOf = u => (u in PER_M ? u : 'm');
const safe = s => (String(s || 'model').replace(/[^\w\- .]+/g, '_').replace(/\s+/g, ' ').trim() || 'model').slice(0, 80);

/* ---------- the model as plain data: every visible mesh in world space (skinning and morphs applied) ---------- */
function flatten(root, scale = 1) {
  root.updateMatrixWorld(true);
  const meshes = [], mats = [], matIx = new Map(), p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverseVisible(o => {
    if (!o.isMesh || o.isInstancedMesh && !o.count || (o.userData && o.userData.ov)) return;
    const g = o.geometry, P = g && g.attributes.position; if (!P || !P.count) return;
    const N = g.attributes.normal, U = g.attributes.uv, list = Array.isArray(o.material) ? o.material : [o.material];
    const inst = o.isInstancedMesh ? o.count : 1, im = new THREE.Matrix4(), wm = new THREE.Matrix4();
    for (let k = 0; k < inst; k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, im); wm.multiplyMatrices(o.matrixWorld, im); } else wm.copy(o.matrixWorld);
      nm.getNormalMatrix(wm);
      const pos = new Float32Array(P.count * 3), nrm = N ? new Float32Array(P.count * 3) : null, uv = U ? new Float32Array(P.count * 2) : null;
      for (let i = 0; i < P.count; i++) {
        o.getVertexPosition ? o.getVertexPosition(i, p) : p.fromBufferAttribute(P, i); p.applyMatrix4(wm).multiplyScalar(scale); pos.set([p.x, p.y, p.z], i * 3);
        if (N) { n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nrm.set([n.x, n.y, n.z], i * 3); }
        if (U) { uv[i * 2] = U.getX(i); uv[i * 2 + 1] = U.getY(i); }
      }
      const idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: P.count }, (_, i) => i);
      const flip = wm.determinant() < 0;   /* a mirrored model: keep its faces pointing out */
      if (flip) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      const groups = (g.groups && g.groups.length ? g.groups : [{ start: 0, count: idx.length, materialIndex: 0 }]).map(gr => {
        const m = list[gr.materialIndex || 0] || list[0];
        if (!matIx.has(m)) { matIx.set(m, mats.length); mats.push(material(m, mats.length)); }
        return { start: gr.start, count: Math.min(gr.count, idx.length - gr.start), mat: matIx.get(m) };
      });
      /* a texture stored top-down (glTF) has its v measured from the top: OBJ, FBX and others measure from the bottom */
      if (uv) { const m0 = list[0]; if (m0 && m0.map && m0.map.flipY === false) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]; }
      meshes.push({ name: (o.name || 'Mesh') + (inst > 1 ? '_' + k : ''), pos, nrm, uv, idx, groups });
    }
  });
  return { meshes, mats };
}
function material(m, i) {
  const c = m && m.color ? m.color.clone() : new THREE.Color(0.8, 0.8, 0.8), e = m && m.emissive ? m.emissive.clone().multiplyScalar(m.emissiveIntensity ?? 1) : new THREE.Color(0, 0, 0);
  const s = c.clone().convertLinearToSRGB();   /* files store colours as seen (sRGB); OBJ's Kd too */
  return { name: safe((m && m.name) || 'Material_' + (i + 1)).replace(/ /g, '_'), color: [s.r, s.g, s.b].map(v => Math.min(1, v)), c8: [s.r, s.g, s.b].map(v => Math.round(Math.min(1, v) * 255)),
    emissive: [e.r, e.g, e.b], opacity: m && m.transparent ? (m.opacity ?? 1) : 1, rough: m && 'roughness' in m ? m.roughness : 0.6, metal: m && 'metalness' in m ? m.metalness : 0, map: m && m.map && m.map.image ? m.map : null, src: m || null };
}
/* a texture as PNG (null when its picture can't be read back, e.g. GPU-compressed KTX2). ch: one channel (0 R, 1 G, 2 B) as grey,
   for maps glTF packs together (occlusion R, roughness G, metallic B) */
async function png(tex, ch = -1) {
  const im = tex.image; if (!im || tex.isCompressedTexture) return null;
  const w = im.width || im.videoWidth || 0, h = im.height || im.videoHeight || 0; if (!w || !h) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: ch >= 0 });
  try {
    if (im.data) { const src = im.data, n = w * h, rgba = src.length === n * 4 ? new Uint8ClampedArray(src.buffer ? src.buffer.slice(src.byteOffset || 0, (src.byteOffset || 0) + n * 4) : src) : null;
      if (!rgba) return null; g.putImageData(new ImageData(rgba, w, h), 0, 0); }
    else g.drawImage(im, 0, 0, w, h);
    if (ch >= 0) { const d = g.getImageData(0, 0, w, h), p = d.data; for (let i = 0; i < p.length; i += 4) { const v = p[i + ch]; p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255; } g.putImageData(d, 0, 0); }
  } catch { return null; }
  return await new Promise(r => c.toBlob(r, 'image/png'));
}
/* v14.53 (owner: "export the textures too, so a model goes through to Unreal"): every texture of a material, as PNG files named the way
   game engines and DCC tools expect. Packed glTF maps are split into one picture each. */
const SLOTS = [['map', 'BaseColor'], ['normalMap', 'Normal'], ['roughnessMap', 'Roughness', 1], ['metalnessMap', 'Metallic', 2], ['aoMap', 'AO', 0], ['emissiveMap', 'Emissive'], ['alphaMap', 'Opacity', 1], ['bumpMap', 'Height']];
async function textureSet(m, i, cache) {
  const src = m.src, out = []; if (!src) return out;
  for (const [key, label, ch] of SLOTS) {
    const t = src[key]; if (!t || !t.image) continue;
    const packed = ch != null && ['roughnessMap', 'metalnessMap', 'aoMap'].some(k => k !== key && src[k] === t);
    const ck = (t.uuid || '') + ':' + (packed ? ch : -1);
    let b = cache.get(ck); if (b === undefined) { b = await png(t, packed ? ch : -1); cache.set(ck, b); }
    if (b) out.push({ key, label, file: `textures/${m.name}_${label}.png`, blob: b });
  }
  return out;
}
const enc = new TextEncoder(), f6 = v => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(6));

/* ---------- OBJ + MTL + textures (zip) ---------- */
async function toOBJ(D, base) {
  const cache = new Map();
  const out = [`# Exported by Libi\nmtllib ${base}.mtl\n`], mtl = ['# Exported by Libi\n'], files = []; let vo = 1, to = 1, no = 1;
  for (const [i, m] of D.mats.entries()) {
    mtl.push(`newmtl ${m.name}\nKd ${m.color.map(f6).join(' ')}\nKa 0 0 0\nKs ${m.metal > 0.5 ? '0.5 0.5 0.5' : '0.04 0.04 0.04'}\nNs ${Math.round((1 - m.rough) * 900 + 10)}\nKe ${m.emissive.map(f6).join(' ')}\nd ${f6(m.opacity)}\nillum 2\n`);
    const MTL = { map: 'map_Kd', normalMap: 'norm', roughnessMap: 'map_Pr', metalnessMap: 'map_Pm', aoMap: 'map_Ka', emissiveMap: 'map_Ke', alphaMap: 'map_d', bumpMap: 'map_bump' };
    for (const t of await textureSet(m, i, cache)) { files.push([t.file, t.blob]); mtl.push(`${MTL[t.key]} ${t.file}\n`); }
    mtl.push('\n');
  }
  for (const M of D.meshes) {
    const s = [`o ${M.name.replace(/\s+/g, '_')}\n`], n = M.pos.length / 3;
    for (let i = 0; i < n; i++) s.push(`v ${f6(M.pos[i * 3])} ${f6(M.pos[i * 3 + 1])} ${f6(M.pos[i * 3 + 2])}\n`);
    if (M.uv) for (let i = 0; i < n; i++) s.push(`vt ${f6(M.uv[i * 2])} ${f6(M.uv[i * 2 + 1])}\n`);
    if (M.nrm) for (let i = 0; i < n; i++) s.push(`vn ${f6(M.nrm[i * 3])} ${f6(M.nrm[i * 3 + 1])} ${f6(M.nrm[i * 3 + 2])}\n`);
    for (const g of M.groups) {
      s.push(`usemtl ${D.mats[g.mat].name}\n`);
      for (let t = g.start; t + 2 < g.start + g.count; t += 3) {
        const v = [M.idx[t], M.idx[t + 1], M.idx[t + 2]].map(k => `${k + vo}${M.uv ? '/' + (k + to) : M.nrm ? '/' : ''}${M.nrm ? '/' + (k + no) : ''}`); s.push(`f ${v.join(' ')}\n`);
      }
    }
    vo += n; if (M.uv) to += n; if (M.nrm) no += n; out.push(s.join(''));
  }
  const batch = await X.load('batch');
  return batch.zip([[base + '.obj', new Blob(out, { type: 'text/plain' })], [base + '.mtl', new Blob(mtl, { type: 'text/plain' })], ...files]);
}

/* ---------- STL (binary, millimetres) ---------- */
function toSTL(D) {
  let tris = 0; for (const M of D.meshes) tris += M.idx.length / 3 | 0;
  const buf = new ArrayBuffer(84 + tris * 50), dv = new DataView(buf); new Uint8Array(buf).set(enc.encode('Libi binary STL, millimetres').slice(0, 80)); dv.setUint32(80, tris, true);
  let o = 84; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  for (const M of D.meshes) for (let t = 0; t + 2 < M.idx.length; t += 3) {
    a.fromArray(M.pos, M.idx[t] * 3); b.fromArray(M.pos, M.idx[t + 1] * 3); c.fromArray(M.pos, M.idx[t + 2] * 3);
    nn.subVectors(c, b).cross(b.clone().sub(a)).normalize().negate();
    for (const v of [nn, a, b, c]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
    o += 2;
  }
  return new Blob([buf], { type: 'model/stl' });
}

/* ---------- 3MF (Z up, with colours and units) ---------- */
const UNIT_3MF = { m: 'meter', cm: 'centimeter', mm: 'millimeter', in: 'inch', ft: 'foot' };
async function to3MF(D, unit, title) {
  const x = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="', UNIT_3MF[unit], '" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    '<metadata name="Title">', title.replace(/[<&"]/g, ''), '</metadata>\n<metadata name="Application">Libi</metadata>\n<resources>\n<basematerials id="1">\n'];
  for (const m of D.mats) x.push(`<base name="${m.name}" displaycolor="#${m.c8.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}${Math.round(m.opacity * 255).toString(16).padStart(2, '0').toUpperCase()}"/>\n`);
  x.push('</basematerials>\n');
  let id = 2; const items = [];
  for (const M of D.meshes) {
    x.push(`<object id="${id}" name="${M.name.replace(/[<&"]/g, '')}" type="model"><mesh><vertices>\n`);
    for (let i = 0; i < M.pos.length; i += 3) x.push(`<vertex x="${f6(M.pos[i])}" y="${f6(-M.pos[i + 2])}" z="${f6(M.pos[i + 1])}"/>\n`);   /* Y up → Z up */
    x.push('</vertices><triangles>\n');
    for (const g of M.groups) for (let t = g.start; t + 2 < g.start + g.count; t += 3) x.push(`<triangle v1="${M.idx[t]}" v2="${M.idx[t + 1]}" v3="${M.idx[t + 2]}" pid="1" p1="${g.mat}"/>\n`);
    x.push('</triangles></mesh></object>\n'); items.push(id++);
  }
  x.push('</resources>\n<build>\n', ...items.map(i => `<item objectid="${i}"/>\n`), '</build>\n</model>\n');
  const ct = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n';
  const batch = await X.load('batch');
  const z = await batch.zip([['[Content_Types].xml', new Blob([ct])], ['_rels/.rels', new Blob([rels])], ['3D/3dmodel.model', new Blob(x)]]);
  return new Blob([z], { type: 'model/3mf' });
}

/* ---------- STEP (ISO 10303-21, AP214): each mesh a shell of flat faces ---------- */
const STEP_UNIT = { m: "(NAMED_UNIT(*) LENGTH_UNIT() SI_UNIT($,.METRE.))", cm: "(NAMED_UNIT(*) LENGTH_UNIT() SI_UNIT(.CENTI.,.METRE.))", mm: "(NAMED_UNIT(*) LENGTH_UNIT() SI_UNIT(.MILLI.,.METRE.))" };
function toSTEP(D, unit, title, scaleToMm) {
  const L = [], add = s => { L.push(s); return '#' + L.length; }, r = v => { const s = f6(v).toString(); return s.includes('.') || s.includes('e') ? s : s + '.'; };
  const k = scaleToMm;   /* inches and feet go out as millimetres (STEP's metric units are the safe choice) */
  const u = add(`${k !== 1 ? STEP_UNIT.mm : STEP_UNIT[unit]}`), ang = add("(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))"), sa = add("(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())");
  const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),${u},'distance_accuracy_value','confusion accuracy')`);
  const ctx = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((${u},${ang},${sa})) REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
  const app = add("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const pc = add(`PRODUCT_CONTEXT('',${app},'mechanical')`), name = title.replace(/'/g, '');
  const prod = add(`PRODUCT('${name}','${name}','',(${pc}))`);
  const pdf = add(`PRODUCT_DEFINITION_FORMATION('','',${prod})`), pdc = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const pd = add(`PRODUCT_DEFINITION('design','',${pdf},${pdc})`), pds = add(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${prod}))`);
  const shells = [], dirs = new Map(), dir = (x, y, z) => { const key = [x, y, z].map(f6).join(','); if (!dirs.has(key)) dirs.set(key, add(`DIRECTION('',(${r(x)},${r(y)},${r(z)}))`)); return dirs.get(key); };
  const origin = add(`CARTESIAN_POINT('',(0.,0.,0.))`), axis = add(`AXIS2_PLACEMENT_3D('',${origin},${dir(0, 0, 1)},${dir(1, 0, 0)})`);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  for (const M of D.meshes) {
    const pts = []; for (let i = 0; i < M.pos.length; i += 3) pts.push(add(`CARTESIAN_POINT('',(${r(M.pos[i] * k)},${r(M.pos[i + 1] * k)},${r(M.pos[i + 2] * k)}))`));
    const faces = [];
    for (let q = 0; q + 2 < M.idx.length; q += 3) {
      const [i0, i1, i2] = [M.idx[q], M.idx[q + 1], M.idx[q + 2]]; if (i0 === i1 || i1 === i2 || i0 === i2) continue;
      a.fromArray(M.pos, i0 * 3); b.fromArray(M.pos, i1 * 3); c.fromArray(M.pos, i2 * 3);
      n.subVectors(b, a).cross(t.subVectors(c, a)); if (n.lengthSq() < 1e-24) continue; n.normalize(); t.subVectors(b, a).normalize();
      const pl = add(`PLANE('',${add(`AXIS2_PLACEMENT_3D('',${pts[i0]},${dir(n.x, n.y, n.z)},${dir(t.x, t.y, t.z)})`)})`);
      const loop = add(`POLY_LOOP('',(${pts[i0]},${pts[i1]},${pts[i2]}))`);
      faces.push(add(`FACE_SURFACE('',(${add(`FACE_OUTER_BOUND('',${loop},.T.)`)}),${pl},.T.)`));
    }
    if (faces.length) shells.push(add(`OPEN_SHELL('${M.name.replace(/'/g, '')}',(${faces.join(',')}))`));
  }
  const sbsm = add(`SHELL_BASED_SURFACE_MODEL('',(${shells.join(',')}))`);
  const rep = add(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('${name}',(${axis},${sbsm}),${ctx})`);
  const srep = add(`SHAPE_REPRESENTATION('${name}',(${axis}),${ctx})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${pds},${srep})`);
  add(`SHAPE_REPRESENTATION_RELATIONSHIP('','',${srep},${rep})`);
  const now = new Date().toISOString().slice(0, 19);
  const head = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Libi export: faceted surfaces'),'2;1');\nFILE_NAME('${name}.step','${now}',(''),(''),'Libi','Libi','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n`;
  return new Blob([head, L.map((s, i) => `#${i + 1}=${s};\n`).join(''), 'ENDSEC;\nEND-ISO-10303-21;\n'], { type: 'model/step' });
}

/* ---------- FBX (binary 7.4) ---------- */
const FBX_HEAD = 'Kaydara FBX Binary  \x00\x1a\x00', FILE_ID = [0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1],
  FOOT_ID = [0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e], FOOT_MAGIC = [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b];
const CM_PER = { m: 100, cm: 1, mm: 0.1, in: 2.54, ft: 30.48 };
class W {   /* a growing little-endian byte writer */
  constructor() { this.b = new Uint8Array(1 << 16); this.n = 0; this.dv = new DataView(this.b.buffer); }
  room(k) { if (this.n + k <= this.b.length) return; let s = this.b.length; while (s < this.n + k) s *= 2; const nb = new Uint8Array(s); nb.set(this.b.subarray(0, this.n)); this.b = nb; this.dv = new DataView(nb.buffer); }
  u8(v) { this.room(1); this.b[this.n++] = v; } u32(v) { this.room(4); this.dv.setUint32(this.n, v, true); this.n += 4; } i32(v) { this.room(4); this.dv.setInt32(this.n, v, true); this.n += 4; }
  i16(v) { this.room(2); this.dv.setInt16(this.n, v, true); this.n += 2; } f64(v) { this.room(8); this.dv.setFloat64(this.n, v, true); this.n += 8; } f32(v) { this.room(4); this.dv.setFloat32(this.n, v, true); this.n += 4; }
  i64(v) { this.room(8); this.dv.setBigInt64(this.n, BigInt(v), true); this.n += 8; } bytes(a) { this.room(a.length); this.b.set(a, this.n); this.n += a.length; }
}
/* properties: ['S', str] ['I', n] ['L', n] ['D', x] ['C', bool] ['Y', n] ['F', x] ['R', u8] ['d', Float64Array|array] ['i', Int32Array|array] */
function node(name, props = [], kids = null) { return { name, props, kids }; }
function P(name, type, label, flags, ...v) { return node('P', [['S', name], ['S', type], ['S', label], ['S', flags], ...v]); }
function writeNode(w, nd) {
  const start = w.n; w.u32(0); w.u32(nd.props.length); w.u32(0); const nm = enc.encode(nd.name); w.u8(nm.length); w.bytes(nm);
  const p0 = w.n;
  for (const [t, v] of nd.props) {
    w.u8(t.charCodeAt(0));
    if (t === 'S' || t === 'R') { const s = t === 'S' ? enc.encode(v) : v; w.u32(s.length); w.bytes(s); }
    else if (t === 'I') w.i32(v); else if (t === 'L') w.i64(v); else if (t === 'D') w.f64(v); else if (t === 'F') w.f32(v); else if (t === 'Y') w.i16(v); else if (t === 'C') w.u8(v ? 1 : 0);
    else if (t === 'd' || t === 'i' || t === 'l' || t === 'f') { const sz = t === 'd' || t === 'l' ? 8 : 4; w.u32(v.length); w.u32(0); w.u32(v.length * sz); for (const x of v) t === 'd' ? w.f64(x) : t === 'i' ? w.i32(x) : t === 'l' ? w.i64(x) : w.f32(x); }
  }
  w.dv.setUint32(start + 8, w.n - p0, true);
  if (nd.kids) { for (const k of nd.kids) writeNode(w, k); w.bytes(new Uint8Array(13)); }
  w.dv.setUint32(start, w.n, true);
}
async function toFBX(D, unit, title, opts = {}, files = [], cache = new Map()) {
  let nextId = 1000000; const id = () => nextId++;
  const objects = [], conns = [], cmUnit = CM_PER[unit];
  const matIds = [];
  for (const [i, m] of D.mats.entries()) { matIds.push(await (async () => {
    const mid = id();
    objects.push(node('Material', [['L', mid], ['S', m.name + '\x00\x01Material'], ['S', '']], [node('Version', [['I', 102]]), node('ShadingModel', [['S', 'phong']]), node('MultiLayer', [['I', 0]]),
      node('Properties70', [], [P('DiffuseColor', 'Color', '', 'A', ['D', m.c8[0] / 255], ['D', m.c8[1] / 255], ['D', m.c8[2] / 255]), P('DiffuseFactor', 'Number', '', 'A', ['D', 1]),
        P('EmissiveColor', 'Color', '', 'A', ...m.emissive.map(v => ['D', Math.min(1, v)])), P('SpecularColor', 'Color', '', 'A', ['D', 0.2], ['D', 0.2], ['D', 0.2]), P('Shininess', 'Number', '', 'A', ['D', Math.round((1 - m.rough) * 100)]),
        P('TransparencyFactor', 'Number', '', 'A', ['D', 1 - m.opacity]), P('Opacity', 'Number', '', 'A', ['D', m.opacity])])]));
    /* every texture: linked in the FBX by the property engines read (DiffuseColor, NormalMap, …); embedded in a single .fbx,
       or referenced from the textures folder beside it when exported as a zip */
    const PROP = { map: 'DiffuseColor', normalMap: 'NormalMap', roughnessMap: 'ShininessExponent', metalnessMap: 'ReflectionFactor', aoMap: 'AmbientColor', emissiveMap: 'EmissiveColor', alphaMap: 'TransparentColor', bumpMap: 'Bump' };
    for (const t of await textureSet(m, i, cache)) {
      const tid = id(), vid = id(), fn = opts.folder ? t.file : t.file.replace(/^textures\//, ''), nm = `${m.name}_${t.label}`;
      const vk = [node('Type', [['S', 'Clip']]), node('Properties70', [], [P('Path', 'KString', 'XRefUrl', '', ['S', fn])]), node('UseMipMap', [['I', 0]]), node('Filename', [['S', fn]]), node('RelativeFilename', [['S', fn]])];
      if (!opts.folder) vk.push(node('Content', [['R', new Uint8Array(await t.blob.arrayBuffer())]]));
      objects.push(node('Video', [['L', vid], ['S', nm + '\x00\x01Video'], ['S', 'Clip']], vk));
      objects.push(node('Texture', [['L', tid], ['S', nm + '\x00\x01Texture'], ['S', '']], [node('Type', [['S', 'TextureVideoClip']]), node('Version', [['I', 202]]), node('TextureName', [['S', nm + '\x00\x01Texture']]),
        node('Properties70', [], [P('UseMaterial', 'bool', '', '', ['I', 1])]), node('Media', [['S', nm + '\x00\x01Video']]), node('FileName', [['S', fn]]), node('RelativeFilename', [['S', fn]]),
        node('ModelUVTranslation', [['D', 0], ['D', 0]]), node('ModelUVScaling', [['D', 1], ['D', 1]]), node('Texture_Alpha_Source', [['S', 'None']]), node('Cropping', [['I', 0], ['I', 0], ['I', 0], ['I', 0]])]));
      conns.push(node('C', [['S', 'OP'], ['L', tid], ['L', mid], ['S', PROP[t.key]]]), node('C', [['S', 'OO'], ['L', vid], ['L', tid]]));
      if (opts.folder) files.push([t.file, t.blob]);
    }
    return mid;
  })()); }
  let nModels = 0, nGeo = 0;
  for (const M of D.meshes) {
    const gid = id(), mdl = id(), used = [...new Set(M.groups.map(g => g.mat))], local = new Map(used.map((m, i) => [m, i]));
    const pvi = [], nrm = [], uvIdx = [], matArr = [];
    for (const g of M.groups) for (let t = g.start; t + 2 < g.start + g.count; t += 3) {
      const tri = [M.idx[t], M.idx[t + 1], M.idx[t + 2]]; pvi.push(tri[0], tri[1], -tri[2] - 1); matArr.push(local.get(g.mat));
      for (const k of tri) { if (M.nrm) nrm.push(M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]); if (M.uv) uvIdx.push(k); }
    }
    const layer = [node('Version', [['I', 100]])], kids = [node('Vertices', [['d', M.pos]]), node('PolygonVertexIndex', [['i', pvi]]), node('GeometryVersion', [['I', 124]])];
    if (M.nrm) { kids.push(node('LayerElementNormal', [['I', 0]], [node('Version', [['I', 101]]), node('Name', [['S', '']]), node('MappingInformationType', [['S', 'ByPolygonVertex']]), node('ReferenceInformationType', [['S', 'Direct']]), node('Normals', [['d', nrm]])])); layer.push(node('LayerElement', [], [node('Type', [['S', 'LayerElementNormal']]), node('TypedIndex', [['I', 0]])])); }
    if (M.uv) { kids.push(node('LayerElementUV', [['I', 0]], [node('Version', [['I', 101]]), node('Name', [['S', 'UVMap']]), node('MappingInformationType', [['S', 'ByPolygonVertex']]), node('ReferenceInformationType', [['S', 'IndexToDirect']]), node('UV', [['d', M.uv]]), node('UVIndex', [['i', uvIdx]])])); layer.push(node('LayerElement', [], [node('Type', [['S', 'LayerElementUV']]), node('TypedIndex', [['I', 0]])])); }
    kids.push(node('LayerElementMaterial', [['I', 0]], [node('Version', [['I', 101]]), node('Name', [['S', '']]), node('MappingInformationType', [['S', used.length > 1 ? 'ByPolygon' : 'AllSame']]), node('ReferenceInformationType', [['S', 'IndexToDirect']]), node('Materials', [['i', used.length > 1 ? matArr : [0]]])]));
    layer.push(node('LayerElement', [], [node('Type', [['S', 'LayerElementMaterial']]), node('TypedIndex', [['I', 0]])]));
    kids.push(node('Layer', [['I', 0]], layer));
    const nm = M.name.replace(/\x00/g, '');
    objects.push(node('Geometry', [['L', gid], ['S', nm + '\x00\x01Geometry'], ['S', 'Mesh']], kids));
    objects.push(node('Model', [['L', mdl], ['S', nm + '\x00\x01Model'], ['S', 'Mesh']], [node('Version', [['I', 232]]), node('Properties70', [], [P('Lcl Translation', 'Lcl Translation', '', 'A', ['D', 0], ['D', 0], ['D', 0]), P('Lcl Rotation', 'Lcl Rotation', '', 'A', ['D', 0], ['D', 0], ['D', 0]), P('Lcl Scaling', 'Lcl Scaling', '', 'A', ['D', 1], ['D', 1], ['D', 1])]), node('Shading', [['C', true]]), node('Culling', [['S', 'CullingOff']])]));
    conns.push(node('C', [['S', 'OO'], ['L', mdl], ['L', 0]]), node('C', [['S', 'OO'], ['L', gid], ['L', mdl]]), ...used.map(m => node('C', [['S', 'OO'], ['L', matIds[m]], ['L', mdl]])));
    nModels++; nGeo++;
  }
  const d = new Date(), nTex = objects.filter(o => o.name === 'Texture').length;
  const top = [
    node('FBXHeaderExtension', [], [node('FBXHeaderVersion', [['I', 1003]]), node('FBXVersion', [['I', 7400]]), node('EncryptionType', [['I', 0]]),
      node('CreationTimeStamp', [], [node('Version', [['I', 1000]]), node('Year', [['I', d.getFullYear()]]), node('Month', [['I', d.getMonth() + 1]]), node('Day', [['I', d.getDate()]]), node('Hour', [['I', d.getHours()]]), node('Minute', [['I', d.getMinutes()]]), node('Second', [['I', d.getSeconds()]]), node('Millisecond', [['I', 0]])]),
      node('Creator', [['S', 'Libi']])]),
    node('FileId', [['R', new Uint8Array(FILE_ID)]]), node('CreationTime', [['S', '1970-01-01 10:00:00:000']]), node('Creator', [['S', 'Libi']]),
    node('GlobalSettings', [], [node('Version', [['I', 1000]]), node('Properties70', [], [P('UpAxis', 'int', 'Integer', '', ['I', 1]), P('UpAxisSign', 'int', 'Integer', '', ['I', 1]), P('FrontAxis', 'int', 'Integer', '', ['I', 2]), P('FrontAxisSign', 'int', 'Integer', '', ['I', 1]),
      P('CoordAxis', 'int', 'Integer', '', ['I', 0]), P('CoordAxisSign', 'int', 'Integer', '', ['I', 1]), P('OriginalUpAxis', 'int', 'Integer', '', ['I', 1]), P('OriginalUpAxisSign', 'int', 'Integer', '', ['I', 1]),
      P('UnitScaleFactor', 'double', 'Number', '', ['D', cmUnit]), P('OriginalUnitScaleFactor', 'double', 'Number', '', ['D', cmUnit])])]),
    node('Documents', [], [node('Count', [['I', 1]]), node('Document', [['L', id()], ['S', 'Scene'], ['S', 'Scene']], [node('Properties70', []), node('RootNode', [['L', 0]])])]),
    node('References', []),
    node('Definitions', [], [node('Version', [['I', 100]]), node('Count', [['I', 1 + nModels + nGeo + D.mats.length + nTex * 2]]),
      node('ObjectType', [['S', 'GlobalSettings']], [node('Count', [['I', 1]])]), node('ObjectType', [['S', 'Model']], [node('Count', [['I', nModels]])]), node('ObjectType', [['S', 'Geometry']], [node('Count', [['I', nGeo]])]),
      node('ObjectType', [['S', 'Material']], [node('Count', [['I', D.mats.length]])]), ...(nTex ? [node('ObjectType', [['S', 'Texture']], [node('Count', [['I', nTex]])]), node('ObjectType', [['S', 'Video']], [node('Count', [['I', nTex]])])] : [])]),
    node('Objects', [], objects), node('Connections', [], conns), node('Takes', [], [node('Current', [['S', '']])]),
  ];
  const w = new W(); w.bytes(enc.encode(FBX_HEAD)); w.u32(7400);
  for (const n of top) writeNode(w, n);
  w.bytes(new Uint8Array(13)); w.bytes(new Uint8Array(FOOT_ID));
  let pad = ((w.n + 15) & ~15) - w.n; if (pad === 0) pad = 16; w.bytes(new Uint8Array(pad));
  w.u32(7400); w.bytes(new Uint8Array(120)); w.bytes(new Uint8Array(FOOT_MAGIC));
  void title; return new Blob([w.b.subarray(0, w.n)], { type: 'application/octet-stream' });
}

/* ---------- glTF ---------- */
async function toGLTF(root, binary, unit) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const k = PER_M[unit], p0 = root.position.clone(), s0 = root.scale.clone();
  if (k !== 1) { root.position.multiplyScalar(k); root.scale.multiplyScalar(k); root.updateMatrixWorld(true); }   /* glTF is in metres: scaled for the moment of export, same structure */
  try { const r = await new GLTFExporter().parseAsync(root, { binary, onlyVisible: true, animations: root.animations || [] }); return binary ? new Blob([r], { type: 'model/gltf-binary' }) : new Blob([JSON.stringify(r)], { type: 'model/gltf+json' }); }
  finally { root.position.copy(p0); root.scale.copy(s0); root.updateMatrixWorld(true); }
}

/* the file, in the format asked for. root: the model or scene (left as it was); unit: the model's length unit */
export async function exportAs(fmt, root, name, unit, opts = {}) {
  unit = unitOf(unit); const base = safe(name), F = FORMATS.find(f => f.id === fmt); if (!F) throw new Error('unknown format');
  const tex = opts.textures !== undefined ? !!opts.textures : fmt in TEX_CHOICE ? TEX_CHOICE[fmt] : TEX_DEFAULT[fmt];   /* v14.53: textures as files beside the model */
  let blob;
  if (fmt === 'glb' || fmt === 'gltf') {
    blob = await toGLTF(root, fmt === 'glb', unit);
    if (tex) { const D = flatten(root), cache = new Map(), files = [[`${base}.${F.ext}`, blob]];
      for (const [i, m] of D.mats.entries()) for (const t of await textureSet(m, i, cache)) files.push([t.file, t.blob]);
      if (files.length > 1) { const batch = await X.load('batch'); return { blob: await batch.zip(files), filename: `${base}.zip`, textures: files.length - 1 }; } }
  }
  else {
    const D = flatten(root, fmt === 'stl' ? PER_M[unit] * 1000 : 1);   /* STL: millimetres */
    if (!D.meshes.length) throw new Error('there are no surfaces to export');
    const tris = D.meshes.reduce((n, M) => n + M.idx.length / 3, 0);
    if (fmt === 'step' && tris > 300000) throw new Error(`it has ${Math.round(tris).toLocaleString('en-US')} faces, which would make a STEP file of about ${Math.round(tris * 350 / 1e6)} MB. Simplify it first (Library → Batch → Optimise) or pick another format`);   /* STEP: ~350 bytes a triangle */
    if (fmt === 'obj') blob = await toOBJ(D, base);
    else if (fmt === 'stl') blob = toSTL(D);
    else if (fmt === '3mf') blob = await to3MF(D, unit, base);
    else if (fmt === 'step') blob = toSTEP(D, unit, base, unit === 'in' || unit === 'ft' ? PER_M[unit] * 1000 : 1);
    else if (fmt === 'fbx') { const files = [];
      blob = await toFBX(D, unit, base, { folder: tex }, files);
      if (tex && files.length) { const batch = await X.load('batch'); return { blob: await batch.zip([[`${base}.fbx`, blob], ...files]), filename: `${base}.zip`, textures: files.length }; } }
  }
  return { blob, filename: `${base}.${F.ext}` };
}

/* the format picker: resolves to a format id, or null */
export function pick(title, sub, opts = {}) {
  let chosen = 'glb', ov = null, detail = opts.detail ? opts.detail.def || 'orig' : null;
  const grid = X.h('div', { class: 'xfgrid', role: 'radiogroup', 'aria-label': 'Format' });
  let texHook = () => {};
  const draw = () => { texHook(); grid.querySelectorAll('.xf').forEach(b => { const on = b.dataset.f === chosen; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); ov && (ov.querySelector('.xfnote').textContent = FORMATS.find(f => f.id === chosen).tip); };
  for (const f of FORMATS) grid.append(X.h('button', { class: 'xf', role: 'radio', 'data-f': f.id, onclick: () => { chosen = f.id; draw(); }, ondblclick: () => { chosen = f.id; const b = ov && ov.querySelector('.macts .btn.primary'); if (b) b.click(); } }, X.h('b', { text: f.name }), X.h('small', { text: '.' + f.ext })));
  /* v14.53 (owner): a model with an optimized copy can be exported either way; the original always stays in the library */
  let seg = null;
  if (opts.detail) { const D = opts.detail, fmtT = n => Math.round(n).toLocaleString('en-US');
    seg = X.h('div', { class: 'row xfdetail' }, X.h('label', { text: 'Detail' }), X.h('span', { class: 'seg', role: 'radiogroup', 'aria-label': 'Detail' },
      ...[['orig', `Original · ${fmtT(D.orig)}`], ['opt', `Optimized · ${fmtT(D.opt)}`]].map(([v, l]) => X.h('button', { 'data-v': v, role: 'radio', onclick: () => { detail = v; drawSeg(); } }, l))));
  }
  const drawSeg = () => seg && seg.querySelectorAll('button').forEach(b => { const on = b.dataset.v === detail; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  const tcb = X.h('input', { type: 'checkbox', onchange: e => { TEX_CHOICE[chosen] = e.target.checked; } });
  const texRow = X.h('label', { class: 'chk xftex', title: 'Every texture (base colour, normal, roughness, metallic, AO, emissive, opacity) as PNG files in a textures folder, zipped with the model. Unreal, Unity and Blender pick them up when you import the model from the unzipped folder.' }, tcb, X.h('span', { text: 'Textures as separate files (zip with a textures folder)' }));
  const drawTex = () => { const on = TEX_OPT.has(chosen); texRow.hidden = !on; tcb.checked = chosen in TEX_CHOICE ? TEX_CHOICE[chosen] : TEX_DEFAULT[chosen]; };
  const body = X.h('div', { class: 'xfwrap' }, sub ? X.h('p', { class: 'hint', text: sub }) : null, seg, grid, texRow, X.h('p', { class: 'hint xfnote' }));
  const p = X.libx.modal({ title, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', kind: 'primary', value: () => (opts.detail ? { fmt: chosen, detail } : chosen) }] });
  drawSeg();
  ov = [...document.querySelectorAll('.modal-ov')].pop(); draw();
  return p;
}

export async function mount(ctx) {
  X = ctx; THREE = await import('three');
  return { FORMATS, exportAs, pick, flatten: (r, s) => flatten(r, s) };
}
