"""v14.15 (Phase 4 · Part 3) Linked devices on networks that block direct connections: the library, edits both ways and
reconnection all go through Libi's relay, encrypted by the devices (the relay sees no file contents)."""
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
import asyncio, sys, json, re, os, tempfile
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
URL = 'http://localhost:8765/'
TMP = tempfile.mkdtemp(prefix='libi-rl-')
# ---- a stand-in for Libi's relay (same behaviour as relay/src/index.js), played by the test ----
ROOMS, SEEN, GATE, DATA, FRAMES = {}, [], {'open': True}, [], []
async def relay(ws):
    m = re.match(r'^wss://[^/]+/v1/room/([a-f0-9]{64})$', ws.url)
    if not m or not GATE['open']: await ws.close(code=1008); return
    room = ROOMS.setdefault(m.group(1), [])
    if len(room) >= 8: await ws.close(code=1008); return
    for o in list(room):
        try: o.send('{"relay":"join"}')
        except Exception: pass
    room.append(ws)
    def on_msg(msg):
        if isinstance(msg, str):
            if len(msg) > 65536: return
            SEEN.append((m.group(1), msg))
        elif len(msg) > 1048576 + 256: return
        else:
            DATA.append(len(msg))
            if len(FRAMES) < 400: FRAMES.append(bytes(msg))
        for o in list(room):
            if o is not ws:
                try: o.send(msg)
                except Exception: pass
    def on_close(code, reason):
        if ws in room: room.remove(ws)
        for o in list(room):
            try: o.send('{"relay":"leave"}')
            except Exception: pass
    ws.on_message(on_msg); ws.on_close(on_close)


def big_obj(path, n=150):   # a ~3 MB model, so transfers take long enough to show progress
    with open(path, 'w') as f:
        for y in range(n + 1):
            for x in range(n + 1): f.write(f'v {x * 0.01:.4f} {((x * 7 + y * 13) % 17) * 0.001:.4f} {y * 0.01:.4f}\n')
        for y in range(n):
            for x in range(n):
                a = y * (n + 1) + x + 1; f.write(f'f {a} {a + 1} {a + n + 2}\nf {a} {a + n + 2} {a + n + 1}\n')
async def start(pg, url=URL + '?v=rl'):
    await pg.goto(url); await pg.wait_for_timeout(1200)
    await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
async def until(fn, secs=40, step=400):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
async def peers(pg): return await pg.evaluate("(async () => { const api = await window.__viewer.feature('link'); return api.status().flatMap(l => l.peers); })()")
async def line(pg): return await pg.evaluate("(async () => { const api = await window.__viewer.feature('link'); const b = document.createElement('div'); document.body.append(b); api.panel(b); const t = [...b.querySelectorAll('.linkst')].map(x => x.textContent).join(' | '); b.remove(); return t; })()")

async def main():
    big = os.path.join(TMP, 'Terrain.obj'); big_obj(big); size_big = os.path.getsize(big); glb = open(FIX + 'bad/duck.glb', 'rb').read()
    async with async_playwright() as p:
        # direct connections impossible (no UDP), like a strict mobile or office network
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'])
        cA = await b.new_context(viewport={'width': 1366, 'height': 800}); await cA.route_web_socket(re.compile(r'^wss://'), relay)
        A = await cA.new_page(); eA = []; A.on('pageerror', lambda e: eA.append(str(e)[:200])); await start(A)
        await import_and_wait(A, [FIX + 'bad/duck.glb']); await import_and_wait(A, [big]); await A.wait_for_timeout(1000)
        la = await A.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => ({ id: a.id, name: a.name }))")
        duck = next(a['id'] for a in la if 'duck' in a['name'].lower()); terr = next(a['id'] for a in la if 'Terrain' in a['name'])
        url = await A.evaluate("(async () => { const api = await window.__viewer.feature('link'); api.invite(); for (let i = 0; i < 40 && !api.inviteUrl(); i++) await new Promise(r => setTimeout(r, 100)); return api.inviteUrl(); })()")
        cB = await b.new_context(viewport={'width': 1280, 'height': 800}); await cB.route_web_socket(re.compile(r'^wss://'), relay)
        B = await cB.new_page(); eB = []; B.on('pageerror', lambda e: eB.append(str(e)[:200]))
        await B.goto(url); await B.wait_for_timeout(1500); await B.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()")
        await until(lambda: B.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?')"), 15)
        await B.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link').click()")
        got = await until(lambda: B.evaluate("(async id => { const b = await window.__viewer.lt.blob(id); return b ? b.files[0].data.byteLength : 0; })(" + json.dumps(terr) + ")"), 120)
        ok('with direct connections blocked, the library still comes across (through the relay)', got == size_big, (got, size_big))
        d = await B.evaluate("(async id => { const b = await window.__viewer.lt.blob(id); return b ? b.files[0].data.byteLength : 0; })(" + json.dumps(duck) + ")")
        ok('…every model, complete', d == len(glb), (d, len(glb)))
        ok('the relay carried the data in frames of at most 1 MB', DATA and max(DATA) <= 1048576 + 256, (len(DATA), max(DATA) if DATA else 0))
        blob = b''.join(FRAMES)
        ok('the relay could not read the models (no file contents in any frame)', DATA and glb[:4] not in blob and b'glTF' not in blob and b'\nv 0.' not in blob and b'Terrain' not in blob, len(blob))
        t = await line(B)
        ok('the Devices window says it is going through Libi\'s relay', "through Libi's relay" in t, t)

        # changes travel both ways over the relay
        await A.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.tags = ['relayed']; return window.__viewer.lt.put(a); })(" + json.dumps(duck) + ")")
        r = await until(lambda: B.evaluate("(id => (window.__viewer.lib.assets.find(x => x.id === id).tags || []).includes('relayed'))(" + json.dumps(duck) + ")"), 30)
        ok('an edit on one device reaches the other over the relay', r)
        await B.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); a.name = 'Duck via relay'; return window.__viewer.lt.put(a); })(" + json.dumps(duck) + ")")
        r = await until(lambda: A.evaluate("(id => window.__viewer.lib.assets.find(x => x.id === id).name === 'Duck via relay')(" + json.dumps(duck) + ")"), 30)
        ok('…and back', r)

        # when one closes, the other notices quickly. (The real relay announces a leaving device; the stand-in can't see the
        # page close because of a Playwright quirk, so the test announces it, as the relay would.)
        room = [k for k, v in ROOMS.items() if v][0]; n_before = len(ROOMS[room])
        await A.close(); await asyncio.sleep(0.5)
        for o in list(ROOMS[room]):
            try: o.send('{"relay":"leave"}')
            except Exception: pass
        r = await until(lambda: B.evaluate("(async () => (await window.__viewer.feature('link')).status().every(l => l.peers.every(p => p.status !== 'connected' && p.status !== 'syncing')))()"), 25)
        ok('when the other device closes Libi, this one notices within seconds', r)
        A = await cA.new_page(); A.on('pageerror', lambda e: eA.append(str(e)[:200])); await start(A)
        r = await until(lambda: B.evaluate("(async () => (await window.__viewer.feature('link')).status().some(l => l.peers.some(p => p.status === 'connected')))()"), 60)
        ok('…and reconnects through the relay when it comes back', r)
        ok('no page errors', not eA and not eB, eA + eB)
        await b.close()
    n = sum(CHECKS); print(f"\nrelayed: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
