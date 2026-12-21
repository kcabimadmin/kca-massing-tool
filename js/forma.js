// Context from Autodesk Forma: the zip that Forma's Export writes (an OBJ, a README and a NOTICE): the buildings
// (Overture or OSM, each a prism: one base level and one top level), the terrain (LIDAR) and the trees.
// Forma writes in UTM (the README names the zone and a point the OBJ is measured from), Y up, in metres:
// east = X0 + x, north = Y0 - z, y = height above sea level (m AOD). Points are turned into British National
// Grid, as the rest of the tool. Kept apart from the page so it can be tested.
const D2R = Math.PI / 180;

// ---------- the zip ----------
// [{ name, data: Uint8Array }] from the bytes of a zip (stored or deflated entries)
export async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a zip file.');
  const count = dv.getUint16(e + 10, true), dec = new TextDecoder();
  let p = dv.getUint32(e + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true);
    const xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), raw = u8.subarray(start, start + size);
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) out.push({ name, data: new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
  }
  return out;
}

// ---------- coordinates ----------
// The zone and the point the OBJ is measured from, from Forma's README. Null if it does not say.
export function readMe(text) {
  const z = /EPSG:\s*32([67])(\d\d)/.exec(text), x = /X:\s*(-?\d+(?:\.\d+)?)/.exec(text), y = /Y:\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (!z || !x || !y) return null;
  return { zone: +z[2], north: z[1] === '6', x0: +x[1], y0: +y[1] };
}
// Transverse Mercator: easting and northing to latitude and longitude (radians), and back (Snyder / OS guide)
function tmInverse(e, n, { a, f0, e2, lat0, lon0, e0, n0 }) {
  const b = a * Math.sqrt(1 - e2), nn = (a - b) / (a + b);
  const arc = lat => { const d = lat - lat0, s = lat + lat0;
    return b * f0 * ((1 + nn + 1.25 * nn * nn + 1.25 * nn ** 3) * d - (3 * nn + 3 * nn * nn + 2.625 * nn ** 3) * Math.sin(d) * Math.cos(s)
      + (1.875 * nn * nn + 1.875 * nn ** 3) * Math.sin(2 * d) * Math.cos(2 * s) - 35 / 24 * nn ** 3 * Math.sin(3 * d) * Math.cos(3 * s)); };
  let lat = lat0, m = 0;
  do { lat = (n - n0 - m) / (a * f0) + lat; m = arc(lat); } while (Math.abs(n - n0 - m) > 1e-5);
  const s = Math.sin(lat), t = Math.tan(lat), sec = 1 / Math.cos(lat);
  const nu = a * f0 / Math.sqrt(1 - e2 * s * s), rho = a * f0 * (1 - e2) / (1 - e2 * s * s) ** 1.5, eta2 = nu / rho - 1, d = e - e0;
  return [lat - t / (2 * rho * nu) * d * d + t / (24 * rho * nu ** 3) * (5 + 3 * t * t + eta2 - 9 * t * t * eta2) * d ** 4 - t / (720 * rho * nu ** 5) * (61 + 90 * t * t + 45 * t ** 4) * d ** 6,
    lon0 + sec / nu * d - sec / (6 * nu ** 3) * (nu / rho + 2 * t * t) * d ** 3 + sec / (120 * nu ** 5) * (5 + 28 * t * t + 24 * t ** 4) * d ** 5 - sec / (5040 * nu ** 7) * (61 + 662 * t * t + 1320 * t ** 4 + 720 * t ** 6) * d ** 7];
}
function tmForward(lat, lon, { a, f0, e2, lat0, lon0, e0, n0 }) {
  const b = a * Math.sqrt(1 - e2), nn = (a - b) / (a + b), s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat);
  const nu = a * f0 / Math.sqrt(1 - e2 * s * s), rho = a * f0 * (1 - e2) / (1 - e2 * s * s) ** 1.5, eta2 = nu / rho - 1;
  const d = lat - lat0, sm = lat + lat0;
  const m = b * f0 * ((1 + nn + 1.25 * nn * nn + 1.25 * nn ** 3) * d - (3 * nn + 3 * nn * nn + 2.625 * nn ** 3) * Math.sin(d) * Math.cos(sm)
    + (1.875 * nn * nn + 1.875 * nn ** 3) * Math.sin(2 * d) * Math.cos(2 * sm) - 35 / 24 * nn ** 3 * Math.sin(3 * d) * Math.cos(3 * sm));
  const I = m + n0, II = nu / 2 * s * c, III = nu / 24 * s * c ** 3 * (5 - t * t + 9 * eta2), IIIA = nu / 720 * s * c ** 5 * (61 - 58 * t * t + t ** 4);
  const IV = nu * c, V = nu / 6 * c ** 3 * (nu / rho - t * t), VI = nu / 120 * c ** 5 * (5 - 18 * t * t + t ** 4 + 14 * eta2 - 58 * t * t * eta2), L = lon - lon0;
  return [e0 + IV * L + V * L ** 3 + VI * L ** 5, I + II * L * L + III * L ** 4 + IIIA * L ** 6];
}
const WGS = { a: 6378137, e2: 0.00669437999014 }, AIRY = { a: 6377563.396, e2: 1 - (6356256.909 / 6377563.396) ** 2 };
const BNG = { ...AIRY, f0: 0.9996012717, lat0: 49 * D2R, lon0: -2 * D2R, e0: 400000, n0: -100000 };
const utm = (zone, north) => ({ ...WGS, f0: 0.9996, lat0: 0, lon0: (zone * 6 - 183) * D2R, e0: 500000, n0: north ? 0 : 10000000 });
const toXyz = (lat, lon, { a, e2 }) => { const s = Math.sin(lat), nu = a / Math.sqrt(1 - e2 * s * s); return [nu * Math.cos(lat) * Math.cos(lon), nu * Math.cos(lat) * Math.sin(lon), nu * (1 - e2) * s]; };
function fromXyz([x, y, z], { a, e2 }) {
  const p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - e2)), last;
  do { last = lat; const s = Math.sin(lat); lat = Math.atan2(z + e2 * a / Math.sqrt(1 - e2 * s * s) * s, p); } while (Math.abs(lat - last) > 1e-12);
  return [lat, Math.atan2(y, x)];
}
// WGS84 to OSGB36: the OS seven-parameter Helmert, good to a few metres (as most GIS without the OSTN15 grid)
const H = { tx: -446.448, ty: 125.157, tz: -542.060, s: 20.4894e-6, rx: -0.1502 / 3600 * D2R, ry: -0.2470 / 3600 * D2R, rz: -0.8421 / 3600 * D2R };
const helmert = ([x, y, z]) => [H.tx + (1 + H.s) * x - H.rz * y + H.ry * z, H.ty + H.rz * x + (1 + H.s) * y - H.rx * z, H.tz - H.ry * x + H.rx * y + (1 + H.s) * z];
// UTM easting and northing (WGS84) to British National Grid (metres)
export function utmToBng(e, n, zone, north = true) {
  const [lat, lon] = tmInverse(e, n, utm(zone, north));
  const [la, lo] = fromXyz(helmert(toXyz(lat, lon, WGS)), AIRY);
  return tmForward(la, lo, BNG);
}
// A function from the OBJ's x, z to BNG. Over a few kilometres the change is a turn, a scale and a shift to a few
// millimetres, so it is worked out once at the reference point, which keeps 100,000 points quick.
export function placer(me) {
  const f = (x, z) => utmToBng(me.x0 + x, me.y0 - z, me.zone, me.north);
  const o = f(0, 0), ex = f(1000, 0), ez = f(0, -1000); // 1 km east and 1 km north in the OBJ
  const a = [(ex[0] - o[0]) / 1000, (ex[1] - o[1]) / 1000], b = [(ez[0] - o[0]) / 1000, (ez[1] - o[1]) / 1000];
  return (x, z) => [o[0] + a[0] * x - b[0] * z, o[1] + a[1] * x - b[1] * z];
}

