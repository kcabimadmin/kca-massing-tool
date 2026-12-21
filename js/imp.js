// Import from a DXF (Max, 16 and 17/12/2026). A DXF drawn to the KCA layers (docs/dxf.html) gives buildings,
// the site boundary, no-build areas and courtyards; every other layer comes in as context (an underlay).
// The file is read once, not linked.
//   KCA_SITE_BOUNDARY     the site boundaries, a closed outline each; a text inside one, on the layer, names it
//   KCA_NO_BUILD          no-build (restricted) areas
//   KCA_COURTYARD         courtyards, cut from the volume they are in
//   KCA_MASS_<Use>        a volume, with the use named in full as in the tool: KCA_MASS_Residential, ...
//                         Storeys counted from the ground: a number inside it, on its layer ("8", "8 storeys",
//                         "G+7"), or else the polyline's elevation read as the height of its roof in mm.
//                         One drawn inside another stands on it. Any other text inside it names the building.
// Case does not matter, and -, _ or a space can part the words. The first scheme (KCA-SITE, KCA-NOBUILD,
// KCA-COURT, KCA-RES-08) is still read, so files drawn to it keep working.
// Small faults are put right and listed (fixed); the rest are listed and left out (warn). Each item has a box,
// in real metres, to zoom to. Nothing here needs the page, so it can be tested.
import { dist, area, bounds, clean, outlineOk, pathOk, within, inside, overlap, TOL } from './geom.js';
import { newBuilding, newTier, zoneId, USES, defaultRules } from './model.js';
import { newSite } from './site.js';

export const JOIN = 0.1; // ends up to 100 mm apart are joined without asking
export const SQUARE = 1; // sides within 1° of square to the longest side are squared...
export const MOVE = 0.05; // ...if no corner moves more than 50 mm
export const USE = { RES: 'residential', RESI: 'residential', RET: 'retail', RTL: 'retail', COM: 'commercial', CMY: 'community', CMTY: 'community', PRK: 'parking', PARK: 'parking' };
const word = s => String(s).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
// The layer of each use, as in the tool's list of uses: KCA_MASS_RESIDENTIAL, KCA_MASS_COMMERCIAL_LIGHT_INDUSTRIAL...
// The first word alone also works (KCA_MASS_COMMERCIAL), as CAD layer names cannot hold a slash.
const MASS = new Map(USES.flatMap(u => [[word(u.name), u.id], [word(u.name).split('_')[0], u.id]]));
export const massLayer = u => 'KCA_MASS_' + word(u.name).split('_')[0]; // the short name, as in the sample plan
export const LAYERS = ['KCA_SITE_BOUNDARY', 'KCA_NO_BUILD', 'KCA_COURTYARD', ...USES.map(massLayer)];
const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000));

// What a layer is for: { kind: 'site' | 'nobuild' | 'court' | 'mass', use, storeys }, 'bad' for a KCA layer
// the tool does not know, or null for any other layer. storeys only in the first scheme (KCA-RES-08).
export function layerKind(name) {
  const s = String(name).trim().toUpperCase().replace(/[-\s]+/g, '_');
  if (!/^KCA_/.test(s)) return null;
  if (/^KCA_+SITE(_BOUNDARY)?$/.test(s)) return { kind: 'site' }; // KCA-SITE-BOUNDARY: as the tool's own DXF export
  if (/^KCA_+(NO_?BUILD|RESTRICTED)$/.test(s)) return { kind: 'nobuild' };
  if (/^KCA_+(MASSING_.*|ORIGIN)$/.test(s)) return { kind: 'skip' }; // the rest of that export: no storeys to read
  if (/^KCA_+COURT(YARD)?$/.test(s)) return { kind: 'court' };
  if (/^KCA_+LEGEND$/.test(s)) return { kind: 'legend' }; // a frame: what is inside it is an example, not read
  const k = /^KCA_+MASS_+(.+)$/.exec(s);
  if (k) return MASS.has(word(k[1])) ? { kind: 'mass', use: MASS.get(word(k[1])) } : { kind: 'bad' };
  const m = /^KCA_+([A-Z]+)_+(\d{1,3})$/.exec(s);
  if (m && USE[m[1]] && +m[2] >= 1 && +m[2] <= 200) return { kind: 'mass', use: USE[m[1]], storeys: +m[2] };
  return { kind: 'bad' };
}

