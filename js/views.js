// Saved 3D views: the list beside Perspective. Each view keeps its camera, axonometric or perspective, its section box and
// its style (Model, Sketch or colours by use), all put back when it is picked, and Presentation makes its page with them.
// The three dots of a view change its settings; the section lines (secs.js) have them too, and the aerial view, which is Home, its style.
// The order of the list, changed by dragging or with Move up and Move down, is the one of the pages: that of opt.views and of project.sections. A view: { name, kind, pos, tgt, half, zoom, section?, style? } (view.getView);
// one saved before styles were kept has none: picking it leaves the style in use.
import { STYLES, HOME, viewRows, readPres, tagOf } from './pres.js';
import { KINDS, asKind } from './cam.js';
import { camOf, toKind } from './secs.js';

export const nextName = list => { let k = list.length + 1; while (list.some(v => v.name === `View ${k}`)) k++; return `View ${k}`; };
// A new name, also where Presentation knows the view by it
export function rename(opt, v, name) {
  const p = opt.pres, was = v.name;
  if (p?.views && Object.hasOwn(p.views, was)) { p.views = Object.fromEntries(Object.entries(p.views).filter(([k]) => k !== name).map(([k, q]) => [k === was ? name : k, q])); }
  if (p?.cover?.view === was) p.cover.view = name;
  v.name = name;
}

// The list with one of its things in the place of another
export function placed(list, from, to) { const l = [...list]; if (from in l && to in l) l.splice(to, 0, ...l.splice(from, 1)); return l; }

