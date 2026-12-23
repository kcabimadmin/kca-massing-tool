// The option file. Structure follows the brief, section 4; lengths in metres.
//   project  - rules snapshot; becomes the separate project file in phase 1
//   building - name, base level and foot (metres it runs down under it to the ground; both from the terrain, seat.js), stack of tiers
//   tier     - on: id of the tier it sits on (null = ground), outline, storeys, use,
//              floorHeights (null = project heights), groundZones (uses on part of one or more storeys, ground volumes only;
//              the name stays from when they were on the ground floor only),
//              courts (courtyards: holes through every storey of the volume, [{ id, points }])
//   outline  - { type: 'drawn', points } now; { type: 'setback', ... } in phase 2
import { outlineOk, area, overlap, within, shared, bounds, gap, pieces, signedArea, unit } from './geom.js';
import { readArea } from './area.js';
import { readSection } from './crop.js';
import { readSections } from './secs.js';
import { readNotes } from './notes.js';
import { readRestricted } from './restrict.js';
import { readSites } from './site.js';
import { readContext } from './ctx.js';
import { readTerrain, readTrees } from './terr.js';
import { readFormaInfo } from './src.js';
import { readSpaces } from './space.js';
import { readOrigin } from './orig.js';

export const FORMAT = 'kca-massing-option';
export const VERSION = 1;

export const USES = [
  { id: 'residential', name: 'Residential', colour: '#2a78d6' },
  { id: 'retail', name: 'Retail', colour: '#e0862e' },
  { id: 'commercial', name: 'Commercial / light industrial', colour: '#1baf7a' },
  { id: 'community', name: 'Community', colour: '#8a5cc7' },
  { id: 'parking', name: 'Parking', colour: '#89919b', excluded: true },
];
export const useOf = id => USES.find(u => u.id === id);

export const defaultRules = () => ({
  floorHeights: { ground: 4.2, typical: 3.2 },
  // All as a share of GEA, the area drawn
  rates: { gia: 0.95, niaResidential: 0.75, niaResidentialGround: 0.5, niaOther: 0.85 },
  homeSizes: [90, 77],
});
export const newOption = () => ({
  format: FORMAT, version: VERSION, name: 'Option 1',
  project: { name: '', units: 'm', underlays: [], rules: defaultRules(), dirs: [{ id: 'main', name: 'Main', a: 0 }], dir: 'main', restricted: [] }, // dirs: design directions (see below); restricted: see restrict.js
  buildings: [],
  views: [], // saved 3D views: { name, kind: 'axo' | 'persp', pos, tgt (real coordinates, metres), half, zoom, section (its box; null: none), style: 'model' | 'sketch' | 'plain' (none in an old file) } (views.js)
  notes: [], // dimensions, angles and text in plan; see notes.js
});

let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);

// ---------- design directions ----------
// project.dirs: [{ id, name, a }], a in degrees from east, anticlockwise, 0 to 180; at least one. project.dir: the
// active one, which Ortho, Shift and the view cube follow and new buildings take. A building keeps the one it was
// drawn with (b.dir); without it, or when that one is gone, it has the first.
export const MAX_DIRS = 12;
export const dirId = () => uid('d');
export const activeDir = p => p.dirs?.find(d => d.id === p.dir) || p.dirs?.[0] || { id: 'main', name: 'Main', a: 0 };
export const dirOf = (p, b) => (b && p.dirs?.find(d => d.id === b.dir)) || p.dirs?.[0] || activeDir(p);
export const toRad = d => d.a * Math.PI / 180;
export const fold = a => Math.round((((a % 180) + 180) % 180) * 1000) / 1000; // degrees, a line's direction from 0 to 180
// Saved before there were several: the main direction and the other directions of the view cube
export function readDirs(p) {
  const ok = d => d && typeof d.id === 'string' && d.id && typeof d.name === 'string' && d.name.trim() && num(d.a, -360, 360);
  let list = Array.isArray(p.dirs) ? p.dirs.filter(ok).map(d => ({ id: d.id.slice(0, 40), name: d.name.trim().slice(0, 30), a: fold(d.a) })) : [];
  list = list.filter((d, i) => list.findIndex(x => x.id === d.id) === i).slice(0, MAX_DIRS);
  if (!list.length) {
    list = [{ id: 'main', name: 'Main', a: fold(num(p.axis, -360, 360) ? p.axis : 0) }];
    const more = Array.isArray(p.directions) ? p.directions.filter(d => num(d, -360, 360)) : [];
    for (const d of more) if (list.length < MAX_DIRS && !list.some(x => x.a === fold(d))) list.push({ id: 'd' + list.length, name: `Direction ${list.length + 1}`, a: fold(d) });
  }
  p.dirs = list;
  if (!list.some(d => d.id === p.dir)) p.dir = list[0].id;
  delete p.axis; delete p.directions;
}

