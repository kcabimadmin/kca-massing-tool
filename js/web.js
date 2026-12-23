// Interactive page (Max, 23/12/2026): the option as one web page, after the office's Revit export: the 3D to turn,
// the tables beside it, and each picks out the other. One file with everything inside, so it opens in any browser with a
// double click, with no internet and no tool. web/page.html is the page and lib/three.web.js its 3D; this file works out
// what goes in it, and is kept apart from the screen so it can be tested. In the page: metres from a point near the
// scheme, z from the option's 0. Asked for in the Presentation dialog (pres.js).
import { figures, USES, useOf, topStoreys, storeysOf, heightOf, levelName, overlaps } from './model.js';
import { volumes, bases } from './exp.js';
import { bySite } from './site.js';
import { groundOf, footOf } from './seat.js';
import { meshAt, layLine } from './terr.js';
import { sourcesOf } from './src.js';
import { area, bounds } from './geom.js';

export const AROUND = 600; // metres of context round the scheme: more makes a heavy file
const SIDE = 300; // points a side of the terrain, at most
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }), r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;

// The tables. cols: [name, decimals (null: text)]; rows: { k: 'row' | 'sum' (of a building) | 'tot', c: cells, m: volumes it stands for }
export function tablesOf(opt, vols) {
  const rules = opt.project.rules, F = figures(opt.buildings, rules), homes = rules.homeSizes.map(m => [`Homes at ${nf.format(m)} m²`, 0]), at = f => vols.flatMap((v, i) => (f(v) ? [i] : []));
  const areas = [['GEA (m²)', 0], ['GIA (m²)', 0], ['NIA (m²)', 0]], all = vols.map((_, i) => i), park = F.byUse.parking.gea > 0.5, of = q => [q.total.gea, q.total.gia, q.total.nia, ...q.homes.map(h => h.n)];
  const used = USES.filter(u => F.byUse[u.id].gea > 0.5), out = [], plus = park ? ' (without parking)' : '';

  out.push({ title: 'Areas by use', cols: [['Use', null], ['Volumes', 0], ...areas, ...homes], rows: [
    ...used.map(u => { const a = F.byUse[u.id], m = at(v => v.use === u.id); return { k: 'row', m, c: [u.name + (u.excluded ? ', not in the total' : ''), m.length, a.gea, a.gia, u.excluded ? null : a.nia, ...rules.homeSizes.map(s => (u.id === 'residential' ? a.nia / s : null))] }; }),
    { k: 'tot', m: all, c: ['Total' + plus, vols.length, ...of(F)] }] });

  out.push({ title: 'By building', cols: [['Building', null], ['Volume', null], ['Use', null], ['Levels', null], ['Storeys', 0], ['Height (m)', 1], ['Footprint (m²)', 0], ...areas, ...homes], rows: [
    ...opt.buildings.flatMap(b => {
      const m = at(v => v.bid === b.id), q = figures([b], rules);
      return [...m.map(i => { const v = vols[i], res = v.use === 'residential'; return { k: 'row', m: [i], c: [b.name, v.id, useOf(v.use).name, v.span, v.storeys, v.z1 - v.z0, v.area, v.gea, v.gia, v.use === 'parking' ? null : v.nia, ...v.homes.map(h => (res ? h : null))] }; }),
        { k: 'sum', m, c: [b.name, `Total${q.byUse.parking.gea > 0.5 ? plus : ''}`, null, null, storeysOf(b), heightOf(b, rules), q.footprint, ...of(q)] }];
    }),
    { k: 'tot', m: all, c: ['Total' + plus, null, null, null, null, null, F.footprint, ...of(F)] }] });

  const byUse = q => used.map(u => (q.byUse[u.id].gea > 0.5 ? q.byUse[u.id].gea : null)), cols = [...used.map(u => [`${u.name} GEA (m²)${u.excluded ? ', not in the total' : ''}`, 0]), ['Total GEA (m²)', 0], ['Total GIA (m²)', 0], ['Total NIA (m²)', 0], ...homes];
  out.push({ title: 'Uses by building', cols: [['Building', null], ['Storeys', 0], ['Height (m)', 1], ...cols], rows: [
    ...opt.buildings.map(b => { const q = figures([b], rules); return { k: 'row', m: at(v => v.bid === b.id), c: [b.name, storeysOf(b), heightOf(b, rules), ...byUse(q), ...of(q)] }; }),
    { k: 'tot', m: all, c: ['Total', null, null, ...byUse(F), ...of(F)] }] });

  const sites = opt.project.sites || [];
  if (sites.length > 1) {
    const { per, none } = bySite(opt.buildings, sites), row = (name, list, a) => { const q = figures(list, rules), ids = new Set(list.map(b => b.id)); return { k: 'row', m: at(v => ids.has(v.bid)), c: [name, list.length, a, q.footprint, a ? q.total.gea / a : null, ...of(q)] }; };
    const sa = sites.reduce((s, q) => s + area(q.points), 0);
    out.push({ title: 'By site', cols: [['Site', null], ['Buildings', 0], ['Site area (m²)', 0], ['Footprint (m²)', 0], ['Plot ratio (GEA ÷ site)', 2], ...areas, ...homes], rows: [
      ...per.map(({ site, buildings }) => row(site.name, buildings, area(site.points))), ...(none.length ? [row('In no site', none, null)] : []),
      { ...row('Total' + plus, opt.buildings, sa), k: 'tot' }] });
  }
  return out;
}

