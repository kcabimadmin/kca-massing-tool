// Land Registry parcels (HMLR INSPIRE Index Polygons: the position and indicative extent of each registered
// title) for an area, fetched from planning.data.gov.uk, MHCLG's open API (dataset title-boundary: no key, Open
// Government Licence, refreshed monthly). It gives WGS84, rounded to 6 decimals and simplified to about 0.5 m,
// made from the Land Registry's National Grid with OSTN15; bng.js turns it back the same way. They come in as an
// underlay of their own. Kept apart from the page so it can be tested.
import { toBng, fromBng } from './bng.js';

export const API = 'https://www.planning.data.gov.uk/entity.geojson';
export const LAYER = 'HMLR parcels', NAME = 'HMLR parcels';
export const MOST_KM2 = 6; // the most fetched at once: about 15,000 parcels in a dense part of London
export const CREDIT = 'Contains HM Land Registry data © Crown copyright and database right 2026, and Ordnance Survey data © Crown copyright and database right 2026, OS 100026316. Open Government Licence v3.0.';
const PAGE = 500; // the API gives at most 500 for an area, with no next page

// A box [x0, y0, x1, y1] in National Grid as a WKT polygon in longitude, latitude
export function wkt([x0, y0, x1, y1]) {
  const ring = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([e, n]) => { const [la, lo] = fromBng(e, n); return `${lo.toFixed(6)} ${la.toFixed(6)}`; });
  return `POLYGON((${ring.join(',')}))`;
}
export const url = box => `${API}?dataset=title-boundary&geometry=${encodeURIComponent(wkt(box))}&geometry_relation=intersects&limit=${PAGE}`;

// The rings of a GeoJSON Polygon or MultiPolygon in National Grid, the outer one first in each polygon
export function rings(g) {
  const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map(p => p.map(r => {
    const q = r.map(([lo, la]) => toBng(la, lo));
    if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
    return q;
  }).filter(r => r.length > 2)).filter(p => p.length);
}

// The parcels that touch a box: { parcels: [{ id, polys: [[outer, ...holes], ...] }], calls }. The box is cut in
// four, again and again, wherever the API gives a full page. get: fetch, or a stand-in in the tests;
// progress(n, calls) as it goes.
export async function fetchParcels(box, { get = (u, o) => fetch(u, o), signal, progress } = {}) {
  const seen = new Map(), todo = [box];
  let calls = 0, fail = null;
  const one = async b => {
    let r;
    try { r = await get(url(b), { signal }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('planning.data.gov.uk could not be reached. Check the internet connection and try again.'); }
    if (!r.ok) throw new Error(`planning.data.gov.uk answered ${r.status}${r.status === 429 ? ' (too many requests): wait a minute and try again' : r.status >= 500 ? ': the service may be down, try again later' : ''}.`);
    const j = await r.json(), f = j.features || [];
    calls++;
    for (const x of f) {
      const id = String(x.properties?.reference || x.properties?.entity || '');
      if (id && !seen.has(id)) { const polys = rings(x.geometry); if (polys.length) seen.set(id, { id, polys }); }
    }
    if (f.length >= PAGE && b[2] - b[0] > 30) { // full: more there than it gave
      const mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2;
      todo.push([b[0], b[1], mx, my], [mx, b[1], b[2], my], [b[0], my, mx, b[3]], [mx, my, b[2], b[3]]);
    }
    progress?.(seen.size, calls);
  };
  const worker = async () => { while (todo.length && !fail) { try { await one(todo.shift()); } catch (e) { fail = fail || e; } } };
  // four at a time, a polite pace for an open service
  while (todo.length && !fail) await Promise.all([worker(), worker(), worker(), worker()]);
  if (fail) throw fail;
  return { parcels: [...seen.values()], calls };
}

// Line work for an underlay (as dxf.js gives), one closed line per ring; colour as 0xrrggbb
export function lines(parcels, colour = 0xb4532a) {
  const segs = [], segEnt = [], entClosed = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, ent = 0;
  for (const p of parcels) for (const poly of p.polys) for (const r of poly) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      segs.push(a[0], a[1], b[0], b[1]); segEnt.push(ent);
      x0 = Math.min(x0, a[0]); y0 = Math.min(y0, a[1]); x1 = Math.max(x1, a[0]); y1 = Math.max(y1, a[1]);
    }
    entClosed.push(true); ent++;
  }
  const n = segs.length / 4;
  return {
    units: 6, layers: [{ name: LAYER, on: true, count: n, colour }], ignored: {}, texts: [],
    segs: Float64Array.from(segs), segLayer: new Uint16Array(n), segColour: new Uint32Array(n).fill(colour),
    segEnt: Uint32Array.from(segEnt), entClosed, entElev: new Float64Array(ent), box: n ? [x0, y0, x1, y1] : [0, 0, 0, 0],
  };
}

const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const area = r => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s) / 2; };
// The parcel under p: the outer ring of the smallest one it is in (not in a hole), or null
export function parcelAt(parcels, p) {
  let best = null, ba = Infinity;
  for (const x of parcels) for (const [outer, ...holes] of x.polys) {
    if (!inRing(p, outer) || holes.some(h => inRing(p, h))) continue;
    const a = area(outer);
    if (a < ba) { ba = a; best = { id: x.id, points: outer.map(q => [...q]), area: a }; }
  }
  return best;
}
