// node test/trees.mjs   Real trees round the site (js/trees.js): the colours, the tops, the outlines and both together.
import assert from 'node:assert/strict';
import { heightOf, paint, tops, outlines, fill, join, regions, vomUrl, towUrl, fetchTrees } from '../js/trees.js';
import { readTrees, seatTrees } from '../js/terr.js';

let n = 0;
const test = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const RAMP = [[0, 255, 255, 255], [1, 253, 255, 125], [5, 48, 201, 34], [10, 29, 145, 66], [62, 0, 115, 77]];
const colour = h => { const k = Math.max(0, RAMP.findIndex(r => r[0] >= h) - 1), a = RAMP[k], b = RAMP[k + 1], f = (h - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(q => Math.round(a[q] + (b[q] - a[q]) * f)); };
// A picture of trees [x, y from the north, height, radius] and of bare lines [x0, x1, y, height, width]
const picture = (w, h, trees, lines = []) => {
  const z = new Float32Array(w * h), px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (const [x, y, t, r] of trees) { const d = Math.hypot(i - x, j - y); if (d <= r) z[j * w + i] = Math.max(z[j * w + i], t * (1 - 0.4 * (d / r) ** 2)); }
  for (const [a, b, y, t, k] of lines) for (let i = a; i < b; i++) for (let j = y; j < y + k; j++) z[j * w + i] = t;
  z.forEach((v, i) => { if (v >= 2.5) px.set([...colour(v), 255], i * 4); });
  return { w, h, px };
};
const square = (x, y, d) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
const shape = (id, type, ring, mean, max) => ({ id, geometry: { type: 'MultiPolygon', coordinates: [[ring]] }, properties: { tow_id: id, woodland_type: type, mean_height: mean, max_height: max } });

await test('heights from the colours of the LIDAR map', () => {
  for (const h of [2.5, 3, 4.24, 7, 9.5]) near(heightOf(...colour(h)), h, 0.1);
  for (const h of [12, 18, 25, 40]) near(heightOf(...colour(h)), h, 1.8);
  assert.equal(heightOf(255, 255, 255), 0); assert.equal(heightOf(200, 30, 200), 0); // white; a colour not in it
});

await test('one tree for each top, with its height and crown; none along a cable', () => {
  const pic = picture(100, 80, [[20, 20, 8, 4], [50, 30, 16, 6], [59, 30, 14, 5]], [[5, 95, 60, 9, 2]]);
  const g = { x0: 516000, y1: 183080, w: 100, h: 80, z: new Float32Array(8000) };
  paint(g, pic.px, 100, 80, 0, 0);
  const t = tops(g);
  assert.equal(t.length, 3);
  const a = t.find(q => q.p[0] < 516030);
  near(a.p[0], 516020.5, 1.1); near(a.p[1], 183059.5, 1.1); near(a.h, 8, 0.2); near(a.r, 4, 0.6);
});

await test('outlines: a lone tree is one, a group is filled, and what is there already is not repeated', () => {
  const s = outlines([shape('a', 'Lone Tree', square(516000, 183000, 4), 5, 6), shape('b', 'Group of Trees', square(516050, 183000, 30), 8, 12), shape('c', 'Lone Tree', square(516000, 183050, 4), null, null)]);
  assert.equal(s.length, 2); // no height, no tree
  const t = fill(s, () => false), g = t.slice(1);
  near(t[0].p[0], 516002, 0.01); near(t[0].p[1], 183002, 0.01); near(t[0].r, Math.sqrt(16 / Math.PI), 0.01); assert.equal(t[0].h, 6);
  assert.ok(g.length > 20 && g.length < 70, `${g.length} in the group`);
  assert.ok(g.every(q => q.p[0] > 516050 && q.p[0] < 516080 && q.h >= 8 && q.h <= 12)); assert.equal(Math.max(...g.map(q => q.h)), 12);
  assert.deepEqual(fill(s, () => false), t); // always the same
  const j = join([{ p: [516003, 183002], h: 7, r: 2 }], s.slice(0, 1), [515990, 182990, 516100, 183100]);
  assert.equal(j.trees.length, 1); assert.equal(j.trees[0].h, 7);
});

await test('where to ask: whole metres are pixels, and the layers of the region', () => {
  assert.match(vomUrl([515700, 182800, 516700, 183500]), /bbox=515700,182800,516700,183500&width=1000&height=700&/);
  assert.ok(regions([515700, 182800, 516700, 183800]).includes('London'));
  assert.deepEqual(regions([425000, 564000, 426000, 565000]), ['North_East']); // Newcastle
  assert.match(towUrl([1, 2, 3, 4], 'London'), /FR_TOW_V2_London&.*bbox=1,2,3,4,urn:ogc:def:crs:EPSG::27700/);
});

const answers = (wms, wfs) => async u => {
  const f = /\/wms\?/.test(u) ? wms : wfs;
  if (!f) return { ok: false, status: 429, headers: new Map() };
  return { ok: true, status: 200, headers: new Map([['content-type', 'image/png']]), blob: async () => f(u), json: async () => f(u) };
};
const wms = u => { const [, x0, y0, x1, y1] = /bbox=(\d+),(\d+),(\d+),(\d+)/.exec(u).map(Number); return picture(x1 - x0, y1 - y0, [[516010 - x0, y1 - 183010, 8, 4], [517005 - x0, y1 - 183020, 10, 4]]); }; // the same two trees in any tile
const wfs = u => ({ features: /London/.test(u) ? [shape('a', 'Lone Tree', square(516098, 183098, 4), 5, 6)] : [] });

await test('fetching: tiles joined, both maps together, trees in the site left out', async () => {
  const r = await fetchTrees([516000, 183000, 517100, 183200], { get: answers(wms, wfs), read: async b => b });
  assert.equal(r.trees.length, 3); assert.ok(r.vom && r.tow);
  assert.ok(r.trees.some(t => Math.abs(t.p[0] - 517005) < 2)); // in the second tile
  assert.equal(new Set(r.trees.map(t => t.id)).size, 3);
  const s = await fetchTrees([516000, 183000, 517100, 183200], { get: answers(wms, wfs), read: async b => b, skip: p => p[0] < 516050 });
  assert.equal(s.trees.length, 2); assert.equal(s.skipped, 1);
});

await test('one map not answering is said, and the other is used; both failing is an error', async () => {
  const a = await fetchTrees([516000, 183000, 516200, 183200], { get: answers(null, wfs), read: async b => b });
  assert.equal(a.trees.length, 1); assert.ok(!a.vom && a.tow);
  const b = await fetchTrees([516000, 183000, 516200, 183200], { get: answers(wms, null), read: async b => b });
  assert.equal(b.trees.length, 1); assert.ok(b.vom && !b.tow);
  await assert.rejects(fetchTrees([516000, 183000, 516200, 183200], { get: answers(null, null), read: async b => b }), /too many requests/);
});

await test('kept with the option, and their feet on the terrain, or on the ground beyond it', () => {
  const p = { ground: 20, terrain: { x0: 516000, y0: 183000, step: 10, nx: 3, ny: 3, base: 22, z: [0, 10, 20, 0, 10, 20, 0, 10, 20] }, trees: readTrees([{ id: 'a', p: [516010, 183010], aod: 0, h: 8, r: 3, src: 'open' }, { id: 'b', p: [516500, 183010], aod: 0, h: 8, r: 3, src: 'open' }, { id: 'f', p: [516010, 183010], aod: 5, h: 8, r: 3 }]) };
  assert.deepEqual(p.trees.map(t => t.src), ['open', 'open', 'forma']);
  seatTrees(p);
  assert.deepEqual(p.trees.map(t => t.aod), [23, 20, 5]);
});
console.log(`${n} tests passed`);
