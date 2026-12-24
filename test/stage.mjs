// node test/stage.mjs   The stages (js/stage.js): how each check stands and what the set up still needs, without a browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGES, checksOf, analysesOf, tally, setupOf, apart, FAR } from '../js/stage.js';

const test = (name, f) => { f(); console.log('ok  ' + name); };
const A = { name: 'B01' }, B = { name: 'B02' };
const none = { n: 2, sites: 0, overlaps: [], outside: [], near: [], clear: 0, restricted: 0, within: [], sun: null, vsc: null };
const st = d => Object.fromEntries(checksOf({ ...none, ...d }).map(c => [c.id, c.state]));

test('a check that is not set or not run never reads as passed', () => {
  assert.deepEqual(st({}), { overlap: 'ok', site: 'none', clear: 'none', restricted: 'none', sun: 'run', vsc: 'run' });
  assert.equal(tally(checksOf(none)), '1 passed, 5 not checked');
  assert.ok(checksOf({ ...none, n: 0, sites: 1 }).every(c => c.state !== 'ok'));
});
test('problems come first, with the names of the buildings', () => {
  const l = checksOf({ ...none, sites: 1, outside: [{ b: B }], overlaps: [{ a: A, b: B }] });
  assert.deepEqual(l.slice(0, 2).map(c => [c.state, c.text]), [['bad', 'B01, B02'], ['bad', 'B02']]);
  assert.match(tally(l), /^2 problems/);
});
test('results out of date, or for another date, do not count', () => {
  const s = { stale: false, bre: true, pct: 98, sites: [{ name: 'A', pct: 98 }] };
  assert.equal(st({ sun: s }).sun, 'ok');
  assert.equal(st({ sun: { ...s, stale: true } }).sun, 'run');
  assert.equal(st({ sun: { ...s, bre: false } }).sun, 'run');
  assert.equal(st({ sun: { ...s, sites: [{ name: 'A', pct: 99 }, { name: 'B', pct: 40 }] } }).sun, 'look');
  assert.equal(st({ vsc: { stale: false, hit: 0 } }).vsc, 'ok');
  assert.equal(st({ vsc: { stale: false, hit: 3 } }).vsc, 'look');
  assert.equal(st({ vsc: { stale: true, hit: 0 } }).vsc, 'run');
});
test('each analysis of Check says its result on its line, and never one that is out of date', () => {
  const s = { stale: false, bre: true, pct: 98, facades: 77, sites: [{ name: 'A', pct: 98 }] }, a = d => analysesOf({ ...none, ...d });
  assert.deepEqual(a({}).sun, { state: 'run', text: 'Not run' }); assert.equal(a({}).space.state, 'none'); assert.equal(a({}).vsc.state, 'run');
  assert.deepEqual(a({ sun: s }).sun, { state: 'ok', text: 'Open ground 98%, facades 77%' });
  assert.equal(a({ sun: { ...s, bre: false } }).sun.state, 'run'); assert.ok(!/98/.test(a({ sun: { ...s, stale: true } }).sun.text));
  assert.equal(a({ sun: s, spaces: { n: 2, low: 0 } }).space.state, 'ok'); assert.deepEqual(a({ sun: s, spaces: { n: 2, low: 1 } }).space, { state: 'look', text: '1 of 2 under half' });
  assert.equal(a({ sun: { ...s, stale: true }, spaces: { n: 2, low: null } }).space.state, 'run'); assert.equal(a({ vsc: { stale: false, hit: 2 } }).vsc.text, '2 neighbours affected');
});
test('a saved location far from the drawing is pointed out', () => {
  const real = { lat: 51.5, lon: -0.1 }, d = { n: 0, sites: 0, siteArea: 0, missing: 0, under: 0, context: 0, terrain: false, trees: 0, loc: null, real, rules: { rates: { gia: 0.95 }, homeSizes: [90, 77] }, clear: 0, restricted: 0, extent: false, importBad: 0 };
  assert.ok(Math.abs(apart(real, { lat: 51.51, lon: -0.1 }) - 1112) < 2 && FAR > 1112);
  assert.equal(setupOf(d).loc.state, 'ok');
  assert.equal(setupOf({ ...d, loc: { lat: 51.51, lon: -0.1 } }).loc.state, 'ok');
  assert.equal(setupOf({ ...d, loc: { lat: 51.5, lon: 0.15 } }).loc.state, 'bad');
  assert.equal(setupOf({ ...d, real: null }).loc.state, 'none');
});
test('the page has each stage and each step, and no id twice', () => {
  const h = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), ids = [...h.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
  for (const s of STAGES) { assert.ok(ids.includes('s-' + s)); assert.ok(h.includes(`<button data-stage="${s}"`)); }
  for (const k of ['site', 'under', 'context', 'loc', 'rules', 'clear', 'restricted', 'extent', 'imported']) assert.ok(ids.includes('st-' + k), k);
  for (const k of ['sun', 'space', 'vsc']) assert.ok(ids.includes('an-' + k), k);
});
