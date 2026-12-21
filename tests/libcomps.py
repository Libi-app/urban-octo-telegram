"""v14.40 (owner request) Compositions in the Library. The sidebar's "My collections" became "Compositions": your saved Composition
scenes, each with a small picture; a click opens it in Composition; ⋯ renames or deletes. In Composition, Save is now "Save scene"
(it asks for a name). Collections moved into "+ Add…" (listed there, with New collection); nothing about them is lost."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
SIDE = "(() => [...document.querySelectorAll('#side .side-g')].map(g => ({ t: g.querySelector('.gt').textContent, items: [...g.querySelectorAll('.side-i')].map(i => i.textContent.trim()) })))()"
async def menu(pg): return await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menu] button, [role=menuitem]')].map(e => e.textContent.trim())")
async def pick(pg, rx): await pg.evaluate("rx => [...document.querySelectorAll('.menu .mi, [role=menu] button, [role=menuitem]')].find(e => new RegExp(rx).test(e.textContent)).click()", rx)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=lc&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]').click()"); await pg.wait_for_timeout(800)
        side = await pg.evaluate(SIDE); titles = [g['t'] for g in side]
        ok('the sidebar has “Compositions” instead of “My collections”', 'Compositions' in titles and 'My collections' not in titles, titles)
        comps = next(g for g in side if g['t'] == 'Compositions')
        ok('…empty at first, saying so', comps['items'] == ['No compositions yet'], comps)
        await pg.evaluate("[...document.querySelectorAll('#side .side-i.muted')].find(x => /No compositions yet/.test(x.textContent)).click()"); await pg.wait_for_timeout(1200)
        ok('…which opens Composition', await pg.evaluate("location.hash") == '#composition')
        # Save scene
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id")
        await cs(pg, f"await a.add('{did}'); await a.add('{did}');"); await pg.wait_for_timeout(500)
        ok('Composition’s button is “Save scene”', await pg.evaluate("document.querySelector('#compPanel [data-a=save]').textContent") == 'Save scene')
        await pg.evaluate("document.querySelector('#compPanel [data-a=save]').click()"); await pg.wait_for_timeout(400)
        ok('…it asks for a name', await pg.evaluate("!!document.querySelector('.modal input[type=text]')"))
        await pg.evaluate("(() => { const i = document.querySelector('.modal input[type=text]'); i.value = 'Duck pond'; [...document.querySelectorAll('.modal .macts .btn')].pop().click(); })()"); await pg.wait_for_timeout(1000)
        ok('…and says where to find it', await pg.evaluate("/in the Library under Compositions/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))"))
        sid = (await cs(pg, "return a.state();"))['scene']['id']
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]').click()"); await pg.wait_for_timeout(1200)
        it = await pg.evaluate("(() => { const e = [...document.querySelectorAll('#side .scomp')][0]; return e ? { text: e.textContent.trim(), pic: /data:image/.test(e.querySelector('.ccov').style.backgroundImage) } : null; })()")
        ok('the saved scene appears under Compositions, with its model count and a picture', it and it['text'].startswith('Duck pond') and '2' in it['text'] and it['pic'], it)
        # open from the Library
        await cs(pg, "await a.newScene();") if False else None
        await pg.evaluate("document.querySelector('#side .scomp').click()"); await pg.wait_for_timeout(1500)
        st = await cs(pg, "return a.state();")
        ok('a click opens it in Composition', await pg.evaluate("location.hash") == '#composition' and st['scene'] and st['scene']['id'] == sid and len(st['items']) == 2, st.get('scene'))
        # rename / delete from the Library
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]').click()"); await pg.wait_for_timeout(1000)
        await pg.evaluate("document.querySelector('#side .scomp .mm').click()"); await pg.wait_for_timeout(300)
        ok('⋯ offers Open, Rename and Delete', await menu(pg) == ['Open in Composition', 'Rename…', 'Delete…'], await menu(pg))
        await pick(pg, '^Rename'); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const i = document.querySelector('.modal input[type=text]'); i.value = 'Duck lake'; [...document.querySelectorAll('.modal .macts .btn')].pop().click(); })()"); await pg.wait_for_timeout(800)
        ok('Rename changes it in the Library and in Composition', await pg.evaluate("document.querySelector('#side .scomp .n').textContent") == 'Duck lake' and (await cs(pg, "return a.state();"))['scene']['name'] == 'Duck lake')
        await pg.evaluate("document.querySelector('#side .scomp .mm').click()"); await pg.wait_for_timeout(300); await pick(pg, '^Delete'); await pg.wait_for_timeout(300)
        await pg.evaluate("[...document.querySelectorAll('.modal .macts .btn')].pop().click()"); await pg.wait_for_timeout(800)
        ok('Delete removes it (after asking); the models stay in the Library', not await pg.evaluate("!!document.querySelector('#side .scomp')") and await pg.evaluate("window.__viewer.lib.assets.some(a => /duck/i.test(a.name))"))
        # collections moved into + Add…
        side = await pg.evaluate(SIDE)
        ok('collections are no longer a sidebar group', not any(g['t'] in ('My collections', 'Collections') for g in side), [g['t'] for g in side])
        await pg.evaluate("document.querySelector('#side .addrow').click()"); await pg.wait_for_timeout(300)
        ok('“+ Add…” offers New collection', 'New collection' in await menu(pg), await menu(pg))
        await pick(pg, '^New collection'); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const i = document.querySelector('.modal-ov input'); i.value = 'Birds'; document.querySelector('.modal-ov .btn.primary').click(); })()"); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.lib.col = 'all'; window.__viewer.lt.render()"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#side .addrow').click()"); await pg.wait_for_timeout(300)
        m = await menu(pg)
        ok('…and lists your collections there, to open', any(x.startswith('▣ Birds') for x in m), m)
        await pick(pg, '^▣ Birds'); await pg.wait_for_timeout(400)
        ok('…picking one shows it', await pg.evaluate("window.__viewer.lib.cols.some(c => c.id === window.__viewer.lib.col && c.name === 'Birds')"))
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone
        ctx = await b.new_context(viewport={'width': 412, 'height': 860}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=lcph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]').click()"); await pg.wait_for_timeout(800)
        ok('on a phone the Compositions group is there too', 'Compositions' in [g['t'] for g in await pg.evaluate(SIDE)])
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nlibcomps: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
