// Sun engine, taken from the Direct sun hours app: the sun's position (a port of Ladybug Tools' Sunpath,
// NOAA method, year 2017), flat faces divided into a grid, and rays cast through a BVH of triangles.
// Plain functions with no page in them, so they run in the page, in a worker (sunw.js) and in the tests.
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const daysIn = m => DAYS[m - 1];

function solarGeometry(month, day, hour, minute, tz) {
  let doy = 0; for (let i = 0; i < month - 1; i++) doy += DAYS[i];
  const days = 42734 + doy + day + 1; // Ladybug _days_from_010119(2017, m, d)
  const jd = days + 2415018.5 + Math.round(((minute + hour * 60) / 1440) * 100) / 100 - tz / 24;
  const jc = (jd - 2451545) / 36525;
  const gml = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const gma = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const ecc = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const ctr = Math.sin(gma * D2R) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * gma * D2R) * (0.019993 - 0.000101 * jc) + Math.sin(3 * gma * D2R) * 0.000289;
  const appLong = gml + ctr - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * jc) * D2R);
  const obl = 23 + (26 + ((21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813)))) / 60) / 60;
  const oblC = obl + 0.00256 * Math.cos((125.04 - 1934.136 * jc) * D2R);
  const dec = Math.asin(Math.sin(oblC * D2R) * Math.sin(appLong * D2R));
  const y = Math.tan(oblC / 2 * D2R) ** 2;
  const eot = 4 * R2D * (y * Math.sin(2 * gml * D2R) - 2 * ecc * Math.sin(gma * D2R) +
    4 * ecc * y * Math.sin(gma * D2R) * Math.cos(2 * gml * D2R) -
    0.5 * y * y * Math.sin(4 * gml * D2R) - 1.25 * ecc * ecc * Math.sin(2 * gma * D2R));
  return { dec, eot };
}

// loc: { lat, lon, tz (hours from UTC), north (degrees: true north turned from the Y axis, anticlockwise) }
// Returns { altitude, azimuth (degrees, clockwise from true north), vec: [x, y, z] towards the sun, in the drawing's axes }
export function sunPosition(loc, month, day, fhour) {
  const hour = Math.floor(fhour + 1e-9), minute = Math.round((fhour - hour) * 60);
  const { dec, eot } = solarGeometry(month, day, hour, minute, loc.tz);
  const lat = loc.lat * D2R;
  const solTime = (((fhour * 60 + eot + 4 * loc.lon - 60 * loc.tz) % 1440) + 1440) % 1440;
  const ha = solTime / 4 < 0 ? solTime / 4 + 180 : solTime / 4 - 180;
  const zen = Math.acos(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha * D2R));
  let alt = 90 - zen * R2D, ref;
  if (alt > 85) ref = 0;
  else if (alt > 5) { const t = Math.tan(alt * D2R); ref = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5; }
  else if (alt > -0.575) ref = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)));
  else ref = -20.772 / Math.tan(alt * D2R);
  alt += ref / 3600;
  const azi0 = (Math.sin(lat) * Math.cos(zen) - Math.sin(dec)) / (Math.cos(lat) * Math.sin(zen));
  let az;
  if (Math.abs(azi0) > 1) az = azi0 > 0 ? 180 : 0;
  else az = ha > 0 ? (Math.acos(azi0) * R2D + 180) % 360 : (540 - Math.acos(azi0) * R2D) % 360;
  // Ladybug: north (0, 1, 0) turned about X by the altitude, then about Z by -azimuth (+ the north angle)
  const a = alt * D2R, rz = (-az + (loc.north || 0)) * D2R, y0 = Math.cos(a);
  return { altitude: alt, azimuth: az, vec: [-y0 * Math.sin(rz), y0 * Math.cos(rz), Math.sin(a)] };
}

// Ladybug AnalysisPeriod on one day: from startHour to endHour inclusive, `timestep` per hour; only the sun above the horizon, or higher than `above` degrees.
// tzAt(hour) may give the offset from UTC at each clock time (summer time); otherwise loc.tz is used.
export function sunVectors(loc, month, day, startHour, endHour, timestep, tzAt, above = 0) {
  const out = [];
  for (let h = startHour; h <= endHour + 1e-9; h += 1 / timestep) {
    const hr = Math.round(h * 1e6) / 1e6, s = sunPosition(tzAt ? { ...loc, tz: tzAt(hr) } : loc, month, day, hr);
    if (s.altitude > above) out.push({ hour: hr, ...s });
  }
  return out;
}

