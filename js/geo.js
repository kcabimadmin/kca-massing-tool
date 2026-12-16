// Where the project is on the Earth: British National Grid to latitude and longitude, the angle between
// grid north and true north, and the clock (time zone with summer time) for the sun.
const D2R = Math.PI / 180;
// Ordnance Survey National Grid: Airy 1830 ellipsoid, transverse Mercator (OS guide, annexe C)
const A = 6377563.396, B = 6356256.909, F0 = 0.9996012717, LAT0 = 49 * D2R, LON0 = -2 * D2R, E0 = 400000, N0 = -100000;
const E2 = (A * A - B * B) / (A * A), NN = (A - B) / (A + B);

// Plausible National Grid coordinates (metres), so a small local drawing is not taken for one
export const isBng = (e, n) => e > 1e5 && e < 7e5 && n > 1e4 && n < 1.25e6;

function arc(lat) { // meridional arc M
  const n = NN, d = lat - LAT0, s = lat + LAT0;
  return B * F0 * ((1 + n + 1.25 * n * n + 1.25 * n ** 3) * d - (3 * n + 3 * n * n + 2.625 * n ** 3) * Math.sin(d) * Math.cos(s)
    + (1.875 * n * n + 1.875 * n ** 3) * Math.sin(2 * d) * Math.cos(2 * s) - 35 / 24 * n ** 3 * Math.sin(3 * d) * Math.cos(3 * s));
}
// Easting and northing (metres) to latitude and longitude (degrees, on OSGB36: within about 100 m of WGS84,
// far closer than the sun needs)
export function bngToLatLon(e, n) {
  let lat = LAT0, m = 0;
  do { lat = (n - N0 - m) / (A * F0) + lat; m = arc(lat); } while (Math.abs(n - N0 - m) > 1e-5);
  const s = Math.sin(lat), t = Math.tan(lat), sec = 1 / Math.cos(lat);
  const nu = A * F0 / Math.sqrt(1 - E2 * s * s), rho = A * F0 * (1 - E2) / (1 - E2 * s * s) ** 1.5, eta2 = nu / rho - 1;
  const VII = t / (2 * rho * nu), VIII = t / (24 * rho * nu ** 3) * (5 + 3 * t * t + eta2 - 9 * t * t * eta2), IX = t / (720 * rho * nu ** 5) * (61 + 90 * t * t + 45 * t ** 4);
  const X = sec / nu, XI = sec / (6 * nu ** 3) * (nu / rho + 2 * t * t), XII = sec / (120 * nu ** 5) * (5 + 28 * t * t + 24 * t ** 4), XIIA = sec / (5040 * nu ** 7) * (61 + 662 * t * t + 1320 * t ** 4 + 720 * t ** 6);
  const d = e - E0;
  return { lat: (lat - VII * d * d + VIII * d ** 4 - IX * d ** 6) / D2R, lon: (LON0 + X * d - XI * d ** 3 + XII * d ** 5 - XIIA * d ** 7) / D2R, nu, rho };
}
// Location from a point of the drawing in National Grid: lat, lon, and north = how far true north is turned
// from grid north (the drawing's Y axis), in degrees anticlockwise (west of grid north is positive)
export function fromBng(e, n) {
  const p = bngToLatLon(e, n), q = bngToLatLon(e, n + 10);
  const north = Math.atan2((q.lon - p.lon) * Math.cos(p.lat * D2R) * p.nu, (q.lat - p.lat) * p.rho) / D2R;
  return { lat: round(p.lat, 4), lon: round(p.lon, 4), north: round(north, 3), zone: 'Europe/London' };
}
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

// ---------- the clock ----------
const fmts = new Map();
const fmt = (zone, name) => {
  const k = zone + name;
  if (!fmts.has(k)) fmts.set(k, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', ...(name ? { timeZoneName: 'short' } : {}) }));
  return fmts.get(k);
};
export const zoneOk = z => { try { return typeof z === 'string' && !!z && !!fmt(z, false); } catch { return false; } };
const wall = (zone, t) => { const o = {}; for (const p of fmt(zone, false).formatToParts(new Date(t))) o[p.type] = +p.value; return Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute); };
// Hours from UTC of the clock in `zone` at a clock time (hour, decimal) of a day, this year
export function utcOffset(zone, month, day, hour, year = new Date().getFullYear()) {
  if (!zoneOk(zone)) return 0;
  const t = Date.UTC(year, month - 1, day) + hour * 3600000, off = u => (wall(zone, u) - u) / 3600000;
  const o = off(t); return off(t - o * 3600000);
}
// Short name of the clock then, such as GMT or BST
export function zoneName(zone, month, day, hour, year = new Date().getFullYear()) {
  if (!zoneOk(zone)) return '';
  const t = Date.UTC(year, month - 1, day) + (hour - utcOffset(zone, month, day, hour, year)) * 3600000;
  return fmt(zone, true).formatToParts(new Date(t)).find(p => p.type === 'timeZoneName')?.value || '';
}
