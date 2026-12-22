/* Libi feature module: material variants (roadmap Phase 6 · Part 4, v14.36). Left toolbar → Variants.

   A variant is a colourway: for each material of a model, its colour, roughness, metalness, emission and opacity. Switching
   sets those values on the live materials, so it is instant and nothing is reloaded. "Original" is the model as it opens
   (read-only). New variants start from what's on screen and are edited right in the panel; the edits stay in the variant,
   never in the model's own saved edits.
   Kept per model on this device and in backups. In Composition it works on the selected model (all its copies), and a saved
   scene remembers which variant each model shows. Later: the client configurator (Phase 10). */
let X = null;
const PROPS = ['color', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'opacity', 'clearcoat', 'clearcoatRoughness'];
const S = { rec: new Map(), active: new WeakMap(), base: new WeakMap(), host: null };   /* assetId → { id, items }; loaded model → variant id; loaded model → its original values */
const key = id => 'variants:' + id;
const uid = () => Math.random().toString(36).slice(2, 9);

function mats(root) {   /* every material once, in a fixed order (the order the file gives) */
  const out = [], seen = new Set();
  root.traverse(o => { if (!o.isMesh || (o.userData && o.userData.ov)) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m && !seen.has(m)) { seen.add(m); out.push(m); } }); });
  return out;
}
function snap(root) {
  return mats(root).map((m, i) => { const v = { i, n: m.name || '' }; PROPS.forEach(p => { if (!(p in m) || m[p] == null) return; v[p] = m[p].isColor ? '#' + m[p].getHexString() : +(+m[p]).toFixed(4); }); return v; });
}
function put(root, list) {   /* set the values on the live materials; matched by position, and by name when the names agree */
  const ms = mats(root);
  for (const v of list || []) {
    const m = ms[v.i]; if (!m || (v.n && m.name && v.n !== m.name)) continue;
    PROPS.forEach(p => { if (v[p] === undefined || !(p in m)) return; if (m[p] && m[p].isColor) m[p].set(v[p]); else m[p] = v[p]; });
    if ('opacity' in v) { const t = v.opacity < 0.999; if (m.transparent !== t && !m.userData.libiWasTransparent) { m.userData.libiWasTransparent = m.transparent; } m.transparent = t || !!m.userData.libiWasTransparent; m.depthWrite = !t; m.needsUpdate = true; }
  }
}
async function load(assetId) {
  if (S.rec.has(assetId)) return S.rec.get(assetId);
  let r = null; try { r = await X.libx.db.get('extras', key(assetId)); } catch {}
  r = r && Array.isArray(r.items) ? r : { id: key(assetId), kind: 'variants', items: [] };
  S.rec.set(assetId, r); return r;
}
const save = r => X.libx.db.put('extras', r);

/* the model the panel works on: the Viewer's model, or the selected model in Composition */
function target() {
  const T = X.variantTarget ? X.variantTarget() : null; if (!T || !T.root || !T.assetId) return null;
  if (!S.base.has(T.root)) S.base.set(T.root, snap(T.root));   /* "Original": as it was the first time we saw it */
  return T;
}
async function choose(id, T = target()) {
  if (!T) return null; const r = await load(T.assetId);
  if (id === 'orig' || !id) { put(T.root, S.base.get(T.root)); S.active.set(T.root, 'orig'); }
  else { const v = r.items.find(x => x.id === id); if (!v) return null; put(T.root, S.base.get(T.root)); put(T.root, v.mats); S.active.set(T.root, id); }
  X.redraw(); X.emit('variant', { assetId: T.assetId, id: S.active.get(T.root) }); return S.active.get(T.root);
}
async function create(name) {
  const T = target(); if (!T) return null; const r = await load(T.assetId);
  const v = { id: uid(), name: (name || 'Variant ' + (r.items.length + 1)).slice(0, 60), mats: snap(T.root), at: Date.now() };
  r.items.push(v); await save(r); S.active.set(T.root, v.id); return v;
}
async function edit(id, i, prop, value) {   /* change one value of one material in a variant, live, and keep it */
  const T = target(); if (!T) return; const r = await load(T.assetId), v = r.items.find(x => x.id === id); if (!v) return;
  let e = v.mats.find(x => x.i === i); if (!e) { e = { i }; v.mats.push(e); }
  e[prop] = value; put(T.root, [e]); X.redrawView(); clearTimeout(edit.t); edit.t = setTimeout(() => { save(r); X.redraw(); X.emit('variant'); }, 300);   /* v14.42: the Library picture follows */
}
async function rename(id, name) { const T = target(); if (!T) return; const r = await load(T.assetId), v = r.items.find(x => x.id === id); if (v && name) { v.name = name.slice(0, 60); await save(r); } }
async function remove(id) { const T = target(); if (!T) return; const r = await load(T.assetId); r.items = r.items.filter(x => x.id !== id); await save(r); if (S.active.get(T.root) === id) await choose('orig', T); }

