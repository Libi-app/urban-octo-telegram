"""v14.21 Parts & exploded view. A test car stored the way downloads often are (one mesh per material, each holding pieces from all
over the car, numbered names, a nested group) must come apart as meaningful parts: four wheels of tyre + rim + disc + 5 bolts each,
the body, the seats. Exploding moves only stand-ins (the model is untouched), dragging rebuilds nothing, opening a part spreads its own
parts, Scene → Parts selects / hides / isolates / focuses parts, Mesh check counts follow, and the File tree reads better."""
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
import asyncio, sys, json, os, re, struct, tempfile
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
    bin_, views, accs, gm, nodes, mats = b'', [], [], [], [], []
    for spec in meshes:
        name, (P, I) = spec[0], spec[1]; mat = spec[2] if len(spec) > 2 else None
        pos = b''.join(struct.pack('<3f', *p) for p in P); idx = b''.join(struct.pack('<I', k) for k in I)
        mn = [min(p[k] for p in P) for k in range(3)]; mx = [max(p[k] for p in P) for k in range(3)]
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(pos), 'target': 34962}); bin_ += pos
        accs.append({'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': mn, 'max': mx})
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(idx), 'target': 34963}); bin_ += idx
        accs.append({'bufferView': len(views) - 1, 'componentType': 5125, 'count': len(I), 'type': 'SCALAR'})
        prim = {'attributes': {'POSITION': len(accs) - 2}, 'indices': len(accs) - 1}
        if mat: mats.append({'name': mat, 'pbrMetallicRoughness': {'baseColorFactor': [0.8, 0.8, 0.8, 1]}}); prim['material'] = len(mats) - 1
        gm.append({'name': name, 'primitives': [prim]}); nodes.append({'name': name, 'mesh': len(gm) - 1})
        for pn in (spec[3] if len(spec) > 3 else []):   # wrapped in parent groups, the way some exporters nest things (37 › 37 › mesh)
            nodes.append({'name': pn, 'children': [len(nodes) - 1]})
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [i for i in range(len(nodes)) if not any(i in x.get('children', []) for x in nodes)]}], 'nodes': nodes, 'meshes': gm, **({'materials': mats} if mats else {}), 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}).encode()
    j += b' ' * (-len(j) % 4); bin_ += b'\0' * (-len(bin_) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(bin_)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bin_
def make():
    body = box(0, -3, 0, 1.5)
    tiny = [box(-4 + (k % 10) * 0.9, 4, -2 + (k // 10) * 0.9, 0.03) for k in range(30)]
    comb = merge([box(-4, 0, 0, 1), box(4, 0, 0, 1), box(0, 0, 4, 1),            # three loose boxes
                  box(0, 2, -4, 0.5), box(1, 2, -4, 0.5),                         # two boxes touching along a face: welded, one piece
                  box(0, 0, -8, 1, skip=(1, 1))] + tiny)                         # an open box (a hole: Mesh check finds open edges)
    f = os.path.join(TMP, 'Exploded test.glb'); open(f, 'wb').write(glb([('Body', body), ('Combined', comb)])); return f

def cub(c, size, sub=4):
    """a cuboid whose sides are split into sub×sub squares (its own corners per side, like a UV-mapped mesh), so its sample points cover its surface"""
    P, I = [], []
    for ax in range(3):
        u, v = [(1, 2), (0, 2), (0, 1)][ax]
        for sg in (-1, 1):
            base = len(P)
            for a in range(sub + 1):
                for b in range(sub + 1):
                    p = [0, 0, 0]; p[ax] = sg * size[ax] / 2; p[u] = (a / sub - 0.5) * size[u]; p[v] = (b / sub - 0.5) * size[v]
                    P.append((c[0] + p[0], c[1] + p[1], c[2] + p[2]))
            for a in range(sub):
                for b in range(sub):
                    q = base + a * (sub + 1) + b; tri = [q, q + sub + 1, q + sub + 2, q, q + sub + 2, q + 1]
                    I += tri if (sg > 0) != (ax == 1) else [tri[0], tri[2], tri[1], tri[3], tri[5], tri[4]]   # outward-facing on every side
    return P, I
WHEELS = [(x, -0.35, z) for x in (-1.3, 1.3) for z in (-1.12, 1.12)]   # 10 cm from the body side, like a wheel in its arch
def car():
    """a small test car stored the way downloads often are: one mesh per material, each holding pieces from all over the car"""
    paint = [cub((0, -0.275, 0), (4, 0.05, 1.8)), cub((0, 0.575, 0), (4, 0.05, 1.8)),          # floor, roof
             cub((0, 0.15, 0.875), (4, 0.8, 0.05)), cub((0, 0.15, -0.875), (4, 0.8, 0.05)),    # sides
             cub((1.975, 0.15, 0), (0.05, 0.8, 1.7)), cub((-1.975, 0.15, 0), (0.05, 0.8, 1.7)),  # front, back
             cub((-1.85, 0.95, 0), (0.4, 0.04, 1.6)),                                           # rear wing, on two posts
             cub((-1.85, 0.76, 0.6), (0.05, 0.34, 0.05)), cub((-1.85, 0.76, -0.6), (0.05, 0.34, 0.05))]
    rubber = [cub(w, (0.7, 0.7, 0.24)) for w in WHEELS]
    metal = []
    for (x, y, z) in WHEELS:
        s = 1 if z > 0 else -1
        metal.append(cub((x, y, z), (0.66, 0.66, 0.26)))                    # rim, just inside the tyre
        metal.append(cub((x, y, z - s * 0.05), (0.56, 0.56, 0.04)))         # brake disc, inside the rim
        for k in range(5):
            import math
            a = k * 2 * math.pi / 5; metal.append(cub((x + 0.12 * math.cos(a), y + 0.12 * math.sin(a), z + s * 0.14), (0.03, 0.03, 0.03), 1))   # wheel bolts
    leather = [cub((0.1, -0.02, 0.4), (0.5, 0.45, 0.45)), cub((0.1, -0.02, -0.4), (0.5, 0.45, 0.45))]
    f = os.path.join(TMP, 'Test car.glb')
    open(f, 'wb').write(glb([('Object_37', merge(paint), 'Car_Paint'), ('Object_38', merge(rubber), 'Tyre_Rubber'), ('Object_39', merge(metal), 'Wheel_Metal'), ('Object_40', merge(leather), 'Seat_Leather', ['281', '281'])]))
    return f
async def api(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('explode'); " + js + " })()")
async def until(fn, secs=20, step=250):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
def near(b, w, tol=0.2): return all(abs((b[k] + b[k + 3]) / 2 - w[k]) < tol for k in range(3))

async def main():
    f = car()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for vw, vh, tag in ((1366, 820, 'desktop'), (412, 915, 'phone')):
            ctx = await b.new_context(viewport={'width': vw, 'height': vh})
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/?v=xp' + tag); await pg.wait_for_timeout(1200)
            await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
            await import_and_wait(pg, [f]); await pg.wait_for_timeout(800)
            if tag == 'desktop':
                ok('nothing of the parts map loads until it is used', not await pg.evaluate("performance.getEntriesByType('resource').some(r => /explode\\.js|pieces\\.js/.test(r.name))"))
                ok('Exploded view is in command search', await pg.evaluate("window.__viewer.commands().some(c => c.title === 'Exploded view')"))
            await pg.evaluate("document.querySelector('.ritem[data-sec=scene]').click()")
            ok(f'Scene opens on Parts and lists them ({tag})', await until(lambda: pg.evaluate("document.querySelector('#scnView [data-v=parts]').classList.contains('on') && document.querySelectorAll('#scnTree [data-node]').length >= 8"), 30))
            top = await api(pg, "await a.ready(); return a.kids().map(k => ({ ...k, box: a.box(k.n), kids: a.kids(k.n).map(x => x.name) }));")
            if tag == 'desktop':
                wheels = [t for t in top if t['pieces'] == 8 and sum(1 for k in t['kids'] if k.startswith('Tyre')) == 1]
                body = max(top, key=lambda t: t['tris']); bc = [(body['box'][k] + body['box'][k + 3]) / 2 for k in range(3)]   # Libi stands the model on the floor, so compare with the body
                quad = set((((t['box'][0] + t['box'][3]) / 2 > bc[0]), ((t['box'][2] + t['box'][5]) / 2 > bc[2])) for t in wheels)
                ok('each wheel is one part: its tyre, rim, brake disc and 5 bolts, from three different meshes, one per corner', len(wheels) == 4 and len(quad) == 4, [(t['name'], t['pieces'], t['kids']) for t in top])
                ok('the two seats are parts of their own, not lumped in with the body', sum(1 for t in top if t['name'].startswith('Seat Leather') and t['pieces'] == 1) == 2, [t['name'] for t in top])
                ok('the top of the list is a handful of groups, not confetti', 5 <= len(top) <= 10, len(top))
                ok('parts are named from their materials, never by bare numbers', all(t['name'] and not re.match(r'^(Object|Part)?[\s_]*\d*$', t['name']) for t in top), [t['name'] for t in top])
                s = await api(pg, "return a.state();")
                ok('at rest nothing is drawn differently (no stand-ins)', not s['standIns'] and s['hiddenOriginals'] == 0, s['builds'])
                base = await pg.evaluate("(() => { const L = []; window.__viewer.model().traverse(o => { if (o.isMesh) L.push([o.name, o.geometry.uuid, o.position.toArray().join(), o.geometry.attributes.position.array[0]]); }); return JSON.stringify(L); })()")
                # explode
                await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"explode\"]'); d.open = true; })()")
                s = await api(pg, "a.style('axes'); a.detail(1); return await a.set(0.6);")   # one level first: the top parts
                ok('exploding shows stand-ins and stops drawing the originals', s['standIns'] and s['hiddenOriginals'] == 4 and s['builds'] == 1, s)
                ok('the model itself is untouched (same geometry, positions, vertex data)', base == await pg.evaluate("(() => { const L = []; window.__viewer.model().traverse(o => { if (o.isMesh) L.push([o.name, o.geometry.uuid, o.position.toArray().join(), o.geometry.attributes.position.array[0]]); }); return JSON.stringify(L); })()"))
                wp = [x for x in s['parts'] if any(t['n'] == x['n'] for t in wheels)]
                bodyp = next(x for x in s['parts'] if x['n'] == body['n'])
                ok('the main part (the body) stays where it is', bodyp['off'] == [0, 0, 0], bodyp['off'])
                seats = [x for x in s['parts'] if x['name'].startswith('Seat Leather')]
                ok('parts inside the body leave through the side they sit on: the two seats go out sideways, opposite ways (not all piled upwards)', len(seats) == 2 and all(abs(x['off'][2]) > 0 and abs(x['off'][0]) < 1e-6 and abs(x['off'][1]) < 1e-6 for x in seats) and seats[0]['off'][2] * seats[1]['off'][2] < 0, [x['off'] for x in seats])
                ok('the wheels slide out sideways along one axis, each to its own side', len(wp) == 4 and all(sum(1 for v in x['off'] if abs(v) > 1e-6) == 1 and abs(x['off'][2]) > 0.1 for x in wp) and len(set(x['off'][2] > 0 for x in wp)) == 2, [x['off'] for x in wp])
                # dragging
                await pg.evaluate("(() => { const d = document.querySelector('details.grp[data-g=\"view\"]'); if (d) d.open = true; document.querySelector('.ritem[data-sec=view]').click(); })()"); await pg.wait_for_timeout(400)
                drag = await pg.evaluate("""(async () => { const sl = document.getElementById('xpSpread'); const t = []; sl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise(r => setTimeout(r, 300)); const sh0 = window.__viewer.shadowRefreshes();
                    for (let i = 0; i <= 60; i++) { const t0 = performance.now(); sl.value = String(60 + Math.round(40 * Math.sin(i / 6))); sl.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); t.push(performance.now() - t0); }
                    const shDrag = window.__viewer.shadowRefreshes() - sh0; sl.dispatchEvent(new Event('change', { bubbles: true })); for (let w = 0; w < 30 && window.__viewer.shadowRefreshes() - sh0 - shDrag < 1; w++) await new Promise(r => setTimeout(r, 100)); const shAfter = window.__viewer.shadowRefreshes() - sh0 - shDrag; const same = sl === document.getElementById('xpSpread'); t.sort((a, b) => a - b); return { med: t[30], same, shDrag, shAfter }; })()""")
                s2 = await api(pg, "return a.state();")
                ok('dragging the slider back and forth rebuilds nothing and keeps the same slider', s2['builds'] == 1 and drag['same'], [s2['builds'], drag])
                ok('…and each step is just a frame or two (no loading)', drag['med'] < 120 * _TS, drag)
                ok('…shadows are not redrawn on each drag step and catch up once it is let go', drag['shDrag'] <= 1 and drag['shAfter'] >= 1, drag)   # 60 steps: none per step (one stray from the View panel opening just before is allowed)
                # opening a part spreads its own parts
                w0 = wheels[0]['n']; await api(pg, f"a.open({w0}); await a.set(1); await new Promise(r => setTimeout(r, 300)); return 1;")   # full spread: the wheel's own parts move last (assembly order)
                s = await api(pg, "return a.state();"); inner = [x for x in s['parts'] if x['n'] != w0 and x['name'] and any(x['name'].startswith(k) for k in ('Tyre', 'Wheel'))]
                offs = set(tuple(round(v, 3) for v in x['off']) for x in s['parts'] if x['n'] in [k for k in []]) 
                kids_n = await api(pg, f"return a.kids({w0}).map(k => k.n);")
                ko = [x['off'] for x in s['parts'] if x['n'] in kids_n]
                ok('opening a wheel spreads its tyre, rim, disc and bolts apart inside it', s['builds'] == 2 and len(ko) == len(kids_n) == 8 and len(set(tuple(round(v, 3) for v in o) for o in ko)) >= 4, [s['builds'], len(ko), ko])
                await api(pg, f"a.open({w0}); return 1;")   # close it again
                # CAD-style: full spread, three levels
                s = await api(pg, "a.detail(3); return await a.set(1);")
                def mb(n, off): b0 = boxes[n]; return [b0[k] + off[k % 3] for k in range(6)]
                def hit(a, b, eps=1e-4): return all(a[k] < b[k + 3] - eps and b[k] < a[k + 3] - eps for k in range(3))
                boxes = {x['n']: await api(pg, f"return a.box({x['n']});") for x in s['parts']}
                top_ns = [t['n'] for t in top]
                tops = [(x['n'], mb(x['n'], x['off'])) for x in s['parts'] if x['n'] in top_ns]
                ok('at full spread nothing overlaps: every top part is clear of the body and of each other', len(tops) >= 1 and not any(hit(a[1], b[1]) for i, a in enumerate(tops) for b in tops[i + 1:]), len(tops))
                wk = await api(pg, f"return a.kids({wheels[1]['n']}).map(k => k.n);")
                wparts = [(x['n'], mb(x['n'], x['off'])) for x in s['parts'] if x['n'] in wk]
                ok('inside a wheel, its tyre, rim, disc and bolts come apart without overlapping', len(wparts) == 8 and not any(hit(a[1], b[1]) for i, a in enumerate(wparts) for b in wparts[i + 1:]), len(wparts))
                ok('Detail 3 brings the parts of each assembly out too', len(s['parts']) > 20 and s['detail'] == 3, len(s['parts']))
                # assembly order: at a low spread the big assemblies have moved further along than their own parts
                s3 = await api(pg, "await a.set(0.25); return a.state();")
                wtop = next(x for x in s3['parts'] if x['n'] in wk)  # a part inside wheel 1
                wfull = next(x for x in s['parts'] if x['n'] == wtop['n'])
                w_own = await api(pg, f"return 1;")
                ok('assembly order: early on the slider the wheels move out before their own parts come apart', any(abs(v) > 0 for v in wtop['off']) and sum(abs(v) for v in wtop['off']) < 0.6 * sum(abs(v) for v in wfull['off']), [wtop['off'], wfull['off']])
                so = await api(pg, "a.style('out'); return await a.set(1);")
                wo = [x for x in so['parts'] if x['n'] in wk][0]
                ok('the Outward style moves parts straight away from their assembly (not along one axis)', sum(1 for v in wo['off'] if abs(v) > 1e-6) >= 2, wo['off'])
                await api(pg, "a.style('axes'); return 1;")
                # a selected part explodes on its own, anchored where it is; the rest hides; the camera stays put while dragging (v14.24)
                await api(pg, "await a.set(0); return 1;")
                await api(pg, f"a.select({wheels[2]['n']}); await new Promise(r => setTimeout(r, 900)); return 1;")
                ok('at rest (before Spread moves) the panel already marks the selected part’s main part “stays”', await until(lambda: pg.evaluate("[...document.querySelectorAll('#xpParts .xp-tag')].filter(t => t.textContent === 'stays').length === 1"), 10))
                cam0 = await pg.evaluate("window.__viewer.camera.position.toArray().concat(window.__viewer.controls.target.toArray())")
                offs = []
                for sp in (0.2, 0.5, 0.8, 1.0):
                    st_ = await api(pg, f"await a.set({sp}); return a.state();"); offs.append(st_)
                cam1 = await pg.evaluate("window.__viewer.camera.position.toArray().concat(window.__viewer.controls.target.toArray())")
                ss = offs[-1]
                wk2 = await api(pg, f"return a.kids({wheels[2]['n']}).map(k => k.n);")
                base2 = max(wk2, key=lambda n: (lambda b: (b[3]-b[0])*(b[4]-b[1])*(b[5]-b[2]))(boxes.get(n) or [0]*6))
                moving = [x for x in ss['parts'] if any(abs(v) > 1e-6 for v in x['off'])]
                ok('a selected wheel explodes on its own: only its parts move', ss['xroot'] == wheels[2]['n'] and len(moving) >= 4 and all(x['n'] in wk2 for x in moving), [len(moving), ss['xroot']])
                ok('…its main part stays exactly where it is at every step of the slider', all(next(x for x in o['parts'] if x['n'] == base2)['off'] == [0, 0, 0] for o in offs), base2)
                ok('…the rest of the model is hidden while it is exploded', all(x['visible'] == (x['n'] in wk2) for x in ss['parts']), sum(1 for x in ss['parts'] if x['visible']))
                ok('…and the camera does not move while the spread changes', max(abs(a_ - b_) for a_, b_ in zip(cam0, cam1)) < 1e-6, [cam0, cam1])
                # guides on the model's own materials (v14.25: no blue colouring)
                mats = await pg.evaluate("(() => { const g = window.__viewer.scene.getObjectByName('libi-parts'); let own = 0, other = 0; g.traverse(o => { if (o.isMesh && o.visible !== false && o.parent && o.parent.visible) { if (o.material === o.userData.mat) own++; else other++; } }); return { own, other }; })()")
                ok('exploded parts keep their own materials and textures (no blueprint colouring)', mats['own'] > 0 and mats['other'] == 0 and ss['background'] != '0d2747', [mats, ss['background']])
                ok('guide lines and numbered callouts are on by default', ss['guides'] and ss['trails'] >= 4 and ss['callouts'] == len(wk2) and await pg.evaluate("document.querySelectorAll('#xpLabels .xp-call').length") == len(wk2), [ss['trails'], ss['callouts']])
                ok('…with a matching parts list in the panel: a row per part with a number, Adjust and Explode-into buttons', await pg.evaluate("document.querySelectorAll('#xpParts .xp-prow').length") == len(wk2) and await pg.evaluate("[...document.querySelectorAll('#xpParts .xp-prow')].every(r => r.querySelector('.xp-num') && r.querySelectorAll('.tbtn').length === 2)"))
                # leader lines (v14.26)
                lead = await pg.evaluate("""(() => { const calls = [...document.querySelectorAll('#xpLabels .xp-call')].filter(c => c.style.display !== 'none'), lines = document.querySelectorAll('#xpLabels .xp-lead line'), dots = [...document.querySelectorAll('#xpLabels .xp-lead circle')];
                  const gaps = calls.map(c => { const d = dots.find(x => x.dataset.node === c.dataset.node), r = c.getBoundingClientRect(), hr = document.getElementById('xpLabels').getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - hr.left - +d.getAttribute('cx'), r.top + r.height / 2 - hr.top - +d.getAttribute('cy')); });
                  return { calls: calls.length, lines: lines.length, minGap: Math.min(...gaps) }; })()""")
                ok('leader lines: each number sits off its part with a line and a dot leading to it', lead['lines'] == ss['callouts'] and lead['calls'] > 0 and lead['minGap'] > 20, lead)
                # the crumb and the buttons
                crumb = await pg.evaluate("(() => ({ items: [...document.querySelectorAll('#xpCrumb .xp-crumbb')].map(b => b.textContent), up: !document.querySelector('#xpCrumb .xp-up').disabled }))()")
                ok('the panel shows where you are (Whole model › the part) with an Up button', len(crumb['items']) >= 2 and crumb['items'][0] == 'Whole model' and crumb['up'], crumb)
                await until(lambda: pg.evaluate("(w => [...document.querySelectorAll('#xpParts .xp-prow')].map(r => +r.dataset.node).sort().join() === w.slice().sort().join())(" + json.dumps(wk2) + ")"), 10)   # the panel shows the wheel's parts (slower machines redraw a frame later)
                rows = await pg.evaluate("[...document.querySelectorAll('#xpParts .xp-prow')].map(r => ({ n: +r.dataset.node, stays: !!r.querySelector('.xp-tag') && r.querySelector('.xp-tag').textContent === 'stays', adjOff: r.querySelectorAll('.tbtn')[0].disabled }))")
                ok('the main part is marked “stays” and can’t be adjusted', sum(1 for r in rows if r['stays']) == 1 and all(r['adjOff'] == r['stays'] for r in rows), rows)
                # adjust by hand: direction, distance, reset, remembered
                mv = next(r['n'] for r in rows if not r['stays'])
                await pg.evaluate(f"document.querySelector('#xpParts .xp-prow[data-node=\"{mv}\"]').click()")
                await until(lambda: pg.evaluate("document.querySelectorAll('#xpAdj .xp-dirs button').length === 7"), 10)
                card = await pg.evaluate("(() => ({ dirs: document.querySelectorAll('#xpAdj .xp-dirs button').length, slider: !!document.querySelector('#xpAdj input[type=range]') }))()")
                ok('picking a part opens its adjust card (Auto, X−…Z+, Distance)', card['dirs'] == 7 and card['slider'] and (await api(pg, "return a.state().pick;")) == mv, card)
                o0 = await api(pg, f"return a.off({mv});")
                await pg.evaluate("[...document.querySelectorAll('#xpAdj .xp-dirs button')].find(b => b.textContent === 'Y+').click()"); await pg.wait_for_timeout(300)
                o1 = await api(pg, f"return a.off({mv});")
                ok('choosing Y+ sends the part straight up', o1[1] > 0.05 and abs(o1[0]) < 1e-6 and abs(o1[2]) < 1e-6, [o0, o1])
                await pg.evaluate("(() => { const r = document.querySelector('#xpAdj input[type=range]'); r.value = '200'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pg.wait_for_timeout(300)
                o2 = await api(pg, f"return a.off({mv});")
                ok('Distance 200% moves it twice as far', abs(o2[1] - 2 * o1[1]) < 1e-3, [o1[1], o2[1]])
                saved = await pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('xp.adj.')).map(k => localStorage.getItem(k))")
                ok('adjustments are remembered for this model', len(saved) == 1 and '"d":"y+"' in saved[0] and '"k":2' in saved[0], saved)
                cam0 = await pg.evaluate("window.__viewer.camera.position.toArray()")
                sc = await api(pg, f"return a.screen({mv});")
                await pg.evaluate(f"""(() => {{ const cv = window.__viewer.renderer.domElement, ev = (t, x, y) => cv.dispatchEvent(new PointerEvent(t, {{ clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, bubbles: true, pointerId: 7 }}));
                  const x = {sc['x']}, y = {sc['y']}; ev('pointerdown', x, y); for (let i = 1; i <= 6; i++) ev('pointermove', x - {sc['dx']} * i * 10, y - {sc['dy']} * i * 10); ev('pointerup', x - {sc['dx']} * 60, y - {sc['dy']} * 60); }})()"""); await pg.wait_for_timeout(400)
                k_after = next((x['k'] for x in (await api(pg, "return a.state().adj;")) if x['n'] == mv), None)
                cam1 = await pg.evaluate("window.__viewer.camera.position.toArray()")
                ok('dragging the part in the view back along its line brings it closer (and the camera stays still)', k_after is not None and k_after < 2 and max(abs(a_ - b_) for a_, b_ in zip(cam0, cam1)) < 1e-6, [k_after, cam0 == cam1])
                await pg.evaluate("[...document.querySelectorAll('#xpAdj button')].find(b => b.textContent.startsWith('Reset all')).click()"); await pg.wait_for_timeout(300)
                o3 = await api(pg, f"return a.off({mv});")
                ok('Reset all puts it back to where Libi chose', max(abs(a_ - b_) for a_, b_ in zip(o0, o3)) < 1e-4 and not await pg.evaluate("Object.keys(localStorage).some(k => k.startsWith('xp.adj.'))"), [o0, o3])
                await api(pg, "a.pick(null); return 1;")
                await api(pg, "a.guides(false); return 1;")
                s4 = await api(pg, "return a.state();")
                ok('the Guide lines and numbers switch turns them off', not s4['guides'] and s4['callouts'] == 0 and s4['trails'] == 0 and await pg.evaluate("document.querySelectorAll('#xpLabels .xp-call').length") == 0, s4['callouts'])
                await api(pg, "a.guides(true); return 1;")
                await api(pg, f"a.select({wheels[2]['n']}); a.detail(1); await a.set(0.6); return 1;")   # deselect, back to the whole model
                # Scene: select, hide, isolate
                await pg.evaluate("document.querySelector('.ritem[data-sec=scene]').click()"); await pg.wait_for_timeout(500)
                seat = next(t['n'] for t in top if t['name'].startswith('Seat Leather'))
                await pg.evaluate(f"document.querySelector('#scnTree [data-node=\"{seat}\"]').click()"); await pg.wait_for_timeout(600)
                s = await api(pg, "return a.state();"); info = await pg.evaluate("[...document.querySelectorAll('#scnInfo dd')].map(d => d.textContent)")
                ok('tapping a part selects it, shows the rest as ghosts, and fills in Selected', s['sel'] == seat and all(x['ghost'] != (x['n'] == seat) for x in s['parts']) and 'Seat Leather' in ' '.join(info), info)
                ok('Focus and Isolate become available for the selected part', await pg.evaluate("!document.getElementById('scnFocus').disabled && !document.getElementById('scnIso').disabled"))
                await pg.evaluate("document.getElementById('scnIso').click()"); await pg.wait_for_timeout(300)
                s = await api(pg, "return a.state();")
                ok('Isolate shows only that part', s['iso'] == seat and all(x['visible'] == (x['n'] == seat) for x in s['parts']), [seat, s['sel'], s['iso'], [(x['n'], x['visible']) for x in s['parts'] if x['visible']]])
                await pg.evaluate("document.getElementById('scnAll').click()"); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.querySelector('#scnTree [data-node=\"{wheels[1]['n']}\"] .tbtn:last-child').click()"); await pg.wait_for_timeout(300)
                s = await api(pg, "return a.state();")
                ok('the eye hides a part; Show all brings it back', s['iso'] is None and not next(x for x in s['parts'] if x['n'] == wheels[1]['n'])['visible'], s['hidden'])
                await pg.evaluate("document.getElementById('scnAll').click()"); await pg.wait_for_timeout(300)
                # Mesh check together
                await pg.evaluate("window.__viewer.mckRun()"); await until(lambda: pg.evaluate("!!(window.__viewer.mck() || {}).res"), 30); await pg.wait_for_timeout(500)
                ok('after Mesh check each part shows its count of problems', await until(lambda: pg.evaluate("document.querySelectorAll('#scnTree .pbad').length >= 4"), 10))
                await api(pg, "if (a.state().sel !== null) a.select(a.state().sel); await a.set(1); await new Promise(r => setTimeout(r, 400)); return 1;")   # the whole model (a selected seat alone has no parts to move)
                m0 = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const L = g ? g.children.filter(c => c.userData.t === 'dup') : []; return L.length ? L.flatMap(o => Array.from(o.geometry.attributes.position.array)) : null; })()")   # all meshes' marks: the body's stay put now
                await api(pg, "await a.set(0.0001); return 1;"); await pg.wait_for_timeout(500)
                m1 = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const L = g ? g.children.filter(c => c.userData.t === 'dup') : []; return L.length ? L.flatMap(o => Array.from(o.geometry.attributes.position.array)) : null; })()")   # all meshes' marks: the body's stay put now
                ok('Mesh check marks move with their part', m0 and m1 and max(abs(a - b) for a, b in zip(m0, m1)) > 0.05, (m0 or [])[:3])
                # Mesh check marks: show / hide keeps the results; hidden behind the model unless See through; Only (v14.24)
                await pg.evaluate("(() => { document.querySelector('.ritem[data-sec=view]').click(); const d = document.querySelector('details.grp[data-g=\"mcheck\"]'); if (d) d.open = true; })()"); await pg.wait_for_timeout(400)
                await pg.evaluate("window.__viewer.mck().res.__probe = 1")
                await pg.evaluate("(() => { const c = document.getElementById('mckOn'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pg.wait_for_timeout(400)
                off = await pg.evaluate("(() => { const m = window.__viewer.mck(); return { kept: !!(m.res && m.res.__probe), hidden: !!m.grp && m.grp.visible === false, saved: localStorage.getItem('mck.show') }; })()")
                ok('the Mesh check switch hides the marks but keeps the results', off['kept'] and off['hidden'] and off['saved'] == '0', off)
                await pg.evaluate("(() => { const c = document.getElementById('mckOn'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pg.wait_for_timeout(400)
                on = await pg.evaluate("(() => { const m = window.__viewer.mck(); return { same: !!(m.res && m.res.__probe), shown: !!m.grp && m.grp.visible, busy: m.busy }; })()")
                ok('…and turning it back on shows them at once, without checking again', on['same'] and on['shown'] and not on['busy'], on)
                dep = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const L = g.children.filter(o => o.userData.t !== undefined); return { n: L.length, behind: L.every(o => o.layers.isEnabled(0) && o.material.depthTest !== false) }; })()")
                ok('marks are hidden behind the model (drawn with it, depth-tested), not shown through it', dep['n'] > 0 and dep['behind'], dep)
                await pg.evaluate("(() => { const c = document.getElementById('mckXray'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pg.wait_for_timeout(400)
                xr = await pg.evaluate("(() => { const g = window.__viewer.mck().grp; const L = g.children.filter(o => o.userData.t !== undefined); return L.length && L.every(o => o.layers.isEnabled(1) && o.material.depthTest === false); })()")
                ok('“See through the model” draws them on top again', xr)
                await pg.evaluate("(() => { const c = document.getElementById('mckXray'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()"); await pg.wait_for_timeout(300)
                only = await pg.evaluate("(() => { const b = document.querySelector('#mckBox [data-only]'); if (!b) return null; const t = b.dataset.only; b.click(); const g = window.__viewer.mck().grp; return { t, ok: g.children.filter(o => o.userData.t !== undefined).every(o => o.visible === (o.userData.t === t)), all: !!document.getElementById('mckAll') }; })()")
                ok('“Only” shows just one kind of problem, and “Show every kind” is offered', only and only['ok'] and only['all'], only)
                await pg.evaluate("document.getElementById('mckAll') && document.getElementById('mckAll').click()")
                lay = await pg.evaluate("(() => { const pn = document.getElementById('panel'), w0 = pn.style.width; pn.style.width = '280px'; const bad = []; document.querySelectorAll('#mckBox .mck-r').forEach(r => { const s = r.querySelector('span'), b = r.querySelector('b'); if (!s || !b) return; const x = s.getBoundingClientRect(), y = b.getBoundingClientRect(); if ((x.right > y.left + 1 && x.bottom > y.top + 1 && y.bottom > x.top + 1) || s.scrollWidth > s.clientWidth + 1) bad.push(s.textContent); });   /* boxes overlapping, or a word spilling out of its box */ pn.style.width = w0; return bad; })()")   # at a narrow panel, as in the owner's window
                ok('Mesh check rows: the count never overlaps the name, even in a narrow panel', lay == [], lay)
                # quantized normals (Int8, normalized — as some files store them) must not push marks off the model (v14.24.1)
                q = await pg.evaluate("""(async () => { const V = window.__viewer, mc = await V.feature('meshcheck'); let worst = 0, n = 0;
                    V.model().traverse(o => { if (!o.isMesh) return; if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); const a = o.geometry.attributes.normal, q = new Int8Array(a.count * 3);
                      for (let i = 0; i < a.count; i++) { q[i * 3] = Math.round(a.getX(i) * 127); q[i * 3 + 1] = Math.round(a.getY(i) * 127); q[i * 3 + 2] = Math.round(a.getZ(i) * 127); }
                      o.geometry.setAttribute('normal', new a.constructor(q, 3, true)); });
                    mc.redraw(); await new Promise(r => setTimeout(r, 200));
                    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; V.model().traverse(o => { if (!o.isMesh) return; o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], b.min.getComponent(k)); box.max[k] = Math.max(box.max[k], b.max.getComponent(k)); } });
                    for (const o of V.mck().grp.children) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { n++; for (let k = 0; k < 3; k++) { const v = p.array[i * 3 + k]; worst = Math.max(worst, box.min[k] - v, v - box.max[k]); } } }
                    return { n, worst }; })()""")
                ok('marks stay on the model with compressed (8-bit) normals', q['n'] > 0 and q['worst'] < 0.05, q)
                ok('command search has Hide / Show Mesh check marks', await pg.evaluate("['Hide Mesh check marks', 'Show Mesh check marks'].every(t => window.__viewer.commands().some(c => c.title === t))"))
                await api(pg, "await a.ready(); return 1;")
                # Collapse
                await api(pg, "if (a.state().sel !== null) a.select(a.state().sel); a.collapse(); await new Promise(r => setTimeout(r, 300)); return 1;")   # nothing selected, spread 0
                s = await api(pg, "return a.state();")
                ok('Collapse removes the stand-ins and draws the originals again', not s['standIns'] and s['standInGeometries'] == 0 and await pg.evaluate("(() => { let ok = true; window.__viewer.model().traverse(o => { if (o.isMesh && !o.layers.isEnabled(0)) ok = false; }); return ok; })()"))
                # File tree
                await pg.evaluate("document.querySelector('#scnView [data-v=file]').click()"); await pg.wait_for_timeout(500)
                rows = await pg.evaluate("[...document.querySelectorAll('#scnTree .tnode .tname')].map(x => x.textContent)")
                ok('File tree: numbered objects are named after what they are made of', any('Car_Paint' in r for r in rows) and not any(re.match(r'^\d+$', r) for r in rows), rows)
                ok('File tree: a chain of single groups (281 › 281 › seats) is one row', sum(1 for r in rows if 'Seat_Leather' in r) == 1 and len(rows) <= 7, rows)
                await pg.evaluate("document.querySelector('#scnView [data-v=parts]').click()"); await pg.wait_for_timeout(300)
                await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
                s = await api(pg, "return a.state();")
                ok('opening another model starts afresh', not s['standIns'] and s['sel'] is None and s['spread'] == 0, s['state'])
                ok('no Libi errors logged', not await pg.evaluate("window.__viewer.errs().length"), await pg.evaluate("window.__viewer.errs()"))
            else:
                fits = await pg.evaluate("(() => { const r = [...document.querySelectorAll('#scnTree [data-node]')]; return r.length && r.every(x => x.getBoundingClientRect().right <= innerWidth + 1) && r[1].getBoundingClientRect().height >= 30; })()")
                ok('on a phone the parts list fits and rows are easy to tap', fits)
                top_p = await api(pg, "return a.kids().length;")
                ok('on a phone the same parts are found', top_p == len(top), top_p)
            ok(f'no page errors ({tag})', not errs, errs)
            await ctx.close()
        await b.close()
    n = sum(CHECKS); print(f"\nexplode: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
