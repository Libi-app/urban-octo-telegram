"""v14.34 Scene look (Phase 6 · Part 2): picture scenes in the Backdrop picker (photo studio, showroom, overcast, sunset).
Each is built once, shows behind the model (blur adjustable) and lights it ("Lights the model"); going back to a plain backdrop
or your own colour puts Libi's studio light back. A Composition scene remembers its look. Build time is measured."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])   # browser set-up, screenshots
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
def chair():
    f = _os.path.join(TMP, 'Chair.glb'); open(f, 'wb').write(glb([('Seat', box(0, 0.45, 0, 0.45)), ('Back', box(0, 0.9, -0.2, 0.08))])); return f

async def bd(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('backdrop'); " + js + " })()")
ENVINFO = "(() => { const v = window.__viewer, s = v.scene; return { bgTex: !!(s.background && s.background.isTexture), blur: +s.backgroundBlurriness.toFixed(3), envIsBg: s.environment === s.background, env: !!s.environment }; })()"

async def main():
    fch = chair()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820})
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=look&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.camera.position.set(0, 120, 520); window.__viewer.controls.update()")
        im_dark = await shot(pg)
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(600)
        ok('the Backdrop picker has a “Picture scenes” row: Photo studio, Showroom, Overcast, Sunset, and since v14.42 City street, Park, Parking garage, Desert road, Night city', await pg.evaluate("document.querySelector('#bdPop .bdsub') && document.querySelector('#bdPop .bdsub').textContent === 'Picture scenes' && [...document.querySelectorAll('#bdPop .bdt[data-pic] .bdn')].map(e => e.textContent).join() === 'Photo studio,Showroom,Overcast,Sunset,City street,Park,Parking garage,Desert road,Night city'"))
        ok('…and its Blur / Lights controls stay hidden until a picture scene is picked', await pg.evaluate("document.getElementById('bdPic').hidden"))
        times = {}
        for k in ['pstudio', 'showroom', 'overcast', 'sunset']:
            t = await pg.evaluate(f"(() => {{ const t0 = performance.now(); document.querySelector('#bdPop .bdt[data-id={k}]').click(); return performance.now() - t0; }})()")
            times[k] = round(t); await pg.wait_for_timeout(300)
        print('NOTE  first build of each picture scene (ms, software rendering):', times)
        e = await pg.evaluate(ENVINFO)
        ok('a picture scene shows behind the model, softly blurred, and lights it', e['bgTex'] and abs(e['blur'] - 0.25) < 1e-3 and e['envIsBg'], e)
        ok('…the Blur and “Lights the model” controls appear', await pg.evaluate("!document.getElementById('bdPic').hidden"))
        ok('each one is built once, quickly (under 2 s here, where the CPU does the GPU’s work)', max(times.values()) < 2000, times)
        t2 = await pg.evaluate("(() => { const t0 = performance.now(); document.querySelector('#bdPop .bdt[data-id=pstudio]').click(); return performance.now() - t0; })()")
        ok('picking one again is instant (kept for the visit)', t2 < 60, round(t2))
        await pg.wait_for_timeout(300); im_ps = await shot(pg)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=sunset]').click()"); await pg.wait_for_timeout(400); im_ss = await shot(pg)
        ok('on a picture the model name and counts stay readable (dark backing)', await pg.evaluate("document.body.classList.contains('bgtex') && getComputedStyle(document.querySelector('.title .trichip')).backgroundColor !== 'rgba(0, 0, 0, 0)'"))
        ok('the picture scenes look different from Dark and from each other', diff(im_ps, im_dark) > 400 and diff(im_ss, im_ps) > 400, [diff(im_ps, im_dark), diff(im_ss, im_ps)])
        await pg.evaluate("(() => { const r = document.getElementById('bdBlur'); r.value = 70; r.dispatchEvent(new Event('input', { bubbles: true })); })()"); await pg.wait_for_timeout(200)
        ok('Blur changes how soft the picture is', (await pg.evaluate(ENVINFO))['blur'] == 0.7 and await pg.evaluate("document.getElementById('bdBlurV').textContent === '70%'"))
        mid_lit = (await shot(pg))
        await pg.evaluate("(() => { const c = document.getElementById('bdLights'); c.click(); })()"); await pg.wait_for_timeout(300)
        e = await pg.evaluate(ENVINFO); mid_un = await shot(pg)
        ok('“Lights the model” off: the picture stays, the model gets Libi’s studio light back', e['bgTex'] and not e['envIsBg'] and e['env'] and diff(mid_lit, mid_un) > 8, [e, diff(mid_lit, mid_un)])
        await pg.evaluate("document.getElementById('bdLights').click()"); await pg.wait_for_timeout(200)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=grey]').click()"); await pg.wait_for_timeout(300)
        e = await pg.evaluate(ENVINFO)
        ok('a plain backdrop puts Libi’s studio light back', not e['bgTex'] and not e['envIsBg'] and e['env'], e)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=overcast]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const i = document.querySelector('#bdPop .bdcol'); i.value = '#224466'; i.dispatchEvent(new Event('input', { bubbles: true })); })()"); await pg.wait_for_timeout(300)
        e = await pg.evaluate(ENVINFO)
        ok('so does your own colour', not e['bgTex'] and not e['envIsBg'] and e['env'], e)
        ok('Ctrl+K has “Backdrop: Sunset” etc.', await pg.evaluate("['Photo studio', 'Showroom', 'Overcast', 'Sunset'].every(n => window.__viewer.commands().some(c => c.title === 'Backdrop: ' + n))"))
        await pg.keyboard.press('Escape')
        # a Composition scene remembers its look
        await import_and_wait(pg, [fch]); await pg.wait_for_timeout(500)
        cid = await pg.evaluate("window.__viewer.lib.assets.find(a => a.name.startsWith('Chair')).id")
        await pg.evaluate("document.querySelector('#dnav [data-d=comp]').click()"); await pg.wait_for_timeout(1500)
        await cs(pg, f"await a.add('{cid}');")
        await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Backdrop: Showroom').run()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#compPanel [data-a=save]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const i = document.querySelector('.modal input[type=text]'); i.value = 'Showroom shot'; [...document.querySelectorAll('.modal .macts .btn')].pop().click(); })()"); await pg.wait_for_timeout(500)
        sid = (await cs(pg, "return a.state();"))['scene']['id']
        await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Backdrop: Dark').run()"); await pg.wait_for_timeout(400)
        await cs(pg, f"await a.open('{sid}');"); await pg.wait_for_timeout(800)
        st = await bd(pg, "return a.state();")
        ok('a saved Composition scene keeps its look: opening it brings the Showroom back', st['id'] == 'showroom' and st['lit'], st)
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone: the picker fits and scrolls
        ctx = await b.new_context(viewport={'width': 412, 'height': 760}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=lookph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(600)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=sunset]').click()"); await pg.wait_for_timeout(500)
        fit = await pg.evaluate("(() => { const p = document.getElementById('bdPop'), r = p.getBoundingClientRect(); return { r: [r.top, r.bottom, r.left, r.right, innerHeight, innerWidth], inside: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth, scrolls: p.scrollHeight <= p.clientHeight + 1 || getComputedStyle(p).overflowY === 'auto', tiles: [...p.querySelectorAll('.bdt')].every(t => t.getBoundingClientRect().height >= 44) }; })()")
        ok('on a phone the taller picker stays on screen (scrolls if needed), tiles tap-sized', fit['inside'] and fit['scrolls'] and fit['tiles'], fit)
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nscenelook: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
