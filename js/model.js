// The option file. Structure follows the brief, section 4; lengths in metres.
//   project  - rules snapshot; becomes the separate project file in phase 1
//   building - name, base level, stack of tiers
//   tier     - on: id of the tier it sits on (null = ground), outline, storeys, use,
//              floorHeights (null = project heights), groundZones (phase 2)
//   outline  - { type: 'drawn', points } now; { type: 'setback', ... } in phase 2
import { outlineOk, area, overlap } from './geom.js';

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
  project: { name: '', units: 'm', underlays: [], rules: defaultRules() },
  buildings: [],
});

let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);

export function newBuilding(opt, points, storeys, use) {
  const used = new Set(opt.buildings.map(b => b.name));
  let n = 1;
  while (used.has('B' + String(n).padStart(2, '0'))) n++;
  return {
    id: uid('b'), name: 'B' + String(n).padStart(2, '0'), base: 0,
    tiers: [{ id: uid('t'), on: null, outline: { type: 'drawn', points }, storeys, use, floorHeights: null, groundZones: [] }],
  };
}

// The same building again, moved, with its own ids and the next free name
export function copyBuilding(opt, src, dx, dy) {
  const b = newBuilding(opt, [], 1, 'residential'), ids = new Map(src.tiers.map(t => [t.id, uid('t')]));
  const tiers = structuredClone(src.tiers);
  for (const t of tiers) {
    t.id = ids.get(t.id); if (t.on) t.on = ids.get(t.on);
    t.outline.points = t.outline.points.map(([x, y]) => [x + dx, y + dy]);
  }
  return { ...structuredClone(src), id: b.id, name: b.name, tiers };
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
    const r = { from, to: floors[t.storeys], floors };
    out.set(t.id, r);
    return r;
  };
  b.tiers.forEach(get);
  return out;
}
export const heightOf = (b, rules) => Math.max(...[...tierLevels(b, rules).values()].map(l => l.to)) - b.base;

export function figures(buildings, rules) {
  const r = rules.rates, byUse = {};
  for (const u of USES) byUse[u.id] = { gea: 0, gia: 0, nia: 0 };
  let footprint = 0;
  for (const b of buildings) for (const t of b.tiers) {
    const a = area(t.outline.points), u = byUse[t.use];
    if (!t.on) footprint += a;
    const ground = t.on ? 0 : a, upper = a * t.storeys - ground;
    u.gea += ground + upper;
    u.gia += (ground + upper) * r.gia;
    u.nia += t.use === 'parking' ? 0 : t.use === 'residential'
      ? ground * r.niaResidentialGround + upper * r.niaResidential
      : (ground + upper) * r.niaOther;
  }
  const total = { gea: 0, gia: 0, nia: 0 };
  for (const u of USES) if (!u.excluded) for (const k in total) total[k] += byUse[u.id][k];
  return { footprint, byUse, total, homes: rules.homeSizes.map(m2 => ({ m2, n: byUse.residential.nia / m2 })) };
}

export function overlaps(buildings) {
  const out = [], g = b => b.tiers.filter(t => !t.on).map(t => t.outline.points);
  for (let i = 0; i < buildings.length; i++) for (let j = i + 1; j < buildings.length; j++)
    if (g(buildings[i]).some(p => g(buildings[j]).some(q => overlap(p, q)))) out.push([buildings[i].name, buildings[j].name]);
  return out;
}

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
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
  const ids = new Set();
  for (const b of o.buildings) {
    const fail = () => bad(`Building ${b?.name ?? ''} in this file cannot be read.`);
    if (typeof b?.id !== 'string' || ids.has(b.id) || typeof b.name !== 'string' || !num(b.base, -1000, 10000) ||
        !Array.isArray(b.tiers) || !b.tiers.length) fail();
    ids.add(b.id);
    const seen = new Set();
    for (const t of b.tiers) {
      // A tier is listed after the one it sits on, so stacks cannot loop
      if (typeof t?.id !== 'string' || seen.has(t.id) || (t.on !== null && !seen.has(t.on)) || !useOf(t.use) ||
          !Number.isInteger(t.storeys) || !num(t.storeys, 1, 200)) fail();
      if (t.floorHeights && !(num(t.floorHeights.ground, 1, 20) && num(t.floorHeights.typical, 1, 20))) fail();
      const p = t.outline?.points;
      if (t.outline?.type !== 'drawn' || !Array.isArray(p) ||
          !p.every(q => Array.isArray(q) && num(q[0], -1e9, 1e9) && num(q[1], -1e9, 1e9)) || !outlineOk(p)) fail();
      seen.add(t.id);
    }
  }
  return o;
}
