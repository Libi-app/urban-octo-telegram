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
  { id: 'dark', name: 'Dark', tip: 'Libi’s default: easy on the eyes, makes light and metal parts stand out', kind: 'solid', c: '#0f1115' },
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
  }
  return sc;
}
function envFor(id) {   /* made once per visit, then reused */
  if (S.env.has(id)) return S.env.get(id);
  const sc = buildPic(id), t = X.pmrem().fromScene(sc, 0.02, 0.1, 200).texture;
  sc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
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

function apply(id, opts = {}) {
  const pic = PICS.find(x => x.id === id);
  if (S.tex) { S.tex.dispose(); S.tex = null; }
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
function state() { const pic = PICS.some(x => x.id === S.id); return { id: S.id, kind: pic ? 'pic' : (LIST.find(x => x.id === S.id) || {}).kind || 'solid', texture: !!S.tex, list: LIST.map(b => b.id), pics: PICS.map(p => p.id), blur: S.blur, lights: S.lights, lit: !!X.envLight(), built: [...S.env.keys()] }; }
const isPic = () => PICS.some(x => x.id === S.id);
function blur(v) { S.blur = Math.max(0, Math.min(1, +v || 0)); if (isPic()) { X.setBackdropBlur(S.blur); } return state(); }
function lights(on) { S.lights = !!on; if (isPic()) X.setEnvLight(S.lights ? envFor(S.id) : null); return state(); }

export function mount(ctx) {
  X = ctx;
  return { LIST, PICS, apply, state, blur, lights, custom: () => { S.id = 'custom'; if (S.tex) { S.tex.dispose(); S.tex = null; } X.setBackdropBlur(0); X.setEnvLight(null); return state(); } };
}
