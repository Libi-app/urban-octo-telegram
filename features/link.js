/* Libi feature module: Linked devices (Roadmap Phase 4, v14.12). Replaces the v14.11 Sync folder.
   One device shows a QR code; another device scans it with its camera and opens Libi. From then on the two keep each other's
   library up to date whenever both have Libi open.

   How it stays private:
   - The QR code carries a 32-byte secret in the part of the address after "#", which browsers never send to any server.
   - From the secret both devices derive a room name and an AES-GCM key. They meet in that room on Libi's relay and pass each
     other short notes (who they are, and the connection offer/answer) encrypted with the key, so the relay can neither read
     nor change them. The offer carries the fingerprint of each device's connection certificate, so nothing in between can
     pose as the other device.
   - Models then go directly between the devices over an encrypted WebRTC connection. Nothing is stored online.

   Library sync: the same three-way comparison as v14.11 (the library here, the library there, and the fingerprint of each model's
   details when the two last agreed). Of each pair, the device with the lower id leads: it compares, decides and keeps that
   fingerprint list. Everything received is cleaned like a restored backup, size-limited, and still passes the import checks
   when a model is opened. Costs nothing unless a device is linked or being linked. */
let X = null, S = null;
const SAMPLE = /^Sample - Torus Knot$/, CHUNK = 64 * 1024, HIGH_WATER = 4 * 1024 * 1024, ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const enc = new TextEncoder(), dec = new TextDecoder();
const st = { links: new Map(), invite: null, panels: new Set(), started: false, applying: 0, fetch: null, fill: null };
const DEVICE = (() => { try { let d = localStorage.getItem('link.device'); if (!d || !/^[a-z0-9]{12}$/.test(d)) { d = [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); localStorage.setItem('link.device', d); } return d; } catch { return 'unknown00000'; } })();
const ownName = () => { try { return (localStorage.getItem('link.name') || '').replace(/[^\p{L}\p{N} ._()'-]/gu, '').trim().slice(0, 40); } catch { return ''; } };
const deviceName = () => ownName() || autoName();
/* a random number for this opening of Libi: connection offers must name it, so one from before a reload can't be replayed (no clocks involved) */
const SESSION = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
/* v14.14: does this device keep every model's files ('all'), or bring them over when a model is opened ('opened')? Phones default to 'opened'. */
const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.max(screen.width, screen.height) < 1100;
const myMode = () => { try { const m = localStorage.getItem('link.mode'); return m === 'all' || m === 'opened' ? m : isPhone() ? 'opened' : 'all'; } catch { return 'all'; } };
const autoName = () => { const u = navigator.userAgent; return /iPad/.test(u) ? 'iPad' : /iPhone/.test(u) ? 'iPhone' : /Android/.test(u) ? (/Mobile/.test(u) ? 'Android phone' : 'Android tablet') : /Windows/.test(u) ? 'Windows PC' : /Mac OS X/.test(u) ? 'Mac' : /CrOS/.test(u) ? 'Chromebook' : /Linux/.test(u) ? 'Linux computer' : 'Computer'; };

/* ---------- small helpers ---------- */
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
const hex = u8 => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const yieldUI = () => new Promise(r => setTimeout(r, 0));
const safeId = id => (typeof id === 'string' && /^[A-Za-z0-9_\-]{1,80}$/.test(id) ? id : null);
const sizeOf = d => (d instanceof Blob ? d.size : d ? d.byteLength : 0);
const bytesOf = async d => (d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(0));
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => { o[k2] = x[k2]; return o; }, {}) : x));
const fp = o => { const s = stable(o); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length.toString(36); };
const SKIP = new Set(['openCount', 'lastOpenedAt']);   // opening a model is not an edit
const recOf = a => { const o = {}; for (const k of S.BK_ASSET_FIELDS) if (a[k] !== undefined && !SKIP.has(k)) o[k] = a[k]; return JSON.parse(JSON.stringify(o)); };
const colOf = c => { const o = { id: c.id, name: c.name, createdAt: c.createdAt }; if (c.cover) o.cover = c.cover; return o; };
const memo = new Map();
const hashOf = a => { const raw = stable(recOf(a)); let h = memo.get(raw); if (!h) { if (memo.size > 4000) memo.clear(); const c = S.sanitizeAsset({ ...a }); h = c ? fp(recOf(c)) : fp(raw); memo.set(raw, h); } return h; };
const cleanCol = (c, id) => { const r = { id, name: S.cleanStr(c && c.name, 120) || 'Collection', createdAt: S.cleanNum(c && c.createdAt) || Date.now() }; if (c && typeof c.cover === 'string' && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]*$/.test(c.cover) && c.cover.length < 400000) r.cover = c.cover; return r; };
const colHash = c => fp(colOf(c));
/* v14.16: what identifies a model's files: when this differs, the files travel too, not only the details (a new version) */
const fileSig = r => [r.version || 1, r.mainName || '', r.size || 0, r.fileCount || 1].join('|');
const eligible = () => S.lib.assets.filter(a => !a.test && !SAMPLE.test(a.name || '') && !S.MEM_ONLY.has(a.id) && safeId(a.id));
async function applying(fn) { st.applying++; try { return await S.histQuietRun(fn); } finally { st.applying--; } }

/* ---------- keys ---------- */
async function keysFor(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const room = hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('libi-link-v1'), info: enc.encode('room') }, base, 256)));
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('libi-link-v1'), info: enc.encode('notes') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { room, key };
}
async function seal(link, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = enc.encode(JSON.stringify({ ...obj, ts: Date.now(), from: DEVICE }));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(link.room) }, link.key, body));
  return JSON.stringify({ v: 1, iv: b64u(iv), c: b64u(c) });
}
async function open(link, text) {
  try { const j = JSON.parse(text); if (!j || j.v !== 1 || typeof j.iv !== 'string' || typeof j.c !== 'string') return null;
    const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(j.iv), additionalData: enc.encode(link.room) }, link.key, unb64u(j.c));
    const o = JSON.parse(dec.decode(p)); if (!o || typeof o.t !== 'string' || typeof o.from !== 'string' || !/^[a-z0-9]{12}$/.test(o.from) || o.from === DEVICE) return null;
    if (Math.abs(Date.now() - (o.ts || 0)) > 15 * 60000) return null;   // an old note replayed by someone in between
    const seen = link.seen || (link.seen = new Set()); if (seen.has(j.iv)) return null;   // the same note sent again (replayed): ignore it
    seen.add(j.iv); if (seen.size > 2000) seen.delete(seen.values().next().value);
    return o; } catch { return null; }
}

/* ---------- saved links (safety database, store 'sync') ---------- */
const recKey = room => 'link:' + room;
async function saveLink(link) {
  const peers = {}; for (const [d, p] of link.peers) if (!p.tentative) peers[d] = { name: p.name, lastSeen: p.lastSeen || 0, state: p.state || { assets: {}, cols: {} } };
  await S.safeOp('sync', 'readwrite', o => o.put({ id: recKey(link.room), room: link.room, key: link.key, createdAt: link.createdAt, peers }));
  countLinks();
}
function countLinks() { try { const n = [...st.links.values()].filter(l => l.saved).length; if (n) localStorage.setItem('link.n', String(n)); else localStorage.removeItem('link.n'); } catch {} }
async function loadLinks() {
  const all = (await S.safeOp('sync', 'readonly', o => o.getAll())) || [];
  for (const r of all) {
    if (!r || typeof r.id !== 'string' || !r.id.startsWith('link:') || !r.key || !/^[a-f0-9]{64}$/.test(r.room || '')) continue;
    if (st.links.has(r.room)) continue;
    const link = newLink(r.room, r.key, true); link.createdAt = r.createdAt || Date.now();
    if (!Object.keys(r.peers || {}).length && Date.now() - link.createdAt > 15 * 60000) { S.safeOp('sync', 'readwrite', o => o.delete(r.id)); continue; }   // a scan that never connected
    for (const [d, p] of Object.entries(r.peers || {})) link.peers.set(d, { name: S.cleanStr(p.name, 40) || 'Device', lastSeen: p.lastSeen || 0, state: p.state || { assets: {}, cols: {} }, status: 'away' });
    st.links.set(r.room, link);
  }
  countLinks();
}
function newLink(room, key, saved) { return { room, key, saved, peers: new Map(), ws: null, wsTries: 0, wsTimer: 0, createdAt: Date.now() }; }

/* ---------- status and the Settings panel ---------- */
function redraw() {
  inUI();
  for (const p of st.panels) { try { p(); } catch {} } if (st.invite && st.invite.draw) st.invite.draw();
  /* the Devices button shows a pulsing dot while models are coming or going */
  try { const b = document.getElementById('devBtn'), busy = [...st.links.values()].some(l => [...l.peers.values()].some(p => p.status === 'syncing' || p.xfer)) || !!st.fill;
    if (b) { b.classList.toggle('linkbusy', busy); b.title = busy ? 'Devices — bringing your libraries into step…' : 'Your devices: show or scan a code to have this library on your phone or another computer'; } } catch {}
}
let redrawT = 0; const redrawSoon = () => { if (!redrawT) redrawT = setTimeout(() => { redrawT = 0; redraw(); }, 300); };
/* v14.38: the Library shows models as they arrive (it used to wait for the whole sync) */
let libT = 0, libAt = 0; const libSoon = () => { if (libT) return; const wait = Math.max(120, 600 - (Date.now() - libAt)); libT = setTimeout(() => { libT = 0; libAt = Date.now(); try { S.renderLibrary(); } catch {} inUI(); }, wait); };
/* v14.38: the progress screen in the Library. Linking used to look like nothing was happening until the whole sync was done.
   It shows from the moment Link is pressed: connecting, comparing, models arriving (pictures first, with placeholder cards for
   those still to come), then their files. On an empty library it fills the screen; otherwise it's a bar above the models. */
