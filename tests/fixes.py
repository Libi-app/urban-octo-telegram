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
            await pg.goto('http://localhost:8765/app/'); await pg.wait_for_timeout(500)
            links = await ev("[...document.querySelectorAll('a,button')].map(a => a.textContent.trim())")
            ok(name, 'link page: only “Open Libi in your browser”', links == ['Open Libi in your browser'], links)
            await pg.goto('http://localhost:8765/?v=fx'); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
            ok(name, 'start opens the viewer', await ev("location.hash") == '#viewer' or await ev("!document.body.classList.contains('in-lib')"), await ev("location.hash"))
            ok(name, '“Insert model here” shows with no model', await ev("!document.getElementById('vEmpty').hidden && document.querySelector('#vEmpty h2').textContent") == 'Insert model here')
            if name == 'desktop':
                ok(name, 'side sections are there without a model', await ev("getComputedStyle(document.querySelector('.rail')).display !== 'none'"))
            ok(name, 'tools are there, dimmed until a model opens', await ev("getComputedStyle(document.getElementById('vtools')).display !== 'none' && getComputedStyle(document.getElementById('measBtn')).pointerEvents === 'none'"))
            await ev("document.getElementById('veSample').click()"); await pg.wait_for_timeout(5000)
            ok(name, '“Try a sample” opens a model', (await ev("document.getElementById('subtitle').textContent")).startswith('Sample'), await ev("document.getElementById('subtitle').textContent"))
            # pins + measurements, clear all, undo
            await ev("""(() => { const V = window.__viewer; })()""")
            vw, vh = kw['viewport']['width'], kw['viewport']['height']
            cx, cy = await ev("(() => { const V = window.__viewer, p = V.controls.target.clone().project(V.camera), r = V.renderer.domElement.getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; })()")
            tap = (lambda x, y: pg.touchscreen.tap(x, y)) if name == 'phone' else (lambda x, y: pg.mouse.click(x, y))
            await ev("document.getElementById('pinBtn').click()"); await pg.wait_for_timeout(200)
            for dx in (0, 30):
                await tap(cx + dx, cy); await pg.wait_for_timeout(500)
                if await ev("!!document.querySelector('.pinpop')"): await ev("document.querySelector('.pinpop .btn.primary').click()"); await pg.wait_for_timeout(300)
            await ev("document.getElementById('pinBtn').click()"); await pg.wait_for_timeout(200)
            await ev("document.getElementById('measBtn').click()"); await pg.wait_for_timeout(200)
            await tap(cx - 20, cy); await pg.wait_for_timeout(300); await tap(cx - 20, cy + 25); await pg.wait_for_timeout(400)
            await ev("document.getElementById('measBtn').click()"); await pg.wait_for_timeout(200)
            np0, nm0 = await ev("document.querySelectorAll('div.pin').length"), await ev("document.querySelectorAll('.vlab.meas').length")
            await ev("document.getElementById('toolClear').click()"); await pg.wait_for_timeout(400)
            np1, nm1 = await ev("document.querySelectorAll('div.pin').length"), await ev("document.querySelectorAll('.vlab.meas').length")
            ok(name, 'Clear removes pins and measurements', np0 > 0 and np1 == 0 and nm1 == 0, f'pins {np0}->{np1}, measurements {nm0}->{nm1}')
            await ev("window.__viewer.hist.undo()"); await pg.wait_for_timeout(600)
            ok(name, 'one Ctrl+Z brings them all back', await ev("document.querySelectorAll('div.pin').length") == np0 and await ev("document.querySelectorAll('.vlab.meas').length") == nm0)
            await ev("document.getElementById('pinsEye').click()"); await pg.wait_for_timeout(400)
            hid = await ev("[...document.querySelectorAll('div.pin')].every(e => e.style.display === 'none' || e.hidden || getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).display === 'none' || +getComputedStyle(e).opacity === 0)")
            ok(name, 'eye button hides all pins', hid)
            await ev("document.getElementById('pinsEye').click()"); await pg.wait_for_timeout(400)
            ok(name, 'and shows them again', await ev("[...document.querySelectorAll('div.pin')].some(e => getComputedStyle(e).display !== 'none' && e.style.display !== 'none')"))
            # info: no measurements; no counts on the side
            ok(name, 'Info has no Measurements section', await ev("![...document.querySelectorAll('#lpanel h3, #panel h3')].some(h => h.textContent === 'Measurements' && h.offsetParent)"))
            ok(name, 'no numbers on the side sections', await ev("[...document.querySelectorAll('.rbadge')].every(b => b.hidden)") and await ev("document.getElementById('matHead').textContent") == 'Materials')
            # materials Edit button
            await ev("document.querySelector('.ritem[data-sec=mat], .tabs [data-tab=mat]').click()"); await pg.wait_for_timeout(400)
            nb = await ev("document.querySelectorAll('#matList .btn.medit').length")
            ok(name, 'each material has an Edit button', nb > 0, nb)
            await ev("document.querySelector('#matList .btn.medit').click()"); await pg.wait_for_timeout(800)
            ok(name, 'Edit opens the material graph', await ev("!!document.querySelector('.dgv')"))
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300); await ev("document.querySelector('.dgv') && document.querySelector('.dgv').remove()")
            # lighting reset
            await ev("window.__viewer.loadLightPreset('dusk')"); await pg.wait_for_timeout(800)
            await ev("document.querySelector('.ritem[data-sec=light], .tabs [data-tab=light]').click()"); await pg.wait_for_timeout(400)
            await ev("document.getElementById('lgReset').click()"); await pg.wait_for_timeout(800)
            r = await ev("window.__viewer.getRig()")
            ok(name, 'Reset lighting goes back to three-point', r['on'] and r['preset'] == 'threepoint', r['preset'])
            await ev("window.__viewer.hist.undo()"); await pg.wait_for_timeout(800)
            ok(name, 'and Ctrl+Z undoes the reset', (await ev("window.__viewer.getRig()"))['preset'] == 'dusk')
            # camera starts at the default view each time
            c0 = await ev("window.__viewer.camera.position.toArray().map(v => +v.toFixed(3))")
            await ev("window.__viewer.camera.position.multiplyScalar(1.4); window.__viewer.controls.update(); window.__viewer.controls.dispatchEvent({type: 'end'})"); await pg.wait_for_timeout(1200)
            sid = await ev("window.__viewer.lib.assets.find(a => /^Sample/.test(a.name)).id")
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(500); await ev(f"window.__viewer.openAsset('{sid}')"); await pg.wait_for_timeout(3000)
            c1 = await ev("window.__viewer.camera.position.toArray().map(v => +v.toFixed(3))")
            ok(name, 'reopening starts at the default camera view', all(abs(a - b) < 0.03 * max(1, abs(a)) for a, b in zip(c0, c1)), f'{c0} {c1}')
            # library: footer has Settings only; Delete key removes the selection
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)
            vis = await ev("[...document.querySelectorAll('.lib-foot button')].filter(b => !b.hidden).map(b => b.textContent)")
            ok(name, 'library footer: Settings only', vis == ['Settings'], vis)
            ok(name, 'no “Download Libi offline”', not await ev("!!document.getElementById('offZip')"))
            if name == 'desktop':
                await import_and_wait(pg, [FIX + 'bad/duck.glb', FIX + 'bad/Stork.glb'])
                await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)
                n0 = await ev("document.querySelectorAll('#libGrid [data-id]').length")
                cards = await pg.query_selector_all('#libGrid [data-id]'); await cards[0].click(modifiers=['Control']); await cards[1].click(modifiers=['Control']); await pg.wait_for_timeout(300)
                await ev("document.activeElement && document.activeElement.blur()"); await pg.keyboard.press('Delete'); await pg.wait_for_timeout(500)
                await ev("document.querySelector('.modal-ov .btn.danger').click()"); await pg.wait_for_timeout(1500)
                ok(name, 'Delete key removes the selected models', await ev("document.querySelectorAll('#libGrid [data-id]').length") == n0 - 2)
                await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(1500)
                ok(name, 'and Ctrl+Z brings both back', await ev("document.querySelectorAll('#libGrid [data-id]').length") == n0)
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3]); ok(name, 'no page errors', not perr, perr[:2])
            await ctx.close()
        await b.close()
    f = [c for c in CHECKS if not c[2]]; print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
