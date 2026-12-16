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
import asyncio
from playwright.async_api import async_playwright
CHECKS = []
def ok(layout, name, cond, info=''):
    CHECKS.append((layout, name, bool(cond))); print(f"{layout:8s} {'PASS' if cond else 'FAIL'}  {name}  {info}")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for name, kw in [('desktop', {'viewport': {'width': 1366, 'height': 800}}), ('phone', {'viewport': {'width': 390, 'height': 844}, 'is_mobile': True, 'has_touch': True, 'device_scale_factor': 2})]:
            ctx = await b.new_context(**kw); pg = await ctx.new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:300])); ev = pg.evaluate
            await pg.goto('http://localhost:8765/?v=wt'); await pg.wait_for_timeout(1500)
            ok(name, 'page title says Libi', (await pg.title()).startswith('Libi'), await pg.title())
            await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
            ok(name, 'no tour for automated browsers (keeps tests clean)', not await ev("!!document.querySelector('.wt-ov')"))
            ok(name, 'not loaded until needed', not await ev("window.__viewer.features.api.has('welcome')"))
            ok(name, 'header shows the model name, not “Universal 3D Viewer”', 'Universal 3D Viewer' not in await ev("document.querySelector('.topbar .title').textContent"), await ev("document.getElementById('subtitle').textContent"))
            await ev("window.__viewer.welcome()"); await pg.wait_for_timeout(1500)
            ok(name, 'tour step 1 shows', await ev("document.querySelector('.wt-card h2') && document.querySelector('.wt-card h2').textContent") == 'Add a model')
            ok(name, 'step 1 rings the Import button', await ev("!document.querySelector('.wt-ring').hidden"), await ev("[location.hash, document.querySelector('.wt-ring').hidden, (() => { const b = document.getElementById('openBtn'); return b ? [b.offsetParent && 1, JSON.stringify(b.getBoundingClientRect())] : 'no openBtn'; })()]"))
            await ev("document.querySelector('.wt-next').click()"); await pg.wait_for_timeout(3500)
            ok(name, 'step 2 opens a model in the viewer', await ev("document.querySelector('.wt-card h2').textContent") == 'Look around' and await ev("document.getElementById('subtitle').textContent") != 'No model loaded')
            card = await ev("(() => { const r = document.querySelector('.wt-card').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight]; })()")
            ok(name, 'the card stays on screen', all(card), card)
            await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(1200)
            ok(name, 'arrow key goes to step 3', await ev("document.querySelector('.wt-card h2').textContent") == 'Find anything, undo anything')
            ok(name, 'last step button says Start using Libi', await ev("document.querySelector('.wt-next').textContent") == 'Start using Libi')
            await ev("document.querySelector('.wt-next').click()"); await pg.wait_for_timeout(300)
            ok(name, 'finishing closes it and remembers', not await ev("!!document.querySelector('.wt-ov')") and await ev("localStorage.getItem('tour.done')") == '1')
            await ev("window.__viewer.welcome()"); await pg.wait_for_timeout(800); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
            ok(name, 'Esc skips the tour', not await ev("!!document.querySelector('.wt-ov')"))
            if name == 'desktop':
                await ev("document.activeElement && document.activeElement.blur()"); await pg.keyboard.press('Shift+Slash'); await pg.wait_for_timeout(800)
                ok(name, '? opens the shortcuts sheet', await ev("!!document.querySelector('.ks')"))
                ok(name, 'sheet lists the main keys', 'Ctrl+K' in (await ev("[...document.querySelectorAll('.ks-r kbd')].map(k => k.textContent).join(' ')")))
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                ok(name, 'Esc closes the sheet', not await ev("!!document.querySelector('.ks')"))
                await ev("window.__viewer.openAsset(window.__viewer.lib.assets[0].id)"); await pg.wait_for_timeout(3000); await ev("document.activeElement && document.activeElement.blur()")
                await pg.keyboard.press('w'); await pg.wait_for_timeout(300)
                st = await ev("window.__viewer.hist.state()")
                ok(name, 'W key is now undoable', st['undo'] == 'Wireframe', st['undo'])
            else:
                await ev("window.__viewer.openAsset(window.__viewer.lib.assets[0].id)"); await pg.wait_for_timeout(3000)
                sz = await ev("[...document.querySelectorAll('#vtools .btn')].filter(b => b.offsetParent).map(b => Math.round(Math.min(b.offsetWidth, b.offsetHeight)))")
                ok(name, 'phone tool buttons are at least 40 px', sz and min(sz) >= 40, sz)
            cl = await ev("window.__viewer.commands().map(c => c.title)")
            ok(name, 'Ctrl+K has “Keyboard shortcuts” and “Show the welcome tour”', all(t in cl for t in ['Keyboard shortcuts', 'Show the welcome tour']))
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3]); ok(name, 'no page errors', not perr, perr[:2])
            await ctx.close()
        await b.close()
    f = [c for c in CHECKS if not c[2]]; print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
