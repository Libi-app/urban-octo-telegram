/* Libi feature module: Sync folder (Roadmap Phase 4 · Part 2, v14.11).
   The library is kept in a folder the user chooses — normally inside OneDrive, Google Drive, Dropbox or iCloud Drive — and
   every computer that opens Libi with the same folder sees the same library. Libi never talks to a server: the user's cloud
   app copies the folder. Chrome and Edge on computers only (they let a page keep a folder it was given).

   Folder layout ("Libi Library" inside the chosen folder):
     README.txt
     models/<id>/record.json      the model's details (written last: a model is complete when its record is there)
     models/<id>/files/…          the original files, unchanged      models/<id>/thumbs/…   the four pictures
     models/<id>/extras/…         edited or added textures
     collections/<id>.json

   Each sync is a three-way comparison per model: the library here, the folder, and the fingerprint of the model's details
   when the two last agreed (kept in the safety database). That tells whether a difference is a change here, a change on
   another computer, a deletion on either side, or a conflict (both changed: the details here win, tags and collections
   from both are kept). Everything read from the folder is treated as untrusted and goes through the same cleaning as a
   restored backup; files are size-checked and only used once all of them have arrived. Costs nothing unless set up. */
let X = null, S = null;
const ROOT = 'Libi Library', FMT = 'libi-sync-record', SAMPLE = /^Sample - Torus Knot$/;
const st = { handle: null, folderName: '', state: { assets: {}, cols: {} }, running: false, again: false, timer: 0, tick: 0, applying: 0,
  status: 'off', last: 0, err: '', progress: '', stats: null, panels: new Set() };
const DEVICE = (() => { try { let d = localStorage.getItem('sync.device'); if (!d) { d = 'd' + Math.random().toString(36).slice(2, 10); localStorage.setItem('sync.device', d); } return d; } catch { return 'd-unknown'; } })();

/* ---------- small helpers ---------- */
const safeId = id => (typeof id === 'string' && /^[A-Za-z0-9_\-]{1,80}$/.test(id) ? id : null);
const safeName = (n, used) => { let b = String(n || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').slice(0, 160) || 'file', o = b, i = 1; while (used.has(o.toLowerCase())) o = `${i++}-${b}`; used.add(o.toLowerCase()); return o; };
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x));
const fp = o => { const s = stable(o); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length.toString(36); };
const SKIP = new Set(['openCount', 'lastOpenedAt']);   // opening a model is not an edit
const recOf = a => { const o = {}; for (const k of S.BK_ASSET_FIELDS) if (a[k] !== undefined && !SKIP.has(k)) o[k] = a[k]; return JSON.parse(JSON.stringify(o)); };
const colOf = c => { const o = { id: c.id, name: c.name, createdAt: c.createdAt }; if (c.cover) o.cover = c.cover; return o; };
const isSample = a => SAMPLE.test(a.name || '') && /^Sample - Torus Knot\.glb$/.test(a.mainName || 'Sample - Torus Knot.glb');
const sizeOf = d => (d instanceof Blob ? d.size : d ? d.byteLength : 0);
/* fingerprints are taken of the cleaned record, so a model reads the same on every computer (memoised: cleaning notes is not free) */
const memo = new Map();
const hashOf = a => { const raw = stable(recOf(a)); let h = memo.get(raw); if (!h) { if (memo.size > 4000) memo.clear(); const c = S.sanitizeAsset({ ...a }); h = c ? fp(recOf(c)) : fp(raw); memo.set(raw, h); } return h; };
const yieldUI = () => new Promise(r => setTimeout(r, 0));

