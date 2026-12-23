// Buildings on the terrain (js/seat.js): node test/seat.mjs
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { seatAll, groundUnder, footOf, beneath } from '../js/seat.js';
import { makeCells } from '../js/hours.js';
import * as X from '../js/exp.js';
import { layLine, layArea, meshAt } from '../js/terr.js';
let n = 0; const test = (name, f) => { f(); n++; console.log('ok ', name); };
const E = 516000, N = 183000, rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
// one metre up every 10 m to the east, from 20 m AOD; our 0 is 22 m AOD
const slope = (f = i => i * 10) => ({ x0: E, y0: N, step: 10, nx: 21, ny: 21, base: 20, z: Array.from({ length: 441 }, (_, k) => f(k % 21, Math.floor(k / 21))), src: 'forma' });
const option = (p, terrain = slope()) => { const o = M.newOption(); o.project.ground = 22; if (terrain) o.project.terrain = terrain; o.buildings = [{ id: 'A', name: 'B01', base: 0, tiers: [{ ...M.newTier(p, 3, 'residential'), id: 't' }] }]; return o; };
const A = rect(E + 50, N + 50, 20, 10); // the ground under it goes from 25 to 27 m AOD

test('the ground floor is at the first corner that touches, and it runs down past the last', () => {
  const o = option(A); seatAll(o); const b = o.buildings[0], l = M.tierLevels(b, o.project.rules).get('t');
  assert.equal(b.base, 5); assert.ok(b.foot >= 2.05 && b.foot <= 2.15);
  assert.equal(l.from, 5); assert.ok(Math.abs(l.foot - (5 - b.foot)) < 1e-9);
  assert.ok(Math.abs(M.heightOf(b, o.project.rules) - 10.6) < 1e-9); // the part below is not in the height
});
test('a dip between two corners is reached too', () => {
  const o = option(rect(E + 50, N + 50, 20, 10), slope(i => (i === 6 ? 0 : 50))); seatAll(o);
  assert.equal(o.buildings[0].base, 3); assert.ok(o.buildings[0].base - o.buildings[0].foot <= -2);
});
test('the areas do not change', () => {
  const o = option(A), was = M.figures(o.buildings, o.project.rules); seatAll(o);
  assert.deepEqual(M.figures(o.buildings, o.project.rules), was);
});
test('again gives the same; switched off, without terrain or off its edge, at 0', () => {
  const o = option(A); seatAll(o); const s = JSON.stringify(o); seatAll(o); assert.equal(JSON.stringify(o), s);
  assert.equal(JSON.stringify(M.readOption(s)), s); // and it is saved and read back
  o.project.seat = false; seatAll(o); assert.equal(o.buildings[0].base, 0); assert.ok(!('foot' in o.buildings[0]));
  const p = option(A, null); seatAll(p); assert.equal(p.buildings[0].base, 0);
  const q = option(rect(E - 500, N, 10, 10)); seatAll(q); assert.equal(q.buildings[0].base, 0);
  assert.equal(groundUnder(slope(), 22, [rect(E - 500, N, 10, 10)]), null);
});
test('context: outlines take the rule, Forma keeps its level and only runs down where it floats', () => {
  const o = option(A); o.project.context = [{ id: 'a', points: A, base: 0, h: 9, src: 'osm' }, { id: 'b', points: A, base: 4, h: 9, src: 'forma' }, { id: 'c', points: A, base: 2, h: 9, src: 'forma' }];
  seatAll(o); const [a, b, c] = o.project.context;
  assert.equal(a.base, 5); assert.ok(footOf(a) < 3);
  assert.equal(b.base, 4); assert.ok(footOf(b) < 3 && b.foot < 1.2);
  assert.equal(c.base, 2); assert.ok(!('foot' in c));
  delete o.project.terrain; seatAll(o); assert.equal(o.project.context[0].base, 0); assert.ok(!('foot' in o.project.context[0]));
});
test('sun hours: the open ground follows the terrain', () => {
  const { cells } = makeCells([], [[0, 0], [10, 0]], x => x / 10, 2, 2);
  assert.deepEqual(cells.map(c => c.c[2]), [0, 1]); assert.deepEqual(cells[1].q.map(q => q[2]), [0.9, 1.1, 1.1, 0.9]);
  const o = option(A); seatAll(o); assert.ok(beneath(o.buildings, [E + 55, N + 55], 0)); assert.ok(!beneath(o.buildings, [E + 55, N + 55], 4)); assert.ok(!beneath(o.buildings, [E + 5, N + 5], 0));
});
test('exports: volumes start at the ground floor, bases are apart and have no areas', () => {
  const o = option(A), flat = X.volumes(o); seatAll(o); const v = X.volumes(o), b = X.bases(o), g = { e: E, n: N };
  assert.equal(v.length, 1); assert.equal(v[0].z0, 5); assert.equal(v[0].gea, flat[0].gea);
  assert.equal(b.length, 1); assert.equal(b[0].id, 'B01-a-BASE'); assert.equal(b[0].z1, 5);
  const j = JSON.parse(X.revitJson(o, g)); assert.equal(j.volumes.length, 1); assert.equal(j.bases.length, 1); assert.match(j.units, /22\.00 m AOD/);
  assert.match(X.dae(o, g), /name="B01-a-BASE"/); assert.match(X.ifc(o), /Base down to the terrain/); assert.equal(X.rhinoData(o, g).bases.length, 1);
  assert.doesNotMatch(X.csv(o), /BASE/); assert.match(X.readme(o, g, X.plan(o), ['rhino']), /not storeys/);
});
test('exports: under a ground floor with several uses, a base for each, in its use', () => {
  const o = option(A), t = o.buildings[0].tiers[0]; t.groundZones = [{ id: 'z', type: 'drawn', points: rect(E + 50, N + 50, 8, 10), use: 'retail', from: 0, storeys: 1 }, { id: 'y', type: 'drawn', points: rect(E + 60, N + 50, 5, 10), use: 'community', from: 1, storeys: 1 }];
  seatAll(o); const b = X.bases(o), a = u => b.filter(q => q.use === u).length;
  assert.deepEqual(b.map(q => q.id), ['B01-a-BASE-1', 'B01-a-BASE-2']); assert.equal(a('retail'), 1); assert.equal(a('residential'), 1);
});
// rough ground, with a hole in it
const rough = () => { const t = slope((i, j) => (i * 37 + j * 53) % 40); t.z[15 * 21 + 15] = null; return t; };
test('a line laid on the terrain is never under it, and ends where it was drawn', () => {
  const t = rough(), a = [E + 12.3, N + 8.1], b = [E + 121.7, N + 96.4];
  for (const tol of [0.005, 0.1]) {
    const l = layLine(t, 22, a, b, tol); assert.deepEqual(l[0][0].slice(0, 2), a); assert.ok(Math.hypot(l.at(-1)[1][0] - b[0], l.at(-1)[1][1] - b[1]) < 1e-6);
    for (const [p, q] of l) for (let k = 0.01; k < 1; k += 0.07) { const m = p.map((v, i) => v + (q[i] - v) * k); assert.ok(Math.abs(m[2] - (meshAt(t, m[0], m[1]) - 22)) <= tol + 1e-6); }
  }
  const out = layLine(t, 22, [E - 50, N + 5], [E - 10, N + 5]); assert.equal(out.length, 1); assert.equal(out[0][0][2], 0); // off the terrain, at 0
  assert.equal(layLine(slope(() => 0), 20, a, b).length, 1); // level ground: one line
});
test('an area laid on the terrain keeps its size and lies on it, also past its edge and over a hole', () => {
  const t = rough(), size = l => { let s = 0; for (let i = 0; i < l.length; i += 3) s += Math.abs((l[i + 1][0] - l[i][0]) * (l[i + 2][1] - l[i][1]) - (l[i + 1][1] - l[i][1]) * (l[i + 2][0] - l[i][0])) / 2; return s; };
  for (const tri of [[[E + 12, N + 8], [E + 90, N + 31], [E + 40, N + 77]], [[E + 40, N + 77], [E + 90, N + 31], [E + 12, N + 8]], [[E - 40, N - 20], [E + 260, N + 30], [E + 100, N + 270]]]) {
    const l = layArea(t, 22, [tri]); assert.ok(Math.abs(size(l) - size(tri)) < 1e-3);
    for (let i = 0; i < l.length; i += 3) { const c = [0, 1, 2].map(k => (l[i][k] + l[i + 1][k] + l[i + 2][k]) / 3), h = meshAt(t, c[0], c[1]); assert.ok(Math.abs(c[2] - (h === null ? 0 : h - 22)) < 1e-6); }
  }
});
console.log(`${n} tests passed`);
