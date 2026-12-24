// node test/run.mjs [file.dxf ...]   Hand-worked cases; any DXF given is also read and summarised.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../js/geom.js';
import * as M from '../js/model.js';
import { parseDxf, decode, aci, onPaper } from '../js/dxf.js';
import { Underlay, snapTo, orthoDir, alongRay } from '../js/snap.js';
import * as NT from '../js/notes.js';
import * as RS from '../js/restrict.js';
import * as PN from '../js/pin.js';
import * as TY from '../js/types.js';
import * as ST from '../js/site.js';
import * as GE from '../js/geo.js';
import * as SU from '../js/sun.js';
import * as HO from '../js/hours.js';
import * as SP from '../js/sunpos.js';
import * as SH from '../js/sheet.js';
import { PdfPage, colour, textWidth } from '../js/pdf.js';
import * as OR from '../js/orig.js';
import * as XP from '../js/exp.js';
import * as CX from '../js/ctx.js';
import * as OS from '../js/space.js';
import * as VS from '../js/vsc.js';

let n = 0;
const sum = z => z.reduce((s, p) => s + G.area(p), 0);
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const E = 530000, N = 180000;
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
test('clearance between buildings', () => {
  const a = rect(E, N, 10, 10), mk = (id, p, clearance) => ({ id, name: id, base: 0, tiers: [M.newTier(p, 3, 'retail')], ...(clearance ? { clearance } : {}) });
  near(G.gap(a, rect(E + 13, N + 14, 5, 5)).d, 5); near(G.gap(a, rect(E + 30, N + 2, 5, 5)).d, 20); near(G.gap(a, rect(E + 2, N + 2, 3, 3)).d, 0); near(G.gap(a, rect(E - 20, N + 8, 15, 50)).d, 5);
  const on = m => ({ on: true, m }), t = (c, d, x = 30) => M.tooClose([mk('A', a, c), mk('B', rect(E + x, N, 5, 5), d)]);
  assert.equal(t().length, 0); assert.equal(t(on(20)).length, 0); assert.equal(t({ on: false, m: 50 }).length, 0); assert.equal(t(on(15), on(15)).length, 0); // face to face, not added up
  const r = t(on(25), on(30))[0]; near(r.d, 20); near(r.need, 30); assert.deepEqual(r.owners, ['A', 'B']); assert.deepEqual(t(null, on(21))[0].owners, ['B']);
  near(r.p[0], E + 10); near(r.q[0], E + 30);
  const up = mk('C', rect(E + 40, N, 5, 5)); up.tiers.push(M.newTier(rect(E + 22, N, 20, 5), 2, 'retail', up.tiers[0].id)); near(M.tooClose([mk('A', a, on(20)), up])[0].d, 12); // an overhang counts
  for (const p of [a, [...a].reverse(), [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]].map(([x, y]) => [E + x, N + y])]) {
    const { fill, line } = G.around(p, 4), q = [...p, p[0]];
    assert.ok(fill.every(f => G.signedArea(f) > 0)); assert.equal(line.length > 0, true);
    for (const v of line.flat()) near(Math.min(...p.map((s, i) => G.segDist(v, s, q[i + 1]))), 4, 0.001);
  }
  const l = G.around(a, 4).line; assert.equal(l.length, 1); near(G.area(l[0]), 100 + 160 + Math.PI * 16, 0.1);
  const o = M.newOption(); o.buildings = [mk('A', a, on(20))]; assert.equal(M.readOption(JSON.stringify(o)).buildings[0].clearance.m, 20);
  o.buildings[0].clearance = { on: true, m: -1 }; assert.throws(() => M.readOption(JSON.stringify(o)));
});
test('annotations in plan', () => {
  const d = { a: [E, N], b: [E + 30, N + 40], u: NT.dimDir([E, N], [E + 30, N + 40], [E, N + 10], false, 0), at: [E - 5, N + 5] };
  near(NT.dimLine(d).len, 50); near(NT.dimLine({ ...d, u: NT.dimDir(d.a, d.b, [E + 15, N + 60], true, 0) }).len, 30); // beside it above: along the main direction
  near(NT.dimLine({ ...d, u: NT.dimDir(d.a, d.b, [E + 60, N + 20], true, 0) }).len, 40); // beside it to the side: square to it
  const t = NT.dimLine({ ...d, u: [1, 0], at: [E, N - 7] }); near(t.A[1], N - 7); near(t.B[1], N - 7); near(t.B[0], E + 30);
  near(NT.dimLine({ ...d, u: NT.dimDir(d.a, d.b, [E + 15 - 50, N + 20 + 86.6], true, Math.PI / 6) }).len, 30 * Math.cos(Math.PI / 6) + 40 * Math.sin(Math.PI / 6), 1e-9); // a turned main direction
  const c = [E, N], q = (x, y) => NT.angleAt(c, 0, Math.PI / 3, [E + x, N + y]);
  near(q(10, 2).sweep, Math.PI / 3); near(q(-10, 2).sweep, 2 * Math.PI / 3); near(q(-10, -2).sweep, Math.PI / 3); near(q(10, -2).a0, 4 * Math.PI / 3); // the side clicked picks the angle
  near(q(10, 2).r, Math.hypot(10, 2)); assert.equal(NT.angleAt(c, 0, Math.PI, [E + 1, N + 1]), null); assert.equal(NT.degrees(Math.PI / 2), '90°'); assert.equal(NT.degrees(0.6544984694978736), '37.5°');
  const o = M.newOption(); o.notes = [{ id: 'n1', type: 'dim', ...d }, { id: 'n2', type: 'angle', c, ...q(10, 2) }, { id: 'n3', type: 'text', p: c, s: 'Main entrance' },
    { id: 'n4', type: 'text', p: c, s: '  ' }, { id: 'n5', type: 'dim', a: c }, { type: 'text', p: c, s: 'x' }];
  assert.deepEqual(M.readOption(JSON.stringify(o)).notes.map(n => n.id), ['n1', 'n2', 'n3']); // what cannot be read is left out
  delete o.notes; assert.deepEqual(M.readOption(JSON.stringify(o)).notes, []); // files from before annotations
});
test('pick lines: the angle where they would meet, or the distance when parallel', () => {
  const k = NT.pickLines([0, 0], 0, [10, 2], Math.atan2(1, 10)); // nearly parallel, meeting far to the left
  near(k.c[0], -10); near(k.c[1], 0);
  const p = NT.pickLines([0, 0], 0, [5, 3], Math.PI); assert.ok(p.par); near(NT.dimLine({ ...p.par, at: [2, 1] }).len, 3);
  assert.equal(NT.pickLines([0, 0], 0, [5, 0], 0), null); // the same line
});
test('reference lines', () => {
  const q = NT.squareTo([E, N], [E + 10, N + 3], 0); near(q[0], E + 10); near(q[1], N); const r = NT.squareTo([E, N], [E + 2, N + 9], Math.PI / 4); near(r[0] - E, r[1] - N); near(r[0] - E, 5.5); // along a main direction of 45°
  const o = M.newOption(); o.buildings = [{ id: 'A', name: 'A', base: 0, tiers: [{ ...M.newTier(rect(E, N, 10, 10), 3, 'retail'), id: 'tA' }] }];
  o.notes = [{ id: 'l1', type: 'line', a: [E + 10, N + 10], b: [E + 60, N + 40] }, { id: 'l2', type: 'line', a: [E, N], b: [E, N] }];
  const ok = M.readOption(JSON.stringify(o)); assert.deepEqual(ok.notes.map(n => n.id), ['l1']); // a line with no length is left out
  const was = structuredClone(ok); ok.buildings[0].tiers[0].outline.points = rect(E + 3, N, 10, 10); NT.followNotes(ok, was);
  near(ok.notes[0].a[0], E + 13); near(ok.notes[0].b[0], E + 60); // the end on the corner goes with it, the free end stays
});
test('annotations follow the buildings', () => {
  const seg = [[[E + 10, N], [E + 10, N + 50]]];
  const f = NT.perpendicular([E, N + 20], [E + 10.2, N + 21], 2, seg); near(f.p[0], E + 10); near(f.p[1], N + 20); assert.equal(f.kind, 'Perpendicular');
  assert.equal(NT.perpendicular([E, N + 80], [E + 10, N + 49], 2, seg), null); // the foot is past the end of the side
  const mk = (id, p) => ({ id, name: id, base: 0, tiers: [{ ...M.newTier(p, 3, 'retail'), id: 't' + id }] });
  const o = M.newOption(); o.buildings = [mk('A', rect(E, N, 10, 10)), mk('B', rect(E + 30, N, 10, 10))];
  o.notes = [{ id: 'd1', type: 'dim', a: [E + 10, N + 5], b: [E + 30, N + 5], u: [1, 0], at: [E + 20, N + 15] }, // side to side
    { id: 'd2', type: 'dim', a: [E + 30, N], b: [E + 40, N + 10], u: [0, 1], at: [E + 45, N] }, // along Y, both on B
    { id: 'a1', type: 'angle', c: [E + 30, N], a0: 0, sweep: Math.PI / 2, r: 3 }, { id: 'x', type: 'dim', a: [E - 50, N], b: [E - 40, N], u: [1, 0], at: [E - 45, N - 5] }];
  const was = structuredClone(o);
  o.buildings[1].tiers[0].outline.points = rect(E + 35, N + 2, 10, 10); NT.followNotes(o, was); // B moved 5 east, 2 north
  const [d1, d2, a1, x] = o.notes;
  near(d1.a[0], E + 10); near(d1.b[0], E + 35); near(d1.b[1], N + 7); near(NT.dimLine(d1).len, Math.hypot(25, 2), 1e-9); // aligned: it measures point to point near(d2.a[0], E + 35); near(NT.dimLine(d2).len, 10); near(d2.at[0], E + 50);
  near(a1.c[0], E + 35); near(a1.c[1], N + 2); near(a1.sweep, Math.PI / 2); assert.deepEqual(x, was.notes[3]);
  const w2 = structuredClone(o), th = Math.PI / 6, c = Math.cos(th), s = Math.sin(th); // B turned 30° about its first corner
  o.buildings[1].tiers[0].outline.points = rect(0, 0, 10, 10).map(([X, Y]) => [E + 35 + X * c - Y * s, N + 2 + X * s + Y * c]); NT.followNotes(o, w2);
  near(o.notes[2].a0, th); near(NT.dimLine(o.notes[1]).len, 10); near(o.notes[1].u[0], -s); near(o.notes[1].u[1], c); // the Y dimension turns with B
  const w3 = structuredClone(o), q = o.buildings[0].tiers[0].outline.points; q[1][0] += 4; q[2][0] += 4; NT.followNotes(o, w3); near(o.notes[0].a[0], E + 14); // a side of A pulled out: the end on it follows
  const w4 = structuredClone(o); o.buildings[0].tiers[0].outline.points.splice(1, 0, [E + 7, N]); NT.followNotes(o, w4); near(o.notes[0].a[0], E + 14); // a corner added: it stays
});
test('ground floor zones', () => {
  const t = M.newTier(rect(E, N, 40, 20), 6, 'residential'), b = { id: 'b', name: 'B', base: 0, tiers: [t] }, r = M.defaultRules();
  t.groundZones.push({ id: 'z1', type: 'strip', side: 0, depth: 10, use: 'retail' });
  let f = M.figures([b], r); near(f.byUse.retail.gea, 400); near(f.byUse.residential.gea, 4400); near(f.byUse.retail.nia, 340); near(f.byUse.residential.nia, 400 * 0.5 + 4000 * 0.75); near(f.footprint, 800);
  t.groundZones.push({ id: 'z2', type: 'strip', side: 3, depth: 10, use: 'community' }); f = M.figures([b], r); near(f.byUse.retail.gea, 300); near(f.byUse.community.gea, 200); near(f.byUse.residential.gea, 4300); // the later one wins
  t.groundZones.push({ id: 'z3', type: 'drawn', points: rect(E + 35, N + 15, 10, 10), use: 'retail' }); f = M.figures([b], r); near(f.byUse.retail.gea, 325); near(f.total.gea, 4800);
  near(M.figures([{ ...b, tiers: [{ ...t, outline: { type: 'drawn', points: [...t.outline.points].reverse() }, groundZones: [{ id: 'q', type: 'strip', side: 2, depth: 5, use: 'retail' }] }] }], r).byUse.retail.gea, 200); // drawn the other way round
  const old = structuredClone(t); t.outline.points = [[E, N], [E + 20, N], [E + 20, N - 3], [E + 40, N - 3], [E + 40, N + 20], [E, N + 20]]; M.followSides(t, old); assert.equal(t.groundZones[0].side, 0); assert.equal(t.groundZones[1].side, 5);
  const t0 = structuredClone(t); t.outline.points = t.outline.points.map(v => [v[0] + 5, v[1] - 2]); M.followSides(t, t0); near(t.groundZones[2].points[0][0], t0.groundZones[2].points[0][0] + 5); near(t.groundZones[2].points[0][1], t0.groundZones[2].points[0][1] - 2); // a drawn zone moves with the volume
  const cp = M.copyBuilding(M.newOption(), b, 100, 0); near(cp.tiers[0].groundZones[2].points[0][0], t.groundZones[2].points[0][0] + 100); assert.notEqual(cp.tiers[0].groundZones[0].id, t.groundZones[0].id);
  const o = M.newOption(); o.buildings = [b]; assert.equal(M.readOption(JSON.stringify(o)).buildings[0].tiers[0].groundZones.length, 3);
  o.buildings[0].tiers[0].groundZones[0].side = 9; assert.throws(() => M.readOption(JSON.stringify(o)));
  const k = G.pieces([rect(E, N, 10, 10), rect(E + 5, N, 10, 10), rect(E + 2, N + 2, 2, 2)], f => (f[0] || f[1]) && !f[2]); near(k.reduce((s, p) => s + G.area(p), 0), 146, 1e-6);
});
test('use zones on upper storeys of a podium', () => {
  const t = M.newTier(rect(E, N, 40, 20), 6, 'residential'), b = { id: 'b', name: 'B', base: 0, tiers: [t] }, r = M.defaultRules();
  const z = (id, x, use, from, storeys) => ({ id, type: 'drawn', points: rect(E + x, N - 1, 10, 22), use, from, storeys }); // 10 x 20 inside
  t.groundZones.push(z('a', 0, 'retail', 0, 1), z('b', 0, 'community', 1, 1), z('c', 30, 'commercial', 0, 2));
  let f = M.figures([b], r);
  near(f.byUse.retail.gea, 200); near(f.byUse.community.gea, 200); near(f.byUse.commercial.gea, 400); near(f.byUse.residential.gea, 4800 - 800); near(f.total.gea, 4800);
  near(f.byUse.residential.nia, 400 * 0.5 + (400 + 3200) * 0.75); // only L00 at the ground floor rate
  assert.deepEqual(M.zoneBands(t).map(q => [q.s0, q.s1, q.zones.map(x => x.id).join()]), [[0, 1, 'a,c'], [1, 2, 'b,c'], [2, 6, '']]);
  t.storeys = 1; f = M.figures([b], r); near(f.byUse.community.gea, 200); near(f.byUse.retail.gea, 0); near(f.byUse.commercial.gea, 200); // a zone above the top comes down to it, and the later one wins
  t.storeys = 6;
  const o = M.newOption(); o.buildings = [b];
  const v = XP.volumes(o);
  assert.deepEqual(v.map(x => [x.id, x.use, x.level, x.levels, x.storeys, x.ground]), [['B-a-GF1', 'retail', 'gf', 'L00', 1, true], ['B-a-GF2', 'commercial', 'gf', 'L00', 1, true], ['B-a-GF3', 'residential', 'gf', 'L00', 1, true],
    ['B-a-L01-1', 'community', 'part', 'L01', 1, false], ['B-a-L01-2', 'commercial', 'part', 'L01', 1, false], ['B-a-L01-3', 'residential', 'part', 'L01', 1, false], ['B-a-L02', 'residential', 'part', 'L02 to L05', 4, false]]);
  near(v[3].z0, 4.2); near(v[6].z0, 7.4); near(v[6].z1, 4.2 + 5 * 3.2);
  const sum = k => v.reduce((a, x) => a + x[k], 0); f = M.figures([b], r); near(sum('gea'), f.total.gea); near(sum('nia'), f.total.nia); near(sum('gea'), 4800);
  const old = structuredClone(o); for (const q of old.buildings[0].tiers[0].groundZones) { delete q.from; delete q.storeys; } // saved before zones could go up
  const back = M.readOption(JSON.stringify(old)).buildings[0].tiers[0].groundZones; assert.deepEqual(back.map(q => [q.from, q.storeys]), [[0, 1], [0, 1], [0, 1]]);
  assert.deepEqual(M.readOption(JSON.stringify(o)).buildings[0].tiers[0].groundZones.map(q => [q.from, q.storeys]), [[0, 1], [1, 1], [0, 2]]);
});
test('the area two outlines share', () => {
  const a = rect(E, N, 10, 10), u = [[0, 0], [12, 0], [12, 10], [8, 10], [8, 4], [4, 4], [4, 10], [0, 10]].map(([x, y]) => [E + x, N + y]);
  near(sum(G.shared(a, rect(E + 6, N + 7, 10, 10))), 12, 1e-5); near(sum(G.shared(a, rect(E + 2, N + 2, 3, 3))), 9, 1e-5);
  near(sum(G.shared(a, a)), 100, 1e-5); assert.equal(G.shared(a, rect(E + 10, N, 5, 5)).length, 0);
  near(sum(G.shared(u, rect(E - 1, N + 6, 20, 2))), 16, 1e-5); // both arms of a U
  near(sum(G.shared(a, [[E + 5, N - 5], [E + 15, N + 5], [E + 5, N + 15], [E - 5, N + 5]].reverse())), 100, 1e-5);
  near(sum(G.shared(a, [[E + 10, N + 5], [E + 15, N + 10], [E + 10, N + 15], [E + 5, N + 10]])), 12.5, 1e-5);
  const one = { tiers: [M.newTier(a, 5, 'retail')] }, two = { tiers: [M.newTier(rect(E + 6, N + 7, 10, 10), 3, 'retail')] };
  near(M.overlaps([one, two])[0].gea, 36, 1e-4);
});
const build = (o, p, s, u) => { const b = M.newBuilding(o, p, s, u); o.buildings.push(b); return b; };