function inState() {
  let send = null, cmp = null, conn = null;
  for (const link of st.links.values()) for (const p of link.peers.values()) {
    const pl = p.plan;
    if (pl && pl.total && (pl.fromThem || !('toThem' in pl))) return { kind: 'list', name: p.name, done: Math.min(pl.done, pl.total), total: pl.total };
    if (pl && pl.total && pl.toThem) send = send || { kind: 'send', name: p.name, done: Math.min(pl.done, pl.total), total: pl.total };
    else if (p.out && p.out.total && p.out.done < p.out.total) send = send || { kind: 'send', name: p.name, done: p.out.done, total: p.out.total };
    else if (p.outFill) send = send || { kind: 'sendfiles', name: p.name, done: p.outFill.done, total: p.outFill.total, bytes: p.outFill.bytes, got: p.outFill.sent };
    else if (p.status === 'syncing') cmp = cmp || { kind: 'compare', name: p.name };
    else if (p.status === 'connecting' && st.joining && st.joining.room === link.room) conn = conn || { kind: 'connect', name: p.name };
  }
  if (st.fill) return { kind: 'files', name: st.fill.from || 'your other device', done: st.fill.done, total: st.fill.total, bytes: st.fill.bytes, got: st.fill.got + inBytes() };
  if (send) return send; if (cmp) return cmp; if (conn) return conn;
  if (st.joining && Date.now() - st.joining.at < 40000 && ![...(st.links.get(st.joining.room) || { peers: new Map() }).peers.values()].some(p => p.ch && p.ch.dc.readyState === 'open')) return { kind: 'connect', name: st.joining.name };
  return null;
}
const inBytes = () => { let n = 0; for (const l of st.links.values()) for (const p of l.peers.values()) if (p.xfer && p.xfer.dir === 'in') n += p.xfer.at; return n; };
let inT = 0;
function inUI() {
  const grid = document.getElementById('libGrid'); if (!grid) return;
  let el = document.getElementById('linkIn'); const s = inState();
  if (!s) { if (el) el.remove(); clearInterval(inT); inT = 0; return; }
  if (!inT) inT = setInterval(inUI, 1000);   // keeps the counts moving, and takes the screen away when it's done
  const mine = S.lib.assets.filter(a => !/^Sample - /.test(a.name)).length, big = !mine;
  if (!el || el.parentElement !== grid.parentElement) { if (el) el.remove(); el = document.createElement('div'); el.id = 'linkIn'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); grid.parentElement.insertBefore(el, grid); }
  el.className = 'linkin' + (big ? ' big' : '') + ' k-' + s.kind;
  const nm = s.name || 'your other device', pct = (s.kind === 'files' || s.kind === 'sendfiles') && s.bytes ? Math.min(1, s.got / s.bytes) : s.total ? s.done / s.total : null;
  const title = { connect: `Connecting to ${nm}…`, compare: `Comparing your library with ${nm}…`, list: `Bringing your library from ${nm}`, files: `Bringing the files from ${nm}`, send: `Sending your models to ${nm}`, sendfiles: `Sending the files to ${nm}` }[s.kind];
  const sub = s.kind === 'connect' ? 'Keep Libi open on both devices. This usually takes a few seconds.'
    : s.kind === 'compare' ? 'Working out what each device needs.'
    : s.kind === 'list' ? `${s.done} of ${s.total} ${s.total === 1 ? 'model' : 'models'} · pictures first, files next`
    : s.kind === 'files' ? `${s.done} of ${s.total} ${s.total === 1 ? 'model' : 'models'} · ${MB(s.got)} of ${MB(s.bytes)} MB · you can open any model now`
    : s.kind === 'sendfiles' ? `${s.done} of ${s.total} ${s.total === 1 ? 'model' : 'models'} · ${MB(Math.min(s.got, s.bytes))} of ${MB(s.bytes)} MB · keep Libi open here until it's done`
    : `${s.done} of ${s.total} ${s.total === 1 ? 'model' : 'models'}`;
  const key = [s.kind, nm, s.done, s.total, Math.round((pct || 0) * 200), big, sub].join('|'); if (el.dataset.k === key) return; el.dataset.k = key;
  const h = X.h, skel = s.kind === 'list' ? Math.max(0, Math.min(big ? 8 : 4, s.total - s.done)) : s.kind === 'connect' || s.kind === 'compare' ? (big ? 4 : 0) : 0;
  el.textContent = '';
  el.append(h('div', { class: 'li-top' },
      h('span', { class: 'li-spin', 'aria-hidden': 'true' }),
      h('div', { class: 'li-txt' }, h('b', { text: title }), h('span', { text: sub }),
        h('div', { class: 'li-bar' + (pct === null ? ' ind' : ''), role: 'progressbar', 'aria-label': title, ...(pct === null ? {} : { 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct * 100)) }) }, h('i', { style: pct === null ? '' : `width:${(pct * 100).toFixed(1)}%` })))),
    skel ? h('div', { class: 'li-skel', 'aria-hidden': 'true' }, ...Array.from({ length: skel }, () => h('div', { class: 'li-card' }, h('i'), h('b'), h('s')))) : '');
}
/* a few transfers in flight on one connection: each still goes out whole and in order, but the round trips overlap */
/* weight: the bytes a transfer holds in memory (on both devices) while it's under way; at most BUDGET in flight, so a phone never
   holds several big models at once: a model bigger than that goes on its own */
const BUDGET = 48 * 1048576;
async function pool(list, n, fn, alive = () => true, weight = () => 0) {
  let i = 0, held = 0; const wake = new Set();
  const one = async () => { while (i < list.length) { if (!alive()) throw new Error('connection closed'); const k = i, w = Math.max(0, weight(list[k]) || 0);
      if (held > 0 && held + w > BUDGET) { await new Promise(r => wake.add(r)); continue; }
      i++; held += w; try { await fn(list[k], k); } finally { held -= w; for (const r of [...wake]) { wake.delete(r); r(); } } } };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, one)); }
const MB = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
const ago = t => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : S.fmtDateTime(t); };
function peerLine(p) {
  const via = p.dc && p.dc.label === 'relay' && p.dc.readyState === 'open' ? ' through Libi\'s relay (slower)' : '';
  if (p.xfer && p.xfer.n) return `Connected${via} · ${p.xfer.dir === 'in' ? 'receiving' : 'sending'}${p.plan ? ` model ${Math.min(p.plan.done + 1, p.plan.total)} of ${p.plan.total}` : ''} · ${MB(p.xfer.at)} of ${MB(p.xfer.n)} MB`;
  if (p.status === 'syncing') return `Connected${via} · ` + 'bringing your libraries into step…' + (p.progress ? ' ' + p.progress : '');
  if (p.status === 'connected') return `Connected${via} · in step` + (p.lastStats ? ' · ' + p.lastStats : '');
  if (p.status === 'connecting') return 'Connecting…';
  if (p.status === 'failed') return 'Can\'t reach it right now — check both have Libi open and are online.';
  return 'Not connected · last seen ' + ago(p.lastSeen) + ' · syncs when both have Libi open';
}
function panel(box, closeSettings) {
  const h = X.h;
  const draw = () => {
    if (!box.isConnected) { if (box.dataset.shown) { st.panels.delete(draw); return; } } else box.dataset.shown = '1';   // gone once it was on screen and left it
    box.textContent = '';
    box.append(h('div', { class: 'linkme' }, h('div', {}, h('span', { class: 'hint', text: 'This device: ' }), h('b', { id: 'linkMyName', text: deviceName() })), h('button', { class: 'btn', id: 'linkRename', onclick: rename }, 'Rename')));
    const mode = myMode(), radio = (v, label, hint) => h('label', {}, h('input', { type: 'radio', name: 'linkmode', value: v, checked: mode === v ? '' : null, onchange: () => setMode(v) }), h('span', { text: label }), h('span', { class: 'hint', text: hint }));
    const awayN = S.lib.assets.filter(a => a.away).length;
    box.append(h('div', { class: 'linkmode', role: 'radiogroup', 'aria-label': 'Models on this device' },
      radio('all', 'Keep all models here', ''), radio('opened', 'Bring models when opened', 'Saves space: pictures and details come first, files when you open a model.'),
      awayN ? h('span', { class: 'hint', id: 'linkAwayN', text: st.fill ? `Bringing files here: ${st.fill.done} of ${st.fill.total}…` : `${awayN} ${awayN === 1 ? 'model has' : 'models have'} only a picture here; ${mode === 'all' ? 'their files come when a device that has them is connected' : 'files come when you open one'}.` }) : null));
    box.append(h('div', { style: 'font-weight:600' }, 'Linked devices'));
    const rows = [];
    for (const link of st.links.values()) for (const [dev, p] of link.peers) {
      if (p.tentative) continue;
      const bar = p.plan && p.plan.total ? h('progress', { class: 'linkprog', max: String(p.plan.total), value: String(p.plan.done) }) : p.xfer && p.xfer.n ? h('progress', { class: 'linkprog', max: String(p.xfer.n), value: String(p.xfer.at) }) : null;
      rows.push(h('div', { class: 'linkrow' }, h('div', { style: 'flex:1' }, h('div', { class: 'linkname', text: p.name }), h('div', { class: 'hint linkst', text: peerLine(p) }), bar),
        h('div', { class: 'row' }, p.status === 'failed' || p.status === 'away' ? h('button', { class: 'btn', title: 'Try to reach it now', onclick: () => retry(link, dev) }, 'Try again') : null,
          h('button', { class: 'btn', title: 'Stop keeping this device in step', onclick: () => unlink(link, dev) }, 'Unlink'))));
    }
    if (rows.length) box.append(...rows); else box.append(h('p', { class: 'hint', text: 'No devices linked yet. On one device press Show a code; on the other, press Scan a code and point it at the code.' }));
    if (codeLeft()) box.append(h('div', { class: 'linkrow', id: 'linkCodeRow' }, h('div', {}, h('div', { class: 'linkname', text: 'A link code is active' }), h('div', { class: 'hint linkst', text: `Works for ${Math.max(1, Math.ceil(codeLeft() / 60000))} more min.` })),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'linkShowCode', onclick: () => { closeSettings && closeSettings(); showInvite(); } }, 'Show code'), h('button', { class: 'btn', onclick: () => { closeInvite(); redraw(); } }, 'Cancel code'))));
    const phone = matchMedia('(pointer: coarse)').matches;
    const scanB = h('button', { class: 'btn' + (phone ? ' primary' : ''), id: 'linkScan', onclick: () => { closeSettings && closeSettings(); scan(); } }, 'Scan a code');
    const showB = codeLeft() ? null : h('button', { class: 'btn' + (phone ? '' : ' primary'), id: 'linkStart', onclick: () => { closeSettings && closeSettings(); invite(); } }, rows.length ? 'Show a code for another device' : 'Show a code');
    box.append(h('div', { class: 'row' }, ...(phone ? [scanB, showB] : [showB, scanB]).filter(Boolean)),
      h('p', { class: 'hint', text: 'One device shows a code, the other scans it. Models go directly between your own devices, encrypted. Libi\'s relay only introduces them and never sees your models. Both need Libi open at the same time to stay in step; what arrived stays and works offline.' }));
  };
  st.panels.add(draw); draw();
}

