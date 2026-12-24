// Presentation (Max, 22/12/2026): the option as a PDF of A3 pages, after an earlier KCA review: cover, uses
// in 3D, heights in 3D, ground floor uses, a page for each saved 3D view, areas by building and the shadow study.
// The team ticks the pages. Plans, tables and text are vectors; the 3D is a picture, drawn by Sketch view (skview.js),
// Model view (mview.js) or the normal 3D. What is picked is kept in the option as opt.pres; the project name, client
// and job number are those of the sheet (opt.project). All made in the browser. It can also be a folder of interactive web pages: the 3D with the tables (web.js), and the Model and the Sketch (pack.js). Paper lengths in millimetres, y down.
import * as T from '../lib/three.module.js';
import { PdfPage, pdfFile, textWidth } from './pdf.js';
import { barLength, write } from './sheet.js';
import { figures, USES, useOf, activeDir, toRad, tierLevels, topStoreys, storeysOf, heightOf, netArea, zoneOn, overlaps, rateRows } from './model.js';
import { bySite, byName } from './site.js';
import { area } from './geom.js';
import { zip } from './zip.js';
import { webData, webPage } from './web.js';
import { VIEWS, viewData, viewPages, linesOf } from './pack.js';

const W = 420, H = 297, X0 = 14, X1 = 406, TOP = 31, END = 281, SIDE = 312; // A3 landscape; SIDE: where the column of figures starts
const PX = 4; // "pixels" of the view per paper millimetre, as in the sheet
const INK = '#111827', GREY = '#6b7280', RED = '#b91c1c', CREAM = '#f5f0e6'; // CREAM: the paper of Sketch view
const TAN = Math.tan(Math.PI / 9); // half the perspective's field of view, as in view.js
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }), num = v => nf.format(Math.round(v));
const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');

export const MAKES = { pdf: ['PDF of A3 pages', 'to print or to send for comments'], web: ['Interactive pages', 'the 3D with the tables, the Model and the Sketch, to turn in any browser: three files in one folder'] };
export const STYLES = { sketch: 'Sketch', model: 'Model', plain: 'Colours by use' };
// How a view is seen, in a few words, as Views and Presentation both write it: the camera, and Model or Sketch when it has one
export const tagOf = r => [r.kind === 'axo' ? 'Axo' : 'Persp', ...(r.style === 'plain' ? [] : [STYLES[r.style]])].join(' · ');
export const HOME = ''; // the view with no name: Home, or the whole scheme from the front left corner
export const PAGES = [
  ['uses', 'Uses', '3D with the main use as glass, so the uses inside show, and the key figures'],
  ['heights', 'Building heights', '3D coloured by number of storeys'],
  ['ground', 'Ground floor uses', 'plan and areas of L00'],
  ['views', '3D views', 'one page for each view ticked below'],
  ['areas', 'Areas by building', 'the table, with the homes'],
  ['shadows', 'Shadow study', '21 March, 21 June and 21 December at 09:00, 12:00 and 15:00'],
];
const SCALES = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 12500, 15000, 20000, 25000]; // more than the sheet's, to fill the page
const GLASS = 0.58; // how much the main use colours what is behind it on the Uses page
const mix = (a, b, k) => `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`; // two colours, k of the second
const pale = c => mix(c, '#ffffff', 0.15); // the glass itself: a little light, so the colours under it keep their hue
const PIXELS = { sketch: 4400, plain: 4096, model: 3300 }; // on the long side of a picture: 200 to 280 per inch
const SHOTS = 'kca-pres-pictures';

// What was picked, from a saved file or nothing: every page on, the views in Sketch
export function readPres(p) {
  const o = p && typeof p === 'object' ? p : {}, style = s => (Object.hasOwn(STYLES, s) ? s : 'sketch'), on = {};
  for (const [k] of PAGES) on[k] = o.pages?.[k] !== false;
  const views = {}; // by name: { on, style }
  if (o.views && typeof o.views === 'object') for (const [k, v] of Object.entries(o.views).slice(0, 200)) if (v && typeof v === 'object') Object.defineProperty(views, k.slice(0, 200), { value: { on: v.on !== false, style: style(v.style) }, enumerable: true, configurable: true, writable: true });
  return { make: o.make === 'web' ? 'web' : 'pdf', context: o.context !== false, title: str(o.title), subtitle: typeof o.subtitle === 'string' ? str(o.subtitle) : 'Massing option', cover: { view: str(o.cover?.view, 200), style: style(o.cover?.style) }, pages: on, views, main: o.main === true, notes: o.notes === true, sun: o.sun === true };
}
// The views on offer, in the order of their pages, which is the one in Views: Home, the saved views, the section lines. Each in the style saved with it (views.js); one saved with none, as was
// picked here once, or Sketch for a view and colours by use for a section. Home has its page only when nothing else is saved, unless it is ticked
export function viewRows(opt, P) {
  const saved = opt.views || [], own = (v, name = v.name, style) => ({ ...get(name, true, style), kind: v.kind || 'axo', ...(v.style ? { style: v.style } : {}) }), get = (n, on, style = 'sketch') => (Object.hasOwn(P.views, n) ? P.views[n] : { on, style });
  return [{ name: HOME, title: 'Aerial view', kind: opt.home?.kind || 'persp', ...get(HOME, !saved.length) }, ...saved.map(v => ({ name: v.name, title: v.name, ...own(v) })), ...(opt.project?.sections || []).map(s => ({ name: `section ${s.id}`, section: s.id, title: s.name, ...own(s, `section ${s.id}`, 'plain') }))]; // the section lines drawn in plan, each a page
}

// ---------- heights ----------
export const BANDS = [[1, 3, '#b9d6f7'], [4, 6, '#7fb2ec'], [7, 10, '#3f82d1'], [11, 18, '#1f559b'], [19, Infinity, '#0f2c57']];
export const bandOf = n => BANDS.findIndex(b => n <= b[1]);
export const bandName = ([a, b]) => (b === Infinity ? `${a} or more` : `${a}–${b}`);
// The share of the GEA in each band; a volume counts by its top storey, counted from the ground
export function heightShares(buildings) {
  const g = BANDS.map(() => 0);
  for (const b of buildings) { const top = topStoreys(b); for (const t of b.tiers) g[bandOf(top.get(t.id))] += netArea(t) * t.storeys; }
  const all = g.reduce((a, b) => a + b, 0) || 1;
  return g.map(v => v / all);
}
// The figures of the ground floor (L00) alone
export const groundFigures = (buildings, rules) => figures(buildings.map(b => ({ ...b, tiers: b.tiers.filter(t => !t.on).map(t => ({ ...t, storeys: 1, groundZones: (t.groundZones || []).filter(z => zoneOn(t, z, 0)) })) })), rules);

