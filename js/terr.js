// Terrain from Forma (forma.js) and trees, from Forma or from open maps (trees.js, Add trees), as context: seen in plan (contours, tree crowns) and in 3D (the ground
// with its contours, the trees), where they take and cast shadows. Not part of the option's buildings or figures. Kept per option until the project file
// exists (phase 1). Real coordinates in metres; heights in m AOD, drawn from the option's ground, which is
// opt.project.ground m AOD (0 in the tool). Our buildings stand on it (seat.js).
//   terrain - { x0, y0 (BNG of the first point), step (m), nx, ny, base (m AOD), z: [tenths of a metre above
//             base, row by row from the south-west; null where there is none], src }
//   trees   - [{ id, p: [E, N], aod (its foot), h (height), r (crown radius), src }]
import { CREDIT } from './trees.js';
import { sourcesOf } from './src.js';
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const MOST = 1000; // points a side
export const STEPS = [0.2, 0.5, 1, 2, 5]; // contour intervals offered, metres

// ---------- data, kept apart so it can be tested ----------
export function readTerrain(t) {
  if (!t || !num(t.x0, -1e9, 1e9) || !num(t.y0, -1e9, 1e9) || !num(t.step, 0.5, 1000) || !Number.isInteger(t.nx) || !Number.isInteger(t.ny)
    || t.nx < 2 || t.ny < 2 || t.nx > MOST || t.ny > MOST || !num(t.base, -500, 10000) || !Array.isArray(t.z) || t.z.length !== t.nx * t.ny) return null;
  if (!t.z.every(v => v === null || num(v, 0, 1e6))) return null;
  return { x0: t.x0, y0: t.y0, step: t.step, nx: t.nx, ny: t.ny, base: t.base, z: t.z, src: 'forma' };
}
export function readTrees(list) {
  return (Array.isArray(list) ? list : []).filter(t => typeof t?.id === 'string' && Array.isArray(t.p) && num(t.p[0], -1e9, 1e9) && num(t.p[1], -1e9, 1e9)
    && num(t.aod, -500, 10000) && num(t.h, 0.5, 100) && num(t.r, 0.2, 50))
    .map(t => ({ id: t.id.slice(0, 40), p: [t.p[0], t.p[1]], aod: t.aod, h: t.h, r: t.r, src: t.src === 'open' ? 'open' : 'forma' }));
}
// Puts the feet of the trees of Add trees, which come with no level, on the terrain there is, or on the site's ground
export function seatTrees(p) {
  const g = p.ground ?? p.terrain?.base ?? 0;
  if (p.trees) p.trees = p.trees.map(t => (t.src === 'open' ? { ...t, aod: Math.round(((p.terrain && terrainAt(p.terrain, t.p[0], t.p[1])) ?? g) * 1000) / 1000 } : t));
}
// Height (m AOD) of the terrain at a BNG point, or null
export function terrainAt(t, e, n) {
  const fx = (e - t.x0) / t.step, fy = (n - t.y0) / t.step, i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= t.nx - 1 || j >= t.ny - 1) return null;
  const q = (a, b) => t.z[b * t.nx + a], h = [q(i, j), q(i + 1, j), q(i, j + 1), q(i + 1, j + 1)];
  if (h.some(v => v === null)) return null;
  const u = fx - i, v = fy - j;
  return t.base + ((h[0] * (1 - u) + h[1] * u) * (1 - v) + (h[2] * (1 - u) + h[3] * u) * v) / 10;
}
// Height of the terrain at a point as its mesh is drawn, two triangles a cell, in m AOD, or null
export function meshAt(t, e, n) {
  const fx = (e - t.x0) / t.step, fy = (n - t.y0) / t.step, i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= t.nx - 1 || j >= t.ny - 1) return null;
  const q = (a, b) => t.z[b * t.nx + a], a = q(i, j), b = q(i + 1, j), c = q(i, j + 1), d = q(i + 1, j + 1), u = fx - i, v = fy - j;
  if ([a, b, c, d].some(x => x === null)) return null;
  return t.base + (u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v) / 10;
}
// One of the two triangles of a cell of the mesh, as height(e, n) in m AOD; null where there is no terrain. right: the one
// to the south-east of its diagonal
function facet(t, i, j, right) {
  if (i < 0 || j < 0 || i >= t.nx - 1 || j >= t.ny - 1) return null;
  const k = j * t.nx + i, a = t.z[k], b = t.z[k + 1], c = t.z[k + t.nx], d = t.z[k + t.nx + 1];
  if (a === null || b === null || c === null || d === null) return null;
  const [p, q] = right ? [b - a, d - b] : [d - c, c - a];
  return (e, n) => t.base + (a + p * ((e - t.x0) / t.step - i) + q * ((n - t.y0) / t.step - j)) / 10;
}
// A straight line laid on the terrain as its mesh is drawn: cut wherever it crosses a side of a triangle, so no part of it goes
// under the ground. Returns [[p, q], ...], points [E, N, z above g0]. Cuts that change the height by less than `tol` are left
// out. flat(e, n): the height above g0 where there is no terrain.
export function layLine(t, g0, a, b, tol = 0.005, flat = () => 0) {
  const F = q => [(q[0] - t.x0) / t.step, (q[1] - t.y0) / t.step], [ax, ay] = F(a), [bx, by] = F(b), cut = [0, 1];
  const cross = (s, e, lo, hi) => { if (Math.abs(e - s) < 1e-9) return; for (let v = Math.max(lo, Math.ceil(Math.min(s, e))); v <= Math.min(hi, Math.max(s, e)); v++) cut.push((v - s) / (e - s)); };
  cross(ax, bx, 0, t.nx - 1); cross(ay, by, 0, t.ny - 1); cross(ax - ay, bx - by, 1 - t.ny, t.nx - 1); // the diagonals
  const ks = cut.filter(k => k >= 0 && k <= 1).sort((x, y) => x - y).filter((k, i, l) => !i || k - l[i - 1] > 1e-9), at = k => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const runs = []; // unbroken lengths, as [k, z]
  for (let i = 1; i < ks.length; i++) {
    const k = (ks[i - 1] + ks[i]) / 2, x = ax + (bx - ax) * k, y = ay + (by - ay) * k, h = facet(t, Math.floor(x), Math.floor(y), x - Math.floor(x) >= y - Math.floor(y));
    const [p, q] = [ks[i - 1], ks[i]].map(v => [v, h ? h(...at(v)) - g0 : flat(...at(v))]), last = runs.at(-1);
    if (last && Math.abs(last.at(-1)[1] - p[1]) < 1e-6) last.push(q); else runs.push([p, q]);
  }
  const thin = l => { // only the points that matter
    const [p, q] = [l[0], l.at(-1)]; let far = 0, at = 0;
    for (let i = 1; i < l.length - 1; i++) { const d = Math.abs(l[i][1] - p[1] - (q[1] - p[1]) * (l[i][0] - p[0]) / (q[0] - p[0])); if (d > far) { far = d; at = i; } }
    return far <= tol ? [p, q] : [...thin(l.slice(0, at + 1)).slice(0, -1), ...thin(l.slice(at))];
  };
  return runs.flatMap(l => { const r = thin(l).map(([k, z]) => [...at(k), z]); return r.slice(1).map((q, i) => [r[i], q]); });
}
// The triangles tris ([[p, q, r], ...] in E, N) laid on the terrain in the same way, as [E, N, z above g0] three by three; at 0
// where there is no terrain
export function layArea(t, g0, tris) {
  const out = [], side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const steps = (lo, hi, o, n) => { const l = [lo]; for (let i = Math.max(0, Math.ceil((lo - o) / t.step)); i < n && o + i * t.step < hi; i++) if (o + i * t.step > lo) l.push(o + i * t.step); l.push(hi); return l; };
  for (let s of tris) {
    if (Math.abs(side(...s)) < 1e-9) continue;
    if (side(...s) < 0) s = [s[0], s[2], s[1]];
    const xs = steps(Math.min(...s.map(q => q[0])), Math.max(...s.map(q => q[0])), t.x0, t.nx), ys = steps(Math.min(...s.map(q => q[1])), Math.max(...s.map(q => q[1])), t.y0, t.ny);
    for (let v = 1; v < ys.length; v++) for (let u = 1; u < xs.length; u++) {
      const i = Math.floor(((xs[u - 1] + xs[u]) / 2 - t.x0) / t.step), j = Math.floor(((ys[v - 1] + ys[v]) / 2 - t.y0) / t.step);
      let p = [[xs[u - 1], ys[v - 1]], [xs[u], ys[v - 1]], [xs[u], ys[v]], [xs[u - 1], ys[v]]];
      for (let k = 0; k < 3 && p.length; k++) p = half(p, q => side(s[k], s[(k + 1) % 3], q));
      if (p.length < 3) continue;
      const diag = q => (q[0] - t.x0) / t.step - i - ((q[1] - t.y0) / t.step - j);
      for (const right of facet(t, i, j, true) ? [true, false] : [null]) {
        const f = right === null ? p : half(p, q => (right ? 1 : -1) * diag(q)), h = right === null ? () => g0 : facet(t, i, j, right);
        for (let k = 2; k < f.length; k++) for (const q of [f[0], f[k - 1], f[k]]) out.push([q[0], q[1], h(...q) - g0]);
      }
    }
  }
  return out;
}
// The part of a convex outline where f is not negative
function half(p, f) {
  const out = [];
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], u = f(a), v = f(b); if (u >= 0) out.push(a); if ((u > 0 && v < 0) || (u < 0 && v > 0)) { const k = u / (u - v); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } });
  return out;
}
// Contour lines every `every` metres: { lines: [[x0, y0, x1, y1, level (m AOD)], ...] in BNG, major: the same, every fifth line },
// by marching squares over the grid
export function contours(t, every = 1) {
  const lines = [], major = [], H = (i, j) => { const v = t.z[j * t.nx + i]; return v === null ? null : t.base + v / 10; };
  for (let j = 0; j < t.ny - 1; j++) for (let i = 0; i < t.nx - 1; i++) {
    const c = [H(i, j), H(i + 1, j), H(i + 1, j + 1), H(i, j + 1)];
    if (c.some(v => v === null)) continue;
    const lo = Math.min(...c), hi = Math.max(...c), p = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    for (let n = Math.ceil(lo / every - 1e-9); n * every <= hi + 1e-9; n++) {
      const lv = n * every;
      const pts = [];
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4];
        if ((a < lv) !== (b < lv)) { const f = (lv - a) / (b - a), A = p[k], B = p[(k + 1) % 4]; pts.push([t.x0 + (A[0] + (B[0] - A[0]) * f) * t.step, t.y0 + (A[1] + (B[1] - A[1]) * f) * t.step]); }
      }
      const to = n % 5 === 0 ? major : lines;
      for (let k = 0; k + 1 < pts.length; k += 2) to.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], lv]);
    }
  }
  return { lines, major };
}

