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
            await pg.goto('http://localhost:8765/?v=lgui'); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            ok(name, 'start screen (no model yet): no strip', await ev("document.getElementById('moodStrip').hidden"), await ev("[location.hash, document.getElementById('subtitle').textContent]"))
            await import_and_wait(pg, [FIX + 'bad/duck.glb'])
            strip = "!document.getElementById('moodStrip').hidden"
            ok(name, 'strip default: on for desktop, off for phone', (await ev(strip)) == (name == 'desktop'), await ev(strip))
            if name == 'phone': await ev("moodSet(true)") if False else await ev("document.querySelector('.ritem[data-sec=light], .tabs [data-tab=light]').click()")
            else: await ev("document.querySelector('.ritem[data-sec=light]').click()")
            await pg.wait_for_timeout(800)
            ok(name, 'presets show as tiles', await ev("document.querySelectorAll('#lgPList .lgtile img').length") >= 3)
            ok(name, 'tiles visible with a model open', await ev("!document.getElementById('lgPre').hidden"))
            total = await ev("(async () => { let n = 0; for (const t of [...document.querySelectorAll('.lgtab')].map(b => b.textContent)) { [...document.querySelectorAll('.lgtab')].find(b => b.textContent === t).click(); n += document.querySelectorAll('#lgPList .lgtile').length; } return n; })()")
            ok(name, 'every preset has a tile', total == await ev("Object.values(LPRESETS).filter(v => v.g !== 'map').length") if False else total == len(await ev("window.__viewer.lighting.presets()")), total)
            t0 = await ev("(() => { const t = performance.now(); for (let i = 0; i < 10; i++) window.__viewer.lighting.swatch('mapgolden'); return (performance.now() - t) / 10; })()") if False else None
            await ev("[...document.querySelectorAll('.lgtab')].find(b => b.textContent === 'Night').click()"); await pg.wait_for_timeout(200)
            await ev("document.querySelector('#lgPList .lgtile-b').click()"); await pg.wait_for_timeout(1200)
            pr = await ev("window.__viewer.getRig()")
            ok(name, 'a tile turns lighting on and applies it', pr['on'] and pr['preset'] == 'moonlit', pr['preset'])
            ok(name, 'the used tile is marked', await ev("document.querySelector('#lgPList .lgtile.on span').textContent") == 'Moonlit night')
            st = await ev("window.__viewer.hist.state()"); ok(name, 'applying a tile can be undone', st['undo'] in ('Lighting preset', 'Turn lighting on'), st['undo'])
            # star → strip
            await ev("document.querySelector('#lgPList .lgtile.on .lgtile-f').click()"); await pg.wait_for_timeout(300)
            fav = await ev("JSON.parse(localStorage.getItem('lg.fav'))")
            ok(name, 'star toggles a preset off the strip', 'moonlit' not in fav, fav)
            await ev("[...document.querySelectorAll('.lgtab')].find(b => b.textContent === 'Weather').click()"); await pg.wait_for_timeout(200)
            await ev("[...document.querySelectorAll('#lgPList .lgtile-f')].slice(-2).forEach(b => b.click())"); await pg.wait_for_timeout(300)
            fav = await ev("JSON.parse(localStorage.getItem('lg.fav'))")
            ok(name, 'stars keep adding (no oldest dropped)', len(fav) == 7 and fav[0] == 'threepoint', fav)
            if name == 'phone':
                await ev("document.getElementById('lgMood').click()"); await pg.wait_for_timeout(300)
                ok(name, 'phone: strip can be switched on', await ev(strip))
            n = await ev("document.querySelectorAll('#moodStrip .mood:not(.more)').length")
            shown = 6 if name == 'desktop' else 4
            ok(name, f'strip shows the first {shown} favourites as buttons', n == shown, n)
            ok(name, '⋯ shows how many more are inside', await ev("(document.querySelector('#moodStrip .mood.more b') || {}).textContent") == f'+{7 - shown}')
            await ev("document.querySelector('#moodStrip .mood.more').click()"); await pg.wait_for_timeout(300)
            items = await ev("[...document.querySelectorAll('.moodpop button')].map(b => b.textContent)")
            ok(name, '⋯ opens the extra favourites + All presets', len(items) == 7 - shown + 1 and items[-1] == 'All presets…', items)
            await ev("document.querySelector('.moodpop button').click()"); await pg.wait_for_timeout(1200)
            ok(name, 'a favourite inside ⋯ applies and closes the menu', await ev("!document.querySelector('.moodpop')") and (await ev("window.__viewer.getRig()"))['preset'] == fav[shown], (await ev("window.__viewer.getRig()"))['preset'])
            ok(name, '⋯ is marked when the mood in use is inside it', await ev("document.querySelector('#moodStrip .mood.more').classList.contains('on')"))
            await ev("document.querySelector('#moodStrip .mood[aria-label=\"Lighting: Golden hour\"]').click()"); await pg.wait_for_timeout(1200)
            ok(name, 'strip button applies its preset', (await ev("window.__viewer.getRig()"))['preset'] == 'mapgolden')
            ok(name, 'strip marks the one in use', await ev("document.querySelector('#moodStrip .mood.on').getAttribute('aria-label')") == 'Lighting: Golden hour')
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(900)
            ok(name, 'Ctrl+Z goes back to the previous mood', (await ev("window.__viewer.getRig()"))['preset'] == fav[shown], (await ev("window.__viewer.getRig()"))['preset'])
            # advanced
            ok(name, 'Advanced is closed by default; Turn all lights is out in the open, not under it (v14.39)', await ev("!document.getElementById('lgAdv').open && !document.querySelector('#lgAdv #lgRotY') && !!document.querySelector('#lgTurn #lgRotY') && !!document.querySelector('#lgAdv #lgDirsBtn')"))
            # custom preset → Mine
            await ev("[...document.querySelectorAll('.lgtab')].find(b => b.textContent === 'Mine').click()"); await pg.wait_for_timeout(200)
            await ev("document.querySelector('.lgp-add').click()"); await pg.wait_for_timeout(400)
            await ev("(() => { const i = document.querySelector('.lgname input'); i.value = 'Test mood'; document.querySelectorAll('.lgname .aic-btns button')[0].click(); })()"); await pg.wait_for_timeout(500)
            ok(name, 'saved preset appears under Mine with a picture', await ev("[...document.querySelectorAll('#lgPList .lgtile span')].some(s => s.textContent === 'Test mood') && !!document.querySelector('#lgPList .lgtile img').src.startsWith('data:image/png')"))
            # library hides the strip; ⋯ opens the panel
            await ev("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(500)
            ok(name, 'strip hidden in the library again', await ev("document.getElementById('moodStrip').hidden"))
            await ev("window.__viewer.cmdk && 0"); await ev("showView('viewer')") if False else await ev("document.querySelector('#libGrid [data-id]') && window.__viewer.openAsset(document.querySelector('#libGrid [data-id]').dataset.id)"); await pg.wait_for_timeout(3500)
            await ev("document.getElementById('panel').classList.contains('hidden') || document.querySelector('.ritem[data-sec=light]').click()"); await pg.wait_for_timeout(300)
            await ev("document.querySelector('#moodStrip .mood.more').click()"); await pg.wait_for_timeout(300); await ev("[...document.querySelectorAll('.moodpop button')].pop().click()"); await pg.wait_for_timeout(500)
            ok(name, '⋯ → All presets opens the Light panel with the tiles', await ev("!document.getElementById('panel').classList.contains('hidden') && document.querySelector('.tabs .on').dataset.tab === 'light' && !document.getElementById('lgPList').hidden"))
            # v13.9.1: every group tab can be reached (no hidden sideways scroll)
            row = "document.querySelector('.lgtabs')"
            h1 = await ev(f"{row}.getBoundingClientRect().height")
            ok(name, 'group tabs sit on one row', h1 < 44, h1)
            if name == 'desktop':
                box = await ev(f"(() => {{ const r = {row}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
                await pg.mouse.move(box[0], box[1]); await pg.mouse.wheel(0, 600); await pg.wait_for_timeout(400)
                ok(name, 'mouse wheel scrolls the tabs sideways', await ev(f"{row}.scrollLeft") > 0, await ev(f"{row}.scrollLeft"))
            else:
                await ev(f"{row}.scrollLeft = 9999"); await pg.wait_for_timeout(200)
            last = await ev("(() => { const t = [...document.querySelectorAll('.lgtab')].pop(), host = document.querySelector('.lgtabs').getBoundingClientRect(), r = t.getBoundingClientRect(); return r.right <= host.right + 1 && r.left >= host.left - 1; })()")
            ok(name, 'the last tab (Mine) can be scrolled into view', last)
            ok(name, 'no arrows on the presets', await ev("!document.querySelector('#lgPList .hsx-a')"))
            await ev("[...document.querySelectorAll('.lgtab')].find(b => b.textContent === 'Studio').click()"); await pg.wait_for_timeout(300); await ev("document.querySelector('.lgtiles').scrollTop = 0"); await pg.wait_for_timeout(100)
            g = await ev("(() => { const g = document.querySelector('.lgtiles'), t = [...g.children].map(c => c.getBoundingClientRect()), gr = g.getBoundingClientRect(); const vis = t.filter(r => r.top >= gr.top - 1 && r.bottom <= gr.bottom + 1).length; return [g.children.length, vis, g.scrollHeight > g.clientHeight, getComputedStyle(g).overflowY]; })()")
            ok(name, 'tiles box shows 4 at once, scrolls down when there are more', g[1] >= min(4, g[0]) and (g[2] == (g[0] > 4)) and g[3] == 'auto', g)
            # v14.38.1: a long name ("Cinematic teal & orange") stretched its column, shrank the other and scrolled the box sideways
            lay = await ev("""(async () => { const out = []; for (const t of [...document.querySelectorAll('.lgtab')].map(b => b.textContent)) { [...document.querySelectorAll('.lgtab')].find(b => b.textContent === t).click(); await new Promise(r => requestAnimationFrame(r));
                const g = document.querySelector('.lgtiles'); if (!g || !g.children.length) continue; const w = [...g.children].map(c => Math.round(c.getBoundingClientRect().width)); out.push([t, Math.min(...w), Math.max(...w), g.scrollWidth - g.clientWidth]); } return out; })()""")
            bad = [x for x in lay if x[2] - x[1] > 1 or x[3] > 1]
            ok(name, 'every preset tile is the same width, and long names never push the box sideways', not bad, bad or lay[:3])
            await ev("[...document.querySelectorAll('.lgtab')].find(b => b.textContent === 'Studio').click()"); await pg.wait_for_timeout(200)
            if name == 'desktop':
                box = await ev("(() => { const r = document.querySelector('.lgtiles').getBoundingClientRect(); return [r.x + r.width / 2, r.y + 20]; })()")
                sl0 = await ev("document.querySelector('.lgtiles').scrollLeft")
                await pg.mouse.move(box[0], box[1]); await pg.mouse.wheel(0, 120); await pg.wait_for_timeout(300)
                ok(name, 'wheel over the tiles never scrolls them sideways', await ev("document.querySelector('.lgtiles').scrollLeft") == 0 and sl0 == 0)
            # v13.9.1: ⋯ also works when the panel is minimised, on another section, or the tiles were collapsed
            await ev("document.querySelector('.ritem[data-sec=view]').click()"); await pg.wait_for_timeout(300)
            await ev("(() => { const m = document.querySelector('#panel .phead .pmin'); if (m && !document.getElementById('panel').classList.contains('min')) m.click(); })()"); await pg.wait_for_timeout(300)
            await ev("localStorage.setItem('lg.plist', '0')")
            mn = await ev("document.getElementById('panel').classList.contains('min')")
            await ev("document.querySelector('#moodStrip .mood.more').click()"); await pg.wait_for_timeout(300); await ev("[...document.querySelectorAll('.moodpop button')].pop().click()"); await pg.wait_for_timeout(700)
            ok(name, '⋯ → All presets opens the tiles from a minimised panel on another section', await ev("!document.getElementById('panel').classList.contains('hidden') && !document.getElementById('panel').classList.contains('min') && document.querySelector('.tabs .on').dataset.tab === 'light' && !document.getElementById('lgPList').hidden"), f'was minimised: {mn}')
            await ev("document.querySelector('#moodStrip .mood.more').click()"); await pg.wait_for_timeout(300); await ev("[...document.querySelectorAll('.moodpop button')].pop().click()"); await pg.wait_for_timeout(500)
            ok(name, 'doing it again keeps the panel open (no toggle shut)', await ev("!document.getElementById('panel').classList.contains('hidden') && document.querySelector('.tabs .on').dataset.tab === 'light'"))
            ms = await ev("(() => { const t = performance.now(); for (let i = 0; i < 10; i++) window.__viewer.lighting.swatch('mapgolden'); return (performance.now() - t) / 10; })()")
            ok(name, 'a tile picture takes under 10 ms here (software rendering)', ms < 10 * _TS, f'{ms:.1f} ms (limit {10 * _TS:.0f} ms on this machine)')
            await ev("window.__viewer.lighting.mood(false)"); await pg.wait_for_timeout(200)
            ok(name, 'switching the strip off hides it', await ev("document.getElementById('moodStrip').hidden"))
            errs = await ev("window.__viewer.errs().map(e => (e.where || '') + ': ' + (e.msg || e.message || ''))")
            ok(name, 'no Libi errors', not errs, errs[:3]); ok(name, 'no page errors', not perr, perr[:2])
            await ctx.close()
        await b.close()
    f = [c for c in CHECKS if not c[2]]; print(f"TOTAL {len(CHECKS) - len(f)} / {len(CHECKS)} pass")
asyncio.run(main())
