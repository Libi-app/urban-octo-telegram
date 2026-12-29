"""v14.52 (owner report: "when I drag in my whole model file, the model doesn't pick up the textures, nothing in the texture list either").
  - A model that links none of its textures, dropped with pictures beside it (a folder or several files): the pictures are connected by name.
  - A model whose MTL/FBX links a TGA texture: the TGA is read (it used to be skipped), and it shows in the model's texture list."""
import os as _os, tempfile, struct, zlib
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])

def png(path, rgb, n=64):
    raw = b''.join(b'\x00' + bytes(rgb) * n for _ in range(n))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b''))
def make(d):
    V = [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]; F = [(1,2,3,4),(5,8,7,6),(1,5,6,2),(2,6,7,3),(3,7,8,4),(5,1,4,8)]
    body = ''.join('v %g %g %g\n' % p for p in V) + 'vt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n' + ''.join('f %d/1 %d/2 %d/3 %d/4\n' % q for q in F)
    open(f'{d}/crate.obj', 'w').write('o crate\n' + body)
    png(f'{d}/crate_BaseColor.png', (200, 90, 40)); png(f'{d}/crate_Normal.png', (128, 128, 255)); png(f'{d}/crate_Roughness.png', (180, 180, 180))
    _os.makedirs(f'{d}/b/textures', exist_ok=True)
    open(f'{d}/b/barrel.obj', 'w').write('mtllib barrel.mtl\no barrel\nusemtl wood\n' + body)
    open(f'{d}/b/barrel.mtl', 'w').write('newmtl wood\nKd 1 1 1\nmap_Kd textures\\barrel_diffuse.tga\n')
    _os.makedirs(f'{d}/s', exist_ok=True); mats = ['Roter', 'Container1', 'back_and_flaps1']
    vs = ''.join('v %g %g %g\n' % (x + i * 3, y, z) for i in range(3) for (x, y, z) in V)
    fs = ''.join(f'usemtl {mats[i]}\n' + ''.join('f %d/1 %d/2 %d/3 %d/4\n' % tuple(k + 8 * i for k in q) for q in F) for i in range(3))
    open(f'{d}/s/truck.obj', 'w').write('mtllib truck.mtl\no truck\n' + vs + 'vt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n' + fs)
    open(f'{d}/s/truck.mtl', 'w').write(''.join(f'newmtl {m}\nKd 0.8 0.8 0.8\n' for m in mats))
    for i, m in enumerate(mats):
        png(f'{d}/s/M142_{m}_BaseColor.png', (60 + 60 * i, 140, 80)); png(f'{d}/s/M142_{m}_Normal.png', (128, 128, 255)); png(f'{d}/s/M142_{m}_Roughness.png', (150, 150, 150)); png(f'{d}/s/M142_{m}_Metallic.png', (0, 0, 0)); png(f'{d}/s/M142_{m}_Height.png', (128, 128, 128))
    _os.makedirs(f'{d}/c', exist_ok=True)
    open(f'{d}/c/box.obj', 'w').write('mtllib box.mtl\no box\nusemtl Container1\n' + body)
    open(f'{d}/c/box.mtl', 'w').write('newmtl Container1\nKd 1 1 1\nmap_Kd Container1_BaseColor.png\n')
    png(f'{d}/c/Container1_BaseColor.png', (90, 120, 60)); png(f'{d}/c/Container1_Normal.png', (128, 128, 255)); png(f'{d}/c/Container1_Roughness.png', (170, 170, 170))
    png(f'{d}/c/Container1_Metallic.png', (30, 30, 30)); png(f'{d}/c/Container1_Emissive.png', (250, 200, 40)); png(f'{d}/c/Container1_Opacity.png', (255, 255, 255)); png(f'{d}/c/Container1_Height.png', (128, 128, 128))
    w = h = 32; open(f'{d}/b/textures/barrel_diffuse.tga', 'wb').write(struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, w, h, 32, 8) + bytes((60, 200, 20, 255)) * (w * h))

SETS = "(() => { if (!window.__viewer.model() || !/truck/i.test(document.getElementById('subtitle').textContent)) return null; const out = {}; window.__viewer.model().traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { const r = out[m.name] = out[m.name] || {}; for (const k of ['map', 'normalMap']) if (m[k]) { const n = (m[k].name || m[k].userData && m[k].userData.file || '') + ''; const hit = ['Roter', 'Container1', 'back_and_flaps1'].find(x => n.toLowerCase().includes(x.toLowerCase())); r[k] = hit || n || 'unnamed'; } }); }); return out; })()"
MAPS = "(() => { const out = {}; window.__viewer.model().traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] && (m[k].image || m[k].source && m[k].source.data)) out[k] = (out[k] || 0) + 1; }); }); return out; })()"

