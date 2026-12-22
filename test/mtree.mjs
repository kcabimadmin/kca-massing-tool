// node test/mtree.mjs   The trees of the Model view (js/mtree.js): their shapes and how they stand.
import assert from 'node:assert/strict';
import { TREES, TREE_DEFAULT, shapes, stance } from '../js/mtree.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const kinds = [...new Set(TREES.map(t => t.kind))];

test('the kinds offered: one of them the usual one, each with its own name', () => {
  assert.ok(TREES.some(t => t.id === TREE_DEFAULT));
  assert.equal(new Set(TREES.map(t => t.id)).size, TREES.length); assert.equal(new Set(TREES.map(t => t.name)).size, TREES.length);
});
test('shapes: whole triangles, sound numbers, inside the crown or between foot and top', () => {
  for (const k of kinds) for (const count of [50, 2000, 15000]) {
    const s = shapes(k, count);
    for (const q of [...s.shapes, ...(s.stem ? [s.stem] : [])]) {
      assert.equal(q.pos.length % 9, 0); assert.equal(q.nor.length, q.pos.length); assert.equal(q.col.length, q.pos.length);
      assert.ok(q.pos.every(Number.isFinite) && q.nor.every(Number.isFinite));
    }
    for (const q of s.shapes) for (let i = 0; i < q.pos.length; i += 3) {
      assert.ok(Math.hypot(q.pos[i], q.pos[i + 1]) < 1.35, `${k}: ${Math.hypot(q.pos[i], q.pos[i + 1])} wide`);
      assert.ok(q.pos[i + 2] > (s.whole ? -0.05 : -1.35) && q.pos[i + 2] < (s.whole ? 1.05 : 1.35));
    }
  }
});
test('more trees, simpler ones: never far over the triangles allowed', () => {
  for (const k of kinds) {
    const size = count => Math.max(...shapes(k, count).shapes.map(q => q.pos.length / 9));
    assert.ok(size(200) > size(15000), k);
    for (const count of [2000, 6000, 15000]) assert.ok(size(count) * count < 4.5e6, `${k}: ${size(count) * count} for ${count}`);
  }
});
test('the same shapes every time', () => { for (const k of kinds) assert.deepEqual(shapes(k, 300), shapes(k, 300)); });
test('how a tree stands: its top at its height, its crown clear of the ground', () => {
  for (const k of kinds) for (const [h, r] of [[3, 1], [8, 3], [20, 6], [4, 4]]) {
    const s = stance(k, h, r);
    assert.ok(Math.abs(s.mid + s.up - h) < 1e-9); assert.ok(s.mid - s.up >= 0.05 * h, `${k} ${h}`); assert.ok(s.r <= r && s.pin > 0);
  }
});
console.log(`${n} tests passed`);
