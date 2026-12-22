// node test/forma.mjs   Context from a Forma export (js/forma.js): the zip, the coordinates and the buildings.
import assert from 'node:assert/strict';
import { unzip, readMe, utmToBng, placer, outline, readObj, heightAt, readForma } from '../js/forma.js';
import { zip } from '../js/zip.js';
import { readTerrain, readTrees, terrainAt, contours } from '../js/terr.js';
import { SOURCES, formaLayers, readFormaInfo, sourcesOf } from '../js/src.js';
import { readNotes, fmtZ } from '../js/notes.js';

let n = 0;
const test = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const enc = new TextEncoder();
// As Forma's README for Perivale (21/12/2026)
const README = 'Export\n\nThe coordinates are in the coordinate reference system UTM zone 30N (EPSG:32630).\nThe coordinates are in reference to the point X: 685564.9998609619, Y: 5712936.170556044.\n';
// A small OBJ as Forma writes it: a terrain of two triangles, a 10 x 20 m building 6 m high and a tree
const OBJ = `g terrain:pro_x:t-geometry_0-0
v -100 20 -100
v 100 30 -100
v -100 10 100
v 100 20 100
f 1 3 2
f 2 3 4
g basic:pro_x:aaa+0123abcd-1111-2222-3333-444455556666:1-0123abcd-1111-2222-3333-444455556666-0
v 0 22 0
v 10 22 0
v 10 22 -20
v 0 22 -20
v 0 16 0
v 10 16 0
v 10 16 -20
v 0 16 -20
f 5 6 7
f 5 7 8
f 9 11 10
f 9 12 11
f 5 9 10
f 5 10 6
g integrate:pro_x:t:1-Tree3DMesh-0
v 50 30 50
v 51 30 50
v 50 35 50
f 13 14 15
`;

await test('the zip, stored', async () => {
  const z = zip([{ path: 'README.txt', data: enc.encode(README) }, { path: 'Proposal 1.obj', data: enc.encode(OBJ) }]);
  const f = await unzip(await z.arrayBuffer());
  assert.deepEqual(f.map(x => x.name), ['README.txt', 'Proposal 1.obj']);
  assert.equal(new TextDecoder().decode(f[1].data), OBJ);
});

await test('the README: zone and reference point', async () => {
  assert.deepEqual(readMe(README), { zone: 30, north: true, x0: 685564.9998609619, y0: 5712936.170556044 });
  assert.equal(readMe('nothing here'), null);
});

await test('UTM 30N to British National Grid, as pyproj with the OSTN15 grid (EPSG:32630 to 27700)', async () => {
  const [e, n] = utmToBng(685564.9998609619, 5712936.170556044, 30);
  near(e, 516318.419, 0.03); near(n, 183339.434, 0.03);
  const [e2, n2] = utmToBng(686564.9998609619, 5712936.170556044, 30);
  near(e2, 517318.088, 0.03); near(n2, 183325.746, 0.03);
  // the quick placement agrees with the full one 1.4 km away to a centimetre (the OSTN15 shifts bend a little)
  const p = placer(readMe(README)), q = p(1000, -1000), r = utmToBng(686564.9998609619, 5713936.170556044, 30);
  near(q[0], r[0], 0.01); near(q[1], r[1], 0.01);
});

