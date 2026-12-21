// node test/imp.mjs   Masses from a CAD plan (js/imp.js): the sample plan, and faults put right or reported.
import assert from 'node:assert/strict';
import * as G from '../js/geom.js';
import * as M from '../js/model.js';
import { parseDxf } from '../js/dxf.js';
import { Underlay } from '../js/snap.js';
import { readPlan, layerKind, squareUp, storeysIn, LAYERS } from '../js/imp.js';
import { template } from './tpl.mjs';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const E = 530000, N = 180000;
// A DXF of entities only, in metres: [layer, points, closed] as LWPOLYLINE, or [layer, a, b] as LINE
const dxf = list => ['0', 'SECTION', '2', 'ENTITIES', ...list.flatMap(e => e[0] === 'LINE'
  ? ['0', 'LINE', '8', e[1], '10', e[2][0], '20', e[2][1], '11', e[3][0], '21', e[3][1]]
  : e[0] === 'TEXT' ? ['0', 'TEXT', '8', e[1], '10', e[2][0], '20', e[2][1], '40', 1, '1', e[3]]
  : ['0', 'LWPOLYLINE', '8', e[0], '90', e[1].length, '70', e[2] ? 1 : 0, ...e[1].flatMap(([x, y]) => ['10', E + x, '20', N + y])]), '0', 'ENDSEC', '0', 'EOF'].join('\n');
const plan = (list, opt = M.newOption()) => readPlan(new Underlay('t.dxf', parseDxf(typeof list === 'string' ? list : dxf(list)), 1), opt);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

test('layer names', () => {
  assert.deepEqual(layerKind('KCA-RES-08'), { kind: 'mass', use: 'residential', storeys: 8 });
  assert.deepEqual(layerKind('kca_ret_1'), { kind: 'mass', use: 'retail', storeys: 1 });
  assert.equal(layerKind('KCA-SITE').kind, 'site'); assert.equal(layerKind('KCA-SITE-BOUNDARY').kind, 'site');
  assert.equal(layerKind('KCA-NOBUILD').kind, 'nobuild'); assert.equal(layerKind('KCA-RESTRICTED').kind, 'nobuild');
  assert.equal(layerKind('KCA-COURT').kind, 'court'); assert.equal(layerKind('KCA-MASSING-RETAIL').kind, 'skip');
  assert.equal(layerKind('KCA-RES8').kind, 'bad'); assert.equal(layerKind('KCA-HOTEL-05').kind, 'bad'); assert.equal(layerKind('KCA-RES-0').kind, 'bad');
  assert.equal(layerKind('A-WALL'), null); assert.equal(layerKind('KCASITE'), null);
  // The scheme agreed on 17/12: uses named in full, as in the tool
  assert.deepEqual(layerKind('KCA_MASS_Residential'), { kind: 'mass', use: 'residential' });
  assert.deepEqual(layerKind('kca-mass-commercial'), { kind: 'mass', use: 'commercial' });
  assert.deepEqual(layerKind('KCA_MASS_Commercial_Light_Industrial'), { kind: 'mass', use: 'commercial' });
  assert.equal(layerKind('KCA_MASS_Parking').use, 'parking'); assert.equal(layerKind('KCA_MASS_Community').use, 'community');
  assert.equal(layerKind('KCA_SITE_BOUNDARY').kind, 'site'); assert.equal(layerKind('KCA_NO_BUILD').kind, 'nobuild'); assert.equal(layerKind('KCA_COURTYARD').kind, 'court');
  assert.equal(layerKind('KCA_MASS_Hotel').kind, 'bad'); assert.equal(layerKind('KCA_MASS_Resi').kind, 'bad');
  assert.deepEqual(LAYERS, ['KCA_SITE_BOUNDARY', 'KCA_NO_BUILD', 'KCA_COURTYARD', 'KCA_MASS_RESIDENTIAL', 'KCA_MASS_RETAIL', 'KCA_MASS_COMMERCIAL', 'KCA_MASS_COMMUNITY', 'KCA_MASS_PARKING']);
  for (const l of LAYERS) assert.notEqual(layerKind(l).kind, 'bad', l);
});

