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
import asyncio, sys, glob, json, sys
from playwright.async_api import async_playwright
PHONE = 'phone' in sys.argv
GTO=sorted(glob.glob(FIX + 'sweep/*'))
SKIP = r"/delete|remove|clear lib|erase|reset all|replace|download|export|backup|restore|record|screenshot|sign|upload|import|choose|pick|browse|install|report|copy|share|print|contact sheet|open file|add files|close|✕|×/i"
SWEEP = r"""
async (sec) => {
  const V = window.__viewer, errs0 = V.errs().length, out = { sec, clicked: 0, changed: 0, errs: [], slow: [] };
  const skip = %s;
  const rail = document.querySelector('.ritem[data-sec=' + sec + ']'); if (rail) { rail.click(); await new Promise(r => setTimeout(r, 250)); }
  const root = document.getElementById('tab-' + sec) || document.querySelector('[data-tab=' + sec + ']') || document.querySelector('#panel');
  if (!root) return { sec, err: 'no root' };
  root.querySelectorAll('details').forEach(d => d.open = true); await new Promise(r => setTimeout(r, 100));
  const vis = el => el.getClientRects().length > 0 && !el.disabled;
  const els = [...root.querySelectorAll('button, input, select')].filter(vis);
  for (const el of els) {
    const label = (el.textContent || el.title || el.getAttribute('aria-label') || el.id || el.name || '').trim().slice(0, 40);
    if (skip.test(label) || skip.test(el.id || '') || el.type === 'file' || el.type === 'color' || el.closest('#libi')) continue;
    const t0 = performance.now();
    try {
      if (el.tagName === 'SELECT') { for (const o of [...el.options].slice(0, 6)) { el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 40)); } out.changed++; }
      else if (el.type === 'range') { const v0 = el.value; el.value = el.max; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.value = el.min; el.dispatchEvent(new Event('input', { bubbles: true })); el.value = v0; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); out.changed++; }
      else if (el.type === 'checkbox') { el.click(); await new Promise(r => setTimeout(r, 60)); el.click(); out.clicked++; }
      else if (el.type === 'text' || el.type === 'number' || el.type === 'search') { continue; }
      else { el.click(); out.clicked++; }
    } catch (e) { out.errs.push(label + ': ' + e.message); }
    await new Promise(r => setTimeout(r, 120));
    const dt = performance.now() - t0; if (dt > 400) out.slow.push(label + ' ' + Math.round(dt) + 'ms');
    // close any modal/menu that opened
    document.querySelectorAll('.modal:not([hidden]) .mclose, .menu .mclose').forEach(b => b.click());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const e2 = V.errs(); if (e2.length > errs0 + out.errs.length) out.errs.push('after "' + label + '": ' + e2[e2.length - 1].slice(0, 220));
  }
  return out;
}
""" % SKIP
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel=CHANNEL, args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        ctx = await b.new_context(**({'viewport':{'width':390,'height':844},'has_touch':True,'is_mobile':True,'device_scale_factor':2} if PHONE else {'viewport':{'width':1366,'height':800}}))
        pg = await ctx.new_page(); perr=[]; pg.on('pageerror', lambda e: perr.append(str(e)[:300])); pg.on('dialog', lambda d: asyncio.ensure_future(d.dismiss()))
        await pg.goto('http://localhost:8765/?v=sweep'); await pg.wait_for_timeout(1500)
        await pg.click('#lbStart'); await pg.wait_for_timeout(2500)
        await import_and_wait(pg, GTO)
        for sec in ['view','scene','mat','light','info']:
            r = await pg.evaluate(SWEEP, sec)
            ALLR.append(r if isinstance(r, dict) else {}); print(json.dumps(r)[:1500])
        print('pageerrors', perr[:5])
        allerrs = await pg.evaluate("window.__viewer.errs().slice(-8)"); print('allerrs', allerrs)
        await b.close()
        bad = bool(perr) or bool(allerrs) or any(x.get('errs') for x in ALLR)
        print('\nsweep:', 'FAIL' if bad else 'PASS', '(errors found)' if bad else '(no errors in any section)'); sys.exit(1 if bad else 0)
ALLR = []
asyncio.run(main())
