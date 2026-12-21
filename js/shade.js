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
export function makeShade(ctx) {
  const { view } = ctx;
  function draw(g, v) {
    const S = p => view.toScreen(p), solid = [], holed = [];
    for (const x of ctx.volumes()) { const s = prismShadow(x.points, x.from, x.to, v, x.holes); solid.push(...s.solid); holed.push(...s.holed); }
    if (!solid.length && !holed.length) return;
    const ring = p => p.forEach((q, i) => { const [x, y] = S(q); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.save(); g.fillStyle = GREY; g.setLineDash([]);
    g.beginPath(); for (const p of solid) { ring(p); g.closePath(); } g.fill('nonzero');
    for (const h of holed) { g.beginPath(); for (const p of h) { ring(p); g.closePath(); } g.fill('evenodd'); }
    g.restore();
  }
  return {
    under() { // in plan, under the buildings
      const v = view.studySun !== undefined ? view.studySun : ctx.on() ? view.sunVec : null;
      if (view.mode === 'plan' && v) draw(view.g, v);
    },
  };
}
