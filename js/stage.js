// The four stages of the tool: Set up, Draw, Check and Present, in the header. They are not locked:
// any of them, at any time. The homes and areas stay in view in all four. Set up lists what is ready and what is missing;
// the checks always say how they stand (passed, problem, to review, not set, not run), so an empty panel never reads as "all fine".
// The stage in use is a choice of this browser, not of the option.

export const STAGES = ['setup', 'draw', 'check', 'present'];
const plural = (n, s, p = s + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? s : p}`;

// How each check stands. d: { n buildings, sites, overlaps [{a, b}], outside [{b}], near [{a, b}], clear: buildings with a clearance on,
// restricted: areas, within [{b}], sun: null or { stale, bre, pct, sites: [{ name, pct } ] }, vsc: null or { stale, hit } }
// Gives [{ id, name, state, text }]; state: ok, bad (a problem), look (guidance not met: to review), none (not set), run (not worked out)
export function checksOf(d) {
  const names = l => [...new Set(l.flatMap(x => (x.b && x.a ? [x.a.name, x.b.name] : [x.b.name])))].join(', ');
  const r = [], add = (id, name, state, text) => r.push({ id, name, state, text }), empty = !d.n;
  if (empty) add('overlap', 'Overlaps', 'none', 'No buildings');
  else if (d.overlaps.length) add('overlap', 'Overlaps', 'bad', names(d.overlaps)); else add('overlap', 'No overlaps', 'ok', plural(d.n, 'building'));
  if (!d.sites) add('site', 'Inside the site boundary', 'none', 'No boundary');
  else if (empty) add('site', 'Inside the site boundary', 'none', 'No buildings');
  else if (d.outside.length) add('site', 'Outside the site boundary', 'bad', names(d.outside)); else add('site', 'Inside the site boundary', 'ok', plural(d.sites, 'site'));
  if (!d.clear) add('clear', 'Clearance between buildings', 'none', 'Not set');
  else if (d.near.length) add('clear', 'Buildings too close', 'bad', names(d.near)); else add('clear', 'Clearance between buildings', 'ok', d.clear < d.n ? `On ${d.clear} of ${d.n}` : 'All buildings');
  if (!d.restricted) add('restricted', 'Restricted areas', 'none', 'None drawn');
  else if (d.within.length) add('restricted', 'In restricted areas', 'bad', names(d.within)); else add('restricted', 'Clear of restricted areas', 'ok', plural(d.restricted, 'area'));
  const s = d.sun, sun = 'Open space, 2 h of sun';
  if (!s) add('sun', sun, 'run', 'Not run'); else if (s.stale) add('sun', sun, 'run', 'Out of date');
  else if (!s.bre) add('sun', sun, 'run', 'Not 21 Mar, 0 to 24 h'); else if (s.pct === null) add('sun', sun, 'none', 'No boundary');
  else { const low = s.sites.filter(x => x.pct !== null && x.pct < 50); add('sun', sun, low.length || s.pct < 50 ? 'look' : 'ok', low.length && s.sites.length > 1 ? `Under half: ${low.map(x => x.name).join(', ')}` : `${Math.round(s.pct)}%`); }
  const v = d.vsc, vsc = 'Neighbour daylight (VSC)';
  if (!v) add('vsc', vsc, 'run', 'Not run'); else if (v.stale) add('vsc', vsc, 'run', 'Out of date');
  else add('vsc', vsc, v.hit ? 'look' : 'ok', v.hit ? `${v.hit} affected` : 'All meet BRE');
  const first = { bad: 0, look: 1, ok: 2, none: 3, run: 4 };
  return r.sort((a, b) => first[a.state] - first[b.state]);
}
// The three analyses of Check, each on one line with its result. As checksOf, and spaces: { n, low: how many are under the BRE test, or
// null without results }; sun has facades too, the share of them over the target (%)
export function analysesOf(d) {
  const s = d.sun, v = d.vsc, sp = d.spaces || { n: 0, low: null }, pc = x => `${Math.round(x)}%`, r = {};
  r.sun = !s ? { state: 'run', text: 'Not run' } : s.stale ? { state: 'run', text: 'Out of date: calculate again' }
    : { state: !s.bre ? 'run' : s.pct === null ? 'none' : checksOf(d).find(c => c.id === 'sun').state, text: [s.pct !== null && `Open ground ${pc(s.pct)}`, s.facades !== undefined && `facades ${pc(s.facades)}`, !s.bre && 'not the BRE day'].filter(Boolean).join(', ') };
  r.space = !sp.n ? { state: 'none', text: 'None yet' } : !s || s.stale || sp.low === null ? { state: 'run', text: `${plural(sp.n, 'space')}, ${s ? 'out of date' : 'sun not run'}` }
    : { state: !s.bre ? 'run' : sp.low ? 'look' : 'ok', text: (sp.low ? `${sp.low} of ${sp.n} under half` : `${plural(sp.n, 'space')}, at least half in sun`) + (s.bre ? '' : ', not the BRE day') };
  r.vsc = !v ? { state: 'run', text: 'Not run' } : v.stale ? { state: 'run', text: 'Out of date: calculate again' } : { state: v.hit ? 'look' : 'ok', text: v.hit ? `${plural(v.hit, 'neighbour')} affected` : 'All meet BRE' };
  return r;
}
export function tally(list) {
  const n = k => list.filter(c => k.includes(c.state)).length, out = [];
  if (n(['bad'])) out.push(plural(n(['bad']), 'problem'));
  if (n(['look'])) out.push(`${n(['look'])} to review`);
  if (n(['ok'])) out.push(`${n(['ok'])} passed`);
  if (n(['none', 'run'])) out.push(`${n(['none', 'run'])} not checked`);
  return out.join(', ');
}

// Metres between two places on the ground (lat and lon in degrees): good enough to tell a wrong location
export function apart(a, b) {
  const d = Math.PI / 180, x = (b.lon - a.lon) * d * Math.cos((a.lat + b.lat) / 2 * d), y = (b.lat - a.lat) * d;
  return Math.hypot(x, y) * 6371000;
}
export const FAR = 2000; // metres: a saved location further than this from the drawing is pointed out

// What is ready to work on the project and what is missing: { id: { state, text } }
export function setupOf(d) {
  const n = v => Math.round(v).toLocaleString('en-GB'), r = {};
  r.site = d.sites ? { state: 'ok', text: `${plural(d.sites, 'site')}, ${n(d.siteArea)} m²` } : { state: 'none', text: 'Not drawn yet' };
  r.under = d.missing ? { state: 'run', text: `${d.missing} not on this computer` } : d.under ? { state: 'ok', text: plural(d.under, 'underlay') } : { state: 'none', text: 'None yet: a DXF, an image or a PDF' };
  const c = [d.context && plural(d.context, 'building'), d.terrain && 'terrain', d.trees && plural(d.trees, 'tree')].filter(Boolean);
  r.context = c.length ? { state: d.context ? 'ok' : 'none', text: c.join(', ') } : { state: 'none', text: 'None yet: needed for sun and shadows' };
  const far = d.loc && d.real ? apart(d.loc, d.real) : 0;
  r.loc = d.loc && far > FAR ? { state: 'bad', text: `${n(far / 1000)} km away from the site` }
    : d.loc ? { state: 'ok', text: `${d.loc.lat.toFixed(3)}°, ${d.loc.lon.toFixed(3)}°` } : d.real ? { state: 'ok', text: 'From the drawing' } : { state: 'none', text: 'Not set: needed for sun and shadows' };
  r.rules = { state: 'ok', text: `GIA ${n(d.rules.rates.gia * 100)}%, homes of ${[...new Set(d.rules.homeSizes)].map(n).join(' and ')} m²` };
  r.clear = d.clear ? { state: 'ok', text: d.clear < d.n ? `On ${d.clear} of ${plural(d.n, 'building')}` : 'On every building' } : { state: 'none', text: d.n ? 'Not set' : 'Set it once there are buildings' };
  r.restricted = d.restricted ? { state: 'ok', text: plural(d.restricted, 'area') } : { state: 'none', text: 'None drawn' };
  r.extent = d.extent ? { state: 'ok', text: 'Context cut to a frame' } : { state: 'none', text: 'Optional: shows all the context' };
  r.imported = d.importBad ? { state: 'bad', text: `${plural(d.importBad, 'problem')} left out` } : { state: 'ok', text: 'Nothing left out' };
  return r;
}

// ---------- in the page ----------
const PATHS = {
  ok: '<circle cx="10" cy="10" r="8" fill="#16191d"/><path d="M6 10.500l3 3 5-6" fill="none" stroke="#fff" stroke-width="2"/>',
  bad: '<path d="M10 1.500l9 16.500H1z" fill="#b42318"/><path d="M10 7v5M10 14v1.700" fill="none" stroke="#fff" stroke-width="2"/>',
  look: '<path d="M10 1.500l9 16.500H1z" fill="#fff" stroke="#8a4b00" stroke-width="1.600"/><path d="M10 7v5M10 14v1.700" fill="none" stroke="#8a4b00" stroke-width="2"/>',
  none: '<circle cx="10" cy="10" r="7.500" fill="none" stroke="#6b737d" stroke-width="1.500" stroke-dasharray="2.500 2.500"/>',
  run: '<circle cx="10" cy="10" r="7.500" fill="none" stroke="#6b737d" stroke-width="1.500"/><path d="M10 6v4.500l3 2" fill="none" stroke="#6b737d" stroke-width="1.500"/>',
};
const SAYS = { ok: 'Passed', bad: 'Problem', look: 'To review', none: 'Not set', run: 'Not run' };
function icon(state) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('class', 'st'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', SAYS[state]); s.innerHTML = PATHS[state];
  return s;
}

// ctx: status() what checksOf reads, setup() what setupOf reads, siteChecks() [{ name, overlap, site, sun }] or null with one site or none,
// moved(from, to) after the panel changed width, selected() the name of what is selected or null
export function makeStages(ctx) {
  const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const aside = document.querySelector('aside'), nav = $('stages'), KEY = 'kca-stage';
  let now = null;
  const badge = (id, n) => { const b = $(id); b.hidden = !n; b.textContent = n || ''; b.title = n ? plural(n, 'problem') : ''; };

  function go(s, keep = true) {
    if (!STAGES.includes(s)) s = 'draw';
    const was = now; if (was === s) return;
    now = s; document.body.dataset.stage = s; aside.dataset.stage = s;
    for (const b of nav.querySelectorAll('[data-stage]')) b.setAttribute('aria-pressed', String(b.dataset.stage === s));
    for (const p of aside.querySelectorAll('.spane')) p.hidden = p.dataset.stage !== s;
    if (s !== 'check') wide(false);
    if (keep) try { localStorage.setItem(KEY, s); } catch { /* blocked: the stage is not kept */ }
    refresh();
    ctx.moved(was, s);
  }
  // All the figures side by side, over the drawing: the same tables as in the tabs of Draw, lent while it is open
  function wide(on) {
    if ($('wide').hidden === !on) return;
    $('wide').hidden = !on; $('wideopen').setAttribute('aria-pressed', String(on)); $('wideopen').textContent = on ? 'Close table' : 'Open table';
    $(on ? 'c-figs' : 'p-figs').append($('figbox')); $(on ? 'c-list' : 'p-all').append($('listbox'));
    if (on) refresh();
  }
  function open(step) { // a step of Set up, opened and in view
    go('setup');
    const d = $('st-' + step); if (!d) return;
    d.open = true; d.scrollIntoView({ block: 'nearest' }); d.querySelector('summary').focus({ preventScroll: true });
  }
  // What the button of a check that is not set does, in Check
  const ACT = { clear: ['Set', () => open('clear')], restricted: ['Draw', () => open('restricted')], site: ['Draw', () => open('site')] };
  function refresh() {
    const d = ctx.status(), list = checksOf(d), S = setupOf(ctx.setup()), bad = list.filter(c => c.state === 'bad').length;
    badge('b-check', bad); badge('b-setup', Object.entries(S).filter(([k, x]) => x.state === 'bad' && !(k === 'imported' && $('ibox').hidden)).length);
    $('chksay').textContent = tally(list);
    const row = c => {
      const e = el('div', { className: `crow ${c.state}` }, icon(c.state), el('span', { textContent: c.name }), el('b', { textContent: c.text, title: c.text })), [t, f] = (now === 'check' && c.state === 'none' && ACT[c.id]) || [];
      if (t && ctx.setup().n + (c.id === 'site') > 0) e.append(Object.assign(el('button', { textContent: t }), { onclick: f }));
      return e;
    };
    $('checks').replaceChildren(...list.filter(c => c.state !== 'bad').map(row)); // the problems have their own box, with how far and a button
    if (!$('wide').hidden) { // each check for each site
      const per = ctx.siteChecks(), cell = (state, text) => el('td', {}, el('span', { className: `mark ${state}` }, icon(state), text));
      $('ctab').replaceChildren(el('table', { id: 'ctable' }, ...(per ? [el('tr', {}, ...['', ...per.map(s => s.name)].map(x => el('th', { textContent: x })))] : []),
        ...list.map(c => el('tr', {}, el('td', { textContent: c.name }), ...(per ? per.map(s => cell(s[c.id]?.state ?? c.state, s[c.id]?.text ?? (c.state === 'ok' ? 'Passed' : c.text))) : [cell(c.state, c.text)])))));
    }
    const fill = (d, x) => { d.querySelector('.sic').replaceChildren(icon(x.state)); const t = d.querySelector('.stx'); t.textContent = x.text; t.className = 'stx ' + x.state; };
    for (const [k, x] of Object.entries(analysesOf(d))) fill($('an-' + k), x);
    for (const [k, x] of Object.entries(S)) {
      const d = $('st-' + k); if (!d) continue;
      fill(d, x);
    }
    const miss = Object.entries(S).filter(([k, x]) => k !== 'extent' && (x.state === 'none' || x.state === 'run')).length, fix = +$('b-setup').textContent || 0;
    $('setsay').textContent = [fix && `${fix} to fix`, miss && `${miss} to do`].filter(Boolean).join(', ') || 'All set';
    const before = [...(S.loc.state === 'bad' ? [{ state: 'bad', name: 'Location for the sun', text: S.loc.text }] : []), ...list.filter(c => c.state !== 'ok')];
    $('before').replaceChildren(...(before.length ? before.map(row) : [row({ state: 'ok', name: 'Every check passed', text: '' })]));
    const who = ctx.selected(); $('selgo').hidden = !who || now === 'draw' || now === 'check'; $('selname').textContent = who || '';
  }
  for (const b of nav.querySelectorAll('[data-stage]')) b.onclick = () => { b.blur(); go(b.dataset.stage); };
  $('selbtn').onclick = () => go('draw');
  $('before').onclick = () => go('check');
  $('wideopen').onclick = () => { $('wideopen').blur(); wide($('wide').hidden); };
  $('wideclose').onclick = () => wide(false);
  // The menus of the header and of the tools: one open at a time; a choice, a click outside or Esc closes them
  const menus = [...document.querySelectorAll('details.menu')];
  for (const m of menus) {
    m.addEventListener('toggle', () => { if (m.open) for (const o of menus) if (o !== m) o.open = false; });
    m.addEventListener('click', e => { if (e.target.closest('button')) m.open = false; });
  }
  addEventListener('pointerdown', e => { for (const m of menus) if (m.open && !m.contains(e.target)) m.open = false; }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') { const m = menus.find(x => x.open); if (m) { m.open = false; e.stopPropagation(); } else if (!$('wide').hidden && !document.querySelector('dialog[open]')) { wide(false); e.stopPropagation(); } } }, true);

  return { go, open, refresh, get now() { return now; }, kept: () => { try { return localStorage.getItem(KEY); } catch { return null; } } };
}
