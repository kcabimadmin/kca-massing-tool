// node test/imp.mjs   Masses from a CAD plan (js/imp.js): the sample plan, and faults put right or reported.
import assert from 'node:assert/strict';
import * as G from '../js/geom.js';
import * as M from '../js/model.js';
import { parseDxf } from '../js/dxf.js';
import { Underlay } from '../js/snap.js';
import { readPlan, layerKind, squareUp } from '../js/imp.js';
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
  assert.equal(by['Block C'].tiers[0].outline.points.length, 6); assert.equal(by['Block E'].tiers[0].use, 'parking');
  near(r.site.points[0][0], E, 1e-6); near(r.site.points[0][1], N, 1e-6); // real coordinates, metres
  assert.equal(r.restricted.length, 1); assert.equal(M.readOption(JSON.stringify({ ...M.newOption(), buildings: r.buildings, project: { ...M.newOption().project, site: r.site, restricted: r.restricted } })).buildings.length, 5);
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
  const s = squareUp([[0, 0], [30, 0], [31, 15], [0, 15]]); assert.equal(s, null); // 3.8Â°: left as drawn
  assert.equal(squareUp(rect(0, 0, 5, 5)), null);
});

test('faults left out and reported', () => {
  const r = plan([
    ['KCA-RES-04', [[0, 0], [10, 10], [10, 0], [0, 10]], true], // crosses itself
    ['KCA-RES8', rect(20, 0, 10, 10), true], // a KCA layer the tool does not know
    ['KCA-RES-03', rect(40, 0, 0.5, 0.5), true], // too small
    ['KCA-COURT', rect(60, 0, 5, 5), true], // in no volume
    ['KCA-SITE', rect(-10, -10, 100, 40), true], ['KCA-SITE', rect(-5, -5, 10, 10), true],
    ['KCA-RET-02', rect(100, 0, 20, 20), true], ['KCA-RES-02', rect(102, 2, 6, 6), true], // not taller than what it is in
  ]);
  const t = r.warn.map(w => w.text).join('\n');
  for (const s of ['crosses itself', 'KCA-RES8 is not one', 'smaller than 1 mÂ²', 'courtyard is not inside', 'more than one site boundary', 'has to be taller']) assert.ok(t.includes(s), s);
  assert.equal(r.warn.length, 6); assert.equal(r.buildings.length, 1); near(G.area(r.site.points), 4000);
  for (const w of r.warn) assert.ok(w.box.every(Number.isFinite) && w.box[2] > w.box[0]);
});

test('names: a text inside, never twice, otherwise the next free one', () => {
  const o = M.newOption(); o.buildings.push(M.newBuilding(o, rect(500, 0, 5, 5), 1, 'retail')); // B01 taken
  const r = plan(dxf([['KCA-RES-03', rect(0, 0, 10, 10), true], ['KCA-RES-03', rect(20, 0, 10, 10), true], ['KCA-RES-03', rect(40, 0, 10, 10), true],
    ['TEXT', 'KCA-RES-03', [E + 2, N + 2], 'North'], ['TEXT', 'KCA-RES-03', [E + 22, N + 2], 'North'], ['TEXT', 'A-ANNO', [E + 42, N + 2], 'Other layer']]), o);
  assert.deepEqual(r.buildings.map(b => b.name).sort(), ['B02', 'B03', 'North']);
});

test('no KCA layers: nothing to build', () => {
  const r = plan([['A-WALL', rect(0, 0, 10, 10), true], ['KCA-MASSING-RETAIL', rect(0, 0, 10, 10), true]]);
  assert.equal(r.found, 0); assert.equal(r.buildings.length, 0); assert.equal(r.warn.length, 0);
});

console.log(`\n${n} tests passed`);