export const zoneId = () => uid('z');
export const newTier = (points, storeys, use, on = null) =>
  ({ id: uid('t'), on, outline: { type: 'drawn', points }, storeys, use, floorHeights: null, groundZones: [], courts: [] });
export function newBuilding(opt, points, storeys, use) {
  const used = new Set(opt.buildings.map(b => b.name));
  let n = 1;
  while (used.has('B' + String(n).padStart(2, '0'))) n++;
  return {
    id: uid('b'), name: 'B' + String(n).padStart(2, '0'), base: 0,
    tiers: [newTier(points, storeys, use)],
  };
}

// The same building again, moved, with its own ids and the next free name
export function copyBuilding(opt, src, dx, dy) {
  const b = newBuilding(opt, [], 1, 'residential'), tiers = freshTiers(src);
  for (const t of tiers) {
    t.outline.points = t.outline.points.map(([x, y]) => [x + dx, y + dy]);
    for (const z of t.groundZones || []) { z.id = zoneId(); if (z.type === 'drawn') z.points = z.points.map(([x, y]) => [x + dx, y + dy]); }
    for (const z of t.courts || []) { z.id = zoneId(); z.points = z.points.map(([x, y]) => [x + dx, y + dy]); }
  }
  return { ...structuredClone(src), id: b.id, name: b.name, tiers };
}
function freshTiers(src) {
  const ids = new Map(src.tiers.map(t => [t.id, uid('t')]));
  return structuredClone(src.tiers).map(t => ({ ...t, id: ids.get(t.id), on: t.on ? ids.get(t.on) : null }));
}

