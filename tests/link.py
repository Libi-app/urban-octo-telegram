"""v14.12 (Phase 4) Linked devices: a computer shows a QR code, a phone opens it, and the two keep each other's library in step —
sending, receiving, edits both ways, collections, deletions, changes made apart, forged notes, unlinking. The relay is played by the test."""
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
import asyncio, sys, json, re, time
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
RELAY = open(ROOT_DIR + '/relay/RELAY_URL').read().strip()
URL = 'http://localhost:8765/'

# ---- a stand-in for Libi's relay (same behaviour as relay/src/index.js), played by the test ----
ROOMS, SEEN, GATE, DATA = {}, [], {'open': True, 'drop': 0}, []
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
            if GATE['drop'] > 0 and len(msg) > 900: GATE['drop'] -= 1; return   # a connection offer lost on the way (the other device never sees it)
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

async def start(pg, url=URL + '?v=lk'):
    await pg.goto(url); await pg.wait_for_timeout(1200)
    await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
async def assets(pg):
    return await pg.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => ({ id: a.id, name: a.name, tags: a.tags || [], col: a.collectionIds || [] }))")
async def edit(pg, aid, js):
    await pg.evaluate("([id, js]) => { const a = window.__viewer.lib.assets.find(x => x.id === id); (new Function('a', js))(a); return window.__viewer.lt.put(a); }", [aid, js])
