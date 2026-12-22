// Context buildings: the neighbours, as simple prisms, so they cast shade on the scheme and on the open
// spaces (sun.js, hours.js). Not buildings of the option and not in the figures. Kept per option in
// opt.project.context until the project file exists (phase 1). Real coordinates in metres.
//   context - [{ id, points, base (metres above our ground, 0 = the option's ground), h (height), src }]
//   src     - 'osm': outlines from a layer of an underlay, such as CTX-BUILDINGS, with one height typed in
//             'forma': the Forma site export, with the heights of the Overture buildings (forma.js); aod: the real
//             level of its base in m AOD, kept when the terrain is removed
//   base and foot (metres it runs down under base to the ground) are set on the terrain by seat.js
// Outlines whose middle is inside the site boundary are left out: they are taken as demolished.
import { footOf } from './seat.js';
import { area, outlineOk, clean, bounds, dist, inside, innerPoint, TOL } from './geom.js';

export const DEFAULT_H = 9; // metres: three storeys, for an OpenStreetMap outline with no height
export const MIN_AREA = 4; // m²: smaller closed lines are sheds, symbols or text frames
const FILL = '#eceef1', EDGE = '#6b7280'; // solid, so the shadows (shade.js, drawn first) do not show on the roofs
const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
let seq = 0;
const cid = () => 'c' + Date.now().toString(36) + (seq++).toString(36);
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

// ---------- data, kept apart so it can be tested ----------
// The lines of layer l of an underlay, one per CAD entity, as imp.js reads them (not imported: model.js reads this file)
function lines(u, l) {
  const by = new Map(), s = u.segs;
  for (let i = 0; i < u.segLayer.length; i++) {
    if (u.segLayer[i] !== l) continue;
    const e = u.segEnt ? u.segEnt[i] : i, a = [s[i * 4], s[i * 4 + 1]], b = [s[i * 4 + 2], s[i * 4 + 3]];
    let q = by.get(e);
    if (!q) by.set(e, q = { pts: [a], closed: !!u.entClosed?.[e] });
    if (dist(q.pts[q.pts.length - 1], a) > TOL) q.pts.push(a);
    q.pts.push(b);
  }
  return [...by.values()];
}
export function readContext(list) {
  const pt = q => Array.isArray(q) && num(q[0], -1e9, 1e9) && num(q[1], -1e9, 1e9);
  return (Array.isArray(list) ? list : []).filter(c => typeof c?.id === 'string' && Array.isArray(c.points) && c.points.every(pt) && outlineOk(c.points) && num(c.h, 0.1, 1000))
    .map(c => ({ id: c.id.slice(0, 40), points: c.points.map(q => [q[0], q[1]]), base: num(c.base, -500, 1000) ? c.base : 0, h: c.h, src: c.src === 'forma' ? 'forma' : 'osm', ...(num(c.aod, -500, 10000) ? { aod: c.aod } : {}) }));
}
// Closed outlines on layer l of underlay u, as context buildings of height h. sites: a list of outlines (points).
// Returns { list, demolished (inside the site), small, open (lines that do not close) }
export function fromLayer(u, l, h, sites = []) {
  const out = { list: [], demolished: 0, small: 0, open: 0 };
  for (const e of lines(u, l)) {
    const shut = e.pts.length > 3 && dist(e.pts[0], e.pts[e.pts.length - 1]) <= TOL;
    if (!e.closed && !shut) { out.open++; continue; }
    const p = clean(shut ? e.pts.slice(0, -1) : e.pts);
    if (p.length < 3 || !outlineOk(p)) { out.open++; continue; }
    if (area(p) < MIN_AREA) { out.small++; continue; }
    if (sites.length) { const q = innerPoint(p); if (sites.some(s => inside(q, s))) { out.demolished++; continue; } }
    out.list.push({ id: cid(), points: p, base: 0, h, src: 'osm' });
  }
  return out;
}
// A short fingerprint of the list, to tell whether it changed: far cheaper than writing out every point
export function signature(list) {
  let a = 0, b = 0;
  for (const c of list || []) { a += c.points.length + c.h * 7 + (c.base || 0) * 3 + (c.foot || 0) * 5; for (const q of c.points) b += q[0] * 1e-3 + q[1] * 1.7e-3; }
  return `${(list || []).length},${a},${b}`;
}
// The context within r metres of a box [x0, y0, x1, y1]: what can shade it
export function near(list, box, r) {
  return list.filter(c => { const b = bounds(c.points); return b[0] < box[2] + r && b[2] > box[0] - r && b[1] < box[3] + r && b[3] > box[1] - r; });
}

