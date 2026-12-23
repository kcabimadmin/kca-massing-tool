// node test/pres.mjs   Presentation: what is picked, the heights, the framing of the views and plans, and a PDF of several pages
import assert from 'node:assert/strict';
import * as P from '../js/pres.js';
import * as M from '../js/model.js';
import { PdfPage, pdfFile } from '../js/pdf.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const E = 534000, N = 180000, rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const tower = () => { const base = M.newTier(rect(E, N, 40, 30), 4, 'residential'), top = M.newTier(rect(E, N, 20, 20), 8, 'residential', base.id); return { id: 'b', name: 'B01', base: 0, tiers: [base, top] }; };

test('choices: every page at first, anything odd in the file put right', () => {
  const d = P.readPres(null);
  assert.ok(Object.values(d.pages).every(Boolean)); assert.equal(d.cover.style, 'sketch'); assert.equal(d.subtitle, 'Massing option');
  const r = P.readPres({ title: 7, subtitle: '', pages: { areas: false }, cover: { view: 'V', style: 'toString' }, views: { a: { on: false, style: 'model' }, b: 3 }, sun: 'yes' });
  assert.deepEqual([r.title, r.subtitle, r.pages.areas, r.pages.uses, r.cover.style, r.sun], ['', '', false, true, 'sketch', false]);
  assert.deepEqual(r.views, { a: { on: false, style: 'model' } });
  assert.deepEqual(P.readPres(JSON.parse(JSON.stringify(r))), r);
});
test('views: the aerial only by default when none is saved; a new view has its page', () => {
  assert.deepEqual(P.viewRows({ views: [] }, P.readPres(null)).map(v => v.on), [true]);
  assert.deepEqual(P.viewRows({ views: [{ name: 'A' }, { name: 'constructor' }] }, P.readPres({ views: { A: { on: false } } })).map(v => v.on), [false, false, true]);
});
test('heights: a volume counts by its top storey, and the shares add up', () => {
  assert.deepEqual([1, 3, 4, 6, 7, 10, 11, 18, 19, 90].map(P.bandOf), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  const s = P.heightShares([tower()]); near(s[1], 4800 / 8000); near(s[3], 3200 / 8000); near(s.reduce((a, b) => a + b), 1); // 4 storeys, and 8 on top of them
});
test('ground floor: one storey, with its zones and the ground floor rate', () => {
  const b = tower(); b.tiers[0].groundZones = [{ id: 'z', type: 'drawn', points: rect(E, N, 10, 30), use: 'retail', from: 0, storeys: 2 }, { id: 'y', type: 'drawn', points: rect(E + 20, N, 10, 30), use: 'community', from: 1, storeys: 1 }];
  const f = P.groundFigures([b], M.defaultRules());
  near(f.byUse.retail.gea, 300); near(f.byUse.community.gea, 0); near(f.byUse.residential.gea, 900); near(f.byUse.residential.nia, 450);
});
test('aerial: everything in the picture, filling it one way, in perspective and axonometric', () => {
  const pts = [...rect(E, N, 300, 90).map(p => [...p, 0]), [E + 20, N + 20, 80]], az = -2.2, el = 0.5;
  for (const kind of ['persp', 'axo']) {
    const v = P.aerial(pts, 1.5, { kind, az, el, margin: 1.1 }), d = v.pos.map((x, i) => x - v.tgt[i]), L = Math.hypot(...d), f = d.map(x => -x / L), r = [f[1], -f[0], 0].map(x => x / Math.hypot(f[0], f[1]));
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    near(Math.asin(d[2] / L), el, 1e-6); assert.ok(u[2] > 0);
    const s = pts.map(p => { const w = p.map((x, i) => x - v.pos[i]), k = kind === 'axo' ? v.half : dot(w, f) * Math.tan(Math.PI / 9); return [dot(w, r) / k / 1.5, dot(w, u) / k]; });
    const most = Math.max(...s.flat().map(Math.abs)); assert.ok(most < 1 && most > 0.85, `${kind} ${most}`);
  }
});
test('plan: the largest scale at which it fits, also turned', () => {
  const s = P.fitPlan(rect(E, N, 280, 100), 290, 250); assert.equal(s.scale, 1250); near(s.c[0], E + 140); near(s.c[1], N + 50); // 1:966 with the margin is 1:1,043
  const a = Math.PI / 6, t = rect(0, 0, 280, 100).map(([x, y]) => [E + x * Math.cos(a) - y * Math.sin(a), N + x * Math.sin(a) + y * Math.cos(a)]);
  assert.equal(P.fitPlan(t, 290, 250, 30).scale, 1250);
});
test('table: each column as wide as its text, the room shared out; smaller text only when it does not fit', () => {
  const t = P.columns([10, 20, 30], 90); assert.deepEqual(t.x, [24, 59, 104]); assert.equal(t.k, 1); // 15 between them, from 14 to the full width
  assert.deepEqual(P.columns([10, 20], 392).x, [24, 66]); // never too far apart
  assert.equal(P.columns([200, 20], 392).w[0], 80); // a very long name is cut
  const n = P.columns([60, ...Array(20).fill(25)], 392); assert.ok(n.k < 1); assert.ok(Math.abs(n.x.at(-1) - 406) < 1e-9);
});
test('text: lines within a width', () => assert.deepEqual(P.wrap('aaa bbb ccc', 10, 40), ['aaa bbb', 'ccc']));
{
  const jpg = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), w: 1, h: 1 }, a = new PdfPage(420, 297), b = new PdfPage(420, 297);
  a.image(jpg, 10, 20, 100, 50); b.image(jpg, 0, 0, 420, 297); b.fillText('Two', 10, 10);
  assert.ok(a.out.join('\n').includes('283.46 0 0 141.73 28.35 643.46 cm /I0 Do')); // 10, 70 mm from the top: the bottom left corner
  const text = Buffer.from(await pdfFile([a, b], 'Two pages')).toString('latin1'), xref = Number(text.match(/startxref\n(\d+)/)[1]);
  const offs = [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1])); offs.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj`)));
  assert.ok(text.includes('/Count 2')); assert.equal(text.split('/DCTDecode').length, 2); // the same picture is written once
  n++; console.log('ok  PDF of several pages with a picture');
}
console.log(`${n} tests passed`);