// ---------- volumes on top of each other ----------
// Storeys from the ground to the top of each tier
export function topStoreys(b) {
  const m = new Map();
  for (const t of b.tiers) m.set(t.id, (t.on ? m.get(t.on) : 0) + t.storeys);
  return m;
}
export const storeysOf = b => Math.max(...topStoreys(b).values());
// A tier and everything standing on it
export function above(b, id) {
  const s = new Set([id]);
  for (const t of b.tiers) if (s.has(t.on)) s.add(t.id);
  return s;
}
// Storeys of a volume. With was (a copy of the building before the change) what stands on it keeps
// its top: it loses the storeys this one gains, and the other way round. Returns why not, or null.
export function setStoreys(b, id, n, was = null) {
  const old = was?.tiers.find(t => t.id === id), kids = was ? was.tiers.filter(t => t.on === id) : [];
  if (kids.length) {
    const max = old.storeys + Math.min(...kids.map(k => k.storeys)) - 1, min = Math.max(1, old.storeys + Math.max(...kids.map(k => k.storeys)) - 200);
    if (n > max || n < min) return `Keeping the height above, this volume can have from ${min} to ${max} storeys.`;
  }
  b.tiers.find(t => t.id === id).storeys = n;
  for (const k of kids) b.tiers.find(t => t.id === k.id).storeys = k.storeys + old.storeys - n;
  return null;
}
// Do two tiers share space? Compared by storeys, as all buildings have the same floor heights for now
const clash = (t, topT, u, topU) => topT - t.storeys < topU && topU - u.storeys < topT && overlap(t.outline.points, u.outline.points);
// A volume may go past the edge of the one below (a cantilever) but has to stand on part of it
export function stackError(b) {
  const top = topStoreys(b);
  for (const [i, t] of b.tiers.entries()) {
    if (t.on && !overlap(t.outline.points, b.tiers.find(x => x.id === t.on).outline.points)) return 'A volume has to stand on the one below, at least in part.';
    if (b.tiers.some((x, j) => j > i && (t.on || x.on) && clash(t, top.get(t.id), x, top.get(x.id)))) return 'Two volumes at the same height cannot overlap.';
  }
  return null;
}
// What an outline would rest on: the highest tier under any part of it
export function holder(b, points) {
  const top = topStoreys(b);
  return b.tiers.filter(t => overlap(points, t.outline.points)).reduce((m, t) => (!m || top.get(t.id) > top.get(m.id) ? t : m), null);
}
// Several buildings into one: the largest is the base, the others stand on it. Their storeys
// count from the ground (the part inside the base is taken off) or, with onTop, are all above it.
export function joinBuildings(list, onTop) {
  const foot = b => b.tiers.reduce((s, t) => s + (t.on ? 0 : area(t.outline.points)), 0);
  const [base, ...rest] = [...list].sort((a, b) => foot(b) - foot(a)), b = structuredClone(base), changes = [];
  for (const u of rest) {
    const tiers = freshTiers(u), top = topStoreys(b);
    for (const t of tiers) if (!t.on) {
      const h = holder(b, t.outline.points);
      if (!h) return { error: `${u.name} does not stand on ${base.name}. Their outlines have to overlap.` };
      const n = onTop ? t.storeys : t.storeys - top.get(h.id);
      if (n < 1) return { error: `${u.name} is not taller than what it stands on.` };
      changes.push({ name: u.name, was: t.storeys, now: n, over: !within(t.outline.points, h.outline.points) });
      t.on = h.id; t.storeys = n; t.groundZones = []; // no longer on the ground
    }
    b.tiers.push(...tiers);
  }
  const error = stackError(b);
  return error ? { error } : { building: b, changes };
}
// Back to one building per volume, with storeys counted from the ground again
export function splitBuilding(opt, b) {
  const top = topStoreys(b), all = { buildings: [...opt.buildings] }, out = [];
  for (const t of structuredClone(b.tiers)) {
    if (!t.on) { out.push({ ...structuredClone(b), tiers: [t] }); continue; }
    const n = { ...newBuilding(all, [], 1, t.use), base: b.base, ...(b.foot ? { foot: b.foot } : {}), ...(b.dir ? { dir: b.dir } : {}), ...(b.clearance ? { clearance: { ...b.clearance } } : {}), tiers: [{ ...t, on: null, storeys: top.get(t.id) }] };
    all.buildings.push(n); out.push(n);
  }
  return out;
}

// Levels are always worked out, never stored
export function tierLevels(b, rules) {
  const out = new Map();
  const get = t => {
    if (out.has(t.id)) return out.get(t.id);
    const under = t.on ? b.tiers.find(x => x.id === t.on) : null;
    const fh = t.floorHeights || rules.floorHeights;
    const from = under ? get(under).to : b.base;
    const floors = [from];
    for (let i = 0; i < t.storeys; i++) floors.push(floors[i] + (i === 0 && !under ? fh.ground : fh.typical));
    const r = { from, to: floors[t.storeys], floors, foot: under ? from : from - (b.foot || 0) }; // foot: where it starts, down in the ground
    out.set(t.id, r);
    return r;
  };
  b.tiers.forEach(get);
  return out;
}
export const heightOf = (b, rules) => Math.max(...[...tierLevels(b, rules).values()].map(l => l.to)) - b.base;

