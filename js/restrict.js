// Restricted areas: ground where no building may go (phase 0; Max, 15/12/2026). They are not buildings and
// are not in the figures. Kept per option in opt.project.restricted until the project file exists (phase 1),
// so a new option made from this one takes them. Real coordinates in metres.
//   setback - name; line: the boundary, two points or more; side: 1 left of the line, -1 right; depth
//   drawn   - name; points: any outline (an easement, a tunnel, a protected tree)
// Any volume of a building inside one, also one that overhangs, is reported. Nothing is stopped.
import { dist, unit, area, pieces, segDist, outlineOk, pathOk, innerPoint, overlap, bounds, moveSide } from './geom.js';
import { layLine, layArea } from './terr.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000)); // as view.js, which cannot be loaded outside the browser
const num = v => mm.format(Math.round(v));

export const TOOLS = ['setback', 'nobuild'];
const GREY = '#4b5563', ON = '#1d4ed8', RED = '#dc2626', ARC = Math.PI / 18;
let seq = 0;
const rid = () => 'r' + Date.now().toString(36) + (seq++).toString(36);
const add = (a, o, k = 1) => [a[0] + o[0] * k, a[1] + o[1] * k];
const cross = (u, v) => u[0] * v[1] - u[1] * v[0];

// ---------- geometry, kept apart so it can be tested ----------
// The strip of a setback: everything within depth of the line, on its side. Where the line turns away
// from the strip the corner is rounded, as a distance is the same all round a point.
export function stripShape(r) {
  const p = r.line, n = p.length, d = r.depth;
  const off = i => { const u = unit(p[i], p[i + 1]); return [-u[1] * r.side * d, u[0] * r.side * d]; };
  const far = [add(p[0], off(0))];
  for (let i = 1; i < n - 1; i++) {
    const u = unit(p[i - 1], p[i]), v = unit(p[i], p[i + 1]), c = cross(u, v), a = off(i - 1), b = off(i);
    if (c * r.side > 1e-9) { // turning towards the strip: the two far edges meet
      const t = cross([b[0] - a[0], b[1] - a[1]], v) / c;
      far.push(add(add(p[i], a), u, t));
    } else if (c * r.side < -1e-9) {
      const a0 = Math.atan2(a[1], a[0]), turn = Math.atan2(c, u[0] * v[0] + u[1] * v[1]), m = Math.max(1, Math.ceil(Math.abs(turn) / ARC));
      for (let k = 0; k <= m; k++) far.push(add(p[i], [Math.cos(a0 + turn * k / m), Math.sin(a0 + turn * k / m)], d));
    } else far.push(add(p[i], b));
  }
  far.push(add(p[n - 1], off(n - 2)));
  return [...p.map(q => [q[0], q[1]]), ...far.reverse()];
}
const shapes = new Map();
export function shapeOf(r) {
  if (r.type !== 'setback') return r.points;
  const k = JSON.stringify([r.line, r.side, r.depth]);
  if (!shapes.has(k)) { if (shapes.size > 200) shapes.clear(); shapes.set(k, stripShape(r)); }
  return shapes.get(k);
}
// The side of the line a point is on: 1 left, -1 right, by the nearest piece of the line
export function sideOf(line, w) {
  let best = null;
  for (let i = 0; i < line.length - 1; i++) { const d = segDist(w, line[i], line[i + 1]); if (!best || d < best.d) best = { d, i }; }
  const a = line[best.i], u = unit(a, line[best.i + 1]);
  return cross(u, [w[0] - a[0], w[1] - a[1]]) >= 0 ? 1 : -1;
}
// The buildings inside each restricted area: the ground they cover in it (m², every volume seen from above,
// so an overhang counts) and, for a setback, how far past its edge the nearest part comes (metres from it)
export function conflicts(buildings, list) {
  const out = [];
  for (const r of list || []) {
    const s = shapeOf(r), box = bounds(s);
    for (const b of buildings) {
      const ts = b.tiers.filter(t => { const q = bounds(t.outline.points); return q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1] && overlap(t.outline.points, s); });
      if (!ts.length) continue;
      const all = pieces([s, ...ts.map(t => t.outline.points)], f => f[0] && f.slice(1).some(Boolean)), a = all.reduce((x, q) => x + area(q), 0);
      if (a < 0.01) continue;
      const parts = ts.map(t => ({ t, pieces: pieces([s, t.outline.points], f => f[0] && f[1]) }));
      let into = null;
      if (r.type === 'setback') {
        const near = Math.min(...all.flat().map(v => Math.min(...r.line.slice(1).map((q, i) => segDist(v, r.line[i], q)))));
        into = Math.max(0, r.depth - near);
      }
      out.push({ r, b, area: a, into, parts });
    }
  }
  return out;
}
// Reads the restricted areas of a saved file: what cannot be read is left out
export function readRestricted(list) {
  const n = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const p = q => Array.isArray(q) && q.length === 2 && q.every(v => n(v, -1e9, 1e9));
  return (Array.isArray(list) ? list : []).filter(x => typeof x?.id === 'string' && typeof x.name === 'string' && !!x.name.trim() && x.name.length <= 80 && (
    x.type === 'setback' ? Array.isArray(x.line) && x.line.length >= 2 && x.line.every(p) && pathOk(x.line, false) && (x.side === 1 || x.side === -1) && n(x.depth, 0.1, 500) && outlineOk(stripShape(x))
    : x.type === 'drawn' && Array.isArray(x.points) && x.points.every(p) && outlineOk(x.points)));
}
const nextName = (list, s) => { let k = 1; while (list.some(r => r.name === `${s} ${k}`)) k++; return `${s} ${k}`; };