// Storeys written in a text: "8", "8 storeys", "8 st", "8F", "L8", "G+7" (ground and 7 above). null if it is not one.
export function storeysIn(s) {
  const t = String(s).trim();
  let m = /^G\s*\+\s*(\d{1,3})$/i.exec(t);
  if (m) return +m[1] + 1;
  m = /^(?:L\s*)?(\d{1,3})\s*(?:st|sty|storeys?|stories|floors?|levels?|f|l)?\.?$/i.exec(t);
  return m && +m[1] >= 1 && +m[1] <= 200 ? +m[1] : null;
}
// The height of a roof above the ground into storeys, with the floor heights of the option
export function storeysOfHeight(h, fh) {
  const n = h <= fh.ground ? 1 : 1 + Math.round((h - fh.ground) / fh.typical);
  return { n: Math.max(1, Math.min(200, n)), exact: Math.abs(fh.ground + (n - 1) * fh.typical - h) < 0.01 };
}

// The lines of each entity on the layers wanted, as point lists: { l, pts, closed, elev }
function entities(u, want) {
  const by = new Map(), s = u.segs;
  for (let i = 0; i < u.segLayer.length; i++) {
    if (!want.has(u.segLayer[i])) continue;
    const e = u.segEnt ? u.segEnt[i] : i, a = [s[i * 4], s[i * 4 + 1]], b = [s[i * 4 + 2], s[i * 4 + 3]];
    let q = by.get(e);
    if (!q) by.set(e, q = { l: u.segLayer[i], pts: [a], closed: !!u.entClosed?.[e], elev: u.entElev?.[e] || 0 });
    if (dist(q.pts[q.pts.length - 1], a) > TOL) q.pts.push(a); // a break inside one entity: rare, kept as it is
    q.pts.push(b);
  }
  return [...by.values()];
}

const pad = (b, k = 0.15, min = 8) => { const r = Math.max(b[2] - b[0], b[3] - b[1], min) * k + min / 2; return [b[0] - r, b[1] - r, b[2] + r, b[3] + r]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
// Where two ends with a gap between them meet: the corner the two lines make if it is close by, else half way.
// pa -> a is the line arriving at the gap, b -> pb the line leaving it.
function meet(pa, a, b, pb) {
  if (dist(a, b) <= TOL) return a;
  const u = [a[0] - pa[0], a[1] - pa[1]], v = [pb[0] - b[0], pb[1] - b[1]], c = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(c) > 1e-9 * Math.hypot(...u) * Math.hypot(...v)) {
    const s = ((b[0] - pa[0]) * v[1] - (b[1] - pa[1]) * v[0]) / c, q = [pa[0] + u[0] * s, pa[1] + u[1] * s];
    if (dist(q, a) <= 2 * JOIN && dist(q, b) <= 2 * JOIN) return q;
  }
  return mid(a, b);
}
const item = (text, pts) => ({ text, pts, box: pad(bounds(pts)) });

// Open pieces of one layer into closed outlines: ends are joined up to JOIN apart, the nearest first
function chain(open, fixed, warn, lname) {
  const rings = [], left = open.map(p => p.pts.slice());
  while (left.length) {
    let p = left.pop(), most = 0;
    for (let turn = 0; turn < 2; turn++) {
      for (;;) {
        const e = p[p.length - 1];
        let best = null;
        if (p.length > 2) best = { d: dist(e, p[0]), self: true };
        left.forEach((q, k) => {
          for (const rev of [false, true]) { const d = dist(e, rev ? q[q.length - 1] : q[0]); if (d <= JOIN && (!best || d < best.d)) best = { d, k, rev }; }
        });
        if (!best || best.d > JOIN) break;
        most = Math.max(most, best.d);
        if (best.self) { p[0] = meet(p[p.length - 2], e, p[0], p[1]); p.pop(); p.closed = true; break; }
        const q = left.splice(best.k, 1)[0];
        if (best.rev) q.reverse();
        p[p.length - 1] = meet(p[p.length - 2], e, q[0], q[1]);
        p = p.concat(q.slice(1));
      }
      if (p.closed) break;
      p = p.reverse();
    }
    if (p.closed) {
      if (most > TOL) fixed.push(item(`${lname}: a gap of ${fmtMm(most)} mm was closed.`, p));
      rings.push(p);
    } else {
      const g = dist(p[0], p[p.length - 1]);
      warn.push(item(`${lname}: a line is not closed, its ends are ${fmtMm(g)} mm apart. Left out.`, [p[0], p[p.length - 1]]));
    }
  }
  return rings;
}

