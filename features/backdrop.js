/* Libi feature module: Backdrops (roadmap Phase 6 · Part 1, v14.30). Picked from the Background button on the left toolbar.

   The set follows what 3D viewers and artists use most (Sketchfab, Marmoset, Substance, Vectary, KeyShot, product renders):
   solid dark / neutral grey / white, two-colour and vignette gradients, a light studio sweep, and the studio environment
   blurred behind the model. Plus any colour of your own.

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
const S = { id: 'dark', tex: null, key: '', custom: null };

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
  const b = LIST.find(x => x.id === id) || LIST[0]; S.id = b.id;
  if (S.tex) { S.tex.dispose(); S.tex = null; }
  X.setBackdropBlur(0);
  if (b.kind === 'solid') X.setBg(b.c, opts);
  else if (b.kind === 'env') { X.setBackdropTexture(X.envTexture(), 0.5, opts); X.setBackdropBlur(0.18);   /* enough blur to stay calm, little enough to see the studio's light panels */ }
  else {
    const c = document.createElement('canvas'); draw(b, c);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter;
    t.userData.backdrop = { id: b.id, sync: () => { const k = keyNow(); if (k !== S.key) { S.key = k; draw(b, c); t.needsUpdate = true; } } };   /* exposure changed: redraw (cheap, rare) */
    S.key = keyNow(); S.tex = t; X.setBackdropTexture(t, lum(b.stops[1]), opts);
  }
  try { localStorage.setItem('view.backdrop', b.id); } catch {}
  X.emit('backdrop'); return state();
}
function state() { return { id: S.id, kind: (LIST.find(x => x.id === S.id) || {}).kind || 'solid', texture: !!S.tex, list: LIST.map(b => b.id) }; }

export function mount(ctx) {
  X = ctx;
  return { LIST, apply, state, custom: () => { S.id = 'custom'; if (S.tex) { S.tex.dispose(); S.tex = null; } X.setBackdropBlur(0); try { localStorage.setItem('view.backdrop', 'custom'); } catch {} return state(); } };
}
