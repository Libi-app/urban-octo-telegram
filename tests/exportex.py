"""v14.53 (owner requests):
  - Exports carry every texture (base colour, normal, roughness, metallic, AO, emissive, opacity): FBX as a zip with a textures folder
    (or embedded in one .fbx), OBJ's MTL links them all, GLB/glTF can add them as files. Re-importing the export brings them back.
  - glTF's packed roughness/metallic picture is split into one picture each.
  - The optimized copy can be exported while the original stays in the library.
  - Copies of the same model in the library are combined into one (identical ones merge; collections and favourites are kept)."""
import os as _os, tempfile, struct, zlib, base64, io, zipfile
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])

def png(path, rgb, n=64):
    raw = b''.join(b'\x00' + bytes(rgb) * n for _ in range(n))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b''))
def truck(d):
    V = [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]; F = [(1,2,3,4),(5,8,7,6),(1,5,6,2),(2,6,7,3),(3,7,8,4),(5,1,4,8)]; mats = ['Roter', 'Container1', 'back_and_flaps1']
    vs = ''.join('v %g %g %g\n' % (x + i * 3, y, z) for i in range(3) for (x, y, z) in V)
    fs = ''.join(f'usemtl {mats[i]}\n' + ''.join('f %d/1 %d/2 %d/3 %d/4\n' % tuple(k + 8 * i for k in q) for q in F) for i in range(3))
    open(f'{d}/truck.obj', 'w').write('mtllib truck.mtl\no truck\n' + vs + 'vt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n' + fs)
    open(f'{d}/truck.mtl', 'w').write(''.join(f'newmtl {m}\nKd 0.8 0.8 0.8\n' for m in mats))
    for i, m in enumerate(mats):
        png(f'{d}/M142_{m}_BaseColor.png', (60 + 60 * i, 140, 80)); png(f'{d}/M142_{m}_Normal.png', (128, 128, 255)); png(f'{d}/M142_{m}_Roughness.png', (150, 150, 150)); png(f'{d}/M142_{m}_Metallic.png', (20, 20, 20))
    return [f'{d}/truck.obj', f'{d}/truck.mtl'] + sorted(f'{d}/{n}' for n in _os.listdir(d) if n.endswith('.png'))

EXP = """async ([fmt, tex]) => { const V = window.__viewer, E = await V.feature('export'); const r = await E.exportAs(fmt, V.model(), 'truck', 'm', tex == null ? {} : { textures: tex });
  const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return [r.filename, btoa(s)]; }"""
MAPS = "(() => { const out = {}; window.__viewer.model().traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { const r = out[m.name] = out[m.name] || []; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (m[k] && !r.includes(k)) r.push(k); }); }); return out; })()"

async def wait_model(pg, rx, n=80):
    for _ in range(n):
        await pg.wait_for_timeout(250)
        if await pg.evaluate("r => !!window.__viewer.model() && new RegExp(r, 'i').test((document.getElementById('subtitle') || {}).textContent || '')", rx): break
    await pg.wait_for_timeout(1500)

