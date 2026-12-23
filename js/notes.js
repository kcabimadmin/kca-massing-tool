// Annotations in plan, as in Revit: dimensions, angles, text notes and reference lines. They are kept in
// the option (opt.notes, real coordinates in metres) and only shown in plan for now. Ends put on a building
// follow it (followNotes); text does not.
//   dim   - a, b: the points measured; u: the direction measured along; at: a point on the dimension line
//   angle - c: the vertex; a0: where the arc starts and sweep: how far it turns anticlockwise (radians); r: its radius;
//           s: when two lines were picked, a point on each, where its side starts (the vertex may be far off)
//   text  - p: its middle; s: the words
//   line  - a, b: its ends. A reference line, as Revit's reference planes: buildings catch it
//   spot  - p: the point; z: the height of the terrain there, m AOD (terr.js), read again when it is moved. Shown in
//           plan and, on the terrain, in 3D
import { dist, unit, segDist } from './geom.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000)); // as view.js, which cannot be loaded outside the browser

export const TOOLS = ['dim', 'angle', 'text', 'line', 'spot'];
export const fmtZ = z => (z >= 0 ? '+' : '−') + Math.abs(z).toFixed(2); // a spot height, m AOD, as on a survey
const INK = '#374151', ON = '#1d4ed8', REF = '#0e7490', TAU = 2 * Math.PI, FONT = '400 13px "Segoe UI", system-ui, sans-serif';
let seq = 0;
const nid = () => 'n' + Date.now().toString(36) + (seq++).toString(36);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (p, u, k = 1) => [p[0] + u[0] * k, p[1] + u[1] * k];
const wrap = a => ((a % TAU) + TAU) % TAU;
const clean = u => u.map(v => (Math.abs(v) < 1e-12 ? 0 : v));
const polar = a => [Math.cos(a), Math.sin(a)];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

// ---------- geometry, kept apart so it can be tested ----------
// The ends of the dimension line and the length measured
export function dimLine(n) {
  const v = [-n.u[1], n.u[0]];
  return { A: add(n.a, v, dot(sub(n.at, n.a), v)), B: add(n.b, v, dot(sub(n.at, n.b), v)), len: Math.abs(dot(sub(n.b, n.a), n.u)) };
}
// What a dimension placed at w measures: along a to b or, when square, along the main direction or
// square to it, whichever the cursor is beside (as AutoCAD's linear dimension)
export function dimDir(a, b, w, square, axis) {
  if (!square) return unit(a, b);
  const x = clean(polar(axis)), y = [-x[1], x[0]], d = sub(w, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  return Math.abs(dot(d, y)) >= Math.abs(dot(d, x)) ? x : y;
}
// The angle between two lines through c (directions d1 and d2, radians) on the side where q is: any of the
// four, as in Revit. Null when the lines are parallel.
export function angleAt(c, d1, d2, q) {
  if (Math.abs(Math.sin(d1 - d2)) < 1e-6 || dist(c, q) < 1e-6) return null;
  const rays = [d1, d2, d1 + Math.PI, d2 + Math.PI].map(wrap).sort((x, y) => x - y), t = wrap(Math.atan2(q[1] - c[1], q[0] - c[0]));
  for (let i = 0; i < 4; i++) {
    const a0 = rays[i], sweep = wrap(rays[(i + 1) % 4] - a0);
    if (wrap(t - a0) < sweep) return { a0, sweep, r: dist(c, q) };
  }
  return null;
}
// w brought onto the main direction through a, or the square to it, whichever is nearer
export function squareTo(a, w, axis) {
  const x = clean(polar(axis)), y = [-x[1], x[0]], d = sub(w, a), u = Math.abs(dot(d, x)) >= Math.abs(dot(d, y)) ? x : y;
  return add(a, u, dot(d, u));
}
// Two lines picked as in Revit, each by a point on it and its direction (radians). Slanted: where they meet,
// even far beyond their ends, for an angle. Parallel (within a hundredth of a degree): the distance between
// them, as a dimension from p1 square to the other. Null when they are the same line.
export function pickLines(p1, a1, p2, a2) {
  const u1 = polar(a1), u2 = polar(a2), x = u1[0] * u2[1] - u1[1] * u2[0], d = sub(p2, p1);
  if (Math.abs(x) < 2e-4) {
    const n = [-u1[1], u1[0]], k = dot(d, n);
    return Math.abs(k) < 0.0005 ? null : { par: { a: p1, b: add(p1, n, k), u: n } };
  }
  const t = (d[0] * u2[1] - d[1] * u2[0]) / x;
  return { c: add(p1, u1, t), d: [a1, a2] };
}
export const degrees = sweep => `${Number((sweep * 180 / Math.PI).toFixed(1))}°`;
// Two directions that are not the same line, from the angles of the lines met at a corner
function twoLines(angles) {
  const out = [];
  for (const a of angles || []) if (!out.some(b => Math.abs(Math.sin(a - b)) < 1e-6)) out.push(a);
  return out.length === 2 ? out : null;
}
// The foot of the square from o to a line near w, within r: the shortest distance from a point to a face.
// Null when no line is near or the foot falls outside it.
export function perpendicular(o, w, r, segs) {
  let best = null;
  for (const [a, b] of segs) {
    const l = dist(a, b);
    if (l < 1e-6) continue;
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], t = dot(sub(o, a), u), f = add(a, u, t), d = dist(f, w);
    if (t < -1e-9 || t > l + 1e-9 || dist(f, o) < 1e-4 || d >= r || (best && d >= best.d)) continue;
    best = { d, p: f, kind: 'Perpendicular', angles: [Math.atan2(u[1], u[0])] };
  }
  return best && { p: best.p, kind: best.kind, angles: best.angles };
}