// ---------- flat faces of a mesh divided into a grid ----------
// pos: 9 numbers per triangle. Returns cells { c centre, n normal, area, kind (0 facade, 1 roof, 2 underside), q four corners, reg }
export function gridObject(pos, grid, opts = {}) {
  const ntri = pos.length / 9, q = opts.weld || 1e-3;
  const keyMap = new Map(), vid = new Int32Array(ntri * 3);
  for (let i = 0; i < ntri * 3; i++) {
    const k = Math.round(pos[i * 3] / q) + ',' + Math.round(pos[i * 3 + 1] / q) + ',' + Math.round(pos[i * 3 + 2] / q);
    let v = keyMap.get(k); if (v === undefined) { v = keyMap.size; keyMap.set(k, v); } vid[i] = v;
  }
  const N = new Float64Array(ntri * 3), Dd = new Float64Array(ntri), A = new Float64Array(ntri);
  for (let t = 0; t < ntri; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz); A[t] = l / 2;
    { const e1 = ux * ux + uy * uy + uz * uz, e2 = vx * vx + vy * vy + vz * vz, wx = vx - ux, wy = vy - uy, wz = vz - uz, e3 = wx * wx + wy * wy + wz * wz, me = Math.sqrt(Math.max(e1, e2, e3)); if (me > 0 && l / me < 0.02) A[t] = 0; } // slivers have no reliable normal
    if (l > 0) { nx /= l; ny /= l; nz /= l; }
    N[t * 3] = nx; N[t * 3 + 1] = ny; N[t * 3 + 2] = nz;
    Dd[t] = nx * pos[o] + ny * pos[o + 1] + nz * pos[o + 2];
  }
  const par = new Int32Array(ntri); for (let i = 0; i < ntri; i++) par[i] = i;
  const find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const edges = new Map();
  for (let t = 0; t < ntri; t++) {
    if (A[t] <= 1e-9) continue;
    for (let e = 0; e < 3; e++) {
      const a = vid[t * 3 + e], b = vid[t * 3 + (e + 1) % 3], k = a < b ? a + '_' + b : b + '_' + a, u = edges.get(k);
      if (u === undefined) edges.set(k, t);
      else if (N[t * 3] * N[u * 3] + N[t * 3 + 1] * N[u * 3 + 1] + N[t * 3 + 2] * N[u * 3 + 2] > 0.9995 && Math.abs(Dd[t] - Dd[u]) < 0.01) par[find(t)] = find(u);
    }
  }
  const regions = new Map();
  for (let t = 0; t < ntri; t++) { if (A[t] <= 1e-9) continue; const r = find(t); if (!regions.has(r)) regions.set(r, []); regions.get(r).push(t); }
  const cells = []; let ri = 0;
  for (const list of regions.values()) { const n0 = cells.length; gridRegion(pos, vid, N, list, grid, opts, cells); for (let k = n0; k < cells.length; k++) cells[k].reg = ri; ri++; }
  return cells;
}

