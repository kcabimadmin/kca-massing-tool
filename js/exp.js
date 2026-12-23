// Export (Max, 16/12/2026): the option for the software of the office, in one folder <Option>_Models_<date>,
// with no subfolders (Max, 23/12/2026): each file says in its name what it is for.
//   <Option>_OPTION.json                      the option file (real coordinates), to open again in the tool
//   <Option>_README.txt                       what each file is, and the export origin
//   <Option>_RHINO_TRUNCATED_mm.3dm           Rhino 7 (made in rhino.js)
//   <Option>_SKETCHUP_TRUNCATED_mm.dae        COLLADA: File > Import in SketchUp
//   <Option>_REVIT-MASSES_TRUNCATED_mm.json   for the KCA pyRevit button "Massing Import"
//   <Option>_FOOTPRINTS_TRUNCATED_mm.dxf      the footprints in 2D
//   <Option>_IFC_REAL_m.ifc                   IFC4 in real coordinates (Forma, viewers)
//   <Option>_FIGURES.csv                      the figures per volume
// With the context ticked, Rhino and SketchUp also hold the terrain, existing buildings, trees and underlay lines (contextOf).
// Everything but the IFC is truncated: the export origin (orig.js) becomes 0,0,0. Lengths in millimetres in the
// files that have no units of their own; levels from the tool's 0.
import pc from '../lib/clip.js';
import { ShapeUtils, Vector2, IcosahedronGeometry } from '../lib/three.core.js';
import { USES, useOf, tierLevels, zoneShape, zoneBands, levelName, courtsOf, figures } from './model.js';
import { signedArea, area, innerPoint, bounds } from './geom.js';
import { shapeOf } from './restrict.js';
import { bySite, byName } from './site.js';
import { groundOf, footOf } from './seat.js';
import { facesOf, cutRing, cutLine, holds, cropContext } from './crop.js';
import { readArea } from './area.js';
import { layLine } from './terr.js';

export const FORMAT = 'kca-massing-revit';
export const VERSION = 1;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const letter = i => (i < 26 ? LETTERS[i] : LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26]);
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// ---------- polygons ----------
// polygon-clipping works on [[outer, ...holes], ...] with closed rings; ours are open rings of [x, y]
const closed = p => [...p.map(q => [q[0], q[1]]), [p[0][0], p[0][1]]];
const open = r => r.slice(0, -1);
const mp = p => [[closed(p)]];
// Outer ring anticlockwise, holes clockwise; tiny scraps (under 0.01 m²) left out
// Rings from the cuts can come back with repeated points and spikes (out and back along the same line, as a
// courtyard that touches the outline): those are taken out, as are points on a straight line (under 1 mm off)
function clean(r) {
  const p = r.slice();
  for (let i = 0, n = 0; p.length >= 3 && n < p.length; ) {
    const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
    const ac = Math.hypot(c[0] - a[0], c[1] - a[1]), off = ac < 1e-3 ? 0 : Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / ac;
    const back = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0; // turns back on itself
    // a point on a straight line, a repeated point, or the tip of a spike
    if (off < 1e-3 || (back && off < 1e-2)) { p.splice(i, 1); n = 0; i %= Math.max(p.length, 1); } else { i = (i + 1) % p.length; n++; }
  }
  return p;
}
function tidy(multi) {
  const out = [];
  for (const poly of multi) {
    const [o, ...h] = poly.map(r => clean(open(r)));
    if (!o || o.length < 3 || area(o) < 0.01) continue;
    out.push([signedArea(o) < 0 ? o.reverse() : o, ...h.filter(r => r.length >= 3 && area(r) >= 0.0001).map(r => (signedArea(r) > 0 ? r.reverse() : r))]);
  }
  return out;
}
// polygon-clipping fails at British National Grid coordinates ("Unable to complete output ring"): the floats
// near 500,000 m are too coarse for it. Each operation runs near 0,0 from the first point, on a 0.1 mm grid,
// then on a 1 mm grid if that still fails, and the result is moved back.
const shift = (m, b, k) => m.map(p => p.map(r => r.map(q => [Math.round((q[0] - b[0]) * k) / k, Math.round((q[1] - b[1]) * k) / k])));
const back = (m, b) => m.map(p => p.map(r => r.map(q => [q[0] + b[0], q[1] + b[1]])));
const op = name => (...ms) => {
  const b = ms[0][0]?.[0]?.[0] || [0, 0];
  for (const k of [1e4, 1e3]) {
    try { return back(pc[name](...ms.map(m => shift(m, b, k))), b); } catch (e) { if (k === 1e3) throw e; }
  }
};
const clip = { union: op('union'), intersection: op('intersection'), difference: op('difference') };
const netOf = poly => area(poly[0]) - poly.slice(1).reduce((s, r) => s + area(r), 0);

