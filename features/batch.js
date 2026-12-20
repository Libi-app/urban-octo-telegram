/* Libi feature module: Batch tools (roadmap Phase 6 · Part 5, v14.37). Library → select models → Batch ▾.

   Check      read-only report against a budget (phone & web / desktop real-time / no limits): triangles, draw calls, textures,
              largest texture, GPU memory, file size, missing files. Copy or download it as CSV; "Select the ones to fix".
   Optimise   fewer triangles (keep 50 / 25 / 10 % on meshes over 2,000) and/or smaller textures (over 2048 or 1024 px).
   Convert    to one GLB file each (FBX, OBJ, glTF + files, STL, PLY, DAE, 3MF …).
   Rename     add before / after, or replace text, with a preview. Ctrl+Z undoes it.
   Download   the selected models' files in one zip.

   Optimise and Convert never lose anything: each new file is read back and checked (same parts, triangles as expected, no
   texture lost, same size in space) before it's saved, and the old file is kept under Versions (Settings → Library → Earlier
   versions to keep). When that is set to None, you're told first. Material edits are baked into the new file.
   One model at a time, so memory stays low on phones; Cancel stops after the current model. Nothing loads until used. */
let X = null, L = null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtN = n => Math.round(n || 0).toLocaleString('en-US');
const MB = n => (n < 1048576 ? `${Math.max(1, Math.round((n || 0) / 1024))} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`);
const tick = () => new Promise(r => setTimeout(r, 0));

/* ---------------- reading a model ---------------- */
async function filesOf(a) {
  const rec = await L.db.get('blobs', a.id); if (!rec || !Array.isArray(rec.files) || !rec.files.length) throw new Error(a.away ? 'its files are on another device' : 'its stored file is missing');
  const files = rec.files.map(f => new File([f.data || f.blob], f.name, { type: f.type || '' }));
  return { rec, files, main: files.find(f => f.name === a.mainName) || files[0] };
}
async function parse(a) { const { files, main } = await filesOf(a); const r = await L.parseModel(main, files.filter(f => f !== main)); return { obj: r.obj, anims: r.anims || [] }; }
function textures(obj) {   /* each texture once, with its size */
  const out = new Map();
  obj.traverse(o => { if (!o.isMesh || (o.userData && o.userData.ov)) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (!m) return; for (const k in m) { const t = m[k]; if (t && t.isTexture && !out.has(t)) { const im = t.image || {}; out.set(t, { w: im.width || (im.data && im.width) || 0, h: im.height || 0, compressed: !!t.isCompressedTexture }); } } }); });
  return out;
}

