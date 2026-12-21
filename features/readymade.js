/* Libi feature module: ready-made models for Composition (v14.42, owner request: "ready made … models like vehicles or humans").
   Built here in code, not downloaded: our own, tiny, offline, free to ship. Stylised on purpose: clean shapes in real-world
   sizes (metres, standing on the floor, facing the camera), so a scene gets a sense of scale and life.
   The first time one is used it's saved to the Library like any import (tagged "Ready-made", with its thumbnails), so saved
   scenes, backups and linked devices treat it like any other model. Loaded only when the Add model picker opens. */
let X = null, THREE = null, BGU = null;

export const LIST = [
  { id: 'sedan', name: 'Sedan', group: 'Vehicles', tip: 'A four-door car, 4.6 m long' },
  { id: 'suv', name: 'SUV', group: 'Vehicles', tip: 'A tall five-door car, 4.7 m long' },
  { id: 'pickup', name: 'Pickup truck', group: 'Vehicles', tip: 'A crew-cab pickup with an open bed, 5.3 m long' },
  { id: 'scooter', name: 'Scooter', group: 'Vehicles', tip: 'A motor scooter, 1.8 m long' },
  { id: 'bicycle', name: 'Bicycle', group: 'Vehicles', tip: 'A city bike, 1.75 m long' },
  { id: 'standing', name: 'Person standing', group: 'People', tip: 'An adult, 1.75 m tall, standing' },
  { id: 'walking', name: 'Person walking', group: 'People', tip: 'An adult, 1.75 m tall, mid-stride' },
  { id: 'sitting', name: 'Person sitting', group: 'People', tip: 'An adult sitting, for chairs and benches about 45 cm high' },
  { id: 'waving', name: 'Person waving', group: 'People', tip: 'An adult, 1.70 m tall, waving' },
  { id: 'child', name: 'Child', group: 'People', tip: 'A child, 1.20 m tall' },
];

/* ---------- helpers ---------- */
const M = (name, color, rough, metal, extra = {}) => new THREE.MeshPhysicalMaterial({ name, color, roughness: rough, metalness: metal, ...extra });
const mesh = (name, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.position.set(x, y, z); return m; };
function rbox(w, h, d, r, seg = 3) {   /* a rounded box (bevelled extrusion), centred */
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, h / 2, x, h / 2);
  s.lineTo(-x, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r * 0.9, bevelThickness: r, bevelSegments: seg, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * r) / 2); const c = BGU.toCreasedNormals(g, Math.PI / 5); g.dispose(); return BGU.mergeVertices(c);
}
/* a car-like side profile (x along the length, y up) extruded across the width, with rounded edges */
function profile(pts, width, r) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -(width - 2 * r) / 2); g.rotateY(-Math.PI / 2);   /* the profile's +x (front) becomes +z; width along x */
  const c = BGU.toCreasedNormals(g, Math.PI / 4); g.dispose(); return BGU.mergeVertices(c);
}
function tube(a, b, r, mat, name = 'Tube') {   /* a cylinder from point a to point b */
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 12), mat); m.name = name;
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); return m;
}
function wheel(R, w, tyre, rim, name = 'Wheel') {   /* axle along x */
  const g = new THREE.Group(); g.name = name;
  const t = new THREE.Mesh(new THREE.TorusGeometry(R - w * 0.32, w * 0.42, 12, 32), tyre); t.name = 'Tyre'; t.rotation.y = Math.PI / 2; t.scale.set(1, 1, 1.15); g.add(t);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.62, R * 0.62, w * 0.7, 28), rim); h.name = 'Rim'; h.rotation.z = Math.PI / 2; g.add(h);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.16, R * 0.16, w * 0.78, 16), tyre); hub.name = 'Hub'; hub.rotation.z = Math.PI / 2; g.add(hub);
  return g;
}