// The floor of a volume (solid) by use, with these zones on it, as a Map: the later zone wins where zones meet; the
// rest keeps the volume's use
function usesOf(t, zones, solid) {
  if (!zones.length) return new Map([[t.use, solid]]);
  const shapes = zones.map(z => mp(zoneShape(t, z))), byUse = new Map();
  zones.forEach((z, k) => {
    let p = clip.intersection(solid, shapes[k]);
    if (k + 1 < zones.length && p.length) p = clip.difference(p, ...shapes.slice(k + 1));
    if (p.length) byUse.set(z.use, byUse.has(z.use) ? clip.union(byUse.get(z.use), p) : p);
  });
  const rest = clip.difference(solid, ...shapes);
  if (rest.length) byUse.set(t.use, byUse.has(t.use) ? clip.union(byUse.get(t.use), rest) : rest);
  return byUse;
}
// ---------- volumes ----------
// Each volume (tier) of each building, in the order drawn. A volume on the ground with use zones is cut into
// runs of storeys with the same zones, each one piece per use (zones of the same use that touch are one piece).
// With zones on the ground floor only, that is its ground floor by use (-GF1, -GF2...) and the storeys above
// as one (-UP); runs higher up are named by their first level (-L01-1, -L02...). Courtyards are holes. A
// piece in two parts gives two volumes.
//   { id, building, tier, use, level: 'all' | 'gf' (ground floor) | 'up' (all above the ground floor) |
//     'part' (any other run of storeys), levels (such as 'L01 to L03'; '' on a volume that is not on the
//     ground), storeys, ground (counts as a ground floor),
//     z0, z1, first, typical (floor to floor, metres), polys: [[outer, ...holes]] real coordinates, area (m²) }
export function volumes(opt) {
  const rules = opt.project.rules, out = [];
  for (const b of opt.buildings) {
    const lv = tierLevels(b, rules);
    b.tiers.forEach((t, i) => {
      const L = lv.get(t.id), fh = t.floorHeights || rules.floorHeights, id = `${b.name}-${letter(i)}`;
      const solid = courtsOf(t).length ? clip.difference(mp(t.outline.points), ...courtsOf(t).map(c => mp(c.points))) : mp(t.outline.points);
      const add = (suffix, use, level, polys, storeys, z0, ground) => {
        const parts = tidy(polys);
        const i0 = L.floors.indexOf(z0), levels = t.on ? '' : levelName(i0) + (storeys > 1 ? ` to ${levelName(i0 + storeys - 1)}` : '');
        parts.forEach((p, k) => out.push({
          id: id + suffix + (parts.length > 1 ? `-${k + 1}` : ''), building: b.name, tier: t.id, use, level, levels, storeys, ground, of: t.storeys,
          z0, z1: L.floors[L.floors.indexOf(z0) + storeys] ?? L.to, top: L.to, first: L.floors[L.floors.indexOf(z0) + 1] - z0, typical: fh.typical,
          polys: [p], area: netOf(p),
        }));
      };
      const bands = zoneBands(t);
      if (bands.length === 1 && !bands[0].zones.length) return add('', t.use, 'all', solid, t.storeys, L.from, !t.on);
      for (const { s0, s1, zones } of bands) {
        const n = s1 - s0, z0 = L.floors[s0], top = s1 === t.storeys;
        if (!zones.length) { // no zone on these storeys: one piece; above the ground floor up to the top, as before zones could go up
          add(s0 === 1 && top ? '-UP' : `-${levelName(s0)}`, t.use, s0 === 1 && top ? 'up' : 'part', solid, n, z0, !s0);
          continue;
        }
        const byUse = usesOf(t, zones, solid);
        let k = 0;
        for (const [use, p] of byUse) add(s0 ? `-${levelName(s0)}-${++k}` : `-GF${++k}`, use, !s0 && n === 1 ? 'gf' : 'part', p, n, z0, !s0);
      }
    });
  }
  return out.map(v => ({ ...v, ...areasOf(v, rules) }));
}
// What runs down under a ground floor to the terrain (seat.js), as solids of their own, B01-A-BASE: not a storey, so
// no areas, and not among the volumes. One for each use of the ground floor over it (-BASE-1, -BASE-2...). { id, building, use, z0, z1, polys }
export function bases(opt) {
  const out = [];
  for (const b of opt.buildings) if (b.foot > 0) b.tiers.forEach((t, i) => {
    if (t.on) return;
    const solid = courtsOf(t).length ? clip.difference(mp(t.outline.points), ...courtsOf(t).map(c => mp(c.points))) : mp(t.outline.points);
    const parts = [...usesOf(t, zoneBands(t)[0].zones, solid)].flatMap(([use, q]) => tidy(q).map(p => ({ use, p })));
    parts.forEach(({ use, p }, k) => out.push({ id: `${b.name}-${letter(i)}-BASE${parts.length > 1 ? `-${k + 1}` : ''}`, building: b.name, use, z0: b.base - b.foot, z1: b.base, polys: [p] }));
  });
  return out;
}
// The tool's 0, where the levels of the exports are measured from
const zero = opt => { const p = opt.project; return p.ground === undefined && !p.terrain ? '' : `${groundOf(p).toFixed(2)} m AOD`; };
// GEA, GIA and NIA of a volume, with the rules of the figures (model.js): the first storey of a volume on the
// ground counts as a ground floor
export function areasOf(v, rules) {
  const r = rules.rates, res = v.use === 'residential', park = v.use === 'parking';
  const rate = park ? 0 : res ? r.niaResidential : r.niaOther, first = park ? 0 : v.ground && res ? r.niaResidentialGround : rate;
  const gea = v.area * v.storeys, nia = v.area * (first + (v.storeys - 1) * rate);
  return { gea, gia: gea * r.gia, nia, niaFirst: first, niaRate: rate, homes: rules.homeSizes.map(m2 => (res ? nia / m2 : 0)) };
}

// ---------- names ----------
export const safe = s => (s || 'Option').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'Option';
const pad = n => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// The folder and its files, by format: [{ key, name }], all in the one folder
export function plan(opt, date = today()) {
  const n = safe(opt.name);
  return {
    root: `${n}_Models_${date}`,
    files: [
      { key: 'option', name: `${n}_OPTION.json` },
      { key: 'readme', name: `${n}_README.txt` },
      { key: 'rhino', name: `${n}_RHINO_TRUNCATED_mm.3dm` },
      { key: 'sketchup', name: `${n}_SKETCHUP_TRUNCATED_mm.dae` },
      { key: 'revit', name: `${n}_REVIT-MASSES_TRUNCATED_mm.json` },
      { key: 'dxf', name: `${n}_FOOTPRINTS_TRUNCATED_mm.dxf` },
      { key: 'ifc', name: `${n}_IFC_REAL_m.ifc` },
      { key: 'csv', name: `${n}_FIGURES.csv` },
    ],
  };
}

// ---------- truncated coordinates ----------
const mm = v => Math.round(v * 1000); // metres to whole millimetres
const local = (o, [x, y]) => [mm(x - o.e), mm(y - o.n)];
// What else goes into the models: site boundaries, restricted areas
export function extras(opt) {
  return {
    sites: (opt.project.sites || []).map(s => ({ name: s.name, points: s.points })),
    restricted: (opt.project.restricted || []).map(r => ({ name: r.name, points: shapeOf(r) })),
  };
}

