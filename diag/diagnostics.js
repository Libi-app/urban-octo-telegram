/* Libi — "Copy diagnostics" (Settings → Help & diagnostics).
   Loaded only when the button is pressed. Collects device, browser, graphics and app facts plus recent errors as plain text
   so problems on devices and browsers that can't be tested remotely (phones, Safari, Firefox) can be reported.
   Contains no model files and no model names. */

async function gpuFacts(V) {
  const out = {};
  try {
    if (V.gpu().IS_GPU && navigator.gpu) {
      const a = await navigator.gpu.requestAdapter();
      const i = a && (a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : null));
      if (i) Object.assign(out, { vendor: i.vendor || '', architecture: i.architecture || '', device: i.device || '', description: i.description || '' });
      if (a && a.limits) out.maxTexture = a.limits.maxTextureDimension2D;
    } else {
      const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
      if (gl) {
        const x = gl.getExtension('WEBGL_debug_renderer_info');
        out.vendor = x ? gl.getParameter(x.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
        out.description = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        out.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
      }
    }
  } catch (e) { out.error = String(e && e.message || e); }
  return out;
}

async function storageFacts() {
  const out = {};
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); out.usedMB = Math.round((e.usage || 0) / 1048576); out.quotaMB = Math.round((e.quota || 0) / 1048576); } } catch {}
  try { if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted(); } catch {}
  return out;
}

const ms = v => v == null ? '?' : v + ' ms';

export async function collectDiagnostics(V) {
  const app = V.info(), gpu = await gpuFacts(V), st = await storageFacts(); let off = {}; try { off = await V.offline(); } catch {}
  const nav = performance.getEntriesByType('navigation')[0];
  const uaData = navigator.userAgentData;
  let platform = navigator.platform || '';
  try { if (uaData && uaData.getHighEntropyValues) { const h = await uaData.getHighEntropyValues(['platformVersion', 'model', 'fullVersionList']); platform = `${uaData.platform} ${h.platformVersion || ''}${h.model ? ' · ' + h.model : ''}`; } } catch {}
  const lines = [
    `Libi diagnostics — ${new Date().toISOString()}`,
    `App: release ${app.release} · three r${app.three} · ${app.inArtifact ? 'claude.ai artifact' : (location.host || 'local file')} · layout ${app.layout} · view ${app.view} · saving files: ${app.downloads}`,
    `Browser: ${navigator.userAgent}`,
    `Platform: ${platform} · ${navigator.hardwareConcurrency || '?'} CPU threads · ${navigator.deviceMemory ? navigator.deviceMemory + ' GB memory (approx.)' : 'memory not reported'} · touch ${navigator.maxTouchPoints || 0}`,
    `Screen: ${screen.width}×${screen.height} · window ${innerWidth}×${innerHeight} · device pixel ratio ${devicePixelRatio}`,
    `Renderer: ${app.renderer}${app.rendererWhy ? ' (' + app.rendererWhy + ')' : ''} · canvas ${app.canvas.join('×')} at ${app.pixelRatio}x`,
    `Graphics card: ${[gpu.vendor, gpu.architecture, gpu.device, gpu.description].filter(Boolean).join(' · ') || 'not reported by the browser'} · max texture ${app.maxTexture} · max render size ${app.maxRender}${gpu.error ? ' · error: ' + gpu.error : ''}`,
    `Quality: ${app.quality} · device tier ${app.tier} · adaptive ${app.adaptive ? 'on' : 'off'} · LOD ${app.lod ? 'on' : 'off'} · lighting ${app.lighting}`,
    `Storage: ${app.storage} · ${app.libraryModels} models, ${app.collections} collections · last full backup ${app.lastBackup} · ${st.usedMB != null ? st.usedMB + ' MB used of ' + st.quotaMB + ' MB' : 'size not reported'} · kept permanently: ${st.persisted == null ? 'unknown' : st.persisted ? 'yes' : 'no'}`,
    `Open model: ${app.model ? `${app.model.format || '?'} · ${app.model.tris != null ? app.model.tris.toLocaleString('en-US') + ' triangles' : '?'} · ${app.model.meshes != null ? app.model.meshes + ' meshes' : ''}` : 'none'}`,
    `Offline support: ${navigator.serviceWorker && navigator.serviceWorker.controller ? 'active' : 'not active'} · ${off.state === 'ready' ? 'all ' + off.total + ' files saved' : off.state === 'unavailable' ? 'not available here' : (off.files || 0) + ' of ' + (off.total || '?') + ' files saved'} · online ${navigator.onLine ? 'yes' : 'no'}`,
    `Startup: page ${nav ? Math.round(nav.transferSize / 1024) + ' KB, loaded in ' + Math.round(nav.domContentLoadedEventEnd) + ' ms' : 'not measured'} · app code started ${ms(app.marks.module)} · renderer ${ms(app.marks.renderer)} · environment ${ms(app.marks.environment)} · ready ${ms(app.marks.ready)}${performance.memory ? ' · script memory ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : ''}`,
    ...(app.drags && app.drags.length ? ['Camera drags (latest last):', ...app.drags.map(d => `  ${d.kind}: ${d.secs} s · ${d.fps} fps (slowest ${d.slowMs} ms) · draw ${d.drawMs} ms (slow ${d.drawSlowMs}) · ${d.movesPerSec} pointer moves/s · long tasks ${d.long}${d.long ? ' (max ' + d.longMax + ' ms)' : ''} · page scrolls ${d.scroll} · ${d.pr}x · ${d.view}`)] : ['Camera drags: none yet (drag the view, then copy again)']),
    '',
    app.errors.length ? `Recent errors (${app.errors.length}):` : 'Recent errors: none',
    ...app.errors.map(e => '  ' + String(e).slice(0, 400)),
  ];
  return lines.join('\n');
}

