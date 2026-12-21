// node test/mview.mjs   Model view: the plinth around the scheme and the context cut at its edge
import assert from 'node:assert/strict';
import { plinthOf, cutToPlinth, toLocal, toReal } from '../js/mview.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const E = 530000, N = 180000, rect = (x, y, w, h) => [[E + x, N + y], [E + x + w, N + y], [E + x + w, N + y + h], [E + x, N + y + h]];
const area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

test('plinth: centred on the scheme, along the main direction, in steps of 5 m', () => {
  assert.equal(plinthOf([], 0), null);
  const P = plinthOf([rect(0, 0, 100, 40)], 0, 'medium');
  near(P.c[0], E + 50); near(P.c[1], N + 20);
  assert.equal(P.hu, Math.ceil((50 * 1.8 + 30) / 5) * 5); // 120
  assert.equal(P.hv, Math.ceil((Math.max(20, 30) * 1.8 + 30) / 5) * 5); // a narrow scheme still gets some depth: 85
  assert.ok(plinthOf([rect(0, 0, 100, 40)], 0, 'wide').hu > P.hu && plinthOf([rect(0, 0, 100, 40)], 0, 'tight').hu < P.hu);
  const Q = plinthOf([rect(0, 0, 100, 40)], Math.PI / 2, 'medium'); // turned 90°: the sides swap
  assert.equal(Q.hu, P.hv); assert.equal(Q.hv, P.hu);
  const q = toReal(Q, toLocal(Q, [E + 3, N + 7])); near(q[0], E + 3); near(q[1], N + 7);
});
test('plinth: context buildings cut at its edge; outside ones and slivers left out', () => {
  const P = { c: [E, N], a: 0, hu: 50, hv: 30 };
  near(area(cutToPlinth(P, rect(-10, -10, 20, 20))), 400); // inside: whole
  near(area(cutToPlinth(P, rect(40, 0, 20, 10))), 100); // half over the edge
  assert.equal(cutToPlinth(P, rect(60, 0, 20, 10)), null); // outside
  assert.equal(cutToPlinth(P, rect(49.95, 0, 5, 10)), null); // a sliver under 1 m²
  const T = { c: [E, N], a: Math.PI / 4, hu: 10, hv: 10 }; // turned 45°: a big square is cut to the plinth
  near(area(cutToPlinth(T, rect(-50, -50, 100, 100))), 400, 1e-6);
});
console.log(`${n} tests passed`);
