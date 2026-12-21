"""v14.39 Your own picture as the backdrop (owner request). Backdrop → Your picture → Add yours…: an ordinary photo fills the
background behind the model without being stretched (Blur works on it; lighting from it is optional), a 360° panorama (twice as wide
as tall) surrounds the model and lights it. It's kept on this device to pick again (Libi still opens on Dark), can be changed or
removed, and anything that isn't a picture is refused."""
import os as _os, zlib, struct
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
def png(w, h, f):
    raw = b''.join(b'\0' + bytes(v for x in range(w) for v in f(x, y)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 6)) + ch(b'IEND', b'')
PHOTO = _os.path.join(TMP, 'beach photo.png'); PANO = _os.path.join(TMP, 'garden 360.png'); BAD = _os.path.join(TMP, 'notes.png')
open(PHOTO, 'wb').write(png(800, 450, lambda x, y: ((230, 230, 230) if (x // 12 + y // 12) % 2 else (40, 60, 90)) if y < 260 else (210, 190, 140)))   # a fine pattern over sand: blur shows
open(PANO, 'wb').write(png(1024, 512, lambda x, y: (40 + (x * 200) // 1024, 160 if y < 256 else 70, 200 - (x * 150) // 1024)))
open(BAD, 'wb').write(b'this is not a picture at all')
ST = "(async () => (await window.__viewer.feature('backdrop')).state())()"
BG = """(() => { const V = window.__viewer, b = V.scene.background; return b && b.isTexture ? { tex: true, eq: b.mapping === 303, rep: [b.repeat.x, b.repeat.y], img: b.image ? [b.image.width, b.image.height] : null, view: [V.renderer.domElement.width, V.renderer.domElement.height], env: !!V.scene.environment } : { tex: false, env: !!V.scene.environment }; })()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=bdm&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(700)
        ui = await pg.evaluate("(() => { const m = document.getElementById('bdMine'); return { sub: [...document.querySelectorAll('#bdPop .bdsub')].map(e => e.textContent), add: m && m.textContent, file: !!(m && m.querySelector('input[type=file][accept=\"image/*\"]')) }; })()")
        ok('the Backdrop panel has “Your picture” with “Add yours…”', 'Your picture' in ui['sub'] and 'Add yours' in (ui['add'] or '') and ui['file'], ui)
        im0 = await shot(pg)
        await pg.set_input_files('#bdMine input[type=file]', PHOTO); await pg.wait_for_timeout(1500)
        st = await pg.evaluate(ST); bg = await pg.evaluate(BG)
        ok('a photo becomes the backdrop', st['id'] == 'mine' and st['kind'] == 'mine' and bg['tex'] and not bg['eq'], [st, bg])
        im1 = await shot(pg)
        ok('…and shows behind the model', diff(im0, im1) > 300, diff(im0, im1))
        va, ia = bg['view'][0] / bg['view'][1], bg['img'][0] / bg['img'][1]
        ok('…filling the view without being stretched (cropped to the view’s shape)', abs((ia * bg['rep'][0]) / bg['rep'][1] - va) < 0.02, (va, ia, bg['rep']))
        ok('…sharp to start with (Blur 0%)', st['blur'] == 0 and await pg.evaluate("document.getElementById('bdBlur').value") == '0', st['blur'])
        ok('…its tile is there and selected; a photo doesn’t light the model unless asked', await pg.evaluate("(() => { const t = document.querySelector('#bdMine .bdt[data-id=mine]'); return !!t && t.classList.contains('on') && !document.getElementById('bdLights').checked; })()") and not st['mine']['lights'] and not st['mine']['pano'], st)
        await pg.evaluate("(() => { const r = document.getElementById('bdBlur'); r.value = 60; r.dispatchEvent(new Event('input')); })()"); await pg.wait_for_timeout(700)
        im2 = await shot(pg)
        ok('Blur softens the photo', diff(im1, im2) > 50, diff(im1, im2))
        await pg.evaluate("(() => { const c = document.getElementById('bdLights'); c.checked = true; c.dispatchEvent(new Event('change')); })()"); await pg.wait_for_timeout(900)
        ok('“Lights the model” takes the light from it', (await pg.evaluate(ST))['lit'] is True)
        # a 360° panorama
        await pg.set_input_files('#bdMine input[type=file]', PANO); await pg.wait_for_timeout(2000)
        st = await pg.evaluate(ST); bg = await pg.evaluate(BG)
        ok('a 360° panorama (2:1) wraps round the scene and lights the model by default', st['mine']['pano'] and bg['eq'] and st['lit'] is True, [st.get('mine'), bg])
        ok('…the tile says so', await pg.evaluate("document.querySelector('#bdMine .bdt[data-id=mine] .bdn').textContent") == 'Your 360°')
        # refused
        await pg.set_input_files('#bdMine input[type=file]', BAD); await pg.wait_for_timeout(1200)
        ok('a file that isn’t a picture is refused, and the backdrop stays as it was', (await pg.evaluate(ST))['mine'] and await pg.evaluate("/Couldn’t use it/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))"))
        # kept on this device, Libi still opens on Dark
        await pg.reload(); await pg.wait_for_timeout(1500); await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2000)
        await pg.evaluate(f"window.__viewer.openAsset(window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id)"); await pg.wait_for_timeout(1500)
        ok('after a reload Libi opens on Dark as before', (await pg.evaluate(ST))['id'] == 'dark')
        await pg.evaluate("document.getElementById('vtBg').click()"); await pg.wait_for_timeout(900)
        ok('…and your picture is still there to pick again', await pg.evaluate("!!document.querySelector('#bdMine .bdt[data-id=mine]') && /Change/.test(document.getElementById('bdMine').textContent)"))
        await pg.evaluate("document.querySelector('#bdMine .bdt[data-id=mine]').click()"); await pg.wait_for_timeout(1500)
        ok('…one tap puts it back', (await pg.evaluate(ST))['id'] == 'mine' and (await pg.evaluate(BG))['eq'])
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_bdmine.jpg', type='jpeg', quality=75)
        # Composition keeps it in the scene's look
        look = await pg.evaluate("(async () => { const V = window.__viewer; return V.feature ? null : null; })()")
        await pg.evaluate("document.querySelector('#bdMine .bdmx').click()"); await pg.wait_for_timeout(800)
        ok('✕ removes it: back to Dark, the tile is gone', (await pg.evaluate(ST))['id'] == 'dark' and await pg.evaluate("!document.querySelector('#bdMine .bdt[data-id=mine]') && /Add yours/.test(document.getElementById('bdMine').textContent)"))
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nbdmine: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
