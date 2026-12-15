/* Service worker (v13.3, roadmap Phase 1 · Part 2: fully offline).
   On install it saves every file in precache.json — the app, every loader, worker and feature module, and the three.js engine —
   so every file format and feature works offline from the first visit, not only the ones already used.
   App files: network-first with HTTP revalidation (ETag → 304 when unchanged), falling back to the cache offline.
   Vendored three.js (./vendor/three/…): cache-first; the cache name carries the three.js release, so an upgrade starts a fresh cache.
   Progress is posted to open pages ({ type: 'offline', done, total, failed, ready }); a page can ask for a fresh save with
   { type: 'offline-save' }. */
const APP = 'app-v4', LIB = 'three-r187';
let saving = null;

async function tell(msg) { (await self.clients.matchAll({ includeUncontrolled: true })).forEach(c => c.postMessage(msg)); }

async function saveAll(full = true) {
  let list;
  try { list = await (await fetch('precache.json', { cache: 'no-cache' })).json(); } catch { tell({ type: 'offline', error: 'The offline file list could not be read.' }); return false; }
  const app = await caches.open(APP), lib = await caches.open(LIB);
  const todo = [...list.app.map(f => [app, f, true]), ...(full ? list.lib.map(f => [lib, f, false]) : [])], total = todo.length;
  let done = 0, failed = 0, last = 0;
  const one = async ([c, f, refresh]) => {
    try {
      if (!refresh && await c.match(f)) return;                       /* engine files never change within a release */
      const r = await fetch(f, { cache: refresh ? 'no-cache' : 'default' });
      if (r.ok) await c.put(f, r); else failed++;
    } catch { failed++; }
    finally { done++; const now = Date.now(); if (now - last > 250 || done === total) { last = now; tell({ type: 'offline', done, total, failed }); } }
  };
  const queue = todo.slice(); await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));   /* 4 at a time */
  await app.put('offline-state.json', new Response(JSON.stringify({ version: list.version, files: list.files, bytes: list.bytes, failed, savedAt: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
  tell({ type: 'offline', done, total, failed, ready: failed === 0 });
  return failed === 0;
}
const saveOnce = full => saving || (saving = saveAll(full).finally(() => { saving = null; }));
/* with the phone's data saver on, only the small app files are saved automatically; Settings → "Save for offline now" saves the rest */
const dataSaver = () => !!(self.navigator && self.navigator.connection && self.navigator.connection.saveData);

self.addEventListener('install', e => { e.waitUntil(saveOnce(!dataSaver()).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== LIB).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', e => { if (e.data && e.data.type === 'offline-save') e.waitUntil(saveOnce(true)); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url); if (u.origin !== location.origin) return;
  if (u.pathname.includes('/vendor/')) {
    e.respondWith(caches.open(LIB).then(async c => { const hit = await c.match(req, { ignoreSearch: true }); if (hit) return hit; const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; }));
  } else {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok && !u.search) { const cp = r.clone(); caches.open(APP).then(c => c.put(req, cp)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(h => h || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
  }
});