// Sides within SQUARE degrees of square to the longest side are made square, if no corner moves more than MOVE.
// Returns { points, n (sides squared), move (metres) } or null when nothing needs doing or it cannot be done.
export function squareUp(p, deg = SQUARE, most = MOVE) {
  const n = p.length, lim = deg * Math.PI / 180, Q = Math.PI / 2;
  // The direction to square to: the one the most length of sides already keeps, square or along
  const sides = p.map((a, i) => { const b = p[(i + 1) % n]; return { t: Math.atan2(b[1] - a[1], b[0] - a[0]), d: dist(a, b) }; });
  const off = (t, ax) => { let d = (((t - ax) % Q) + Q) % Q; return d > Q / 2 ? d - Q : d; };
  let ax = 0, L = -1;
  for (const s of sides) { const w = sides.reduce((x, o) => x + (Math.abs(off(o.t, s.t)) < 1e-7 ? o.d : 0), 0); if (w > L + 1e-9) { L = w; ax = s.t; } }
  let k = 0;
  const lines = p.map((a, i) => {
    const b = p[(i + 1) % n], t = sides[i].t, d = off(t, ax);
    if (Math.abs(d) > 1e-7 && Math.abs(d) < lim) { k++; const v = t - d; return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], u: [Math.cos(v), Math.sin(v)] }; }
    return { m: a, u: [Math.cos(t), Math.sin(t)] };
  });
  if (!k) return null;
  const q = p.map((v, i) => {
    const A = lines[(i + n - 1) % n], B = lines[i], c = A.u[0] * B.u[1] - A.u[1] * B.u[0];
    if (Math.abs(c) < 1e-9) return [v[0], v[1]];
    const s = ((B.m[0] - A.m[0]) * B.u[1] - (B.m[1] - A.m[1]) * B.u[0]) / c;
    return [A.m[0] + A.u[0] * s, A.m[1] + A.u[1] * s];
  });
  const move = Math.max(...q.map((v, i) => dist(v, p[i])));
  return move <= most && outlineOk(q) ? { points: q, n: k, move } : null;
}

// One closed outline tidied: repeated points dropped, nearly square sides squared. null if it cannot be used.
function tidy(p, fixed, warn, lname) {
  const twice = p.filter((v, i) => dist(v, p[(i + 1) % p.length]) < TOL).length;
  let q = p.length > 3 ? clean(p) : p;
  if (twice) fixed.push(item(`${lname}: ${twice} repeated point${twice > 1 ? 's were' : ' was'} removed.`, q));
  if (q.length >= 3 && !pathOk(q, true)) { warn.push(item(`${lname}: an outline crosses itself. Left out.`, q)); return null; }
  if (q.length < 3 || area(q) < 1) { warn.push(item(`${lname}: an outline is smaller than 1 m². Left out.`, p)); return null; }
  if (!outlineOk(q)) { warn.push(item(`${lname}: an outline crosses itself. Left out.`, q)); return null; }
  const s = squareUp(q);
  if (s) { fixed.push(item(`${lname}: ${s.n} side${s.n > 1 ? 's were' : ' was'} squared, moving corners up to ${fmtMm(s.move)} mm.`, s.points)); q = s.points; }
  return q;
}

