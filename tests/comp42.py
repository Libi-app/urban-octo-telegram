"""v14.42 (owner requests): Composition cleanup and extras.
  - Composition's left toolbar has no Measure/Pin/Clear/Pins (Viewer keeps them); Shot, Turntable, Variants, Backdrop stay.
  - The scene panel is the right toolbar's "Scene" section: it and Light take turns; with both closed the view is clear.
  - Hiding the side menu in Composition leaves a show tab that isn't covered by the panel (owner: "no arrow to reappear").
  - On a phone the scene panel sits above the toolbar instead of on top of it.
  - The accent colour follows Settings → Dashboard colours (Cyan keeps the blue).
  - Five more code-made environments (picture scenes).
  - Ready-made people and vehicles in the Add model picker; saved to the Library once, tagged Ready-made, real sizes.
  - Library thumbnails follow the variant picked in the Viewer; old thumbnails of textured models are redrawn once."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
VIS = "ids => ids.map(id => { const e = document.getElementById(id); return !!(e && e.offsetParent); })"
ST = "(() => ({ sc: document.body.classList.contains('comp-sc'), cp: getComputedStyle(document.querySelector('.cpanel')).display !== 'none', panel: !document.getElementById('panel').classList.contains('hidden'), on: [...document.querySelectorAll('#rail .ritem.on')].map(b => b.dataset.sec), items: [...document.querySelectorAll('#rail .ritem')].filter(b => b.offsetParent).map(b => b.dataset.sec) }))()"
RI = "sec => document.querySelector('#rail .ritem[data-sec=' + sec + ']').click()"
THUMB = """async id => { const t = await window.__viewer.lt.thumbs(id); return t && t.hero ? t.hero.data.byteLength + ':' + [...new Uint8Array(t.hero.data).slice(-64)].join('.') : ''; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=c42&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(500)
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id")
        # left toolbar
        tools = ['measBtn', 'pinBtn', 'toolClear', 'pinsEye', 'vtShot', 'vtTurn', 'vtVar', 'vtBg']
        v = await pg.evaluate(VIS, tools)
        ok('Viewer keeps Measure, Pin, Clear and Pins', all(v[:4]) and all(v[4:]), v)
        await pg.evaluate("document.getElementById('measBtn').click()")
        await pg.evaluate("location.hash = '#composition'"); await pg.wait_for_timeout(1500)
        v = await pg.evaluate(VIS, tools)
        ok('Composition’s left toolbar: Shot, Turntable, Variants, Backdrop only', not any(v[:4]) and all(v[4:]), v)
        ok('Measure was switched off on the way in', not await pg.evaluate("document.getElementById('measBtn').classList.contains('on')"))
        # Scene section
        await cs(pg, f"await a.add('{did}');"); await pg.wait_for_timeout(500)
        s = await pg.evaluate(ST)
        ok('the right toolbar has Scene and Light in Composition', s['items'] == ['cscene', 'light'], s)
        ok('it arrives with Scene open', s['sc'] and s['cp'] and s['on'] == ['cscene'], s)
        await pg.evaluate(RI, 'light'); await pg.wait_for_timeout(500); s = await pg.evaluate(ST)
        ok('Light opens and the scene panel steps aside', s['panel'] and not s['cp'] and s['on'] == ['light'], s)
        await pg.evaluate(RI, 'light'); await pg.wait_for_timeout(500); s = await pg.evaluate(ST)
        ok('closing Light leaves the view clear', not s['panel'] and not s['cp'] and s['on'] == [], s)
        await pg.evaluate(RI, 'cscene'); await pg.wait_for_timeout(400); s = await pg.evaluate(ST)
        ok('Scene brings the scene panel back', s['cp'] and s['on'] == ['cscene'], s)
        await pg.evaluate("document.getElementById('railHide').click()"); await pg.wait_for_timeout(600)
        top = await pg.evaluate("(() => { const s = document.getElementById('railShow'), r = s.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !s.hidden && r.width > 0 && (e === s || s.contains(e)); })()")
        ok('with the menu hidden, its show tab is visible and clickable (not under the panel)', top)
        await pg.evaluate("document.getElementById('railShow').click()"); await pg.wait_for_timeout(500)
        ok('…and it brings the menu back', (await pg.evaluate(ST))['items'] == ['cscene', 'light'])
        await pg.evaluate("location.hash = '#viewer'"); await pg.wait_for_timeout(800)
        ok('the Scene button is Composition-only', 'cscene' not in (await pg.evaluate(ST))['items'] and not await pg.evaluate("document.body.classList.contains('comp-sc')"))
        # accent
        acc = lambda: pg.evaluate("[getComputedStyle(document.documentElement).getPropertyValue('--ac1').trim(), getComputedStyle(document.querySelector('#dnav [aria-selected=true]')).backgroundColor]")
        a0 = await acc()
        await pg.evaluate("(() => { const b = [...document.querySelectorAll('button')].find(b => /Settings/.test(b.getAttribute('aria-label') || b.title || '')); b.click(); })()"); await pg.wait_for_timeout(500)
        await pg.evaluate("[...document.querySelectorAll('.hudpre .btn')].find(b => b.title === 'Emerald').click()"); await pg.wait_for_timeout(500)
        a1 = await acc()
        import re
        rgb = lambda s: [int(x) for x in re.findall(r'\d+', s)[:3]]
        g = rgb(a1[1])
        ok('Cyan keeps Libi’s blue', a0[0] == '#66c0f4', a0)
        ok('Emerald turns the accent and the selected tab green', a1[0] != '#66c0f4' and g[1] > g[0] + 40 and g[1] > g[2] + 20, a1)
        await pg.evaluate("[...document.querySelectorAll('.hudpre .btn')].find(b => b.title === 'Cyan').click()"); await pg.wait_for_timeout(400)
        ok('back to Cyan, back to blue', (await acc())[0] == '#66c0f4')
        await pg.evaluate("document.querySelectorAll('.modal-ov').forEach(m => m.remove())")
        # environments
        await pg.evaluate("location.hash = '#composition'"); await pg.wait_for_timeout(1000)
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(600)
        pics = await pg.evaluate("[...document.querySelectorAll('#bdPop .bdt[data-pic]')].map(b => b.dataset.id)")
        ok('9 picture scenes, including the 5 new environments', len(pics) == 9 and all(x in pics for x in ['city', 'park', 'garage', 'desert', 'nightcity']), pics)
        for id in ['city', 'park', 'garage', 'desert', 'nightcity']:
            await pg.evaluate("id => document.querySelector('#bdPop .bdt[data-id=' + id + ']').click()", id); await pg.wait_for_timeout(250)
        st = await pg.evaluate("(async () => (await window.__viewer.feature('backdrop')).state())()")
        ok('a new environment is behind the scene and lights it', st['id'] == 'nightcity' and st['lights'], st)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=dark]').click()"); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        # ready-made
        await pg.evaluate("document.querySelector('#compPanel [data-a=add]').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('.cmptabs [data-t=ready]').click()"); await pg.wait_for_timeout(300)
        rm = await pg.evaluate("[...document.querySelectorAll('.cmpcard[data-rm]')].map(b => b.dataset.rm)")
        ok('the picker’s Ready-made tab offers 5 vehicles and 5 people', len(rm) == 10 and 'sedan' in rm and 'walking' in rm, rm)
        n0 = await pg.evaluate("window.__viewer.lib.assets.length")
        await pg.evaluate("document.querySelector('.cmpcard[data-rm=sedan]').click()")
        for _ in range(40):
            await pg.wait_for_timeout(250)
            if await pg.evaluate("window.__viewer.lib.assets.some(a => a.readyMade === 'sedan')") and (await cs(pg, "return a.state().items.length;")) == 2: break
        await pg.wait_for_timeout(800)
        sa = await pg.evaluate("(() => { const a = window.__viewer.lib.assets.find(a => a.readyMade === 'sedan'); return a ? { name: a.name, tags: a.tags, } : null; })()")
        ok('picking Sedan saves it to the Library, tagged Ready-made', sa and sa['name'] == 'Sedan' and 'Ready-made' in (sa['tags'] or []), sa)
        ok('…and adds it to the scene', (await cs(pg, "return a.state().items.map(i => i.name);"))[-1] == 'Sedan')
        sid = await pg.evaluate("window.__viewer.lib.assets.find(a => a.readyMade === 'sedan').id")
        ok('…with a Library picture', bool(await pg.evaluate(THUMB, sid)))
        await pg.evaluate("document.querySelector('#compPanel [data-a=add]').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.querySelector('.cmptabs [data-t=ready]').click()"); await pg.wait_for_timeout(300)
        ok('the second time its card shows its picture', await pg.evaluate("!!document.querySelector('.cmpcard[data-rm=sedan] img')"))
        await pg.evaluate("document.querySelector('.cmpcard[data-rm=sedan]').click()"); await pg.wait_for_timeout(1500)
        ok('…and adding it again reuses it (no second Library copy)', await pg.evaluate("window.__viewer.lib.assets.filter(a => a.readyMade === 'sedan').length") == 1 and await pg.evaluate("window.__viewer.lib.assets.length") == n0 + 1)
        sizes = await pg.evaluate("""(async () => { const R = await window.__viewer.feature('readymade'), out = {}; for (const id of ['sedan', 'pickup', 'standing', 'sitting', 'child', 'bicycle']) { const o = R.build(id); o.updateMatrixWorld(true); const box = new (await import('three')).Box3().setFromObject(o); out[id] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z, box.min.y].map(v => +v.toFixed(2)); } return out; })()""")
        ok('real-world sizes: sedan about 4.6 m long, pickup 5.3 m', 4.4 <= sizes['sedan'][2] <= 4.9 and 5.1 <= sizes['pickup'][2] <= 5.6, sizes)
        ok('people: about 1.75 m tall, child about 1.2 m, sitting about 1.3 m', 1.65 <= sizes['standing'][1] <= 1.85 and 1.1 <= sizes['child'][1] <= 1.3 and 1.1 <= sizes['sitting'][1] <= 1.45, sizes)
        ok('everything stands on the floor', all(abs(v[3]) < 0.02 for v in sizes.values()), sizes)
        ok('vehicles face forward: headlights at the front (+z)', await pg.evaluate("""(async () => { const T = await import('three'); const R = await window.__viewer.feature('readymade'); const o = R.build('sedan'); o.updateMatrixWorld(true); let hz = 0, tz = 0; o.traverse(m => { if (m.name === 'Headlight') hz = m.position.z; if (m.name === 'Tail light') tz = m.position.z; }); const bb = new T.Box3().setFromObject(o.getObjectByName('Cabin')); return hz > 0 && tz < 0 && (bb.max.z + bb.min.z) / 2 < 0.4; })()"""))
        # thumbnails follow the variant (Viewer)
        await pg.evaluate(f"window.__viewer.openAsset('{did}')"); await pg.wait_for_timeout(3000)
        t0 = await pg.evaluate(THUMB, did)
        await pg.evaluate("(async () => { const v = await window.__viewer.feature('variants'); const x = await v.create('Blue'); await v.edit(x.id, 0, 'color', '#2040ff'); })()"); await pg.wait_for_timeout(3500)
        t1 = await pg.evaluate(THUMB, did)
        ok('a variant picked in the Viewer redraws the Library picture', t0 and t1 and t1 != t0)
        await pg.evaluate("(async () => { const v = await window.__viewer.feature('variants'); await v.choose('orig'); })()"); await pg.wait_for_timeout(3500)
        ok('…and Original puts it back', await pg.evaluate(THUMB, did) != t1)
        # repair: a textured model whose thumbnail predates v14.42
        await pg.evaluate(f"(async () => {{ const a = window.__viewer.lib.assets.find(x => x.id === '{did}'); delete a.thumbV; await window.__viewer.lt.put(a); }})()")
        await pg.evaluate("location.hash = '#library'"); await pg.wait_for_timeout(500)
        await pg.evaluate(f"window.__viewer.openAsset('{did}')")
        for _ in range(40):
            await pg.wait_for_timeout(250)
            if await pg.evaluate(f"window.__viewer.lib.assets.find(x => x.id === '{did}').thumbV === 2"): break
        ok('an old thumbnail of a textured model is redrawn once when it opens', await pg.evaluate(f"window.__viewer.lib.assets.find(x => x.id === '{did}').thumbV") == 2)
        ok('new imports are marked as made with their textures', await pg.evaluate("window.__viewer.lib.assets.find(a => a.readyMade === 'sedan').thumbV") == 2)
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone
        ctx = await b.new_context(viewport={'width': 412, 'height': 860}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=c42p&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("location.hash = '#composition'"); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("(() => { const c = document.querySelector('.cpanel').getBoundingClientRect(), r = document.getElementById('rail').getBoundingClientRect(); return [c.bottom, r.top, getComputedStyle(document.querySelector('.cpanel')).display]; })()")
        ok('phone: the scene panel sits above the toolbar, not on it', r[2] != 'none' and r[0] <= r[1] + 1, r)
        ok('phone: Scene and Light are in the toolbar', (await pg.evaluate(ST))['items'] == ['cscene', 'light'])
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\ncomp42: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
