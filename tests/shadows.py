"""v14.39 Shadows match the model. A low sun (Dawn: 6° up) throws a long shadow; the shadow box used to cover only the model,
so most of the shadow was cut off: a table's top cast nothing, only thin leg shadows showed, with straight cut edges. Here a
table (a top on four legs) is lit by Dawn and seen from above; the shadow on the floor must be at least as big as the top."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])   # browser set-up, Image (PNG reader)

def slab(cx, cy, cz, hx, hy, hz):
    P, I = [], []
    for ax in range(3):
        for sg in (-1, 1):
            u, v = [(1, 2), (0, 2), (0, 1)][ax]; base = len(P); h = (hx, hy, hz)
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = [0, 0, 0]; p[ax] = sg * h[ax]; p[u] = a * h[u]; p[v] = b * h[v]; P.append((cx + p[0], cy + p[1], cz + p[2]))
            I += [base, base + 1, base + 2, base, base + 2, base + 3] if sg > 0 else [base, base + 2, base + 1, base, base + 3, base + 2]
    return P, I
def table():
    f = _os.path.join(TMP, 'Shadow table.glb'); legs = [slab(sx * 0.55, 0.37, sz * 0.35, 0.03, 0.37, 0.03) for sx in (-1, 1) for sz in (-1, 1)]
    open(f, 'wb').write(glb([('Top', slab(0, 0.76, 0, 0.6, 0.03, 0.4))] + [(f'Leg{i}', l) for i, l in enumerate(legs)])); return f

TOP = "(() => { const V = window.__viewer, c = V.camera, t = V.controls.target; t.set(-1.2, 0, 0); c.position.set(-1.2, 7, 0.001); c.lookAt(t); V.controls.update(); })()"
MEASURE = """(() => { const V = window.__viewer, THREE_ = V.camera.position.constructor, r = V.renderer.domElement.getBoundingClientRect(); const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
  for (const x of [-0.6, 0.6]) for (const y of [0, 0.79]) for (const z of [-0.4, 0.4]) { const p = new THREE_(x, y, z).project(V.camera); const sx = (p.x + 1) / 2 * r.width, sy = (1 - p.y) / 2 * r.height; b.x0 = Math.min(b.x0, sx); b.x1 = Math.max(b.x1, sx); b.y0 = Math.min(b.y0, sy); b.y1 = Math.max(b.y1, sy); }
  return { b, w: r.width, h: r.height }; })()"""
def dark_outside(im, box, ref):
    """pixels clearly darker than the floor around, outside the model's own outline on screen"""
    n = 0; px = im.load()
    for y in range(0, im.height, 2):
        for x in range(0, im.width, 2):
            if box['x0'] - 4 <= x <= box['x1'] + 4 and box['y0'] - 4 <= y <= box['y1'] + 4: continue
            p = px[x, y]
            if sum(ref) - sum(p) > max(9, 0.25 * sum(ref)): n += 4   # relative: on the near-black Dark floor a shadow is a small step
    return n

async def main():
    f = table()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1200, 'height': 800}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=sh&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.setQuality('balanced')"); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__viewer.loadLightPreset('dawn')"); await pg.wait_for_timeout(800)
        sun = await pg.evaluate("""(() => { const V = window.__viewer; let s = null; V.scene.traverse(o => { if (o.isDirectionalLight && o.castShadow) s = o; }); if (!s) return null;
            const c = s.shadow.camera; return { far: c.far, near: c.near, w: c.right - c.left, h: c.top - c.bottom, nb: s.shadow.normalBias, pos: s.position.toArray(), map: s.shadow.mapSize.x }; })()""")
        ok('Dawn’s sun casts a shadow', sun is not None, sun)
        # the far end of the shadow box reaches where the top's shadow lands on the floor
        if sun:
            import math
            px, py, pz = sun['pos']; L = math.sqrt(px * px + (py - 0.395) ** 2 + pz * pz); dy = (py - 0.395) / L
            reach = 0.79 / max(dy, 1e-3)   # how far along the light the top's shadow travels to the floor
            ok('the shadow box reaches the floor where the shadow lands (it stopped short before)', sun['far'] >= L + min(reach, 12 * 1.2) * 0.9, (round(sun['far'], 2), round(L + reach, 2)))
            ok('the offset that prevents speckles is one texel, not 1.2% of the model (which slid low-sun shadows off)', sun['nb'] <= 2 * max(sun['w'], sun['h']) / sun['map'] + 1e-6, sun)
        await pg.evaluate("(async () => { const b = await window.__viewer.featureLoad('backdrop'); b.apply('dark'); })()"); await pg.wait_for_timeout(600)
        await pg.evaluate(TOP); await pg.wait_for_timeout(900)
        m = await pg.evaluate(MEASURE); im = Image(await pg.screenshot()); ref = im.load()[20, im.height - 20]
        area = (m['b']['x1'] - m['b']['x0']) * (m['b']['y1'] - m['b']['y0']); d = dark_outside(im, m['b'], ref)
        print(f'NOTE  shadow on the floor: {d} px; the table seen from above: {round(area)} px')
        ok('the table’s whole shadow is on the floor: at least as big as its top (only thin leg shadows showed before)', d >= area * 0.9, (d, round(area)))
        await pg.evaluate("(async () => { const b = await window.__viewer.featureLoad('backdrop'); b.apply('sunset'); })()"); await pg.wait_for_timeout(1500)
        await pg.evaluate(TOP); await pg.wait_for_timeout(900)
        im = Image(await pg.screenshot()); ref = im.load()[20, im.height - 20]; d2 = dark_outside(im, m['b'], ref)
        await pg.evaluate("(() => { const V = window.__viewer; V.model().visible = false; V.renderer.shadowMap.needsUpdate = true; V.perf.draw(); })()"); await pg.wait_for_timeout(900)
        im0 = Image(await pg.screenshot()); d0 = dark_outside(im0, m['b'], ref)   # the same view with nothing casting: the sky's own gradient
        await pg.evaluate("(() => { const V = window.__viewer; V.model().visible = true; V.renderer.shadowMap.needsUpdate = true; V.perf.draw(); })()"); await pg.wait_for_timeout(600)
        print(f'NOTE  under Sunset: {d2 - d0} px of shadow ({d2} dark, {d0} without the table)')
        ok('…the same under a picture scene (Sunset; the old code showed about an eighth of it)', d2 - d0 >= area * 0.6, (d2 - d0, round(area)))
        # a spotlight preset: its shadow reaches the floor too
        await pg.evaluate("(async () => { const b = await window.__viewer.featureLoad('backdrop'); b.apply('dark'); })()"); await pg.evaluate("window.__viewer.loadLightPreset('hero')"); await pg.wait_for_timeout(800)
        sp = await pg.evaluate("(() => { const V = window.__viewer; let s = null; V.scene.traverse(o => { if (o.isSpotLight && o.castShadow) s = o; }); if (!s) return null; return { far: s.shadow.camera.far, d: s.position.distanceTo(V.camera.position.constructor ? new (V.camera.position.constructor)(0, 0, 0) : null) }; })()")
        ok('a spotlight’s shadow box reaches across the floor too', sp and sp['far'] >= sp['d'] + 1.2 * 2, sp)
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nshadows: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
