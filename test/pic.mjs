// node test/pic.mjs   Images under the plan (js/pic.js): scaling, moving, turning, and reading them from a file.
import assert from 'node:assert/strict';
import { corners, scaled, turned, moved } from '../js/pic.js';
import * as M from '../js/model.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const E = 530000, N = 180000;
const pic = { id: 'p1', name: 'sketch.jpg', w: 2000, h: 1000, mpp: 0.05, x: E, y: N, rot: 0, opacity: 0.6, on: true, locked: false };

test('corners', () => {
  const c = corners(pic);
  near(c[0][0], E - 50); near(c[0][1], N - 25); near(c[2][0], E + 50); near(c[2][1], N + 25);
  const r = corners({ ...pic, rot: 90 });
  near(r[0][0], E + 25); near(r[0][1], N - 50);
});

test('scale from two points and a distance: the first point stays put', () => {
  const a = [E - 40, N - 10], b = [E + 10, N - 10]; // 50 m apart on the image
  const k = 35 / 50, s = scaled(pic, a, k); // really 35 m
  near(s.mpp, 0.035);
  const was = (pic.x - a[0]) / pic.mpp, now = (s.x - a[0]) / s.mpp; near(was, now); // same pixel under a
  // b is now 35 m from a
  const px = (b[0] - pic.x) / pic.mpp, bx = s.x + px * s.mpp; near(bx - a[0], 35);
});

test('turn about a point, and move', () => {
  const t = turned(pic, [E - 50, N - 25], 90);
  near(t.rot, 90); near(t.x, E - 75); near(t.y, N + 25);
  const c = corners(t); near(c[0][0], E - 50, 1e-6); near(c[0][1], N - 25, 1e-6); // the centre of turn stays
  near(turned(pic, [E, N], 200).rot, -160); // kept between -180 and 180
  const m = moved(pic, [3, -4]); near(m.x, E + 3); near(m.y, N - 4);
});

test('read from a file', () => {
  const o = M.newOption();
  o.project.pictures = [pic, { ...pic, id: 'p2', mpp: -1 }, { ...pic, id: 'p3', opacity: 0, locked: true, scaled: true }, 'nonsense'];
  const r = M.readOption(JSON.stringify({ ...o, pictureData: { p1: 'data:image/jpeg;base64,AAAA' } }));
  assert.deepEqual(r.project.pictures.map(p => p.id), ['p1', 'p3']);
  near(r.project.pictures[1].opacity, 0.1); assert.equal(r.project.pictures[1].locked, true); assert.equal(r.project.pictures[1].scaled, true);
  assert.equal(r.pictureData.p1.slice(0, 10), 'data:image'); // left for the page to take out
  assert.equal(M.readOption(JSON.stringify(M.newOption())).project.pictures, undefined);
});

console.log(`\n${n} tests passed`);
