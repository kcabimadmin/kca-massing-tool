// Masses from a CAD plan (Max, 16/12/2026). A DXF drawn to the KCA layers (docs/KCA-DXF-guide.md) gives
// buildings, the site boundary, no-build areas and courtyards; everything else stays an underlay.
//   KCA-SITE      the site boundary, one closed outline
//   KCA-NOBUILD   no-build areas
//   KCA-COURT     courtyards, cut from the volume they are in
//   KCA-RES-08    a volume: use (RES, RET, COM, CMY, PRK) and storeys counted from the ground.
//                 One drawn inside another stands on it. A text inside it, on its layer, names the building.
// Small faults are put right and listed (fixed); the rest are listed and left out (warn). Each item has a box,
// in real metres, to zoom to. Nothing here needs the page, so it can be tested.
import { dist, area, bounds, clean, outlineOk, pathOk, within, inside, overlap, TOL } from './geom.js';
import { newBuilding, newTier, zoneId } from './model.js';

export const JOIN = 0.1; // ends up to 100 mm apart are joined without asking
export const SQUARE = 1; // sides within 1Â° of square to the longest side are squared...
export const MOVE = 0.05; // ...if no corner moves more than 50 mm
export const USE = { RES: 'residential', RESI: 'residential', RET: 'retail', RTL: 'retail', COM: 'commercial', CMY: 'community', CMTY: 'community', PRK: 'parking', PARK: 'parking' };
const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fmtMm = m => mm.format(Math.round(m * 1000));

// What a layer is for: { kind: 'site' | 'nobuild' | 'court' | 'mass', use, storeys }, 'bad' for a KCA layer
// the tool does not know, or null for any other layer
export function layerKind(name) {
  const s = String(name).trim().toUpperCase();
  if (!/^KCA[-_ ]/.test(s)) return null;
  if (/^KCA[-_ ]+SITE([-_ ]BOUNDARY)?$/.test(s)) return { kind: 'site' }; // KCA-SITE-BOUNDARY: as the tool's own DXF export
  if (/^KCA[-_ ]+(NO[-_ ]?BUILD|RESTRICTED)$/.test(s)) return { kind: 'nobuild' };
  if (/^KCA[-_ ]+(MASSING[-_ ].*|ORIGIN)$/.test(s)) return { kind: 'skip' }; // the rest of that export: no storeys to read
  if (/^KCA[-_ ]+COURT(YARD)?$/.test(s)) return { kind: 'court' };
  const m = /^KCA[-_ ]+([A-Z]+)[-_ ]+(\d{1,3})$/.exec(s);
  if (m && USE[m[1]] && +m[2] >= 1 && +m[2] <= 200) return { kind: 'mass', use: USE[m[1]], storeys: +m[2] };
  return { kind: 'bad' };
}

// The lines of each entity on the layers wanted, as point lists: { l, pts, closed }
function entities(u, want) {
  const by = new Map(), s = u.segs;
  for (let i = 0; i < u.segLayer.length; i++) {
    if (!want.has(u.segLayer[i])) continue;
    const e = u.segEnt ? u.segEnt[i] : i, a = [s[i * 4], s[i * 4 + 1]], b = [s[i * 4 + 2], s[i * 4 + 3]];
    let q = by.get(e);
    if (!q) by.set(e, q = { l: u.segLayer[i], pts: [a], closed: !!u.entClosed?.[e] });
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
  if (q.length < 3 || area(q) < 1) { warn.push(item(`${lname}: an outline is smaller than 1 mÂ². Left out.`, p)); return null; }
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
  const out = { buildings: [], site: null, restricted: [], fixed, warn, found: kinds.size };
  if (!kinds.size) return out;
  for (const [i, k] of kinds) if (k.kind === 'bad') {
    const pts = [...entities(u, new Set([i])).flatMap(e => e.pts), ...u.texts.filter(t => t.l === i).map(t => [t.x, t.y])];
    if (pts.length) warn.push(item(`Layer ${u.layers[i].name} is not one the tool reads (see the guide). Left out.`, pts));
  }
  const ents = entities(u, new Set([...kinds].filter(([, k]) => k.kind !== 'bad').map(([i]) => i)));
  const rings = []; // { l, k, points }
  for (const [l, k] of kinds) {
    if (k.kind === 'bad') continue;
    const name = u.layers[l].name, mine = ents.filter(e => e.l === l), open = [];
    for (const e of mine) {
      const shut = e.pts.length > 2 && dist(e.pts[0], e.pts[e.pts.length - 1]) <= TOL;
      if (e.closed || shut) rings.push({ l, k, name, raw: shut ? e.pts.slice(0, -1) : e.pts });
      else open.push(e);
    }
    for (const p of chain(open, fixed, warn, name)) rings.push({ l, k, name, raw: p });
  }
  for (const r of rings) r.points = tidy(r.raw, fixed, warn, r.name);
  const good = rings.filter(r => r.points);

  // Site boundary: the largest outline
  const sites = good.filter(r => r.k.kind === 'site').sort((a, b) => area(b.points) - area(a.points));
  if (sites.length) out.site = { points: sites[0].points };
  for (const r of sites.slice(1)) warn.push(item(`${r.name}: there is more than one site boundary. The largest was used; this one was left out.`, r.points));

  // No-build areas
  let seq = 0;
  good.filter(r => r.k.kind === 'nobuild').forEach((r, i) => out.restricted.push({ id: 'r' + Date.now().toString(36) + (seq++).toString(36), name: `No-build area ${i + 1}`, type: 'drawn', points: r.points }));

  // Volumes: the largest first, so one drawn inside another can stand on it
  const masses = good.filter(r => r.k.kind === 'mass').sort((a, b) => area(b.points) - area(a.points));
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
  // Names from a text inside the building, on the layer of its base volume
  const taken = new Set(opt.buildings.map(b => b.name)), roots = placed.filter(p => !p.t.on), rest = [];
  for (const p of roots) {
    const t = u.texts.find(x => x.l === p.r.l && inside([x.x, x.y], p.r.points) && x.s.trim());
    const s = t?.s.trim().slice(0, 40);
    if (s && !taken.has(s)) { p.b.name = s; taken.add(s); } else rest.push(p);
  }
  let k = 1;
  for (const p of rest) { // then B01, B02... as when drawn
    while (taken.has('B' + String(k).padStart(2, '0'))) k++;
    p.b.name = 'B' + String(k).padStart(2, '0'); taken.add(p.b.name);
  }
  // Courtyards: into the smallest volume that holds them
  for (const r of good.filter(r => r.k.kind === 'court')) {
    const p = placed.filter(q => within(r.points, q.r.points)).sort((a, b) => area(a.r.points) - area(b.r.points))[0];
    if (!p) { warn.push(item(`${r.name}: a courtyard is not inside any volume. Left out.`, r.points)); continue; }
    p.t.courts = [...(p.t.courts || []), { id: zoneId(), points: r.points }];
  }
  return out;
}
