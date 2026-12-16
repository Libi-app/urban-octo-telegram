"""v14.7 (S3) dependency integrity: the release check refuses changed third-party files, the browser refuses a module whose
bytes differ from the import map's SHA-256, and the offline cache never stores a file that does not match precache.json."""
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
import asyncio, sys, subprocess, shutil, os
from playwright.async_api import async_playwright
SRC, TAM = ROOT_DIR, '/tmp/tam'
CHECKS = []
def ok(n, c, i=''): CHECKS.append(bool(c)); print(f"{'PASS' if c else 'FAIL'}  {n}  {str(i)[:180]}")

def run(cmd, cwd): r = subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True); return r.returncode, (r.stdout + r.stderr).strip()

async def main():
    # --- release check
    code, out = run('node tools/deps.mjs', SRC); ok('release check: all third-party files match the lock', code == 0, out)
    shutil.rmtree(TAM, ignore_errors=True); shutil.copytree(SRC, TAM, ignore=shutil.ignore_patterns('.git'))
    with open(f'{TAM}/vendor/three/examples/jsm/controls/OrbitControls.js', 'a') as f: f.write('\n/* tampered */ globalThis.__pwned = 1;\n')
    code, out = run('node tools/deps.mjs', TAM); ok('release check: a changed three.js file is caught', code == 1 and 'changed: vendor/three/examples/jsm/controls/OrbitControls.js' in out, out)
    code, out = run('node tools/seal.mjs', TAM); ok('seal refuses to release with a changed file', code == 1 and 'Not sealed' in out, out)
    with open(f'{TAM}/features/welcome.js', 'a') as f: f.write('\n/* tampered */ globalThis.__pwned2 = 1;\n')
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8781'], cwd=TAM, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            print('browser', b.version)
            # --- the real site: everything loads with integrity in place
            ctx = await b.new_context(); pg = await ctx.new_page(); cons = []; pg.on('console', lambda m: cons.append(m.text) if m.type == 'error' else None)
            await pg.goto('http://localhost:8765/?v=int'); await pg.wait_for_timeout(1500); await pg.evaluate("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(4000)
            ok('real site: starts with every module fingerprinted', await pg.evaluate("!!window.__viewer && window.__viewer.errs().length === 0"), cons[:2])
            ok('real site: no integrity errors', not [c for c in cons if 'ntegrity' in c], cons[:2])
            st = None
            for _ in range(40):
                await pg.wait_for_timeout(500)
                st = await pg.evaluate("caches.keys().then(async ks => ({ ks, n: (await Promise.all(ks.map(async k => (await (await caches.open(k)).keys()).length))).reduce((a, b) => a + b, 0) }))")
                if st['n'] >= 75: break
            ok('real site: offline cache saves every checked file', st and st['n'] >= 75 and 'app-v5' in st['ks'] and 'three-r187-v2' in st['ks'], st)
            await ctx.close()
            # --- tampered copy (sealed before tampering): the browser refuses the changed modules
            ctx = await b.new_context(); pg = await ctx.new_page(); cons = []; pg.on('console', lambda m: cons.append(m.text) if m.type == 'error' else None)
            await pg.goto('http://localhost:8781/?v=tam'); await pg.wait_for_timeout(5000)
            pw = await pg.evaluate("[globalThis.__pwned, globalThis.__pwned2]")
            ok('tampered three.js file did not run', pw[0] is None, pw)
            integ = [c for c in cons if 'ntegrity' in c]
            ok('browser reports the integrity mismatch', bool(integ), integ[:1] or cons[:2])
            r = await pg.evaluate("(async () => { try { await import('./features/welcome.js'); return 'loaded'; } catch (e) { return 'refused: ' + e.message; } })()")
            ok('tampered Libi feature file is refused', r.startswith('refused') and await pg.evaluate("globalThis.__pwned2") is None, r)
            # the offline cache never stores the changed file (the app itself was refused, so start its service worker directly)
            await pg.evaluate("navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)")
            for _ in range(40):
                await pg.wait_for_timeout(500)
                have = await pg.evaluate("caches.keys().then(ks => ks.length)")
                if have: break
            await pg.wait_for_timeout(6000)
            inc = await pg.evaluate("(async () => ({ orbit: !!(await caches.match('vendor/three/examples/jsm/controls/OrbitControls.js', { ignoreSearch: true })), welcome: !!(await caches.match('features/welcome.js', { ignoreSearch: true })), core: !!(await caches.match('vendor/three/build/three.core.js', { ignoreSearch: true })) }))()")
            ok('offline cache refused both changed files', not inc['orbit'] and not inc['welcome'], inc)
            ok('…and still stored the unchanged ones', inc['core'], inc)
            await pg.reload(); await pg.wait_for_timeout(1500)
            sw = await pg.evaluate("(async () => { const r = await fetch('vendor/three/examples/jsm/controls/OrbitControls.js?x=1'); return r.status; })()")
            ok('service worker answers a changed engine file with an error, not the file', sw == 502, sw)
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{sum(CHECKS)}/{len(CHECKS)} passed"); sys.exit(0 if all(CHECKS) else 1)
asyncio.run(main())