// ---------- use zones ----------
// A zone gives part of one or more storeys of a volume on the ground another use: from (its first storey,
// 0 = the ground floor, L00) and storeys (1 or more). A strip runs along one side, a set depth in; a drawn
// zone is any outline. Only what is inside the volume counts, and where zones meet on a storey the later one
// wins. What no zone takes keeps the volume's use. Saved zones without from and storeys are on L00 only.
export const levelName = s => 'L' + String(s).padStart(2, '0');
// The storeys a zone takes, [first, past the last], kept inside its volume: when the volume loses storeys,
// a zone above its new top comes down to its top storey
export function zoneSpan(t, z) {
  const a = Math.min(Math.max(0, z.from || 0), t.storeys - 1);
  return [a, Math.min(t.storeys, a + Math.max(1, z.storeys || 1))];
}
const zonesOf = t => (t.on ? [] : t.groundZones || []);
export const zoneOn = (t, z, s) => { const [a, b] = zoneSpan(t, z); return s >= a && s < b; };
// Runs of storeys with the same zones, bottom up: [{ s0, s1 (past the last), zones }]
export function zoneBands(t) {
  const zs = zonesOf(t), cuts = new Set([0, t.storeys]);
  for (const z of zs) zoneSpan(t, z).forEach(s => cuts.add(s));
  const c = [...cuts].sort((x, y) => x - y), out = [];
  for (let i = 0; i + 1 < c.length; i++) {
    const zones = zs.filter(z => zoneOn(t, z, c[i])), last = out[out.length - 1];
    if (last && last.zones.length === zones.length && last.zones.every((z, k) => z === zones[k])) last.s1 = c[i + 1];
    else out.push({ s0: c[i], s1: c[i + 1], zones });
  }
  return out;
}
export function zoneShape(t, z) {
  if (z.type === 'drawn') return z.points;
  const p = t.outline.points, n = p.length, a = p[z.side % n], b = p[(z.side + 1) % n], u = unit(a, b), s = Math.sign(signedArea(p)) || 1;
  const i = [-u[1] * s * z.depth, u[0] * s * z.depth]; // inwards
  return [a, b, [b[0] + i[0], b[1] + i[1]], [a[0] + i[0], a[1] + i[1]]];
}
// ---------- courtyards ----------
// A courtyard is a hole through every storey of its volume. Only the part inside the outline counts.
export const courtsOf = t => t.courts || [];
// The floor of a volume without its courtyards, as pieces; null when it has none
export function solidPieces(t) {
  const c = courtsOf(t);
  return c.length ? pieces([t.outline.points, ...c.map(z => z.points)], f => f[0] && !f.slice(1).some(Boolean)) : null;
}
export function netArea(t) {
  const s = solidPieces(t);
  return s ? s.reduce((a, q) => a + area(q), 0) : area(t.outline.points);
}
// Courtyards that are wholly inside the outline and apart from each other, so they can be cut as holes
export const cleanCourts = t => courtsOf(t).every((z, i) => within(z.points, t.outline.points) && courtsOf(t).every((w, j) => j <= i || !overlap(z.points, w.points)));

