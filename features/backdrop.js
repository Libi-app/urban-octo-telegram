/* Libi feature module: Backdrops (roadmap Phase 6 · Part 1, v14.30). Picked from the Background button on the left toolbar.

   The set follows what 3D viewers and artists use most (Sketchfab, Marmoset, Substance, Vectary, KeyShot, product renders):
   solid dark / neutral grey / white, two-colour and vignette gradients, a light studio sweep, and the studio environment
   blurred behind the model. Plus any colour of your own. A backdrop lasts for the visit: Libi always opens on Dark (owner's choice, v14.31).
   v14.34: picture scenes (photo studio, showroom, overcast, sunset) that also light the model; see PICS.

   Cost: a gradient is drawn once into a small texture (dithered, so it doesn't band); the renderer draws it as one flat
   background pass, the same work as clearing the screen. WebGPU tone-maps background textures, so there the colours are
   corrected for the current tone mapping and exposure (the texture is redrawn only when the exposure changes), and the
   backdrop on screen matches its tile. Nothing runs between frames. */
import * as THREE from 'three';
let X = null;
export const LIST = [
  { id: 'dark', name: 'Dark', tip: 'Libi’s default: easy on the eyes, makes light and metal parts stand out', kind: 'solid', c: '#1f2227' },   /* v14.45: dark grey (was #0f1115) */
  { id: 'vignette', name: 'Vignette', tip: 'Dark with a soft glow behind the model, like a Marmoset beauty shot', kind: 'radial', stops: ['#30353f', '#16191f', '#07080a'] },
  { id: 'gradient', name: 'Classic', tip: 'Blue-grey gradient like Maya’s viewport: neither too dark nor too light', kind: 'linear', stops: ['#7d8898', '#4a525e', '#262a31'] },
  { id: 'grey', name: 'Neutral grey', tip: 'Mid grey: judge colours and materials without the background pushing them', kind: 'solid', c: '#767778' },
  { id: 'studio', name: 'Studio light', tip: 'A light studio sweep: bright behind, a little darker at the floor', kind: 'sweep', stops: ['#eef0f2', '#d9dce1', '#b3b8c0'] },
  { id: 'white', name: 'White', tip: 'Off-white, the usual product-shot background. Dark parts read best', kind: 'solid', c: '#f4f4f2' },
  { id: 'warm', name: 'Warm', tip: 'A warm brown-to-dark gradient: flattering for wood, skin and leather', kind: 'radial', stops: ['#5a4636', '#2c231d', '#120f0d'] },
  { id: 'env', name: 'Blurred studio', tip: 'The studio room the model is lit by, softly blurred behind it, like Sketchfab’s blurred environments', kind: 'env' },
];
/* v14.34 (Phase 6 · Part 2): picture scenes. Each is a small three.js scene rendered once into a light map (like Libi's studio),
   shown behind the model and, by default, lighting it, so reflections match what is behind. Built here, not downloaded:
   tiny, offline, and our own. */