// ---------- where to look from ----------
// The whole scheme in a picture of a width to height ratio, seen from an angle: az, where the camera is (radians from
// east), and el, how high. A view like the saved ones
export function aerial(pts, ratio, { kind = 'persp', az, el, margin = 1.08 }) {
  const f = [-Math.cos(az) * Math.cos(el), -Math.sin(az) * Math.cos(el), -Math.sin(el)], r = [-Math.sin(az), Math.cos(az), 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lo = [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(p => p[i])));
  let c = lo.map((v, i) => (v + hi[i]) / 2), d = 10, half = 10;
  for (let n = 0; n < 12; n++) { // nearer or further, then the middle of what is seen to the middle of the picture
    const q = pts.map(p => { const v = p.map((x, i) => x - c[i]); return [dot(v, r), dot(v, u), dot(v, f)]; });
    let s;
    if (kind === 'axo') { half = Math.max(...q.map(([x, y]) => Math.max(Math.abs(y), Math.abs(x) / ratio))) * margin; s = q; }
    else { d = Math.max(1, ...q.map(([x, y, z]) => Math.max(Math.abs(y), Math.abs(x) / ratio) * margin / TAN - z)); s = q.map(([x, y, z]) => [x / (d + z), y / (d + z)]); }
    const k = kind === 'axo' ? 1 : d, mx = (Math.min(...s.map(v => v[0])) + Math.max(...s.map(v => v[0]))) / 2 * k, my = (Math.min(...s.map(v => v[1])) + Math.max(...s.map(v => v[1]))) / 2 * k;
    c = c.map((v, i) => v + r[i] * mx + u[i] * my);
  }
  if (kind === 'axo') d = 8000; else half = d * TAN;
  return { kind, pos: c.map((v, i) => v - f[i] * d), tgt: c, half, zoom: 1 };
}
// The largest scale of the list at which the points fit in w x h mm, and the centre of the plan. rot in degrees
export function fitPlan(pts, w, h, rot = 0, margin = 1.08) {
  const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), us = pts.map(p => p[0] * c + p[1] * s), vs = pts.map(p => -p[0] * s + p[1] * c);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), need = Math.max((u1 - u0) * 1000 / w, (v1 - v0) * 1000 / h, 1) * margin, u = (u0 + u1) / 2, v = (v0 + v1) / 2;
  return { scale: SCALES.find(q => q >= need) ?? Math.ceil(need / 1000) * 1000, c: [u * c - v * s, u * s + v * c], rot };
}

// ---------- on the paper ----------
export function wrap(s, size, w, bold = false) {
  const out = []; let line = '';
  for (const word of s.split(' ')) { const t = line ? `${line} ${word}` : word; if (line && textWidth(t, size, bold) > w) { out.push(line); line = word; } else line = t; }
  return line ? [...out, line] : out;
}
// The columns of a table, each as wide as its longest text and the spare room shared out between them: { k, x, w }.
// need: the width of each, the first at most 80; x: where each one ends (the first starts at X0); k: how much smaller the text goes when they do not fit
export function columns(need, room, least = 5, most = 22) {
  const n = need.map((v, i) => (i ? v : Math.min(v, 80))), gaps = n.length - 1, sum = n.reduce((a, b) => a + b, 0), k = Math.min(1, (room - least * gaps) / sum);
  const gap = Math.min(most, (room - sum * k) / gaps), w = n.map(v => v * k); let x = X0;
  return { k, w, x: w.map((v, i) => (x += v + (i ? gap : 0))) };
}
const para = (g, s, x, y, size, w, o = {}) => { for (const l of wrap(s, size, w, o.bold)) { write(g, l, x, y, size, o); y += size * 1.4; } return y; };
const rule = (g, x0, x1, y, w = 0.18, c = '#9ca3af') => { g.setLineDash([]); g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); };
const swatch = (g, x, y, c, s = 3.6) => { g.fillStyle = c; g.fillRect(x, y - s + 0.5, s, s); };

