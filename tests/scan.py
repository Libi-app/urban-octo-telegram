"""v14.13 Scan a code: Libi's own QR reader on hard camera-like pictures, then a phone scanning a computer's code with the
camera inside Libi (a filmed code fed in as the fake camera), a code from another website, a camera that isn't allowed,
and getting the code back after Done."""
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
import asyncio, sys, json, re, os, subprocess, tempfile
import numpy as np, cv2
from playwright.async_api import async_playwright
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
URL = 'http://localhost:8765/'
TMP = tempfile.mkdtemp(prefix='libi-scan-')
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


def codes(texts):
    out = os.path.join(TMP, 'codes.json'); subprocess.run(['node', ROOT_DIR + '/tests/tools/qr_codes.mjs', out, *texts], check=True, capture_output=True)
    return json.load(open(out))
def film(rows, path, frames=60):
    """a fake camera: the code held up in front of the camera, moving a little, for the browser's fake capture device"""
    M = np.array([[1 if ch == '1' else 0 for ch in r] for r in rows], np.uint8); n = M.shape[0]; px = 8; q = 4
    img = np.full(((n + 2 * q) * px,) * 2, 255, np.uint8); img[q * px:(q + n) * px, q * px:(q + n) * px] = np.kron(1 - M, np.ones((px, px), np.uint8)) * 255
    W, H = 640, 480; s = img.shape[0]
    with open(path, 'wb') as f:
        f.write(f'YUV4MPEG2 W{W} H{H} F15:1 Ip A1:1 C420jpeg\n'.encode())
        for k in range(frames):
            a = np.radians(8 * np.sin(k / 9)); side = 330 + 12 * np.sin(k / 7); cx, cy = W / 2 + 15 * np.sin(k / 5), H / 2 + 10 * np.cos(k / 6); t = 0.08 * np.sin(k / 11)
            pts = [[cx + side / 2 * u * (1 + t * v) * np.cos(a) - side / 2 * v * np.sin(a), cy + side / 2 * u * (1 + t * v) * np.sin(a) + side / 2 * v * np.cos(a)] for u, v in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
            Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [s, 0], [s, s], [0, s]]), np.float32(pts))
            fr = cv2.warpPerspective(img, Hm, (W, H), borderValue=90).astype(np.float32) * np.linspace(0.75, 1.0, W)[None, :]
            fr = np.clip(fr + np.random.normal(0, 4, fr.shape), 0, 255).astype(np.uint8)
            f.write(b'FRAME\n' + fr.tobytes() + bytes([128]) * (W * H // 2))

async def start(pg, url=URL + '?v=sc'):
    await pg.goto(url); await pg.wait_for_timeout(1200)
    await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
async def until(fn, secs=40, step=500):
    for _ in range(int(secs * 1000 / step)):
        try:
            r = await fn()
            if r: return r
        except Exception: pass
        await asyncio.sleep(step / 1000)
    return None
def loaded_js(): return "performance.getEntriesByType('resource').some(r => /features\\/link\\.js/.test(r.name))"
ARGS = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns']

async def main():
    # --- 1. the reader alone: camera-like pictures of Libi's codes (turned, tilted, dim, blurred, noisy, compressed)
    subprocess.run(['node', ROOT_DIR + '/tests/tools/qr_codes.mjs', os.path.join(TMP, 'm.json')], check=True, capture_output=True)
    subprocess.run([sys.executable, '-I', ROOT_DIR + '/tests/tools/qr_pictures.py', TMP], check=True, capture_output=True)
    r = json.loads(subprocess.run(['node', ROOT_DIR + '/tests/tools/qr_read.mjs', TMP], check=True, capture_output=True, text=True).stdout.strip().splitlines()[-1])
    ok('the reader never returns the wrong text', r['wrong'] == 0, r)
    ok('the reader reads at least 85% of single hard pictures', r['ok'] >= 0.85 * r['n'], r)
    ok('one picture takes under 60 ms (average under 15 ms)', r['worstMs'] < 60 and r['avgMs'] < 15, r)

    async with async_playwright() as p:
        # --- 2. a computer shows a code
        b1 = await p.chromium.launch(channel=CHANNEL, args=ARGS)
        cA = await b1.new_context(viewport={'width': 1366, 'height': 800}); await cA.route_web_socket(re.compile(r'^wss://'), relay)
        A = await cA.new_page(); eA = []; A.on('pageerror', lambda e: eA.append(str(e)[:200])); await start(A)
        ok('the library has a Devices button, and nothing about linking loads until it is used', await A.evaluate("!!document.getElementById('devBtn')") and not await A.evaluate(loaded_js()))
        await import_and_wait(A, [FIX + 'bad/duck.glb']); await A.wait_for_timeout(1000)
        await A.evaluate("document.getElementById('devBtn').click()")
        hub = await until(lambda: A.evaluate("(() => { const m = [...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Your devices'); return m ? [!!document.getElementById('linkStart'), !!document.getElementById('linkScan')] : null; })()"), 10)
        ok('Devices offers Show a code and Scan a code', hub and all(hub), hub)
        await A.evaluate("document.getElementById('linkStart').click()")
        await until(lambda: A.query_selector('.linkqr svg'), 10)
        url = await A.evaluate("(async () => (await window.__viewer.feature('link')).inviteUrl())()")
        await A.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Done').click()"); await A.wait_for_timeout(600)
        toast = await A.evaluate("[...document.querySelectorAll('.toast, [role=status]')].map(x => x.textContent).join(' | ')")
        ok('after Done, Libi says the code is still active and where to find it', 'stays active' in toast and 'Devices' in toast, toast)
        await A.evaluate("document.getElementById('devBtn').click()")
        row = await until(lambda: A.evaluate("!!document.getElementById('linkShowCode')"), 10)
        ok('Devices shows the active code with Show code', row)
        await A.evaluate("document.getElementById('linkShowCode').click()"); await until(lambda: A.query_selector('.linkqr svg'), 10)
        again = await A.evaluate("(async () => (await window.__viewer.feature('link')).inviteUrl())()")
        ok('Show code brings back the same code', again == url, (url[-20:], again[-20:]))
        shot = os.path.join(TMP, 'shown.png'); await (await A.query_selector('.linkqr svg')).screenshot(path=shot)
        g = cv2.imread(shot, 0); cv2.imwrite(shot + '.pgm', g)
        js = "import('" + ROOT_DIR + "/core/qrread.js').then(m => { const fs = require('fs'); const b = fs.readFileSync(process.argv[1]), h = b.toString('latin1', 0, 30).split(/\\s+/), w = +h[1], hh = +h[2]; console.log(JSON.stringify(m.qrRead(new Uint8Array(b.buffer, b.byteOffset + b.length - w * hh, w * hh), w, hh))); })"
        back = subprocess.run(['node', '-e', js, shot + '.pgm'], capture_output=True, text=True).stdout.strip()
        ok('the code on screen reads back with Libi\'s own reader', back and json.loads(back) == url, back[:80])
        await A.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Done').click()")

        # --- 3. a phone scans it with the camera inside Libi
        vid = os.path.join(TMP, 'cam.y4m'); film(codes([url])[0]['rows'], vid)
        b2 = await p.chromium.launch(channel=CHANNEL, args=ARGS + ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={vid}'])
        cB = await b2.new_context(viewport={'width': 412, 'height': 860}, has_touch=True, is_mobile=True, user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36')
        await cB.route_web_socket(re.compile(r'^wss://'), relay)
        B = await cB.new_page(); eB = []; B.on('pageerror', lambda e: eB.append(str(e)[:200])); await start(B)
        ok('this browser has no built-in QR reader, so Libi\'s own reader does the work', not await B.evaluate("'BarcodeDetector' in window"))
        await B.evaluate("document.getElementById('devBtn').click()")
        first = await until(lambda: B.evaluate("(() => { const b = document.querySelector('.linkhub .row .btn.primary'); return b ? b.textContent : ''; })()"), 10)
        ok('on a phone, Scan a code is the main button', first == 'Scan a code', first)
        await B.evaluate("document.getElementById('linkScan').click()")
        dlg = await until(lambda: B.evaluate("(() => { const h = [...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?'); return h ? h.closest('.modal').innerText : ''; })()"), 30)
        ok('pointing the camera at the code finds it and asks to link, naming the computer', bool(dlg or await B.evaluate("(document.getElementById('scanMsg') || {}).textContent || 'no scanner'")) and 'Linux computer' in dlg, dlg or await B.evaluate("(document.getElementById('scanMsg') || {}).textContent || 'no scanner'"))
        ok('the camera is switched off again', await B.evaluate("![...document.querySelectorAll('video')].some(v => v.srcObject)"))
        await B.evaluate("([...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Link') || { click() {} }).click()")
        did = (await A.evaluate("window.__viewer.lib.assets.filter(a => !/^Sample/.test(a.name)).map(a => a.id)"))[0]
        got = await until(lambda: B.evaluate("(id => !!window.__viewer.lib.assets.find(x => x.id === id))(" + json.dumps(did) + ")"), 60)
        ok('…and the library arrives on the phone', got)

        # --- 4. a code that isn't Libi's, and a camera that isn't allowed
        vid2 = os.path.join(TMP, 'other.y4m'); film(codes(['https://example.com/#link=' + 'A' * 43])[0]['rows'], vid2)
        b3 = await p.chromium.launch(channel=CHANNEL, args=ARGS + ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={vid2}'])
        C = await (await b3.new_context(viewport={'width': 412, 'height': 860})).new_page(); await start(C)
        await C.evaluate("window.__viewer.feature('link').then(api => { api.scan(); })")
        async def msg_has(pg, *words):
            t = await pg.evaluate("(document.getElementById('scanMsg') || {}).textContent || ''")
            return t if any(w in t for w in words) else ''
        m = await until(lambda: msg_has(C, "isn't a Libi"), 30)
        ok('another website\'s code is not used, and Libi says what to scan instead', bool(m) and not await C.evaluate("!![...document.querySelectorAll('.modal h4')].find(x => x.textContent === 'Link this device?')"), m)
        live = "[...document.querySelectorAll('video')].flatMap(v => v.srcObject ? v.srcObject.getVideoTracks() : []).filter(t => t.readyState === 'live')"
        st = await C.evaluate("(" + live + ").map(t => { const s = t.getSettings(), c = t.getConstraints(); return { w: s.width, h: s.height, fps: s.frameRate, torch: !!(s.torch || c.torch || (c.advanced || []).some(a => 'torch' in a || 'zoom' in a)), zoom: 'zoom' in c, audio: false }; })")
        ok('the camera asks only for a plain picture (≤1280×720, no torch, no zoom, no microphone)', len(st) == 1 and st[0]['w'] <= 1280 and st[0]['h'] <= 720 and not st[0]['torch'] and not st[0]['zoom'] and not await C.evaluate("[...document.querySelectorAll('video')].some(v => v.srcObject && v.srcObject.getAudioTracks().length)"), st)
        await C.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
        await C.wait_for_timeout(300)
        ok('when Libi goes to the background, the camera turns off and says so', await C.evaluate("(" + live + ").length === 0") and 'background' in await C.evaluate("document.getElementById('scanMsg').textContent"))
        await C.evaluate("delete document.hidden; [...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Cancel').click()")
        await C.evaluate("window.__viewer.feature('link').then(api => { api.scan(); })")
        await until(lambda: C.evaluate("(" + live + ").length === 1"), 20)
        await C.evaluate("[...document.querySelectorAll('.modal .macts .btn')].find(x => x.textContent === 'Cancel').click()")
        await C.wait_for_timeout(300)
        ok('Cancel turns the camera off at once', await C.evaluate("(" + live + ").length === 0"))
        b4 = await p.chromium.launch(channel=CHANNEL, args=ARGS + ['--use-fake-device-for-media-stream'])
        cD = await b4.new_context(viewport={'width': 412, 'height': 860}); D = await cD.new_page(); await start(D)
        await D.evaluate("window.__viewer.feature('link').then(api => { api.scan(); })")
        m = await until(lambda: msg_has(D, 'allowed', 'couldn'), 20)
        ok('if the camera isn\'t allowed, Libi explains how to allow it', bool(m), m)
        ok('no page errors', not eA and not eB, eA + eB)
        for x in (b1, b2, b3, b4): await x.close()
    n = sum(CHECKS); print(f"\nscan: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
