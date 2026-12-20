"""v14.37 Batch tools (Phase 6 · Part 5): Library → select models → Batch ▾ → Check / Optimise / Convert to GLB / Rename /
Download files (zip). Optimise and Convert read each new file back and check it before saving it; the old file is kept under
Versions. Fixtures are made here: a 120k-triangle OBJ, a GLB poster with a 2600 px texture, and the duck."""
import os as _os, math, zipfile, io
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])   # browser set-up, screenshots
async def ba(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('batch'); " + js + " })()")

def big_obj():
    f = _os.path.join(TMP, 'Big ball.obj'); U, V = 300, 200; out = ['o Ball']
    for j in range(V + 1):
        t = math.pi * j / V
        for i in range(U + 1):
            p = 2 * math.pi * i / U; out.append(f'v {math.sin(t)*math.cos(p):.5f} {math.cos(t):.5f} {math.sin(t)*math.sin(p):.5f}')
    for j in range(V):
        for i in range(U):
            a = j * (U + 1) + i + 1; b = a + U + 1
            out.append(f'f {a} {b} {a+1}'); out.append(f'f {a+1} {b} {b+1}')
    open(f, 'w').write('\n'.join(out)); return f
def png(w, h):
    raw = b''.join(b'\0' + bytes(v for x in range(w) for v in ((x * 7) & 255, (y * 31) & 255, 128)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 6)) + ch(b'IEND', b'')
def poster():
    f = _os.path.join(TMP, 'Poster.glb'); img = png(2600, 64)
    P = [(-1, 0, 0), (1, 0, 0), (1, 1, 0), (-1, 1, 0)]; UV = [(0, 1), (1, 1), (1, 0), (0, 0)]; I = [0, 1, 2, 0, 2, 3]
    pos = b''.join(struct.pack('<3f', *p) for p in P); uv = b''.join(struct.pack('<2f', *u) for u in UV); idx = b''.join(struct.pack('<H', k) for k in I) + b'\0\0'
    bin_ = pos + uv + idx; io_ = len(bin_); bin_ += img; bin_ += b'\0' * (-len(bin_) % 4)
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'Poster', 'mesh': 0}],
        'meshes': [{'name': 'Poster', 'primitives': [{'attributes': {'POSITION': 0, 'TEXCOORD_0': 1}, 'indices': 2, 'material': 0}]}],
        'materials': [{'name': 'Print', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0}}],
        'textures': [{'source': 0}], 'images': [{'bufferView': 3, 'mimeType': 'image/png'}],
        'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 4, 'type': 'VEC3', 'min': [-1, 0, 0], 'max': [1, 1, 0]}, {'bufferView': 1, 'componentType': 5126, 'count': 4, 'type': 'VEC2'}, {'bufferView': 2, 'componentType': 5123, 'count': 6, 'type': 'SCALAR'}],
        'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 48}, {'buffer': 0, 'byteOffset': 48, 'byteLength': 32}, {'buffer': 0, 'byteOffset': 80, 'byteLength': 12}, {'buffer': 0, 'byteOffset': io_, 'byteLength': len(img)}],
        'buffers': [{'byteLength': len(bin_)}]}).encode(); j += b' ' * (-len(j) % 4)
    open(f, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bin_); return f

SEL = "((names) => { const V = window.__viewer; V.lib.sel.clear(); V.lib.assets.filter(a => names.some(n => a.name.startsWith(n))).forEach(a => V.lib.sel.add(a.id)); V.lt.render(); return V.lib.sel.size; })"
ASSET = "(n => { const a = window.__viewer.lib.assets.find(a => a.name.startsWith(n)); return a ? { name: a.name, ext: a.ext, tris: a.tris, version: a.version || 1, size: a.size, textures: a.textures } : null; })"
async def modal_click(pg, label):
    await pg.evaluate("(l => { const b = [...document.querySelectorAll('.modal .macts .btn')].find(b => b.textContent === l); b.click(); })", label)
