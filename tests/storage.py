"""v14.9 (S5) backup and local storage: password-protected backups (and tampering), storage full, dropped connections,
damaged records, a database that will not open, automatic snapshots, complete clean-up on delete, size limits, erase all."""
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
import asyncio, sys
from playwright.async_api import async_playwright
IMP, BAD = FIX + 'imp/', FIX + 'bad/'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
TOASTS = """window.__toasts = []; new MutationObserver(() => { const t = document.querySelector('.toast'); if (t && t.textContent) window.__toasts.push(t.textContent); }).observe(document.querySelector('.toast'), { childList: true, characterData: true, subtree: true });"""

async def start(pg, url='http://localhost:8765/?v=st'):
    await pg.goto(url); await pg.wait_for_timeout(1200); await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
    await pg.evaluate(TOASTS)

async def import_wait(pg, files, limit=90):
    """import and wait until Libi reports the result (a toast), instead of guessing how long it takes"""
    n0 = len(await pg.evaluate("window.__toasts || []"))
    await pg.set_input_files('#fileInput', files)
    for _ in range(int(limit * 2)):
        await pg.wait_for_timeout(500)
        ts = (await pg.evaluate("window.__toasts || []"))[n0:]
        if any(('Imported' in t or 'Import problem' in t or 'Import cancelled' in t) for t in ts): break
    await pg.wait_for_timeout(600)

