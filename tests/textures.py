"""v14.29 Texture inspector (Material → Textures). A file with known texture mistakes:
- a normal map used as base colour; - the same picture stored twice; - a height map in the normal slot;
- one picture used as both colour and data (base colour on one material, metal/rough on another); - a 100 × 60 map (not a power of two).
Checks that nothing is drawn or loaded until Textures is opened, the warnings, memory per map, the Problems filter, the channel
preview, colour-setting checks on their own, and a phone layout."""
import os as _os, zlib
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])

def png(w, h, fn):
    raw = b''.join(b'\0' + bytes(v for x in range(w) for v in fn(x, y)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')
def tex_glb():
    paint = png(64, 64, lambda x, y: (220, 60, 40) if (x // 8 + y // 8) % 2 else (40, 90, 210))
    normal = png(64, 64, lambda x, y: (128 + (x % 5) - 2, 128 + (y % 5) - 2, 250))
    height = png(64, 64, lambda x, y: (x * 4 % 256,) * 3)
    odd = png(100, 60, lambda x, y: (255, 200, 50))
    imgs = [('Paint', paint), ('Normal', normal), ('Paint copy', paint), ('Height', height), ('Glow', odd)]
    bin_, views = b'', []
    def put(d, target=None):
        nonlocal bin_
        v = {'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(d)}
        if target: v['target'] = target
        views.append(v); bin_ += d; bin_ += b'\0' * (-len(bin_) % 4); return len(views) - 1
    images = [{'name': n, 'bufferView': put(d), 'mimeType': 'image/png'} for n, d in imgs]
    P, U, I = quad(-1, -1, 2, 1)
    accs = [{'bufferView': put(b''.join(struct.pack('<3f', *p) for p in P), 34962), 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': [-1, 0, -1], 'max': [1, 0, 1]},
            {'bufferView': put(b''.join(struct.pack('<2f', *u) for u in U), 34962), 'componentType': 5126, 'count': len(U), 'type': 'VEC2'},
            {'bufferView': put(b''.join(struct.pack('<I', k) for k in I), 34963), 'componentType': 5125, 'count': len(I), 'type': 'SCALAR'}]
    T = lambda i: {'index': i}
    mats = [{'name': 'Paint', 'pbrMetallicRoughness': {'baseColorTexture': T(0)}, 'normalTexture': T(1)},
            {'name': 'Wrong', 'pbrMetallicRoughness': {'baseColorTexture': T(1)}},
            {'name': 'Copy', 'pbrMetallicRoughness': {'baseColorTexture': T(2)}},
            {'name': 'Bumpy', 'normalTexture': T(3), 'emissiveTexture': T(4), 'emissiveFactor': [1, 1, 1]},
            {'name': 'Metal', 'pbrMetallicRoughness': {'metallicRoughnessTexture': T(0)}}]
    meshes = [{'name': m['name'], 'primitives': [{'attributes': {'POSITION': 0, 'TEXCOORD_0': 1}, 'indices': 2, 'material': i}]} for i, m in enumerate(mats)]
    nodes = [{'name': m['name'], 'mesh': i, 'translation': [i * 2.5, 0, 0]} for i, m in enumerate(mats)]
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'materials': mats,
                    'textures': [{'source': i} for i in range(len(images))], 'images': images, 'buffers': [{'byteLength': len(bin_)}], 'bufferViews': views, 'accessors': accs}).encode()
    j += b' ' * (-len(j) % 4)
    f = _os.path.join(TMP, 'Texture test.glb')
    open(f, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bin_); return f
def quad(x0, z0, size, n):
    P, U, I = [], [], []
    for j in range(n + 1):
        for i in range(n + 1): P.append((x0 + size * i / n, 0.0, z0 + size * j / n)); U.append((i / n, j / n))
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i; I += [a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2]
    return P, U, I

ROWS = "[...document.querySelectorAll('#texList .irow')].map(r => ({ name: r.querySelector('.inm').textContent, sub: r.querySelector('.isub').textContent, warns: [...r.querySelectorAll('.chip.warn')].map(c => c.textContent) }))"

async def main():
    f = tex_glb()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for vp, tag in (({'width': 1366, 'height': 820}, 'desktop'), ({'width': 412, 'height': 915}, 'phone')):
            ctx = await b.new_context(viewport=vp, **({'is_mobile': True, 'has_touch': True} if tag == 'phone' else {}))
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=tex' + tag); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [f]); await pg.wait_for_timeout(1000)
            if tag == 'desktop':
                ok('before Textures is opened: no thumbnails drawn and the checks not loaded', await pg.evaluate("!document.querySelector('#texList .tthumb') && !performance.getEntriesByType('resource').some(r => /texcheck\\.js/.test(r.name))"))
                ok('…but the header already counts the maps and their memory', await pg.evaluate("/^Textures · 5 · .+ in memory/.test(document.getElementById('texHead').textContent)"), await pg.evaluate("document.getElementById('texHead').textContent"))
            await pg.evaluate("window.__viewer.commands().find(c => c.title === 'Texture inspector').run()")
            ok(f'“Texture inspector” opens Material → Textures ({tag})', await until(lambda: pg.evaluate("document.getElementById('texSec').open && !!document.getElementById('texSec').getClientRects().length && document.querySelectorAll('#texList .irow').length === 5"), 15))
            await until(lambda: pg.evaluate("/warning/.test(document.getElementById('texHead').textContent)"), 15)
            rows = {r['name']: r for r in await pg.evaluate(ROWS)}
            W = lambda n: ' | '.join(v['warns'] for v in [rows.get(n, {'warns': []})])
            names = list(rows)
            nrm = next((r for r in rows.values() if any('normal map but is used as base colour' in w for w in r['warns'])), None)
            ok('a normal map used as base colour is caught', nrm is not None, names)
            ok('the same picture stored twice is caught, with the memory it wastes', any(any('Same picture as' in w and 'wasted' in w for w in r['warns']) for r in rows.values()), [r['warns'] for r in rows.values()])
            ok('a height map in the normal slot is caught', any(any('doesn’t look like a normal map' in w for w in r['warns']) for r in rows.values()))
            ok('one picture used as colour and as metal/rough data is caught (three.js shares one texture, so the roughness is read as colour)', any(any('both colour and data' in w or 'roughness will shade wrongly' in w for w in r['warns']) for r in rows.values()))
            ok('the 100 × 60 map is flagged (not a power of two)', any(any('Non-power-of-two (100×60)' in w for w in r['warns']) for r in rows.values()))
            ok('every row shows its memory (64 × 64 with mip levels = 21 KB)', all('in memory' in r['sub'] for r in rows.values()) and any('64 × 64' in r['sub'] and ('21 KB' in r['sub'] or '21.3 KB' in r['sub'] or '22 KB' in r['sub']) for r in rows.values()), [r['sub'] for r in rows.values()][:2])
            ok('thumbnails are drawn (one per idle moment)', await until(lambda: pg.evaluate("[...document.querySelectorAll('#texList .tthumb')].every(c => c.width > 48 || c.height > 48 || c.classList.contains('tnone'))"), 10))
            probs = await pg.evaluate("(() => { const b = [...document.querySelectorAll('#texFilter .fchip')].find(x => /Problems/.test(x.textContent)); if (!b) return null; b.click(); return document.querySelectorAll('#texList .irow').length; })()")
            ok('the ⚠ Problems filter shows only maps with problems', probs is not None and 0 < probs <= 5 and all(r['warns'] for r in await pg.evaluate(ROWS)), probs)
            if tag == 'desktop':
                await pg.evaluate("document.querySelector('#texList .irow').click()"); await pg.wait_for_timeout(400)
                pv = await pg.evaluate("(() => { const b = document.querySelector('.tbox'); if (!b) return null; return { sub: b.querySelector('.isub').textContent, warn: b.querySelectorAll('.chip.warn').length, ch: [...b.querySelectorAll('[data-ch]')].map(x => x.textContent).join() }; })()")
                ok('the preview shows the colour setting, memory and the map’s warnings, with R / G / B / A channels', pv and ('sRGB' in pv['sub'] or 'Linear' in pv['sub']) and 'in memory' in pv['sub'] and pv['warn'] > 0 and pv['ch'] == 'RGB,R,G,B,A', pv)
                await pg.evaluate("[...document.querySelectorAll('.tbox .btn')].find(x => x.textContent === 'Close').click()")
                cs = await pg.evaluate("""(async () => { const api = await window.__viewer.feature('texcheck'); const T = await import('three');
                    const c = document.createElement('canvas'); c.width = c.height = 8; const t1 = new T.CanvasTexture(c); t1.colorSpace = T.NoColorSpace; const t2 = new T.CanvasTexture(c); t2.colorSpace = T.SRGBColorSpace;
                    const m1 = { map: t1 }, m2 = { roughnessMap: t2 }; const e1 = { tex: t1, mats: new Set([m1]) }, e2 = { tex: t2, mats: new Set([m2]) };
                    const r = api.check([e1, e2], () => null); return [r.get(e1).warns.map(w => w.k), r.get(e2).warns.map(w => w.k)]; })()""")
                ok('colour settings: a base colour set as data and a roughness map set as colour are both caught', cs == [['cs-colour'], ['cs-data']], cs)
            else:
                fit = await pg.evaluate("(() => { const b = document.getElementById('texSec'); const r = b.getBoundingClientRect(); return [...b.querySelectorAll('.irow, .chip, .fchip')].filter(e => e.getClientRects().length).every(e => { const q = e.getBoundingClientRect(); return q.right <= r.right + 2; }); })()")
                ok('on a phone the rows and warnings fit the panel', fit)
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        await b.close()
    n = sum(CHECKS); print(f"\ntextures: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