test('area at real coordinates, either direction', () => {
  near(G.area(rect(E, N, 50, 20)), 1000);
  near(G.area(rect(E, 6251000, 50, 20).reverse()), 1000);
  near(G.area([[E, N], [E + 30, N], [E + 30, N + 10], [E + 10, N + 10], [E + 10, N + 40], [E, N + 40]]), 600);
});
test('outlines that meet themselves are refused', () => {
  assert.ok(G.outlineOk(rect(0, 0, 10, 10)));
  assert.ok(!G.outlineOk([[0, 0], [10, 10], [10, 0], [0, 10]]));
  assert.ok(!G.outlineOk([[0, 0], [10, 0], [5, 0], [5, 5]]));
  assert.ok(!G.outlineOk([[0, 0], [10, 0], [10, 10], [5, 0], [0, 10]]));
});
test('clean drops repeated and mid-side points', () =>
  assert.equal(G.clean([[0, 0], [5, 0], [10, 0], [10, 0], [10, 10], [0, 10], [0, 5]]).length, 4));
test('moving a side keeps directions; typed lengths move one end', () => {
  const r = rect(E, N, 50, 20), m = G.moveSide(r, 1, [E + 60, N]);
  near(G.area(m), 1200); near(G.dist(m[0], m[1]), 60);
  near(G.dist(...G.setLength(r, 0, 32.5).slice(0, 2)), 32.5);
  const k = G.setLength(r, 0, 30, false); near(k[1][0], E + 50); near(k[0][0], E + 20); near(G.area(k), 600);
  assert.equal(G.moveSide(r, 1, [E - 5, N]), null);
  const c = Math.cos(0.5), s = Math.sin(0.5), t = r.map(([x, y]) => [E + (x - E) * c - (y - N) * s, N + (x - E) * s + (y - N) * c]);
  near(G.area(G.setLength(t, 2, 40)), 800, 1e-5);
  const l = [[0, 0], [50, 0], [50, 20], [20, 20], [20, 30], [0, 30]]; // pushing the step past the end is refused
  near(G.area(G.setLength(l, 2, 10)), 1400); assert.equal(G.setLength(l, 2, 60), null);
  const q = G.setLength([[0, 0], [10, 0], [12, 8], [0, 8]], 0, 20); near(q[2][0], 22); near(q[2][1], 8); // slanted side stays parallel
});
test('a corner in the middle of a side', () => {
  const p = [[E, N], [E + 20, N], [E + 50, N], [E + 50, N + 20], [E, N + 20]];
  assert.ok(G.outlineOk(p) && G.isFlat(p, 1) && !G.isFlat(p, 2)); near(G.area(p), 1000);
  const m = G.moveSide(p, 1, [E + 30, N - 5]); assert.equal(m.length, 6); near(G.area(m), 1150); // half the side pulled out makes a step
  near(G.area(G.moveSide(p, 0, [E, N + 5])), 900); near(G.area(G.moveSide(p, 1, [E + 30, N])), 1000);
  const t = [[E, N], [E + 10, N], [E + 30, N], [E + 50, N], [E + 50, N + 20], [E, N + 20]], b = G.moveSide(t, 1, [E, N - 5]); // the middle third
  assert.equal(b.length, 8); near(G.area(b), 1100);
  const l = G.setLength(p, 0, 35); near(l[1][0], E + 35); near(G.area(l), 1000); near(G.setLength(p, 1, 10, false)[1][0], E + 40); assert.equal(G.setLength(p, 0, 55), null);
});
test('a dragged corner catches right angles', () => {
  const sq = (p, i, w, r = 1, ax) => { const q = G.squareSnap(p, i, w, r, ax); return q && p.map((v, k) => (k === i ? q : v)); };
  const p = [[E, N], [E + 50, N], [E + 57, N + 26], [E, N + 20]]; // corner 2 out of place
  let q = sq(p, 2, [E + 50.4, N + 20.5]); assert.ok([0, 1, 2, 3].every(k => G.isSquare(q, k))); near(G.area(q), 1000, 1e-5); // both neighbours
  q = sq(p, 2, [E + 50.3, N + 31.02]); assert.ok(G.isSquare(q, 1) && !G.isSquare(q, 2)); near(G.dist(q[1], q[2]), 31); // one, rounded
  const c = Math.cos(1), s = Math.sin(1), R = Math.hypot(50, 20) / 2; // on the circle: square at the corner itself
  q = sq(p, 2, [E + 25 + R * c * 1.01, N + 10 + R * s * 1.01]); assert.ok(G.isSquare(q, 2) && !G.isSquare(q, 1)); const l = G.dist(q[1], q[2]) * 10; near(l, Math.round(l), 1e-5);
  assert.equal(sq(p, 2, [E + 70, N + 40]), null);
  q = sq(p, 2, [E + 49.5, N + 26], 1, { o: p[2], u: [1, 0] }); assert.ok(G.isSquare(q, 1)); near(q[2][1], N + 26); // held to the X arrow
  q = sq([[0, 0], [10, 0], [9, 8]], 2, [0.2, 8]); assert.ok(G.isSquare(q, 0)); // triangle
});
test('overlap: shared side no, crossing / inside / same yes', () => {
  const a = rect(0, 0, 10, 10);
  assert.ok(!G.overlap(a, rect(10, 2, 10, 5)));
  assert.ok(!G.overlap(a, rect(20, 0, 5, 5)));
  assert.ok(G.overlap(a, rect(9, 9, 5, 5)));
  assert.ok(G.overlap(a, rect(3, 3, 2, 2)));
  assert.ok(G.overlap(a, rect(0, 0, 10, 10)));
  assert.ok(G.overlap(a, rect(0, 0, 5, 10)));
  assert.ok(G.overlap(rect(-5, 4, 20, 2), a));
});
test('1,000 m² x 10 residential storeys', () => {
  const o = M.newOption(), b = build(o, rect(E, N, 50, 20), 10, 'residential');
  const f = M.figures(o.buildings, o.project.rules);
  near(f.footprint, 1000); near(f.total.gea, 10000); near(f.total.gia, 9500);
  near(f.total.nia, 7250); // 1,000 x 50 % + 9,000 x 75 %
  assert.equal(Math.round(f.homes[0].n), 81); assert.equal(Math.round(f.homes[1].n), 94);
  near(M.heightOf(b, o.project.rules), 4.2 + 9 * 3.2);
});
test('other uses, and parking outside the totals', () => {
  const o = M.newOption();
  build(o, rect(0, 0, 20, 10), 3, 'retail'); build(o, rect(50, 0, 10, 10), 2, 'parking');
  const f = M.figures(o.buildings, o.project.rules);
  near(f.total.gea, 600); near(f.total.nia, 510); near(f.byUse.parking.gea, 200); near(f.footprint, 300);
  assert.equal(f.homes[0].n, 0);
});
test('a tower on a podium (file only for now) stacks and has no second ground floor', () => {
  const o = M.newOption(), b = build(o, rect(0, 0, 40, 40), 2, 'retail');
  b.tiers.push({ id: 'x', on: b.tiers[0].id, outline: { type: 'drawn', points: rect(5, 5, 20, 20) }, storeys: 10, use: 'residential', floorHeights: null, groundZones: [] });
  const f = M.figures(o.buildings, o.project.rules);
  near(f.footprint, 1600); near(f.byUse.residential.nia, 3000); near(M.heightOf(b, o.project.rules), 7.4 + 32);
  assert.deepEqual(M.readOption(JSON.stringify(o)), o);
});
test('a copy is the same building elsewhere, with its own ids', () => {
  const o = M.newOption(), b = build(o, rect(E, N, 40, 40), 2, 'retail');
  b.tiers.push({ id: 'x', on: b.tiers[0].id, outline: { type: 'drawn', points: rect(E + 5, N + 5, 20, 20) }, storeys: 10, use: 'residential', floorHeights: null, groundZones: [] });
  const was = JSON.stringify(b), c = M.copyBuilding(o, b, 60, -10); o.buildings.push(c);
  assert.equal(JSON.stringify(b), was); assert.equal(c.name, 'B02'); assert.equal(c.tiers[1].on, c.tiers[0].id);
  assert.deepEqual(c.tiers[0].outline.points[0], [E + 60, N - 10]); near(M.figures([c], o.project.rules).total.gea, M.figures([b], o.project.rules).total.gea);
  assert.deepEqual(M.readOption(JSON.stringify(o)), o);
});
test('outline within another', () => {
  const l = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]];
  assert.ok(G.within(rect(2, 2, 5, 5), l)); assert.ok(G.within(rect(0, 0, 10, 30), l)); assert.ok(G.within(l, l));
  assert.ok(!G.within(rect(5, 5, 10, 10), l)); assert.ok(!G.within(rect(12, 12, 5, 5), l)); assert.ok(!G.within(rect(-1, 2, 5, 5), l));
  assert.ok(!G.within([[0, 30], [0, 0], [30, 0]], l)); // ends on the outline but cuts across the notch
  const c = G.clearPoint(rect(0, 0, 40, 40), [rect(10, 10, 20, 20)]); assert.ok(!G.inside(c, rect(10, 10, 20, 20)));
});
test('selection box: inside left to right, touching right to left', () => {
  const s = [rect(10, 10, 20, 10)], t = (a, b) => G.boxTakes(s, a, b);
  assert.ok(t([0, 0], [40, 40])); assert.ok(t([40, 40], [0, 0])); assert.ok(t([0, 40], [40, 0]));
  assert.ok(!t([0, 0], [20, 40])); assert.ok(t([20, 40], [0, 0]));
  assert.ok(t([18, 18], [15, 15])); assert.ok(t([40, 18], [0, 14])); // box inside the shape; band across it
  assert.ok(!t([9, 40], [0, 0])); assert.ok(!t([40, 40], [0, 21]));
});
test('join and split: no storey counted twice', () => {
  const o = M.newOption(), r = o.project.rules, gea = l => M.figures(l, r).total.gea;
  const a = build(o, rect(E + 5, N + 5, 10, 10), 5, 'residential'), p = build(o, rect(E, N, 100, 40), 3, 'retail'), c = build(o, rect(E + 60, N + 5, 20, 20), 8, 'residential');
  near(gea(o.buildings), 12000 + 500 + 3200);
  const j = M.joinBuildings([a, p, c], false).building, h = M.heightOf(c, r);
  assert.equal(j.name, 'B02'); assert.deepEqual(j.tiers.map(t => t.storeys), [3, 5, 2]); near(gea([j]), 12000 + 200 + 2000); // larger first
  near(M.figures([j], r).footprint, 4000); near(M.heightOf(j, r), h); assert.equal(M.storeysOf(j), 8);
  near(M.figures([j], r).byUse.residential.nia, 2200 * 0.75); // no ground floor in the towers
  assert.deepEqual(M.joinBuildings([a, p, c], true).building.tiers.map(t => t.storeys), [3, 8, 5]);
  o.buildings = [j]; assert.deepEqual(M.readOption(JSON.stringify(o)), o);
  const s = M.splitBuilding(o, j); assert.deepEqual(s.map(b => [b.name, b.tiers[0].storeys]), [['B02', 3], ['B01', 8], ['B03', 5]]); near(gea(s), 15700);
  const low = build(o, rect(E + 30, N + 5, 10, 10), 2, 'retail'); assert.ok(M.joinBuildings([j, low], false).error); assert.ok(M.joinBuildings([j, low], true).building);
  const off = build(o, rect(E + 100, N + 5, 10, 10), 9, 'retail'); assert.ok(M.joinBuildings([j, off], true).error); // only touches
  const onTower = build(o, rect(E + 62, N + 7, 5, 5), 10, 'retail'), k = M.joinBuildings([j, onTower], false).building; // stands on the taller tower
  assert.equal(k.tiers[3].on, k.tiers[1].id); assert.equal(k.tiers[3].storeys, 2); assert.equal(M.above(k, k.tiers[1].id).size, 2);
});
test('storeys below change, the height above stays', () => {
  const o = M.newOption(), r = o.project.rules, b = build(o, rect(E, N, 50, 40), 9, 'retail'), id = b.tiers[0].id;
  const tw = M.newTier(rect(E, N, 20, 20), 23, 'residential', id), lo = M.newTier(rect(E + 30, N, 10, 10), 4, 'residential', id), hat = M.newTier(rect(E, N, 5, 5), 2, 'retail', tw.id);
  b.tiers.push(tw, lo, hat);
  const was = structuredClone(b), h = M.heightOf(b, r), st = () => b.tiers.map(t => t.storeys);
  assert.equal(M.setStoreys(b, id, 1, was), null); assert.deepEqual(st(), [1, 31, 12, 2]); // typing 12: first the 1, always from the start
  assert.equal(M.setStoreys(b, id, 12, was), null); assert.deepEqual(st(), [12, 20, 1, 2]); near(M.heightOf(b, r), h);
  assert.match(M.setStoreys(b, id, 13, was), /1 to 12/); assert.deepEqual(st(), [12, 20, 1, 2]);
  assert.equal(M.setStoreys(b, tw.id, 21, structuredClone(b)), null); assert.deepEqual(st(), [12, 21, 1, 1]);
  assert.equal(M.setStoreys(b, id, 14), null); assert.deepEqual(st(), [14, 21, 1, 1]); // without it, everything goes up
});
test('cantilevers', () => {
  const o = M.newOption(), r = o.project.rules, tier = (p, n, on) => M.newTier(p, n, 'residential', on);
  const p = build(o, rect(E, N, 100, 40), 3, 'retail'), c = build(o, rect(E + 90, N + 5, 20, 20), 8, 'residential');
  const w = M.joinBuildings([p, c], false), j = w.building, base = j.tiers[0], a = j.tiers[1], f = M.figures([j], r);
  assert.ok(w.changes[0].over); near(f.footprint, 4000); near(f.total.gea, 12000 + 5 * 400); assert.equal(M.stackError(j), null); // all its floors count, the footprint does not grow
  a.outline.points = rect(E + 100, N + 5, 20, 20); assert.match(M.stackError(j), /stand on/); a.outline.points = rect(E + 60, N + 5, 20, 20);
  const low = tier(rect(E + 30, N + 5, 20, 20), 2, base.id), arm = tier(rect(E + 40, N + 5, 30, 20), 4, a.id); // from the tower, over a lower one
  j.tiers.push(low, arm); assert.equal(M.stackError(j), null);
  low.storeys = 5; assert.equal(M.stackError(j), null); low.storeys = 6; assert.match(M.stackError(j), /same height/); low.storeys = 2;
  assert.equal(M.holder(j, rect(E + 45, N + 5, 10, 10)), arm); assert.equal(M.holder(j, rect(E + 25, N + 5, 10, 10)), low); assert.equal(M.holder(j, rect(E - 5, N + 5, 10, 10)), base); assert.equal(M.holder(j, rect(E - 10, N, 10, 10)), null);
  const t = tier(rect(E + 90, N + 5, 30, 20), 4, base.id); j.tiers.push(t); // past the edge, above the neighbour
  const next = build(o, rect(E + 105, N, 30, 40), 3, 'retail'); assert.equal(M.overlaps([j, next]).length, 0); next.tiers[0].storeys = 4; assert.equal(M.overlaps([j, next]).length, 1);
});
test('damaged files are refused', () => {
  const o = M.newOption(); build(o, rect(0, 0, 10, 10), 3, 'retail');
  const t = f => { const c = structuredClone(o); f(c); return () => M.readOption(JSON.stringify(c)); };
  assert.throws(() => M.readOption('{'));
  for (const f of [c => c.version = 2, c => c.buildings[0].tiers[0].storeys = 2.5, c => c.buildings[0].tiers[0].use = 'x',
    c => c.buildings[0].tiers[0].on = 'loop', c => c.buildings[0].tiers[0].outline.points.pop() && c.buildings[0].tiers[0].outline.points.pop(),
    c => delete c.project.rules.rates.gia]) assert.throws(t(f));
});

