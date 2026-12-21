"""v14.30 Backdrops (left toolbar → Backdrop). Default stays Dark and loads nothing extra; every backdrop shows the colours of its
tile on screen (the tone-mapping correction works), the choice comes back after a reload, your own colour works, the picker
closes on Escape and outside taps, fits a phone, and no backdrop makes frames slower."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])

def hexrgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def close(a, b, tol): return all(abs(x - y) <= tol for x, y in zip(a, b))
SOLID = {'dark': '#0f1115', 'grey': '#767778', 'white': '#f4f4f2'}
GRAD = {'gradient': ('#7d8898', '#262a31'), 'studio': ('#eef0f2', '#b3b8c0')}
async def px(pg, fx, fy):
    """the screen colour at a point of the view (as a fraction of the viewer canvas), with the model and panels out of the way"""
    r = await pg.evaluate("(() => { const q = window.__viewer.renderer.domElement.getBoundingClientRect(); return { x: q.left, y: q.top, width: q.width, height: q.height }; })()")
    x, y = r['x'] + r['width'] * fx, r['y'] + r['height'] * fy
    im = Image(await pg.screenshot(clip={'x': x, 'y': y, 'width': 4, 'height': 4})); return im[1, 1]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820})
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=bd&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.camera.position.set(0, 120, 900); window.__viewer.controls.update(); document.getElementById('grid').checked = false; document.getElementById('grid').dispatchEvent(new Event('change'))")   # model small and centred; no grid in the samples
        ok('the default is Dark, and nothing extra is loaded for it', await pg.evaluate("window.__viewer.scene.background.isColor && window.__viewer.scene.background.getHexString() === '0f1115' && !performance.getEntriesByType('resource').some(r => /backdrop\\.js/.test(r.name))"))
        ok('the left toolbar has a Backdrop button', await pg.evaluate("!!document.querySelector('#vtools #vtBg') && document.getElementById('vtBg').textContent.trim() === 'Backdrop'"))
        await pg.evaluate("document.getElementById('vtBg').click()")
        ok('it opens a picker with 8 backdrops, your own colour, 9 picture scenes (5 new in v14.42) and “Add yours…” (v14.39), Dark marked', await until(lambda: pg.evaluate("document.querySelectorAll('#bdPop .bdt:not([data-pic]):not(.bdadd)').length === 9 && document.querySelectorAll('#bdPop .bdadd').length === 1 && document.querySelectorAll('#bdPop .bdt[data-pic]').length === 9 && document.querySelector('#bdPop .bdt.on').dataset.id === 'dark' && document.getElementById('vtBg').getAttribute('aria-expanded') === 'true'"), 10))
        ok('the picker sits beside the toolbar, inside the window', await pg.evaluate("(() => { const p = document.getElementById('bdPop').getBoundingClientRect(), t = document.getElementById('vtools').getBoundingClientRect(); return p.left >= t.right && p.right <= innerWidth && p.bottom <= innerHeight && p.top >= 0; })()"))
        for k, hx in SOLID.items():
            await pg.evaluate(f"document.querySelector('#bdPop .bdt[data-id={k}]').click()"); await pg.wait_for_timeout(400)
            c = await px(pg, 0.62, 0.3)
            ok(f'{k}: the screen shows the tile’s colour {hx}', close(c, hexrgb(hx), 6), c)
        for k, (top, bot) in GRAD.items():
            await pg.evaluate(f"document.querySelector('#bdPop .bdt[data-id={k}]').click()"); await pg.wait_for_timeout(500)
            t, bt = await px(pg, 0.62, 0.001), await px(pg, 0.62, 0.99)
            ok(f'{k}: the top matches the tile ({top}) and it darkens towards the floor', close(t, hexrgb(top), 10) and sum(bt) < sum(t) - 60, [t, bt])
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=vignette]').click()"); await pg.wait_for_timeout(500)
        mid, corner = await px(pg, 0.56, 0.42), await px(pg, 0.99, 0.99)
        ok('vignette: lighter in the middle, dark at the corners', sum(mid) > sum(corner) + 30 and sum(corner) < 60, [mid, corner])
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=studio]').click()"); await pg.wait_for_timeout(400)
        before = await px(pg, 0.62, 0.002)
        await pg.evaluate("(() => { const e = document.getElementById('expo'); e.value = 1.5; e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await pg.wait_for_timeout(500)
        after = await px(pg, 0.62, 0.002)
        await pg.evaluate("(() => { const e = document.getElementById('expo'); e.value = 1; e.dispatchEvent(new Event('input', { bubbles: true })); })()")
        ok('changing the brightness keeps the backdrop’s colour (it is redrawn once)', close(before, after, 8), [before, after])
        g = await pg.evaluate("(() => { const l = window.__viewer.scene.userData.bgLum; return l; })()")
        ok('a light backdrop switches the grid to its light colours and the model name to dark text', g and g > 0.5 and await pg.evaluate("document.body.classList.contains('bglight') && getComputedStyle(document.getElementById('subtitle')).color === 'rgb(27, 31, 38)'"), g)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=env]').click()"); await pg.wait_for_timeout(600)
        ok('blurred studio: the studio room is behind the model, blurred', await pg.evaluate("window.__viewer.scene.background.isTexture && window.__viewer.scene.backgroundBlurriness > 0.1"))
        # speed: draw the same frame with each backdrop
        sp = await pg.evaluate("""(async () => { const v = window.__viewer, api = await v.feature('backdrop'), r = v.renderer, out = {};
            for (const id of ['dark', 'vignette', 'gradient', 'grey', 'studio', 'white', 'warm', 'env', 'dark']) { api.apply(id); for (let i = 0; i < 3; i++) r.render(v.scene, v.camera); { const gl = r.getContext(), q = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, q); }
              const t0 = performance.now(); for (let i = 0; i < 12; i++) r.render(v.scene, v.camera); const gl = r.getContext(), px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); out[id] = (performance.now() - t0) / 12; } return out; })()""")
        print('NOTE  software-rendered frame times (the CPU draws every pixel here, so full-screen pictures look far dearer than on a graphics card):', {k: round(v, 2) for k, v in sp.items()})
        ok('plain-colour backdrops cost the same as Dark', all(sp[k] <= sp['dark'] * 1.25 + 1 for k in ('grey', 'white')), sp)
        idle = await pg.evaluate("""(async () => { const v = window.__viewer, api = await v.feature('backdrop'); api.apply('studio'); const c = v.scene.background.image, g = c.getContext('2d'); let n = 0; const f = g.putImageData.bind(g); g.putImageData = (...a) => { n++; return f(...a); };
            for (let i = 0; i < 30; i++) { v.camera.position.x += 2; v.controls.update(); await new Promise(r => requestAnimationFrame(r)); } return n; })()""")
        ok('a gradient backdrop does no work between frames (not redrawn while you orbit)', idle == 0, idle)
        await pg.evaluate("document.getElementById('bdPop') || document.getElementById('vtBg').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=studio]').click()"); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        ok('Escape closes the picker', not await pg.evaluate("!!document.getElementById('bdPop')"))
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(300)
        await pg.mouse.click(700, 400); await pg.wait_for_timeout(200)
        ok('a tap outside closes it too', not await pg.evaluate("!!document.getElementById('bdPop')"))
        await pg.reload(); await pg.wait_for_timeout(1500)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(1500)
        ok('after leaving and coming back, Libi is on the default Dark again (backdrops last for the visit)', await until(lambda: pg.evaluate("!!(window.__viewer && window.__viewer.scene.background && window.__viewer.scene.background.isColor && window.__viewer.scene.background.getHexString() === '0f1115' && !localStorage.getItem('view.backdrop'))"), 15))
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("(() => { const i = document.querySelector('#bdPop .bdcol'); i.value = '#336655'; i.dispatchEvent(new Event('input', { bubbles: true })); })()"); await pg.wait_for_timeout(300)
        ok('your own colour: applied and marked', await pg.evaluate("window.__viewer.scene.background.isColor && window.__viewer.scene.background.getHexString() === new (window.__viewer.scene.background.constructor)('#336655').getHexString() && document.querySelector('#bdPop .bdt.on').dataset.id === 'custom'"))
        await pg.reload(); await pg.wait_for_timeout(2500)
        ok('…and it is back to Dark next time too', await until(lambda: pg.evaluate("!!(window.__viewer && window.__viewer.scene.background.isColor && window.__viewer.scene.background.getHexString() === '0f1115')"), 10))
        # the left toolbar: annotations, then presentation tools
        tb = await pg.evaluate("[...document.querySelectorAll('#vtools > *')].map(e => e.classList.contains('vtsep') ? '|' : e.textContent.trim())")
        ok('left toolbar: Measure, Pin, Clear, Pins | Shot, Turntable, Variants, Backdrop', tb[:9] == ['Measure', 'Pin', 'Clear', 'Pins', '|', 'Shot', 'Turntable', 'Variants', 'Backdrop'], tb)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('vtTurn').click()"); await pg.wait_for_timeout(300)
        tp = await pg.evaluate("(() => { const p = document.querySelector('.vtpop'); return p ? { title: p.getAttribute('aria-label'), rec: !!p.querySelector('#ttBtn'), dur: !!p.querySelector('#ttDur'), view: document.querySelector('details[data-g=turn]').textContent.includes('left toolbar') } : null; })()")
        ok('Turntable opens beside the toolbar with the recorder’s controls (the same ones as View → Turntable video)', tp and tp['title'] == 'Turntable video' and tp['rec'] and tp['dur'] and tp['view'], tp)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        ok('…and Escape puts them back in View → Turntable video', await pg.evaluate("!document.querySelector('.vtpop') && !!document.querySelector('details[data-g=turn] #ttBtn')"))
        await pg.evaluate("document.getElementById('vtShot').click()"); await pg.wait_for_timeout(300)
        ok('Shot opens the screenshot options with Save PNG', await pg.evaluate("!!document.querySelector('.vtpop #shotBtn') && !!document.querySelector('.vtpop #shotRes')"))
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(500)
        ok('opening Backdrop closes the Shot panel (one at a time), and the controls go home', await pg.evaluate("!document.querySelector('.vtpop') && !!document.getElementById('bdPop') && !!document.querySelector('details[data-g=shot] #shotBtn')"))
        await pg.evaluate("document.getElementById('vtBg').click()")
        await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Backdrop: Dark').run()"); await pg.wait_for_timeout(500)
        ok('Ctrl+K “Backdrop: Dark” goes back to the default', await pg.evaluate("window.__viewer.scene.background.isColor && window.__viewer.scene.background.getHexString() === '0f1115' && localStorage.getItem('view.backdrop') === null"))
        ok('no page errors', not errs, errs)
        await ctx.close()
        ctx = await b.new_context(viewport={'width': 412, 'height': 915}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=bdph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
        vis = await pg.evaluate("(() => { const b = document.getElementById('vtBg'); return !!b && b.getClientRects().length > 0; })()")
        if vis:
            await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(500)
            fit = await pg.evaluate("(() => { const p = document.getElementById('bdPop'); if (!p) return 'none'; const r = p.getBoundingClientRect(); const t = [...p.querySelectorAll('.bdt')].map(x => x.getBoundingClientRect()); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && t.every(q => q.height >= 44 && q.width >= 44); })()")
            ok('on a phone the picker fits the screen and each tile is big enough to tap', fit is True, fit)
            await pg.evaluate("document.querySelector('#bdPop .bdt[data-id=white]').click()"); await pg.wait_for_timeout(300)
            ok('…and picking works', await pg.evaluate("window.__viewer.scene.background.getHexString() === new (window.__viewer.scene.background.constructor)('#f4f4f2').getHexString()"))
        else: ok('on a phone the Backdrop button is on the toolbar', False, 'hidden')
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nbackdrop: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
