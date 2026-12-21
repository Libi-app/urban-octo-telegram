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
    CHECKS.append((layout, name, bool(cond)))
    print(f"{layout:8s} {'PASS' if cond else 'FAIL'}  {name}  {info}")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for name, kw in [('desktop', {'viewport': {'width': 1366, 'height': 800}}), ('phone', {'viewport': {'width': 390, 'height': 844}, 'is_mobile': True, 'has_touch': True, 'device_scale_factor': 2})]:
            pg = await (await b.new_context(**kw)).new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:300]))
            await pg.goto('http://localhost:8765/?v=cmdk'); await pg.wait_for_timeout(1500)
            ev = pg.evaluate
            await ev("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            ok(name, 'not loaded until used', not await ev("window.__viewer.features.api.has('cmdk')"))
            isOpen = "!!document.querySelector('.cmdk-ov')"
            titles = "[...document.querySelectorAll('.cmdk-i .cmdk-t')].map(e => e.textContent)"
            sel = "(document.querySelector('.cmdk-i.on .cmdk-t') || {}).textContent"
            # open from the library, with no model
            await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(700)
            ok(name, 'Ctrl+K opens the box', await ev(isOpen))
            ok(name, 'typing box has focus', await ev("document.activeElement && document.activeElement.classList.contains('cmdk-in')"))
            ok(name, 'empty box suggests commands', len(await ev(titles)) >= 5, (await ev(titles))[:4])
            await pg.keyboard.type('wirefrm'); await pg.wait_for_timeout(200)
            ok(name, 'fuzzy: "wirefrm" finds wireframe', 'ireframe' in (await ev(sel) or ''), await ev(sel))
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
            hasModel = await ev("!!window.__viewer.scene.getObjectByProperty('isMesh', true) && document.getElementById('subtitle').textContent !== 'No model loaded'")
            ok(name, 'model command: explains without a model, runs with one', (await ev(isOpen) and 'Open a model first' in await ev("document.getElementById('toast').textContent")) if not hasModel else not await ev(isOpen), 'model open' if hasModel else 'no model')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            ok(name, 'Esc closes', not await ev(isOpen))
            # import, then search
            await import_and_wait(pg, [FIX + 'bad/duck.glb'])
            async def runq(q, wait=600):
                await ev("document.activeElement && document.activeElement.blur && document.activeElement.blur()")
                if name == 'phone': await ev("document.querySelector('.topbar .cmdkBtn').click()"); await pg.wait_for_timeout(500)
                else: await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300)
                await pg.keyboard.type(q); await pg.wait_for_timeout(200); t = await ev(sel)
                await pg.keyboard.press('Enter'); await pg.wait_for_timeout(wait); return t
            t = await runq('clay')
            ok(name, '"clay" → Render mode: Clay', t == 'Render mode: Clay' and await ev("document.getElementById('preset').value") == 'clay', t)
            ok(name, 'the button opens it too' if name == 'phone' else 'box closes after running', not await ev(isOpen))
            ok(name, 'a command from search can be undone', (await ev("window.__viewer.hist.state()"))['undo'] == 'Render mode')
            t = await runq('golden hour', 1200)
            ok(name, '"golden hour" → Golden hour lighting', 'Golden hour' in (t or '') and await ev("window.__viewer.getRig().preset") == 'mapgolden', t)
            await ev("document.activeElement && document.activeElement.blur()")
            await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('health'); await pg.wait_for_timeout(200)
            tl = await ev(titles)
            ok(name, '"health" finds Mesh check', any('Mesh check' in x or 'mesh' in x.lower() for x in tl[:3]), tl[:3])
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(100); s2 = await ev(sel)
            ok(name, 'arrow keys move the choice', s2 == tl[1], s2)
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            t = await runq('go to turntable', 800)
            ok(name, '"go to turntable" opens the Turntable pop-up on the left toolbar (v14.45)', 'Turntable' in (t or '') and await ev("(async () => { await new Promise(r => setTimeout(r, 300)); const p = document.querySelector('.vtpop'); return !!(p && p.querySelector('#ttBtn')); })()"), t)
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)
            t = await runq('duck', 4000)
            ok(name, 'models: "duck" picks Open …', (t or '').startswith('Open'), t)
            sub = await ev("document.getElementById('subtitle').textContent")
            ok(name, 'the model is on screen', 'duck' in sub.lower(), sub)
            await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300)
            tl = await ev(titles)
            ok(name, 'recent commands come first', tl and tl[0].startswith('Open'), tl[:3])
            await pg.keyboard.type('zzqqxx'); await pg.wait_for_timeout(200)
            ok(name, 'no match says so', await ev("!!document.querySelector('.cmdk-empty')"), [await ev("document.querySelector('.cmdk-in') && document.querySelector('.cmdk-in').value"), await ev(titles)][:2])
            await pg.keyboard.press('Escape')
            n = await ev("window.__viewer.commands().length")
            ok(name, 'command count', n > 60, n)
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3])
            ok(name, 'no page errors', not perr, perr[:2])
        await b.close()
    f = [c for c in CHECKS if not c[2]]
    print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
