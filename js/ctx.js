// Context buildings: the neighbours, as simple prisms, so they cast shade on the scheme and on the open
// spaces (sun.js, hours.js). Not buildings of the option and not in the figures. Kept per option in
// opt.project.context until the project file exists (phase 1). Real coordinates in metres.
//   context - [{ id, points, base (metres above our ground, 0 = the option's ground), h (height), src }]
//   src     - 'osm': outlines from a layer of an underlay, such as CTX-BUILDINGS, with one height typed in
//             'forma': the Forma site export, with the heights of the Overture buildings (forma.js); aod: the real
//             level of its base in m AOD, kept when the terrain is removed
//   base and foot (metres it runs down under base to the ground) are set on the terrain by seat.js
// Demolished (Max, 23/12/2026): every outline comes in, also those on the site; the ones to demolish are picked
// (Demolish in the panel, or Demolish all on the sites) and moved to opt.project.gone, in the same form. They are
// left out of everything (plan, 3D, shade, Sun hours, VSC, exports), as each reader takes opt.project.context,
// and show dashed in plan only while Demolish is on, to be clicked back.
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
// Closed outlines on layer l of underlay u, as context buildings of height h.
// Returns { list, small, open (lines that do not close) }
export function fromLayer(u, l, h) {
  const out = { list: [], small: 0, open: 0 };
  for (const e of lines(u, l)) {
    const shut = e.pts.length > 3 && dist(e.pts[0], e.pts[e.pts.length - 1]) <= TOL;
    if (!e.closed && !shut) { out.open++; continue; }
    const p = clean(shut ? e.pts.slice(0, -1) : e.pts);
    if (p.length < 3 || !outlineOk(p)) { out.open++; continue; }
    if (area(p) < MIN_AREA) { out.small++; continue; }
    out.list.push({ id: cid(), points: p, base: 0, h, src: 'osm' });
  }
  return out;
}
// The context buildings whose middle is inside one of the outlines (the sites)
export const onSites = (list, sites) => (sites.length ? list.filter(c => { const q = innerPoint(c.points); return sites.some(s => inside(q, s)); }) : []);
// When context comes in again (a new Forma export, a new layer): those of `list` that stand where one of `gone`
// stood (the same id, or their middle inside it and much the same area) stay demolished. Returns { keep, gone }.
export function again(list, gone = []) {
  if (!gone.length) return { keep: list, gone: [] };
  const ids = new Set(gone.map(c => c.id)), bs = gone.map(c => ({ c, b: bounds(c.points), a: area(c.points) }));
  const was = c => {
    if (ids.has(c.id)) return true;
    const q = innerPoint(c.points), a = area(c.points);
    return bs.some(g => q[0] >= g.b[0] && q[0] <= g.b[2] && q[1] >= g.b[1] && q[1] <= g.b[3] && inside(q, g.c.points) && a > g.a * 0.7 && a < g.a / 0.7);
  };
  const out = { keep: [], gone: [] };
  for (const c of list) (was(c) ? out.gone : out.keep).push(c);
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
  let mesh = null, key = '', panelKey = '', lastH = DEFAULT_H, pickU = '', pickL = '', ends = [], T3 = null;
  const gone = () => ctx.opt().project.gone || [];
  // ---------- demolish ----------
  // While on, a click on a context building demolishes it (plan or 3D), a click on a dashed one brings it back
  // (plan), and a box dragged in plan demolishes all whose middle it takes. Esc or the button ends it.
  let razing = false, box0 = null, box1 = null;
  const ov = ctx.ov, gl = ctx.gl, xy = (e, c) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function move(ids, back) { // demolish (or bring back) the buildings with these ids; one undo step
    if (!ids.size) return 0;
    ctx.change(() => {
      const p = ctx.opt().project, from = back ? p.gone || [] : p.context || [], to = back ? p.context || [] : p.gone || [];
      const go = from.filter(c => ids.has(c.id)), stay = from.filter(c => !ids.has(c.id)), moved = [...to, ...go.map(c => { const { foot, ...q } = c; return q; })];
      if (back) { p.gone = stay; p.context = moved; } else { p.context = stay; p.gone = moved; }
      if (!p.gone.length) delete p.gone; if (!p.context.length) delete p.context;
    });
    return ids.size;
  }
  const said = (n, back) => ctx.toast(`${mm.format(n)} ${n === 1 ? 'building' : 'buildings'} ${back ? 'brought back' : 'demolished'}. Ctrl+Z ${back ? 'demolishes them again' : 'brings them back'}.`, 5000);
  function raze(on) {
    if (on === razing) return;
    if (on) ctx.before?.();
    razing = on; box0 = box1 = null;
    ov.style.cursor = gl.style.cursor = on ? 'crosshair' : '';
    panelKey = ''; refresh(); view.draw(); ctx.hint?.();
  }
  const hitPlan = (list, p) => list.find(c => { const b = bounds(c.points); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && inside(p, c.points); });
  ov.addEventListener('pointerdown', e => {
    if (!razing || e.button !== 0 || view.mode !== 'plan') return;
    e.stopImmediatePropagation(); e.preventDefault();
    box0 = box1 = xy(e, ov);
  }, true);
  ov.addEventListener('pointermove', e => { if (razing && box0) { box1 = xy(e, ov); view.draw(); } }, true);
  ov.addEventListener('pointerup', e => {
    if (!razing || e.button !== 0 || !box0) return;
    e.stopImmediatePropagation();
    const a = box0, b = xy(e, ov); box0 = box1 = null;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 5) { // a click
      const p = view.toWorld(...b, 0), c = hitPlan(seen(), p);
      if (c) { said(move(new Set([c.id]), false), false); return; }
      const g = hitPlan(gone(), p);
      if (g) said(move(new Set([g.id]), true), true);
      return view.draw();
    }
    const w = [view.toWorld(...a, 0), view.toWorld(b[0], a[1], 0), view.toWorld(...b, 0), view.toWorld(a[0], b[1], 0)]; // the plan can be turned
    const ids = new Set(seen().filter(c => inside(innerPoint(c.points), w)).map(c => c.id));
    if (ids.size) said(move(ids, false), false); else view.draw();
  }, true);
  gl.addEventListener('pointerdown', e => { // in 3D: a click on a context building demolishes it
    if (!razing || e.button !== 0 || view.mode !== '3d') return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (!mesh || !T3 || !mesh.parent) return;
    const [x, y] = xy(e, gl), r = new T3.Raycaster();
    r.setFromCamera(new T3.Vector2(x / view.w * 2 - 1, 1 - y / view.h * 2), view.cam);
    const h = r.intersectObject(mesh, false).find(q => !view.crop?.gone?.([q.point.x + view.o[0], q.point.y + view.o[1]], q.point.z));
    if (!h) return;
    let i = 0; while (i < ends.length && h.faceIndex >= ends[i]) i++; // the building of that triangle
    const c = seen()[i];
    if (c) said(move(new Set([c.id]), false), false);
  }, true);
  addEventListener('keydown', e => { if (razing && e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); raze(false); } }, true);
  // over the plan while Demolish is on: the demolished ones dashed, and the box being dragged
  function draw() {
    if (!razing || view.mode !== 'plan') return;
    const g = view.g;
    g.save(); g.setLineDash([6, 4]); g.strokeStyle = '#b91c1c'; g.lineWidth = 1.2;
    g.beginPath();
    for (const c of gone()) { c.points.forEach((q, i) => { const [x, y] = S(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
    g.stroke();
    if (box0 && box1) { g.setLineDash([4, 3]); g.strokeStyle = '#b91c1c'; g.fillStyle = 'rgba(185,28,28,0.06)'; const [a, b] = [box0, box1]; g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); g.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); }
    g.restore();
  }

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
    T3 = T;
    if (!list().length || ctx.hidden?.()) return; // hidden on this computer (terr.js)
    const k = JSON.stringify([view.o, signature(seen())]);
    if (!mesh || k !== key) {
      if (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.children[0].geometry.dispose(); mesh.children[0].material.dispose(); }
      const parts = seen().map(c => { const z = footOf(c), g = ctx.prism(c.points, z, c.base + c.h, view.o); g.translate(0, 0, z); return g; });
      const g = new T.BufferGeometry(), pos = [];
      ends = []; // where each building's triangles end, to tell which one a click in 3D hits
      for (const q of parts) { pos.push(...q.getAttribute('position').array); ends.push(pos.length / 9); q.dispose(); }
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
    const r = fromLayer(pick.u, pick.l, h);
    if (!r.list.length) return ctx.toast(`No closed outlines on layer ${pick.name}.`, 7000);
    const was = list().filter(c => c.src === 'osm').length, a = again(r.list, gone().filter(c => c.src === 'osm')); // those demolished before stay so
    ctx.change(() => { const p = ctx.opt().project; p.context = [...(p.context || []).filter(c => c.src !== 'osm'), ...a.keep]; p.gone = [...(p.gone || []).filter(c => c.src !== 'osm'), ...a.gone]; if (!p.gone.length) delete p.gone; });
    ctx.toast(`${mm.format(r.list.length)} context buildings, ${mm.format(h * 1000)} mm high${was ? `, in place of the ${mm.format(was)} from before` : ''}.`
      + (a.gone.length ? ` ${mm.format(a.gone.length)} stay demolished, as before.` : ' Those on the site are in too: Demolish all on the sites, or Demolish to pick them.') + (r.open ? ` ${mm.format(r.open)} lines that do not close left out.` : ''), 9000);
  }
  function refresh(force) {
    const all = list(), osm = all.filter(c => c.src === 'osm'), forma = all.length - osm.length, ls = layersWithLines();
    const nG = gone().length, sites = (ctx.opt().project.sites || []).map(q => q.points), nS = onSites(seen(), sites).length;
    const k = JSON.stringify([all.length, osm.map(c => c.h), forma, ls.map(x => x.key), force, nG, nS, razing]);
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
    // demolish: pick them, or all on the sites; and bring them back
    if (all.length || nG) {
      const b = (text, title, f) => { const x = el('button', { textContent: text, title }); x.onclick = () => { x.blur(); f(); }; return x; };
      const btns = [b(razing ? 'Done' : 'Demolish', razing ? 'Stop demolishing (Esc)' : 'Click the existing buildings to demolish, in plan or 3D, or drag a box round several in plan. In plan the demolished show dashed: click one to bring it back', () => raze(!razing))];
      btns[0].setAttribute('aria-pressed', razing);
      if (nS) btns.push(b(`Demolish all on the sites (${mm.format(nS)})`, 'Demolish every context building whose middle is inside a site boundary', () => said(move(new Set(onSites(seen(), sites).map(c => c.id)), false), false)));
      if (nG) btns.push(b('Bring all back', 'Bring back every demolished building', () => said(move(new Set(gone().map(c => c.id)), true), true)));
      kids.push(el('p', { className: 'hbtns' }, ...btns));
      kids.push(el('p', { className: 'note', textContent: (nG ? `${mm.format(nG)} demolished: not shown and cast no shade; kept with the option. ` : '') + (razing ? 'Click a building to demolish it, in plan or 3D, or drag a box round several in plan; click a dashed one to bring it back. Esc ends.' : '') }));
    }
    if (all.length) kids.push(el('p', { className: 'note', textContent: 'OpenStreetMap has no heights: check them on site or on Street View, or bring them from Forma.' }));
    ctx.panel.replaceChildren(...kids);
  }
  ctx.panel.addEventListener('keydown', e => e.stopPropagation()); // typing here is not a shortcut of the drawing

  // The context buildings from one source, in place of the ones from it before; one undo step
  function replace(src, items) {
    ctx.change(() => { const p = ctx.opt().project; p.context = [...(p.context || []).filter(c => c.src !== src), ...readContext(items.map(c => ({ ...c, src })))]; });
  }
  return { under, build3d, refresh, replace, draw, again, stop: () => raze(false), hint: () => (razing ? (view.mode === 'plan' ? 'Click an existing building to demolish it, or drag a box round several; click a dashed one to bring it back. Esc ends.' : 'Click an existing building to demolish it. Bring one back in plan. Esc ends.') : null), get razing() { return razing; }, get list() { return list(); } };
}
