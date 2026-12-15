// Site boundary: the red line of the site (phase 0; Max, 15/12/2026). One closed outline, kept per option in
// opt.project.site until the project file exists (phase 1), so New takes it with it. Real coordinates in metres.
//   site - { points, pinned? }
// It is drawn with the Draw tool (main.js, in site mode) or taken from a line of the underlay: a click on the
// line follows it through the lines that touch it, on the same layer, until it comes back to the start.
// Any volume of a building that goes outside it is reported, with how far and how much. Nothing is stopped.
import { dist, area, pieces, segDist, outlineOk, bounds, moveSide, unit, TOL } from './geom.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000));
const num = v => mm.format(Math.round(v));
export const GAP = 0.05; // a gap of up to 50 mm in the CAD line is closed without asking
const LINE = '#dc2626', ON = '#1d4ed8', OUT = '#ea580c';
const edges = p => p.map((a, i) => [a, p[(i + 1) % p.length]]);
const add = (a, o, k = 1) => [a[0] + o[0] * k, a[1] + o[1] * k];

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
// The volumes of each building that go outside the site: the ground they cover there (m², seen from above,
// so an overhang counts) and how far past the boundary they reach (metres)
export function outside(buildings, site) {
  const s = site?.points, out = [];
  if (!s) return out;
  const box = bounds(s), sides = edges(s);
  for (const b of buildings) {
    const ts = b.tiers.filter(t => { const q = bounds(t.outline.points); return q[0] < box[0] || q[1] < box[1] || q[2] > box[2] || q[3] > box[3] || pieces([s, t.outline.points], f => !f[0] && f[1]).some(p => area(p) > 0.001); });
    if (!ts.length) continue;
    const parts = pieces([s, ...ts.map(t => t.outline.points)], f => !f[0] && f.slice(1).some(Boolean)), a = parts.reduce((x, q) => x + area(q), 0);
    if (a < 0.01) continue;
    const past = Math.max(...parts.flat().map(v => Math.min(...sides.map(([p, q]) => segDist(v, p, q)))));
    out.push({ b, area: a, past, parts });
  }
  return out;
}
// Reads the site boundary of a saved file: null if it cannot be read
export function readSite(x) {
  const n = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9;
  if (!x || !Array.isArray(x.points) || !x.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n)) || !outlineOk(x.points)) return null;
  return { points: x.points.map(p => [p[0], p[1]]), ...(x.pinned === true ? { pinned: true } : {}) };
}
export const perimeter = p => edges(p).reduce((s, [a, b]) => s + dist(a, b), 0);