// ---------- context, for Rhino and SketchUp (Max, 23/12/2026) ----------
// So the team can set up their own cameras: the terrain, the existing buildings (not the demolished ones, which are in
// opt.project.gone), the trees, and the lines of the underlays that are on, each kind on a layer of its own. As far as the
// model extent goes; with none set (or Crop unticked), AROUND metres round the scheme, so the files stay light.
export const AROUND = 600;
// The part of the world that goes: [x0, y0, x1, y1] (BNG metres) and whether it is the model extent
export function reachOf(opt) {
  const p = opt.project, e = p.crop === false ? null : readArea(p.extent);
  if (e) return { box: e, extent: true };
  const pts = [...opt.buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points)), ...(p.sites || []).flatMap(s => s.points)];
  if (!pts.length) return null;
  const [x0, y0, x1, y1] = bounds(pts);
  return { box: [x0 - AROUND, y0 - AROUND, x1 + AROUND, y1 + AROUND], extent: false };
}
// A closed line laid on the terrain (as it goes into the files): [[x, y, z], ...] in metres, z from our 0; flat at 0 with none
function drapeRing(t, g0, ring) {
  if (!t) return ring.map(q => [q[0], q[1], 0]);
  const out = [];
  ring.forEach((a, i) => { for (const [p] of layLine(t, g0, a, ring[(i + 1) % ring.length], 0.02)) out.push(p); });
  return out.length > 2 ? out : ring.map(q => [q[0], q[1], 0]);
}
// One tree crown (a ball of radius 1,000 mm round 0,0,0) and one trunk (180 mm across each way, 0 to 1,000 mm high):
// each tree is the two scaled, as blocks in Rhino and components in SketchUp. { P: [[x, y, z]], T: [[a, b, c]] }
export function crownShape() {
  const a = new IcosahedronGeometry(1000, 1).getAttribute('position').array, P = [], T = [], at = new Map();
  for (let i = 0; i < a.length; i += 9) T.push([0, 3, 6].map(k => { const q = [a[i + k], a[i + k + 1], a[i + k + 2]].map(v => Math.round(v)), key = q.join(); if (!at.has(key)) { at.set(key, P.length); P.push(q); } return at.get(key); }));
  return { P, T };
}
export function trunkShape(n = 6, r = 180) {
  const P = [], T = [];
  for (const z of [0, 1000]) for (let i = 0; i < n; i++) P.push([Math.round(r * Math.cos(2 * Math.PI * i / n)), Math.round(r * Math.sin(2 * Math.PI * i / n)), z]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; T.push([i, j, j + n], [i, j + n, i + n]); }
  for (let i = 1; i + 1 < n; i++) { T.push([0, i + 1, i]); T.push([n, n + i, n + i + 1]); } // underside down, top up
  return { P, T };
}
// All of it in truncated millimetres, z from our 0:
//   { extent (true: the model extent), buildings: [{ id, rings, z0, z1 }], terrain: { P, T } | null,
//     trees: [{ x, y, z0, top (of the trunk), r, cr (crown radii, mm) }], lines: [{ under, layer, lines: [[[x, y, z], ...]] }] }
// under: the underlays loaded in the page ({ name, on, layers: [{ name, on }], segs, segLayer, segEnt })
export function contextOf(opt, o, under = []) {
  const p = opt.project, reach = reachOf(opt), out = { extent: !!reach?.extent, buildings: [], terrain: null, trees: [], lines: [] };
  if (!reach) return out;
  const F = facesOf(reach.box), g0 = groundOf(p), t = p.terrain || null;
  const xy = q => [mm(q[0] - o.e), mm(q[1] - o.n)], xyz = q => [...xy(q), mm(q[2])];
  // anticlockwise, as Rhino extrudes a clockwise outline downwards (Max, 23/12/2026: Forma's outlines come clockwise)
  const ccw = r => (signedArea(r) < 0 ? r.reverse() : r);
  out.buildings = cropContext(p.context || [], F).map(c => ({ id: c.id, rings: [ccw(clean(c.points.map(xy)))], z0: mm(footOf(c)), z1: mm((c.base || 0) + c.h) })).filter(c => c.rings[0].length > 2 && c.z1 > c.z0);
  if (t) { // the grid's two triangles a cell, as the tool draws it, cut at the edge
    const P = [], T = [], at = new Map(), z = (i, j) => t.z[j * t.nx + i], pt = (i, j) => [t.x0 + i * t.step, t.y0 + j * t.step, t.base + z(i, j) / 10 - g0];
    const vi = (i, j) => { const k = j * t.nx + i; if (!at.has(k)) { at.set(k, P.length); P.push(xyz(pt(i, j))); } return at.get(k); };
    const lim = (lo, hi, s, n) => [Math.max(0, Math.floor((lo - s) / t.step)), Math.min(n - 2, Math.ceil((hi - s) / t.step))], b = reach.box;
    const [i0, i1] = lim(b[0], b[2], t.x0, t.nx), [j0, j1] = lim(b[1], b[3], t.y0, t.ny);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (z(i, j) === null || z(i + 1, j) === null || z(i, j + 1) === null || z(i + 1, j + 1) === null) continue;
      for (const c of [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]]) {
        const q = c.map(([a, e]) => pt(a, e)), r = cutRing(q, F);
        if (!r) continue;
        if (r === q) { T.push(c.map(([a, e]) => vi(a, e))); continue; }
        const s = P.length; r.forEach(w => P.push(xyz(w)));
        for (let k = 2; k < r.length; k++) T.push([s, s + k - 1, s + k]);
      }
    }
    if (T.length) out.terrain = { P, T };
  }
  for (const q of p.trees || []) {
    if (!holds(F, q.p)) continue;
    const z0 = q.aod - g0, cr = Math.min(q.r, q.h * 0.45);
    out.trees.push({ x: mm(q.p[0] - o.e), y: mm(q.p[1] - o.n), z0: mm(z0), top: mm(z0 + q.h - cr), r: mm(q.r), cr: mm(cr) });
  }
  // the lines of the underlays that are on, layer by layer, laid on the terrain as in 3D; one line for each run of a CAD entity
  const flat = () => 0;
  for (const u of under) if (u.on && u.segs?.length) {
    const by = new Map();
    for (let i = 0; i < u.segLayer.length; i++) {
      const L = u.layers[u.segLayer[i]]; if (!L?.on) continue;
      const l = cutLine([u.segs[i * 4], u.segs[i * 4 + 1]], [u.segs[i * 4 + 2], u.segs[i * 4 + 3]], F); if (!l) continue;
      const s = t ? layLine(t, g0, l[0], l[1], 0.05, flat) : [];
      const pts = s.length ? [...s.map(([a]) => a), s.at(-1)[1]] : l.map(q => [q[0], q[1], 0]);
      const xs = pts.map(xyz), ent = u.segEnt ? u.segEnt[i] : -1 - i;
      if (!by.has(L.name)) by.set(L.name, { lines: [], ent: null });
      const g = by.get(L.name), last = g.lines.at(-1)?.at(-1);
      if (g.ent === ent && last && Math.abs(last[0] - xs[0][0]) <= 1 && Math.abs(last[1] - xs[0][1]) <= 1) g.lines.at(-1).push(...xs.slice(1)); else g.lines.push(xs);
      g.ent = ent;
    }
    for (const [layer, g] of by) out.lines.push({ under: u.name, layer, lines: g.lines });
  }
  return out;
}