/* ---------- folder access (only the calls every Chromium folder handle supports) ---------- */
const dir = async (parent, name, create = false) => { try { return await parent.getDirectoryHandle(name, { create }); } catch (e) { if (!create && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null; throw e; } };
const fileOf = async (d, name) => { try { return await (await d.getFileHandle(name)).getFile(); } catch (e) { if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null; throw e; } };
async function write(d, name, data) { const fh = await d.getFileHandle(name, { create: true }), w = await fh.createWritable(); try { await w.write(data); await w.close(); } catch (e) { try { await w.abort(); } catch {} throw e; } }
async function entries(d) { const out = []; for await (const [n, hd] of d.entries()) out.push([n, hd]); return out; }
async function readJson(d, name, max = 8e6) { const f = await fileOf(d, name); if (!f) return null; if (f.size > max) throw new Error(`${name} is too large`); try { return { j: JSON.parse(await f.text()), mod: f.lastModified }; } catch { return { bad: true }; } }

/* ---------- saved state (safety database, separate from the library) ---------- */
const saveFolder = () => S.safeOp('sync', 'readwrite', o => o.put({ id: 'folder', handle: st.handle, name: st.folderName }));
const saveState = () => S.safeOp('sync', 'readwrite', o => o.put({ id: 'state', assets: st.state.assets, cols: st.state.cols, last: st.last }));
async function loadSaved() {
  const f = await S.safeOp('sync', 'readonly', o => o.get('folder')), s = await S.safeOp('sync', 'readonly', o => o.get('state'));
  if (f && f.handle) { st.handle = f.handle; st.folderName = f.name || f.handle.name || 'folder'; }
  if (s) { st.state = { assets: s.assets || {}, cols: s.cols || {} }; st.last = s.last || 0; }
}

/* ---------- status and the Settings panel ---------- */
function setStatus(status, extra = {}) { Object.assign(st, { status }, extra); for (const p of st.panels) { try { p(); } catch {} } }
const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 10 ? 'just now' : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : S.fmtDateTime(t); };
function panel(box, closeSettings) {
  const h = X.h;
  const draw = () => {
    if (!box.isConnected && st.panels.has(draw)) { st.panels.delete(draw); return; }
    box.textContent = '';
    const where = `“${st.folderName} › ${ROOT}”`;
    let line, cls = '';
    if (!st.handle) line = 'Not set up.';
    else if (st.status === 'syncing') { line = `Syncing with ${where}… ${st.progress}`; }
    else if (st.status === 'paused') { line = `Paused — Libi needs your permission again to use ${where}.`; cls = 'warn'; }
    else if (st.status === 'error') { line = `Could not sync with ${where}: ${st.err}`; cls = 'err'; }
    else { line = `Synced with ${where}${st.last ? ' · ' + ago(st.last) : ''}.`; cls = 'ok'; if (st.stats) { const t = st.stats, bits = []; if (t.up) bits.push(`${t.up} sent`); if (t.down) bits.push(`${t.down} received`); if (t.gone) bits.push(`${t.gone} removed`); if (t.waiting) bits.push(`${t.waiting} still arriving`); if (bits.length) line += ' ' + bits.join(', ') + '.'; } }
    const btn = (label, fn, extra = {}) => h('button', { class: 'btn' + (extra.primary ? ' primary' : '') + (extra.danger ? ' danger' : ''), id: extra.id, onclick: fn }, label);
    box.append(h('div', { style: 'font-weight:600' }, 'Sync folder'), h('div', { class: 'syncst ' + cls, id: 'syncStatus', role: 'status', text: line }));
    const row = h('div', { class: 'row' });
    if (!st.handle) row.append(btn('Choose sync folder…', async () => { try { await choose(); } catch (e) { if (e.name !== 'AbortError') X.toast('Sync folder: ' + (e.message || e), 'err'); } }, { primary: true, id: 'syncChoose' }));
    else {
      if (st.status === 'paused') row.append(btn('Reconnect', async () => { try { if (await st.handle.requestPermission({ mode: 'readwrite' }) === 'granted') run('reconnect'); } catch (e) { X.toast('Sync folder: ' + (e.message || e), 'err'); } }, { primary: true, id: 'syncReconnect' }));
      else row.append(btn('Sync now', () => run('button'), { id: 'syncNow' }));
      row.append(btn('Change folder…', async () => { try { await choose(); } catch (e) { if (e.name !== 'AbortError') X.toast('Sync folder: ' + (e.message || e), 'err'); } }, { id: 'syncChange' }),
        btn('Stop syncing', () => stop(), { id: 'syncStop' }));
    }
    box.append(row, h('p', { class: 'hint', text: st.handle
      ? 'On your other computers, open Libi in Chrome or Edge and choose the same folder. Stopping keeps everything both here and in the folder.'
      : 'Choose (or create) a folder inside OneDrive, Google Drive, Dropbox or iCloud Drive. Libi keeps a "Libi Library" folder there and your cloud app copies it to your other computers. Nothing goes through Libi.' }));
  };
  st.panels.add(draw); draw();
}

