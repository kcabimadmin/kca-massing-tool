// Shadows on the ground in plan, at the sun of the Sun bar (sun.js), and on the shadow study sheet (sheet.js).
// Each volume is a prism from its bottom to its top; its shadow on the flat ground is the outline moved
// along the sun from each height between the two: the outline moved for the bottom and for the top, and
// one parallelogram per side. All of them turned the same way round and filled as one path ("nonzero"), so
// where they overlap the grey stays the same. Shade on roofs and facades shows in 3D only.
import { signedArea } from './geom.js';

export const MIN_ALT = 2; // degrees: below this the shadows run off the sheet
const GREY = 'rgba(55,65,81,.30)';
const ccw = p => (signedArea(p) < 0 ? [...p].reverse() : p);

// Ground shadow of a prism: points (outline), from and to (metres above the ground), v towards the sun.
// holes: courtyards through it. Returns { solid: [outlines], holed: [[outline, ...holes]] }
export function prismShadow(points, from, to, v, holes = []) {
  const out = { solid: [], holed: [] };
  if (!v || v[2] <= Math.sin(MIN_ALT * Math.PI / 180) || to <= 0) return out;
  const k = z => [-v[0] / v[2] * z, -v[1] / v[2] * z], a = k(Math.max(0, from)), b = k(to);
  const move = (p, d) => p.map(q => [q[0] + d[0], q[1] + d[1]]);
  for (const ring of [points, ...holes]) ring.forEach((q, i) => {
    const r = ring[(i + 1) % ring.length], quad = [[q[0] + a[0], q[1] + a[1]], [r[0] + a[0], r[1] + a[1]], [r[0] + b[0], r[1] + b[1]], [q[0] + b[0], q[1] + b[1]]];
    if (Math.abs(signedArea(quad)) > 1e-6) out.solid.push(ccw(quad));
  });
  for (const d of from > 0 ? [a, b] : [b]) { // at the ground, the bottom is under the volume itself
    if (holes.length) out.holed.push([move(points, d), ...holes.map(h => move(h, d))]);
    else out.solid.push(ccw(move(points, d)));
  }
  return out;
}

// ---------- in the page ----------
// ctx: view, volumes() [{ points, from, to, holes }] (buildings and context buildings), on() shadows wanted in plan
// On screen the shadows are filled solid on a canvas of their own, one volume at a time, and laid on the plan
// at 30 %: one path of thousands of overlapping shapes is very slow to fill. That canvas is kept until the
// sun, the view or a volume changes, so editing a site boundary or a note does not work the shadows out again.
// Only the volumes whose shadow reaches the screen are drawn. On the PDF sheet, vectors as before.
export function makeShade(ctx) {
  const { view } = ctx;
  let off = null, key = '';
  function visible(v) { // the shadows that reach the screen, in plan coordinates
    const S = p => view.toScreen(p), W = view.w, H = view.h, out = [];
    const k = v[2] > 0 ? 1 / v[2] : 0;
    for (const x of ctx.volumes()) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of x.points) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
      const dx = -v[0] * k * x.to, dy = -v[1] * k * x.to, c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0 + dx, y0 + dy], [x1 + dx, y0 + dy], [x1 + dx, y1 + dy], [x0 + dx, y1 + dy]].map(S);
      if (Math.max(...c.map(q => q[0])) < 0 || Math.min(...c.map(q => q[0])) > W || Math.max(...c.map(q => q[1])) < 0 || Math.min(...c.map(q => q[1])) > H) continue;
      const s = prismShadow(x.points, x.from, x.to, v, x.holes);
      if (s.solid.length || s.holed.length) out.push(s);
    }
    return out;
  }
  const sig = list => { let a = list.length, b = 0; for (const x of list) { a += x.points.length + x.to * 7 + x.from * 3 + (x.holes?.length || 0); for (const q of x.points) b += q[0] * 1e-3 + q[1] * 1.7e-3; } return a + ',' + b; };
  function draw(g, v) {
    const S = p => view.toScreen(p), ring = (c, p) => p.forEach((q, i) => { const [x, y] = S(q); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    const screen = typeof CanvasRenderingContext2D !== 'undefined' && g instanceof CanvasRenderingContext2D;
    if (!screen) { // the PDF: one grey for all, as vectors
      const list = visible(v);
      g.save(); g.fillStyle = GREY; g.setLineDash([]);
      g.beginPath(); for (const s of list) for (const p of s.solid) { ring(g, p); g.closePath(); } g.fill('nonzero');
      for (const s of list) for (const h of s.holed) { g.beginPath(); for (const p of h) { ring(g, p); g.closePath(); } g.fill('evenodd'); }
      g.restore();
      return;
    }
    const cv = g.canvas, k = JSON.stringify([v, view.s, view.c, view.rot, view.w, view.h, cv.width, cv.height, g.getTransform().a, sig(ctx.volumes())]);
    if (!off || k !== key) {
      off ??= document.createElement('canvas');
      if (off.width !== cv.width || off.height !== cv.height) { off.width = cv.width; off.height = cv.height; }
      const c = off.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, off.width, off.height); c.setTransform(g.getTransform());
      c.fillStyle = '#374151';
      for (const s of visible(v)) {
        c.beginPath(); for (const p of s.solid) { ring(c, p); c.closePath(); } c.fill('nonzero');
        for (const h of s.holed) { c.beginPath(); for (const p of h) { ring(c, p); c.closePath(); } c.fill('evenodd'); }
      }
      key = k;
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 0.3; g.drawImage(off, 0, 0); g.restore();
  }
  return {
    under() { // in plan, under the buildings
      const v = view.studySun !== undefined ? view.studySun : ctx.on() ? view.sunVec : null;
      if (view.mode === 'plan' && v) draw(view.g, v);
    },
  };
}
