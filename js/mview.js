// Model view: the 3D view as a photograph of a physical model. Our buildings, the context buildings and trees,
// and the terrain each in a wood picked by the team (or white card), on a plinth with a dark edge, under a studio light with soft
// shadows and ambient occlusion. Everything is drawn in the browser: each frame is the average of many
// renders, each lit from a slightly different direction (the key light) and from two points of the sky,
// so the shadows soften and corners darken as in a photograph. Export PNG writes the view at high resolution.
// Nothing here changes the option; the plinth size is a choice of each computer.
import * as T from '../lib/three.module.js';
import { View } from './view.js';
import { tierLevels } from './model.js';
import { terrainAt } from './terr.js';
import { along } from './seat.js';
import { depth } from './crop.js';
import { inside } from './geom.js';
import { TREES, TREE_DEFAULT, shapes, stance, dice } from './mtree.js';

export const PLINTHS = { tight: [1.25, 15], medium: [1.8, 30], wide: [2.8, 50] }; // times the scheme's half size, plus metres
const LIVE = 48, PRINT = 160; // renders averaged on screen and for the PNG
const STILL = [[0.35, 0.2, 0.91], [-0.3, -0.25, 0.92]]; // the two sky lights of the steady render
// The frame of Export PNG, as in a render program's safe frame: a width to height ratio, or none for the whole view.
// 'page': the picture on a page of Presentation (pres.js: 392 × 250 mm on A3)
export const FRAMES = [['view', 'Frame: whole view', 0], ['page', 'Frame: Presentation page', 392 / 250], ['a', 'Frame: A3 / A4 (√2 : 1)', Math.SQRT2], ['16:9', 'Frame: 16 : 9', 16 / 9], ['3:2', 'Frame: 3 : 2', 3 / 2], ['4:3', 'Frame: 4 : 3', 4 / 3], ['1:1', 'Frame: square', 1], ['4:5', 'Frame: 4 : 5 upright', 4 / 5]];
export const frameOf = id => FRAMES.find(f => f[0] === id) || FRAMES[0];
// The largest rectangle of that ratio in the view, centred, in CSS pixels
export function frameRect(ratio, W, H) {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  const w = Math.min(W, H * ratio), h = w / ratio;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
// The size of the PNG for a frame of the view: L pixels on its long side; and where it is in the whole view drawn at that scale
export function pngBox(view, ratio, L) {
  const f = frameRect(ratio, view.w, view.h), a = f.w / f.h, w = Math.round(a >= 1 ? L : L * a), h = Math.round(a >= 1 ? L / a : L), k = w / f.w;
  return { w, h, crop: { W: Math.round(view.w * k), H: Math.round(view.h * k), x: Math.round(f.x * k), y: Math.round(f.y * k) } };
}
export const PNG_SIZES = [4000, 8000, 12000]; // pixels on the long side of the PNG, made in tiles so any graphics card can
const TILE = 2048; // the largest piece rendered at once
// The same random numbers for every tile of a PNG, so the soft shadows match across the joins
function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// The woods for the three parts of the model: photographs of real sheets, made seamless (tex/); tile: the size of
// one photograph on the model, as a share of the plinth, so the grain reads at model scale
export const WOODS = [
  { id: 'panel', name: 'Panel', file: 'tex/panel.jpg', tile: 0.4 },
  { id: 'balsa1', name: 'Balsa, pale', file: 'tex/balsa1.jpg', tile: 0.1 },
  { id: 'balsa2', name: 'Balsa, natural', file: 'tex/balsa2.jpg', tile: 0.1 },
  { id: 'balsa3', name: 'Balsa, warm', file: 'tex/balsa3.jpg', tile: 0.1 },
  { id: 'balsa4', name: 'Balsa, honey', file: 'tex/balsa4.jpg', tile: 0.1 },
  { id: 'balsa5', name: 'Balsa, toasted', file: 'tex/balsa5.jpg', tile: 0.1 },
  { id: 'card', name: 'White card', colour: '#f6f4ef' },
];
export const WOOD_DEFAULT = { base: 'panel', context: 'balsa1', proposal: 'balsa4' };
// Texture coordinates in metres for a triangle soup: tops by plan position, sides by length and height
export function planarUv(pos) {
  const uv = [];
  for (let i = 0; i < pos.length; i += 9) {
    const a = pos.slice(i, i + 3), b = pos.slice(i + 3, i + 6), c = pos.slice(i + 6, i + 9);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    const flat = Math.abs(n[2]) / l > 0.5, alongX = Math.abs(n[1]) > Math.abs(n[0]);
    for (const q of [a, b, c]) uv.push(flat ? q[0] : alongX ? q[0] : q[1], flat ? q[1] : q[2]);
  }
  return uv;
}

// ---------- geometry, kept apart so it can be tested ----------
// The plinth: a rectangle along the main direction a (radians) around the scheme (and the site boundary)
// { c: [E, N], a, hu, hv } or null when there is nothing to show
export function plinthOf(rings, a, size = 'medium') {
  const u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]], pts = rings.flat();
  if (!pts.length) return null;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) { const x = p[0] * u[0] + p[1] * u[1], y = p[0] * v[0] + p[1] * v[1]; u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, y); v1 = Math.max(v1, y); }
  const [k, pad] = PLINTHS[size] || PLINTHS.medium, up = x => Math.ceil(x / 5) * 5;
  const half = Math.max((u1 - u0) / 2, (v1 - v0) / 2, 10), hu = up(Math.max((u1 - u0) / 2, half * 0.6) * k + pad), hv = up(Math.max((v1 - v0) / 2, half * 0.6) * k + pad);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { c: [cu * u[0] + cv * v[0], cu * u[1] + cv * v[1]], a, hu, hv };
}
// The plinth made smaller so it stays inside the model extent (faces: crop.js), but never smaller than the scheme
export function plinthIn(P, rings, faces) {
  if (!P || !faces) return P;
  const pts = rings.flat().map(p => toLocal(P, p)), least = [0, 1].map(k => Math.max(...pts.map(q => Math.abs(q[k]))) + 2);
  for (let k = 1; k >= 0; k -= 0.02) {
    const Q = { ...P, hu: Math.max(least[0], P.hu * k), hv: Math.max(least[1], P.hv * k) };
    if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([i, j]) => faces.every(f => depth(f, toReal(Q, [i * Q.hu, j * Q.hv])) >= 0)) || (Q.hu === least[0] && Q.hv === least[1])) return Q;
  }
  return P;
}
// Real coordinates to the plinth's own (along, across, from its centre), and back
export const toLocal = (P, p) => { const dx = p[0] - P.c[0], dy = p[1] - P.c[1], c = Math.cos(P.a), s = Math.sin(P.a); return [dx * c + dy * s, -dx * s + dy * c]; };
export const toReal = (P, q) => { const c = Math.cos(P.a), s = Math.sin(P.a); return [P.c[0] + q[0] * c - q[1] * s, P.c[1] + q[0] * s + q[1] * c]; };
// An outline cut by the plinth's edge (Sutherland-Hodgman against its four sides), in real coordinates; null if nothing is left
export function cutToPlinth(P, pts) {
  let ring = pts.map(p => toLocal(P, p));
  for (const [k, lim] of [[0, P.hu], [0, -P.hu], [1, P.hv], [1, -P.hv]]) {
    const ins = q => (lim > 0 ? q[k] <= lim : q[k] >= lim), out = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], ia = ins(a), ib = ins(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (lim - a[k]) / (b[k] - a[k]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    ring = out;
    if (ring.length < 3) return null;
  }
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2 < 1 ? null : ring.map(q => toReal(P, q));
}

// The ground as stacked sheets, one per contour, as a model is cut. H: heights (m from our ground) on a grid of
// nu x nv cells over the plinth, row by row from (-hu, -hv); step: the contour interval (0: a flat board at 0);
// g0: our ground in m AOD, so the sheets fall on whole contours; board: the thickness under the lowest sheet.
// Returns { tris: [[u, v, z], ...] three by three, zb: the underside, at(u, v): the height of the top there }
export function sheets(H, nu, nv, hu, hv, step, g0 = 0, board = 1) {
  let lo = Infinity, hi = -Infinity;
  for (const h of H) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
  if (!(step > 0) || hi - lo < 1e-6) { lo = hi = step > 0 ? lo : 0; step = 1; }
  while ((hi - lo) / step > 80) step *= 2; // no more than 80 sheets
  const L0 = Math.floor((lo + g0) / step + 1e-9) * step - g0, n = Math.max(1, Math.ceil((hi - L0) / step - 1e-9)), zb = L0 - board;
  const du = 2 * hu / nu, dv = 2 * hv / nv, U = i => -hu + i * du, V = j => -hv + j * dv, h = (i, j) => H[j * (nu + 1) + i];
  const tris = [], quad = (a, b, z0, z1) => tris.push([...a, z0], [...b, z0], [...b, z1], [...a, z0], [...b, z1], [...a, z1]);
  for (let k = 0; k < n; k++) {
    const L = L0 + k * step, Ln = L + step, below = k ? L - step : zb, last = k === n - 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const cs = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], z = cs.map(([a, b]) => h(a, b));
      if (k && Math.max(...z) < L) continue; // not reached by this sheet
      // the edge of the plinth: each sheet shows in section, also under the sheets above, so the sides are closed
      for (let m = 0; m < 4; m++) {
        const A = cs[m], B = cs[(m + 1) % 4], onRim = (m === 0 && j === 0) || (m === 1 && i === nu - 1) || (m === 2 && j === nv - 1) || (m === 3 && i === 0);
        if (!onRim) continue;
        const za = k ? z[m] : L, zz = k ? z[(m + 1) % 4] : L, pa = [U(A[0]), V(A[1])], pb = [U(B[0]), V(B[1])];
        if (za < L && zz < L) continue;
        const cut = (zz - za) ? (L - za) / (zz - za) : 0, x = [pa[0] + (pb[0] - pa[0]) * cut, pa[1] + (pb[1] - pa[1]) * cut];
        quad(za >= L ? pa : x, zz >= L ? pb : x, below, L);
      }
      if (!last && Math.min(...z) >= Ln) continue; // under the next sheet
      const poly = []; // the part of the cell at or above L, with a flag on the points that lie on the contour
      for (let m = 0; m < 4; m++) {
        const A = cs[m], B = cs[(m + 1) % 4], za = k ? z[m] : L, zb2 = k ? z[(m + 1) % 4] : L;
        if (za >= L) poly.push({ p: [U(A[0]), V(A[1])], c: false });
        if ((za >= L) !== (zb2 >= L)) { const t = (L - za) / (zb2 - za); poly.push({ p: [U(A[0]) + (U(B[0]) - U(A[0])) * t, V(A[1]) + (V(B[1]) - V(A[1])) * t], c: true }); }
      }
      if (poly.length < 3) continue;
      for (let m = 1; m + 1 < poly.length; m++) tris.push([...poly[0].p, L], [...poly[m].p, L], [...poly[m + 1].p, L]);
      for (let m = 0; m < poly.length; m++) { const a = poly[m], b = poly[(m + 1) % poly.length]; if (a.c && b.c) quad(b.p, a.p, below, L); } // the cut edge of the sheet
    }
  }
  const at = (u, v) => { // the top of the sheets at a point
    const i = Math.min(nu - 1, Math.max(0, Math.floor((u + hu) / du))), j = Math.min(nv - 1, Math.max(0, Math.floor((v + hv) / dv))), fu = Math.min(1, Math.max(0, (u + hu) / du - i)), fv = Math.min(1, Math.max(0, (v + hv) / dv - j));
    const x = (h(i, j) * (1 - fu) + h(i + 1, j) * fu) * (1 - fv) + (h(i, j + 1) * (1 - fu) + h(i + 1, j + 1) * fu) * fv;
    return Math.min(L0 + (n - 1) * step, Math.max(L0, L0 + Math.floor((x - L0) / step + 1e-9) * step));
  };
  return { tris, zb, at };
}
// A groove of width w along a closed outline (plinth coordinates) on a top given by at(u, v): flat strips that
// step up and down with the sheets. Returns [u, v, z] three by three.
export function groove(ring, at, w) {
  const out = [], pts = [];
  for (let k = 0; k < ring.length; k++) { // points about every metre
    const a = ring[k], b = ring[(k + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l));
    for (let m = 0; m < n; m++) pts.push([a[0] + (b[0] - a[0]) * m / n, a[1] + (b[1] - a[1]) * m / n]);
  }
  pts.push(pts[0]);
  const strip = (a, b, z) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w / 2, ny = (b[0] - a[0]) / l * w / 2;
    const A = [a[0] + nx, a[1] + ny, z], B = [b[0] + nx, b[1] + ny, z], C = [b[0] - nx, b[1] - ny, z], D = [a[0] - nx, a[1] - ny, z]; out.push(A, B, C, A, C, D); };
  const tri = (p, q, r) => { if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0) out.push(p, r, q); else out.push(p, q, r); }; // turning the same way as the strips
  const cross = (p, q, z0) => { let lo = 0, hi = 1; for (let i = 0; i < 16; i++) { const t = (lo + hi) / 2; if (Math.abs(at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) - z0) < 1e-6) lo = t; else hi = t; } return (lo + hi) / 2; };
  const seg = (a, b, za, zz, d) => { // split where the sheet changes, so the groove stays on top of each sheet up to its edge
    if (Math.abs(za - zz) < 1e-6) return strip(a, b, za);
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], zm = at(...m);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / l * w / 2, (b[0] - a[0]) / l * w / 2];
    const side = sg => [[a[0] + sg * n[0], a[1] + sg * n[1]], [b[0] + sg * n[0], b[1] + sg * n[1]]];
    const one = (Math.abs(zm - za) < 1e-6 || Math.abs(zm - zz) < 1e-6) && [1, -1].every(sg => { const [p, q] = side(sg); return Math.abs(at(...p) - za) < 1e-6 && Math.abs(at(...q) - zz) < 1e-6; });
    if (!one && d < 8) { seg(a, m, za, zm, d + 1); seg(m, b, zm, zz, d + 1); return; }
    // one step: the groove ends on each sheet along the sheet's edge, as cut by the laser, and runs down that edge
    const lo = za < zz ? -1 : 1, X = [1, -1].map(sg => { const [p, q] = side(sg), t = one ? cross(p, q, za) : 0.5; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; });
    const [L, R] = X, [aL, bL] = side(1), [aR, bR] = side(-1), e = [(b[0] - a[0]) / l * 0.03 * lo, (b[1] - a[1]) / l * 0.03 * lo]; // the riser just in front of the edge, on the lower side
    tri([aL[0], aL[1], za], [L[0], L[1], za], [R[0], R[1], za]); tri([aL[0], aL[1], za], [R[0], R[1], za], [aR[0], aR[1], za]);
    tri([L[0], L[1], zz], [bL[0], bL[1], zz], [bR[0], bR[1], zz]); tri([L[0], L[1], zz], [bR[0], bR[1], zz], [R[0], R[1], zz]);
    const Le = [L[0] + e[0], L[1] + e[1]], Re = [R[0] + e[0], R[1] + e[1]];
    out.push([Le[0], Le[1], za], [Re[0], Re[1], za], [Re[0], Re[1], zz], [Le[0], Le[1], za], [Re[0], Re[1], zz], [Le[0], Le[1], zz]);
  };
  for (let k = 0; k + 1 < pts.length; k++) seg(pts[k], pts[k + 1], at(...pts[k]), at(...pts[k + 1]), 0);
  // The corners mitred, so the groove turns as one cut (bevelled where the corner is very sharp)
  const ring2 = ring.filter((q, k) => Math.hypot(q[0] - ring[(k + 1) % ring.length][0], q[1] - ring[(k + 1) % ring.length][1]) > 1e-6), h = w / 2;
  for (let k = 0; k < ring2.length; k++) {
    const a = ring2[(k + ring2.length - 1) % ring2.length], c = ring2[k], b = ring2[(k + 1) % ring2.length];
    const l1 = Math.hypot(c[0] - a[0], c[1] - a[1]), l2 = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const n1 = [-(c[1] - a[1]) / l1, (c[0] - a[0]) / l1], n2 = [-(b[1] - c[1]) / l2, (b[0] - c[0]) / l2];
    const bl = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]); if (bl < 1e-6) continue; // turning straight back
    const bi = [(n1[0] + n2[0]) / bl, (n1[1] + n2[1]) / bl], cs = bi[0] * n1[0] + bi[1] * n1[1]; if (cs > 0.9999) continue; // straight on
    const z = at(...c), C = [c[0], c[1], z];
    for (const sg of [1, -1]) {
      const P1 = [c[0] + sg * n1[0] * h, c[1] + sg * n1[1] * h, z], P2 = [c[0] + sg * n2[0] * h, c[1] + sg * n2[1] * h, z];
      if (cs < 0.3) { tri(C, P1, P2); continue; }
      const Mi = [c[0] + sg * bi[0] * h / cs, c[1] + sg * bi[1] * h / cs, z];
      tri(C, P1, Mi); tri(C, Mi, P2);
    }
  }
  return out;
}