function gridRegion(pos, vid, N, list, grid, opts, cells) {
  const r0 = list[0], nx = N[r0 * 3], ny = N[r0 * 3 + 1], nz = N[r0 * 3 + 2];
  if (opts.skipDown && nz < -0.5) return;
  const ec = new Map();
  for (const t of list) for (let e = 0; e < 3; e++) {
    const i0 = t * 3 + e, i1 = t * 3 + (e + 1) % 3, a = vid[i0], b = vid[i1], k = a < b ? a + '_' + b : b + '_' + a;
    ec.set(k, ec.get(k) ? null : [i0, i1]);
  }
  let best = -1, ux = 1, uy = 0, uz = 0;
  for (const v of ec.values()) {
    if (!v) continue;
    const dx = pos[v[1] * 3] - pos[v[0] * 3], dy = pos[v[1] * 3 + 1] - pos[v[0] * 3 + 1], dz = pos[v[1] * 3 + 2] - pos[v[0] * 3 + 2], l = dx * dx + dy * dy + dz * dz;
    if (l > best) { best = l; ux = dx; uy = dy; uz = dz; }
  }
  const d = ux * nx + uy * ny + uz * nz; ux -= d * nx; uy -= d * ny; uz -= d * nz;
  const l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const ox = pos[r0 * 9], oy = pos[r0 * 9 + 1], oz = pos[r0 * 9 + 2];
  const T = new Float64Array(list.length * 6);
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  list.forEach((t, j) => {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3, px = pos[o] - ox, py = pos[o + 1] - oy, pz = pos[o + 2] - oz, u = px * ux + py * uy + pz * uz, v = px * vx + py * vy + pz * vz;
      T[j * 6 + k * 2] = u; T[j * 6 + k * 2 + 1] = v;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
  });
  const W = maxU - minU, H = maxV - minV;
  if (W < 1e-6 || H < 1e-6) return;
  const nu = Math.max(1, Math.ceil(W / grid - 1e-6)), nv = Math.max(1, Math.ceil(H / grid - 1e-6)), cu = W / nu, cv = H / nv;
  const rows = Array.from({ length: nv }, () => []);
  for (let j = 0; j < list.length; j++) {
    const v0 = Math.min(T[j * 6 + 1], T[j * 6 + 3], T[j * 6 + 5]), v1 = Math.max(T[j * 6 + 1], T[j * 6 + 3], T[j * 6 + 5]);
    const a = Math.max(0, Math.floor((v0 - minV) / cv)), b = Math.min(nv - 1, Math.floor((v1 - minV) / cv));
    for (let r = a; r <= b; r++) rows[r].push(j);
  }
  const inside = (u, v, row) => {
    for (const j of rows[row]) {
      const o = j * 6;
      const d1 = (u - T[o + 2]) * (T[o + 1] - T[o + 3]) - (T[o] - T[o + 2]) * (v - T[o + 3]);
      const d2 = (u - T[o + 4]) * (T[o + 3] - T[o + 5]) - (T[o + 2] - T[o + 4]) * (v - T[o + 5]);
      const d3 = (u - T[o]) * (T[o + 5] - T[o + 1]) - (T[o + 4] - T[o]) * (v - T[o + 1]);
      if (!((d1 < -1e-12 || d2 < -1e-12 || d3 < -1e-12) && (d1 > 1e-12 || d2 > 1e-12 || d3 > 1e-12))) return true;
    }
    return false;
  };
  const kind = Math.abs(nz) < 0.3 ? 0 : (nz >= 0.3 ? 1 : 2);
  const P = (uu, vv) => [ox + uu * ux + vv * vx, oy + uu * uy + vv * vy, oz + uu * uz + vv * vz];
  const rowOf = vv => Math.min(nv - 1, Math.max(0, Math.floor((vv - minV) / cv))), ins = (uu, vv) => inside(uu, vv, rowOf(vv));
  for (let r = 0; r < nv; r++) for (let c = 0; c < nu; c++) {
    const u = minU + (c + 0.5) * cu, v = minV + (r + 0.5) * cv;
    if (!inside(u, v, r)) continue;
    // corners outside the face (cells on a slanted edge) are pulled back to the edge
    const corner = (du, dv) => { if (ins(u + du, v + dv)) return P(u + du, v + dv); let lo = 0, hi = 1; for (let it = 0; it < 7; it++) { const m = (lo + hi) / 2; if (ins(u + du * m, v + dv * m)) lo = m; else hi = m; } return P(u + du * lo, v + dv * lo); };
    cells.push({ c: P(u, v), n: [nx, ny, nz], area: cu * cv, kind, q: [corner(-cu / 2, -cv / 2), corner(cu / 2, -cv / 2), corner(cu / 2, cv / 2), corner(-cu / 2, cv / 2)] });
  }
}

// ---------- BVH over triangles (Float32, around a local origin) ----------
export function buildBVH(tri) {
  const n = tri.length / 9, idx = new Uint32Array(n), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    idx[i] = i; const o = i * 9;
    cen[i * 3] = (tri[o] + tri[o + 3] + tri[o + 6]) / 3; cen[i * 3 + 1] = (tri[o + 1] + tri[o + 4] + tri[o + 7]) / 3; cen[i * 3 + 2] = (tri[o + 2] + tri[o + 5] + tri[o + 8]) / 3;
  }
  const maxNodes = Math.max(1, 2 * n), bmin = new Float32Array(maxNodes * 3), bmax = new Float32Array(maxNodes * 3);
  const left = new Int32Array(maxNodes), start = new Uint32Array(maxNodes), count = new Uint32Array(maxNodes);
  let nodes = 0;
  function make(s, e) {
    const id = nodes++;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
    for (let i = s; i < e; i++) {
      const o = idx[i] * 9;
      for (let k = 0; k < 9; k += 3) {
        const x = tri[o + k], y = tri[o + k + 1], z = tri[o + k + 2];
        if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
      }
      const c = idx[i] * 3;
      if (cen[c] < cx0) cx0 = cen[c]; if (cen[c] > cx1) cx1 = cen[c];
      if (cen[c + 1] < cy0) cy0 = cen[c + 1]; if (cen[c + 1] > cy1) cy1 = cen[c + 1];
      if (cen[c + 2] < cz0) cz0 = cen[c + 2]; if (cen[c + 2] > cz1) cz1 = cen[c + 2];
    }
    bmin[id * 3] = x0; bmin[id * 3 + 1] = y0; bmin[id * 3 + 2] = z0; bmax[id * 3] = x1; bmax[id * 3 + 1] = y1; bmax[id * 3 + 2] = z1;
    if (e - s <= 4) { left[id] = -1; start[id] = s; count[id] = e - s; return id; }
    const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0, ax = ex >= ey && ex >= ez ? 0 : (ey >= ez ? 1 : 2);
    const mid = ax === 0 ? (cx0 + cx1) / 2 : ax === 1 ? (cy0 + cy1) / 2 : (cz0 + cz1) / 2;
    let i = s, j = e - 1;
    while (i <= j) { if (cen[idx[i] * 3 + ax] < mid) i++; else { const t = idx[i]; idx[i] = idx[j]; idx[j] = t; j--; } }
    let m = i; if (m === s || m === e) m = (s + e) >> 1;
    const L = make(s, m), R = make(m, e);
    left[id] = L; start[id] = R; count[id] = 0; return id;
  }
  if (n > 0) make(0, n);
  const t2 = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) t2.set(tri.subarray(idx[i] * 9, idx[i] * 9 + 9), i * 9);
  return { tri: t2, bmin: bmin.slice(0, nodes * 3), bmax: bmax.slice(0, nodes * 3), left: left.slice(0, nodes), start: start.slice(0, nodes), count: count.slice(0, nodes), n };
}

