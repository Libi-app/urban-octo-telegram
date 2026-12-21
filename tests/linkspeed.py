"""v14.38 Faster linking, with a progress screen. Device A has 24 models; B links. The connection between them is given a
realistic delay (40 ms each way) and speed (20 Mbit/s) inside the page, so the order of events can be seen:
the progress screen shows from the moment Link is pressed; models arrive as pictures and details first (several at a time),
so the Library fills in within seconds; their files follow; every file arrives complete; the screen goes away at the end."""
import os as _os, struct, random, time
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'link.py')).read().split('\nasync def main')[0])
TMPD = '/tmp/libi-linkspeed'; _os.makedirs(TMPD, exist_ok=True)
def glb(name, ntri, seed):
    r = random.Random(seed); pos = b''.join(struct.pack('<3f', r.uniform(-1, 1), r.uniform(0, 1), r.uniform(-1, 1)) for _ in range(ntri * 3))
    j = json.dumps({'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': name}], 'meshes': [{'primitives': [{'attributes': {'POSITION': 0}}]}],
        'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': ntri * 3, 'type': 'VEC3', 'min': [-1, 0, -1], 'max': [1, 1, 1]}], 'bufferViews': [{'buffer': 0, 'byteLength': len(pos)}], 'buffers': [{'byteLength': len(pos)}]}).encode()
    j += b' ' * (-len(j) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(pos)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(pos), 0x004E4942) + pos
FILES = []
for i in range(24):
    f = f'{TMPD}/part{i:02d}.glb'
    if not _os.path.exists(f): open(f, 'wb').write(glb(f'part{i}', 30000 if i % 8 == 7 else 1200 + 100 * i, 100 + i))
    FILES.append(f)