/* ---------- linking ---------- */
function relayOk() { const u = S.relay(); return /^wss:\/\/[a-z0-9.-]+(:\d+)?$/i.test(u) ? u : ''; }
const codeLeft = () => (st.invite ? Math.max(0, st.invite.until - Date.now()) : 0);
async function invite(forceNew = false) {
  if (!relayOk()) { X.toast('Linking devices isn\'t switched on in this copy of Libi.', 'err'); return; }
  if (forceNew || !codeLeft()) {
    if (st.invite) closeInvite();
    const secret = crypto.getRandomValues(new Uint8Array(32)), { room, key } = await keysFor(secret);
    const link = st.links.get(room) || newLink(room, key, false); st.links.set(room, link);
    const url = `${location.origin}${location.pathname}#link=${b64u(secret)}&n=${encodeURIComponent(deviceName())}`;
    const inv = st.invite = { room, url, until: Date.now() + 10 * 60000, draw: null, timer: 0 };
    connect(link);
    inv.timer = setInterval(() => { if (Date.now() > inv.until && ![...link.peers.values()].some(p => !p.tentative)) { closeInvite(); redraw(); } else if (inv.draw) inv.draw(); else redraw(); }, 15000);   // the dialog may be closed
  }
  return showInvite();
}
async function showInvite() {
  const inv = st.invite; if (!inv) return; const link = st.links.get(inv.room); if (!link) return;
  const { qrMatrix } = await import('../core/qr.js'), q = qrMatrix(inv.url), m = 4, n = q.size + m * 2, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), px = Math.max(4, Math.floor(264 / n)) * n; svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('width', String(px)); svg.setAttribute('height', String(px)); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Link code to scan with your phone');
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', n); bg.setAttribute('height', n); bg.setAttribute('fill', '#fff'); svg.append(bg);
  let d = ''; for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) d += `M${x + m} ${y + m}h1v1h-1z`;
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000'); svg.append(path);
  const h = X.h, stat = h('p', { id: 'linkInvSt', class: 'hint', role: 'status' });
  inv.draw = () => {
    const left = Math.max(1, Math.ceil(codeLeft() / 60000)), peers = [...link.peers.values()].filter(p => !p.tentative);
    stat.textContent = peers.length ? peers.map(p => `${p.name}: ${peerLine(p)}`).join('\n') : codeLeft() ? `Waiting for your other device… This code works for ${left} more min. You can close this and come back to it from Devices.` : 'This code has run out. Press New code.';
  };
  inv.draw();
  const copy = h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(inv.url); X.toast('Link copied — open it on your other computer.', 'info', 4000); } catch { X.toast('Could not copy the link.', 'err'); } } }, 'Copy link');
  const body = h('div', { class: 'linkinv' }, h('div', { class: 'linkqr' }, svg),
    h('ol', { class: 'hint' }, h('li', { text: 'On your phone, open Libi and tap Devices → Scan a code. (Or point the phone\'s own camera at this code and tap the link.)' }), h('li', { text: 'Confirm "Link". Your library starts arriving.' })),
    h('p', { class: 'hint', text: 'Linking another computer? Press Copy link and open it there. Only link your own devices: whoever opens this code gets a copy of your library.' }), copy, stat);
  const r = await S.modal({ title: 'Link a phone or computer', body, buttons: [{ label: 'New code', value: 'new' }, { label: 'Done', kind: 'primary', value: true }] });
  inv.draw = null;
  if (r === 'new') return invite(true);
  if (st.invite === inv && codeLeft() && ![...link.peers.values()].some(p => !p.tentative))
    X.toast(`Your code stays active for ${Math.max(1, Math.ceil(codeLeft() / 60000))} more min. To show it again: Library → Devices.`, 'info', 6000);
  redraw();
}
function closeInvite() {
  const inv = st.invite; if (!inv) return; st.invite = null; clearInterval(inv.timer);
  const link = st.links.get(inv.room); if (link && !link.saved && !link.peers.size) { disconnect(link); st.links.delete(inv.room); }
}
async function accept(secretB64, nameEnc) {
  let secret; try { secret = unb64u(secretB64); } catch { return; } if (secret.length !== 32) return;
  if (!relayOk()) { X.toast('Linking devices isn\'t switched on in this copy of Libi.', 'err'); return; }
  let other = 'your other device'; try { const nm = decodeURIComponent(nameEnc || '').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 40); if (nm) other = `“${nm}”`; } catch {}
  const { room, key } = await keysFor(secret);
  if (st.links.has(room) && st.links.get(room).saved) { X.toast('This device is already linked with that one.', 'info'); resume(); return; }
  const ok = await S.confirmBox('Link this device?', `This device and ${other} will share their libraries and keep them in step whenever both have Libi open. Only continue if both are your own devices.`, 'Link');
  if (!ok) return;
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
  const link = newLink(room, key, true); st.links.set(room, link); await saveLink(link);
  st.joining = { room, name: other.replace(/[“”]/g, ''), at: Date.now() };   /* v14.38: the progress screen shows from this moment */
  start(); connect(link); redraw(); try { S.showLibrary && S.showLibrary(); } catch {}
  X.toast('Linking… keep Libi open on both devices.', 'info', 5000);
  setTimeout(async () => { if (st.links.get(room) === link && ![...link.peers.values()].some(p => !p.tentative)) {
    st.joining = null; inUI(); X.toast('Couldn\'t reach the other device. Is Libi still showing the code there? Show a new code and scan again.', 'err', 9000);
    disconnect(link); st.links.delete(room); await S.safeOp('sync', 'readwrite', o => o.delete(recKey(room))); countLinks(); redraw(); } }, 30000);
}
/* a connection attempt that didn't work is tried again by itself a few times (3 s, 8 s, 20 s) before "Can't reach it" is shown */
function autoRetry(link, dev, p) {
  p.tries = (p.tries || 0) + 1;
  if (p.tries > 3) { p.status = 'failed'; redraw(); return; }
  p.status = 'connecting'; redraw();
  clearTimeout(p.retryT); p.retryT = setTimeout(() => { if (!st.links.has(link.room) || (p.dc && p.dc.readyState === 'open')) return; retry(link, dev, true); }, [3000, 8000, 20000][p.tries - 1]);
}
function retry(link, dev, auto) {
  const p = link.peers.get(dev); if (!p) return; if (!auto) p.tries = 0; p.status = 'connecting'; p.pcAt = 0; redraw();
  if (!link.ws) connect(link); else { signal(link, { t: 'hello', name: deviceName(), sid: SESSION, to: dev }); if (DEVICE < dev) makeOffer(link, dev, p); }
}
async function unlink(link, dev) {
  const p = link.peers.get(dev); if (!p) return;
  if (!(await S.confirmBox('Unlink device?', `${p.name} will stop being kept in step with this device. Models already on either device stay there.`, 'Unlink'))) return;
  try { await signal(link, { t: 'bye', to: dev }); } catch {}
  dropPeer(link, dev); link.peers.delete(dev);
  if (!link.peers.size && !(st.invite && st.invite.room === link.room)) { disconnect(link); st.links.delete(link.room); await S.safeOp('sync', 'readwrite', o => o.delete(recKey(link.room))); countLinks(); }
  else await saveLink(link);
  redraw();
}

/* ---------- Devices: one place for everything (the Library's Devices button) ---------- */
async function hub() {
  const box = X.h('div', { class: 'syncbox linkhub' }); let close = null;
  panel(box, () => { if (close) close(); });
  const p = S.modal({ title: 'Your devices', body: box, buttons: [{ label: 'Close', kind: 'primary', value: true }] });
  close = () => { const b = box.closest('.modal'); const x = b && b.querySelector('.mx'); if (x) x.click(); };
  await p;
}

