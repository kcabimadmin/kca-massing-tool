// Where buildings stand on the terrain (terr.js; Max, 22/12/2026). The rule, for every building of the option:
// it comes down until the first corner of its footprint touches the terrain, which is the highest ground under its
// corners, and that is its ground floor (base); from there it runs down until all of its outline is in the ground
// (foot, metres under base). That part under the ground floor is not a storey: no areas, and not in the height.
// base and foot are worked out again after each change (main.js), so they are never typed. Without terrain, or with
// project.seat === false (Terrain, in the Site tab), our buildings stand at 0, the ground at the site.
// Context buildings: outlines from an underlay have no level, so they take the same rule; Forma's keep their real
// level and only run down to the ground where they would float.
import { terrainAt, meshAt } from './terr.js';
import { inside } from './geom.js';

const EVERY = 2; // metres between the points looked at along a side
export const groundOf = p => p.ground ?? p.terrain?.base ?? 0; // our 0, in m AOD
export const onTerrain = p => !!p.terrain && p.seat !== false;

// Points along an outline: its corners, and one every `every` metres of its sides
export function along(ring, every = EVERY) {
  const out = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / every));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  });
  return out;
}
// The terrain t under outlines, from g0 (m AOD): { first (the highest at their corners), low (the lowest along
// them, as spot heights read it and as it is drawn) }, or null where there is no terrain
export function groundUnder(t, g0, rings) {
  let first = -Infinity, low = Infinity;
  for (const r of rings) {
    for (const q of r) { const h = terrainAt(t, q[0], q[1]); if (h !== null) first = Math.max(first, h - g0); }
    for (const q of along(r)) { const h = terrainAt(t, q[0], q[1]); if (h !== null) low = Math.min(low, h - g0, meshAt(t, q[0], q[1]) - g0); }
  }
  return first === -Infinity ? null : { first, low };
}
// How far to run down from base: to the next 100 mm past the lowest ground, so the edge is in it and not just on it
const down = (base, low) => Math.max(0, Math.ceil((base - low + 0.05) * 10 - 1e-6) / 10);

const done = new WeakMap(); // the context lists already placed, and on what
export function seatAll(opt) {
  const p = opt.project, t = p.terrain || null, g0 = groundOf(p), ours = onTerrain(p);
  const put = (x, base, foot) => { x.base = base; if (foot > 0) x.foot = foot; else delete x.foot; };
  for (const b of opt.buildings) {
    const g = ours && groundUnder(t, g0, b.tiers.filter(q => !q.on).map(q => q.outline.points));
    if (!g) { put(b, 0, 0); continue; }
    const base = Math.round(g.first * 100) / 100;
    put(b, base, down(base, g.low));
  }
  const list = p.context, was = list && done.get(list);
  if (!list || (was && was[0] === t && was[1] === g0 && was[2] === list.length)) return;
  for (const c of list) {
    const g = t && groundUnder(t, g0, [c.points]);
    if (c.src !== 'forma') { const base = g ? Math.round(g.first * 100) / 100 : 0; put(c, base, g ? down(base, g.low) : 0); }
    else put(c, c.base, g && c.base > g.low ? down(c.base, g.low) : 0);
  }
  done.set(list, [t, g0, list.length]);
}
// Where a context building starts, down in the ground
export const footOf = c => (c.base || 0) - (c.foot || 0);
// Is a point (real coordinates) under one of our buildings, where the ground z (from our 0) is lower than the building goes?
export const beneath = (buildings, q, z) => buildings.some(b => z < b.base - (b.foot || 0) && b.tiers.some(t => !t.on && inside(q, t.outline.points) && !(t.courts || []).some(c => inside(q, c.points))));
