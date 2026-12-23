// Saved 3D views: the list beside Perspective. Each view keeps its camera, axonometric or perspective, its section box and
// its style (Model, Sketch or colours by use), all put back when it is picked, and Presentation makes its page with them.
// The three dots of a view change its settings. A view: { name, kind, pos, tgt, half, zoom, section?, style? } (view.getView);
// one saved before styles were kept has none: picking it leaves the style in use.
import { STYLES } from './pres.js';
import { TAN, FAR } from './view.js';

export const KINDS = { axo: 'Axonometric', persp: 'Perspective' };
// The same view in the other kind of camera, from the same side and at the same size (as View.setAxo does live)
export function asKind(v, kind) {
  if (v.kind === kind) return v;
  const d = Math.hypot(...v.pos.map((p, i) => p - v.tgt[i])) || 1, axo = kind === 'axo', half = axo ? d * TAN : v.half, far = axo ? FAR : v.half / v.zoom / TAN;
  return { ...v, kind, half, zoom: axo ? 1 : v.zoom, pos: v.tgt.map((t, i) => t + (v.pos[i] - t) / d * far) };
}
export const nextName = list => { let k = list.length + 1; while (list.some(v => v.name === `View ${k}`)) k++; return `View ${k}`; };
// A new name, also where Presentation knows the view by it
export function rename(opt, v, name) {
  const p = opt.pres, was = v.name;
  if (p?.views && Object.hasOwn(p.views, was)) { p.views = Object.fromEntries(Object.entries(p.views).filter(([k]) => k !== name).map(([k, q]) => [k === was ? name : k, q])); }
  if (p?.cover?.view === was) p.cover.view = name;
  v.name = name;
}

