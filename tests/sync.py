"""v14.11 (Phase 4 · Part 2) Sync folder: two computers sharing one cloud folder — sending, receiving, edits, conflicts,
collections, files still arriving, hostile folder content, deletions, permission withdrawn, stop."""
# --- paths and browser (set by tests/run.sh on GitHub; the defaults are the original development machine) ---
import os as _os
FIX = _os.environ.get('LIBI_FIX', '/home/claude/work/diag').rstrip('/') + '/'
ROOT_DIR = _os.environ.get('LIBI_ROOT', '/home/claude/viewer')
CHANNEL = _os.environ.get('LIBI_CHANNEL') or None
# on slower machines (GitHub's runners) fixed waits are scaled, and pressing Start waits until Libi says it is ready
import playwright.async_api as _pa
_TS = float(_os.environ.get('LIBI_TIME_SCALE', '1'))
if not getattr(_pa.Page, '_libi_patched', False):
    _wt, _ev = _pa.Page.wait_for_timeout, _pa.Page.evaluate
    async def _wait(self, ms): return await _wt(self, ms * _TS)
    async def _evaluate(self, expression, *a, **k):
        r = await _ev(self, expression, *a, **k)
        if isinstance(expression, str) and 'lbStart' in expression and 'click()' in expression:
            for _ in range(180):   # polled from the test side: Libi's security policy (rightly) blocks in-page string evaluation
                try:
                    if await _ev(self, "window.__libiReady === true || !!document.querySelector('.modal')"): break
                except Exception: pass
                await _wt(self, 250)
        return r
    _pa.Page.wait_for_timeout, _pa.Page.evaluate, _pa.Page._libi_patched = _wait, _evaluate, True
    _goto = _pa.Page.goto
    async def _goto2(self, url, **k):   # wait for the document, not every last download; retry once if a load stalls
        k.setdefault('timeout', 60000); k.setdefault('wait_until', 'domcontentloaded')
        try: return await _goto(self, url, **k)
        except Exception as e:
            if 'Timeout' not in type(e).__name__: raise
            return await _goto(self, url, **k)
    _pa.Page.goto = _goto2

async def import_and_wait(pg, files, limit=120):
    """import through the file picker and wait until Libi has finished (model added and opened, or a problem reported)"""
    before = await pg.evaluate("(() => { const t = document.querySelector('.toast'); return [window.__viewer ? window.__viewer.lib.assets.length : 0, t ? t.textContent : ''] })()")
    await pg.set_input_files('#fileInput', files)
    probe = """([n, t]) => { const tt = document.querySelector('.toast'), txt = tt ? tt.textContent : '';
        const done = (window.__viewer && window.__viewer.lib.assets.length > n) || (txt !== t && /Import problem|Import cancelled|No supported|already running/.test(txt));
        return done && !document.getElementById('loading').classList.contains('show'); }"""
    for _ in range(limit * 4):   # polled from the test side (see above)
        try:
            if await pg.evaluate(probe, before): break
        except Exception: pass
        await _wt(pg, 250)
    await pg.wait_for_timeout(800)
import asyncio, sys, base64, time, json
from playwright.async_api import async_playwright
IMP = FIX + 'imp/'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")

# ---- a pretend cloud folder shared by two "computers" (two browser profiles), with the same calls Chrome's folder handles have ----
FS = {'dirs': {'/OneDrive'}, 'files': {}}
def fsop(source, op, path, arg=None):
    d, f = FS['dirs'], FS['files']
    par = path.rsplit('/', 1)[0]
    if op == 'dir':
        if path in d: return 'ok'
        if path in f: return 'tm'
        if not arg: return 'nf'
        d.add(path); return 'ok'
    if op == 'fh':
        if path in f: return 'ok'
        if path in d: return 'tm'
        if not arg: return 'nf'
        f[path] = (b'', time.time() * 1000); return 'ok'
    if op == 'ls':
        out = [[p[len(path) + 1:], 'd'] for p in d if p.rsplit('/', 1)[0] == path] + [[p[len(path) + 1:], 'f'] for p in f if p.rsplit('/', 1)[0] == path]
        return out
    if op == 'get':
        if path not in f: return None
        return {'b': base64.b64encode(f[path][0]).decode(), 'm': f[path][1]}
    if op == 'put':
        f[path] = (base64.b64decode(arg), time.time() * 1000); return 'ok'
    if op == 'rm':
        if path in f: del f[path]; return 'ok'
        if path not in d: return 'nf'
        kids = [p for p in list(d) + list(f) if p.startswith(path + '/')]
        if kids and not arg: return 'ne'
        for p in kids: d.discard(p); f.pop(p, None)
        d.discard(path); return 'ok'