// ---------- Revit: masses JSON ----------
export function revitJson(opt, o, vols = volumes(opt), when = new Date()) {
  const r = opt.project.rules, round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
  return JSON.stringify({
    format: FORMAT, version: VERSION, option: opt.name, exported: when.toISOString(), tool: 'KCA Massing Tool',
    origin: { e: o.e, n: o.n, note: 'Real coordinates (metres) of 0,0 in this file; it goes on the Revit internal origin' },
    units: 'footprint_mm and holes_mm in millimetres from the origin; levels in metres from the tool\'s 0 (Revit internal origin elevation)' + (zero(opt) ? `, which is ${zero(opt)}` : ''),
    rules: { ground_floor_m: r.floorHeights.ground, typical_floor_m: r.floorHeights.typical, gia_rate: r.rates.gia,
      nia_residential: r.rates.niaResidential, nia_residential_ground: r.rates.niaResidentialGround, nia_other: r.rates.niaOther, home_sizes_m2: r.homeSizes },
    uses: USES.map(u => ({ id: u.id, name: u.name, colour: u.colour, excluded: !!u.excluded })),
    bases: bases(opt).map(v => ({ // under the ground floors, down to the terrain; no areas
      id: v.id, building: v.building, use_id: v.use, base_m: round(v.z0), top_m: round(v.z1), footprint_mm: v.polys[0][0].map(q => local(o, q)), holes_mm: v.polys[0].slice(1).map(h => h.map(q => local(o, q))),
    })),
    volumes: vols.map(v => ({
      id: v.id, building: v.building, use: useOf(v.use).name, use_id: v.use, level: v.level, levels: v.levels, ground: v.ground,
      storeys: v.storeys, base_m: round(v.z0), top_m: round(v.z1), height_m: round(v.z1 - v.z0), first_floor_m: round(v.first), typical_floor_m: round(v.typical),
      footprint_mm: v.polys[0][0].map(q => local(o, q)), holes_mm: v.polys[0].slice(1).map(h => h.map(q => local(o, q))),
      footprint_area_m2: round(v.area, 2), gea_m2: round(v.gea, 1), gia_m2: round(v.gia, 1), nia_m2: round(v.nia, 1),
      gia_rate: r.rates.gia, nia_first_rate: v.niaFirst, nia_rate: v.niaRate, homes: v.homes.map(h => round(h, 2)),
    })),
  }, null, 1);
}

// ---------- figures: CSV ----------
export function csv(opt, vols = volumes(opt)) {
  const r = opt.project.rules, q = s => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s)), f = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
  const homes = r.homeSizes.map(m2 => `Homes at ${m2} m2`);
  const head = ['Building', 'Volume', 'Use', 'Part', 'Storeys', 'Base (m)', 'Top (m)', 'Footprint (m2)', 'GEA (m2)', 'GIA (m2)', 'NIA (m2)', ...homes];
  const part = { all: 'whole volume', gf: 'ground floor', up: 'storeys above the ground floor' };
  const rows = byName(vols, v => v.building).map(v => [v.building, v.id, useOf(v.use).name, part[v.level] || v.levels, v.storeys, f(v.z0, 2), f(v.z1, 2), f(v.area), f(v.gea), f(v.gia), f(v.nia), ...v.homes.map(h => f(h))]);
  const t = figures(opt.buildings, r);
  const total = ['Total (parking left out)', '', '', '', '', '', '', f(t.footprint), f(t.total.gea), f(t.total.gia), f(t.total.nia), ...t.homes.map(h => f(h.n))];
  const note = [`Option: ${opt.name}. Exported ${new Date().toLocaleString('en-GB')} from the KCA Massing Tool. Early-stage estimates: GIA and NIA are shares of GEA set in Settings.`];
  const ss = opt.project.sites || [], bs = bySite(opt.buildings, ss), sf = (name, a, g) => [name, f(a), f(g.footprint), f(g.total.gea), f(g.total.gia), f(g.total.nia), a ? `${Math.round(g.footprint / a * 100)}%` : '', a ? f(g.total.gea / a, 2) : ''];
  const sites = ss.length ? [[], ['Site', 'Site area (m2)', 'Footprint (m2)', 'GEA (m2)', 'GIA (m2)', 'NIA (m2)', 'Site coverage', 'Plot ratio (GEA / site)'], // each building in the site under most of its footprint
    ...bs.per.map(x => sf(x.site.name, area(x.site.points), figures(x.buildings, r))), ...(bs.none.length ? [sf('In no site', 0, figures(bs.none, r))] : []), ...(ss.length > 1 ? [sf('All sites', ss.reduce((x, y) => x + area(y.points), 0), t)] : [])] : [];
  return '﻿' + [note, [], head, ...rows, [], total, ...sites].map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