export const PICS = [
  { id: 'pstudio', name: 'Photo studio', tip: 'Big softboxes in a grey studio: clean, even light and crisp reflections', lum: 0.55 },
  { id: 'showroom', name: 'Showroom', tip: 'A dark hall with long light strips in the ceiling: strong reflections, made for cars and glossy products', lum: 0.06 },
  { id: 'overcast', name: 'Overcast', tip: 'Outdoors under a bright cloudy sky: soft light from everywhere, no hard shadows', lum: 0.7 },
  { id: 'sunset', name: 'Sunset', tip: 'Low warm sun and a deep blue sky: dramatic, golden reflections', lum: 0.2 },
  /* v14.42 (owner request: ready-made environments for Composition) */
  { id: 'city', name: 'City street', tip: 'A sunny street between buildings: real-world reflections for cars, people and products', lum: 0.45 },
  { id: 'park', name: 'Park', tip: 'Grass, trees and a clear sky: soft green bounce light from below', lum: 0.5 },
  { id: 'garage', name: 'Parking garage', tip: 'Concrete, pillars and rows of strip lights: the classic car-shoot look', lum: 0.12 },
  { id: 'desert', name: 'Desert road', tip: 'Warm sand, red mesas and a high sun: bright, hard light', lum: 0.6 },
  { id: 'nightcity', name: 'Night city', tip: 'Lit windows and warm street lamps in the dark: moody, colourful reflections', lum: 0.04 },
];
const S = { id: 'dark', tex: null, key: '', custom: null, blur: 0.25, lights: true, env: new Map() };
function sky(stops, r = 50) {   /* a sky dome coloured by height: stops = [[height -1..1, [r, g, b]], …] (linear, may be brighter than 1) */
  const g = new THREE.SphereGeometry(r, 48, 24), P = g.attributes.position, col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const t = P.getY(i) / r; let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1], u = Math.min(1, Math.max(0, (t - t0) / ((t1 - t0) || 1)));
    for (let j = 0; j < 3; j++) col[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * u;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
}
function lamp(w, h, k, pos, colour = [1, 1, 1]) {   /* a glowing panel facing the middle */
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.material.color.setRGB(colour[0] * k, colour[1] * k, colour[2] * k);
  m.position.set(...pos); m.lookAt(0, 0, 0); return m;
}
function room(w, h, d, wall, floor, y0 = -1.5) {
  const g = new THREE.Group(), box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ side: THREE.BackSide })); box.material.color.setScalar(wall); box.position.y = y0 + h / 2; g.add(box);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial()); f.material.color.setScalar(floor); f.rotation.x = -Math.PI / 2; f.position.y = y0 + 0.01; g.add(f); return g;
}
function windows(lit, seed) {   /* a building facade: a grid of windows, some lit (night) or a mix of glass tones (day) */
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d'); let r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  g.fillStyle = lit ? '#0b0c10' : '#8c8478'; g.fillRect(0, 0, 128, 256);
  for (let y = 6; y < 250; y += 16) for (let x = 6; x < 124; x += 14) {
    if (lit) g.fillStyle = rnd() < 0.45 ? ['#ffd79a', '#fff1d0', '#9fd0ff', '#ffb870'][(rnd() * 4) | 0] : '#15171d';
    else g.fillStyle = ['#2c3d52', '#3d5269', '#24303e', '#55687c'][(rnd() * 4) | 0];
    g.fillRect(x, y, 9, 11);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function blocks(sc, lit, k, y0, rows) {   /* buildings along both sides of a street running along z */
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, tex = [windows(lit, 11), windows(lit, 23), windows(lit, 37)];
  for (const side of [-1, 1]) for (let z = -60; z < 60; z += 9) for (let row = 0; row < rows; row++) {
    const w = 7 + rnd() * 3, d = 7 + rnd() * 3, h = 8 + rnd() * 26, x = side * (11 + row * 12 + w / 2);
    const m = new THREE.MeshBasicMaterial({ map: tex[(rnd() * 3) | 0].clone() }); m.map.needsUpdate = true; m.map.repeat.set(w / 7, h / 14); m.color.setScalar(k);
    if (!lit) m.color.multiply(new THREE.Color().setHSL(0.08 + rnd() * 0.05, 0.25, 0.55 + rnd() * 0.2, THREE.SRGBColorSpace));
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y0 + h / 2, z + rnd() * 2); sc.add(b);
  }
}
function ground(sc, rgb, y0 = -1.5, size = 400) { const f = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial()); f.material.color.setRGB(...rgb); f.rotation.x = -Math.PI / 2; f.position.y = y0; sc.add(f); return f; }
function strip(sc, w, d, rgb, x, z, y = -1.49) { const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial()); f.material.color.setRGB(...rgb); f.rotation.x = -Math.PI / 2; f.position.set(x, y, z); sc.add(f); }
function buildPic(id) {
  const sc = new THREE.Scene();
  if (id === 'pstudio') {
    sc.add(room(20, 12, 20, 0.2, 0.28));
    sc.add(lamp(7, 3.5, 9, [0, 6, 0.5]), lamp(3, 5, 13, [-6.5, 2.5, 3], [1, 0.97, 0.92]), lamp(2.5, 4, 4, [6.5, 1.5, 4]), lamp(3, 5, 8, [3, 3, -7.5], [0.92, 0.96, 1]));
  } else if (id === 'showroom') {
    sc.add(room(32, 10, 32, 0.035, 0.05));
    for (let x = -8; x <= 8; x += 4) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 20), new THREE.MeshBasicMaterial()); s.material.color.setScalar(22); s.position.set(x, 8.3, 0); sc.add(s); }
    const glow = lamp(24, 3, 0.7, [0, 1.5, -15], [0.6, 0.75, 1]); sc.add(glow);
  } else if (id === 'overcast') {
    sc.add(sky([[-1, [0.18, 0.18, 0.17]], [-0.02, [0.32, 0.32, 0.3]], [0, [2.0, 2.02, 2.08]], [0.35, [1.55, 1.62, 1.75]], [1, [1.2, 1.3, 1.5]]]));
  } else if (id === 'sunset') {
    sc.add(sky([[-1, [0.03, 0.025, 0.025]], [-0.02, [0.08, 0.05, 0.04]], [0, [2.4, 0.95, 0.38]], [0.12, [0.9, 0.38, 0.32]], [0.4, [0.18, 0.14, 0.3]], [1, [0.04, 0.07, 0.2]]]));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 12), new THREE.MeshBasicMaterial()); sun.material.color.setRGB(70, 34, 13); sun.position.set(30, 4, -30); sc.add(sun);
  } else if (id === 'city') {
    sc.add(sky([[-1, [0.2, 0.2, 0.2]], [0, [1.25, 1.35, 1.5]], [0.3, [0.55, 0.75, 1.15]], [1, [0.25, 0.45, 0.95]]], 150));
    ground(sc, [0.07, 0.07, 0.075]); strip(sc, 4, 200, [0.22, 0.21, 0.2], -9, 0); strip(sc, 4, 200, [0.22, 0.21, 0.2], 9, 0);
    for (let z = -60; z < 60; z += 6) strip(sc, 0.18, 2.6, [0.7, 0.7, 0.66], 0, z, -1.48);
    blocks(sc, false, 1.1, -1.5, 2);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 24, 12), new THREE.MeshBasicMaterial()); sun.material.color.setRGB(80, 74, 64); sun.position.set(40, 90, 30); sc.add(sun);
  } else if (id === 'park') {
    sc.add(sky([[-1, [0.1, 0.16, 0.06]], [0, [1.3, 1.45, 1.6]], [0.25, [0.6, 0.85, 1.3]], [1, [0.3, 0.55, 1.1]]], 150));
    ground(sc, [0.06, 0.14, 0.035]); strip(sc, 3, 200, [0.32, 0.28, 0.22], 0, 0);
    let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const trunk = new THREE.MeshBasicMaterial(), leaf = new THREE.MeshBasicMaterial(); trunk.color.setRGB(0.07, 0.045, 0.03); leaf.color.setRGB(0.05, 0.13, 0.035);
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2, d = 9 + rnd() * 50, x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.abs(x) < 3) continue; const h = 3 + rnd() * 4, cr = 1.8 + rnd() * 2.4;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, h, 8), trunk); t.position.set(x, -1.5 + h / 2, z); sc.add(t);
      const c = new THREE.Mesh(new THREE.SphereGeometry(cr, 14, 10), leaf); c.position.set(x, -1.5 + h + cr * 0.6, z); sc.add(c);
    }
    const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 24, 12), new THREE.MeshBasicMaterial()); sun.material.color.setRGB(80, 76, 66); sun.position.set(-50, 80, 20); sc.add(sun);
  } else if (id === 'garage') {
    sc.add(room(60, 3.4, 60, 0.13, 0.09));
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial()); ceil.material.color.setScalar(0.1); ceil.rotation.x = Math.PI / 2; ceil.position.y = 1.89; sc.add(ceil);
    for (let x = -24; x <= 24; x += 6) for (let z = -24; z <= 24; z += 8) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 2.4), new THREE.MeshBasicMaterial()); s.material.color.setRGB(9, 9.5, 10); s.position.set(x, 1.85, z); sc.add(s); }
    const pil = new THREE.MeshBasicMaterial(); pil.color.setScalar(0.2);
    for (let x = -21; x <= 21; x += 14) for (let z = -21; z <= 21; z += 14) { if (!x && !z) continue; const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 3.4, 0.8), pil); p.position.set(x + 7, 0.2, z + 7); sc.add(p); }
    for (let x = -20; x <= 20; x += 3) strip(sc, 0.1, 5, [0.6, 0.55, 0.12], x, -9, -1.48), strip(sc, 0.1, 5, [0.6, 0.55, 0.12], x, 9, -1.48);
  } else if (id === 'desert') {
    sc.add(sky([[-1, [0.35, 0.25, 0.15]], [0, [1.7, 1.45, 1.15]], [0.2, [0.9, 1.0, 1.25]], [1, [0.35, 0.55, 1.05]]], 150));
    ground(sc, [0.42, 0.28, 0.16]); strip(sc, 7, 400, [0.06, 0.06, 0.065], 0, 0);
    for (let z = -120; z < 120; z += 8) strip(sc, 0.2, 3.5, [0.75, 0.62, 0.15], 0, z, -1.48);
    let seed = 9; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, rock = new THREE.MeshBasicMaterial(); rock.color.setRGB(0.32, 0.12, 0.06);
    for (let i = 0; i < 14; i++) { const a = rnd() * Math.PI * 2, d = 70 + rnd() * 40, w = 8 + rnd() * 18, h = 6 + rnd() * 14; const m = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.7, w, h, 7), rock); m.position.set(Math.cos(a) * d, -1.5 + h / 2, Math.sin(a) * d); sc.add(m); }
    const sun = new THREE.Mesh(new THREE.SphereGeometry(5, 24, 12), new THREE.MeshBasicMaterial()); sun.material.color.setRGB(110, 98, 80); sun.position.set(20, 100, -40); sc.add(sun);
  } else if (id === 'nightcity') {
    sc.add(sky([[-1, [0.01, 0.01, 0.012]], [0, [0.05, 0.045, 0.06]], [0.2, [0.015, 0.02, 0.045]], [1, [0.004, 0.006, 0.018]]], 150));
    ground(sc, [0.012, 0.012, 0.016]); strip(sc, 4, 200, [0.03, 0.03, 0.032], -9, 0); strip(sc, 4, 200, [0.03, 0.03, 0.032], 9, 0);
    blocks(sc, true, 2.2, -1.5, 2);
    const lampM = new THREE.MeshBasicMaterial(); lampM.color.setRGB(30, 18, 7);
    for (let z = -54; z <= 54; z += 12) for (const x of [-7.5, 7.5]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), lampM); l.position.set(x, 3.5, z); sc.add(l); }
    const moon = new THREE.Mesh(new THREE.SphereGeometry(3, 24, 12), new THREE.MeshBasicMaterial()); moon.material.color.setRGB(3, 3.2, 3.6); moon.position.set(-40, 70, -60); sc.add(moon);
  }
  return sc;
}
function envFor(id) {   /* made once per visit, then reused */
  if (S.env.has(id)) return S.env.get(id);
  const sc = buildPic(id), t = X.pmrem().fromScene(sc, 0.02, 0.1, 200).texture;
  sc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  S.env.set(id, t); return t;
}

