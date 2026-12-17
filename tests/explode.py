"""v14.20 (Phase 5 · Part 1) Exploded view: separate meshes and the loose pieces inside a combined mesh slide apart; welded parts
stay one piece; tiny bits move with the nearest part; Mesh check problems are counted per part and its marks move with the pieces;
Collapse, another model and exports put the model back exactly; nothing loads until it is used."""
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
import asyncio, sys, json, os, struct, tempfile
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
TMP = tempfile.mkdtemp(prefix='libi-xp-')
DUCK = FIX + 'bad/duck.glb'

def box(cx, cy, cz, s, skip=None):
    """a box with its own corners per side (24 vertices, like a UV-mapped box), so welding is needed to keep it one piece"""
    P, I = [], []
    for ax in range(3):
        for sg in (-1, 1):
            if skip == (ax, sg): continue
            u, v = [(1, 2), (0, 2), (0, 1)][ax]; base = len(P)
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = [0, 0, 0]; p[ax] = sg * s; p[u] = a * s; p[v] = b * s; P.append((cx + p[0], cy + p[1], cz + p[2]))
            I += [base, base + 1, base + 2, base, base + 2, base + 3] if sg > 0 else [base, base + 2, base + 1, base, base + 3, base + 2]
    return P, I
def merge(parts):
    P, I = [], []
    for p, i in parts: o = len(P); P += p; I += [k + o for k in i]
    return P, I