/* ---------- vehicles ---------- */
function car(kind) {
  const g = new THREE.Group();
  const paint = { sedan: 0x9b1b1f, suv: 0x2b3a4a, pickup: 0xd8d6cf }[kind];
  const body = M('Paint', paint, 0.32, 0.6, { clearcoat: 1, clearcoatRoughness: 0.08 }), glass = M('Glass', 0x0d1116, 0.05, 0, { transparent: true, opacity: 0.82 }),
    trim = M('Black trim', 0x0b0b0c, 0.55, 0), tyre = M('Tyre', 0x151515, 0.9, 0), rim = M('Rim', 0xb9bcc0, 0.25, 1), lamp = M('Headlight', 0xf4f6ff, 0.1, 0, { emissive: 0xdfe7ff, emissiveIntensity: 1.5 }),
    tail = M('Tail light', 0x6b0000, 0.2, 0, { emissive: 0xff1a1a, emissiveIntensity: 1.2 }), chrome = M('Chrome', 0xdddddd, 0.15, 1);
  const L = { sedan: 4.6, suv: 4.7, pickup: 5.3 }[kind], W = { sedan: 1.8, suv: 1.92, pickup: 1.98 }[kind], R = { sedan: 0.33, suv: 0.38, pickup: 0.4 }[kind];
  const clear = R + 0.04, hz = L / 2, wb = { sedan: 1.38, suv: 1.42, pickup: 1.7 }[kind];
  let lower, upper;
  if (kind === 'sedan') {
    lower = [[-hz, clear], [hz, clear], [hz, clear + 0.38], [hz - 0.95, clear + 0.62], [-hz + 0.55, clear + 0.66], [-hz, clear + 0.55]];
    upper = [[hz - 1.0, clear + 0.6], [-hz + 0.75, clear + 0.62], [-hz + 1.25, clear + 1.04], [hz - 1.75, clear + 1.06]];
  } else if (kind === 'suv') {
    lower = [[-hz, clear], [hz, clear], [hz, clear + 0.5], [hz - 0.85, clear + 0.8], [-hz + 0.1, clear + 0.82], [-hz, clear + 0.7]];
    upper = [[hz - 0.92, clear + 0.78], [-hz + 0.12, clear + 0.8], [-hz + 0.22, clear + 1.38], [hz - 1.55, clear + 1.4]];
  } else {
    lower = [[-hz, clear], [hz, clear], [hz, clear + 0.55], [hz - 1.0, clear + 0.86], [-hz, clear + 0.86]];
    upper = [[hz - 1.05, clear + 0.84], [-0.15, clear + 0.84], [-0.1, clear + 1.42], [hz - 1.7, clear + 1.44]];
  }
  g.add(mesh('Body', profile(lower, W, 0.08), body));
  const cab = mesh('Cabin', profile(upper, W - 0.16, 0.07), glass); g.add(cab);
  const [, , bt, ft] = upper; g.add(mesh('Roof', profile([[bt[0] + 0.04, bt[1] - 0.05], [ft[0] - 0.04, ft[1] - 0.05], [ft[0] - 0.06, ft[1] + 0.02], [bt[0] + 0.06, bt[1] + 0.02]], W - 0.18, 0.025), body));
  if (kind === 'pickup') {   /* the open bed */
    const bed = new THREE.Group(); bed.name = 'Bed';
    const len = hz - 0.05;
    bed.add(mesh('Bed floor', rbox(W - 0.24, 0.05, len, 0.02), trim, 0, clear + 0.5, -hz + len / 2 + 0.05));
    for (const s of [-1, 1]) bed.add(mesh('Bed side', rbox(0.06, 0.4, len, 0.02), body, s * (W / 2 - 0.1), clear + 0.98, -hz + len / 2 + 0.05));
    bed.add(mesh('Tailgate', rbox(W - 0.2, 0.4, 0.06, 0.02), body, 0, clear + 0.98, -hz + 0.05));
    g.add(bed);
  }
  for (const s of [-1, 1]) {   /* lights, bumpers, mirrors */
    g.add(mesh('Headlight', rbox(0.34, 0.1, 0.06, 0.03), lamp, s * (W / 2 - 0.3), clear + (kind === 'sedan' ? 0.3 : 0.42), hz + 0.0));
    g.add(mesh('Tail light', rbox(0.3, 0.1, 0.05, 0.02), tail, s * (W / 2 - 0.25), clear + (kind === 'sedan' ? 0.45 : kind === 'suv' ? 0.62 : 0.72), -hz - 0.005));
    const mir = mesh('Mirror', rbox(0.14, 0.1, 0.07, 0.03), body, s * (W / 2 + 0.06), clear + (kind === 'sedan' ? 0.72 : 0.92), hz - (kind === 'pickup' ? 1.2 : 1.1)); g.add(mir);
  }
  g.add(mesh('Front bumper', rbox(W - 0.06, 0.16, 0.14, 0.06), trim, 0, clear + 0.08, hz - 0.02));
  g.add(mesh('Rear bumper', rbox(W - 0.06, 0.16, 0.14, 0.06), trim, 0, clear + 0.08, -hz + 0.02));
  g.add(mesh('Grille', rbox(W * 0.45, kind === 'sedan' ? 0.12 : 0.24, 0.03, 0.02), kind === 'pickup' ? chrome : trim, 0, clear + (kind === 'sedan' ? 0.26 : 0.36), hz + 0.01));
  if (kind === 'suv') for (const s of [-1, 1]) g.add(mesh('Roof rail', rbox(0.04, 0.04, 1.9, 0.015), trim, s * (W / 2 - 0.22), clear + 1.42, -0.35));
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) { const w = wheel(R, 0.24, tyre, rim); w.position.set(sx * (W / 2 - 0.13), R, sz * wb); g.add(w); }
  return g;
}
function scooter() {
  const g = new THREE.Group();
  const paint = M('Paint', 0x7fb7a6, 0.3, 0.2, { clearcoat: 1, clearcoatRoughness: 0.1 }), seat = M('Seat', 0x3a2a22, 0.7, 0), trim = M('Black trim', 0x111111, 0.6, 0),
    tyre = M('Tyre', 0x151515, 0.9, 0), rim = M('Rim', 0xc8cacc, 0.3, 1), chrome = M('Chrome', 0xdddddd, 0.15, 1), lamp = M('Headlight', 0xf4f6ff, 0.1, 0, { emissive: 0xdfe7ff, emissiveIntensity: 1.5 });
  const R = 0.21;
  for (const z of [-0.62, 0.62]) { const w = wheel(R, 0.11, tyre, rim); w.position.set(0, R, z); g.add(w); }
  g.add(mesh('Body', profile([[-0.85, 0.25], [-0.1, 0.25], [0.1, 0.32], [0.1, 0.4], [-0.25, 0.42], [-0.45, 0.72], [-0.85, 0.7], [-0.92, 0.48]], 0.42, 0.06), paint));
  g.add(mesh('Floorboard', rbox(0.3, 0.05, 0.6, 0.02), trim, 0, 0.3, 0.2));
  g.add(mesh('Front shield', profile([[0.45, 0.25], [0.62, 0.3], [0.78, 0.95], [0.66, 1.0], [0.5, 0.5], [0.35, 0.32]], 0.4, 0.05), paint));
  g.add(mesh('Seat', rbox(0.3, 0.09, 0.62, 0.04), seat, 0, 0.79, -0.55));
  g.add(tube([0, 0.95, 0.68], [0, 0.32, 0.62], 0.03, chrome, 'Fork'));
  g.add(tube([-0.32, 1.06, 0.7], [0.32, 1.06, 0.7], 0.018, chrome, 'Handlebar'));
  g.add(mesh('Headlight', new THREE.SphereGeometry(0.07, 16, 12), lamp, 0, 1.0, 0.76));
  return g;
}
function bicycle() {
  const g = new THREE.Group();
  const frame = M('Frame', 0x1f4e8c, 0.35, 0.3, { clearcoat: 0.8 }), tyre = M('Tyre', 0x151515, 0.9, 0), steel = M('Steel', 0xc0c3c6, 0.3, 1), seat = M('Saddle', 0x2a1f1a, 0.6, 0);
  const R = 0.34, wb = 0.53;
  for (const z of [-wb, wb]) {
    const w = new THREE.Group(); w.name = 'Wheel';
    const t = new THREE.Mesh(new THREE.TorusGeometry(R, 0.018, 10, 48), tyre); t.name = 'Tyre'; t.rotation.y = Math.PI / 2; w.add(t);
    const r = new THREE.Mesh(new THREE.TorusGeometry(R - 0.03, 0.006, 6, 48), steel); r.name = 'Rim'; r.rotation.y = Math.PI / 2; w.add(r);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; w.add(tube([0, 0, 0], [0, Math.cos(a) * (R - 0.03), Math.sin(a) * (R - 0.03)], 0.0018, steel, 'Spoke')); }
    w.position.set(0, R + 0.02, z); g.add(w);
  }
  const B = [0, 0.32, -0.02], S = [0, 0.86, -0.22], H = [0, 0.9, 0.38], F = [0, R + 0.02, wb], Rr = [0, R + 0.02, -wb];
  g.add(tube(B, S, 0.018, frame, 'Seat tube'), tube(B, [0, 0.82, 0.34], 0.022, frame, 'Down tube'), tube(S, [0, 0.86, 0.36], 0.018, frame, 'Top tube'));
  g.add(tube(B, Rr, 0.012, frame, 'Chain stay'), tube(S, Rr, 0.012, frame, 'Seat stay'), tube(H, F, 0.016, frame, 'Fork'));
  g.add(tube([0, 0.86, -0.22], [0, 0.98, -0.25], 0.012, steel, 'Seat post'), mesh('Saddle', rbox(0.14, 0.05, 0.26, 0.02), seat, 0, 1.0, -0.27));
  g.add(tube(H, [0, 1.04, 0.34], 0.014, steel, 'Stem'), tube([-0.28, 1.05, 0.3], [0.28, 1.05, 0.3], 0.012, steel, 'Handlebar'));
  g.add(mesh('Chainring', new THREE.TorusGeometry(0.09, 0.008, 6, 24), steel, 0.04, 0.32, -0.02)); g.children[g.children.length - 1].rotation.y = Math.PI / 2;
  return g;
}