// ---------- in the page ----------
// ctx: view, opt(), change(f), toast(text), panel (an element for the line on the right)
export function makeTerrain(ctx) {
  const { view } = ctx, el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const terr = () => ctx.opt().project.terrain || null, trees = () => ctx.opt().project.trees || [], ground = () => ctx.opt().project.ground ?? terr()?.base ?? 0;
  // what shows, a choice of each computer: terrain, trees, context buildings, and the contour interval
  const show = (() => { try { return { t: true, tr: true, b: true, d: true, step: 1, ...JSON.parse(localStorage.getItem('kca-context-show') || '{}') }; } catch { return { t: true, tr: true, b: true, d: true, step: 1 }; } })();
  if (!STEPS.includes(show.step)) show.step = 1;
  const keep = () => localStorage.setItem('kca-context-show', JSON.stringify(show));
  let cont = null, contKey = null, parts = null, partsOf = null, meshKey = '', panelKey = '';

  const lines = t => { if (contKey?.[0] !== t || contKey[1] !== show.step) { cont = contours(t, show.step); cont.tags = tagsOf(cont.major); contKey = [t, show.step]; } return cont; };
  // Heights written on the major contours: at most one every 120 m along each, kept as [x, y, angle, level]
  function tagsOf(major) {
    const out = [], R = 120;
    for (const q of major) {
      const len = Math.hypot(q[2] - q[0], q[3] - q[1]); if (len < 2) continue;
      const m = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
      if (out.some(o => o[3] === q[4] && Math.hypot(o[0] - m[0], o[1] - m[1]) < R)) continue;
      out.push([m[0], m[1], Math.atan2(q[3] - q[1], q[2] - q[0]), q[4]]);
    }
    return out;
  }
  // in plan or 3D: drawn over the terrain, upright, with the level in m AOD
  // In 3D, whether a context building or the terrain stands between the camera and a point (BNG, z from our 0):
  // the ray is tested against the prisms in plan and walked over the terrain grid, far faster than their meshes
  const boxes = new WeakMap(); // the box of each context building in plan, while it is the same object
  function blocked(p, z) {
    const e = view.cam.position, a = [e.x + view.o[0], e.y + view.o[1], e.z], d = [p[0] - a[0], p[1] - a[1], z - a[2]], len = Math.hypot(d[0], d[1]);
    if (len < 1) return false;
    const end = 1 - Math.min(0.5, 3 / len); // the last metres: the ground the point sits on
    const zAt = k => a[2] + d[2] * k;
    const x0 = Math.min(a[0], p[0]), x1 = Math.max(a[0], p[0]), y0 = Math.min(a[1], p[1]), y1 = Math.max(a[1], p[1]);
    if (show.b) for (const c of ctx.opt().project.context || []) {
      let b = boxes.get(c); if (!b) { const xs = c.points.map(q => q[0]), ys = c.points.map(q => q[1]); boxes.set(c, b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]); }
      if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
      const lo = c.base - (c.foot || 0), hi = c.base + c.h, q = c.points;
      for (let i = 0; i < q.length; i++) { // where the ray crosses a side, is it between the foot and the top?
        const u = q[i], v = q[(i + 1) % q.length], s = [v[0] - u[0], v[1] - u[1]], den = d[0] * s[1] - d[1] * s[0];
        if (Math.abs(den) < 1e-12) continue;
        const k = ((u[0] - a[0]) * s[1] - (u[1] - a[1]) * s[0]) / den, m = ((u[0] - a[0]) * d[1] - (u[1] - a[1]) * d[0]) / den;
        if (k > 0 && k < end && m >= 0 && m <= 1) { const h = zAt(k); if (h >= lo && h <= hi) return true; }
      }
    }
    const t = show.t ? terr() : null;
    if (t) { const g0 = ground(), n = Math.ceil(len / (t.step / 2)); for (let i = 1; i < n * end; i++) { const k = i / n, h = terrainAt(t, a[0] + d[0] * k, a[1] + d[1] * k); if (h !== null && h - g0 > zAt(k) + 0.2) return true; } }
    return false;
  }
  function labels() {
    const t = show.t ? terr() : null; if (!t) return;
    const c = lines(t), g = view.g, g0 = ground(), plan = view.mode === 'plan', dec = show.step < 1 ? 1 : 0;
    for (const [x, y, a, lv] of c.tags) {
      if (view.crop?.gone([x, y], lv - g0, false)) continue;
      if (!plan && !view.ahead([x, y], lv - g0)) continue; // behind the camera: it would show in the sky
      const p = view.toScreen([x, y], plan ? undefined : lv - g0);
      if (!p.every(Number.isFinite) || p[0] < -40 || p[1] < -40 || p[0] > view.w + 40 || p[1] > view.h + 40) continue;
      if (!plan) { if (blocked([x, y], lv - g0 + 0.3) || view.hidden([x, y], lv - g0 + 0.3)) continue; } // behind a building or a hill
      const q = view.toScreen([x + Math.cos(a), y + Math.sin(a)], plan ? undefined : lv - g0);
      let ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      g.save(); g.translate(p[0], p[1]); g.rotate(ang);
      view.text(lv.toFixed(dec), 0, 0, { size: 10, colour: '#8a6f4a' });
      g.restore();
    }
  }

  function under() {
    if (view.mode !== 'plan') return;
    const t = show.t ? terr() : null, g = view.g, S = p => view.toScreen(p);
    const [a, b, c, d] = [[0, 0], [view.w, 0], [view.w, view.h], [0, view.h]].map(([x, y]) => view.toWorld(x, y));
    const x0 = Math.min(a[0], b[0], c[0], d[0]), x1 = Math.max(a[0], b[0], c[0], d[0]), y0 = Math.min(a[1], b[1], c[1], d[1]), y1 = Math.max(a[1], b[1], c[1], d[1]);
    if (t) {
      lines(t);
      const px = Math.hypot(...[0, 1].map(k => S([1, 0])[k] - S([0, 0])[k])); // pixels a metre
      const draw = (ls, w, col) => {
        g.beginPath();
        for (const s of ls) { if (Math.max(s[0], s[2]) < x0 || Math.min(s[0], s[2]) > x1 || Math.max(s[1], s[3]) < y0 || Math.min(s[1], s[3]) > y1) continue; const p = S([s[0], s[1]]), q = S([s[2], s[3]]); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
        g.lineWidth = w; g.strokeStyle = col; g.stroke();
      };
      if (px * show.step > 0.4) draw(cont.lines, 0.6, '#e2d6c3'); // once they are a few pixels apart
      draw(cont.major, 1, '#cdb89a'); // every fifth
      if (!view.study) labels(); // too large for the small plans of a shadow study
    }
    if (show.tr && trees().length) {
      g.beginPath();
      for (const tr of trees()) { if (tr.p[0] < x0 - tr.r || tr.p[0] > x1 + tr.r || tr.p[1] < y0 - tr.r || tr.p[1] > y1 + tr.r) continue; const p = S(tr.p), r = Math.hypot(...[0, 1].map(k => S([tr.p[0] + tr.r, tr.p[1]])[k] - p[k])); g.moveTo(p[0] + r, p[1]); g.arc(p[0], p[1], r, 0, 2 * Math.PI); }
      g.fillStyle = 'rgba(134, 179, 120, 0.35)'; g.fill(); g.lineWidth = 0.8; g.strokeStyle = '#6f9a62'; g.stroke();
    }
  }

  // In 3D: the terrain as one mesh, from the option's ground, with its contours, and the trees as simple crowns on trunks
  function build3d(T) {
    const T0 = show.t ? terr() : null, TR = show.tr ? trees().filter(q => !view.crop || view.crop.inside(q.p)) : [];
    if (!T0 && !TR.length) return;
    const F = view.crop?.faces() || null, far = (...q) => !!F && F.some(f => q.every(p => (p[0] - f.p[0]) * f.n[0] + (p[1] - f.p[1]) * f.n[1] < 0)); // all of it outside the model extent: left out; what crosses it is cut when drawn
    const k = JSON.stringify([F && F.map(f => f.p), view.o, ground(), show.t, show.tr, show.step, terr() ? [terr().x0, terr().y0, terr().nx, terr().z.length, terr().base] : 0, trees().length, trees()[0]?.p]);
    if (!parts || k !== meshKey || partsOf?.[0] !== terr() || partsOf?.[1] !== trees()) {
      for (const m of parts || []) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } // the two faces of the terrain share one geometry: disposing twice is harmless
      parts = []; partsOf = [terr(), trees()];
      const o = view.o, g0 = ground(), t = T0;
      if (t) {
        const pos = new Float32Array(t.nx * t.ny * 3), idx = [];
        for (let j = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++) { const v = t.z[j * t.nx + i], n = 3 * (j * t.nx + i); pos[n] = t.x0 + i * t.step - o[0]; pos[n + 1] = t.y0 + j * t.step - o[1]; pos[n + 2] = v === null ? 0 : t.base + v / 10 - g0 - 0.05; }
        for (let j = 0; j < t.ny - 1; j++) for (let i = 0; i < t.nx - 1; i++) {
          const a = j * t.nx + i, b = a + 1, c = a + t.nx, d = c + 1;
          if ([a, b, c, d].some(q => t.z[q] === null)) continue;
          const x = t.x0 + i * t.step, y = t.y0 + j * t.step, e = t.step; if (far([x, y], [x + e, y], [x + e, y + e], [x, y + e])) continue;
          idx.push(a, b, d, a, d, c);
        }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const m = new T.Mesh(g, new T.MeshLambertMaterial({ color: '#eeebe3', polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
        // seen from below, as in Forma: almost clear, so the buildings show through
        const u = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#d8d4c8', side: T.BackSide, transparent: true, opacity: 0.25, depthWrite: false }));
        m.userData = { keep: true, terrain: true }; u.userData = { keep: true }; parts.push(m, u);
        // the contours on it, as in plan, a little above so they are not lost in it
        const c = lines(t), seg = (all, col, op) => {
          const ls = F ? all.filter(q => !far([q[0], q[1]], [q[2], q[3]])) : all;
          const a = new Float32Array(ls.length * 6);
          ls.forEach((q, n) => { const z = q[4] - g0 + 0.05; a.set([q[0] - o[0], q[1] - o[1], z, q[2] - o[0], q[3] - o[1], z], n * 6); });
          const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.BufferAttribute(a, 3));
          const l = new T.LineSegments(lg, new T.LineBasicMaterial({ color: col, transparent: true, opacity: op })); l.userData = { keep: true }; return l;
        };
        parts.push(seg(c.lines, '#b9a587', 0.55), seg(c.major, '#9c8462', 0.9));
      }
      if (TR.length) {
        // one crown and one trunk, repeated straight into two meshes: there can be 16,000
        const shape = g => { const n = g.index ? g.toNonIndexed() : g, a = n.getAttribute('position').array; return a; };
        const ball = shape(new T.IcosahedronGeometry(1, 1)), stick = shape(new T.CylinderGeometry(0.15, 0.2, 1, 6).rotateX(Math.PI / 2));
        const crowns = new Float32Array(TR.length * ball.length), trunks = new Float32Array(TR.length * stick.length);
        const put = (to, at, a, x, y, z, sx, sz) => { for (let i = 0; i < a.length; i += 3) { to[at + i] = a[i] * sx + x; to[at + i + 1] = a[i + 1] * sx + y; to[at + i + 2] = a[i + 2] * sz + z; } };
        TR.forEach((tr, n) => {
          const z0 = tr.aod - g0, cr = Math.min(tr.r, tr.h * 0.45), cz = z0 + tr.h - cr, x = tr.p[0] - o[0], y = tr.p[1] - o[1];
          put(crowns, n * ball.length, ball, x, y, cz, tr.r, cr); put(trunks, n * stick.length, stick, x, y, (z0 + cz) / 2, 1, cz - z0);
        });
        const merge = pos => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };
        const c = new T.Mesh(merge(crowns), new T.MeshLambertMaterial({ color: '#9cc18f', flatShading: true })), s = new T.Mesh(merge(trunks), new T.MeshLambertMaterial({ color: '#8a7560' }));
        c.userData = { keep: true }; s.userData = { keep: true }; parts.push(c, s);
      }
      meshKey = k;
    }
    for (const m of parts) { m.userData.ext = true; view.masses.add(m); } // each, so the shadows find them as meshes
  }

  function refresh() {
    const t = terr(), n = trees().length, nb = (ctx.opt().project.context || []).length, src = sourcesOf(ctx.opt().project), seated = ctx.opt().project.seat !== false, k = JSON.stringify([!!t, n, nb, show, seated, ground(), src.map(q => q.key + q.from), trees().filter(q => q.src !== 'open').length]);
    if (k === panelKey) return;
    panelKey = k;
    if (!t && !n && !nb) return ctx.panel.replaceChildren();
    const redraw = () => { keep(); panelKey = ''; refresh(); if (view.mode === '3d') view.build3d?.(); view.draw(); };
    const tick = (key, text, title) => { const b = el('input', { type: 'checkbox', checked: show[key] }); b.onchange = () => { show[key] = b.checked; redraw(); }; return el('label', { title }, b, ' ' + text); };
    const f = x => x.toLocaleString('en-GB');
    const rows = [];
    if (nb) rows.push(el('div', { className: 'hrow' }, tick('b', `Buildings (${f(nb)})`, 'Show the context buildings in plan and 3D. A choice of this computer; they still count in Sun hours')));
    if (t) {
      const sel = el('select', { title: 'Contour interval', 'aria-label': 'Contour interval' }, ...STEPS.map(v => new Option(`every ${String(v).replace('.', '.')} m`, v)));
      sel.value = String(show.step); sel.onchange = () => { show.step = +sel.value; redraw(); };
      sel.style.width = 'auto';
      rows.push(el('div', { className: 'hrow' }, tick('t', 'Terrain', 'Show the terrain: contours in plan, the ground in 3D. A choice of this computer'), el('span', { className: 'fill' }), sel));
    }
    if (t) rows.push(el('div', { className: 'hrow' }, tick('d', 'Underlays on the terrain in 3D', 'In 3D, lay the lines of the underlays on the terrain, so the terrain does not hide them. Only how they are drawn: the underlays stay flat, and in plan nothing changes. Untick for level 0')));
    if (t) { // part of the option, not of this computer
      const b = el('input', { type: 'checkbox', id: 'tseat', checked: seated });
      b.onchange = () => { const on = b.checked; b.blur(); ctx.change(() => { const p = ctx.opt().project; if (on) delete p.seat; else p.seat = false; }); };
      rows.push(el('div', { className: 'hrow' }, el('label', { title: 'Every building of ours comes down to the first corner that touches the terrain and runs down until all its corners are in the ground. Saved with the option. Untick to stand them all on 0' }, b, ' Our buildings on the terrain')));
    }
    if (n) rows.push(el('div', { className: 'hrow' }, tick('tr', `Trees (${f(n)})`, 'Show the trees in plan and 3D. A choice of this computer')));
    if (t || n) {
      const open = trees().some(q => q.src === 'open'), btns = [];
      const button = (text, f, said) => { const b = el('button', { textContent: text }); b.onclick = () => { b.blur(); ctx.change(() => { f(ctx.opt().project); }); ctx.toast(said + ' Ctrl+Z brings them back.'); }; btns.push(b); };
      if (t) button('Remove terrain', p => { delete p.terrain; for (const c of p.context || []) if (c.src === 'forma') c.base = 0; if (p.trees) p.trees = p.trees.map(q => ({ ...q, aod: ground() })); }, 'Terrain removed; the Forma buildings and the trees stand on the flat ground.');
      if (n) button('Remove trees', p => { delete p.trees; }, 'Trees removed.');
      rows.push(el('p', { className: 'note', textContent: t ? `Terrain every ${t.step} m from Forma. Our ground, 0, is at ${ground().toFixed(2)} m AOD, the terrain at the site; context buildings stand at their real levels. ${seated ? 'Each of ours has its ground floor where the first corner of its footprint touches the terrain, the highest one, and runs down from there until all its corners are in the ground; that part is not a storey and has no area.' : 'Ours stand on 0.'} Close contours (0.2 or 0.5 m) only show the grid's detail.` : open ? '' : 'Trees from an older Forma import: Add trees brings the real ones in their place.' }), ...(open ? [el('p', { className: 'note', textContent: `Trees from LIDAR and Forest Research maps: real places and heights, but in groups and woods their number and places are an estimate. Not a tree survey. ${CREDIT}` })] : []), el('p', { className: 'hbtns' }, ...btns));
    }
    // where each dataset comes from and how accurate it is (src.js)
    if (src.length) rows.push(el('details', { className: 'srcs' }, el('summary', { textContent: 'Sources and accuracy' }),
      ...src.map(q => el('p', { className: 'note' }, el('b', { textContent: `${q.what}: ` }), `${q.name}, ${q.by}${q.from ? ` (${q.from})` : ''}. ${q.acc}`))));
    // the Forma export the option holds, with buttons to take it off (all of it, or its buildings only)
    const p0 = ctx.opt().project, fb = (p0.context || []).filter(c => c.src === 'forma').length, ft = trees().filter(q => q.src !== 'open').length, fi = p0.forma || {};
    const top = [];
    if (fb || t || ft) {
      const when = fi.date ? `, imported ${fi.date.split('-').reverse().join('/')}` : '';
      const off = (text, title, f, said) => { const b = el('button', { textContent: text, title }); b.onclick = () => { b.blur(); ctx.change(() => f(ctx.opt().project)); ctx.toast(said + ' Ctrl+Z brings it back.', 8000); }; return b; };
      const all = off('Remove Forma import', 'Take off everything that came from this Forma export: its buildings and the terrain (and the trees of an older Forma import). Trees from Add trees, parcels and underlays stay', p => {
        p.context = (p.context || []).filter(c => c.src !== 'forma'); if (!p.context.length) delete p.context;
        p.gone = (p.gone || []).filter(c => c.src !== 'forma'); if (!p.gone.length) delete p.gone; // and its demolished ones
        delete p.terrain; delete p.forma;
        if (p.trees) { p.trees = p.trees.filter(q => q.src === 'open'); if (!p.trees.length) delete p.trees; }
        seatTrees(p); // the trees of Add trees, on the flat ground
      }, 'Forma import removed: its buildings and the terrain. Our buildings stand on 0 again.');
      const btns = [all];
      if (fb && (t || ft)) btns.push(off('Remove buildings only', 'Take off the Forma buildings and keep the terrain and the trees', p => { p.context = (p.context || []).filter(c => c.src !== 'forma'); if (!p.context.length) delete p.context; p.gone = (p.gone || []).filter(c => c.src !== 'forma'); if (!p.gone.length) delete p.gone; }, 'Forma buildings removed; the terrain and the trees stay.'));
      top.push(el('p', { className: 'note' }, el('b', { textContent: 'Forma: ' }), `${fi.file || 'imported before the file name was kept'}${when}` + ` (${[fb && `${f(fb)} buildings`, t && 'terrain', ft && `${f(ft)} trees`].filter(Boolean).join(', ')}).`), el('p', { className: 'hbtns' }, ...btns));
    }
    ctx.panel.replaceChildren(...top, el('p', { className: 'note', textContent: 'Show:' }), ...rows);
  }
  // for the underlay lines in 3D (view.syncDrape)
  const drapeAt = (e, n) => { const t = terr(), h = t && terrainAt(t, e, n); return h == null ? null : h - ground(); };
  const drapeKey = () => { const t = show.t && show.d && terr(); return t ? [t.x0, t.y0, t.nx, t.base, t.z.length, ground(), t.z[t.z.length >> 1]] : null; };
  // the terrain as it is drawn in 3D and our 0, for our own lines on the ground (site.js, restrict.js), or null
  const land = () => { const t = show.t && terr(); return t ? { t, g0: ground() } : null; };
  // the height of the terrain at a BNG point, m AOD, or null (spot heights, the cursor)
  const heightAt = p => { const t = terr(); return t ? terrainAt(t, p[0], p[1]) : null; };
  return { under, build3d, refresh, drapeAt, drapeKey, land, heightAt, ground, after: () => { if (view.mode === '3d') labels(); }, get shown() { return show.t && !!terr(); }, get buildings() { return show.b; }, get treesShown() { return show.tr; } };
}
