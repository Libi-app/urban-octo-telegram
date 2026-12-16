/* Libi feature module: Command search (Ctrl+K / ⌘K, or the 🔍 button). Roadmap Phase 2 · Part 3.
   Loaded the first time it's opened; until then it costs nothing. The list of commands comes from the app (X.commands()),
   which builds it fresh each time, so models, collections, lighting presets and feature commands are always current.
   A command: { id, title, group, keywords, hint, need: 'model' | null, run }. */
let X = null, box = null, input = null, list = null, items = [], shown = [], sel = 0, lastFocus = null;
const RECENT_KEY = 'cmd.recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
const remember = id => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recent().filter(x => x !== id)].slice(0, 8))); } catch {} };

/* matching: every word typed must be found in the title or keywords. Word starts count most, then anywhere in a word,
   then letters in order ("wfr" → "wireframe"), so typos of order still land somewhere sensible. */
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
function wordScore(w, title, keys) {
  const t = ' ' + title, k = ' ' + keys;
  if (t.includes(' ' + w)) return title.startsWith(w) ? 12 : 9;
  if (k.includes(' ' + w)) return 7;
  if (title.includes(w)) return 5;
  if (keys.includes(w)) return 4;
  if (w.length >= 3) { let i = 0; for (const ch of title) if (ch === w[i]) i++; if (i === w.length) return 1; }
  return 0;
}
function score(c, words) {
  let s = 0; const title = c._t, keys = c._k;
  for (const w of words) { const v = wordScore(w, title, keys); if (!v) return 0; s += v; }
  return s;
}
function search(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) {
    const r = recent(), byId = new Map(items.map(c => [c.id, c]));
    const rec = r.map(id => byId.get(id)).filter(Boolean).map(c => ({ ...c, group: 'Recent' }));
    const tops = items.filter(c => c.top && !r.includes(c.id));
    return [...rec, ...tops].slice(0, 30);
  }
  const rIdx = new Map(recent().map((id, i) => [id, i]));
  const noModel = !X.model();   /* commands that need a model still show (greyed), just a little lower */
  return items.map(c => { const v = score(c, words); return { c, s: v > 0 ? v + (rIdx.has(c.id) ? 2 - rIdx.get(c.id) * 0.2 : 0) - (noModel && c.need === 'model' ? 0.5 : 0) : 0 }; })
    .filter(x => x.s > -1 && x.s !== 0).sort((a, b) => b.s - a.s || a.c.title.localeCompare(b.c.title)).slice(0, 60).map(x => x.c);
}

function build() {
  box = X.h('div', { class: 'cmdk-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command search', onmousedown: e => { if (e.target === box) close(); } });
  const panel = X.h('div', { class: 'cmdk' });
  input = X.h('input', { class: 'cmdk-in', type: 'search', placeholder: 'Search commands, models, lighting…', 'aria-label': 'Search commands', autocomplete: 'off', spellcheck: 'false',
    role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'cmdkList', 'aria-autocomplete': 'list' });
  list = X.h('div', { class: 'cmdk-list', id: 'cmdkList', role: 'listbox' });
  const foot = X.h('div', { class: 'cmdk-foot' }, X.h('span', null, '↑↓ choose · Enter run · Esc close'), X.h('span', { class: 'cmdk-n' }));
  panel.append(input, list, foot); box.append(panel);
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', onKey);
  list.addEventListener('mousemove', e => { const r = e.target.closest('.cmdk-i'); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; mark(); } });
  list.addEventListener('click', e => { const r = e.target.closest('.cmdk-i'); if (r) run(shown[+r.dataset.i]); });
}
function render() {
  shown = search(input.value); list.textContent = ''; let g = null;
  if (!shown.length) list.append(X.h('div', { class: 'cmdk-empty' }, input.value ? 'Nothing matches “' + input.value + '”.' : 'Start typing to search.'));
  shown.forEach((c, i) => {
    if (c.group !== g) { g = c.group; list.append(X.h('div', { class: 'cmdk-g', role: 'presentation' }, g)); }
    const off = c.need === 'model' && !X.model();
    list.append(X.h('div', { class: 'cmdk-i' + (off ? ' off' : ''), role: 'option', id: 'cmdk-o' + i, 'data-i': i },
      X.h('span', { class: 'cmdk-t' }, c.title), off ? X.h('span', { class: 'cmdk-h' }, 'open a model first') : c.hint ? X.h('kbd', { class: 'cmdk-h' }, c.hint) : null));
  });
  box.querySelector('.cmdk-n').textContent = input.value ? X.plural(shown.length, 'result') : '';
  sel = Math.min(sel, Math.max(0, shown.length - 1)); mark();
}
function mark() {
  list.querySelectorAll('.cmdk-i').forEach(r => { const on = +r.dataset.i === sel; r.classList.toggle('on', on); r.setAttribute('aria-selected', on); if (on) r.scrollIntoView({ block: 'nearest' }); });
  input.setAttribute('aria-activedescendant', shown.length ? 'cmdk-o' + sel : '');
}
function onKey(e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) { sel = (sel + 1) % shown.length; mark(); } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { sel = (sel - 1 + shown.length) % shown.length; mark(); } }
  else if (e.key === 'PageDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 8); mark(); }
  else if (e.key === 'PageUp') { e.preventDefault(); sel = Math.max(0, sel - 8); mark(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (shown[sel]) run(shown[sel]); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  else if (e.key === 'Tab') e.preventDefault();   /* focus stays in the box */
}
async function run(c) {
  if (!c) return;
  if (c.need === 'model' && !X.model()) { X.toast('Open a model first — then “' + c.title + '” works.', 'info', 2600); return; }
  remember(c.id); close(true);
  try { await c.run(); } catch (e) { X.logErr('command ' + c.id, e); X.toast('Could not run “' + c.title + '”: ' + (e.message || e), 'err'); }
}
function open(q) {
  if (!box) build();
  if (box.isConnected) { input.select(); return; }
  lastFocus = document.activeElement;
  items = X.commands().map(c => ({ ...c, _t: norm(c.title), _k: norm((c.keywords || '') + ' ' + (c.group || '')) }));
  document.body.append(box); input.value = q || ''; sel = 0; render();
  requestAnimationFrame(() => input.focus());
}
function close(ran) {
  if (!box || !box.isConnected) return; box.remove();
  if (!ran && lastFocus && lastFocus.focus && lastFocus.isConnected) { try { lastFocus.focus(); } catch {} }
}
export function mount(ctx) {
  X = ctx;
  return { open, close, isOpen: () => !!(box && box.isConnected), search: q => { items = X.commands().map(c => ({ ...c, _t: norm(c.title), _k: norm((c.keywords || '') + ' ' + (c.group || '')) })); return search(q).map(c => c.title); } };
}
