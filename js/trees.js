// Real trees round the site, for Add trees: where they stand, how tall and how wide, from two open maps of England
// on environment.data.gov.uk (no key, Open Government Licence, open to calls from other sites):
//   VOM - Environment Agency, LIDAR Vegetation Object Model: the height of the vegetation over 2.5 m, every metre,
//         flown 2016 to 2021. Read from its map service as a picture, whose colours are heights (RAMP): about
//         0.1 m up to 10 m and 2 m above that. Each top in it is a tree.
//   TOW - Forest Research, National Trees Outside Woodland Map V2: the outlines of the crowns (over 3 m tall and
//         5 m²) with their heights. Newer, and it has the small garden trees the other misses, but no woods.
// The trees are those of the VOM, and those of the TOW where the VOM has none. In a group or a wood the count and
// the places are an estimate. Kept apart from the page so it can be tested.
import { fromBng } from './bng.js';

const HOST = 'https://environment.data.gov.uk/spatialdata';
export const MOST_KM2 = 4, MOST = 16000; // the most asked for at once, and kept: more would make 3D slow
export const CREDIT = '© Environment Agency copyright and/or database right 2022. © Forestry Commission copyright. Contains Ordnance Survey data © Crown copyright and database right 2026. Open Government Licence v3.0.';
export const TILE = 1000; // metres, and pixels, a side
const LOW = 2.5; // metres: lower is not in the VOM

// ---------- where to ask ----------
export const vomUrl = ([x0, y0, x1, y1]) => `${HOST}/vegetation-object-model/wms?service=WMS&version=1.3.0&request=GetMap&layers=Vegetation_Object_Model_Elevation_2022&styles=elevation-vom&crs=EPSG:27700&bbox=${x0},${y0},${x1},${y1}&width=${x1 - x0}&height=${y1 - y0}&format=image/png`;
// The TOW has a layer for each region; the boxes (west, south, east, north, degrees) overlap, so all that may have it are asked
const REGIONS = {
  London: [-0.517, 51.278, 0.342, 51.698], South_East: [-1.958, 50.528, 1.509, 52.204], Eastern: [-0.756, 51.417, 1.803, 53.007],
  East_Midlands: [-2.034, 51.957, 0.378, 53.629], West_Midlands: [-3.258, 51.821, -1.156, 53.22], South_West: [-5.874, 49.944, -1.477, 52.112],
  North_West: [-3.667, 52.937, -1.935, 55.191], North_East: [-2.701, 54.446, -0.754, 55.81], Yorkshire_and_Humber: [-2.571, 53.284, 0.193, 54.566],
};
export function regions([x0, y0, x1, y1]) {
  const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => fromBng(...p)), la = c.map(p => p[0]), lo = c.map(p => p[1]);
  return Object.keys(REGIONS).filter(k => { const b = REGIONS[k]; return Math.max(...lo) >= b[0] && Math.min(...lo) <= b[2] && Math.max(...la) >= b[1] && Math.min(...la) <= b[3]; });
}
export const towUrl = (b, region) => `${HOST}/national-trees-outside-woodland-map-v2/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=dataset-bcf02d42-7467-44f2-aa23-43819c9a3526:FR_TOW_V2_${region}&srsName=EPSG:27700&bbox=${b.join(',')},urn:ogc:def:crs:EPSG::27700&propertyName=shape,tow_id,woodland_type,mean_height,max_height&outputFormat=application/json`;

