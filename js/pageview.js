// The page of the Model or the Sketch that people without the tool open (pack.js puts it together, web/view.html holds it):
// the same 3D view, menus, sun and view cube as in the tool, round an option that cannot be edited.
import * as T from '../lib/three.module.js';
import { View } from './view.js';
import { makeModelView } from './mview.js';
import { makeSketchView } from './skview.js';
import { makeLooks, makeFrame } from './looks.js';
import { makeSection } from './section.js';
import { makeSun } from './sun.js';
import { makeCube, fly } from './cube.js';
import { activeDir, toRad } from './model.js';
import { groundOf } from './seat.js';
import { terrainAt } from './terr.js';
import { bounds } from './geom.js';

const $ = id => document.getElementById(id), STEPS = [0.25, 0.5, 1, 2, 5, 10];

// On a phone the PNG is put on screen to hold and save: viewers of files do not let a page download
function showPng(blob, name, what) {
  const box = document.createElement('div'), img = new Image(), say = document.createElement('span'), b = document.createElement('button'), src = URL.createObjectURL(blob);
  box.id = 'shot'; img.src = src; img.alt = name; say.textContent = `Hold the picture to save it (${what}).`; b.textContent = 'Close'; box.append(img, say, b);
  img.onerror = () => { say.textContent = 'The picture was made, but what you opened this page with cannot show it. Open the page in Safari or Chrome to save it.'; };
  b.onclick = () => { box.remove(); URL.revokeObjectURL(src); };
  $('toast').hidden = true; $('stage').append(box);
}