await test('outline of flat triangles: sides used once, anticlockwise, no points in line', async () => {
  const o = outline([[[0, 0], [10, 0], [10, 10]], [[0, 0], [10, 10], [0, 10]], [[10, 0], [20, 0], [20, 10]], [[10, 0], [20, 10], [10, 10]]]);
  assert.equal(o.length, 4);
  const s = o.reduce((a, p, i) => { const q = o[(i + 1) % o.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  assert.ok(s > 0); near(s / 2, 200, 1e-9);
});

await test('the OBJ: buildings as prisms, the terrain, the trees', async () => {
  const { buildings, ground, trees } = readObj(OBJ);
  assert.equal(trees.length, 1); near(trees[0].base, 30, 1e-9); near(trees[0].top, 35, 1e-9); near(trees[0].r, 2 / 3, 1e-9);
  assert.equal(buildings.length, 1);
  const b = buildings[0];
  assert.equal(b.fid, '0123abcd-1111-2222-3333-444455556666');
  assert.equal(b.base, 16); assert.equal(b.top, 22); assert.equal(b.points.length, 4);
  near(heightAt(ground, 0, 0), 20, 1e-9); near(heightAt(ground, 100, -100), 30, 1e-9); assert.equal(heightAt(ground, 500, 0), null);
});

await test('all of it: BNG points, buildings at their real level from our ground, terrain grid and trees', async () => {
  const z = zip([{ path: 'README.txt', data: enc.encode(README) }, { path: 'Proposal 1.obj', data: enc.encode(OBJ) }]);
  const r = await readForma(await z.arrayBuffer());
  assert.equal(r.ground, 20); assert.equal(r.buildings.length, 1);
  const b = r.buildings[0];
  assert.equal(b.base, -4); assert.equal(b.h, 6); assert.equal(b.aod, 16); assert.equal(b.src, 'forma'); // its foot at 16 m AOD, our ground at 20
  const t = r.terrain; assert.equal(t.step, 5); assert.equal(t.base, 10); assert.ok(readTerrain(t));
  const mid = utmToBng(685564.9998609619 + 50, 5712936.170556044 + 50, 30);
  near(terrainAt(t, mid[0], mid[1]), 25, 0.05); // the plane 20 + x / 20 - z / 20, on a grid 5 m square
  assert.equal(r.trees.length, 1); assert.equal(r.trees[0].h, 5); assert.equal(r.trees[0].aod, 30); assert.equal(readTrees(r.trees).length, 1);
  const xs = b.points.map(p => p[0]), ys = b.points.map(p => p[1]);
  near(Math.max(...xs) - Math.min(...xs), 10.3, 0.4); near(Math.max(...ys) - Math.min(...ys), 20.1, 0.4); // turned about 0.8° from UTM
  near(Math.min(...xs), 516318.42, 0.5); near(Math.min(...ys), 183339.29, 0.5);
  // the ground level at a point given in BNG
  const r2 = await readForma(await z.arrayBuffer(), utmToBng(685564.9998609619 + 50, 5712936.170556044 + 50, 30));
  near(r2.ground, 25, 0.02); // the terrain is the plane 20 + x / 20 - z / 20
  await assert.rejects(readForma(await zip([{ path: 'x.obj', data: enc.encode(OBJ) }]).arrayBuffer()), /README/);
  await assert.rejects(readForma(await zip([{ path: 'README.txt', data: enc.encode(README) }]).arrayBuffer()), /no OBJ/);
});

await test('terrain and trees read back from the option file; contours', async () => {
  const t = { x0: 0, y0: 0, step: 10, nx: 3, ny: 2, base: 10, z: [0, 50, 100, 0, 50, null], src: 'forma' };
  assert.deepEqual(readTerrain(t), t);
  assert.equal(readTerrain({ ...t, z: [0, 1] }), null); assert.equal(readTerrain({ ...t, step: 0 }), null); assert.equal(readTerrain({ ...t, z: [0, 50, 100, 0, 50, 'x'] }), null);
  near(terrainAt(t, 5, 5), 12.5, 1e-9); assert.equal(terrainAt(t, 15, 5), null); assert.equal(terrainAt(t, -1, 5), null);
  const c = contours(t); // 10 to 15 m across the first cell: 11, 12, 13, 14 and the major line at 15 on its edge
  assert.equal(c.lines.length, 4); assert.ok(c.major.length <= 1);
  const h = contours(t, 0.5); assert.ok(h.lines.length + h.major.length >= 9); assert.ok(h.major.length >= 1); // 10.5 to 14.5 m; 12.5 m is a major line
  assert.deepEqual(readTrees([{ id: 'a', p: [1, 2], aod: 20, h: 8, r: 3 }, { id: 'b', p: [1, 2], aod: 20, h: 8 }]).map(x => x.id), ['a']);
});

await test('spot heights: read back from the option file, written as on a survey', async () => {
  assert.deepEqual(readNotes([{ id: 'a', type: 'spot', p: [1, 2], z: 23.45 }, { id: 'b', type: 'spot', p: [1, 2] }, { id: 'c', type: 'spot', p: [1, 2], z: 1e6 }]).map(x => x.id), ['a']);
  assert.equal(fmtZ(23.456), '+23.46'); assert.equal(fmtZ(-1.2), '−1.20'); assert.equal(fmtZ(0), '+0.00');
});

await test('sources and accuracy: the Forma layers from NOTICE.txt, and those of an option', async () => {
  const notice = 'Terrain data: ©UK Environment Agency, 2022.\nhttps://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc\nVegetation data from OpenStreetMap, licensed under the ODbL\n© OpenStreetMap, Esri, Microsoft, Google\nhttps://docs.overturemaps.org/attribution/';
  assert.deepEqual(formaLayers(notice), { terrain: 'forma-dtm', buildings: 'forma-overture', trees: 'forma-osm-trees' });
  assert.deepEqual(formaLayers(''), { terrain: 'forma-terrain', buildings: 'forma-buildings', trees: 'forma-trees' });
  assert.deepEqual(readFormaInfo({ file: 'a.zip', date: '2026-12-22', terrain: 'forma-dtm', buildings: 'x' }), { file: 'a.zip', date: '2026-12-22', terrain: 'forma-dtm' });
  const p = { forma: { file: 'a.zip', date: '2026-12-22', terrain: 'forma-dtm', buildings: 'forma-overture', trees: 'forma-osm-trees' }, context: [{ src: 'forma' }, { src: 'osm' }], terrain: {}, trees: [{ src: 'open' }] };
  const s = sourcesOf(p);
  assert.deepEqual(s.map(q => q.key), ['forma-overture', 'osm-dxf', 'forma-dtm', 'open-trees']);
  assert.match(s[0].from, /a\.zip, imported 22\/12\/2026/); assert.match(s[0].name, /Overture buildings/); assert.match(s[2].acc, /0\.15 m/);
  assert.deepEqual(sourcesOf({ context: [{ src: 'forma' }] }).map(q => q.key), ['forma-buildings']); // imported before the layers were kept
  for (const v of Object.values(SOURCES)) assert.ok(v.what && v.name && v.by && v.acc);
});

console.log(`\n${n} tests passed`);
