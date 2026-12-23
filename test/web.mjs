// node test/web.mjs   Interactive page: the tables add up to the figures of the tool, the context near the scheme, and nothing typed can break the page
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from '../js/pack.js';
import * as W from '../js/web.js';
import * as M from '../js/model.js';
import { volumes } from '../js/exp.js';
import { readPres } from '../js/pres.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, e = 0.5) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const E = 516000, N = 183000, rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const when = new Date(2026, 11, 23);
function option() {
  const o = M.newOption(), base = M.newTier(rect(E, N, 60, 40), 3, 'commercial'), top = M.newTier(rect(E, N, 20, 40), 9, 'residential', base.id), b = M.newTier(rect(E + 100, N, 50, 18), 6, 'residential'), park = M.newTier(rect(E + 200, N, 30, 30), 2, 'parking');
  base.groundZones = [{ id: 'z', type: 'drawn', points: rect(E, N, 60, 10), use: 'retail', from: 0, storeys: 1 }];
  b.courts = [{ id: 'c', points: rect(E + 110, N + 5, 10, 8) }];
  o.buildings = [{ id: 'b1', name: 'B01', base: 2, foot: 1.5, tiers: [base, top] }, { id: 'b2', name: 'B02', base: 0, tiers: [b] }, { id: 'b3', name: 'B02', base: 0, tiers: [park] }]; // two with the same name
  o.project.sites = [{ id: 's1', name: 'Site A', points: rect(E - 10, N - 10, 90, 60) }, { id: 's2', name: 'Site B', points: rect(E + 90, N - 10, 150, 60) }];
  return o;
}
test('tables: the rows of each add up to its total, and the totals are the figures of the tool', () => {
  const o = option(), D = W.webData(o, { when }), F = M.figures(o.buildings, o.project.rules);
  assert.deepEqual(D.tables.map(t => t.title), ['Areas by use', 'By building', 'Uses by building', 'By site']);
  for (const t of D.tables) {
    for (const r of t.rows) assert.equal(r.c.length, t.cols.length);
    const col = s => t.cols.findIndex(c => c[0].endsWith(s)), g = t.cols.findIndex(c => /^(Total )?GEA \(m²\)$/.test(c[0])), h = col('90 m²'), tot = t.rows.at(-1), body = t.rows.filter(r => r.k === 'row' && !/not in the total|Parking/.test(r.c.join()));
    assert.equal(tot.k, 'tot'); near(tot.c[g], F.total.gea); near(tot.c[h], F.homes[0].n);
    near(body.reduce((s, r) => s + r.c[g], 0), F.total.gea); near(body.reduce((s, r) => s + (r.c[h] || 0), 0), F.homes[0].n);
  }
  const s = D.tables[1].rows.filter(r => r.k === 'sum'); near(s.reduce((a, r) => a + r.c[6], 0), F.footprint);
});
test('rows: each stands for its own volumes, also when two buildings share a name', () => {
  const D = W.webData(option(), { when }), [use, by, uses, site] = D.tables;
  assert.equal(D.volumes.length, volumes(option()).length);
  for (const r of by.rows) if (r.k === 'row') assert.equal(D.volumes[r.m[0]].id, r.c[1]);
  assert.equal(new Set(uses.rows.slice(0, 3).flatMap(r => r.m)).size, D.volumes.length);
  assert.equal(new Set(site.rows.slice(0, 2).flatMap(r => r.m)).size, D.volumes.length);
  assert.ok(use.rows[0].m.every(i => D.volumes[i].use === 'residential'));
  assert.equal(by.rows.find(r => r.c[1] === 'B01-b').c[3], 'L03 to L11'); // the levels of a volume on another
});
test('context: near the scheme, within the extent, and only if wanted', () => {
  const o = option(), z = Array(200 * 200).fill(30); o.project.terrain = { x0: E - 500, y0: N - 500, step: 5, nx: 200, ny: 200, base: 10, z }; o.project.ground = 12;
  o.project.context = [{ id: 'a', points: rect(E - 50, N, 20, 10), base: 1, h: 9, src: 'forma' }, { id: 'far', points: rect(E - 5000, N, 20, 10), base: 1, h: 9, src: 'forma' }];
  o.project.trees = [{ id: 't', p: [E - 20, N], aod: 13, h: 8, r: 3, src: 'open' }, { id: 'u', p: [E - 200, N], aod: 13, h: 8, r: 3, src: 'open' }];
  const D = W.webData(o, { when, inside: q => q[0] > E - 100 }), C = D.context;
  assert.equal(C.buildings.length, 1); assert.equal(C.trees.length, 1); near(C.trees[0][2], 1, 0.001);
  assert.equal(C.terrain.z.length, C.terrain.nx * C.terrain.ny); assert.ok(C.terrain.z.includes(null)); near(C.terrain.z.find(v => v !== null), 1, 0.001);
  assert.equal(D.sites[0].line.length, 4); assert.ok(D.sites[0].line.every(q => q.length === 3 && Math.abs(q[2] - 1) < 0.001)); // level ground
  assert.ok(D.sources.length >= 2);
  z.forEach((_, i) => { z[i] = (i * i * 7) % 61; }); assert.ok(W.webData(o, { when }).sites[0].line.length > 40); // rough ground: the boundary follows it
  const none = W.webData(o, { context: false, when }); assert.equal(none.context, null); assert.equal(none.sources, undefined);
  assert.ok(Math.max(...D.volumes.flatMap(v => v.polys.flat(2).flat().map(Math.abs))) < 1000); // near 0,0, for the graphics card
});
test('overlaps are said', () => { const o = option(); assert.equal(W.webData(o, { when }).warn, ''); o.buildings[1].tiers[0].outline.points = rect(E + 10, N, 50, 18); o.buildings[1].tiers[0].courts = []; assert.match(W.webData(o, { when }).warn, /counted twice/); });
test('page: whatever is typed stays data', () => {
  const o = option(); o.name = '</script><script>alert(1)</script> $& $1'; o.buildings[0].name = '<img src=x onerror=alert(1)>';
  const page = fs.readFileSync(new URL('../web/page.html', import.meta.url), 'utf8'), three = fs.readFileSync(new URL('../lib/three.web.js', import.meta.url), 'utf8'), html = W.webPage(page, three, W.webData(o, { when }));
  assert.equal(html.split('</script>').length, 3); assert.ok(!html.includes('/*DATA*/null') && !html.includes('/*THREE*/'));
  const D = JSON.parse(html.match(/const D = (.*);\r?\n/)[1]); assert.equal(D.name, o.name);
  assert.ok(!/(src|href)="|https?:\/\/(?!schemas\.|www\.w3)/.test(page)); // nothing from the internet
});
test('choices: the PDF at first, and kept', () => { assert.equal(readPres(null).make, 'pdf'); const r = readPres({ make: 'web', context: false }); assert.deepEqual([r.make, r.context], ['web', false]); assert.equal(readPres({ make: 'x' }).make, 'pdf'); });
test('pages of the Model and the Sketch: only what is drawn, and lines in centimetres', () => {
  const o = option(), P = o.project; P.restricted = [{ secret: 1 }]; P.gone = [{ secret: 1 }]; P.pictures = [{ secret: 1 }]; o.notes = [{ secret: 1 }]; o.pres = { secret: 1 }; P.ground = 12;
  P.trees = [{ id: 't', p: [E, N], aod: 13, h: 8, r: 3, src: 'open' }, { id: 'u', p: [E - 200, N], aod: 13, h: 8, r: 3, src: 'open' }]; P.context = [{ id: 'a', points: rect(E - 50, N, 20, 10), base: 1, h: 9, src: 'forma' }];
  const D = K.viewData(o, { when, inside: q => q[0] > E - 100, step: 2, lines: [1] }); assert.ok(!JSON.stringify(D).includes('secret')); assert.equal(D.opt.project.trees.length, 1); assert.equal(D.opt.project.ground, 12); assert.equal(D.step, 2);
  const none = K.viewData(o, { when, context: false, lines: [1] }); assert.equal(none.opt.project.context, undefined); assert.equal(none.opt.project.trees, undefined); assert.deepEqual(none.lines, []);
  const u = { on: true, layers: [{ on: true }, { on: false }], segLayer: [0, 1, 0], segs: [E, N, E + 10.123, N + 5, E, N, E + 1, N, E - 900, N, E - 910, N] };
  const [l, ...more] = K.linesOf([u, { ...u, on: false }], q => q[0] > E - 100); assert.equal(more.length, 0); assert.equal(l.q.length, 4); near(l.o[0] + l.q[2] / 100, E + 10.123, 0.006); near(l.o[1] + l.q[3] / 100, N + 5, 0.006);
});
await (async () => { // the code inside the pages: all that pageview.js loads, as one plain script, and all of it kept for offline use
  const names = async f => Object.keys(await import(`../${f}`));
  const { files, script } = await K.gather('js/pageview.js', async f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), names), sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const window = {}, got = new Function('window', script.replace(/return kcaFiles\['js\/pageview\.js'\];/, 'return kcaFiles;') + '\nreturn window.kcaRun();')(window), real = {};
  for (const f of files) real[f] = Object.keys(await import(`../${f}`)).sort();
  test('pages of the Model and the Sketch: they carry all their code', () => {
    for (const f of ['js/view.js', 'js/mview.js', 'js/skview.js', 'lib/three.module.js']) assert.ok(files.includes(f), f);
    for (const f of files) assert.ok(sw.includes(`'${f}'`), `${f} is not in sw.js`);
    for (const [f, names] of Object.entries(real)) { assert.deepEqual(Object.keys(got[f]).sort(), names, f); for (const k of names) assert.notEqual(got[f][k], undefined, `${f} ${k}`); }
  });
  let loop = ''; try { await K.gather('a.js', async f => (f === 'a.js' ? "import { b } from './b.js';" : "import { a } from './a.js';"), async () => []); } catch (e) { loop = e.message; }
  test('pages of the Model and the Sketch: a loop of imports is said', () => assert.match(loop, /loop/));
})();
test('pages of the Model and the Sketch: the shell', () => {
  const shell = fs.readFileSync(new URL('../web/view.html', import.meta.url), 'utf8'), html = K.fillPage(shell, { title: '</title><script>$&', css: 'a{}', bar: '<i id="b"></i>', menus: '<i id="m"></i>', code: 'x = "</script><!--"', pack: 'QUJD', tex: {} });
  assert.ok(html.includes('<title>&#60;/title&#62;&#60;script&#62;$&#38;</title>') && html.includes('id="pack">QUJD<') && html.includes('<script>x = "\\x3c/script>\\x3c!--"</script>') && html.includes('id="b"') && html.includes('id="m"')); assert.ok(!/(src|href)="|https?:/.test(shell));
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'); for (const id of ['frame', 'mwoods', 'skbox', 'sunbar', 'toast', 'mplinth', 'mwood', 'skset', 'mframe', 'mpng']) assert.ok(index.includes(`id="${id}"`), id);
});
test('pages of the Model and the Sketch: the looks of this computer, with the whole view', () => { for (const k of ['kca-plinth', 'kca-model-woods', 'kca-sketch', 'kca-sun']) assert.ok(K.LOOK.test(k), k); assert.ok(!K.LOOK.test('kca-model-frame')); });
console.log(`${n} tests passed`);
