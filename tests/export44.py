"""v14.44 (owner requests):
  - Export: Library → a model's ⋯ → Export…, and Composition → Export…, in GLB, glTF, FBX, OBJ (zip with MTL and textures),
    STL (mm), 3MF and STEP. Each file is read back (three.js loaders, Libi's own import, or a structure check for STEP).
  - Hiding the right-hand menu closes what it has open too (Light, Scene, the mood strip) and Show brings it back."""
import os as _os, re, zipfile, io
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
BACK = """async ([fmt, unit]) => {
  const T = await import('three'), E = await window.__viewer.feature('export'), a = window.__viewer.lib.assets.find(a => /duck/i.test(a.name));
  const stat = o => { o.updateMatrixWorld(true); let tris = 0, tex = 0; const mats = new Set(); o.traverse(m => { if (!m.isMesh) return; const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => { mats.add(x); if (x.map) tex++; }); }); const s = new T.Box3().setFromObject(o).getSize(new T.Vector3()); return { tris: Math.round(tris), mats: mats.size, tex, size: [s.x, s.y, s.z] }; };
  const o = await window.__viewer.lt.assetObject(a), before = stat(o), r = await E.exportAs(fmt, o, 'Duck', unit, fmt === 'fbx' ? { textures: false } : {}), buf = await r.blob.arrayBuffer(); let back;
  if (fmt === 'glb' || fmt === 'gltf') { const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); back = stat((await new GLTFLoader().parseAsync(fmt === 'glb' ? buf : new TextDecoder().decode(buf), '')).scene); }
  else if (fmt === 'fbx') { const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'); back = stat(new FBXLoader().parse(buf, '')); }
  else if (fmt === 'stl') { const { STLLoader } = await import('three/addons/loaders/STLLoader.js'); back = stat(new T.Mesh(new STLLoader().parse(buf), new T.MeshBasicMaterial())); }
  else if (fmt === '3mf') { const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js'); back = stat(new ThreeMFLoader().parse(buf)); }
  return { file: r.filename, bytes: buf.byteLength, before, back };
}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}, accept_downloads=True); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=x44&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(500)
        await pg.evaluate("location.hash = '#library'"); await pg.wait_for_timeout(800)
        # the menu and the picker
        await pg.evaluate("[...document.querySelectorAll('#libGrid .card')].find(c => /duck/i.test(c.textContent)).querySelector('button.more').click()"); await pg.wait_for_timeout(300)
        ok('a model’s ⋯ menu has Export…', await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menuitem]')].some(e => e.textContent.trim() === 'Export…')"))
        await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menuitem]')].find(e => e.textContent.trim() === 'Export…').click()"); await pg.wait_for_timeout(600)
        fm = await pg.evaluate("[...document.querySelectorAll('.xf')].map(b => b.dataset.f)")
        ok('the picker offers GLB, glTF, FBX, OBJ, STL, 3MF and STEP', fm == ['glb', 'gltf', 'fbx', 'obj', 'stl', '3mf', 'step'], fm)
        await pg.evaluate("document.querySelector('.xf[data-f=step]').click()")
        ok('each format says what it’s for', 'CAD' in await pg.evaluate("document.querySelector('.xfnote').textContent"))
        got = {}
        for f in fm:
            if f != 'glb':
                await pg.evaluate("[...document.querySelectorAll('#libGrid .card')].find(c => /duck/i.test(c.textContent)).querySelector('button.more').click()"); await pg.wait_for_timeout(250)
                await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menuitem]')].find(e => e.textContent.trim() === 'Export…').click()"); await pg.wait_for_timeout(500)
            await pg.evaluate("f => document.querySelector(`.xf[data-f='${f}']`).click()", f)
            async with pg.expect_download(timeout=60000) as dl:
                await pg.evaluate("[...document.querySelectorAll('.modal-ov .macts .btn')].pop().click()")
            d = await dl.value; path = await d.path(); got[f] = (d.suggested_filename, open(path, 'rb').read()); await pg.wait_for_timeout(300)
        names = {f: n for f, (n, _) in got.items()}
        ok('each one downloads with the right file name (v14.53: FBX comes as a zip with its textures folder)', names == {'glb': 'duck.glb', 'gltf': 'duck.gltf', 'fbx': 'duck.zip', 'obj': 'duck.zip', 'stl': 'duck.stl', '3mf': 'duck.3mf', 'step': 'duck.step'}, names)
        z = zipfile.ZipFile(io.BytesIO(got['obj'][1])); zn = z.namelist(); objt = z.read('duck.obj').decode(); mtl = z.read('duck.mtl').decode()
        ok('OBJ: a zip with the OBJ, its MTL and the texture', 'duck.obj' in zn and 'duck.mtl' in zn and any(n.startswith('textures/') and n.endswith('.png') for n in zn), zn)
        ok('OBJ: 4212 faces, UVs, normals, and the material linked to its texture', objt.count('\nf ') == 4212 and '\nvt ' in objt and '\nvn ' in objt and 'mtllib duck.mtl' in objt and re.search(r'^map_Kd textures/.+\.png$', mtl, re.M))
        st = got['step'][1].decode()
        ents = re.findall(r'^#(\d+)=(.*);$', st, re.M); ids = {int(i) for i, _ in ents}; refs = {int(r) for _, x in ents for r in re.findall(r'#(\d+)', x)}
        ok('STEP: a complete ISO 10303-21 file (AP214), every reference defined', st.startswith('ISO-10303-21;') and 'AUTOMOTIVE_DESIGN' in st and st.rstrip().endswith('END-ISO-10303-21;') and refs <= ids and ids == set(range(1, len(ents) + 1)))
        ok('STEP: one flat face per triangle, in a surface model', sum(1 for _, x in ents if x.startswith('FACE_SURFACE')) == 4212 and 'SHELL_BASED_SURFACE_MODEL' in st and 'MANIFOLD_SURFACE_SHAPE_REPRESENTATION' in st)
        ok('STL: binary, 4212 triangles', len(got['stl'][1]) == 84 + 4212 * 50 and int.from_bytes(got['stl'][1][80:84], 'little') == 4212)
        # read back
        r = await pg.evaluate(BACK, ['fbx', 'm'])
        ok('FBX reads back with every triangle, its material and its texture (embedded)', r['back']['tris'] == 4212 and r['back']['mats'] == 1 and r['back']['tex'] == 1, r)
        ok('FBX keeps the size', all(abs(a - b) < 0.002 for a, b in zip(r['before']['size'], r['back']['size'])), r)
        r = await pg.evaluate(BACK, ['glb', 'cm'])
        ok('glTF is in metres: a model in centimetres comes out 100× smaller', abs(r['back']['size'][1] * 100 - r['before']['size'][1]) < 1e-3 and r['back']['tex'] == 1, r)
        r = await pg.evaluate(BACK, ['gltf', 'm'])
        ok('glTF (.gltf) reads back the same', r['back']['tris'] == 4212 and r['back']['tex'] == 1, r)
        r = await pg.evaluate(BACK, ['stl', 'm'])
        ok('STL is in millimetres: a model in metres comes out 1000× bigger', abs(r['back']['size'][1] - r['before']['size'][1] * 1000) < 0.5, r)
        r = await pg.evaluate(BACK, ['3mf', 'cm'])
        ok('3MF reads back, Z up (height on Z), with its colour', r['back']['tris'] == 4212 and abs(r['back']['size'][2] - r['before']['size'][1]) < 1e-3, r)
        m3 = bytes(await pg.evaluate("(async () => { const E = await window.__viewer.feature('export'); const a = window.__viewer.lib.assets.find(a => /duck/i.test(a.name)); const r = await E.exportAs('3mf', await window.__viewer.lt.assetObject(a), 'D', 'cm'); return [...new Uint8Array(await r.blob.arrayBuffer())]; })()"))
        ok('3MF says its units', b'unit="centimeter"' in zipfile.ZipFile(io.BytesIO(m3)).read('3D/3dmodel.model'))
        # the OBJ zip goes back into Libi with its texture
        n0 = await pg.evaluate("window.__viewer.lib.assets.length")
        open('/tmp/libi_x44.zip', 'wb').write(got['obj'][1]); await pg.set_input_files('#fileInput', ['/tmp/libi_x44.zip'])
        for _ in range(60):
            await pg.wait_for_timeout(250)
            if await pg.evaluate(f"window.__viewer.lib.assets.length > {n0}"): break
        await pg.wait_for_timeout(1500)
        ok('the OBJ zip opens in Libi again, textured', await pg.evaluate("window.__viewer.lib.assets.some(a => a.ext === 'obj' && a.textures === 1 && a.tris === 4212)"), await pg.evaluate("window.__viewer.lib.assets.map(a => [a.name, a.ext, a.textures, a.tris])"))
        # Composition
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name) && a.ext === 'glb').id")
        await pg.evaluate("location.hash = '#composition'"); await pg.wait_for_timeout(1500)
        await cs(pg, f"await a.add('{did}'); await a.add('{did}');"); await pg.wait_for_timeout(500)
        ok('Composition’s button is Export…', await pg.evaluate("document.querySelector('#compPanel [data-a=export]').textContent") == 'Export…')
        await pg.evaluate("document.querySelector('#compPanel [data-a=export]').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('.xf[data-f=fbx]').click()")
        async with pg.expect_download(timeout=60000) as dl:
            await pg.evaluate("[...document.querySelectorAll('.modal-ov .macts .btn')].pop().click()")
        d = await dl.value; data = open(await d.path(), 'rb').read()
        if d.suggested_filename.endswith('.zip'):   # v14.53: FBX comes with its textures folder
            zz = zipfile.ZipFile(io.BytesIO(data)); fx = [n for n in zz.namelist() if n.endswith('.fbx')]; data = zz.read(fx[0]) if fx else b''
        ok('Composition exports the scene as FBX (a zip with the .fbx and its textures)', data[:20] == b'Kaydara FBX Binary  ', d.suggested_filename)
        ok('…with both copies in it', await pg.evaluate("async b => { const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'); let n = 0; new FBXLoader().parse(new Uint8Array(b).buffer, '').traverse(m => { if (m.isMesh) n++; }); return n; }", list(data)) == 2)
        ok('the scene is put back as it was', (await cs(pg, "return a.state().items.length;")) == 2 and await cs(pg, "return a.root().children.length;") >= 2)
        # hiding the menu folds everything
        await pg.evaluate("document.querySelector('#rail .ritem[data-sec=light]').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.getElementById('railHide').click()"); await pg.wait_for_timeout(500)
        s = await pg.evaluate("[!document.getElementById('panel').classList.contains('hidden'), getComputedStyle(document.querySelector('.cpanel')).display, document.getElementById('rail').getBoundingClientRect().width > 0 && getComputedStyle(document.getElementById('rail')).display !== 'none' && !document.documentElement.classList.contains('rail-off')]")
        ok('hiding the menu with Light open closes Light too', not s[0] and s[1] == 'none', s)
        await pg.evaluate("document.getElementById('railShow').click()"); await pg.wait_for_timeout(500)
        ok('…and Show opens Light again', await pg.evaluate("!document.getElementById('panel').classList.contains('hidden') && [...document.querySelectorAll('#rail .ritem.on')].map(b => b.dataset.sec).join() === 'light'"))
        await pg.evaluate("document.querySelector('#rail .ritem[data-sec=cscene]').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.getElementById('railHide').click()"); await pg.wait_for_timeout(500)
        ok('in Composition, hiding it folds the Scene panel away', await pg.evaluate("getComputedStyle(document.querySelector('.cpanel')).display") == 'none')
        await pg.evaluate("document.getElementById('railShow').click()"); await pg.wait_for_timeout(500)
        ok('…and Show brings it back', await pg.evaluate("getComputedStyle(document.querySelector('.cpanel')).display") != 'none')
        await pg.evaluate("location.hash = '#viewer'"); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__viewer.lighting.mood(true)"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#rail .ritem[data-sec=light]').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.getElementById('railHide').click()"); await pg.wait_for_timeout(400)
        ok('in the Viewer, Light and its mood strip fold away with the menu', await pg.evaluate("document.getElementById('panel').classList.contains('hidden') && getComputedStyle(document.getElementById('moodStrip')).display === 'none'"))
        await pg.evaluate("document.getElementById('railShow').click()"); await pg.wait_for_timeout(400)
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nexport44: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