// ---------- editing polygons in plan ----------
// Shared by the restricted areas and the open spaces (space.js), so both behave the same. ctx: { view, list() items { id, points } or
// setbacks { id, line, side, depth }, busy() another tool is on, refresh(again) the panel (again: also if nothing changed), deep(d) the depth
// of a setback that was dragged, change, commit, snap, select, toast, hint, catchAt, axesAt, ARROW, locked }
export function makeEditor(ctx) {
  const { view } = ctx, drawn = r => r.type !== 'setback';
  let sel = null, drag = null, part = null, hot = null, snap = null;
  const list = ctx.list, find = id => list().find(r => r.id === id), S = p => view.toScreen(p), plan = () => view.mode === 'plan', redraw = () => view.draw();
  const path = (p, close) => { const g = view.g; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...S(q)) : g.moveTo(...S(q)))); if (close) g.closePath(); };
  // A click on an area selects it; then, as a footprint: drag a corner, a side or the area itself. A setback
  // has the points of its line and its far edge, which sets the depth. Double-click a side to add a corner.
  const far = r => { const s = shapeOf(r); return s.slice(r.line.length); }; // the far edge of a strip, as a path
  // What of the selected area is under the mouse (screen point m): { k: 'corner' | 'side' | 'depth' | 'body', i }
  // The direction arrows of a corner, as on a footprint: X and Y (or the main direction and square to it) and
  // along its sides. A point of a setback line looks only at its own neighbours.
  function axesOf(r, i) {
    const l = drawn(r) ? r.points : r.line, n = l.length;
    const [p, k] = drawn(r) ? [l, i] : i === 0 ? [[l[0], l[1]], 0] : i === n - 1 ? [[l[i - 1], l[i]], 1] : [l.slice(i - 1, i + 2), 1];
    return ctx.axesAt(p, k).filter(a => Math.hypot(...a.u) > 0.5);
  }
  function arrowAt(r, i, m) {
    const q = (drawn(r) ? r.points : r.line)[i], c = S(q), on = (u, k) => add(c, u, k);
    return axesOf(r, i).find(a => { const u = view.dir(q, a.u); return segDist(m, on(u, ctx.ARROW[0]), on(u, ctx.ARROW[1] + 8)) < 8; }) || null;
  }
  function arrows(r, i) {
    const g = view.g, q = (drawn(r) ? r.points : r.line)[i], [x, y] = S(q), [a0, a1] = ctx.ARROW;
    for (const { u: w, colour, kind } of axesOf(r, i)) {
      const u = view.dir(q, w), a = [x + u[0] * a0, y + u[1] * a0], b = [x + u[0] * a1, y + u[1] * a1];
      g.strokeStyle = g.fillStyle = colour; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
      g.beginPath(); g.moveTo(b[0] + u[0] * 8, b[1] + u[1] * 8); g.lineTo(b[0] + u[1] * 5, b[1] - u[0] * 5); g.lineTo(b[0] - u[1] * 5, b[1] + u[0] * 5); g.closePath(); g.fill();
      if (colour !== ON) view.text(kind[0], b[0] + u[0] * 17, b[1] + u[1] * 17, { bold: true, colour });
    }
  }
  function partAt(m) {
    const r = sel && find(sel);
    if (!r || !plan()) return null;
    const axis = part && part.i < (drawn(r) ? r.points : r.line).length && arrowAt(r, part.i, m);
    if (axis) return { k: 'corner', i: part.i, axis };
    const p = drawn(r) ? r.points : r.line, i = p.findIndex(q => dist(S(q), m) < 9);
    if (i >= 0) return { k: 'corner', i };
    if (drawn(r)) { const j = p.findIndex((q, k) => segDist(m, S(q), S(p[(k + 1) % p.length])) < 7); if (j >= 0) return { k: 'side', i: j }; }
    else { const f = far(r).map(q => S(q)); if (f.slice(1).some((q, k) => segDist(m, f[k], q) < 7)) return { k: 'depth' }; }
    return pointIn(shapeOf(r), view.toWorld(...m)) || !drawn(r) && r.line.slice(1).some((q, k) => segDist(m, S(r.line[k]), S(q)) < 7) ? { k: 'body' } : null;
  }
  const pointIn = (p, w) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > w[1]) !== (p[j][1] > w[1]) && w[0] < (p[j][0] - p[i][0]) * (w[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  // Mouse down in plan with Select; building says whether a building is under it. True if this took the click.
  function down(m, building) {
    if (ctx.busy() || !plan()) return false;
    const h = partAt(m);
    if (h && (h.k !== 'body' || !building)) {
      part = h.k === 'corner' ? { k: 'corner', i: h.i } : null;
      drag = { id: sel, k: h.k, i: h.i, axis: h.axis || null, at: view.toWorld(...m), down: m, was: structuredClone(find(sel)), before: ctx.snap(), live: false };
      redraw(); return true;
    }
    if (!building) { // a click on an area that is not selected: select it, nothing moves yet
      const w = view.toWorld(...m), r = [...list()].reverse().find(q => pointIn(shapeOf(q), w));
      if (r) { ctx.select(null); sel = r.id; part = null; ctx.refresh(true); redraw(); ctx.hint(); return true; }
    }
    if (sel) { sel = null; part = null; ctx.refresh(true); redraw(); }
    return false;
  }
  function move(m) {
    if (!drag) return false;
    if (!drag.live && dist(m, drag.down) < 4) return true;
    const no = ctx.locked?.(find(drag.id));
    if (no) { if (!drag.told) { drag.told = true; ctx.toast(no); } return true; } // pinned
    drag.live = true;
    const r = find(drag.id), was = drag.was, w = view.toWorld(...m), s = ctx.catchAt(w), d = [w[0] - drag.at[0], w[1] - drag.at[1]];
    let q = s ? s.p : w;
    if (!r) { drag = null; return false; }
    const round = v => Math.round(v * 10) / 10, go = p => p.map(v => [v[0] + round(d[0]), v[1] + round(d[1])]);
    snap = s && drag.k !== 'body' ? s : null;
    view.guide = null;
    if (drag.k === 'corner') { // held to an arrow, or close enough to one of the directions to follow it
      const c = (drawn(was) ? was.points : was.line)[drag.i], v = drag.axis ? [w[0] - drag.at[0] + c[0], w[1] - drag.at[1] + c[1]] : w;
      const along = (u, x) => (x[0] - c[0]) * u[0] + (x[1] - c[1]) * u[1], off = u => Math.abs((v[0] - c[0]) * u[1] - (v[1] - c[1]) * u[0]);
      const t = drag.axis ? ctx.catchAt(v) : s, ax = drag.axis || (!s && axesOf(was, drag.i).filter(a => off(a.u) < 8 / view.px()).sort((a, b) => off(a.u) - off(b.u))[0]);
      if (ax) {
        q = add(c, ax.u, t ? along(ax.u, t.p) : round(along(ax.u, v)));
        snap = { p: q, kind: t?.kind || ax.kind }; view.guide = { p: c, u: ax.u, colour: ax.colour };
      }
    }
    if (drawn(r)) {
      let p = was.points;
      if (drag.k === 'corner') p = p.map((v, i) => (i === drag.i ? q : v));
      else if (drag.k === 'side') p = moveSide(was.points, drag.i, q) || r.points;
      else p = go(p);
      if (outlineOk(p)) r.points = p;
    } else {
      const t = { ...was, line: was.line };
      if (drag.k === 'corner') t.line = was.line.map((v, i) => (i === drag.i ? q : v));
      else if (drag.k === 'body') t.line = go(was.line);
      else { const e = Math.min(...was.line.slice(1).map((v, k) => segDist(q, was.line[k], v))); t.depth = Math.min(500, Math.max(0.1, s ? Math.round(e * 1000) / 1000 : round(e))); }
      if (pathOk(t.line, false) && outlineOk(stripShape(t))) { r.line = t.line; r.depth = t.depth; }
    }
    ctx.refresh(); redraw();
    return true;
  }
  function up() {
    if (!drag) return false;
    const d = drag;
    drag = null; snap = null; view.guide = null;
    if (d.live) { if (find(d.id)?.depth) ctx.deep(find(d.id).depth); ctx.commit(d.before); }
    redraw();
    return true;
  }
  function dbl(m) { // a corner on a side of a drawn area, or on the line of a setback
    const r = sel && find(sel);
    if (!r || ctx.busy() || !plan()) return false;
    const p = drawn(r) ? r.points : r.line, n = drawn(r) ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if (segDist(m, S(a), S(b)) >= 7) continue;
      const w = view.toWorld(...m), u = unit(a, b), l = dist(a, b), t = Math.max(0, Math.min(l, (w[0] - a[0]) * u[0] + (w[1] - a[1]) * u[1])), k = Math.abs(t - l / 2) < 11 / view.px() ? l / 2 : Math.round(t * 10) / 10;
      if (k < 0.1 || l - k < 0.1) { ctx.toast('This side is too short for another corner.'); return true; }
      const q = [...p.slice(0, i + 1), add(a, u, k), ...p.slice(i + 1)];
      ctx.change(() => { const x = find(r.id); if (drawn(x)) x.points = q; else x.line = q; });
      part = { k: 'corner', i: i + 1 };
      return true;
    }
    return false;
  }
  function removeCorner() { // Delete with a corner picked
    const r = sel && find(sel), p = r && (drawn(r) ? r.points : r.line);
    if (!part || !p || part.i >= p.length) return false;
    const q = p.filter((_, k) => k !== part.i), ok = drawn(r) ? q.length >= 3 && outlineOk(q) : q.length >= 2 && pathOk(q, false) && outlineOk(stripShape({ ...r, line: q }));
    if (!ok) { ctx.toast(drawn(r) ? 'An area needs at least three corners, and cannot cross or touch itself.' : 'A setback line needs at least two points.'); return true; }
    part = null;
    ctx.change(() => { const x = find(r.id); if (drawn(x)) x.points = q; else x.line = q; });
    return true;
  }
  function handles() { // of the selected area, over the buildings
    const r = sel && find(sel), g = view.g;
    if (!r || ctx.busy() || !plan()) return;
    const h = drag ? { k: drag.k, i: drag.i } : hot;
    if (h?.k === 'side') { path([r.points[h.i], r.points[(h.i + 1) % r.points.length]]); g.strokeStyle = ON; g.lineWidth = 5; g.stroke(); }
    if (h?.k === 'depth' || drag?.k === 'depth') {
      path(far(r)); g.strokeStyle = ON; g.lineWidth = 4; g.stroke();
      const f = far(r), c = f[Math.floor(f.length / 2)];
      view.text(`${fmtMm(r.depth)} mm`, ...add(S(c), [0, -14]), { size: 13, colour: ON, bold: true });
    }
    if (part && !drag?.live && part.i < (drawn(r) ? r.points : r.line).length) arrows(r, part.i);
    for (const [i, q] of (drawn(r) ? r.points : r.line).entries()) {
      const [x, y] = S(q);
      g.fillStyle = part?.i === i || (h?.k === 'corner' && h.i === i) ? ON : '#fff'; g.strokeStyle = '#111827'; g.lineWidth = 1.5;
      g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8);
    }
    if (drag && snap?.kind) view.marker(snap);
  }

  return {
    down, move, up, dbl, handles,
    hover(m) { const h = drag ? hot : partAt(m); if (JSON.stringify(h) !== JSON.stringify(hot)) { hot = h; redraw(); } return h ? (h.k === 'body' ? 'grab' : 'side') : null; },
    // Esc: gives up the drag, then lets the corner go. What is selected is left to the caller
    esc() {
      if (drag) { const r = find(drag.id); if (r) Object.assign(r, drag.was); drag = null; snap = null; view.guide = null; ctx.refresh(); redraw(); return true; }
      if (part) { part = null; redraw(); return true; }
      return false;
    },
    // Delete: the corner picked, or else all of it with gone(id)
    remove(gone) { if (!sel || ctx.busy() || !find(sel)) return false; const no = ctx.locked?.(find(sel)); if (no) { ctx.toast(no); return true; } if (!removeCorner()) gone(sel); return true; },
    get sel() { return sel; }, set sel(id) { if (id !== sel) part = null; sel = id; },
    get part() { return part; },
    get dragging() { return drag?.id ?? null; }, // the one being dragged, which does not catch on itself
    get live() { return drag?.live ? drag.id : null; }, // and has moved already
  };
}

