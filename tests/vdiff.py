"""v14.31 Version diff (Versions → Compare). Two versions of one file with known differences:
  Base (unchanged) · Gone (removed) · Mover (moved 3 m) · Changed (grown, so its old shape is removed and its new shape added)
  · New (added) · plus a second box the same size as Mover that stays put, so the moved part must pair with the right one.
Checks the counts, the colours, that the removed ghost sits where Gone was, Light quality draws changes only, Done puts the
model back, nothing loads until used, and the bar fits a phone."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'explode.py')).read().split('\nasync def main')[0])

def versions():
    d1 = _os.path.join(TMP, 'v1'); d2 = _os.path.join(TMP, 'v2'); _os.makedirs(d1, exist_ok=True); _os.makedirs(d2, exist_ok=True)
    common = [('Base', box(0, 0, 0, 1)), ('Twin', box(-4, 0, -3, 0.5))]
    v1 = common + [('Gone', box(4, 0, 0, 0.5)), ('Mover', box(-4, 0, 0, 0.5)), ('Changed', box(0, 3, 0, 0.5))]
    v2 = common + [('Mover', box(-4, 0, 3, 0.5)), ('Changed', box(0, 3, 0, 0.7)), ('New', box(0, -3, 0, 0.4))]
    f1, f2 = _os.path.join(d1, 'Diff test.glb'), _os.path.join(d2, 'Diff test.glb')
    open(f1, 'wb').write(glb(v1)); open(f2, 'wb').write(glb(v2)); return f1, f2

async def main():
    f1, f2 = versions()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for vp, tag in (({'width': 1366, 'height': 820}, 'desktop'), ({'width': 412, 'height': 915}, 'phone')):
            ctx = await b.new_context(viewport=vp, **({'is_mobile': True, 'has_touch': True} if tag == 'phone' else {}))
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=vd' + tag); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [f1]); await pg.wait_for_timeout(600)
            await import_and_wait(pg, [f2]); await pg.wait_for_timeout(600)
            await pg.evaluate("(() => { const b = [...document.querySelectorAll('.toast .toastact')].find(b => /Make it a new version/.test(b.textContent)); b && b.click(); })()")   # v14.53: it becomes version 2 by itself
            aid = await until(lambda: pg.evaluate("(() => { const a = window.__viewer.lib.assets.find(a => a.name.startsWith('Diff test') && (a.version || 1) === 2); return a ? a.id : null; })()"), 30)
            ok(f'the second file became version 2 ({tag})', bool(aid))
            if tag == 'desktop':
                ok('nothing of the diff loads until it is used', not await pg.evaluate("performance.getEntriesByType('resource').some(r => /vdiff/.test(r.name))"))
                ok('Compare versions is in command search', await pg.evaluate("window.__viewer.commands().some(c => c.title === 'Compare versions')"))
            await pg.evaluate("window.__viewer.setQuality('balanced')"); await pg.wait_for_timeout(300)   # this test machine counts as a low-end device, which would draw changes only
            await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.dialog(id)); })(" + json.dumps(aid) + ")")
            ok('Versions shows Compare next to version 1', await until(lambda: pg.evaluate("!!document.querySelector('.verbox [data-act=compare][data-ver=\"1\"]')"), 10))
            await pg.evaluate("document.querySelector('.verbox [data-act=compare][data-ver=\"1\"]').click()")
            st = await until(lambda: pg.evaluate("(async () => { const api = window.__viewer.feature('vdiff'); const a = api && await api; const s = a && a.state(); return s && s.on ? s : null; })()"), 40)
            c = st and st['counts']
            if tag == 'desktop':
                ok('unchanged: Base and the twin box (24 triangles)', c and c['same'] == 24, c)
                ok('added: New and the grown Changed (24 triangles)', c and c['added'] == 24, c)
                ok('removed: Gone and the old Changed (24 triangles)', c and c['removed'] == 24, c)
                ok('one part moved (Mover, 12 triangles)', c and c['movedParts'] == 1 and c['movedTris'] == 12, c)
                ghost = await pg.evaluate("(() => { let r = null; window.__viewer.scene.traverse(o => { if (o.isMesh && o.material && o.material.transparent && o.parent && o.parent.name === 'Version diff') { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; r = [b.min.toArray(), b.max.toArray()]; } }); return r; })()")
                ok('the red ghost is at Gone and the old Changed, not at the twin box that stayed', ghost and ghost[0][0] > -1 and ghost[1][0] > 4 and ghost[1][1] > 3, ghost)
                cols = await pg.evaluate("(() => { const r = {}; window.__viewer.scene.traverse(o => { if (o.isMesh && o.parent && o.parent.name === 'Version diff') r[o.material.color.getHexString()] = o.geometry.attributes.position.count / 3; }); return r; })()")
                ok('green added, red removed, yellow moved, grey unchanged', cols.get('37c86a') == 24 and cols.get('e5484d') == 24 and cols.get('f2c230') == 12 and cols.get('9aa0a8') == 24, cols)
                ok('the model itself is hidden while comparing, and nothing on it changed', st['modelHidden'] and await pg.evaluate("window.__viewer.model().children.length > 0"))
                bar = await pg.evaluate("document.getElementById('cmpBar') && document.getElementById('cmpBar').innerText")
                ok('the bar says what changed', bar and 'Version 1 → current' in bar and '24 added' in bar and '24 removed' in bar and '1 part moved' in bar, bar)
                await pg.evaluate("[...document.querySelectorAll('#cmpBar .cmpsw input')][0].click()"); await pg.wait_for_timeout(200)
                ok('switching off Unchanged hides the grey parts', not (await pg.evaluate("(async () => (await window.__viewer.feature('vdiff')).state())()"))['meshes']['same']['visible'])
                await pg.evaluate("document.getElementById('cmpDone').click()"); await pg.wait_for_timeout(300)
                left = await pg.evaluate("(() => { let n = 0; window.__viewer.scene.traverse(o => { if (o.name === 'Version diff') n++; }); return [n, window.__viewer.model().visible, !!document.getElementById('cmpBar')]; })()")
                ok('Done removes the colours and shows the model again', left == [0, True, False], left)
                await pg.evaluate("window.__viewer.setQuality('light')"); await pg.wait_for_timeout(300)
                st2 = await pg.evaluate("(async () => (await window.__viewer.feature('vdiff')).compare(" + json.dumps(aid) + ", 1))()")
                ok('on Light quality only the changes are drawn (comparing again is instant: no new download or parse)', st2 and st2['light'] and st2['meshes']['same'] is None and st2['meshes']['added']['tris'] == 24, st2)
                await pg.evaluate("window.__viewer.setQuality('balanced'); document.getElementById('cmpDone').click()")
                # view an old version → compare with current
                await pg.evaluate("(id => { window.__viewer.feature('versions').then(api => api.view(id, 1)); })(" + json.dumps(aid) + ")")
                await until(lambda: pg.evaluate("!!document.getElementById('verCmp')"), 20)
                await pg.evaluate("document.getElementById('verCmp').click()")
                ok('viewing an old version offers Compare with current', await until(lambda: pg.evaluate("!!document.getElementById('cmpBar')"), 30))
                await pg.evaluate("document.getElementById('cmpDone').click()")
            else:
                fit = await pg.evaluate("(() => { const b = document.getElementById('cmpBar'); if (!b) return 'none'; const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth + 1 && document.getElementById('cmpDone').getBoundingClientRect().height >= 32; })()")
                ok('on a phone the compare bar fits the screen', fit is True, fit)
                await pg.evaluate("document.getElementById('cmpDone') && document.getElementById('cmpDone').click()")
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        await b.close()
    n = sum(CHECKS); print(f"\nvdiff: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