// ---------- following the buildings ----------
// After an edit, each end of a dimension, and the vertex of an angle, that was on a corner or a side of a
// volume that changed goes with it: to the same corner, or the same place along the same side. A point on a
// volume that did not change stays, as does a point on a volume whose corners were added or taken away.
const E = 0.0005; // half a millimetre
function tiersOf(o) { const m = new Map(); for (const b of o.buildings || []) for (const t of b.tiers) m.set(t.id, t.outline.points); return m; }
// The turn of a volume moved whole, or null if its shape changed
function rigid(p, q) {
  if (p.length !== q.length) return null;
  const th = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]) - Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]), c = Math.cos(th), s = Math.sin(th);
  return p.every((v, i) => { const d = sub(v, p[0]); return dist(add(q[0], [d[0] * c - d[1] * s, d[0] * s + d[1] * c]), q[i]) < 1e-6; }) ? th : null;
}
export function followNotes(opt, was) {
  if (!opt.notes?.length) return;
  const old = tiersOf(was), now = tiersOf(opt), moved = [], still = [];
  for (const [id, p] of old) {
    const q = now.get(id);
    if (!q) continue;
    if (q.length === p.length && q.every((v, i) => v[0] === p[i][0] && v[1] === p[i][1])) still.push(p);
    else if (q.length === p.length) moved.push({ p, q, th: rigid(p, q) });
  }
  if (!moved.length && JSON.stringify(was.buildings) === JSON.stringify(opt.buildings)) return; // nothing to follow: the edit may be of a note itself
  // Where a point goes, and what it was on, or null if it stays
  const go = v => {
    if (still.some(p => p.some((c, i) => dist(c, v) < E || segDist(v, c, p[(i + 1) % p.length]) < E))) return null;
    for (const m of moved) { const i = m.p.findIndex(c => dist(c, v) < E); if (i >= 0) return { v: m.q[i], m, i }; }
    for (const m of moved) for (let i = 0; i < m.p.length; i++) {
      const a = m.p[i], b = m.p[(i + 1) % m.p.length], l = dist(a, b);
      if (l > 1e-9 && segDist(v, a, b) < E) { const t = dot(sub(v, a), sub(b, a)) / (l * l), c = m.q[i], d = m.q[(i + 1) % m.q.length]; return { v: add(c, sub(d, c), t), m }; }
    }
    return null;
  };
  for (const n of opt.notes) {
    const w = was.notes?.find(x => x.id === n.id && x.type === n.type);
    if (w) Object.assign(n, structuredClone(w)); // from where it was before the edit, so a drag can call this at every step
    if (n.type === 'line') { const A = go(n.a), B = go(n.b); if (A) n.a = A.v; if (B) n.b = B.v; continue; }
    if (n.type === 'dim') {
      const A = go(n.a), B = go(n.b);
      if (!A && !B) continue;
      const ab = sub(n.b, n.a), aligned = Math.hypot(...ab) > 1e-9 && Math.abs(ab[0] * n.u[1] - ab[1] * n.u[0]) < 1e-9 * Math.hypot(...ab);
      const k = dot(sub(n.at, n.a), [-n.u[1], n.u[0]]), a = A ? A.v : n.a, b = B ? B.v : n.b;
      const th = [A, B].filter(Boolean).map(x => x.m.th), turn = th.every(t => t !== null && Math.abs(t - th[0]) < 1e-9) && (!A || !B || A.m === B.m) ? th[0] : 0;
      let u = aligned && dist(a, b) > 1e-6 ? unit(a, b) : clean([n.u[0] * Math.cos(turn) - n.u[1] * Math.sin(turn), n.u[0] * Math.sin(turn) + n.u[1] * Math.cos(turn)]);
      if (aligned && dist(a, b) <= 1e-6) u = n.u;
      Object.assign(n, { a, b, u, at: add(a, [-u[1], u[0]], k) });
    } else if (n.type === 'angle') {
      const C = go(n.c);
      if (!C) continue;
      const { m, i } = C, p = m.p, q = m.q, L = p.length;
      if (i !== undefined) { // on a corner: the arc keeps to the same two sides, also when they turn
        const dir = (r, j) => Math.atan2(r[j][1] - r[i][1], r[j][0] - r[i][0]), sides = [(i + L - 1) % L, (i + 1) % L];
        const on = a => sides.findIndex(j => Math.abs(Math.sin(a - dir(p, j))) < 1e-6);
        const r1 = n.a0, r2 = n.a0 + n.sweep, s1 = on(r1), s2 = on(r2);
        if (s1 >= 0 && s2 >= 0 && s1 !== s2) {
          const flip = (a, j) => (Math.cos(a - dir(p, j)) > 0 ? 0 : Math.PI);
          const n1 = dir(q, sides[s1]) + flip(r1, sides[s1]), n2 = dir(q, sides[s2]) + flip(r2, sides[s2]), mid = n1 + wrap(n2 - n1) / 2;
          const x = angleAt(q[i], dir(q, sides[0]), dir(q, sides[1]), add(q[i], polar(mid), n.r));
          if (x) { Object.assign(n, { c: q[i], a0: x.a0, sweep: x.sweep }); continue; }
        }
      }
      if (m.th !== null) Object.assign(n, { c: C.v, a0: wrap(n.a0 + m.th) }); // moved or turned whole
    }
  }
}
// Reads the notes of a saved file: what cannot be read is left out
export function readNotes(list) {
  const n = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const p = q => Array.isArray(q) && q.length === 2 && q.every(v => n(v, -1e9, 1e9));
  return (Array.isArray(list) ? list : []).filter(x => typeof x?.id === 'string' && (
    x.type === 'dim' ? p(x.a) && p(x.b) && p(x.u) && Math.abs(Math.hypot(...x.u) - 1) < 1e-6 && p(x.at)
    : x.type === 'line' ? p(x.a) && p(x.b) && dist(x.a, x.b) > 1e-4
    : x.type === 'angle' ? p(x.c) && n(x.a0, -10, 10) && n(x.sweep, 1e-6, Math.PI) && n(x.r, 1e-4, 1e7) && (x.s === undefined || (Array.isArray(x.s) && x.s.length === 2 && x.s.every(p)))
    : x.type === 'spot' ? p(x.p) && n(x.z, -500, 10000)
    : x.type === 'text' && p(x.p) && typeof x.s === 'string' && !!x.s.trim() && x.s.length <= 500));
}