// ---------- on the drawing and in the panel ----------
// ctx: { view, opt(), change(f), commit(before), snap(), toast(s), hint(), catchAt(w), underlays(), draw() (the Draw tool
// in site mode), select(id), drop() (the other selections), locked(o), panel, figs }
export function makeSite(ctx) {
  const { view } = ctx;
  let sel = false, part = null, hot = null, drag = null, snap = null, look = null, key = '', T = null, cache = { k: null, v: [] };
  const site = () => ctx.opt().project.site || null;
  const S = (p, z) => view.toScreen(p, z);
  const plan = () => view.mode === 'plan';
  const redraw = () => view.draw();
  function hits() {
    const k = JSON.stringify([site()?.points, view.buildings.map(b => b.tiers.map(t => t.outline.points))]);
    if (k !== cache.k) cache = { k, v: outside(view.buildings, site()) };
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
    if (look?.u === h.u && look.i === h.i) return look;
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
  // Under the buildings, in plan: the red line, dash and dot as on a site plan
  function under() {
    const s = site();
    if (!plan() || !s) return;
    const g = view.g;
    path(s.points, true); g.strokeStyle = sel ? ON : LINE; g.lineWidth = sel ? 3 : 2.5; g.setLineDash([16, 4, 3, 4]); g.stroke(); g.setLineDash([]);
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
  // On the ground in 3D: the red line
  function build3d(three) {
    T = three;
    const s = site();
    if (!s) return;
    const z = 0.05, at = q => [q[0] - view.o[0], q[1] - view.o[1]], e = [];
    s.points.forEach((q, i) => e.push(...at(q), z, ...at(s.points[(i + 1) % s.points.length]), z));
    const l = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(e, 3)), new T.LineBasicMaterial({ color: sel ? ON : LINE }));
    l.renderOrder = -1;
    view.masses.add(l);
  }

  // ---------- editing, in plan ----------
  // A click on the red line selects it; then drag a corner or a side, double-click a side to add a corner,
  // click a corner and press Delete to remove it. Delete alone removes the boundary.
  function partAt(m) {
    const s = site();
    if (!s || !plan()) return null;
    const p = s.points;
    if (sel) { const i = p.findIndex(q => dist(S(q), m) < 9); if (i >= 0) return { k: 'corner', i }; }
    const j = p.findIndex((q, k) => segDist(m, S(q), S(p[(k + 1) % p.length])) < 7);
    return j >= 0 ? { k: 'side', i: j } : null;
  }
  function choose(on) {
    if (on === sel) return;
    sel = on; part = null; key = '';
    if (on) { ctx.select(null); ctx.drop(); }
    refresh(); redraw(); if (view.mode === '3d') view.build3d(); ctx.hint();
  }
  // Mouse down in plan with Select; building says whether a building is under it. True if this took the click.
  function down(m, building) {
    if (!plan()) return false;
    const h = partAt(m);
    if (h && sel) {
      part = h.k === 'corner' ? h : null;
      drag = { k: h.k, i: h.i, at: view.toWorld(...m), down: m, was: site().points.map(q => [...q]), before: ctx.snap(), live: false };
      redraw(); return true;
    }
    if (h && !building) { choose(true); return true; }
    if (sel) choose(false);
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
    if (!s || !sel || !plan()) return false;
    const h = partAt(m);
    if (h?.k !== 'side') return false;
    const no = ctx.locked(s);
    if (no) { ctx.toast(no); return true; }
    const p = s.points, a = p[h.i], b = p[(h.i + 1) % p.length], u = unit(a, b), l = dist(a, b), w = view.toWorld(...m);
    const t = Math.max(0, Math.min(l, (w[0] - a[0]) * u[0] + (w[1] - a[1]) * u[1])), k = Math.abs(t - l / 2) < 11 / view.px() ? l / 2 : Math.round(t * 10) / 10;
    if (k < 0.1 || l - k < 0.1) { ctx.toast('This side is too short for another corner.'); return true; }
    const q = [...p.slice(0, h.i + 1), add(a, u, k), ...p.slice(h.i + 1)];
    ctx.change(() => { site().points = q; });
    part = { k: 'corner', i: h.i + 1 };
    return true;
  }
  function handles() {
    const s = site(), g = view.g;
    if (!s || !sel || !plan()) return;
    const h = drag ? { k: drag.k, i: drag.i } : hot, p = s.points;
    if (h?.k === 'side') { path([p[h.i], p[(h.i + 1) % p.length]]); g.strokeStyle = ON; g.lineWidth = 5; g.stroke(); }
    if (p.length <= 400) for (const [i, q] of p.entries()) {
      const [x, y] = S(q);
      g.fillStyle = part?.i === i || (h?.k === 'corner' && h.i === i) ? ON : '#fff'; g.strokeStyle = '#111827'; g.lineWidth = 1.5;
      g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8);
    }
    if (drag && snap?.kind) view.marker(snap);
  }
  function remove() {
    const s = site();
    if (!s || !sel) return false;
    const no = ctx.locked(s);
    if (no) { ctx.toast(no); return true; }
    if (part) {
      const q = s.points.filter((_, k) => k !== part.i);
      if (!outlineOk(q)) { ctx.toast('The boundary needs at least three corners, and cannot cross or touch itself.'); return true; }
      part = null; ctx.change(() => { site().points = q; }); return true;
    }
    sel = false; part = null;
    ctx.change(() => { delete ctx.opt().project.site; });
    ctx.toast('Site boundary removed. Ctrl+Z brings it back.');
    return true;
  }
  // A new boundary from the Draw tool, or from a line of the underlay; told: what was closed
  function set(points, told) {
    const was = site();
    if (was?.pinned) return ctx.toast(ctx.locked(was));
    ctx.change(() => { ctx.opt().project.site = { points: points.map(q => [q[0], q[1]]) }; });
    sel = false; part = null; key = '';
    ctx.toast(`Site boundary${was ? ' replaced' : ''}: ${num(area(points))} m².${told ? ' ' + told : ''}`, 7000);
  }

  // ---------- panel ----------
  function refresh() {
    const h = hits();
    let w = ctx.figs.querySelector('#swarn');
    if (h.length && !w) ctx.figs.prepend(w = Object.assign(document.createElement('div'), { className: 'warn', id: 'swarn' }));
    if (!h.length && w) { w.remove(); w = null; }
    const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
    if (w) w.replaceChildren(el('b', { textContent: '⚠︎ Outside the site boundary' }), ...h.map(c => {
      const go = el('button', { textContent: 'Select' });
      go.onclick = () => ctx.select(c.b.id);
      return el('div', { className: 'row' }, el('span', { textContent: `${c.b.name}: ${fmtMm(c.past)} mm past it, ${num(c.area)} m² outside` }), go);
    }), el('small', { textContent: 'Move or reshape the building. Nothing is stopped; this only warns.' }));
    const s = site(), k = JSON.stringify([s, sel]);
    if (k === key) return;
    key = k;
    const btn = (t, title, f) => { const b = el('button', { textContent: t, title }); b.onclick = () => { b.blur(); f(); }; return b; };
    if (!s) return ctx.panel.replaceChildren(el('p', { className: 'note', textContent: 'None yet. The red line of the site: take it from a line of the underlay, or draw it.' }),
      el('p', {}, btn('Add site boundary', 'Click a line of the underlay to follow it round, or click the corners', ctx.draw)));
    const dot = el('span', { className: 'dot' });
    dot.style.background = LINE;
    const row = el('tr', { className: 'pick' + (sel ? ' sel' : ''), title: 'Click to select it on the drawing' },
      el('td', {}, dot, 'Site boundary', ...(s.pinned ? [el('span', { className: 'note', textContent: ' · pinned' })] : [])), el('td', { textContent: `${num(area(s.points))} m²` }));
    row.onclick = () => choose(!sel);
    ctx.panel.replaceChildren(el('table', { id: 'stab' }, row),
      el('p', { className: 'note', textContent: `Perimeter ${fmtMm(perimeter(s.points))} mm, ${s.points.length} corners. To keep buildings back from it, use Setback from a line and click a side of the boundary.` }),
      el('p', {}, btn('Redraw', 'Take it again from the underlay, or draw it again', ctx.draw), ' ', btn('Remove', 'Remove the site boundary', () => { sel = true; part = null; remove(); })));
  }

  return {
    under, draw, build3d, down, move, up, dbl, remove, set, follow, refresh, hits,
    get sel() { return sel; },
    get look() { return look; },
    clearLook() { if (look) { look = null; redraw(); } },
    hover(m) { const h = drag ? hot : partAt(m); if (JSON.stringify(h) !== JSON.stringify(hot)) { hot = h; redraw(); } return h ? (h.k === 'corner' && sel ? 'grab' : 'side') : null; },
    segs: () => (drag || !site() ? [] : edges(site().points)), // it catches while drawing
    area: () => (site() ? area(site().points) : 0),
    drop() { if (sel) { sel = false; part = null; key = ''; refresh(); redraw(); } },
    esc() {
      if (drag) { site().points = drag.was; drag = null; snap = null; refresh(); redraw(); return true; }
      if (part) { part = null; redraw(); return true; }
      if (sel) { choose(false); return true; }
      return false;
    },
    hint() {
      if (!sel) return null;
      if (part) return 'Drag the corner. Delete removes it; Esc lets it go.';
      return 'Site boundary: drag a corner or a side. Double-click a side to add a corner. Click a corner and press Delete to remove it; Delete alone removes the boundary.';
    },
  };
}
