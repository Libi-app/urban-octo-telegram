"""v14.18 (Phase 3 · Part 3) Zip import: a Sketchfab-style download (best format only, named after the zip, its licence read,
a summary), loose textures connected by name, and archives that are refused (no model, password, damaged, zip bomb)."""
# --- paths and browser (set by tests/run.sh on GitHub; the defaults are the original development machine) ---
import os as _os
FIX = _os.environ.get('LIBI_FIX', '/home/claude/work/diag').rstrip('/') + '/'
ROOT_DIR = _os.environ.get('LIBI_ROOT', '/home/claude/viewer')
CHANNEL = _os.environ.get('LIBI_CHANNEL') or None
# on slower machines (GitHub's runners) fixed waits are scaled, and pressing Start waits until Libi says it is ready
import playwright.async_api as _pa
_TS = float(_os.environ.get('LIBI_TIME_SCALE', '1'))
if not getattr(_pa.Page, '_libi_patched', False):
    _wt, _ev = _pa.Page.wait_for_timeout, _pa.Page.evaluate
    async def _wait(self, ms): return await _wt(self, ms * _TS)
    async def _evaluate(self, expression, *a, **k):
        r = await _ev(self, expression, *a, **k)
        if isinstance(expression, str) and 'lbStart' in expression and 'click()' in expression:
            for _ in range(180):   # polled from the test side: Libi's security policy (rightly) blocks in-page string evaluation
                try:
                    if await _ev(self, "window.__libiReady === true || !!document.querySelector('.modal')"): break
                except Exception: pass
                await _wt(self, 250)
        return r
    _pa.Page.wait_for_timeout, _pa.Page.evaluate, _pa.Page._libi_patched = _wait, _evaluate, True
    _goto = _pa.Page.goto
    async def _goto2(self, url, **k):   # wait for the document, not every last download; retry once if a load stalls
        k.setdefault('timeout', 60000); k.setdefault('wait_until', 'domcontentloaded')
        try: return await _goto(self, url, **k)
        except Exception as e:
            if 'Timeout' not in type(e).__name__: raise
            return await _goto(self, url, **k)
    _pa.Page.goto = _goto2

async def import_and_wait(pg, files, limit=120):
    """import through the file picker and wait until Libi has finished (model added and opened, or a problem reported)"""
    before = await pg.evaluate("(() => { const t = document.querySelector('.toast'); return [window.__viewer ? window.__viewer.lib.assets.length : 0, t ? t.textContent : ''] })()")
    await pg.set_input_files('#fileInput', files)
    probe = """([n, t]) => { const tt = document.querySelector('.toast'), txt = tt ? tt.textContent : '';
        const done = (window.__viewer && window.__viewer.lib.assets.length > n) || (txt !== t && /Import problem|Import cancelled|No supported|already running/.test(txt));
        return done && !document.getElementById('loading').classList.contains('show'); }"""
    for _ in range(limit * 4):   # polled from the test side (see above)
        try:
            if await pg.evaluate(probe, before): break
        except Exception: pass
        await _wt(pg, 250)
    await pg.wait_for_timeout(800)
import asyncio, sys, json, os, struct, tempfile, zipfile, zlib
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
TMP = tempfile.mkdtemp(prefix='libi-zip-')
OWN = ROOT_DIR + '/tests/own/'
def glb_to_gltf(glb):   # split a GLB into scene.gltf + scene.bin, as Sketchfab ships glTF
    j_len = struct.unpack_from('<I', glb, 12)[0]; js = json.loads(glb[20:20 + j_len]); off = 20 + j_len
    b_len = struct.unpack_from('<I', glb, off)[0]; binb = glb[off + 8: off + 8 + b_len]
    js['buffers'][0]['uri'] = 'scene.bin'; return json.dumps(js).encode(), binb