// ctx: view, opt(), change(f), toast(text), fly(view, to), secs() (the section lines), style() and setStyle(id), home() (flies there), stage
export function makeViews(ctx) {
  const { view } = ctx, list = () => ctx.opt().views || [], button = document.getElementById('views');
  const el = (tag, props = {}, ...kids) => { const { aria, ...p } = props, e = Object.assign(document.createElement(tag), p); for (const [k, v] of Object.entries(aria || {})) e.setAttribute(`aria-${k}`, v); e.append(...kids); return e; };
  let now = null, set = null, naming = null, held = null; // held: the key of the row being dragged; now: the name of the view just picked, until the camera moves; the key of the row whose settings are open, and of the one being named ('new': a new view)
  const box = el('div', { id: 'vlist', hidden: true }); ctx.stage.append(box);
  const find = n => list().find(v => v.name === n), box3 = () => { const p = ctx.opt().project.section; return p?.on ? p : null; };

  function go(v) {
    ctx.secs()?.out(false);
    if (v.section !== undefined && JSON.stringify(v.section) !== JSON.stringify(box3())) ctx.change(() => { const p = ctx.opt().project; if (v.section) p.section = structuredClone(v.section); else p.section.on = false; }); // the view's section box
    ctx.setStyle(styleOf(v.name));
    ctx.fly(view, v); now = v.name;
    refresh();
  }
  const known = () => viewRows(ctx.opt(), readPres(ctx.opt().pres)), styleOf = name => known().find(r => r.name === name).style; // as Presentation takes them
  function goHome() { ctx.secs()?.out(false); ctx.setStyle(styleOf(HOME)); ctx.home(); now = HOME; refresh(); }
  const ofHome = () => { const r = known()[0]; return { key: 'home', name: r.title, kind: r.kind, style: r.style, on: now === HOME, go: goHome, tip: 'The whole scheme, or the Home of the view cube when one is set',
    toStyle: k => { ctx.change(() => { const o = ctx.opt(), P = readPres(o.pres); P.views[HOME] = { on: r.on, style: k }; o.pres = P; }); goHome(); } }; };
  const taken = () => ({ ...view.getView(), section: view.crop.box, style: ctx.style() }); // what is on screen
  // The rows: a view and a section line each with what its settings do. A setting changed is shown at once
  const ofView = v => ({ key: `v:${v.name}`, name: v.name, kind: v.kind, style: styleOf(v.name), on: now === v.name, go: () => go(v),
    toKind: k => { ctx.change(() => Object.assign(v, asKind(v, k))); go(find(v.name)); }, toStyle: k => { ctx.change(() => { v.style = k; }); go(find(v.name)); },
    update: () => { ctx.change(() => Object.assign(v, taken())); now = v.name; },
    rename: n => { if (n === v.name) return true; if (find(n)) return false; if (now === v.name) now = n; if (set === `v:${v.name}`) set = `v:${n}`; ctx.change(() => rename(ctx.opt(), v, n)); return true; },
    remove: () => { if (now === v.name) now = null; ctx.change(() => { const l = ctx.opt().views; l.splice(l.indexOf(v), 1); }); ctx.toast(`View "${v.name}" deleted. Ctrl+Z brings it back.`); } });
  const ofSection = s => { const S = ctx.secs(), put = f => { S.put(s.id, f); now = null; S.open(s.id); }; return { key: `s:${s.id}`, name: s.name, kind: s.kind || 'axo', style: styleOf(`section ${s.id}`), on: now === null && S.active === s.id, go: () => { now = null; S.open(s.id); refresh(); },
    toKind: k => put(q => toKind(q, k)), toStyle: k => put(q => ({ ...q, style: k })),
    update: S.active === s.id ? () => { const v = view.getView(); S.put(s.id, q => ({ ...toKind({ ...q, cam: undefined }, v.kind), style: ctx.style(), cam: camOf(q, v) })); } : null,
    straight: s.cam ? () => put(({ cam: _, ...q }) => q) : null,
    rename: n => { if (n !== s.name) S.put(s.id, q => ({ ...q, name: n.slice(0, 40) })); return true; },
    remove: () => S.remove(s.id) }; };
  // The groups, each in its order; to: moves a row to the place of another of its group
  const groups = () => { const sec = ctx.secs()?.list() || []; return [[ofHome()],
    list().map((v, i, l) => ({ ...ofView(v), i, n: l.length, to: j => ctx.change(() => { ctx.opt().views = placed(ctx.opt().views, i, j); }) })),
    sec.map((s, i, l) => ({ ...ofSection(s), i, n: l.length, to: j => ctx.change(() => { const p = ctx.opt().project; p.sections = placed(p.sections, i, j); }) }))]; };
  const rowsNow = () => groups().flat();

  function name(input, keep) {
    const was = naming, n = input.value.trim(); if (was === null) return;
    naming = null;
    if (keep && n) {
      if (was !== 'new') { if (rowsNow().find(r => r.key === was)?.rename(n) === false) ctx.toast(`There is already a view named "${n}".`); }
      else {
        const other = find(n);
        ctx.change(() => { const o = ctx.opt(); o.views ??= []; if (other) Object.assign(other, taken()); else o.views.push({ name: n, ...taken() }); });
        now = n; ctx.toast(`View "${n}" ${other ? 'updated' : 'saved'}. Save the option to keep it.`);
      }
    }
    refresh();
  }
  function nameBox(value) {
    const i = el('input', { value, maxLength: 200, autocomplete: 'off', aria: { label: 'Name of the view' } });
    i.onkeydown = e => { if (e.key === 'Enter') name(i, true); else if (e.key === 'Escape') name(i, false); else return; e.preventDefault(); e.stopPropagation(); };
    i.onblur = () => name(i, true);
    return i;
  }
  const choice = (label, options, value, f) => { const s = el('select', { aria: { label } }, ...options.map(([k, t]) => new Option(t, k))); s.value = value; s.onchange = () => f(s.value); return el('label', {}, label, s); };
  function settings(r) {
    const act = (text, title, f, more) => el('button', { type: 'button', textContent: text, title, onclick: f, ...more });
    return el('div', { className: 'vset' },
      ...(r.toKind ? [choice('Camera', Object.entries(KINDS), r.kind, r.toKind)] : []),
      choice('Style', [['model', STYLES.model], ['sketch', STYLES.sketch], ['plain', 'None (colours by use)']], r.style, r.toStyle),
      ...(r.straight ? [el('div', { className: 'vacts' }, act('Look straight on', 'Back to the section seen square to its line', r.straight))] : []),
      ...(r.n > 1 ? [el('div', { className: 'vacts' }, act('Move up', 'Earlier in the list and in Presentation', () => r.to(r.i - 1), { disabled: !r.i }), act('Move down', 'Later in the list and in Presentation', () => r.to(r.i + 1), { disabled: r.i === r.n - 1 }))] : []),
      ...(!r.remove ? [] : [el('div', { className: 'vacts' },
        act('Update', r.update ? 'Save what is on screen here: the camera, the style and the section box' : 'Open the section first, then turn it as you want it', () => { r.update(); refresh(); ctx.toast(`"${r.name}" updated.`); }, { disabled: !r.update }),
        act('Rename', 'Give it another name', () => { naming = r.key; draw(); }),
        act('Delete', 'Delete it', () => { set = null; r.remove(); }))]));
  }
  function draw() {
    if (box.hidden) return;
    const row = r => {
      const open = set === r.key, tag = tagOf(r), drag = r.n > 1 && naming !== r.key;
      const line = el('div', { className: 'vrow', draggable: drag },
        naming === r.key ? nameBox(r.name) : el('button', { type: 'button', className: 'vgo', title: r.tip || (drag ? `${r.name}. Drag it to change the order` : r.name), aria: { current: r.on }, onclick: () => { show(false); r.go(); } }, el('span', { textContent: r.name }), el('small', { textContent: tag })),
        el('button', { type: 'button', className: 'vdots', textContent: '⋯', title: `Settings of "${r.name}": camera, style, name`, aria: { label: `Settings of ${r.name}`, expanded: open }, onclick: () => { set = open ? null : r.key; draw(); } }));
      const mark = c => { line.classList.toggle('over', c === 'over'); line.classList.toggle('under', c === 'under'); };
      const from = () => (held && held !== r.key && held[0] === r.key[0] ? rowsNow().find(x => x.key === held) : null); // only among its own kind
      if (drag) Object.assign(line, {
        ondragstart: e => { held = r.key; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.name); }, ondragend: () => { held = null; },
        ondragover: e => { const f = from(); if (!f) return; e.preventDefault(); mark(f.i > r.i ? 'over' : 'under'); }, ondragleave: () => mark(),
        ondrop: e => { const f = from(); e.preventDefault(); mark(); held = null; f?.to(r.i); },
      });
      return el('div', { className: open ? 'vone open' : 'vone' }, line, ...(open ? [settings(r)] : []));
    };
    const [home, saved, cut] = groups();
    box.replaceChildren(...[...home, ...saved].map(row), ...(cut.length ? [el('p', { textContent: 'Sections' }), ...cut.map(row)] : []),
      naming === 'new' ? el('div', { className: 'vrow' }, nameBox(nextName(list()))) : el('button', { type: 'button', className: 'vsave', textContent: 'Save this view…', title: 'Keeps the camera, axonometric or perspective, the style and the section box', onclick: () => { naming = 'new'; draw(); } }));
    const i = box.querySelector('input'); if (i) { i.focus(); i.select(); }
  }
  function show(on) {
    if (on === !box.hidden) return;
    box.hidden = !on; button.setAttribute('aria-expanded', on); naming = null; if (!on) set = null;
    if (!on) return;
    place(); draw();
  }
  function place() { // under its button, which moves as the bar changes with the style
    const a = button.getBoundingClientRect(), s = ctx.stage.getBoundingClientRect();
    box.style.top = `${a.bottom - s.top + 4}px`; box.style.left = `${Math.max(8, Math.min(a.left - s.left, s.width - 288))}px`;
  }
  function refresh() { // also when the option changes: a view may have gone
    if (now !== null && now !== HOME && !find(now)) now = null;
    if (set !== null && !rowsNow().some(r => r.key === set)) set = null;
    const s = ctx.secs(), sec = now === null && s?.active ? s.list().find(x => x.id === s.active) : null;
    button.textContent = `${now === HOME ? 'Aerial view' : now ?? sec?.name ?? 'Views'} ▾`;
    if (!box.hidden) place();
    if (naming === null) draw();
  }
  button.onclick = () => { button.blur(); show(box.hidden); };
  addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && e.target !== button) { const i = box.querySelector('input'); if (i) name(i, true); show(false); } }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.stopImmediatePropagation(); show(false); } }, true);
  return { refresh, moved() { if (now !== null) { now = null; refresh(); } }, close: () => show(false) };
}