function dialog(text, note) {
  const ov = document.createElement('div'); ov.className = 'modal-ov';
  const box = document.createElement('div'); box.className = 'modal wide'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const h = document.createElement('h4'); h.textContent = 'Diagnostics';
  const p = document.createElement('p'); p.className = 'hint'; p.textContent = note;
  const ta = document.createElement('textarea'); ta.value = text; ta.readOnly = true; ta.style.cssText = 'width:100%;height:46vh;font:12px/1.4 ui-monospace,monospace';
  const close = () => { ov.remove(); removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const cp = document.createElement('button'); cp.className = 'btn'; cp.textContent = 'Copy';
  cp.onclick = async () => { try { await navigator.clipboard.writeText(text); cp.textContent = 'Copied ✓'; } catch { ta.focus(); ta.select(); p.textContent = 'Copying was blocked here. The text is selected — copy it with Ctrl+C (or long-press on a phone).'; } };
  const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Done'; b.onclick = close;
  const row = document.createElement('div'); row.className = 'macts'; row.append(cp, b);
  box.append(h, p, ta, row); ov.append(box); document.body.append(ov);
  addEventListener('keydown', onKey, true); ov.addEventListener('pointerdown', e => { if (e.target === ov) close(); });
  return ta;
}

/* Library footer "Diagnostics": show the report with a Copy button. */
export async function showDiagnostics(V) { dialog(await collectDiagnostics(V), 'If something fails, copy this and send it over. It has no model files or model names.'); }

/* Settings "Copy diagnostics": copy straight away; where the clipboard is blocked (some phones, embedded frames) show it selected. */
export async function copyDiagnostics(V) {
  const text = await collectDiagnostics(V);
  try { await navigator.clipboard.writeText(text); return { copied: true, text }; } catch {}
  const ta = dialog(text, 'Copying was blocked here. Select all of the text below and copy it.'); ta.focus(); ta.select();
  return { copied: false, text };
}