// ---------- areas on the ground in 3D ----------
// Lays an outline on the terrain where it is shown, or at 0: its surface and its edge. Shared with the open spaces (space.js)
export function makeGround(view) {
  const laid = new Map(); // the triangles of each one, kept while neither it nor the terrain changes
  return {
    clear: () => laid.clear(),
    add(T, id, s, material, edge) {
      const up = 0.06, at = q => [q[0] - view.o[0], q[1] - view.o[1], (q[2] || 0) + up], on = view.land?.(), k = JSON.stringify(s);
      let l = laid.get(id);
      if (!l || l.k !== k || l.t !== on?.t || l.g0 !== on?.g0) {
        const c = s.map(q => new T.Vector2(q[0] - s[0][0], q[1] - s[0][1])), tris = T.ShapeUtils.triangulateShape(c, []).map(f => f.map(i => s[i]));
        laid.set(id, l = { k, t: on?.t, g0: on?.g0, p: on ? layArea(on.t, on.g0, tris) : tris.flat() });
      }
      const q3 = l.p.map(at), g = new T.BufferGeometry(), e = [];
      g.setAttribute('position', new T.Float32BufferAttribute(q3.flat(), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(q3.flatMap(q => [q[0], q[1]]), 2));
      const m = new T.Mesh(g, material);
      m.renderOrder = -2;
      s.forEach((q, i) => { const b = s[(i + 1) % s.length]; for (const [a, c] of on ? layLine(on.t, on.g0, q, b) : [[q, b]]) e.push(...at(a), ...at(c)); });
      view.masses.add(m, new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(e, 3)), new T.LineBasicMaterial({ color: edge })));
    },
  };
}

