"""S1 security tests: damaged / tampered backups, safe Replace, script injection through imported data, malformed model files."""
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
import asyncio, sys
from playwright.async_api import async_playwright
BAD = FIX + 'bad/'
CHECKS = []
def ok(name, cond, info=''):
    CHECKS.append((name, bool(cond))); print(f"{'PASS' if cond else 'FAIL'}  {name}  {info}")
XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1"><script>window.__xss=99</script>'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 800})
        pg = await ctx.new_page(); perr = []; pg.on('pageerror', lambda e: perr.append(str(e)[:300])); ev = pg.evaluate
        await pg.goto('http://localhost:8765/?v=sec'); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
        await import_and_wait(pg, [BAD + 'Stork.glb'])
        n0 = await ev("window.__viewer.lib.assets.length")
        ok('library has the sample and the Stork', n0 == 2, n0)
        await ev("(async () => { window.__B = await window.__viewer.bk.make(true); })()"); await pg.wait_for_timeout(300)
        r = await ev("(async () => { const k = await window.__viewer.bk.read(window.__B); return k.check; })()")
        ok('a good backup reads with no problems', r == {'dupes': 0, 'badRecs': 0, 'badRefs': 0, 'bytes': r['bytes']} and r['bytes'] > 0, r)

        # --- damaged files are refused with a clear message
        async def readErr(js):
            return await ev(f"(async () => {{ try {{ await window.__viewer.bk.read({js}); return 'no error'; }} catch (e) {{ return e.message; }} }})()")
        m = await readErr("new Blob(['hello world, not a backup at all'])")
        ok('not a backup → refused', 'not a library backup' in m, m)
        m = await readErr("window.__B.slice(0, 30)")
        ok('cut-off backup → “damaged (header)”', 'damaged (header)' in m, m)
        m = await readErr("(() => { const pre = new Uint8Array(16); pre.set(new TextEncoder().encode('A3DLIB01')); new DataView(pre.buffer).setUint32(8, 200 * 1024 * 1024, true); return new Blob([pre, new Uint8Array(201 * 1024 * 1024)]); })()")
        ok('huge header → refused before reading it', 'header too large' in m, m)
        m = await readErr("(() => { const pre = new Uint8Array(16); pre.set(new TextEncoder().encode('A3DLIB01')); new DataView(pre.buffer).setUint32(8, 9, true); return new Blob([pre, '{not json']); })()")
        ok('unreadable header → clear message', 'cannot be read' in m, m)
        m = await readErr("window.__viewer.bk.pack({ format: 'a3d-library', assets: new Array(100001).fill(0).map((_, i) => ({ id: 'a' + i })) }, new Blob())")
        ok('absurd model count → refused', 'too many models' in m, m)

        # --- tampered backup: problems are found up front and skipped
        tam = await ev("""(async () => {
          const k = await window.__viewer.bk.read(window.__B), h = JSON.parse(JSON.stringify(k.hdr)), X = %s;
          const a = h.assets.find(x => /stork/i.test(x.name));
          h.assets.push(JSON.parse(JSON.stringify(a)));                                   // repeated id
          h.assets.push({ id: 'z'.repeat(500), name: 'long id' });                        // bad id
          h.assets.push({ id: 'evil1', name: X, tags: [X], notes: X, notesHtml: X + '<a href="javascript:alert(1)">x</a>', pins: [{ id: 'p', p: [0,0,0], n: [0,1,0], t: X }], collectionIds: ['c1'] });
          h.blobs.push({ id: 'evil1', files: [{ name: X + '.glb', type: 'model/gltf-binary', off: 0, len: h.blobs[0].files[0].len }] });
          h.assets.push({ id: 'ghost', name: 'ghost' }); h.blobs.push({ id: 'ghost', files: [{ name: 'x', off: 1e15, len: 10 }] });     // points outside the file
          h.thumbs.push({ id: 'evil1', front: { type: 'text/html', off: 0, len: 40 } });
          h.extras.push({ id: 'evil1', items: [{ kind: 'tex', name: X, off: 0, len: 4, __proto__: { polluted: 1 }, deep: [[[[[[[[[[1]]]]]]]]]] }] });
          h.collections.push({ id: 'c1', name: X, cover: 'data:image/svg+xml,<svg onload=alert(1)>' });
          const payload = (await k.slice(0, 0)) && window.__B.slice(16 + new DataView(await window.__B.slice(8, 16).arrayBuffer()).getUint32(0, true));
          window.__T = window.__viewer.bk.pack(h, payload);
          const t = await window.__viewer.bk.read(window.__T); return t.check;
        })()""" % repr(XSS).replace("\\'", "'"))
        ok('tampered backup: repeated model found', tam['dupes'] == 1, tam)
        ok('tampered backup: bad record found', tam['badRecs'] == 1, tam)
        ok('tampered backup: out-of-file reference found', tam['badRefs'] >= 1, tam)

        # --- script injection through restored names, tags, notes, pins, file names, collections
        res = await ev("(async () => { const k = await window.__viewer.bk.read(window.__T); return await window.__viewer.bk.restore(k, 'merge'); })()")
        await pg.wait_for_timeout(800)
        ok('tampered backup restores the good parts (merge)', res['added'] == 1 and res['skipped'] == 1 and res['failed'] == 0, res)
        await ev("location.hash = '#library'"); await pg.wait_for_timeout(800)
        await ev("document.getElementById('libSearch') && (document.getElementById('libSearch').value = '')")
        ev_id = await ev("!!window.__viewer.lib.assets.find(a => a.id === 'evil1')")
        ok('model with hostile name is in the library', ev_id)
        ok('collection cover that was not an image was dropped', await ev("(window.__viewer.lib.cols.find(c => c.id === 'c1') || {}).cover === undefined"))
        ok('extras: no prototype pollution', await ev("({}).polluted === undefined"))
        # open it so the viewer, info panel, notes, pins and file list all render the hostile text
        await ev("window.__viewer.openAsset('evil1')")
        await pg.wait_for_timeout(4000)
        await ev("document.querySelectorAll('.rail button, .rail [role=tab]').forEach(b => { try { b.click(); } catch {} })"); await pg.wait_for_timeout(600)
        await ev("window.__viewer.ui && 0"); await ev("document.getElementById('cmdkBtn') && 0")
        x = await ev("window.__xss || 0"); inj = await ev("document.querySelectorAll('img[src=\"x\"], script:not([src]):not([type])').length")
        ok('hostile model opened in the viewer', await ev("(window.__viewer.lib.assets.find(a => a.id === 'evil1') && document.getElementById('subtitle').textContent || '').includes('<img')"), await ev("document.getElementById('subtitle').textContent"))
        await ev("document.getElementById('notesEd') && document.getElementById('notesEd').scrollIntoView()"); await pg.wait_for_timeout(300)
        ok('no injected script ran anywhere', x == 0, f'__xss={x}')
        ok('no injected <img>/<script> elements in the page', inj == 0 or await ev("[...document.querySelectorAll('script:not([src])')].every(s => s.type === 'module' || s.type === 'importmap' || !s.textContent.includes('__xss'))") and await ev("document.querySelectorAll('img[src=\"x\"]').length") == 0, inj)
        ok('javascript: link in notes removed', await ev("!document.querySelector('a[href^=\"javascript\"]')"))
        ok('hostile name shows as plain text', await ev("document.body.innerText.includes('<img src=x')"))

        # --- safe Replace: a read failure halfway keeps every old model
        await import_and_wait(pg, [BAD + 'duck.glb'])
        before = await ev("window.__viewer.lib.assets.map(a => a.id).sort()")
        res = await ev("""(async () => {
          let n = 0; const B = window.__B;
          const flaky = { size: B.size, slice: (a, z) => { const s = B.slice(a, z); if (a > 16 + 1000 && ++n >= 2) return { arrayBuffer: () => Promise.reject(new Error('disk read failed')), text: () => s.text() }; return s; } };
          const k = await window.__viewer.bk.read(flaky);
          try { return await window.__viewer.bk.restore(k, 'replace'); } catch (e) { return { error: e.message }; } })()""")
        await pg.wait_for_timeout(500)
        after = await ev("window.__viewer.lib.assets.map(a => a.id).sort()")
        ok('Replace with a failure: reports the failure', res.get('failed', 0) >= 1, res)
        ok('Replace with a failure: no old model was removed', set(before) <= set(after), f'{len(before)} → {len(after)}')
        # --- not enough space: refused before anything changes
        res = await ev("""(async () => { const o = navigator.storage.estimate; navigator.storage.estimate = async () => ({ quota: 1000, usage: 900 });
          try { const k = await window.__viewer.bk.read(window.__B); return await window.__viewer.bk.restore(k, 'replace'); } catch (e) { return { error: e.message }; } finally { navigator.storage.estimate = o; } })()""")
        ok('Replace without room: refused with a clear message', 'Not enough free storage' in res.get('error', ''), res)
        ok('Replace without room: library unchanged', sorted(await ev("window.__viewer.lib.assets.map(a => a.id)")) == after)
        # --- a clean Replace gives exactly the backup, and survives a reload
        res = await ev("(async () => { const k = await window.__viewer.bk.read(window.__B); return await window.__viewer.bk.restore(k, 'replace'); })()")
        await pg.wait_for_timeout(800)
        names = sorted(await ev("window.__viewer.lib.assets.map(a => a.name)"))
        ok('clean Replace: library is exactly the backup', len(names) == 2 and res['failed'] == 0, f'{names} {res}')
        await pg.reload(); await pg.wait_for_timeout(1500); await ev("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(3500)
        names2 = sorted(await ev("window.__viewer.lib.assets.map(a => a.name)"))
        ok('clean Replace: still right after reload', names2 == names, names2)
        await ev("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => /stork/i.test(a.name)).id)")
        await pg.wait_for_timeout(4000)
        ok('restored model still opens', 'stork' in (await ev("document.getElementById('subtitle').textContent")).lower(), await ev("document.getElementById('subtitle').textContent"))

        # --- malformed model files: refused cleanly, app keeps working
        for f in ['garbage.glb', 'empty.obj', 'junk.obj', 'cut.fbx', 'bad.gltf', 'lies.gltf', 'broken_duck.glb', 'lies.stl', 'bad.ply']:
            e0 = len(perr)
            await import_and_wait(pg, [BAD + f])
            alive = await ev("1 + 1") == 2
            ok(f'bad file {f}: no crash, page responsive', alive and len(perr) == e0, perr[e0:e0 + 1])
        await ev("location.hash = '#viewer'"); await pg.wait_for_timeout(300)
        await ev("window.__viewer.openAsset(window.__viewer.lib.assets.find(a => /stork/i.test(a.name)).id)")
        await pg.wait_for_timeout(4500)
        ok('after all bad files, a good model still opens', 'stork' in (await ev("document.getElementById('subtitle').textContent")).lower())
        ok('no uncaught page errors', not perr, perr[:3])
        await b.close()
    f = [c for c in CHECKS if not c[1]]
    print(f"\n{len(CHECKS) - len(f)}/{len(CHECKS)} passed"); sys.exit(1 if f else 0)
asyncio.run(main())