export function makePres(ctx) {
  const { view } = ctx, opt = () => ctx.opt();
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let stop = false, working = false;

  // ---------- the dialog ----------
  const f = { title: el('input', { maxLength: 120 }), subtitle: el('input', { maxLength: 120 }), project: el('input', { maxLength: 120 }), client: el('input', { maxLength: 120 }), job: el('input', { maxLength: 40 }) };
  const styles = v => { const s = el('select', { ariaLabel: 'Style of the picture' }, ...Object.entries(STYLES).map(([k, t]) => new Option(t, k))); s.value = v; return s; };
  const box = (on = false) => el('input', { type: 'checkbox', checked: on });
  const coverView = el('select', { ariaLabel: 'View on the cover' }), coverStyle = styles('sketch'), ticks = Object.fromEntries(PAGES.map(([k]) => [k, box()])), rows = el('div', { className: 'pviews' });
  const main = el('select', {}, new Option('North up', ''), new Option('Along the direction in use', '1')), notes = box(), sun = box(), sunText = el('small'), shots = box(localStorage.getItem(SHOTS) === '1');
  const go = el('button', { type: 'button', className: 'main', textContent: 'Export PDF' }), cancel = el('button', { type: 'button', textContent: 'Cancel' }), bar = el('progress', { max: 1, value: 0 }), said = el('span'), work = el('p', { className: 'pwork', hidden: true, role: 'status' }, bar, said);
  const makes = Object.fromEntries(Object.keys(MAKES).map(k => [k, el('input', { type: 'radio', name: 'pmake', value: k })])), context = box(), kind = () => (makes.web.checked ? 'web' : 'pdf');
  const pdfOnly = e => { e.classList.add('ponly'); return e; }, webOnly = e => { e.classList.add('wonly'); return e; };
  const field = (t, i) => el('label', {}, t, i), way = (i, t, s) => el('label', { className: 'way' }, i, el('span', {}, t, ' ', typeof s === 'string' ? el('small', { textContent: s }) : s));
  const all = el('div', {},
    el('p', { className: 'note', textContent: 'Made from this option as it is now. What you pick here is kept with the option.' }),
    el('fieldset', {}, el('legend', { textContent: 'Export as' }), ...Object.entries(MAKES).map(([k, [t, s]]) => way(makes[k], t, s))),
    el('fieldset', {}, el('legend', { textContent: 'Titles' }), ...[field('Title', f.title), field('Subtitle', f.subtitle)].map(pdfOnly), field('Project', f.project), field('Client', f.client), field('Job number', f.job), pdfOnly(field('Cover picture', el('span', { className: 'pair' }, coverView, coverStyle)))),
    webOnly(el('fieldset', {}, el('legend', { textContent: 'Interactive pages' }), way(context, 'Context', 'terrain, neighbouring buildings and trees, within the model extent; the lines of the underlays too in the Model and the Sketch'),
      el('p', { className: 'note', textContent: 'Tables: areas by use, by building, uses by building and, with several, by site. A click on a volume picks out its row, and the other way round; the tables also download as Excel. The Model and the Sketch have their Materials and Style menus, the sun and Export PNG, and start as they are set on this computer. Saved 3D views and sections come with them. Anyone with the files has the areas and the massing, so send them as you would a drawing.' }))),
    pdfOnly(el('fieldset', {}, el('legend', { textContent: 'Pages' }), ...PAGES.map(([k, t, s]) => way(ticks[k], t, s)))),
    pdfOnly(el('fieldset', { className: 'pv' }, el('legend', { textContent: '3D views' }), rows, el('p', { className: 'note', textContent: 'The camera, the style and the order are the ones in Views: change them there. To add a page, turn the 3D to the view you want and pick Views › Save this view, or draw a section in plan. Sketch and Model use the style and materials set in their own bars. Model takes longer.' }))),
    pdfOnly(el('fieldset', {}, el('legend', { textContent: 'Drawings' }), field('Plans', main), way(notes, 'Dimensions and notes on the plans', ''), way(sun, 'Shadows in Sketch and Colours by use', sunText))),
    pdfOnly(way(shots, 'Also save the pictures', 'in a folder with the PDF, for InDesign or a board')));
  const dlg = el('dialog', { id: 'dpres' }, el('form', { method: 'dialog' }, el('h2', { textContent: 'Presentation' }), all, work, el('menu', {}, cancel, go)));
  document.body.append(dlg);
  dlg.querySelector('form').onsubmit = e => { e.preventDefault(); if (!working) go.click(); };
  const pv = all.querySelector('.pv'), dim = () => { pv.hidden = !ticks.views.checked; };
  const label = () => { const w = kind() === 'web'; dlg.classList.toggle('web', w); go.textContent = w ? window.showDirectoryPicker ? 'Choose a folder and export' : 'Export pages' : shots.checked && window.showDirectoryPicker ? 'Choose a folder and export' : 'Export PDF'; };
  coverView.onchange = () => { coverStyle.value = lines.find(l => l.name === coverView.value).style; }; // the cover starts with the view's own style
  ticks.views.onchange = dim; for (const i of Object.values(makes)) i.onchange = label;
  let lines = []; // the rows of the views: { name, tick, style }

  function open() {
    const o = opt();
    if (!o.buildings.length) return ctx.toast('There is nothing to present yet: draw a building first.');
    const P = readPres(o.pres), p = o.project, list = viewRows(o, P), s = ctx.sunNow();
    f.title.value = P.title; f.title.placeholder = o.name; f.subtitle.value = P.subtitle; f.project.value = str(p.name); f.client.value = str(p.client); f.job.value = str(p.job);
    coverView.replaceChildren(...list.map(v => new Option(v.title, v.name))); coverView.value = list.some(v => v.name === P.cover.view) ? P.cover.view : HOME; coverStyle.value = P.cover.style;
    for (const [k] of PAGES) ticks[k].checked = P.pages[k];
    ticks.shadows.disabled = !ctx.sunAt(3, 21, 12); if (ticks.shadows.disabled) ticks.shadows.checked = false;
    ticks.shadows.parentElement.title = ticks.shadows.disabled ? 'Set the project location in Settings first' : '';
    lines = list.map(v => ({ name: v.name, tick: box(v.on), style: v.style, title: v.title, tag: tagOf(v) }));
    rows.replaceChildren(...lines.map(l => el('div', { className: 'row' }, el('label', { title: l.title }, l.tick, el('span', { textContent: l.title })), el('small', { textContent: l.tag }))));
    main.value = P.main ? '1' : ''; notes.checked = P.notes; sun.checked = P.sun && !!s; sun.disabled = !s;
    sunText.textContent = s ? `${s.text}, as set in Sun` : 'set the project location in Settings first';
    makes[P.make].checked = true; context.checked = P.context;
    label(); dim(); dlg.showModal();
  }
  shots.onchange = () => { localStorage.setItem(SHOTS, shots.checked ? '1' : '0'); label(); };
  cancel.onclick = () => { if (working) { stop = true; said.textContent = 'Stopping…'; } else dlg.close(); };
  dlg.addEventListener('cancel', e => { if (working) { e.preventDefault(); stop = true; } });
  ctx.button.onclick = () => { ctx.button.blur(); open(); };

  // Keeps what was picked; one step of undo, and only when something changed
  function keep() {
    const o = opt(), was = readPres(o.pres), views = {};
    for (const l of lines) Object.defineProperty(views, l.name, { value: { on: l.tick.checked, style: l.style }, enumerable: true });
    const P = readPres({ make: kind(), context: context.checked, title: f.title.value.trim(), subtitle: f.subtitle.value.trim(), cover: { view: coverView.value, style: coverStyle.value }, pages: Object.fromEntries(PAGES.map(([k]) => [k, ticks[k].disabled ? was.pages[k] : ticks[k].checked])), views, main: !!main.value, notes: notes.checked, sun: sun.disabled ? was.sun : sun.checked });
    const p = { name: f.project.value.trim(), client: f.client.value.trim(), job: f.job.value.trim() }, q = { name: str(o.project.name), client: str(o.project.client), job: str(o.project.job) };
    if (JSON.stringify([P, p]) !== JSON.stringify([o.pres ?? null, q])) ctx.change(() => { opt().pres = P; Object.assign(opt().project, p); });
    return { ...P, pages: Object.fromEntries(PAGES.map(([k]) => [k, ticks[k].checked])), sun: sun.checked };
  }

  // ---------- pictures ----------
  const jpeg = async c => { const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92)); if (!b) throw new Error('the picture is too large for this browser'); return { data: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height }; };
  // The normal 3D, on a canvas: the view's own scene drawn larger
  // clear: a use (the main one) drawn as glass, so that the other uses inside and under it show. Two pictures are laid one over
  // the other, without its volumes and with them, so only the nearest glass is seen: several would mix the colours.
  function plain(w, h, tint, clear) {
    const { r, scene } = view, bg = scene.background, m = Math.min(1, r.capabilities.maxTextureSize / Math.max(w, h)), c = el('canvas', { width: Math.round(w * m), height: Math.round(h * m) }), g = c.getContext('2d');
    view.tint = tint; scene.background = new T.Color('#ffffff');
    try {
      view.build3d(); view.syncDrape(); view.masses.visible = true;
      r.setPixelRatio(1); r.setSize(c.width, c.height, false);
      view.aimSun(); view.crop?.clip(); if (view.crop) view.crop.frame.visible = false; // the cut faces of a saved section box, without its blue lines
      const take = () => { r.render(scene, view.cam); g.drawImage(r.domElement, 0, 0); }; // drawn at once: the browser clears it afterwards
      if (clear) {
        const main = new Set(opt().buildings.flatMap(b => b.tiers.filter(t => t.use === clear).map(t => t.id))), all = view.masses.children;
        for (const o of all) if (o.userData.edges) { o.material.color.set(INK); o.material.opacity = 0.7; }
        const own = all.filter(o => main.has(o.userData.tier || o.userData.edges));
        for (const o of own) o.visible = false;
        take();
        for (const o of own) { o.visible = true; if (o.isMesh) o.material.color.set(pale(useOf(clear).colour)); }
        g.globalAlpha = GLASS;
      }
      take();
    } finally { g.globalAlpha = 1; scene.background = bg; delete view.tint; }
    return c;
  }
  // Points the camera at a view for a picture of w x h mm. wide: a saved view keeps all that is seen on this screen
  function aim(v, w, h, wide) {
    view.w = w * PX; view.h = h * PX;
    view.persp.zoom = 1;
    view.setView(v);
    if (wide && w / h < wide) view.cam.zoom *= w / h / wide;
    view.lens(); view.cam.updateMatrixWorld();
  }
  const corners = () => { // of the scheme, with the sites that have buildings
    const o = opt(), pts = o.buildings.flatMap(b => { const lv = tierLevels(b, o.project.rules); return b.tiers.flatMap(t => t.outline.points.flatMap(q => [[...q, lv.get(t.id).from], [...q, lv.get(t.id).to]])); });
    for (const { site, buildings } of bySite(o.buildings, o.project.sites || []).per) if (buildings.length) pts.push(...site.points.map(q => [...q, 0]));
    return pts;
  };
  const front = () => toRad(activeDir(opt().project)) - Math.PI * 3 / 4; // from the front left corner, as Home
  function lookOf(name, ratio) {
    const o = opt(), sec = (o.project.sections || []).find(s => name === `section ${s.id}`);
    if (sec) return { v: ctx.sectionLook(sec.id, ratio), saved: !!sec.cam };
    const v = name === HOME ? o.home : (o.views || []).find(x => x.name === name);
    return v ? { v, saved: true } : { v: aerial(corners(), ratio, { az: front(), el: 0.52 }), saved: false };
  }

  // ---------- the pages ----------
  function sheetOf(P, title, n, of, o = {}) {
    const g = new PdfPage(W, H), q = opt(), name = str(q.project.name);
    if (o.back) { g.fillStyle = o.back; g.fillRect(0, 0, W, H); }
    write(g, [name, q.name].filter(Boolean).join(' · '), X0, 13, 3.3, { bold: true, w: 330 });
    write(g, title, X0, 23, 7, { bold: true, w: 380 });
    write(g, `${n} / ${of}`, X1, 13, 2.8, { align: 'right', colour: GREY });
    write(g, [name, q.name, P.date, 'Early-stage massing study: areas and homes are estimates', o.foot].filter(Boolean).join(' · '), X0, 290, 2.4, { colour: GREY, w: X1 - X0 });
    return g;
  }
  // A plan in a frame, with its north arrow and scale bar. draw: what is drawn in place of the usual (names on the view)
  function planIn(g, P, [x, y, w, h], s, o = {}) {
    const own = Object.keys(o.draw || {}), marks = () => (o.bare ? ctx.siteLine() : ctx.marks(P.notes && !o.clean, !o.clean && P.pages.views && viewRows(opt(), P).some(r => r.section && r.on)));
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.beginPath();
    g.transform(1 / PX, 0, 0, 1 / PX, x, y);
    view.studySun = o.sun ?? null; Object.assign(view, o.draw);
    try { ctx.plan(g, s, { W: w, H: h }, marks); } finally { delete view.studySun; for (const k of own) delete view[k]; }
    g.restore();
    g.setLineDash([]); g.globalAlpha = 1;
    if (o.bare) return;
    const len = barLength(s.scale), l = len * 1000 / s.scale, by = y + h - 7, a = s.rot * Math.PI / 180, nx = Math.sin(a), ny = -Math.cos(a), cx = x + 10, cy = by - 14, r = 5.5;
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x, by - 24, Math.max(l + 34, 40), 31);
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#fff' : INK; g.fillRect(x + 4 + l * i / 4, by, l / 4, 1.6); }
    g.strokeStyle = INK; g.lineWidth = 0.2; g.strokeRect(x + 4, by, l, 1.6);
    write(g, '0', x + 4, by + 5, 2.5, { align: 'center' }); write(g, `${num(len)} m`, x + 4 + l, by + 5, 2.5, { align: 'center' });
    write(g, `1:${nf.format(s.scale)} @ A3`, x + 4 + l + 8, by + 1.6, 2.8, { bold: true });
    g.lineWidth = 0.3; g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.stroke();
    g.beginPath(); g.moveTo(cx + nx * r * 0.85, cy + ny * r * 0.85); g.lineTo(cx - ny * r * 0.3, cy + nx * r * 0.3); g.lineTo(cx - nx * r * 0.6, cy - ny * r * 0.6); g.lineTo(cx + ny * r * 0.3, cy - nx * r * 0.3); g.closePath(); g.fillStyle = INK; g.fill();
    write(g, 'N', cx + nx * (r + 2.4), cy + ny * (r + 2.4) + 0.9, 2.6, { align: 'center', bold: true });
  }
  // A volume in plan with the uses of one of its storeys, over whatever is under it. (The plan on the screen shows the ground floor.)
  function paint(t, storey, strength, line) {
    const c = view.g, fill = (colour, k) => { c.fillStyle = '#fff'; c.globalAlpha = 1; c.fill('evenodd'); c.fillStyle = colour; c.globalAlpha = k; c.fill('evenodd'); c.globalAlpha = 1; };
    view.trace(t.outline.points, true); view.holes(t); fill(useOf(t.use).colour, strength);
    for (const { use, pieces } of view.zones(t, storey)?.parts || []) for (const q of pieces) { view.trace(q, true); fill(useOf(use).colour, strength); }
    view.trace(t.outline.points, true); view.holes(t); c.strokeStyle = line; c.lineWidth = 1; c.stroke();
  }
  // Text over a picture just made, by its camera
  function over(g, fr, draw) {
    g.save(); g.beginPath(); g.rect(...fr); g.clip(); g.beginPath(); g.transform(1 / PX, 0, 0, 1 / PX, fr[0], fr[1]);
    const was = view.g; view.g = g; try { draw(); } finally { view.g = was; }
    g.restore();
  }
  function names3d() { // the name of each building over its highest volume; one that would fall on another goes above it
    const o = view.o, put = [];
    view.cam.updateMatrixWorld();
    const all = opt().buildings.map(b => {
      const lv = tierLevels(b, opt().project.rules), t = b.tiers.reduce((m, q) => (lv.get(q.id).to > lv.get(m.id).to ? q : m)), q = view.place(b, t), v = new T.Vector3(q[0] - o[0], q[1] - o[1], lv.get(t.id).to).project(view.cam);
      return { name: b.name, x: (v.x + 1) / 2 * view.w, y: (1 - v.y) / 2 * view.h - 10, w: b.name.length * 8 + 6 };
    }).sort((a, b) => b.y - a.y);
    for (const a of all) {
      for (let hit; (hit = put.find(b => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < 14));) a.y = hit.y - 14.5;
      put.push(a); view.text(a.name, a.x, a.y, { bold: true, size: 12 });
    }
  }
  const fromAbove = b => { for (const t of b.tiers) paint(t, t.storeys - 1, 0.5, INK); }; // each volume with the uses of its top storey, the lower ones first
  const planPts = () => { const o = opt(); return [...o.buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points)), ...(o.project.sites || []).flatMap(s => s.points)]; };
  const turnOf = P => { if (!P.main) return 0; let a = activeDir(opt().project).a % 180; if (a > 90) a -= 180; return a; };
  const head = (g, t, y) => { write(g, t, SIDE, y, 2.7, { bold: true, colour: GREY }); rule(g, SIDE, X1, y + 1.6); return y + 7; };
  const pair = (g, a, b, y, o = {}) => { write(g, a, SIDE + (o.dot ? 6 : 0), y, 3.1, { bold: o.bold, w: 58 }); write(g, b, X1, y, 3.1, { align: 'right', bold: o.bold }); if (o.dot) swatch(g, SIDE, y, o.dot); return y + 5.4; };
  function keyFigures(g, y, F) {
    const o = opt(), sites = o.project.sites || [], sa = sites.reduce((s, q) => s + area(q.points), 0);
    y = head(g, 'KEY FIGURES (ESTIMATE)', y);
    for (const h of F.homes) y = pair(g, `Homes at ${nf.format(h.m2)} m² NIA`, num(h.n), y, { bold: true });
    for (const [k, t] of [['gea', 'Total GEA'], ['gia', 'Total GIA'], ['nia', 'Total NIA']]) y = pair(g, t, `${num(F.total[k])} m²`, y);
    if (F.byUse.parking.gea) y = pair(g, 'Parking GEA, not in the total', `${num(F.byUse.parking.gea)} m²`, y);
    y = pair(g, 'Footprint', `${num(F.footprint)} m²`, y);
    if (sa) { y = pair(g, sites.length > 1 ? `Site area, ${sites.length} sites` : 'Site area', `${num(sa)} m²`, y); y = pair(g, 'Site coverage', `${Math.round(F.footprint / sa * 100)}%`, y); y = pair(g, 'Plot ratio (GEA ÷ site)', (F.total.gea / sa).toFixed(2), y); }
    return y;
  }
  function assumptions(g, y) { // as large as the figures: the percentages are part of them
    y = head(g, 'HOW THE AREAS AND HOMES ARE WORKED OUT', y);
    for (const [a, b] of rateRows(opt().project.rules)) y = pair(g, a, b, y);
    return y;
  }
  function warn(g, y) { // areas counted twice have to be said
    const n = overlaps(opt().buildings).length;
    return n ? para(g, `${n === 1 ? 'Two buildings overlap' : `${n} pairs of buildings overlap`}: that area is counted twice.`, SIDE, y + 2, 2.8, X1 - SIDE, { colour: RED, bold: true }) : y;
  }

  // [title, how many pages, (first page number, number of pages) => [PdfPage]] in order
  function contents(P, shot) {
    const o = opt(), rules = o.project.rules, F = figures(o.buildings, rules), out = [], full = [X0, TOP, X1 - X0, END - TOP], left = [X0, TOP, SIDE - 8 - X0, END - TOP];
    const add = (title, f, n = 1) => out.push({ title, f, n });
    const picture = async (g, name, v, style, [x, y, w, h], wide, tint, clear) => { const j = await shot(name, v, style, w, h, wide, tint, clear); g.image(j, x, y, w, h); };

    add('Cover', async () => {
      const g = new PdfPage(W, H), fr = [X0, 60, X1 - X0, 220], q = o.project, { v, saved } = lookOf(P.cover.view, fr[2] / fr[3]);
      if (P.cover.style === 'sketch') { g.fillStyle = CREAM; g.fillRect(0, 0, W, H); }
      write(g, str(q.name), X0, 22, 4.6, { bold: true, w: 390 });
      write(g, P.title || o.name, X0, 38, 13, { bold: true, w: 390 });
      write(g, [P.subtitle, P.date].filter(Boolean).join(' · '), X0, 48, 4.4, { colour: GREY, w: 390 });
      await picture(g, 'Cover', v, P.cover.style, fr, saved && P.wide);
      write(g, [str(q.client) && `Client: ${str(q.client)}`, str(q.job) && `Job no. ${str(q.job)}`, 'Early-stage massing study: areas and homes are estimates'].filter(Boolean).join(' · '), X0, 290, 2.6, { colour: GREY, w: 330 });
      write(g, 'KCA', X1, 290, 5, { align: 'right', bold: true });
      return [g];
    });
    if (P.pages.uses) add('Uses', async (n, of) => {
      const g = sheetOf(P, 'Uses', n, of, { foot: 'not to scale' }), v = aerial(corners(), left[2] / left[3], { az: front(), el: 0.6 });
      const uses = USES.filter(u => F.byUse[u.id].gea > 0.5), main = uses.length > 1 ? uses.reduce((m, u) => (F.byUse[u.id].gea > F.byUse[m.id].gea ? u : m)) : null;
      await picture(g, 'Uses', v, 'plain', left, 0, null, main?.id);
      over(g, left, names3d);
      let y = head(g, 'USES, GEA OF ALL STOREYS', TOP + 4);
      for (const u of uses) y = pair(g, u.name, `${num(F.byUse[u.id].gea)} m²`, y, { dot: u === main ? mix('#ffffff', pale(u.colour), GLASS) : u.colour });
      if (main) y = para(g, `${main.name}, the main use, is drawn as glass: the other uses show inside and under it, on the storeys they take.`, SIDE, y + 1, 3.1, X1 - SIDE);
      y = warn(g, keyFigures(g, y + 6, F));
      assumptions(g, y + 6);
      return [g];
    });
    if (P.pages.heights) add('Building heights', async (n, of) => {
      const g = sheetOf(P, 'Building heights', n, of), v = aerial(corners(), left[2] / left[3], { kind: 'axo', az: front(), el: 0.72 });
      await picture(g, 'Heights', v, 'plain', left, 0, (b, t) => BANDS[bandOf(topStoreys(b).get(t.id))][2]);
      over(g, left, () => view.labels3d());
      let y = head(g, 'STOREYS, SHARE OF GEA', TOP + 4);
      heightShares(o.buildings).forEach((q, i) => {
        swatch(g, SIDE, y, BANDS[i][2]); write(g, bandName(BANDS[i]), SIDE + 6, y, 3.1);
        g.fillStyle = BANDS[i][2]; g.fillRect(SIDE + 30, y - 2.7, 48 * q, 2.7); write(g, `${Math.round(q * 100)}%`, X1, y, 3.1, { align: 'right' }); y += 5.4;
      });
      const hs = o.buildings.map(b => ({ b, h: heightOf(b, rules), s: storeysOf(b) })), top = hs.reduce((a, q) => (q.h > a.h ? q : a));
      y = head(g, 'KEY POINTS', y + 6);
      y = pair(g, 'Buildings', String(hs.length), y);
      y = pair(g, 'Tallest', `${top.b.name}, ${top.s} storeys, ${top.h.toFixed(1)} m`, y);
      const res = o.buildings.filter(b => b.tiers.some(t => t.use === 'residential')).length; if (res && res < hs.length) y = pair(g, 'With homes', String(res), y);
      y = assumptions(g, warn(g, keyFigures(g, y + 6, F)) + 6);
      const fh = rules.floorHeights;
      para(g, `Each volume takes the colour of its top storey, counted from the ground. Heights are above the base of the building, with a ground floor of ${fh.ground} m and ${fh.typical} m for the rest unless a volume has its own. Axonometric, not to scale.`, SIDE, y + 6, 3.1, X1 - SIDE);
      return [g];
    });
    if (P.pages.ground) add('Ground floor uses (L00)', (n, of) => {
      const g = sheetOf(P, 'Ground floor uses (L00)', n, of), s = fitPlan(planPts(), left[2], left[3], turnOf(P)), G = groundFigures(o.buildings, rules), none = () => {};
      const building = b => { for (const t of b.tiers) if (!t.on) paint(t, 0, 1, INK); };
      const names = b => { for (const t of b.tiers) if (!t.on && Math.max(...t.outline.points.map(q => q[0])) - Math.min(...t.outline.points.map(q => q[0])) > 26 / view.s) { view.text(b.name, ...view.toScreen(view.place({ tiers: [t] }, t)), { bold: true, size: 12 }); break; } };
      planIn(g, P, left, s, { clean: true, draw: { building, names, auras2d: none, gaps: none, clashes: none } });
      let y = head(g, 'GROUND FLOOR (L00) BY USE, m²', TOP + 4);
      const c1 = X1 - 30, c2 = X1 - 15, line = (a, b, c, d, q = {}) => { write(g, a, SIDE + (q.dot ? 6 : 0), y, 3, { bold: q.bold, colour: q.colour, w: 40 }); write(g, b, c1, y, 3, { align: 'right', bold: q.bold, colour: q.colour }); write(g, c, c2, y, 3, { align: 'right', bold: q.bold, colour: q.colour }); write(g, d, X1, y, 3, { align: 'right', bold: q.bold, colour: q.colour }); if (q.dot) swatch(g, SIDE, y, q.dot); y += 5.4; };
      line('', 'GEA', 'GIA', 'NIA', { colour: GREY });
      for (const u of USES) { const a = G.byUse[u.id]; if (a.gea > 0.5) line(u.name, num(a.gea), num(a.gia), u.excluded ? '–' : num(a.nia), { dot: u.colour }); }
      rule(g, SIDE, X1, y - 4.2); line('Total', num(G.total.gea), num(G.total.gia), num(G.total.nia), { bold: true });
      if (G.byUse.parking.gea) y = para(g, 'Parking is not in the total.', SIDE, y, 3.1, X1 - SIDE);
      y = warn(g, y);
      assumptions(g, y + 6);
      return [g];
    });
    if (P.pages.views) for (const r of viewRows(o, P)) if (r.on) add(r.title, async (n, of) => {
      const g = sheetOf(P, r.title, n, of, { back: r.style === 'sketch' ? CREAM : null, foot: 'not to scale' }), { v, saved } = lookOf(r.name, full[2] / full[3]);
      await picture(g, r.title, v, r.style, full, saved && P.wide);
      return [g];
    });
    if (P.pages.areas) {
      const uses = USES.filter(u => F.byUse[u.id].gea > 0.5), sites = o.project.sites || [], per = sites.length > 1 ? bySite(o.buildings, sites) : null;
      const cells = (name, st, h, q) => [name, st, h, num(q.footprint), ...uses.map(u => (q.byUse[u.id].gea > 0.5 ? num(q.byUse[u.id].gea) : '–')), num(q.total.gea), num(q.total.gia), num(q.total.nia), ...q.homes.map(v => num(v.n))];
      const list = byName(o.buildings).map(b => ({ c: cells(b.name, String(storeysOf(b)), heightOf(b, rules).toFixed(1), figures([b], rules)) }));
      list.push({ c: cells('Total', '', '', F), bold: true });
      if (per) {
        for (const { site, buildings } of per.per) list.push({ c: cells(site.name, '', '', figures(buildings, rules)), top: site === per.per[0].site });
        if (per.none.length) list.push({ c: cells('In no site', '', '', figures(per.none, rules)) });
      }
      // the headings take one line: what a group of columns shares, its unit too, is said once above it
      const cols = [['Building'], ['Storeys'], ['Height, m'], ['Footprint, m²'], ...uses.map(u => [u.name, 'GEA by use, m²', u.colour]), ...['GEA', 'GIA', 'NIA'].map(t => [t, 'Total, m²']), ...F.homes.map(h => [`${nf.format(h.m2)} m²`, 'Homes at'])];
      const HS = 2.7, CS = 2.9, need = cols.map(([t, , dot], i) => Math.max(textWidth(t, HS, true) + (dot ? 4 : 0), ...list.map(r => textWidth(r.c[i], CS, r.bold || !i)))), { k: fit, x: xs, w: ws } = columns(need, X1 - X0), x = xs.at(-1);
      const groups = [...new Set(cols.map(c => c[1]).filter(Boolean))].map(t => { const a = cols.findIndex(c => c[1] === t), b = cols.findLastIndex(c => c[1] === t); return { t, a: Math.min(xs[a] - ws[a], xs[b] - textWidth(t, HS * fit, true)), b: xs[b] }; });
      const room = 37, parts = []; for (let i = 0; i < list.length; i += room) parts.push(list.slice(i, i + room));
      add('Areas by building', (n, of) => parts.map((part, k) => {
        const g = sheetOf(P, `Areas by building${parts.length > 1 ? `, ${k + 1} of ${parts.length}` : ''}`, n + k, of), top = TOP - 2;
        for (const q of groups) { write(g, q.t, q.a, top + 9.5, HS * fit, { bold: true, colour: GREY }); rule(g, q.a, q.b, top + 11.2, 0.1, '#9ca3af'); }
        cols.forEach(([t, , dot], i) => { const s = HS * fit; write(g, t, i ? xs[i] : X0, top + 15, s, { align: i ? 'right' : 'left', bold: true, colour: GREY }); if (dot) swatch(g, xs[i] - textWidth(t, s, true) - 4 * fit, top + 14.9, dot, 2.8 * fit); });
        let y = top + 19.5; rule(g, X0, x, y - 2, 0.3, INK); y += 3;
        for (const r of part) {
          if (r.bold || r.top) rule(g, X0, x, y - 3.7, 0.3, INK);
          r.c.forEach((v, i) => write(g, v, i ? xs[i] : X0, y, CS * fit, { align: i ? 'right' : 'left', bold: r.bold || !i, w: i ? undefined : ws[0] + 0.1 }));
          y += 5; if (!r.bold) rule(g, X0, x, y - 3.7, 0.1, '#d1d5db');
        }
        if (k === parts.length - 1) { const m = overlaps(o.buildings).length; y = para(g, `${rateRows(rules).map(r => r.join(': ')).join('.  ')}.` + (uses.some(u => u.excluded) ? ` ${uses.filter(u => u.excluded).map(u => u.name).join(', ')}: not in the totals.` : '') + (per ? ' Each building counts in the site under most of its footprint.' : '') + (m ? ` ${m === 1 ? 'Two buildings overlap' : `${m} pairs of buildings overlap`}: that area is counted twice.` : ''), X0, y + 5, 3.1, X1 - X0, { colour: m ? RED : INK }); }
        return g;
      }), parts.length);
    }
    if (P.pages.shadows && ctx.sunAt(3, 21, 12)) add('Shadow study', (n, of) => {
      const g = sheetOf(P, 'Shadow study', n, of), cw = (X1 - X0) / 3, ch = (END - TOP - 4) / 3, s = fitPlan(planPts(), cw - 4, ch - 9, turnOf(P), 1.45), none = () => {};
      [[3, 21, 'March'], [6, 21, 'June'], [12, 21, 'December']].forEach(([m, d, month], r) => [9, 12, 15].forEach((h, k) => {
        const q = ctx.sunAt(m, d, h), x = X0 + k * cw, y = TOP + r * ch, fr = [x + (k ? 2 : 0), y + 5, cw - (k === 1 ? 4 : 2), ch - 9];
        planIn(g, P, fr, s, { sun: q.alt > 0 ? q.vec : null, bare: true, draw: { study: true, building: fromAbove, names: none, auras2d: none, gaps: none } });
        g.strokeStyle = INK; g.lineWidth = 0.2; g.strokeRect(...fr);
        write(g, `${d} ${month}, ${String(h).padStart(2, '0')}:00 ${q.zone}`, fr[0], y + 3.4, 3, { bold: true });
        write(g, q.alt > 0 ? `Sun ${Math.round(q.alt)}° high` : 'Sun down', fr[0] + fr[2], y + 3.4, 2.5, { align: 'right', colour: GREY });
      }));
      write(g, `1:${nf.format(s.scale)} @ A3, ${s.rot ? 'along the design direction' : 'north up'}. Shadows on the ground of the buildings drawn and the context buildings, local clock. Context heights are estimates until checked. Shade on roofs and facades is not shown.`, X0, END, 2.5, { colour: GREY, w: X1 - X0 });
      return [g];
    });
    return out;
  }

  // Everything, with the view set aside and put back as it was. say(text, share done)
  async function make(P, say) {
    const v = view, was = { mode: v.mode, cam: v.getView(), zoom: v.persp.zoom, placed: v.placed }, keys = ['g', 'w', 'h', 'sel', 'also', 'tier', 'whole', 'foot', 'footZ', 'ghost', 'uses', 'turning', 'gripOn', 'pulling', 'under', 'over3d', 'sunVec', 'zlev', 'tags', 'labels', 'dots', 'hot', 'part'], kept = Object.fromEntries(keys.map(k => [k, v[k]]));
    const live = v.model?.on ? v.model : null, shots = [];
    const wide = v.w / v.h; // the screen: a saved view shows at least what is seen on it
    const d = new Date(), project = opt().project;
    P = { ...P, wide, date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) };
    v.held = true; live?.set(false);
    try {
      Object.assign(v, { sel: null, also: [], tier: null, whole: false, foot: null, footZ: 0, ghost: null, uses: null, turning: false, gripOn: null, pulling: false, over3d: null, mark: () => '', under: ctx.under, zlev: null, hot: -1, part: null });
      let done = 0, now = '';
      const tell = k => { if (stop) throw new Error('stop'); say(now, k); };
      const list = [], shot = async (name, view3, style, w, h, wide3, tint, clear) => {
        const L = PIXELS[style], pw = Math.round(w >= h ? L : L * w / h), ph = Math.round(w >= h ? L * h / w : L), s = P.sun || style === 'model' ? ctx.sunNow() : null;
        v.mode = '3d'; v.sunVec = s?.up ? s.vec : null; v.w = w * PX; v.h = h * PX;
        opt().project = { ...project, section: view3.section ?? undefined }; // the section box saved with the view, or none
        aim(view3, w, h, wide3);
        const c = style === 'sketch' ? await ctx.sketch.picture(pw, ph) : style === 'model' ? await ctx.model.picture(pw, ph, k => tell((done + k * 0.9) / all)) : plain(pw, ph, tint, clear);
        const j = await jpeg(c);
        opt().project = project;
        shots.push({ name, data: j.data }); c.width = c.height = 0;
        v.w = w * PX; v.h = h * PX; v.mode = '3d';
        return j;
      };
      list.push(...contents(P, shot));
      const all = list.length, of = list.reduce((s, c) => s + c.n, 0), pages = [];
      for (const c of list) {
        now = `${c.title} (page ${pages.length + 1} of ${of})`; tell(done / all);
        await new Promise(ok => setTimeout(ok, 30)); // the message shows
        v.mode = 'plan'; v.sunVec = null;
        pages.push(...await c.f(pages.length + 1, of)); done++;
      }
      now = 'Writing the PDF'; tell(1);
      return { pdf: await pdfFile(pages, [str(opt().project.name), P.title || opt().name].filter(Boolean).join(' - ')), shots, pages: pages.length };
    } finally {
      delete v.studySun; delete v.tint; delete v.mark;
      opt().project = project;
      Object.assign(v, kept); v.mode = '3d'; v.persp.zoom = was.zoom; v.setView(was.cam); v.placed = was.placed; v.mode = was.mode;
      v.held = false;
      if (v.mode === '3d') v.build3d();
      v.resize(); live?.set(true); v.draw();
    }
  }

  // ---------- export ----------
  const clean = s => s.replace(/[\\/:*?"<>|]/g, '-').trim();
  async function put(dir, name, data) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close(); }
  // A folder of the name given, inside the one picked. null: not picked, or not to be replaced
  async function folder(root) {
    let up; try { up = await showDirectoryPicker({ id: 'kca-export', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    let there = null; try { there = await up.getDirectoryHandle(root); } catch { /* a new one */ }
    if (there && !confirm(`There is already a folder ${root} there. Replace the files in it?`)) return null;
    return there || up.getDirectoryHandle(root, { create: true });
  }
  const download = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };
  // The interactive pages, in one folder: the 3D with the tables (web.js), and the Model and the Sketch to turn (pack.js)
  async function runWeb(d, day) {
    const name = clean(opt().name) || 'Option', root = `${name}_Interactive_${day}`;
    let dir = null; if (window.showDirectoryPicker && !(dir = await folder(root))) return;
    ctx.drop();
    const P = keep(), o = opt(), crop = view.crop, inside = crop ? q => crop.inside(q) : () => true;
    working = true; stop = false; all.inert = true; go.hidden = true; work.hidden = false; cancel.textContent = 'Stop'; said.textContent = 'Making the pages…'; bar.removeAttribute('value');
    try {
      const get = async u => { const r = await fetch(new URL(u, import.meta.url)); if (!r.ok) throw new Error('part of the page could not be loaded; reload the tool and try again'); return r.text(); };
      const views = viewRows(o, P).filter(v => v.name !== HOME).map(v => { const s = lookOf(v.name, view.w / view.h).v; return { ...s, name: v.title }; });
      const [page, three, two] = await Promise.all([get('../web/page.html'), get('../lib/three.web.js'),
        viewPages(viewData(o, { context: P.context, views, lines: P.context ? linesOf(view.underlays, inside) : [], step: ctx.step?.() ?? 1, inside, when: d }), !!view.sunVec)]);
      const files = [{ name: `${root}.html`, text: webPage(page, three, webData(o, { context: P.context, when: d, ...(crop ? { near: crop.context(), inside } : {}) })) }, ...two.map(({ kind, html }) => ({ name: `${name}_${VIEWS[kind][0]}_${day}.html`, text: html }))].map(f => ({ name: f.name, data: new TextEncoder().encode(f.text) }));
      if (stop) return ctx.toast('Stopped: nothing was saved.');
      const size = `${(files.reduce((s, f) => s + f.data.length, 0) / 1e6).toFixed(1)} MB`;
      if (dir) { for (const f of files) await put(dir, f.name, f.data); ctx.toast(`Saved the folder ${root}: the interactive page, the Model and the Sketch (${size}). Double-click any of them to open it.`, 8000); }
      else { download(zip(files.map(f => ({ path: `${root}/${f.name}`, data: f.data })), d), `${root}.zip`); ctx.toast(`Saved ${root}.zip to your downloads folder (${size}). Extract it, then double-click any of the three pages.`, 8000); }
    } finally { done(); }
  }
  const done = () => { working = false; all.inert = false; go.hidden = false; work.hidden = true; cancel.textContent = 'Cancel'; dlg.close(); };
  async function run() {
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (kind() === 'web') return runWeb(d, day);
    const root = `${clean(opt().name) || 'Option'}_Presentation_${day}`, file = `${root}.pdf`, apart = shots.checked;
    let dir = null, handle = null;
    try { // where, first: browsers only ask straight after the click
      if (apart && window.showDirectoryPicker) {
        if (!(dir = await folder(root))) return;
      } else if (!apart && window.showSaveFilePicker) handle = await showSaveFilePicker({ suggestedName: file, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
    } catch (e) { if (e.name === 'AbortError') return; throw e; }
    ctx.drop();
    const P = keep();
    working = true; stop = false; all.inert = true; go.hidden = true; work.hidden = false; cancel.textContent = 'Stop';
    try {
      const r = await make(P, (t, k) => { said.textContent = `${t}…`; bar.value = k; });
      const pics = r.shots.map((s, i) => ({ name: `${String(i + 1).padStart(2, '0')}_${clean(s.name)}.jpg`, data: s.data })), much = `${r.pages} pages${apart ? ` and ${pics.length} pictures` : ''}`;
      if (dir) { await put(dir, file, r.pdf); const sub = await dir.getDirectoryHandle('Pictures', { create: true }); for (const q of pics) await put(sub, q.name, q.data); ctx.toast(`Saved the folder ${root}: ${much}.`, 7000); }
      else if (handle) { const w = await handle.createWritable(); await w.write(r.pdf); await w.close(); ctx.toast(`Saved ${handle.name}: ${much}.`, 7000); }
      else {
        const a = el('a', { href: URL.createObjectURL(apart ? zip([{ path: `${root}/${file}`, data: r.pdf }, ...pics.map(q => ({ path: `${root}/Pictures/${q.name}`, data: q.data }))], d) : new Blob([r.pdf], { type: 'application/pdf' })), download: apart ? `${root}.zip` : file });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); ctx.toast(`Saved to your downloads folder: ${much}.`, 7000);
      }
    } catch (e) { ctx.toast(e.message === 'stop' ? 'Stopped: nothing was saved.' : `The presentation could not be made: ${e.message}`, e.message === 'stop' ? 4000 : 9000); if (e.message !== 'stop') console.error(e); }
    finally { done(); }
  }
  go.onclick = () => run().catch(e => ctx.toast(`Not exported: ${e.message}`, 9000));
  return { open, make, get working() { return working; } };
}
