"""v14.51 (owner report): huge environment maps. Zoom can get right up to a small thing far from the middle: it heads for the pointer,
goes far closer than before, and the near clipping plane follows so the close-up isn't cut away. Off in Settings, zoom heads for the middle."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])

MAP = """(async () => { const V = window.__viewer, T = await import('three'); const g = new T.Group();
  const ground = new T.Mesh(new T.PlaneGeometry(2000, 2000), new T.MeshStandardMaterial({ color: 0x7a8a50 })); ground.rotation.x = -Math.PI / 2; g.add(ground);
  for (let i = 0; i < 40; i++) { const b = new T.Mesh(new T.BoxGeometry(12, 8, 20), new T.MeshStandardMaterial({ color: 0xbbbbbb })); b.position.set(-900 + (i % 8) * 240, 4, -900 + Math.floor(i / 8) * 400); g.add(b); }
  const hut = new T.Mesh(new T.BoxGeometry(2, 2, 2), new T.MeshStandardMaterial({ color: 0xff3030 })); hut.name = 'hut'; hut.position.set(620, 1, 380); g.add(hut);
  V.testShow(g, 'map'); await new Promise(r => setTimeout(r, 800)); return V.controls.minDistance; })()"""
HUT = "(() => { const V = window.__viewer, T = V.camera.position.constructor; const p = new T(620, 1, 380); const s = p.clone().project(V.camera); const r = V.renderer.domElement.getBoundingClientRect(); return [r.left + (s.x + 1) / 2 * r.width, r.top + (1 - s.y) / 2 * r.height, V.camera.position.distanceTo(p), V.camera.near, V.controls.minDistance]; })()"

async def zoom_in(pg, n, stop=None):
    for _ in range(n):
        h = await pg.evaluate(HUT)
        if stop and h[2] < stop: break   # slow runners cover less per scroll: keep going until close
        await pg.mouse.move(h[0], h[1]); await pg.mouse.wheel(0, -240); await pg.wait_for_timeout(40)
    await pg.wait_for_timeout(600); return await pg.evaluate(HUT)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 800})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('.wt-skip') && document.querySelector('.wt-skip').click()"); await pg.wait_for_timeout(300)
        dist = await pg.evaluate(MAP)
        h0 = await pg.evaluate(HUT)
        ok('a 2 km map frames whole (the 2 m hut starts far away)', h0[2] > 500, h0)
        h1 = await zoom_in(pg, 200, stop=8)
        ok('zooming at the hut gets within 10 m of it (was stopped at about 50 m, however long you scrolled)', h1[2] < 10, h1)
        ok('…and the hut is still under the pointer, on screen', 0 < h1[0] < 1280 and 0 < h1[1] < 800, h1)
        ok('the near clipping plane follows the camera in (close-ups aren’t cut away)', h1[3] < 0.2, h1[3])
        vis = await pg.evaluate("(() => { const V = window.__viewer, T = V.camera.position.constructor; const p = new T(620, 1, 380); const s = p.clone().project(V.camera); return s.z > -1 && s.z < 1; })()")
        ok('the hut is between the near and far planes', vis)
        await pg.evaluate("document.getElementById('fitBtn').click()"); await pg.wait_for_timeout(800)
        h2 = await pg.evaluate(HUT)
        ok('Home puts the clipping back for the whole map', h2[3] > 0.5 and h2[2] > 500, h2)
        # setting off: zoom heads for the middle, so the hut is not approached
        await pg.evaluate("(() => { const s = JSON.parse(localStorage.getItem('viewer.settings') || '{}'); window.__viewer.controls.zoomToCursor = false; })()")
        h3 = await zoom_in(pg, 25)
        ok('with Zoom toward the pointer off, zoom heads for the middle (the hut stays far)', h3[2] > 300, h3)
        await pg.evaluate("window.__viewer.controls.zoomToCursor = true")
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nzoom: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