/* ---------- people: a jointed mannequin posed by angles ---------- */
const POSES = {   /* degrees: positive x bends forward (legs back for knees) */
  standing: { lArm: [4, 0, 6], rArm: [4, 0, -6], lFore: [-8], rFore: [-8], lLeg: [0, 0, 2], rLeg: [0, 0, -2], lKnee: [0], rKnee: [0], head: [0, 0], spine: [0] },
  walking: { lArm: [-24, 0, 6], rArm: [26, 0, -6], lFore: [-25], rFore: [-12], lLeg: [24, 0, 1], rLeg: [-20, 0, -1], lKnee: [6], rKnee: [32], head: [3, 0], spine: [2] },
  sitting: { lArm: [-28, 0, 8], rArm: [-28, 0, -8], lFore: [-55], rFore: [-55], lLeg: [-90, 0, 4], rLeg: [-90, 0, -4], lKnee: [90], rKnee: [90], head: [-4, 0], spine: [-4] },
  waving: { lArm: [4, 0, 6], rArm: [0, 0, -150], rFore: [-35], lFore: [-8], lLeg: [0, 0, 3], rLeg: [0, 0, -1], lKnee: [0], rKnee: [3], head: [-4, 10], spine: [0] },
};
const MANNEQUIN_H = 1.905;   /* the unscaled mannequin's standing height, head to sole (measured) */
function person(pose, o = {}) {
  const g = new THREE.Group(), deg = THREE.MathUtils.degToRad;
  const skin = M('Skin', o.skin || 0xc9967a, 0.6, 0), shirt = M('Shirt', o.shirt || 0x3d6e9e, 0.8, 0), pants = M('Trousers', o.pants || 0x2a2d35, 0.85, 0),
    shoe = M('Shoes', 0x1a1714, 0.5, 0), hair = M('Hair', o.hair || 0x2a1d15, 0.75, 0);
  const cap = (r, len, mat, name) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat); m.name = name; return m; };
  const joint = (name, parent, x, y, z) => { const j = new THREE.Group(); j.name = name; j.position.set(x, y, z); parent.add(j); return j; };
  const P = POSES[pose] || POSES.standing, rot = (j, a) => { if (!a) return; j.rotation.set(deg(a[0] || 0), deg(a[1] || 0), deg(a[2] || 0)); };
  const hipY = 0.93;
  const hips = joint('Hips', g, 0, hipY, 0); hips.add(mesh('Pelvis', rbox(0.32, 0.18, 0.2, 0.08), pants, 0, 0.02, 0));
  const spine = joint('Spine', hips, 0, 0.08, 0); rot(spine, P.spine);
  spine.add(mesh('Torso', rbox(0.36, 0.5, 0.22, 0.1), shirt, 0, 0.27, 0));
  const neck = joint('Neck', spine, 0, 0.53, 0); neck.add(cap(0.05, 0.05, skin, 'Neck')); neck.children[0].position.y = 0.04;
  const head = joint('Head', neck, 0, 0.1, 0); rot(head, P.head);
  head.add(mesh('Head', new THREE.SphereGeometry(0.1, 24, 18), skin, 0, 0.1, 0)); head.children[0].scale.set(0.9, 1.08, 1);
  const hr = mesh('Hair', new THREE.SphereGeometry(0.105, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.115, -0.008); hr.scale.set(0.92, 1.05, 1.05); head.add(hr);
  for (const s of [-1, 1]) {
    const L = s > 0 ? 'l' : 'r', side = s > 0 ? 'Left' : 'Right';
    const sh = joint(side + ' shoulder', spine, s * 0.21, 0.47, 0); rot(sh, P[L + 'Arm']);
    const ua = cap(0.05, 0.22, shirt, side + ' upper arm'); ua.position.y = -0.14; sh.add(ua);
    const el = joint(side + ' elbow', sh, 0, -0.29, 0); rot(el, P[L + 'Fore']);
    const fa = cap(0.042, 0.2, skin, side + ' forearm'); fa.position.y = -0.13; el.add(fa);
    el.add(mesh(side + ' hand', rbox(0.06, 0.1, 0.035, 0.016), skin, 0, -0.3, 0));
    const hp = joint(side + ' hip', hips, s * 0.1, -0.04, 0); rot(hp, P[L + 'Leg']);
    const th = cap(0.07, 0.3, pants, side + ' thigh'); th.position.y = -0.21; hp.add(th);
    const kn = joint(side + ' knee', hp, 0, -0.43, 0); rot(kn, P[L + 'Knee']);
    const sn = cap(0.055, 0.3, pants, side + ' shin'); sn.position.y = -0.2; kn.add(sn);
    kn.add(mesh(side + ' shoe', rbox(0.1, 0.08, 0.25, 0.035), shoe, 0, -0.43, 0.05));
  }
  if (pose === 'sitting') hips.position.y = 0.5;   /* the seat height */
  g.scale.setScalar((o.height || 1.75) / MANNEQUIN_H);   /* exact height: the mannequin's standing height, measured, is the reference */
  const w = new THREE.Group(); w.add(g); return w;
}

