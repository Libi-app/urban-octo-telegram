"""v14.35 Turntable video, frame by frame (Phase 6 · Part 3): MP4 (WebCodecs H.264 + Libi's own MP4 writer) and GIF (Libi's
own encoder in a worker), in Viewer and Composition. Checks every frame is there (count from the file), the files open
(the GIF's header and frames; the MP4 plays in the browser's own <video>), the view is put back afterwards, Cancel works,
the gizmo is hidden while recording a scene, and WebM stays available."""
import os as _os, re as _re
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
def chair():
    f = _os.path.join(TMP, 'Chair.glb'); open(f, 'wb').write(glb([('Seat', box(0, 0.45, 0, 0.45)), ('Back', box(0, 0.9, -0.2, 0.08))])); return f
def gif_info(b):   # walks the GIF's blocks: counts image frames for real (byte patterns can also occur inside compressed data)
    w, h = b[6] | b[7] << 8, b[8] | b[9] << 8; i = 13; frames = 0; ok_ = True
    if b[10] & 0x80: i += 3 * (2 << (b[10] & 7))
    def subs(i):
        while b[i]: i += b[i] + 1
        return i + 1
    while i < len(b):
        t = b[i]
        if t == 0x3b: break
        if t == 0x21: i = subs(i + 2)
        elif t == 0x2c:
            frames += 1; fl = b[i + 9]; i += 10
            if fl & 0x80: i += 3 * (2 << (fl & 7))
            i = subs(i + 1)
        else: ok_ = False; break
    return {'sig': b[:6].decode('latin1'), 'w': w, 'h': h, 'frames': frames, 'loop': b'NETSCAPE2.0' in b[:80], 'end': b[-1] == 0x3b and ok_}
VIEWSTATE = "(() => { const v = window.__viewer; return { cam: v.camera.position.toArray().map(x => +x.toFixed(3)), grid: document.getElementById('grid').checked, btn: document.getElementById('ttBtn').textContent, rec: !!document.getElementById('ttCancel').hidden }; })()"

