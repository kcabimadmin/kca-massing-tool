// node test/views.mjs   Saved 3D views: the other kind of camera, names, and the style each takes to Presentation
import assert from 'node:assert/strict';
import { nextName, rename, placed } from '../js/views.js';
import { asKind, TAN } from '../js/cam.js';
import { readSections, viewOf, camOf, fromCam, toKind, flip } from '../js/secs.js';
import { viewRows, readPres, tagOf } from '../js/pres.js';
import { readOption, newOption, rateRows } from '../js/model.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const persp = { name: 'V', kind: 'persp', pos: [300, 400, 1200], tgt: [0, 0, 0], half: 9, zoom: 1, style: 'model', section: null };

test('camera: the other kind looks from the same side, at the same size, and back again', () => {
  const a = asKind(persp, 'axo'); assert.equal(a.kind, 'axo'); near(a.half / a.zoom, 1300 * TAN); near(a.pos[0] / a.pos[2], 0.25);
  assert.equal(a.style, 'model'); assert.equal(a.name, 'V'); assert.equal(asKind(a, 'axo'), a);
  const b = asKind(a, 'persp'); b.pos.forEach((v, i) => near(v, persp.pos[i], 1e-6));
  near(Math.hypot(...asKind({ ...a, zoom: 2 }, 'persp').pos), 650, 1e-6); // zoomed in twice: twice as near
});
test('names: the next free one; a new name goes to Presentation too', () => {
  assert.equal(nextName([]), 'View 1'); assert.equal(nextName([{ name: 'A' }, { name: 'View 3' }]), 'View 4');
  const v = { ...persp }, o = { views: [v], pres: readPres({ cover: { view: 'V' }, views: { V: { on: false, style: 'plain' } } }) };
  rename(o, v, 'Park'); assert.equal(v.name, 'Park'); assert.equal(o.pres.cover.view, 'Park'); assert.deepEqual(o.pres.views, { Park: { on: false, style: 'plain' } });
});
test('style: Presentation takes the one saved with the view; an old view keeps what was picked there', () => {
  const o = { views: [persp, { ...persp, name: 'Old', style: undefined }, { ...persp, name: 'New' }] }, P = readPres({ views: { V: { on: false, style: 'sketch' }, Old: { on: true, style: 'plain' } } });
  assert.deepEqual(viewRows(o, P).slice(1).map(r => [r.name, r.on, r.style]), [['V', false, 'model'], ['Old', true, 'plain'], ['New', true, 'model']]);
});
test('order: the pages follow the lists; what each says of its camera and style', () => {
  assert.deepEqual(placed([1, 2, 3], 0, 2), [2, 3, 1]); assert.deepEqual(placed([1, 2, 3], 2, 0), [3, 1, 2]); assert.deepEqual(placed([1, 2], 1, 2), [1, 2]);
  const s = { id: 'x1', name: 'Section A' }, o = { views: placed([persp, { ...persp, name: 'W', kind: 'axo', style: 'plain' }], 1, 0), project: { sections: [s, { ...s, id: 'x2', name: 'Section B', kind: 'persp', style: 'sketch' }] } };
  assert.deepEqual(viewRows(o, readPres(null)).map(r => `${r.title}: ${tagOf(r)}`), ['Aerial view: Persp · Sketch', 'W: Axo', 'V: Persp · Model', 'Section A: Axo', 'Section B: Persp · Sketch']);
});
test('option file: the style is kept, and anything else in its place is dropped', () => {
  const o = newOption(); o.views = [persp, { ...persp, name: 'B', style: 'neon' }];
  const r = readOption(JSON.stringify(o)); assert.equal(r.views[0].style, 'model'); assert.ok(!('style' in r.views[1]));
});
test('sections: straight on in either camera; one turned by hand is kept from its line', () => {
  const s = { id: 'x1', name: 'Section A', p: [0, 0], q: [100, 0], depth: 50 }, box = { u: [0, 100], v: [0, 50], z: [0, 40] };
  const a = viewOf(s, box, 2), b = viewOf(toKind(s, 'persp'), box, 2);
  assert.equal(a.kind, 'axo'); assert.equal(b.kind, 'persp'); near(b.pos[0], 50); near(b.tgt[1], 0); assert.ok(b.pos[1] < 0); near(-b.pos[1] * TAN, a.half);
  const v = { kind: 'persp', pos: [80, -200, 90], tgt: [50, 10, 5], half: 30, zoom: 1 }, k = { ...toKind(s, 'persp'), style: 'model', cam: camOf(s, v) };
  fromCam(k).pos.forEach((q, i) => near(q, v.pos[i], 1e-3)); fromCam(flip(k)).pos.forEach((q, i) => near(q, [20, 200, 90][i], 1e-3)); // flipped: from the other side
  assert.deepEqual(readSections([k]), [k]); assert.equal(viewOf(k, box, 2).section, box);
  assert.deepEqual(readSections([{ ...s, kind: 'fish', style: 'neon', cam: { pos: 3 } }]), [s]);
  const back = toKind(toKind(k, 'axo'), 'persp'); back.cam.pos.forEach((q, i) => near(q, k.cam.pos[i], 0.01));
  assert.equal(viewRows({ views: [], project: { sections: [k] } }, readPres({ views: { 'section x1': { on: true, style: 'sketch' } } })).at(-1).style, 'model');
});
test('percentages: said as set in Settings', () => {
  const r = structuredClone(newOption().project.rules); r.rates.gia = 0.925; r.homeSizes = [90, 77];
  assert.deepEqual(rateRows(r)[1], ['GIA', '92.5% of GEA']); assert.equal(rateRows(r).at(-1)[1], 'residential NIA ÷ 90 or 77 m²');
});
console.log(`${n} tests passed`);