// ctx: view, opt(), change(f), toast(text), fly(view, to), secs() (the section lines), style() and setStyle(id), stage
export function makeViews(ctx) {
  const { view } = ctx, list = () => ctx.opt().views || [], button = document.getElementById('views');
  const el = (tag, props = {}, ...kids) => { const { aria, ...p } = props, e = Object.assign(document.createElement(tag), p); for (const [k, v] of Object.entries(aria || {})) e.setAttribute(`aria-${k}`, v); e.append(...kids); return e; };
  let now = null, set = null, naming = null; // names: the view just picked, until the camera moves; the one whose settings are open; the one being named ('' for a new one)
  const box = el('div', { id: 'vlist', hidden: true }); ctx.stage.append(box);
  const find = n => list().find(v => v.name === n), box3 = () => { const p = ctx.opt().project.section; return p?.on ? p : null; };

  function go(v) {
    ctx.secs()?.out(false);
    if (v.section !== undefined && JSON.stringify(v.section) !== JSON.stringify(box3())) ctx.change(() => { const p = ctx.opt().project; if (v.section) p.section = structuredClone(v.section); else p.section.on = false; }); // the view's section box
    if (v.style) ctx.setStyle(v.style);
    ctx.fly(view, v); now = v.name;
    refresh();
  }
  const taken = () => ({ ...view.getView(), section: view.crop.box, style: ctx.style() }); // what is on screen
  function edit(v, f) { ctx.change(() => f(v)); go(find(v.name)); } // a setting changed: the view is shown with it

  function name(input, keep) {
    const was = naming, n = input.value.trim(); if (was === null) return;
    naming = null;
    if (keep && n) {
      const other = find(n);
      if (was) {
        if (n !== was && other) ctx.toast(`There is already a view named "${n}".`);
        else if (n !== was) { const v = find(was); if (now === was) now = n; if (set === was) set = n; ctx.change(() => rename(ctx.opt(), v, n)); }
      } else {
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
  function settings(v) {
    const act = (text, title, f) => el('button', { type: 'button', textContent: text, title, onclick: f });
    return el('div', { className: 'vset' },
      choice('Camera', Object.entries(KINDS), v.kind, k => edit(v, q => Object.assign(q, asKind(q, k)))),
      choice('Style', [...(v.style ? [] : [['', 'As on screen']]), ['model', STYLES.model], ['sketch', STYLES.sketch], ['plain', STYLES.plain]], v.style || '', k => edit(v, q => { q.style = k; })),
      el('div', { className: 'vacts' },
        act('Update', 'Save what is on screen as this view: the camera, the style and the section box', () => { ctx.change(() => Object.assign(v, taken())); now = v.name; refresh(); ctx.toast(`View "${v.name}" updated.`); }),
        act('Rename', 'Give this view another name', () => { naming = v.name; draw(); }),
        act('Delete', 'Delete this view', () => { if (now === v.name) now = null; set = null; ctx.change(() => { const l = ctx.opt().views; l.splice(l.indexOf(v), 1); }); ctx.toast(`View "${v.name}" deleted. Ctrl+Z brings it back.`); })));
  }
  function draw() {
    if (box.hidden) return;
    const rows = list().map(v => {
      const open = set === v.name, tag = [v.kind === 'axo' ? 'Axo' : 'Persp', v.style && (v.style === 'plain' ? 'Colours' : STYLES[v.style])].filter(Boolean).join(' · ');
      const row = el('div', { className: 'vrow' }, naming === v.name ? nameBox(v.name) : el('button', { type: 'button', className: 'vgo', title: v.name, aria: { current: now === v.name }, onclick: () => { show(false); go(v); } }, el('span', { textContent: v.name }), el('small', { textContent: tag })),
        el('button', { type: 'button', className: 'vdots', textContent: '⋯', title: `Settings of "${v.name}": camera, style, name`, aria: { label: `Settings of ${v.name}`, expanded: open }, onclick: () => { set = open ? null : v.name; draw(); } }));
      return el('div', { className: open ? 'vone open' : 'vone' }, row, ...(open ? [settings(v)] : []));
    });
    const secs = ctx.secs()?.list() || [], active = ctx.secs()?.active;
    const cut = secs.map(s => el('div', { className: 'vrow' }, el('button', { type: 'button', className: 'vgo', aria: { current: active === s.id }, onclick: () => { show(false); now = null; ctx.secs().open(s.id); refresh(); } }, el('span', { textContent: s.name }))));
    box.replaceChildren(...rows, ...(cut.length ? [el('p', { textContent: 'Sections' }), ...cut] : []),
      naming === '' ? el('div', { className: 'vrow' }, nameBox(nextName(list()))) : el('button', { type: 'button', className: 'vsave', textContent: 'Save this view…', title: 'Keeps the camera, axonometric or perspective, the style and the section box', onclick: () => { naming = ''; draw(); } }));
    const i = box.querySelector('input'); if (i) { i.focus(); i.select(); }
  }
  function show(on) {
    if (on === !box.hidden) return;
    box.hidden = !on; button.setAttribute('aria-expanded', on); naming = null; if (!on) set = null;
    if (!on) return;
    const a = button.getBoundingClientRect(), s = ctx.stage.getBoundingClientRect();
    box.style.top = `${a.bottom - s.top + 4}px`; box.style.left = `${Math.max(8, Math.min(a.left - s.left, s.width - 288))}px`;
    draw();
  }
  function refresh() { // also when the option changes: a view may have gone
    if (now !== null && !find(now)) now = null;
    if (set !== null && !find(set)) set = null;
    const s = ctx.secs(), sec = now === null && s?.active ? s.list().find(x => x.id === s.active) : null;
    button.textContent = `${now ?? sec?.name ?? 'Views'} ▾`;
    if (naming === null) draw();
  }
  button.onclick = () => { button.blur(); show(box.hidden); };
  addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && e.target !== button) { const i = box.querySelector('input'); if (i) name(i, true); show(false); } }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.stopImmediatePropagation(); show(false); } }, true);
  return { refresh, moved() { if (now !== null) { now = null; refresh(); } }, close: () => show(false) };
}