// Reads the KCA layers of an underlay (coordinates in metres). opt: the option it goes into, for building names.
// Returns { buildings, site, restricted, fixed, warn, found } (found: how many KCA layers have lines)
export function readPlan(u, opt) {
  const kinds = new Map(), fixed = [], warn = [];
  u.layers.forEach((l, i) => { const k = layerKind(l.name); if (k && k.kind !== 'skip' && l.count) kinds.set(i, k); });
  // The legend: closed outlines on KCA_LEGEND. Anything wholly inside one is an example drawn on the real layers,
  // so people can match its properties, and is not read.
  const legend = [...kinds].filter(([, k]) => k.kind === 'legend').map(([i]) => i);
  const frames = legend.length ? entities(u, new Set(legend)).filter(e => e.closed || (e.pts.length > 3 && dist(e.pts[0], e.pts[e.pts.length - 1]) <= TOL)).map(e => e.pts) : [];
  const shown = p => !frames.some(f => inside(p, f)); // not in the legend
  for (const i of legend) kinds.delete(i);
  const out = { buildings: [], sites: [], restricted: [], fixed, warn, found: 0 };
  if (!kinds.size) return out;
  for (const [i, k] of kinds) if (k.kind === 'bad') {
    const pts = [...entities(u, new Set([i])).flatMap(e => e.pts), ...u.texts.filter(t => t.l === i).map(t => [t.x, t.y])];
    if (pts.length) warn.push(item(`Layer ${u.layers[i].name} is not one the tool reads (see the guide). Left out.`, pts));
  }
  const ents = entities(u, new Set([...kinds].filter(([, k]) => k.kind !== 'bad').map(([i]) => i))).filter(e => e.pts.some(shown));
  out.found = new Set(ents.map(e => e.l)).size + [...kinds.values()].filter(k => k.kind === 'bad').length; // KCA layers with lines outside the legend
  const rings = []; // { l, k, points }
  for (const [l, k] of kinds) {
    if (k.kind === 'bad') continue;
    const name = u.layers[l].name, mine = ents.filter(e => e.l === l), open = [];
    for (const e of mine) {
      const shut = e.pts.length > 2 && dist(e.pts[0], e.pts[e.pts.length - 1]) <= TOL;
      if (e.closed || shut) rings.push({ l, k, name, raw: shut ? e.pts.slice(0, -1) : e.pts, elev: e.elev });
      else open.push(e);
    }
    for (const p of chain(open, fixed, warn, name)) rings.push({ l, k, name, raw: p, elev: 0 });
  }
  for (const r of rings) r.points = tidy(r.raw, fixed, warn, r.name);
  const good = rings.filter(r => r.points);

  // Texts inside a volume, on its layer: each goes to the smallest outline that holds it. A number gives the
  // storeys, anything else the name of the building.
  const vols = good.filter(r => r.k.kind === 'mass');
  for (const r of vols) { r.says = []; r.names = []; }
  for (const t of u.texts) {
    if (!t.s.trim() || !shown([t.x, t.y])) continue;
    const r = vols.filter(v => v.l === t.l && inside([t.x, t.y], v.points)).sort((a, b) => area(a.points) - area(b.points))[0];
    if (!r) continue;
    const n = storeysIn(t.s);
    if (n) r.says.push(n); else r.names.push(t.s.trim());
  }
  const fh = opt.project?.rules?.floorHeights || defaultRules().floorHeights;
  for (const r of vols) {
    if (r.k.storeys) continue; // the first scheme: in the layer name
    const says = [...new Set(r.says)];
    if (says.length > 1) { warn.push(item(`${r.name}: two storey numbers in one outline (${says.join(' and ')}). Left out.`, r.points)); r.points = null; continue; }
    if (says.length) { r.storeys = says[0]; continue; }
    if (r.elev > 0.5) {
      const s = storeysOfHeight(r.elev, fh);
      r.storeys = s.n;
      if (!s.exact) fixed.push(item(`${r.name}: an elevation of ${fmtMm(r.elev)} mm was read as ${s.n} storey${s.n > 1 ? 's' : ''} (${fmtMm(fh.ground)} mm ground floor, then ${fmtMm(fh.typical)} mm).`, r.points));
      continue;
    }
    warn.push(item(`${r.name}: an outline with no storeys. Put a number inside it on the same layer, such as 8, or give the polyline an elevation. Left out.`, r.points));
    r.points = null;
  }
  for (const r of vols) if (r.points) r.k = { ...r.k, storeys: r.k.storeys || r.storeys };
  const ok = good.filter(r => r.points);

  // Site boundaries: each closed outline is a site, from west to east (Site A, B...) unless a text inside names it.
  // One that overlaps a larger one is left out.
  const sites = ok.filter(r => r.k.kind === 'site').sort((a, b) => area(b.points) - area(a.points)), kept = [];
  for (const r of sites) {
    if (kept.some(q => overlap(q.points, r.points))) { warn.push(item(`${r.name}: a site boundary that overlaps a larger one. Left out.`, r.points)); continue; }
    r.label = u.texts.find(t => t.l === r.l && t.s.trim() && shown([t.x, t.y]) && inside([t.x, t.y], r.points))?.s.trim().slice(0, 80);
    kept.push(r);
  }
  kept.sort((a, b) => bounds(a.points)[0] - bounds(b.points)[0]);
  for (const r of kept) { const s = newSite(r.points, out.sites); if (r.label && !out.sites.some(q => q.name === r.label)) s.name = r.label; out.sites.push(s); }

  // No-build areas
  let seq = 0;
  ok.filter(r => r.k.kind === 'nobuild').forEach((r, i) => out.restricted.push({ id: 'r' + Date.now().toString(36) + (seq++).toString(36), name: `No-build area ${i + 1}`, type: 'drawn', points: r.points }));

  // Volumes: the largest first, so one drawn inside another can stand on it
  const masses = ok.filter(r => r.k.kind === 'mass').sort((a, b) => area(b.points) - area(a.points));
  const placed = []; // { r, b, t, top }
  const names = { buildings: [...opt.buildings] };
  for (const r of masses) {
    const host = placed.filter(p => within(r.points, p.r.points)).sort((a, b) => area(a.r.points) - area(b.r.points))[0];
    if (!host) {
      const b = newBuilding(names, r.points, r.k.storeys, r.k.use);
      names.buildings.push(b); out.buildings.push(b);
      placed.push({ r, b, t: b.tiers[0], top: r.k.storeys });
      continue;
    }
    const n = r.k.storeys - host.top;
    if (n < 1) { warn.push(item(`${r.name}: an outline inside a ${host.top}-storey volume (${host.r.name}) has to be taller than it. Left out.`, r.points)); continue; }
    const sib = placed.find(p => p.t.on === host.t.id && p.b === host.b && !within(r.points, p.r.points) && overlap(r.points, p.r.points));
    if (sib) { warn.push(item(`${r.name}: this outline overlaps another one standing on the same volume. Left out.`, r.points)); continue; }
    const t = newTier(r.points, n, r.k.use, host.t.id);
    host.b.tiers.push(t);
    placed.push({ r, b: host.b, t, top: r.k.storeys });
  }
  // Names from a text inside the building, on the layer of its base volume, or else of a volume on it
  const taken = new Set(opt.buildings.map(b => b.name)), roots = placed.filter(p => !p.t.on), rest = [];
  for (const p of roots) {
    const s = [p, ...placed.filter(q => q.b === p.b && q !== p)].flatMap(q => q.r.names)[0]?.slice(0, 40);
    if (s && !taken.has(s)) { p.b.name = s; taken.add(s); } else rest.push(p);
  }
  let k = 1;
  for (const p of rest) { // then B01, B02... as when drawn
    while (taken.has('B' + String(k).padStart(2, '0'))) k++;
    p.b.name = 'B' + String(k).padStart(2, '0'); taken.add(p.b.name);
  }
  // Courtyards: into the smallest volume that holds them
  for (const r of ok.filter(r => r.k.kind === 'court')) {
    const p = placed.filter(q => within(r.points, q.r.points)).sort((a, b) => area(a.r.points) - area(b.r.points))[0];
    if (!p) { warn.push(item(`${r.name}: a courtyard is not inside any volume. Left out.`, r.points)); continue; }
    p.t.courts = [...(p.t.courts || []), { id: zoneId(), points: r.points }];
  }
  return out;
}