/* ---------------- Check ---------------- */
const BUDGETS = {
  phone: { name: 'Phone & web', tris: 100000, calls: 100, tex: 2048, mem: 128 * 1048576, file: 20 * 1048576 },
  desktop: { name: 'Desktop real-time', tris: 1000000, calls: 500, tex: 4096, mem: 512 * 1048576, file: 100 * 1048576 },
  none: { name: 'No limits (only real problems)', tris: Infinity, calls: Infinity, tex: Infinity, mem: Infinity, file: Infinity },
};
function measure(a, obj, anims) {
  const st = L.computeStats(obj), tx = textures(obj); let calls = 0, skinned = 0, noUV = 0, big = 0, mem = 0;
  obj.traverse(o => { if (!o.isMesh || (o.userData && o.userData.ov)) return; const g = o.geometry; calls += Math.max(1, (g.groups || []).length); if (o.isSkinnedMesh) skinned++;
    const ms = Array.isArray(o.material) ? o.material : [o.material]; if (!g.attributes.uv && ms.some(m => m && m.map)) noUV++; });
  for (const t of tx.values()) { big = Math.max(big, t.w, t.h); mem += t.w * t.h * (t.compressed ? 1 : 4) * 1.33; }
  const box = new X.THREE.Box3().setFromObject(obj), sz = box.isEmpty() ? [0, 0, 0] : box.getSize(new X.THREE.Vector3()).toArray();
  return { id: a.id, name: a.name, ext: (a.ext || '').toUpperCase(), tris: st.tris, calls, meshes: st.meshes, materials: st.mats.size, textures: tx.size, big, mem: Math.round(mem), file: a.size || 0,
    missing: Array.isArray(a.missing) ? a.missing.length : 0, skinned, anims: anims.length, noUV, size: sz.map(v => +v.toPrecision(3)), compressedTex: [...tx.values()].some(t => t.compressed) };
}
function issues(m, B) {
  const out = [];
  if (m.error) return ['Couldn’t read: ' + m.error];
  if (!m.meshes) out.push('no visible geometry');
  if (m.missing) out.push(`${m.missing} missing file${m.missing === 1 ? '' : 's'}`);
  if (m.noUV) out.push(`${m.noUV} textured part${m.noUV === 1 ? '' : 's'} without UVs`);
  if (m.size && Math.max(...m.size) > 0 && (Math.max(...m.size) > 10000 || Math.max(...m.size) < 0.001)) out.push('very large or very small in space (check its units)');
  if (m.tris > B.tris) out.push(`${fmtN(m.tris)} triangles (budget ${fmtN(B.tris)})`);
  if (m.calls > B.calls) out.push(`${fmtN(m.calls)} draw calls (budget ${fmtN(B.calls)})`);
  if (m.big > B.tex) out.push(`textures up to ${m.big} px (budget ${B.tex})`);
  if (m.mem > B.mem) out.push(`about ${MB(m.mem)} of GPU memory (budget ${MB(B.mem)})`);
  if (m.file > B.file) out.push(`file ${MB(m.file)} (budget ${MB(B.file)})`);
  return out;
}
async function run(list, title, fn) {   /* one model at a time, with progress and Cancel; the Viewer is put back after */
  if (L.busy) { X.toast('Another batch job is running.', 'info'); return null; }
  L.busy = true; const was = L.currentId(), pd = L.progressDialog(title), out = []; let usedViewer = false;
  try {
    for (let i = 0; i < list.length; i++) {
      if (pd.cancelled) break; const a = list[i]; pd.update(i, list.length, a.name); await tick();
      try { out.push(await fn(a, () => { usedViewer = true; })); } catch (e) { X.logErr(title + ': ' + a.name, e); out.push({ id: a.id, name: a.name, error: (e && e.message) || String(e) }); }
    }
  } finally { pd.close(); L.busy = false; if (usedViewer) { L.clearViewer(); if (was && L.lib.assets.some(a => a.id === was)) { try { await L.openAsset(was); } catch {} } } L.renderLibrary(); }
  return { out, cancelled: out.length < list.length };
}
async function check(list, budget) {
  const B = BUDGETS[budget] || BUDGETS.phone;
  const r = await run(list, `Checking ${list.length === 1 ? '1 model' : list.length + ' models'}`, async a => { const { obj, anims } = await parse(a); try { return measure(a, obj, anims); } finally { L.disposeObject(obj); } });
  if (!r) return null; r.out.forEach(m => { m.issues = issues(m, B); }); r.budget = budget; return r;
}
const CSV_COLS = [['name', 'Model'], ['ext', 'Format'], ['tris', 'Triangles'], ['calls', 'Draw calls'], ['materials', 'Materials'], ['textures', 'Textures'], ['big', 'Largest texture (px)'], ['mem', 'GPU memory (bytes)'], ['file', 'File (bytes)'], ['missing', 'Missing files'], ['anims', 'Animations'], ['issues', 'Issues']];
function csv(rows) {
  const q = v => { v = Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };   /* no formulas when opened in a spreadsheet */
  return [CSV_COLS.map(c => c[1]).join(','), ...rows.map(m => CSV_COLS.map(([k]) => q(k === 'issues' ? m.issues : m[k])).join(','))].join('\r\n');
}
async function checkDialog(list) {
  const h = X.h, sel = h('select', { id: 'bcBudget', 'aria-label': 'Budget' }, ...Object.entries(BUDGETS).map(([k, b]) => h('option', { value: k }, b.name)));
  try { sel.value = localStorage.getItem('batch.budget') || 'phone'; } catch {}
  const go = await L.modal({ title: `Check ${list.length === 1 ? '1 model' : list.length + ' models'}`, body: h('div', { class: 'bform' }, h('p', { class: 'hint', text: 'Reads each model and compares it with a budget. Nothing is changed.' }), h('label', { class: 'brow' }, h('span', { text: 'Budget' }), sel)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Check', kind: 'primary', value: () => sel.value }] });
  if (!go) return null; try { localStorage.setItem('batch.budget', go); } catch {}
  const r = await check(list, go); if (!r) return null; report(r); return r;
}
function report(r) {
  const h = X.h, bad = r.out.filter(m => m.issues.length), B = BUDGETS[r.budget];
  const rows = r.out.map(m => `<tr class="${m.issues.length ? 'bad' : ''}"><td class="bn" title="${esc(m.name)}">${esc(m.name)}</td><td>${m.error ? '—' : fmtN(m.tris)}</td><td>${m.error ? '—' : fmtN(m.calls)}</td><td>${m.error ? '—' : m.textures + (m.big ? ` · ${m.big}px` : '')}</td><td>${m.error ? '—' : MB(m.mem)}</td><td>${MB(m.file)}</td><td class="bi">${m.issues.length ? m.issues.map(esc).join('<br>') : '<span class="bok">✓ fine</span>'}</td></tr>`).join('');
  const box = h('div', { class: 'breport' }); box.innerHTML = `<p class="hint">${esc(B.name)} budget · ${r.out.length - bad.length} of ${r.out.length} fine${r.cancelled ? ' · cancelled before the end' : ''}</p>
    <div class="btable"><table><thead><tr><th>Model</th><th>Triangles</th><th>Draw calls</th><th>Textures</th><th>GPU memory</th><th>File</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const text = csv(r.out);
  L.modal({ title: 'Check results', body: box, buttons: [
    { label: 'Download CSV', value: () => { L.downloadBlob('libi-check.csv', new Blob(['\ufeff' + text], { type: 'text/csv' })); return null; } },
    ...(bad.length && bad.length < r.out.length ? [{ label: `Select the ${bad.length} to fix`, value: () => { L.select(bad.map(m => m.id)); X.toast(`${bad.length} selected. Batch ▾ → Optimise can fix triangles and textures.`, 'info', 5000); return null; } }] : []),
    { label: 'Close', kind: 'primary', value: null }] });
  return text;
}

/* ---------------- Optimise and Convert: build, check, keep the old file as a version ---------------- */
async function shrinkTextures(obj, max) {
  let n = 0;
  for (const [t, info] of textures(obj)) {
    if (info.compressed || Math.max(info.w, info.h) <= max || !t.image) continue;
    const k = max / Math.max(info.w, info.h), w = Math.max(1, Math.round(info.w * k)), hh = Math.max(1, Math.round(info.h * k));
    const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(t.image, 0, 0, w, hh);
    t.image = c; t.needsUpdate = true; n++;
  }
  return n;
}
async function reduce(obj, keep) {
  let n = 0;
  const meshes = []; obj.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !(o.userData && o.userData.ov)) meshes.push(o); });
  for (const m of meshes) {
    const g = m.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (tris < 2000 || (g.morphAttributes && Object.keys(g.morphAttributes).length)) continue;   /* small parts and shape keys stay as they are */
    const out = await L.optBuild(g, Array.isArray(m.material) ? m.material : [m.material], keep);
    if (out && out.index && out.index.count / 3 < tris * 0.98) { m.geometry = out; n++; }
    await tick();
  }
  return n;
}
async function weld(obj, crease) {
  const list = []; obj.traverse(o => { if (o.isMesh && !(o.userData && o.userData.ov) && o.geometry && !o.geometry.index && o.geometry.attributes.position) list.push(o); });
  if (!list.length) return 0;
  const { mergeVertices, toCreasedNormals } = await import('three/addons/utils/BufferGeometryUtils.js'); let n = 0;
  for (const m of list) {
    const g = m.geometry, c0 = g.attributes.position.count; let w = mergeVertices(g);
    /* flat-shaded files (OBJ or STL without normals) share no corners at all; when optimising, give them crease-angle normals
       (smooth below 30°, hard edges kept) so the corners can be shared and the optimiser can work */
    if (crease && w.attributes.position.count > c0 * 0.6 && !m.isSkinnedMesh) { const cz = toCreasedNormals(g, Math.PI / 6), w2 = mergeVertices(cz); cz.dispose(); if (w2.attributes.position.count < w.attributes.position.count) { w.dispose(); w = w2; } else w2.dispose(); }
    if (w.index && w.attributes.position.count < c0) { m.geometry = w; n++; } else w.dispose();
    await tick();
  }
  return n;
}
async function exportGLB(obj, anims) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  return await new GLTFExporter().parseAsync(obj, { binary: true, animations: anims || [], onlyVisible: false });
}
const safeName = s => (String(s || 'model').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 100) || 'model');
async function rebuild(a, mode, opts, useViewer) {   /* → { buf, before, after, did } (nothing saved yet) */
  const x = await L.db.get('extras', a.id), edits = !!(x && Array.isArray(x.items) && x.items.length);
  let { obj, anims } = await parse(a), root = obj;
  try {
    if (edits) { useViewer(); L.show(obj, anims, a.name, a.size, a); await L.restoreExtras(a); root = L.currentModel ? L.currentModel() : X.model(); obj = null; }   /* material edits are baked into the new file */
    if ([...textures(root).values()].some(t => t.compressed)) throw new Error('it has compressed (KTX2) textures, which can’t be saved again yet');
    const before = measure(a, root, anims), did = { tris: 0, tex: 0 };
    did.weld = await weld(root, mode === 'opt');   /* OBJ, STL and the like have no shared corners: share them (same look, much smaller file, and the optimiser needs it) */
    if (mode === 'opt') {
      if (opts.keep < 1) did.tris = await reduce(root, opts.keep);
      if (opts.tex) did.tex = await shrinkTextures(root, opts.tex);
    }
    const buf = await exportGLB(root, anims);
    const name = safeName(a.name) + '.glb', file = new File([buf], name, { type: 'model/gltf-binary' });
    const back = await L.parseModel(file, []); let after;
    try { after = measure({ ...a, size: buf.byteLength, missing: [] }, back.obj, back.anims || []); } finally { L.disposeObject(back.obj); }
    /* read back and check: nothing lost */
    const why = [];
    if (after.meshes < before.meshes) why.push(`parts ${after.meshes} vs ${before.meshes}`);
    if (mode === 'conv' && Math.abs(after.tris - before.tris) > before.tris * 0.001 + 2) why.push(`triangles ${after.tris} vs ${before.tris}`);
    if (mode === 'opt' && after.tris > before.tris) why.push('more triangles than before');
    if (after.textures < before.textures) why.push(`textures ${after.textures} vs ${before.textures}`);
    if (after.anims < before.anims) why.push(`animations ${after.anims} vs ${before.anims}`);
    const d0 = Math.hypot(...before.size), d1 = Math.hypot(...after.size); if (d0 > 0 && Math.abs(d1 - d0) > d0 * 0.05) why.push('its size in space changed');
    if (why.length) throw new Error('the new file didn’t match (' + why.join(', ') + '); nothing was changed');
    return { buf, name, before, after, did, st: back };
  } finally { if (obj) L.disposeObject(obj); }
}
async function keepAsVersion(a, r) {
  const VA = await X.load('versions'), d = VA.details(a);
  Object.assign(d, { ext: 'glb', mainName: r.name, size: r.buf.byteLength, fileCount: 1, tris: r.after.tris, meshes: r.after.meshes, materials: r.after.materials, textures: r.after.textures, missing: [] });
  delete d.verts;
  await VA.replace(a.id, { from: d, files: [{ name: r.name, type: 'model/gltf-binary', data: r.buf }], thumbs: null, extras: null });
  await L.db.delMany([['extras', 'opt:' + a.id], ['extras', 'optshot:' + a.id]]);   /* the auto-optimised copy belonged to the old file */
}
async function optionsDialog(list, mode) {
  const h = X.h, keepV = L.settings.keepVersions | 0, n = list.length, what = n === 1 ? '1 model' : n + ' models';
  const glb = list.filter(a => (a.ext || '').toLowerCase() === 'glb').length;
  const tri = h('select', { id: 'boTris', 'aria-label': 'Triangles' }, h('option', { value: '1' }, 'Keep all'), h('option', { value: '0.5' }, 'Keep 50%'), h('option', { value: '0.25' }, 'Keep 25%'), h('option', { value: '0.1' }, 'Keep 10%'));
  const tex = h('select', { id: 'boTex', 'aria-label': 'Textures' }, h('option', { value: '0' }, 'Keep their size'), h('option', { value: '2048' }, 'At most 2048 px'), h('option', { value: '1024' }, 'At most 1024 px'));
  tri.value = '0.5'; tex.value = '2048';
  const safe = keepV > 0 ? h('p', { class: 'hint', text: 'Each old file is kept under Versions, so you can go back. Material edits are baked into the new file.' })
    : h('p', { class: 'warnline', text: 'Settings → Library keeps no earlier versions, so the old files will be replaced for good.' });
  const body = mode === 'opt'
    ? h('div', { class: 'bform' }, h('p', { class: 'hint', text: 'Lighter models open and turn faster, especially on phones. Parts under 2,000 triangles, animated (skinned) parts and shape keys are left alone. Each result becomes one GLB file.' }), h('label', { class: 'brow' }, h('span', { text: 'Triangles' }), tri), h('label', { class: 'brow' }, h('span', { text: 'Textures' }), tex), safe)
    : h('div', { class: 'bform' }, h('p', { class: 'hint', text: `Each model becomes one GLB file, the format that opens everywhere (web, Unity, Unreal, Blender, AR).${glb ? ` ${glb === n ? 'They are' : glb + ' of them are'} GLB already and will be skipped.` : ''}` }), safe);
  const go = await L.modal({ title: (mode === 'opt' ? 'Optimise ' : 'Convert to GLB: ') + what, body, buttons: [{ label: 'Cancel', value: null },
    ...(mode === 'conv' ? [{ label: 'Download as a zip', value: () => ({ zip: true }) }] : []),
    { label: mode === 'opt' ? 'Optimise' : 'Convert', kind: 'primary', value: () => ({ keep: +tri.value, tex: +tex.value }) }] });
  if (!go) return null;
  if (mode === 'opt' && go.keep >= 1 && !go.tex) { X.toast('Nothing to do: pick fewer triangles or smaller textures.', 'info'); return null; }
  if (!go.zip && keepV <= 0 && !(await L.confirmBox('Replace the old files for good?', 'No earlier versions are kept (Settings → Library), so this can’t be undone.', 'Replace', true))) return null;
  return go;
}
async function process(list, mode, opts) {
  if (mode === 'conv') list = list.filter(a => (a.ext || '').toLowerCase() !== 'glb');
  if (!list.length) { X.toast('They are GLB already.', 'info'); return null; }
  const zipParts = [];
  const r = await run(list, mode === 'opt' ? 'Optimising' : 'Converting to GLB', async (a, useViewer) => {
    const b = await rebuild(a, mode, opts || {}, useViewer);
    if (opts && opts.zip) zipParts.push([b.name, new Blob([b.buf])]);
    else await keepAsVersion(a, b);
    return { id: a.id, name: a.name, before: b.before, after: b.after, did: b.did };
  });
  if (!r) return null;
  const ok = r.out.filter(x => !x.error), bad = r.out.filter(x => x.error);
  if (opts && opts.zip && zipParts.length) L.downloadBlob('libi-glb.zip', await zip(zipParts.map(([n, b]) => [n, b])));
  if (mode === 'opt' && ok.length) {
    const t0 = ok.reduce((s, x) => s + x.before.tris, 0), t1 = ok.reduce((s, x) => s + x.after.tris, 0), f0 = ok.reduce((s, x) => s + x.before.file, 0), f1 = ok.reduce((s, x) => s + x.after.file, 0);
    X.toast(`Optimised ${ok.length === 1 ? '1 model' : ok.length + ' models'}: ${fmtN(t0)} → ${fmtN(t1)} triangles, ${MB(f0)} → ${MB(f1)}.` + (bad.length ? ` ${bad.length} left as they were (see Diagnostics).` : '') + (r.cancelled ? ' Cancelled.' : ''), bad.length ? 'err' : 'ok', 7000);
  } else X.toast(`${opts && opts.zip ? 'Downloaded' : 'Converted'} ${ok.length === 1 ? '1 model' : ok.length + ' models'} to GLB.` + (bad.length ? ` ${bad.length} couldn’t be: ${bad.slice(0, 2).map(x => x.name + ' (' + x.error + ')').join('; ')}.` : '') + (r.cancelled ? ' Cancelled.' : ''), bad.length ? 'err' : 'ok', 8000);
  return r;
}

/* ---------------- Rename ---------------- */
function renamed(name, o, i) {
  let n = name;
  if (o.find) n = n.split(o.find).join(o.repl || '');
  n = (o.pre || '') + n + (o.post || '');
  if (o.num) n += ' ' + String(i + 1).padStart(String(o.total).length, '0');
  return n.replace(/\s+/g, ' ').trim().slice(0, 200) || name;
}
async function rename(list, o) {
  const changes = list.map((a, i) => [a, a.name, renamed(a.name, { ...o, total: list.length }, i)]).filter(([, b, c]) => b !== c);
  if (!changes.length) return 0;
  const put = async which => { for (const [a, b, c] of changes) { a.name = which ? c : b; await L.db.put('assets', a); } L.renderLibrary(); };
  await put(1);
  X.history.push({ label: `Rename ${changes.length === 1 ? '1 model' : changes.length + ' models'}`, scope: 'lib', undo: () => put(0), redo: () => put(1) });
  return changes.length;
}
async function renameDialog(list) {
  const h = X.h, f = k => h('input', { type: 'text', id: 'br' + k, autocomplete: 'off', spellcheck: 'false' });
  const I = { pre: f('Pre'), post: f('Post'), find: f('Find'), repl: f('Repl') }, num = h('input', { type: 'checkbox', id: 'brNum' }), prev = h('div', { class: 'bprev', 'aria-live': 'polite' });
  const opts = () => ({ pre: I.pre.value, post: I.post.value, find: I.find.value, repl: I.repl.value, num: num.checked, total: list.length });
  const draw = () => { const o = opts(); prev.innerHTML = list.slice(0, 6).map((a, i) => `<div><span>${esc(a.name)}</span> → <b>${esc(renamed(a.name, o, i))}</b></div>`).join('') + (list.length > 6 ? `<div class="hint">…and ${list.length - 6} more</div>` : ''); };
  Object.values(I).forEach(x => { x.oninput = draw; }); num.onchange = draw; draw();
  const body = h('div', { class: 'bform' },
    h('label', { class: 'brow' }, h('span', { text: 'Add before' }), I.pre), h('label', { class: 'brow' }, h('span', { text: 'Add after' }), I.post),
    h('label', { class: 'brow' }, h('span', { text: 'Replace' }), I.find), h('label', { class: 'brow' }, h('span', { text: 'with' }), I.repl),
    h('label', { class: 'brow bchk' }, num, h('span', { text: 'Number them (1, 2, 3 …)' })), h('div', { class: 'bsub', text: 'Preview' }), prev,
    h('p', { class: 'hint', text: 'Only the names in the Library change, not the files. Ctrl+Z undoes it.' }));
  const go = await L.modal({ title: `Rename ${list.length === 1 ? '1 model' : list.length + ' models'}`, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Rename', kind: 'primary', value: opts }] });
  if (!go) return 0; const n = await rename(list, go); X.toast(n ? `Renamed ${n === 1 ? '1 model' : n + ' models'}. Ctrl+Z undoes it.` : 'No names changed.', n ? 'ok' : 'info', 4000); return n;
}

/* ---------------- Download as zip (our own writer: stored, or deflated where the browser can) ---------------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8, c = 0xFFFFFFFF) { for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return c; }
async function zip(entries) {   /* entries: [path, Blob] → Blob (.zip) */
  const parts = [], cen = []; let off = 0; const enc = new TextEncoder(), now = new Date();
  const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  const canDeflate = typeof CompressionStream === 'function';
  for (const [path, blob] of entries) {
    const raw = new Uint8Array(await blob.arrayBuffer()); let c = 0xFFFFFFFF; for (let i = 0; i < raw.length; i += 1 << 20) c = crc32(raw.subarray(i, i + (1 << 20)), c); const crc = (c ^ 0xFFFFFFFF) >>> 0;
    let data = raw, method = 0;
    if (canDeflate && raw.length > 1024) { try { const d = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); if (d.length < raw.length * 0.95) { data = d; method = 8; } } catch {} }
    if (off + data.length > 0xFFFFFFF0) throw new Error('that’s more than 4 GB, too much for one zip; pick fewer models');
    const name = enc.encode(path), lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, name.length, true);
    parts.push(lh.buffer, name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, raw.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    cen.push(ch.buffer, name); off += 30 + name.length + data.length;
  }
  const cs = cen.reduce((s, p) => s + (p.byteLength || p.length), 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, end.buffer], { type: 'application/zip' });
}
async function download(list) {
  if (L.busy) { X.toast('Another batch job is running.', 'info'); return null; }
  L.busy = true; L.loading(true, 'Packing the files'); const used = new Set(), entries = [], skipped = [];
  try {
    for (const a of list) {
      let rec = null; try { rec = await L.db.get('blobs', a.id); } catch {}
      if (!rec || !Array.isArray(rec.files)) { skipped.push(a.name); continue; }
      let dir = safeName(a.name), k = 2; while (used.has(dir.toLowerCase())) dir = safeName(a.name) + ' ' + k++; used.add(dir.toLowerCase());
      for (const f of rec.files) entries.push([dir + '/' + safeName(f.name), f.data instanceof Blob ? f.data : new Blob([f.data || f.blob || new ArrayBuffer(0)])]);
    }
    if (!entries.length) { X.toast('Their files aren’t on this device.', 'info'); return null; }
    const z = await zip(entries); L.downloadBlob(list.length === 1 ? safeName(list[0].name) + '.zip' : `libi-${list.length}-models.zip`, z);
    X.toast(`Downloaded ${list.length - skipped.length === 1 ? '1 model' : (list.length - skipped.length) + ' models'} (${MB(z.size)}).` + (skipped.length ? ` ${skipped.length} skipped (files on another device).` : ''), skipped.length ? 'info' : 'ok', 5000);
    return z;
  } finally { L.loading(false); L.busy = false; }
}

/* ---------------- menu ---------------- */
async function licenceOk(list) { return L.licenceGate ? await L.licenceGate(list, 'file') : true; }
export function mount(ctx) {
  X = ctx; L = ctx.libx;
  return {
    menu: () => [
      { label: 'Check…', fn: () => checkDialog(L.selected()) },
      { label: 'Optimise…', fn: async () => { const l = L.selected(), o = await optionsDialog(l, 'opt'); if (o) await process(l, 'opt', o); } },
      { label: 'Convert to GLB…', fn: async () => { const l = L.selected(), o = await optionsDialog(l, 'conv'); if (o && (!o.zip || await licenceOk(l))) await process(l, 'conv', o); } },
      { label: 'Rename…', fn: () => renameDialog(L.selected()) },
      { label: 'Download files (zip)', fn: async () => { const l = L.selected(); if (await licenceOk(l)) await download(l); } },
    ],
    check, report, csv, process, rename, download, zip, crc32, renamed, BUDGETS, checkDialog, renameDialog, optionsDialog,
  };
}