// ---------- the VOM: heights from colours, then a tree for each top ----------
const RAMP = [[0, 255, 255, 255], [1, 253, 255, 125], [5, 48, 201, 34], [10, 29, 145, 66], [62, 0, 115, 77]]; // metres, then r, g, b, straight between them
const TABLE = (() => {
  const t = [];
  for (let k = 0; k + 1 < RAMP.length; k++) { const a = RAMP[k], b = RAMP[k + 1], n = k === 3 ? 60 : 100; for (let i = 0; i < n; i++) { const f = i / n; t.push([a[0] + (b[0] - a[0]) * f, ...[1, 2, 3].map(q => a[q] + (b[q] - a[q]) * f)]); } }
  return t;
})();
// The height of a colour, metres; 0 for none, and for a colour far from the ramp (the service changed its colours)
export function heightOf(r, g, b) {
  let best = 0, d = 300;
  for (const t of TABLE) { const q = (t[1] - r) ** 2 + (t[2] - g) ** 2 + (t[3] - b) ** 2; if (q < d) { d = q; best = t[0]; } }
  return best;
}
// Pixels (RGBA, rows from the north) into a grid { x0, y1, w, h, z } at column cx, row cy
export function paint(grid, px, w, h, cx, cy) {
  const seen = new Map();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4; if (px[k + 3] < 128) continue;
    const key = px[k] << 16 | px[k + 1] << 8 | px[k + 2]; if (key === 0xffffff) continue;
    let v = seen.get(key); if (v === undefined) seen.set(key, v = heightOf(px[k], px[k + 1], px[k + 2]));
    grid.z[(cy + j) * grid.w + cx + i] = v;
  }
}
// The trees of a grid: [{ p, h, r }]
export function tops({ x0, y1, w, h, z }) {
  const at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : z[j * w + i]);
  // smoothed, so one crown has one top; and only where the canopy has some body, not along a cable, a gantry or a wall
  const s = new Float32Array(w * h), list = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (at(i, j) < LOW) continue;
    let n = 0, sum = 0, wt = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const v = at(i + a, j + b); if (v >= LOW) n++; const q = 1 / (1 + a * a + b * b); sum += v * q; wt += q; }
    if (n >= 13) s[j * w + i] = sum / wt;
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = s[j * w + i]; if (!v) continue;
    const R = Math.max(2, Math.min(5, Math.round(1 + v * 0.18))); // taller trees stand further apart
    let top = true, hi = 0;
    for (let b = -R; b <= R && top; b++) for (let a = -R; a <= R; a++) {
      if (a * a + b * b > R * R || (!a && !b) || i + a < 0 || j + b < 0 || i + a >= w || j + b >= h) continue;
      const q = s[(j + b) * w + i + a];
      if (q > v || (q === v && (b < 0 || (b === 0 && a < 0)))) { top = false; break; } // of two the same, the first
    }
    if (!top) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) hi = Math.max(hi, at(i + a, j + b));
    list.push({ i, j, h: hi, n: 0 });
  }
  // the crown: the canopy nearest to each top, as a circle of that area
  const C = 8, cells = new Map(), key = (a, b) => b * 100000 + a;
  list.forEach(t => { const k = key(t.i / C | 0, t.j / C | 0); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); });
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (z[j * w + i] < LOW) continue;
    let best = null, d = 64; // at most 8 m away
    const ci = i / C | 0, cj = j / C | 0;
    for (let b = cj - 1; b <= cj + 1; b++) for (let a = ci - 1; a <= ci + 1; a++) for (const t of cells.get(key(a, b)) || []) { const q = (t.i - i) ** 2 + (t.j - j) ** 2; if (q < d) { d = q; best = t; } }
    if (best) best.n++;
  }
  return list.map(t => ({ p: [x0 + t.i + 0.5, y1 - t.j - 0.5], h: t.h, r: Math.min(Math.max(1, Math.sqrt(t.n / Math.PI)), 1.5 + t.h * 0.35) }));
}

// ---------- the TOW: crowns from outlines ----------
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
// Signed area and centre of a ring, from its first point (National Grid numbers are large)
function centre(r) {
  const o = r[0]; let A = 0, x = 0, y = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = (p[0] - o[0]) * (q[1] - o[1]) - (q[0] - o[0]) * (p[1] - o[1]); A += c; x += (p[0] + q[0] - 2 * o[0]) * c; y += (p[1] + q[1] - 2 * o[1]) * c; }
  return Math.abs(A) < 1e-6 ? { a: 0, p: o } : { a: Math.abs(A) / 2, p: [o[0] + x / (3 * A), o[1] + y / (3 * A)] };
}
// GeoJSON features to outlines: [{ id, lone, mean, max, rings: [outer, ...holes] }]
export function outlines(features) {
  const out = [];
  for (const f of features || []) {
    const g = f.geometry, q = f.properties || {}, polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    const max = +q.max_height || +q.mean_height; if (!(max > 0)) continue;
    polys.forEach((rings, k) => { if (rings?.[0]?.length > 3) out.push({ id: `${q.tow_id || f.id}/${k}`, lone: q.woodland_type === 'Lone Tree', mean: +q.mean_height || max, max, rings }); });
  }
  return out;
}
// The trees of outlines that `taken(p, r)` leaves free: a lone tree is one; a group is filled with crowns of a size
// that goes with its height, always the same for the same outline
export function fill(shapes, taken) {
  const out = [];
  for (const s of shapes) {
    const { a, p } = centre(s.rings[0]); if (!a) continue;
    const r0 = Math.sqrt(a / Math.PI), rg = Math.max(1.5, Math.min(4.5, 1 + s.mean * 0.2));
    if (s.lone || r0 < rg * 1.4) { if (!taken(p, r0)) out.push({ p, h: s.max, r: Math.min(Math.max(1, r0), 1.5 + s.max * 0.35) }); continue; }
    const xs = s.rings[0].map(q => q[0]), ys = s.rings[0].map(q => q[1]), mine = [], x0 = Math.min(...xs), y0 = Math.min(...ys);
    const spots = [];
    for (let y = y0 + 0.5; y < Math.max(...ys); y++) for (let x = x0 + 0.5; x < Math.max(...xs); x++) {
      const q = [x, y]; if (!inRing(q, s.rings[0]) || s.rings.slice(1).some(h => inRing(q, h))) continue;
      spots.push([q, Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1]);
    }
    spots.sort((u, v) => u[1] - v[1]);
    for (const [q, u] of spots) {
      if (mine.some(m => Math.hypot(m.p[0] - q[0], m.p[1] - q[1]) < rg * 1.6) || taken(q, rg)) continue;
      mine.push({ p: q, h: mine.length ? s.mean + (s.max - s.mean) * u : s.max, r: rg * (0.85 + 0.3 * u) });
    }
    out.push(...mine);
  }
  return out;
}

