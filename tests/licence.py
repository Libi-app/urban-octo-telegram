"""v14.17 (Phase 3 · Part 2) Licence tags: recording a licence, the info panel, asking before a client's model or a bought
model's files leave Libi, reminding to credit Creative Commons authors, several models at once, kept after reload."""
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
async def until(fn, secs=20, step=250):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
async def modal_title(pg): return await pg.evaluate("(() => { const h = document.querySelector('.modal h4'); return h ? h.textContent : ''; })()")
async def modal_btn(pg, text): return await pg.evaluate("(t => { const b = [...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === t); if (b) { b.click(); return true; } return false; })(" + json.dumps(text) + ")")
async def set_lic(pg, ids, kind, by='', src=''):
    await pg.evaluate("(ids => { window.__viewer.lt.licence(ids); return null; })(" + json.dumps(ids) + ")")
    await until(lambda: pg.evaluate("!!document.getElementById('licKind')"), 10)
    await pg.select_option('#licKind', kind); await pg.fill('#licBy', by); await pg.fill('#licSrc', src)
    await modal_btn(pg, 'Save'); await pg.wait_for_timeout(500)
async def shot_shown(pg):   # this browser has no save dialog here, so Libi shows the picture to save (its normal fallback)
    r = await until(lambda: pg.evaluate("!!document.querySelector('.imgbox img[src^=\"blob:\"]')"), 25)
    await pg.evaluate("(() => { const b = document.querySelector('.imgbox .btn'); if (b) b.click(); })()"); await pg.wait_for_timeout(300); return bool(r)
async def toast(pg): return await pg.evaluate("(document.querySelector('.toast.show') || {}).textContent || ''")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.add_init_script("window.showSaveFilePicker = undefined;")   # no save dialog: Libi shows the picture instead
        await pg.goto('http://localhost:8765/?v=lic'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await import_and_wait(pg, [STORK]); await pg.wait_for_timeout(800)
        ids = await pg.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => a.id)")
        duck = await pg.evaluate("window.__viewer.lib.assets.find(a => a.mainName === 'duck.glb').id")
        await pg.evaluate("window.__viewer.openAsset(" + json.dumps(duck) + ")"); await pg.wait_for_timeout(1500)
        row = await pg.evaluate("(document.getElementById('infoLicence') || {}).textContent || ''")
        ok('the info panel shows the licence, "Not set" to begin with', row == 'Not set', row)

        # client-owned: pictures ask first
        await set_lic(pg, [duck], 'client', 'Acme Studio', 'Project Falcon')
        row = await pg.evaluate("(document.getElementById('infoLicence') || {}).textContent || ''")
        ok('Licence… saves it and the info panel shows it', 'Client’s (confidential)' in row and 'Acme Studio' in row, row)
        await pg.evaluate("document.getElementById('shotBtn').click()")
        t = await until(lambda: modal_title(pg), 10)
        body = await pg.evaluate("(document.querySelector('.modal') || {}).innerText || ''")
        ok('a screenshot of a client\'s model asks first, naming the client', t == 'Check the licence first' and 'Acme Studio' in body, body[:140])
        await modal_btn(pg, 'Cancel'); await pg.wait_for_timeout(1500)
        ok('Cancel saves nothing', await pg.evaluate("!document.querySelector('.modal')"))
        await pg.evaluate("document.getElementById('shotBtn').click()")
        await until(lambda: modal_title(pg), 10); await modal_btn(pg, 'Continue')
        ok('Continue saves the picture', await shot_shown(pg))

        # Creative Commons: no question, a reminder to credit
        await set_lic(pg, [duck], 'ccby', 'Jane Doe', 'sketchfab.com/jane')
        await pg.evaluate("document.getElementById('shotBtn').click()")
        ok('a CC BY model\'s picture is made without asking', await shot_shown(pg))
        tt = await until(lambda: pg.evaluate("(() => { const t = (document.querySelector('.toast.show') || {}).textContent || ''; return /credit/.test(t) ? t : ''; })()"), 10)
        ok('a CC BY model saves without asking and reminds you to credit the author', bool(tt) and 'Jane Doe' in tt and 'CC BY' in tt, tt)

        # bought: pictures fine, files ask
        await set_lic(pg, [duck], 'bought', '', 'TurboSquid')
        await pg.evaluate("document.getElementById('shotBtn').click()")
        ok('a bought model\'s picture saves without asking', await shot_shown(pg))
        await pg.evaluate("(async ([t, n]) => { const api = await window.__viewer.feature('versions'); await api.fold(t, n); })(" + json.dumps([duck, next(i for i in ids if i != duck)]) + ")")
        await pg.wait_for_timeout(1500)
        await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.download(id, 1)); return null; })(" + json.dumps(duck) + ")")
        t = await until(lambda: modal_title(pg), 10)
        body = await pg.evaluate("(document.querySelector('.modal') || {}).innerText || ''")
        ok('downloading a bought model\'s file asks first', t == 'Check the licence first' and 'TurboSquid' in body, body[:140])
        await modal_btn(pg, 'Cancel')

        # several at once; kept after reload; Not set again
        await import_and_wait(pg, [STORK]); await pg.wait_for_timeout(600)
        two = await pg.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => a.id)")
        await set_lic(pg, two, 'cc0')
        ok('one licence can be set for several models at once', await pg.evaluate("(ids => ids.every(id => (window.__viewer.lib.assets.find(a => a.id === id).licence || {}).k === 'cc0'))(" + json.dumps(two) + ")"))
        await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        ok('licences are kept after a reload', await pg.evaluate("(ids => ids.every(id => (window.__viewer.lib.assets.find(a => a.id === id).licence || {}).k === 'cc0'))(" + json.dumps(two) + ")"))
        await set_lic(pg, [two[0]], '')
        ok('"Not set" clears it', await pg.evaluate("(id => !window.__viewer.lib.assets.find(a => a.id === id).licence)(" + json.dumps(two[0]) + ")"))
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nlicence: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
