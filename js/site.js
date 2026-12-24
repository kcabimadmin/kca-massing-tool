// Site boundaries: the red lines of the sites (phase 0; Max, 15/12/2026). Several since 21/12/2026 (Max: a bid
// with three sites), each a closed outline with a name, kept per option in opt.project.sites until the project
// file exists (phase 1), so New takes them with it. Real coordinates in metres.
//   sites - [{ id, name ('Site A'...), points, pinned? }]; an older file's one project.site becomes Site A
// Each building belongs to the site its footprint falls in (most of it), and the figures are given per site.
// It is drawn with the Draw tool (main.js, in site mode) or taken from a line of the underlay: a click on the
// line follows it through the lines that touch it, on the same layer, until it comes back to the start. On the
// HMLR parcels (parcels.js) a click near a side takes the parcel the mouse is in.
// Any volume of a building that goes outside it is reported, with how far and how much. Nothing is stopped.
import { dist, area, pieces, segDist, outlineOk, bounds, moveSide, unit, TOL } from './geom.js';
import { parcelAt } from './parcels.js';
import { layLine } from './terr.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000));
const num = v => mm.format(Math.round(v));
export const GAP = 0.05; // a gap of up to 50 mm in the CAD line is closed without asking
const LINE = '#dc2626', ON = '#1d4ed8', OUT = '#ea580c';
const edges = p => p.map((a, i) => [a, p[(i + 1) % p.length]]);
const add = (a, o, k = 1) => [a[0] + o[0] * k, a[1] + o[1] * k];
let seq = 0;
const sid = () => 's' + Date.now().toString(36) + (seq++).toString(36);
export const sitesOf = opt => opt?.project?.sites || [];
// The next free name: Site A, Site B... then Site 27
export function nextName(sites) {
  const used = new Set(sites.map(s => s.name));
  for (let i = 0; ; i++) { const n = 'Site ' + (i < 26 ? String.fromCharCode(65 + i) : i + 1); if (!used.has(n)) return n; }
}

