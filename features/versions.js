/* Libi feature module: Versions (Roadmap Phase 3 · Part 1, v14.16).
   Each model has a version number. Adding a new version (Versions → Add a new version…, or importing a file with the same
   name and choosing "Make it a new version") keeps the previous one on this device: its files, its four pictures, its
   edited textures and its file details, in the 'versions' store as "<model id>~<number>". Each saved version is a
   self-contained record with its own id, in a shape a later cloud step can copy as it is.
   Restoring an old version brings it back as a new, newest version, so nothing is ever overwritten. Settings → Library →
   "Earlier versions to keep" (default 5; None keeps none). Versions stay on this device (linked devices get the newest).
   Costs nothing until used. */
let X = null, S = null;
const FILE_FIELDS = ['mainName', 'ext', 'size', 'fileCount', 'tris', 'verts', 'meshes', 'materials', 'textures', 'dims', 'missing', 'palette', 'unit'];
const vid = (id, n) => `${id}~${n}`;
const asset = id => S.lib.assets.find(a => a.id === id);
const sizeOf = d => (d instanceof Blob ? d.size : d ? d.byteLength : 0);
const MB = n => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`);
const fmtTris = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0)) + ' triangles';

async function list(id) { return (await S.db.range('versions', id + '~')).filter(v => v && v.assetId === id).sort((a, b) => b.n - a.n); }
function details(a) { const o = {}; for (const k of FILE_FIELDS) if (a[k] !== undefined) o[k] = JSON.parse(JSON.stringify(a[k])); return o; }

/* the model as it is now, saved as version n */
async function snapshot(a) {
  const [b, t, x] = await Promise.all([S.db.get('blobs', a.id), S.db.get('thumbs', a.id), S.db.get('extras', a.id)]);
  if (!b || !Array.isArray(b.files)) return null;
  const { id: _t, ...thumbs } = t || {};
  return { id: vid(a.id, a.version || 1), assetId: a.id, n: a.version || 1, savedAt: a.versionAt || a.importedAt || Date.now(), from: details(a),
    files: b.files, thumbs: t ? thumbs : null, extras: x && Array.isArray(x.items) && x.items.length ? x.items : null };
}
async function prune(id) {
  const keep = Math.max(0, S.settings.keepVersions | 0), vs = await list(id);
  const drop = vs.slice(keep); if (drop.length) await S.db.delMany(drop.map(v => ['versions', v.id]));
  return drop.length;
}
/* make `next` (files, pictures, details, edited textures) the newest version of model a, keeping the current one if allowed */
async function become(a, next) {
  const keep = Math.max(0, S.settings.keepVersions | 0);
  if (keep > 0) { const snap = await snapshot(a); if (snap) { const ok = await S.db.put('versions', snap); if (ok === false) throw new Error('there isn\'t enough storage space to keep the previous version.'); } }
  Object.assign(a, next.from); a.version = (a.version || 1) + 1; a.versionAt = Date.now();
  const rows = [['assets', a], ['blobs', { id: a.id, files: next.files }]];
  if (next.thumbs) rows.push(['thumbs', { id: a.id, ...next.thumbs }]);
  if (next.extras) rows.push(['extras', { id: a.id, items: next.extras }]);
  await S.histQuietRun(async () => { await S.db.putMany(rows); if (!next.extras) await S.db.delMany([['extras', a.id]]); });
  if (next.thumbs) S.registerThumbs({ id: a.id, ...next.thumbs });
  await prune(a.id);
  S.renderLibrary();
  const cur = S.currentAsset(); if (cur && cur.id === a.id) await S.openAsset(a.id);
}

/* a model that was just imported becomes the new version of another one */
async function fold(targetId, newId, opts = {}) {
  const a = asset(targetId), n = asset(newId); if (!a || !n || a.id === n.id) return;
  S.loading(true, `Making it version ${(a.version || 1) + 1} of ${a.name}`);
  try {
    const [b, t, x] = await Promise.all([S.db.get('blobs', n.id), S.db.get('thumbs', n.id), S.db.get('extras', n.id)]);
    if (!b) throw new Error('the new file could not be read back.');
    const { id: _t, ...thumbs } = t || {};
    const next = { from: details(n), files: b.files, thumbs: t ? thumbs : null, extras: x && x.items && x.items.length ? x.items : null };
    await S.histQuietRun(() => S.removeAssets([n]));   // the temporary import goes first, so the library never shows it twice
    await become(a, next);
    S.renderLibrary();
    if (!opts.quiet) X.toast(`“${a.name}” is now version ${a.version}.` + (S.settings.keepVersions > 0 ? ' The previous one is under Versions.' : ''), 'ok', 5000);
    const cur = S.currentAsset(); if (!opts.noOpen && (!cur || cur.id === n.id)) await S.openAsset(a.id);
    return true;
  } catch (e) { X.logErr('versions fold', e); X.toast('Could not add the version: ' + (e.message || e), 'err'); }
  finally { S.loading(false); }
}
/* pick files from the computer and make them the newest version */
function addFromFiles(id) {
  const a = asset(id); if (!a) return;
  const inp = X.h('input', { type: 'file', multiple: '', id: 'verFile', style: 'display:none', accept: '.glb,.gltf,.fbx,.obj,.mtl,.stl,.ply,.dae,.3mf,.bin,.png,.jpg,.jpeg,.webp,.tga,.ktx2' });
  inp.addEventListener('change', async () => {
    const files = [...inp.files]; inp.remove(); if (!files.length) return;
    const groups = S.groupFiles(files);
    if (groups.length !== 1) { X.toast(groups.length ? 'Pick the files of one model at a time.' : 'No supported 3D file there.', 'err'); return; }
    let n = null;
    try { S.loading(true, 'Reading the new version'); n = await S.importOne(groups[0], 'Reading the new version'); }
    catch (e) { S.loading(false); X.toast('Could not read the new version: ' + (e.message || e), 'err'); return; }
    S.loading(false);
    await fold(id, n.id);
  });
  document.body.append(inp); inp.click();
}

/* v14.53: undo an automatic fold: the newest version becomes a model of its own again, and the one before comes back here */
async function separate(id) {
  const a = asset(id); if (!a) return false; const n = a.version || 1, prev = await S.db.get('versions', vid(id, n - 1)), b = await S.db.get('blobs', id);
  if (!prev || !b) { X.toast('The earlier version is no longer kept, so this can’t be split.', 'err'); return false; }
  S.loading(true, 'Keeping it as a separate model');
  try {
    const files = b.files.map(f => new File([f.data || f.blob], f.name, { type: f.type || '' }));
    await become(a, { from: prev.from, files: prev.files, thumbs: prev.thumbs, extras: prev.extras });
    await S.db.delMany([['versions', vid(id, n)]]);   /* it is its own model now, not an earlier version of this one */
    const added = await X.libx.importQuiet(files);
    S.renderLibrary(); X.toast(`Kept as a separate model.`, 'ok', 4000);
    const c = added && added[0]; if (c) await S.openAsset(c.id);
    return true;
  } catch (e) { X.logErr('versions separate', e); X.toast('Could not split it: ' + (e.message || e), 'err'); return false; }
  finally { S.loading(false); }
}
async function restore(id, n) {
  const a = asset(id), v = await S.db.get('versions', vid(id, n)); if (!a || !v) return;
  if (!(await S.confirmBox(`Restore version ${n}?`, `Version ${n} comes back as version ${(a.version || 1) + 1}, the newest.` + (S.settings.keepVersions > 0 ? ` The current one (version ${a.version || 1}) is kept under Versions.` : ' The current one is not kept (Settings → Library → Earlier versions to keep).'), 'Restore'))) return false;
  S.loading(true, `Restoring version ${n}`);
  try { await become(a, { from: v.from, files: v.files, thumbs: v.thumbs, extras: v.extras }); X.toast(`Version ${n} is back, as version ${a.version}.`, 'ok', 4000); return true; }
  catch (e) { X.logErr('versions restore', e); X.toast('Could not restore: ' + (e.message || e), 'err'); return false; }
  finally { S.loading(false); }
}
async function remove(id, n) {
  if (!(await S.confirmBox(`Delete version ${n}?`, 'This saved version is removed from this device. The current version and the others stay.', 'Delete'))) return false;
  await S.db.delMany([['versions', vid(id, n)]]); return true;
}
async function download(id, n) {
  const a = asset(id), v = await S.db.get('versions', vid(id, n)); if (!a || !v) return;
  if (!(await S.licenceGate([a], 'file'))) return;   // v14.17: bought / client / non-commercial models ask first
  const stem = (v.from.mainName || a.name).replace(/\.[^.]+$/, ''), ext = (v.from.mainName || '').match(/\.[^.]+$/);
  if (v.files.length === 1) { X.download(`${stem} (version ${n})${ext ? ext[0] : ''}`, new Blob([v.files[0].data], { type: v.files[0].type || 'application/octet-stream' })); return; }
  const { zipSync } = await import('three/addons/libs/fflate.module.js'), entries = {};
  for (const f of v.files) entries[f.name] = new Uint8Array(f.data instanceof Blob ? await f.data.arrayBuffer() : f.data);
  X.download(`${stem} (version ${n}).zip`, new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }));
}
/* look at an old version without changing anything */
let barT = 0;
async function view(id, n) {
  const a = asset(id), v = await S.db.get('versions', vid(id, n)); if (!a || !v) return;
  S.loading(true, `Opening version ${n} of ${a.name}`);
  try {
    const files = v.files.map(f => new File([f.data], f.name, { type: f.type || '' })), main = files.find(f => f.name === v.from.mainName) || files[0];
    const { obj, anims } = await S.jobRun(j => S.parseModel(main, files.filter(f => f !== main), j));
    S.show(obj, anims, `${a.name} — version ${n}`, v.from.size || 0, null);
    X.showView('viewer');
    const old = document.getElementById('verBar'); if (old) old.remove(); clearInterval(barT);
    const bar = X.h('div', { id: 'verBar', role: 'status' }, X.h('span', { text: `Version ${n} of “${a.name}” (saved ${S.fmtDate(v.savedAt)}). Nothing has changed.` }),
      X.h('button', { class: 'btn primary', onclick: async () => { if (await restore(id, n)) { bar.remove(); clearInterval(barT); await S.openAsset(id); } } }, 'Restore this version'),
      X.h('button', { class: 'btn', id: 'verCmp', onclick: async () => { bar.remove(); clearInterval(barT); (await X.load('vdiff')).compare(id, n); } }, 'Compare with current'),
      X.h('button', { class: 'btn', onclick: () => { bar.remove(); clearInterval(barT); S.openAsset(id); } }, 'Back to the current version'));
    document.body.append(bar);
    barT = setInterval(() => { if (S.currentAsset()) { bar.remove(); clearInterval(barT); } }, 800);   // another model was opened
  } catch (e) { X.logErr('versions view', e); X.toast('Could not open that version: ' + (e.message || e), 'err'); }
  finally { S.loading(false); }
}

async function dialog(id) {
  const a = asset(id); if (!a) return;
  const h = X.h, box = h('div', { class: 'verbox' }); let close = null;
  const draw = async () => {
    const vs = await list(id), keep = S.settings.keepVersions | 0, used = vs.reduce((s, v) => s + v.files.reduce((t, f) => t + sizeOf(f.data), 0), 0);
    box.textContent = '';
    box.append(h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'verAdd', onclick: () => { if (close) close(); addFromFiles(id); } }, 'Add a new version from a file…'),
      h('span', { class: 'hint', text: keep ? `Keeps the ${keep} most recent earlier ${keep === 1 ? 'version' : 'versions'} on this device${vs.length ? ` · ${MB(used)} used` : ''}.` : 'Earlier versions aren\'t kept (Settings → Library).' })),
      h('p', { class: 'hint', id: 'verAddHint', text: 'Pick the updated file. Libi copies it in and keeps it here; your folder isn\'t changed.' }));   /* v14.49 (owner): the file window is for choosing, not saving */
    const row = (label, info, btns) => h('div', { class: 'verrow' }, h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 'linkname', text: label }), h('div', { class: 'hint', text: info })), h('div', { class: 'row' }, ...btns));
    box.append(row(`Version ${a.version || 1} · current`, `${S.fmtDate(a.versionAt || a.importedAt)} · ${(a.ext || '').toUpperCase()} · ${MB(a.size || 0)} · ${fmtTris(a.tris)}`, []));
    for (const v of vs) box.append(row(`Version ${v.n}`, `${S.fmtDate(v.savedAt)} · ${(v.from.ext || '').toUpperCase()} · ${MB(v.from.size || 0)} · ${fmtTris(v.from.tris)}`, [
      h('button', { class: 'btn', 'data-ver': v.n, 'data-act': 'view', onclick: () => { if (close) close(); view(id, v.n); } }, 'View'),
      h('button', { class: 'btn', 'data-ver': v.n, 'data-act': 'compare', title: 'Show what changed since this version: added in green, removed in red, moved in yellow', onclick: async () => { if (close) close(); (await X.load('vdiff')).compare(id, v.n); } }, 'Compare'),
      h('button', { class: 'btn', 'data-ver': v.n, 'data-act': 'restore', onclick: async () => { if (await restore(id, v.n)) draw(); } }, 'Restore'),
      h('button', { class: 'btn', 'data-ver': v.n, 'data-act': 'download', title: 'Saves a copy of this version\'s files to your computer (it also stays in Libi)', onclick: () => download(id, v.n) }, 'Save a copy'),
      h('button', { class: 'btn danger', 'data-ver': v.n, 'data-act': 'delete', onclick: async () => { if (await remove(id, v.n)) draw(); } }, 'Delete')]));
    if (!vs.length) box.append(h('p', { class: 'hint', text: 'No earlier versions yet. When this model\'s file changes, use Add a new version from a file… (or import the file again and choose "Make it a new version"). The version you have now is kept.' }));
  };
  await draw();
  const p = S.modal({ title: `Versions of “${a.name}”`, body: box, buttons: [{ label: 'Close', kind: 'primary', value: true }] });
  close = () => { const m = box.closest('.modal'); const x = m && m.querySelector('.mx'); if (x) x.click(); };
  await p;
}

export async function mount(ctx) {
  X = ctx; S = ctx.libx;
  return { dialog, fold, separate, addFromFiles, restore, view, download, list, prune,
    replace: (id, next) => become(asset(id), next), details: a => details(a) };   /* v14.37: batch tools save a converted or optimised file as the newest version */
}