async def fresh(ctx, old, perr):
    """open Libi in a new tab instead of reloading one that may still be busy (on machines without a graphics card a big import
    keeps the page busy for a while, and a navigation then has to wait for it)"""
    try: await old.close()
    except Exception: pass
    new = await ctx.new_page(); new.on('pageerror', lambda e: perr.append(str(e)[:200]))
    await start(new)
    return new

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 800}, accept_downloads=True)
        pg = await ctx.new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:200])); ev = pg.evaluate
        await start(pg)
        for f in [BAD + 'Stork.glb', IMP + 'big.obj']:
            await import_wait(pg, [f])
        await ev("window.__viewer.clearViewer()")   # the test needs the big model in the library, not on screen (software drawing keeps the page busy)
        n0 = await ev("window.__viewer.lib.assets.length")
        ok('library ready (sample, Stork, a 25 MB OBJ)', n0 == 3, n0)
        pg = await fresh(ctx, pg, perr); ev = pg.evaluate
        ok('a healthy library starts without any repair notice', not await ev("window.__viewer.errs().filter(e => /library check/.test(e)).length") and n0 == await ev("window.__viewer.lib.assets.length"))

        # --- password-protected backups
        r = await ev("""(async () => { const V = window.__viewer, B = await V.bk.make(true, 'correct horse 42'); window.__E = B;
          const head = new TextDecoder().decode(await B.slice(0, 8).arrayBuffer()), plain = new TextDecoder('latin1').decode(new Uint8Array(await B.slice(0, Math.min(B.size, 4e6)).arrayBuffer()));
          return { head, size: B.size, leaks: /Stork|asset-library|a3d-library/.test(plain), chunks: new DataView(await B.slice(16, 20).arrayBuffer()).getUint32(0, true) }; })()""")
        ok('protected backup is encrypted (no readable names inside)', r['head'] == 'A3DLIBE1' and not r['leaks'], r)
        ok('…and split into several checked parts', r['chunks'] >= 3, r)
        r = await ev("(async () => { try { await window.__viewer.bk.unlock(window.__E, 'wrong password!'); return 'opened'; } catch (e) { return e.message; } })()")
        ok('wrong password is refused', 'Wrong password' in r, r)
        r = await ev("(async () => { const V = window.__viewer, plain = await V.bk.unlock(window.__E, 'correct horse 42'), k = await V.bk.read(plain); return [k.hdr.assets.length, k.check.badRefs, k.check.bytes > 20e6]; })()")
        ok('right password opens it, nothing damaged', r[0] == 3 and r[1] == 0 and r[2], r)
        async def tamper(js):
            return await ev(f"""(async () => {{ const B = window.__E, u = new Uint8Array(await B.arrayBuffer()); let x = {js}; try {{ await window.__viewer.bk.unlock(new Blob([x]), 'correct horse 42'); return 'opened'; }} catch (e) {{ return e.message; }} }})()""")
        r = await tamper("(() => { const c = u.slice(); c[Math.floor(c.length / 2)] ^= 1; return c; })()")
        ok('one changed byte → refused', 'damaged' in r, r)
        r = await tamper("u.slice(0, u.length - 1000)")
        ok('cut-off file → refused', 'damaged' in r or 'cut off' in r, r)
        r = await tamper("(() => { const c = new Uint8Array(u.length + 10); c.set(u); return c; })()")
        ok('extra data added → refused', 'extra data' in r, r)
        r = await tamper("""(() => { const dv = new DataView(u.buffer), parts = []; let off = 48; while (off < u.length) { const len = dv.getUint32(off, true); parts.push(u.slice(off, off + 4 + len)); off += 4 + len; }
            const sw = [parts[0], parts[2], parts[1], ...parts.slice(3)], out = new Uint8Array(u.length); out.set(u.slice(0, 48)); let o = 48; for (const q of sw) { out.set(q, o); o += q.length; } return out; })()""")
        ok('two parts swapped → refused', 'damaged' in r or 'Wrong password' in r, r)

        # password UI
        await ev("document.getElementById('bkBtn') ? 0 : 0"); await ev("location.hash = '#library'"); await pg.wait_for_timeout(400)
        await ev("openBackupDialog ? 0 : 0") if False else None
        await ev("[...document.querySelectorAll('button')].find(b => /Backup & restore/.test(b.textContent)) ? 0 : 0")
        await ev("window.__viewer.cmdk ? 0 : 0")
        await ev("(() => { const b = document.getElementById('bkBtn'); b.hidden = false; b.click(); })()"); await pg.wait_for_timeout(500)
        has = await ev("!!document.getElementById('bkPwOn') && getComputedStyle(document.getElementById('bkPwBox')).display === 'none'")
        ok('backup window offers "Protect with a password" (hidden until ticked)', has)
        await ev("document.getElementById('bkPwOn').click()"); await pg.fill('#bkPw1', 'short'); await pg.fill('#bkPw2', 'short')
        await ev("[...document.querySelectorAll('.modal button')].find(b => /Create backup/.test(b.textContent)).click()"); await pg.wait_for_timeout(300)
        ok('too-short password is refused with a message', 'at least 8' in await ev("document.getElementById('bkPwMsg').textContent"))
        await pg.fill('#bkPw1', 'long enough one'); await pg.fill('#bkPw2', 'different one!')
        await ev("[...document.querySelectorAll('.modal button')].find(b => /Create backup/.test(b.textContent)).click()"); await pg.wait_for_timeout(300)
        ok('mismatched passwords are refused', 'different' in await ev("document.getElementById('bkPwMsg').textContent"))
        await ev("(() => { const i = document.querySelector('.modal input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([window.__E], 'lib-protected.a3dlib')); i.files = dt.files; i.dispatchEvent(new Event('change')); })()"); await pg.wait_for_timeout(800)
        ok('choosing a protected backup asks for its password', await ev("!!document.getElementById('bkUnlockPw')"))
        await pg.fill('#bkUnlockPw', 'nope nope nope'); await ev("document.getElementById('bkUnlock').click()"); await pg.wait_for_timeout(3000)
        ok('wrong password in the window → message, can try again', 'Wrong password' in await ev("document.getElementById('bkUnlockMsg').textContent") and await ev("!document.getElementById('bkUnlock').disabled"))
        await pg.fill('#bkUnlockPw', 'correct horse 42'); await ev("document.getElementById('bkUnlock').click()")
        for _ in range(40):
            await pg.wait_for_timeout(500)
            if await ev("!!document.querySelector('.modal input[name=bkmode]')"): break
        bm = "[...document.querySelectorAll('.modal')].find(m => /Backup & restore/.test(m.textContent))"
        ok('right password → restore choices appear', await ev(f"(() => {{ const m = {bm}; return !!m && !!m.querySelector('input[name=bkmode]') && /3 assets/.test(m.textContent); }})()"), await ev(f"(({bm}) || {{}}).textContent || ''"))
        await ev("document.querySelectorAll('.modal-ov').forEach(o => o.remove())"); await pg.wait_for_timeout(300)

        # --- backup size limit
        r = await ev("(async () => { try { await window.__viewer.bk.read({ size: 17 * 1024 ** 3, slice: () => new Blob(['A3DLIB01']) }); return 'read'; } catch (e) { return e.message; } })()")
        ok('a backup over the size limit is refused up front', 'more than this device' in r, r)

        # --- storage full: change kept for the session, storage stays on, later saves work
        await ev("""(() => { const orig = IDBObjectStore.prototype.put; window.__put = orig; IDBObjectStore.prototype.put = function (...args) { if (this.name === 'blobs') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return orig.apply(this, args); }; return 0; })()""")
        n1 = await ev("window.__toasts.length"); await import_wait(pg, [BAD + 'duck.glb'])
        t = ' | '.join((await ev("window.__toasts"))[n1:])
        ok('storage full: clear message, and the import says it is session-only', 'storage is full' in t and 'kept for this session only' in t, t)
        ok('storage full: storage stays on for later saves', await ev("!/⚠/.test(document.getElementById('libWarn').textContent)"))
        await ev("IDBObjectStore.prototype.put = window.__put; 0")
        import tempfile, shutil   # v14.53: the identical file again is not added twice, so a copy under another name
        s2 = _os.path.join(tempfile.mkdtemp(), 'Stork again.glb'); shutil.copy(BAD + 'Stork.glb', s2)
        await import_wait(pg, [s2])
        stored = await ev("(async () => { const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); const n = await new Promise(r => { const q = db.transaction('blobs').objectStore('blobs').count(); q.onsuccess = () => r(q.result); }); db.close(); return n; })()")
        ok('after space frees up, the next import is stored normally', stored == n0 + 1, stored)
        # --- dropped connection: reopen once and save
        await ev("""(() => { const orig = IDBDatabase.prototype.transaction; window.__tx = orig; window.__once = true; IDBDatabase.prototype.transaction = function (...args) { if (args[1] === 'readwrite' && window.__once) { window.__once = false; throw new DOMException('The database connection is closing.', 'InvalidStateError'); } return orig.apply(this, args); }; return 0; })()""")
        cnt = "(async () => { const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); const n = await new Promise(r => { const q = db.transaction('blobs').objectStore('blobs').count(); q.onsuccess = () => r(q.result); }); db.close(); return n; })()"
        c0 = await ev(cnt); n1 = await ev("window.__toasts.length")
        await import_wait(pg, [BAD + 'duck.glb'])
        await ev("IDBDatabase.prototype.transaction = window.__tx; 0")
        t = ' | '.join((await ev("window.__toasts"))[n1:])
        ok('dropped storage connection: reopened and saved (not session-only)', await ev(cnt) == c0 + 1 and 'session only' not in t and await ev("window.__once") is False, t)
        # --- damaged records on disk: repaired or set aside at start, never a crash
        await ev("""(async () => { const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); });
          const t = db.transaction(['assets', 'collections'], 'readwrite');
          t.objectStore('assets').put({ id: 'broken-1', name: { evil: 1 }, tags: 'not-an-array', size: 'lots', pins: 5, collectionIds: null });
          t.objectStore('assets').put({ id: 12345, name: 'numeric id' });
          t.objectStore('collections').put({ id: 'c-broken', name: 7, createdAt: 'yesterday' });
          await new Promise(r => { t.oncomplete = r; }); db.close(); })()""")
        pg = await fresh(ctx, pg, perr); ev = pg.evaluate
        t = ' | '.join(await ev("window.__toasts")) + ' ' + await ev("document.querySelector('.toast').textContent")
        ok('damaged records: Libi starts and says what it did', 'Library check' in t and 'set aside' in t and 'repaired' in t, t)
        r = await ev("(() => { const a = window.__viewer.lib.assets.find(x => x.id === 'broken-1'); return a && [typeof a.name, Array.isArray(a.tags), typeof a.size]; })()")
        ok('damaged record repaired (name, tags, size usable)', r == ['string', True, 'number'], r)
        q = await ev("(async () => (await window.__viewer.bk.safe('quarantine')).map(x => x.record && x.record.id))()")
        ok('unusable record set aside, not deleted', 12345 in q, q)
        await ev("location.hash = '#library'"); await pg.wait_for_timeout(600)
        ok('library still shows every good model', await ev("document.querySelectorAll('#library .card, #library .lrow').length") >= n0)

        # --- automatic snapshots
        r = await ev("""(async () => { const V = window.__viewer; await V.bk.snapNow('test'); const a = V.lib.assets.find(x => /stork/i.test(x.name)); const old = [a.name, [...(a.tags || [])]];
          a.name = 'Renamed by mistake'; a.tags = ['oops']; const sn = (await V.bk.snaps())[0]; const o = await V.bk.snapRestore(sn); return { old, now: [a.name, a.tags], o }; })()""")
        ok('snapshot puts names and tags back', r['now'][0] == r['old'][0] and r['now'][1] == r['old'][1], r)
        await ev("(() => { const V = window.__viewer; V.lib.sel.clear(); V.lib.assets.filter(a => /duck|big/i.test(a.name)).forEach(a => V.lib.sel.add(a.id)); })()")
        await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))"); await pg.wait_for_timeout(800)
        await ev("(() => { const b = [...document.querySelectorAll('.modal button')].find(b => /Delete/.test(b.textContent)); if (b) b.click(); })()"); await pg.wait_for_timeout(2000)
        reasons = await ev("(async () => (await window.__viewer.bk.snaps()).map(s => s.reason))()")
        ok('a snapshot is taken before deleting several models', any('before deleting' in x for x in reasons), reasons)
        ok('at most 10 snapshots kept', len(reasons) <= 10, len(reasons))

        # --- delete removes everything that belongs to a model
        r = await ev("""(async () => { const V = window.__viewer, a = V.lib.assets.find(x => /stork/i.test(x.name)); await V.openAsset(a.id); await new Promise(r => setTimeout(r, 2500)); V.clearViewer();
          const id = a.id; V.lib.sel.clear(); V.lib.sel.add(id); return id; })()""")
        await ev("location.hash = '#library'"); await pg.wait_for_timeout(300)
        await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))"); await pg.wait_for_timeout(600)
        await ev("(() => { const b = [...document.querySelectorAll('.modal button')].find(b => /Delete/.test(b.textContent)); if (b) b.click(); })()"); await pg.wait_for_timeout(1500)
        left = await ev(f"""(async () => {{ const db = await new Promise(r => {{ const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }}); const out = [];
          for (const st of db.objectStoreNames) {{ const keys = await new Promise(r => {{ const q = db.transaction(st).objectStore(st).getAllKeys(); q.onsuccess = () => r(q.result); }}); keys.filter(k => String(k).includes('{r}')).forEach(k => out.push(st + ':' + k)); }} db.close(); return out; }})()""")
        ok('deleting a model leaves nothing of it in storage', left == [], left)

        # --- database that will not open: repair offer, snapshots survive
        await ctx.add_init_script("""(() => { if (sessionStorage.getItem('failOpen') !== '1') return; sessionStorage.removeItem('failOpen'); const o = IDBFactory.prototype.open;
          IDBFactory.prototype.open = function (name, v) { if (name === 'asset-library-v1') { IDBFactory.prototype.open = o; const rq = { result: null, error: new DOMException('Internal error opening backing store', 'UnknownError') }; setTimeout(() => rq.onerror && rq.onerror(), 10); return rq; } return o.apply(this, arguments); }; })();""")
        await ev("sessionStorage.setItem('failOpen', '1')"); await pg.goto('http://localhost:8765/?v=st2'); await pg.wait_for_timeout(1200); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        txt = await ev("[...document.querySelectorAll('.modal')].map(m => m.textContent).join(' ')")
        ok('a database that will not open → repair offered', 'could not be opened' in txt and 'UnknownError' in txt, txt[:90])
        await ev("[...document.querySelectorAll('.modal button')].find(b => /Repair/.test(b.textContent)).click()"); await pg.wait_for_timeout(4000)
        ok('after repair Libi saves again (storage on)', await ev("!/⚠/.test(document.getElementById('libWarn').textContent)"))
        ok('snapshots survive the repair (separate storage)', len(await ev("(async () => (await window.__viewer.bk.snaps()).map(s => s.id))()")) >= 1)

        # --- erase all
        await ev(TOASTS)
        await ev("(() => { const b = [...document.querySelectorAll('button')].find(b => /Settings/.test(b.textContent)); })()")
        await ev("eraseAllData ? 0 : 0") if False else None
        await ev("(() => { const b = document.getElementById('eraseAll'); })()")
        await ev("window.__viewer.cmdk ? 0 : 0")
        await ev("localStorage.setItem('probe.key', 'x')")
        await ev("(() => { const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Settings' || /settings/i.test(b.title || '')); s && s.click(); })()"); await pg.wait_for_timeout(600)
        found = await ev("!!document.getElementById('eraseAll')")
        ok('Settings → Library has "Erase all Libi data…"', found)
        if found:
            await ev("document.getElementById('eraseAll').click()"); await pg.wait_for_timeout(500)
            await pg.fill('#eraseConfirm', 'nah'); await ev("[...document.querySelectorAll('.modal button')].find(b => /Erase everything/.test(b.textContent)).click()"); await pg.wait_for_timeout(800)
            ok('without typing ERASE nothing is erased', await ev("localStorage.getItem('probe.key')") == 'x')
            await ev("(() => { const s = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Settings' || /settings/i.test(b.title || '')); s && s.click(); })()"); await pg.wait_for_timeout(500)
            await ev("document.getElementById('eraseAll').click()"); await pg.wait_for_timeout(500)
            erase_at = await ev("Date.now()")
            await pg.fill('#eraseConfirm', 'ERASE'); await ev("[...document.querySelectorAll('.modal button')].find(b => /Erase everything/.test(b.textContent)).click()"); await pg.wait_for_timeout(5000)
            await ev("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(4000)
            r = await ev(f"(async () => ({{ probe: localStorage.getItem('probe.key'), oldSnaps: (await window.__viewer.bk.snaps()).filter(s => s.at < {erase_at} || s.models > 1).length, models: window.__viewer.lib.assets.map(a => a.name), toast: document.querySelector('.toast').textContent }}))()")
            ok('ERASE: settings, earlier snapshots and models are gone (only the fresh sample)', r['probe'] is None and r['oldSnaps'] == 0 and len(r['models']) <= 1 and 'erased' in r['toast'], r)
        ok('no uncaught page errors', not perr, perr[:3])
        await b.close()
    print(f"\n{sum(CHECKS)}/{len(CHECKS)} passed"); sys.exit(0 if all(CHECKS) else 1)
asyncio.run(main())