test('storeys in a text', () => {
  for (const [s, n] of [['8', 8], [' 8 storeys', 8], ['12 st', 12], ['8F', 8], ['L8', 8], ['G+7', 8], ['3 Floors', 3], ['1 storey', 1]]) assert.equal(storeysIn(s), n, s);
  for (const s of ['Block A', '0', 'B01', '8 homes', '', '1000']) assert.equal(storeysIn(s), null, s);
});

test('KCA_MASS_ layers: storeys from a text on the layer, or from the elevation', () => {
  const T = (l, x, y, s) => ['TEXT', l, [E + x, N + y], s];
  const src = dxf([['KCA_MASS_Residential', rect(0, 0, 20, 20), true], T('KCA_MASS_Residential', 2, 2, '8'), T('KCA_MASS_Residential', 2, 5, 'North'),
    ['KCA_MASS_Retail', rect(40, 0, 30, 30), true], T('KCA_MASS_Retail', 42, 2, '1'), ['KCA_MASS_Residential', rect(45, 5, 10, 10), true], T('KCA_MASS_Residential', 46, 6, 'G+5'),
    ['KCA_MASS_Commercial', rect(100, 0, 10, 10), true], T('CTX-TEXT', 102, 2, '9'), // a number on another layer: not read
    ['KCA_MASS_Community', rect(120, 0, 10, 10), true], T('KCA_MASS_Community', 122, 2, '2'), T('KCA_MASS_Community', 122, 4, '3')]);
  const r = plan(src.replace('8\nKCA_MASS_Commercial\n90', '8\nKCA_MASS_Commercial\n38\n17.1\n90')); // elevation 17.1 m: 4.2 + 4 x 3.2 = 17, read as 5
  const by = Object.fromEntries(r.buildings.map(b => [b.name, b]));
  assert.equal(M.storeysOf(by.North), 8);
  const pod = r.buildings.find(b => b.tiers.length === 2); assert.equal(pod.tiers[0].use, 'retail'); assert.equal(pod.tiers[0].storeys, 1); assert.equal(pod.tiers[1].storeys, 5); assert.equal(M.storeysOf(pod), 6);
  const com = r.buildings.find(b => b.tiers[0].use === 'commercial'); assert.equal(com.tiers[0].storeys, 5);
  assert.match(r.fixed.map(f => f.text).join('\n'), /elevation of 17,100 mm was read as 5 storeys/);
  assert.equal(r.buildings.length, 3); assert.equal(r.warn.length, 1); assert.match(r.warn[0].text, /two storey numbers in one outline \(2 and 3\)/);
  const none = plan([['KCA_MASS_Residential', rect(0, 0, 20, 20), true]]);
  assert.equal(none.buildings.length, 0); assert.match(none.warn[0].text, /no storeys/);
});

test('the sample plan', () => {
  const d = parseDxf(template()), u = new Underlay('template.dxf', d, 0.001), r = readPlan(u, M.newOption());
  assert.deepEqual(r.warn.map(w => w.text), []); assert.deepEqual(r.fixed.map(w => w.text), []);
  assert.equal(r.buildings.length, 5);
  const by = Object.fromEntries(r.buildings.map(b => [b.name, b]));
  assert.deepEqual(Object.keys(by).sort(), ['Block A', 'Block B', 'Block C', 'Block D', 'Block E']);
  const a = by['Block A'];
  assert.equal(a.tiers.length, 2); assert.equal(a.tiers[0].use, 'retail'); assert.equal(a.tiers[1].on, a.tiers[0].id);
  assert.equal(a.tiers[1].storeys, 7); assert.equal(M.storeysOf(a), 8); assert.equal(M.stackError(a), null);
  near(G.area(by['Block B'].tiers[0].courts[0].points), 256, 1e-6); near(M.netArea(by['Block B'].tiers[0]), 1600 - 256, 1e-6);
  assert.equal(by['Block C'].tiers[0].outline.points.length, 6); assert.equal(M.storeysOf(by['Block B']), 6); assert.equal(M.storeysOf(by['Block C']), 3); assert.equal(M.storeysOf(by['Block D']), 2); assert.equal(by['Block E'].tiers[0].use, 'parking');
  assert.equal(r.sites.length, 1); assert.equal(r.sites[0].name, 'Site A'); near(r.sites[0].points[0][0], E, 1e-6); near(r.sites[0].points[0][1], N, 1e-6); // real coordinates, metres
  assert.equal(r.restricted.length, 1); assert.equal(M.readOption(JSON.stringify({ ...M.newOption(), buildings: r.buildings, project: { ...M.newOption().project, sites: r.sites, restricted: r.restricted } })).buildings.length, 5);
});

