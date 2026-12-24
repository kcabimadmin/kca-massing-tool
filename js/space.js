// Open spaces for the BRE sunlight test (BRE 209, 2022, section 3.3): gardens, parks, playing fields,
// squares and amenity space, proposed or existing, inside the site or next to it. Each one is tested on its
// own in Sun hours (hours.js): at least half of it should have 2 hours of sun or more on 21 March; an existing
// one that does not should keep at least 0.8 of the area it had before. Kept per option in opt.project.spaces
// until the project file exists (phase 1). Real coordinates in metres.
//   space - { id, name, points, pinned? }
// Taken from a closed line of the underlay (a park on CTX-GREEN) or drawn with the Draw tool (main.js), and edited in plan as
// a restricted area: the same code (makeEditor, restrict.js). In 3D they lie on the terrain, plain green with their name.
import { area, outlineOk, bounds, innerPoint } from './geom.js';
import { makeEditor, makeGround } from './restrict.js';

export const MAX = 40;
const LINE = '#15803d', ON = '#1d4ed8';
const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
let seq = 0;
export const spaceId = () => 's' + Date.now().toString(36) + (seq++).toString(36);

// ---------- data, kept apart so it can be tested ----------
export function readSpaces(list) {
  const pt = q => Array.isArray(q) && typeof q[0] === 'number' && typeof q[1] === 'number' && Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) <= 1e9 && Math.abs(q[1]) <= 1e9;
  return (Array.isArray(list) ? list : []).filter(s => typeof s?.id === 'string' && typeof s.name === 'string' && s.name.trim() && Array.isArray(s.points) && s.points.every(pt) && outlineOk(s.points))
    .slice(0, MAX).map(s => ({ id: s.id.slice(0, 40), name: s.name.trim().slice(0, 60), points: s.points.map(q => [q[0], q[1]]), ...(s.pinned === true ? { pinned: true } : {}) }));
}
export function nextName(list) {
  const used = new Set(list.map(s => s.name));
  let n = 1; while (used.has(`Open space ${n}`)) n++;
  return `Open space ${n}`;
}
// The BRE verdict of one open space. after, before: share of its area (%) with at least the target hours, with
// and without the proposal. Returns { ok, text }.
export function verdict(after, before) {
  if (after >= 50) return { ok: true, text: 'Meets BRE: at least half' };
  if (before > 0 && after >= 0.8 * before - 1e-9) return { ok: true, text: `Under half, but ${mm.format(after / before * 100)} % of before (0.8 or more)` };
  return { ok: false, text: before > 0 && before < 100 ? `Under half and ${mm.format(after / before * 100)} % of before (under 0.8)` : 'Under half' };
}

