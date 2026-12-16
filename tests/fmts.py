# --- paths and browser (set by tests/run.sh on GitHub; the defaults are the original development machine) ---
import os as _os
FIX = _os.environ.get('LIBI_FIX', '/home/claude/work/diag').rstrip('/') + '/'
ROOT_DIR = _os.environ.get('LIBI_ROOT', '/home/claude/viewer')
CHANNEL = _os.environ.get('LIBI_CHANNEL') or None
import asyncio, sys, glob, os
from playwright.async_api import async_playwright
FILES=sorted(glob.glob(FIX + 'fmt/*'))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        pg = await b.new_page(viewport={'width':1366,'height':800}); perr=[]; pg.on('pageerror', lambda e: perr.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=fmt'); await pg.wait_for_timeout(1500); await pg.click('#lbStart'); await pg.wait_for_timeout(2500)
        for f in FILES:
            n0 = await pg.evaluate("window.__viewer.lib.assets.length"); e0 = await pg.evaluate("window.__viewer.errs().length")
            await pg.set_input_files('#fileInput', [f]); 
            for _ in range(30):
                await pg.wait_for_timeout(500)
                if await pg.evaluate("window.__viewer.lib.assets.length") > n0: break
            await pg.wait_for_timeout(1500)
            r = await pg.evaluate("""(()=>{ const V=window.__viewer, a=V.lib.assets[V.lib.assets.length-1]; let tris=0; V.scene.traverse(o=>{ if(o.isMesh && o.geometry){ const g=o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count)/3; } }); return { asset: a && a.name, fmt: a && a.format, libTris: a && a.tris, sceneTris: Math.round(tris), errs: V.errs().slice(%d).map(e=>e.slice(0,160)) }; })()""" % e0)
            print(os.path.basename(f), r); RES.append(r)
        print('pageerrors', perr[:3])
        await b.close()
        bad = bool(perr) or not RES or any((x or {}).get('errs') or not (x or {}).get('asset') for x in RES)
        print('\nformats:', 'FAIL' if bad else f'PASS ({len(RES)} files opened cleanly)'); sys.exit(1 if bad else 0)
RES = []
asyncio.run(main())