// ---------- the tools and the panel ----------
// ctx: { view, opt(), change(f), toast(s), hint(), done(), catchAt(w), segs(w, r), select(id), levels(b), panel, figs, box (the depth box), depth (its input) }
export function makeRestrict(ctx) {
  const { view } = ctx;
  let tool = null, pts = [], cur = null, snap = null, pick = null, side = 1, siding = false, mouse = [0, 0];
  let focus = null, key = '', T = null, cache = { k: null, v: [] }, last = 30;
  const list = () => ctx.opt().project.restricted || [];
  const find = id => list().find(r => r.id === id);
  const S = (p, z) => view.toScreen(p, z);
  const plan = () => view.mode === 'plan';
  const redraw = () => view.draw();
  // Conflicts of the option as it stands, worked out once for each change
  function hits() {
    const k = JSON.stringify([list(), view.buildings.map(b => b.tiers.map(t => t.outline.points))]);
    if (k !== cache.k) cache = { k, v: conflicts(view.buildings, list()) };
    return cache.v;
  }
  const depth = () => { const v = Number(ctx.depth.value.replace(/[\s,]/g, '')); return ctx.depth.value.trim() && v >= 100 && v <= 500000 ? v / 1000 : null; };

  // ---------- drawing ----------
  function path(p, close) {
    const g = view.g;
    g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...S(q)) : g.moveTo(...S(q)))); if (close) g.closePath();
  }
  function hatch(faces, colour, step = 8) { // diagonal lines inside the faces (screen points), which are the path already
    const g = view.g, all = faces.flat(), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
    const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(view.w, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(view.h, Math.max(...ys)), d = y1 - y0;
    if (x1 < x0 || y1 < y0) return;
    g.save(); g.clip(); g.beginPath();
    for (let x = Math.floor((x0 - d) / step) * step; x < x1; x += step) { g.moveTo(x, y1); g.lineTo(x + d, y0); }
    g.strokeStyle = colour; g.lineWidth = 1; g.stroke(); g.restore();
  }
  function drawArea(r, on) {
    const g = view.g, s = shapeOf(r), col = on ? ON : GREY;
    path(s, true); g.fillStyle = 'rgba(107,114,128,.12)'; g.fill();
    hatch([s.map(q => S(q))], on ? 'rgba(29,78,216,.45)' : 'rgba(75,85,99,.4)');
    path(s, true); g.strokeStyle = col; g.lineWidth = on ? 2 : 1.2; g.setLineDash([7, 4]); g.stroke(); g.setLineDash([]);
    if (r.type === 'setback') { path(r.line); g.strokeStyle = col; g.lineWidth = on ? 3 : 2; g.stroke(); } // the boundary it is measured from
  }
  function label(r) { // over the buildings, so it can be read
    const s = shapeOf(r), c = S(innerPoint(s)), b = bounds(s.map(q => S(q)));
    if (b[2] - b[0] > 50 && b[3] - b[1] > 14) view.text(r.name, ...c, { size: 11, colour: r.id === ed.sel ? ON : GREY, bold: r.id === ed.sel });
  }
  // Under the buildings, in plan
  function under() { if (plan()) for (const r of list()) drawArea(r, r.id === ed.sel); }
  // Over them: where a building is inside, in red; in 3D through whatever is in front, as an overlap
  function conflicts2d() {
    const g = view.g;
    for (const { b, parts } of hits()) {
      const lv = !plan() && ctx.levels(b);
      for (const { t, pieces: ps } of parts) {
        let faces = ps.map(f => f.map(q => S(q)));
        if (!plan()) {
          if (!T) continue;
          const l = lv.get(t.id); let behind = false;
          const put = (q, z) => { const v = new T.Vector3(q[0] - view.o[0], q[1] - view.o[1], z).project(view.cam); if (v.z >= 1) behind = true; return [(v.x + 1) / 2 * view.w, (1 - v.y) / 2 * view.h]; };
          faces = ps.flatMap(f => { const lo = f.map(q => put(q, l.from)), hi = f.map(q => put(q, l.to)); return [lo, hi, ...lo.map((q, i) => { const k = (i + 1) % lo.length; return [q, lo[k], hi[k], hi[i]]; })]; });
          if (behind) continue;
        }
        g.beginPath();
        for (const f of faces) { const a = f.reduce((s, q, i) => s + cross(q, f[(i + 1) % f.length]), 0), o = a < 0 ? [...f].reverse() : f; o.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); }
        g.fillStyle = 'rgba(220,38,38,.35)'; g.fill();
        hatch(faces, RED, 7);
        if (plan()) { g.beginPath(); for (const f of faces) { f.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); } g.strokeStyle = RED; g.lineWidth = 2; g.stroke(); }
      }
    }
  }
  function preview() {
    const g = view.g;
    if (pick) { path(pick); g.strokeStyle = ON; g.lineWidth = 4; g.stroke(); }
    if (siding) {
      const d = depth() ?? last, s = stripShape({ line: pts, side, depth: d });
      path(s, true); g.fillStyle = 'rgba(29,78,216,.12)'; g.fill(); g.strokeStyle = ON; g.lineWidth = 1.5; g.setLineDash([7, 4]); g.stroke(); g.setLineDash([]);
      path(pts); g.lineWidth = 3; g.stroke();
      return;
    }
    if (!pts.length) return;
    const all = cur ? [...pts, cur] : pts;
    if (tool === 'nobuild' && all.length > 2) { path(all, true); g.fillStyle = 'rgba(107,114,128,.15)'; g.fill(); }
    path(all); g.strokeStyle = ON; g.lineWidth = 2; g.setLineDash([7, 4]); g.stroke(); g.setLineDash([]);
    for (const q of pts) { const [x, y] = S(q); g.fillStyle = ON; g.fillRect(x - 3, y - 3, 6, 6); }
  }
  function draw() {
    conflicts2d();
    if (!plan()) return;
    for (const r of list()) label(r);
    ed.handles();
    if (tool) preview();
    if (tool && snap?.kind && !siding) view.marker(snap);
  }
  // On the ground in 3D, which is the terrain where it is shown, under the buildings: grey and hatched
  let tex = null;
  const ground = makeGround(view);
  function build3d(three) {
    T = three;
    if (!list().length) return ground.clear();
    if (!tex) {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = c.height = 32;
      g.fillStyle = 'rgba(107,114,128,.22)'; g.fillRect(0, 0, 32, 32);
      g.strokeStyle = 'rgba(55,65,81,.85)'; g.lineWidth = 2.5; g.beginPath();
      for (const o of [-32, 0, 32]) { g.moveTo(o, 32); g.lineTo(o + 32, 0); }
      g.stroke();
      tex = new T.CanvasTexture(c); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(1 / 3, 1 / 3); // a line every 3 m
    }
    for (const r of list()) ground.add(T, r.id, shapeOf(r), new T.MeshBasicMaterial({ map: tex, color: r.id === ed.sel ? '#9db4f0' : '#ffffff', transparent: true, depthWrite: false, side: T.DoubleSide }), r.id === ed.sel ? ON : GREY);
  }

  // ---------- placing ----------
  function track(m, sh) {
    mouse = m;
    const w = view.toWorld(...m), r = 11 / view.px();
    pick = null;
    if (siding) { cur = w; snap = null; side = sideOf(pts, w); placeBox(); redraw(); return w; }
    snap = ctx.catchAt(w);
    if (tool === 'setback' && !pts.length && !sh && (snap?.kind === 'On line' || snap?.kind === 'Midpoint')) { // a line of the drawing, taken whole
      const s = ctx.segs(w, r).filter(([a, b]) => segDist(snap.p, a, b) < 0.002 && dist(a, b) > 0.1).sort((x, y) => segDist(w, ...x) - segDist(w, ...y))[0];
      if (s) pick = [s[0], s[1]];
    }
    cur = snap ? snap.p : w;
    if (tool === 'nobuild' && pts.length > 2 && dist(S(cur), S(pts[0])) < 10) { cur = pts[0]; snap = { p: pts[0], kind: 'Close' }; }
    redraw();
    return cur;
  }
  function placeBox() {
    const b = ctx.box;
    b.style.left = Math.min(view.w - 220, mouse[0] + 20) + 'px'; b.style.top = Math.min(view.h - 80, mouse[1] + 26) + 'px';
  }
  function toSide() {
    if (pts.length < 2 || !pathOk(pts, false)) return ctx.toast('The line cannot cross or touch itself.');
    siding = true; pick = null; snap = null; side = sideOf(pts, cur || pts[0]);
    ctx.depth.value = ''; ctx.depth.placeholder = fmtMm(last); ctx.box.hidden = false; placeBox();
    ctx.depth.focus({ preventScroll: true });
    redraw();
  }
  function make(r) {
    const id = rid();
    stop(); ctx.done(); // back to Select first, which clears the selection
    ctx.change(() => { const p = ctx.opt().project; p.restricted = [...(p.restricted || []), { id, ...r }]; ed.sel = id; focus = id; });
  }
  function placeStrip() {
    const d = ctx.depth.value.trim() ? depth() : last;
    if (d === null) return ctx.toast('The depth goes from 100 to 500,000 mm.');
    const r = { type: 'setback', name: nextName(list(), 'Setback'), line: pts.map(q => [...q]), side, depth: d };
    if (!outlineOk(stripShape(r))) return ctx.toast('At this depth the strip folds over itself at a sharp corner. Make it shallower, or draw the area instead.');
    last = d; make(r);
  }
  function close() {
    if (pts.length < 3) return ctx.toast('An area needs at least three corners.');
    if (!outlineOk(pts)) return ctx.toast('The outline cannot cross or touch itself.');
    make({ type: 'drawn', name: nextName(list(), 'Restricted area'), points: pts.map(q => [...q]) });
  }
  function click() {
    if (siding) return placeStrip();
    if (!cur) return;
    if (pick) { pts = pick; pick = null; return toSide(); }
    if (snap?.kind === 'Close') return close();
    const l = pts[pts.length - 1];
    if (l && dist(l, cur) < 0.001) return tool === 'setback' ? toSide() : close(); // the last point again: finished
    if (!pathOk([...pts, cur], false)) return ctx.toast('The line cannot cross or touch itself.');
    pts = [...pts, cur]; redraw();
  }
  function stop() { pts = []; cur = null; snap = null; pick = null; siding = false; ctx.box.hidden = true; if (document.activeElement === ctx.depth) ctx.depth.blur(); }
  ctx.depth.addEventListener('input', redraw);
  ctx.depth.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); placeStrip(); ctx.hint(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); redraw(); ctx.hint(); }
    else if (e.key.length === 1 && !/[0-9.,\s]/.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault();
  });

  // ---------- editing, in plan ----------
  const ed = makeEditor({ ...ctx, list, busy: () => !!tool, refresh: again => { if (again) key = ''; refresh(); }, deep: d => { last = d; } });

  // ---------- panel ----------
  // The list of restricted areas, and a warning above the figures for each building inside one
  function refresh() {
    const h = hits();
    let w = ctx.figs.querySelector('#rwarn'); // there already when only the areas are being dragged
    if (h.length && !w) ctx.figs.prepend(w = Object.assign(document.createElement('div'), { className: 'warn', id: 'rwarn' }));
    if (!h.length && w) { w.remove(); w = null; }
    if (w) {
      const b = Object.assign(document.createElement('b'), { textContent: '⚠︎ In restricted areas' });
      w.replaceChildren(b, ...h.map(c => {
        const go = Object.assign(document.createElement('button'), { textContent: 'Select' });
        go.onclick = () => ctx.select(c.b.id);
        const s = `${c.b.name} in ${c.r.name}: ${c.into !== null ? `${fmtMm(c.into)} mm past its edge, ` : ''}${num(c.area)} m²`;
        const row = Object.assign(document.createElement('div'), { className: 'row' });
        row.append(Object.assign(document.createElement('span'), { textContent: s }), go);
        return row;
      }), Object.assign(document.createElement('small'), { textContent: 'Move or reshape the building. Nothing is stopped; this only warns.' }));
    }
    const k = JSON.stringify([list(), ed.sel, tool]);
    if (k === key || ctx.panel.contains(document.activeElement)) return;
    key = k;
    const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
    const rows = list().map(r => {
      const name = el('input', { value: r.name, maxLength: 80, className: 'rn', title: 'Name' });
      name.onclick = e => e.stopPropagation();
      name.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') name.value = r.name; name.blur(); } };
      name.onchange = () => { const v = name.value.trim(); if (v && v !== r.name) ctx.change(() => { find(r.id).name = v; }); else name.value = r.name; };
      let size = el('span', { className: 'note', textContent: 'Drawn' });
      if (r.type === 'setback') {
        const d = el('input', { value: fmtMm(r.depth), inputMode: 'decimal', autocomplete: 'off', className: 'rd', title: 'Depth from the line, in mm' });
        d.onclick = e => e.stopPropagation();
        d.onfocus = () => d.select();
        d.onkeydown = e => { if (e.key === 'Enter') d.blur(); else if (e.key === 'Escape') { d.value = fmtMm(r.depth); d.blur(); } };
        d.onchange = () => {
          const v = Number(d.value.replace(/[\s,]/g, ''));
          if (!(v >= 100 && v <= 500000)) { d.value = fmtMm(r.depth); return ctx.toast('The depth goes from 100 to 500,000 mm.'); }
          if (!outlineOk(stripShape({ ...r, depth: v / 1000 }))) { d.value = fmtMm(r.depth); return ctx.toast('At this depth the strip folds over itself at a sharp corner.'); }
          last = v / 1000; ctx.change(() => { find(r.id).depth = v / 1000; });
        };
        size = el('span', { title: 'Depth from the line' }, d, ' mm');
      }
      const x = el('button', { textContent: '×', className: 'x', title: 'Remove this area' });
      x.onclick = e => { e.stopPropagation(); removeId(r.id); };
      const sw = el('span', { className: 'dot hatch' });
      const row = el('tr', { className: r.id === ed.sel ? 'on' : '', title: 'Click to show it on the drawing' }, el('td', {}, sw, name), el('td', {}, size), el('td', {}, x));
      row.onclick = () => { ed.sel = ed.sel === r.id ? null : r.id; if (ed.sel) { ctx.select(null); ctx.drop?.(); } refresh(); redraw(); if (view.mode === '3d') view.build3d(); ctx.hint(); };
      return row;
    });
    const btn = (t, s, title) => { const b = el('button', { textContent: s, title }); b.setAttribute('aria-pressed', tool === t); b.onclick = () => { b.blur(); ctx.setTool(tool === t ? 'select' : t); }; return b; };
    ctx.panel.replaceChildren(
      ...(rows.length ? [el('table', { id: 'rtab' }, ...rows)] : [el('p', { className: 'note', textContent: 'None yet. Ground where no building may go: a setback from a boundary, an easement, a tunnel, a protected tree.' })]),
      el('p', {}, btn('setback', 'Setback from a line', 'A strip a set depth in from a boundary, such as a railway'), ' ', btn('nobuild', 'Draw an area', 'Any outline where no building may go')),
      ...(rows.length ? [el('p', { className: 'note', textContent: 'Not counted in the figures. A building inside one turns red.' })] : []));
    if (focus) { const i = [...ctx.panel.querySelectorAll('tr')][list().findIndex(r => r.id === focus)]?.querySelector('.rn'); focus = null; if (i) { i.focus(); i.select(); } }
  }
  function removeId(id) {
    if (ed.sel === id) ed.sel = null;
    ctx.change(() => { const p = ctx.opt().project; p.restricted = (p.restricted || []).filter(r => r.id !== id); });
  }

  return {
    TOOLS, under, draw, build3d, track, click, refresh, down: ed.down, move: ed.move, up: ed.up, dbl: ed.dbl, hover: ed.hover,
    hits,
    segs: () => list().filter(r => r.id !== ed.dragging).flatMap(r => { const s = shapeOf(r); return s.map((a, i) => [a, s[(i + 1) % s.length]]); }), // they catch while drawing
    setTool(t) { stop(); tool = t; if (t) ed.sel = null; key = ''; redraw(); },
    key(k) {
      if (!tool || siding) return false;
      if (k === 'enter') { if (tool === 'setback' && pts.length >= 2) toSide(); else if (tool === 'nobuild' && pts.length) close(); return true; }
      if (k === 'backspace' && pts.length) { pts = pts.slice(0, -1); redraw(); return true; }
      return false;
    },
    esc() {
      if (ed.esc()) return true;
      if (pts.length || siding) { stop(); redraw(); return true; }
      if (ed.sel && !tool) { ed.sel = null; key = ''; refresh(); redraw(); if (view.mode === '3d') view.build3d(); return true; }
      return false;
    },
    remove() { return ed.remove(removeId); },
    get sel() { return ed.sel; },
    drop() { if (ed.sel) { ed.sel = null; key = ''; redraw(); } },
    hint() {
      if (tool === 'setback') return siding ? 'Point to the side the setback goes, type its depth in mm, then Enter or click. Esc cancels.'
        : !pts.length ? 'Click a line of the underlay to take it whole, or click points along the boundary. Shift+click puts a point on a line.'
        : 'Click the next point along the boundary. Enter finishes the line; Backspace removes the last point.';
      if (tool === 'nobuild') return !pts.length ? 'Click the first corner of the restricted area. It catches corners, midpoints and lines.'
        : 'Click the next corner. Click the first corner or press Enter to close; Backspace removes the last one.';
      const r = ed.sel && find(ed.sel);
      if (r && ed.part) return 'Drag an arrow to move the corner only in that direction, or drag the corner freely. Delete removes it; Esc lets it go.';
      if (r) return r.type === 'setback' ? `${r.name}: drag a point of its line, its far edge to change the depth, or the area to move it. Double-click the line to add a point. Delete removes it.`
        : `${r.name}: drag a corner, a side or the area. Double-click a side to add a corner. Click a corner and press Delete to remove it; Delete alone removes the area.`;
      return null;
    },
  };
}