FAKE = r"""
(() => {
  const nf = () => new DOMException('not found', 'NotFoundError'), tm = () => new DOMException('type', 'TypeMismatchError');
  const b64 = async blob => { const u = new Uint8Array(await new Blob([blob]).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const mkFile = p => ({ kind: 'file', name: p.split('/').pop(), _p: p,
    async getFile() { const r = await window.__fsop('get', p); if (!r) throw nf(); const s = atob(r.b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new File([u], this.name, { lastModified: r.m }); },
    async createWritable() { const parts = []; return { async write(d) { parts.push(d); }, async close() { await window.__fsop('put', p, await b64(new Blob(parts))); }, async abort() {} }; } });
  const mkDir = p => ({ kind: 'directory', name: p.split('/').pop(), _p: p,
    async getDirectoryHandle(n, o = {}) { const r = await window.__fsop('dir', p + '/' + n, !!o.create); if (r === 'nf') throw nf(); if (r === 'tm') throw tm(); return mkDir(p + '/' + n); },
    async getFileHandle(n, o = {}) { const r = await window.__fsop('fh', p + '/' + n, !!o.create); if (r === 'nf') throw nf(); if (r === 'tm') throw tm(); return mkFile(p + '/' + n); },
    async *entries() { for (const [n, k] of await window.__fsop('ls', p)) yield [n, k === 'd' ? mkDir(p + '/' + n) : mkFile(p + '/' + n)]; },
    async removeEntry(n, o = {}) { const r = await window.__fsop('rm', p + '/' + n, !!o.recursive); if (r === 'nf') throw nf(); if (r === 'ne') throw new DOMException('not empty', 'InvalidModificationError'); },
    async queryPermission() { return window.__fsPerm || 'granted'; }, async requestPermission() { return window.__fsPerm || 'granted'; },
    async isSameEntry(o) { return !!o && o._p === p; } });
  window.__fakeFolder = p => mkDir(p);
})();
"""
LIB = '/OneDrive/Libi Library'
def models(): return sorted(p.rsplit('/', 1)[1] for p in FS['dirs'] if p.rsplit('/', 1)[0] == LIB + '/models')

async def start(pg):
    await pg.goto('http://localhost:8765/?v=sy'); await pg.wait_for_timeout(1200)
    await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)

async def connect(pg):
    return await pg.evaluate("(async () => { const api = await window.__viewer.feature('sync'); await api.useHandle(window.__fakeFolder('/OneDrive')); return api.status(); })()")
async def sync(pg):
    return await pg.evaluate("(async () => { const api = await window.__viewer.feature('sync'); for (let i = 0; i < 400 && api.status().running; i++) await new Promise(r => setTimeout(r, 50)); await api.run('test'); for (let i = 0; i < 400 && api.status().running; i++) await new Promise(r => setTimeout(r, 50)); return api.status(); })()")
async def assets(pg):
    return await pg.evaluate("window.__viewer.lib.assets.map(a => ({ id: a.id, name: a.name, tags: a.tags || [], col: a.collectionIds || [], notesHtml: a.notesHtml || '', openCount: a.openCount || 0 }))")