// All that the page shows. context: with the terrain, the neighbours and the trees; near: the neighbours as the model
// extent leaves them; inside(p): is a point within that extent; when: the date
export function webData(opt, { context = true, near = opt.project.context || [], inside = () => true, when = new Date() } = {}) {
  const p = opt.project, rules = p.rules, tops = new Map(opt.buildings.flatMap(b => { const m = topStoreys(b); return b.tiers.map(t => [t.id, { bid: b.id, from: m.get(t.id) - t.storeys }]); }));
  const vols = volumes(opt).map(v => { const { bid, from } = tops.get(v.tier); return { ...v, bid, span: v.levels || levelName(from) + (v.storeys > 1 ? ` to ${levelName(from + v.storeys - 1)}` : '') }; });
  const sites = p.sites || [], [x0, y0, x1, y1] = bounds([...opt.buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points)), ...sites.flatMap(s => s.points)]);
  const o = [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)], xy = q => [r3(q[0] - o[0]), r3(q[1] - o[1])], g0 = groundOf(p), t = context ? p.terrain : null;
  const by = [x0 - AROUND, y0 - AROUND, x1 + AROUND, y1 + AROUND], close = q => q[0] >= by[0] && q[0] <= by[2] && q[1] >= by[1] && q[1] <= by[3];
  const F = figures(opt.buildings, rules), sa = sites.reduce((s, q) => s + area(q.points), 0), rate = v => `${nf.format(v * 100)}%`, R = rules.rates;

  const D = {
    name: opt.name, project: p.name || '', job: p.job || '', client: p.client || '',
    date: when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), day: `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`,
    homes: rules.homeSizes, uses: USES.map(({ id, name, colour }) => ({ id, name, colour })),
    volumes: vols.map(v => ({ id: v.id, b: v.building, use: v.use, levels: v.span, storeys: v.storeys, z0: r3(v.z0), z1: r3(v.z1), first: r3(v.first), typical: v.typical, area: r2(v.area), gea: r2(v.gea), gia: r2(v.gia), nia: r2(v.nia), homes: v.homes.map(r2), polys: v.polys.map(q => q.map(r => r.map(xy))) })),
    bases: bases(opt).map(v => ({ b: v.building, use: v.use, z0: r3(v.z0), z1: r3(v.z1), polys: v.polys.map(q => q.map(r => r.map(xy))) })),
    sites: sites.map(s => ({ name: s.name, line: s.points.map(q => [...xy(q), 0]) })),
    views: (opt.views || []).map(v => ({ name: v.name, kind: v.kind, pos: [...xy(v.pos), r3(v.pos[2])], tgt: [...xy(v.tgt), r3(v.tgt[2])], half: v.half, zoom: v.zoom })),
    figures: [...F.homes.map(h => [`Homes at ${nf.format(h.m2)} m² NIA`, h.n, 0, '']), ['Total GEA', F.total.gea, 0, 'm²'], ['Total GIA', F.total.gia, 0, 'm²'], ['Total NIA', F.total.nia, 0, 'm²'],
      ...(F.byUse.parking.gea > 0.5 ? [['Parking GEA, not in the total', F.byUse.parking.gea, 0, 'm²']] : []), ['Footprint', F.footprint, 0, 'm²'],
      ...(sa ? [[sites.length > 1 ? `Site area, ${sites.length} sites` : 'Site area', sa, 0, 'm²'], ['Site coverage', F.footprint / sa * 100, 0, '%'], ['Plot ratio (GEA ÷ site)', F.total.gea / sa, 2, '']] : [])],
    tables: tablesOf(opt, vols),
    notes: ['Early-stage massing study: areas and homes are estimates.',
      `GEA is the outline drawn times the storeys. GIA is ${rate(R.gia)} of it. NIA is ${rate(R.niaResidential)} for residential (${rate(R.niaResidentialGround)} on the ground floor) and ${rate(R.niaOther)} for other uses. Homes = residential NIA ÷ average home.`],
    warn: '', context: null,
  };
  if (sites.length > 1) D.notes.push('Each building counts in the site under most of its footprint.');
  const n = overlaps(opt.buildings).length;
  if (n) D.warn = `${n === 1 ? 'Two buildings overlap' : `${n} pairs of buildings overlap`}: that area is counted twice.`;
  if (!context) return D;

  const C = D.context = { buildings: near.filter(c => c.points.some(close)).map(c => ({ p: c.points.map(xy), z0: r2(footOf(c)), z1: r2((c.base || 0) + c.h) })), trees: (p.trees || []).filter(q => close(q.p) && inside(q.p)).map(q => [...xy(q.p).map(r2), r2(q.aod - g0), r2(q.h), r2(q.r)]), terrain: null };
  if (t) { // the part of the grid near the scheme, with one point in k
    const lim = (a, b, s, m) => [Math.max(0, Math.floor((a - s) / t.step)), Math.min(m - 1, Math.ceil((b - s) / t.step))], [i0, i1] = lim(by[0], by[2], t.x0, t.nx), [j0, j1] = lim(by[1], by[3], t.y0, t.ny), k = Math.max(1, Math.ceil(Math.max(i1 - i0, j1 - j0) / SIDE)), z = [];
    const nx = Math.floor((i1 - i0) / k) + 1, ny = Math.floor((j1 - j0) / k) + 1;
    if (nx > 1 && ny > 1) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = i0 + i * k, b = j0 + j * k, v = t.z[b * t.nx + a]; z.push(v === null || !inside([t.x0 + a * t.step, t.y0 + b * t.step]) ? null : r2(t.base + v / 10 - g0)); }
      C.terrain = { p: xy([t.x0 + i0 * t.step, t.y0 + j0 * t.step]), step: t.step * k, nx, ny, z };
      // the site boundaries, on the ground as the page draws it
      const drawn = { x0: t.x0 + i0 * t.step, y0: t.y0 + j0 * t.step, step: t.step * k, nx, ny, base: 0, z: z.map(v => (v === null ? null : v * 10)) }, flat = (e, n) => (meshAt(t, e, n) ?? g0) - g0;
      sites.forEach((s, i) => { D.sites[i].line = s.points.flatMap((a, m) => layLine(drawn, 0, a, s.points[(m + 1) % s.points.length], 0.05, flat).map(([q]) => [...xy(q), r2(q[2])])); });
    }
  }
  if (!C.buildings.length && !C.trees.length && !C.terrain) { D.context = null; return D; }
  D.notes.push(`Context up to ${AROUND} m from the scheme, for orientation only. ${sourcesOf(p).map(s => `${s.what}: ${s.name}, ${s.by}`).join('. ')}.`);
  D.sources = sourcesOf(p).map(s => [s.what, s.name, s.by, s.acc]);
  return D;
}

// The page as text, from web/page.html and lib/three.web.js. What people typed can hold anything: "<" is written so that it
// cannot end the script, and the page puts it on screen as text
export const webPage = (page, three, D) => page.replace('/*THREE*/', () => three).replace('/*DATA*/null', () => JSON.stringify(D).replace(/</g, '\\u003c'));
