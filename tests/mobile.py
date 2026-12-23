"""v14.50 (owner report + mobile sweep): phones and tablets, real touch (CDP touch events).
  - Pins: the tap that drops a pin doesn't leave the note closing on the next tap; tapping the note box, typing, keyboard up, Save keeps the text;
    Save is a comfortable 44 px.
  - The left tools stay reachable on a phone with a bottom panel open (the column ends above it and scrolls); Backdrop opens once and applies.
  - The camera recovers when the phone never reports a finger lifting (alone or mid-pinch).
  - Advanced viewers opens with its sections closed, closing it closes them, and opening it brings the list into view.
  - A card's ⋯ menu stays on screen above the phone's tab bar; Settings has a close button at the top."""
import os as _os
_HERE = _os.path.dirname(_os.path.abspath(__file__))
exec(open(_os.path.join(_HERE, 'section.py')).read().split('\nasync def main')[0])
import math
CAM = "(() => { const c = window.__viewer.camera, t = window.__viewer.controls.target; return [c.position.x - t.x, c.position.y - t.y, c.position.z - t.z, (window.__viewer.controls._pointers || []).length, window.__viewer.controls.enabled]; })()"
DEV = {'phone': dict(viewport={'width': 412, 'height': 860}, device_scale_factor=2.6), 'tablet': dict(viewport={'width': 820, 'height': 1180}, device_scale_factor=2)}

async def touch(cdp, kind, pts): await cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in pts]})
async def tap(cdp, pg, x, y): await touch(cdp, 'touchStart', [(0, (x, y))]); await pg.wait_for_timeout(60); await touch(cdp, 'touchEnd', []); await pg.wait_for_timeout(350)
async def center(pg, sel): return await pg.evaluate("s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; }", sel)
async def drag(cdp, pg, x0, y0, dx, dy=0, steps=8):
    await touch(cdp, 'touchStart', [(0, (x0, y0))])
    for k in range(1, steps + 1): await touch(cdp, 'touchMove', [(0, (x0 + dx * k / steps, y0 + dy * k / steps))]); await pg.wait_for_timeout(16)
    await touch(cdp, 'touchEnd', []); await pg.wait_for_timeout(300)
def turned(a, b):
    la = math.sqrt(sum(x * x for x in a[:3])) or 1; lb = math.sqrt(sum(x * x for x in b[:3])) or 1
    return sum(x / la * y / lb for x, y in zip(a[:3], b[:3])) < 0.995
HIT = "s => { const e = document.querySelector(s); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === e || e.contains(t)); }"

async def open_page(p, dev):
    b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
    ctx = await b.new_context(is_mobile=True, has_touch=True, **DEV[dev]); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto('http://localhost:8765/?v=mob&engine=webgl'); await pg.wait_for_timeout(1200)
    await pg.evaluate("document.getElementById('lbStart') && document.getElementById('lbStart').click()"); await pg.wait_for_timeout(2500)
    await pg.evaluate("document.querySelector('.wt-skip') && document.querySelector('.wt-skip').click()"); await pg.wait_for_timeout(400)
    await import_and_wait(pg, [DUCK]); await pg.wait_for_timeout(1200)
    return b, pg, await ctx.new_cdp_session(pg), errs

