"""v14.5: one-click move of a library from the old address to the new one (two local addresses stand in for them)."""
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
OLD, NEW = 'http://localhost:8771/', 'http://127.0.0.1:8772/'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {i}")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 800}); perr = []
        ctx.on('page', lambda pg: pg.on('pageerror', lambda e: perr.append(str(e)[:200])))
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: perr.append(str(e)[:200])); ev = pg.evaluate
        # new address, opened directly: no bar, normal start
        await pg.goto(NEW); await pg.wait_for_timeout(1200); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
        ok('new address: no "moved" bar', await ev("!document.getElementById('moveBar')"))
        n_new0 = await ev("window.__viewer.lib.assets.length")
        # old address with models
        await pg.goto(OLD); await pg.wait_for_timeout(1200); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
        await import_and_wait(pg, [FIX + 'bad/Stork.glb'])
        names_old = sorted(await ev("window.__viewer.lib.assets.map(a => a.name)"))
        bar = await ev("document.getElementById('moveBar') && document.getElementById('moveBar').innerText")
        ok('old address: bar names the new address', bar and '127.0.0.1:8772' in bar, bar)
        ok('old address: bar has "Move my library there"', bar and 'Move my library there' in bar)
        ok('old address: the rest of Libi still works', await ev("!!window.__viewer && document.getElementById('subtitle').textContent.length > 0"))
        async with ctx.expect_page() as np:
            await pg.click('#moveBar button')
        nw = await np.value; await nw.wait_for_timeout(9000)
        names_new = sorted(await nw.evaluate("window.__viewer.lib.assets.map(a => a.name)"))
        ok('new address receives every model', set(names_old) <= set(names_new), f'{names_old} -> {names_new}')
        ok('new address: hash cleaned, library shown', await nw.evaluate("location.hash !== '#move-in'"))
        ok('new address: nothing added besides the moved models', len(names_new) == n_new0 + len(names_old), f'{n_new0} + {len(names_old)} = {len(names_new)}')
        t = await ev("document.querySelector('#moveBar span').textContent")
        ok('old address reports the move in its bar', t.startswith('Moved 2 models'), t)
        ok('old address keeps its models', sorted(await ev("window.__viewer.lib.assets.map(a => a.name)")) == names_old)
        await nw.evaluate("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => /stork/i.test(a.name)).id)"); await nw.wait_for_timeout(4000)
        ok('moved model opens at the new address', 'stork' in (await nw.evaluate("document.getElementById('subtitle').textContent")).lower())
        # a page that is not the old address cannot push a library in
        evil = await ctx.new_page(); await evil.goto('http://localhost:8765/'); await evil.wait_for_timeout(800)
        before = await nw.evaluate("window.__viewer.lib.assets.length")
        await evil.evaluate("(async () => { const w = window.open('http://127.0.0.1:8772/#move-in'); const B = new Blob(['x']); for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 300)); try { w.postMessage({ type: 'libi-move', blob: B }, '*'); } catch {} } })()")
        await evil.wait_for_timeout(8000)
        pages = ctx.pages; last = pages[-1]
        after = await last.evaluate("window.__viewer ? window.__viewer.lib.assets.length : -1")
        ok('another site cannot send a library', after == before, f'{before} -> {after}')
        ok('old address: bar offers "Save it to a file instead"', 'Save it to a file instead' in bar)
        # a browser that opens the new address in the same tab: no opener, so a clear message instead of a silent failure
        same = await ctx.new_page(); await same.goto(NEW + '#move-in'); await same.wait_for_timeout(1500); await same.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await same.wait_for_timeout(5000)
        msg = await same.evaluate("[...document.querySelectorAll('.modal')].map(m => m.textContent).join(' ')")
        ok('same-tab open: explains the file route', 'Save it to a file instead' in msg and 'Nothing was lost' in msg, msg[:80])
        ok('no page errors', not perr, perr[:3])
        await b.close()
    print(f"\n{sum(CHECKS)}/{len(CHECKS)} passed"); sys.exit(0 if all(CHECKS) else 1)
asyncio.run(main())