async def main():
    d = tempfile.mkdtemp(); out = tempfile.mkdtemp()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('.wt-skip') && document.querySelector('.wt-skip').click()"); await pg.wait_for_timeout(300)
        await pg.set_input_files('#fileInput', truck(d)); await wait_model(pg, 'truck')
        for _ in range(40):
            m = await pg.evaluate(MAPS)
            if all(len(v) >= 4 for v in m.values()): break
            await pg.wait_for_timeout(250)
        ok('the truck has its Substance textures (base colour, normal, roughness, metallic on each material)', len(m) == 3 and all(len(v) >= 4 for v in m.values()), m)

        # FBX, textures as files (default): a zip with the .fbx and every texture, linked in the FBX
        fn, data = await pg.evaluate(EXP, ['fbx', None]); z = zipfile.ZipFile(io.BytesIO(base64.b64decode(data))); names = z.namelist()
        need = [f'textures/{mm}_{k}.png' for mm in ('Roter', 'Container1', 'back_and_flaps1') for k in ('BaseColor', 'Normal', 'Roughness', 'Metallic')]
        ok('FBX export is a zip: truck.fbx plus a textures folder with every map of every material', fn == 'truck.zip' and 'truck.fbx' in names and all(n in names for n in need), (fn, names))
        fbx = z.read('truck.fbx')
        ok('…and the FBX links them by the properties engines read (DiffuseColor, NormalMap)', b'textures/Roter_Normal.png' in fbx and b'NormalMap' in fbx and b'DiffuseColor' in fbx, len(fbx))
        z.extractall(f'{out}/fbx')
        await pg.set_input_files('#fileInput', [f'{out}/fbx/truck.fbx'] + [f'{out}/fbx/{n}' for n in need]); await wait_model(pg, 'truck')
        m = await pg.evaluate(MAPS)
        ok('importing that FBX with its textures folder gives each material its base colour and normal map back', len(m) == 3 and all('map' in v and 'normalMap' in v for v in m.values()), m)

        tid = await pg.evaluate("window.__viewer.lib.assets.find(a => a.mainName === 'truck.obj').id")
        await pg.evaluate("id => window.__viewer.openAsset(id)", tid); await wait_model(pg, 'truck')
        # FBX without separate files: one .fbx with the textures inside
        fn2, data2 = await pg.evaluate(EXP, ['fbx', False]); raw = base64.b64decode(data2)
        open(f'{out}/one.fbx', 'wb').write(raw)
        ok('FBX with “textures as files” off is one .fbx with the textures embedded', fn2 == 'truck.fbx' and raw.count(b'\x89PNG') >= 12, (fn2, raw.count(b'\x89PNG')))

        # OBJ: the MTL links every map
        fn3, data3 = await pg.evaluate(EXP, ['obj', None]); z3 = zipfile.ZipFile(io.BytesIO(base64.b64decode(data3))); mtl = z3.read('truck.mtl').decode()
        ok('OBJ’s MTL links base colour, normal, roughness and metallic', all(k in mtl for k in ('map_Kd textures/', 'norm textures/', 'map_Pr textures/', 'map_Pm textures/')), mtl[:300])

        # GLB with textures as files
        fn4, data4 = await pg.evaluate(EXP, ['glb', True]); z4 = zipfile.ZipFile(io.BytesIO(base64.b64decode(data4)))
        ok('GLB with “textures as files” on: the .glb plus the textures folder', fn4 == 'truck.zip' and 'truck.glb' in z4.namelist() and sum(n.startswith('textures/') for n in z4.namelist()) >= 12, z4.namelist()[:6])
        fn5, _ = await pg.evaluate(EXP, ['glb', None])
        ok('GLB on its own is still one file (textures inside)', fn5 == 'truck.glb', fn5)

        # packed roughness/metallic (glTF style) is split
        await pg.evaluate("""(async () => { const T = await import('three'), m = (() => { let r; window.__viewer.model().traverse(o => { if (o.isMesh && !r) r = Array.isArray(o.material) ? o.material[0] : o.material; }); return r; })();
          const px = new Uint8Array(16 * 16 * 4); for (let i = 0; i < px.length; i += 4) { px[i] = 10; px[i + 1] = 128; px[i + 2] = 250; px[i + 3] = 255; }
          const t = new T.DataTexture(px, 16, 16); t.needsUpdate = true; m.roughnessMap = t; m.metalnessMap = t; m.needsUpdate = true; })()""")
        fn6, data6 = await pg.evaluate(EXP, ['obj', None]); z6 = zipfile.ZipFile(io.BytesIO(base64.b64decode(data6)))
        rn = [n for n in z6.namelist() if n.endswith('_Roughness.png')]; mn = [n for n in z6.namelist() if n.endswith('_Metallic.png')]
        def grey(b):
            import zlib as Z
            i = 8; idat = b''
            while i < len(b):
                L = struct.unpack('>I', b[i:i + 4])[0]; t = b[i + 4:i + 8]
                if t == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', b[i + 8:i + 18])
                if t == b'IDAT': idat += b[i + 8:i + 8 + L]
                i += 12 + L
            raw = Z.decompress(idat); bpp = {2: 3, 6: 4, 0: 1, 4: 2}[ct]; return raw[1]   # first pixel's first byte (filter byte 0 at the start of the row)
        vals = None
        try:
            r1 = [n for n in rn if 'Roter' in n or True][0]; m1 = [n for n in mn if n.split('_Metallic')[0] == r1.split('_Roughness')[0]][0]
            vals = (grey(z6.read(r1)), grey(z6.read(m1)))
        except Exception as e: vals = repr(e)
        ok('a packed roughness/metallic picture is split: roughness from green (128), metallic from blue (250)', isinstance(vals, tuple) and abs(vals[0] - 128) <= 2 and abs(vals[1] - 250) <= 2, vals)

        # copies: an exact copy and a changed copy of the same model, then Combine copies
        aid = await pg.evaluate("window.__viewer.lib.assets.find(a => /truck/i.test(a.name) && a.mainName === 'truck.obj').id")
        await pg.evaluate("id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.favorite = false; return window.__viewer.lt.put(a); }", aid)
        dup = await pg.evaluate("id => window.__viewer.lt.dupAsset(id)", aid)
        await pg.evaluate("id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.favorite = true; a.tags = ['hero']; return window.__viewer.lt.put(a); }", dup)
        g = await pg.evaluate("window.__viewer.lt.copyGroups()")
        ok('copies of the same model are found as one group', any(set(x) >= {aid, dup} for x in g), g)
        await pg.evaluate("location.hash = '#library'"); await pg.wait_for_timeout(1200)
        await pg.evaluate("(() => { const t = [...document.querySelectorAll('.side .item, [data-col]')].find(e => /home/i.test(e.textContent)); t && t.click(); })()"); await pg.wait_for_timeout(600)
        note = await pg.evaluate("(document.querySelector('.copynote') || {}).textContent || ''")
        ok('Home says a model is in the library more than once and offers Combine copies', 'more than once' in note and 'Combine copies' in note, note)
        await pg.evaluate("document.getElementById('combineBtn').click()"); await pg.wait_for_timeout(600)
        await pg.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(b => /combine/i.test(b.textContent)).click()")
        for _ in range(60):
            await pg.wait_for_timeout(250)
            if not await pg.evaluate("window.__viewer.lt.copyGroups().length"): break
        left = await pg.evaluate("window.__viewer.lib.assets.filter(a => a.mainName === 'truck.obj').map(a => [a.id, !!a.favorite, a.tags || []])")
        ok('Combine copies leaves one truck, keeping the copy’s favourite and tags', len(left) == 1 and left[0][1] and 'hero' in left[0][2], left)

        # export the optimized copy, original kept
        await pg.evaluate("location.hash = '#viewer'"); await pg.wait_for_timeout(600)
        await import_and_wait(pg, [DUCK]); await wait_model(pg, 'duck')
        await pg.evaluate("document.getElementById('pfOptNow') && !document.getElementById('pfOptNow').hidden && document.getElementById('pfOptNow').click()")
        for _ in range(120):
            await pg.wait_for_timeout(250)
            if await pg.evaluate("!document.getElementById('pfExpOpt').hidden"): break
        vis = await pg.evaluate("!document.getElementById('pfExpOpt').hidden")
        ok('with an optimized copy, Performance offers Export optimized…', vis)
        if vis:
            async with pg.expect_download(timeout=60000) as dl:
                await pg.evaluate("(() => { const a = window.__viewer.lib.assets.find(x => /duck/i.test(x.mainName)); window.__viewer.lt.exportOptimized(a, 'glb'); })()")
            f = await dl.value; nm = f.suggested_filename
            ok('…which downloads “… (optimized)” as a file', 'optimized' in nm, nm)
            st = await pg.evaluate("(() => { const a = window.__viewer.lib.assets.find(x => /duck/i.test(x.mainName)); return a ? [a.ext, a.tris, a.optTris || 0] : null; })()")
            ok('…and the original stays in the library, unchanged (full triangle count, its own format)', st and st[0] == 'glb' and st[1] > st[2] > 0, st)
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nexportex: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