/* ---------- setting up ---------- */
async function useHandle(handle) {
  if (!handle || handle.kind !== 'directory') throw new Error('not a folder');
  if (handle.queryPermission && await handle.queryPermission({ mode: 'readwrite' }) !== 'granted' && handle.requestPermission && await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Libi was not allowed to use that folder');
  const changed = st.handle && !(st.handle.isSameEntry && await st.handle.isSameEntry(handle).catch(() => false));
  if (changed || !st.handle) st.state = { assets: {}, cols: {} };   // a new folder starts a fresh comparison (nothing is deleted)
  st.handle = handle; st.folderName = handle.name || 'folder';
  await saveFolder(); await saveState(); try { localStorage.setItem('sync.on', '1'); } catch {}
  start(); await run('connect');
}
async function choose() {
  if (!window.showDirectoryPicker) throw new Error('this browser cannot keep a folder — use Chrome or Edge on a computer');
  const handle = await window.showDirectoryPicker({ id: 'libi-sync', mode: 'readwrite', startIn: 'documents' });
  if (handle.name === ROOT) throw new Error(`choose the folder that contains “${ROOT}”, not “${ROOT}” itself`);
  await useHandle(handle);
}
async function stop() {
  clearInterval(st.tick); clearTimeout(st.timer); st.tick = st.timer = 0;
  st.handle = null; st.folderName = ''; st.state = { assets: {}, cols: {} }; st.last = 0; st.stats = null;
  await S.safeOp('sync', 'readwrite', o => o.clear()); try { localStorage.removeItem('sync.on'); } catch {}
  setStatus('off'); X.toast('Sync stopped. Your library here and the files in the folder are unchanged.', 'info', 5000);
}
function start() {
  clearInterval(st.tick);
  st.tick = setInterval(() => { if (!document.hidden) run('timer'); }, 60000);
  if (!start.bound) { start.bound = true; document.addEventListener('visibilitychange', () => { if (!document.hidden && st.handle) run('visible'); }); }
}
async function resume() {
  await loadSaved(); if (!st.handle) { try { localStorage.removeItem('sync.on'); } catch {} return; }
  let perm = 'granted'; try { perm = st.handle.queryPermission ? await st.handle.queryPermission({ mode: 'readwrite' }) : 'granted'; } catch { perm = 'prompt'; }
  start();
  if (perm !== 'granted') { setStatus('paused'); X.toast('Sync folder paused — open Settings → Library and press Reconnect.', 'info', 7000); return; }
  run('start');
}
function changed() { if (!st.handle || st.applying) return; clearTimeout(st.timer); st.timer = setTimeout(() => run('change'), 4000); }

/* ---------- the sync itself ---------- */
async function run(reason) {
  if (!st.handle) return;
  if (st.running) { st.again = true; return; }
  st.running = true; const stats = { up: 0, down: 0, gone: 0, waiting: 0, skipped: 0 };
  setStatus('syncing', { progress: '' });
  try {
    let perm = 'granted'; try { perm = st.handle.queryPermission ? await st.handle.queryPermission({ mode: 'readwrite' }) : 'granted'; } catch { perm = 'prompt'; }
    if (perm !== 'granted') { setStatus('paused'); return; }
    const root = await dir(st.handle, ROOT, true);
    if (!(await fileOf(root, 'README.txt'))) await write(root, 'README.txt', 'This folder is a Libi library (https://libi-app.github.io/urban-octo-telegram/).\nLibi on your computers keeps it up to date. Please do not edit, rename or move files inside it.\n');
    const modelsD = await dir(root, 'models', true), colsD = await dir(root, 'collections', true);
    await syncCollections(colsD);
    await syncModels(modelsD, stats);
    st.last = Date.now(); await saveState();
    setStatus('ok', { stats, err: '' });
    if (stats.down || stats.gone) S.renderLibrary();
  } catch (e) {
    X.logErr('sync', e);
    const msg = e && e.name === 'NotAllowedError' ? 'permission was withdrawn' : e && e.name === 'NotFoundError' ? 'the folder was moved or deleted' : e && e.name === 'QuotaExceededError' ? 'the disk or this browser\'s storage is full' : (e && e.message) || String(e);
    if (e && e.name === 'NotAllowedError') setStatus('paused'); else setStatus('error', { err: msg });
  } finally {
    st.running = false;
    if (st.again) { st.again = false; clearTimeout(st.timer); st.timer = setTimeout(() => run('again'), 1000); }
  }
}

async function applying(fn) { st.applying++; try { return await S.histQuietRun(fn); } finally { st.applying--; } }

async function syncCollections(colsD) {
  const lib = S.lib, local = new Map(lib.cols.map(c => [c.id, c])), remote = new Map();
  for (const [n, hd] of await entries(colsD)) {
    const m = /^(.+?)(?:[ _-].*)?\.json$/i.exec(n); if (hd.kind !== 'file' || !m) continue;
    const id = safeId(m[1]); if (!id) continue;
    const r = await readJson(colsD, n, 2e6); if (!r || r.bad || !r.j || r.j.id !== id || !r.j.rec) continue;
    const prev = remote.get(id); if (!prev || (r.j.savedAt || 0) > (prev.savedAt || 0)) remote.set(id, { ...r.j, file: n }); else if (n !== id + '.json') try { await colsD.removeEntry(n); } catch {}
  }
  const ids = new Set([...local.keys(), ...remote.keys()].filter(safeId));
  for (const id of ids) {
    const L = local.get(id), R = remote.get(id), Sh = st.state.cols[id];
    const Lh = L ? fp(colOf(L)) : null, Rh = R ? fp(colOf({ ...R.rec, id, name: S.cleanStr(R.rec.name, 120) || 'Collection' })) : null;
    const push = async () => { const rec = colOf(L); await write(colsD, id + '.json', JSON.stringify({ format: 'libi-sync-collection', v: 1, id, savedAt: Date.now(), device: DEVICE, hash: Lh, rec })); st.state.cols[id] = Lh; };
    const pull = async () => {
      const c = R.rec || {}, rec = { id, name: S.cleanStr(c.name, 120) || 'Collection', createdAt: S.cleanNum(c.createdAt) || Date.now() };
      if (typeof c.cover === 'string' && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]*$/.test(c.cover) && c.cover.length < 400000) rec.cover = c.cover;
      await applying(() => S.db.put('collections', rec)); if (L) Object.assign(L, rec); else lib.cols.push(rec); st.state.cols[id] = fp(colOf(rec));
    };
    if (L && R) { if (Lh === Rh) st.state.cols[id] = Lh; else if (Lh === Sh) await pull(); else await push(); }
    else if (L) { if (Sh && Lh === Sh) { await applying(() => S.db.delMany([['collections', id]])); lib.cols = lib.cols.filter(c => c.id !== id); S.lib.assets.forEach(a => { if (a.collectionIds) a.collectionIds = a.collectionIds.filter(x => x !== id); }); delete st.state.cols[id]; } else await push(); }
    else if (R) { if (Sh && Rh === Sh) { try { await colsD.removeEntry(R.file); } catch {} delete st.state.cols[id]; } else await pull(); }
  }
  lib.cols.sort((p, q) => p.createdAt - q.createdAt);
}

