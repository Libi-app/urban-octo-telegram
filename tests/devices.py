"""v14.14 (Phase 4 · Part 2) Living with linked devices: a phone gets pictures and details first and brings a model's files when it's
opened (with progress), the Devices button shows when it's busy, devices can be renamed, a closed computer is explained, and
"Keep all models here" brings the rest."""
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
TMP = tempfile.mkdtemp(prefix='libi-dev-')
# ---- a stand-in for Libi's relay (same behaviour as relay/src/index.js), played by the test ----
ROOMS, SEEN, GATE, DATA = {}, [], {'open': True}, []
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
        else: DATA.append(len(msg))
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
async def start(pg, url=URL + '?v=dv'):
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
async def assets(pg): return await pg.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => ({ id: a.id, name: a.name, away: a.away || null }))")
async def has_files(pg, aid): return await pg.evaluate("(async id => !!(await window.__viewer.lt.blob(id)))(" + json.dumps(aid) + ")")
async def status(pg): return await pg.evaluate("(async () => (await window.__viewer.feature('link')).status())()")
WATCH = """(() => { window.__busySeen = false; window.__loadTexts = new Set(); new MutationObserver(() => { const b = document.getElementById('devBtn'); if (b && b.classList.contains('linkbusy')) window.__busySeen = true;
  for (const el of document.querySelectorAll('#loadMsg, .loading, #loading, [role=progressbar], .ldmsg')) if (el.textContent) window.__loadTexts.add(el.textContent.trim()); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); })()"""