// ---------- geometry, kept apart so it can be tested ----------
// Follows line work from one segment through the segments that touch it. list: [[a, b], ...]. Returns from(j):
//   { points, closed, gap (metres: what was closed, or what is still open), jumps (gaps under GAP crossed), stop }
// stop is the point where the line splits in two, if it stopped there. Lines drawn twice count once.
export function chainer(list, gap = GAP) {
  const grid = new Map(), cell = Math.max(gap, 0.01), key = (x, y) => x + ',' + y;
  list.forEach(([a, b], i) => [a, b].forEach((q, e) => {
    const k = key(Math.floor(q[0] / cell), Math.floor(q[1] / cell));
    (grid.get(k) || grid.set(k, []).get(k)).push(i * 2 + e);
  }));
  const ends = (p, r, used) => {
    const out = [], cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const v of grid.get(key(cx + dx, cy + dy)) || []) {
      const i = v >> 1, e = v & 1, q = list[i][e], d = dist(p, q);
      if (d <= r && !used.has(i) && dist(list[i][0], list[i][1]) > TOL) out.push({ i, d, far: list[i][1 - e], near: q });
    }
    return out;
  };
  return function from(j) {
    const used = new Set([j]);
    let path = [list[j][0], list[j][1]], jumps = 0, stop = null, closed = false, shut = 0;
    const grow = () => {
      for (let n = 0; n < 1e6; n++) {
        const e = path[path.length - 1];
        if (path.length > 2 && dist(e, path[0]) <= TOL) { closed = true; path.pop(); return; }
        let c = ends(e, TOL, used);
        if (!c.length) {
          if (path.length > 2 && dist(e, path[0]) <= gap) { closed = true; shut = dist(e, path[0]); return; }
          c = ends(e, gap, used).sort((a, b) => a.d - b.d).slice(0, 1);
          if (!c.length) return;
          jumps++;
        }
        const ways = [];
        for (const x of c) if (!ways.some(w => dist(w.far, x.far) <= TOL)) ways.push(x);
        if (ways.length > 1) { stop = e; return; } // two ways on: the person picks
        for (const x of c) if (dist(x.far, ways[0].far) <= TOL) used.add(x.i);
        if (dist(ways[0].near, e) > TOL) path.push(ways[0].near);
        path.push(ways[0].far);
      }
    };
    grow();
    if (!closed) { const s1 = stop; path.reverse(); grow(); stop = stop || s1; }
    return { points: path, closed, gap: closed ? shut : dist(path[0], path[path.length - 1]), jumps, stop: closed ? null : stop };
  };
}
// The volumes of each building that go outside every site: the ground they cover there (m², seen from above,
// so an overhang counts) and how far past the nearest boundary they reach (metres). sites: [{ points }]
export function outside(buildings, sites) {
  const ss = (sites || []).map(s => s.points), out = [], n = ss.length;
  if (!n) return out;
  const boxes = ss.map(bounds), sides = ss.flatMap(edges);
  const inOne = q => boxes.some(box => q[0] >= box[0] && q[1] >= box[1] && q[2] <= box[2] && q[3] <= box[3]);
  for (const b of buildings) {
    const ts = b.tiers.filter(t => !inOne(bounds(t.outline.points)) || pieces([...ss, t.outline.points], f => !f.slice(0, n).some(Boolean) && f[n]).some(p => area(p) > 0.001));
    if (!ts.length) continue;
    const parts = pieces([...ss, ...ts.map(t => t.outline.points)], f => !f.slice(0, n).some(Boolean) && f.slice(n).some(Boolean)), a = parts.reduce((x, q) => x + area(q), 0);
    if (a < 0.01) continue;
    const past = Math.max(...parts.flat().map(v => Math.min(...sides.map(([p, q]) => segDist(v, p, q)))));
    out.push({ b, area: a, past, parts });
  }
  return out;
}
// The site a building belongs to: the one under most of its footprint (its ground volumes); null if none
export function siteOf(b, sites) {
  const ground = b.tiers.filter(t => !t.on).map(t => t.outline.points);
  let best = null, most = 0.01;
  for (const s of sites || []) {
    const a = pieces([s.points, ...ground], f => f[0] && f.slice(1).some(Boolean)).reduce((x, q) => x + area(q), 0);
    if (a > most) { most = a; best = s; }
  }
  return best;
}
// Buildings or sites in the order of their names, for lists and tables: B2 before B10. The option keeps its own order.
const names = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });
export const byName = (list, name = x => x.name) => [...list].sort((a, b) => names.compare(name(a), name(b)));
// The buildings of each site, in the order of the sites' names, and those in none: { per: [{ site, buildings }], none }
export function bySite(buildings, sites) {
  const per = byName(sites || []).map(site => ({ site, buildings: [] })), none = [];
  for (const b of buildings) { const s = siteOf(b, sites); (s ? per.find(x => x.site === s).buildings : none).push(b); }
  return { per, none };
}
// Reads the site boundaries of a saved file, dropping any that cannot be read. old: the one site boundary
// of a file saved before there could be several, which becomes Site A.
export function readSites(list, old) {
  const n = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9, out = [];
  const src = Array.isArray(list) ? list : old ? [{ ...old, name: 'Site A' }] : [];
  for (const x of src) {
    if (!x || !Array.isArray(x.points) || !x.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n)) || !outlineOk(x.points)) continue;
    const id = typeof x.id === 'string' && x.id && !out.some(s => s.id === x.id) ? x.id.slice(0, 40) : sid();
    const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 80) : nextName(out);
    out.push({ id, name, points: x.points.map(p => [p[0], p[1]]), ...(x.pinned === true ? { pinned: true } : {}) });
  }
  return out;
}
export const newSite = (points, sites) => ({ id: sid(), name: nextName(sites), points: points.map(q => [q[0], q[1]]) });
export const perimeter = p => edges(p).reduce((s, [a, b]) => s + dist(a, b), 0);