// D: what viewData() made, with kind and sun; files: the wood photographs (blobs), by their name in the tool
export function start(D, files) {
  // On a phone: no more pixels than it can hold (some screens have three to each one drawn), and a PNG its canvas can make
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone) { const k = Math.min(2, devicePixelRatio); Object.defineProperty(window, 'devicePixelRatio', { get: () => k, configurable: true }); }
  const opt = D.opt, p = opt.project, model = D.kind === 'model', shown = { terrain: true, buildings: true, trees: true, step: D.step };
  // The wood photographs come inside the page, and are drawn on a canvas: some viewers let no picture load by its address
  T.TextureLoader.prototype.load = function (name, done) {
    const t = new T.Texture(), blob = files[name]; if (!blob) return t; // the sketch carries no woods
    createImageBitmap(blob).then(b => { const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); t.image = c; t.needsUpdate = true; done?.(t); }).catch(console.error);
    return t;
  };
  $('hname').textContent = D.name; $('hproj').textContent = [p.name, p.job].filter(Boolean).join(' · '); $('hdate').textContent = D.date;
  let toasted = 0;
  const toast = (t, ms = 4000) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toasted); toasted = setTimeout(() => { $('toast').hidden = true; }, ms); };

  const view = new View($('gl'), $('ov')), axis = () => toRad(activeDir(p)), ground = () => groundOf(p), terrain = () => (shown.terrain && p.terrain) || null;
  view.drapeAt = (e, n) => { const h = terrain() && terrainAt(p.terrain, e, n); return h == null ? null : h - ground(); };
  view.drapeKey = () => (terrain() ? [ground()] : null);
  view.setBuildings(opt.buildings, p.rules);
  let framing = null;
  const ctx = { frame: () => framing.id, view, opt: () => opt, terrainOn: () => shown.terrain && !!p.terrain, contextOn: () => shown.buildings, treesOn: () => shown.trees, step: () => shown.step, axis, toast, ...(phone ? { save: showPng } : {}) };
  const mview = makeModelView(ctx), skview = makeSketchView({ ...ctx, ground, pngSize: () => mview.pngSize }), now = view.model = model ? mview : skview;
  view.crop = makeSection({ view, opt: () => opt, change: f => f(), toast, ground, terrain, context: () => (shown.buildings ? view.crop.context() : []), axis, chosen: () => [], free: () => false, changed() { } });
  const box = () => bounds(opt.buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points)));
  view.setMode('3d', box());
  view.setUnderlays(D.lines.map(({ o, q }) => ({ on: true, own: false, colour: '#6b7280', layers: [{ on: true }], segs: Float64Array.from(q, (v, i) => o[i % 2] + v / 100), segLayer: new Uint16Array(q.length / 4), segColour: new Uint32Array(q.length / 4) })));

  // The bar
  const axo = on => { view.setAxo(on); $('axo').setAttribute('aria-pressed', on); $('persp').setAttribute('aria-pressed', !on); };
  $('axo').onclick = () => axo(true); $('persp').onclick = () => axo(false);
  if (phone) mview.setPng(4000);
  const { woods, skbox } = makeLooks($, mview, skview), panel = on => { $('ctxbox').hidden = !on; $('ctxt').setAttribute('aria-expanded', on); };
  $('mplinth').hidden = $('mwood').hidden = !model; $('skset').hidden = model; $('mpng').hidden = false;
  framing = makeFrame($, view, () => true);
  new ResizeObserver(() => $('stage').style.setProperty('--under', `${$('lens').offsetTop + $('lens').offsetHeight + 8}px`)).observe($('lens')); // the menus under the bar, also when it wraps
  $('mpng').onclick = () => { $('mpng').blur(); now.png(); };
  $('ctxt').hidden = !(p.terrain || p.context?.length || p.trees?.length);
  $('ctxt').onclick = () => { $('ctxt').blur(); woods(false); skbox(false); panel($('ctxbox').hidden); };
  for (const id of ['mwood', 'skset']) $(id).addEventListener('click', () => panel(false));
  for (const [k, has] of [['terrain', p.terrain], ['buildings', p.context?.length], ['trees', p.trees?.length]]) { const c = $(`cx-${k}`); c.closest('label').hidden = !has; c.onchange = () => { shown[k] = c.checked; view.draw(); }; }
  { const s = $('cx-step'); s.closest('label').hidden = !p.terrain; s.append(...[...new Set([...STEPS, D.step])].sort((a, b) => a - b).map(v => new Option(`${v} m`, v))); s.value = D.step; s.onchange = () => { shown.step = +s.value; view.draw(); }; }

  const sun = makeSun(view, { location: () => p.location || null, centre: () => { const b = box(); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }, to3d() { }, toast() { } });

  // The saved views and the sections: the camera and the section box of each
  const list = $('saved'), whole = () => { if (p.section) { delete p.section; view.build3d(); view.draw(); } };
  list.append(new Option('Whole model', ''), ...D.views.map((v, i) => new Option(v.name, i))); list.hidden = !D.views.length;
  const cube = makeCube(view, { north: () => sun.north(), axis, dirs: () => (p.dirs || []).map(d => ({ name: d.name, a: toRad(d), on: d === activeDir(p) })), settings() { }, fit: box, home: () => opt.home, setHome: v => { if (v) opt.home = v; else delete opt.home; }, moved() { }, toast: t => toast(t.replace(' Save the option to keep it.', ' It lasts while this page is open.')) });
  list.onchange = () => {
    const v = D.views[list.value]; list.blur();
    if (!v) { whole(); return cube.goHome(); }
    if (v.section) { p.section = structuredClone(v.section); view.build3d(); } else whole();
    fly(view, v);
  };

  // The mouse: drag to orbit; the right or middle button, or Shift, to pan; the wheel to zoom. As in the page with the tables
  view.orbit.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.PAN };
  const gl = $('gl'), down = new Set(); let from = null;
  const end = e => { down.delete(e.pointerId); from = null; gl.classList.remove('held'); if (view.turning) { view.turning = false; view.draw(); } };
  gl.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // no browser autoscroll
  gl.addEventListener('pointerdown', e => { down.add(e.pointerId); woods(false); skbox(false); panel(false); from = down.size === 1 && e.button === 0 && !(e.shiftKey || e.ctrlKey || e.metaKey) ? [e.clientX, e.clientY] : null; gl.classList.add('held'); });
  gl.addEventListener('pointermove', e => { if (!from) return; view.turn(e.clientX - from[0], e.clientY - from[1]); from = [e.clientX, e.clientY]; });
  gl.addEventListener('pointerup', end); gl.addEventListener('pointercancel', end);
  $('hint').textContent = `Drag to orbit · right-drag to pan · wheel to zoom. ${model ? 'Materials' : 'Style'} changes the graphics; Export PNG saves the view, or the part inside the frame, at high resolution.`;

  now.set(true);
  if (D.sun) $('sun').click();
  cube.goHome(); framing.show();
  return { view, mview, skview };
}
