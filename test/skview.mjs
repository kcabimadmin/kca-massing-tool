// node test/skview.mjs   Sketch view: its settings, the edges of a volume, the colour of the walls and the trees on the site
import assert from 'node:assert/strict';
import { readSketch, SKETCH, prismEdges, wallColour, siteTrees, meshAt } from '../js/skview.js';
import { pngName } from '../js/mview.js';
import { inside } from '../js/geom.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

test('settings: the usual ones for nothing saved, and each within its limits', () => {
  assert.deepEqual(readSketch(null), SKETCH);
  assert.deepEqual(readSketch({ line: 99, hand: -1, colours: false }), { ...SKETCH, line: 2.5, hand: 0, colours: false });
  assert.equal(readSketch({ line: 'x' }).line, 1);
});
test('edges of a volume: 12 for a box, whichever way it is drawn; the joints of a curve are soft', () => {
  for (const r of [rect(0, 0, 10, 20), rect(0, 0, 10, 20).reverse()]) {
    const e = prismEdges(r, 3, 9);
    assert.equal(e.length, 12); assert.ok(e.every(q => q[2] === false));
    const [, , , a, b] = e.find(q => q[3] && q[0][0] === 10 && q[0][1] === 20); // the normals point outwards
    assert.ok([a, b].every(v => v[0] + v[1] > 0.99));
  }
  const round = Array.from({ length: 40 }, (_, i) => [20 * Math.cos(i * Math.PI / 20), 20 * Math.sin(i * Math.PI / 20)]);
  assert.equal(prismEdges(round, 0, 10).filter(q => q[2]).length, 40);
});
test('walls: roofs the lightest, the side away from the light darker, a use as a wash', () => {
  const sum = c => c.reduce((a, b) => a + b), roof = wallColour([0, 0, 1], [1, 0, 0]);
  assert.deepEqual(roof, wallColour([0, 0, 1], null)); // no wash on roofs
  assert.ok(sum(roof) > sum(wallColour([0, 1, 0], null)) && sum(wallColour([0, 1, 0], null)) > sum(wallColour([0, -1, 0], null)));
  const w = wallColour([0, 1, 0], [1, 0, 0]); assert.ok(w[0] > w[1] && w[1] > 0.3);
});
test('trees: on the site, 4 m clear of the buildings, always the same', () => {
  const E = 530000, N = 180000, site = rect(E, N, 100, 80), block = rect(E + 30, N + 20, 40, 40), t = siteTrees([site], [block]);
  assert.ok(t.length > 10 && t.length <= 37, `${t.length} trees`); // one for every 220 m² at most
  for (const { p } of t) { assert.ok(inside(p, site)); assert.ok(p[0] < E + 26 || p[0] > E + 74 || p[1] < N + 16 || p[1] > N + 64 || Math.hypot(Math.max(E + 30 - p[0], 0, p[0] - E - 70), Math.max(N + 20 - p[1], 0, p[1] - N - 60)) >= 4 - 1e-9); }
  assert.deepEqual(siteTrees([site], [block]), t);
  assert.ok(siteTrees([rect(E, N, 2000, 2000)], []).length <= 500);
  assert.deepEqual(siteTrees([], [block]), []);
});
test('terrain: heights as its triangles are drawn', () => {
  const t = { x0: 0, y0: 0, step: 10, nx: 2, ny: 2, base: 5, z: [0, 0, 0, 100] };
  assert.equal(meshAt(t, 5, 5), 10); assert.equal(meshAt(t, 9, 1), 6); assert.equal(meshAt(t, 1, 9), 6); assert.equal(meshAt(t, 11, 1), null);
});
test('name of the PNG', () => assert.equal(pngName('A/B', 'Sketch', new Date(2026, 11, 22)), 'A-B - Sketch - 2026-12-22.png'));
console.log(`${n} tests passed`);