// Walks the BVH along a ray; hit(t) is called for every triangle crossed beyond the start and stops the walk when it returns true
function walk(b, ox, oy, oz, dx, dy, dz, hit) {
  const { tri, bmin, bmax, left, start, count } = b, st = b.stack ||= new Int32Array(128);
  if (!b.n) return false;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0; st[sp++] = 0;
  while (sp) {
    const id = st[--sp], o = id * 3;
    let t1 = (bmin[o] - ox) * ix, t2 = (bmax[o] - ox) * ix, tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (bmin[o + 1] - oy) * iy; t2 = (bmax[o + 1] - oy) * iy; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (bmin[o + 2] - oz) * iz; t2 = (bmax[o + 2] - oz) * iz; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax < Math.max(tmin, 0)) continue;
    if (left[id] >= 0) { st[sp++] = left[id]; st[sp++] = start[id]; continue; }
    for (let i = start[id], e = start[id] + count[id]; i < e; i++) {
      const p = i * 9;
      const e1x = tri[p + 3] - tri[p], e1y = tri[p + 4] - tri[p + 1], e1z = tri[p + 5] - tri[p + 2];
      const e2x = tri[p + 6] - tri[p], e2y = tri[p + 7] - tri[p + 1], e2z = tri[p + 8] - tri[p + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-12 && det < 1e-12) continue;
      const inv = 1 / det, sx = ox - tri[p], sy = oy - tri[p + 1], sz = oz - tri[p + 2];
      const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
      if ((e2x * qx + e2y * qy + e2z * qz) * inv > 1e-4 && hit()) return true;
    }
  }
  return false;
}
export const makeOccluded = b => (ox, oy, oz, dx, dy, dz) => walk(b, ox, oy, oz, dx, dy, dz, () => true);
// Number of surfaces a ray crosses: odd means the start is inside a closed volume
export const makeCrossings = b => (ox, oy, oz, dx, dy, dz) => { let n = 0; walk(b, ox, oy, oz, dx, dy, dz, () => { n++; return false; }); return n; };

// pts: x, y, z, nx, ny, nz per point (already moved off the face); suns: [[x, y, z], …]. Returns the suns seen from each point.
export function castAll(bvh, pts, suns, onProgress) {
  const occ = makeOccluded(bvh), np = pts.length / 6, out = new Uint16Array(np);
  for (let i = 0; i < np; i++) {
    const o = i * 6; let c = 0;
    for (const s of suns) {
      if (pts[o + 3] * s[0] + pts[o + 4] * s[1] + pts[o + 5] * s[2] <= 0) continue; // the face looks away (Ladybug's 90° cut-off)
      if (!occ(pts[o], pts[o + 1], pts[o + 2], s[0], s[1], s[2])) c++;
    }
    out[i] = c;
    if (onProgress && (i & 4095) === 0) onProgress(i / np);
  }
  return out;
}

// Ladybug's "ecotect" colours, blue to yellow
export const ECOTECT = [[0, 0, 255], [53, 0, 202], [107, 0, 148], [160, 0, 95], [214, 0, 41], [255, 12, 0], [255, 66, 0], [255, 119, 0], [255, 173, 0], [255, 226, 0], [255, 255, 0]];
export function colourAt(t, set = ECOTECT) {
  t = Math.min(1, Math.max(0, t));
  const f = t * (set.length - 1), i = Math.min(set.length - 2, Math.floor(f)), r = f - i;
  return [0, 1, 2].map(k => Math.round(set[i][k] + (set[i + 1][k] - set[i][k]) * r));
}
