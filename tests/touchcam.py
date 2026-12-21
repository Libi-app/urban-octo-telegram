"""v14.41 (owner report): on a phone, after scaling or rotating a model in Composition, the camera would no longer move.
Real multi-touch input (CDP touch events) on a phone-sized page:
  - pinch-scale a model with the first finger on the floor and the second on the model, lift, then drag one finger: the camera turns;
  - slide a model with one finger, lift, then drag: the camera turns;
  - a gizmo drag the phone cancels (touchcancel) doesn't leave the camera switched off;
  - left-over state (camera off, gizmo stuck "dragging") is cleared by the next first finger."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
CAM = "(() => { const c = window.__viewer.camera, t = window.__viewer.controls.target; return [c.position.x - t.x, c.position.y - t.y, c.position.z - t.z, window.__viewer.controls._pointers.length, window.__viewer.controls.enabled]; })()"

async def touch(cdp, kind, pts):
    await cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in pts]})

async def drag1(cdp, pg, x0, y0, dx, steps=8):
    await touch(cdp, 'touchStart', [(0, (x0, y0))])
    for k in range(1, steps + 1): await touch(cdp, 'touchMove', [(0, (x0 + dx * k / steps, y0))]); await pg.wait_for_timeout(16)
    await touch(cdp, 'touchEnd', []); await pg.wait_for_timeout(300)

def turned(a, b):   # the camera went round the target (direction changed), not just moved in or out
    import math
    la = math.sqrt(sum(x * x for x in a[:3])) or 1; lb = math.sqrt(sum(x * x for x in b[:3])) or 1
    return sum(x / la * y / lb for x, y in zip(a[:3], b[:3])) < 0.995

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 860}, is_mobile=True, has_touch=True, device_scale_factor=2)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=tc&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(500)
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id")
        await pg.evaluate("location.hash = '#composition'"); await pg.wait_for_timeout(1500)
        await cs(pg, f"await a.add('{did}');"); await pg.wait_for_timeout(800)
        await pg.evaluate("document.querySelector('#compPanel') && (document.querySelector('#compPanel').style.display = 'none')")   # keep the panel out of the fingers' way
        cdp = await ctx.new_cdp_session(pg)
        async def model_pt():
            return await cs(pg, "const r = window.__viewer.renderer.domElement.getBoundingClientRect(); const g = a.root().children.find(c => c.visible) || a.root(); const v = g.getWorldPosition(new (window.__viewer.camera.position.constructor)()); v.project(window.__viewer.camera); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];")
        # 1. pinch: first finger on the floor, second on the model
        await cs(pg, "a.select(a.state().items[0].uid);"); await pg.wait_for_timeout(300)
        mx, my = await model_pt(); s0 = await cs(pg, "return a.root().children.map(c => c.scale.x);")
        fx, fy = 60, my + 230
        await touch(cdp, 'touchStart', [(0, (fx, fy))]); await pg.wait_for_timeout(60)
        await touch(cdp, 'touchStart', [(0, (fx, fy)), (1, (mx, my))]); await pg.wait_for_timeout(60)
        for k in range(1, 9): await touch(cdp, 'touchMove', [(0, (fx - 4 * k, fy + 4 * k)), (1, (mx + 6 * k, my - 6 * k))]); await pg.wait_for_timeout(16)
        await touch(cdp, 'touchEnd', [(0, (fx - 32, fy + 32))]); await pg.wait_for_timeout(40); await touch(cdp, 'touchEnd', []); await pg.wait_for_timeout(400)
        s1 = await cs(pg, "return a.root().children.map(c => c.scale.x);")
        ok('the pinch scaled the model (the gesture under test happened)', s1 != s0, (s0, s1))
        c0 = await pg.evaluate(CAM)
        ok('after the pinch the camera holds no finger and is on', c0[3] == 0 and c0[4], c0[3:])
        await drag1(cdp, pg, 60, 120, 160); c1 = await pg.evaluate(CAM)
        ok('after the pinch, one finger turns the camera', turned(c0, c1), (c0[:3], c1[:3]))
        # 2. slide the model, then the camera
        mx, my = await model_pt(); p0 = await cs(pg, "return a.root().children.map(c => c.position.x + ',' + c.position.z);")
        await drag1(cdp, pg, mx, my, 60); p1 = await cs(pg, "return a.root().children.map(c => c.position.x + ',' + c.position.z);")
        ok('the slide moved the model', p0 != p1, (p0, p1))
        c2 = await pg.evaluate(CAM); await drag1(cdp, pg, 60, 120, -160); c3 = await pg.evaluate(CAM)
        ok('after the slide, one finger turns the camera', turned(c2, c3) and c3[3] == 0, (c2, c3))
        # 3. a gizmo drag the phone cancels
        await pg.evaluate("(() => { const tc = window.__viewer.features.api.get('compose').gizmo(); tc.dragging = true; })()"); await pg.wait_for_timeout(100)
        ok('(a gizmo drag switches the camera off)', not (await pg.evaluate(CAM))[4])
        await touch(cdp, 'touchStart', [(0, (200, 300))]); await touch(cdp, 'touchCancel', []); await pg.wait_for_timeout(200)
        c4 = await pg.evaluate(CAM); await drag1(cdp, pg, 60, 120, 160); c5 = await pg.evaluate(CAM)
        ok('after a cancelled touch the gizmo lets go and the camera turns again', not await pg.evaluate("window.__viewer.features.api.get('compose').gizmo().dragging") and turned(c4, c5), (c4[3:], c5[3:]))
        # 4. left-over state is cleared by the next first finger
        await pg.evaluate("(() => { const c = window.__viewer.controls; c.enabled = false; c._pointers.push(99); })()")
        c6 = await pg.evaluate(CAM); await drag1(cdp, pg, 60, 120, -160); c7 = await pg.evaluate(CAM)
        ok('camera left off with a ghost finger: the next drag clears it and turns the camera', turned(c6, c7) and c7[3] == 0 and c7[4], (c6[3:], c7[3:]))
        await pg.evaluate("location.hash = '#viewer'"); await pg.wait_for_timeout(1000)
        c8 = await pg.evaluate(CAM); await drag1(cdp, pg, 120, 300, 160); c9 = await pg.evaluate(CAM)
        ok('the Viewer camera turns afterwards too', turned(c8, c9), (c8[3:], c9[3:]))
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\ntouchcam: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