// ---------- the tools ----------
// ctx: { view, opt(), change(f), commit(before), snap() (the option as text), catchAt(w, skipId), segs(w, r), shift(), ortho(), axis(), deselect(), toast(s), input }
export function makeNotes(ctx) {
  const { view } = ctx;
  let tool = null, pts = [], rays = null, cur = null, snap = null, square = false;
  let pick = null, par = null; // the first line picked for an angle, { p, a }; two parallel lines picked, as a dimension to place
  let sel = null, hot = null, drag = null, editing = null;
  let shown = localStorage.getItem('kca-notes') !== '0';
  const list = () => (ctx.opt().notes ??= []);
  const find = id => list().find(n => n.id === id);
  const S = p => view.toScreen(p);
  const plan = () => view.mode === 'plan';
  const redraw = () => view.draw();

  // ---------- drawing ----------
  function line(a, b, w = 1, dash = null) {
    const g = view.g;
    g.lineWidth = w; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
  }
  function tick(p, d) { // the short slanted stroke at each end, as on Revit's dimensions
    const t = [(d[0] - d[1]) * 3.5, (d[1] + d[0]) * 3.5];
    line([p[0] - t[0], p[1] - t[1]], [p[0] + t[0], p[1] + t[1]], 2);
  }
  // Where the words of a dimension go, on screen: above the middle of its line, turned with it
  function dimText(n) {
    const { A, B, len } = dimLine(n), a = S(A), b = S(B), l = dist(a, b), d = l > 0.5 ? unit(a, b) : view.dir(n.a, n.u);
    let ang = Math.atan2(d[1], d[0]);
    if (ang > Math.PI / 2 + 1e-9) ang -= Math.PI; else if (ang <= -Math.PI / 2 + 1e-9) ang += Math.PI;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], up = [Math.sin(ang), -Math.cos(ang)];
    return { a, b, d, ang, at: add(m, up, 9), s: fmtMm(len) };
  }
  function drawDim(n, col) {
    const g = view.g, { a: A, b: B, d, ang, at, s } = dimText(n);
    g.strokeStyle = col;
    for (const [p, q] of [[S(n.a), A], [S(n.b), B]]) if (dist(p, q) > 4) { const e = unit(p, q); line(add(p, e, 3), add(q, e, 4)); } // extension lines, a gap from the point measured
    line(add(A, d, -4), add(B, d, 4));
    tick(A, d); tick(B, d);
    g.save(); g.translate(...at); g.rotate(ang); view.text(s, 0, 0, { size: 12, colour: col }); g.restore();
  }
  function angleText(n) {
    const c = S(n.c), m = S(add(n.c, polar(n.a0 + n.sweep / 2), n.r)), u = dist(c, m) > 0.5 ? unit(c, m) : [0, -1];
    return { c, at: add(m, u, 14), s: degrees(n.sweep) };
  }
  function drawAngle(n, col) {
    const g = view.g, { c, at, s } = angleText(n), arc = Array.from({ length: 41 }, (_, i) => S(add(n.c, polar(n.a0 + n.sweep * i / 40), n.r)));
    g.strokeStyle = col;
    for (const [e, a] of [[arc[0], n.a0], [arc[40], n.a0 + n.sweep]]) { // the two sides, out to the arc: from the vertex, or from the point picked on each line
      const o = n.s ? S(n.s.reduce((x, y) => (Math.abs(cross(polar(a), sub(x, n.c))) <= Math.abs(cross(polar(a), sub(y, n.c))) ? x : y))) : c;
      if (dist(o, e) > 6) { const u = unit(o, e); line(add(o, u, 3), add(e, u, 5)); }
    }
    g.lineWidth = 1; g.beginPath(); g.moveTo(...arc[0]); for (const q of arc.slice(1)) g.lineTo(...q); g.stroke();
    for (const [e, f] of [[arc[0], arc[1]], [arc[40], arc[39]]]) if (dist(e, f) > 0.01) tick(e, unit(f, e));
    view.text(s, ...at, { size: 12, colour: col });
  }
  function textBox(n) {
    const g = view.g, [x, y] = S(n.p);
    g.font = FONT;
    return { x, y, w: g.measureText(n.s).width / 2 + 4, h: 10 };
  }
  function drawText(n, col, on) {
    const { x, y, w, h } = textBox(n), g = view.g;
    if (on) { g.strokeStyle = ON; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(x - w - 2, y - h - 2, 2 * w + 4, 2 * h + 4); g.setLineDash([]); }
    view.text(n.s, x, y, { size: 13, colour: col });
  }
  function drawLine(n, col, on) { // dash and dot, as a reference plane; the ends show when selected, to drag them
    const g = view.g, a = S(n.a), b = S(n.b);
    g.strokeStyle = col; line(a, b, on ? 1.5 : 1.2, [12, 4, 2, 4]);
    if (on) for (const p of [a, b]) { g.beginPath(); g.arc(...p, 4, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.5; g.stroke(); }
  }
  // A spot height: a cross on the point and its height beside it, as on a survey; at screen point c
  function spotBox(n, c = S(n.p)) {
    const g = view.g; g.font = FONT;
    return { x: c[0] + 7, y: c[1] - 9, w: g.measureText(fmtZ(n.z)).width + 4, h: 16, c };
  }
  function drawSpot(n, col, on, c) {
    const g = view.g, b = spotBox(n, c), [x, y] = b.c;
    g.strokeStyle = col; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x - 4, y + 4); g.lineTo(x + 4, y - 4); g.stroke();
    if (on) { g.setLineDash([3, 3]); g.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); g.setLineDash([]); }
    g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(b.x, b.y, b.w, b.h);
    view.text(fmtZ(n.z), b.x + b.w / 2, b.y + b.h / 2, { size: 12, colour: col });
  }
  function drawNote(n, col, on = false) {
    if (n.type === 'spot') return drawSpot(n, col, on);
    if (n.type === 'line') drawLine(n, col === INK ? REF : col, on);
    else if (n.type === 'dim') drawDim(n, col); else if (n.type === 'angle') drawAngle(n, col); else drawText(n, col, on);
  }
  function preview() {
    const g = view.g;
    g.strokeStyle = ON;
    if (tool === 'dim' && cur) {
      if (pts.length === 1) { line(S(pts[0]), S(cur), 1.5, [6, 4]); if (dist(S(pts[0]), S(cur)) > 40) view.text(fmtMm(dist(pts[0], cur)), ...add(S(pts[0]), sub(S(cur), S(pts[0])), 0.5), { size: 12, colour: ON }); }
      if (pts.length === 2) drawDim({ a: pts[0], b: pts[1], u: dimDir(pts[0], pts[1], cur, square, ctx.axis()), at: cur }, ON);
    }
    if (tool === 'line' && cur && pts.length) {
      drawLine({ a: pts[0], b: cur }, ON, false);
      if (dist(S(pts[0]), S(cur)) > 40) view.text(fmtMm(dist(pts[0], cur)), ...add(S(pts[0]), sub(S(cur), S(pts[0])), 0.5), { size: 12, colour: ON });
    }
    const guide = (p, a) => { const u = view.dir(p, polar(a)), c = S(p); g.strokeStyle = 'rgba(29,78,216,.45)'; line(add(c, u, -3000), add(c, u, 3000), 1, [6, 4]); };
    if (tool === 'angle' && cur) {
      if (par) drawDim({ ...par, at: cur }, ON);
      else if (pick) guide(pick.p, pick.a);
      else if (rays) {
        rays.d.forEach((a, i) => guide(rays.s ? rays.s[i] : rays.c, a)); // through the lines picked: where they meet may be far off
        const n = angleAt(rays.c, ...rays.d, cur);
        if (n) drawAngle({ c: rays.c, ...n, s: rays.s }, ON);
      } else if (pts.length) { for (const q of [...pts.slice(1), cur]) line(S(pts[0]), S(q), 1.5, [6, 4]); }
    }
  }
  function draw() {
    if (!plan()) { // in 3D, the spot heights only, on the terrain
      if (!shown) return;
      const g0 = ctx.ground?.() ?? 0;
      for (const n of list()) if (n.type === 'spot' && !view.crop?.gone(n.p, n.z - g0, false)) { const c = view.toScreen(n.p, n.z - g0); if (c.every(Number.isFinite) && c[0] > -50 && c[1] > -50 && c[0] < view.w + 50 && c[1] < view.h + 50 && view.ahead?.(n.p, n.z - g0) !== false) drawSpot(n, INK, false, c); }
      return;
    }
    if (shown) for (const n of list()) if (n.id !== editing?.id) drawNote(n, n.id === sel || n.id === hot || n.id === drag?.id ? ON : INK, n.id === sel);
    if (tool) preview();
    if (snap?.kind) view.marker(snap);
  }

  // ---------- picking ----------
  function hit(m) {
    if (!shown || !plan()) return null;
    let best = null, bd = 7;
    const take = (id, d) => { if (d < bd) { bd = d; best = id; } };
    for (const n of list()) {
      if (n.type === 'line') take(n.id, segDist(m, S(n.a), S(n.b)));
      else if (n.type === 'dim') {
        const { a, b, d, at } = dimText(n);
        take(n.id, Math.min(segDist(m, add(a, d, -4), add(b, d, 4)), dist(m, at) * 0.5));
      } else if (n.type === 'angle') {
        const { c, at } = angleText(n), w = view.toWorld(...m), r = n.r * view.px();
        if (wrap(Math.atan2(w[1] - n.c[1], w[0] - n.c[0]) - n.a0) <= n.sweep) take(n.id, Math.abs(dist(m, c) - r));
        take(n.id, dist(m, at) * 0.5);
      } else if (n.type === 'spot') {
        const b = spotBox(n);
        if (dist(m, b.c) < 7 || (m[0] > b.x - 2 && m[0] < b.x + b.w + 2 && m[1] > b.y - 2 && m[1] < b.y + b.h + 2)) take(n.id, 0);
      } else {
        const { x, y, w, h } = textBox(n);
        if (Math.abs(m[0] - x) < w + 3 && Math.abs(m[1] - y) < h + 3) take(n.id, 0);
      }
    }
    return best;
  }

  // ---------- placing ----------
  // Where the far end of a reference line from o goes, with the cursor at w and snap the point caught there: a corner or a
  // midpoint wins; then the square to a side (perpendicular); then, with Snap on, the design directions and the sides of the
  // buildings near it, as section lines do, up to a line caught on the way; then a point on a line; else free.
  function lineEnd(o, w, skip) {
    if (snap?.kind === 'Corner' || snap?.kind === 'Midpoint') return snap.p;
    const r = 11 / view.px(), f = perpendicular(o, w, r, ctx.segs(w, r).filter(s => !skip || !(s[0] === skip.a && s[1] === skip.b)));
    if (f) { snap = f; return f.p; }
    const al = ctx.aim?.(o, w);
    if (al) {
      const u = unit(o, al.p), l = snap?.angles?.length && polar(snap.angles[0]), x = l && cross(u, l);
      if (l && Math.abs(x) > 1e-6) { // where the direction meets the line caught
        const q = add(o, u, cross(sub(snap.p, o), l) / x);
        if (dist(q, w) < r) { snap = { p: q, kind: `${al.name}, on line` }; return q; }
      }
      snap = { p: al.p, kind: al.name };
      return al.p;
    }
    return snap ? snap.p : w;
  }
  function track(m, sh) {
    square = sh;
    const w = view.toWorld(...m), point = tool === 'dim' ? pts.length < 2 : tool === 'line' || tool === 'spot' || (tool === 'angle' && !rays && !par);
    snap = point ? ctx.catchAt(w) : null;
    if (tool === 'line' && pts.length && (ctx.ortho ? ctx.ortho() : sh)) { // Ortho, as in Draw (Shift turns it round): along the main direction or across it, up to what was caught
      cur = squareTo(pts[0], snap ? snap.p : w, ctx.axis());
      if (snap) snap = { ...snap, p: cur, kind: snap.kind === 'Corner' ? 'Level with corner' : snap.kind };
      redraw();
      return cur;
    }
    if (tool === 'line' && pts.length) { cur = lineEnd(pts[0], w); redraw(); return cur; }
    if (tool === 'dim' && pts.length === 1 && snap?.kind !== 'Corner') { // the square from the first point to a face wins over a midpoint or a point on it
      const r = 11 / view.px(), f = perpendicular(pts[0], w, r, ctx.segs(w, r));
      if (f) snap = f;
    }
    cur = snap ? snap.p : w;
    redraw();
    return cur;
  }
  function make(n) {
    const id = nid();
    ctx.change(() => { list().push({ id, ...n }); });
    return id;
  }
  function click() {
    if (!cur) return;
    if (tool === 'text') return startEdit(null, cur);
    if (tool === 'spot') {
      const z = ctx.heightAt?.(cur);
      if (z == null) return ctx.toast('There is no terrain here. Spot heights read the terrain from Forma: import it under Site › Context buildings.');
      make({ type: 'spot', p: cur, z: Math.round(z * 100) / 100 });
      return;
    }
    if (tool === 'line') {
      if (!pts.length) { pts = [cur]; return redraw(); }
      if (dist(pts[0], cur) < 0.1) return ctx.toast('A reference line has to be at least 100 mm long.');
      const a = pts[0]; pts = []; snap = null; make({ type: 'line', a, b: cur });
      return;
    }
    if (tool === 'dim') {
      if (pts.length < 2) { if (!pts.length || dist(pts[0], cur) > 0.0005) pts.push(cur); return redraw(); }
      const n = { type: 'dim', a: pts[0], b: pts[1], u: dimDir(pts[0], pts[1], cur, square, ctx.axis()), at: cur };
      if (dimLine(n).len < 0.0005) { ctx.toast('Those two points are level in this direction: there is nothing to measure.'); return; }
      pts = []; snap = null; make(n);
      return;
    }
    if (par) { const n = { type: 'dim', ...par, at: cur }; par = null; snap = null; make(n); return; }
    if (rays) {
      const n = angleAt(rays.c, ...rays.d, cur);
      if (!n) return;
      const { c, s } = rays; rays = null; make({ type: 'angle', c, ...n, ...(s && { s }) });
      return;
    }
    if (pick) { // the second line, as in Revit: they need not meet
      if (!snap?.angles?.length) return ctx.toast('Click a second line: a side, a reference line or a line of the underlay.');
      const a = snap.angles.find(x => Math.abs(Math.sin(x - pick.a)) > 1e-6) ?? snap.angles[0]; // at a corner, the side that is not the first line
      const r = pickLines(pick.p, pick.a, cur, a);
      if (!r) return ctx.toast('That is the same line. Click another one.');
      if (r.par) par = r.par; else rays = { c: r.c, d: r.d, s: [pick.p, cur] };
      pick = null; return redraw();
    }
    if (!pts.length) {
      const two = snap?.kind === 'Corner' && twoLines(snap.angles);
      if (two) { rays = { c: cur, d: two }; return redraw(); } // a corner where two lines meet: straight to the arc
      if (snap?.angles?.length) { pick = { p: cur, a: snap.angles[0] }; return redraw(); } // a line: pick a second one
      pts = [cur]; return redraw();
    }
    if (dist(pts[pts.length - 1], cur) < 0.0005 || dist(pts[0], cur) < 0.0005) return;
    pts.push(cur);
    if (pts.length === 3) {
      const [c, p, q] = pts, d = [Math.atan2(p[1] - c[1], p[0] - c[0]), Math.atan2(q[1] - c[1], q[0] - c[0])];
      pts = [];
      if (Math.abs(Math.sin(d[0] - d[1])) < 1e-6) return ctx.toast('The two sides are in line: there is no angle between them.');
      rays = { c, d };
    }
    redraw();
  }

  // ---------- text ----------
  function startEdit(id, p) {
    const n = id && find(id), i = ctx.input, [x, y] = S(n ? n.p : p);
    editing = { id, p: n ? n.p : p };
    i.value = n ? n.s : ''; i.hidden = false;
    i.style.left = x + 'px'; i.style.top = y + 'px';
    i.focus(); i.select(); redraw();
  }
  function endEdit(keep) {
    if (!editing) return;
    const e = editing, s = ctx.input.value.trim().slice(0, 500), n = e.id && find(e.id);
    editing = null; ctx.input.hidden = true;
    if (document.activeElement === ctx.input) ctx.input.blur();
    if (keep && n && s !== n.s) ctx.change(() => { if (s) n.s = s; else ctx.opt().notes = list().filter(x => x !== n); });
    else if (keep && !n && s) make({ type: 'text', p: e.p, s });
    redraw(); ctx.hint();
  }
  ctx.input.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(e.key === 'Enter'); }
  });
  ctx.input.addEventListener('blur', () => endEdit(true));

  // ---------- selecting and moving ----------
  function down(m) {
    const id = hit(m);
    if (!id) { if (sel) { sel = null; redraw(); } return false; }
    ctx.deselect();
    sel = id;
    const n = find(id), end = n.type === 'line' ? ['a', 'b'].find(k => dist(m, S(n[k])) < 9) : undefined; // an end of a line moves alone
    drag = { id, end, from: view.toWorld(...m), down: m, was: structuredClone(n), before: ctx.snap(), live: false };
    redraw();
    return true;
  }
  function move(m) {
    if (!drag) return false;
    if (!drag.live && dist(m, drag.down) < 4) return true;
    const no = ctx.locked?.(find(drag.id));
    if (no) { if (!drag.told) { drag.told = true; ctx.toast(no); } return true; } // pinned
    drag.live = true;
    const n = find(drag.id), w = view.toWorld(...m), d = sub(w, drag.from), was = drag.was;
    if (!n) { drag = null; return false; }
    snap = null;
    if (n.type === 'line' && drag.end) { // catches as when drawn, but not the line itself; Ortho keeps it square
      const k = drag.end, o = k === 'a' ? n.b : n.a, p = add(was[k], d);
      snap = ctx.catchAt(p, n.id);
      const q = (ctx.ortho ? ctx.ortho() : ctx.shift?.()) ? squareTo(o, snap ? snap.p : p, ctx.axis()) : lineEnd(o, p, n);
      if (dist(q, o) >= 0.1) n[k] = q;
    } else if (n.type === 'line') { n.a = add(was.a, d); n.b = add(was.b, d); }
    else if (n.type === 'dim') n.at = add(was.at, d);
    else if (n.type === 'angle') n.r = Math.max(1e-3, was.r + dist(was.c, w) - dist(was.c, drag.from));
    else if (n.type === 'spot') { const q = add(was.p, d), z = ctx.heightAt?.(q); if (z != null) { n.p = q; n.z = Math.round(z * 100) / 100; } }
    else n.p = add(was.p, d);
    redraw();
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
  function stopDrag() { // Esc while dragging: back where it was
    const n = drag && find(drag.id);
    if (n) Object.assign(n, drag.was);
    drag = null; snap = null; redraw();
  }

  return {
    TOOLS, draw, track, click,
    get shown() { return shown; },
    get sel() { return sel; },
    setTool(t) {
      tool = t; pts = []; rays = null; pick = null; par = null; cur = null; snap = null;
      if (t && !shown) this.toggle();
      if (t) sel = null;
      redraw();
    },
    toggle() { shown = !shown; localStorage.setItem('kca-notes', shown ? '1' : '0'); if (!shown) { sel = null; hot = null; } redraw(); },
    busy: () => !!(pts.length || rays || pick || par || drag || editing),
    down, move, up,
    hover(m) { const h = drag ? hot : hit(m); if (h !== hot) { hot = h; redraw(); } return !!h; },
    dbl(m) { const id = hit(m), n = id && find(id); if (n?.type !== 'text') return false; sel = id; startEdit(id); return true; },
    esc() {
      if (drag) { stopDrag(); return true; }
      if (pts.length || rays || pick || par) { pts = []; rays = null; pick = null; par = null; redraw(); return true; }
      if (sel && !tool) { sel = null; redraw(); return true; }
      return false;
    },
    remove() {
      if (!sel || !plan() || !find(sel)) return false;
      const no = ctx.locked?.(find(sel));
      if (no) { ctx.toast(no); return true; }
      const id = sel;
      sel = null; hot = null;
      ctx.change(() => { ctx.opt().notes = list().filter(n => n.id !== id); });
      return true;
    },
    drop() { if (sel) { sel = null; redraw(); } },
    // The reference lines, for the buildings to catch while they are shown; skip: ids to leave out
    segs(skip) { return shown ? list().filter(n => n.type === 'line' && !skip?.has(n.id)).map(n => [n.a, n.b]) : []; },
    cancel() { pts = []; rays = null; pick = null; par = null; drag = null; endEdit(false); },
    hint() {
      if (editing) return 'Type the note, then Enter. Esc cancels.';
      if (tool === 'dim') return !pts.length ? 'Click the first point to measure from. It catches corners, midpoints and lines.' : pts.length === 1 ? 'Click the second point.'
        : 'Click where the dimension line goes. Hold Shift to measure along the main direction or square to it.';
      if (tool === 'angle') return par ? 'The two lines are parallel: click where the dimension of the distance between them goes.'
        : rays ? 'Click where the arc goes. The side you click on picks which of the four angles is measured.'
        : pick ? 'Click a second line. It need not meet the first: the angle is measured where they would cross.'
        : !pts.length ? 'Click a corner where two lines meet, or pick two lines, as in Revit. Or click the vertex, then a point on each side.' : pts.length === 1 ? 'Click a point on the first side.' : 'Click a point on the second side.';
      if (tool === 'line') return !pts.length ? 'Click where the reference line starts. It catches corners, midpoints and lines.'
        : ctx.ortho?.() ? 'Click where it ends. Ortho keeps it along the main direction or square to it; hold Shift, or F8, for any angle.'
        : 'Click where it ends. With Snap on it follows the design directions and the sides of buildings near it, and catches the square to a side. Shift keeps it along the main direction.';
      if (tool === 'text') return 'Click where the note goes and type it. Enter finishes; the tool stays on for the next one.';
      if (tool === 'spot') return 'Click a point to mark the height of the terrain there, in m AOD. It shows in plan and 3D; the tool stays on for the next one.';
      const n = sel && find(sel);
      if (n && plan() && n.type === 'line') return 'Drag the line to move it, or an end to move that end alone (it keeps to Ortho; Shift turns it round). Delete removes it.';
      if (n && plan()) return n.type === 'text' ? 'Drag the note to move it. Double-click it to change the words. Delete removes it.'
        : n.type === 'dim' ? 'Drag the dimension to move its line. Delete removes it.' : n.type === 'spot' ? 'Drag the spot height to move it; it reads the terrain where you leave it. Delete removes it.' : 'Drag the angle to move its arc in or out. Delete removes it.';
      return null;
    },
  };
}