test('gaps: joined up to 100 mm, reported past it', () => {
  const r = plan([['KCA-RES-05', [[0, 0], [20, 0], [20, 10], [0, 10], [0, 0.06]], false], ['KCA-RES-05', [[40, 0], [60, 0], [60, 10], [40, 10], [40, 0.5]], false]]);
  assert.equal(r.buildings.length, 1); assert.equal(r.fixed.length, 1); assert.match(r.fixed[0].text, /gap of 60 mm was closed/);
  assert.equal(r.warn.length, 1); assert.match(r.warn[0].text, /not closed, its ends are 500 mm apart/);
  assert.ok(r.warn[0].box[1] < N && r.warn[0].box[3] > N + 0.5 && r.warn[0].box[2] - r.warn[0].box[0] < 20); // the box to zoom to holds both ends, close up
  near(G.area(r.buildings[0].tiers[0].outline.points), 200, 0.01); assert.equal(r.buildings[0].tiers[0].outline.points.length, 4);
});

test('loose lines chained into an outline, in any order and direction', () => {
  const p = rect(0, 0, 30, 12), L = (a, b) => ['LINE', 'KCA-COM-02', [E + a[0], N + a[1]], [E + b[0], N + b[1]]];
  const r = plan([L(p[2], p[1]), L(p[0], p[1]), L(p[3], p[0]), L([30, 12.02], [0, 12])]);
  assert.equal(r.warn.length, 0); assert.equal(r.buildings.length, 1); near(G.area(r.buildings[0].tiers[0].outline.points), 360, 1);
  assert.deepEqual(r.fixed.map(f => f.text.replace(/^KCA-COM-02: /, '')), ['a gap of 20 mm was closed.', '1 side was squared, moving corners up to 10 mm.']);
});

test('repeated points removed, nearly square sides squared', () => {
  const r = plan([['KCA-RES-04', [[0, 0], [30, 0], [30.0004, 0], [30.08, 15], [0, 15]], true]]);
  assert.equal(r.warn.length, 0); assert.equal(r.fixed.length, 2);
  const p = r.buildings[0].tiers[0].outline.points;
  assert.equal(p.length, 4);
  for (let i = 0; i < 4; i++) assert.ok(G.isSquare(p, i), `corner ${i} is square`);
  const s = squareUp([[0, 0], [30, 0], [31, 15], [0, 15]]); assert.equal(s, null); // 3.8°: left as drawn
  assert.equal(squareUp(rect(0, 0, 5, 5)), null);
});