async def main():
    big = os.path.join(TMP, 'Terrain.obj'); big_obj(big)
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'])
        cA = await b.new_context(viewport={'width': 1366, 'height': 800}); await cA.route_web_socket(re.compile(r'^wss://'), relay)
        A = await cA.new_page(); eA = []; A.on('pageerror', lambda e: eA.append(str(e)[:200])); await start(A)
        await import_and_wait(A, [FIX + 'bad/duck.glb']); await import_and_wait(A, [big]); await A.wait_for_timeout(1200)
        la = await assets(A); duck = next(a['id'] for a in la if 'duck' in a['name'].lower()); terr = next(a['id'] for a in la if 'Terrain' in a['name'])
        ok('the computer has two models, one of them large', len(la) == 2, [a['name'] for a in la])
        api_mode = await A.evaluate("(async () => (await window.__viewer.feature('link')).mode())()")
        ok('a computer keeps all models by default', api_mode == 'all', api_mode)
        url = await A.evaluate("(async () => { const api = await window.__viewer.feature('link'); api.invite(); for (let i = 0; i < 40 && !api.inviteUrl(); i++) await new Promise(r => setTimeout(r, 100)); return api.inviteUrl(); })()")
        await A.evaluate(WATCH)

        cB = await b.new_context(viewport={'width': 412, 'height': 860}, screen={'width': 412, 'height': 860}, is_mobile=True, has_touch=True, user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36')
        await cB.route_web_socket(re.compile(r'^wss://'), relay)
        B = await cB.new_page(); eB = []; B.on('pageerror', lambda e: eB.append(str(e)[:200]))
        await B.goto(url); await B.wait_for_timeout(1500); await B.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()")
        await until(lambda: B.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?')"), 15)
        await B.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link').click()")
        await B.evaluate(WATCH)
        got = await until(lambda: B.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name) && a.away).length === 2"), 60)
        ok('the phone gets both models as pictures and details, marked as being on the computer', got, await assets(B))
        ok('…without their files (space saved)', not await has_files(B, duck) and not await has_files(B, terr))
        ok('…with their pictures', await B.evaluate("(async id => { const t = await window.__viewer.lt.thumbs(id); return !!(t && t.hero); })(" + json.dumps(terr) + ")"))
        mode = await B.evaluate("(async () => (await window.__viewer.feature('link')).mode())()")
        ok('a phone brings models when opened by default', mode == 'opened', mode)
        await B.evaluate("document.querySelector('[data-d=lib]') && document.querySelector('[data-d=lib]').click(); window.__viewer && 0"); await B.wait_for_timeout(800)
        badge = await B.evaluate("[...document.querySelectorAll('.awayb')].map(x => x.textContent)")
        ok('the library shows which device has the files', len(badge) == 2 and all('Linux computer' in t for t in badge), badge)

        # opening one brings it over, with progress
        await B.evaluate("window.__viewer.openAsset(" + json.dumps(terr) + ")")
        r = await until(lambda: has_files(B, terr), 60)
        texts = await B.evaluate("[...window.__loadTexts]")
        ok('opening it brings its files from the computer', r)
        ok('…showing how far along it is', any('Bringing Terrain' in t and 'MB' in t for t in texts), texts[:4])
        ok('…and the "on the computer" mark goes', await B.evaluate("(id => !window.__viewer.lib.assets.find(a => a.id === id).away)(" + json.dumps(terr) + ")"))
        sub = await until(lambda: B.evaluate("(() => { const t = (document.getElementById('subtitle') || {}).textContent || ''; return /Terrain/.test(t) ? t : ''; })()"), 30)
        ok('…and the model opens', bool(sub), sub)
        ok('the Devices button showed it was busy', await B.evaluate("window.__busySeen") or await A.evaluate("window.__busySeen"))

        # rename
        await B.evaluate("(async () => { const api = await window.__viewer.feature('link'); api.hub(); })()")
        await until(lambda: B.evaluate("!!document.getElementById('linkRename')"), 10)
        await B.evaluate("document.getElementById('linkRename').click()")
        await until(lambda: B.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Name this device')"), 10)
        await B.evaluate("(() => { const i = [...document.querySelectorAll('.modal input[type=text]')].pop(); i.value = 'My Pixel'; [...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Save').click(); })()")
        r = await until(lambda: A.evaluate("(async () => (await window.__viewer.feature('link')).status().some(l => l.peers.some(p => p.name === 'My Pixel')))()"), 15)
        ok('renaming the phone shows the new name on the computer', r)
        ok('…and on the phone itself', await B.evaluate("(document.getElementById('linkMyName') || {}).textContent === 'My Pixel'"))
        await B.keyboard.press('Escape'); await B.keyboard.press('Escape')

        # computer away: opening a model that is only a picture explains what to do
        await A.close()
        await until(lambda: B.evaluate("(async () => (await window.__viewer.feature('link')).status().every(l => l.peers.every(p => p.status !== 'connected' && p.status !== 'syncing')))()"), 30)
        await B.evaluate("window.__viewer.openAsset(" + json.dumps(duck) + ")")
        msg = await until(lambda: B.evaluate("(() => { const t = [...document.querySelectorAll('.toast')].map(x => x.textContent).join(' | '); return /files are on/.test(t) ? t : ''; })()"), 20)
        ok('with the computer closed, opening a picture-only model says where its files are and what to do', bool(msg) and 'Open Libi there' in msg, msg)

        # back again; switching the phone to keep everything brings the rest
        A = await cA.new_page(); A.on('pageerror', lambda e: eA.append(str(e)[:200])); await start(A)
        await until(lambda: B.evaluate("(async () => (await window.__viewer.feature('link')).status().some(l => l.peers.some(p => p.status === 'connected')))()"), 40)
        await B.evaluate("(async () => (await window.__viewer.feature('link')).setMode('all'))()")
        r = await until(lambda: has_files(B, duck), 40)
        if not r: json.dump({'b': await status(B), 'a': await status(A), 'assets': await B.evaluate("window.__viewer.lib.assets.map(a => [a.name, a.away || ''])"), 'errs': await B.evaluate("window.__viewer.errs()")}, open('/tmp/devfail.json', 'w'), indent=1)
        ok('switching the phone to "Keep all models here" brings the remaining files', r and await B.evaluate("window.__viewer.lib.assets.every(a => !a.away)"), (await B.evaluate("window.__viewer.errs().slice(-3)"), await status(B), await B.evaluate("window.__viewer.lib.assets.map(a => [a.name, a.away || ''])")))
        ok('the computer\'s own models were never marked as away', await A.evaluate("window.__viewer.lib.assets.every(a => !a.away)"))
        ok('no page errors', not eA and not eB, eA + eB)
        await b.close()
    n = sum(CHECKS); print(f"\ndevices: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
