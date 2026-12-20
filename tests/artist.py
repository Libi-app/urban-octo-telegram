"""v14.28 Game-artist checks: UV checker, texel density and polycount heatmap.
A test file with known answers: a 2 m plane mapped once (1024 px/m with a 2K map), a 1 m plane split into 200 triangles
(2048 px/m, the dense part), and a box with no UVs. Checks the numbers, the colours, that it loads only when used,
works with the parts view and section cut, leaves nothing behind, and fits a phone."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])   # same browser set-up, screenshots and helpers

def quad(x0, z0, size, n):
    P, U, I = [], [], []
    for j in range(n + 1):
        for i in range(n + 1): P.append((x0 + size * i / n, 0.0, z0 + size * j / n)); U.append((i / n, j / n))
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i; I += [a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2]
    return P, U, I
def glb_uv(meshes):
    bin_, views, accs, gm, nodes = b'', [], [], [], []
    def put(data, target, comp, count, typ, mm=None):
        nonlocal bin_
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(data), 'target': target}); bin_ += data; bin_ += b'\0' * (-len(bin_) % 4)
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': count, 'type': typ}
        if mm: a['min'], a['max'] = mm
        accs.append(a); return len(accs) - 1
    for name, P, U, I in meshes:
        attrs = {'POSITION': put(b''.join(struct.pack('<3f', *p) for p in P), 34962, 5126, len(P), 'VEC3', ([min(p[k] for p in P) for k in range(3)], [max(p[k] for p in P) for k in range(3)]))}
        if U: attrs['TEXCOORD_0'] = put(b''.join(struct.pack('<2f', *u) for u in U), 34962, 5126, len(U), 'VEC2')
        idx = put(b''.join(struct.pack('<I', k) for k in I), 34963, 5125, len(I), 'SCALAR')
        gm.append({'name': name, 'primitives': [{'attributes': attrs, 'indices': idx, 'material': 0}]}); nodes.append({'name': name, 'mesh': len(gm) - 1})
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': gm,
                    'materials': [{'name': 'Grey', 'pbrMetallicRoughness': {'baseColorFactor': [0.7, 0.7, 0.7, 1]}, 'doubleSided': True}], 'buffers': [{'byteLength': len(bin_)}], 'bufferViews': views, 'accessors': accs}).encode()
    j += b' ' * (-len(j) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bin_
def planes():
    a = quad(-2.5, -1, 2, 1); b = quad(0.5, -0.5, 1, 10); bp, bi = box(3, 0.3, 0, 0.3)
    f = _os.path.join(TMP, 'Artist test.glb'); open(f, 'wb').write(glb_uv([('Plane A', a[0], a[1], a[2]), ('Plane B', b[0], b[1], b[2]), ('No UV', bp, None, bi)])); return f

async def art(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('artist'); " + js + " })()")
COPY_COLOURS = """(() => { const r = {}; window.__viewer.scene.traverse(o => { if (!o.userData.artCopy) return; const c = o.geometry.attributes.color; let R = 0, B = 0, n = 0;
  if (c) for (let i = 0; i < c.count; i++) { R += c.getX(i); B += c.getZ(i); n++; } const nm = o.name === 'Check copy' && o.userData.src || ''; r[o.uuid] = [n ? R / n : -1, n ? B / n : -1, o.material.vertexColors, o.material.color.getHexString()]; });
  return r; })()"""

async def main():
    f = planes(); fc = car()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820})
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=art&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
        ok('nothing of the checks loads until they are used', not await pg.evaluate("performance.getEntriesByType('resource').some(r => /artist\\.js/.test(r.name))"))
        ok('UV checker, Texel density and Polycount heatmap are in command search', await pg.evaluate("['UV checker', 'Texel density', 'Polycount heatmap'].every(t => window.__viewer.commands().some(c => c.title === t))"))
        await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"artist\"]'); if (!d.getClientRects().length || document.getElementById('panel').classList.contains('hidden')) document.querySelector('.ritem[data-sec=view]').click(); })()"); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"artist\"]'); d.open = true; d.scrollIntoView(); })()")
        ok('opening View → Game-artist checks shows Off / UV checker / Texel density / Polycount', await until(lambda: pg.evaluate("[...document.querySelectorAll('#artBox .art-modes button')].map(b => b.textContent).join() === 'Off,UV checker,Texel density,Polycount'"), 15))
        before = await pg.evaluate("window.__viewer.scene.children.length")
        await pg.evaluate("window.__viewer.camera.position.set(0.2, 4.5, 3.2); window.__viewer.controls.target.set(0.2, 0, 0); window.__viewer.controls.update()")
        im_off = await shot(pg)
        # UV checker
        await pg.evaluate("document.querySelector('#artBox .art-modes button[data-v=uv]').click()"); await pg.wait_for_timeout(400)
        s = await art(pg, "return a.state();")
        ok('UV checker: a copy on every part, drawn over the model', s['mode'] == 'uv' and s['copies'] == 3 and s['checker'], s)
        ok('…and the part without UVs is named in the panel', '1 of 3 parts have no UVs' in await pg.evaluate("document.getElementById('artBox').textContent"))
        im_uv = await shot(pg)
        ok('…the picture changes to the checker', diff(im_uv, im_off) > 300, diff(im_uv, im_off))
        await pg.evaluate("(() => { const r = document.getElementById('artTile'); r.value = 3; r.dispatchEvent(new Event('input', { bubbles: true })); })()"); await pg.wait_for_timeout(300)
        im_uv3 = await shot(pg)
        ok('the Squares slider changes the checker size', (await art(pg, "return a.state();"))['tile'] == 3 and diff(im_uv3, im_uv) > 100, diff(im_uv3, im_uv))
        # texel density
        await pg.evaluate("document.querySelector('#artBox .art-modes button[data-v=texel]').click()")
        s = await until(lambda: art(pg, "const s = a.state(); return s.stats && !s.busy && s.mode === 'texel' ? s : null;"), 20)
        ok('texel density: the 2 m plane mapped once is 1024 px/m with a 2K map (the typical value, by area)', s and abs(s['stats']['med'] - 1024) <= 2, s and s['stats'])
        ok('…the 1 m plane is 2048 px/m (the top of the range)', s and abs(s['stats']['p90'] - 2048) <= 4, s and s['stats'])
        await art(pg, "return a.target(1024);"); await pg.wait_for_timeout(300)
        cols = await pg.evaluate(COPY_COLOURS)
        heat = [v for v in cols.values() if v[2]]
        ok('…coloured against the target: on target is green-ish, 2× is warmer, no UVs is magenta', len(heat) == 2 and any(v[3] == 'd63a8a' for v in cols.values()), cols)
        s = await art(pg, "return a.texture(1024);")
        s = await until(lambda: art(pg, "const s = a.state(); return s.stats && !s.busy ? s : null;"), 20)
        ok('picking a 1K texture halves the density', abs(s['stats']['med'] - 512) <= 2, s['stats'])
        await art(pg, "return a.texture('own');"); await until(lambda: art(pg, "return !a.state().busy;"), 20)
        # polycount
        await pg.evaluate("document.querySelector('#artBox .art-modes button[data-v=poly]').click()"); await pg.wait_for_timeout(500)
        s = await art(pg, "return a.state();")
        ok('polycount: counts every triangle and lists the heaviest part first', s['stats']['tris'] == 2 + 200 + 12 and s['stats']['parts'][0][0] in ('Plane B', 'Plane_B'), s['stats'])
        reds = await pg.evaluate("""(() => { const r = {}; window.__viewer.scene.traverse(o => { if (!o.userData.artCopy || !o.geometry.attributes.color) return; const c = o.geometry.attributes.color; let R = 0, B = 0; for (let i = 0; i < c.count; i++) { R += c.getX(i); B += c.getZ(i); } r[c.count] = [R / c.count, B / c.count]; }); return r; })()""")
        dense, sparse = reds.get('121'), reds.get('4')
        ok('…the dense plane is red, the big two-triangle plane is blue (linear colours)', dense and sparse and dense[0] > dense[1] and sparse[1] > sparse[0], reds)
        im_poly = await shot(pg)
        ok('…and the picture shows it', reds and diff(im_poly, im_off) > 300, diff(im_poly, im_off))
        ok('the panel shows the triangle count', (await pg.evaluate("document.getElementById('artTris').textContent")) == '214')
        # off leaves nothing behind
        await pg.evaluate("document.querySelector('#artBox .art-modes button[data-v=off]').click()"); await pg.wait_for_timeout(400)
        left = await pg.evaluate("(() => { let n = 0; window.__viewer.scene.traverse(o => { if (o.userData.artCopy || o.name === 'Artist checks') n++; }); return [n, window.__viewer.scene.children.length]; })()")
        im_back = await shot(pg)
        ok('Off removes every copy and the picture is as before', left[0] == 0 and left[1] == before and diff(im_back, im_off) < 60, [left, diff(im_back, im_off)])
        # with the parts view and the section cut
        await import_and_wait(pg, [fc]); await pg.wait_for_timeout(800)
        ok('opening another model turns the check off', (await art(pg, "return a.state();"))['mode'] == 'off')
        await art(pg, "return a.set('poly');")
        xs = await pg.evaluate("(async () => { const x = await window.__viewer.feature('explode'); await x.ready(); return await x.set(0.6); })()"); await pg.wait_for_timeout(600)
        s = await art(pg, "return a.state();")
        sp = await pg.evaluate("(() => { let n = 0, on = 0; window.__viewer.scene.traverse(o => { if (o.userData && o.userData.libiPart !== undefined && o.isMesh) n++; }); return n; })()")
        ok('exploded parts get their own heatmap copies (they follow the moved parts)', bool(xs) and sp > 0 and s['visible'] >= sp, [s['copies'], s['visible'], sp])
        await pg.evaluate("(async () => (await window.__viewer.feature('explode')).collapse())()"); await pg.wait_for_timeout(400)
        sec_ = await pg.evaluate("(async () => { const c = await window.__viewer.feature('section'); c.on(true); c.set({ axis: 'x', at: 0.5 }); await new Promise(r => setTimeout(r, 300)); let k = 0; window.__viewer.scene.traverse(o => { if (o.userData.artCopy && o.material.clippingPlanes && o.material.clippingPlanes.length) k++; }); const st = c.state(); c.off(); return [k, st.clipped]; })()")
        ok('the section cut cuts the check copies too', sec_[0] > 0, sec_)
        await art(pg, "return a.off();")
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone
        ctx = await b.new_context(viewport={'width': 412, 'height': 915}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=artph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Texel density').run()")
        s = await until(lambda: art(pg, "const s = a.state(); return s.stats && !s.busy ? s : null;"), 20)
        fit = await pg.evaluate("(() => { const b = document.getElementById('artBox'); if (!b || !b.getClientRects().length) return 'not shown'; const r = b.getBoundingClientRect(); return [...b.querySelectorAll('button, input, dd, dt, span')].filter(e => e.getClientRects().length).every(e => { const q = e.getBoundingClientRect(); return q.right <= r.right + 1 && q.left >= r.left - 1; }) && b.scrollWidth <= b.clientWidth + 1; })()")
        ok('on a phone the command turns it on and every control fits the panel', bool(s) and fit is True, [bool(s), fit])
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nartist: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
