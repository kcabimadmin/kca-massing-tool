// GPS coordinates (WGS84, taken as ETRS89) to the British National Grid and back. Inside the OSTN15 grid
// (ostn.js: Greater London and around it) this is the Ordnance Survey's own transformation, to about 0.1 m, as
// GIS with the OSTN15 grid. Outside it, the OS seven-parameter Helmert, good to a few metres.
import { OSTN } from './ostn.js';

const D2R = Math.PI / 180;
// Transverse Mercator: easting and northing to latitude and longitude (radians), and back (Snyder / OS guide)
export function tmInverse(e, n, { a, f0, e2, lat0, lon0, e0, n0 }) {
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
export function tmForward(lat, lon, { a, f0, e2, lat0, lon0, e0, n0 }) {
  const b = a * Math.sqrt(1 - e2), nn = (a - b) / (a + b), s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat);
  const nu = a * f0 / Math.sqrt(1 - e2 * s * s), rho = a * f0 * (1 - e2) / (1 - e2 * s * s) ** 1.5, eta2 = nu / rho - 1;
  const d = lat - lat0, sm = lat + lat0;
  const m = b * f0 * ((1 + nn + 1.25 * nn * nn + 1.25 * nn ** 3) * d - (3 * nn + 3 * nn * nn + 2.625 * nn ** 3) * Math.sin(d) * Math.cos(sm)
    + (1.875 * nn * nn + 1.875 * nn ** 3) * Math.sin(2 * d) * Math.cos(2 * sm) - 35 / 24 * nn ** 3 * Math.sin(3 * d) * Math.cos(3 * sm));
  const I = m + n0, II = nu / 2 * s * c, III = nu / 24 * s * c ** 3 * (5 - t * t + 9 * eta2), IIIA = nu / 720 * s * c ** 5 * (61 - 58 * t * t + t ** 4);
  const IV = nu * c, V = nu / 6 * c ** 3 * (nu / rho - t * t), VI = nu / 120 * c ** 5 * (5 - 18 * t * t + t ** 4 + 14 * eta2 - 58 * t * t * eta2), L = lon - lon0;
  return [e0 + IV * L + V * L ** 3 + VI * L ** 5, I + II * L * L + III * L ** 4 + IIIA * L ** 6];
}
export const WGS = { a: 6378137, e2: 0.00669437999014 };
const GRS80 = { a: 6378137, e2: 0.0066943800229 }, AIRY = { a: 6377563.396, e2: 1 - (6356256.909 / 6377563.396) ** 2 };
const GRID = { f0: 0.9996012717, lat0: 49 * D2R, lon0: -2 * D2R, e0: 400000, n0: -100000 };
const BNG = { ...AIRY, ...GRID }, ETM = { ...GRS80, ...GRID }; // ETM: the grid's projection on ETRS89, as OSTN15 uses
export const utm = (zone, north) => ({ ...WGS, f0: 0.9996, lat0: 0, lon0: (zone * 6 - 183) * D2R, e0: 500000, n0: north ? 0 : 10000000 });

// ---------- OSTN15 ----------
const unrow = s => { const v = s.split(',').map(Number), o = new Float64Array(v.length); for (let j = 0; j < OSTN.rows; j++) { let x = 0; for (let i = 0; i < OSTN.cols; i++) { const k = j * OSTN.cols + i; x = i ? x + v[k] : v[k]; o[k] = x / 1000; } } return o; };
let SE = null, SN = null;
// The shifts (metres) at x, y of the ETRS89 projection, or null outside the grid
function shift(x, y) {
  const fx = (x - OSTN.e0) / 1000, fy = (y - OSTN.n0) / 1000, i = Math.floor(fx), j = Math.floor(fy);
  if (!(i >= 0 && j >= 0 && i < OSTN.cols - 1 && j < OSTN.rows - 1)) return null;
  if (!SE) { SE = unrow(OSTN.se); SN = unrow(OSTN.sn); }
  const dx = fx - i, dy = fy - j, k = j * OSTN.cols + i, c = OSTN.cols;
  const f = A => (1 - dx) * (1 - dy) * A[k] + dx * (1 - dy) * A[k + 1] + dx * dy * A[k + c + 1] + (1 - dx) * dy * A[k + c];
  return [f(SE), f(SN)];
}

// ---------- Helmert (outside the grid) ----------
const toXyz = (lat, lon, { a, e2 }) => { const s = Math.sin(lat), nu = a / Math.sqrt(1 - e2 * s * s); return [nu * Math.cos(lat) * Math.cos(lon), nu * Math.cos(lat) * Math.sin(lon), nu * (1 - e2) * s]; };
function fromXyz([x, y, z], { a, e2 }) {
  const p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - e2)), last;
  do { last = lat; const s = Math.sin(lat); lat = Math.atan2(z + e2 * a / Math.sqrt(1 - e2 * s * s) * s, p); } while (Math.abs(lat - last) > 1e-12);
  return [lat, Math.atan2(y, x)];
}
// WGS84 to OSGB36: the OS seven-parameter Helmert (k = -1 the other way, to well under a millimetre)
const H = { tx: -446.448, ty: 125.157, tz: -542.060, s: 20.4894e-6, rx: -0.1502 / 3600 * D2R, ry: -0.2470 / 3600 * D2R, rz: -0.8421 / 3600 * D2R };
const helmert = ([x, y, z], k = 1) => { const s = k * H.s, rx = k * H.rx, ry = k * H.ry, rz = k * H.rz;
  return [k * H.tx + (1 + s) * x - rz * y + ry * z, k * H.ty + rz * x + (1 + s) * y - rx * z, k * H.tz - ry * x + rx * y + (1 + s) * z]; };

// ---------- both ways ----------
// Latitude and longitude (degrees, WGS84 / ETRS89) to [easting, northing] (metres)
export function toBng(lat, lon) {
  const [x, y] = tmForward(lat * D2R, lon * D2R, ETM), s = shift(x, y);
  if (s) return [x + s[0], y + s[1]];
  const [la, lo] = fromXyz(helmert(toXyz(lat * D2R, lon * D2R, WGS)), AIRY);
  return tmForward(la, lo, BNG);
}
// [easting, northing] to [lat, lon] (degrees, WGS84 / ETRS89)
export function fromBng(e, n) {
  let x = e, y = n, s = shift(x, y);
  if (s) {
    for (let k = 0; k < 8 && s; k++) { x = e - s[0]; y = n - s[1]; s = shift(x, y); }
    if (s) { const [la, lo] = tmInverse(e - s[0], n - s[1], ETM); return [la / D2R, lo / D2R]; }
  }
  const [la, lo] = tmInverse(e, n, BNG), [a, b] = fromXyz(helmert(toXyz(la, lo, AIRY), -1), WGS);
  return [a / D2R, b / D2R];
}