N = len(FILES)
# the delayed, speed-limited connection (a strict first-in first-out line per channel, so nothing is reordered)
SHIM = '''(() => { const LAT = 40, BW = 2500;
  function line(sendReal, isOpen) { const q = { items: [], t: 0, pend: 0, timer: 0 };
    const pump = () => { q.timer = 0; const now = performance.now(); while (q.items.length && q.items[0].at <= now + 0.5) { const it = q.items.shift(); q.pend -= it.n; if (isOpen()) { try { sendReal(it.data); } catch (e) {} } if (q.onlow) q.onlow(); }
      if (q.items.length) q.timer = setTimeout(pump, Math.max(0, q.items[0].at - performance.now())); };
    q.push = (data, n) => { const now = performance.now(); q.t = Math.max(q.t, now) + n / BW; q.items.push({ data, n, at: q.t + LAT }); q.pend += n; if (!q.timer) q.timer = setTimeout(pump, Math.max(0, q.items[0].at - now)); };
    return q; }
  const size = d => typeof d === 'string' ? d.length : (d.byteLength != null ? d.byteLength : d.size || 0), copy = d => typeof d === 'string' ? d : (d.slice ? d.slice(0) : d);
  const P = RTCDataChannel.prototype, send0 = P.send, bd = Object.getOwnPropertyDescriptor(P, 'bufferedAmount'), Q = new WeakMap();
  P.send = function (d) { let q = Q.get(this); if (!q) { q = line(x => send0.call(this, x), () => this.readyState === 'open'); q.onlow = () => { if (q.pend <= this.bufferedAmountLowThreshold) this.dispatchEvent(new Event('bufferedamountlow')); }; Q.set(this, q); } q.push(copy(d), size(d)); };
  Object.defineProperty(P, 'bufferedAmount', { get() { const q = Q.get(this); return bd.get.call(this) + (q ? q.pend : 0); } });
})();'''
PROBE = """(async () => { const V = window.__viewer, L = V.lib.assets.filter(a => !/^Sample/.test(a.name)); let files = 0; for (const a of L) if (!a.away && await V.lt.blob(a.id)) files++;
  const el = document.getElementById('linkIn'), cards = [...document.querySelectorAll('#libGrid .card')].filter(c => !/Sample/.test(c.textContent)).length;
  return { n: L.length, files, cards, ui: el ? { cls: el.className, text: el.innerText.replace(/\\s+/g, ' ').slice(0, 160), skel: el.querySelectorAll('.li-card').length, bar: !!el.querySelector('.li-bar') } : null }; })()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'])
        async def device(name, vp=(1366, 800)):
            ctx = await b.new_context(viewport={'width': vp[0], 'height': vp[1]}); await ctx.route_web_socket(re.compile(r'^wss://'), relay)
            await ctx.add_init_script(SHIM); await ctx.add_init_script("try { localStorage.setItem('link.device', '%s'); localStorage.setItem('link.mode', 'all') } catch {}" % {'A': 'z99999999999', 'B': 'a00000000000'}[name])
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200])); await start(pg); return ctx, pg, errs
        cA, A, eA = await device('A'); cB, B, eB = await device('B')
        if _os.environ.get('LIBI_CPU_SLOW'):   # optional: a slower phone or test machine
            for c, pg_ in ((cA, A), (cB, B)): await (await c.new_cdp_session(pg_)).send('Emulation.setCPUThrottlingRate', {'rate': float(_os.environ['LIBI_CPU_SLOW'])})
        await A.set_input_files('#fileInput', FILES)
        await until(lambda: A.evaluate(f"window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).length >= {N} && !document.getElementById('loading').classList.contains('show')"), 400)
        await A.wait_for_timeout(2500)
        sizes = await A.evaluate("Object.fromEntries(window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => [a.id, a.size]))")
        ok('A: 24 models to share', len(sizes) == N, len(sizes))
        await A.evaluate("document.getElementById('setBtn').click()"); await A.wait_for_timeout(400)
        await A.evaluate("document.getElementById('linkStart').click()")
        await until(lambda: A.evaluate("!!document.querySelector('.linkhub #linkStart')"), 10); await A.evaluate("document.querySelector('.linkhub #linkStart').click()")
        await until(lambda: A.query_selector('.linkqr svg'), 10)
        url = await A.evaluate("(async () => (await window.__viewer.feature('link')).inviteUrl())()")
        await A.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Done').click()")
        await A.evaluate("document.querySelector('#dnav [data-d=lib]').click()")
        await A.evaluate("(() => { window.__sent = null; window.__sentT = setInterval(() => { const e = document.getElementById('linkIn'); if (!window.__sent && e && /Sending (your models|the files) to/.test(e.innerText)) window.__sent = e.innerText.replace(/\\s+/g, ' '); }, 100); })()")   # recorded in the page too
        await B.goto(url); await B.wait_for_timeout(1500); await B.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()")
        await until(lambda: B.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?')"), 15)
        await B.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link').click()")
        # the timeline is recorded inside the page (its own clock, every 100 ms, no storage reads), so a slow machine can't blur the order
        await B.evaluate("""(() => { const V = window.__viewer, T0 = performance.now(); window.__tl = []; const tick = () => { const L = V.lib.assets.filter(a => !/^Sample/.test(a.name)), el = document.getElementById('linkIn');
            window.__tl.push({ t: (performance.now() - T0) / 1000, n: L.length, files: L.filter(a => !a.away).length, cards: [...document.querySelectorAll('#libGrid .card')].filter(c => !/Sample/.test(c.textContent)).length,
              ui: el ? { cls: el.className, text: el.innerText.replace(/\\s+/g, ' ').slice(0, 160), skel: el.querySelectorAll('.li-card').length, bar: !!el.querySelector('.li-bar') } : null }); }; tick(); window.__tlT = setInterval(tick, 100); })()""")
        t0 = time.time(); shots = {}; sent_ui = None; done = False
        while time.time() - t0 < 120 * float(_os.environ.get('LIBI_TIME_SCALE', '1')):
            try:
                last = await B.evaluate("(() => { const t = window.__tl; return t[t.length - 1]; })()")
                if 'list' not in shots and last['ui'] and 'Bringing your library' in last['ui']['text']: shots['list'] = await B.screenshot(type='jpeg', quality=70)
                if last['files'] >= N and not last['ui']:
                    if done: break
                    done = True   # one more sample, to see the screen gone for good
            except Exception: pass
            await asyncio.sleep(0.4)
        await B.evaluate("clearInterval(window.__tlT)"); tl = await B.evaluate("window.__tl")
        sent_ui = await A.evaluate("(() => { clearInterval(window.__sentT); return window.__sent; })()")
        seen = {}
        for s in tl:
            u = s['ui'] or {}; t = s['t']
            if u and 'ui' not in seen: seen['ui'] = (t, u)
            if u and 'Bringing your library' in u.get('text', '') and 'list' not in seen: seen['list'] = (t, s)
            if u and 'Bringing the files' in u.get('text', '') and 'files' not in seen: seen['files'] = (t, s)
            if s['cards'] and 'card' not in seen: seen['card'] = (t, s)
            if s['cards'] >= N and 'cards' not in seen: seen['cards'] = (t, s)
            if s['files'] >= N and 'all' not in seen: seen['all'] = (t, s)
            if 'all' in seen and not u and 'gone' not in seen: seen['gone'] = (t, s)
        # files on the device itself, checked once at the end
        nf = await B.evaluate("(async () => { const V = window.__viewer; let n = 0; for (const a of V.lib.assets.filter(a => !/^Sample/.test(a.name))) if (await V.lt.blob(a.id)) n++; return n; })()")
        if 'all' in seen: seen['all'] = (seen['all'][0], { **seen['all'][1], 'files': nf })
        print('NOTE  timeline:', {k: round(v[0], 2) for k, v in seen.items()})
        ui = seen.get('ui')
        ok('a progress screen shows within a second of pressing Link (it used to look like nothing was happening)', ui and ui[0] < 1.5, ui)
        ok('…on an empty library it fills the screen, saying what it is doing', ui and 'big' in ui[1]['cls'] and re.search(r'Connecting to|Comparing your library|Bringing your library', ui[1]['text']), ui)
        ls = seen.get('list')
        ok('while models arrive it counts them (“3 of 24 models · pictures first”) with a progress bar and placeholder cards', ls and re.search(r'\d+ of 24 models · pictures first', ls[1]['ui']['text']) and ls[1]['ui']['bar'] and ls[1]['ui']['skel'] > 0, ls and ls[1]['ui'])
        c1, ca, al = seen.get('card'), seen.get('cards'), seen.get('all')
        ok('cards appear in the Library while the sync is still going (it used to show nothing until the end)', c1 and al and c1[0] < al[0] * 0.5, [c1 and c1[0], al and al[0]])
        ok('pictures first: all 24 cards are there before the files are', ca and ca[1]['files'] < N, ca and ca[1])
        print(f'NOTE  first card {c1 and round(c1[0], 2)} s · all cards {ca and round(ca[0], 2)} s · all files {al and round(al[0], 2)} s (80 ms round trip, 20 Mbit/s)')
        ok('all 24 cards within 8 s over an 80 ms, 20 Mbit/s connection (scaled on slow machines)', ca and ca[0] < 8 * float(_os.environ.get('LIBI_TIME_SCALE', '1')), ca and ca[0])
        fs = seen.get('files')
        ok('then it shows the files coming, in MB, and says models can already be opened', fs and re.search(r'\d+ of 24 models · [\d.]+ of [\d.]+ MB · you can open any model now', fs[1]['ui']['text']), fs and fs[1]['ui'])
        ok('every file arrives', al and al[1]['files'] == N, al and al[1])
        got = await B.evaluate("(async ids => { const out = {}; for (const id of ids) { const b = await window.__viewer.lt.blob(id); out[id] = b ? b.files.reduce((n, f) => n + (f.data.byteLength || f.data.size || 0), 0) : -1; } return out; })", list(sizes))
        ok('…complete, byte for byte the same size', all(got[k] == v for k, v in sizes.items()), [(k, got[k], v) for k, v in sizes.items() if got[k] != v][:3])
        ok('no model is left marked “on another device”', await B.evaluate("!window.__viewer.lib.assets.some(a => a.away)"))
        ok('the progress screen goes away when everything is here', 'gone' in seen, list(seen))
        ok('the sending device shows what it is doing too (“Sending … to …”, and to keep Libi open)', bool(sent_ui), sent_ui)
        sa = await status(B)
        ok('both stay connected and in step afterwards', sa and sa[0]['peers'] and sa[0]['peers'][0]['status'] == 'connected', sa)
        if _os.environ.get('LIBI_SHOT') and shots.get('list'): open(_os.environ['LIBI_SHOT'] + '_desktop.jpg', 'wb').write(shots['list'])
        ok('no page errors', not eA and not eB, eA + eB)
        # phone: the screen fits; reduced motion stops the animation
        ctx = await b.new_context(viewport={'width': 412, 'height': 860}, is_mobile=True, has_touch=True, reduced_motion='reduce')
        pg = await ctx.new_page(); await start(pg)
        await pg.evaluate("document.querySelector('#dnav [data-d=lib]').click()"); await pg.wait_for_timeout(800)
        fit = await pg.evaluate("""(async () => { const l = await window.__viewer.feature('link'); const g = document.getElementById('libGrid'); const el = document.createElement('div'); el.id = 'linkIn'; el.className = 'linkin big k-list';
            el.innerHTML = '<div class="li-top"><span class="li-spin"></span><div class="li-txt"><b>Bringing your library from Studio PC</b><span>3 of 24 models · pictures first, files next</span><div class="li-bar"><i style="width:12%"></i></div></div></div><div class="li-skel"><div class="li-card"><i></i><b></b><s></s></div><div class="li-card"><i></i><b></b><s></s></div></div>';
            g.parentElement.insertBefore(el, g); const r = el.getBoundingClientRect(); const sp = getComputedStyle(el.querySelector('.li-spin')).animationName;
            return { inside: r.left >= 0 && r.right <= innerWidth + 1, cols: getComputedStyle(el.querySelector('.li-skel')).gridTemplateColumns.split(' ').length, anim: sp }; })()""")
        if _os.environ.get('LIBI_SHOT'): await pg.screenshot(path=_os.environ['LIBI_SHOT'] + '_phone.jpg', type='jpeg', quality=70)
        ok('on a phone the screen fits, with placeholder cards two across', fit['inside'] and fit['cols'] == 2, fit)
        ok('with reduced motion the spinner and shimmer stand still', fit['anim'] == 'none', fit)
        await b.close()
    n = sum(CHECKS); print(f"\nlinkspeed: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