const dxf = (ents, blocks = '', units = 4) => `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${units}\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n0\nLAYER\n2\nOFF\n70\n0\n62\n-7\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`;
test('DXF: lines, layers, units, closed and curved polylines', () => {
  const d = parseDxf(dxf('0\nLINE\n8\nA\n10\n0\n20\n0\n11\n5\n21\n0\n0\nLWPOLYLINE\n8\nOFF\n90\n2\n70\n1\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n42\n1\n0\nHATCH\n8\nA\n'));
  assert.equal(d.units, 4); assert.equal(d.ignored.HATCH, 1);
  assert.equal(d.layers.find(l => l.name === 'OFF').on, false);
  for (let i = 1; i < d.segs.length / 4; i++) near(Math.hypot(d.segs[i * 4] - 5, d.segs[i * 4 + 1]), 5, 1e-9);
});
test('DXF: block rotated, scaled and moved', () => {
  const d = parseDxf(dxf('0\nINSERT\n8\nB\n2\nK\n10\n100\n20\n50\n41\n2\n42\n2\n50\n90\n', '0\nBLOCK\n2\nK\n10\n1\n20\n0\n0\nLINE\n8\n0\n10\n1\n20\n0\n11\n4\n21\n0\n0\nENDBLK\n'));
  [100, 50, 100, 56].forEach((v, i) => near(d.segs[i], v, 1e-9));
  assert.equal(d.layers[d.segLayer[0]].name, 'B');
});
test('DXF: arc through 0°, text, strays at the origin', () => {
  const d = parseDxf(dxf('0\nARC\n8\nA\n10\n0\n20\n0\n40\n10\n50\n270\n51\n90\n0\nTEXT\n8\nA\n10\n1\n20\n2\n40\n3\n1\n45%%d\n'));
  assert.equal(d.texts[0].s, '45°');
  assert.ok(Math.max(...d.segs.filter((_, i) => i % 2 === 0)) > 9.99);
  let e = '0\nLINE\n8\nA\n10\n0\n20\n0\n11\n1\n21\n1\n';
  for (let i = 0; i < 200; i++) e += `0\nLINE\n8\nA\n10\n${E + i}\n20\n${N}\n11\n${E + i}\n21\n${N + 100}\n`;
  assert.ok(parseDxf(dxf(e)).box[0] > E - 50);
});
test('DXF colours: layer, true colour, entity, block', () => {
  assert.deepEqual([1, 5, 30, 90, 140, 12, 11].map(aci), [0xff0000, 0x0000ff, 0xff8000, 0x00ff00, 0x00bfff, 0xa50000, 0xff8080]);
  assert.equal(onPaper(0xffffff), 0x4b5563); assert.equal(onPaper(0xff0000), 0xff0000); assert.notEqual(onPaper(0xffff00), 0xffff00);
  const ln = c => `0\nLINE\n8\nRED\n${c}10\n0\n20\n0\n11\n5\n21\n0\n`;
  const t = dxf(ln('') + ln('62\n5\n') + ln('62\n1\n420\n16127\n') + '0\nINSERT\n8\nRED\n62\n5\n2\nK\n10\n0\n20\n0\n', '0\nBLOCK\n2\nK\n10\n0\n20\n0\n' + ln('62\n0\n') + '0\nENDBLK\n')
    .replace('0\nLAYER\n2\nOFF', '0\nLAYER\n2\nRED\n70\n0\n62\n1\n0\nLAYER\n2\nOFF');
  assert.deepEqual([...parseDxf(t).segColour], [0xff0000, 0x0000ff, 16127, 0x0000ff]);
});
test('snap order, square directions and stops', () => {
  const s = [[[0, 0], [10, 0]]];
  assert.equal(snapTo([0.2, 0.1], 0.5, s).kind, 'Corner');
  assert.equal(snapTo([5.2, 0.1], 0.5, s).kind, 'Midpoint');
  assert.deepEqual(snapTo([3, 0.1], 0.5, s).p, [3, 0]);
  assert.equal(snapTo([3, 2], 0.5, s), null);
  assert.deepEqual(orthoDir([0, 0], [9, 2], [0]), [1, 0]);
  const d = orthoDir([0, 0], [9, 2], [Math.PI / 6]); near(d[0], Math.cos(Math.PI / 6));
  near(alongRay([0, 5], [0, -1], [0.3, 0.2], 0.5, s, null).p[1], 0);
  near(alongRay([20, 30], [-1, 0], [0.3, 30], 0.5, [], [0, 0]).p[0], 0);
  near(alongRay([0, 0], [1, 0], [12.3456, 1], 0.5, [], null).p[0], 12.3);
});
test('restricted areas', () => {
  const line = [[E, N], [E + 100, N]], up = { type: 'setback', line, side: 1, depth: 30 }, down = { ...up, side: -1 };
  near(G.area(RS.stripShape(up)), 3000); assert.ok(RS.stripShape(up).every(q => q[1] >= N - 1e-9)); assert.ok(RS.stripShape(down).every(q => q[1] <= N + 1e-9)); // side 1 is left of the line
  assert.equal(RS.sideOf(line, [E + 50, N + 3]), 1); assert.equal(RS.sideOf(line, [E + 50, N - 3]), -1);
  const L = [[E, N], [E + 100, N], [E + 100, N + 100]]; // a corner turning left
  near(G.area(RS.stripShape({ type: 'setback', line: L, side: 1, depth: 10 })), 100 * 10 + 90 * 10, 1e-6); // inside the turn the far edges meet
  near(G.area(RS.stripShape({ type: 'setback', line: L, side: -1, depth: 10 })), 2000 + Math.PI * 100 / 4, 1); // outside it the corner is rounded
  const mk = (id, p, over) => { const b = { id, name: id, base: 0, tiers: [M.newTier(p, 3, 'residential')] }; if (over) b.tiers.push(M.newTier(over, 2, 'residential', b.tiers[0].id)); return b; };
  const list = [{ id: 'r1', name: 'Rail setback 30 m', ...up }, { id: 'r2', name: 'Tunnel', type: 'drawn', points: rect(E + 200, N, 20, 20) }];
  const c = RS.conflicts([mk('A', rect(E + 10, N + 20, 20, 20)), mk('B', rect(E + 50, N + 40, 20, 20)), mk('C', rect(E + 205, N + 5, 5, 5))], list);
  assert.deepEqual(c.map(x => [x.b.id, x.r.id]), [['A', 'r1'], ['C', 'r2']]); near(c[0].area, 200); near(c[0].into, 10); near(c[1].area, 25); assert.equal(c[1].into, null);
  const o = RS.conflicts([mk('D', rect(E + 50, N + 35, 20, 20), rect(E + 50, N + 25, 20, 20))], list); near(o[0].area, 100); near(o[0].into, 5); // an overhang counts; the base is clear
  assert.equal(RS.conflicts([mk('E', rect(E + 10, N + 30, 10, 10))], list).length, 0); // touching the edge is fine
  const opt = M.newOption(); assert.deepEqual(opt.project.restricted, []);
  opt.project.restricted = [...list, { id: 'r3', name: '', type: 'drawn', points: rect(E, N, 5, 5) }, { id: 'r4', name: 'X', type: 'setback', line, side: 2, depth: 5 }];
  assert.deepEqual(M.readOption(JSON.stringify(opt)).project.restricted.map(r => r.id), ['r1', 'r2']); // what cannot be read is left out
  delete opt.project.restricted; assert.deepEqual(M.readOption(JSON.stringify(opt)).project.restricted, []); // files from before
});
test('building library', () => {
  const rules = M.defaultRules(), [sq, re, el, pe] = TY.SAMPLES;
  near(TY.typeFigures(sq, rules).footprint, 400); near(TY.typeFigures(re, rules).footprint, 600); near(TY.typeFigures(el, rules).footprint, 30 * 12 + 18 * 12);
  near(TY.typeFigures(pe, rules).footprint, 1.25 * 225 / Math.tan(Math.PI / 5), 0.05); // corners kept to the millimetre
  const f = TY.typeFigures(sq, rules); assert.equal(f.storeys, 6); near(f.homes[0].n, (400 * 0.5 + 2000 * 0.75) / 90); // ground floor at 50 %, the rest at 75 %
  for (const t of TY.SAMPLES) { const b = G.bounds(t.building.tiers[0].outline.points); near(b[0] + b[2], 0); near(b[1] + b[3], 0); } // centred
  const opt = M.newOption(), b = TY.placed(opt, sq, [E, N], Math.PI / 4);
  near(G.area(b.tiers[0].outline.points), 400, 0.01); assert.equal(b.name, 'B01'); near(b.tiers[0].outline.points[0][0], E, 1e-3); // a corner turned onto the axis
  opt.buildings.push(b); assert.equal(TY.placed(opt, re, [E + 100, N], 0).name, 'B02'); assert.notEqual(TY.placed(opt, sq, [E, N], 0).tiers[0].id, b.tiers[0].id);
  // A building drawn becomes a type: two volumes and a ground floor zone, centred, and back through a library file
  const base = M.newTier(rect(E, N, 30, 20), 3, 'residential'), top = M.newTier(rect(E + 5, N + 5, 10, 10), 4, 'residential', base.id);
  base.groundZones = [{ id: 'z1', type: 'drawn', points: rect(E - 1, N - 1, 10, 22), use: 'retail' }];
  const own = TY.typeFrom({ id: 'x', name: 'B09', base: 0, tiers: [base, top] }, '  Podium and tower ');
  assert.equal(own.name, 'Podium and tower'); near(G.bounds(own.building.tiers[0].outline.points)[0], -15);
  const back = TY.readLibrary(TY.writeLibrary([own, { id: 'bad', name: 'Bad', building: { tiers: [{ id: 't', on: null, outline: { type: 'drawn', points: [[0, 0], [1, 0]] }, storeys: 2, use: 'residential' }] } }]));
  assert.equal(back.types.length, 1); assert.equal(back.skipped, 1); assert.equal(TY.typeFigures(back.types[0], rules).storeys, 7);
  const p = TY.placed(opt, back.types[0], [E + 200, N], 0); assert.equal(p.tiers[1].on, p.tiers[0].id); near(G.area(p.tiers[0].groundZones[0].points), 220);
  assert.throws(() => TY.readLibrary('{"format":"kca-massing-option"}'), /not a building library/);
});

