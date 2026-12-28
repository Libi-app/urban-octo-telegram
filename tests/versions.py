"""v14.16 (Phase 3 · Part 1) Versions: add a new version (picker, or a same-name import), view an old one, restore (as a new
version), download, how many to keep, delete one, delete with the model."""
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
import asyncio, sys, json, os
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
DUCK, STORK = FIX + 'bad/duck.glb', FIX + 'bad/Stork.glb'
async def until(fn, secs=30, step=300):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
def loaded_js(): return "performance.getEntriesByType('resource').some(r => /features\\/versions\\.js/.test(r.name))"
async def A(pg, key, js='x => x'):   # the one model
    return await pg.evaluate("(() => { const a = window.__viewer.lib.assets.find(a => !/^Sample/.test(a.name)); return a ? (" + js + ")(a) : null; })()")
async def vers(pg): return await pg.evaluate("(async () => { const a = window.__viewer.lib.assets.find(a => !/^Sample/.test(a.name)); const api = await window.__viewer.feature('versions'); return (await api.list(a.id)).map(v => ({ n: v.n, main: v.from.mainName, tris: v.from.tris, files: v.files.length, thumbs: !!(v.thumbs && v.thumbs.hero) })); })()")
async def modal_btn(pg, text): return await pg.evaluate("(t => { const b = [...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === t); if (b) { b.click(); return true; } return false; })(" + json.dumps(text) + ")")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=ver'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
        aid = await A(pg, 'id', 'a => a.id')
        await pg.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.name = 'My Duck'; a.tags = ['hero']; return window.__viewer.lt.put(a); })(" + json.dumps(aid) + ")")
        ok('nothing about versions loads until it is used', not await pg.evaluate(loaded_js()))
        ok('a model starts at version 1', await A(pg, 'v', 'a => a.version || 1') == 1)

        # Versions… → Add a new version…
        await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.dialog(id)); return null; })(" + json.dumps(aid) + ")")
        await until(lambda: pg.evaluate("!!document.getElementById('verAdd')"), 10)
        txt = await pg.evaluate("document.querySelector('.verbox').innerText")
        ok('Versions shows the current version and says none are saved yet', 'Version 1 · current' in txt and 'No earlier versions' in txt, txt[:120])
        lbl = await pg.evaluate("[document.getElementById('verAdd').textContent, (document.getElementById('verAddHint') || {}).textContent || '']")
        ok('the add button says it takes a file, and the hint says the file is copied in and the folder is not changed (v14.49)', lbl[0] == 'Add a new version from a file…' and 'copies it in' in lbl[1] and "folder isn't changed" in lbl[1], lbl)
        async with pg.expect_file_chooser() as fc:
            await pg.evaluate("document.getElementById('verAdd').click()")
        await (await fc.value).set_files(STORK)
        await until(lambda: A(pg, 'v', 'a => (a.version || 1) === 2'), 60)
        a2 = await A(pg, 'a', 'a => ({ id: a.id, name: a.name, v: a.version, main: a.mainName, tags: a.tags, n: window.__viewer.lib.assets.filter(x => !/^Sample/.test(x.name)).length })')
        ok('Add a new version keeps the same model, name and tags, now version 2 with the new file', a2 and a2['id'] == aid and a2['name'] == 'My Duck' and a2['v'] == 2 and a2['main'] == 'Stork.glb' and a2['tags'] == ['hero'] and a2['n'] == 1, a2)
        v = await vers(pg)
        ok('…and keeps version 1: its file, details and pictures', len(v) == 1 and v[0]['n'] == 1 and v[0]['main'] == 'duck.glb' and v[0]['thumbs'], v)
        sub = await until(lambda: pg.evaluate("(() => { const t = (document.getElementById('subtitle') || {}).textContent || ''; return /My Duck/.test(t) ? t : ''; })()"), 20)
        ok('the new version opens', bool(sub), sub)

        # v14.53: the same file again is not added twice; a changed file with the same name becomes the next version by itself
        await pg.set_input_files('#fileInput', [STORK]); await pg.wait_for_timeout(2500 * _TS)
        t = await until(lambda: pg.evaluate("(() => { const t = [...document.querySelectorAll('.toast')].map(x => x.textContent).join(' | '); return /already in your library/.test(t) ? t : ''; })()"), 30)
        n = await pg.evaluate("window.__viewer.lib.assets.filter(x => !/^Sample/.test(x.name)).length")
        ok('importing the identical file again adds nothing and says it is already there', n == 1 and await A(pg, 'v', 'a => a.version') == 2 and 'wasn’t added again' in t, (n, t[:120]))
        import tempfile, shutil
        tmpd = tempfile.mkdtemp(); changed = _os.path.join(tmpd, _os.path.basename(STORK)); shutil.copy(STORK, changed); open(changed, 'ab').write(b'\0' * 64)
        await import_and_wait(pg, [changed]); await pg.wait_for_timeout(600)
        await until(lambda: A(pg, 'v', 'a => (a.version || 1) === 3'), 30)
        n = await pg.evaluate("window.__viewer.lib.assets.filter(x => !/^Sample/.test(x.name)).length")
        t = await pg.evaluate("(() => { const b = [...document.querySelectorAll('.toast .toastact')].pop(); return b ? b.textContent : ''; })()")
        ok('a changed file with the same name becomes version 3 by itself, not a second model, with a way to keep it separate', n == 1 and await A(pg, 'v', 'a => a.version') == 3 and 'Keep as a separate model' in t, (n, t))

        # view an old version, then go back
        await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.view(id, 1)); return null; })(" + json.dumps(aid) + ")")
        bar = await until(lambda: pg.evaluate("(document.getElementById('verBar') || {}).innerText || ''"), 20)
        sub = await pg.evaluate("(document.getElementById('subtitle') || {}).textContent || ''")
        ok('View shows version 1, says nothing has changed, and offers Restore and Back', 'Version 1 of “My Duck”' in bar and 'Restore this version' in bar and 'version 1' in sub, (bar[:80], sub))
        ok('…without changing the model', await A(pg, 'v', 'a => a.version') == 3 and await A(pg, 'm', 'a => a.mainName') == 'Stork.glb')
        await pg.evaluate("[...document.querySelectorAll('#verBar .btn')].find(x => /Back/.test(x.textContent)).click()")
        await until(lambda: pg.evaluate("!document.getElementById('verBar')"), 15)
        ok('Back to the current version closes the bar', await pg.evaluate("!document.getElementById('verBar')"))

        # restore version 1 → it comes back as version 4
        await pg.evaluate("(async id => { const api = await window.__viewer.feature('versions'); api.restore(id, 1); })(" + json.dumps(aid) + ")")
        await until(lambda: pg.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => /Restore version 1/.test(x.textContent))"), 10)
        await modal_btn(pg, 'Restore')
        await until(lambda: A(pg, 'v', 'a => a.version === 4'), 30)
        a4 = await A(pg, 'a', 'a => ({ v: a.version, main: a.mainName })'); v = await vers(pg)
        ok('Restore brings version 1 back as version 4, and nothing is lost', a4 == {'v': 4, 'main': 'duck.glb'} and [x['n'] for x in v] == [3, 2, 1], (a4, [x['n'] for x in v]))
        blob = await pg.evaluate("(async id => { const b = await window.__viewer.lt.blob(id); return b.files[0].data.byteLength; })(" + json.dumps(aid) + ")")
        ok('…with version 1\'s file', blob == os.path.getsize(DUCK), blob)

        # download a version
        async with pg.expect_download() as dl:
            await pg.evaluate("(async id => (await window.__viewer.feature('versions')).download(id, 2))(" + json.dumps(aid) + ")")
        d = await dl.value; path = await d.path()
        ok('Download gives that version\'s file', d.suggested_filename == 'Stork (version 2).glb' and os.path.getsize(path) == os.path.getsize(STORK), d.suggested_filename)

        # how many to keep
        await pg.evaluate("document.getElementById('setBtn').click()"); await pg.wait_for_timeout(500)
        await pg.select_option('#setKeepVer', '2'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("(async id => (await window.__viewer.feature('versions')).prune(id))(" + json.dumps(aid) + ")")
        v = await vers(pg)
        ok('Settings → "Earlier versions to keep: 2" keeps the 2 most recent', [x['n'] for x in v] == [3, 2], [x['n'] for x in v])

        # delete a version; delete the model
        await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.dialog(id)); return null; })(" + json.dumps(aid) + ")")
        await until(lambda: pg.evaluate("!!document.querySelector('[data-act=delete][data-ver=\"2\"]')"), 10)
        await pg.evaluate("document.querySelector('[data-act=delete][data-ver=\"2\"]').click()")
        await until(lambda: pg.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => /Delete version 2/.test(x.textContent))"), 10)
        await modal_btn(pg, 'Delete'); await pg.wait_for_timeout(800)
        v = await vers(pg); ok('a single version can be deleted', [x['n'] for x in v] == [3], [x['n'] for x in v])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__viewer.lt.remove([" + json.dumps(aid) + "])"); await pg.wait_for_timeout(500)
        left = await pg.evaluate("(async id => { const api = await window.__viewer.feature('versions'); return (await api.list(id)).length; })(" + json.dumps(aid) + ")")
        ok('deleting the model deletes its saved versions too', left == 0, left)
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nversions: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