async def edit(pg, aid, js):
    await pg.evaluate("([id, js]) => { const a = window.__viewer.lib.assets.find(x => x.id === id); (new Function('a', js))(a); return window.__viewer.lt.put(a); }", [aid, js])

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        pcs = []
        for name in ('A', 'B'):
            ctx = await b.new_context(viewport={'width': 1366, 'height': 800})
            await ctx.expose_binding('__fsop', fsop); await ctx.add_init_script(FAKE)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e, errs=errs: errs.append(str(e)[:200]))
            await start(pg); pcs.append((ctx, pg, errs))
        (cA, A, eA), (cB, B, eB) = pcs

        # zero cost when not set up
        loaded = await A.evaluate("performance.getEntriesByType('resource').some(r => /features\\/sync\\.js/.test(r.name))")
        ok('sync code is not loaded until a folder is set up', not loaded)
        await A.evaluate("document.getElementById('setBtn').click()")
        await A.wait_for_timeout(500)
        ui = await A.evaluate("(() => { const t = [...document.querySelectorAll('.modal h3, .modal .sec, .modal h4')].map(x => x.textContent); return { t, box: !!document.getElementById('syncBox'), choose: !!document.getElementById('syncChoose'), erase: !!document.getElementById('eraseAll') }; })()")
        if ui['box']:
            ok('Settings shows Sync folder in Library, and a Data & privacy section with Storage and Erase', ui['choose'] and ui['erase'] and any('Data & privacy' in x for x in ui['t']), ui['t'])
            loaded = await A.evaluate("performance.getEntriesByType('resource').some(r => /features\\/sync\\.js/.test(r.name))")
            ok('opening Settings does not load the sync code either', not loaded)
            await A.keyboard.press('Escape'); await A.wait_for_timeout(300)
        else: ok('Settings shows the Sync folder section', False, ui)

        # A imports a model and connects; the folder gets the model
        await import_and_wait(A, [FIX + 'bad/duck.glb']); await A.wait_for_timeout(1500)
        la = await assets(A); duck = [a for a in la if 'duck' in a['name'].lower()]
        ok('A: model imported', len(duck) == 1, [a['name'] for a in la]); did = duck[0]['id'] if duck else ''
        st = await connect(A)
        ok('A: connected and synced', st['status'] == 'ok' and st['stats']['up'] >= 1, st)
        files = [k for k in FS['files'] if k.startswith(f'{LIB}/models/{did}/')]
        ok('the folder holds the record, the original file and the pictures', any(k.endswith('/record.json') for k in files) and any('/files/' in k for k in files) and any('/thumbs/' in k for k in files), [k.split(did)[1] for k in files])
        ok('a README explains the folder', f'{LIB}/README.txt' in FS['files'])
        ok('the sample model is not sent', all('Torus' not in json.loads(FS['files'][k][0]).get('rec', {}).get('name', '') for k in FS['files'] if k.endswith('record.json')))

        # B connects to the same folder and receives it
        st = await connect(B)
        lb = await assets(B)
        ok('B: receives the model from the folder', st['status'] == 'ok' and any(a['id'] == did for a in lb), st)
        blob = await B.evaluate("(async id => { const b = await window.__viewer.lt.blob(id); const t = await window.__viewer.lt.thumbs(id); return [b && b.files.length, b && b.files[0].data.byteLength, !!(t && (t.hero || t.front))]; })(" + json.dumps(did) + ")")
        size = len(open(FIX + 'bad/duck.glb', 'rb').read())
        ok('B: the model file arrived complete, with its pictures', blob[0] == 1 and blob[1] == size and blob[2], blob)
        st = await sync(B); ok('B: a second sync changes nothing', st['stats'] and not st['stats']['up'] and not st['stats']['down'], st['stats'])
        st = await sync(A); ok('A: and neither does a sync on A', st['stats'] and not st['stats']['up'] and not st['stats']['down'], st['stats'])

        # edits travel
        await edit(B, did, "a.tags = ['shared']; a.name = 'Duck (from B)'")
        await sync(B); st = await sync(A); la = await assets(A); d = next(a for a in la if a['id'] == did)
        ok('an edit on B reaches A', d['name'] == 'Duck (from B)' and 'shared' in d['tags'], d)
        # opening a model is not an edit
        await edit(A, did, "a.openCount = (a.openCount || 0) + 5; a.lastOpenedAt = Date.now()")
        st = await sync(A); ok('opening a model does not count as a change', not st['stats']['up'], st['stats'])
        # both changed: this computer's details win, tags from both are kept
        await edit(A, did, "a.tags = [...a.tags, 'fromA']; a.name = 'Name A'")
        await edit(B, did, "a.tags = [...a.tags, 'fromB']; a.name = 'Name B'")
        await sync(A); await sync(B); await sync(A)
        da = next(a for a in await assets(A) if a['id'] == did); db_ = next(a for a in await assets(B) if a['id'] == did)
        ok('a change on both computers ends the same on both, keeping the tags from each', da['name'] == db_['name'] and {'fromA', 'fromB'} <= set(da['tags']) and set(da['tags']) == set(db_['tags']), (da, db_))

        # collections
        await A.evaluate("window.__viewer.lt.putCol({ id: 'colsync1', name: 'Shared set', createdAt: Date.now() })")
        await edit(A, did, "a.collectionIds = ['colsync1']")
        await sync(A); await sync(B)
        cols = await B.evaluate("window.__viewer.lt.cols().map(c => c.name)"); db_ = next(a for a in await assets(B) if a['id'] == did)
        ok('a collection and its models reach B', 'Shared set' in cols and 'colsync1' in db_['col'], (cols, db_['col']))

        # a copy made by a cloud app when two computers wrote at once is merged and tidied away
        rp = f'{LIB}/models/{did}/record.json'; rec = json.loads(FS['files'][rp][0]); cp = json.loads(json.dumps(rec)); cp['rec']['tags'] = ['conflict-tag']; cp['savedAt'] = rec['savedAt'] - 1000
        FS['files'][f'{LIB}/models/{did}/record (1).json'] = (json.dumps(cp).encode(), time.time() * 1000)
        await sync(A); da = next(a for a in await assets(A) if a['id'] == did)
        ok('a cloud app\'s conflicted copy is merged (its tags kept) and removed', 'conflict-tag' in da['tags'] and f'{LIB}/models/{did}/record (1).json' not in FS['files'], da['tags'])

        # a model still arriving is waited for, then used
        pid = 'partialmodel01'; glb = open(FIX + 'bad/duck.glb', 'rb').read()
        prec = {'format': 'libi-sync-record', 'v': 1, 'id': pid, 'savedAt': int(time.time() * 1000), 'rec': {'id': pid, 'name': 'Arriving', 'ext': 'glb', 'mainName': 'arriving.glb', 'size': len(glb), 'importedAt': 1}, 'files': [{'name': 'arriving.glb', 'file': 'arriving.glb', 'size': len(glb)}], 'thumbs': [], 'extras': []}
        for dd in (f'{LIB}/models/{pid}', f'{LIB}/models/{pid}/files'): FS['dirs'].add(dd)
        FS['files'][f'{LIB}/models/{pid}/record.json'] = (json.dumps(prec).encode(), time.time() * 1000)
        FS['files'][f'{LIB}/models/{pid}/files/arriving.glb'] = (glb[:1000], time.time() * 1000)
        st = await sync(B); lb = await assets(B)
        ok('a model whose files are still arriving is not used yet', not any(a['id'] == pid for a in lb) and st['stats']['waiting'] >= 1, st['stats'])
        FS['files'][f'{LIB}/models/{pid}/files/arriving.glb'] = (glb, time.time() * 1000)
        await sync(B); lb = await assets(B)
        ok('once complete it appears', any(a['id'] == pid for a in lb))

        # hostile folder content
        hid = 'hostilemodel01'
        hrec = {'format': 'libi-sync-record', 'v': 1, 'id': hid, 'savedAt': 1, 'rec': {'id': hid, 'name': 'X' * 5000, 'ext': 'glb', 'notesHtml': '<img src=x onerror="window.__pwned=1"><b>ok</b>', 'tags': ['t'] * 500}, 'files': [{'name': 'a.glb', 'file': '../../evil.glb', 'size': 10}]}
        FS['dirs'].update({f'{LIB}/models/{hid}', f'{LIB}/models/{hid}/files'}); FS['files'][f'{LIB}/models/{hid}/record.json'] = (json.dumps(hrec).encode(), 1)
        h2 = 'hostilemodel02'; h2rec = json.loads(json.dumps(hrec)); h2rec['id'] = h2rec['rec']['id'] = h2; h2rec['files'] = [{'name': 'a.glb', 'file': 'a.glb', 'size': 10}]
        FS['dirs'].update({f'{LIB}/models/{h2}', f'{LIB}/models/{h2}/files'}); FS['files'][f'{LIB}/models/{h2}/record.json'] = (json.dumps(h2rec).encode(), 1); FS['files'][f'{LIB}/models/{h2}/files/a.glb'] = (b'0123456789', 1)
        FS['dirs'].add(f'{LIB}/models/..bad'); FS['files'][f'{LIB}/models/junk.json'] = (b'{not json', 1)
        st = await sync(B); lb = await assets(B); h = next((a for a in lb if a['id'] == h2), None)
        ok('a record pointing outside its folder is refused', not any(a['id'] == hid for a in lb))
        ok('records from the folder are cleaned like a restored backup', h and len(h['name']) <= 200 and 'onerror' not in h['notesHtml'] and len(h['tags']) <= 50, h and (len(h['name']), h['notesHtml'][:80], len(h['tags'])))
        ok('nothing from the folder ran', not await B.evaluate("!!window.__pwned"))
        ok('broken entries do not stop the sync', st['status'] == 'ok', st)

        # deletion travels both ways
        await B.evaluate("window.__viewer.lt.remove([" + json.dumps(pid) + "])")
        await sync(B); ok('deleting on B removes the model from the folder', pid not in models())
        await sync(A); ok('…and from A', not any(a['id'] == pid for a in await assets(A)))

        # permission withdrawn → paused, then back
        await A.evaluate("window.__fsPerm = 'prompt'"); st = await sync(A)
        ok('if the browser withdraws permission, sync pauses (nothing lost)', st['status'] == 'paused', st)
        await A.evaluate("window.__fsPerm = 'granted'"); st = await sync(A); ok('and carries on when allowed again', st['status'] == 'ok', st)

        # an ordinary edit goes out by itself a few seconds later
        await edit(A, did, "a.tags = [...a.tags, 'auto']")
        for _ in range(40):
            await A.wait_for_timeout(500)
            if 'auto' in json.loads(FS['files'][f'{LIB}/models/{did}/record.json'][0])['rec'].get('tags', []): break
        ok('an edit is sent on its own a few seconds later', 'auto' in json.loads(FS['files'][f'{LIB}/models/{did}/record.json'][0])['rec'].get('tags', []))
        # the panel
        st = await A.evaluate("(async () => { const api = await window.__viewer.feature('sync'); const box = document.createElement('div'); document.body.append(box); api.panel(box, () => {}); const t = box.querySelector('#syncStatus').textContent; box.remove(); return t; })()")
        ok('the panel says where it syncs and when', 'Synced with' in st and 'Libi Library' in st, st)

        # stop syncing keeps everything
        n_before = len(await assets(A)); files_before = len(FS['files'])
        await A.evaluate("(async () => { const api = await window.__viewer.feature('sync'); await api.stop(); })()")
        on = await A.evaluate("localStorage.getItem('sync.on')")
        ok('Stop syncing keeps the library and the folder as they are', on is None and len(await assets(A)) == n_before and len(FS['files']) == files_before, (on, n_before, files_before))
        ok('no page errors', not eA and not eB, eA + eB)
        await b.close()
    n = sum(CHECKS); print(f"\nsync: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
