// The export origin: the point of the real coordinates that becomes 0,0,0 in Revit, Rhino, SketchUp and the
// 2D DXF (Max, 16/12/2026). The tool always works in real coordinates; on export this point is taken off,
// so the models sit near the origin of each program. It is chosen so that everything proposed (the site
// boundary and the buildings) lies in the first quadrant: every X and Y is positive.
//   project.origin - { e, n } in metres (real coordinates), saved with the option; until it is set the
//                    suggested one is shown, and the first export fixes it.
import { bounds } from './geom.js';

const STEP = 100, MARGIN = 10; // round down to 100 m, at least 10 m clear of the nearest corner
export const FAR = 30000; // metres: Revit warns about geometry more than about 32 km (20 miles) from its origin

// Everything proposed: the site boundary and every volume
const points = opt => [...(opt.project.site?.points || []), ...opt.buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points))];

// The origin offered: a round point south-west of everything, or null when nothing is drawn yet
export function suggest(opt) {
  const p = points(opt);
  if (!p.length) return null;
  const [x, y] = bounds(p);
  return { e: Math.floor((x - MARGIN) / STEP) * STEP, n: Math.floor((y - MARGIN) / STEP) * STEP };
}
export const originOf = opt => opt.project.origin || suggest(opt);
export const isSet = opt => !!opt.project.origin;

// What is not in the first quadrant (west or south of the origin), or too far from it for Revit
export function check(opt, o = originOf(opt)) {
  const out = { west: [], far: [] };
  if (!o) return out;
  const named = [...(opt.project.site ? [{ name: 'The site boundary', p: opt.project.site.points }] : []),
    ...opt.buildings.map(b => ({ name: b.name, p: b.tiers.flatMap(t => t.outline.points) }))];
  for (const { name, p } of named) {
    if (p.some(([x, y]) => x < o.e - 1e-6 || y < o.n - 1e-6)) out.west.push(name);
    if (p.some(([x, y]) => Math.hypot(x - o.e, y - o.n) > FAR)) out.far.push(name);
  }
  return out;
}
export function readOrigin(o) {
  const n = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e8;
  return o && n(o.e) && n(o.n) ? { e: o.e, n: o.n } : null;
}
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
export const fmtEN = o => `E ${nf.format(o.e)}  N ${nf.format(o.n)}`;
// A short warning about the origin, or ''
export function warning(opt, o = originOf(opt)) {
  const c = check(opt, o), list = a => (a.length > 3 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : a.join(', '));
  const out = [];
  if (c.west.length) out.push(`${list(c.west)} ${c.west.length > 1 ? 'are' : 'is'} west or south of the export origin, so some X or Y would be negative.`);
  if (c.far.length) out.push(`${list(c.far)} ${c.far.length > 1 ? 'are' : 'is'} more than ${nf.format(FAR / 1000)} km from it; Revit does not draw well that far out.`);
  return out.join(' ');
}

// The cross in plan: where 0,0,0 will be, with its coordinates. Grey and dashed while only suggested.
export function drawOrigin(view, opt) {
  const o = originOf(opt);
  if (!o || view.mode !== 'plan') return;
  const g = view.g, [x, y] = view.toScreen([o.e, o.n]), set = isSet(opt), c = set ? '#b91c1c' : '#6b7280';
  if (x < -200 || y < -60 || x > view.w + 60 || y > view.h + 200) return;
  const [ux, uy] = view.dir([o.e, o.n], [1, 0]), [vx, vy] = view.dir([o.e, o.n], [0, 1]), r = 16;
  g.save(); g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1.5; if (!set) g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(x - ux * r, y - uy * r); g.lineTo(x + ux * r * 2, y + uy * r * 2); g.moveTo(x - vx * r, y - vy * r); g.lineTo(x + vx * r * 2, y + vy * r * 2); g.stroke();
  g.setLineDash([]); g.beginPath(); g.arc(x, y, 5, 0, 2 * Math.PI); g.stroke();
  g.restore();
  view.text('X', x + ux * (r * 2 + 8), y + uy * (r * 2 + 8), { size: 11, colour: c });
  view.text('Y', x + vx * (r * 2 + 8), y + vy * (r * 2 + 8), { size: 11, colour: c });
  view.text(`${set ? 'Export origin' : 'Export origin (suggested)'} 0,0  ·  ${fmtEN(o)}`, x, y + 28, { size: 11, colour: c });
}
