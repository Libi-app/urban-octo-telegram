"""v14.19 (Phase 3 · Part 4) Library polish: the model menu in sections, one Manage menu for looking after the library,
(the footer stays Settings only, as decided in v14.3), and empty views that say why they are empty and offer the way out."""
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
async def empty(pg): return await pg.evaluate("""(() => { const e = document.querySelector('#libGrid .libempty'); if (!e) return null;
    return { kind: e.dataset.empty || '', big: (e.querySelector('.big') || {}).textContent || '', hint: (e.querySelector('.hint') || {}).textContent || '', acts: [...e.querySelectorAll('.acts .btn')].map(b => b.textContent) }; })()""")
async def act(pg, label): return await pg.evaluate("(t => { const b = [...document.querySelectorAll('#libGrid .libempty .acts .btn')].find(x => x.textContent.startsWith(t)); if (b) { b.click(); return true; } return false; })(" + json.dumps(label) + ")")
async def view(pg, col):
    if not await pg.evaluate("getComputedStyle(document.getElementById('library')).display !== 'none'"):
        await pg.evaluate("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)
    await pg.evaluate("(c => { window.__viewer.lib.col = c; window.__viewer.lt.render(); })(" + json.dumps(col) + ")"); await pg.wait_for_timeout(300)
async def menu(pg): return await pg.evaluate("[...document.querySelectorAll('.menu > *')].map(x => x.classList.contains('msep') ? '---' : x.classList.contains('mh') ? '#' + x.textContent : x.textContent.trim())")
async def close_menu(pg): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for vw, vh, tag in ((1366, 820, 'desktop'), (412, 915, 'phone')):
            ctx = await b.new_context(viewport={'width': vw, 'height': vh})
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=tidy' + tag); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await pg.evaluate("document.getElementById('backBtn').click()"); await pg.wait_for_timeout(600)   # to the library
            await pg.evaluate("window.__viewer.lt.remove(window.__viewer.lib.assets.map(a => a.id))"); await pg.wait_for_timeout(600)   # the first-run sample
            await view(pg, 'all')
            if tag == 'desktop':
                e = await empty(pg)
                ok('an empty library says so and offers a sample', e and e['big'] == 'Your library is empty' and e['acts'] == ['Try a sample model'], e)
            await import_and_wait(pg, [DUCK]); await import_and_wait(pg, [STORK])
            await view(pg, 'all')
            # the model menu, in sections
            await pg.evaluate("document.querySelector('#libGrid .card .more, #libGrid [data-id] .more').click()"); await pg.wait_for_timeout(300)
            m = await menu(pg)
            if tag == 'desktop':
                ok('the model menu is grouped: Open and Find similar, then Organize, File, and Delete last', m[:2] == ['Open', 'Find similar'] and '#Organize' in m and '#File' in m and m.index('#Organize') < m.index('#File') and m[-2] == '---' and m[-1].startswith('Delete'), m)
                ok('…with nothing lost from before', all(any(x.startswith(k) for x in m) for k in ('Rename', 'Collections', 'Tags', 'Licence', 'Versions', 'Rebuild thumbnails')), m)
                ok('arrow keys skip the section labels', await pg.evaluate("(() => { const m = document.querySelector('.menu'); m.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); m.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); return document.activeElement.classList.contains('mi'); })()"))
            fits = await pg.evaluate("(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1; })()")
            ok(f'the model menu fits the screen ({tag})', fits)
            await close_menu(pg)
            ok(f'the library footer still shows Settings only ({tag})', await pg.evaluate("[...document.querySelectorAll('.lib-foot button')].filter(b => b.offsetParent).map(b => b.textContent).join('|') === 'Settings'"))
            if tag == 'desktop':
                # empty views
                await pg.fill('#q', 'zzzz'); await pg.wait_for_timeout(300)
                e = await empty(pg)
                ok('a search with no results names the search and offers to clear it', e and '“zzzz”' in e['big'] and 'Clear search' in e['acts'] and 'all 2 models' in e['hint'], e)
                await act(pg, 'Clear search'); await pg.wait_for_timeout(300)
                ok('Clear search brings the models back', await pg.evaluate("document.getElementById('q').value === '' && document.querySelectorAll('#libGrid [data-id]').length === 2"))
                await pg.evaluate("window.__viewer.lib.flt.fav = true; window.__viewer.lt.render()"); await pg.wait_for_timeout(300)
                e = await empty(pg)
                ok('filters that hide everything say so and offer to clear them', e and e['big'] == 'Nothing matches these filters' and e['acts'] == ['Clear filter'], e)
                await act(pg, 'Clear filter'); await pg.wait_for_timeout(300)
                ok('Clear filter brings the models back', await pg.evaluate("!window.__viewer.lib.flt.fav && document.querySelectorAll('#libGrid [data-id]').length === 2"))
                await view(pg, 'fav'); e = await empty(pg)
                ok('no favorites yet: says how to add one', e and e['big'] == 'No favorites yet' and '☆' in e['hint'] and e['acts'] == ['Show all models'], e)
                await act(pg, 'Show all models'); await pg.wait_for_timeout(300)
                ok('Show all models goes back to everything', await pg.evaluate("window.__viewer.lib.col === 'all' && document.querySelectorAll('#libGrid [data-id]').length === 2"))
                await pg.evaluate("window.__viewer.lt.putCol({ id: 'c_tidy', name: 'Props', createdAt: Date.now() })")
                await view(pg, 'c_tidy'); e = await empty(pg)
                ok('an empty collection is named and says how to add models', e and e['big'] == 'Props is empty' and 'Collections' in e['hint'], e)
                duck = await pg.evaluate("window.__viewer.lib.assets.find(a => a.mainName === 'duck.glb').id")
                await pg.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.collectionIds = ['c_tidy']; return window.__viewer.lt.put(a); })(" + json.dumps(duck) + ")")
                await view(pg, 'c_tidy'); await pg.fill('#q', 'stork'); await pg.wait_for_timeout(300)
                e = await empty(pg)
                ok('a search inside a collection offers to search all models, with the count', e and 'Props' in e['hint'] and 'Search all models (1)' in e['acts'], e)
                await act(pg, 'Search all models'); await pg.wait_for_timeout(300)
                ok('…which keeps the search and shows the match', await pg.evaluate("window.__viewer.lib.col === 'all' && document.getElementById('q').value === 'stork' && document.querySelectorAll('#libGrid [data-id]').length === 1"))
                await pg.fill('#q', ''); await pg.wait_for_timeout(200)
                await pg.evaluate("window.__viewer.lib.cols.splice(0); window.__viewer.lib.col = 'cols'; window.__viewer.lt.render()"); await pg.wait_for_timeout(300)
                e = await empty(pg)
                ok('no collections yet: explains them and offers New and starter collections', e and e['big'] == 'No collections yet' and e['acts'] == ['New collection', 'Add starter collections'], e)
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        await b.close()
    n = sum(CHECKS); print(f"\ntidy: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