test('faults left out and reported', () => {
  const r = plan([
    ['KCA-RES-04', [[0, 0], [10, 10], [10, 0], [0, 10]], true], // crosses itself
    ['KCA-RES8', rect(20, 0, 10, 10), true], // a KCA layer the tool does not know
    ['KCA-RES-03', rect(40, 0, 0.5, 0.5), true], // too small
    ['KCA-COURT', rect(60, 0, 5, 5), true], // in no volume
    ['KCA-SITE', rect(-10, -10, 100, 40), true], ['KCA-SITE', rect(-5, -5, 10, 10), true], // the small one overlaps the large one
    ['KCA-RET-02', rect(100, 0, 20, 20), true], ['KCA-RES-02', rect(102, 2, 6, 6), true], // not taller than what it is in
  ]);
  const t = r.warn.map(w => w.text).join('\n');
  for (const s of ['crosses itself', 'KCA-RES8 is not one', 'smaller than 1 m²', 'courtyard is not inside', 'overlaps a larger one', 'has to be taller']) assert.ok(t.includes(s), s);
  assert.equal(r.warn.length, 6); assert.equal(r.buildings.length, 1); assert.equal(r.sites.length, 1); near(G.area(r.sites[0].points), 4000);
  for (const w of r.warn) assert.ok(w.box.every(Number.isFinite) && w.box[2] > w.box[0]);
});

test('several site boundaries: one per outline, west to east, a text inside names it', () => {
  const r = plan(dxf([['KCA_SITE_BOUNDARY', rect(200, 0, 50, 50), true], ['KCA_SITE_BOUNDARY', rect(0, 0, 80, 40), true], ['KCA_SITE_BOUNDARY', rect(100, 0, 60, 60), true],
    ['TEXT', 'KCA_SITE_BOUNDARY', [E + 110, N + 10], 'Depot'], ['KCA_MASS_Residential', rect(10, 10, 20, 20), true], ['TEXT', 'KCA_MASS_Residential', [E + 12, N + 12], '6']]));
  assert.equal(r.warn.length, 0); assert.deepEqual(r.sites.map(s => s.name), ['Site A', 'Depot', 'Site B']); assert.deepEqual(r.sites.map(s => G.area(s.points)), [3200, 3600, 2500]);
  assert.equal(new Set(r.sites.map(s => s.id)).size, 3);
});

test('names: a text inside, never twice, otherwise the next free one', () => {
  const o = M.newOption(); o.buildings.push(M.newBuilding(o, rect(500, 0, 5, 5), 1, 'retail')); // B01 taken
  const r = plan(dxf([['KCA-RES-03', rect(0, 0, 10, 10), true], ['KCA-RES-03', rect(20, 0, 10, 10), true], ['KCA-RES-03', rect(40, 0, 10, 10), true],
    ['TEXT', 'KCA-RES-03', [E + 2, N + 2], 'North'], ['TEXT', 'KCA-RES-03', [E + 22, N + 2], 'North'], ['TEXT', 'A-ANNO', [E + 42, N + 2], 'Other layer']]), o);
  assert.deepEqual(r.buildings.map(b => b.name).sort(), ['B02', 'B03', 'North']);
});

test('the legend: examples inside a KCA_LEGEND frame are not read', () => {
  const T = (l, x, y, s) => ['TEXT', l, [E + x, N + y], s];
  const leg = [['KCA_LEGEND', rect(500, 0, 200, 100), true], ['KCA_MASS_Residential', rect(510, 10, 20, 20), true], T('KCA_MASS_Residential', 512, 12, '8'),
    ['KCA_SITE_BOUNDARY', rect(505, 5, 150, 80), true], T('KCA_LEGEND', 540, 12, 'KCA_MASS_Residential: a volume')];
  const r = plan(leg);
  assert.equal(r.found, 0); assert.equal(r.buildings.length, 0); assert.equal(r.sites.length, 0); assert.equal(r.warn.length, 0);
  const s = plan([...leg, ['KCA_MASS_Residential', rect(0, 0, 20, 20), true], T('KCA_MASS_Residential', 2, 2, '5')]);
  assert.equal(s.buildings.length, 1); assert.equal(M.storeysOf(s.buildings[0]), 5); assert.equal(s.sites.length, 0);
});

test('no KCA layers: nothing to build', () => {
  const r = plan([['A-WALL', rect(0, 0, 10, 10), true], ['KCA-MASSING-RETAIL', rect(0, 0, 10, 10), true]]);
  assert.equal(r.found, 0); assert.equal(r.buildings.length, 0); assert.equal(r.warn.length, 0);
});

console.log(`\n${n} tests passed`);