// ---------- both together ----------
// The trees of both for a box: outside `skip(p)` (a site, a building), rounded; { trees, sites: how many skipped }
export function join(vom, shapes, box, skip = () => false) {
  const C = 10, cells = new Map(), all = [], key = p => `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`;
  const add = t => { all.push(t); const k = key(t.p); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); };
  vom.forEach(add);
  const taken = (p, r) => {
    const i = Math.floor(p[0] / C), j = Math.floor(p[1] / C);
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) for (const t of cells.get(`${a},${b}`) || []) if (Math.hypot(t.p[0] - p[0], t.p[1] - p[1]) < Math.max(t.r, r) + 0.5) return true;
    return false;
  };
  fill(shapes, taken).forEach(add);
  const r1 = v => Math.round(v * 10) / 10;
  const here = all.filter(t => t.p[0] >= box[0] && t.p[0] < box[2] && t.p[1] >= box[1] && t.p[1] < box[3] && t.h >= LOW), out = here.filter(t => !skip(t.p));
  return { trees: out.map((t, i) => ({ id: 'tr' + i, p: t.p.map(r1), aod: 0, h: r1(t.h), r: r1(t.r), src: 'open' })), skipped: here.length - out.length };
}

// Pixels of a PNG, in the page
async function pixels(blob) {
  const b = await createImageBitmap(blob, { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0); return { w: b.width, h: b.height, px: g.getImageData(0, 0, b.width, b.height).data };
}
// Fetches both maps for a box: { trees, skipped, vom, tow (did each answer?) }. If one of them fails the other is
// enough. get and read: fetch and pixels, or stand-ins in the tests.
export async function fetchTrees(area, { skip, get = (u, o) => fetch(u, o), read = pixels, signal } = {}) {
  const b = [Math.floor(area[0]), Math.floor(area[1]), Math.ceil(area[2]), Math.ceil(area[3])];
  const ask = async u => {
    let r;
    try { r = await get(u, { signal }); } catch { throw new Error('environment.data.gov.uk could not be reached. Check the internet connection and try again.'); }
    if (!r.ok) throw new Error(`environment.data.gov.uk answered ${r.status}${r.status === 429 ? ' (too many requests): wait a few minutes and try again' : r.status >= 500 ? ': the service may be down, try again later' : ''}.`);
    return r;
  };
  const lidar = async () => {
    const grid = { x0: b[0], y1: b[3], w: b[2] - b[0], h: b[3] - b[1], z: null }; grid.z = new Float32Array(grid.w * grid.h);
    for (let y = b[3]; y > b[1]; y -= TILE) for (let x = b[0]; x < b[2]; x += TILE) { // one at a time, a polite pace for an open service
      const q = [x, Math.max(b[1], y - TILE), Math.min(b[2], x + TILE), y], r = await ask(vomUrl(q));
      if (!/image\/png/.test(r.headers.get('content-type') || '')) throw new Error('environment.data.gov.uk did not give the LIDAR map.'); // an error page, with status 200
      const { w, h, px } = await read(await r.blob());
      if (w !== q[2] - q[0] || h !== q[3] - q[1]) throw new Error('environment.data.gov.uk gave a LIDAR map of another size.');
      paint(grid, px, w, h, x - b[0], b[3] - y);
    }
    return tops(grid);
  };
  const crowns = async () => {
    const m = new Map();
    for (const k of regions(b)) for (const s of outlines((await (await ask(towUrl(b, k))).json()).features)) m.set(s.id, s);
    return [...m.values()];
  };
  const [v, t] = await Promise.allSettled([lidar(), crowns()]);
  if (v.status === 'rejected' && t.status === 'rejected') throw v.reason;
  return { ...join(v.value || [], t.value || [], b, skip), vom: v.status === 'fulfilled', tow: t.status === 'fulfilled' };
}
