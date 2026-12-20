"""v14.27 Section cut. A plane cuts through the test car: it loads only when used, cuts what is drawn (also the parts view's
stand-ins), fills the cut face, follows Direction / Cut at / Tilt / Flip, and when turned off leaves nothing behind (no clipping
group, no planes on the materials, no caps). Runs on the engine the browser gives (WebGPU or WebGL) and on forced WebGL."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'explode.py')).read().split('\nasync def main')[0])   # the same browser set-up and test car as the explode suite
import zlib
class Image:   # a tiny PNG reader (8-bit RGB/RGBA screenshots), so the test needs nothing beyond Playwright
    def __init__(self, data):
        pos, idat = 8, b''
        while pos < len(data):
            n = struct.unpack('>I', data[pos:pos + 4])[0]; t = data[pos + 4:pos + 8]; c = data[pos + 8:pos + 8 + n]; pos += 12 + n
            if t == b'IHDR': self.width, self.height, _, ct = struct.unpack('>IIBB', c[:10]); bpp = 4 if ct == 6 else 3
            elif t == b'IDAT': idat += c
        raw, st = zlib.decompress(idat), self.width * bpp; out = bytearray(self.height * st); prev = bytearray(st); i = 0
        for y in range(self.height):
            f = raw[i]; line = bytearray(raw[i + 1:i + 1 + st]); i += 1 + st
            for x in range(st):
                a = line[x - bpp] if x >= bpp else 0; b = prev[x]; cc = prev[x - bpp] if x >= bpp else 0
                if f == 1: line[x] = (line[x] + a) & 255
                elif f == 2: line[x] = (line[x] + b) & 255
                elif f == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
                elif f == 4:
                    p0 = a + b - cc; pa, pb, pc = abs(p0 - a), abs(p0 - b), abs(p0 - cc)
                    line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else cc)) & 255
            out[y * st:(y + 1) * st] = line; prev = line
        self.px, self.bpp = out, bpp
    def load(self): return self
    def __getitem__(self, xy): o = (xy[1] * self.width + xy[0]) * self.bpp; return self.px[o], self.px[o + 1], self.px[o + 2]

async def sec(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('section'); " + js + " })()")
async def shot(pg):
    await pg.wait_for_timeout(400)
    r = await pg.evaluate("(() => { const q = window.__viewer.renderer.domElement.getBoundingClientRect(); return { x: q.left, y: q.top, width: q.width, height: q.height }; })()")
    r = { 'x': r['x'] + r['width'] * 0.1, 'y': r['y'] + r['height'] * 0.2, 'width': r['width'] * 0.48, 'height': r['height'] * 0.64 }   # the model, not the panels or toasts
    b = await pg.screenshot(clip=r); return Image(b)
def diff(a, b):
    w, h = min(a.width, b.width), min(a.height, b.height); n = 0; pa, pb = a.load(), b.load()
    for y in range(0, h, 3):
        for x in range(0, w, 3):
            p, q = pa[x, y], pb[x, y]
            if abs(p[0] - q[0]) + abs(p[1] - q[1]) + abs(p[2] - q[2]) > 40: n += 1
    return n
def reds(im):
    n = 0; px = im.load()
    for y in range(0, im.height, 2):
        for x in range(0, im.width, 2):
            r, g, b = px[x, y]
            if r > 150 and g < 110 and b < 110 and r - g > 70: n += 1
    return n

async def main():
    f = car()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        bg = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-unsafe-webgpu'])
        for q, tag, br in (('&engine=webgl', 'WebGL', b), ('', 'WebGPU if the browser has it', bg)):
            ctx = await br.new_context(viewport={'width': 1366, 'height': 820})
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=sec' + q); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
            ok(f'nothing of the section cut loads until it is used ({tag})', not await pg.evaluate("performance.getEntriesByType('resource').some(r => /section\\.js/.test(r.name))"))
            ok('Section cut is in command search', await pg.evaluate("window.__viewer.commands().some(c => c.title === 'Section cut')"))
            await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"section\"]'); if (!d.getClientRects().length || document.getElementById('panel').classList.contains('hidden')) document.querySelector('.ritem[data-sec=view]').click(); })()"); await pg.wait_for_timeout(300)
            await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"section\"]'); d.open = false; d.open = true; d.scrollIntoView(); })()")
            ok('opening View → Section cut shows its switch, the controls stay hidden while it is off', await until(lambda: pg.evaluate("!!document.getElementById('secOn') && document.getElementById('secCtl').hidden"), 15))
            before = await pg.evaluate("window.__viewer.scene.children.length")
            await pg.evaluate("window.__viewer.camera.position.set(2.2, 2.6, 6); window.__viewer.controls.target.set(0, 0.6, 0); window.__viewer.controls.update()")
            im_off = await shot(pg)
            await pg.evaluate("document.getElementById('secOn').click()"); await pg.wait_for_timeout(300)
            s = await sec(pg, "return a.set({ axis: 'z', flip: false, at: 0.5, ta: 0, tb: 0, cap: 'red' });")
            eng = s['engine']
            ok(f'turning it on cuts on this engine ({tag} → {eng})', s['on'] and (s['wrapped'] if eng == 'webgpu' else s['clipped'] > 0), s)
            if q: ok('forced WebGL uses material clipping planes', eng == 'webgl', eng)
            ok('the plane faces along the chosen axis and sits in the middle of the model', abs(abs(s['normal'][2]) - 1) < 1e-3 and abs(s['constant'] - (s['range'][0] + s['range'][1]) / 2) < 1e-3, s)
            ok('the controls show once it is on, with Z picked', await pg.evaluate("!document.getElementById('secCtl').hidden && document.querySelector('#secAxis .on').dataset.v === 'z'"))
            px = eng == 'webgl' or not any('createBuffer' in e for e in errs)   # this machine's software WebGPU can't draw the model; its pixel checks run on WebGL
            if not px: print('NOTE  software WebGPU here can\'t draw the model, so the picture checks for WebGPU are skipped (structure checked below)'); errs[:] = [e for e in errs if 'createBuffer' not in e]
            im_half = await shot(pg)
            if px: ok('the cut face is filled (red shows where the car is cut)', reds(im_half) > 40 and reds(im_off) < reds(im_half) / 4, [reds(im_off), reds(im_half)])
            s = await sec(pg, "await new Promise(r => setTimeout(r, 50)); return a.state();")
            ok('…with one flat cap per solid mesh, sharing the model\'s vertex data', s['caps'] >= 3, s['caps'])
            await sec(pg, "return a.set({ cap: 'off' });"); im_open = await shot(pg)
            if px: ok('“Open” leaves the cut unfilled', reds(im_open) < reds(im_half) / 4, reds(im_open))
            await sec(pg, "return a.set({ at: 0 });"); im_gone = await shot(pg)
            await sec(pg, "return a.set({ at: 1 });"); im_all = await shot(pg)
            if px: ok('“Cut at” moves the cut: 0% removes the model, 100% removes nothing', diff(im_gone, im_off) > 300 and diff(im_all, im_off) < 60, [diff(im_gone, im_off), diff(im_all, im_off)])
            s1 = await sec(pg, "return a.set({ at: 0.5, flip: true });")
            ok('Flip removes the other side', s1['normal'][2] * s['normal'][2] < 0, [s['normal'], s1['normal']])
            s2 = await sec(pg, "return a.set({ flip: false, ta: 30 });")
            ok('Tilt turns the plane', abs(abs(s2['normal'][2]) - 0.866) < 0.01, s2['normal'])
            s3 = await sec(pg, "return a.set({ ta: 0, axis: 'y' });")
            ok('the helper plane shows while you move the cut', s3['helper'], s3)
            await pg.wait_for_timeout(1900)
            ok('…and is hidden again after a moment', not (await sec(pg, "return a.state();"))['helper'])
            # the parts view's stand-ins are cut too
            await pg.evaluate("document.querySelector('details.grp[data-g=\"explode\"]').open = true")
            xs = await pg.evaluate("(async () => { const x = await window.__viewer.feature('explode'); await x.ready(); return await x.set(0.5); })()")
            await sec(pg, "return a.set({ axis: 'z', at: 0.5, cap: 'red' });"); await pg.wait_for_timeout(300)
            s = await sec(pg, "return a.state();")
            inside = await pg.evaluate("(() => { const g = []; window.__viewer.scene.traverse(o => { if (o.userData && o.userData.libiStandins) g.push(o.parent && o.parent.isClippingGroup ? 'clip' : o.parent === window.__viewer.scene ? 'scene' : 'other'); }); return g; })()")
            ok('exploded parts are cut too (stand-ins inside the cut, caps on them)', bool(xs) and s['caps'] >= 3 and (inside == ['clip'] if eng == 'webgpu' else inside == ['scene']), [inside, s['caps'], s['clipped']])
            try: await pg.evaluate("(async () => (await window.__viewer.feature('explode')).collapse())()")
            except Exception as e:
                if px: raise   # software WebGPU: three.js can't free buffers it never managed to make here
            await pg.wait_for_timeout(300)
            # off leaves nothing behind
            await pg.evaluate("document.getElementById('secOn').click()"); await pg.wait_for_timeout(300)
            left = await pg.evaluate("""(() => { const v = window.__viewer, r = { cg: 0, caps: 0, planes: 0, helper: 0 }; v.scene.traverse(o => { if (o.isClippingGroup) r.cg++; if (o.name === 'Section caps' || o.name === 'Section plane') r.helper++;
                if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.clippingPlanes && m.clippingPlanes.length) r.planes++; if (m.side === 1 && m.isMeshBasicMaterial) r.caps++; }); });
                r.local = !!v.renderer.localClippingEnabled; r.kids = v.scene.children.length; r.holder = v.model().parent.parent === v.scene; return r; })()""")
            ok('turning it off leaves nothing behind (no clipping group, planes, caps or helper; the model back in place)', left['cg'] == 0 and left['planes'] == 0 and left['caps'] == 0 and left['helper'] == 0 and not left['local'] and left['holder'] and left['kids'] == before, left)
            im_back = await shot(pg)
            if px: ok('…and the picture is the same as before', diff(im_back, im_off) < 60, diff(im_back, im_off))
            # opening another model turns it off
            await sec(pg, "return a.on(true);")
            await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
            s = await sec(pg, "return a.state();")
            ok('opening another model turns the cut off', not s['on'] and not s['wrapped'] and s['clipped'] == 0, s)
            errs[:] = [e for e in errs if px or not re.search(r'createBuffer|popErrorScope|unregisterToken', e)]   # software WebGPU noise
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        # phone: the panel fits
        ctx = await b.new_context(viewport={'width': 412, 'height': 915}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=secph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Section cut').run()")
        s = await until(lambda: sec(pg, "return a.state().on ? a.state() : null;"), 20)
        fit = await pg.evaluate("(() => { const b = document.getElementById('secBox'); if (!b || !b.offsetParent) return 'not shown'; const r = b.getBoundingClientRect(); return [...b.querySelectorAll('button, input, label, em')].filter(e => e.offsetParent).every(e => { const q = e.getBoundingClientRect(); return q.right <= r.right + 1 && q.left >= r.left - 1; }) && b.scrollWidth <= b.clientWidth + 1; })()")
        ok('on a phone the command turns it on and every control fits the panel', bool(s) and fit is True, [s and s['on'], fit])
        ok('no page errors (phone)', not errs, errs)
        await b.close(); await bg.close()
    n = sum(CHECKS); print(f"\nsection: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
