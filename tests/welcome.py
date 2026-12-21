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
            ok(name, 'no tutorial for automated browsers (keeps other tests clean)', not await ev("!!document.querySelector('.wt-ov')"))
            ok(name, 'not loaded until needed', not await ev("window.__viewer.features.api.has('welcome')"))
            ok(name, 'header shows the model name, not “Universal 3D Viewer”', 'Universal 3D Viewer' not in await ev("document.querySelector('.topbar .title').textContent"), await ev("document.getElementById('subtitle').textContent"))
            # v14.41: the startup tutorial (as a real start-up would show it)
            ok(name, 'the tutorial is on at startup by default', (await ev("window.__viewer.settings()"))['tourOnStart'] is True)
            h0 = await ev("location.hash"); n0 = await ev("window.__viewer.lib.assets.length"); m0 = await ev("document.getElementById('subtitle').textContent")
            await ev("window.__viewer.welcomeMaybe(true)"); await pg.wait_for_timeout(1500)
            ok(name, 'the tutorial opens at startup', await ev("!!document.querySelector('.wt-ov .wt-card h2')"))
            n = await ev("document.querySelectorAll('.wt-dots i').length")
            ok(name, 'it covers at least 5 key features', n >= 5, n)
            seen = []
            for k in range(n):
                await pg.wait_for_timeout(450)   # a step may switch view first
                seen.append(await ev("[!document.querySelector('.wt-ring').hidden, location.hash, document.querySelector('.wt-tag').textContent, document.querySelector('.wt-card h2').textContent, document.querySelector('.wt-card p').textContent, document.querySelector('.wt-n').textContent]"))
                if k == 0:
                    card = await ev("(() => { const r = document.querySelector('.wt-card').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight]; })()")
                    ok(name, 'step 1 points at the Library and the card stays on screen', await ev("!document.querySelector('.wt-ring').hidden") and all(card), card)
                if k < n - 1:
                    if k % 2: await ev("document.querySelector('.wt-next').click()")
                    else: await pg.keyboard.press('ArrowRight')
                    await pg.wait_for_timeout(250)
            rings, hashes = [x.pop(0) for x in seen], [x.pop(0) for x in seen]
            tags = [x[0] for x in seen]
            ok(name, 'the cards are Library, Viewer, Light, Composition, Show your work, Devices, ✦ Libi (v14.43)', tags == ['Library', 'Viewer', 'Light', 'Composition', 'Show your work', 'Devices', '✦ Libi'], tags)
            ok(name, 'every card points at its feature (v14.43: Light and Show your work too)', all(rings), rings)
            ok(name, 'it shows each feature where it lives (Library for Library and Devices, Viewer for the rest)', hashes == ['#library', '#viewer', '#viewer', '#viewer', '#viewer', '#library', '#viewer'], hashes)
            ok(name, 'the ✦ Libi card opens Libi’s panel', not await ev("document.getElementById('lcPanel').hidden"))
            ok(name, 'each has a title and a short explanation (under 220 characters)', all(x[1] and 40 <= len(x[2]) <= 220 for x in seen), [len(x[2]) for x in seen])
            ok(name, 'it counts the steps (1 of 7 … 7 of 7)', seen[0][3] == f'1 of {n}' and seen[-1][3] == f'{n} of {n}', [seen[0][3], seen[-1][3]])
            ok(name, "it opens nothing and adds nothing", await ev("window.__viewer.lib.assets.length") == n0 and await ev("document.getElementById('subtitle').textContent") == m0)
            ok(name, 'last step button says Start using Libi', await ev("document.querySelector('.wt-next').textContent") == 'Start using Libi')
            await ev("document.querySelector('.wt-next').click()"); await pg.wait_for_timeout(300)
            ok(name, 'finishing closes it, closes Libi and lands in the Viewer (v14.43)', not await ev("!!document.querySelector('.wt-ov')") and await ev("location.hash") == '#viewer' and await ev("document.getElementById('lcPanel').hidden"))
            await ev("location.hash = '#library'"); await pg.wait_for_timeout(400)
            await ev("window.__viewer.welcomeMaybe(true)"); await pg.wait_for_timeout(800)
            ok(name, 'it has a Skip tutorial button and says how to turn it off', await ev("document.querySelector('.wt-skip').textContent") == 'Skip tutorial' and 'Turn off in Settings' in await ev("document.querySelector('.wt-off').textContent"))
            await ev("document.querySelector('.wt-skip').click()"); await pg.wait_for_timeout(300)
            ok(name, 'Skip closes it and lands in the Viewer…', not await ev("!!document.querySelector('.wt-ov')") and await ev("location.hash") == '#viewer')
            await pg.reload(); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await ev("window.__viewer.welcomeMaybe(true)"); await pg.wait_for_timeout(800)
            ok(name, '…but it shows again at the next startup', await ev("!!document.querySelector('.wt-ov')"))
            await ev("document.querySelector('.wt-offb').click()"); await pg.wait_for_timeout(600)
            ok(name, '“Turn off in Settings” opens Settings at the switch', await ev("!document.querySelector('.wt-ov') && !!document.querySelector('.modal #tourRow.flash input:checked')"))
            await ev("document.querySelector('#tourRow input').click()"); await pg.wait_for_timeout(200); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
            await pg.reload(); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await ev("window.__viewer.welcomeMaybe(true)"); await pg.wait_for_timeout(800)
            ok(name, 'turned off in Settings, it no longer shows at startup', not await ev("!!document.querySelector('.wt-ov')") and (await ev("window.__viewer.settings()"))['tourOnStart'] is False)
            await ev("window.__viewer.welcome()"); await pg.wait_for_timeout(800)
            ok(name, '…but Show the tutorial now still works', await ev("!!document.querySelector('.wt-ov')") and 'Turn off' not in await ev("document.querySelector('.wt-off').textContent"))
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            await ev("(() => { const o = document.querySelector('.wt-ov'); if (o) o.remove(); })()")
            await ev("window.__viewer.welcome()"); await pg.wait_for_timeout(800); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
            ok(name, 'Esc skips the tour', not await ev("!!document.querySelector('.wt-ov')"))
            await import_and_wait(pg, [FIX + 'bad/duck.glb'])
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
            ok(name, 'Ctrl+K has “Keyboard shortcuts” and “Show the tutorial”', all(t in cl for t in ['Keyboard shortcuts', 'Show the tutorial']))
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3]); ok(name, 'no page errors', not perr, perr[:2])
            await ctx.close()
        await b.close()
    f = [c for c in CHECKS if not c[2]]; print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
