"""v14.39 Lighting in Composition, and Turn all lights.
Composition shows the Light section (only that) beside its own panel; presets and lights light the scene; what's changed there
belongs to the scene (saved and opened with it) and never to the Viewer's model, whose lighting comes back when you leave.
Turn all lights (formerly 'Rotate whole rig', under Advanced) sits above the Lights list, with 45° steps."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
async def cs(pg, js): return await pg.evaluate("(async () => { const a = await window.__viewer.feature('compose'); " + js + " })()")
RIG = "JSON.stringify((({ preset, rot, lights }) => ({ preset, rot, n: lights.length }))(window.__viewer.getRig()))"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 860}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=cl&engine=webgl'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(600)
        await pg.evaluate("window.__viewer.setQuality('balanced')"); await pg.wait_for_timeout(300)   # shadows on (Low turns them off)
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id")
        # Viewer: Turn all lights is out in the open
        await pg.evaluate("window.__viewer.loadLightPreset('threepoint')"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('.ritem[data-sec=light]').click()"); await pg.wait_for_timeout(600)
        vis = await pg.evaluate("(() => { const t = document.getElementById('lgTurn'), adv = document.getElementById('lgAdv'); return { shown: !!t && t.getBoundingClientRect().height > 0, inAdv: !!t && adv.contains(t), beforeList: !!t && !!(t.compareDocumentPosition(document.getElementById('lgList')) & 4), title: t && t.querySelector('.lgsub').textContent }; })()")
        ok('“Turn all lights” is in the open, above the Lights list (it was hidden under Advanced)', vis['shown'] and not vis['inAdv'] and vis['beforeList'] and vis['title'] == 'Turn all lights', vis)
        await pg.evaluate("document.getElementById('lgRotR').click()"); await pg.wait_for_timeout(300)
        r1 = await pg.evaluate("window.__viewer.getRig().rot.y")
        await pg.evaluate("document.getElementById('lgRotR').click(); document.getElementById('lgRotR').click(); document.getElementById('lgRotR').click(); document.getElementById('lgRotR').click()"); await pg.wait_for_timeout(300)
        r5 = await pg.evaluate("window.__viewer.getRig().rot.y")
        ok('↻ turns every light 45°, wrapping round past 180°', r1 == 45 and r5 == -135, (r1, r5))
        dirs = await pg.evaluate("(() => { const out = []; window.__viewer.scene.traverse(o => { if (o.isDirectionalLight && o.visible && o.intensity > 0) out.push(o.position.clone().normalize().toArray().map(v => +v.toFixed(3))); }); return out; })()")
        await pg.evaluate("document.getElementById('lgRotL').click()"); await pg.wait_for_timeout(300)
        dirs2 = await pg.evaluate("(() => { const out = []; window.__viewer.scene.traverse(o => { if (o.isDirectionalLight && o.visible && o.intensity > 0) out.push(o.position.clone().normalize().toArray().map(v => +v.toFixed(3))); }); return out; })()")
        ok('…the lights really move (↺ turns them back 45°)', dirs and dirs != dirs2 and await pg.evaluate("window.__viewer.getRig().rot.y") == -180, (dirs[:1], dirs2[:1]))
        await pg.evaluate("window.__viewer.loadLightPreset('softbox')"); await pg.wait_for_timeout(400)
        ok('a new preset keeps the turn (turn once, try presets)', await pg.evaluate("window.__viewer.getRig().rot.y") == -180)
        await pg.evaluate("document.getElementById('lgRotReset').click()"); await pg.wait_for_timeout(200)
        viewer_rig = await pg.evaluate(RIG); duck_light = await pg.evaluate(f"JSON.stringify((window.__viewer.lib.assets.find(a => a.id === '{did}').lighting || {{}}).preset || null)")
        # Composition
        await pg.evaluate("document.querySelector('#dnav [data-d=comp]').click()"); await pg.wait_for_timeout(1500)
        rail = await pg.evaluate("[...document.querySelectorAll('#rail .ritem')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.dataset.sec)")
        ok('Composition shows the side menu with Scene and Light (v14.42)', rail == ['cscene', 'light'], rail)
        await cs(pg, f"await a.add('{did}'); await a.add('{did}');"); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('panel').classList.contains('hidden') && document.querySelector('#rail .ritem[data-sec=light]').click()"); await pg.wait_for_timeout(800)   # it toggles: it may still be open from the Viewer
        lay = await pg.evaluate("""(() => { const P = document.getElementById('panel'), c = document.querySelector('.cpanel'), r = P.getBoundingClientRect(), cr = c.getBoundingClientRect(), rl = document.getElementById('rail').getBoundingClientRect();
            return { open: !P.classList.contains('hidden'), title: P.querySelector('.ptt').textContent, tabs: [...P.querySelectorAll('.tabs>[data-tab]')].filter(t => getComputedStyle(t).display !== 'none').map(t => t.dataset.tab),
              apart: cr.right <= r.left + 1, clearOfRail: cr.right <= rl.left + 1, none: document.getElementById('lgNone').hidden }; })()""")
        ok('Light opens the Lighting panel there (only that section)', lay['open'] and lay['title'] == 'Lighting' and lay['tabs'] == ['light'] and lay['none'], lay)
        ok('…and the Composition panel moves aside: nothing overlaps', lay['apart'] and lay['clearOfRail'], lay)
        im0 = await shot(pg)
        await pg.evaluate("window.__viewer.loadLightPreset('dawn')"); await pg.wait_for_timeout(800)
        im1 = await shot(pg)
        ok('a preset lights the scene', diff(im0, im1) > 200, diff(im0, im1))
        inside = await cs(pg, """const V = window.__viewer; let s = null; V.scene.traverse(o => { if (o.isDirectionalLight && o.castShadow) s = o; }); if (!s) return null;
            const c = s.shadow.camera; c.updateMatrixWorld(); const inv = c.matrixWorldInverse, B = V.camera.position.constructor; let out = 0, n = 0;
            a.root().traverse(m => { if (!m.isMesh) return; m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
              for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) { const p = new B(x, y, z).applyMatrix4(inv); n++;
                if (p.x < c.left - 1e-3 || p.x > c.right + 1e-3 || p.y < c.bottom - 1e-3 || p.y > c.top + 1e-3 || -p.z < c.near - 1e-3 || -p.z > c.far + 1e-3) out++; } });
            return [n, out];""")
        ok('…sized to the scene: every model in it is inside the sun’s shadow area', inside and inside[0] > 0 and inside[1] == 0, inside)
        await pg.wait_for_timeout(800)
        now = await pg.evaluate(f"JSON.stringify((window.__viewer.lib.assets.find(a => a.id === '{did}').lighting || {{}}).preset || null)")
        ok('lighting changed in Composition is not saved onto the Viewer’s model', now == duck_light, (now, duck_light))
        # saved with the scene, and opened with it
        await pg.evaluate("document.querySelector('#compPanel [data-a=save]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const i = document.querySelector('.modal input[type=text]'); i.value = 'Dawn ducks'; [...document.querySelectorAll('.modal .macts .btn')].pop().click(); })()"); await pg.wait_for_timeout(600)
        sid = (await cs(pg, "return a.state();"))['scene']['id']
        await pg.evaluate("window.__viewer.loadLightPreset('softbox')"); await pg.wait_for_timeout(400)
        await cs(pg, f"await a.open('{sid}');"); await pg.wait_for_timeout(1000)
        ok('a saved scene keeps its lighting and brings it back when opened', await pg.evaluate("window.__viewer.getRig().preset") == 'dawn', await pg.evaluate("window.__viewer.getRig().preset"))
        bk = await pg.evaluate("(async () => { const b = await window.__viewer.bk.make(false); const r = await window.__viewer.bk.read(b); return JSON.stringify((r.hdr.scenes || []).map(s => !!s.lighting)); })()")
        ok('…and backups carry it', bk == '[true]', bk)
        # leaving puts the Viewer's lighting back
        await pg.evaluate("document.querySelector('#dnav [data-d=viewer]').click()"); await pg.wait_for_timeout(1000)
        ok('back in the Viewer, its own lighting is back exactly', await pg.evaluate(RIG) == viewer_rig, (await pg.evaluate(RIG), viewer_rig))
        ok('…and the side menu has all its sections again', await pg.evaluate("[...document.querySelectorAll('#rail .ritem')].filter(b => getComputedStyle(b).display !== 'none').length") == 5)
        ok('no page errors', not errs, errs)
        await ctx.close()
        # phone: the Lighting sheet and the Composition panel take turns
        ctx = await b.new_context(viewport={'width': 412, 'height': 860}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto('http://localhost:8765/?v=clph'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(500)
        did = await pg.evaluate("window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).id")
        await pg.evaluate("document.querySelector('#dnav [data-d=comp]').click()"); await pg.wait_for_timeout(1500)
        await cs(pg, f"await a.add('{did}');"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#rail .ritem[data-sec=light]').click()"); await pg.wait_for_timeout(800)
        ph = await pg.evaluate("(() => { const P = document.getElementById('panel'), c = document.querySelector('.cpanel'); return { open: !P.classList.contains('hidden'), cpanel: getComputedStyle(c).display, turn: document.getElementById('lgTurn').getBoundingClientRect().height > 0 }; })()")
        ok('on a phone, Lighting opens as a sheet while the Composition panel steps aside', ph['open'] and ph['cpanel'] == 'none' and ph['turn'], ph)
        await pg.evaluate("document.querySelector('#rail .ritem[data-sec=light]').click()"); await pg.wait_for_timeout(600)
        ok('…closing Lighting leaves the view clear, and Scene brings the panel back (v14.42)', await pg.evaluate("getComputedStyle(document.querySelector('.cpanel')).display === 'none'") and await pg.evaluate("(async () => { document.querySelector('#rail .ritem[data-sec=cscene]').click(); await new Promise(r => setTimeout(r, 400)); return getComputedStyle(document.querySelector('.cpanel')).display !== 'none'; })()"))
        ok('no page errors (phone)', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\ncomplight: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
