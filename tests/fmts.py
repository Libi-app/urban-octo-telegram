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
import asyncio, sys, glob, os
from playwright.async_api import async_playwright
FILES=sorted(glob.glob(FIX + 'fmt/*'))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        pg = await b.new_page(viewport={'width':1366,'height':800}); perr=[]; pg.on('pageerror', lambda e: perr.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=fmt'); await pg.wait_for_timeout(1500); await pg.click('#lbStart'); await pg.wait_for_timeout(2500)
        for f in FILES:
            n0 = await pg.evaluate("window.__viewer.lib.assets.length"); e0 = await pg.evaluate("window.__viewer.errs().length")
            await pg.set_input_files('#fileInput', [f]); 
            for _ in range(30):
                await pg.wait_for_timeout(500)
                if await pg.evaluate("window.__viewer.lib.assets.length") > n0: break
            await pg.wait_for_timeout(1500)
            r = await pg.evaluate("""(()=>{ const V=window.__viewer, a=V.lib.assets[V.lib.assets.length-1]; let tris=0; V.scene.traverse(o=>{ if(o.isMesh && o.geometry){ const g=o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count)/3; } }); return { asset: a && a.name, fmt: a && a.format, libTris: a && a.tris, sceneTris: Math.round(tris), errs: V.errs().slice(%d).map(e=>e.slice(0,160)) }; })()""" % e0)
            print(os.path.basename(f), r); RES.append(r)
        print('pageerrors', perr[:3])
        await b.close()
        bad = bool(perr) or not RES or any((x or {}).get('errs') or not (x or {}).get('asset') for x in RES)
        print('\nformats:', 'FAIL' if bad else f'PASS ({len(RES)} files opened cleanly)'); sys.exit(1 if bad else 0)
RES = []
asyncio.run(main())
