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
import asyncio, sys, json
from playwright.async_api import async_playwright

CHECKS = []
def ok(layout, name, cond, info=''):
    CHECKS.append((layout, name, bool(cond), info))
    print(f"{layout:8s} {'PASS' if cond else 'FAIL'}  {name}  {info}")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for name, kw in [('desktop', {'viewport': {'width': 1366, 'height': 800}}), ('phone', {'viewport': {'width': 390, 'height': 844}, 'is_mobile': True, 'has_touch': True, 'device_scale_factor': 2})]:
            pg = await (await b.new_context(**kw)).new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:300]))
            await pg.goto('http://localhost:8765/?v=undo'); await pg.wait_for_timeout(1500)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [FIX + 'bad/duck.glb'])
            st = lambda: pg.evaluate("window.__viewer.hist.state()")
            ev = pg.evaluate
            tap = (lambda x, y: pg.touchscreen.tap(x, y)) if name == 'phone' else (lambda x, y: pg.mouse.click(x, y))
            await ev("document.activeElement && document.activeElement.blur()")
            # look: render mode via the one-tap strip
            await ev("document.querySelector('#dispSeg [data-d=clay]').click()"); await pg.wait_for_timeout(200)
            s = await st(); ok(name, 'look: step recorded', s['undo'] == 'Render mode', s['undo'])
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
            ok(name, 'look: Ctrl+Z puts Studio back', await ev("document.getElementById('preset').value") == 'studio')
            await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(300)
            ok(name, 'look: Ctrl+Y redoes Clay', await ev("document.getElementById('preset').value") == 'clay')
            await pg.keyboard.press('Control+Shift+z'); await pg.wait_for_timeout(100)   # nothing to redo now
            await ev("document.querySelector('#dispSeg [data-d=studio]').click()"); await pg.wait_for_timeout(200)
            await ev("(() => { const e = document.getElementById('expo'); e.value = '1.6'; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); })()"); await pg.wait_for_timeout(200)
            s = await st(); ok(name, 'look: slider is one step', s['undo'] == 'Brightness', s['undo'])
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
            ok(name, 'look: slider undone', await ev("document.getElementById('expo').value") == '1')
            # lighting
            await ev("window.__viewer.loadLightPreset('dusk')"); await pg.wait_for_timeout(900)
            s = await st(); ok(name, 'lighting: preset is a step', s['undo'] in ('Lighting preset', 'Lighting change'), s['undo'])
            r0 = await ev("JSON.stringify(window.__viewer.getRig().preset)")
            await ev("document.querySelector('.topbar .undogrp [data-u]').click()"); await pg.wait_for_timeout(600)
            r1 = await ev("window.__viewer.getRig().preset")
            ok(name, 'lighting: undo button restores', r1 != 'dusk', f'{r0} -> {r1}')
            # pins (click the middle of the model)
            vw, vh = kw['viewport']['width'], kw['viewport']['height']
            cx, cy = await ev("(() => { const V = window.__viewer, p = V.controls.target.clone().project(V.camera), r = V.renderer.domElement.getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; })()")
            vw, vh = cx * 2, cy * 2
            await ev("document.getElementById('pinBtn').click()"); await pg.wait_for_timeout(200)
            hit = False
            for dx, dy in [(0, 0), (0, 40), (0, -40), (40, 0), (-40, 0), (0, 80)]:
                await tap(vw / 2 + dx, vh / 2 + dy); await pg.wait_for_timeout(500)
                if await ev("!!document.querySelector('.pinpop')"): hit = True; break
            ok(name, 'pins: a pin was placed', hit, await ev(f"(() => {{ const e = document.elementFromPoint({vw/2}, {vh/2}); return e.tagName + '#' + e.id + '.' + e.className + ' tool=' + document.getElementById('pinBtn').className; }})()"))
            if hit:
                await ev("document.querySelector('.pinpop .btn.primary').click()"); await pg.wait_for_timeout(300)
                s = await st(); ok(name, 'pins: Add pin step', s['undo'] == 'Add pin', s['undo'])
                await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(400)
                ok(name, 'pins: undo removes it', await ev("document.querySelectorAll('div.pin').length") == 0, await ev("document.querySelectorAll('div.pin').length"))
                print('   after undo', await st())
                await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(400)
                print('   after redo', await st(), await ev("document.querySelectorAll('.vlab').length"), await ev("window.__viewer.hist && JSON.stringify(document.querySelector('.vlab.pin') && document.querySelector('.vlab.pin').className)"))
                ok(name, 'pins: redo brings it back', await ev("document.querySelectorAll('div.pin').length") == 1)
            await ev("document.getElementById('pinBtn').click()"); await pg.wait_for_timeout(100)
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)   # take the pin away again so it doesn't cover the model
            # measurements
            await ev("document.getElementById('measBtn').click()"); await pg.wait_for_timeout(200)
            for dx, dy in [(0, 0), (12, 6)]:
                await tap(vw / 2 + dx, vh / 2 + dy); await pg.wait_for_timeout(400)
            n1 = await ev("document.querySelectorAll('.vlab.meas').length")
            s = await st(); ok(name, 'measure: Add measurement step', n1 == 1 and s['undo'] == 'Add measurement', f"{n1} {s['undo']}")
            await pg.keyboard.press('Escape')
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
            ok(name, 'measure: undo removes it', await ev("document.querySelectorAll('.vlab.meas').length") == 0)
            await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(300)
            ok(name, 'measure: redo brings it back', await ev("document.querySelectorAll('.vlab.meas').length") == 1)
            # hide a part in the scene list (File view: hiding there changes the model's own visibility, so it is a step; Scene → Parts hiding is view-only)
            await ev("(() => { const b = document.querySelector('#scnView [data-v=file]'); if (b) b.click(); })()"); await pg.wait_for_timeout(200)
            v0 = await ev("(() => { const b = [...document.querySelectorAll('.tbtn')].find(x => x.title === 'Hide'); if (!b) return null; b.click(); return true; })()"); await pg.wait_for_timeout(300)
            s = await st(); ok(name, 'scene: Hide part step', v0 and s['undo'] == 'Hide part', s['undo'])
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
            ok(name, 'scene: undo shows it again', await ev("![...document.querySelectorAll('.tbtn')].some(x => x.title === 'Show')"))
            # text boxes keep their own undo
            before = await st()
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)   # undoes the measurement re-add
            mid = await st()
            ok(name, 'history: steps walk back in order', len(mid['past']) == len(before['past']) - 1, f"{before['undo']} -> {mid['undo']}")
            # library
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(800)
            await pg.click('#q'); await pg.keyboard.type('zz'); s0 = await st(); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(200)
            s1 = await st(); ok(name, 'search box keeps its own undo', s0['past'] == s1['past'])
            await ev("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input', {bubbles:true})); q.blur(); })()"); await pg.wait_for_timeout(300)
            cards = await ev("document.querySelectorAll('#libGrid [data-id]').length")
            await ev("document.querySelector('#libGrid [data-id] .star').click()"); await pg.wait_for_timeout(700)
            s = await st(); ok(name, 'library: favorite step', s['undo'] in ('Favorite', 'Unfavorite'), s['undo'])
            await ev("document.querySelector('.lib-head .undogrp [data-u]').click()"); await pg.wait_for_timeout(500)
            s2 = await st(); ok(name, 'library: favorite undone', s2['redo'] in ('Favorite', 'Unfavorite'), s2['redo'])
            # rename
            nm0 = await ev("window.__viewer.lib.assets[0].name")
            first = await ev("document.querySelector('#libGrid [data-id]').dataset.id")
            await ev(f"document.querySelector('#libGrid [data-id=\"{first}\"] .more').click()"); await pg.wait_for_timeout(300)
            await ev("[...document.querySelectorAll('.menu .mi')].find(x => x.textContent.startsWith('Rename')).click()"); await pg.wait_for_timeout(300)
            await pg.fill('.modal-ov input', 'Renamed by test'); await ev("document.querySelector('.modal-ov .btn.primary').click()"); await pg.wait_for_timeout(800)
            nm = await ev(f"window.__viewer.lib.assets.find(a => a.id === '{first}').name")
            s = await st(); ok(name, 'library: rename step', nm == 'Renamed by test' and (s['undo'] or '').startswith('Rename'), s['undo'])
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
            nm2 = await ev(f"window.__viewer.lib.assets.find(a => a.id === '{first}').name")
            ok(name, 'library: rename undone', nm2 != 'Renamed by test', nm2)
            # delete and bring back
            await ev(f"document.querySelector('#libGrid [data-id=\"{first}\"] .more').click()"); await pg.wait_for_timeout(300)
            await ev("[...document.querySelectorAll('.menu .mi')].find(x => x.textContent.startsWith('Delete')).click()"); await pg.wait_for_timeout(300)
            await ev("document.querySelector('.modal-ov .btn.danger').click()"); await pg.wait_for_timeout(1200)
            c1 = await ev("document.querySelectorAll('#libGrid [data-id]').length")
            ok(name, 'library: delete removes the card', c1 == cards - 1, f'{cards} -> {c1}')
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(1200)
            c2 = await ev("document.querySelectorAll('#libGrid [data-id]').length")
            ok(name, 'library: undo brings the model back', c2 == cards, f'{c1} -> {c2}')
            await ev(f"window.__viewer.openAsset('{first}')"); await pg.wait_for_timeout(4000)
            opened = await ev("document.getElementById('subtitle').textContent")
            ok(name, 'library: the restored model opens (file kept)', opened and opened != 'No model loaded', opened)
            s = await st(); ok(name, 'opening another model drops the old model’s steps', not any(x in ('Add pin', 'Add measurement', 'Hide part') for x in s['past']), s['past'])
            # materials: remove all textures from the first textured material, then undo (the model is rebuilt from the file + changes)
            await ev("window.__viewer.hist && document.querySelectorAll('details').forEach(d => d.open = true)")
            hasBtn = await ev("(() => { const b = document.getElementById('impClr'); if (!b) return false; b.click(); return true; })()")
            if hasBtn:
                await pg.wait_for_timeout(400); hadModal = await ev("(() => { const b = document.querySelector('.modal-ov .btn.danger'); if (b) b.click(); return !!b; })()"); await pg.wait_for_timeout(3000)
                print('   modal', hadModal)
                s = await st(); ok(name, 'materials: texture removal is a step', (s['undo'] or '').startswith('Material change'), s['undo'])
                texCount = "(() => { let n = 0; window.__viewer.scene.traverse(o => { if (o.isMesh && o.material && o.material.map) n++; }); return n; })()"
                t0 = await ev(texCount)
                await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(5000)
                t1 = await ev(texCount)
                s = await st(); ok(name, 'materials: undo puts the textures back', t1 > t0 and (s['redo'] or '').startswith('Material change'), f"{t0} -> {t1}, redo={s['redo']}")
            else:
                ok(name, 'materials: (model has no textures — skipped)', True)
            # collections
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)
            await ev("document.querySelector('#side .addrow').click()"); await pg.wait_for_timeout(300)   # v14.40: collections live under “+ Add…”
            await ev("[...document.querySelectorAll('.menu .mi, [role=menu] button, [role=menuitem]')].find(e => /^New collection/.test(e.textContent)).click()"); await pg.wait_for_timeout(300)
            await pg.fill('.modal-ov input', 'Test col'); await ev("document.querySelector('.modal-ov .btn.primary').click()"); await pg.wait_for_timeout(800)
            s = await st(); ok(name, 'collections: new collection is a step', s['undo'] == 'New collection', s['undo'])
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
            n0 = await ev("window.__viewer.lib.cols.length")
            await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(600)
            n1 = await ev("window.__viewer.lib.cols.map(c => c.name)")
            ok(name, 'collections: undo removes it, redo restores it', n0 == 0 and n1 == ['Test col'], f'{n0} -> {n1}')
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3])
            ok(name, 'no page errors', not perr, perr[:2])
        await b.close()
    f = [c for c in CHECKS if not c[2]]
    print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