/* the colour the texture must hold so that, after tone mapping, the screen shows `hex` */
function comp(hex) {
  const c = new THREE.Color(hex); const r = X.toneComp ? X.toneComp(c) : c;   /* linear in, linear out */
  return r.clone().convertLinearToSRGB();
}
function draw(b, canvas) {
  const W = 512, H = 384; canvas.width = W; canvas.height = H;   /* close to screen size, so the anti-banding grain stays fine (an 8 px-wide strip turned it into streaks) */
  const g = canvas.getContext('2d', { willReadFrequently: true }), st = b.stops.map(comp), css = c => `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
  let gr;
  if (b.kind === 'radial') { gr = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.5, W * 0.62); gr.addColorStop(0, css(st[0])); gr.addColorStop(0.55, css(st[1])); gr.addColorStop(1, css(st[2])); }
  else if (b.kind === 'sweep') { gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, css(st[0])); gr.addColorStop(0.62, css(st[1])); gr.addColorStop(1, css(st[2])); }
  else { gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, css(st[0])); gr.addColorStop(0.55, css(st[1])); gr.addColorStop(1, css(st[2])); }
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const im = g.getImageData(0, 0, W, H), d = im.data; let s = 1234567;   /* ±1 step of noise: gradients don't band (a fixed seed, so it never shimmers) */
  for (let i = 0; i < d.length; i += 4) { s = (s * 1103515245 + 12345) >>> 0; const n = ((s >>> 16) & 3) - 1.5; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
}
function lum(hex) { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
function keyNow() { return X.renderer.toneMapping + '|' + X.renderer.toneMappingExposure; }

/* ---------------- v14.39: your own picture ----------------
   A 360° panorama (about twice as wide as tall) surrounds the model like a picture scene and can light it; an ordinary photo
   fills the background behind it ('cover': never stretched) and can tint the light (off by default: a flat photo only gives a
   rough colour cast). Kept on this device only (IndexedDB, downscaled), so it's there to pick again; Libi still opens on Dark. */
const MINE = 'backdrop:mine', M = { rec: null, canvas: null, raw: null, env: null, envKey: '', lights: null, blur: 0 };   /* your picture starts sharp */
const isPano = (w, h) => w >= 1024 && Math.abs(w / h - 2) < 0.12;
async function mineRec() { if (M.rec) return M.rec; try { const r = await X.libx.db.get('extras', MINE); if (r && r.data instanceof Blob) M.rec = r; } catch {} return M.rec; }
async function useFile(file) {
  if (!file || !(/^image\//.test(file.type) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(file.name || ''))) throw new Error('that file isn’t a picture');
  if (file.size > 60 * 1048576) throw new Error('that picture is over 60 MB');
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('that picture couldn’t be read'); }
  const pano = isPano(bmp.width, bmp.height), max = pano ? 4096 : 2560, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  const blob = await new Promise(r => c.toBlob(b => r(b), 'image/webp', 0.9)) || await new Promise(r => c.toBlob(b => r(b), 'image/jpeg', 0.9));
  if (!blob) throw new Error('that picture couldn’t be kept');
  const rec = { id: MINE, kind: 'backdrop', name: String(file.name || 'picture').slice(0, 120), pano, w: c.width, h: c.height, type: blob.type, data: blob, at: Date.now() };
  await X.libx.db.put('extras', rec); M.rec = rec; M.raw = null; M.lights = null; if (M.env) { M.env.dispose(); M.env = null; }
  return apply('mine');
}
async function removeMine() { try { await X.libx.db.delMany([['extras', MINE]]); } catch {} M.rec = null; M.raw = null; if (M.env) { M.env.dispose(); M.env = null; } if (S.id === 'mine') apply('dark'); return state(); }
async function mineInfo() { const r = await mineRec(); return r ? { name: r.name, pano: !!r.pano, w: r.w, h: r.h, url: URL.createObjectURL(r.data) } : null; }
async function rawCanvas() {   /* the stored picture, decoded once per visit */
  if (M.raw) return M.raw; const r = await mineRec(); if (!r) return null;
  const bmp = await createImageBitmap(r.data), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close();
  M.raw = c; return c;
}
function avgLum(c) { const t = document.createElement('canvas'); t.width = t.height = 16; const g = t.getContext('2d'); g.drawImage(c, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; return s / 256; }
function mineEnv(raw) {   /* the light from it: the picture wrapped round the scene, filtered (made once per picture) */
  if (M.env) return M.env;
  const t = new THREE.CanvasTexture(raw); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  M.env = X.pmrem().fromEquirectangular(t).texture; t.dispose(); return M.env;
}
function drawFlat(raw, c) {   /* the photo, blurred by the Blur slider, into the backdrop canvas */
  const W = Math.min(raw.width, 2048), H = Math.round(raw.height * W / raw.width); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d'); g.filter = M.blur > 0 ? `blur(${Math.round(M.blur * 24 * W / 1024)}px)` : 'none'; g.drawImage(raw, 0, 0, W, H); g.filter = 'none';
}
async function applyMine(opts) {
  const r = await mineRec(), raw = r && await rawCanvas(); if (!raw) return apply('dark');
  if (S.id !== 'mine') return state();   // something else was picked while it loaded
  if (M.lights === null) M.lights = !!r.pano;
  let t;
  if (r.pano) { t = new THREE.CanvasTexture(raw); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; X.setBackdropTexture(t, avgLum(raw), opts); X.setBackdropBlur(M.blur); }
  else {
    const c = document.createElement('canvas'); drawFlat(raw, c);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter;
    let ka = '';   /* 'cover': crop to the view's shape instead of stretching; checked each frame, redone only when the view's shape changes */
    t.userData.backdrop = { id: 'mine', sync: () => { const el = X.renderer.domElement, va = el.width / Math.max(1, el.height), ia = c.width / c.height, k2 = va.toFixed(3) + '|' + ia.toFixed(3); if (k2 === ka) return; ka = k2;
      if (ia > va) { t.repeat.set(va / ia, 1); t.offset.set((1 - va / ia) / 2, 0); } else { t.repeat.set(1, ia / va); t.offset.set(0, (1 - ia / va) / 2); } } };
    t.userData.backdrop.sync(); S.tex = t; X.setBackdropTexture(t, avgLum(raw), opts); X.setBackdropBlur(0);
  }
  if (r.pano) S.tex = t;
  X.setEnvLight(M.lights ? mineEnv(raw) : null);
  X.emit('backdrop'); return state();
}

function apply(id, opts = {}) {
  const pic = PICS.find(x => x.id === id);
  if (S.tex) { S.tex.dispose(); S.tex = null; }
  if (id === 'mine') { S.id = 'mine'; return applyMine(opts); }
  if (pic) {   /* a picture scene: behind the model, and its light */
    S.id = pic.id; const t = envFor(pic.id);
    X.setBackdropTexture(t, pic.lum, opts); X.setBackdropBlur(S.blur); X.setEnvLight(S.lights ? t : null);
    X.emit('backdrop'); return state();
  }
  X.setEnvLight(null);
  const b = LIST.find(x => x.id === id) || LIST[0]; S.id = b.id;
  X.setBackdropBlur(0);
  if (b.kind === 'solid') X.setBg(b.c, opts);
  else if (b.kind === 'env') { X.setBackdropTexture(X.envTexture(), 0.5, opts); X.setBackdropBlur(0.18);   /* enough blur to stay calm, little enough to see the studio's light panels */ }
  else {
    const c = document.createElement('canvas'); draw(b, c);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter;
    t.userData.backdrop = { id: b.id, sync: () => { const k = keyNow(); if (k !== S.key) { S.key = k; draw(b, c); t.needsUpdate = true; } } };   /* exposure changed: redraw (cheap, rare) */
    S.key = keyNow(); S.tex = t; X.setBackdropTexture(t, lum(b.stops[1]), opts);
  }
  X.emit('backdrop'); return state();
}
function state() { const pic = PICS.some(x => x.id === S.id); return { mine: S.id === 'mine' ? { pano: !!(M.rec && M.rec.pano), lights: !!M.lights, blur: M.blur } : null, id: S.id, kind: S.id === 'mine' ? 'mine' : pic ? 'pic' : (LIST.find(x => x.id === S.id) || {}).kind || 'solid', texture: !!S.tex, list: LIST.map(b => b.id), pics: PICS.map(p => p.id), blur: S.id === 'mine' ? M.blur : S.blur, lights: S.lights, lit: !!X.envLight(), built: [...S.env.keys()] }; }
const isPic = () => PICS.some(x => x.id === S.id);
function blur(v) {   /* your picture keeps its own blur (it starts sharp); the picture scenes share theirs */
  const b = Math.max(0, Math.min(1, +v || 0));
  if (S.id === 'mine' && M.rec) { M.blur = b; if (M.rec.pano) X.setBackdropBlur(b); else if (S.tex && M.raw) { drawFlat(M.raw, S.tex.image); S.tex.needsUpdate = true; X.redraw(); } return state(); }
  S.blur = b; if (isPic()) X.setBackdropBlur(S.blur); return state(); }
function lights(on) { if (S.id === 'mine') { M.lights = !!on; if (M.raw) X.setEnvLight(M.lights ? mineEnv(M.raw) : null); return state(); } S.lights = !!on; if (isPic()) X.setEnvLight(S.lights ? envFor(S.id) : null); return state(); }

export function mount(ctx) {
  X = ctx;
  return { LIST, PICS, apply, state, blur, lights, useFile, removeMine, mineInfo, hasMine: async () => !!(await mineRec()), custom: () => { S.id = 'custom'; if (S.tex) { S.tex.dispose(); S.tex = null; } X.setBackdropBlur(0); X.setEnvLight(null); return state(); } };
}
