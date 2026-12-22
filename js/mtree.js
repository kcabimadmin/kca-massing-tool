// The trees of the Model view, as model makers do them: dried foliage, bare twigs, timber or white balls on pins,
// discs cut by laser. Each is a few shapes of unit size, repeated for every tree with its own turn, size and shade
// (mview.js), so there can be thousands. Kept apart from the page so it can be tested.
//   shape - { pos, nor, col }: triangles, three numbers a point; col multiplies the colour of the tree
//   crown - from -1 to 1 in x, y and z, scaled to the crown; whole (twigs, discs) - z from 0, the foot, to 1, the top
export const TREES = [
  { id: 'straw', name: 'Dried foliage, straw', kind: 'foliage', colour: '#c9b07e', stem: '#6d573f' },
  { id: 'sage', name: 'Dried foliage, sage green', kind: 'foliage', colour: '#95a077', stem: '#6d573f' },
  { id: 'twigs', name: 'Bare twigs', kind: 'twigs', colour: '#80664b' },
  { id: 'timber', name: 'Timber balls on pins', kind: 'balls', colour: '#d2b080', stem: '#4d4640' },
  { id: 'white', name: 'White balls on pins', kind: 'balls', colour: '#ecebe6', stem: '#8d8a84' },
  { id: 'discs', name: 'Laser-cut timber discs', kind: 'discs', colour: '#d8ba8c' },
];
export const TREE_DEFAULT = 'straw';
const VARIANTS = 4; // different shapes of a kind, so neighbours are not the same