/* ---------- Scan a code: the camera inside Libi (like WhatsApp's "Link a device") ---------- */
const OUR_PAGES = ['https://libi-app.github.io/urban-octo-telegram/', 'https://huangswork-ops.github.io/Huangs/'];
function parseCode(text) {
  const m = /^(https?:\/\/[^#\s]+)#link=([A-Za-z0-9_-]{43})(?:&n=([^&#\s]{0,80}))?$/.exec(String(text || '').trim()); if (!m) return null;
  const page = m[1].split('?')[0], here = location.origin + location.pathname;
  return OUR_PAGES.includes(page) || page === here ? { secret: m[2], name: m[3] || '' } : null;
}
async function scan() {
  if (!relayOk()) { X.toast('Linking devices isn\'t switched on in this copy of Libi.', 'err'); return; }
  const h = X.h, video = h('video', { class: 'scanvid', playsinline: '', muted: '', autoplay: '', 'aria-label': 'Camera picture' });
  video.muted = true; video.setAttribute('playsinline', '');
  const msg = h('p', { class: 'hint scanmsg', id: 'scanMsg', role: 'status', text: 'Starting the camera…' });
  const body = h('div', { class: 'scanbox' }, h('div', { class: 'scanview' }, video, h('div', { class: 'scanframe', 'aria-hidden': 'true' })), msg,
    h('p', { class: 'hint', text: 'On your other device: Libi → Devices → Show a code. Point this camera at it. The picture stays on this device.' }));
  let stream = null, timer = 0, worker = null, det = null, busy = false, done = false, lastBad = 0, closeIt = null;
  let idle = 0;
  const onHide = () => { if (document.hidden && !done) { msg.textContent = 'The camera turned off because Libi went to the background. Tap Cancel, then Scan a code again.'; stop(); } };
  const stop = () => { done = true; clearInterval(timer); clearTimeout(idle); document.removeEventListener('visibilitychange', onHide); try { stream && stream.getTracks().forEach(t => t.stop()); } catch {} try { worker && worker.terminate(); } catch {} video.srcObject = null; };   /* the camera light goes off the moment the box closes, the app is hidden, or 2 minutes pass */
  document.addEventListener('visibilitychange', onHide);
  const shown = S.modal({ title: 'Scan a code', body, buttons: [{ label: 'Cancel', value: null }] });
  closeIt = () => { const b = body.closest('.modal'); const x = b && b.querySelector('.mx'); if (x) x.click(); };
  shown.then(stop);
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = 'This browser can\'t use the camera here. Use the phone\'s own camera on the code instead, or open the link with Copy link.'; return shown; }
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); }   /* plain picture only: no torch, zoom, focus or screen settings are touched */
  catch (e) {
    msg.textContent = e && e.name === 'NotAllowedError' ? 'Libi isn\'t allowed to use the camera. Allow it in the browser\'s site settings (the icon next to the address), then tap Scan a code again.'
      : e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') ? 'No camera was found on this device. Use Show a code here and scan it from your phone instead.'
      : 'The camera couldn\'t start (it may be in use by another app).';
    msg.classList.add('err'); return shown;
  }
  if (done) { stop(); return shown; }
  idle = setTimeout(() => { if (!done) { stop(); msg.textContent = 'The camera turned off after 2 minutes without finding a code. Tap Cancel, then Scan a code again.'; } }, 120000);
  video.srcObject = stream; try { await video.play(); } catch {}
  msg.textContent = 'Point the camera at the code on your other device.';
  try { if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch { det = null; }
  if (!det) { try { worker = new Worker(new URL('workers/qrscan.js', location.href), { type: 'module' }); } catch { worker = null; } }
  const canvas = document.createElement('canvas'), cx = canvas.getContext('2d', { willReadFrequently: true });
  let seq = 0;
  const found = async text => {
    if (done) return;
    const code = parseCode(text);
    if (!code) { if (Date.now() - lastBad > 3000) { lastBad = Date.now(); msg.textContent = 'That code isn\'t a Libi link code. On your other device, open Libi → Devices → Show a code.'; } return; }
    done = true; try { navigator.vibrate && navigator.vibrate(40); } catch {}
    msg.textContent = 'Code found.'; closeIt(); await shown; accept(code.secret, code.name);
  };
  if (worker) worker.onmessage = e => { busy = false; if (e.data && e.data.id === seq && e.data.text) found(e.data.text); };
  timer = setInterval(async () => {
    if (done || busy || video.readyState < 2 || !video.videoWidth) return;
    const sc = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)), w = Math.round(video.videoWidth * sc), hh = Math.round(video.videoHeight * sc);
    if (canvas.width !== w) canvas.width = w; if (canvas.height !== hh) canvas.height = hh;
    cx.drawImage(video, 0, 0, w, hh);
    busy = true;
    if (det) { try { const r = await det.detect(canvas); busy = false; if (r && r[0] && r[0].rawValue) found(r[0].rawValue); } catch { busy = false; } }
    else if (worker) { const img = cx.getImageData(0, 0, w, hh); seq++; worker.postMessage({ id: seq, w, h: hh, rgba: img.data.buffer }, [img.data.buffer]); setTimeout(() => { busy = false; }, 2000); }
    else busy = false;
  }, 220);
  return shown;
}

/* ---------- the relay (encrypted notes only) ---------- */
function connect(link) {
  const base = relayOk(); if (!base || link.ws) return;
  let ws; try { ws = new WebSocket(`${base}/v1/room/${link.room}`); } catch (e) { X.logErr('link relay', e); return; }
  link.ws = ws; ws.binaryType = 'arraybuffer';
  ws.onopen = () => { link.wsTries = 0; signal(link, { t: 'hello', name: deviceName(), sid: SESSION }); };
  ws.onmessage = async e => {
    if (e.data instanceof ArrayBuffer) { onFrame(link, e.data); return; }
    if (typeof e.data !== 'string' || e.data.length > 70000) return;
    if (e.data === '{"relay":"join"}') { signal(link, { t: 'hello', name: deviceName(), sid: SESSION }); return; }
    if (e.data === '{"relay":"leave"}') { for (const p of link.peers.values()) if (p.dc && p.dc.label === 'relay') p.dc.probe(); return; }
    const o = await open(link, e.data); if (!o || (o.to && o.to !== DEVICE)) return;
    onNote(link, o).catch(err => X.logErr('link note', err));
  };
  ws.onclose = () => { link.ws = null; for (const p of link.peers.values()) if (p.dc && p.dc.label === 'relay') p.dc.close(true); if (!st.links.has(link.room)) return; const wait = Math.min(60000, 3000 * 2 ** Math.min(link.wsTries++, 5)); clearTimeout(link.wsTimer); link.wsTimer = setTimeout(() => { if (!document.hidden && st.links.has(link.room)) connect(link); }, wait); };
  ws.onerror = () => {};
}
function disconnect(link) { clearTimeout(link.wsTimer); const ws = link.ws; link.ws = null; try { ws && ws.close(); } catch {} for (const dev of link.peers.keys()) dropPeer(link, dev); }
async function signal(link, obj) { const ws = link.ws; if (!ws || ws.readyState !== 1) return; ws.send(await seal(link, obj)); }

