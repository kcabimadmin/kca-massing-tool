// Underlay line work in metres, with a grid so the snap only looks near the cursor
import { nearestOnSeg, dist, rayHit } from './geom.js';

const N = 256;

export class Underlay {
  constructor(name, d, k) { // k: metres per drawing unit
    this.name = name;
    this.layers = d.layers;
    this.ignored = d.ignored;
    this.on = true;
    this.colour = '#7c8794';
    this.segs = d.segs;
    this.segLayer = d.segLayer;
    this.segColour = d.segColour;
    this.segEnt = d.segEnt; this.entClosed = d.entClosed; // which line each segment belongs to (imp.js)
    this.entElev = d.entElev ? Float64Array.from(d.entElev, z => z * k) : null; // elevation of each, in metres (imp.js)
    this.own = true; // colours of the drawing, rather than one colour for all of it
    if (k !== 1) for (let i = 0; i < this.segs.length; i++) this.segs[i] *= k;
    this.texts = d.texts.map(t => ({ ...t, x: t.x * k, y: t.y * k, h: t.h * k }));
    this.box = d.box.map(v => v * k);
    this.index();
  }
  index() {
    const [x0, y0, x1, y1] = this.box, s = this.segs, n = s.length / 4;
    this.cell = Math.max(x1 - x0, y1 - y0, 1) / N;
    const c = this.cell, cells = new Map();
    this.long = [];
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const a = Math.floor((Math.min(s[o], s[o + 2]) - x0) / c), b = Math.floor((Math.max(s[o], s[o + 2]) - x0) / c);
      const d = Math.floor((Math.min(s[o + 1], s[o + 3]) - y0) / c), e = Math.floor((Math.max(s[o + 1], s[o + 3]) - y0) / c);
      if (a < 0 || d < 0 || b > N || e > N || (b - a + 1) * (e - d + 1) > 64) { this.long.push(i); continue; }
      for (let q = a; q <= b; q++) for (let w = d; w <= e; w++) {
        const key = w * (N + 1) + q, l = cells.get(key);
        if (l) l.push(i); else cells.set(key, [i]);
      }
    }
    this.cells = cells;
  }
  nearIds(p, r) { // indices of the segments on layers shown that may be within r of p
    const [x0, y0] = this.box, c = this.cell, ids = new Set(this.long);
    const a = Math.max(0, Math.floor((p[0] - r - x0) / c)), b = Math.min(N, Math.floor((p[0] + r - x0) / c));
    const d = Math.max(0, Math.floor((p[1] - r - y0) / c)), e = Math.min(N, Math.floor((p[1] + r - y0) / c));
    for (let q = a; q <= b; q++) for (let w = d; w <= e; w++) for (const i of this.cells.get(w * (N + 1) + q) || []) ids.add(i);
    return [...ids].filter(i => this.layers[this.segLayer[i]].on);
  }
  near(p, r) { // segments that may be within r of p, as [a, b]
    const [x0, y0] = this.box, c = this.cell, ids = new Set(this.long), out = [];
    const a = Math.max(0, Math.floor((p[0] - r - x0) / c)), b = Math.min(N, Math.floor((p[0] + r - x0) / c));
    const d = Math.max(0, Math.floor((p[1] - r - y0) / c)), e = Math.min(N, Math.floor((p[1] + r - y0) / c));
    for (let q = a; q <= b; q++) for (let w = d; w <= e; w++) for (const i of this.cells.get(w * (N + 1) + q) || []) ids.add(i);
    const s = this.segs;
    for (const i of ids) {
      if (!this.layers[this.segLayer[i]].on) continue;
      const o = i * 4;
      if (Math.max(s[o], s[o + 2]) < p[0] - r || Math.min(s[o], s[o + 2]) > p[0] + r ||
          Math.max(s[o + 1], s[o + 3]) < p[1] - r || Math.min(s[o + 1], s[o + 3]) > p[1] + r) continue;
      out.push([[s[o], s[o + 1]], [s[o + 2], s[o + 3]]]);
    }
    return out;
  }
}

// Best snap within r: corner, then midpoint, then anywhere along a line.
// Returns { p, kind, angles } where angles are the directions of the lines met there.
export function snapTo(p, r, segs) {
  let end = null, mid = null, line = null, de = r, dm = r, dl = r;
  for (const [a, b] of segs) {
    for (const q of [a, b]) { const d = dist(p, q); if (d < de) { de = d; end = q; } }
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = dist(p, m);
    if (d < dm) { dm = d; mid = m; }
    const q = nearestOnSeg(p, a, b), e = dist(p, q);
    if (e < dl) { dl = e; line = q; }
  }
  const q = end || mid || line;
  if (!q) return null;
  const angles = segs.filter(([a, b]) => dist(a, b) > 0.01 && dist(nearestOnSeg(q, a, b), q) < 0.002)
    .map(([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0]));
  return { p: q, kind: end ? 'Corner' : mid ? 'Midpoint' : 'On line', angles };
}

// Square direction from o nearest to the cursor, measured from any of the base angles
export function orthoDir(o, p, bases) {
  const a = Math.atan2(p[1] - o[1], p[0] - o[0]);
  let best = null;
  for (const b of bases.length ? bases : [0]) {
    const c = b + Math.round((a - b) / (Math.PI / 2)) * (Math.PI / 2), d = Math.abs(a - c);
    if (!best || d < best.d) best = { d, c };
  }
  const clean = v => (Math.abs(v) < 1e-12 ? 0 : v);
  return [clean(Math.cos(best.c)), clean(Math.sin(best.c))];
}

// Along a square direction: stop on a line close to the cursor, or level with the start point
export function alongRay(o, u, p, r, segs, start) {
  const t = Math.max(0, (p[0] - o[0]) * u[0] + (p[1] - o[1]) * u[1]);
  let best = null;
  const take = (k, kind) => { const d = Math.abs(k - t); if (k > 0.001 && d < r && (!best || d < best.d)) best = { d, t: k, kind }; };
  if (start) take((start[0] - o[0]) * u[0] + (start[1] - o[1]) * u[1], 'Level with start'); // wins: it squares the last corner
  if (!best) for (const [a, b] of segs) { const k = rayHit(o, u, a, b); if (k !== null) take(k, 'On line'); }
  const k = best ? best.t : Math.round(t * 10) / 10; // free lengths go in 100 mm steps
  return { p: [o[0] + u[0] * k, o[1] + u[1] * k], kind: best?.kind || null };
}