// ---------- 2D: DXF (R12, millimetres, truncated) ----------
const ACI = { residential: 5, retail: 30, commercial: 3, community: 6, parking: 8 };
export function dxf(opt, o, vols = volumes(opt)) {
  const out = [], put = (...kv) => { for (let i = 0; i < kv.length; i += 2) out.push(String(kv[i]), String(kv[i + 1])); };
  const layer = s => s.replace(/[^A-Za-z0-9_-]+/g, '_').toUpperCase();
  const layers = [...USES.map(u => [`KCA-MASSING-${layer(u.id)}`, ACI[u.id] || 7]), ['KCA-MASSING-TEXT', 7], ['KCA-SITE-BOUNDARY', 1], ['KCA-RESTRICTED', 8], ['KCA-ORIGIN', 1]];
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const [n, c] of layers) put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const poly = (ring, lay, z = 0) => {
    put(0, 'POLYLINE', 8, lay, 66, 1, 10, 0, 20, 0, 30, z, 70, 1);
    for (const p of ring) { const [x, y] = local(o, p); put(0, 'VERTEX', 8, lay, 10, x, 20, y, 30, z); }
    put(0, 'SEQEND', 8, lay);
  };
  const text = (s, p, h, lay) => { const [x, y] = local(o, p); put(0, 'TEXT', 8, lay, 10, x, 20, y, 30, 0, 40, h, 1, s, 72, 1, 11, x, 21, y, 31, 0, 73, 2); };
  for (const v of vols) {
    for (const ring of v.polys[0]) poly(ring, `KCA-MASSING-${layer(v.use)}`);
    if (v.level !== 'gf' && v.z1 === v.top) text(`${v.id} (${v.of})`, innerPoint(v.polys[0][0]), 1500, 'KCA-MASSING-TEXT');
  }
  const ex = extras(opt);
  for (const s of ex.sites) { poly(s.points, 'KCA-SITE-BOUNDARY'); if (ex.sites.length > 1) text(s.name, innerPoint(s.points), 3000, 'KCA-SITE-BOUNDARY'); }
  for (const r of ex.restricted) poly(r.points, 'KCA-RESTRICTED');
  const L = 5000; // the cross at 0,0: 5 m each way
  put(0, 'LINE', 8, 'KCA-ORIGIN', 10, -L, 20, 0, 30, 0, 11, L * 2, 21, 0, 31, 0);
  put(0, 'LINE', 8, 'KCA-ORIGIN', 10, 0, 20, -L, 30, 0, 11, 0, 21, L * 2, 31, 0);
  put(0, 'CIRCLE', 8, 'KCA-ORIGIN', 10, 0, 20, 0, 30, 0, 40, 1000);
  put(0, 'TEXT', 8, 'KCA-ORIGIN', 10, 1500, 20, -2500, 30, 0, 40, 1000, 1, `0,0 = E ${o.e} N ${o.n}`);
  put(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ---------- triangles of a floor with holes ----------
export function triangulate(poly) {
  const [o, ...h] = poly, tri = ShapeUtils.triangulateShape(o.map(p => new Vector2(p[0], p[1])), h.map(r => r.map(p => new Vector2(p[0], p[1]))));
  return { pts: [o, ...h].flat(), tri };
}

// ---------- SketchUp: COLLADA 1.4.1 (millimetres, truncated, Z up) ----------
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ncname = s => 'n' + String(s).replace(/[^A-Za-z0-9_.-]/g, '_');
// A closed solid: floor, roof and walls, as triangles facing out. pts in mm, z in mm
export function prism(poly, z0, z1) {
  const { pts, tri } = triangulate(poly), n = pts.length, P = [];
  for (const [x, y] of pts) P.push([x, y, z0]);
  for (const [x, y] of pts) P.push([x, y, z1]);
  const T = [];
  for (const [a, b, c] of tri) { T.push([a, c, b]); T.push([a + n, b + n, c + n]); } // floor faces down, roof up
  let s = 0;
  for (const ring of poly) { // rings: outer anticlockwise, holes clockwise, so a → b always has the solid on its left
    for (let i = 0; i < ring.length; i++) { const a = s + i, b = s + (i + 1) % ring.length; T.push([a, b, b + n]); T.push([a, b + n, a + n]); }
    s += ring.length;
  }
  return { P, T };
}
// ctx: contextOf(), or null to leave the context out
export function dae(opt, o, vols = volumes(opt), when = new Date(), ctx = null) {
  const used = [...new Set(vols.map(v => v.use))], geo = [], nodes = new Map();
  const L = p => local(o, p);
  const solid = (gid, name, P, T) => geo.push(`<geometry id="${gid}" name="${xml(name)}"><mesh><source id="${gid}-p"><float_array id="${gid}-pa" count="${P.length * 3}">${P.flat().join(' ')}</float_array><technique_common><accessor source="#${gid}-pa" count="${P.length}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="${gid}-v"><input semantic="POSITION" source="#${gid}-p"/></vertices><triangles material="m" count="${T.length}"><input semantic="VERTEX" source="#${gid}-v" offset="0"/><p>${T.flat().join(' ')}</p></triangles></mesh></geometry>`);
  const inst = (gid, mat) => `<instance_geometry url="#${gid}"><bind_material><technique_common><instance_material symbol="m" target="#mat-${mat}"/></technique_common></bind_material></instance_geometry>`;
  for (const v of [...vols, ...bases(opt)]) {
    const poly = v.polys[0].map(r => r.map(L)), { P, T } = prism(poly, mm(v.z0), mm(v.z1)), gid = ncname('g-' + v.id);
    solid(gid, v.id, P, T);
    if (!nodes.has(v.building)) nodes.set(v.building, []);
    nodes.get(v.building).push(`<node id="${ncname('v-' + v.id)}" name="${xml(v.id)}"><instance_geometry url="#${gid}"><bind_material><technique_common><instance_material symbol="m" target="#mat-${v.use}"/></technique_common></bind_material></instance_geometry></node>`);
  }
  // lines: site boundary, restricted areas and the cross at 0,0
  const lineGeo = (id, rings, mat) => {
    const P = [], I = [];
    for (const r of rings) { const s = P.length; r.forEach(q => P.push(q)); for (let i = 0; i < r.length - (r.closed === false ? 1 : 0); i++) I.push(s + i, s + (i + 1) % r.length); }
    geo.push(`<geometry id="${id}"><mesh><source id="${id}-p"><float_array id="${id}-pa" count="${P.length * 3}">${P.flat().join(' ')}</float_array><technique_common><accessor source="#${id}-pa" count="${P.length}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="${id}-v"><input semantic="POSITION" source="#${id}-p"/></vertices><lines material="m" count="${I.length / 2}"><input semantic="VERTEX" source="#${id}-v" offset="0"/><p>${I.join(' ')}</p></lines></mesh></geometry>`);
    return `<instance_geometry url="#${id}"><bind_material><technique_common><instance_material symbol="m" target="#${mat}"/></technique_common></bind_material></instance_geometry>`;
  };
  const ex = marks(opt, o, ctx), more = [], lib = [];
  ex.sites.forEach((s, i) => more.push(`<node id="n-site${i ? i + 1 : ''}" name="${xml(s.name)}">${lineGeo(`g-site${i ? i + 1 : ''}`, [s.pts], 'mat-site')}</node>`));
  if (ex.restricted.length) more.push(`<node id="n-restricted" name="Restricted areas">${lineGeo('g-restricted', ex.restricted.map(r => r.pts), 'mat-restricted')}</node>`);
  // The context (Max, 23/12/2026): a group Context with a group for each kind, to hide one by one in the Outliner.
  // COLLADA cannot carry SketchUp tags; the trees are two components (crown and trunk), placed and scaled for each tree
  const cmats = [];
  if (ctx && (ctx.buildings.length || ctx.terrain || ctx.trees.length || ctx.lines.length)) {
    const kids = [], kind = (id, name, body) => kids.push(`<node id="${id}" name="${name}" layer="${id.replace(/^n-/, 'KCA_')}">${body}</node>`);
    if (ctx.buildings.length) {
      cmats.push(['context', '#d5d8dd', 'Existing buildings']);
      kind('n-context-buildings', 'Existing buildings', ctx.buildings.map((b, i) => {
        const r = signedArea(b.rings[0]) < 0 ? [...b.rings[0]].reverse() : b.rings[0], { P, T } = prism([r], b.z0, b.z1);
        solid(`g-cb${i}`, 'Existing building', P, T);
        return `<node id="n-cb${i}" name="Existing building">${inst(`g-cb${i}`, 'context')}</node>`;
      }).join(''));
    }
    if (ctx.terrain) { cmats.push(['terrain', '#eeebe3', 'Terrain']); solid('g-terrain', 'Terrain', ctx.terrain.P, ctx.terrain.T); kind('n-context-terrain', 'Terrain', `<node id="n-terrain" name="Terrain">${inst('g-terrain', 'terrain')}</node>`); }
    if (ctx.trees.length) {
      cmats.push(['crown', '#9cc18f', 'Tree crown'], ['trunk', '#8a7560', 'Tree trunk']);
      const c = crownShape(), k = trunkShape();
      solid('g-crown', 'Tree crown', c.P, c.T); solid('g-trunk', 'Tree trunk', k.P, k.T);
      lib.push(`<node id="ln-crown" name="KCA tree crown">${inst('g-crown', 'crown')}</node>`, `<node id="ln-trunk" name="KCA tree trunk">${inst('g-trunk', 'trunk')}</node>`);
      const M = (sx, sy, sz, x, y, z) => `<matrix>${[sx, 0, 0, x, 0, sy, 0, y, 0, 0, sz, z, 0, 0, 0, 1].join(' ')}</matrix>`;
      kind('n-context-trees', 'Trees', ctx.trees.map((t, i) => `<node id="n-tc${i}" name="Tree">${M(t.r / 1000, t.r / 1000, t.cr / 1000, t.x, t.y, t.top)}<instance_node url="#ln-crown"/></node>`
        + (t.top > t.z0 ? `<node id="n-tt${i}" name="Tree">${M(1, 1, (t.top - t.z0) / 1000, t.x, t.y, t.z0)}<instance_node url="#ln-trunk"/></node>` : '')).join(''));
    }
    if (ctx.lines.length) {
      cmats.push(['lines', '#6b7280', 'Underlay lines']);
      const byU = new Map(); ctx.lines.forEach((g, i) => { if (!byU.has(g.under)) byU.set(g.under, []); byU.get(g.under).push([g, i]); });
      kind('n-context-underlays', 'Underlays', [...byU].map(([u, list], j) => `<node id="n-u${j}" name="${xml(u)}">${list.map(([g, i]) => `<node id="n-ul${i}" name="${xml(g.layer)}">${lineGeo(`g-ul${i}`, g.lines.map(l => Object.assign(l, { closed: false })), 'mat-lines')}</node>`).join('')}</node>`).join(''));
    }
    more.push(`<node id="n-context" name="Context">${kids.join('')}</node>`);
  }
  const C = 5000, a = [[-C, 0, 0], [2 * C, 0, 0]], b = [[0, -C, 0], [0, 2 * C, 0]];
  a.closed = false; b.closed = false;
  more.push(`<node id="n-origin" name="Origin 0,0 = E ${o.e} N ${o.n}">${lineGeo('g-origin', [a, b], 'mat-site')}</node>`);
  const fx = (id, hex) => { const [r, g, bl] = rgb(hex).map(c => (c / 255).toFixed(4)); return `<effect id="fx-${id}"><profile_COMMON><technique sid="common"><lambert><diffuse><color>${r} ${g} ${bl} 1</color></diffuse></lambert></technique></profile_COMMON></effect>`; };
  const mats = [...used.map(u => [u, useOf(u).colour, useOf(u).name]), ['site', '#d92d20', 'Site boundary'], ['restricted', '#6b7280', 'Restricted area'], ...cmats];
  const stamp = when.toISOString().replace(/\.\d+Z$/, 'Z');
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><contributor><authoring_tool>KCA Massing Tool</authoring_tool><comments>${xml(opt.name)}: 0,0 = E ${o.e} N ${o.n} (real coordinates, metres)</comments></contributor><created>${stamp}</created><modified>${stamp}</modified><unit name="millimeter" meter="0.001"/><up_axis>Z_UP</up_axis></asset>
<library_effects>${mats.map(([id, hex]) => fx(id, hex)).join('')}</library_effects>
<library_materials>${mats.map(([id, , name]) => `<material id="mat-${id}" name="${xml(name)}"><instance_effect url="#fx-${id}"/></material>`).join('')}</library_materials>
<library_geometries>
${geo.join('\n')}
</library_geometries>
${lib.length ? `<library_nodes>${lib.join('')}</library_nodes>\n` : ''}<library_visual_scenes><visual_scene id="scene" name="${xml(opt.name)}">
${[...nodes].map(([bn, list]) => `<node id="${ncname('b-' + bn)}" name="${xml(bn)}">${list.join('')}</node>`).join('\n')}
${more.join('\n')}
</visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>
`;
}

// ---------- IFC4, real coordinates in metres (Forma, viewers) ----------
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
// A GlobalId that stays the same for the same name, so a volume keeps it from one export to the next
export function guid(s) {
  let h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < s.length; i++) for (let k = 0; k < 4; k++) h[k] = Math.imul(h[k] ^ s.charCodeAt(i), 16777619 + k * 2) >>> 0;
  for (let k = 0; k < 4; k++) { h[k] ^= h[k] >>> 15; h[k] = Math.imul(h[k], 0x2c1b3c6d) >>> 0; h[k] ^= h[(k + 1) % 4] >>> 12; }
  const bytes = h.flatMap(x => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = B64[Number(n >> 126n) & 3]; // 2 bits, then 21 characters of 6 bits
  for (let i = 20; i >= 0; i--) out += B64[Number((n >> BigInt(i * 6)) & 63n)];
  return out;
}
// IFC text: quotes doubled, anything past ASCII as \X2\hex\X0\
const str = s => "'" + String(s).replace(/'/g, "''").replace(/\\/g, '\\\\').replace(/[^\x20-\x7e]+/g, m => '\\X2\\' + [...m].map(c => c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join('') + '\\X0\\') + "'";
const real = v => { const s = (Math.round(v * 1e6) / 1e6).toString(); return /[.eE]/.test(s) ? s.replace(/e/, 'E') : s + '.'; };
export function ifc(opt, vols = volumes(opt), when = new Date(), bng = false) {
  const L = [], add = s => { L.push(s); return '#' + L.length; };
  const key = safe(opt.name);
  const pt3 = ([x, y, z]) => add(`IFCCARTESIANPOINT((${real(x)},${real(y)},${real(z)}))`);
  const pt2 = ([x, y]) => add(`IFCCARTESIANPOINT((${real(x)},${real(y)}))`);
  const units = [add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'), add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'), add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'), add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')];
  const ua = add(`IFCUNITASSIGNMENT((${units.join(',')}))`);
  const zDir = add('IFCDIRECTION((0.,0.,1.))'), xDir = add('IFCDIRECTION((1.,0.,0.))'), o3 = pt3([0, 0, 0]);
  const world = add(`IFCAXIS2PLACEMENT3D(${o3},${zDir},${xDir})`);
  const north = add('IFCDIRECTION((0.,1.))');
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},${north})`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const project = add(`IFCPROJECT(${str(guid(key + '|project'))},$,${str(opt.name)},${str('Massing option from the KCA Massing Tool')},$,$,$,(${ctx}),${ua})`);
  if (bng) { // British National Grid: the coordinates in the file are already eastings and northings
    const crs = add(`IFCPROJECTEDCRS('EPSG:27700','British National Grid','OSGB36',$,'Transverse Mercator',$,${units[0]})`);
    add(`IFCMAPCONVERSION(${ctx},${crs},0.,0.,0.,1.,0.,1.)`);
  }
  const place = (rel, p) => add(`IFCLOCALPLACEMENT(${rel},${add(`IFCAXIS2PLACEMENT3D(${p ? pt3(p) : o3},$,$)`)})`);
  const sitePl = place('$');
  const site = add(`IFCSITE(${str(guid(key + '|site'))},$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  add(`IFCRELAGGREGATES(${str(guid(key + '|agg-site'))},$,$,$,${project},(${site}))`);
  // a surface style per use
  const style = {};
  for (const u of new Set(vols.map(v => v.use))) {
    const [r, g, b] = rgb(useOf(u).colour).map(c => real(c / 255));
    const col = add(`IFCCOLOURRGB($,${r},${g},${b})`), sh = add(`IFCSURFACESTYLESHADING(${col},0.)`);
    style[u] = add(`IFCSURFACESTYLE(${str(useOf(u).name)},.BOTH.,(${sh}))`);
  }
  const buildings = [];
  for (const bn of [...new Set(vols.map(v => v.building))]) {
    const bPl = place(sitePl), bld = add(`IFCBUILDING(${str(guid(key + '|b|' + bn))},$,${str(bn)},$,$,${bPl},$,$,.ELEMENT.,$,$,$)`);
    buildings.push(bld);
    const elems = [];
    for (const v of [...vols, ...bases(opt)].filter(x => x.building === bn)) {
      const [ox, oy] = v.polys[0][0][0], rel = r => r.map(([x, y]) => [x - ox, y - oy]);
      const ring = r => { const p = rel(r); return add(`IFCPOLYLINE((${[...p, p[0]].map(pt2).join(',')}))`); };
      const [outer, ...holes] = v.polys[0];
      const prof = holes.length ? add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${ring(outer)},(${holes.map(ring).join(',')}))`) : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${ring(outer)})`);
      const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${o3},$,$)`)},${zDir},${real(v.z1 - v.z0)})`);
      add(`IFCSTYLEDITEM(${solid},(${style[v.use]}),$)`);
      const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`);
      const el = add(`IFCBUILDINGELEMENTPROXY(${str(guid(key + '|v|' + v.id))},$,${str(v.id)},${str(useOf(v.use).name)},${str(v.storeys ? 'Massing volume' : 'Base down to the terrain')},${place(bPl, [ox, oy, v.z0])},${shape},$,.NOTDEFINED.)`);
      elems.push(el);
      if (!v.storeys) continue; // a base has no figures
      const prop = (n, val) => add(`IFCPROPERTYSINGLEVALUE(${str(n)},$,${val},$)`);
      const ps = [prop('Building', `IFCLABEL(${str(v.building)})`), prop('Volume', `IFCLABEL(${str(v.id)})`), prop('Use', `IFCLABEL(${str(useOf(v.use).name)})`),
        prop('Storeys', `IFCINTEGER(${v.storeys})`), prop('Base level', `IFCLENGTHMEASURE(${real(v.z0)})`), prop('Top level', `IFCLENGTHMEASURE(${real(v.z1)})`),
        prop('Footprint area', `IFCAREAMEASURE(${real(v.area)})`), prop('GEA', `IFCAREAMEASURE(${real(v.gea)})`), prop('GIA', `IFCAREAMEASURE(${real(v.gia)})`), prop('NIA', `IFCAREAMEASURE(${real(v.nia)})`),
        ...opt.project.rules.homeSizes.map((m2, i) => prop(`Homes at ${m2} m2`, `IFCREAL(${real(v.homes[i])})`))];
      const pset = add(`IFCPROPERTYSET(${str(guid(key + '|ps|' + v.id))},$,'KCA_Massing',$,(${ps.join(',')}))`);
      add(`IFCRELDEFINESBYPROPERTIES(${str(guid(key + '|rp|' + v.id))},$,$,$,(${el}),${pset})`);
    }
    add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${str(guid(key + '|in|' + bn))},$,$,$,(${elems.join(',')}),${bld})`);
  }
  if (buildings.length) add(`IFCRELAGGREGATES(${str(guid(key + '|agg-b'))},$,$,$,${site},(${buildings.join(',')}))`);
  const stamp = when.toISOString().replace(/\.\d+Z$/, '');
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');\nFILE_NAME(${str(key + '_IFC_REAL_m.ifc')},'${stamp}',(''),('KCA'),'KCA Massing Tool','KCA Massing Tool','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${L.map((s, i) => `#${i + 1}=${s};`).join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