// ---------- the OBJ ----------
const ringArea = r => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
// The outline of a set of triangles that lie flat: the sides used by one triangle only, joined into rings.
// The largest ring is the outline (anticlockwise); holes are left out.
export function outline(tris) {
  const key = p => Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000), pts = new Map(), edges = new Map();
  for (const t of tris) for (let i = 0; i < 3; i++) {
    const a = key(t[i]), b = key(t[(i + 1) % 3]); if (a === b) continue;
    pts.set(a, t[i]); pts.set(b, t[(i + 1) % 3]);
    const k = a < b ? a + '|' + b : b + '|' + a; edges.set(k, (edges.get(k) || 0) + 1);
  }
  const next = new Map();
  for (const [k, c] of edges) if (c === 1) { const [a, b] = k.split('|'); (next.get(a) || next.set(a, []).get(a)).push(b); (next.get(b) || next.set(b, []).get(b)).push(a); }
  const rings = [], used = new Set();
  for (const s of next.keys()) {
    if (used.has(s)) continue;
    const ring = [s]; used.add(s); let prev = null, cur = s;
    for (;;) {
      const n = (next.get(cur) || []).find(x => x !== prev && (!used.has(x) || (x === s && ring.length > 2)));
      if (!n || n === s) break;
      ring.push(n); used.add(n); prev = cur; cur = n;
    }
    if (ring.length > 2) rings.push(ring.map(k => pts.get(k)));
  }
  if (!rings.length) return null;
  let best = rings.reduce((m, r) => (Math.abs(ringArea(r)) > Math.abs(ringArea(m)) ? r : m));
  if (ringArea(best) < 0) best = best.slice().reverse();
  // drop points in a straight line
  return best.filter((p, i) => { const a = best[(i + best.length - 1) % best.length], b = best[(i + 1) % best.length];
    return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 1e-4 * Math.hypot(b[0] - a[0], b[1] - a[1]); });
}
// The buildings of a Forma OBJ: [{ fid, points: [[x, z], ...] in the OBJ, base, top (m AOD) }], and the terrain's
// triangles (to find the ground level at a point)
export function readObj(text) {
  const v = [], groups = [], terrain = [], trees = [];
  let g = null, kind = '';
  const lines = text.split('\n');
  for (const line of lines) {
    const c = line.charCodeAt(0);
    if (c === 118 && line.charCodeAt(1) === 32) { const s = line.split(/\s+/); v.push(+s[1], +s[2], +s[3]); } // v
    else if (c === 103 && line.charCodeAt(1) === 32) { // g
      const name = line.slice(2).trim(); kind = name.split(':')[0];
      g = kind === 'basic' ? { fid: (name.split(':')[2] || name).split('+').pop().slice(0, 36), faces: [] } : /Tree3DMesh/.test(name) ? { tree: true, faces: [] } : null; // Forma's id of the building
      if (g) (g.tree ? trees : groups).push(g);
    } else if (c === 102 && line.charCodeAt(1) === 32) { // f
      const s = line.trim().split(/\s+/).slice(1).map(x => { const i = parseInt(x, 10); return i < 0 ? v.length / 3 + i : i - 1; });
      for (let i = 1; i + 1 < s.length; i++) { const t = [s[0], s[i], s[i + 1]]; if (g) g.faces.push(t); else if (kind === 'terrain') terrain.push(t); }
    }
  }
  const P = i => [v[3 * i], v[3 * i + 2]], Y = i => v[3 * i + 1];
  const buildings = [];
  for (const b of groups) {
    let lo = Infinity, hi = -Infinity;
    for (const t of b.faces) for (const i of t) { lo = Math.min(lo, Y(i)); hi = Math.max(hi, Y(i)); }
    if (!(hi - lo > 0.1)) continue;
    const top = b.faces.filter(t => t.every(i => Math.abs(Y(i) - hi) < 0.01)).map(t => t.map(P));
    const pts = outline(top);
    if (pts && pts.length > 2) buildings.push({ fid: b.fid, points: pts, base: lo, top: hi });
  }
  const ground = terrain.map(t => t.map(i => [v[3 * i], v[3 * i + 1], v[3 * i + 2]]));
  // a tree: where it stands, its foot and top (m AOD) and the radius of its crown
  const plants = [];
  for (const t of trees) {
    const ids = [...new Set(t.faces.flat())]; if (!ids.length) continue;
    let lo = Infinity, hi = -Infinity, cx = 0, cz = 0;
    for (const i of ids) { lo = Math.min(lo, Y(i)); hi = Math.max(hi, Y(i)); cx += v[3 * i]; cz += v[3 * i + 2]; }
    cx /= ids.length; cz /= ids.length;
    const r = Math.max(...ids.map(i => Math.hypot(v[3 * i] - cx, v[3 * i + 2] - cz)));
    if (hi - lo > 0.5 && r > 0.2) plants.push({ x: cx, z: cz, base: lo, top: hi, r });
  }
  return { buildings, ground, trees: plants };
}
// Height of the terrain (m AOD) under the OBJ point x, z, or null outside it
export function heightAt(ground, x, z) {
  for (const [a, b, c] of ground) {
    if (x < Math.min(a[0], b[0], c[0]) || x > Math.max(a[0], b[0], c[0]) || z < Math.min(a[2], b[2], c[2]) || z > Math.max(a[2], b[2], c[2])) continue;
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, l3 = 1 - l1 - l2;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }
  return null;
}