async def main():
    d = tempfile.mkdtemp(); make(d)
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 800})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('.wt-skip') && document.querySelector('.wt-skip').click()"); await pg.wait_for_timeout(300)
        # 1. model + loose pictures (what a dropped folder gives importFiles)
        await pg.set_input_files('#fileInput', [f'{d}/crate.obj', f'{d}/crate_BaseColor.png', f'{d}/crate_Normal.png', f'{d}/crate_Roughness.png'])
        for _ in range(60):
            await pg.wait_for_timeout(250)
            m = await pg.evaluate("window.__viewer.model() ? " + MAPS + " : null")
            if m and m.get('map'): break
        await pg.wait_for_timeout(800); m = await pg.evaluate(MAPS)
        ok('a model that links no textures, dropped with its pictures: base colour, normal and roughness are connected by name', m.get('map') and m.get('normalMap') and m.get('roughnessMap'), m)
        t = await pg.evaluate("(window.__viewer.lib.assets.find(a => /crate/i.test(a.name)) || {}).id")
        await pg.evaluate("location.hash = '#library'"); await pg.wait_for_timeout(600); await pg.evaluate(f"window.__viewer.openAsset('{t}')"); await pg.wait_for_timeout(2500)
        m2 = await pg.evaluate(MAPS)
        ok('…and they are still there when the model is opened again', m2.get('map') and m2.get('normalMap'), m2)
        # 2. an MTL that links a TGA in a sub-folder
        await pg.set_input_files('#fileInput', [f'{d}/b/barrel.obj', f'{d}/b/barrel.mtl', f'{d}/b/textures/barrel_diffuse.tga'])
        for _ in range(60):
            await pg.wait_for_timeout(250)
            if await pg.evaluate("!!(window.__viewer.model() && window.__viewer.model().getObjectByName && (window.__viewer.lib.assets.find(a => /barrel/i.test(a.name)) || 0) && document.getElementById('subtitle').textContent.includes('barrel'))"): break
        await pg.wait_for_timeout(1200)
        tg = await pg.evaluate("(() => { let r = null; window.__viewer.model().traverse(o => { if (o.isMesh && o.material && o.material.map) { const i = o.material.map.image; r = i ? [i.width || (i.data && i.width), !!(i.data || i.src || i.getContext)] : 'noimage'; } }); return r; })()")
        ok('a TGA texture the MTL links (in a sub-folder) is read', tg and tg != 'noimage' and tg[0] == 32, tg)
        a = await pg.evaluate("(window.__viewer.lib.assets.find(a => /barrel/i.test(a.name)) || {}).textures || 0")
        ok('…and counts as one of the model’s textures', a >= 1, a)
        # 3. Substance Painter export: one texture set per material, <mesh>_<set>_<map>.png, the model links none (owner's truck)
        await pg.set_input_files('#fileInput', [f'{d}/s/truck.obj', f'{d}/s/truck.mtl'] + [f'{d}/s/{n}' for n in sorted(_os.listdir(f'{d}/s')) if n.endswith('.png')])
        for _ in range(80):
            await pg.wait_for_timeout(250)
            st = await pg.evaluate(SETS)
            if st and all(v.get('map') for v in st.values()): break
        await pg.wait_for_timeout(800); st = await pg.evaluate(SETS)
        ok('Substance Painter sets: each material gets its own base colour', st and len(st) == 3 and all(v.get('map') == k for k, v in st.items()), st)
        ok('…and its own normal map', st and all(v.get('normalMap') == k for k, v in st.items()), st)
        # 4. the model links only its base colour; the other maps sit beside it (owner: "only the base colour is applied")
        await pg.set_input_files('#fileInput', [f'{d}/c/box.obj', f'{d}/c/box.mtl'] + [f'{d}/c/{n}' for n in sorted(_os.listdir(f'{d}/c')) if n.endswith('.png')])
        ALL = "(() => { if (!window.__viewer.model() || !/box/i.test(document.getElementById('subtitle').textContent)) return null; let r = null; window.__viewer.model().traverse(o => { if (o.isMesh && !r) { const m = Array.isArray(o.material) ? o.material[0] : o.material; r = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'bumpMap'].filter(k => m[k]); } }); return r; })()"
        for _ in range(80):
            await pg.wait_for_timeout(250); got = await pg.evaluate(ALL)
            if got and len(got) >= 6: break
        await pg.wait_for_timeout(800); got = await pg.evaluate(ALL) or []
        ok('the model links only its base colour: normal, roughness, metallic, emissive and opacity beside it are applied too', all(k in got for k in ('map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap')), got)
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nfoldertex: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