// Random numbers, always the same for a seed
export function dice(s) { return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const G = (1 + Math.sqrt(5)) / 2, ICO = [[-1, G, 0], [1, G, 0], [-1, -G, 0], [1, -G, 0], [0, -1, G], [0, 1, G], [0, -1, -G], [0, 1, -G], [G, 0, -1], [G, 0, 1], [-G, 0, -1], [-G, 0, 1]].map(unit);
const FACES = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
const maker = () => { const pos = [], nor = [], col = []; return { put(p, n, c) { pos.push(...p); nor.push(...n); col.push(c, c, c); }, done: () => ({ pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Float32Array(col) }) }; };

// A smooth ball; detail: how many times each face is cut in four
function ball(detail) {
  const m = maker();
  const cut = (a, b, c, d) => {
    if (!d) { for (const p of [a, b, c]) m.put(p, p, 1); return; }
    const ab = unit(a.map((v, i) => v + b[i])), bc = unit(b.map((v, i) => v + c[i])), ca = unit(c.map((v, i) => v + a[i]));
    cut(a, ab, ca, d - 1); cut(ab, b, bc, d - 1); cut(ca, bc, c, d - 1); cut(ab, bc, ca, d - 1);
  };
  for (const [a, b, c] of FACES) cut(ICO[a], ICO[b], ICO[c], detail);
  return m.done();
}
// Dried foliage: small uneven clumps over a crown of a few lobes, darker below and inside
const OCT = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], OFACES = [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [1, 0, 5], [2, 1, 5], [3, 2, 5], [0, 3, 5]];
function foliage(count, rnd) {
  const m = maker(), turn = rnd() * 7, golden = Math.PI * (3 - Math.sqrt(5)), size = 1.75 / Math.sqrt(count);
  const lobes = Array.from({ length: 7 }, (_, k) => { const z = 1 - 1.6 * (k + 0.5) / 7, a = k * golden + rnd(), q = Math.sqrt(1 - z * z); return [Math.cos(a) * q, Math.sin(a) * q, z]; });
  for (let k = 0; k < count; k++) {
    const z = 1 - 1.75 * (k + 0.5) / count, a = k * golden + turn, s = Math.sqrt(1 - z * z), d = [Math.cos(a) * s, Math.sin(a) * s, z];
    const near = Math.max(...lobes.map(l => l[0] * d[0] + l[1] * d[1] + l[2] * d[2])), r = size * (0.7 + 0.6 * rnd()), deep = rnd() ** 2; // deep: some clumps lie further in
    const far = Math.min(1.12 - r, 1.02 - 1.1 * (1 - near) - 0.22 * deep), c = d.map(v => v * far);
    const shade = (0.7 + 0.3 * (z + 0.75) / 1.75) * (1 - 0.25 * deep) * (0.9 + 0.2 * rnd());
    const t = rnd() * 6.3, w = rnd() * 6.3, j = OCT.map(() => 0.75 + 0.6 * rnd());
    const spin = v => { const y = v[1] * Math.cos(w) - v[2] * Math.sin(w), q = v[1] * Math.sin(w) + v[2] * Math.cos(w); return [v[0] * Math.cos(t) - y * Math.sin(t), v[0] * Math.sin(t) + y * Math.cos(t), q]; };
    const dir = OCT.map(spin), nor = dir.map(v => unit(v.map((q, n) => q + 0.6 * d[n]))); // lit partly as the crown, so it reads as one
    for (const f of OFACES) for (const i of f) m.put(c.map((v, n) => v + dir[i][n] * r * j[i]), nor[i], shade);
  }
  return m.done();
}
// A bare tree of wire or twigs, from the foot (z 0) to the top (z 1), its crown 1 wide each way
function twigs(levels, rnd) {
  const m = maker();
  const limb = (a, b, ra, rb) => { // three sides
    const d = unit(b.map((v, i) => v - a[i])), u = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v = cross(d, u);
    const ring = (p, r) => [0, 1, 2].map(k => { const t = k * 2 * Math.PI / 3, n = u.map((x, i) => x * Math.cos(t) + v[i] * Math.sin(t)); return [p.map((x, i) => x + n[i] * r), n]; });
    const A = ring(a, ra), B = ring(b, rb);
    for (let k = 0; k < 3; k++) { const q = (k + 1) % 3; for (const [p, n] of [A[k], A[q], B[q], A[k], B[q], B[k]]) m.put(p, n, 1); }
  };
  const grow = (p, dir, len, r, left) => {
    const e = p.map((v, i) => v + dir[i] * len);
    const h = Math.hypot(e[0], e[1]); if (h > 0.97) { e[0] *= 0.97 / h; e[1] *= 0.97 / h; } e[2] = Math.min(1, e[2]);
    limb(p, e, r, r * 0.6);
    if (!left) return;
    const n = 3, t0 = rnd() * 6.3;
    for (let k = 0; k < n; k++) {
      const t = t0 + (k + 0.5 * rnd()) * 2 * Math.PI / n, w = 0.75 + 0.5 * rnd();
      const d = unit([dir[0] + Math.cos(t) * w, dir[1] + Math.sin(t) * w, dir[2] * 0.75 + 0.12]), s = 0.45 + 0.5 * rnd();
      grow(p.map((v, i) => v + (e[i] - v) * s), d, len * (0.62 + 0.2 * rnd()), r * 0.55, left - 1);
    }
  };
  limb([0, 0, 0], [0, 0, 0.4], 0.075, 0.055); limb([0, 0, 0.4], [0, 0, 0.85], 0.055, 0.015);
  const n = 7, t0 = rnd() * 6.3;
  for (let k = 0; k < n; k++) { const t = t0 + k * 2.4, z = 0.26 + 0.44 * k / n, out = 1 - 0.55 * k / n; grow([0, 0, z], unit([Math.cos(t) * out, Math.sin(t) * out, 0.42 + 0.3 * k / n]), 0.5 * (1 - 0.35 * k / n), 0.034, levels); }
  return m.done();
}
// Discs of thin timber on a rod
function discs(sides, rnd) {
  const m = maker(), out = [0.62, 0.95, 1, 0.82, 0.5].map(r => r * (0.93 + 0.07 * rnd()));
  const cyl = (r, z0, z1, n, c) => { for (let k = 0; k < n; k++) {
    const a = k * 2 * Math.PI / n, b = (k + 1) * 2 * Math.PI / n, A = [Math.cos(a), Math.sin(a), 0], B = [Math.cos(b), Math.sin(b), 0], p = (v, z) => [v[0] * r, v[1] * r, z];
    for (const [q, nn, s] of [[p(A, z0), A, c * 0.72], [p(B, z0), B, c * 0.72], [p(B, z1), B, c * 0.72], [p(A, z0), A, c * 0.72], [p(B, z1), B, c * 0.72], [p(A, z1), A, c * 0.72], // the edge, burnt by the laser
      [[0, 0, z1], [0, 0, 1], c], [p(A, z1), [0, 0, 1], c], [p(B, z1), [0, 0, 1], c], [[0, 0, z0], [0, 0, -1], c], [p(B, z0), [0, 0, -1], c], [p(A, z0), [0, 0, -1], c]]) m.put(q, nn, s);
  } };
  cyl(0.06, 0, 1, 6, 0.6);
  out.forEach((r, k) => { const z = 0.3 + k * 0.155; cyl(r, z, z + 0.05, sides, 1); });
  return m.done();
}
// A pin or stem, 1 high and 1 in radius
function pin() { const m = maker(); for (let k = 0; k < 6; k++) { const v = q => [Math.cos(q * Math.PI / 3), Math.sin(q * Math.PI / 3)], a = v(k), b = v(k + 1); for (const [p, z] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) m.put([...p, z], [...p, 0], 1); } return m.done(); }

// The shapes of a kind for `count` trees, as fine as `most` triangles in all allow: { shapes, stem (or null), whole }
export function shapes(kind, count, most = 9e5) {
  const each = most / Math.max(1, count), rnd = dice(777), list = f => Array.from({ length: VARIANTS }, f);
  if (kind === 'twigs') return { shapes: list(() => twigs(each > 1800 ? 3 : each > 560 ? 2 : 1, rnd)), stem: null, whole: true };
  if (kind === 'discs') return { shapes: list(() => discs(each > 700 ? 32 : each > 330 ? 16 : 9, rnd)), stem: null, whole: true };
  if (kind === 'foliage') return { shapes: list(() => foliage(Math.max(24, Math.min(420, Math.floor(each / 8))), rnd)), stem: pin(), whole: false };
  return { shapes: [ball(each > 1290 ? 3 : each > 330 ? 2 : 1)], stem: pin(), whole: false };
}
// How a tree of height h and crown radius r stands: { r, up (half the height of the crown), mid (its middle over the
// foot), pin (radius of the stem) }. A crown of foliage takes more of the height than a ball
export function stance(kind, h, r) {
  const up = kind === 'foliage' ? Math.min(h * 0.45, Math.max(r * 0.8, h * 0.34)) : Math.min(r, h * 0.45);
  return { r: kind === 'balls' ? Math.min(r, h * 0.45) : r, up, mid: h - up, pin: Math.max(0.12, Math.min(0.3, r * 0.06)) };
}