async def main():
    async with async_playwright() as p:
        b, pg, cdp, errs = await open_page(p, 'phone')
        W = await pg.evaluate("[innerWidth, innerHeight]")
        # 1. pins
        c = await center(pg, '#pinBtn'); await tap(cdp, pg, *c)
        await tap(cdp, pg, W[0] / 2, W[1] / 2); await pg.wait_for_timeout(400)
        ok('phone: tapping the model drops a pin and opens its note', await pg.evaluate("!!document.querySelector('.pinpop')"))
        c = await center(pg, '.pinpop textarea'); await tap(cdp, pg, *c)
        ok('phone: tapping the note box keeps the note open (the drop’s own tap left no stale closer)', await pg.evaluate("!!document.querySelector('.pinpop')"))
        await pg.keyboard.type('Beak detail')
        await pg.set_viewport_size({'width': W[0], 'height': int(W[1] * 0.55)}); await pg.wait_for_timeout(500)   # the on-screen keyboard
        sv = await pg.evaluate("(() => { const p = document.querySelector('.pinpop'); if (!p) return null; const s = [...p.querySelectorAll('button')].find(b => /save/i.test(b.textContent)); const r = s.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.height, r.bottom <= innerHeight]; })()")
        ok('phone: with the keyboard up the note stays above it, and Save is at least 44 px tall', sv and sv[3] and sv[2] >= 44, sv)
        if sv: await tap(cdp, pg, sv[0], sv[1])
        await pg.set_viewport_size(DEV['phone']['viewport']); await pg.wait_for_timeout(400)
        txt = await pg.evaluate("(window.__viewer.lib.assets.find(a => /duck/i.test(a.name)).pins || []).map(p => p.t)")
        ok('phone: Save keeps the note', 'Beak detail' in txt, txt)
        await pg.evaluate("document.getElementById('pinBtn').classList.contains('on') && document.getElementById('pinBtn').click()")
        # 2. tools reachable with a bottom panel open; Backdrop
        for sec in ('view', 'light'):
            await pg.evaluate("s => document.querySelector('.ritem[data-sec=' + s + ']').click()", sec); await pg.wait_for_timeout(700)
            ok(f'phone: with the {sec} panel open, Backdrop can still be tapped', await pg.evaluate(HIT, '#vtBg'))
        c = await center(pg, '#vtBg'); await tap(cdp, pg, *c); await pg.wait_for_timeout(1000)
        ok('phone: Backdrop opens one panel', await pg.evaluate("document.querySelectorAll('#bdPop').length") == 1)
        t = await pg.evaluate("(() => { const b = [...document.querySelectorAll('#bdPop .bdt')][2]; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, b.dataset.id]; })()")
        await tap(cdp, pg, t[0], t[1]); await pg.wait_for_timeout(500)
        ok('phone: tapping a backdrop applies it', await pg.evaluate("(async () => (await window.__viewer.feature('backdrop')).state().id)()") == t[2], t)
        await pg.evaluate("document.querySelectorAll('#bdPop').forEach(p => p.remove())")
        await pg.evaluate("document.querySelector('.ritem[data-sec=light]').click()"); await pg.wait_for_timeout(500)   # close it again
        # 3. the camera after a finger lift the phone never reported
        SW = "(n => { window.__sw = n; if (!window.__swOn) { window.__swOn = 1; const f = e => { if (e.pointerType === 'touch' && window.__sw > 0) { window.__sw--; e.stopImmediatePropagation(); } }; addEventListener('pointerup', f, true); addEventListener('pointercancel', f, true); } })"
        cx, cy = W[0] / 2, W[1] * 0.4
        await pg.evaluate(SW, 1); await drag(cdp, pg, cx, cy, 60)
        c0 = await pg.evaluate(CAM); await drag(cdp, pg, cx - 100, cy, 200); c1 = await pg.evaluate(CAM)
        ok('phone: a finger lift that never arrived (the camera thought it was still down): the next swipe turns the camera', c0[3] == 1 and turned(c0, c1) and c1[3] == 0, (c0[3:], c1[3:]))
        await pg.evaluate(SW, 1)
        await touch(cdp, 'touchStart', [(0, (cx - 50, cy))]); await touch(cdp, 'touchStart', [(0, (cx - 50, cy)), (1, (cx + 50, cy))])
        await touch(cdp, 'touchMove', [(0, (cx - 70, cy)), (1, (cx + 70, cy))]); await touch(cdp, 'touchEnd', [(0, (cx - 70, cy))]); await touch(cdp, 'touchEnd', []); await pg.wait_for_timeout(300)
        c2 = await pg.evaluate(CAM); await drag(cdp, pg, cx - 100, cy, 200); c3 = await pg.evaluate(CAM)
        ok('phone: …and the same mid-pinch', turned(c2, c3) and c3[3] == 0, (c2[3:], c3[3:]))
        # 4. Advanced viewers
        await pg.evaluate("document.querySelector('.ritem[data-sec=view]').click()"); await pg.wait_for_timeout(600)
        await pg.evaluate("document.querySelector('details.advgrp > summary').scrollIntoView({ block: 'end' })"); await pg.wait_for_timeout(200)
        c = await center(pg, 'details.advgrp > summary'); await tap(cdp, pg, *c); await pg.wait_for_timeout(900)
        st = await pg.evaluate("(() => { const a = document.querySelector('details.advgrp'), p = a.closest('.panel'); const r = a.querySelector(':scope > details:last-of-type').getBoundingClientRect(), q = p.getBoundingClientRect(); return [a.open, [...a.querySelectorAll(':scope > details')].filter(d => d.open).length, r.bottom <= q.bottom + 2]; })()")
        ok('phone: Advanced viewers opens with every section closed and its list in view', st[0] and st[1] == 0 and st[2], st)
        await pg.evaluate("document.querySelector('details.advgrp [data-g=explode]').open = true"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('details.advgrp').open = false"); await pg.wait_for_timeout(300)
        ok('phone: closing Advanced viewers closes its sections', await pg.evaluate("document.querySelectorAll('details.advgrp > details[open]').length") == 0)
        # 5. card menu and Settings
        await pg.evaluate("location.hash = '#library'"); await pg.wait_for_timeout(1200)
        await pg.evaluate("(() => { const t = [...document.querySelectorAll('button, [role=tab]')].find(b => /^all assets/i.test(b.textContent.trim())); t && t.click(); })()"); await pg.wait_for_timeout(700)
        await pg.evaluate("(() => { const cs = [...document.querySelectorAll('.card')], c = cs[cs.length - 1]; c.scrollIntoView({ block: 'end' }); })()"); await pg.wait_for_timeout(300)
        c = await center(pg, '.card:last-of-type .more') or await pg.evaluate("(() => { const cs = [...document.querySelectorAll('.card .more')], b = cs[cs.length - 1]; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
        await tap(cdp, pg, *c); await pg.wait_for_timeout(500)
        mb = await pg.evaluate("(() => { const m = document.querySelector('.menu'), n = document.getElementById('dnav').getBoundingClientRect(); return m ? [m.getBoundingClientRect().bottom, n.top] : null; })()")
        ok('phone: a card’s ⋯ menu ends above the tab bar (Delete in reach)', mb and mb[0] <= mb[1], mb)
        for _ in range(2): await pg.keyboard.press('Escape')
        await pg.evaluate("document.getElementById('setBtn').click()"); await pg.wait_for_timeout(700)
        await pg.evaluate("document.querySelector('.modal').scrollTop = 400"); await pg.wait_for_timeout(200)
        ok('phone: Settings has a close button that stays at the top', await pg.evaluate(HIT.replace("e.scrollIntoView({ block: 'nearest' }); ", ''), '.modal .mx'))
        c = await center(pg, '.modal .mx'); await tap(cdp, pg, *c)
        ok('phone: …and it closes Settings', not await pg.evaluate("!!document.querySelector('.modal')"))
        ok('phone: no page errors', not errs, errs)
        await b.close()
        # tablet: tools and backdrop reachable, menu on screen
        b, pg, cdp, errs = await open_page(p, 'tablet')
        ok('tablet: Backdrop can be tapped', await pg.evaluate(HIT, '#vtBg'))
        c = await center(pg, '#vtBg'); await tap(cdp, pg, *c); await pg.wait_for_timeout(1000)
        ok('tablet: Backdrop opens one panel', await pg.evaluate("document.querySelectorAll('#bdPop').length") == 1)
        ok('tablet: no page errors', not errs, errs)
        await b.close()
    n = sum(CHECKS); print(f"\nmobile: {n}/{len(CHECKS)}"); sys.exit(0 if n == len(CHECKS) else 1)
asyncio.run(main())