async function readRecord(md) {
  /* record.json, plus any copies a cloud app made when two computers wrote at once ("record (1).json", "record-PC.json"):
     the newest wins, tags and collections from all are kept, and the copies are tidied away. */
  let best = null; const extra = [], tags = new Set(), cols = new Set();
  for (const [n, hd] of await entries(md)) {
    if (hd.kind !== 'file' || !/^record.*\.json$/i.test(n)) continue;
    const r = await readJson(md, n); if (!r || r.bad || !r.j || r.j.format !== FMT || !r.j.rec) continue;
    (r.j.rec.tags || []).forEach(t => typeof t === 'string' && tags.add(t)); (r.j.rec.collectionIds || []).forEach(c => typeof c === 'string' && cols.add(c));
    if (n !== 'record.json') extra.push(n);
    if (!best || (r.j.savedAt || 0) > (best.savedAt || 0)) best = { ...r.j };
  }
  if (best && extra.length) { best.rec.tags = [...tags]; best.rec.collectionIds = [...cols]; best.merged = extra; }
  return best;
}

async function pushModel(modelsD, a, withFiles, R) {
  const id = a.id, md = await dir(modelsD, id, true), rec = recOf(a), hash = hashOf(a);
  let files = R && R.files, thumbs = R && R.thumbs, extras = R && R.extras;
  if (withFiles || !files) {
    const b = await S.db.get('blobs', id); if (!b || !Array.isArray(b.files)) return false;   // kept for this session only: nothing to send
    const fd = await dir(md, 'files', true), used = new Set(); files = [];
    for (const f of b.files) { const name = safeName(f.name, used), have = await fileOf(fd, name), size = sizeOf(f.data); if (!have || have.size !== size) await write(fd, name, f.data); files.push({ name: S.cleanStr(f.name, 300), file: name, size, type: S.cleanStr(f.type || '', 100) }); await yieldUI(); }
    const t = await S.db.get('thumbs', id); thumbs = [];
    if (t) { const td = await dir(md, 'thumbs', true); for (const k of S.VIEW_KEYS) { const d = t[k] instanceof Blob ? t[k] : t[k] && t[k].data; if (d) { await write(td, k, d); thumbs.push({ view: k, size: sizeOf(d), type: t[k].type || 'image/webp' }); } } }
    const x = await S.db.get('extras', id); extras = [];
    if (x && Array.isArray(x.items) && x.items.length) { const xd = await dir(md, 'extras', true); let i = 0; for (const it of x.items) { const { data, ...meta } = it, name = String(i++); if (data) { await write(xd, name, data); extras.push({ file: name, size: sizeOf(data), meta: S.cleanItem(meta) }); } } }
  }
  await write(md, 'record.json', JSON.stringify({ format: FMT, v: 1, id, savedAt: Date.now(), device: DEVICE, hash, rec, openCount: a.openCount || 0, lastOpenedAt: a.lastOpenedAt || 0, files, thumbs, extras }));
  for (const n of (R && R.merged) || []) { try { await md.removeEntry(n); } catch {} }
  st.state.assets[id] = hash; return true;
}

