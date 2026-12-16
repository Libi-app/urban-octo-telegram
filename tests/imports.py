"""v14.6 (S2) import safety: real file type, zip bombs, deep trees, huge textures, no network, cancel, time limit,
nothing left behind after a failure - and every supported format still opens."""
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
import asyncio, sys, time
from playwright.async_api import async_playwright
IMP, FMT, BAD = FIX + 'imp/', FIX + 'fmt/', FIX + 'bad/'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:160]}")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 800})
        pg = await ctx.new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:200])); ev = pg.evaluate
        reqs = []; pg.on('request', lambda r: reqs.append(r.url))
        await pg.goto('http://localhost:8765/?v=imp'); await pg.wait_for_timeout(1200); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
        await ev("""window.__toasts = []; new MutationObserver(() => { const t = document.querySelector('.toast'); if (t && t.textContent) window.__toasts.push(t.textContent); }).observe(document.querySelector('.toast'), { childList: true, characterData: true, subtree: true })""")
        count = lambda: ev("window.__viewer.lib.assets.length")

        async def imp(paths, wait=20, during=None):
            n0 = len(await ev("window.__toasts"))
            await pg.set_input_files('#fileInput', paths)
            if during: await during()
            t0 = time.time()
            while time.time() - t0 < wait:
                await pg.wait_for_timeout(300)
                ts = await ev("window.__toasts")
                if any(('Import problem' in t or 'Imported' in t or 'Import cancelled' in t) for t in ts[n0:]): break
            await pg.wait_for_timeout(400)
            return ' || '.join((await ev("window.__toasts"))[n0:])

        # --- every supported format still opens
        good = [FMT + f for f in ['knot.obj', 'knot.stl', 'knot_bin.stl', 'knot.ply', 'quad.dae', 'tetra.3mf', 'morph-translation.fbx']] + [BAD + 'Stork.glb']
        for f in good:
            c0 = await count(); t = await imp([f], 40)
            ok(f'valid {f.split("/")[-1]} still imports', await count() == c0 + 1, t)

        # --- real file type
        c0 = await count()
        t = await imp([IMP + 'duck_renamed.stl']); ok('GLB renamed .stl → refused, names the real type', 'not a real STL' in t and 'look like GLB' in t, t)
        t = await imp([IMP + 'text_as.glb']); ok('text renamed .glb → refused', 'not a real GLB' in t, t)
        t = await imp([IMP + 'png_as.fbx']); ok('image renamed .fbx → refused', 'not a real FBX' in t, t)
        t = await imp([IMP + 'notzip.3mf']); ok('broken zip named .3mf → refused cleanly', 'Import problem' in t and 'damaged' in t, t)
        # --- zip bombs
        t = await imp([IMP + 'bomb.3mf']); ok('zip bomb (150 KB → 150 MB) → refused before unpacking', 'zip bomb' in t, t)
        t = await imp([IMP + 'many.3mf'], 30); ok('zip with 21,000 files → refused', 'too many' in t, t)
        # --- deep tree
        t = await imp([IMP + 'deep.gltf'], 30); ok('1,500-level deep hierarchy → refused', 'levels deep' in t, t)
        ok('none of the refused files were added', await count() == c0, f'{c0} -> {await count()}')
        ok('nothing half-saved in storage either', await ev("(async () => { const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); return await new Promise(r => { const q = db.transaction('assets').objectStore('assets').count(); q.onsuccess = () => r(q.result); }); })()") == c0)

        # --- huge texture is scaled down, model still opens
        c0 = await count(); t = await imp([IMP + 'bigtex.gltf'], 30)
        ok('10,000 px texture: model imports', await count() == c0 + 1, t)
        ok('10,000 px texture: scaled down with a notice', 'scaled down' in t, t)
        side = await ev("(() => { let m = 0; window.__viewer.scene.traverse(o => { if (o.material && o.material.map && o.material.map.image) m = Math.max(m, o.material.map.image.width); }); return m; })()")
        ok('texture in the viewer is within the limit', 0 < side <= 8192, side)

        # --- no network requests from a model
        reqs.clear(); c0 = await count(); t = await imp([IMP + 'netref.gltf'], 30)
        ext_req = [u for u in reqs if 'example.com' in u or 'missing_local' in u]
        ok('model naming outside / missing files makes no network request', not ext_req, ext_req)
        ok('…and still imports, reporting the missing files', await count() == c0 + 1, t)

        # --- cancel
        c0 = await count()
        async def cancel_soon():
            for _ in range(60):
                await pg.wait_for_timeout(100)
                if await ev("!document.getElementById('loadCancel').hidden"): break
            await ev("document.getElementById('loadCancel').click()")
        t = await imp([IMP + 'big.obj'], 30, cancel_soon)
        ok('Cancel stops an import, calmly worded', 'Import cancelled.' in t and 'Import problem' not in t, t)
        ok('cancelled import adds nothing', await count() == c0)
        ok('Cancel button gone afterwards', await ev("document.getElementById('loadCancel').hidden"))
        # Escape also cancels
        async def esc_soon():
            for _ in range(60):
                await pg.wait_for_timeout(100)
                if await ev("!document.getElementById('loadCancel').hidden"): break
            await pg.keyboard.press('Escape')
        t = await imp([IMP + 'big.obj'], 30, esc_soon)
        ok('Escape cancels too', 'Import cancelled.' in t and await count() == c0, t)
        # --- time limit (shortened for the test)
        await ev("window.__viewer.importLim.hardMs = 400")
        t = await imp([IMP + 'big.obj'], 30)
        ok('time limit stops a job that runs too long', 'Stopped after' in t and await count() == c0, t)
        await ev("window.__viewer.importLim.hardMs = 600000")
        # --- after all that, a normal import and open still work (workers recreated)
        c0 = await count(); t = await imp([IMP + 'big.obj'], 180)
        ok('after cancels, a big OBJ imports normally (background reader restarted)', await count() == c0 + 1, t)
        await ev("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => /stork/i.test(a.name)).id)")
        for _ in range(120):
            if 'stork' in (await ev("document.getElementById('subtitle').textContent")).lower(): break
            await pg.wait_for_timeout(250)
        ok('opening from the library still works', 'stork' in (await ev("document.getElementById('subtitle').textContent")).lower())
        ok('no uncaught page errors', not perr, perr[:3])
        await b.close()
    print(f"\n{sum(CHECKS)}/{len(CHECKS)} passed"); sys.exit(0 if all(CHECKS) else 1)
asyncio.run(main())