def png(w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h)); chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
LICENSE = """Model Information:
* title:\tRubber Duck
* source:\thttps://sketchfab.com/3d-models/rubber-duck-1234
* author:\tJane Doe (https://sketchfab.com/janedoe)

Model License:
* license type:\tCC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
* requirements:\tAuthor must be credited. Commercial use is allowed.
"""
def make():
    g, bn = glb_to_gltf(open(FIX + 'bad/duck.glb', 'rb').read())
    with zipfile.ZipFile(os.path.join(TMP, 'Rubber Duck.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('scene.gltf', g); z.writestr('scene.bin', bn, compress_type=zipfile.ZIP_STORED); z.writestr('license.txt', LICENSE)
        z.writestr('source/knot.obj', open(OWN + 'knot.obj', 'rb').read()); z.writestr('__MACOSX/._scene.gltf', b'junk'); z.writestr('.DS_Store', b'junk')
    with zipfile.ZipFile(os.path.join(TMP, 'Knot pack.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('knot.obj', open(OWN + 'knot.obj', 'rb').read()); z.writestr('textures/Knot_BaseColor.png', png(64, 64, (200, 40, 40))); z.writestr('textures/Knot_Normal.png', png(64, 64, (128, 128, 255)))
    with zipfile.ZipFile(os.path.join(TMP, 'notes.zip'), 'w') as z: z.writestr('readme.txt', 'no model here')
    # password-protected: set the "encrypted" flag on the model entry
    p = os.path.join(TMP, 'locked.zip')
    with zipfile.ZipFile(p, 'w', zipfile.ZIP_STORED) as z: z.writestr('knot.stl', open(OWN + 'knot.stl', 'rb').read())
    b = bytearray(open(p, 'rb').read()); b[6] |= 1; cd = b.rfind(b'PK\x01\x02'); b[cd + 8] |= 1; open(p, 'wb').write(b)
    # damaged: the index promises a different size
    p = os.path.join(TMP, 'damaged.zip')
    with zipfile.ZipFile(p, 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('knot.stl', open(OWN + 'knot.stl', 'rb').read())
    b = bytearray(open(p, 'rb').read()); cd = b.rfind(b'PK\x01\x02'); struct.pack_into('<I', b, cd + 24, struct.unpack_from('<I', b, cd + 24)[0] + 7); open(p, 'wb').write(b)
    # zip bomb: says it unpacks to 3.5 GB
    p = os.path.join(TMP, 'bomb.zip')
    with zipfile.ZipFile(p, 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('big.stl', b'\0' * 100000)
    b = bytearray(open(p, 'rb').read()); cd = b.rfind(b'PK\x01\x02'); struct.pack_into('<I', b, cd + 24, 3_500_000_000); open(p, 'wb').write(b)
async def until(fn, secs=30, step=300):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
async def toast_text(pg): return await pg.evaluate("(document.querySelector('.toast.show') || {}).textContent || ''")
async def imp(pg, name):
    n0 = await pg.evaluate("window.__viewer.lib.assets.length")
    await pg.set_input_files('#fileInput', os.path.join(TMP, name))
    await until(lambda: pg.evaluate("window.__libiReady !== false && !document.querySelector('.loading.show, #loading.show')"), 10)
    return n0
async def latest(pg): return await pg.evaluate("(() => { const a = window.__viewer.lib.assets[window.__viewer.lib.assets.length - 1]; return { id: a.id, name: a.name, ext: a.ext, main: a.mainName, files: a.fileCount, licence: a.licence || null, textures: a.textures }; })()")

async def main():
    make()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1366, 'height': 820})).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=zip'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)

        n0 = await imp(pg, 'Rubber Duck.zip')
        await until(lambda: pg.evaluate(f"window.__viewer.lib.assets.length > {n0}"), 40); await pg.wait_for_timeout(1500)
        a = await latest(pg)
        ok('a Sketchfab-style zip imports its glTF (the best format), with its .bin and textures', a['ext'] == 'gltf' and a['main'] == 'scene.gltf' and a['files'] >= 2, a)
        ok('…named after the download, not "scene"', a['name'] == 'Rubber Duck', a['name'])
        ok('…only one model, not the OBJ that was also in the zip', await pg.evaluate(f"window.__viewer.lib.assets.length === {n0 + 1}"))
        lic = a['licence'] or {}
        ok('the licence file is read: CC BY, by Jane Doe, from the Sketchfab page', lic.get('k') == 'ccby' and lic.get('by') == 'Jane Doe' and 'sketchfab.com/3d-models/rubber-duck' in lic.get('src', ''), lic)
        t = await until(lambda: pg.evaluate("(() => { const t = (document.querySelector('.toast.show') || {}).textContent || ''; return /imported/.test(t) ? t : ''; })()"), 20)
        ok('a summary says what was imported, what was left out, and the licence', t and 'scene.gltf' in t and 'source/knot.obj' in t and 'CC BY' in t, t)
        sub = await until(lambda: pg.evaluate("(() => { const t = (document.getElementById('subtitle') || {}).textContent || ''; return /Rubber Duck/.test(t) ? t : ''; })()"), 20)
        ok('…and it opens', bool(sub), sub)

        n0 = await imp(pg, 'Knot pack.zip')
        await until(lambda: pg.evaluate(f"window.__viewer.lib.assets.length > {n0}"), 40)
        t = await until(lambda: pg.evaluate("(() => { const t = (document.querySelector('.toast.show') || {}).textContent || ''; return /imported knot\\.obj/.test(t) ? t : ''; })()"), 30)
        ok('loose textures in a zip are connected to the model by name', bool(t) and 'connected by name' in t, t)
        k = await latest(pg)
        maps = await pg.evaluate("(() => { let n = 0; window.__viewer.scene && window.__viewer.scene.traverse && window.__viewer.scene.traverse(o => { const m = o.material; if (m && !Array.isArray(m) && m.map) n++; }); return n; })()")
        ok('…and the colour texture shows on it', maps > 0, maps)

        for name, want in (('notes.zip', 'no 3D model'), ('locked.zip', 'password-protected'), ('damaged.zip', 'damaged'), ('bomb.zip', 'would unpack to')):
            n0 = await pg.evaluate("window.__viewer.lib.assets.length")
            await pg.set_input_files('#fileInput', os.path.join(TMP, name))
            t = await until(lambda: pg.evaluate("(w => { const t = (document.querySelector('.toast.show') || {}).textContent || ''; return t.includes(w) ? t : ''; })(" + json.dumps(want) + ")"), 20)
            ok(f'{name}: refused with a clear message, nothing added', bool(t) and await pg.evaluate(f"window.__viewer.lib.assets.length === {n0}"), t or await toast_text(pg))
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nzips: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