async def until(fn, secs=40, step=500):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
async def status(pg): return await pg.evaluate("(async () => (await window.__viewer.feature('link')).status())()")
def loaded_js(): return "performance.getEntriesByType('resource').some(r => /features\\/link\\.js/.test(r.name))"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'])
        async def device(name, ua=None, vp=(1366, 800)):
            ctx = await b.new_context(viewport={'width': vp[0], 'height': vp[1]}, **({'user_agent': ua} if ua else {}))
            await ctx.route_web_socket(re.compile(r'^wss://'), relay)
            await ctx.add_init_script("try { localStorage.setItem('link.device', '%s') } catch {}" % {'A': 'z99999999999', 'B': 'a00000000000'}.get(name, 'm55555555555'))
            errs = []; pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await start(pg); return ctx, pg, errs
        cA, A, eA = await device('A')
        cB, B, eB = await device('B', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36', (412, 860))

        ok('nothing about linking is loaded until it is used', not await A.evaluate(loaded_js()) and not await B.evaluate(loaded_js()))
        await A.evaluate("document.getElementById('setBtn').click()"); await A.wait_for_timeout(500)
        ui = await A.evaluate("(() => ({ box: !!document.getElementById('linkBox'), btn: !!document.getElementById('linkStart'), heads: [...document.querySelectorAll('.modal h3')].map(x => x.textContent), syncGone: !document.getElementById('syncBox') }))()")
        ok('Settings → Library shows Linked devices (and the Sync folder is gone)', ui['box'] and ui['btn'] and ui['syncGone'] and 'Data & privacy' in ui['heads'], ui)
        ok('opening Settings does not load it either', not await A.evaluate(loaded_js()))
        await A.keyboard.press('Escape'); await A.wait_for_timeout(300)

        await import_and_wait(A, [FIX + 'bad/duck.glb']); await A.wait_for_timeout(1200)
        la = await assets(A); did = la[0]['id'] if la else ''
        ok('A: a model to share', len(la) == 1, la)

        # A shows the code
        await A.evaluate("document.getElementById('setBtn').click()"); await A.wait_for_timeout(400)
        await A.evaluate("document.getElementById('linkStart').click()")   # Settings → Link a phone or computer… opens Devices
        await until(lambda: A.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Your devices') && !!document.querySelector('.linkhub #linkStart')"), 10)
        await A.evaluate("document.querySelector('.linkhub #linkStart').click()")   # → Show a code
        svg = await until(lambda: A.query_selector('.linkqr svg'), 10)
        ok('Link a phone or computer shows a QR code', svg is not None)
        url = await A.evaluate("(async () => (await window.__viewer.feature('link')).inviteUrl())()")
        ok('the code is a Libi address with the secret after "#"', bool(url) and url.startswith(URL) and re.search(r'#link=[A-Za-z0-9_-]{43}&n=', url or ''), url)
        if svg:
            await svg.screenshot(path='/tmp/libi-link-qr.png')
            import cv2
            img = cv2.imread('/tmp/libi-link-qr.png', 0); t1 = cv2.QRCodeDetector().detectAndDecode(img)[0]; t2 = cv2.QRCodeDetectorAruco().detectAndDecode(img)[0]
            ok('the QR code on screen reads back as that address', t1 == url or t2 == url, (t1, t2))

        # closing the dialog with Done leaves the code working, without errors (v14.12.1: a timer kept updating the closed dialog)
        await A.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Done').click()")
        await A.wait_for_timeout(16500 / _TS)
        errs = await A.evaluate("window.__viewer.errs().filter(e => /link/.test(JSON.stringify(e)))")
        ok('closing the code dialog keeps the code working, with no errors', not errs and await A.evaluate("(async () => !!(await window.__viewer.feature('link')).inviteUrl())()"), errs)
        # B "scans" it: opens the address, confirms
        await B.goto(url); await B.wait_for_timeout(1500)
        await B.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()")
        dlg = await until(lambda: B.evaluate("(() => { const h = [...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?'); return h ? h.closest('.modal').innerText : '' })()"), 15)
        ok('the phone asks before linking, naming the other device', bool(dlg) and '“Linux computer”' in dlg, dlg)
        ok('the secret is removed from the address bar', '#link' not in B.url, B.url)
        await B.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link').click()")
        got = await until(lambda: B.evaluate("(async id => { const a = window.__viewer.lib.assets.find(x => x.id === id); if (!a) return null; const bl = await window.__viewer.lt.blob(id), th = await window.__viewer.lt.thumbs(id); return [bl && bl.files[0].data.byteLength, !!(th && th.hero)]; })(" + json.dumps(did) + ")"), 60)
        size = len(open(FIX + 'bad/duck.glb', 'rb').read())
        ok('the phone receives the model, its file complete and its pictures', got and got[0] == size and got[1], got)
        sa = await status(A); sb = await status(B)
        ok('both list each other as connected', sa and sa[0]['saved'] and sa[0]['peers'] and sb[0]['peers'] and sb[0]['peers'][0]['name'] != '', (sa, sb))
        ok('the phone is named from its browser', any(p['name'] == 'Android phone' for l in sa for p in l['peers']), sa)
        txt = ' '.join(m for _, m in SEEN)
        ok('when a direct connection works, no model data goes through the relay', not DATA, len(DATA))
        ok('the relay only ever saw encrypted notes (no names, no connection details)', SEEN and not re.search(r'duck|v=0|candidate|fingerprint|hello|offer|Android', txt), txt[:120])

        # changes travel on their own, both ways
        await edit(A, did, "a.tags = ['fromA']")
        r = await until(lambda: B.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); return a && (a.tags || []).includes('fromA'); })(" + json.dumps(did) + ")"), 25)
        ok('an edit on the computer reaches the phone by itself', r)
        await edit(B, did, "a.name = 'Duck from phone'")
        r = await until(lambda: A.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); return a && a.name === 'Duck from phone'; })(" + json.dumps(did) + ")"), 25)
        ok('an edit on the phone reaches the computer', r)
        await B.evaluate("window.__viewer.lt.putCol({ id: 'colphone1', name: 'Phone set', createdAt: Date.now() })"); await edit(B, did, "a.collectionIds = ['colphone1']")
        r = await until(lambda: A.evaluate("(id => window.__viewer.lt.cols().some(c => c.name === 'Phone set') && window.__viewer.lib.assets.find(x => x.id === id).collectionIds.includes('colphone1'))(" + json.dumps(did) + ")"), 25)
        ok('a collection made on the phone reaches the computer', r)
        # v14.16: a new version made on the computer reaches the phone with its new file
        await import_and_wait(A, [FIX + 'bad/Stork.glb']); await A.wait_for_timeout(600)
        sk = await A.evaluate("window.__viewer.lib.assets.find(a => a.mainName === 'Stork.glb').id")
        await A.evaluate("([t, n]) => window.__viewer.feature('versions').then(api => api.fold(t, n))", [did, sk])
        stork = len(open(FIX + 'bad/Stork.glb', 'rb').read())
        r = await until(lambda: B.evaluate("(async id => { const a = window.__viewer.lib.assets.find(x => x.id === id); const b = await window.__viewer.lt.blob(id); return a && a.version === 2 && b && b.files[0].data.byteLength === " + str(stork) + "; })(" + json.dumps(did) + ")"), 40)
        ok('a new version made on the computer reaches the phone with its new file', r)
        ok('…and the temporary import never reaches the phone as a separate model', not await B.evaluate("window.__viewer.lib.assets.some(a => a.mainName === 'Stork.glb' && a.id !== " + json.dumps(did) + ")"))
        st0 = (await status(A))[0]['peers'][0]['stats']
        await edit(A, did, "a.openCount = (a.openCount || 0) + 3")
        await asyncio.sleep(6); st1 = (await status(A))[0]['peers'][0]['stats']
        ok('opening a model is not sent as an edit', not (st1 or {}).get('sent'), st1)

        # a second model, sent later; then deleted on the phone (v14.53: the identical file again is not added twice, so a copy under another name)
        import tempfile, shutil
        s2 = _os.path.join(tempfile.mkdtemp(), 'Stork second.glb'); shutil.copy(FIX + 'bad/Stork.glb', s2)
        await import_and_wait(A, [s2]); await A.wait_for_timeout(800)
        sid = next(a['id'] for a in await assets(A) if a['id'] != did)
        r = await until(lambda: B.evaluate("(id => !!window.__viewer.lib.assets.find(x => x.id === id))(" + json.dumps(sid) + ")"), 40)
        ok('a model imported later on the computer arrives on the phone', r)
        await B.evaluate("window.__viewer.lt.remove([" + json.dumps(sid) + "])")
        r = await until(lambda: A.evaluate("(id => !window.__viewer.lib.assets.find(x => x.id === id))(" + json.dumps(sid) + ")"), 25)
        ok('deleting on the phone deletes on the computer', r)

        # apart: both change the same model, then meet again
        GATE['open'] = False
        await B.close(); B = await cB.new_page(); B.on('pageerror', lambda e: eB.append(str(e)[:200])); await start(B)
        await edit(A, did, "a.tags = [...a.tags, 'apartA']; a.name = 'Name on computer'"); await edit(B, did, "a.tags = [...a.tags, 'apartB']; a.name = 'Name on phone'")
        GATE['open'] = True; GATE['drop'] = 2   # and the first offers after reconnecting get lost
        r = await until(lambda: A.evaluate("(id => { const a = window.__viewer.lib.assets.find(x => x.id === id); return a.tags.includes('apartB') && a.tags.includes('apartA'); })(" + json.dumps(did) + ")"), 150)  # 150 s: also covers a lost sync message, which Libi notices after 60 s of silence and reconnects (v14.19)  # two lost offers cost two 12 s waits plus the 3 s and 8 s retries, so a busy machine needs more than 60 s
        da = next(a for a in await assets(A) if a['id'] == did); db_ = next(a for a in await assets(B) if a['id'] == did)
        if not r:   # say what each side thought, so a failure can be read
            for nm, pg_ in (('computer', A), ('phone', B)):
                try: print('  state on the ' + nm + ':', json.dumps(await status(pg_))[:900])
                except Exception as ex: print('  state on the ' + nm + ': unreadable', ex)
            print('  relay gate:', GATE)
        ok('after reopening, the phone reconnects by itself', r)
        ok('a change on both while apart ends the same on both, tags from each kept', da['name'] == db_['name'] and {'apartA', 'apartB'} <= set(da['tags']) and set(da['tags']) == set(db_['tags']), (da, db_))

        # outsiders
        SEEN_N = len(SEEN); room = list(ROOMS.keys())[0]
        for o in list(ROOMS[room]):
            o.send('{"v":1,"iv":"AAAAAAAAAAAAAAAA","c":"bm90IGEgcmVhbCBub3Rl"}'); o.send('not json')
            for _, old in SEEN[:SEEN_N]: o.send(old)   # every earlier note again, offers and answers included
        await asyncio.sleep(2)
        sa_ = await status(A); sb_ = await status(B)
        good = not eA and not eB and all(p_['status'] in ('connected', 'syncing') for l in sa_ for p_ in l['peers'])
        if not good:   # tell us what happened (GitHub's Edge run)
            print('   A:', json.dumps(sa_)[:600]); print('   B:', json.dumps(sb_)[:600])
            print('   A errs:', json.dumps(await A.evaluate("window.__viewer.errs().slice(-5)"))[:600]); print('   B errs:', json.dumps(await B.evaluate("window.__viewer.errs().slice(-5)"))[:600])
        ok('forged, broken and replayed notes are ignored', good, (eA, eB))
        # a code that is no longer shown is useless, even to someone who kept the address
        await A.evaluate("(async () => { (await window.__viewer.feature('link')).endInvite(); document.querySelectorAll('.modal .macts .btn').forEach(b => b.textContent === 'Done' && b.click()); })()")
        cC, C, eC = await device('C')
        await C.goto(url); await C.wait_for_timeout(1500); await C.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()")
        await until(lambda: C.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?')"), 10)
        await C.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link').click()")
        await asyncio.sleep(8)
        sa = await status(A); sc = await status(C)
        ok('an old code no longer lets a device in', all(p_['name'] != 'Linux computer' for l in sa for p_ in l['peers']) and all(not l['peers'] for l in sc) and not await C.evaluate("window.__viewer.lib.assets.some(a => /duck|Duck|Name/.test(a.name))"), (sa, sc))
        await cC.close()
        # unlink from the computer
        sa = await status(A); bdev = next(p_['dev'] for p_ in sa[0]['peers'] if p_['name'] == 'Android phone')
        await A.evaluate("([room, dev]) => { window.__viewer.feature('link').then(api => api.unlink(room, dev)); return null; }", [sa[0]['room'], bdev])
        await until(lambda: A.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Unlink device?')"), 5)
        await A.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Unlink').click()")
        r = await until(lambda: B.evaluate("(async () => (await window.__viewer.feature('link')).status().length === 0 && !localStorage.getItem('link.n'))()"), 15)
        ok('unlinking on the computer unlinks the phone too; models stay on both', r and len(await assets(B)) >= 1, await assets(B))
        ok('no page errors', not eA and not eB, eA + eB)
        await b.close()
    n = sum(CHECKS); print(f"\nlink: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