async function onNote(link, o) {
  const dev = o.from; { const pp = link.peers.get(dev); if (pp && (o.ts || 0) > (pp.lastTs || 0)) pp.lastTs = o.ts; }
  if (o.t === 'hello') {
    let p = link.peers.get(dev);
    if (!p) {   /* a device not met before in this room is only let in while this device shows the code, or right after this device
                   scanned it (no partner yet). A code seen later by someone else is useless. */
      const inviting = st.invite && st.invite.room === link.room && Date.now() < st.invite.until;
      if (!inviting && !(link.saved && !link.peers.size && Date.now() - link.createdAt < 15 * 60000)) return;
      p = { name: S.cleanStr(o.name, 40).replace(/[^\p{L}\p{N} ._()'-]/gu, '') || 'Device', lastSeen: Date.now(), state: { assets: {}, cols: {} }, status: 'connecting', tentative: true };   // listed once a connection opens
      link.peers.set(dev, p);
    } else if (o.name) { const nm = S.cleanStr(o.name, 40).replace(/[^\p{L}\p{N} ._()'-]/gu, '') || p.name; if (nm !== p.name) { p.name = nm; saveLink(link); } }
    if (typeof o.sid === 'string' && /^[0-9a-f]{16}$/.test(o.sid) && (o.ts || 0) >= (p.sidTs || 0)) { p.sid = o.sid; p.sidTs = o.ts || 0; }   // only a newer session of theirs (their own clock, compared with itself)
    if (!o.re) signal(link, { t: 'hello', name: deviceName(), sid: SESSION, re: 1, to: dev });
    if (p.dc && p.dc.readyState === 'open') return;   // already connected (directly or through the relay)
    if (DEVICE < dev && !(p.pc && Date.now() - (p.pcAt || 0) < 8000)) await makeOffer(link, dev, p);
    redraw();
  } else if (o.t === 'offer' && typeof o.sdp === 'string' && o.sdp.length < 60000) {
    const p = link.peers.get(dev); if (!p || DEVICE < dev) return;
    /* only a fresh offer: made for this session of ours, from their current session, and newer than the last one taken from them
       (their timestamps compared only with each other). A replayed or stale offer must not break a working connection. */
    if (o.for !== SESSION || (p.sid && o.sid !== p.sid) || (o.ts || 0) <= (p.offerTs || 0) || typeof o.oid !== 'string') return;
    if (p.dc && p.dc.readyState === 'open' && (o.ts || 0) <= (p.connTs || 0)) return;   // older than the connection we have now
    p.offerTs = o.ts;
    dropPeer(link, dev, true); const pc = newPC(link, dev, p);
    await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await iceDone(pc);
    await signal(link, { t: 'answer', sdp: pc.localDescription.sdp, to: dev, for: p.sid, oid: o.oid });
  } else if (o.t === 'answer' && typeof o.sdp === 'string' && o.sdp.length < 60000 && o.for === SESSION) {
    const p = link.peers.get(dev); if (!p || !p.pc || p.pc.signalingState !== 'have-local-offer' || o.oid !== p.oid) return;   // must answer our current offer
    await p.pc.setRemoteDescription({ type: 'answer', sdp: o.sdp });
  } else if (o.t === 'relay-open' || o.t === 'relay-ok') {   /* v14.15: no direct connection: carry the data through Libi's relay */
    const p = link.peers.get(dev); if (!p) return;
    if (p.dc && p.dc.readyState === 'open') { if (o.t === 'relay-open' && p.dc.label === 'relay') signal(link, { t: 'relay-ok', to: dev }); return; }
    dropPeer(link, dev, true); wire(link, dev, p, new RelayChannel(link, dev));
    if (o.t === 'relay-open') signal(link, { t: 'relay-ok', to: dev });
  } else if (o.t === 'bye') {
    if (!link.peers.has(dev)) return; dropPeer(link, dev); link.peers.delete(dev);
    if (!link.peers.size) { disconnect(link); st.links.delete(link.room); await S.safeOp('sync', 'readwrite', x => x.delete(recKey(link.room))); countLinks(); } else await saveLink(link);
    X.toast('A device unlinked itself from this one.', 'info', 5000); redraw();
  }
}
/* v14.38: don't wait the full 4 s for address gathering to finish: once a public (STUN) address is known, a short moment more is
   enough; with only local addresses, 1.5 s. (Gathering often lingers on unused network interfaces.) */
function iceDone(pc) { return new Promise(res => { if (pc.iceGatheringState === 'complete') return res(); let done = false, early = 0; const fin = () => { if (done) return; done = true; clearTimeout(t); clearTimeout(early); clearTimeout(t2); res(); };
  const t = setTimeout(fin, 4000), t2 = setTimeout(() => { if (pc.localDescription && /a=candidate/.test(pc.localDescription.sdp)) fin(); }, 1500);
  pc.addEventListener('icecandidate', e => { if (e.candidate && / typ (srflx|relay) /.test(e.candidate.candidate) && !early) early = setTimeout(fin, 250); });
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') fin(); }); }); }
function newPC(link, dev, p) {
  const pc = new RTCPeerConnection({ iceServers: ICE }); p.pc = pc; p.pcAt = Date.now(); p.status = 'connecting';
  pc.onconnectionstatechange = () => { if (p.pc !== pc) return; if (pc.connectionState === 'failed') { dropPeer(link, dev, true); useRelay(link, dev, p); } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') { p.status = 'away'; redraw(); } };
  pc.ondatachannel = e => wire(link, dev, p, e.channel);
  return pc;
}
async function makeOffer(link, dev, p) {
  dropPeer(link, dev, true); const pc = newPC(link, dev, p);
  wire(link, dev, p, pc.createDataChannel('libi', { ordered: true }));
  await pc.setLocalDescription(await pc.createOffer()); await iceDone(pc);
  p.oid = b64u(crypto.getRandomValues(new Uint8Array(9)));
  await signal(link, { t: 'offer', sdp: pc.localDescription.sdp, to: dev, for: p.sid, sid: SESSION, oid: p.oid });
  const stuck = () => p.pc === pc && (!p.dc || p.dc.readyState !== 'open') && pc.connectionState !== 'connected';
  setTimeout(() => {   /* v14.38: 6 s (was 12) before the relay takes over. v14.40: unless a direct path is already found (ICE connected) and only the encrypted handshake is still finishing, as on a slow, busy machine: then it gets until 12 s */
    if (!stuck()) return;
    const ice = pc.iceConnectionState;
    if (ice === 'connected' || ice === 'completed') { setTimeout(() => { if (stuck()) { dropPeer(link, dev, true); useRelay(link, dev, p); } }, 6000); return; }
    dropPeer(link, dev, true); useRelay(link, dev, p);
  }, 6000);
}
function dropPeer(link, dev, keepStatus) {
  const p = link.peers.get(dev); if (!p) return;
  const pc = p.pc, dc = p.dc; p.pc = p.dc = null; p.ch = null;
  try { dc && dc.close(); } catch {} try { pc && pc.close(); } catch {}
  if (!keepStatus) p.status = 'away';
}

/* ---------- v14.15: the relay channel (when the devices can't connect directly) ----------
   Behaves like the direct data channel (send, readyState, bufferedAmount, 'bufferedamountlow', open/close/message), so the sync
   above runs over it unchanged. Every frame is encrypted by this device with the link's key (AES-GCM, bound to the room), so
   the relay passes on data it can't read. Frame: [kind][to 12][from 12][data], kind 0 text, 1 data, 2 received-so-far, 3 close,
   4 heartbeat. The receiver reports every 1 MB it has, and the sender keeps at most 4 MB unconfirmed, so the relay never holds much. */
const RELAY_AAD = room => enc.encode('libi-data|' + room), DEV_BYTES = d => enc.encode(d.padEnd(12, '_').slice(0, 12));
async function frameOut(link, dev, kind, payload) {
  const ws = link.ws; if (!ws || ws.readyState !== 1) throw new Error('relay closed');
  while (ws.bufferedAmount > 2 * 1048576) { await sleep(30); if (ws.readyState !== 1) throw new Error('relay closed'); }
  const plain = new Uint8Array(25 + payload.length); plain[0] = kind; plain.set(DEV_BYTES(dev), 1); plain.set(DEV_BYTES(DEVICE), 13); plain.set(payload, 25);
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: RELAY_AAD(link.room) }, link.key, plain));
  const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); ws.send(out.buffer);
}
function onFrame(link, buf) {   // decrypt in arrival order
  link.rx = (link.rx || Promise.resolve()).then(async () => {
    if (buf.byteLength < 12 + 16 + 25 || buf.byteLength > 1048576 + 256) return;
    let plain; try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12), additionalData: RELAY_AAD(link.room) }, link.key, new Uint8Array(buf, 12))); } catch { return; }
    const kind = plain[0], to = dec.decode(plain.subarray(1, 13)).replace(/_+$/, ''), from = dec.decode(plain.subarray(13, 25)).replace(/_+$/, '');
    if (to !== DEVICE) return;
    const p = link.peers.get(from), ch = p && p.dc && p.dc.label === 'relay' ? p.dc : null;
    if (!ch) { if (kind !== 3 && p) signal(link, { t: 'relay-open', to: from }); return; }   // they think we're on the relay: join them
    ch.arrived(kind, plain.subarray(25));
  }).catch(() => {});
}
class RelayChannel {
  constructor(link, dev) {
    Object.assign(this, { link, dev, label: 'relay', binaryType: 'arraybuffer', readyState: 'connecting', bufferedAmountLowThreshold: 1048576, local: 0, sent: 0, acked: 0, got: 0, reported: 0, lastRx: Date.now(), ls: new Set(), out: Promise.resolve() });
    this.beat = setInterval(() => { if (this.readyState !== 'open') return; if (Date.now() - this.lastRx > 45000) { this.close(); return; } this.ctl(4, new Uint8Array(0)); }, 15000);
    setTimeout(() => { this.readyState = 'open'; this.onopen && this.onopen(); }, 0);
  }
  get bufferedAmount() { return this.local + (this.sent - this.acked); }
  addEventListener(t, f) { if (t === 'bufferedamountlow') this.ls.add(f); }
  removeEventListener(t, f) { if (t === 'bufferedamountlow') this.ls.delete(f); }
  low() { if (this.bufferedAmount <= this.bufferedAmountLowThreshold) for (const f of [...this.ls]) { try { f(); } catch {} } }
  ctl(kind, payload) { this.out = this.out.then(() => frameOut(this.link, this.dev, kind, payload)).catch(() => this.close(true)); }
  send(data) {
    if (this.readyState !== 'open') throw new Error('connection closed');
    const text = typeof data === 'string', bytes = text ? enc.encode(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    this.local += bytes.length;
    this.out = this.out.then(() => frameOut(this.link, this.dev, text ? 0 : 1, bytes)).then(() => { this.local -= bytes.length; if (!text) this.sent += bytes.length; this.low(); }).catch(() => this.close(true));
  }
  probe() {   /* someone left the room: is it our partner? it answers a probe at once */
    if (this.readyState !== 'open') return; const t = Date.now(); this.ctl(4, new Uint8Array([1]));
    setTimeout(() => { if (this.lastRx < t && this.readyState === 'open') this.close(true); }, 6000);
  }
  arrived(kind, data) {
    this.lastRx = Date.now();
    if (kind === 4 && data.length === 1 && data[0] === 1) this.ctl(4, new Uint8Array(0));
    if (kind === 0) { this.onmessage && this.onmessage({ data: dec.decode(data) }); }
    else if (kind === 1) { this.got += data.length; this.onmessage && this.onmessage({ data: data.slice().buffer });
      if (this.got - this.reported >= 1048576) { this.reported = this.got; const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, this.got); this.ctl(2, new Uint8Array(v.buffer)); } }
    else if (kind === 2 && data.length === 8) { this.acked = Math.max(this.acked, new DataView(data.buffer, data.byteOffset, 8).getFloat64(0)); this.low(); }
    else if (kind === 3) this.close(true);
  }
  close(quiet) {
    if (this.readyState === 'closed') return; if (!quiet && this.readyState === 'open') { try { frameOut(this.link, this.dev, 3, new Uint8Array(0)).catch(() => {}); } catch {} }
    this.readyState = 'closed'; clearInterval(this.beat); for (const f of [...this.ls]) { try { f(); } catch {} } this.onclose && this.onclose();
  }
}
function useRelay(link, dev, p) {   /* the direct connection didn't work: ask the other device to use the relay (it answers relay-ok) */
  if (!link.ws || link.ws.readyState !== 1) { autoRetry(link, dev, p); return; }
  if (p.dc && p.dc.readyState === 'open') return;
  p.status = 'connecting'; redraw(); signal(link, { t: 'relay-open', to: dev });
  clearTimeout(p.relayT); p.relayT = setTimeout(() => { if (!p.dc || p.dc.readyState !== 'open') autoRetry(link, dev, p); }, 15000);
}

/* ---------- the direct connection: messages and file streams ---------- */
function wire(link, dev, p, dc) {
  dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 1024 * 1024; p.dc = dc;
  const ch = p.ch = { dc, pending: new Map(), seq: 1, inStream: null, blobs: [], waiters: [], queue: Promise.resolve(), busy: false, again: false, peer: p };
  dc.onopen = async () => {
    p.status = 'connected'; p.lastSeen = Date.now(); p.openedAt = Date.now(); p.connTs = p.lastTs || 0; p.tentative = false; p.tries = 0; if (st.joining && st.joining.room === link.room) { st.joining = null; if (DEVICE < dev) p.status = 'syncing'; } redraw();
    if (!link.saved) { link.saved = true; await saveLink(link); start(); X.toast(`Linked with ${p.name}.`, 'info', 5000); }
    else saveLink(link);
    if (DEVICE < dev) leaderSync(link, dev, p); else send(ch, { t: 'poke' });
  };
  if (dc.readyState === 'open') setTimeout(() => dc.onopen && dc.onopen(), 0);
  dc.onclose = () => { if (p.ch === ch) { p.status = 'away'; p.lastSeen = Date.now(); for (const r of ch.pending.values()) r.reject(new Error('connection closed')); ch.pending.clear(); redraw(); saveLink(link); } };
  /* the other side stopped answering on this connection: close it and connect again */
  ch.stall = () => { if (p.ch !== ch) return; console.warn('Libi link: no answer for a minute; connecting again'); dropPeer(link, dev, true); p.status = 'connecting'; redraw(); retry(link, dev); };
  dc.onmessage = e => {
    ch.lastIn = Date.now();
    if (typeof e.data === 'string') {
      let o; try { o = JSON.parse(e.data); } catch { return; }
      if (o && o.t === 's') { const n = +o.n; if (!(n >= 0 && n <= S.IMPORT_LIM.fileHard * 1.05)) { dc.close(); return; } ch.inStream = { k: o.k, n, buf: new Uint8Array(n), at: 0 }; if (!n) endStream(link, dev, p, ch); return; }
      handle(link, dev, p, ch, o);
    } else {
      const s = ch.inStream; if (!s) return; const u = new Uint8Array(e.data);
      if (s.at + u.length > s.n) { dc.close(); return; }
      s.buf.set(u, s.at); s.at += u.length;
      if (s.k === 'b' && s.n > 262144) { p.xfer = { dir: 'in', at: s.at, n: s.n }; if (st.fetch && st.fetch.ch === ch) st.fetch.tick(s.at, s.n); redrawSoon(); }
      if (s.at === s.n) { if (p.xfer && p.xfer.dir === 'in') p.xfer = null; endStream(link, dev, p, ch); }
    }
  };
}
function endStream(link, dev, p, ch) {
  const s = ch.inStream; ch.inStream = null;
  if (s.k === 'j') { let o; try { o = JSON.parse(dec.decode(s.buf)); } catch { return; } handle(link, dev, p, ch, o); }
  else { const w = ch.waiters.shift(); if (w) w(s.buf); else ch.blobs.push(s.buf); }
}
const nextBlob = (ch, ms = 600000) => (ch.blobs.length ? Promise.resolve(ch.blobs.shift()) : new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timed out')), ms); ch.waiters.push(b => { clearTimeout(t); res(b); }); }));
async function drain(dc) { while (dc.readyState === 'open' && dc.bufferedAmount > HIGH_WATER) await new Promise(r => { const f = () => { dc.removeEventListener('bufferedamountlow', f); r(); }; dc.addEventListener('bufferedamountlow', f); setTimeout(f, 2000); }); if (dc.readyState !== 'open') throw new Error('connection closed'); }
function send(ch, o, blobs = []) {   /* messages and their files go out one after another, never interleaved */
  ch.queue = ch.queue.then(async () => {
    const dc = ch.dc; if (dc.readyState !== 'open') throw new Error('connection closed');
    const s = JSON.stringify(o);
    if (s.length < 60000) dc.send(s); else await sendBytes(dc, 'j', enc.encode(s));
    for (const b of blobs) await sendBytes(dc, 'b', await bytesOf(b), ch.peer);
    if (ch.peer && ch.peer.xfer && ch.peer.xfer.dir === 'out') { ch.peer.xfer = null; redrawSoon(); }
  });
  ch.queue.catch(() => {});
  return ch.queue;
}
async function sendBytes(dc, k, u8, p) { const step = dc.label === 'relay' ? 512 * 1024 : CHUNK; dc.send(JSON.stringify({ t: 's', k, n: u8.length })); for (let i = 0; i < u8.length; i += step) { await drain(dc); dc.send(u8.subarray(i, i + step)); if (p && k === 'b' && u8.length > 262144) { p.xfer = { dir: 'out', at: Math.min(u8.length, i + step), n: u8.length }; redrawSoon(); } } }
/* v14.19: a request that hears nothing back for a minute (counted once our own part has been sent; anything arriving on the
   connection counts as hearing back, so a long file coming in is fine) gives up and starts a fresh connection, instead of leaving
   "bringing your libraries into step…" waiting for up to 15 minutes on one lost message */
const SILENCE_MS = 60000;
function request(ch, o, blobs) { const rq = ch.seq++; let sent = 0, dog = 0;
  const pr = new Promise((resolve, reject) => { ch.pending.set(rq, { resolve: v => { clearInterval(dog); resolve(v); }, reject: e => { clearInterval(dog); reject(e); } });
    setTimeout(() => { if (ch.pending.has(rq)) ch.pending.get(rq).reject(new Error('no answer')), ch.pending.delete(rq); }, 900000);
    dog = setInterval(() => { if (!ch.pending.has(rq)) { clearInterval(dog); return; } if (!sent || Date.now() - Math.max(sent, ch.lastIn || 0) < SILENCE_MS) return;
      const r = ch.pending.get(rq); ch.pending.delete(rq); r.reject(new Error('no answer')); if (ch.stall) ch.stall(); }, 5000); });
  send(ch, { ...o, rq }, blobs).then(() => { sent = Date.now(); }, e => { const r = ch.pending.get(rq); if (r) { ch.pending.delete(rq); r.reject(e); } }); return pr; }
function reply(ch, rq, o) { if (rq) send(ch, { ...o, re: rq }); }

/* ---------- what each side does with a message ---------- */
async function handle(link, dev, p, ch, o) {
  if (!o || typeof o.t !== 'string') return;
  if (o.re && ch.pending.has(o.re) && o.t !== 'put') { const r = ch.pending.get(o.re); ch.pending.delete(o.re); r.resolve(o); return; }
  try {
    if (o.t === 'poke') { if (DEVICE < dev) schedule(link, dev, p, 300); else send(ch, { t: 'poke' }); }
    else if (o.t === 'man') reply(ch, o.rq, { t: 'man', ...manifest() });
    else if (o.t === 'put') { const r = await receive(ch, o, p); if (p.plan && (o.files !== null || o.lite) && !o.re) { p.plan.done++; redrawSoon(); } if (o.re && ch.pending.has(o.re)) { const w = ch.pending.get(o.re); ch.pending.delete(o.re); w.resolve(r); } else reply(ch, o.rq, { t: 'ok', r }); }
    else if (o.t === 'get') { const a = S.lib.assets.find(x => x.id === o.id); if (!a) reply(ch, o.rq, { t: 'ok', r: 'missing' }); else { await sendModel(ch, a, o.files === 'lite' ? 'lite' : !!o.files, { re: o.rq, strict: !!o.strict });
        if (o.files === 'lite' && p.out) p.out.done++; else if (o.files === true && p.outFill) { p.outFill.done++; p.outFill.sent += S.cleanNum(a.size) || 0; if (p.outFill.done >= p.outFill.total) p.outFill = null; } redrawSoon(); } }
    else if (o.t === 'plan') { const tot = Math.max(0, Math.min(100000, S.cleanNum(o.total) || 0)), out = Math.max(0, Math.min(100000, S.cleanNum(o.out) || 0)); p.plan = tot ? { total: tot, done: 0 } : null; p.out = out ? { total: out, done: 0 } : null; redrawSoon(); }
    else if (o.t === 'fill') { const tot = Math.max(0, Math.min(100000, S.cleanNum(o.total) || 0)); p.outFill = tot ? { total: tot, done: 0, bytes: Math.max(0, S.cleanNum(o.bytes) || 0), sent: 0 } : null; redrawSoon(); }
    else if (o.t === 'del') { const ids = (Array.isArray(o.ids) ? o.ids : []).filter(safeId), list = S.lib.assets.filter(a => ids.includes(a.id)); if (list.length) { await applying(() => S.removeAssets(list)); S.renderLibrary(); } reply(ch, o.rq, { t: 'ok' }); }
    else if (o.t === 'cols') { await applyCols(o); reply(ch, o.rq, { t: 'ok' }); }
    else if (o.t === 'oc') { const a = S.lib.assets.find(x => x.id === o.id); if (a) { const oc = S.cleanNum(o.oc), lo = S.cleanNum(o.lo); if (oc > (a.openCount || 0) || lo > (a.lastOpenedAt || 0)) { a.openCount = Math.max(a.openCount || 0, oc); a.lastOpenedAt = Math.max(a.lastOpenedAt || 0, lo) || undefined; await applying(() => S.db.put('assets', a)); } } }
    else if (o.t === 'done') { p.plan = null; p.out = null; p.xfer = null; if (myMode() === 'all') setTimeout(fillIn, 500); p.lastStats = typeof o.stats === 'string' ? o.stats.slice(0, 80) : ''; p.status = 'connected'; p.lastSeen = Date.now(); redraw(); if (o.arrived > 0) { X.toast(`${o.arrived} ${o.arrived === 1 ? 'model' : 'models'} arrived from ${p.name}.`, 'info', 5000); S.renderLibrary(); } }
  } catch (e) { X.logErr('link ' + o.t, e); if (o.rq) reply(ch, o.rq, { t: 'ok', r: 'failed' }); }
}
function manifest() {
  const assets = eligible().map(a => ({ id: a.id, rec: recOf(a), oc: a.openCount || 0, lo: a.lastOpenedAt || 0 }));
  return { assets, cols: S.lib.cols.filter(c => safeId(c.id)).map(colOf), mode: myMode() };
}
async function applyCols(o) {
  const lib = S.lib; let ch = false;
  for (const c of Array.isArray(o.put) ? o.put.slice(0, 5000) : []) { const id = safeId(c && c.id); if (!id) continue; const rec = cleanCol(c, id); await applying(() => S.db.put('collections', rec)); const k = lib.cols.findIndex(x => x.id === id); if (k >= 0) lib.cols[k] = rec; else lib.cols.push(rec); ch = true; }
  const del = (Array.isArray(o.del) ? o.del : []).filter(safeId);
  if (del.length) { await applying(() => S.db.delMany(del.map(id => ['collections', id]))); lib.cols = lib.cols.filter(c => !del.includes(c.id)); lib.assets.forEach(a => { if (a.collectionIds) a.collectionIds = a.collectionIds.filter(x => !del.includes(x)); }); ch = true; }
  if (ch) { lib.cols.sort((p, q) => p.createdAt - q.createdAt); S.renderLibrary(); }
}
/* send one model: its details, and (files = true) its original files, pictures and edited textures, or ('lite') its details and
   pictures only, for a device that brings files over when a model is opened. A model whose files aren't here goes as 'lite'. */
async function sendModel(ch, a, files, extra = {}) {
  const { strict, ...ex } = extra;
  const head = { t: 'put', id: a.id, rec: recOf(a), oc: a.openCount || 0, lo: a.lastOpenedAt || 0, files: null, ...ex }, blobs = [];
  if (files) {
    const b = files === true ? await S.db.get('blobs', a.id) : null;
    if (files === true && (!b || !Array.isArray(b.files))) { if (strict || !a.away) { if (ex.re) send(ch, { t: 'ok', r: 'missing', re: ex.re }); return { r: 'missing' }; } files = 'lite'; }
    if (files === true) { head.files = b.files.map(f => ({ name: S.cleanStr(f.name, 300), type: S.cleanStr(f.type || '', 100), size: sizeOf(f.data) })); blobs.push(...b.files.map(f => f.data)); }
    else { head.lite = true; head.from = a.away || deviceName(); }
    const t = await S.db.get('thumbs', a.id); head.thumbs = [];
    if (t) for (const k of S.VIEW_KEYS) { const d = t[k] instanceof Blob ? t[k] : t[k] && t[k].data; if (d) { head.thumbs.push({ view: k, type: t[k].type || 'image/webp', size: sizeOf(d) }); blobs.push(d); } }
    head.extras = [];
    if (files === true) { const x = await S.db.get('extras', a.id); if (x && Array.isArray(x.items)) for (const it of x.items) { const { data, ...meta } = it; if (data) { head.extras.push({ meta: S.cleanItem(meta), size: sizeOf(data) }); blobs.push(data); } } }
  }
  if (ex.re) await send(ch, head, blobs); else return request(ch, head, blobs);
}
/* receive one model; everything is treated as untrusted */
async function receive(ch, o, p) {
  const lite = o.lite === true, id = safeId(o.id), files = Array.isArray(o.files) ? o.files : lite ? [] : null, thumbs = files && Array.isArray(o.thumbs) ? o.thumbs.slice(0, 8) : [], extras = files && !lite && Array.isArray(o.extras) ? o.extras.slice(0, 5000) : [];
  const nBlobs = files ? files.length + thumbs.length + extras.length : 0;
  const total = files ? [...files, ...thumbs, ...extras].reduce((s, f) => s + (S.cleanNum(f && f.size) || 0), 0) : 0;
  const bad = !id || (files && ((!lite && !files.length) || files.length > 5000 || files.some(f => !(S.cleanNum(f.size) >= 0) || f.size > S.IMPORT_LIM.fileHard)) || total > S.IMPORT_LIM.fileHard * 2);
  /* claim this model's files in the stream now, before anything is awaited: models arriving back to back must not take each other's files */
  const claims = []; for (let i = 0; i < nBlobs; i++) claims.push(nextBlob(ch));
  let room = true;
  if (!bad && files) { try { const e = await navigator.storage.estimate(); if (e && e.quota && e.quota - e.usage < total * 1.3 + 50e6) room = false; } catch {} }
  const got = []; for (const c of claims) got.push(await c);   // always read them, so the stream stays in order
  if (bad) return 'refused';
  if (!room) return 'space';
  const r = S.sanitizeAsset({ ...(o.rec || {}), id }); if (!r) return 'refused';
  const have = S.lib.assets.find(a => a.id === id);
  r.openCount = Math.max(S.cleanNum(o.oc) || 0, have ? have.openCount || 0 : 0); r.lastOpenedAt = Math.max(S.cleanNum(o.lo) || 0, have ? have.lastOpenedAt || 0 : 0) || undefined;
  const colIds = new Set(S.lib.cols.map(c => c.id)); r.collectionIds = r.collectionIds.filter(c => colIds.has(c));
  const rows = [['assets', r]];
  let haveFiles = lite && !!(await S.db.get('blobs', id));
  const staleFiles = haveFiles && have && fileSig(have) !== fileSig(r);   // v14.16: a new version came as a picture: the files here are the old version's
  if (staleFiles) haveFiles = false;
  if (lite) { if (haveFiles) delete r.away; else r.away = S.cleanStr(o.from, 40).replace(/[^\p{L}\p{N} ._()'-]/gu, '') || (p && p.name) || 'another device'; }
  if (files && !lite) delete r.away;
  if (files) {
    for (let i = 0; i < files.length; i++) if (got[i].length !== S.cleanNum(files[i].size)) return 'refused';
    if (!lite) rows.push(['blobs', { id, files: files.map((f, i) => ({ name: S.cleanStr(f.name, 300) || 'file', type: S.cleanStr(f.type || '', 100), data: got[i].buffer.slice(got[i].byteOffset, got[i].byteOffset + got[i].byteLength) })) }]);
    if (have && have.away && !lite) delete have.away;
    const th = { id }; let k = files.length, nth = 0;
    for (const t of thumbs) { const b = got[k++]; if (S.VIEW_KEYS.includes(t.view) && b.length && b.length < 8e6) { th[t.view] = { type: S.BK_THUMB_TYPES.includes(t.type) ? t.type : 'image/webp', data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; nth++; } }
    if (nth) rows.push(['thumbs', th]);
    const items = []; for (const x of extras) { const b = got[k++]; items.push({ ...S.cleanItem(x.meta || {}), data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }); }
    if (items.length) rows.push(['extras', { id, items }]);
  } else if (!have) return 'missing';
  if (have && (!files || lite)) for (const k2 of Object.keys(have)) if (r[k2] === undefined && !S.BK_ASSET_FIELDS.includes(k2) && !(k2 === 'away' && (haveFiles || (files && !lite)))) r[k2] = have[k2];
  const ok = await applying(() => S.db.putMany(rows)); if (ok === false) return 'space';
  if (staleFiles) await applying(() => S.db.delMany([['blobs', id], ['extras', id]]));
  const th = rows.find(x => x[0] === 'thumbs'); if (th) S.registerThumbs(th[1]);
  const k3 = S.lib.assets.findIndex(a => a.id === id); if (k3 >= 0) S.lib.assets[k3] = r; else { S.lib.assets.push(r); try { S.newIds().add(id); } catch {} }
  libSoon(); return 'ok';
}

/* ---------- the leading device compares and decides ---------- */
function schedule(link, dev, p, ms = 4000) { clearTimeout(p.syncTimer); p.syncTimer = setTimeout(() => leaderSync(link, dev, p), ms); }
async function leaderSync(link, dev, p) {
  const ch = p.ch; if (!ch || ch.dc.readyState !== 'open') return;
  if (ch.busy) { ch.again = true; return; }
  ch.busy = true; p.status = 'syncing'; p.progress = ''; redraw();
  const stats = { sent: 0, got: 0, gone: 0, space: 0, skipped: 0 }, state = p.state || (p.state = { assets: {}, cols: {} });
  try {
    const man = await request(ch, { t: 'man' }); p.mode = man.mode === 'opened' ? 'opened' : 'all';
    /* collections */
    const lib = S.lib, Lc = new Map(lib.cols.filter(c => safeId(c.id)).map(c => [c.id, c])), Rc = new Map();
    for (const c of Array.isArray(man.cols) ? man.cols.slice(0, 5000) : []) { const id = safeId(c && c.id); if (id) Rc.set(id, cleanCol(c, id)); }
    const cPut = [], cDel = [], takeC = [], dropC = [];
    for (const id of new Set([...Lc.keys(), ...Rc.keys()])) {
      const L = Lc.get(id), R = Rc.get(id), Sh = state.cols[id], Lh = L && colHash(L), Rh = R && colHash(R);
      if (L && R) { if (Lh === Rh) state.cols[id] = Lh; else if (Lh === Sh) { takeC.push(R); state.cols[id] = Rh; } else { cPut.push(colOf(L)); state.cols[id] = Lh; } }
      else if (L) { if (Sh && Lh === Sh) { dropC.push(id); delete state.cols[id]; } else { cPut.push(colOf(L)); state.cols[id] = Lh; } }
      else { if (Sh && Rh === Sh) { cDel.push(id); delete state.cols[id]; } else { takeC.push(R); state.cols[id] = Rh; } }
    }
    if (takeC.length || dropC.length) await applyCols({ put: takeC, del: dropC });
    if (cPut.length || cDel.length) await request(ch, { t: 'cols', put: cPut, del: cDel });
    /* models */
    const local = new Map(eligible().map(a => [a.id, a])), remote = new Map();
    for (const m of Array.isArray(man.assets) ? man.assets.slice(0, 100000) : []) { const id = safeId(m && m.id); if (id && m.rec) remote.set(id, m); }
    /* newest first (the Library's order), so what's on screen arrives first */
    const when = id => { const L = local.get(id), R = remote.get(id); return (L && L.importedAt) || (R && R.rec && S.cleanNum(R.rec.importedAt)) || 0; };
    const ids = [...new Set([...local.keys(), ...remote.keys()])].sort((x, y) => when(y) - when(x)); let i = 0;
    { let toThem = 0, fromThem = 0; for (const id of ids) { const L = local.get(id), R = remote.get(id), Sh = state.assets[id];
        if (L && !R && !(Sh && hashOf(L) === Sh)) toThem++; else if (R && !L && !(Sh && hashOf({ ...R.rec, id }) === Sh)) fromThem++; }
      p.plan = toThem + fromThem ? { total: toThem + fromThem, done: 0, toThem, fromThem } : null; if (toThem || fromThem) send(ch, { t: 'plan', total: toThem, out: fromThem }); redraw(); }   /* v14.38: 'out' lets the other side show what it is sending */
    /* v14.38: a model new to the other side goes first as its pictures and details ('lite'): the Library there fills in within
       seconds. A device that keeps every file then brings the files over (fillIn), several at a time. */
    const NEW = 'lite';
    await pool(ids, 4, async id => {
      if (++i % 3 === 0) { p.progress = `${i} / ${ids.length}`; redrawSoon(); }
      const L = local.get(id), R = remote.get(id), Sh = state.assets[id];
      const Lh = L && hashOf(L), Rh = R && hashOf({ ...R.rec, id });
      if (L && R) {
        if ((R.oc || 0) > (L.openCount || 0) || (R.lo || 0) > (L.lastOpenedAt || 0)) { L.openCount = Math.max(L.openCount || 0, S.cleanNum(R.oc)); L.lastOpenedAt = Math.max(L.lastOpenedAt || 0, S.cleanNum(R.lo)) || undefined; await applying(() => S.db.put('assets', L)); }
        if ((L.openCount || 0) > (R.oc || 0) || (L.lastOpenedAt || 0) > (R.lo || 0)) send(ch, { t: 'oc', id, oc: L.openCount || 0, lo: L.lastOpenedAt || 0 });
        if (Lh === Rh) { state.assets[id] = Lh; return; }
        if (Lh === Sh) {   // changed there
          if (fileSig(R.rec) !== fileSig(L)) { const r = await request(ch, { t: 'get', id, files: myMode() === 'opened' ? 'lite' : true }); if (r === 'ok') { state.assets[id] = Rh; stats.got++; } return; }
          const r = await receive(ch, { t: 'put', id, rec: R.rec, oc: R.oc, lo: R.lo, files: null }, p); if (r === 'ok') { state.assets[id] = Rh; stats.got++; } return; }
        if (Rh !== Sh) {   // changed on both: the details here win, tags and collections from both are kept
          const rr = R.rec || {}; L.tags = [...new Set([...(L.tags || []), ...(Array.isArray(rr.tags) ? rr.tags : []).filter(t => typeof t === 'string')])].slice(0, 50);
          const cids = new Set(lib.cols.map(c => c.id)); L.collectionIds = [...new Set([...(L.collectionIds || []), ...(Array.isArray(rr.collectionIds) ? rr.collectionIds : []).filter(c => cids.has(c))])];
          await applying(() => S.db.put('assets', L));
        }
        const res = await sendModel(ch, L, fileSig(L) !== fileSig(R.rec || {}) ? (p.mode === 'opened' ? 'lite' : true) : false); if (res && res.r === 'ok') { state.assets[id] = hashOf(L); stats.sent++; }
      } else if (L) {
        if (Sh && Lh === Sh) { await applying(() => S.removeAssets([L])); delete state.assets[id]; stats.gone++; }   // deleted there
        else { const res = await sendModel(ch, L, NEW); const r = res && res.r; if (p.plan) p.plan.done++; redrawSoon(); if (r === 'ok') { state.assets[id] = Lh; stats.sent++; } else if (r === 'space') stats.space++; else stats.skipped++; }
      } else {
        if (Sh && Rh === Sh) { await request(ch, { t: 'del', ids: [id] }); delete state.assets[id]; stats.gone++; }   // deleted here
        else { const r = await request(ch, { t: 'get', id, files: NEW }); if (p.plan) p.plan.done++; redrawSoon(); if (r === 'ok') { state.assets[id] = Rh; stats.got++; } else if (r === 'space') stats.space++; else stats.skipped++; }
      }
    }, () => ch.dc.readyState === 'open', id => { const L = local.get(id), R = remote.get(id); return L && R && fileSig(L) !== fileSig(R.rec || {}) ? Math.max(S.cleanNum(L.size) || 0, S.cleanNum(R.rec && R.rec.size) || 0) : 0; });   /* lite transfers hold almost nothing */
    for (const id of Object.keys(state.assets)) if (!local.has(id) && !remote.has(id) && !S.lib.assets.some(a => a.id === id)) delete state.assets[id];
    p.lastSeen = Date.now(); await saveLink(link);
    const bits = []; if (stats.sent) bits.push(`${stats.sent} sent`); if (stats.got) bits.push(`${stats.got} received`); if (stats.gone) bits.push(`${stats.gone} removed`); if (stats.space) bits.push(`${stats.space} didn't fit on ${p.name}`); if (stats.skipped) bits.push(`${stats.skipped} skipped`);
    p.lastStats = bits.join(', '); p.stats = stats; p.status = 'connected'; p.progress = ''; p.plan = null; p.xfer = null;
    send(ch, { t: 'done', stats: p.lastStats, arrived: stats.sent });
    if (stats.got || stats.gone) S.renderLibrary();
    if (stats.got) X.toast(`${stats.got} ${stats.got === 1 ? 'model' : 'models'} arrived from ${p.name}.`, 'info', 5000);
    if (stats.space) X.toast(`${stats.space} ${stats.space === 1 ? 'model' : 'models'} didn't fit in ${p.name}'s browser storage.`, 'err', 7000);
  } catch (e) { X.logErr('link sync', e); if (p.status === 'syncing') p.status = ch.dc.readyState === 'open' ? 'connected' : 'away'; }
  finally { ch.busy = false; p.plan = null; redraw(); if (st.fill === null && myMode() === 'all') fillIn(); if (ch.again) { ch.again = false; schedule(link, dev, p, 500); } }
}

/* ---------- files on demand (v14.14) ---------- */
const openPeers = () => { const out = []; for (const link of st.links.values()) for (const p of link.peers.values()) if (p.ch && p.ch.dc.readyState === 'open') out.push(p); return out; };
async function fetchModel(id, progress = () => {}) {
  const a = S.lib.assets.find(x => x.id === id); if (!a) return null;
  const peers = openPeers().sort((x, y) => (x.name === a.away ? -1 : 0) - (y.name === a.away ? -1 : 0));
  if (!peers.length) throw new Error(`its files are on ${a.away || 'another device'}. Open Libi there (same Wi-Fi is best) and try again — it will come across.`);
  for (const p of peers) {
    const ch = p.ch; progress(`Bringing ${a.name} from ${p.name}…`);
    st.fetch = { ch, tick: (at, n) => progress(`Bringing ${a.name} from ${p.name} · ${MB(at)} of ${MB(n)} MB`) };
    try { const r = await request(ch, { t: 'get', id, files: true, strict: true }); if (r === 'ok') { S.renderLibrary(); return S.db.get('blobs', id); } if (r === 'space') throw new Error('there isn\'t enough room in this browser\'s storage for it.'); }
    catch (e) { if (/room in this browser/.test(e.message)) throw e; }
    finally { st.fetch = null; }
  }
  throw new Error(`its files aren't on ${peers.map(p => p.name).join(' or ')} either — open Libi on the device that has them.`);
}
async function fillIn() {   /* a device set to keep everything brings over the files of models it only has the picture of */
  if (st.fill || myMode() !== 'all') return;
  const away = S.lib.assets.filter(a => a.away).sort((x, y) => (y.importedAt || 0) - (x.importedAt || 0)); if (!away.length || !openPeers().length) return;
  st.fill = { done: 0, total: away.length, bytes: away.reduce((n, a) => n + (S.cleanNum(a.size) || 0), 0), got: 0, from: away[0].away }; redraw(); inUI();
  for (const p of openPeers()) send(p.ch, { t: 'fill', total: away.length, bytes: st.fill.bytes });   /* so the other side can show what it is sending */
  try {
    await pool(away, 3, async a => {   /* v14.38: three at a time (was one), so the round trips overlap */
      if (myMode() !== 'all' || !openPeers().length) return;
      try { if (!(await S.db.get('blobs', a.id))) await bring(a); } catch {}
      st.fill.done++; st.fill.got += S.cleanNum(a.size) || 0; redrawSoon(); libSoon();
    }, () => true, a => S.cleanNum(a.size) || 0);
  } finally { st.fill = null; for (const p of openPeers()) send(p.ch, { t: 'fill', total: 0 }); redraw(); libSoon(); }
}
async function bring(a) {   /* one model's files, from whichever linked device has them (the one named on it first) */
  const peers = openPeers().sort((x, y) => (x.name === a.away ? -1 : 0) - (y.name === a.away ? -1 : 0));
  for (const p of peers) { try { const r = await request(p.ch, { t: 'get', id: a.id, files: true, strict: true }); if (r === 'ok' || r === 'space') return r; } catch {} }
  return 'missing';
}
async function rename() {
  const nm = await S.askText('Name this device', ownName() || autoName(), 'e.g. Studio PC, My Pixel', 'Save'); if (nm === null) return;
  const clean = nm.replace(/[^\p{L}\p{N} ._()'-]/gu, '').trim().slice(0, 40);
  try { if (clean && clean !== autoName()) localStorage.setItem('link.name', clean); else localStorage.removeItem('link.name'); } catch {}
  for (const link of st.links.values()) signal(link, { t: 'hello', name: deviceName(), sid: SESSION, re: 1 });
  redraw(); X.toast(`This device is now “${deviceName()}” on your other devices.`, 'info', 4000);
}
function setMode(m) {
  try { localStorage.setItem('link.mode', m); } catch {}
  for (const link of st.links.values()) for (const [dev, p] of link.peers) if (p.ch && p.ch.dc.readyState === 'open') { if (DEVICE < dev) schedule(link, dev, p, 300); else send(p.ch, { t: 'poke' }); }
  if (m === 'all') fillIn(); redraw();
}

/* ---------- life cycle ---------- */
function changed() {
  if (st.applying) return;
  for (const link of st.links.values()) for (const [dev, p] of link.peers) {
    if (!p.ch || p.ch.dc.readyState !== 'open') continue;
    if (DEVICE < dev) schedule(link, dev, p); else { clearTimeout(p.pokeTimer); p.pokeTimer = setTimeout(() => { try { send(p.ch, { t: 'poke' }); } catch {} }, 4000); }
  }
}
function start() {
  if (st.started) return; st.started = true;
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; for (const link of st.links.values()) { if (!link.ws) connect(link); else for (const [dev, p] of link.peers) if (!p.ch || p.ch.dc.readyState !== 'open') signal(link, { t: 'hello', name: deviceName(), sid: SESSION, to: dev }); } });
}
async function resume() { await loadLinks(); if (!st.links.size) return; start(); for (const link of st.links.values()) connect(link); }

export async function mount(ctx) {
  X = ctx; S = ctx.libx;
  await loadLinks();
  return { invite, accept, resume, changed, panel, unlink: (room, dev) => { const l = st.links.get(room); return l && unlink(l, dev); },
    status: () => [...st.links.values()].map(l => ({ room: l.room, saved: l.saved, ws: !!(l.ws && l.ws.readyState === 1), peers: [...l.peers].filter(([, p]) => !p.tentative).map(([d, p]) => ({ dev: d, name: p.name, status: p.status, stats: p.stats || null, busy: !!(p.ch && p.ch.busy) })) })),
    hub, scan, showInvite, parseCode, fetchModel, fillIn, mode: myMode, setMode, name: deviceName, device: DEVICE, inviteUrl: () => (st.invite ? st.invite.url : null), endInvite: () => { closeInvite(); redraw(); }, get applying() { return st.applying > 0; } };
}