// Saves a PNG where the user says, or to the downloads folder
export async function savePng(blob, name, what, toast) {
  try {
    const h = window.showSaveFilePicker && await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }] })
      .catch(e => { if (e.name === 'SecurityError') return null; throw e; }); // the browser only asks where within seconds of the click: after a long PNG, to the downloads folder
    if (h) {
      const w = await h.createWritable(); await w.write(blob); await w.close();
      toast(`Saved ${h.name} (${what}).`, 6000);
    } else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast(`Saved to your downloads folder (${what}).`, 6000);
    }
  } catch (e) { if (e.name !== 'AbortError') toast(`Not saved: ${e.message}`, 8000); else toast('Not saved.', 2000); }
}
// Option - what - 2026-12-21.png
export function pngName(option, what, d = new Date()) {
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${(option || 'Option').replace(/[\\/:*?"<>|]/g, '-').trim()} - ${what} - ${day}.png`;
}

// ---------- in the page ----------
// ctx: view, opt(), terrainOn(), contextOn(), treesOn(), step() (contour interval, m), axis() (radians), toast(text, ms)
export function makeModelView(ctx) {
  const { view } = ctx, r = view.r;
  let on = false, size = localStorage.getItem('kca-plinth') || 'medium';
  if (!PLINTHS[size]) size = 'medium';
  let scene = null, key = '', ver = 0, n = 0, busy = false, ticking = false, sky = [], sphere = null, rnd = Math.random, hi = false;
  let pngSize = +localStorage.getItem('kca-model-png'); if (!PNG_SIZES.includes(pngSize)) pngSize = 8000;
  let bare = localStorage.getItem('kca-model-bare') === '1'; // Export PNG with a transparent background, to set the model on another picture
  const targets = { w: 0, h: 0, pass: null, acc: [null, null] };

  // Materials: three, one for each part of the model, picked from the team's woods (tex/, photographs of real
  // sheets) or white card; a choice of each computer. The grain is sized to the plinth when the model is made.
  const pick = (() => { try { return { ...WOOD_DEFAULT, ...JSON.parse(localStorage.getItem('kca-model-woods') || '{}') }; } catch { return { ...WOOD_DEFAULT }; } })();
  for (const k of Object.keys(WOOD_DEFAULT)) if (!WOODS.some(w => w.id === pick[k])) pick[k] = WOOD_DEFAULT[k];
  const loader = new T.TextureLoader();
  const matOf = (id, extra = {}) => {
    const w = WOODS.find(x => x.id === id), m = new T.MeshStandardMaterial({ color: w.file ? '#ffffff' : w.colour, roughness: 0.88, metalness: 0, ...extra });
    if (w.file) { const t = loader.load(w.file, () => view.draw()); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; m.map = t; m.userData.tile = w.tile; }
    return m;
  };
  const mat = {
    laser: new T.MeshStandardMaterial({ color: '#3b2a1e', roughness: 1, metalness: 0, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    edge: new T.MeshStandardMaterial({ color: '#3f3229', roughness: 0.7, metalness: 0 }),
  };
  const setMat = (role, id) => {
    const key = { base: 'board', context: 'card', proposal: 'timber' }[role], old = mat[key];
    if (old) { old.map?.dispose(); old.dispose(); }
    mat[key] = matOf(id, role === 'base' ? { side: T.DoubleSide } : {});
  };
  for (const k of Object.keys(WOOD_DEFAULT)) setMat(k, pick[k]);
  mat.tree = new T.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.92, metalness: 0 }); // each tree brings its colour
  let tree = localStorage.getItem('kca-model-trees'); if (!TREES.some(x => x.id === tree)) tree = TREE_DEFAULT;
  mat.sawn = ['#cdbb9e', '#b8916a'].map(color => new T.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 })); // cut faces: the context's and ours, darker than the woods
  const backdrop = (() => { // a studio backdrop, lighter at the top
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256);
    l.addColorStop(0, '#f4f2ee'); l.addColorStop(1, '#d6d1c9'); g.fillStyle = l; g.fillRect(0, 0, 4, 256);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })();

  // Lights: a key light that moves a little each render (soft shadows), two sky lights that go round the
  // sky (ambient occlusion), and a faint fill so nothing is black
  const key1 = new T.DirectionalLight('#fff4e6', 8), skyL = [new T.DirectionalLight('#f1f4fb', 1.7), new T.DirectionalLight('#f1f4fb', 1.7)];
  const fill = new T.HemisphereLight('#ffffff', '#cfc8bd', 0.8);
  for (const [l, s] of [[key1, 4096], ...skyL.map(l => [l, 2048])]) { l.castShadow = true; l.shadow.mapSize.set(s, s); l.shadow.bias = 0; } // no depth bias: it let light in under the foot of each wall; the normal bias (fit) keeps the faces clean

  // Fullscreen passes: one to average, one to show (tone, sRGB, a faint vignette)
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), quadScene = new T.Scene();
  quad.frustumCulled = false; quadScene.add(quad);
  const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const mix = new T.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, w: { value: 1 } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: 'uniform sampler2D a, b; uniform float w; varying vec2 vUv; void main() { gl_FragColor = mix(texture2D(a, vUv), texture2D(b, vUv), w); }' });
  // The edges of the buildings: drawn where the normal or the distance jumps, in a render of normals and
  // distances (edgeMat), over the buildings and their outline; ew: their width in pixels, 0 for none
  const show = new T.ShaderMaterial({ defines: { R: 1 }, uniforms: { a: { value: null }, k: { value: 0.52 }, e: { value: null }, px: { value: new T.Vector2() }, ew: { value: 0 }, bare: { value: 0 }, back: { value: 0 }, full: { value: new T.Vector4(0, 0, 1, 1) } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D a, e; uniform float k, ew, bare, back; uniform vec4 full; uniform vec2 px; varying vec2 vUv;
      vec3 tone(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      float ink(vec2 uv) { // how far this pixel is from the nearest edge, as a share of the line: 1 on the line, 0 off it
        float best = 1e9;
        for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) {
          vec2 o = vec2(float(x), float(y)); float q = dot(o, o);
          if (q < best && texture2D(e, uv + o * px).r > 0.5) best = q;
        }
        return clamp(ew * 0.5 + 0.5 - sqrt(best), 0.0, 1.0);
      }
      void main() {
        vec4 s = texture2D(a, vUv); vec2 fu = full.xy + vUv * full.zw; // fu: where in the whole picture, as a PNG is made in tiles
        if (back > 0.5) s = vec4(s.rgb + pow(mix(vec3(0.839, 0.820, 0.788), vec3(0.957, 0.949, 0.933), fu.y), vec3(2.2)) * (1.0 - s.a), 1.0); // the studio backdrop, once over the whole picture
        float sa = bare > 0.5 ? s.a : 1.0; // bare: no backdrop, the average holds how much of the pixel the model covers
        vec3 c = tone((bare > 0.5 ? s.rgb / max(s.a, 1e-4) : s.rgb) * k); vec2 d = fu - 0.5; if (bare < 0.5) c *= 1.0 - 0.18 * dot(d, d) * 2.0;
        c = srgb(c);
        float ia = ew > 0.0 ? 0.85 * ink(vUv) * min(1.0, ew) : 0.0, oa = ia + sa * (1.0 - ia); // a solid line of even width, on the screen colours (after sRGB) so it reads dark also on dark woods
        gl_FragColor = vec4((vec3(0.09, 0.07, 0.05) * ia + c * sa * (1.0 - ia)) / max(oa, 1e-4), oa);
      }` });
  // The edges one pixel wide, from the normals and distances: a crease (the normal turns) or a step in the distance
  // beyond what the surface's own slope gives, next to our buildings or the context; specks with no neighbours are left out
  const thin = new T.ShaderMaterial({ uniforms: { e: { value: null }, px: { value: new T.Vector2() }, po: { value: 0 }, ps: { value: 0 } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D e; uniform vec2 px; uniform float po, ps; varying vec2 vUv; // po, ps: a pixel's size in metres, fixed (axonometric) and per metre away (perspective)
      float dn(vec4 a, vec4 b) { return 1.0 - dot(a.rgb * 2.0 - 1.0, b.rgb * 2.0 - 1.0); }
      vec4 at(vec2 uv) { // a lone pixel unlike the four round it, which agree, is taken as them: where two volumes meet flush, a hidden face inside can win a pixel here and there (a row of dots)
        vec4 c = texture2D(e, uv), l = texture2D(e, uv - vec2(px.x, 0.0)), r = texture2D(e, uv + vec2(px.x, 0.0)), d = texture2D(e, uv - vec2(0.0, px.y)), u = texture2D(e, uv + vec2(0.0, px.y));
        return dn(c, l) > 0.3 && max(max(dn(l, r), dn(l, d)), dn(l, u)) < 0.05 && abs(l.a - r.a) + abs(d.a - u.a) < 0.02 * abs(l.a) + 0.05 ? vec4(l.rgb, 0.5 * (l.a + r.a)) : c;
      }
      float z(vec4 p) { return abs(p.a) < 1e-6 ? 1e9 : abs(p.a); }
      float ours(vec4 p) { return step(1e-6, p.a); } // our buildings and the context carry a positive distance
      float pair(vec4 a, vec4 b, vec4 c) { // between b and c, with a the pixel before b
        if (ours(b) + ours(c) < 0.5) return 0.0;
        float zb = z(b), zc = z(c), za = z(a), guess = zb + clamp(zb - za, -0.5 * zb, 0.5 * zb);
        float near = min(zb, zc), dz = abs(zc - guess), dn = 1.0 - dot(b.rgb * 2.0 - 1.0, c.rgb * 2.0 - 1.0);
        return max(step(0.3, dn), step(max(0.25, 3.0 * (po + ps * near)), dz)); // a step in metres, not as a share of the distance: also a roof against the ground behind it, however far the camera
      }
      float E(vec2 uv) { vec4 b = at(uv); return max(pair(at(uv - vec2(px.x, 0.0)), b, at(uv + vec2(px.x, 0.0))), pair(at(uv - vec2(0.0, px.y)), b, at(uv + vec2(0.0, px.y)))); }
      void main() {
        float m = E(vUv), n = 0.0;
        if (m > 0.5) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) if (x != 0 || y != 0) n += E(vUv + vec2(float(x), float(y)) * px);
        gl_FragColor = vec4(vec3(step(1.5, n) * m), 1.0);
      }` });
  const edgeMat = [0, 1, 0, 1].map((m, i) => new T.ShaderMaterial({ uniforms: { m: { value: m } }, clipping: i === 1 || i === 2, side: T.DoubleSide, // 1 and 2: what the section box cuts; 3: its cut faces
    vertexShader: 'varying vec3 vN; varying float vZ;\n#include <clipping_planes_pars_vertex>\nvoid main() { vec4 q = vec4(position, 1.0);\n#ifdef USE_INSTANCING\nq = instanceMatrix * q;\n#endif\nvN = normalize(normalMatrix * normal); vec4 mvPosition = modelViewMatrix * q;\n#include <clipping_planes_vertex>\nvZ = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }',
    fragmentShader: 'uniform float m; varying vec3 vN; varying float vZ;\n#include <clipping_planes_pars_fragment>\nvoid main() {\n#include <clipping_planes_fragment>\nvec3 n = normalize(gl_FrontFacing ? vN : -vN); gl_FragColor = vec4(n * 0.5 + 0.5, m > 0.5 ? vZ : -vZ); }' }));
  let ew = +(localStorage.getItem('kca-model-edge') ?? 1);
  if (!(ew >= 0 && ew <= 4)) ew = 1;
  // How thick the engraved lines are, as a share of their usual width: the site boundaries and the underlay
  // and the soft dark where the buildings meet the ground (contact)
  const LINES = { site: 0.5, under: 1, contact: 1 };
  const lines = (() => { try { return { ...LINES, ...JSON.parse(localStorage.getItem('kca-model-lines') || '{}') }; } catch { return { ...LINES }; } })();
  for (const k in LINES) if (!(lines[k] >= 0 && lines[k] <= 3)) lines[k] = LINES[k];

  // ---------- the model ----------
  function rings() {
    const o = ctx.opt(), out = o.buildings.flatMap(b => b.tiers.map(t => t.outline.points));
    for (const s of [o.project.site, ...(Array.isArray(o.project.sites) ? o.project.sites : [])]) if (s?.points) out.push(s.points);
    return out;
  }
  // Made again when the view's 3D is (after each change), or the plinth, direction or what is shown changes
  const b3 = view.build3d.bind(view);
  view.build3d = (...a) => { b3(...a); ver++; };
  function build() {
    const k = JSON.stringify([ver, hi, view.o, size, ctx.axis(), ctx.terrainOn(), ctx.contextOn(), ctx.treesOn(), tree, ctx.step(), view.crop?.key, lines, view.underlays.map(u => [u.name, u.on, u.layers.map(l => (l.on ? 1 : 0)).join('')])]);
    if (scene && k === key) return scene;
    if (scene) scene.traverse(m => { if (m.isMesh) { m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); if (m.userData.dispose) { m.material.map?.dispose(); m.material.dispose(); } } });
    key = k;
    scene = new T.Scene(); scene.background = backdrop;
    scene.add(key1, key1.target, fill, ...skyL, ...skyL.map(l => l.target));
    const o = view.o, p = ctx.opt().project, P = plinthIn(plinthOf(rings(), ctx.axis(), size), rings(), view.crop?.faces());
    if (!P) { sphere = new T.Sphere(new T.Vector3(), 50); return scene; }
    const grain = (g, z) => { const q = g.getAttribute('position').array.slice(); for (let i = 2; i < q.length; i += 3) q[i] += z; g.setAttribute('uv', new T.Float32BufferAttribute(planarUv(q), 2)); return g; }; // the grain by real height: it runs on across volumes that are flush
    const add = (g, m, edge = false) => { const x = new T.Mesh(g, m); x.castShadow = x.receiveShadow = true; x.userData.edge = edge; scene.add(x); return x; };
    const loc = q => [q[0] - o[0], q[1] - o[1]];
    // What the section box cuts, as the model sawn through; the base stays whole
    const cut = view.crop?.box && view.crop.cuts(), saw = (l, m) => {
      const q = []; for (let i = 0; i < l.length; i += 3) { const t = l.slice(i, i + 3); if (t.every(v => Math.abs(toLocal(P, v)[0]) <= P.hu + 0.1 && Math.abs(toLocal(P, v)[1]) <= P.hv + 0.1)) for (const v of t) q.push(...loc(v), v[2]); }
      if (!q.length) return;
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q, 3)); g.computeVertexNormals(); g.setAttribute('uv', new T.Float32BufferAttribute(planarUv(q), 2));
      add(g, m, true).userData.cut = true;
    };
    for (const x of cut ? cut.ours : []) saw(x.tris, mat.sawn[1]);
    // The ground: the terrain cut to the plinth in sheets, one for each contour, as a model is built; or a flat board at 0
    const tr = ctx.terrainOn() ? p.terrain : null, g0 = p.ground ?? tr?.base ?? 0, span = 2 * Math.max(P.hu, P.hv), board = Math.max(1, span * 0.012);
    const nu = tr ? Math.min(200, Math.max(2, Math.ceil(2 * P.hu / tr.step))) : 1, nv = tr ? Math.min(200, Math.max(2, Math.ceil(2 * P.hv / tr.step))) : 1;
    const H = new Float64Array((nu + 1) * (nv + 1));
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = toReal(P, [-P.hu + 2 * P.hu * i / nu, -P.hv + 2 * P.hv * j / nv]), h = tr ? terrainAt(tr, q[0], q[1]) : null; H[j * (nu + 1) + i] = h === null ? 0 : h - g0; }
    const S = sheets(H, nu, nv, P.hu, P.hv, tr ? ctx.step() : 0, g0, board);
    // Our buildings, down to the lowest sheet under their outline
    const lowest = ring => Math.min(...along(ring).map(q => S.at(...toLocal(P, q))));
    const feet = []; // the outlines that stand on the ground, for the contact shadow
    for (const b of ctx.opt().buildings) {
      const lv = tierLevels(b, view.rules);
      for (const t of b.tiers) { const l = lv.get(t.id); if (!l) continue; const z = t.on ? l.from : Math.min(l.foot, lowest(t.outline.points)), m = add(grain(View.solid(t, { from: z, to: l.to }, o), z), mat.timber, true); m.position.z = z; const under = t.on && b.tiers.find(u => u.id === t.on); feet.push(under ? { ring: t.outline.points, z, on: under.outline.points } : { ring: t.outline.points }); }
    }
    const pos = [];
    for (const q of S.tris) { const w = loc(toReal(P, q)); pos.push(w[0], w[1], q[2]); }
    const gg = new T.BufferGeometry(); gg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals();
    gg.setAttribute('uv', new T.Float32BufferAttribute(planarUv(pos), 2)); // for the grain of the panel
    add(gg, mat.board);
    const zb = S.zb;
    for (const m of [mat.board, mat.card, mat.timber]) if (m.map) { const t = span * m.userData.tile; m.map.repeat.set(1 / t, 1 / t); } // the grain at the scale of a model of this size
    // The underlay (the CAD drawing under the plan) engraved in the tops of the sheets, as by a laser: drawn on a
    // picture of the plinth and laid over the ground
    const ul = lines.under > 0 && view.underlays.filter(u => u.on && u.segs?.length);
    if (ul?.length) {
      const A = 2 * P.hu / (2 * P.hv), S0 = hi ? Math.min(8192, r.capabilities.maxTextureSize) : 4096, W = A >= 1 ? S0 : Math.round(S0 * A), Hh = A >= 1 ? Math.round(S0 / A) : S0, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
      const g = cv.getContext('2d'); g.strokeStyle = 'rgba(48,32,22,0.88)'; g.lineWidth = Math.max(1.5, Math.max(W, Hh) * 0.0008) * lines.under; g.lineCap = 'round'; g.beginPath();
      const X = q => { const l = toLocal(P, q); return [(l[0] + P.hu) / (2 * P.hu) * W, (1 - (l[1] + P.hv) / (2 * P.hv)) * Hh]; };
      let any = 0;
      for (const u of ul) for (let i = 0; i < u.segLayer.length; i++) {
        if (!u.layers[u.segLayer[i]]?.on) continue;
        const a = X([u.segs[i * 4], u.segs[i * 4 + 1]]), b = X([u.segs[i * 4 + 2], u.segs[i * 4 + 3]]);
        if ((a[0] < 0 && b[0] < 0) || (a[0] > W && b[0] > W) || (a[1] < 0 && b[1] < 0) || (a[1] > Hh && b[1] > Hh)) continue;
        g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); any++;
      }
      g.stroke();
      if (any) {
        const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
        const tp = [], tu = [];
        for (let i = 0; i < S.tris.length; i += 3) {
          const q = S.tris.slice(i, i + 3);
          if (!(Math.abs(q[0][2] - q[1][2]) < 1e-9 && Math.abs(q[0][2] - q[2][2]) < 1e-9) || Math.abs(q[0][2] - zb) < 1e-9) continue; // tops only
          for (const v of q) { const w = loc(toReal(P, v)); tp.push(w[0], w[1], v[2]); tu.push((v[0] + P.hu) / (2 * P.hu), (v[1] + P.hv) / (2 * P.hv)); }
        }
        const eg = new T.BufferGeometry(); eg.setAttribute('position', new T.Float32BufferAttribute(tp, 3)); eg.setAttribute('uv', new T.Float32BufferAttribute(tu, 2)); eg.computeVertexNormals();
        const em = new T.Mesh(eg, new T.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        em.receiveShadow = true; em.userData.dispose = true; scene.add(em);
      }
    }
    // The plinth under it: a little wider, with a dark edge
    const e = span * 0.012, eh = Math.max(2, span * 0.05), c = loc(P.c);
    const base = add(new T.BoxGeometry(2 * (P.hu + e), 2 * (P.hv + e), eh), mat.edge);
    base.position.set(c[0], c[1], zb - eh / 2); base.rotation.z = P.a;
    // The site boundaries, engraved in the ground as by a laser: the site reads as a piece that lifts out
    const sites = [...(Array.isArray(p.sites) ? p.sites : []), ...(p.site ? [p.site] : [])].filter(x => x?.points?.length > 2);
    if (sites.length && lines.site > 0) {
      const top = (u, v) => S.at(u, v), wid = Math.max(0.05, span * 0.0021 * lines.site), lp = [];
      for (const x of sites) for (const q of groove(x.points.map(r => toLocal(P, r)), top, wid)) { const w = loc(toReal(P, q)); lp.push(w[0], w[1], q[2] + 0.04); }
      const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(lp, 3)); lg.computeVertexNormals();
      const m = new T.Mesh(lg, mat.laser); m.receiveShadow = true; scene.add(m);
    }
    // Context buildings, cut at the plinth's edge
    if (cut && ctx.contextOn()) saw(cut.context.tris, mat.sawn[0]);
    for (const x of ctx.contextOn() ? (view.crop ? view.crop.context() : p.context || []) : []) {
      const q = cutToPlinth(P, x.points);
      if (!q) continue;
      let z0 = x.base || 0, h = x.h;
      if (tr) { const g = lowest(q); h = Math.max(0.5, z0 + h - g); z0 = g; } // on the lowest sheet under it, the roof where it was
      const m = add(View.solid({ outline: { points: q }, courts: [] }, { from: 0, to: h }, o), mat.card, true); m.position.z = z0;
      feet.push({ ring: q });
    }
    // Contact shadow: a soft dark on the ground round each building and up the foot of its walls, as the sky light
    // cannot reach there (the shadow maps are too coarse to show it). Made once with the model: nothing while orbiting
    if (lines.contact > 0 && feet.length) {
      const d = Math.min(8, Math.max(1, span * 0.01)), up = d * 0.8, a = Math.min(0.95, 0.5 * lines.contact), pos = [], col = [];
      const quad = (A, B, C, D, ia, ib) => { for (const [v, al] of [[A, ia], [B, ia], [C, ib], [A, ia], [C, ib], [D, ib]]) { pos.push(...v); col.push(0, 0, 0, al); } };
      for (const { ring, z: fz, on } of feet) {
        const at = q => fz ?? S.at(...toLocal(P, q)), over = q => !on || inside(q, on); // on a roof: at its level, and only over the roof
        const r0 = ring.filter((q, k) => Math.hypot(q[0] - ring[(k + 1) % ring.length][0], q[1] - ring[(k + 1) % ring.length][1]) > 1e-6);
        if (r0.length < 3) continue;
        let ar = 0; r0.forEach((q, k) => { const n = r0[(k + 1) % r0.length]; ar += q[0] * n[1] - n[0] * q[1]; });
        const sg = ar > 0 ? 1 : -1, pts = [];
        r0.forEach((q, k) => { const n = r0[(k + 1) % r0.length], l = Math.hypot(n[0] - q[0], n[1] - q[1]), c = Math.max(1, Math.ceil(l)); for (let i = 0; i < c; i++) pts.push({ p: [q[0] + (n[0] - q[0]) * i / c, q[1] + (n[1] - q[1]) * i / c], k }); });
        const out = r0.map((q, k) => { const n = r0[(k + 1) % r0.length], l = Math.hypot(n[0] - q[0], n[1] - q[1]); return [sg * (n[1] - q[1]) / l, -sg * (n[0] - q[0]) / l]; }); // outward, per side
        const norm = (j) => { const x = pts[j], prev = pts[(j + pts.length - 1) % pts.length]; if (prev.k === x.k) return out[x.k]; const u = out[prev.k], v = out[x.k], s = [u[0] + v[0], u[1] + v[1]], m = Math.hypot(...s) || 1, c = Math.max(0.5, (s[0] * u[0] + s[1] * u[1]) / m); return [s[0] / m / c, s[1] / m / c]; }; // mitred at the corners
        const vs = pts.map((x, j) => { const nn = norm(j), w = loc(x.p), g = at(x.p) + 0.03, dd = [d, d / 2, d / 4, d / 8].find(k => over([x.p[0] + nn[0] * k, x.p[1] + nn[1] * k])) ?? 0.3, oq = [x.p[0] + nn[0] * dd, x.p[1] + nn[1] * dd], ow = loc(oq), og = fz === undefined ? S.at(...toLocal(P, oq)) + 0.03 : g, e = [nn[0] * 0.02, nn[1] * 0.02];
          return { ok: over([x.p[0] + nn[0] * 0.3, x.p[1] + nn[1] * 0.3]), inG: [w[0] + e[0], w[1] + e[1], g], outG: [ow[0], ow[1], og], wallLo: [w[0] + e[0], w[1] + e[1], g], wallHi: [w[0] + e[0], w[1] + e[1], g + up] }; });
        vs.forEach((v, j) => { const n = vs[(j + 1) % vs.length]; if (!v.ok || !n.ok) return; quad(v.inG, n.inG, n.outG, v.outG, a, 0); quad(v.wallLo, n.wallLo, n.wallHi, v.wallHi, a * 0.8, 0); }); // a side flush with the roof's edge has none
      }
      const cg = new T.BufferGeometry(); cg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); cg.setAttribute('color', new T.Float32BufferAttribute(col, 4));
      const cm = new T.Mesh(cg, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      cm.userData.dispose = true; cm.userData.fx = true; scene.add(cm);
    }
    // Trees, of the kind picked under Materials (mtree.js): a few shapes, each repeated for many trees
    const kind = TREES.find(x => x.id === tree), plants = [];
    if (ctx.treesOn()) for (const t of p.trees || []) { const q = toLocal(P, t.p); if (Math.abs(q[0]) <= P.hu - t.r && Math.abs(q[1]) <= P.hv - t.r) plants.push({ t, z: tr ? S.at(...q) : t.aod - g0 }); }
    if (plants.length) {
      const sh = shapes(kind.kind, plants.length, hi ? 3e6 : 9e5), sets = sh.shapes.map(() => []), M = new T.Matrix4(), Q = new T.Quaternion(), up = new T.Vector3(0, 0, 1), col = new T.Color(), some = dice(plants.length);
      for (const x of plants) { x.turn = some() * 2 * Math.PI; x.shade = 0.88 + 0.2 * some(); sets[Math.floor(some() * sets.length)].push(x); }
      const many = (shape, list, colour, place) => {
        const g = new T.BufferGeometry(); for (const [name, a] of [['position', shape.pos], ['normal', shape.nor], ['color', shape.col]]) g.setAttribute(name, new T.BufferAttribute(a, 3));
        const m = new T.InstancedMesh(g, mat.tree, list.length); m.castShadow = m.receiveShadow = true; m.userData.tree = true;
        list.forEach((x, k) => { const [at, by] = place(x, stance(kind.kind, x.t.h, x.t.r), loc(x.t.p)); m.setMatrixAt(k, M.compose(new T.Vector3(...at), Q.setFromAxisAngle(up, x.turn), new T.Vector3(...by))); m.setColorAt(k, col.set(colour).multiplyScalar(x.shade)); });
        scene.add(m);
      };
      sh.shapes.forEach((shape, k) => { if (sets[k].length) many(shape, sets[k], kind.colour, (x, s, w) => (sh.whole ? [[...w, x.z], [s.r, s.r, x.t.h]] : [[...w, x.z + s.mid], [s.r, s.r, s.up]])); });
      if (sh.stem) many(sh.stem, plants, kind.stem, (x, s, w) => [[...w, x.z], [s.pin, s.pin, s.mid]]);
    }
    const bb = new T.Box3().setFromObject(scene, true);
    sphere = bb.getBoundingSphere(new T.Sphere());
    return scene;
  }

  // ---------- rendering ----------
  function fit(l, d, mapSize) { // a shadow-casting light along d (towards the light), over the whole model
    const R = sphere.radius + 2, c = sphere.center;
    l.target.position.copy(c); l.position.copy(c).addScaledVector(d, R + 10);
    const k = l.shadow.camera; k.left = k.bottom = -R; k.right = k.top = R; k.near = 1; k.far = 2 * R + 20; k.updateProjectionMatrix();
    l.shadow.normalBias = 2 * R / mapSize * 1.5;
    l.target.updateMatrixWorld(); l.updateMatrixWorld();
  }
  function keyDir() { // towards the key light: the real sun (Model view turns Sun on); with no location or the sun down, from the far left
    if (view.sunVec) return new T.Vector3(...view.sunVec).normalize();
    const f = view.cam.getWorldDirection(new T.Vector3()); f.z = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 1, 0);
    f.normalize();
    const az = Math.atan2(f.y, f.x) + 1.1, el = 0.7; // ahead and to the left, 40° high, so the shadows fall towards the camera's right
    return new T.Vector3(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el));
  }
  function skySet(count) { // points spread over the sky, turned at random each time
    const out = [], turn = rnd() * 2 * Math.PI, g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) { const s = Math.sqrt((i + 0.5) / count), z = Math.sqrt(1 - s * s), a = i * g + turn; out.push(new T.Vector3(Math.cos(a) * s, Math.sin(a) * s, Math.max(0.08, z)).normalize()); } // more of them high up, as the sky lights more from there
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  function makeTargets(w, h) {
    const t = { w, h, pass: new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: true }), acc: [0, 1].map(() => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false })),
      edge: new T.WebGLRenderTarget(w, h, { type: r.extensions.has('EXT_color_buffer_float') ? T.FloatType : T.HalfFloatType, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter }), // full floats: the distances are compared to a few centimetres
      line: new T.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }) };
    return t;
  }
  function drop(t) { t.pass?.dispose(); t.acc.forEach(a => a?.dispose()); t.edge?.dispose(); t.line?.dispose(); }
  // Normals and distances, for the edges: once for each view, without shadows or the backdrop
  function edges(t, cam, off) {
    if (!(ew > 0)) return;
    const was = [], bg = scene.background, auto = r.shadowMap.autoUpdate, cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha();
    scene.traverse(m => { if (m.userData.fx) { m.visible = false; was.push([m, m.material]); return; } if (m.isMesh) { was.push([m, m.material]); m.material = edgeMat[m.userData.cut ? 3 : m.userData.edge ? 1 : m.userData.tree ? 2 : 0]; } });
    scene.background = null; r.shadowMap.autoUpdate = false; r.setClearColor(0x000000, 0);
    if (off) cam.setViewOffset(off.W, off.H, off.x, off.y, t.w, t.h);
    r.setRenderTarget(t.edge); r.clear(); r.render(scene, cam);
    if (off) cam.clearViewOffset();
    for (const [m, x] of was) { m.material = x; if (m.userData.fx) m.visible = true; }
    scene.background = bg; r.shadowMap.autoUpdate = auto; r.setClearColor(cc, ca);
    thin.uniforms.e.value = t.edge.texture; thin.uniforms.px.value.set(1 / t.w, 1 / t.h);
    const Hf = off ? off.H : t.h; // pixels over the whole picture's height
    thin.uniforms.po.value = cam.isOrthographicCamera ? (cam.top - cam.bottom) / cam.zoom / Hf : 0;
    thin.uniforms.ps.value = cam.isPerspectiveCamera ? 2 * Math.tan(cam.fov * Math.PI / 360) / cam.zoom / Hf : 0;
    quad.material = thin; r.setRenderTarget(t.line); r.render(quadScene, quadCam);
  }
  // One more render into the average; i: its number, from 0
  function pass(t, i, cam, total, off, keepSky) {
    if (i === 0 && !keepSky) sky = skySet(2 * total);
    const kd = keyDir(), j = new T.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(i ? 0.09 : 0); // the key light's size: about 3°
    fit(key1, kd.add(j).normalize(), 4096);
    skyL.forEach((l, k) => fit(l, i ? sky[(2 * i + k) % sky.length] : new T.Vector3(...STILL[k]).normalize(), 2048)); // the first render, shown while the view moves, always the same
    const jx = i ? rnd() - 0.5 : 0, jy = i ? rnd() - 0.5 : 0; // a fraction of a pixel, so the edges are smooth
    if (off) cam.setViewOffset(off.W, off.H, off.x + jx, off.y + jy, t.w, t.h); else cam.setViewOffset(t.w, t.h, jx, jy, t.w, t.h);
    r.setRenderTarget(t.pass); r.render(scene, cam);
    cam.clearViewOffset();
    mix.uniforms.a.value = t.acc[i % 2].texture; mix.uniforms.b.value = t.pass.texture; mix.uniforms.w.value = 1 / (i + 1);
    quad.material = mix; r.setRenderTarget(t.acc[(i + 1) % 2]); r.render(quadScene, quadCam);
    return t.acc[(i + 1) % 2];
  }
  function present(src, to = null, t = targets, scale = devicePixelRatio) {
    const w = ew * scale, rad = Math.max(1, Math.ceil(w * 0.5 + 0.5)); // the line's width in pixels, and how far to look for it
    if (show.defines.R !== rad) { show.defines.R = rad; show.needsUpdate = true; }
    show.uniforms.a.value = src.texture; show.uniforms.e.value = t.line.texture; show.uniforms.px.value.set(1 / t.w, 1 / t.h); show.uniforms.ew.value = w;
    quad.material = show; r.setRenderTarget(to); r.render(quadScene, quadCam);
  }

  function aimCut() { if (!view.crop) return; view.crop.aim(); for (const m of [mat.timber, mat.card, mat.tree, edgeMat[1], edgeMat[2]]) { m.clippingPlanes = view.crop.planes.sec; m.clipShadows = true; } } // the section box
  // Called by the view instead of its own 3D drawing. While the view moves it shows one steady render; once it
  // has been still for a moment the soft shadows build up, and they are shown only when they no longer flicker.
  // A redraw that changes nothing (the mouse moving over the drawing) keeps what has been built up.
  let sig = '', still = 0, shown = null;
  function render() {
    build(); aimCut();
    const s = r.getDrawingBufferSize(new T.Vector2()), w = s.x, h = s.y;
    if (targets.w !== w || targets.h !== h) { drop(targets); Object.assign(targets, makeTargets(w, h)); sig = ''; }
    view.cam.updateMatrixWorld(); view.scene.updateMatrixWorld(); // the volumes are still picked with the mouse
    const now = JSON.stringify([key, w, h, view.sunVec, view.cam.matrixWorld.elements, view.cam.projectionMatrix.elements]);
    if (now === sig && shown) { present(shown); r.setRenderTarget(null); return; }
    sig = now; n = 0; still = performance.now();
    edges(targets, view.cam);
    shown = pass(targets, n++, view.cam, LIVE);
    present(shown); r.setRenderTarget(null);
    if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  }
  function tick() {
    if (!on || view.mode !== '3d' || busy || n >= LIVE) { ticking = false; return; }
    if (performance.now() - still < 180) return requestAnimationFrame(tick); // still moving
    let src = null;
    for (let k = 0; k < 2 && n < LIVE; k++) src = pass(targets, n++, view.cam, LIVE);
    if (n >= 8) { shown = src; present(src); r.setRenderTarget(null); } // a few renders first, so it does not flicker
    requestAnimationFrame(tick);
  }

  // ---------- PNG ----------
  // The view as it is now, on a canvas of w x h pixels, in tiles; progress(share done) can stop it by throwing. Also for Presentation (pres.js)
  async function picture(w, h, progress, clear = false, crop = null) { // clear: with a transparent background; crop: w x h is this part of a view drawn W x H (the frame)
    busy = true;
    const cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha(), F = crop || { W: w, H: h, x: 0, y: 0 };
    const most = Math.min(r.capabilities.maxTextureSize, TILE), scale = F.W / view.w;
    const M = Math.ceil(Math.max(1, ew) * scale) + 8, step = most - 2 * M; // each tile is drawn a little larger and cut, so the lines meet at the joins
    const nx = Math.ceil(w / step), ny = Math.ceil(h / step), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), t = makeTargets(most, most), out = new T.WebGLRenderTarget(most, most), px = new Uint8Array(most * most * 4);
    const km = key1.shadow.mapSize.x, big = Math.min(8192, r.capabilities.maxTextureSize);
    try {
      hi = true; build(); aimCut();
      scene.background = null; r.setClearColor(0x000000, 0); show.uniforms.bare.value = clear ? 1 : 0; show.uniforms.back.value = clear ? 0 : 1; // the backdrop added in the last step, over the whole picture, not once in each tile
      if (big > km) { key1.shadow.mapSize.set(big, big); key1.shadow.map?.dispose(); key1.shadow.map = null; } // sharper sun shadows for print
      view.cam.updateMatrixWorld();
      sky = skySet(2 * PRINT);
      for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
        const x = tx * step, y = ty * step, tw = Math.min(step, w - x), th = Math.min(step, h - y), off = { W: F.W, H: F.H, x: F.x + x - M, y: F.y + y - M };
        rnd = seeded(20261221);
        edges(t, view.cam, off);
        let src = null;
        for (let i = 0; i < PRINT; i++) { src = pass(t, i, view.cam, PRINT, off, true); if (i % 4 === 3) { await new Promise(ok => requestAnimationFrame(ok)); progress((ty * nx + tx + (i + 1) / PRINT) / (nx * ny)); } }
        show.uniforms.full.value.set((x - M) / w, 1 - (y - M + most) / h, most / w, most / h);
        present(src, out, t, scale);
        await r.readRenderTargetPixelsAsync(out, M, most - M - th, tw, th, px); // WebGL counts rows from the bottom
        const img = g.createImageData(tw, th);
        for (let k = 0; k < th; k++) img.data.set(px.subarray((th - 1 - k) * tw * 4, (th - k) * tw * 4), k * tw * 4);
        g.putImageData(img, x, y);
      }
      return c;
    } finally {
      drop(t); out.dispose(); rnd = Math.random; hi = false;
      show.uniforms.bare.value = show.uniforms.back.value = 0; show.uniforms.full.value.set(0, 0, 1, 1); r.setClearColor(cc, ca);
      if (key1.shadow.mapSize.x !== km) { key1.shadow.mapSize.set(km, km); key1.shadow.map?.dispose(); key1.shadow.map = null; }
      r.setRenderTarget(null); busy = false; view.draw();
    }
  }
  async function png() {
    if (!on || busy) return;
    if (!ctx.opt().buildings.length) return ctx.toast('Nothing to show yet: draw a building first.');
    ctx.toast('Making the model view…', 60000);
    const { w, h, crop } = pngBox(view, frameOf(ctx.frame?.()).at(2), pngSize);
    try {
      const c = await picture(w, h, k => ctx.toast(`Making the model view… ${Math.round(100 * k)} %`, 60000), bare, crop), blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('the picture is too large for this browser');
      await (ctx.save || savePng)(blob, pngName(ctx.opt().name, 'Model view'), `${w} × ${h} px`, ctx.toast);
    } catch (e) { ctx.toast(`The PNG could not be made: ${e.message}`, 8000); }
  }

  function set(v) { on = !!v; view.draw(); }
  function setBare(v) { bare = !!v; localStorage.setItem('kca-model-bare', bare ? '1' : '0'); }
  function setPng(v) { if (!PNG_SIZES.includes(+v)) return; pngSize = +v; localStorage.setItem('kca-model-png', String(pngSize)); }
  function setLine(k, v) { if (!(k in lines)) return; lines[k] = Math.max(0, Math.min(3, +v || 0)); localStorage.setItem('kca-model-lines', JSON.stringify(lines)); view.draw(); }
  function setEdge(v) { ew = Math.max(0, Math.min(4, +v || 0)); localStorage.setItem('kca-model-edge', String(ew)); sig = ''; view.draw(); }
  function setWood(role, id) { if (!(role in WOOD_DEFAULT) || !WOODS.some(w => w.id === id)) return; pick[role] = id; localStorage.setItem('kca-model-woods', JSON.stringify(pick)); setMat(role, id); key = ''; view.draw(); }
  function setTree(id) { if (!TREES.some(x => x.id === id)) return; tree = id; localStorage.setItem('kca-model-trees', id); view.draw(); }
  function setSize(s) { if (!PLINTHS[s]) return; size = s; localStorage.setItem('kca-plinth', s); view.draw(); }
  return { render, png, picture, set, setPng, setBare, get bare() { return bare; }, get pngSize() { return pngSize; }, setSize, setWood, setTree, get tree() { return tree; }, setEdge, setLine, get edge() { return ew; }, get lines() { return { ...lines }; }, get woods() { return { ...pick }; }, get on() { return on; }, get size() { return size; }, get busy() { return busy; } };
}