async function pullModel(modelsD, R, have, withFiles) {
  const id = R.id, md = await dir(modelsD, id);
  const raw = { ...R.rec, id }, r = S.sanitizeAsset(raw); if (!r) return 'bad';
  r.openCount = Math.max(S.cleanNum(R.openCount) || 0, have ? have.openCount || 0 : 0); r.lastOpenedAt = Math.max(S.cleanNum(R.lastOpenedAt) || 0, have ? have.lastOpenedAt || 0 : 0) || undefined;
  const colIds = new Set(S.lib.cols.map(c => c.id)); r.collectionIds = r.collectionIds.filter(c => colIds.has(c));
  const entriesW = [['assets', r]];
  if (withFiles) {
    if (!md) return 'waiting';
    const fd = await dir(md, 'files'); if (!fd || !Array.isArray(R.files) || !R.files.length || R.files.length > 5000) return R.files && R.files.length ? 'waiting' : 'bad';
    const files = []; let total = 0;
    for (const f of R.files) {   // only use the model once every file has fully arrived
      const name = typeof f.file === 'string' ? f.file : ''; if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return 'bad';
      const file = await fileOf(fd, name); if (!file || file.size !== f.size) return 'waiting';
      total += file.size; if (file.size > S.IMPORT_LIM.fileHard || total > S.IMPORT_LIM.fileHard) return 'toolarge';
      files.push({ name: S.cleanStr(f.name, 300) || name, type: S.cleanStr(f.type || '', 100), data: await file.arrayBuffer() }); await yieldUI();
    }
    entriesW.push(['blobs', { id, files }]);
    const td = Array.isArray(R.thumbs) && R.thumbs.length ? await dir(md, 'thumbs') : null, th = { id }; let nth = 0;
    if (td) for (const t of R.thumbs) { if (!S.VIEW_KEYS.includes(t.view)) continue; const file = await fileOf(td, t.view); if (!file || file.size > 8e6) continue; th[t.view] = { type: S.BK_THUMB_TYPES.includes(t.type) ? t.type : 'image/webp', data: await file.arrayBuffer() }; nth++; }
    if (nth) entriesW.push(['thumbs', th]);
    const xd = Array.isArray(R.extras) && R.extras.length ? await dir(md, 'extras') : null, items = [];
    if (xd) for (const x of R.extras.slice(0, 5000)) { const name = String(x.file || ''); if (!/^\d+$/.test(name)) continue; const file = await fileOf(xd, name); if (!file || file.size > S.IMPORT_LIM.fileHard) continue; items.push({ ...S.cleanItem(x.meta || {}), data: await file.arrayBuffer() }); }
    if (items.length) entriesW.push(['extras', { id, items }]);
  } else if (have) { for (const k of Object.keys(have)) if (r[k] === undefined && !S.BK_ASSET_FIELDS.includes(k)) r[k] = have[k]; }   // keep this device's own extra fields
  const ok = await applying(() => S.db.putMany(entriesW)); if (ok === false) return 'storage';
  const th = entriesW.find(e => e[0] === 'thumbs'); if (th) S.registerThumbs(th[1]);
  const k = S.lib.assets.findIndex(a => a.id === id); if (k >= 0) S.lib.assets[k] = r; else S.lib.assets.push(r);
  st.state.assets[id] = hashOf(r); return 'ok';
}