// ---------- in the page ----------
// ctx: view, opt(), change(f), toast(text), underlays(), prism(points, from, to, origin) a three.js geometry, panel,
//      hidden() true when they are not to be drawn, shown() the list as the model extent leaves it (section.js)
export function makeContext(ctx) {
  const { view } = ctx, el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const list = () => ctx.opt().project.context || [];
  const seen = () => ctx.shown?.() || list();
  const S = p => view.toScreen(p);
  let mesh = null, key = '', panelKey = '', lastH = DEFAULT_H, pickU = '', pickL = '';

  // In plan, under everything else: light grey, as on a site plan
  function under() {
    if (view.mode !== 'plan' || !list().length || ctx.hidden?.()) return;
    const g = view.g, [x0, y0, x1, y1] = bounds([[0, 0], [view.w, 0], [view.w, view.h], [0, view.h]].map(([x, y]) => view.toWorld(x, y))); // the plan can be turned
    g.beginPath();
    for (const c of seen()) {
      const b = bounds(c.points);
      if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
      c.points.forEach((q, i) => { const [x, y] = S(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
    }
    g.fillStyle = FILL; g.fill(); g.strokeStyle = EDGE; g.lineWidth = 0.8; g.stroke();
  }
  // In 3D: one light grey mesh for all of them, made again only when they or the local origin change
  function build3d(T) {
    if (!list().length || ctx.hidden?.()) return; // hidden on this computer (terr.js)
    const k = JSON.stringify([view.o, signature(seen())]);
    if (!mesh || k !== key) {
      if (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.children[0].geometry.dispose(); mesh.children[0].material.dispose(); }
      const parts = seen().map(c => { const z = footOf(c), g = ctx.prism(c.points, z, c.base + c.h, view.o); g.translate(0, 0, z); return g; });
      const g = new T.BufferGeometry(), pos = [];
      for (const q of parts) { pos.push(...q.getAttribute('position').array); q.dispose(); }
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      mesh = new T.Mesh(g, new T.MeshLambertMaterial({ color: '#d5d8dd', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      mesh.add(new T.LineSegments(new T.EdgesGeometry(g, 30), new T.LineBasicMaterial({ color: '#9aa1ab', transparent: true, opacity: 0.6 })));
      mesh.userData = { keep: true, context: true }; mesh.children[0].userData = { keep: true };
      key = k;
    }
    if (seen().length) view.masses.add(mesh);
  }

  // ---------- panel ----------
  function layersWithLines() { // [{ u, l, name }] of the underlays loaded, CTX-BUILDINGS first
    const out = [];
    for (const u of ctx.underlays()) u.layers.forEach((l, i) => { if (l.count) out.push({ u, l: i, name: l.name, key: `${u.name}|${l.name}` }); });
    const score = n => /BUILD/i.test(n) ? 0 : 1;
    return out.sort((a, b) => score(a.name) - score(b.name) || a.name.localeCompare(b.name));
  }
  function add(pick, h) {
    const r = fromLayer(pick.u, pick.l, h, (ctx.opt().project.sites || []).map(s => s.points));
    if (!r.list.length) return ctx.toast(`No closed outlines on layer ${pick.name}${r.demolished ? ' outside the site boundary' : ''}.`, 7000);
    const was = list().filter(c => c.src === 'osm').length;
    ctx.change(() => { const p = ctx.opt().project; p.context = [...(p.context || []).filter(c => c.src !== 'osm'), ...r.list]; });
    ctx.toast(`${mm.format(r.list.length)} context buildings, ${mm.format(h * 1000)} mm high${was ? `, in place of the ${mm.format(was)} from before` : ''}.`
      + (r.demolished ? ` ${mm.format(r.demolished)} inside the site boundary left out, as demolished.` : '') + (r.open ? ` ${mm.format(r.open)} lines that do not close left out.` : ''), 9000);
  }
  function refresh(force) {
    const all = list(), osm = all.filter(c => c.src === 'osm'), forma = all.length - osm.length, ls = layersWithLines();
    const k = JSON.stringify([all.length, osm.map(c => c.h), forma, ls.map(x => x.key), force]);
    if (k === panelKey) return;
    panelKey = k;
    const hs = [...new Set(osm.map(c => c.h))];
    if (hs.length === 1) lastH = hs[0];
    const sel = el('select', { title: 'The layer with the outlines of the neighbouring buildings' }, ...ls.map(x => new Option(`${x.name} (${x.u.name})`, x.key)));
    if (ls.some(x => x.key === `${pickU}|${pickL}`)) sel.value = `${pickU}|${pickL}`;
    sel.onchange = () => { [pickU, pickL] = sel.value.split('|'); };
    const hi = el('input', { type: 'number', min: 1000, max: 300000, step: 500, value: Math.round(lastH * 1000), title: 'Height of every outline, in millimetres', 'aria-label': 'Height in millimetres' });
    hi.style.width = '72px';
    const read = () => { const v = +hi.value / 1000; return v >= 1 && v <= 300 ? v : null; };
    const go = el('button', { textContent: osm.length ? 'Replace' : 'Add', title: 'Make a context building of every closed outline on this layer' });
    go.onclick = () => { go.blur(); const h = read(), x = ls.find(q => q.key === sel.value); if (!h) return ctx.toast('The height is in millimetres, from 1,000 to 300,000.'); if (x) { lastH = h; add(x, h); } };
    const kids = [];
    kids.push(el('p', { className: 'note', textContent: all.length
      ? `${mm.format(all.length)} buildings` + (osm.length ? `: ${mm.format(osm.length)} from an underlay, ${hs.length === 1 ? `${mm.format(hs[0] * 1000)} mm high` : 'of several heights'}` : '') + (forma ? `${osm.length ? ';' : ':'} ${mm.format(forma)} from Forma` : '') + '. They cast shade in the shadows and in Sun hours; not in the figures.'
      : 'None yet. Neighbouring buildings cast shade in the shadows and in Sun hours. Take them from a layer of the underlay, such as CTX-BUILDINGS of an OpenStreetMap plan, with one height for all.' }));
    if (ls.length) {
      kids.push(el('div', { className: 'hrow' }, sel), el('div', { className: 'hrow' }, el('span', { textContent: 'Height' }), hi, el('span', { textContent: 'mm' }), el('span', { className: 'fill' }), go));
      if (osm.length) {
        const set = el('button', { textContent: 'Set height', title: 'Give every outline from the underlay the height typed' });
        set.onclick = () => { set.blur(); const h = read(); if (!h) return ctx.toast('The height is in millimetres, from 1,000 to 300,000.'); lastH = h; ctx.change(() => { for (const c of list()) if (c.src === 'osm') c.h = h; }); };
        kids.push(el('p', { className: 'hbtns' }, set, ' ', (() => { const b = el('button', { textContent: 'Remove all' }); b.onclick = () => { b.blur(); ctx.change(() => { ctx.opt().project.context = list().filter(c => c.src !== 'osm'); }); ctx.toast('Context buildings removed. Ctrl+Z brings them back.'); }; return b; })()));
      }
    } else kids.push(el('p', { className: 'note', textContent: 'Load the OpenStreetMap plan as an underlay first (Open DXF).' }));
    if (all.length) kids.push(el('p', { className: 'note', textContent: 'Outlines inside the site boundary are left out, as demolished. OpenStreetMap has no heights: check them on site or on Street View, or bring them from Forma.' }));
    ctx.panel.replaceChildren(...kids);
  }
  ctx.panel.addEventListener('keydown', e => e.stopPropagation()); // typing here is not a shortcut of the drawing

  // The context buildings from one source, in place of the ones from it before; one undo step
  function replace(src, items) {
    ctx.change(() => { const p = ctx.opt().project; p.context = [...(p.context || []).filter(c => c.src !== src), ...readContext(items.map(c => ({ ...c, src })))]; });
  }
  return { under, build3d, refresh, replace, get list() { return list(); } };
}