// Triangles of the terrain sorted into square cells of the OBJ, for quick lookups
export function bucket(ground, cell = 20) {
  const m = new Map();
  for (const t of ground) {
    const i0 = Math.floor(Math.min(t[0][0], t[1][0], t[2][0]) / cell), i1 = Math.floor(Math.max(t[0][0], t[1][0], t[2][0]) / cell);
    const j0 = Math.floor(Math.min(t[0][2], t[1][2], t[2][2]) / cell), j1 = Math.floor(Math.max(t[0][2], t[1][2], t[2][2]) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i + ',' + j; (m.get(k) || m.set(k, []).get(k)).push(t); }
  }
  return (x, z) => heightAt(m.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) || [], x, z);
}
// The terrain as a grid square to the National Grid, over all of Forma's terrain, in cells of 5 m or more (at most
// `most` a side, so the option file stays small). Heights in tenths of a metre above `base` (m AOD), null where
// Forma has no terrain.
export function terrainGrid(ground, place, most = 250) {
  if (!ground.length) return null;
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const t of ground) for (const q of t) { const [e, n] = place(q[0], q[2]); bx0 = Math.min(bx0, e); by0 = Math.min(by0, n); bx1 = Math.max(bx1, e); by1 = Math.max(by1, n); }
  const size = Math.max(bx1 - bx0, by1 - by0), step = Math.max(5, Math.ceil(size / most * 2) / 2), c = [(bx0 + bx1) / 2, (by0 + by1) / 2];
  const at = bucket(ground), o = place(0, 0), ex = place(1, 0), ez = place(0, -1), a = [ex[0] - o[0], ex[1] - o[1]], b = [ez[0] - o[0], ez[1] - o[1]], d = a[0] * b[1] - a[1] * b[0];
  const local = (e, n) => { const dx = e - o[0], dy = n - o[1]; return [(dx * b[1] - dy * b[0]) / d, -(a[0] * dy - a[1] * dx) / d]; };
  const nx = Math.ceil(size / step) + 1, x0 = Math.round((c[0] - size / 2) / step) * step, y0 = Math.round((c[1] - size / 2) / step) * step;
  const hs = new Array(nx * nx).fill(null);
  let lo = Infinity;
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) { const [x, z] = local(x0 + i * step, y0 + j * step), h = at(x, z); if (h != null) { hs[j * nx + i] = h; lo = Math.min(lo, h); } }
  if (!Number.isFinite(lo)) return null;
  const base = Math.floor(lo);
  return { x0, y0, step, nx, ny: nx, base, z: hs.map(h => (h == null ? null : Math.round((h - base) * 10))), src: 'forma' };
}

