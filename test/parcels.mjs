// node test/parcels.mjs   Land Registry parcels (js/parcels.js) and GPS to National Grid (js/bng.js).
import assert from 'node:assert/strict';
import { toBng, fromBng } from '../js/bng.js';
import { wkt, url, rings, fetchParcels, lines, parcelAt, LAYER } from '../js/parcels.js';
import { readArea, fromCorners, suggest, km2, sizeText } from '../js/area.js';
import { readOption, newOption } from '../js/model.js';

let n = 0;
const test = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);

await test('GPS to National Grid with OSTN15, as PROJ with the OSTN15 grid (EPSG:4258 to 27700)', async () => {
  // from pyproj 3 with uk_os_OSTN15_NTv2_OSGBtoETRS.tif
  for (const [lat, lon, e, n] of [[51.536049, -0.335077, 515570.483, 183218.330], [51.5072, -0.1276, 530041.454, 180358.009], [51.45, 0.1, 546017.978, 174426.177]]) {
    const [x, y] = toBng(lat, lon); near(x, e, 0.03); near(y, n, 0.03);
    const [a, b] = fromBng(e, n); near(a, lat, 3e-7); near(b, lon, 5e-7);
  }
  // outside the London grid: the OS Helmert, there and back
  const p = toBng(55.95, -3.19), q = fromBng(...p); near(q[0], 55.95, 1e-7); near(q[1], -3.19, 1e-7);
});

await test('the area asked for: a WKT polygon in longitude, latitude', async () => {
  const w = wkt([515500, 183200, 515600, 183300]);
  assert.match(w, /^POLYGON\(\(-0\.336\d{3} 51\.53\d{4},/);
  assert.equal(w.split(',').length, 5);
  assert.match(url([515500, 183200, 515600, 183300]), /dataset=title-boundary&geometry=POLYGON.*&geometry_relation=intersects&limit=500$/);
});

await test('rings of a MultiPolygon in National Grid, closing point dropped', async () => {
  const sq = (lo, la, d) => [[lo, la], [lo + d, la], [lo + d, la + d], [lo, la + d], [lo, la]];
  const r = rings({ type: 'MultiPolygon', coordinates: [[sq(-0.335, 51.536, 0.001), sq(-0.3347, 51.5363, 0.0002)], [sq(-0.33, 51.53, 0.0005)]] });
  assert.equal(r.length, 2); assert.equal(r[0].length, 2); assert.equal(r[0][0].length, 4);
  near(r[0][0][1][0] - r[0][0][0][0], 69.4, 0.5); // 0.001° of longitude here
  assert.deepEqual(rings({ type: 'Point', coordinates: [0, 51] }), []);
});

// A stand-in for the API: a parcel 20 m square every 25 m over a 600 m square, at most 500 an answer
const fake = () => {
  const all = [], calls = [];
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    const e = 515000 + i * 25, n = 183000 + j * 25, ring = [[e, n], [e + 20, n], [e + 20, n + 20], [e, n + 20], [e, n]].map(([x, y]) => { const [la, lo] = fromBng(x, y); return [lo, la]; });
    all.push({ type: 'Feature', properties: { reference: String(1000 + i * 24 + j), dataset: 'title-boundary' }, geometry: { type: 'MultiPolygon', coordinates: [[ring]] }, box: [e, n, e + 20, n + 20] });
  }
  const get = async u => {
    const m = /geometry=([^&]+)/.exec(u), pts = decodeURIComponent(m[1]).match(/-?\d+\.\d+ -?\d+\.\d+/g).map(s => { const [lo, la] = s.split(' ').map(Number); return toBng(la, lo); });
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    calls.push(b);
    const f = all.filter(x => x.box[0] <= b[2] && x.box[2] >= b[0] && x.box[1] <= b[3] && x.box[3] >= b[1]).slice(0, 500);
    return { ok: true, status: 200, json: async () => ({ type: 'FeatureCollection', features: f }) };
  };
  return { all, calls, get };
};

await test('fetching an area: full answers are cut in four until every parcel is in, once each', async () => {
  const f = fake();
  const r = await fetchParcels([515000, 183000, 515600, 183600], { get: f.get });
  assert.equal(r.parcels.length, 576);
  assert.equal(new Set(r.parcels.map(p => p.id)).size, 576);
  assert.equal(r.calls, 5); // the whole (full), then its four quarters
  const p = r.parcels.find(x => x.id === '1000');
  near(p.polys[0][0][0][0], 515000, 0.05); near(p.polys[0][0][0][1], 183000, 0.05);
});

await test('fetching: the service down or out of reach is said plainly', async () => {
  await assert.rejects(fetchParcels([515000, 183000, 515100, 183100], { get: async () => ({ ok: false, status: 503 }) }), /answered 503: the service may be down/);
  await assert.rejects(fetchParcels([515000, 183000, 515100, 183100], { get: async () => { throw new TypeError('Failed to fetch'); } }), /could not be reached/);
});

await test('parcels as underlay line work, and the parcel under a point', async () => {
  const f = fake(), { parcels } = await fetchParcels([515000, 183000, 515060, 183060], { get: f.get });
  const d = lines(parcels, 0xff0000);
  assert.equal(d.layers[0].name, LAYER); assert.equal(d.segs.length / 4, parcels.length * 4); assert.equal(d.entClosed.length, parcels.length);
  assert.ok(d.entClosed.every(Boolean)); assert.equal(d.segColour[0], 0xff0000);
  near(d.box[0], 515000, 0.05); near(d.box[2], 515070, 0.05);
  const p = parcelAt(parcels, [515030, 183030]);
  assert.equal(p.points.length, 4); near(p.area, 400, 1); near(p.points[0][0], 515025, 0.05);
  assert.equal(parcelAt(parcels, [515022, 183022]), null); // in the gap between parcels
});

await test('the context area: read, from two corners, suggested round the sites, kept in the option', async () => {
  assert.deepEqual(fromCorners([516500, 183400], [516100, 183000]), [516100, 183000, 516500, 183400]);
  assert.equal(readArea([1, 2, 1, 5]), null); assert.equal(readArea('x'), null); assert.equal(readArea([0, 0, NaN, 1]), null);
  assert.deepEqual(suggest([[[516123.4, 183011], [516300, 183250.2]]]), [515920, 182810, 516500, 183460]);
  assert.equal(suggest([]), null);
  near(km2([0, 0, 2000, 1500]), 3, 1e-12); assert.equal(sizeText([0, 0, 1200, 950]), '1,200 × 950 m');
  const file = a => { const o = newOption(); o.project.area = a; return JSON.stringify(o); };
  assert.deepEqual(readOption(file([516100, 183000, 516500, 183400])).project.area, [516100, 183000, 516500, 183400]);
  assert.equal('area' in readOption(file([1, 1, 0, 0])).project, false);
});

console.log(`\n${n} tests passed`);