// ---------- Rhino: plain data for rhino.js, which runs in a worker ----------
// The site boundaries and restricted areas as 3D lines in truncated mm: on the terrain when it goes in the file (ctx), else at 0
export function marks(opt, o, ctx = null) {
  const ex = extras(opt), t = ctx?.terrain ? opt.project.terrain : null, g0 = groundOf(opt.project), put = r => drapeRing(t, g0, r).map(q => [mm(q[0] - o.e), mm(q[1] - o.n), mm(q[2])]);
  return { sites: ex.sites.map(s => ({ name: s.name, pts: put(s.points) })), restricted: ex.restricted.map(r => ({ name: r.name, pts: put(r.points) })) };
}
// ctx: contextOf(), or null to leave the context out
export function rhinoData(opt, o, vols = volumes(opt), ctx = null) {
  const ex = marks(opt, o, ctx), L = r => r.map(p => local(o, p)), f = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
  return {
    name: opt.name, origin: o, uses: USES.map(u => ({ id: u.id, name: u.name, colour: rgb(u.colour) })),
    vols: vols.map(v => ({
      id: v.id, building: v.building, use: v.use, z0: mm(v.z0), z1: mm(v.z1), rings: v.polys[0].map(L),
      floors: Array.from({ length: v.storeys - 1 }, (_, k) => mm(v.z0 + v.first + k * v.typical)),
      text: { Building: v.building, Volume: v.id, Use: useOf(v.use).name, Storeys: String(v.storeys), 'Base level (m)': f(v.z0, 3), 'Top level (m)': f(v.z1, 3),
        'Footprint (m2)': f(v.area), 'GEA (m2)': f(v.gea), 'GIA (m2)': f(v.gia), 'NIA (m2)': f(v.nia),
        ...Object.fromEntries(opt.project.rules.homeSizes.map((m2, i) => [`Homes at ${m2} m2`, f(v.homes[i])])) },
    })),
    bases: bases(opt).map(v => ({ id: v.id, use: v.use, z0: mm(v.z0), z1: mm(v.z1), rings: v.polys[0].map(L), floors: [], text: { Building: v.building, Volume: v.id, Note: 'Base down to the terrain, not a storey: no areas' } })),
    sites: ex.sites, restricted: ex.restricted,
    context: ctx && { ...ctx, crown: crownShape(), trunk: trunkShape() },
  };
}