function build(id) {
  let o;
  if (id === 'sedan' || id === 'suv' || id === 'pickup') o = car(id);
  else if (id === 'scooter') o = scooter();
  else if (id === 'bicycle') o = bicycle();
  else if (id === 'child') o = person('standing', { height: 1.2, shirt: 0xd9822b, pants: 0x3b5d8c, hair: 0x6b4423 });
  else if (id === 'waving') o = person('waving', { height: 1.7, shirt: 0x8a3b55, pants: 0x34363d, skin: 0x8d5a3c, hair: 0x111111 });
  else if (id === 'walking') o = person('walking', { shirt: 0x4f7a4a, pants: 0x2d3340, skin: 0xe0b49a, hair: 0x6a4b2e });
  else if (id === 'sitting') o = person('sitting', { shirt: 0xb7b2a8, pants: 0x3a3f4a, skin: 0xb07b5c, hair: 0x1d1510 });
  else o = person('standing');
  const item = LIST.find(x => x.id === id); o.name = item ? item.name : id;
  o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); o.position.y -= b.min.y; o.position.x -= (b.min.x + b.max.x) / 2;   /* on the floor, centred */
  o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
  return o;
}
async function glb(id) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const idle = () => new Promise(r => setTimeout(r, 0));   /* let the page breathe between building and packing */
  await idle(); const o = build(id); await idle(); const buf = await new GLTFExporter().parseAsync(o, { binary: true });   /* measured: build 30–37 ms, export 14–17 ms */
  o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); });
  return new File([buf], (LIST.find(x => x.id === id) || { name: id }).name + '.glb', { type: 'model/gltf-binary' });
}
/* the Library model for a ready-made item: the one saved before, or made and saved now */
async function asset(id) {
  const lib = X.libx.lib, item0 = LIST.find(x => x.id === id), have = lib.assets.find(a => a.readyMade === id) || lib.assets.find(a => (a.tags || []).includes('Ready-made') && a.name === item0.name);   /* the tag and name: after a restore that dropped the field */
  if (have) return have;
  const file = await glb(id), item = LIST.find(x => x.id === id);
  const added = await X.libx.importQuiet([file], { readyMade: id, tags: ['Ready-made', item.group === 'People' ? 'People' : 'Vehicles'], unit: 'm' });
  return added[0] || null;
}

export async function mount(ctx) {
  X = ctx; THREE = await import('three'); BGU = await import('three/addons/utils/BufferGeometryUtils.js');
  return { LIST, build, glb, asset };
}