test('pinned things stay as they are', () => {
  const o = M.newOption(), b = { id: 'A', name: 'A', base: 0, tiers: [M.newTier(rect(E, N, 10, 10), 3, 'retail')] };
  b.tiers[0].groundZones.push({ id: 'z1', type: 'drawn', points: rect(E, N, 4, 4), use: 'retail', pinned: true });
  o.buildings = [b]; o.project.restricted = [{ id: 'r1', type: 'drawn', name: 'Tunnel', points: rect(E + 20, N, 5, 5) }]; o.notes = [{ id: 'n1', type: 'text', p: [E, N], s: 'Gate' }];
  const after = f => { const q = structuredClone(o); f(q); return PN.broken(o, q); };
  assert.equal(after(q => { q.buildings[0].tiers[0].outline.points[0][0] += 1; }), null); // not pinned: free
  b.pinned = true; o.project.restricted[0].pinned = true; o.notes[0].pinned = true;
  assert.match(after(q => { q.buildings[0].tiers[0].outline.points[0][0] += 1; }), /A is pinned/);
  assert.match(after(q => { q.buildings[0].tiers[0].storeys = 4; }), /A is pinned/);
  assert.match(after(q => { q.buildings = []; }), /A is pinned/);
  assert.equal(after(q => { q.buildings[0].name = 'B'; q.buildings[0].tiers[0].use = 'office'; q.buildings[0].clearance = { on: true, m: 5 }; }), null); // name, use and clearance stay free
  assert.equal(after(q => { delete q.buildings[0].pinned; q.buildings[0].tiers[0].storeys = 4; }), null); // unpinned in the same step
  assert.match(after(q => { q.buildings[0].tiers[0].groundZones[0].points[0][0] += 1; }), /zone is pinned/);
  assert.equal(after(q => { q.buildings[0].tiers[0].groundZones[0].use = 'office'; }), null);
  assert.match(after(q => { q.project.restricted[0].points[0][0] += 1; }), /Tunnel is pinned/);
  assert.equal(after(q => { q.project.restricted[0].name = 'Tunnel 2'; }), null);
  assert.match(after(q => { q.notes = []; }), /note is pinned/);
  assert.match(after(q => { q.notes[0].s = 'Way in'; }), /note is pinned/);
  const back = M.readOption(JSON.stringify(o)); // kept in the file
  assert.equal(back.buildings[0].pinned, true); assert.equal(back.buildings[0].tiers[0].groundZones[0].pinned, true); assert.equal(back.project.restricted[0].pinned, true); assert.equal(back.notes[0].pinned, true);
});
test('site boundary: following a CAD line, gaps, junctions, outside', () => {
  const L = (a, b) => [[E + a[0], N + a[1]], [E + b[0], N + b[1]]];
  // a square of loose lines, one drawn twice, one reversed, with a 20 mm gap at a corner
  const sq = [L([0, 0], [50, 0]), L([50, 0], [50, 40]), L([50, 40], [50, 0]), L([0, 40], [50, 40]), L([0, 40], [0, 0.02])];
  let c = ST.chainer(sq)(0);
  assert.equal(c.closed, true); near(c.gap, 0.02, 1e-6); near(G.area(G.clean(c.points)), 2000, 1);
  // a gap inside the line is crossed and counted
  c = ST.chainer([L([0, 0], [50, 0]), L([50, 0.03], [50, 40]), L([50, 40], [0, 40]), L([0, 40], [0, 0])])(2);
  assert.equal(c.closed, true); assert.equal(c.jumps, 1);
  // open: the ends are 40 m apart
  c = ST.chainer([L([0, 0], [50, 0]), L([50, 0], [50, 40]), L([50, 40], [0, 40])])(1);
  assert.equal(c.closed, false); near(c.gap, 40); assert.equal(c.points.length, 4);
  // a junction stops it
  c = ST.chainer([L([0, 0], [50, 0]), L([50, 0], [50, 40]), L([50, 0], [90, 0])])(0);
  assert.equal(c.closed, false); assert.ok(c.stop);
  // outside: a building 5 m past the east side
  const s = { points: rect(E, N, 50, 40) }, b = { id: 'b', name: 'A', tiers: [M.newTier(rect(E + 45, N + 10, 10, 10), 3, 'residential')] };
  const o = ST.outside([b], [s]);
  assert.equal(o.length, 1); near(o[0].area, 50, 1e-6); near(o[0].past, 5, 1e-6);
  assert.equal(ST.outside([{ ...b, tiers: [M.newTier(rect(E + 5, N + 5, 10, 10), 3, 'residential')] }], [s]).length, 0);
  assert.deepEqual(ST.readSites([{ points: [[0, 0], [1, 1]] }]), []);
  // an older file's one site boundary is read as Site A, kept in the file, and held by a pin
  const opt = M.newOption(); opt.project.site = { ...s, pinned: true };
  const back = M.readOption(JSON.stringify(opt));
  assert.equal(back.project.site, undefined); assert.equal(back.project.sites.length, 1); assert.equal(back.project.sites[0].name, 'Site A');
  assert.deepEqual(back.project.sites[0].points, s.points); assert.equal(back.project.sites[0].pinned, true);
  assert.deepEqual(M.readOption(JSON.stringify(back)).project.sites, back.project.sites);
  const moved = structuredClone(back); moved.project.sites[0].points[0][0] += 1;
  assert.match(PN.broken(back, moved), /Site A is pinned/);
  const renamed = structuredClone(back); renamed.project.sites[0].name = 'North plot'; assert.equal(PN.broken(back, renamed), null); // the name stays free
});
test('several site boundaries: names, which site a building is in, outside all of them', () => {
  const A = { id: 'a', name: 'Site A', points: rect(E, N, 50, 40) }, B = { id: 'b', name: 'Site B', points: rect(E + 100, N, 60, 40) }, sites = [A, B];
  assert.equal(ST.nextName(sites), 'Site C'); assert.equal(ST.nextName([B]), 'Site A');
  const mk = (id, p) => ({ id, name: id, base: 0, tiers: [M.newTier(p, 4, 'residential')] });
  const b1 = mk('B1', rect(E + 10, N + 10, 20, 20)), b2 = mk('B2', rect(E + 110, N + 5, 30, 20)), b3 = mk('B3', rect(E + 40, N + 10, 20, 10)), b4 = mk('B4', rect(E + 70, N, 10, 10));
  assert.equal(ST.siteOf(b1, sites), A); assert.equal(ST.siteOf(b2, sites), B); assert.equal(ST.siteOf(b3, sites), A); assert.equal(ST.siteOf(b4, sites), null);
  const g = ST.bySite([b1, b2, b3, b4], sites);
  assert.deepEqual(ST.bySite([], [B, A]).per.map(x => x.site.name), ['Site A', 'Site B']); // tables go by name, whatever the order drawn
  const mixed = ['B10', 'B05', 'b1', 'B2'].map(name => ({ name })); assert.deepEqual(ST.byName(mixed).map(x => x.name), ['b1', 'B2', 'B05', 'B10']); assert.equal(mixed[0].name, 'B10');
  assert.deepEqual([...XP.csv({ ...M.newOption(), buildings: [b3, b1, b2] }).matchAll(/^(B\d),/gm)].map(x => x[1]), ['B1', 'B2', 'B3']);
  assert.deepEqual(g.per.map(x => x.buildings.map(q => q.id)), [['B1', 'B3'], ['B2']]); assert.deepEqual(g.none.map(q => q.id), ['B4']);
  const out = ST.outside([b1, b2, b3, b4], sites); // inside either site is fine
  assert.deepEqual(out.map(x => x.b.id), ['B3', 'B4']); near(out[0].area, 100, 1e-6); near(out[0].past, 10, 1e-6); near(out[1].area, 100, 1e-6); near(out[1].past, 20, 1e-6);
  const r = ST.readSites([A, { ...B, id: 'a', name: ' ' }, { points: rect(0, 0, 1, 1) }, { points: [[0, 0]] }]);
  assert.equal(r.length, 3); assert.notEqual(r[1].id, 'a'); assert.equal(r[1].name, 'Site B'); assert.equal(r[2].name, 'Site C');
  const o = M.newOption(); o.project.sites = sites; assert.deepEqual(M.readOption(JSON.stringify(o)).project.sites.map(x => x.name), ['Site A', 'Site B']);
  const n = M.newOption(); n.project.sites = []; assert.equal(M.readOption(JSON.stringify(n)).project.sites, undefined);
  const m = XP.csv({ ...o, buildings: [b1, b2, b3, b4] }); assert.match(m, /Site A,2000\.0,/); assert.match(m, /In no site,/); assert.match(m, /All sites,4400\.0,/);
});
for (const f of process.argv.slice(2)) {
  let t = performance.now();
  const b = readFileSync(f), d = parseDxf(decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  const t1 = performance.now() - t; t = performance.now();
  const k = d.units === 4 ? 0.001 : 1, u = new Underlay('t', d, k), t2 = performance.now() - t;
  const c = [(u.box[0] + u.box[2]) / 2, (u.box[1] + u.box[3]) / 2]; t = performance.now();
  for (let i = 0; i < 200; i++) u.near([c[0] + i, c[1]], 2);
  console.log(`${f.split(/[\\/]/).pop()}: units ${d.units}, ${d.segs.length / 4} segments, ${d.texts.length} texts, ${d.layers.length} layers, read ${t1 | 0} ms, index ${t2 | 0} ms, snap ${((performance.now() - t) / 200).toFixed(2)} ms, long ${u.long.length}, left out ${JSON.stringify(d.ignored)}, box ${u.box.map(v => v.toFixed(1))}`);
}
test('design directions: several, the active one, each building its own', () => {
  const old = M.newOption(); delete old.project.dirs; delete old.project.dir; old.project.axis = 200; old.project.directions = [45, 20];
  old.buildings = [{ id: 'A', name: 'A', base: 0, dir: 'gone', tiers: [M.newTier(rect(E, N, 10, 10), 3, 'retail')] }];
  const o = M.readOption(JSON.stringify(old)), p = o.project; // saved with one direction: it is "Main"
  assert.deepEqual(p.dirs.map(d => [d.name, d.a]), [['Main', 20], ['Direction 2', 45]]); assert.equal(p.dir, 'main'); assert.equal(p.axis, undefined);
  assert.equal(o.buildings[0].dir, undefined); assert.equal(M.dirOf(p, o.buildings[0]).name, 'Main'); // its direction is gone: the first
  p.dirs.push({ id: 'dT', name: 'Tower', a: 30 }); p.dir = 'dT'; o.buildings[0].dir = 'dT';
  assert.deepEqual(M.readOption(JSON.stringify(o)), o); // kept in the file
  assert.equal(M.activeDir(p).name, 'Tower'); assert.equal(M.dirOf(p, { tiers: [] }).name, 'Main'); near(M.toRad(M.dirOf(p, o.buildings[0])), Math.PI / 6);
  assert.equal(M.fold(-30), 150); assert.equal(M.fold(181), 1);
});
test('location and sun', () => {
  const p = GE.bngToLatLon(651409.903, 313177.270); near(p.lat, 52.657570, 1e-5); near(p.lon, 1.717922, 1e-5); // the OS guide's worked example
  const l = GE.fromBng(530000, 180400); near(l.lat, 51.507, 0.001); near(l.north, 1.466, 0.01); // London: true north 1.47° west of grid north
  assert.ok(GE.isBng(530000, 180000)); assert.ok(!GE.isBng(120, 80)); // a local drawing is not National Grid
  assert.equal(GE.utcOffset('Europe/London', 6, 21, 12), 1); assert.equal(GE.utcOffset('Europe/London', 12, 21, 12), 0); assert.ok(!GE.zoneOk('Mars/Base'));
  const loc = { ...l, north: 0 }, noon = SU.sunAt(loc, 6, 21, 13.1); near(noon.azimuth, 180, 3); near(noon.altitude, 62, 0.5); // midsummer, 1 pm BST: high in the south
  assert.ok(noon.vec[1] < 0 && noon.vec[2] > 0); // south is down the drawing when true north is up it
  const turned = SU.sunAt({ ...loc, north: 90 }, 6, 21, 13.1); near(turned.vec[0], -noon.vec[1], 1e-9); // north turned to -X: south is +X
  const d = SU.daylight(loc, 6, 21); near(d.rise, 4.73, 0.05); near(d.set, 21.35, 0.05); // sunrise 4:43, sunset 21:21 BST
  assert.deepEqual(SU.locate(null, [530000, 180400]).from, 'grid'); assert.equal(SU.locate(null, [10, 10]), null); assert.equal(SU.locate({ lat: 40, lon: -3, north: 0, zone: 'Europe/Madrid' }, null).zone, 'Europe/Madrid');
  const o = M.newOption(); o.project.location = { lat: 51.5, lon: -0.1, north: 1.5, zone: 'Europe/London' }; assert.deepEqual(M.readOption(JSON.stringify(o)).project.location, o.project.location);
  o.project.location = { lat: 95, lon: 0 }; assert.equal(M.readOption(JSON.stringify(o)).project.location, undefined); // what cannot be read is left out
});
test('sun hours', () => {
  const box = (x0, y0, x1, y1, z0, z1) => { // a closed box as triangles, faces outwards
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    return Float32Array.from(f.flatMap(t => t.flatMap(i => v[i])));
  };
  const tall = box(0, 0, 10, 10, 0, 30), low = box(0, -30, 10, -20, 0, 6), top = box(2, 2, 8, 8, 30, 40);
  const ground = HO.groundGrid([[-20, -40], [30, -40], [30, 30], [-20, 30]], 2);
  const { cells, bvh, pts } = HO.makeCells([{ b: 0, tri: tall }, { b: 1, tri: low }, { b: 2, tri: top }], ground, 0, 2, 2);
  assert.ok(!cells.some(c => c.kind === 3 && c.c[0] > 0 && c.c[0] < 10 && c.c[1] > 0 && c.c[1] < 10)); // no ground inside a building
  assert.ok(cells.some(c => c.kind === 4 && c.obj === 0)); // the roof under the volume on top is not counted
  const loc = { lat: 51.5, lon: -0.13, north: 0, tz: 0 }, suns = SP.sunVectors(loc, 3, 21, 0, 24, HO.STEP);
  const high = SP.sunVectors(loc, 3, 21, 0, 24, HO.STEP, null, HO.LOW); // BRE 209: sun at 10° or lower does not count
  assert.ok(HO.LOW === 10 && high.every(s => s.altitude > 10) && high.length === suns.filter(s => s.altitude > 10).length); assert.ok(suns.length - high.length >= 7 && suns.length - high.length <= 10); // about 2 hours less in London
  const hours = Float32Array.from(SP.castAll(bvh, pts, suns.map(s => s.vec)), c => c / HO.STEP);
  const at = (obj, kind, test) => cells.map((c, i) => [c, hours[i]]).filter(([c]) => c.obj === obj && c.kind === kind && test(c));
  const south = at(0, 0, c => c.n[1] < -0.9 && c.c[2] > 10), north = at(0, 0, c => c.n[1] > 0.9);
  assert.ok(south.every(([, h]) => h > 8)); // the south face above the low block: most of the day
  assert.ok(north.every(([, h]) => h < 1)); // the north face on 21 March: none
  assert.ok(at(1, 1, () => true).every(([, h]) => h > 11.5)); // the low block's roof, south of the tower: all day
  const behind = at(-1, 3, c => c.c[0] > 2 && c.c[0] < 8 && c.c[1] > 10 && c.c[1] < 14), open = at(-1, 3, c => c.c[0] < -12 && c.c[1] < -32);
  assert.ok(behind.length && open.length && behind.every(([, h]) => h < 6) && open.every(([, h]) => h > 11.5)); // ground just north of the tower: only early and late sun
  const f = HO.summarise(cells, hours, 2, 3);
  assert.ok(f.ground.a > 0 && f.ground.pct > 50 && f.ground.pct <= 100 && HO.summarise(cells, hours, 6, 3).ground.pct < 100); near(f.facades.a, f.per[0].a + f.per[1].a + f.per[2].a, 1e-6);
  near(f.per[1].a, 2 * (10 + 10) * 6, 1); // the facades of the low block, 480 m²
});
test('open spaces and context buildings: the BRE test with and without the proposal', () => {
  const box = (x0, y0, x1, y1, z0, z1) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    return Float32Array.from(f.flatMap(t => t.flatMap(i => v[i])));
  };
  // a 60 m slab (the proposal) south of a 20 x 10 m garden; a 15 m neighbour (context) to its east
  const tower = box(-40, -12, 60, -2, 0, 60), ctx = box(22, 0, 32, 10, 0, 15), garden = [[0, 0], [20, 0], [20, 10], [0, 10]];
  const ground = HO.groundCells([garden, [[-10, -40], [40, -40], [40, -15], [-10, -15]]], 1);
  assert.ok(ground.every(q => Math.abs((q[0] - 0.5) % 1) < 1e-9)); // one grid, lined up on the origin
  const { cells, bvh, pts } = HO.makeCells([{ b: 0, tri: tower }], ground, 0, 2, 1, [ctx]);
  assert.ok(!cells.some(c => c.obj === -1 && c.kind !== 3) && !cells.some(c => c.kind === 3 && c.c[0] > 22 && c.c[0] < 32 && c.c[1] > 0 && c.c[1] < 10)); // context: not divided, no ground under it
  const suns = SP.sunVectors({ lat: 51.52, lon: -0.33, north: 0, tz: 0 }, 3, 21, 0, 24, HO.STEP), vec = suns.map(s => s.vec);
  const hours = Float32Array.from(SP.castAll(bvh, pts, vec), c => c / HO.STEP);
  const p0 = Float32Array.from(pts); const alone = Float32Array.from(SP.castAll(SP.buildBVH(ctx), p0, vec), c => c / HO.STEP);
  const [g] = HO.spaceFigures(cells, hours, alone, [garden], 2);
  near(g.a, 200, 1e-6); assert.ok(g.before > 90 && g.before <= 100, `before ${g.before}`); assert.ok(g.pct < g.before - 20, `after ${g.pct}`); // the slab takes the March sun off a good part of it
  near(HO.spaceFigures(cells, hours, null, [garden], 2)[0].before, 100); // nothing else shades it
  assert.ok(OS.verdict(55, 100).ok && OS.verdict(40, 48).ok && !OS.verdict(30, 48).ok); // half, or 0.8 of before
  const f = HO.summarise(cells.map(c => (c.kind === 3 && c.c[1] > -1 ? { ...c, site: false } : c)), hours, 2, 1);
  assert.ok(f.ground.a > 0 && Math.abs(f.ground.a - 50 * 25) < 1e-6); // the site figure leaves out an open space outside the site
  // context from a layer of an underlay: closed outlines, the small ones left out; all come in, also those on the site
  const u = { segs: [], segLayer: [], segEnt: [], entClosed: [] };
  const put = (e, p, closed) => { for (let i = 0; i < p.length - (closed ? 0 : 1); i++) { const a = p[i], b = p[(i + 1) % p.length]; u.segs.push(a[0], a[1], b[0], b[1]); u.segLayer.push(0); u.segEnt.push(e); } u.entClosed[e] = closed; };
  put(0, rect(E, N, 10, 10), true); put(1, rect(E + 50, N, 1, 1), true); put(2, rect(E + 100, N, 10, 10), true); put(3, [[E, N + 50], [E + 10, N + 50], [E + 10, N + 60]], false);
  const all = CX.fromLayer(u, 0, 9);
  assert.equal(all.list.length, 2); assert.equal(all.small, 1); assert.equal(all.open, 1); near(all.list[0].h, 9);
  assert.equal(CX.onSites(all.list, [rect(E + 95, N - 5, 20, 20)]).length, 1); assert.equal(CX.onSites(all.list, [rect(E + 95, N - 5, 20, 20), rect(E - 5, N - 5, 20, 20)]).length, 2); // on any of the sites
  assert.equal(CX.onSites(all.list, []).length, 0);
  const r = { list: all.list.filter(c => !CX.onSites([c], [rect(E + 95, N - 5, 20, 20)]).length) }; // the one on the site demolished
  { // coming in again: what stands where a demolished one stood stays demolished (same id, or the same place and size)
    const was = all.list.find(c => !r.list.includes(c)), moved = { ...was, id: 'new', points: was.points.map(q => [q[0] + 0.5, q[1]]) }, other = { ...r.list[0], id: 'x' };
    const a = CX.again([moved, other], [was]);
    assert.deepEqual(a.gone.map(c => c.id), ['new']); assert.deepEqual(a.keep.map(c => c.id), ['x']);
    assert.equal(CX.again([{ ...was, points: was.points.map(q => [q[0] * 1, q[1]]).map((q, i) => (i === 2 ? [q[0] + 20, q[1] + 20] : q)) , id: 'big' }], [was]).gone.length, 0); // much bigger: a new building
    assert.deepEqual(CX.again([was], [{ ...was, points: rect(0, 0, 1, 1) }]).gone.length, 1); // the same id
  }
  { // the open space test per site: each piece of open ground counts in the site it is in
    const f2 = HO.summarise(cells.map(c => (c.kind === 3 ? { ...c, site: c.c[1] > -1 ? 0 : 1 } : c)), hours, 2, 1);
    near(f2.sites[0].a, 200, 1e-6); near(f2.sites[1].a, 50 * 25, 1e-6); near(f2.ground.a, 200 + 50 * 25, 1e-6); near(f2.sites[0].pct, g.pct, 1e-6);
  }
  assert.equal(CX.near(r.list, [E + 200, N, E + 210, N + 10], 150).length, 0); assert.equal(CX.near(r.list, [E + 200, N, E + 210, N + 10], 250).length, 1);
  // they are kept in the option file; what cannot be read is left out
  const o = M.newOption(); o.project.context = [...r.list, { id: 'bad', points: [[0, 0]], h: 5 }]; o.project.spaces = [{ id: 's1', name: ' Sports ground ', points: rect(E, N, 50, 40) }, { id: 's2', name: '', points: rect(E, N, 5, 5) }];
  o.project.gone = [all.list.find(c => !r.list.includes(c)), { id: 'bad2', points: [], h: 1 }];
  const back = M.readOption(JSON.stringify(o)).project;
  assert.equal(back.gone.length, 1); // the demolished are kept too
  assert.equal(back.context.length, 1); assert.equal(back.context[0].src, 'osm'); assert.equal(back.spaces.length, 1); assert.equal(back.spaces[0].name, 'Sports ground');
  assert.equal(OS.nextName(back.spaces), 'Open space 1');
});
test('neighbour daylight: VSC on the facades of the context buildings', () => {
  const box = (x0, y0, x1, y1, z0, z1) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    return Float32Array.from(f.flatMap(t => t.flatMap(i => v[i])));
  };
  const sky = VS.skyPatches(5), one = (bvh, z = 1.5) => VS.vscAll(bvh, Float32Array.from([0, 0, z, 0, 1, 0]), sky)[0];
  near(one(SP.buildBVH(new Float32Array(0))), 39.6, 0.05); // an unobstructed vertical face: about 40 %
  const d = 20, h = d * Math.tan(25 * Math.PI / 180) + 1.5, wall = box(-400, d, 400, d + 10, 0, h);
  near(one(SP.buildBVH(wall)), 27, 1.5); // BRE: a long obstruction at 25° above the window leaves about 27 %
  assert.equal(VS.band(28, 39), 0); assert.equal(VS.band(32, 39.6), 0); assert.equal(VS.band(20, 26), 1); assert.equal(VS.band(16, 25), 2); assert.equal(VS.band(10, 30), 3);
  // points: only the sides of a neighbour that look at the scheme, every 3 m, the middle of each storey
  const ctx = [{ points: [[0, 0], [12, 0], [12, 6], [0, 6]], base: 0, h: 9 }, { points: [[0, 500], [10, 500], [10, 510], [0, 510]], base: 0, h: 9 }];
  const pts = VS.facadePoints(ctx, [{ points: [[0, 20], [12, 20], [12, 30], [0, 30]], to: 15 }]);
  assert.ok(pts.length && pts.every(p => p.ci === 0)); // the far one is out of reach
  assert.ok(pts.filter(p => p.n[1] > 0.9).length === 4 * 3); // the north side, 14 m away: 12 m in 4 columns, 3 storeys (1.5, 4.5, 7.5 m: all under 15 - 14 / 3)
  assert.ok(!pts.some(p => p.n[1] < -0.9)); // the south side looks away
  assert.deepEqual([...new Set(pts.map(p => p.c[2]))].sort((a, b) => a - b), [1.5, 4.5, 7.5]);
  // 3 times the height above the window: a 7 m scheme 14 m away takes the windows below 7 - 14 / 3 = 2.33 m only
  assert.deepEqual([...new Set(VS.facadePoints(ctx, [{ points: [[0, 20], [12, 20], [12, 30], [0, 30]], to: 7 }]).map(p => p.c[2]))], [1.5]);
  // measured to the sides, not the corners: a long slab whose corners are far off still counts
  const slab = VS.facadePoints(ctx, [{ points: [[-100, 12], [112, 12], [112, 20], [-100, 20]], to: 10 }]);
  assert.ok(slab.filter(p => p.n[1] > 0.9).length === 4 * 3); // 6 m away: 10 - 6 / 3 = 8 m, so 1.5, 4.5 and 7.5
  assert.equal(VS.facadePoints(ctx, [{ points: [[-100, 40], [-80, 40], [-80, 60], [-100, 60]], to: 10 }]).length, 0); // more than 30 m away
  const inner = VS.covered(SP.buildBVH(box(5, 5, 15, 15, 0, 10)), Float32Array.from([10, 10, 2, 1, 0, 0, 30, 10, 2, 1, 0, 0]));
  assert.deepEqual([...inner], [1, 0]); // a point inside another building is left out
});
test('export: origin, volumes and files', () => {
  const R = (x, y, w, h) => rect(E + x, N + y, w, h), o = M.newOption(); o.name = 'OP01 Test';
  assert.equal(OR.suggest(o), null);
  const b = M.newBuilding(o, R(0, 0, 40, 20), 6, 'residential'); o.buildings.push(b);
  b.tiers[0].groundZones.push({ id: 'z1', type: 'drawn', points: R(-2, -2, 15, 10), use: 'retail' }); // a little past the facade
  b.tiers[0].courts = [{ id: 'c1', points: R(20, 5, 8, 8) }];
  b.tiers.push(M.newTier(R(25, 0, 15, 20), 4, 'residential', b.tiers[0].id));
  o.buildings.push(M.newBuilding(o, R(60, 0, 20, 20), 3, 'parking'));
  o.project.sites = [{ id: 's1', name: 'Site A', points: R(-5, -5, 100, 40) }];
  const s = OR.suggest(o); assert.deepEqual(s, { e: E - 100, n: N - 100 }); assert.equal(OR.warning(o, s), ''); // everything in the first quadrant
  assert.ok(OR.check(o, { e: E + 10, n: N - 100 }).west.length === 2 && /west or south/.test(OR.warning(o, { e: E + 10, n: N })));
  assert.equal(OR.check(o, { e: E - 40000, n: N }).far.length, 3);
  const v = XP.volumes(o);
  assert.deepEqual(v.map(x => [x.id, x.use, x.level, x.storeys]), [['B01-a-GF1', 'retail', 'gf', 1], ['B01-a-GF2', 'residential', 'gf', 1], ['B01-a-UP', 'residential', 'up', 5], ['B01-b', 'residential', 'all', 4], ['B02-a', 'parking', 'all', 3]]);
  near(v[0].area, 13 * 8); near(v[1].area, 800 - 64 - 104); assert.equal(v[1].polys[0].length, 2); // the courtyard is a hole
  near(v[2].z0, 4.2); near(v[2].z1, 4.2 + 5 * 3.2); near(v[3].z0, 20.2); near(v[3].first, 3.2);
  const f = M.figures(o.buildings, o.project.rules), sum = k => v.filter(x => x.use !== 'parking').reduce((a, x) => a + x[k], 0);
  near(sum('gea'), f.total.gea); near(sum('gia'), f.total.gia); near(sum('nia'), f.total.nia); near(v.reduce((a, x) => a + x.homes[1], 0), f.homes[1].n);
  for (const x of v) for (const [k, r] of x.polys[0].entries()) assert.ok(k ? G.signedArea(r) < 0 : G.signedArea(r) > 0); // outlines anticlockwise, holes clockwise
  const og = { e: E - 100, n: N - 100 }, j = JSON.parse(XP.revitJson(o, og, v));
  assert.equal(j.format, 'kca-massing-revit'); assert.deepEqual(j.volumes[3].footprint_mm[0], [125000, 100000]); assert.equal(j.volumes[1].holes_mm.length, 1);
  assert.deepEqual(j.origin.e, og.e);
  const ifc = XP.ifc(o, v, new Date(0), true);
  assert.equal((ifc.match(/IFCBUILDINGELEMENTPROXY\(/g) || []).length, 5); assert.equal((ifc.match(/IFCARBITRARYPROFILEDEFWITHVOIDS/g) || []).length, 2); assert.ok(ifc.includes("'EPSG:27700'"));
  assert.equal(XP.guid('OP01|v|B01-a'), XP.guid('OP01|v|B01-a')); assert.notEqual(XP.guid('a'), XP.guid('b')); assert.match(XP.guid('x'), /^[0-3][0-9A-Za-z_$]{21}$/);
  const dae = XP.dae(o, og, v); assert.equal((dae.match(/<geometry /g) || []).length, 5 + 2); // volumes, site boundary, origin
  const t = XP.prism([[[0, 0], [10, 0], [10, 10], [0, 10]], [[2, 2], [2, 4], [4, 4], [4, 2]]], 0, 3); assert.equal(t.T.length, 8 * 2 + 8 * 2); // floor and roof, 8 walls
  assert.ok(XP.dxf(o, og, v).includes('KCA-ORIGIN') && XP.csv(o, v).split('\r\n').length > 6);
  const pl = XP.plan(o, '2026-12-16'); assert.equal(pl.root, 'OP01-Test_Models_2026-12-16'); // one folder, no subfolders
  assert.ok(pl.files.every(f => !f.folder && f.name.startsWith('OP01-Test_')) && new Set(pl.files.map(f => f.name)).size === pl.files.length);
  assert.equal(pl.files.find(f => f.key === 'revit').name, 'OP01-Test_REVIT-MASSES_TRUNCATED_mm.json'); // Massing Import looks for this ending
  assert.match(XP.readme(o, og, pl, ['option', 'revit']), /\r\n {2}OP01-Test_REVIT-MASSES_TRUNCATED_mm\.json\r\n/); assert.equal(XP.safe('a/b: c*'), 'a-b-c');
  o.project.origin = og; assert.deepEqual(M.readOption(JSON.stringify(o)).project.origin, og);
  o.project.origin = { e: 'x' }; assert.equal(M.readOption(JSON.stringify(o)).project.origin, undefined);
});
test('export: the context in Rhino and SketchUp', () => {
  const o = M.newOption(), og = { e: E - 100, n: N - 100 };
  o.buildings.push(M.newBuilding(o, rect(E, N, 40, 20), 4, 'residential'));
  o.project.sites = [{ id: 's1', name: 'Site A', points: rect(E - 5, N - 5, 50, 30) }];
  o.project.context = [{ id: 'in', points: rect(E + 60, N, 10, 10), base: 0, h: 9, src: 'osm' }, { id: 'cut', points: rect(E + 190, N, 20, 10).reverse(), base: 0, h: 6, src: 'forma' }, { id: 'out', points: rect(E + 400, N, 10, 10), base: 0, h: 9, src: 'osm' }];
  o.project.gone = [{ id: 'old', points: rect(E + 80, N, 10, 10), base: 0, h: 9, src: 'osm' }];
  o.project.trees = [{ id: 't1', p: [E + 100, N + 50], aod: 12, h: 10, r: 3, src: 'open' }, { id: 't2', p: [E + 500, N], aod: 12, h: 10, r: 3, src: 'open' }];
  o.project.ground = 10;
  o.project.terrain = { x0: E - 100, y0: N - 100, step: 10, nx: 41, ny: 31, base: 10, z: Array.from({ length: 41 * 31 }, (_, k) => (k % 41) * 2), src: 'forma' }; // rises 0.2 m every 10 m to the east
  o.project.extent = [E - 50, N - 50, E + 200, N + 150];
  const u = { name: 'OSM', on: true, layers: [{ name: 'KCA_ROADS', on: true }, { name: 'KCA_OFF', on: false }], segs: [E - 100, N + 100, E + 300, N + 100, E, N, E + 10, N], segLayer: [0, 1], segEnt: [0, 1] };
  const c = XP.contextOf(o, og, [u]);
  assert.equal(c.extent, true); assert.deepEqual(c.buildings.map(b => b.id), ['in', 'cut']); // the demolished and the one beyond the extent left out
  assert.equal(Math.max(...c.buildings[1].rings[0].map(q => q[0])), 300000); assert.ok(c.buildings.every(b => G.signedArea(b.rings[0]) > 0)); // anticlockwise, also a clockwise one from Forma // cut at the extent: E + 200 is 300 m from the origin
  assert.equal(c.trees.length, 1); assert.deepEqual([c.trees[0].z0, c.trees[0].top, c.trees[0].cr], [2000, 9000, 3000]); // 12 m AOD on our 0 at 10; crown 3 m
  assert.ok(c.terrain && c.terrain.P.every(q => q[0] >= 50000 && q[0] <= 300000 && q[1] >= 50000 && q[1] <= 250000)); // within the extent
  near(c.terrain.T.length, 25 * 20 * 2, 0); // 250 by 200 m in cells of 10 m
  const z = c.terrain.P.find(q => q[0] === 200000 && q[1] === 100000); assert.equal(z[2], 4000); // E + 100: 20 cells east, 4 m up
  assert.equal(c.lines.length, 1); assert.equal(c.lines[0].layer, 'KCA_ROADS'); assert.equal(c.lines[0].lines.length, 1); // the layer that is off left out
  const l = c.lines[0].lines[0]; assert.equal(l[0][0], 50000); assert.equal(l.at(-1)[0], 300000); // cut at the extent
  near(l.at(-1)[2], 6000, 1); // on the terrain: E + 200 is 30 cells east, 6 m up
  const m = XP.marks(o, og, c); assert.ok(m.sites[0].pts.some(q => q[2] > 0)); assert.ok(XP.marks(o, og).sites[0].pts.every(q => q[2] === 0)); // the site on the terrain only with it
  const r = XP.rhinoData(o, og, XP.volumes(o), c); assert.equal(r.context.trees.length, 1); assert.ok(r.context.crown.T.length === 80 && r.context.trunk.T.length === 6 * 2 + 4 * 2);
  assert.equal(XP.rhinoData(o, og).context, null);
  const d = XP.dae(o, og, XP.volumes(o), new Date(0), c);
  for (const s of ['name="Context"', 'name="Existing buildings"', 'name="Terrain"', 'name="Trees"', 'name="Underlays"', 'name="KCA_ROADS"', '<library_nodes>', 'instance_node url="#ln-crown"']) assert.ok(d.includes(s), s);
  assert.ok(!XP.dae(o, og, XP.volumes(o), new Date(0)).includes('Context'));
  assert.match(XP.readme(o, og, XP.plan(o), ['rhino'], new Date(0), c), /the terrain, 2 existing buildings, 1 tree.*within the model extent/s);
  o.project.crop = false; assert.equal(XP.contextOf(o, og, [u]).extent, false); assert.equal(XP.contextOf(o, og).buildings.length, 3); // 600 m round the scheme
});
test('sheet: paper, scale and the plan', () => {
  const s = SH.newSheet([E, N], 30); s.size = 'A1';
  const L = SH.layout(s); assert.equal(L.W, 841); assert.equal(L.H, 594);
  s.orient = 'portrait'; assert.equal(SH.layout(s).W, 594); s.orient = 'landscape';
  const w = SH.toWorld(s, L, [L.W / 2, L.H / 2]); near(w[0], E); near(w[1], N); // the middle of the paper is the centre
  const a = SH.toWorld(s, L, [0, L.H / 2]), b = SH.toWorld(s, L, [L.W, L.H / 2]); near(G.dist(a, b), 841 * 0.5); // 841 mm at 1:500 is 420.5 m
  near(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, 30); // along the sheet's angle
  const top = SH.toWorld(s, L, [L.W / 2, 0]); near(Math.atan2(top[1] - N, top[0] - E) * 180 / Math.PI, 120); // up the paper is square to it
  const p = SH.toPaper(s, L, [E + 12.3, N - 45.6]), q = SH.toWorld(s, L, p); near(q[0], E + 12.3); near(q[1], N - 45.6);
  const pts = rect(E + 1000, N + 500, 150, 80), f = SH.fitSheet({ ...s, rot: 0 }, L, pts);
  assert.equal(f.scale, 200); // 150 m across the 821 mm above the title block needs 1:194 with a margin
  const fitted = { ...s, rot: 0, ...f }, P = pts.map(v => SH.toPaper(fitted, L, v));
  assert.ok(P.every(([x, y]) => x > L.inner[0] && x < L.inner[2] && y > L.inner[1] && y < L.block[1])); // inside, clear of the title block
  assert.equal(SH.barLength(500), 25); assert.equal(SH.barLength(1250, 0.75), 50); assert.equal(SH.barLength(100), 5);
  assert.equal(SH.readSheet({ ...s, size: 'B2' }), null); assert.equal(SH.readSheet({ ...s, c: [1] }), null);
  const r = SH.readSheet({ ...s, rot: 390, title: 'x'.repeat(500), status: 'Nope' }); near(r.rot, 30); assert.equal(r.title.length, 120); assert.equal(r.status, 'Preliminary');
  const o = M.newOption(); assert.equal(SH.areaRows(o), null);
  o.buildings = [{ id: 'b', name: 'B01', base: 0, tiers: [M.newTier(rect(E, N, 20, 10), 4, 'residential')] }];
  const t = SH.areaRows(o); near(t.total.gea, 800); assert.equal(t.uses.length, 1);
  o.sheet = s; assert.deepEqual(M.readOption(JSON.stringify(o)).sheet.c, [E, N]); // kept in the option file
});
const page = new PdfPage(420, 297);
test('PDF writer: drawing', () => {
  assert.deepEqual(colour('#1d4ed8'), [29, 78, 216, 1]); assert.deepEqual(colour('#fff'), [255, 255, 255, 1]); assert.deepEqual(colour('rgba(220,38,38,.4)'), [220, 38, 38, 0.4]);
  near(textWidth('Ab 1', 10), (667 + 556 + 278 + 556) / 100); near(textWidth('Ab', 10, true), (722 + 611) / 100);
  const g = page;
  g.save(); g.translate(10, 20); g.beginPath(); g.moveTo(0, 0); g.lineTo(100, 0); g.strokeStyle = '#ff0000'; g.lineWidth = 0.5; g.stroke(); g.restore();
  g.beginPath(); g.arc(50, 50, 10, 0, 2 * Math.PI); g.globalAlpha = 0.5; g.fillStyle = '#00ff00'; g.fill(); g.globalAlpha = 1;
  g.font = '700 5px Helvetica'; g.textAlign = 'center'; g.fillText('Site (A) · 1:500 m²', 100, 100);
  const body = g.out.join('\n');
  assert.ok(body.includes('28.35 785.2 m') && body.includes('311.81 785.2 l'), body.slice(0, 200)); // 10, 20 mm from the top left, in points from the bottom left
  assert.ok(body.includes('1.42 w')); // 0.5 mm
  assert.ok(body.includes('(Site \\(A\\) \\267 1:500 m\\262) Tj') && body.includes('/F2 5 Tf'));
  assert.equal(g.alphas.size, 2);
});
{ // the file: every object where the table says it is
  const text = Buffer.from(await page.bytes('Test')).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4') && text.trimEnd().endsWith('%%EOF'));
  const xref = Number(text.match(/startxref\n(\d+)/)[1]); assert.ok(text.slice(xref).startsWith('xref'));
  const offs = [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  assert.equal(offs.length, 7); offs.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj`)));
  assert.ok(text.includes('/MediaBox [0 0 1190.55 841.89]') && text.includes('/FlateDecode')); // A3 in points, compressed
  n++; console.log('ok  PDF writer: the file');
}
test('export: ground floor uses at British National Grid coordinates (polygon-clipping fails there)', () => {
  let seed = 12345, fails = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const a = rnd() * Math.PI, c = Math.cos(a), s = Math.sin(a), W = 20 + rnd() * 40, H = 10 + rnd() * 20;
    const P = (u, v) => [534370.1379813078 + u * c - v * s, 180647.89253181475 + u * s + v * c];
    const o = M.newOption(), b = M.newBuilding(o, [P(0, 0), P(W, 0), P(W, H), P(0, H)], 6, 'residential'); o.buildings.push(b);
    const cut = [0, rnd() * W * 0.3, W * (0.3 + rnd() * 0.3), W * (0.7 + rnd() * 0.3)];
    for (let z = 0; z < 3; z++) { const d = z === 1 ? H : H * (0.2 + rnd() * 0.6); b.tiers[0].groundZones.push({ id: 'z' + z, type: 'drawn', points: [P(cut[z], 0), P(cut[z + 1], 0), P(cut[z + 1], d), P(cut[z], d)], use: z === 1 ? 'community' : 'retail' }); }
    try { XP.volumes(o); } catch { fails++; }
  }
  assert.equal(fails, 0); // straight on the library, a few of these fail with "Unable to complete output ring"
});
test('open spaces: edited as restricted areas; a pinned one keeps its shape, and its pin is saved', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]], o = M.newOption(); o.project.spaces = [{ id: 's1', name: 'Garden', points: sq, pinned: true }, { id: 's2', name: 'Court', points: sq.map(q => [...q]) }];
  assert.deepEqual(OS.readSpaces(o.project.spaces).map(s => s.pinned), [true, undefined]); assert.equal(RS.shapeOf(o.project.spaces[0]), sq);
  const to = f => { const q = structuredClone(o); f(q.project.spaces); return PN.broken(o, q); };
  assert.match(to(l => { l[0].points[0] = [1, 1]; }), /Garden is pinned/); assert.match(to(l => { l.shift(); }), /Garden is pinned/);
  assert.equal(to(l => { l[0].name = 'Park'; }), null); assert.equal(to(l => { l[1].points[0] = [1, 1]; }), null); assert.equal(to(l => { delete l[0].pinned; }), null);
});
console.log(`${n} tests passed`);