// ---------- README ----------
export function readme(opt, o, p, made, when = new Date(), ctx = null) {
  const n = (x, one, many) => `${x.toLocaleString('en-GB')} ${x === 1 ? one : many}`, c = ctx, what = c ? [c.terrain && 'the terrain', c.buildings.length && n(c.buildings.length, 'existing building', 'existing buildings'), c.trees.length && n(c.trees.length, 'tree', 'trees'), c.lines.length && `the lines of ${n(c.lines.length, 'underlay layer', 'underlay layers')}`].filter(Boolean) : [];
  const has = k => made.includes(k), f = k => p.files.find(x => x.key === k);
  const line = k => (has(k) ? `  ${f(k).name}` : null);
  return [
    `${opt.name} - exported from the KCA Massing Tool on ${when.toLocaleString('en-GB')}`,
    '',
    'Export origin',
    `  0,0,0 in the Revit, Rhino, SketchUp and DXF files is the real point E ${o.e} m, N ${o.n} m.`,
    '  Those files are TRUNCATED: add E and N to get back to real coordinates. Levels are from the tool\'s 0' + (zero(opt) ? `, which is ${zero(opt)}.` : '.'),
    '  A red cross marks 0,0 in the Rhino, SketchUp and DXF files: it has to land on the origin of the software',
    '  (Revit: the internal origin; Rhino and SketchUp: the world origin; CAD: 0,0).',
    '  The IFC is in REAL coordinates, in metres.',
    '',
    'Files',
    ...[
      [line('option'), 'the option file: open it again in the tool (real coordinates); not for Revit'],
      [line('rhino'), 'Rhino 7, millimetres: one solid per volume on a layer per use, with its figures as attribute user text'],
      [line('sketchup'), 'SketchUp: File > Import > COLLADA (.dae). Millimetres; a group per building, a material per use'],
      [line('revit'), 'Revit masses: KCA tab > BIM Management > Projects > Massing Import (pyRevit, KCA extension)'],
      [line('dxf'), '2D footprints, site boundary and restricted areas, millimetres; Link CAD with Origin to Internal Origin'],
      [line('ifc'), 'IFC4 for Forma and viewers, metres, real coordinates'],
      [line('csv'), 'the figures per volume (Excel)'],
    ].filter(([l]) => l).flatMap(([l, d]) => [l, `      ${d}`]),
    '',
    ...(what.length && (has('rhino') || has('sketchup')) ? ['Context (Rhino and SketchUp only)',
      `  ${what.length > 1 ? what.slice(0, -1).join(', ') + ' and ' + what.at(-1) : what[0]}, ${c.extent ? 'within the model extent' : `up to ${AROUND} m round the scheme (no model extent set)`}.`,
      '  Rhino: on sub-layers of Context (Existing buildings, Terrain, Trees, Underlays with a layer for each CAD layer).',
      '  The trees are two blocks, KCA tree crown and KCA tree trunk, scaled to each tree.',
      '  SketchUp: in the group Context, a group for each kind, to hide in the Outliner or give a tag; the trees are',
      '  two components. Demolished buildings are left out. Heights are real, from the tool\'s 0' + (c.terrain ? '; the site boundary lies on the terrain.' : '.'),
      '  For orientation and images only: see Sources and accuracy in the tool.', ''] : []),
    ...(bases(opt).length ? ['Buildings stand on the terrain: the ground floor is at the first corner that touches it, and a base (names', 'ending in -BASE) runs down from there to the ground. Bases are not storeys and have no areas. They are in the', 'Rhino, SketchUp and IFC files, and in the Revit JSON under "bases", which Massing Import does not read yet.', ''] : []),
    'Figures are early-stage estimates: GEA is the outline drawn times the storeys; GIA and NIA are shares of it.',
  ].join('\r\n') + '\r\n';
}