/* ---------------- the panel ---------------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function render(host) {
  /* v14.47 (owner report): a redraw (after a colour or slider change) kept jumping back to the top. Keep where you were
     scrolled until the panel is closed: remember the scroll of the panel and anything around it, put it back after. */
  const keep = []; for (let el = host; el && el !== document.body; el = el.parentElement) if (el.scrollTop) keep.push([el, el.scrollTop]);
  try { await draw(host); } finally { for (const [el, y] of keep) el.scrollTop = y; }
}
async function draw(host) {
  const T = target();
  if (!T) { host.innerHTML = `<p class="hint">${X.view() === 'comp' ? 'Select a model in the scene to see its variants.' : 'Open a model to make colourways of it.'}</p>`; return; }
  const r = await load(T.assetId), act = S.active.get(T.root) || 'orig', base = S.base.get(T.root) || [];
  const sw = list => { const cols = (list || []).filter(x => x.color).slice(0, 4).map(x => x.color); return `<span class="vsw">${(cols.length ? cols : ['#888']).map(c => `<i style="background:${c}"></i>`).join('')}</span>`; };
  const merged = v => base.map(b => Object.assign({}, b, (v.mats || []).find(x => x.i === b.i) || {}));
  const row = (id, name, list, fixed) => `<div class="vrow${act === id ? ' on' : ''}" data-id="${id}" role="option" aria-selected="${act === id}" tabindex="0">${sw(list)}<span class="vnm">${esc(name)}</span>${fixed ? '' : `<button class="cic" data-a="ren" title="Rename" aria-label="Rename ${esc(name)}">✎</button><button class="cic" data-a="del" title="Delete" aria-label="Delete ${esc(name)}">✕</button>`}</div>`;
  const cur = r.items.find(x => x.id === act);
  host.innerHTML = `<div class="vlist" role="listbox" aria-label="Variants">${row('orig', 'Original', base, true)}${r.items.map(v => row(v.id, v.name, merged(v), false)).join('')}</div>
    <div class="cpacts"><button class="btn primary" data-a="new">+ New variant</button></div>
    ${cur ? `<div class="vedit"><div class="bdsub">Edit “${esc(cur.name)}”</div>${merged(cur).map(m => `<div class="vm" data-i="${m.i}"><span class="vmn" title="${esc(m.n || 'Material ' + (m.i + 1))}">${esc(m.n || 'Material ' + (m.i + 1))}</span>
      ${m.color ? `<input type="color" data-p="color" value="${m.color}" aria-label="Colour of ${esc(m.n || 'material')}">` : ''}
      ${m.roughness !== undefined ? `<label title="Roughness: 0 glossy, 1 matte"><span>Rough</span><input type="range" min="0" max="1" step="0.01" data-p="roughness" value="${m.roughness}" aria-label="Roughness"></label>` : ''}
      ${m.metalness !== undefined ? `<label title="Metallic: 0 plastic or paint, 1 metal"><span>Metal</span><input type="range" min="0" max="1" step="0.01" data-p="metalness" value="${m.metalness}" aria-label="Metallic"></label>` : ''}</div>`).join('')}</div>`
      : `<p class="hint">${r.items.length ? 'Tap a variant to switch. ' : ''}A new variant starts from what you see now; change its colours here. The model’s own file isn’t changed.</p>`}`;
  host.querySelectorAll('.vrow').forEach(el => { el.onclick = async e => { if (e.target.closest('[data-a]')) return; await choose(el.dataset.id, T); render(host); }; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } }; });
  host.querySelectorAll('[data-a=ren]').forEach(b => b.onclick = async () => { const id = b.closest('.vrow').dataset.id, v = r.items.find(x => x.id === id); const n = await X.libx.askText('Rename variant', v.name, 'Name', 'Rename'); if (n) { await rename(id, n); render(host); } });
  host.querySelectorAll('[data-a=del]').forEach(b => b.onclick = async () => { const id = b.closest('.vrow').dataset.id, v = r.items.find(x => x.id === id); if (await X.libx.confirmBox('Delete this variant?', `“${v.name}” will be deleted. The model isn’t changed.`, 'Delete')) { await remove(id); render(host); } });
  const nb = host.querySelector('[data-a=new]'); if (nb) nb.onclick = async () => { await create(); render(host); };
  host.querySelectorAll('.vm [data-p]').forEach(inp => { inp.oninput = () => { const i = +inp.closest('.vm').dataset.i, p = inp.dataset.p; edit(act, i, p, p === 'color' ? inp.value : +inp.value); }; inp.onchange = () => render(host); });
}

export function mount(ctx) {
  X = ctx;
  const again = () => { if (S.host && S.host.isConnected) render(S.host); };   /* the open panel follows the model or the selection */
  X.on('model', again); X.on('compsel', again); X.on('composition', again);
  return { render: host => { S.host = host; return render(host); }, choose: (id) => choose(id), create, edit, rename, remove, list: async () => { const T = target(); if (!T) return null; const r = await load(T.assetId); return { assetId: T.assetId, active: S.active.get(T.root) || 'orig', items: r.items.map(v => ({ id: v.id, name: v.name })) }; },
    activeOf: root => S.active.get(root) || 'orig', base: root => S.base.get(root) || null, snapshot: () => { const T = target(); return T ? snap(T.root) : null; },
    applyTo: async (assetId, root, id) => { if (!S.base.has(root)) S.base.set(root, snap(root)); const r = await load(assetId); put(root, S.base.get(root)); const v = r.items.find(x => x.id === id); if (v) { put(root, v.mats); S.active.set(root, id); } else S.active.set(root, 'orig'); X.redraw(); },
    forget: assetId => S.rec.delete(assetId) };
}
