// node test/secs.mjs   Section lines in plan: which way they look, their box, their heights, and what is saved
import assert from 'node:assert/strict';
import { readSections, nextName, markOf, axesOf, flip, looks, boxOf, fromBox, reach, heights, lookAt, along, angleOf } from '../js/secs.js';
import { facesOf, holds, readSection } from '../js/crop.js';
import { readOption, newOption } from '../js/model.js';
import { viewRows, readPres } from '../js/pres.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const E = 516000, N = 183000, S = { id: 'x1', name: 'Section A', p: [E, N], q: [E + 40, N], depth: 30 };

test('from left to right it looks up the plan; flipped, down', () => {
  assert.equal(looks(S), 'north'); assert.equal(looks(flip(S)), 'south'); assert.deepEqual(flip(flip(S)), S);
  assert.equal(looks({ ...S, q: [E, N + 40] }), 'west'); assert.equal(looks({ ...S, q: [E + 40, N - 40] }), 'north-east');
});
test('its box holds what is ahead, to its depth, and nothing behind the line', () => {
  for (const s of [S, flip(S), { ...S, q: [E + 30, N + 25] }]) {
    const f = facesOf(boxOf(s, [0, 10])), { u, v, l } = axesOf(s), at = (i, j) => [s.p[0] + u[0] * i + v[0] * j, s.p[1] + u[1] * i + v[1] * j];
    assert.ok(holds(f, at(1, 1)) && holds(f, at(l - 1, 29))); assert.ok(!holds(f, at(5, -0.1)) && !holds(f, at(5, 30.1)) && !holds(f, at(-0.1, 5)) && !holds(f, at(l + 0.1, 5)));
  }
});
test('dragging the box in 3D moves the line, its depth and its heights', () => {
  const b = boxOf(S, [-5, 20]), k = structuredClone(b); k.u = [-3, 45]; k.v = [2, 50];
  const s = fromBox(S, k, b); assert.deepEqual([s.p, s.q, s.depth, s.z], [[E - 3, N + 2], [E + 45, N + 2], 48, undefined]);
  k.z = [-5, 12]; assert.deepEqual(fromBox(S, k, b).z, [-5, 12]);
});
test('a new section looks past the buildings ahead of it, and 50 m when there are none', () => {
  assert.equal(reach(S, [rect(E + 5, N + 10, 10, 20)]), 35); assert.equal(reach(S, [rect(E + 5, N - 30, 10, 20)]), 50); assert.equal(reach(S, [rect(E + 60, N + 10, 10, 20)]), 50);
});
test('its heights take in the tallest thing inside, the basement and the terrain, not what is outside', () => {
  const x = [{ points: rect(E + 5, N - 5, 10, 20), from: -4, to: 31 }, { points: rect(E + 90, N, 10, 10), from: 0, to: 90 }];
  assert.deepEqual(heights(S, x, () => null), [-9, 36]); assert.deepEqual(heights(S, x, () => 40), [-9, 45]);
  assert.deepEqual(heights(S, [{ points: rect(E - 100, N - 100, 300, 300), from: 0, to: 12 }], () => null), [-5, 17]); // larger than the box
});
test('the camera is square to the line, behind it, and all of it fits', () => {
  const b = boxOf(S, [-5, 20]), v = lookAt(S, b, 2); near(v.tgt[0], E + 20); near(v.pos[0], E + 20); assert.ok(v.pos[1] < N - 100); near(v.pos[2], v.tgt[2]);
  assert.ok(v.half >= 12.5 && v.half * 2 >= 20); assert.ok(lookAt(S, b, 0.5).half >= 40);
});
test('any angle; close to a direction or square to it, it follows it', () => {
  const D = [{ a: 0.5, name: 'main', along: 'Main' }, { a: 0.52, name: 'B01', along: 'Along B01' }], at = (t, l = 50) => [E + Math.cos(t) * l, N + Math.sin(t) * l];
  assert.equal(along([E, N], at(1), D), null);
  for (const [t, to, name] of [[0.51, 0.5, 'Main'], [0.53, 0.52, 'Along B01'], [0.47 + Math.PI, 0.5 + Math.PI, 'Main'], [0.49 + Math.PI / 2, 0.5 + Math.PI / 2, 'Square to main']]) { const r = along([E, N], at(t), D); assert.equal(r.name, name); near(Math.atan2(Math.sin(to - Math.atan2(r.p[1] - N, r.p[0] - E)), 1), 0); }
  assert.ok(along([E, N], at(1.2), D.slice(0, 1), Math.PI)); // Shift: always
  assert.equal(along([E, N], at(0.5 + Math.PI / 2), [{ ...D[0], only: true }]), null);
  assert.equal(angleOf({ p: [E, N], q: [E + 10, N - 10] }), 315); assert.equal(angleOf(S), 0);
});
test('names go A, B, C and fill gaps; the head shows the letter', () => {
  assert.equal(nextName([]), 'Section A'); assert.equal(nextName([S]), 'Section B'); assert.equal(nextName([{ name: 'section b' }]), 'Section A');
  assert.equal(nextName(Array.from({ length: 26 }, (_, i) => ({ name: `Section ${String.fromCharCode(65 + i)}` }))), 'Section AA');
  assert.equal(markOf('Section A'), 'A'); assert.equal(markOf('Through the courtyard'), '');
});
test('saved with the option; what is not sound is left out; the ground of its box is kept in a saved view', () => {
  const o = newOption(); o.project.sections = [S, { ...S }, { ...S, id: 'x2', q: S.p }, { ...S, id: 'x3', depth: -1 }, { ...S, id: 'x4', z: [3, 1], name: '' }, null];
  const r = readOption(JSON.stringify(o)); assert.deepEqual(r.project.sections, [S, { ...S, id: 'x4', name: 'Section' }]);
  o.project.sections = 'no'; assert.equal(readOption(JSON.stringify(o)).project.sections, undefined);
  assert.equal(readSection(boxOf(S, [0, 9])).earth, true); assert.equal('earth' in readSection({ ...boxOf(S, [0, 9]), earth: 1 }), false);
  assert.deepEqual(readSections(undefined), []);
});
test('each one is a page of the Presentation, and can be left out', () => {
  const o = newOption(); o.project.sections = [S];
  const r = viewRows(o, readPres({})).find(x => x.section); assert.deepEqual([r.title, r.on, r.style], ['Section A', true, 'sketch']);
  assert.equal(viewRows(o, readPres({ views: { 'section x1': { on: false } } })).find(x => x.section).on, false);
});
console.log(`${n} passed`);
