// node test/keep.mjs   The copy of the underlays kept in the browser (js/keep.js), without a browser.
import assert from 'node:assert/strict';
import { hash, idOf, pack, sizeOf, lookOf, setLook, toDrop } from '../js/keep.js';
import { Underlay } from '../js/snap.js';
import { lines } from '../js/parcels.js';

const test = (name, f) => { f(); console.log('ok  ' + name); };
const bytes = s => new TextEncoder().encode(s);
const under = k => new Underlay('a.dxf', { ...lines([{ polys: [[[[0, 0], [1000, 0], [1000, 500], [0, 500]]]] }]), texts: [{ x: 100, y: 200, h: 50, s: 'A' }] }, k);

test('the id is of the content and the units, not of the name', () => {
  assert.equal(hash(bytes('one')), hash(bytes('one')));
  assert.notEqual(hash(bytes('one')), hash(bytes('onf')));
  assert.notEqual(idOf(bytes('one'), 1), idOf(bytes('one'), 0.001));
  const many = new Set(); for (let i = 0; i < 20000; i++) many.add(hash(bytes('x' + i)));
  assert.equal(many.size, 20000);
});
test('an underlay comes back the same, in metres, with its snap index', () => {
  const u = under(0.001), v = new Underlay('a.dxf', structuredClone(pack(u)), 1);
  assert.deepEqual([...v.segs], [...u.segs]); assert.deepEqual(v.box, [0, 0, 1, 0.5]); assert.deepEqual(v.texts, u.texts);
  assert.deepEqual([...v.entElev], [...u.entElev]); assert.deepEqual(v.entClosed, u.entClosed);
  assert.deepEqual(v.near([0.5, 0], 0.01), u.near([0.5, 0], 0.01));
  assert.ok(sizeOf(pack(u)) > u.segs.byteLength);
});
test('how it is shown comes back; a look of other layers leaves them alone', () => {
  const u = under(1), v = under(1);
  u.on = false; u.colour = '#123456'; u.own = false; u.layers[0].on = false;
  setLook(v, lookOf(u)); assert.deepEqual(lookOf(v), lookOf(u));
  setLook(v, { on: true, colour: 'red', own: true, layers: '11' });
  assert.deepEqual(lookOf(v), { on: true, colour: '#123456', own: true, layers: '0' });
});
test('over the limit the oldest go first, never those of the option', () => {
  const m = [{ id: 'a', size: 50, used: 1 }, { id: 'b', size: 50, used: 2 }, { id: 'c', size: 50, used: 3 }];
  assert.deepEqual(toDrop(m, new Set(), 150), []);
  assert.deepEqual(toDrop(m, new Set(['a']), 100), ['b']);
});