// ---------- on the drawing and in the panel ----------
// ctx: { view, opt(), change(f), commit(before), snap(), toast(s), hint(), catchAt(w), underlays(), draw() (the Draw tool
// in site mode), select(id), drop() (the other selections), locked(o), panel, figs }
export function makeSite(ctx) {
  const { view } = ctx;
  let sel = null, part = null, hot = null, drag = null, snap = null, look = null, key = '', T = null, focus = null, cache = { k: null, v: [] };
  const list = () => sitesOf(ctx.opt());
  const find = id => list().find(s => s.id === id) || null;
  const site = () => (sel && find(sel)) || null; // the selected one
  const S = (p, z) => view.toScreen(p, z);
  const plan = () => view.mode === 'plan';
  const redraw = () => view.draw();
  function hits() {
    const k = JSON.stringify([list().map(s => s.points), view.buildings.map(b => b.tiers.map(t => t.outline.points))]);
    if (k !== cache.k) cache = { k, v: outside(view.buildings, list()) };
    return cache.v;
  }

  // ---------- following a line of the underlay ----------
  const chains = new WeakMap(); // underlay -> layer -> { from, ids }
  function chainOf(u, l) {
    let m = chains.get(u);
    if (!m) chains.set(u, m = new Map());
    if (!m.has(l)) {
      const ids = [], list = [], s = u.segs;
      for (let i = 0; i < u.segLayer.length; i++) if (u.segLayer[i] === l) { ids.push(i); list.push([[s[i * 4], s[i * 4 + 1]], [s[i * 4 + 2], s[i * 4 + 3]]]); }
      m.set(l, { from: chainer(list), at: new Map(ids.map((v, k) => [v, k])) });
    }
    return m.get(l);
  }
  // The underlay line nearest to w, within r: { u, i }
  function lineAt(w, r) {
    let best = null;
    for (const u of ctx.underlays()) if (u.on) for (const i of u.nearIds(w, r)) {
      const s = u.segs, d = segDist(w, [s[i * 4], s[i * 4 + 1]], [s[i * 4 + 2], s[i * 4 + 3]]);
      if (d < r && (!best || d < best.d)) best = { u, i, d };
    }
    return best;
  }
  // What a click at w would take, shown before the click
  function follow(w) {
    const h = lineAt(w, 9 / view.px());
    if (!h) { look = null; return null; }
    const pc = h.u.parcels && parcelAt(h.u.parcels, w); // HMLR parcels share their sides: take the one the mouse is in
    if (pc) {
      if (look?.u === h.u && look.pid === pc.id) return look;
      return (look = { u: h.u, i: h.i, pid: pc.id, layer: `${h.u.layers[0].name} (INSPIRE ID ${pc.id})`, points: pc.points, closed: true, gap: 0, jumps: 0, stop: null });
    }
    if (look?.u === h.u && look.i === h.i && !look.pid) return look;
    const c = chainOf(h.u, h.u.segLayer[h.i]);
    look = { u: h.u, i: h.i, layer: h.u.layers[h.u.segLayer[h.i]].name, ...c.from(c.at.get(h.i)) };
    return look;
  }

  // ---------- drawing ----------
  function path(p, close) {
    const g = view.g;
    g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...S(q)) : g.moveTo(...S(q)))); if (close) g.closePath();
  }
  function hatch(faces, colour, step = 7) {
    const g = view.g, all = faces.flat(), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
    const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(view.w, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(view.h, Math.max(...ys)), d = y1 - y0;
    if (x1 < x0 || y1 < y0) return;
    g.save(); g.clip(); g.beginPath();
    for (let x = Math.floor((x0 - d) / step) * step; x < x1; x += step) { g.moveTo(x, y0); g.lineTo(x + d, y1); }
    g.strokeStyle = colour; g.lineWidth = 1; g.stroke(); g.restore();
  }
  // Under the buildings, in plan: the red lines, dash and dot as on a site plan, each named when there are several.
  // On the small plans of a shadow study (view.study) the lines are thinner and have no names
  function under() {
    const all = list();
    if (!plan() || !all.length) return;
    const g = view.g;
    for (const s of all) {
      const on = s.id === sel;
      path(s.points, true); g.strokeStyle = on ? ON : LINE; g.lineWidth = on ? 3 : view.study ? 2 : 2.5; g.setLineDash([16, 4, 3, 4]); g.stroke(); g.setLineDash([]);
    }
    if (all.length > 1 && !view.study) for (const s of all) {
      const b = bounds(s.points).map(v => v * view.px());
      if (b[2] - b[0] < 40 || b[3] - b[1] < 16) continue;
      const [x, y] = s.points.map(q => S(q)).reduce((m, q) => (q[1] < m[1] ? q : m)); // just under its top corner on screen, clear of the buildings in it
      view.text(s.name, x, y + 14, { size: 12, colour: s.id === sel ? ON : LINE, bold: true });
    }
  }
  function draw() {
    if (!plan()) return;
    const g = view.g;
    for (const { parts } of hits()) {
      const faces = parts.map(f => f.map(q => S(q)));
      g.beginPath(); for (const f of faces) { f.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); }
      g.fillStyle = 'rgba(234,88,12,.25)'; g.fill();
      hatch(faces, OUT);
      g.beginPath(); for (const f of faces) { f.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); } g.strokeStyle = OUT; g.lineWidth = 2; g.stroke();
    }
    if (look) { // the line a click would take
      path(look.points, look.closed); g.strokeStyle = ON; g.lineWidth = 4; g.globalAlpha = 0.7; g.stroke(); g.globalAlpha = 1;
      if (!look.closed) for (const q of [look.points[0], look.points[look.points.length - 1]]) { const [x, y] = S(q); g.strokeStyle = OUT; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, 2 * Math.PI); g.stroke(); }
    }
    handles();
  }
  // On the ground in 3D, which is the terrain where it is shown: the red lines
  function build3d(three) {
    T = three;
    const up = 0.1, at = q => [q[0] - view.o[0], q[1] - view.o[1], (q[2] || 0) + up], on = view.land?.();
    for (const s of list()) {
      const e = [];
      for (const [a, b] of edges(s.points)) for (const [p, q] of on ? layLine(on.t, on.g0, a, b) : [[a, b]]) e.push(...at(p), ...at(q));
      const l = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(e, 3)), new T.LineBasicMaterial({ color: s.id === sel ? ON : LINE }));
      l.renderOrder = -1;
      view.masses.add(l);
    }
  }

  // ---------- editing, in plan ----------
  // A click on a red line selects that site; then drag a corner or a side, double-click a side to add a corner,
  // click a corner and press Delete to remove it. Delete alone removes that site.
  function partAt(m) {
    if (!plan()) return null;
    const s = site();
    if (s) {
      const p = s.points, i = p.findIndex(q => dist(S(q), m) < 9);
      if (i >= 0) return { id: s.id, k: 'corner', i };
      const j = p.findIndex((q, k) => segDist(m, S(q), S(p[(k + 1) % p.length])) < 7);
      if (j >= 0) return { id: s.id, k: 'side', i: j };
    }
    for (const o of list()) {
      if (o === s) continue;
      const p = o.points, j = p.findIndex((q, k) => segDist(m, S(q), S(p[(k + 1) % p.length])) < 7);
      if (j >= 0) return { id: o.id, k: 'side', i: j };
    }
    return null;
  }
  function choose(id) {
    if (id === sel) return;
    sel = id; part = null; key = '';
    if (id) { ctx.select(null); ctx.drop(); }
    refresh(); redraw(); if (view.mode === '3d') view.build3d(); ctx.hint();
  }
  // Mouse down in plan with Select; building says whether a building is under it. True if this took the click.
  function down(m, building) {
    if (!plan()) return false;
    const h = partAt(m);
    if (h && h.id === sel) {
      part = h.k === 'corner' ? h : null;
      drag = { k: h.k, i: h.i, at: view.toWorld(...m), down: m, was: site().points.map(q => [...q]), before: ctx.snap(), live: false };
      redraw(); return true;
    }
    if (h && !building) { choose(h.id); return true; }
    if (sel) choose(null);
    return false;
  }
  function move(m) {
    if (!drag) return false;
    if (!drag.live && dist(m, drag.down) < 4) return true;
    const no = ctx.locked(site());
    if (no) { if (!drag.told) { drag.told = true; ctx.toast(no); } return true; }
    drag.live = true;
    const s = site(), w = view.toWorld(...m), c = ctx.catchAt(w), q = c ? c.p : [Math.round(w[0] * 10) / 10, Math.round(w[1] * 10) / 10];
    snap = c;
    const p = drag.k === 'corner' ? drag.was.map((v, i) => (i === drag.i ? q : v)) : moveSide(drag.was, drag.i, q);
    if (p && outlineOk(p)) s.points = p;
    refresh(); redraw();
    return true;
  }
  function up() {
    if (!drag) return false;
    const d = drag;
    drag = null; snap = null;
    if (d.live) ctx.commit(d.before);
    redraw();
    return true;
  }
  function dbl(m) {
    const s = site();
    if (!s || !plan()) return false;
    const h = partAt(m);
    if (h?.k !== 'side' || h.id !== s.id) return false;
    const no = ctx.locked(s);
    if (no) { ctx.toast(no); return true; }
    const p = s.points, a = p[h.i], b = p[(h.i + 1) % p.length], u = unit(a, b), l = dist(a, b), w = view.toWorld(...m);
    const t = Math.max(0, Math.min(l, (w[0] - a[0]) * u[0] + (w[1] - a[1]) * u[1])), k = Math.abs(t - l / 2) < 11 / view.px() ? l / 2 : Math.round(t * 10) / 10;
    if (k < 0.1 || l - k < 0.1) { ctx.toast('This side is too short for another corner.'); return true; }
    const q = [...p.slice(0, h.i + 1), add(a, u, k), ...p.slice(h.i + 1)], id = s.id;
    ctx.change(() => { find(id).points = q; });
    part = { id, k: 'corner', i: h.i + 1 };
    return true;
  }
  function handles() {
    const s = site(), g = view.g;
    if (!s || !plan()) return;
    const h = drag ? { k: drag.k, i: drag.i } : hot?.id === s.id ? hot : null, p = s.points;
    if (h?.k === 'side') { path([p[h.i], p[(h.i + 1) % p.length]]); g.strokeStyle = ON; g.lineWidth = 5; g.stroke(); }
    if (p.length <= 400) for (const [i, q] of p.entries()) {
      const [x, y] = S(q);
      g.fillStyle = part?.i === i || (h?.k === 'corner' && h.i === i) ? ON : '#fff'; g.strokeStyle = '#111827'; g.lineWidth = 1.5;
      g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8);
    }
    if (drag && snap?.kind) view.marker(snap);
  }
  function removeId(id) {
    const s = find(id);
    if (!s) return;
    const no = ctx.locked(s);
    if (no) return ctx.toast(no);
    if (sel === id) { sel = null; part = null; }
    ctx.change(() => { const p = ctx.opt().project; p.sites = sitesOf(ctx.opt()).filter(x => x.id !== id); if (!p.sites.length) delete p.sites; });
    ctx.toast(`${s.name} removed. Ctrl+Z brings it back.`);
  }
  function remove() {
    const s = site();
    if (!s) return false;
    const no = ctx.locked(s);
    if (no) { ctx.toast(no); return true; }
    if (part) {
      const q = s.points.filter((_, k) => k !== part.i), id = s.id;
      if (!outlineOk(q)) { ctx.toast('The boundary needs at least three corners, and cannot cross or touch itself.'); return true; }
      part = null; ctx.change(() => { find(id).points = q; }); return true;
    }
    removeId(s.id);
    return true;
  }
  // A new site from the Draw tool, or from a line of the underlay, added to the others; told: what was closed
  function set(points, told) {
    const s = newSite(points, list());
    ctx.change(() => { const p = ctx.opt().project; p.sites = [...sitesOf(ctx.opt()), s]; });
    sel = null; part = null; key = ''; focus = s.id;
    ctx.toast(`${s.name}: ${num(area(points))} m². Rename it under Site boundaries, in Set up.${told ? ' ' + told : ''}`, 7000);
  }

  // ---------- panel ----------
  function refresh() {
    const h = hits(), all = list();
    let w = ctx.figs.querySelector('#swarn');
    if (h.length && !w) ctx.figs.prepend(w = Object.assign(document.createElement('div'), { className: 'warn', id: 'swarn' }));
    if (!h.length && w) { w.remove(); w = null; }
    const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
    const what = all.length > 1 ? 'the nearest site boundary' : 'the site boundary';
    if (w) w.replaceChildren(el('b', { textContent: all.length > 1 ? '⚠︎ Outside the site boundaries' : '⚠︎ Outside the site boundary' }), ...h.map(c => {
      const go = el('button', { textContent: 'Select' });
      go.onclick = () => ctx.select(c.b.id);
      return el('div', { className: 'row' }, el('span', { textContent: `${c.b.name}: ${fmtMm(c.past)} mm past ${what}, ${num(c.area)} m² outside` }), go);
    }), el('small', { textContent: 'Move or reshape the building. Nothing is stopped; this only warns.' }));
    const k = JSON.stringify([all, sel]);
    if (k === key || (document.activeElement?.tagName === 'INPUT' && ctx.panel.contains(document.activeElement))) return; // not while a name is typed
    key = k;
    const btn = (t, title, f) => { const b = el('button', { textContent: t, title }); b.onclick = () => { b.blur(); f(); }; return b; };
    const addB = btn(all.length ? 'Add another site' : 'Add site boundary', 'Click a line of the underlay to follow it round, or click the corners', ctx.draw);
    if (!all.length) return ctx.panel.replaceChildren(el('p', { className: 'note', textContent: 'None yet. The red line of the site: take it from a line of the underlay, or draw it. A bid with several sites has one each.' }), el('p', {}, addB));
    const rows = byName(all).map(s => {
      const dot = el('span', { className: 'dot' });
      dot.style.background = LINE;
      const name = el('input', { value: s.name, maxLength: 80, className: 'rn', title: 'Name' });
      name.onclick = e => e.stopPropagation();
      name.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') name.value = s.name; name.blur(); } };
      name.onchange = () => { const v = name.value.trim(); if (v && v !== s.name && !all.some(o => o.name === v)) ctx.change(() => { find(s.id).name = v; }); else { if (v !== s.name && v) ctx.toast('Another site has that name.'); name.value = s.name; } };
      const x = el('button', { textContent: '×', className: 'x', title: 'Remove this site boundary' });
      x.onclick = e => { e.stopPropagation(); x.blur(); removeId(s.id); };
      const row = el('tr', { className: 'pick' + (s.id === sel ? ' sel' : ''), title: 'Click to select it on the drawing' },
        el('td', {}, dot, name, ...(s.pinned ? [el('span', { className: 'note', textContent: ' · pinned' })] : [])), el('td', { textContent: `${num(area(s.points))} m²` }), el('td', {}, x));
      row.onclick = () => choose(s.id === sel ? null : s.id);
      return row;
    });
    const s = site();
    ctx.panel.replaceChildren(el('table', { id: 'stab' }, ...rows),
      el('p', { className: 'note', textContent: s ? `${s.name}: perimeter ${fmtMm(perimeter(s.points))} mm, ${s.points.length} corners.` : all.length > 1 ? `${all.length} sites, ${num(all.reduce((x, o) => x + area(o.points), 0))} m² in all. Each building counts in the site under most of its footprint.` : '' }),
      el('p', {}, addB),
      el('p', { className: 'note', textContent: 'To keep buildings back from a boundary, use Setback from a line and click a side of it.' }));
    if (focus) { const i = [...ctx.panel.querySelectorAll('tr')][all.findIndex(o => o.id === focus)]?.querySelector('.rn'); focus = null; if (i) { i.focus(); i.select(); } }
  }

  return {
    under, draw, build3d, down, move, up, dbl, remove, set, follow, refresh, hits,
    get sel() { return sel; },
    get editing() { return !!drag; }, // a corner or a side being dragged
    get look() { return look; },
    selected: site,
    clearLook() { if (look) { look = null; redraw(); } },
    hover(m) { const h = drag ? hot : partAt(m); if (JSON.stringify(h) !== JSON.stringify(hot)) { hot = h; redraw(); } return h ? (h.k === 'corner' ? 'grab' : 'side') : null; },
    segs: () => list().filter(s => !(drag && s.id === sel)).flatMap(s => edges(s.points)), // they catch while drawing
    area: () => list().reduce((x, s) => x + area(s.points), 0),
    drop() { if (sel) { sel = null; part = null; key = ''; refresh(); redraw(); } },
    esc() {
      if (drag) { site().points = drag.was; drag = null; snap = null; refresh(); redraw(); return true; }
      if (part) { part = null; redraw(); return true; }
      if (sel) { choose(null); return true; }
      return false;
    },
    hint() {
      const s = site();
      if (!s) return null;
      if (part) return 'Drag the corner. Delete removes it; Esc lets it go.';
      return `${s.name}: drag a corner or a side. Double-click a side to add a corner. Click a corner and press Delete to remove it; Delete alone removes this site boundary.`;
    },
  };
}
