/* Libi feature module: Texture inspector checks (roadmap Phase 5 · Part 4, v14.29).

   Loaded when Material → Textures is opened. For each map it works out, from a tiny 32 × 32 copy:
   - wrong colour settings: a colour map (base colour, emissive) set as data, or a data map (normal, roughness, metallic, AO,
     opacity, height) set as colour, or one picture used both ways;
   - a normal map used as colour, or a picture in the normal slot that doesn't look like a normal map;
   - the same picture loaded more than once (different files or copies with identical pixels);
   - memory on the graphics card, per map and in total (mip levels included; compressed maps by their real size).
   Nothing here changes the model. Results are kept per picture, so reopening the list costs nothing. */
import * as THREE from 'three';
let X = null;
const CACHE = new WeakMap();   /* picture → { mean, hash } */
const COLOUR = new Set(['map', 'emissiveMap', 'sheenColorMap', 'specularColorMap']);
const DATA = new Set(['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap', 'displacementMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap', 'sheenRoughnessMap', 'specularIntensityMap', 'anisotropyMap', 'lightMap']);
const NAME = { map: 'base colour', emissiveMap: 'emissive', normalMap: 'normal', roughnessMap: 'roughness', metalnessMap: 'metallic', aoMap: 'AO', alphaMap: 'opacity', bumpMap: 'height' };
const mb = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';   /* the same as Libi's own sizes */
const isSRGB = t => t.colorSpace === THREE.SRGBColorSpace || t.colorSpace === 'srgb';

function sample(tex, toCanvas) {   /* mean colour and a pixel fingerprint, from a 32 × 32 copy */
  const im = tex.image; if (!im) return null; if (CACHE.has(im)) return CACHE.get(im);
  let r = null;
  try {
    const c = toCanvas(tex, 32);
    if (c) {
      const s = document.createElement('canvas'); s.width = s.height = 16; const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data; let R = 0, G = 0, B = 0, A = 0, h = 2166136261 >>> 0;
      for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; A += d[i + 3]; for (let k = 0; k < 4; k++) h = Math.imul(h ^ (d[i + k] >> 3), 16777619) >>> 0; }
      const n = d.length / 4; r = { mean: [R / n / 255, G / n / 255, B / n / 255, A / n / 255], hash: h.toString(36) };
    }
  } catch { r = null; }
  CACHE.set(im, r); return r;
}
const looksNormal = m => m && m.mean[2] > 0.72 && Math.abs(m.mean[0] - 0.5) < 0.13 && Math.abs(m.mean[1] - 0.5) < 0.13;

export function gpuBytes(t) {
  if (t.isCompressedTexture && t.mipmaps && t.mipmaps.length) return t.mipmaps.reduce((s, m) => s + (m.data ? m.data.byteLength : 0), 0);
  const im = t.image || {}, w = im.width || im.naturalWidth || 0, h = im.height || im.naturalHeight || 0;
  return Math.round(w * h * 4 * (t.generateMipmaps !== false ? 4 / 3 : 1));
}

/* entries: [{ tex, mats:Set, slots:Set }]; toCanvas(tex, max) draws a reduced copy (Libi's own). Returns per-entry findings. */
export function check(entries, toCanvas) {
  const out = new Map(), byHash = new Map();
  for (const e of entries) {
    const f = { warns: [], gpu: gpuBytes(e.tex), uses: [] };
    /* how the picture is used: every material slot that points at it, with that texture's colour setting */
    for (const m of e.mats || []) for (const k in m) { const t = m[k]; if (t && t.isTexture && k !== 'envMap' && (t === e.tex || (t.image && t.image === e.tex.image))) f.uses.push({ k, srgb: isSRGB(t) }); }
    const col = f.uses.filter(u => COLOUR.has(u.k)), dat = f.uses.filter(u => DATA.has(u.k));
    if (col.some(u => !u.srgb)) f.warns.push({ k: 'cs-colour', t: `Colour map set as data: the ${NAME[col.find(u => !u.srgb).k] || 'colour'} will look too light`, fix: 'sRGB' });
    if (dat.some(u => u.srgb)) f.warns.push({ k: 'cs-data', t: `Data map set as colour: the ${NAME[dat.find(u => u.srgb).k] || 'data'} will shade wrongly`, fix: 'Linear' });
    if (col.length && dat.length && !f.warns.length) f.warns.push({ k: 'both', t: 'Used as both colour and data, so one of them shows wrongly' });
    const s = e.tex.isCompressedTexture ? null : sample(e.tex, toCanvas);
    if (s) {
      if (col.some(u => u.k === 'map') && looksNormal(s)) f.warns.push({ k: 'normal-as-colour', t: 'Looks like a normal map but is used as base colour' });
      if (dat.some(u => u.k === 'normalMap') && !looksNormal(s) && s.mean[3] > 0.9) f.warns.push({ k: 'not-normal', t: 'In the normal slot but doesn’t look like a normal map (a height or colour map?)' });
      const w = (e.tex.image && (e.tex.image.width || e.tex.image.naturalWidth)) || 0, h = (e.tex.image && (e.tex.image.height || e.tex.image.naturalHeight)) || 0;
      const key = s.hash + ':' + w + 'x' + h; if (!byHash.has(key)) byHash.set(key, []); byHash.get(key).push(e);
    }
    f.sample = s; out.set(e, f);
  }
  /* the same picture loaded more than once */
  for (const group of byHash.values()) if (group.length > 1) {
    const first = group[0];
    group.slice(1).forEach(e => { const f = out.get(e); f.dupOf = first; f.warns.push({ k: 'duplicate', t: `Same picture as “${first.name || 'another map'}”: loaded twice, ${mb(f.gpu)} of memory wasted` }); });
  }
  return out;
}

export function mount(ctx) {
  X = ctx;
  return { check, gpuBytes, state: () => ({ cached: true }) };
}