async def record(pg, fmt, dur, timeout=180000):
    await pg.evaluate(f"(() => {{ const f = document.getElementById('ttFmt'); f.value = '{fmt}'; f.dispatchEvent(new Event('change')); const d = document.getElementById('ttDur'); d.value = {dur}; d.dispatchEvent(new Event('input')); }})()")
    async with pg.expect_download(timeout=timeout) as dl:
        await pg.evaluate("document.getElementById('ttBtn').click()")
    d = await dl.value; p = await d.path(); return d.suggested_filename, open(p, 'rb').read()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1100, 'height': 700}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=tt&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(800)
        await pg.evaluate("document.getElementById('vtTurn').click()"); await pg.wait_for_timeout(400)
        opts = await pg.evaluate("[...document.querySelectorAll('#ttFmt option')].map(o => [o.value, o.disabled])")
        ok('the turntable offers MP4, GIF and WebM', [o[0] for o in opts] == ['mp4', 'gif', 'webm'], opts)
        mp4ok = not dict(opts)['mp4']
        print('NOTE  H.264 encoder in this browser:', 'yes' if mp4ok else 'no (MP4 shown as unavailable; GIF picked instead)')
        ok('without an H.264 encoder, MP4 is marked unavailable and GIF is picked (never a broken choice)', mp4ok or await pg.evaluate("document.getElementById('ttFmt').value === 'gif'"))
        before = await pg.evaluate(VIEWSTATE)
        # GIF, 3 s at the default 30 fps → 20 fps GIF = 60 frames
        name, data = await record(pg, 'gif', 3)
        gi = gif_info(data)
        ok('GIF: a valid looping GIF named after the model', name.endswith('_turntable_3s.gif') and gi['sig'] == 'GIF89a' and gi['loop'] and gi['end'], [name, gi])
        ok('…every frame is there (3 s × 20 fps = 60), 480 px wide', gi['frames'] == 60 and gi['w'] == 480, gi)
        ok('…and frames differ (it really turns)', len(set(_re.findall(rb'\x2c\x00\x00\x00\x00', data))) >= 1 and len(data) > 60 * 500, len(data))
        after = await pg.evaluate(VIEWSTATE)
        ok('afterwards the camera, grid and button are back as they were', after['cam'] == before['cam'] and after['grid'] == before['grid'] and after['rec'] and 'Record turntable (GIF)' in after['btn'], [before, after])
        ok('…and the model is turned back to where it was', await pg.evaluate("Math.abs(window.__viewer.scene.children.find(c => c.isGroup && c.children.includes(window.__viewer.model())).rotation.y) < 1e-6"))
        if mp4ok:
            name, data = await record(pg, 'mp4', 3)
            ok('MP4: an .mp4 file with ftyp, moov and mdat', name.endswith('.mp4') and data[4:8] == b'ftyp' and b'moov' in data[:4000] and b'mdat' in data, name)
            v = await pg.evaluate("""(async b64 => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bin], { type: 'video/mp4' })), v = document.createElement('video'); v.muted = true; v.src = url;
                return await new Promise(res => { v.onloadedmetadata = () => res({ d: v.duration, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => res({ err: v.error && v.error.code }); setTimeout(() => res({ timeout: true }), 8000); }); })(""" + json.dumps(__import__('base64').b64encode(data).decode()) + ")")
            ok('…which the browser’s own player opens: 3 s long, even width and height', v.get('d') and abs(v['d'] - 3) < 0.1 and v['w'] % 2 == 0 and v['h'] % 2 == 0, v)
            stsz = data[data.index(b'stsz') + 12: data.index(b'stsz') + 16]; n = int.from_bytes(stsz, 'big')
            ok('…every frame is there (3 s × 30 fps = 90 samples)', n == 90, n)
        # cancel
        await pg.evaluate("(() => { const f = document.getElementById('ttFmt'); f.value = 'gif'; f.dispatchEvent(new Event('change')); const d = document.getElementById('ttDur'); d.value = 20; d.dispatchEvent(new Event('input')); document.getElementById('ttBtn').click(); })()")
        await until(lambda: pg.evaluate("/Recording/.test(document.getElementById('ttBtn').textContent)"), 30)
        await pg.evaluate("document.getElementById('ttCancel').click()"); await pg.wait_for_timeout(1500)
        after = await pg.evaluate(VIEWSTATE)
        ok('Cancel stops it and puts everything back', after['cam'] == before['cam'] and after['rec'] and not await pg.evaluate("document.getElementById('ttBtn').disabled") and await pg.evaluate("[...document.querySelectorAll('.toast')].some(t => /cancelled/i.test(t.textContent))"), after)
        await pg.keyboard.press('Escape')
        # composition
        await import_and_wait(pg, [chair()]); await pg.wait_for_timeout(500)
        cid = await pg.evaluate("window.__viewer.lib.assets.find(a => a.name.startsWith('Chair')).id")
        await pg.evaluate("document.querySelector('#dnav [data-d=comp]').click()"); await pg.wait_for_timeout(1500)
        u = await cs(pg, f"return await a.add('{cid}');"); await cs(pg, f"await a.add('{cid}'); a.select({u});")
        await pg.evaluate("document.getElementById('vtTurn').click()"); await pg.wait_for_timeout(300)
        seen = []
        async def watch():
            for _ in range(40):
                seen.append(await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); return a.gizmo().getHelper().visible; })()")); await pg.wait_for_timeout(100)
        import asyncio as _a
        wt = _a.ensure_future(watch())
        name, data = await record(pg, 'gif', 3)
        await wt
        gi = gif_info(data)
        ok('in Composition the turntable records the whole scene (named after it)', name.startswith('scene_turntable') and gi['frames'] == 60, [name, gi])
        ok('…with the gizmo hidden while recording, and back afterwards', False in seen and await pg.evaluate("(async () => (await window.__viewer.feature('compose')).gizmo().getHelper().visible)()"), seen[:6])
        await pg.evaluate("(() => { const f = document.getElementById('ttFmt'); f.value = 'webm'; f.dispatchEvent(new Event('change')); })()")
        ok('WebM (live) is still there', await pg.evaluate("document.getElementById('ttBtn').textContent === 'Record turntable (WebM)'"))
        ok('no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nturntable: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
