// node test/crop.mjs   Model extent and section box: what is cut, the solid cut faces, and what is saved
import assert from 'node:assert/strict';
import { readSection, boxRound, facesOf, holds, cutRing, cutLine, through, capsOf, groundCut, groundTop, cropContext, extentOf } from '../js/crop.js';
import { readOption, newOption } from '../js/model.js';
import { plinthOf, plinthIn, toReal } from '../js/mview.js';
import { area } from '../js/geom.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const fan = rings => { assert.equal(rings.length, 1); const r = rings[0]; return r.slice(2).map((q, i) => [r[0], r[i + 1], q]); };
const cross = (a, b, c) => { const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
const facesArea = t => { let s = 0; for (let i = 0; i < t.length; i += 3) s += Math.hypot(...cross(t[i], t[i + 1], t[i + 2])) / 2; return s; };
const E = 516000, N = 183000;

test('the faces of an extent and of a turned box hold what is inside', () => {
  const f = facesOf([E, N, E + 100, N + 50]);
  assert.ok(holds(f, [E + 1, N + 1]) && !holds(f, [E - 1, N + 1]) && !holds(f, [E + 1, N + 51]));
  const b = boxRound([rect(E, N, 40, 20)], 0.5, 0, 30, 5), g = facesOf(b);
  assert.ok(rect(E, N, 40, 20).every(q => holds(g, q))); assert.ok(!holds(g, [E + 80, N]));
  for (const q of g) near(q.t[0] * -q.n[1] - q.t[1] * -q.n[0], -1 * (q.t[1] * -q.n[0] - q.t[0] * -q.n[1]));
});
test('outlines and lines are cut at the edge; those inside are left as they were', () => {
  const f = facesOf([E, N, E + 100, N + 100]), a = rect(E + 10, N + 10, 5, 5);
  assert.equal(cutRing(a, f), a); near(area(cutRing(rect(E - 10, N + 10, 20, 10), f)), 100); assert.equal(cutRing(rect(E - 30, N, 20, 10), f), null);
  assert.deepEqual(cutLine([E - 50, N + 50], [E + 50, N + 50], f), [[E, N + 50], [E + 50, N + 50]]); assert.equal(cutLine([E - 50, N - 10], [E - 5, N + 50], f), null);
  const c = cropContext([{ id: 'a', points: a, h: 3 }, { id: 'b', points: rect(E - 10, N, 20, 10), h: 7 }, { id: 'c', points: rect(E - 100, N, 20, 10), h: 7 }], f);
  assert.deepEqual(c.map(x => [x.id, x.h]), [['a', 3], ['b', 7]]);
});
test('a face through a building with a courtyard goes in, out, in and out', () => {
  const f = facesOf([E + 20, N - 10, E + 100, N + 100])[0], s = through([rect(E, N, 40, 40), rect(E + 10, N + 10, 20, 20)], f);
  assert.equal(s.length, 2); near(s.reduce((a, [x, y]) => a + y - x, 0), 20);
});
test('cut faces: closed, the right size, and facing out', () => {
  const box = { on: true, a: 0, o: [E, N], u: [10, 100], v: [-10, 100], z: [-5, 12] }, c = capsOf({ rings: [rect(E, N, 40, 20)], z0: 0, z1: 30, levels: [0, 4, 8, 12, 16] }, box, fan);
  near(facesArea(c.tris), 20 * 12 + 30 * 20); // the side cut at x = 10 up to 12, and the top at 12
  for (let i = 0; i < c.tris.length; i += 3) { const k = cross(c.tris[i], c.tris[i + 1], c.tris[i + 2]); assert.ok(c.tris[i].every((v, j) => j !== 2 || v <= 12.001)); assert.ok(k[2] > 0 || k[0] < 0, 'outwards'); }
  assert.ok(c.lines.some(([a, b]) => a[2] === 4 && b[2] === 4)); // the floors show
  assert.equal(capsOf({ rings: [rect(E + 20, N, 5, 5)], z0: 0, z1: 10 }, box, fan).tris.length, 0); // wholly inside
  assert.equal(capsOf({ rings: [rect(E - 60, N, 5, 5)], z0: 0, z1: 10 }, box, fan).tris.length, 0); // wholly outside
  for (const a of [0, 0.4, 2, -1.3]) { // every side faces out, whichever way the box is turned
    const b = { on: true, a, o: [E, N], u: [-5, 5], v: [-5, 5], z: [2, 4] }, q = capsOf({ rings: [rect(E - 50, N - 50, 100, 100)], z0: 0, z1: 10 }, b, fan).tris;
    near(facesArea(q), 4 * 10 * 2 + 2 * 100, 1e-3);
    for (let i = 0; i < q.length; i += 3) { const k = cross(q[i], q[i + 1], q[i + 2]), m = [0, 1, 2].map(j => (q[i][j] + q[i + 1][j] + q[i + 2][j]) / 3 - [E, N, 3][j]); assert.ok(k[0] * m[0] + k[1] * m[1] + k[2] * m[2] > -1e-3); }
  }
});
test('the ground is cut as a solid, down to the box and flat at its top', () => {
  const F = facesOf([E, N, E + 40, N + 40]), c = groundCut(F, () => 3, -2, Infinity, 5);
  near(facesArea(c.tris), 4 * 40 * 5, 1e-3); near(facesArea(groundCut(F, () => 3, -2, 1, 5).tris), 4 * 40 * 3, 1e-3);
  const up = c.lines.filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6 && Math.abs(b[2] - a[2]) > 1);
  assert.equal(new Set(up.map(([a]) => a.slice(0, 2).map(Math.round).join())).size, 4); // an upright line at each corner
  const t = { x0: E - 50, y0: N - 50, step: 10, nx: 15, ny: 15, base: 0, z: Array.from({ length: 225 }, (_, i) => (i % 15) * 10) }; // one metre up every 10 m
  near(facesArea(groundTop(t, 0, F, 7)), 20 * 40, 1e-3); // higher than 7 from x = E + 20
});
test('the plinth of Model stays inside the extent, and never smaller than the scheme', () => {
  const r = [rect(E, N, 40, 30)], P = plinthOf(r, 0.3, 'wide'), F = facesOf([E - 30, N - 30, E + 70, N + 60]), Q = plinthIn(P, r, F);
  assert.ok(Q.hu < P.hu && [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([i, j]) => holds(F, toReal(Q, [i * Q.hu, j * Q.hv]), 1e-6)));
  assert.equal(plinthIn(P, r, null), P); assert.ok(plinthIn(P, r, facesOf([E + 10, N, E + 20, N + 10])).hu > 20);
});
test('the extent a drawing suggests is its frame, else all of it', () => {
  const s = (l, a, b) => ({ l, q: [...a, ...b] }), of = (names, list) => ({ layers: names.map((name, i) => ({ name, count: list.filter(x => x.l === i).length })), segLayer: list.map(x => x.l), segs: list.flatMap(x => x.q), box: [0, 0, 999, 999] });
  assert.deepEqual(extentOf(of(['A', 'SHEET-FRAME'], [s(0, [-50, 0], [900, 5]), s(1, [0, 0], [100, 0]), s(1, [100, 0], [100, 80])])), [0, 0, 100, 80]);
  assert.deepEqual(extentOf(of(['A', 'WINDOW-FRAMES'], [s(0, [0, 0], [9, 9]), s(1, [0, 0], [1, 1])])), [0, 0, 999, 999]);
});
test('saved with the option and read back; what is not sound is dropped', () => {
  const o = newOption(), box = boxRound([rect(E, N, 40, 20)], 0.2, -3, 30);
  o.project.extent = [E, N, E + 1500, N + 1500]; o.project.section = box; o.project.crop = false;
  o.views = [{ name: 'V', kind: 'axo', pos: [0, 0, 9], tgt: [0, 0, 0], half: 10, zoom: 1, section: box }, { name: 'W', kind: 'axo', pos: [0, 0, 9], tgt: [0, 0, 0], half: 10, zoom: 1, section: null }];
  const r = readOption(JSON.stringify(o));
  assert.deepEqual(r.project.extent, o.project.extent); assert.deepEqual(r.project.section, box); assert.equal(r.project.crop, false); assert.deepEqual(r.views[0].section, box); assert.equal(r.views[1].section, null);
  o.project.extent = [1, 2]; o.project.section = { ...box, z: [5, 5] }; o.project.crop = 'x';
  const q = readOption(JSON.stringify(o)).project; assert.ok(!('extent' in q) && !('section' in q) && !('crop' in q)); assert.equal(readSection(null), null);
});
console.log(`${n} tests passed`);