async def wait_idle(pg, secs=180):
    await until(lambda: pg.evaluate("!document.querySelector('.modal .pbar') && !document.getElementById('loading').classList.contains('show')"), secs)

async def main():
    fobj, fpos = big_obj(), poster()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=batch&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        for f in (DUCK, fobj, fpos): await import_and_wait(pg, [f]); await pg.wait_for_timeout(300)
        await pg.evaluate("(async () => { const a = window.__viewer.lib.assets.find(a => a.name === 'duck'); a.name = 'Duck'; await window.__viewer.lt.put(a); })()")
        print('NOTE  library:', await pg.evaluate("window.__viewer.lib.assets.map(a => a.name + ':' + a.ext + ':' + a.tris)"))
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]') ? document.querySelector('#dnav [data-d=lib]').click() : null"); await pg.wait_for_timeout(600)
        n = await pg.evaluate(SEL, ['Duck', 'Big ball', 'Poster'])
        await pg.wait_for_timeout(300)
        ok('selecting models shows “Batch ▾” in the selection bar', n == 3 and await pg.evaluate("!!document.getElementById('bulkBatch') && !document.getElementById('bulk').hidden"))
        ok('…with no stray text in it (it used to show “null”)', await pg.evaluate("![...document.getElementById('bulk').childNodes].some(n => n.nodeType === 3 && /null|undefined/.test(n.textContent))"))
        await pg.evaluate("document.getElementById('bulkBatch').click()"); await pg.wait_for_timeout(800)
        items = await pg.evaluate("[...document.querySelectorAll('.menu .mi, .popmenu button, [role=menu] [role=menuitem], [role=menu] button')].map(e => e.textContent.trim())")
        ok('Batch ▾ offers Check, Optimise, Convert to GLB, Rename, Download files and Rebuild thumbnails', all(any(x.startswith(k) for x in items) for k in ('Check', 'Optimise', 'Convert to GLB', 'Rename', 'Download files', 'Rebuild thumbnails')), items)
        await pg.keyboard.press('Escape')
        # --- Check ---
        t0 = await pg.evaluate("performance.now()")
        r = await ba(pg, "const r = await a.check(window.__viewer.lib.assets.filter(x => window.__viewer.lib.sel.has(x.id)), 'phone'); a.report(r); return r.out.map(m => ({ name: m.name, tris: m.tris, big: m.big, issues: m.issues }));")
        print('NOTE  check results:', r, f'({(await pg.evaluate("performance.now()")) - t0:.0f} ms for 3 models)')
        by = {m['name'].split('.')[0].split(' ')[0]: m for m in r}
        ok('Check measures each model: triangles, largest texture', by['Big']['tris'] == 120000 and by['Poster']['big'] == 2600, by)
        ok('…and flags what’s over the Phone & web budget (120k triangles, a 2600 px texture), nothing for the duck', any('triangles' in i for i in by['Big']['issues']) and any('textures up to 2600' in i for i in by['Poster']['issues']) and not by['Duck']['issues'], r)
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_report.png')
        ok('the results show as a table', await pg.evaluate("document.querySelectorAll('.breport tbody tr').length === 3 && document.querySelectorAll('.breport tr.bad').length === 2"))
        async with pg.expect_download(timeout=30000) as dl:
            await modal_click(pg, 'Download CSV')
        csvt = open(await (await dl.value).path(), encoding='utf-8-sig').read()
        ok('Download CSV gives a spreadsheet of it', csvt.startswith('Model,Format,Triangles') and csvt.count('\n') == 3, csvt[:120])
        ok('…safe to open in a spreadsheet (no formulas from model names)', "'=1+1" in await ba(pg, "return a.csv([{ name: '=1+1', issues: [] }]);"))
        await pg.evaluate("window.__viewer.lib.sel.clear()")
        await ba(pg, "const r = await a.check(window.__viewer.lib.assets, 'phone'); a.report(r);"); await pg.wait_for_timeout(300)
        await modal_click(pg, 'Select the 2 to fix'); await pg.wait_for_timeout(300)
        ok('“Select the ones to fix” selects just those', sorted(await pg.evaluate("window.__viewer.lib.assets.filter(a => window.__viewer.lib.sel.has(a.id)).map(a => a.name.split(' ')[0].split('.')[0])")) == ['Big', 'Poster'])
        # --- Optimise (through the dialog) ---
        before = {k: await pg.evaluate(ASSET, k) for k in ('Big', 'Poster')}
        await pg.evaluate("document.getElementById('bulkBatch').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menu] button, [role=menuitem]')].find(e => e.textContent.startsWith('Optimise')).click()"); await pg.wait_for_timeout(500)
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_opt.png')
        ok('…and its text fits inside the dialog', await pg.evaluate("(() => { const m = document.querySelector('.modal'), f = m.querySelector('.bform'); return f.scrollWidth <= m.clientWidth; })()"))
        ok('Optimise asks how far (triangles, textures) and says the old files are kept under Versions', await pg.evaluate("!!document.getElementById('boTris') && !!document.getElementById('boTex') && /kept under Versions/.test(document.querySelector('.modal').textContent)"))
        await pg.evaluate("(() => { const s = document.getElementById('boTris'); s.value = '0.25'; })()")
        t0 = await pg.evaluate("performance.now()")
        await modal_click(pg, 'Optimise'); await pg.wait_for_timeout(1000); await wait_idle(pg)
        print(f'NOTE  optimising both took {(await pg.evaluate("performance.now()")) - t0:.0f} ms (software, 120k triangles)')
        after = {k: await pg.evaluate(ASSET, k) for k in ('Big', 'Poster')}
        print('NOTE  before', before, 'after', after)
        ok('Optimise cut the ball to about a quarter of its triangles, as one GLB', after['Big']['ext'] == 'glb' and after['Big']['tris'] <= before['Big']['tris'] * 0.3 and after['Big']['tris'] > before['Big']['tris'] * 0.1, after['Big'])
        ok('…and the poster’s texture is now at most 2048 px', (await ba(pg, "const r = await a.check(window.__viewer.lib.assets.filter(x => x.name.startsWith('Poster')), 'none'); return r.out[0].big;")) == 2048)
        ok('each is a new version; the old file is kept under Versions', after['Big']['version'] == 2 and after['Poster']['version'] == 2 and await pg.evaluate("(async () => { const V = await window.__viewer.feature('versions'); const id = window.__viewer.lib.assets.find(a => a.name.startsWith('Big')).id; const l = await V.list(id); return l.length === 1 && l[0].from.ext === 'obj' && l[0].from.tris === 120000; })()"))
        ok('a toast sums it up', await pg.evaluate("/Optimised 2 models: 120,0\\d\\d → .* triangles/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))"), await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')"))
        await pg.evaluate("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => a.name.startsWith('Big')).id)"); await until(lambda: pg.evaluate("!!window.__viewer.model()")); await pg.wait_for_timeout(600)
        ok('the optimised model opens', await pg.evaluate("(() => { let t = 0; window.__viewer.model().traverse(o => { if (o.isMesh) t += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return t > 10000 && t < 40000; })()"))
        await pg.evaluate("(() => { (async () => { const V = await window.__viewer.feature('versions'); const id = window.__viewer.lib.assets.find(a => a.name.startsWith('Big')).id; window.__ok = await V.restore(id, 1); })(); })()"); await pg.wait_for_timeout(800)
        await pg.evaluate("[...document.querySelectorAll('.modal .macts .btn')].pop().click()"); await until(lambda: pg.evaluate("window.__ok === true")); await pg.wait_for_timeout(500)
        ok('…and the original can be brought back from Versions', (await pg.evaluate(ASSET, 'Big'))['tris'] == 120000)
        # --- Convert (the ball is OBJ again) ---
        await pg.evaluate(SEL, ['Big ball', 'Duck'])
        r = await ba(pg, "const r = await a.process(window.__viewer.lib.assets.filter(x => window.__viewer.lib.sel.has(x.id)), 'conv', {}); return r && r.out.map(x => x.error || 'ok');")
        cb = await pg.evaluate(ASSET, 'Big')
        ok('Convert to GLB turns the OBJ into one GLB with the same triangles; the duck (GLB already) is skipped', r == ['ok'] and cb['ext'] == 'glb' and cb['tris'] == 120000, [r, cb])
        await pg.evaluate("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => a.name.startsWith('Duck')).id)"); await until(lambda: pg.evaluate("!!window.__viewer.model()")); await pg.wait_for_timeout(500)
        dk = await pg.evaluate(ASSET, 'Duck')
        async with pg.expect_download(timeout=120000) as dl:
            await ba(pg, "const st = window.__viewer.feature; const l = window.__viewer.lib.assets.filter(x => /Duck|Poster/.test(x.name)); await a.process(l.map(x => Object.assign(Object.create(Object.getPrototypeOf(x)), x, { ext: x.name.startsWith('Duck') ? 'gltf' : x.ext })), 'conv', { zip: true });")
        zf = zipfile.ZipFile(await (await dl.value).path())
        ok('“Download as a zip” gives GLBs in a valid zip, and leaves the Library as it was', zf.testzip() is None and any(n.endswith('.glb') for n in zf.namelist()) and (await pg.evaluate(ASSET, 'Duck')) == dk, [zf.namelist(), dk])
        ok('…the Viewer is put back on the model you had open', await pg.evaluate("!!window.__viewer.model() && document.getElementById('subtitle').textContent.startsWith('Duck')"), await pg.evaluate("document.getElementById('subtitle').textContent"))
        # a model whose file is gone: reported, the others still done, nothing changed
        await pg.evaluate("(async () => { const V = window.__viewer; const a = V.lib.assets.find(a => a.name.startsWith('Poster')); window.__pid = a.id; const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); await new Promise(r => { const t = db.transaction('blobs', 'readwrite'); t.objectStore('blobs').delete(a.id); t.oncomplete = r; }); db.close(); })()")
        r = await ba(pg, "const l = window.__viewer.lib.assets.filter(x => /Poster|Duck/.test(x.name)).map(x => Object.assign(Object.create(Object.getPrototypeOf(x)), x, { ext: 'gltf' })); const r = await a.process(l, 'conv', {}); return r.out.map(x => x.error ? 'error: ' + x.error : 'ok');")
        ok('a model that can’t be read is reported and left alone; the rest are still done', any(x.startswith('error') and 'missing' in x for x in r) and 'ok' in r, r)
        # material edits are baked into the new file
        await pg.evaluate("(async () => { const V = window.__viewer, a = V.lib.assets.find(x => x.name.startsWith('Sample')); window.__tid = a.id; const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); await new Promise(r => { const t = db.transaction('extras', 'readwrite'); t.objectStore('extras').put({ id: a.id, items: [{ id: 'e1', kind: 'mprop', i: 0, props: { color: '#ff2020' } }] }); t.oncomplete = r; }); db.close(); })()")
        r = await ba(pg, "const l = window.__viewer.lib.assets.filter(x => x.id === window.__tid).map(x => Object.assign(Object.create(Object.getPrototypeOf(x)), x, { ext: 'gltf' })); const r = await a.process(l, 'conv', {}); return r.out.map(x => x.error || 'ok');")
        await pg.evaluate("window.__viewer.openAsset(window.__tid)"); await pg.wait_for_timeout(1500)
        baked = await pg.evaluate("(async () => { let c = null; window.__viewer.model().traverse(o => { if (o.isMesh && !c) c = '#' + o.material.color.getHexString(); }); const db = await new Promise(r => { const q = indexedDB.open('asset-library-v1'); q.onsuccess = () => r(q.result); }); const x = await new Promise(r => { const q = db.transaction('extras').objectStore('extras').get(window.__tid); q.onsuccess = () => r(q.result); }); db.close(); return [c, x ? x.items.length : 0]; })()")
        ok('material edits are baked into the new file (and not applied twice)', r == ['ok'] and baked[0] == '#ff2020' and baked[1] == 0, [r, baked])
        # --- Rename ---
        await pg.evaluate(SEL, ['Duck', 'Big ball'])
        names0 = await pg.evaluate("window.__viewer.lib.assets.map(a => a.name)")
        await pg.evaluate("document.getElementById('bulkBatch').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("[...document.querySelectorAll('.menu .mi, [role=menu] button, [role=menuitem]')].find(e => e.textContent.startsWith('Rename')).click()"); await pg.wait_for_timeout(400)
        await pg.fill('#brPre', 'SM_'); await pg.check('#brNum'); await pg.wait_for_timeout(200)
        prev = await pg.evaluate("document.querySelector('.bprev').textContent")
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_ren.png')
        ok('Rename shows a preview of the new names', 'SM_' in prev and ' 1' in prev, prev)
        await modal_click(pg, 'Rename'); await pg.wait_for_timeout(500)
        names1 = await pg.evaluate("window.__viewer.lib.assets.filter(a => a.name.startsWith('SM_')).map(a => a.name).sort()")
        ok('…renames them all (before / after / replace / numbering)', len(names1) == 2 and all(n.endswith((' 1', ' 2')) for n in names1), names1)
        await pg.evaluate("window.__viewer.hist.undo()"); await pg.wait_for_timeout(600)
        ok('…and Ctrl+Z puts every name back', await pg.evaluate("window.__viewer.lib.assets.map(a => a.name)") == names0)
        # --- Download files (zip) ---
        async with pg.expect_download(timeout=60000) as dl:
            await ba(pg, "await a.download(window.__viewer.lib.assets.filter(x => window.__viewer.lib.sel.has(x.id)));")
        zf = zipfile.ZipFile(await (await dl.value).path()); nl = zf.namelist()
        ok('Download files packs each model’s files in its own folder, in a valid zip', zf.testzip() is None and len({n.split('/')[0] for n in nl}) == 2 and all('/' in n for n in nl), nl)
        ok('the zip writer is our own and compresses (deflate) where it helps', any(i.compress_type == zipfile.ZIP_DEFLATED for i in zf.infolist()) and all(len(zf.read(n)) == zf.getinfo(n).file_size for n in nl), [(i.filename, i.compress_type) for i in zf.infolist()])
        ok('Ctrl+K has the batch commands', await pg.evaluate("['Check', 'Optimise', 'Convert to GLB', 'Rename', 'Download files (zip)'].every(n => window.__viewer.commands().some(c => c.title === 'Batch: ' + n + ' selected models'))"))
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone: the report fits
        ctx = await b.new_context(viewport={'width': 412, 'height': 760}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=batchph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await import_and_wait(pg, [fpos]); await pg.wait_for_timeout(400)
        await ba(pg, "const r = await a.check(window.__viewer.lib.assets, 'phone'); a.report(r);"); await pg.wait_for_timeout(500)
        fit = await pg.evaluate("(() => { const m = document.querySelector('.modal'), r = m.getBoundingClientRect(), t = document.querySelector('.btable'); return { inside: r.left >= 0 && r.right <= innerWidth + 1, scrolls: t.scrollWidth <= t.clientWidth + 1 || getComputedStyle(t).overflowX === 'auto', r: [r.left, r.right, innerWidth] }; })()")
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_phone.png')
        ok('on a phone the results fit the screen (the table scrolls sideways)', fit['inside'] and fit['scrolls'], fit)
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nbatch: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