// ---------- all of it ----------
// From the zip's bytes: { buildings: [{ id, points (BNG m), base, h, aod, src: 'forma' }], trees: [{ id, p, aod,
// h, r }], terrain (terrainGrid), ground (m AOD at `at`, or at the middle of the export) }. Our buildings stand on
// the tool's ground, 0, which is `ground` m AOD; a context building's base is its real level from there.
// at: a BNG point where the ground level is taken, such as the middle of the site boundary.
export async function readForma(buf, at = null) {
  const files = await unzip(buf), dec = new TextDecoder();
  const obj = files.find(f => /\.obj$/i.test(f.name)), rd = files.find(f => /readme/i.test(f.name));
  if (!obj) throw new Error('There is no OBJ in this zip. Use the zip that Forma\'s Export writes.');
  const me = rd && readMe(dec.decode(rd.data));
  if (!me) throw new Error('The README in the zip does not say where the model is (a UTM zone and a point). Use the zip that Forma\'s Export writes, as it comes.');
  const { buildings, ground, trees } = readObj(dec.decode(obj.data)), place = placer(me);
  // ground level: invert the placement at `at` to find the OBJ point, or take the middle
  let gx = 0, gz = 0;
  if (at) { const o = place(0, 0), ex = place(1, 0), ez = place(0, -1), a = [ex[0] - o[0], ex[1] - o[1]], b = [ez[0] - o[0], ez[1] - o[1]], d = a[0] * b[1] - a[1] * b[0], dx = at[0] - o[0], dy = at[1] - o[1];
    gx = (dx * b[1] - dy * b[0]) / d; gz = -(a[0] * dy - a[1] * dx) / d; }
  let level = heightAt(ground, gx, gz);
  if (level == null) level = heightAt(ground, 0, 0);
  if (level == null) level = buildings.length ? buildings.map(b => b.base).sort((a, b) => a - b)[buildings.length >> 1] : 0;
  const r3 = x => Math.round(x * 1000) / 1000, gl = Math.round(level * 100) / 100, terrain = terrainGrid(ground, place);
  return {
    ground: gl,
    // with terrain, each building stands at its real level from the tool's ground (gl); without, on the flat ground
    buildings: buildings.map(b => ({ id: 'f' + b.fid, points: b.points.map(([x, z]) => place(x, z).map(r3)), base: terrain ? r3(b.base - gl) : 0, h: r3(b.top - b.base), aod: r3(b.base), src: 'forma' })),
    trees: trees.map((t, i) => ({ id: 'ft' + i, p: place(t.x, t.z).map(r3), aod: r3(t.base), h: r3(t.top - t.base), r: r3(t.r), src: 'forma' })),
    terrain,
    zone: me.zone
  };
}