def glb(meshes):
    bin_, views, accs, gm, nodes = b'', [], [], [], []
    for name, (P, I) in meshes:
        pos = b''.join(struct.pack('<3f', *p) for p in P); idx = b''.join(struct.pack('<I', k) for k in I)
        mn = [min(p[k] for p in P) for k in range(3)]; mx = [max(p[k] for p in P) for k in range(3)]
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(pos), 'target': 34962}); bin_ += pos
        accs.append({'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': mn, 'max': mx})
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(idx), 'target': 34963}); bin_ += idx
        accs.append({'bufferView': len(views) - 1, 'componentType': 5125, 'count': len(I), 'type': 'SCALAR'})
        gm.append({'name': name, 'primitives': [{'attributes': {'POSITION': len(accs) - 2}, 'indices': len(accs) - 1}]}); nodes.append({'name': name, 'mesh': len(gm) - 1})
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': gm, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}).encode()
    j += b' ' * (-len(j) % 4); bin_ += b'\0' * (-len(bin_) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bin_
def make():
    body = box(0, -3, 0, 1.5)
    tiny = [box(-4 + (k % 10) * 0.9, 4, -2 + (k // 10) * 0.9, 0.03) for k in range(30)]
    comb = merge([box(-4, 0, 0, 1), box(4, 0, 0, 1), box(0, 0, 4, 1),            # three loose boxes
                  box(0, 2, -4, 0.5), box(1, 2, -4, 0.5),                         # two boxes touching along a face: welded, one piece
                  box(0, 0, -8, 1, skip=(1, 1))] + tiny)                         # an open box (a hole: Mesh check finds open edges)
    f = os.path.join(TMP, 'Exploded test.glb'); open(f, 'wb').write(glb([('Body', body), ('Combined', comb)])); return f

async def st(pg): return await pg.evaluate("(async () => (await window.__viewer.feature('explode')).state())()")
async def setx(pg, s, opts=None): return await pg.evaluate("(([s, o]) => window.__viewer.feature('explode').then(a => a.set(s, o)))(" + json.dumps([s, opts or {}]) + ")")
MESHES = """(() => { const L = {}; window.__viewer.scene.traverse(o => { if (o.isMesh && (o.name === 'Body' || o.name === 'Combined')) L[o.name] = o; }); return L; })()"""
async def main():
    f = make()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for vw, vh, tag in ((1366, 820, 'desktop'), (412, 915, 'phone')):
            ctx = await b.new_context(viewport={'width': vw, 'height': vh})
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=xp' + tag); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
            if tag == 'desktop':
                ok('nothing of the exploded view loads until it is used', not await pg.evaluate("performance.getEntriesByType('resource').some(r => /explode\\.js|pieces\\.js/.test(r.name))"))
                ok('it is listed in command search and as a Libi tool', await pg.evaluate("window.__viewer.commands().some(c => c.title === 'Exploded view')"))
                base = await pg.evaluate("(() => { const M = " + MESHES + "; return { body: M.Body.position.toArray(), geo: M.Combined.geometry.uuid, first: Array.from(M.Combined.geometry.attributes.position.array.slice(0, 6)) }; })()")
            await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"explode\"]'); d.open = true; d.scrollIntoView(); })()")
            s = await setx(pg, 0.6)
            ok(f'View → Exploded view shows the Spread slider at the chosen value ({tag})', await until(lambda: pg.evaluate("(document.getElementById('xpSpread') || {}).value === '60'"), 20))
            I = s['info'] or {}
            if tag == 'desktop':
                ok('a combined mesh is split into its loose pieces; the separate mesh moves as a whole', I.get('combined') == 1 and I.get('meshes') == 1 and I.get('pieces') == 5, I)
                ok('boxes stored with split corners (UV seams) stay one piece each, and two welded boxes stay one piece', I.get('pieces') == 5, I)
                ok('tiny bits move with the nearest part instead of cluttering the view', I.get('tiny') == 30 and I.get('parts') == 6, I)
                now = await pg.evaluate("(() => { const M = " + MESHES + "; const g = M.Combined.geometry; g.computeBoundingBox(); return { body: M.Body.position.toArray(), explodedCopy: !!g.userData.libiExplode, size: g.boundingBox.getSize(g.boundingBox.min.clone()).toArray() }; })()")
                ok('the parts move apart (the separate mesh moved, the combined one draws from a moved copy)', now['body'] != base['body'] and now['explodedCopy'] and now['size'][0] > 10.5, now)
                sum_ = await pg.evaluate("(document.getElementById('xpSum') || {}).textContent || ''")
                ok('the panel says what was found', '6 parts' in sum_ and '5 pieces found inside 1 combined mesh' in sum_ and '30 tiny bits' in sum_, sum_)
                # Mesh check: problems per part, marks move
                await pg.evaluate("window.__viewer.mckRun()"); await until(lambda: pg.evaluate("!!(window.__viewer.mck() || {}).res"), 30)
                await setx(pg, 0.6); await pg.wait_for_timeout(500)
                s = await st(pg); pr = s['problems']
                holes = [x for x in pr if x['c'].get('open')]
                ok('Mesh check problems are counted per part: the hole belongs to the open box alone, not the whole mesh', len(holes) == 1 and 'Combined · piece' in holes[0]['name'] and holes[0]['c']['open'] == 4, holes)
                ok('…and the two boxes touching along a face are flagged where they touch (non-manifold edges)', any(x['c'].get('nonman') for x in pr), pr)
                marks = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const o = g && g.children.find(c => c.userData.t === 'open'); if (!o) return null; const a = o.geometry.attributes.position.array; return Array.from(a.slice(0, 3)); })()")
                await setx(pg, 0.0001); await pg.wait_for_timeout(500)
                marks0 = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const o = g && g.children.find(c => c.userData.t === 'open'); return o ? Array.from(o.geometry.attributes.position.array.slice(0, 3)) : null; })()")
                ok('Mesh check marks move with their piece', marks and marks0 and abs(marks[2] - marks0[2]) > 1, [marks, marks0])
                await pg.evaluate("document.querySelector('[data-xpgo=\"0\"]') && document.querySelector('[data-xpgo=\"0\"]').click()")
                # Collapse: exactly back
                await setx(pg, 0.8); await pg.evaluate("document.getElementById('xpCollapse').click()"); await pg.wait_for_timeout(400)
                back = await pg.evaluate("(() => { const M = " + MESHES + "; return { body: M.Body.position.toArray(), geo: M.Combined.geometry.uuid, first: Array.from(M.Combined.geometry.attributes.position.array.slice(0, 6)) }; })()")
                ok('Collapse puts everything back exactly (position, the original geometry, its untouched positions)', back == base, [back, base])
                # split off
                s = await setx(pg, 0.5, {'split': False}); I = s['info'] or {}
                ok('with splitting off, only separate meshes move', I.get('parts') == 2 and not I.get('pieces'), I)
                await setx(pg, 0.5, {'split': True})
                # exports get the real model
                await pg.evaluate("(window.__viewer.features.on.get('beforeExport') || []).forEach(f => f())"); await pg.wait_for_timeout(300)
                back = await pg.evaluate("(() => { const M = " + MESHES + "; return { body: M.Body.position.toArray(), geo: M.Combined.geometry.uuid, first: Array.from(M.Combined.geometry.attributes.position.array.slice(0, 6)) }; })()")
                ok('before anything is exported the model is put back', back == base and not (await st(pg))['exploded'], back)
                # another model
                await setx(pg, 0.7)
                await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
                s = await st(pg)
                ok('opening another model resets the exploded view', not s['exploded'] and not s['built'], s)
                ok('no Libi errors logged', not await pg.evaluate("window.__viewer.errs().length"), await pg.evaluate("window.__viewer.errs()"))
            else:
                fits = await pg.evaluate("(() => { const b = document.getElementById('xpBox').getBoundingClientRect(); return b.width > 0 && b.right <= innerWidth + 1 && document.getElementById('xpSpread').getBoundingClientRect().width > 120; })()")
                ok('on a phone the panel fits and the slider is usable', fits)
                ok('on a phone (Light quality caps parts) it still splits', (I.get('pieces') or 0) >= 1, I)
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        await b.close()
    n = sum(CHECKS); print(f"\nexplode: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
async def until(fn, secs=20, step=250):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
asyncio.run(main())