// One storey by use (s, 0 = the ground floor): each zone on it, its own pieces, and the rest. Courtyards take
// their part from every zone.
export function zoneParts(t, s = 0) {
  const zs = zonesOf(t).filter(z => zoneOn(t, z, s)), all = [t.outline.points, ...zs.map(z => zoneShape(t, z)), ...courtsOf(t).map(z => z.points)];
  const parts = zs.map((z, k) => { const p = pieces(all, f => f[0] && f[k + 1] && !f.slice(k + 2).some(Boolean)); return { z, use: z.use, pieces: p, area: p.reduce((s, q) => s + area(q), 0) }; });
  const total = netArea(t), used = parts.reduce((s, q) => s + q.area, 0);
  return { parts, rest: Math.max(0, total - used) };
}
// After an edit that adds or takes away corners, each strip stays on the side that matches its old one:
// the same direction, the nearest. When the whole volume has moved, drawn zones go with it.
// old is the tier before the edit.
export function followSides(t, old) {
  if (!old) return;
  if (old.outline.points.length === t.outline.points.length) {
    const p = old.outline.points, q = t.outline.points, d = [q[0][0] - p[0][0], q[0][1] - p[0][1]];
    if ((d[0] || d[1]) && q.every((v, i) => Math.abs(v[0] - p[i][0] - d[0]) < 1e-9 && Math.abs(v[1] - p[i][1] - d[1]) < 1e-9))
      for (const z of [...(t.groundZones || []), ...courtsOf(t)]) { const w = [...(old.groundZones || []), ...(old.courts || [])].find(x => x.id === z.id); if (z.type !== 'strip' && w?.points) z.points = w.points.map(v => [v[0] + d[0], v[1] + d[1]]); }
    return;
  }
  const p = old.outline.points, q = t.outline.points, mid = (r, i) => { const a = r[i], b = r[(i + 1) % r.length]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  for (const z of t.groundZones || []) {
    if (z.type !== 'strip') continue;
    const w = old.groundZones?.find(x => x.id === z.id), i = (w ?? z).side % p.length, u = unit(p[i], p[(i + 1) % p.length]), m = mid(p, i);
    let best = null;
    q.forEach((_, j) => {
      const v = unit(q[j], q[(j + 1) % q.length]), c = mid(q, j), d = Math.hypot(c[0] - m[0], c[1] - m[1]) + (u[0] * v[0] + u[1] * v[1] > 0.9999 ? 0 : 1e9);
      if (!best || d < best.d) best = { d, j };
    });
    z.side = best.j;
  }
}

// How the figures are worked out, with the percentages in Settings: [[figure, how]]
export function rateRows(rules) {
  const r = rules.rates, p = v => `${Math.round(v * 1000) / 10}% of GEA`;
  return [['GEA', 'outline drawn × storeys'], ['GIA', p(r.gia)], ['NIA, residential', p(r.niaResidential)], ['NIA, residential on the ground floor', p(r.niaResidentialGround)], ['NIA, other uses', p(r.niaOther)], ['Homes', `residential NIA ÷ ${rules.homeSizes.map(m => Math.round(m * 10) / 10).join(' or ')} m²`]];
}
export function figures(buildings, rules) {
  const r = rules.rates, byUse = {};
  for (const u of USES) byUse[u.id] = { gea: 0, gia: 0, nia: 0 };
  let footprint = 0;
  const add = (use, a, ground) => {
    const u = byUse[use];
    u.gea += a; u.gia += a * r.gia;
    u.nia += use === 'parking' ? 0 : use === 'residential' ? a * (ground ? r.niaResidentialGround : r.niaResidential) : a * r.niaOther;
  };
  for (const b of buildings) for (const t of b.tiers) {
    const a = netArea(t);
    if (t.on) { add(t.use, a * t.storeys, false); continue; }
    footprint += a;
    for (const { s0, s1, zones } of zoneBands(t)) { // the first storey counts as a ground floor
      const { parts, rest } = zones.length ? zoneParts(t, s0) : { parts: [], rest: a };
      for (const [ground, n] of [[true, s0 ? 0 : 1], [false, s1 - s0 - (s0 ? 0 : 1)]]) if (n) {
        for (const z of parts) add(z.use, z.area * n, ground);
        add(t.use, rest * n, ground);
      }
    }
  }
  const total = { gea: 0, gia: 0, nia: 0 };
  for (const u of USES) if (!u.excluded) for (const k in total) total[k] += byUse[u.id][k];
  return { footprint, byUse, total, homes: rules.homeSizes.map(m2 => ({ m2, n: byUse.residential.nia / m2 })) };
}

// Pairs of buildings that share space, with the volumes that meet and the GEA counted twice; one may go over a lower one
export function overlaps(buildings) {
  const out = [], tops = buildings.map(topStoreys);
  for (let i = 0; i < buildings.length; i++) for (let j = i + 1; j < buildings.length; j++)
  {
    const a = buildings[i], b = buildings[j], parts = [];
    for (const t of a.tiers) for (const u of b.tiers) {
      const p = tops[i].get(t.id), q = tops[j].get(u.id);
      if (!clash(t, p, u, q)) continue;
      const zone = shared(t.outline.points, u.outline.points), storeys = Math.min(p, q) - Math.max(p - t.storeys, q - u.storeys);
      parts.push({ t, u, zone, gea: storeys * zone.reduce((s, z) => s + area(z), 0) });
    }
    if (parts.length) out.push({ a, b, parts, gea: parts.reduce((s, x) => s + x.gea, 0) });
  }
  return out;
}

// ---------- clearance ----------
// A building can ask for a free distance around its base: clearance { on, m }. Any volume of another
// building counts, also one that overhangs. Each distance is from face to face, so two clearances do not add up.
export const CLEAR = 20; // metres, the first value offered
export const clearOf = b => (b.clearance?.on ? b.clearance.m : 0);
export function tooClose(buildings) {
  const out = [], ground = b => b.tiers.filter(t => !t.on), box = buildings.map(b => bounds(b.tiers.flatMap(t => t.outline.points)));
  for (let i = 0; i < buildings.length; i++) for (let j = i + 1; j < buildings.length; j++) {
    const a = buildings[i], b = buildings[j], p = box[i], q = box[j], most = Math.max(clearOf(a), clearOf(b));
    if (!most || Math.max(p[0] - q[2], q[0] - p[2], p[1] - q[3], q[1] - p[3]) >= most) continue;
    let best = null;
    const owners = [];
    for (const [x, y, turn] of [[a, b, false], [b, a, true]]) {
      const need = clearOf(x);
      if (!need) continue;
      for (const t of ground(x)) for (const u of y.tiers) {
        const g = gap(t.outline.points, u.outline.points);
        if (g.d > need - 0.0005) continue; // half a millimetre, as lengths are shown in whole ones
        if (!owners.includes(x.id)) owners.push(x.id);
        if (!best || g.d < best.d) best = turn ? { d: g.d, p: g.b, q: g.a, t: u, u: t } : { d: g.d, p: g.a, q: g.b, t, u }; // p and t are of a
      }
    }
    if (best) out.push({ a, b, ...best, owners, need: Math.max(...[a, b].filter(x => owners.includes(x.id)).map(clearOf)) });
  }
  return out;
}

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
// Images under the plan (pic.js): what cannot be read is left out
export function readPictures(list) {
  const n = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  return (Array.isArray(list) ? list : []).filter(p => typeof p?.id === 'string' && typeof p.name === 'string' && n(p.w, 1, 1e5) && n(p.h, 1, 1e5) &&
    n(p.mpp, 1e-6, 1e4) && n(p.x, -1e9, 1e9) && n(p.y, -1e9, 1e9) && n(p.rot, -360, 360) && n(p.opacity, 0, 1))
    .map(p => ({ id: p.id, name: p.name.slice(0, 120), w: p.w, h: p.h, mpp: p.mpp, x: p.x, y: p.y, rot: p.rot, opacity: Math.max(0.1, p.opacity), on: p.on !== false, locked: p.locked === true, ...(p.scaled ? { scaled: true } : {}) }));
}

export function rulesOk(r) {
  return !!r && num(r.floorHeights?.ground, 1, 20) && num(r.floorHeights?.typical, 1, 20) &&
    ['gia', 'niaResidential', 'niaResidentialGround', 'niaOther'].every(k => num(r.rates?.[k], 0, 1)) &&
    Array.isArray(r.homeSizes) && r.homeSizes.length > 0 && r.homeSizes.every(h => num(h, 10, 1000));
}

// Reads a saved file; throws a message the designer can understand
export function readOption(text) {
  const bad = m => { throw new Error(m); };
  let o;
  try { o = JSON.parse(text); } catch { bad('This is not an option file.'); }
  if (o?.format !== FORMAT) bad('This is not an option file from the massing tool.');
  if (o.version !== VERSION) bad('This option was saved by a newer version of the tool. Reload the page and try again.');
  if (!rulesOk(o.project?.rules)) bad('The settings in this file are incomplete.');
  if (typeof o.name !== 'string' || !Array.isArray(o.buildings)) bad('This option file is incomplete.');
  if (!Array.isArray(o.project.underlays)) o.project.underlays = [];
  readDirs(o.project); // design directions; an older file's main direction becomes "Main"
  { // where the project is, for the sun: { lat, lon (degrees), north (true north from grid north, degrees anticlockwise), zone (time zone, such as Europe/London) }
    const l = o.project.location;
    if (l && num(l.lat, -90, 90) && num(l.lon, -180, 180)) o.project.location = { lat: l.lat, lon: l.lon, north: num(l.north, -180, 180) ? l.north : 0, zone: typeof l.zone === 'string' && l.zone ? l.zone.slice(0, 60) : 'Europe/London' };
    else delete o.project.location;
  }
  o.project.restricted = readRestricted(o.project.restricted);
  { const a = readArea(o.project.area); if (a) o.project.area = a; else delete o.project.area; } // the context area (area.js)
  { const p = o.project, a = readArea(p.extent), s = readSection(p.section); if (a) p.extent = a; else delete p.extent; if (p.crop !== false) delete p.crop; if (s) p.section = s; else delete p.section; } // the model extent and the section box (crop.js)
  { const s = readSections(o.project.sections); if (s.length) o.project.sections = s; else delete o.project.sections; } // section lines in plan (secs.js)
  { const s = readSites(o.project.sites, o.project.site); delete o.project.site; if (s.length) o.project.sites = s; else delete o.project.sites; } // site boundaries; an older file's one becomes Site A (site.js)
  if (o.project.context !== undefined) o.project.context = readContext(o.project.context); // neighbouring buildings (ctx.js)
  if (o.project.gone !== undefined) { o.project.gone = readContext(o.project.gone); if (!o.project.gone.length) delete o.project.gone; } // the demolished ones (ctx.js)
  if (o.project.ground !== undefined && !num(o.project.ground, -500, 10000)) delete o.project.ground; // ground level at the site, m AOD (forma.js)
  if (o.project.terrain !== undefined) { const t = readTerrain(o.project.terrain); if (t) o.project.terrain = t; else delete o.project.terrain; } // terrain and trees from Forma (terr.js)
  if (o.project.seat !== false) delete o.project.seat; // false: our buildings on 0, not on the terrain (seat.js)
  if (o.project.trees !== undefined) { o.project.trees = readTrees(o.project.trees); if (!o.project.trees.length) delete o.project.trees; }
  if (o.project.forma !== undefined) { const f = readFormaInfo(o.project.forma); if (f) o.project.forma = f; else delete o.project.forma; } // which Forma export and layers (src.js)
  if (o.project.spaces !== undefined) o.project.spaces = readSpaces(o.project.spaces); // open spaces for the sun test (space.js)
  const origin = readOrigin(o.project.origin); // export origin { e, n }, real metres (orig.js)
  if (origin) o.project.origin = origin; else delete o.project.origin;
  const v3 = p => Array.isArray(p) && p.length === 3 && p.every(x => num(x, -1e9, 1e9));
  o.views = (Array.isArray(o.views) ? o.views : []).filter(v => typeof v?.name === 'string' && v.name.trim() && (v.kind === 'axo' || v.kind === 'persp') && v3(v.pos) && v3(v.tgt) && num(v.half, 0.01, 1e7) && num(v.zoom, 1e-6, 1e6));
  for (const v of o.views) if (!['model', 'sketch', 'plain'].includes(v.style)) delete v.style;
  for (const v of o.views) if (v.section) { v.section = readSection(v.section); if (!v.section) delete v.section; } // the section box saved with a view; null: none
  o.notes = readNotes(o.notes);
  if (o.pres !== undefined && (typeof o.pres !== 'object' || !o.pres)) delete o.pres; // what Presentation exports; pres.js reads it with care
  if (o.project.pictures !== undefined) o.project.pictures = readPictures(o.project.pictures); // images under the plan (pic.js)
  const ids = new Set();
  for (const b of o.buildings) {
    const fail = () => bad(`Building ${b?.name ?? ''} in this file cannot be read.`);
    if (typeof b?.id !== 'string' || ids.has(b.id) || typeof b.name !== 'string' || !num(b.base, -1000, 10000) ||
        !Array.isArray(b.tiers) || !b.tiers.length) fail();
    if (b.clearance !== undefined && !(typeof b.clearance?.on === 'boolean' && num(b.clearance.m, 0.1, 500))) fail();
    ids.add(b.id);
    if (b.foot !== undefined && !num(b.foot, 0, 1000)) delete b.foot;
    if (b.dir !== undefined && !o.project.dirs.some(d => d.id === b.dir)) delete b.dir; // its direction is gone: the first one
    const seen = new Set();
    for (const t of b.tiers) {
      // A tier is listed after the one it sits on, so stacks cannot loop
      if (typeof t?.id !== 'string' || seen.has(t.id) || (t.on !== null && !seen.has(t.on)) || !useOf(t.use) ||
          !Number.isInteger(t.storeys) || !num(t.storeys, 1, 200)) fail();
      if (t.floorHeights && !(num(t.floorHeights.ground, 1, 20) && num(t.floorHeights.typical, 1, 20))) fail();
      const p = t.outline?.points;
      if (t.outline?.type !== 'drawn' || !Array.isArray(p) ||
          !p.every(q => Array.isArray(q) && num(q[0], -1e9, 1e9) && num(q[1], -1e9, 1e9)) || !outlineOk(p)) fail();
      if (!Array.isArray(t.groundZones)) t.groundZones = [];
      if (t.courts !== undefined && !Array.isArray(t.courts)) fail();
      for (const z of t.courts || []) if (typeof z?.id !== 'string' || !Array.isArray(z.points) || !z.points.every(q => Array.isArray(q) && num(q[0], -1e9, 1e9) && num(q[1], -1e9, 1e9)) || !outlineOk(z.points)) fail();
      for (const z of t.groundZones) if (typeof z?.id !== 'string' || !useOf(z.use) || !(z.type === 'strip' ? Number.isInteger(z.side) && z.side >= 0 && z.side < p.length && num(z.depth, 0.1, 500)
        : z.type === 'drawn' && Array.isArray(z.points) && z.points.every(q => Array.isArray(q) && num(q[0], -1e9, 1e9) && num(q[1], -1e9, 1e9)) && outlineOk(z.points))) fail();
      t.groundZones = t.groundZones.map(z => (z.type === 'strip' ? { id: z.id, type: 'drawn', points: zoneShape(t, z), use: z.use, ...(z.pinned ? { pinned: true } : {}) } : z)); // strips are no longer offered: drawn zones from now on
      for (const z of t.groundZones) { // first storey and storeys; saved before zones could go up: L00, one storey
        z.from = Number.isInteger(z.from) && num(z.from, 0, 199) ? z.from : 0;
        z.storeys = Number.isInteger(z.storeys) && num(z.storeys, 1, 200) ? z.storeys : 1;
      }
      seen.add(t.id);
    }
  }
  return o;
}