async function syncModels(modelsD, stats) {
  const lib = S.lib, remote = new Map();
  for (const [n, hd] of await entries(modelsD)) { if (hd.kind === 'directory' && safeId(n)) remote.set(n, hd); }
  const local = new Map(lib.assets.filter(a => !a.test && !isSample(a) && !S.MEM_ONLY.has(a.id) && safeId(a.id)).map(a => [a.id, a]));
  const ids = [...new Set([...local.keys(), ...remote.keys()])];
  let i = 0;
  for (const id of ids) {
    if (++i % 5 === 0) { setStatus('syncing', { progress: `${i} / ${ids.length}` }); await yieldUI(); }
    if (!st.handle) return;   // stopped meanwhile
    const L = local.get(id), Sh = st.state.assets[id];
    const md = remote.get(id), R = md ? await readRecord(md) : null;
    const Lh = L ? hashOf(L) : null, Rh = R ? hashOf({ ...R.rec, id }) : null;   // never trust a fingerprint written by another device
    try {
      if (L && R) {
        if (Lh === Rh) { st.state.assets[id] = Lh; if (R.merged) await pushModel(modelsD, L, false, R); continue; }
        if (Lh === Sh) { const r = await pullModel(modelsD, R, L, false); if (r === 'ok') { stats.down++; if (R.merged) { const n = S.lib.assets.find(x => x.id === id); if (n) await pushModel(modelsD, n, false, R); } } continue; }     // changed on another computer (a merged cloud copy is written back and tidied away)
        if (Rh === Sh) { if (await pushModel(modelsD, L, false, R)) stats.up++; continue; }                               // changed here
        /* both changed: the details here win; tags and collections from both are kept */
        const rr = R.rec || {}; L.tags = [...new Set([...(L.tags || []), ...(rr.tags || []).filter(t => typeof t === 'string')])];
        const colIds = new Set(lib.cols.map(c => c.id)); L.collectionIds = [...new Set([...(L.collectionIds || []), ...(rr.collectionIds || []).filter(c => colIds.has(c))])];
        await applying(() => S.db.put('assets', L)); if (await pushModel(modelsD, L, false, R)) stats.up++;
      } else if (L) {
        if (Sh && Lh === Sh && !md) { await applying(() => S.removeAssets([L])); delete st.state.assets[id]; stats.gone++; }   // deleted on another computer
        else if (await pushModel(modelsD, L, true, null)) stats.up++; else stats.skipped++;
      } else if (R) {
        if (Sh && Rh === Sh) { await modelsD.removeEntry(id, { recursive: true }); delete st.state.assets[id]; stats.gone++; }   // deleted here
        else { const r = await pullModel(modelsD, R, null, true); if (r === 'ok') stats.down++; else if (r === 'waiting') stats.waiting++; else stats.skipped++; }
      } else if (md && !R) stats.waiting++;   // a model folder whose record has not arrived yet
    } catch (e) { X.logErr('sync model ' + id, e); stats.skipped++; }
  }
  for (const id of Object.keys(st.state.assets)) if (!local.has(id) && !remote.has(id) && !lib.assets.some(a => a.id === id)) delete st.state.assets[id];
}

export async function mount(ctx) {
  X = ctx; S = ctx.sync;
  return { choose, useHandle, stop, resume, changed, run, panel, status: () => ({ status: st.status, folder: st.folderName, last: st.last, err: st.err, stats: st.stats, running: st.running }),
    get applying() { return st.applying > 0; } };
}