// ---------- in the page ----------
// ctx: view, opt(), change(f), toast(text), draw() starts the Draw tool for a new space, results() per id
// { a, pct, before, ratio } from the last Sun hours calculation or null, fit(box), panel, drop() lets go of what else is selected; and what makeEditor needs
export function makeSpaces(ctx) {
  const { view } = ctx, el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const list = () => ctx.opt().project.spaces || [];
  const S = p => view.toScreen(p);
  let key = '';
  const ed = makeEditor({ ...ctx, list, busy: () => false, refresh: again => { if (again) key = ''; refresh(); } });
  const removeId = id => { const s = list().find(q => q.id === id); if (ed.sel === id) ed.sel = null; ctx.change(() => { const p = ctx.opt().project; p.spaces = list().filter(q => q.id !== id); }); if (!list().some(q => q.id === id)) ctx.toast(`${s.name} removed. Ctrl+Z brings it back.`); };

  function under() { // in plan: a green dashed line and the name
    if (view.mode !== 'plan' || !list().length) return;
    const g = view.g;
    for (const s of list()) {
      g.beginPath(); s.points.forEach((q, i) => { const [x, y] = S(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
      g.fillStyle = s.id === ed.sel ? 'rgba(29,78,216,.08)' : 'rgba(21,128,61,.07)'; g.fill();
      g.strokeStyle = s.id === ed.sel ? ON : LINE; g.lineWidth = s.id === ed.sel ? 2.5 : 1.8; g.setLineDash([10, 5]); g.stroke(); g.setLineDash([]);
    }
    g.save(); g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const s of list()) {
      const [x, y] = S(innerPoint(s.points));
      g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(s.name, x, y); g.fillStyle = s.id === ed.sel ? ON : LINE; g.fillText(s.name, x, y);
    }
    g.restore();
  }
  // In 3D, on the ground: green, never hatched, so it does not read as a restricted area
  const ground = makeGround(view), show = () => { if (view.mode === '3d') view.build3d(); view.draw(); };
  function build3d(T) {
    if (!list().length) return ground.clear();
    for (const s of list()) { const on = s.id === ed.sel; ground.add(T, s.id, s.points, new T.MeshBasicMaterial({ color: on ? ON : '#22a350', opacity: on ? 0.25 : 0.32, transparent: true, depthWrite: false, side: T.DoubleSide }), on ? ON : LINE); }
  }
  function draw() { // over the buildings: the handles in plan, the names in 3D
    if (view.mode === 'plan') return ed.handles();
    for (const s of list()) {
      const c = innerPoint(s.points), z = (view.drapeAt?.(...c) ?? 0) + 0.3;
      if (view.crop?.gone(c, z, false) || !view.ahead(c, z) || view.hidden(c, z)) continue; // cut away, behind the camera or behind a hill
      const p = view.toScreen(c, z);
      if (p.every(Number.isFinite)) view.text(s.name, ...p, { size: 12, bold: true, colour: s.id === ed.sel ? ON : LINE });
    }
  }
  function add(points, told) {
    if (list().length >= MAX) return ctx.toast(`Up to ${MAX} open spaces.`);
    const s = { id: spaceId(), name: nextName(list()), points: points.map(q => [q[0], q[1]]) };
    ctx.change(() => { const p = ctx.opt().project; p.spaces = [...(p.spaces || []), s]; });
    ed.sel = s.id; key = ''; refresh(s.id);
    ctx.toast(`${s.name}: ${mm.format(area(points))} m². Give it a name under Open spaces.${told ? ' ' + told : ''}`, 7000);
  }
  function refresh(focus) {
    const res = ctx.results(), k = JSON.stringify([list(), ed.sel, ed.live, res && [...res]]);
    if (k === key && !focus) return;
    key = k;
    const rows = list().map(s => {
      const r = ed.live === s.id ? null : res?.get(s.id), nm = el('input', { value: s.name, className: 'rn', 'aria-label': 'Name', title: 'Name of the open space' });
      nm.onchange = () => { const v = nm.value.trim().slice(0, 60); if (v && v !== s.name) ctx.change(() => { s.name = v; }); else nm.value = s.name; };
      nm.onclick = e => e.stopPropagation();
      const x = el('button', { textContent: '×', title: 'Remove this open space', className: 'x' });
      x.onclick = e => { e.stopPropagation(); removeId(s.id); };
      const v = r ? verdict(r.pct, r.before) : null;
      const row = el('tr', { className: 'pick' + (s.id === ed.sel ? ' sel' : ''), title: 'Click to show it; in plan, to edit it too' },
        el('td', {}, nm), el('td', { textContent: `${mm.format(area(s.points))} m²` }),
        el('td', { className: v ? (v.ok ? 'okt' : 'warnt') : '', textContent: r ? `${mm.format(r.pct)} %` : '–', title: v ? v.text + (r.before < 100 ? `. Without the proposal: ${mm.format(r.before)} %` : '') : 'Calculate Sun hours on 21 March to test it' }), el('td', {}, x));
      row.onclick = () => { ed.sel = ed.sel === s.id ? null : s.id; if (ed.sel) { ctx.select(null); ctx.drop(); } key = ''; refresh(); if (ed.sel && view.mode === 'plan') ctx.fit(bounds(s.points)); show(); ctx.hint(); };
      return row;
    });
    const btn = el('button', { textContent: 'Add open space', title: 'Click a closed line of the underlay, such as a park on CTX-GREEN, or click the corners' });
    btn.onclick = () => { btn.blur(); ctx.draw(); };
    const head = el('tr', {}, ...['Name', 'Area', '≥ 2 h', ''].map(t => el('th', { textContent: t })));
    ctx.panel.replaceChildren(
      ...(rows.length ? [el('table', { id: 'otab' }, head, ...rows)] : [el('p', { className: 'note', textContent: 'None yet. Gardens, parks, playing fields and amenity space, new or existing, to test for sun one by one (BRE 209: at least half with 2 hours on 21 March).' })]),
      el('p', {}, btn),
      ...(rows.length ? [el('p', { className: 'note', textContent: res ? 'From the last Sun hours calculation. Hover a figure for the BRE verdict.' : 'Calculate Sun hours on 21 March with the 24-hour analysis and a target of 2 h, to test them.' })] : []));
    if (focus) { const i = [...ctx.panel.querySelectorAll('tr.pick')][list().findIndex(s => s.id === focus)]?.querySelector('.rn'); if (i) { i.focus(); i.select(); } }
  }
  ctx.panel.addEventListener('keydown', e => e.stopPropagation()); // typing here is not a shortcut of the drawing

  return {
    under, add, refresh, draw, build3d, down: ed.down, move: ed.move, up: ed.up, dbl: ed.dbl, hover: ed.hover,
    segs: () => list().filter(r => r.id !== ed.dragging).flatMap(r => r.points.map((a, i) => [a, r.points[(i + 1) % r.points.length]])), // they catch while drawing
    esc() { if (ed.esc()) return true; if (!ed.sel) return false; ed.sel = null; key = ''; refresh(); show(); return true; },
    remove: () => ed.remove(removeId),
    get sel() { return ed.sel; },
    // for the line of Check (stage.js): how many, and how many are under the BRE test, or null without results
    summary() { const r = ctx.results(), l = list(); return { n: l.length, low: r ? l.filter(s => { const x = r.get(s.id); return x && !verdict(x.pct, x.before).ok; }).length : null }; },
    get editing() { return !!ed.dragging; },
    selected: () => list().find(s => s.id === ed.sel) || null,
    drop() { if (ed.sel) { ed.sel = null; key = ''; refresh(); view.draw(); } },
    hint() {
      const s = ed.sel && list().find(q => q.id === ed.sel);
      if (!s) return null;
      if (view.mode !== 'plan') return `${s.name}: go to Plan to move it or change its shape. Delete removes it.`;
      return ed.part ? 'Drag an arrow to move the corner only in that direction, or drag the corner freely. Delete removes it; Esc lets it go.'
        : `${s.name}: drag a corner, a side or the space. Double-click a side to add a corner. Click a corner and press Delete to remove it; Delete alone removes the space.`;
    },
  };
}
