// Cropping the model (Max, 22/12/2026), two ways:
//   Model extent - opt.project.extent = [x0, y0, x1, y1] (National Grid, metres): the most that is ever shown of the
//     context, in plan, 3D, Model, Sketch and on the sheets. opt.project.crop === false leaves it set but not applied.
//     Our own buildings are never cut by it.
//   Section box - opt.project.section = { on, a, o, u, v, z }: a box along direction a (radians) from the point o
//     (E, N), with limits u and v along and across, and z in metres above our ground. It cuts everything in 3D (section.js).
//     A section line drawn in plan (secs.js) puts its own box in its place while it is open.
// Only what is drawn: the figures, sun hours and exports read the whole option. Here, the geometry, with no three.js.
import { signedArea } from './geom.js';

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export const LEAST = 0.5; // metres: the thinnest section box

// A sound section box or null
export function readSection(s) {
  const lim = (q, m) => Array.isArray(q) && q.length === 2 && q.every(v => num(v, -m, m)) && q[1] - q[0] >= LEAST - 1e-9;
  if (!s || typeof s !== 'object' || !num(s.a, -10, 10) || !Array.isArray(s.o) || s.o.length !== 2 || !s.o.every(v => num(v, -1e9, 1e9)) || !lim(s.u, 1e6) || !lim(s.v, 1e6) || !lim(s.z, 1e5)) return null;
  return { on: s.on !== false, a: s.a, o: [...s.o], u: [...s.u], v: [...s.v], z: [...s.z], ...(s.earth === true ? { earth: true } : {}) }; // earth: of a section line (secs.js)
}
// A box round outlines, from low to top, with a margin; the sides to whole 100 mm
export function boxRound(rings, a, low, top, m = 5) {
  const pts = rings.flat();
  if (!pts.length) return null;
  const c = Math.cos(a), s = Math.sin(a), o = [Math.round(pts[0][0]), Math.round(pts[0][1])], u = [Infinity, -Infinity], v = [Infinity, -Infinity], r = (x, f) => f(x * 10) / 10;
  for (const p of pts) { const x = p[0] - o[0], y = p[1] - o[1], i = x * c + y * s, j = -x * s + y * c; u[0] = Math.min(u[0], i); u[1] = Math.max(u[1], i); v[0] = Math.min(v[0], j); v[1] = Math.max(v[1], j); }
  return { on: true, a, o, u: [r(u[0] - m, Math.floor), r(u[1] + m, Math.ceil)], v: [r(v[0] - m, Math.floor), r(v[1] + m, Math.ceil)], z: [r(low, Math.floor), r(top, Math.ceil)] };
}
// The upright faces of a section box, or of an extent: { n: the normal, inwards; p: a corner; t: along the face; len }
export function facesOf(b) {
  if (Array.isArray(b)) return facesOf({ a: 0, o: [b[0], b[1]], u: [0, b[2] - b[0]], v: [0, b[3] - b[1]] });
  const c = Math.cos(b.a), s = Math.sin(b.a), at = (i, j) => [b.o[0] + i * c - j * s, b.o[1] + i * s + j * c], U = [c, s], V = [-s, c], neg = q => [-q[0], -q[1]];
  const lu = b.u[1] - b.u[0], lv = b.v[1] - b.v[0];
  return [
    { n: U, p: at(b.u[0], b.v[1]), t: neg(V), len: lv }, { n: neg(U), p: at(b.u[1], b.v[0]), t: V, len: lv },
    { n: V, p: at(b.u[0], b.v[0]), t: U, len: lu }, { n: neg(V), p: at(b.u[1], b.v[1]), t: neg(U), len: lu },
  ]; // t runs so that (t, up) turns anticlockwise seen from outside
}
export const depth = (f, q) => (q[0] - f.p[0]) * f.n[0] + (q[1] - f.p[1]) * f.n[1]; // metres inside a face, negative outside
export const holds = (faces, q, tol = 0) => faces.every(f => depth(f, q) >= -tol);
// An outline (or a triangle) cut by the faces, or null if nothing is left. Points may carry more than x and y
export function cutRing(pts, faces) {
  let ring = pts;
  for (const f of faces) {
    const d = ring.map(q => depth(f, q));
    if (d.every(x => x >= 0)) continue;
    const out = [];
    ring.forEach((a, i) => { const j = (i + 1) % ring.length, b = ring[j]; if (d[i] >= 0) out.push(a); if ((d[i] >= 0) !== (d[j] >= 0)) { const k = d[i] / (d[i] - d[j]); out.push(a.map((v, m) => v + (b[m] - v) * k)); } });
    ring = out;
    if (ring.length < 3) return null;
  }
  return ring === pts || Math.abs(signedArea(ring)) > 1e-4 ? ring : null;
}
// A line cut by the faces: [a, b] or null
export function cutLine(a, b, faces) {
  let k0 = 0, k1 = 1;
  for (const f of faces) {
    const p = depth(f, a), q = depth(f, b);
    if (p < 0 && q < 0) return null;
    if (p < 0) k0 = Math.max(k0, p / (p - q)); else if (q < 0) k1 = Math.min(k1, p / (p - q));
  }
  if (k0 >= k1) return null;
  const at = k => a.map((v, i) => v + (b[i] - v) * k);
  return [k0 ? at(k0) : a, k1 < 1 ? at(k1) : b];
}
// Where an upright face goes through outlines (with their courtyards): [[from, to], ...] in metres along it
export function through(rings, f) {
  const s = [];
  for (const r of rings) {
    const d = r.map(q => depth(f, q));
    r.forEach((a, i) => { const j = (i + 1) % r.length; if ((d[i] >= 0) !== (d[j] >= 0)) { const k = d[i] / (d[i] - d[j]), b = r[j]; s.push((a[0] + (b[0] - a[0]) * k - f.p[0]) * f.t[0] + (a[1] + (b[1] - a[1]) * k - f.p[1]) * f.t[1]); } });
  }
  s.sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < s.length; i += 2) { const a = Math.max(0, s[i]), b = Math.min(f.len, s[i + 1]); if (b - a > 1e-4) out.push([a, b]); }
  return out;
}
// The cut faces of a prism in a section box, so it reads as solid. rings: its outline and courtyards; z0, z1; levels: heights
// drawn as lines on the cut (the floors); tri(rings): triangles of the outline. off: how far in front of the cut (metres).
// Returns { tris: [[x, y, z], ...] three by three, anticlockwise from outside; lines: [[a, b], ...] }
export function capsOf({ rings, z0, z1, levels = [] }, box, tri, off = 0) {
  const tris = [], lines = [], F = facesOf(box), lo = Math.max(z0, box.z[0]), hi = Math.min(z1, box.z[1]);
  if (hi - lo < 1e-4) return { tris, lines };
  const xy = rings[0], d = F.map(f => xy.map(q => depth(f, q)));
  if (d.some(x => x.every(v => v < 0))) return { tris, lines }; // all outside
  const cut = d.some(x => x.some(v => v < 0));
  if (cut) for (const f of F) for (const [a, b] of through(rings, f)) {
    const at = (s, z, k = off) => [f.p[0] + f.t[0] * s - f.n[0] * k, f.p[1] + f.t[1] * s - f.n[1] * k, z], e = off + 0.02;
    tris.push(at(a, lo), at(b, lo), at(b, hi), at(a, lo), at(b, hi), at(a, hi));
    lines.push([at(a, lo, e), at(a, hi, e)], [at(b, lo, e), at(b, hi, e)]);
    for (const z of new Set([lo, hi, ...levels.filter(z => z > lo && z < hi)])) lines.push([at(a, z, e), at(b, z, e)]);
  }
  for (const [z, up] of [[box.z[1], 1], [box.z[0], -1]]) if (z > z0 + 1e-6 && z < z1 - 1e-6) { // the top and the underside
    for (const t of tri(rings)) {
      const p = cut ? cutRing(t, F) : t;
      if (!p) continue;
      const q = (signedArea(p) > 0) === (up > 0) ? p : [...p].reverse(), h = z + up * off;
      for (let i = 2; i < q.length; i++) tris.push([q[0][0], q[0][1], h], [q[i - 1][0], q[i - 1][1], h], [q[i][0], q[i][1], h]);
    }
    for (const r of rings) r.forEach((a, i) => { const l = cutLine(a, r[(i + 1) % r.length], F); if (l) lines.push(l.map(q => [q[0], q[1], z + up * (off + 0.02)])); });
  }
  return { tris, lines };
}
// The ground cut by upright faces, down to zb, and by a flat top at zt where it stands higher. high(p): its height or
// null; step: metres between the points read. Returns { tris, lines } as capsOf
export function groundCut(faces, high, zb, zt = Infinity, step = 2) {
  const tris = [], lines = [];
  for (const f of faces) {
    const n = Math.min(2000, Math.max(1, Math.ceil(f.len / step))), at = (s, z, k = 0) => [f.p[0] + f.t[0] * s - f.n[0] * k, f.p[1] + f.t[1] * s - f.n[1] * k, z];
    let was = null;
    for (let i = 0; i <= n; i++) {
      const s = f.len * i / n, q = at(s, 0), h = high([q[0] + f.n[0] * 0.01, q[1] + f.n[1] * 0.01]), z = h === null || h <= zb ? null : Math.min(h, zt);
      if (z !== null && was) { tris.push(at(was[0], zb), at(s, zb), at(s, z), at(was[0], zb), at(s, z), at(was[0], was[1])); lines.push([at(was[0], was[1] + 0.1, 0.04), at(s, z + 0.1, 0.04)], [at(was[0], zb, 0.02), at(s, zb, 0.02)]); }
      if (!i && z !== null) lines.push([at(-0.04, zb, 0.04), at(-0.04, z + 0.1, 0.04)]); // the upright edge at the corner: each face draws the one it starts at
      was = z === null ? null : [s, z];
    }
  }
  return { tris, lines };
}
// The parts of the terrain (terr.js) higher than zt, inside the faces, as flat triangles at zt
export function groundTop(t, g0, faces, zt) {
  const out = [], p = faces.flatMap(f => [f.p, [f.p[0] + f.t[0] * f.len, f.p[1] + f.t[1] * f.len]]), lim = (k, o, n) => [Math.max(0, Math.floor((Math.min(...p.map(q => q[k])) - o) / t.step)), Math.min(n - 2, Math.ceil((Math.max(...p.map(q => q[k])) - o) / t.step))];
  const [i0, i1] = lim(0, t.x0, t.nx), [j0, j1] = lim(1, t.y0, t.ny);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => { const z = t.z[b * t.nx + a]; return z === null ? null : [t.x0 + a * t.step, t.y0 + b * t.step, t.base + z / 10 - g0 - zt]; });
    if (c.includes(null) || c.every(q => q[2] <= 0)) continue;
    for (const v of [[c[0], c[1], c[2]], [c[0], c[2], c[3]]]) {
      const up = []; // the part above
      v.forEach((a, k) => { const b = v[(k + 1) % 3]; if (a[2] > 0) up.push(a); if ((a[2] > 0) !== (b[2] > 0)) { const m = a[2] / (a[2] - b[2]); up.push([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, 0]); } });
      const q = up.length > 2 && cutRing(up, faces);
      if (q) for (let k = 2; k < q.length; k++) for (const w of [q[0], q[k - 1], q[k]]) out.push([w[0], w[1], zt]);
    }
  }
  return out;
}
// Context buildings as the extent leaves them
export const cropContext = (list, faces) => list.flatMap(c => { const p = cutRing(c.points, faces); return !p ? [] : p === c.points ? [c] : [{ ...c, points: p }]; });
// The extent an underlay suggests: its drawing frame (a layer such as SHEET-FRAME), else all it takes
export function extentOf(u) {
  const f = new Set(u.layers.flatMap((l, i) => (/(^|[^a-z])(frame|border)([^a-z]|$)/i.test(l.name) && l.count ? [i] : []))), b = [Infinity, Infinity, -Infinity, -Infinity];
  if (f.size) for (let i = 0; i < u.segLayer.length; i++) if (f.has(u.segLayer[i])) for (const k of [0, 2]) { const x = u.segs[i * 4 + k], y = u.segs[i * 4 + k + 1]; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b[2] - b[0] >= 1 && b[3] - b[1] >= 1 ? b : u.box ? [...u.box] : null;
}
