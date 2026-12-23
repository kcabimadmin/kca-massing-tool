// node test/mview.mjs   Model view: the plinth around the scheme and the context cut at its edge
import assert from 'node:assert/strict';
import { plinthOf, cutToPlinth, toLocal, toReal, sheets, groove, planarUv, WOODS, WOOD_DEFAULT, frameRect, pngBox, frameOf } from '../js/mview.js';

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
test('terrain in sheets: one per contour, on whole contours, with a flat board when there is none', () => {
  const flat = sheets(new Float64Array(4), 1, 1, 10, 10, 0, 0, 1);
  assert.equal(flat.zb, -1); assert.equal(flat.at(0, 0), 0);
  const H = new Float64Array(11 * 11); // a slope from 0 m (west) to 10 m (east), our ground at 40.3 m AOD
  for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) H[j * 11 + i] = i;
  const s = sheets(H, 10, 10, 50, 50, 2, 40.3, 1);
  near(s.at(-50, 0), -0.3); // 40 m AOD, the contour under our ground
  near(s.at(-31, 0), 1.7); // at 1.9 m (42.2 m AOD) the sheet is at 42 m
  near(s.at(50, 0), 9.7); // the top sheet, 50 m AOD
  near(s.zb, -1.3);
  for (const q of s.tris) assert.ok(Math.abs((q[2] + 40.3) / 2 - Math.round((q[2] + 40.3) / 2)) < 1e-6 || Math.abs(q[2] - s.zb) < 1e-6); // every face on a contour or the underside
  assert.equal(s.tris.length % 3, 0);
  let side = 0; // the east side of the plinth is closed from the underside to the top sheet: 100 m long, 11 m high
  for (let t = 0; t < s.tris.length; t += 3) { const q = s.tris.slice(t, t + 3); if (q.every(v => Math.abs(v[0] - 50) < 1e-9)) { const [a, b, c] = q; side += Math.abs((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) / 2; } }
  near(side, 100 * (9.7 + 1.3), 1e-6);
  const tight = sheets(H.map(v => v * 100), 10, 10, 50, 50, 0.2, 0, 1); // 1,000 m of relief at 0.2 m: no more than 80 sheets
  const zs = new Set(tight.tris.map(q => q[2].toFixed(3))); assert.ok(zs.size <= 82, `${zs.size} levels`);
});
test('site boundary engraved: a strip that follows the sheets up and down', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const f = groove(ring, () => 0, 0.5);
  assert.equal(f.length, 40 * 6 + 4 * 2 * 2 * 3); // a strip every metre round 40 m, and each corner mitred on both sides
  assert.ok(f.some(q => Math.abs(q[0] - 10.25) < 1e-9 && Math.abs(q[1] + 0.25) < 1e-9)); // the outer corner meets in a point
  assert.ok(f.every(q => q[2] === 0));
  const g = groove(ring, u => (u < 5 ? 0 : 2), 0.5);
  assert.ok(g.some(q => q[2] === 2) && g.length > 40 * 6); // the steps add short risers
});
test('model materials: texture coordinates in metres, and the defaults are woods offered', () => {
  assert.deepEqual(planarUv([0, 0, 5, 10, 0, 5, 0, 10, 5]), [0, 0, 10, 0, 0, 10]); // a top: by plan position
  assert.deepEqual(planarUv([0, 0, 0, 10, 0, 0, 10, 0, 3]), [0, 0, 10, 0, 10, 3]); // a side along x: by length and height
  for (const v of Object.values(WOOD_DEFAULT)) assert.ok(WOODS.some(w => w.id === v));
});
test('export frame: the largest rectangle of the ratio, centred; the PNG is that part of the view', () => {
  assert.deepEqual(frameRect(0, 1000, 600), { x: 0, y: 0, w: 1000, h: 600 });
  assert.deepEqual(frameRect(1, 1000, 600), { x: 200, y: 0, w: 600, h: 600 });
  const b = pngBox({ w: 1000, h: 600 }, 2, 4000); // a wide frame in a less wide view: the full width
  assert.deepEqual([b.w, b.h], [4000, 2000]); assert.deepEqual(b.crop, { W: 4000, H: 2400, x: 0, y: 200 });
  assert.equal(frameOf('nonsense')[0], 'view'); near(frameOf('page')[2], 392 / 250);
});
console.log(`${n} tests passed`);
