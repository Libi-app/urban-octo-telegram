"""v14.8 (S4) browser and application protection: Trusted Types cleaning, script-address rules, frame guard, worker input
handling, model names as plain text, and no leaks (geometry, textures, temporary links) over many opens."""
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
import asyncio, sys, os, mimetypes
from playwright.async_api import async_playwright
ROOT, IMP, FMT, BAD = ROOT_DIR, FIX + 'imp/', FIX + 'fmt/', FIX + 'bad/'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:170]}")
COUNT_URLS = """(() => { const c = URL.createObjectURL.bind(URL), r = URL.revokeObjectURL.bind(URL); window.__live = new Set();
  URL.createObjectURL = o => { const u = c(o); window.__live.add(u); return u; }; URL.revokeObjectURL = u => { window.__live.delete(u); return r(u); }; })();"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 800}); await ctx.add_init_script(COUNT_URLS)
        pg = await ctx.new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:200])); ev = pg.evaluate
        await pg.goto('http://localhost:8765/?v=prot'); await pg.wait_for_timeout(1200); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)

        # --- Trusted Types: every HTML insertion is cleaned
        ok('Trusted Types policy is enforced by the page', await ev("(() => { const m = document.querySelector('meta[http-equiv=Content-Security-Policy]').content; return /require-trusted-types-for 'script'/.test(m) && trustedTypes.defaultPolicy.name === 'default'; })()"))
        r = await ev("""(() => { const d = document.createElement('div'); document.body.append(d);
          d.innerHTML = '<img src=x onerror="window.__tt=1"><a href="javascript:window.__tt=2">a</a><script>window.__tt=3<\\/script><iframe srcdoc="<script>parent.__tt=4<\\/script>"></iframe><svg onload="window.__tt=5"><a xlink:href="javascript:1"><text>t</text></a></svg><b style="background:url(javascript:1)">b</b><span class="ok" data-x="1">kept</span>';
          const out = d.innerHTML; d.remove(); return out; })()""")
        await pg.wait_for_timeout(500)
        ok('innerHTML: event attributes, scripts, frames, javascript: links removed', all(x not in r for x in ['onerror', 'javascript', '<script', '<iframe', 'onload']) and await ev("window.__tt") is None, r)
        ok('innerHTML: ordinary markup kept (classes, data, SVG)', 'class="ok"' in r and 'data-x="1"' in r and '<svg' in r and 'kept' in r, r)
        r = await ev("""(() => { const d = document.createElement('div'); d.insertAdjacentHTML('beforeend', '<img src=x onerror=alert(1)>'); return d.innerHTML; })()""")
        ok('insertAdjacentHTML is cleaned too', 'onerror' not in r, r)
        await ev("""(() => { const doc = new DOMParser().parseFromString('<img src=x onerror="window.__dp=1"><script>window.__dp=2<\\/script>', 'text/html'); window.__dpDoc = doc; })()"""); await pg.wait_for_timeout(600)
        ok('documents parsed for reading (DAE/3MF XML, notes) are inert: nothing in them runs', await ev("window.__dp") is None)
        r = await ev("(() => { const out = []; for (const u of ['https://example.com/evil.js', 'data:text/javascript,1']) { try { new Worker(u); out.push('allowed ' + u); } catch (e) { out.push('blocked'); } } try { const w = new Worker(URL.createObjectURL(new Blob(['1'], { type: 'text/javascript' }))); w.terminate(); out.push('blob ok'); } catch (e) { out.push('blob blocked ' + e.message); } return out; })()")
        ok('worker scripts only from Libi or its own blob: links', r == ['blocked', 'blocked', 'blob ok'], r)
        csp = await ev("document.querySelector('meta[http-equiv=Content-Security-Policy]').content")
        ok("policy never allows text to run as code (no 'unsafe-eval', no 'unsafe-inline' scripts)", "'unsafe-eval'" not in csp and "script-src 'self' 'wasm-unsafe-eval' 'sha256-" in csp and "'unsafe-inline'" not in csp.split('script-src')[1].split(';')[0], csp[:120])

        # --- hostile part / mesh / material names are shown as text
        await import_and_wait(pg, [IMP + 'hostile_names.gltf'])
        await ev("document.querySelectorAll('.rail button, .rail [role=tab]').forEach(b => { try { b.click(); } catch {} })"); await pg.wait_for_timeout(800)
        await ev("(async () => { const a = await window.__viewer.feature('explode'); await a.ready(); })()"); await pg.wait_for_timeout(300)   # Scene → Parts shows cleaned names: check it injected nothing too
        parts_txt = await ev("document.getElementById('scnTree').textContent")
        await ev("document.querySelector('#scnView [data-v=file]').click()"); await pg.wait_for_timeout(300)   # the File view shows the names exactly as stored
        txt = await ev("document.body.textContent")
        ok('hostile names: no script ran', await ev("window.__xss") is None)
        ok('hostile names: no injected elements', await ev("document.querySelectorAll('img[src=\"x\"], b[onmouseover], svg[onload]').length") == 0)
        ok('hostile names: kept as plain text in the scene and material lists', 'Part<script>' in txt and '<svg onload=' in txt, '')
        ok('hostile names: Scene → Parts lists them as text too, nothing injected', len(parts_txt) > 0 and await ev("document.querySelectorAll('img[src=\"x\"], b[onmouseover], svg[onload]').length") == 0 and await ev("window.__xss") is None, parts_txt[:80])

        # --- workers answer malformed messages with an error instead of going silent
        r = await ev("""(async () => { const ask = (url, type, msg) => new Promise(res => { const w = new Worker(url, type ? { type } : undefined); const t = setTimeout(() => { w.terminate(); res('no reply'); }, 8000);
            w.onmessage = e => { clearTimeout(t); w.terminate(); res(e.data && e.data.error ? 'error reply' : 'other reply'); }; w.onerror = e => { clearTimeout(t); w.terminate(); res('crashed'); }; w.postMessage(msg); });
          const out = {};
          for (const [n, u, t] of [['parse', 'workers/parse.js', 'module'], ['fbx', 'workers/fbx.js', 'module'], ['opt', 'workers/opt.js', 'module'], ['meshcheck', 'workers/meshcheck.js', null]]) {
            out[n] = [await ask(u, t, null), await ask(u, t, { id: 1, kind: 'obj', buf: 'not bytes', pos: [1, 2], attrs: 5 })]; }
          return out; })()""")
        ok('workers reply with an error to malformed messages', all(v == ['error reply', 'error reply'] for v in r.values()), r)

        # --- leaks: open several real models many times; GPU objects and temporary links must not keep growing
        for f in [BAD + 'Stork.glb', FMT + 'knot.obj', FMT + 'morph-translation.fbx', FMT + 'tetra.3mf']:
            await import_and_wait(pg, [f])
        ids = await ev("window.__viewer.lib.assets.slice(-4).map(a => a.id)")
        snap = []
        for rnd in range(4):
            for i in ids:
                await ev(f"window.__viewer.openAsset('{i}')"); await pg.wait_for_timeout(1800)
            await ev("window.__viewer.clearViewer()"); await pg.wait_for_timeout(800)
            snap.append(await ev("(() => { const m = window.__viewer.renderer.info.memory || {}; return [m.geometries ?? -1, m.textures ?? -1, window.__live.size]; })()"))
        print('   after each round [geometries, textures, live links]:', snap)
        ok('no geometry leak across 16 opens', snap[-1][0] <= snap[0][0], snap)
        ok('no texture leak across 16 opens', snap[-1][1] <= snap[0][1], snap)
        ok('no temporary-link leak across 16 opens', snap[-1][2] <= snap[0][2], snap)
        n0 = await ev("window.__live.size")
        await ev("(() => { const c = document.createElement('canvas'); c.width = c.height = 8; c.toBlob(b => { window.__b = b; }); })()"); await pg.wait_for_timeout(300)
        ok('page has no uncaught errors', not perr, perr[:3])
        await ctx.close()

        # --- update notice: built from text; security releases are red; a bad release number shows nothing
        async def notice(payload):
            c2 = await b.new_context(viewport={'width': 1366, 'height': 800})
            async def fake(route): await route.fulfill(status=200, content_type='application/json', body=payload)
            await c2.route('**/version.json', fake)
            p2 = await c2.new_page(); await p2.goto('http://localhost:8765/?v=upd')
            for _ in range(60):   # wait until the notice is there (GitHub's Edge runner can take longer than 6 s), polled from the test side
                if await p2.evaluate("!!document.getElementById('updNotice')"): break
                await p2.wait_for_timeout(500)
            await p2.wait_for_timeout(500)
            r = await p2.evaluate("(() => { const n = document.getElementById('updNotice'); return n ? { text: n.textContent, bg: getComputedStyle(n).backgroundColor, imgs: n.querySelectorAll('img').length, xss: window.__upd || null } : null; })()")
            await c2.close(); return r
        r = await notice('{"release":"99.0","security":true,"note":"<img src=x onerror=\\"window.__upd=1\\">Fixes things"}')
        ok('security update notice: red, note shown as plain text, nothing runs', r and r['bg'] == 'rgb(179, 38, 30)' and 'Security update 99.0' in r['text'] and '<img src=x' in r['text'] and r['imgs'] == 0 and not r['xss'], r)
        r = await notice('{"release":"99.1"}')
        ok('ordinary update notice: blue "New version"', r and r['bg'] == 'rgb(44, 107, 224)' and 'New version 99.1' in r['text'], r)
        r = await notice('{"release":"<b>1</b>"}')
        ok('a release number that is not a plain version shows no notice', r is None, r)

        # --- frame guard on a github.io address (served locally under that name)
        ctx = await b.new_context()
        async def serve(route):
            u = route.request.url
            if u.startswith('https://evil.example/'):
                return await route.fulfill(status=200, content_type='text/html', body='<!doctype html><title>evil</title><iframe id=f src="https://libi-test.github.io/x/" width=800 height=600></iframe>')
            path = u.split('https://libi-test.github.io/x/', 1)[1].split('?')[0] or 'index.html'
            fp = os.path.join(ROOT, path)
            if not os.path.isfile(fp): return await route.fulfill(status=404, body='')
            await route.fulfill(status=200, body=open(fp, 'rb').read(), content_type=mimetypes.guess_type(fp)[0] or 'application/octet-stream')
        await ctx.route('https://libi-test.github.io/**', serve); await ctx.route('https://evil.example/**', serve)
        pg = await ctx.new_page(); await pg.goto('https://libi-test.github.io/x/'); await pg.wait_for_timeout(2500)
        ok('on its own, a github.io copy runs normally', await pg.evaluate("!!window.__viewer"))
        await pg.goto('https://evil.example/'); await pg.wait_for_timeout(3000)
        fr = pg.frame_locator('#f'); fobj = pg.frames[1]
        inner = await fobj.evaluate("[!!window.__viewer, document.body.innerText.trim()]")
        ok('inside another site\'s frame, Libi refuses to run', inner[0] is False and 'own tab' in inner[1], inner)
        await b.close()
    print(f"\n{sum(CHECKS)}/{len(CHECKS)} passed"); sys.exit(0 if all(CHECKS) else 1)
asyncio.run(main())
