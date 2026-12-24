import { View, fmtMm, axesAt, hex, ARROW, setAxis } from './view.js';
import * as M from './model.js';
import { area, bounds, joinBounds, clean, dist, inside, innerPoint, within, overlap, moveSide, isSquare, squareSnap, boxTakes, outlineOk, pathOk, segDist, nearestOnSeg, setLength, unit, TOL } from './geom.js';
import { Underlay, snapTo, orthoDir, alongRay } from './snap.js';
import { makeKeep, idOf, setLook } from './keep.js';
import { makeNotes, followNotes, TOOLS as NOTES } from './notes.js';
import { makeRestrict, TOOLS as RESTRICT } from './restrict.js';
import { makeSite, GAP, bySite, byName } from './site.js';
import { makeContext, readContext, onSites } from './ctx.js';
import { makeSpaces } from './space.js';
import { makeShade } from './shade.js';
import { makeVsc } from './vsc.js';
import { makePin } from './pin.js';
import { makeTypes } from './types.js';
import { makeCube, fly } from './cube.js';
import { makeSun, sunAt } from './sun.js';
import { makeHours } from './hours.js';
import { fromBng, isBng, zoneOk, zoneName } from './geo.js';
import { drawOrigin, suggest, warning, readOrigin, fmtEN } from './orig.js';
import { makeExport } from './expui.js';
import { makeSheet } from './sheet.js';
import { makePres, viewRows, readPres } from './pres.js';
import { makeViews } from './views.js';
import { readPlan, layerKind } from './imp.js';
import { readForma } from './forma.js';
import { fetchTrees, MOST_KM2 as TREES_KM2, MOST as TREES_MOST } from './trees.js';
import { fetchParcels, lines as parcelLines, NAME as PARCELS, MOST_KM2, CREDIT } from './parcels.js';
import { makeArea, readArea, suggest as suggestArea, km2, sizeText } from './area.js';
import { makeTerrain, seatTrees } from './terr.js';
import { seatAll, onTerrain, groundOf } from './seat.js';
import { makeModelView } from './mview.js';
import { makeLooks, makeFrame } from './looks.js';
import { makeSketchView } from './skview.js';
import { makeSection } from './section.js';
import { makeSections, along as onDir } from './secs.js';
import { extentOf } from './crop.js';
import { makePics, isPicture } from './pic.js';
import { makeStages } from './stage.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const num = v => nf.format(Math.round(v));
const KEY = 'kca-massing-tool';

let opt = M.newOption(), sel = null, tool = 'select', snapOn = true, orthoOn = true, shift = false;
let cextent = null; // the model extent, drawn in the same way (crop.js)
let secs = null; // the section lines (secs.js), made once the plan's canvas and the 3D are ready
let carea = null; // the context area (area.js), made once the plan's canvas is known
let underlays = [], handle = null, saved = '', undo = [], redo = [];
let last = { storeys: 5, use: 'residential', clear: M.CLEAR }, keepTop = false; // keepTop: what stands on a volume keeps its height when the storeys below change
let tier = null, more = [], onto = null; // selected volume, other buildings selected with Shift, building being added to
let mv = null; // Move, once its first point is clicked: { p, z, angles }
let rt = null; // Rotate, once its centre is clicked: { c, z, from: angle of the start line in degrees, or null, r }
const busy = () => !!(mv || rt);
const shifting = t => t === 'move' || t === 'rotate';
let views = null; // the saved 3D views (views.js)
let framing = null; // the frame of Export PNG (looks.js)
let pickAxis = null; // the points clicked to take a design direction from the drawing
let zsel = null; // the ground floor zone or courtyard being edited, of the selected volume
let zoneFor = null, zoneAsk = false; // the volume a zone is being drawn in; waiting for the side of a new strip
let pts = [], cur = null, bases = [0], drag = null, mouse = [0, 0], over = false;

const view = new View($('gl'), $('ov'));
let sun = { refresh() { }, north: () => 0 }, hours = { refresh() { }, under() { } }; // made further down, with the view cube
let vsc = { refresh() { }, under() { } }; // neighbour daylight (vsc.js), made after the sun hours
// Dimensions, angles and text in plan. They always catch corners, midpoints and lines, as Move does.
const notes = makeNotes({
  view, opt: () => opt, change: f => change(f), commit, snap: () => snapText(), axis: () => mainAxis(), toast, hint, input: $('note'),
  catchAt: (w, skip) => { const r = 11 / view.px(); return snapTo(w, r, nearSegs(w, r, skip && new Set([skip]))); }, segs: (w, r) => nearSegs(w, r), shift: () => shift, ortho: () => ortho(),
  aim: (a, w) => (snapOn ? onDir(a, w, [...designDirs(), ...sidesNear(a, w)]) : null), // a reference line follows the directions and nearby sides, as section lines do
  deselect: () => { if (sel) select(null); }, locked: o => pin.lock(o),
  heightAt: p => terrB.heightAt(p), ground: () => terrB.ground(), // spot heights read the terrain (terr.js)
});
const noteBtn = { dim: 'ndim', angle: 'nangle', text: 'ntext', line: 'nline', spot: 'nspot' };
const TABS = ['build', 'all', 'figs', 'sects']; // the tabs of Draw (tab())
let stages = null, over2 = { overlaps: [], near: [] }; // the four stages (stage.js); the overlaps and clearances found by figs(), for the list of checks
let rKey = 0; // when R was pressed: R then P is a reference line, as in Revit
// Restricted areas: setbacks and no-build areas, grey in plan and 3D, red where a building is inside
const restrict = makeRestrict({
  view, opt: () => opt, change: f => change(f), toast, hint, done: () => setTool('select'), setTool: t => setTool(t), select: id => select(id), drop: () => { notes.drop(); site.drop(); spaces.drop(); },
  catchAt: w => { const r = 11 / view.px(); return snapTo(w, r, nearSegs(w, r)); }, segs: (w, r) => nearSegs(w, r),
  levels: b => M.tierLevels(b, rules()), snap: () => snapText(), commit, axesAt, ARROW, panel: $('rlist'), figs: $('warns'), box: $('rdim'), depth: $('rdl'), locked: o => pin.lock(o),
});
// Site boundary: the red line, taken from a line of the underlay or drawn with the Draw tool (site.js)
const site = makeSite({
  view, opt: () => opt, change: f => change(f), commit, snap: () => snapText(), toast, hint, underlays: () => underlays, draw: () => drawSite(),
  catchAt: w => { const r = 11 / view.px(); return snapTo(w, r, nearSegs(w, r)); }, select: id => select(id), drop: () => { notes.drop(); restrict.drop(); spaces.drop(); },
  locked: o => pin.lock(o) && pin.say(o.name || 'The site boundary'), panel: $('slist'), figs: $('warns'),
});
let siting = false; // what the Draw tool is drawing from a line of the underlay: 'site' the site boundary, 'space' an open space
// Context buildings: the neighbours as prisms, so they cast shade (ctx.js)
const ctxB = makeContext({
  view, opt: () => opt, change: f => change(f), toast, underlays: () => underlays, panel: $('clist'), hidden: () => !terrB.buildings, shown: () => view.crop?.context(),
  ov: $('ov'), gl: $('gl'), hint: () => hint(), before: () => { carea?.stop(); cextent?.stop(); setTool('select'); if (sel) select(null); }, // Demolish
  prism: (points, from, to, o) => View.solid({ outline: { points }, courts: [] }, { from, to }, o),
});
// Shadows on the ground in plan, while the Sun bar is on, and on the shadow study sheet (shade.js)
const shade = makeShade({
  view, on: () => sun.on,
  volumes: () => [...opt.buildings.flatMap(b => { const lv = M.tierLevels(b, rules()); return b.tiers.map(t => ({ points: t.outline.points, from: lv.get(t.id).from - b.base, to: lv.get(t.id).to - b.base, holes: M.courtsOf(t).map(z => z.points) })); }), // each on the ground it stands on (seat.js)
    ...(view.crop?.context() || opt.project.context || []).map(c => ({ points: c.points, from: 0, to: c.h }))],
});
// Open spaces, tested one by one for sun in Sun hours (space.js)
const spaces = makeSpaces({
  view, opt: () => opt, change: f => change(f), toast, draw: () => drawSite('space'), results: () => hours.perSpace?.() ?? null, panel: $('olist'),
  hint, commit, snap: () => snapText(), select: id => select(id), drop: () => { notes.drop(); restrict.drop(); site.drop(); }, // edited in plan as a restricted area
  catchAt: w => { const r = 11 / view.px(); return snapTo(w, r, nearSegs(w, r)); }, axesAt, ARROW, locked: o => pin.lock(o),
  fit: b => { if (view.mode !== 'plan') mode('plan'); const r = Math.max(b[2] - b[0], b[3] - b[1]) * 0.4; view.fit([b[0] - r, b[1] - r, b[2] + r, b[3] + r]); },
});
// Images under the plan: a photo or PDF of a sketch, scaled from two points, to trace over (pic.js)
const pics = makePics({
  view, opt: () => opt, change: f => change(f), toast, hint: () => hint(), ask, panel: $('pics'),
  catchAt: w => { const r = 11 / view.px(); return snapTo(w, r, nearSegs(w, r)); }, plan: () => { if (view.mode !== 'plan') mode('plan'); setTool('select'); },
});
{ const su = view.setUnderlays.bind(view); view.setUnderlays = l => { su(l); pics.place(); }; } // a new local origin moves the images too
// A value typed in a small dialog: the text, or null if cancelled
function ask(title, text, value = '') {
  $('atitle').textContent = title; $('atext').textContent = text; $('aval').value = value;
  const q = $('dask');
  q.returnValue = '';
  $('aval').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); q.close('ok'); } };
  return new Promise(ok => { q.onclose = () => ok(q.returnValue === 'ok' ? $('aval').value.trim() : null); q.showModal(); $('aval').select(); });
}
// Terrain and trees from Forma, as context (terr.js); with terrain shown, it takes the shadows instead of a flat ground
const terrB = makeTerrain({ view, opt: () => opt, change: f => change(f), toast, panel: $('tlist') });
view.noFlat = () => terrB.shown;
view.land = terrB.land; view.drapeAt = terrB.drapeAt; view.drapeKey = terrB.drapeKey; // underlay lines on the terrain in 3D
view.under = () => { view.g.save(); view.crop?.clip2d(view.g); terrB.under(); shade.under(); ctxB.under(); view.g.restore(); hours.under(); spaces.under(); site.under(); restrict.under(); vsc.under(); }; view.ground3d = T => { terrB.build3d(T); ctxB.build3d(T); restrict.build3d(T); spaces.build3d(T); site.build3d(T); };
// Pin, as in Revit: what is pinned can be selected but not moved or changed (pin.js)
const pin = makePin({ view, opt: () => opt, change: f => change(f), toast, notesShown: () => notes.shown });
const rules = () => opt.project.rules;
// Design directions: the active one (picked beside Ortho) for what is drawn new; a building keeps its own
const mainAxis = () => M.toRad(M.activeDir(opt.project)); // radians
const axisOf = b => (b ? M.toRad(M.dirOf(opt.project, b)) : mainAxis());
// Building library: types placed with one click; the team adds its own (types.js)
const library = makeTypes({
  view, opt: () => opt, rules, axis: mainAxis, toast, hint, button: $('library'),
  selected: () => (!more.length && find(sel)) || null,
  add: b => change(() => { b.dir = M.activeDir(opt.project).id; opt.buildings.push(b); }),
  plan: () => { if (view.mode !== 'plan') mode('plan'); setTool('select'); select(null); },
  done: id => select(id),
});
// The sun at the project at a clock time, or null when the place is not known
const sunOn = (m, d, h) => { const l = sun.locate?.(); if (!l) return null; const p = sunAt(l, m, d, h); return { vec: p.vec, alt: p.altitude, zone: zoneName(l.zone, m, d, h), loc: l }; };
// Sheet: a paper frame at a scale over the plan, with the title block, written to PDF (sheet.js)
const sheet = makeSheet({
  view, opt: () => opt, change: f => change(f), commit, snap: () => snapText(), toast, stage: $('stage'), button: $('sheet'),
  idle: () => tool === 'select' && !drag && !busy(), plan: () => mode('plan'), drop: () => { if (sel) select(null); notes.drop(); restrict.drop(); site.drop(); spaces.drop(); },
  paper: () => { site.draw(); restrict.draw(); notes.draw(); secs?.draw(); }, underlays: () => underlays,
  sunAt: (m, d, h) => sunOn(m, d, h), // for the shadow study
  underlayPoints: () => { const b = box(true); return b ? [[b[0], b[1]], [b[2], b[3]]] : []; }, say: s => { $('hint').textContent = s; },
});
// The plan can be turned so the main direction lies across the screen; a choice of this computer, not of the option
let turned = localStorage.getItem('kca-plan-turned') === '1';
function turnPlan() {
  const a = mainAxis() % Math.PI, on = Math.abs(Math.sin(a)) > 1e-9 && Math.abs(Math.cos(a)) > 1e-9;
  let r = a; if (r > Math.PI / 2) r -= Math.PI; // the smaller turn: 150° turns back 30°, not on 150°
  $('turn').hidden = !on; $('turn').setAttribute('aria-pressed', String(turned && on));
  view.setTurn(turned && on ? r : 0);
}
const find = id => opt.buildings.find(b => b.id === id);
const act = b => b && (b.tiers.find(t => t.id === tier) || b.tiers[0]); // the selected volume of a building
// A building of several volumes is first selected whole, as a group in Revit: it moves and turns whole, with no handles
let whole = null; // the id of the building selected whole
const isWhole = () => !!sel && whole === sel && !more.length && find(sel)?.tiers.length > 1;
const snapText = () => JSON.stringify(opt);

// ---------- messages ----------
let toastT;
function toast(s, ms = 4500) {
  $('toast').textContent = s; $('toast').hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, ms);
}
function hint() {
  let s;
  if (tool === 'rotate') s = !sel ? 'Click the building to rotate.' : !rt ? `Click the centre of rotation, such as a corner of ${more.length ? 'one of the buildings' : tier !== find(sel).tiers[0].id ? 'the volume' : find(sel).name}. Or press Enter to turn about its middle.`
    : rt.from === null ? 'Click a point to start the angle from. Or type the angle in degrees, anticlockwise, then Enter.'
    : 'Click to finish the turn. It catches corners and lines; Shift turns in steps of 15°. Or type the angle, then Enter.';
  else if (tool === 'move') s = !sel ? 'Click the building to move.' : mv ? 'Click the point to move to. Or point and type the distance in mm, then Enter. Hold Shift to move square.'
    : `Click the point to move from, such as a corner of ${more.length ? 'one of the buildings' : tier !== find(sel).tiers[0].id ? 'the volume' : find(sel).name}. It catches corners, midpoints and lines.`;
  else if (view.mode === '3d' && view.model?.on && view.model === skview) s = 'Sketch view: right drag orbits, the wheel zooms. Style sets the lines and colours; Sun adds shadows. Export PNG saves it at high resolution; Sketch again goes back to editing.';
  else if (view.mode === '3d' && view.model?.on) s = 'Model view: right drag orbits, the wheel zooms. Still for a moment and the shadows soften. Export PNG saves it at high resolution; Model again goes back to editing.';
  else if (view.mode === '3d' && !view.foot && !isWhole()) s = sel && !more.length ? 'Drag a dot or click the blue label to change the storeys. Double-click a volume to edit its footprint. Right drag orbits.' : 'Click a building to select it. Right drag orbits, middle drag pans, wheel zooms.';
  else if (tool === 'draw' && siting) { const w = siting === 'space' ? 'open space' : 'site boundary'; s = !pts.length ? `Click a line of the underlay to follow the ${w} round, or click its first corner. Shift+click starts on a line without following it.`
    : `Click the next corner of the ${w}. Click the first corner, or press Enter to close it with a straight side. Backspace removes the last corner.`; }
  else if (tool === 'draw') s = !pts.length && zoneFor ? zoneFor.court ? 'Click the first corner of the courtyard. It goes through every storey of this volume.' : 'Click the first corner of the zone. Only the part inside the ground floor counts.' : !pts.length ? onto ? `Click the first corner of the new volume. It stands on ${find(onto)?.name} and can go past its edge.` : 'Click the first corner.'
    : pts.length < 3 ? 'Point and type the length in mm, then Enter. Or click.'
    : `Click the first corner or press Enter to close. Area so far ${num(area(cur ? [...pts, cur.p] : pts))} m².`;
  else if (!$('len').hidden) s = 'Type the length in mm and press Enter. The highlighted side moves; Tab moves the other end instead.';
  else if (zoneAsk) s = 'Click the side the strip runs along. Esc cancels.';
  else if (pickAxis) s = pickAxis.length ? 'Click a second point. The line between them gives the direction. Esc goes back to Settings.' : 'Click a line to take its direction, or click two points along it, such as two corners of the site. Esc goes back to Settings.';
  else if (zoneOf()) s = zoneOf().strip ? 'Drag the inner edge of the strip, or click its depth to type it. Delete removes the strip. Esc goes back to the building.'
    : 'Drag a side, a corner or the zone. Click a dimension to type it. Double-click a side to add a corner. Delete removes the zone or the selected corner. Esc goes back to the building.';
  else if (more.length) s = 'Drag one to move them all. Join makes them one building. Shift+click adds or takes away a building.';
  else if (isWhole()) s = view.mode === '3d' ? `${find(sel).name} is selected whole. Click it again for the volume clicked; Tab goes down a volume. Move and Rotate take all of it.` : `${find(sel).name} is selected whole: drag it to move all of it. Click again for the volume on top; Tab goes down a volume. Esc deselects.`;
  else s = sel ? view.part?.k === 'corner' ? 'Drag an arrow to move the corner only in that direction, or drag the corner freely. Delete removes it.' : view.foot ? 'Drag a side, a corner or the volume. Click a dimension to type it. Double-click a side to add a corner. Esc finishes.' : 'Drag a side, a corner or the building. Click a dimension or the storeys to type over them. Double-click a side to add a corner.' : opt.buildings.length ? 'Click a building to edit it, or press D to draw.' : 'Press D to draw a footprint.';
  $('hint').textContent = secs?.hint() ?? ctxB.hint() ?? carea?.hint() ?? cextent?.hint() ?? pics.hint() ?? library.hint() ?? notes.hint() ?? site.hint() ?? restrict.hint() ?? spaces.hint() ?? s;
  const pn = tool === 'select' && pinTargets().find(t => t.o.pinned);
  if (pn) $('hint').textContent = `${pn.name} is pinned: it can be selected, not moved or changed. UP, or a click on the pin, unpins it.`;
}

// ---------- history and autosave ----------
function commit(before) {
  seatAll(opt); // on the terrain (seat.js)
  if (before === snapText()) return;
  follow(JSON.parse(before));
  const no = pin.broken(JSON.parse(before), opt);
  if (no) { opt = JSON.parse(before); if (!find(sel)) sel = null; toast(no); return refresh(); } // what is pinned stays as it was
  undo.push(before); if (undo.length > 200) undo.shift();
  for (let n = undo.reduce((s, q) => s + q.length, 0); n > 2e8 && undo.length > 20;) n -= undo.shift().length; // at most 200 MB of steps: an option with thousands of trees is 2 MB
  redo = [];
  refresh();
}
// Strips stay on their side when corners come and go
function follow(was) {
  for (const b of opt.buildings) { const w = was.buildings.find(x => x.id === b.id); if (w) for (const t of b.tiers) if (t.groundZones?.length || t.courts?.length) M.followSides(t, w.tiers.find(x => x.id === t.id)); }
  followNotes(opt, was); // dimensions and angles on a volume go with it
}
const change = f => { const b = snapText(); f(); commit(b); };
function step(from, to) {
  if (drag) return;
  document.activeElement?.blur?.();
  if (!from.length) return;
  stopDraw(); view.part = null;
  to.push(snapText()); opt = JSON.parse(from.pop());
  if (!find(sel)) sel = null;
  matchUnders(); refresh();
}
function remember() {
  try { localStorage.setItem(KEY, JSON.stringify({ opt: snapText(), saved })); } catch { /* storage full or blocked: Save still works */ }
}

// ---------- panels ----------
function refresh() {
  if (!drag) seatAll(opt); // while something is dragged, buildings keep their level
  more = more.filter(i => i !== sel && find(i)); if (!sel) more = [];
  tier = act(find(sel))?.id ?? null;
  if (view.foot && (view.foot !== tier || more.length)) { view.foot = null; $('xy').textContent = ''; }
  if (view.zlev && (view.zlev.t !== tier || more.length)) view.zlev = null; // the storey of the zones in plan is of the selected volume only
  { const t = act(find(sel)), z = zsel && !more.length && !t?.on && t?.groundZones?.find(q => q.id === zsel); // a selected zone is shown on its storey
    if (z && !M.zoneOn(t, z, view.zlev?.t === t.id ? Math.min(view.zlev.s, t.storeys - 1) : 0)) view.zlev = { t: t.id, s: M.zoneSpan(t, z)[0] }; }
  if (isWhole()) tier = find(sel).tiers[0].id; // the base, which carries everything on it
  { const d = sel ? M.dirOf(opt.project, find(sel)) : M.activeDir(opt.project); setAxis(M.toRad(d), opt.project.dirs.length > 1 ? d.name : null); } // the arrows of a corner follow the building's direction
  view.sel = sel; view.tier = tier; view.also = more; view.whole = isWhole(); turnPlan(); dirBar();
  sun.refresh(); hours.refresh(); // the location may have changed (Settings, undo); is the sun hours result still this option's?
  if (busy()) { mv = null; rt = null; view.snap = null; closeDim(); } // anything else that changes the option or the selection starts the move again
  view.path = null; view.spin = null; view.ghost = shifting(tool) && sel ? movers() : null;
  view.setBuildings(opt.buildings, rules());
  pics.place(); pics.panel();
  if (document.activeElement !== $('name')) $('name').value = opt.name;
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  const dirty = snapText() !== saved;
  $('save').textContent = dirty ? 'Save *' : 'Save';
  document.title = `${opt.name} – KCA Massing Tool`;
  $('empty').hidden = !!(opt.buildings.length || underlays.length || tool === 'draw' || library.placing);
  figs(); selPanel(); list(); hint(); remember(); views?.refresh(); areaPanel(); extentPanel(); secs?.refresh(); secBar(); setupPanel(); legend(); stages?.refresh();
}
function figs() {
  const f = M.figures(opt.buildings, rules()), box = $('figs'), top = $('sum'), warns = $('warns'); // the summary and the warnings stay in view above the tabs
  const dot = c => { const d = el('span', { className: 'dot' }); d.style.background = c; return d; };
  const row = (c, name, v, cls = '') => el('tr', { className: cls }, el('td', {}, ...(c ? [dot(c)] : []), name), ...v.map(x => el('td', { textContent: x })));
  const here = new Set(M.USES.filter(u => f.byUse[u.id].gea).map(u => u.id));
  if (view.uses && [...view.uses].some(u => !here.has(u))) { // a use no longer in the option lets go
    view.uses = new Set([...view.uses].filter(u => here.has(u))); if (!view.uses.size) view.uses = null;
    view.setBuildings(opt.buildings, rules());
  }
  const pick = (r, id) => { // a use in the legend: click picks it out in plan and 3D, Ctrl or Shift adds, click again shows all
    r.classList.add('pick'); r.tabIndex = 0; r.title = 'Click to pick out this use in plan and 3D. Ctrl adds another. Click again or press Esc to show all.';
    r.classList.toggle('sel', !!view.uses?.has(id)); r.classList.toggle('dim', view.dim(id));
    const go = e => {
      const s = new Set(view.uses || []);
      if (e.ctrlKey || e.metaKey || e.shiftKey) s.has(id) ? s.delete(id) : s.add(id);
      else if (s.size === 1 && s.has(id)) s.clear();
      else { s.clear(); s.add(id); }
      view.uses = s.size ? s : null; refresh();
    };
    r.onclick = go; r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } };
    return r;
  };
  const homes = el('div', { className: 'homes' }, ...f.homes.map(h => el('div', {}, el('b', { textContent: num(h.n) }), `homes at ${h.m2} m²`)));
  const t = el('table', {}, el('tr', {}, el('th', { textContent: 'm²' }), ...['GEA', 'GIA', 'NIA'].map(x => el('th', { textContent: x }))));
  for (const u of M.USES) {
    const a = f.byUse[u.id];
    if (!u.excluded && a.gea) t.append(pick(row(u.colour, u.name, [num(a.gea), num(a.gia), num(a.nia)]), u.id));
  }
  const most = Math.max(1, ...M.USES.filter(u => !u.excluded).map(u => f.byUse[u.id].gea)); // a bar under each use, against the largest
  [...t.querySelectorAll('tr.pick')].forEach((r, i) => { const u = M.USES.filter(q => !q.excluded && f.byUse[q.id].gea)[i], k = el('i'), b = el('div', { className: 'ubar' }, k); k.style.width = `${f.byUse[u.id].gea / most * 100}%`; k.style.background = u.colour; r.cells[0].append(b); });
  const p = f.byUse.parking;
  if (p.gea) t.append(pick(row(M.useOf('parking').colour, 'Parking', [num(p.gea), num(p.gia), '–']), 'parking'));
  t.append(row(null, 'Footprint', [num(f.footprint), '', '']));
  const NAMES = { GEA: 'Gross external area', GIA: 'Gross internal area', NIA: 'Net internal area' }, sa = site.area(), sl = opt.project.sites || [];
  const tot = el('div', { id: 'areas' }, ...[['GEA', f.total.gea], ['GIA', f.total.gia], ['NIA', f.total.nia]].map(([k, v]) => el('div', { title: NAMES[k] }, el('span', { textContent: k }), el('b', {}, num(v), el('small', { textContent: ' m²' })))));
  const fact = (k, v, tip) => el('span', { title: tip }, `${k} `, el('b', { textContent: v }));
  const ratios = sa ? [el('div', { id: 'ratios' }, fact(sl.length > 1 ? 'Sites' : 'Site', `${num(sa)} m²`, 'Site area'), fact('Coverage', `${Math.round(f.footprint / sa * 100)}%`, 'Site coverage: footprint ÷ site area'), fact('Plot ratio', (f.total.gea / sa).toFixed(2), 'GEA ÷ site area'))] : [];
  top.replaceChildren(homes, tot, ...ratios); box.replaceChildren(t); warns.replaceChildren();
  if (view.uses) { const all = el('button', { textContent: 'Show all uses' }); all.onclick = () => { view.uses = null; refresh(); }; box.append(el('p', { className: 'note' }, all)); }
  if (p.gea) box.append(el('p', { className: 'note', textContent: 'Parking is not in the total.' }));
  const o = M.overlaps(opt.buildings), near = M.tooClose(opt.buildings).filter(x => !o.some(y => y.a === x.a && y.b === x.b));
  over2 = { overlaps: o, near };
  if (near.length) warns.prepend(el('div', { className: 'warn', id: 'near' }, el('b', { textContent: '\u26a0\ufe0e Buildings too close' }),
    ...near.map(x => el('div', { className: 'row' }, `${x.a.name} and ${x.b.name}: ${fmtMm(x.d)} mm apart, ${fmtMm(x.need)} mm needed`))));
  box.classList.toggle('bad', o.length > 0); top.classList.toggle('bad', o.length > 0);
  if (o.length) warns.prepend(el('div', { className: 'warn' }, el('b', { textContent: '\u26a0\ufe0e Overlapping buildings' }), ...o.map(x => {
    const both = el('button', { textContent: 'Select both' });
    both.onclick = () => { sel = x.a.id; more = [x.b.id]; tier = null; view.part = null; view.hot = -1; refresh(); };
    return el('div', { className: 'row' }, el('span', { textContent: `${x.a.name} and ${x.b.name}: ${num(x.gea)} m² GEA counted twice` }), both);
  }), el('small', { textContent: 'Move one of them, or select both and press Join if they are one building.' })));
  restrict.refresh(); // buildings in restricted areas, and their list
  site.refresh(); // buildings outside the site boundary, and its panel
  ctxB.refresh(); terrB.refresh(); spaces.refresh(); vsc.refresh(); // context buildings; open spaces with their sun test; is the VSC still this option's?
  if (sl.length > 1) box.append(siteFigs(sl, f, sa)); // and per site (site.js: each building counts in the site under most of its footprint)
}
// The figures of each site, and of all of them: site area, GEA, NIA, coverage and plot ratio
function siteFigs(sl, f, sa) {
  const { per, none } = bySite(opt.buildings, sl), pc = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '–'), pr = (a, b) => (b ? (a / b).toFixed(2) : '–');
  const head = [['Site'], ['Site m²'], ['GEA m²'], ['NIA m²'], [`Homes at ${rules().homeSizes[0]} m²`, 'Homes of the first scenario', 'wideonly'], ['Cover', 'Site coverage: footprint ÷ site area'], ['Ratio', 'Plot ratio: GEA ÷ site area']];
  const t = el('table', { id: 'sfig2', className: 'stbl', title: 'Each building counts in the site under most of its footprint' }, el('tr', {}, ...head.map(([x, tip, c]) => el('th', { textContent: x, title: tip || '', className: c || '' }))));
  const row = (name, a, g, cls = '') => el('tr', { className: cls }, ...[name, a ? num(a) : '', num(g.total.gea), num(g.total.nia), num(g.homes[0].n), a ? pc(g.footprint, a) : '', a ? pr(g.total.gea, a) : ''].map((x, i) => el('td', { textContent: x, className: i === 4 ? 'wideonly' : '' })));
  for (const { site: s, buildings } of per) t.append(row(s.name, area(s.points), M.figures(buildings, rules())));
  if (none.length) t.append(row('In no site', 0, M.figures(none, rules())));
  t.append(row('All sites', sa, f, 'total'));
  return t;
}
// The clearance of one or several buildings: on or off, and its distance
function clearRow(ids) {
  const list = () => ids.map(find).filter(Boolean), on = el('input', { type: 'checkbox', id: 'bclon' }), mm = el('input', { id: 'bclear', inputMode: 'decimal', autocomplete: 'off' });
  on.setAttribute('aria-label', 'Show clearance'); mm.setAttribute('aria-label', 'Clearance in millimetres');
  const put = () => {
    const c = list().map(b => b.clearance || { on: false, m: last.clear }), n = c.filter(x => x.on).length;
    on.checked = n === c.length; on.indeterminate = n > 0 && n < c.length;
    if (document.activeElement !== mm) mm.value = c.every(x => x.m === c[0].m) ? fmtMm(c[0].m) : '';
    mm.placeholder = 'Various';
  };
  const set = f => change(() => { for (const b of list()) b.clearance = f(b.clearance || { on: false, m: last.clear }); });
  on.onchange = () => { const v = on.checked; set(c => ({ ...c, on: v })); };
  let was = '';
  mm.onfocus = () => { was = mm.value; mm.select(); };
  mm.onchange = () => {
    const v = Number(mm.value.replace(/[\s,]/g, ''));
    if (!(v >= 100 && v <= 500000)) { mm.value = was; return toast('A clearance goes from 100 to 500,000 mm.'); }
    last.clear = v / 1000; set(() => ({ on: true, m: v / 1000 }));
  };
  mm.onkeydown = e => { if (e.key === 'Enter') mm.blur(); else if (e.key === 'Escape') mm.value = was; };
  mm.onblur = put; put();
  const r = el('div', { className: 'row', id: 'clear', title: 'A free distance around the base. It turns red when another building is inside it.' }, el('label', {}, on, ' Clearance'), el('span', {}, mm, ' mm'));
  r.put = put;
  return r;
}
let selKey = '', selTab = null;
function selPanel() {
  const b = find(sel);
  if (b && b.id !== selTab) tab('build'); // a building just selected: its panel is in Building, in Draw
  selTab = b?.id ?? null;
  $('selbox').hidden = !b;
  if (!b) { selKey = ''; return; }
  $('selh').textContent = more.length ? `${more.length + 1} buildings selected` : 'Selected building';
  if (more.length) {
    const join = el('button', { textContent: 'Join', className: 'main' }), del = el('button', { textContent: 'Delete' });
    join.onclick = askJoin; del.onclick = remove; selKey = '';
    const list = [sel, ...more].map(find);
    return $('sel').replaceChildren(el('p', { textContent: list.map(q => q.name).join(', ') }), el('table', { id: 'bfig' }, ...figRows(M.figures(list, rules()))), clearRow([sel, ...more]), el('p', {}, join, ' ', pinBtn(list), ' ', del));
  }
  const t = act(b), f = M.figures([b], rules()), many = b.tiers.length > 1;
  const key = [b.id, t.id, ...b.tiers.map(x => x.id)].join();
  if (selKey !== key) { // keep the inputs while typing in them
    selKey = key;
    const id = b.id, vol = q => q?.tiers.find(x => x.id === t.id);
    const name = el('input', { id: 'bname', maxLength: 40 }), st = el('input', { id: 'bst', type: 'number', min: 1, max: 200, step: 1 });
    const use = el('select', { id: 'buse' }, ...M.USES.map(u => el('option', { value: u.id, textContent: u.name })));
    name.onchange = () => { const v = name.value.trim(), q = find(id); if (q && v) change(() => { q.name = v; }); else refresh(); };
    let before = null, no = null; // typing 1 then 0 is one step to undo, not two
    const start = () => { before ??= snapText(); };
    st.onfocus = start;
    st.oninput = () => {
      const v = Number(st.value), q = find(id);
      start();
      if (!vol(q) || !st.value || !Number.isInteger(v) || v < 1 || v > 200) return;
      no = M.setStoreys(q, t.id, v, keepTop ? JSON.parse(before).buildings.find(x => x.id === id) : null);
      if (!no) { last.storeys = v; refresh(); }
    };
    st.onblur = () => {
      const was = before, bad = no, e = was && find(id) && (bad || M.stackError(find(id)));
      before = no = null;
      if (e && (bad || !M.stackError(JSON.parse(was).buildings.find(x => x.id === id)))) { opt = JSON.parse(was); last.storeys = vol(find(id)).storeys; toast(e); refresh(); }
      const q = vol(find(id)); if (q) st.value = q.storeys;
      if (was) commit(was);
    };
    use.onchange = () => { const q = vol(find(id)); if (q) { last.use = use.value; change(() => { q.use = use.value; }); } };
    const bdir = el('select', { id: 'bdir', title: 'The design direction Ortho and the corner arrows follow when this building is edited' });
    bdir.onchange = () => { const q = find(id); bdir.blur(); if (q) change(() => { q.dir = bdir.value; }); };
    for (const i of [name, st]) i.onkeydown = e => { if (e.key === 'Enter') i.blur(); };
    const line = (s, i) => el('label', { className: 'row' }, s, i);
    const del = el('button', { textContent: t.on ? 'Delete volume' : 'Delete' });
    del.onclick = remove;
    const add = el('button', { textContent: 'Add volume', title: 'Draw another volume on top of this building' }), cut = el('button', { textContent: 'Split', title: 'Make each volume a building again' });
    add.onclick = () => setTool('draw', id); cut.onclick = split;
    const dup = el('button', { textContent: 'Duplicate' });
    dup.onclick = () => paste(find(sel));
    $('sel').replaceChildren(line('Name', name), ...(many ? [el('table', { id: 'vols' })] : []), line(t.on ? 'Storeys above' : 'Storeys', st), line('Use', use), line('Direction', bdir), clearRow([id]), ...(t.on ? [] : [el('div', { id: 'zones' })]), el('div', { id: 'courts' }), el('table', { id: 'bfig' }),
      el('p', {}, add, ...(many ? [' ', cut] : [])), el('p', {}, dup, ' ', el('span', { id: 'bpin' }), ' ', del));
  }
  if (document.activeElement !== $('bname')) $('bname').value = b.name;
  if (document.activeElement !== $('bst')) $('bst').value = t.storeys;
  $('buse').value = t.use; $('clear').put();
  { const s = $('bdir'), ds = opt.project.dirs; // shown when there is more than one direction
    s.closest('label').hidden = ds.length < 2;
    s.replaceChildren(...ds.map(d => el('option', { value: d.id, textContent: `${d.name} ${Number(d.a.toFixed(2))}°` })));
    s.value = M.dirOf(opt.project, b).id; s.disabled = !!b.pinned; }
  $('bst').disabled = !!b.pinned; $('bpin').replaceChildren(pinBtn([b]));
  $('bst').closest('label').hidden = $('buse').closest('label').hidden = isWhole(); // whole: storeys and use belong to each volume
  if (many) {
    $('vols').replaceChildren(el('tr', {}, ...['Volume', 'Storeys', 'GEA m²'].map(x => el('th', { textContent: x }))), ...b.tiers.map((v, i) => {
      const d = el('span', { className: 'dot' }); d.style.background = M.useOf(v.use).colour;
      const q = el('tr', { className: 'pick' + (v.id === t.id && !isWhole() ? ' sel' : '') }, el('td', {}, d, v.on ? `Upper ${i}` : 'Base'), el('td', { textContent: (v.on ? '+' : '') + v.storeys }), el('td', { textContent: num(area(v.outline.points) * v.storeys) }));
      q.onclick = () => select(b.id, v.id);
      return q;
    }));
  }
  if (!t.on && !$('zones').contains(document.activeElement)) zonesPanel(b, t);
  courtsPanel(b, t);
  $('bfig').replaceChildren(...(many ? [line2('Total storeys', M.storeysOf(b))] : []), line2('Height', `${fmtMm(M.heightOf(b, rules()))} mm`),
    ...(onTerrain(opt.project) ? [line2('Ground floor level', `${(groundOf(opt.project) + b.base).toFixed(2)} m AOD`), line2('Runs down to the terrain', `${fmtMm(b.foot || 0)} mm`)] : []), ...figRows(f));
}
// Courtyards of the selected volume: holes through all its storeys
function courtsPanel(b, t) {
  const id = b.id, tid = t.id, list = M.courtsOf(t), p = $('courts');
  p.hidden = isWhole();
  const rows = list.map((z, k) => {
    const x = el('button', { textContent: '×', className: 'x', title: 'Remove this courtyard' });
    x.onclick = () => change(() => { const q = find(id).tiers.find(v => v.id === tid); q.courts = q.courts.filter(v => v.id !== z.id); if (zsel === z.id) zsel = null; });
    const row = el('tr', { className: z.id === zsel ? 'on' : '', title: 'Click to edit this courtyard on the drawing' }, el('td', { textContent: `Courtyard ${k + 1}` }), el('td', { textContent: num(area(z.points)) }), el('td', {}, x));
    row.onclick = e => { if (!e.target.closest('button') && view.mode === 'plan') pickZone(z.id === zsel ? null : z.id); };
    return row;
  });
  const draw = el('button', { textContent: 'Draw a courtyard', title: 'A hole through every storey of this volume. A volume above stays whole and roofs it' });
  draw.onclick = () => { draw.blur(); if (view.mode !== 'plan') mode('plan'); setTool('draw', null, { b: id, t: tid, court: true }); };
  p.replaceChildren(el('h3', { textContent: 'Courtyards' }), ...(rows.length ? [el('table', { id: 'ctab' }, el('tr', {}, ...['', 'm²', ''].map(s => el('th', { textContent: s }))), ...rows)] : []), el('p', {}, draw));
}
// Use zones of the selected volume, each on one or more of its storeys (L00 the ground floor). The plan shows
// the zones of one storey of the selected volume, picked here; a new zone goes on that storey.
function zonesPanel(b, t) {
  const n = t.storeys, s = view.planStorey(t), id = b.id, tid = t.id, { rest } = view.zones(t) || { rest: M.netArea(t) };
  const zone = zid => find(id)?.tiers.find(x => x.id === tid)?.groundZones.find(z => z.id === zid);
  const levels = (from, v, title) => { const e = el('select', { className: 'zl', title }, ...Array.from({ length: n - from }, (_, k) => el('option', { value: from + k, textContent: M.levelName(from + k) }))); e.value = v; return e; };
  const show = v => { view.zlev = { t: tid, s: v }; refresh(); };
  const rows = t.groundZones.map(z => {
    const [a0, a1] = M.zoneSpan(t, z);
    let a = 0; // over all its storeys; where a later zone takes part of a storey, that part is not counted here
    for (let k = a0; k < a1; k++) a += view.zones(t, k)?.parts.find(p => p.z === z)?.area || 0;
    const use = el('select', { title: 'Use' }, ...M.USES.map(u => el('option', { value: u.id, textContent: u.name })));
    use.value = z.use; use.onchange = () => { use.blur(); change(() => { zone(z.id).use = use.value; last.zone = use.value; }); };
    const d = el('span', { className: 'dot' }); d.style.background = M.useOf(z.use).colour;
    let lv = el('span', { className: 'note', textContent: 'L00' });
    if (n > 1) {
      const lo = levels(0, a0, 'Lowest level of this zone'), hi = levels(a0, a1 - 1, 'Highest level of this zone');
      lo.onchange = () => { const v = +lo.value; lo.blur(); view.zlev = { t: tid, s: v }; change(() => { const q = zone(z.id); q.storeys = Math.max(1, a1 - v); q.from = v; }); };
      hi.onchange = () => { const v = +hi.value; hi.blur(); change(() => { zone(z.id).storeys = v - a0 + 1; }); };
      lv = el('span', { className: 'zlv', title: 'From the lowest level to the highest' }, lo, '–', hi);
    }
    const x = el('button', { textContent: '×', className: 'x', title: 'Remove this zone' });
    x.onclick = () => change(() => { const q = find(id).tiers.find(v => v.id === tid); q.groundZones = q.groundZones.filter(v => v.id !== z.id); });
    const row = el('tr', { className: (z.id === zsel ? 'on' : '') + (s >= a0 && s < a1 ? '' : ' away'), title: 'Click to edit this zone on the drawing' }, el('td', {}, d, use), el('td', {}, lv), el('td', { textContent: num(a) }), el('td', {}, x));
    row.onclick = e => {
      if (e.target.closest('select, input, button') || view.mode !== 'plan') return;
      if (z.id !== zsel && !(s >= a0 && s < a1)) view.zlev = { t: tid, s: a0 }; // to its storey, to edit it there
      pickZone(z.id === zsel ? null : z.id);
    };
    return row;
  });
  const draw = el('button', { textContent: 'Draw a zone', title: `On ${M.levelName(s)}. Draw it a little past the facade: only the part inside counts, so it still reaches the facade when the outline is stretched` });
  draw.onclick = () => { draw.blur(); if (view.mode !== 'plan') mode('plan'); setTool('draw', null, { b: id, t: tid, s }); };
  const pick = n > 1 ? levels(0, s, 'The storey whose zones the plan shows') : null;
  if (pick) pick.onchange = () => { const v = +pick.value; pick.blur(); zsel = null; show(v); };
  const name = M.useOf(t.use).name.toLowerCase();
  $('zones').replaceChildren(el('h3', { textContent: 'Use zones' }),
    ...(pick ? [el('label', { className: 'row', title: 'The plan shows the zones of this storey; a new zone goes on it' }, 'Plan at', pick)] : []),
    ...(rows.length ? [el('table', { id: 'ztab' }, el('tr', {}, ...[['Use'], ['Levels'], ['m²', 'Over all its levels'], ['']].map(([q, tip]) => el('th', { textContent: q, title: tip || '' }))), ...rows),
      el('p', { className: 'note', textContent: `On ${M.levelName(s)}, the other ${num(rest)} m² are ${name}.` })]
      : [el('p', { className: 'note', textContent: `All ${name}. Give part of a storey another use:` })]),
    el('p', {}, draw));
}
// A strip along the selected side, or along the next side clicked
function askStrip() {
  if (view.part?.k === 'side') return addStrip(view.part.i);
  if (view.mode === '3d' && !view.foot) setFoot(tier);
  zoneAsk = true; hint();
}
function addStrip(i) {
  zoneAsk = false;
  const b = find(sel), t = act(b);
  if (!t || t.on) return hint();
  const use = last.zone || (t.use === 'retail' ? 'residential' : 'retail');
  const id = M.zoneId();
  change(() => { t.groundZones.push({ id, type: 'strip', side: i, depth: last.depth || 10, use }); });
  view.part = null; view.hot = -1; if (view.mode === 'plan') pickZone(id); hint();
}
const line2 = (a, v) => el('tr', {}, el('td', { textContent: a }), el('td', { textContent: v }));
// Figures of the whole selection; parking stays apart unless it is all there is
function figRows(f) {
  const r = line2, pk = f.byUse.parking, park = !f.total.gea, a = park ? pk : f.total;
  return [r('Footprint', `${num(f.footprint)} m²`), r('GEA', `${num(a.gea)} m²`), r('GIA', `${num(a.gia)} m²`), ...(park ? [] : [r('NIA', `${num(a.nia)} m²`)]), ...(!park && pk.gea ? [r('Parking GEA', `${num(pk.gea)} m²`)] : []),
    ...(f.byUse.residential.gea ? f.homes.map(h => r(`Homes at ${h.m2} m²`, num(h.n))) : [])];
}
function list() {
  if (!opt.buildings.length) return $('list').replaceChildren(el('p', { className: 'note', textContent: 'None yet.' }));
  const hit = new Map([...M.tooClose(opt.buildings).map(x => [x, 'Closer to another building than the clearance']), ...M.overlaps(opt.buildings).map(x => [x, 'Overlaps another building'])].flatMap(([x, s]) => [[x.a.id, s], [x.b.id, s]]));
  for (const c of restrict.hits()) if (!hit.has(c.b.id)) hit.set(c.b.id, `Inside ${c.r.name}`);
  for (const c of site.hits()) if (!hit.has(c.b.id)) hit.set(c.b.id, (opt.project.sites || []).length > 1 ? 'Outside the site boundaries' : 'Outside the site boundary');
  const sunH = hours.perBuilding?.() ?? null, h0 = rules().homeSizes[0], ht = x => `${num(x.thr)} h`; // sun hours per building, from the last calculation (hours.js)
  const head = [['Name'], ['Storeys'], ['GEA m²'], ['Homes', `Homes at ${h0} m² NIA, as in the figures above`]];
  const sunHead = sunH ? [['☀ Facade m²', 'Sun hours: area of facade (vertical faces) not against another volume'], [`≥ ${ht(sunH)}`, `Sun hours: share of that facade with at least ${ht(sunH)} of direct sun, ${sunH.label}`], ['Mean h', `Sun hours: mean hours of direct sun on that facade, ${sunH.label}`]] : [];
  const t = el('table', { className: sunH ? 'withsun' + (sunH.stale ? ' sunold' : '') : '' }, el('tr', {}, ...head.map(([x, tip]) => el('th', { textContent: x, title: tip || '' })),
    ...sunHead.map(([x, tip]) => el('th', { className: 'sunc', textContent: x, title: tip + (sunH.stale ? '. Out of date: the option changed after the calculation' : '') }))));
  for (const b of byName(opt.buildings)) {
    const dots = [...new Set(b.tiers.map(q => q.use))].map(u => { const d = el('span', { className: 'dot' }); d.style.background = M.useOf(u).colour; return d; });
    const r = el('tr', { className: 'pick' + (b.id === sel || more.includes(b.id) ? ' sel' : '') }, el('td', {}, ...dots, b.name, ...(hit.has(b.id) ? [el('span', { className: 'hit', textContent: ' \u26a0\ufe0e', title: hit.get(b.id) })] : [])), el('td', { textContent: M.storeysOf(b) }),
      el('td', { textContent: num(b.tiers.reduce((s, q) => s + area(q.outline.points) * q.storeys, 0)) }),
      el('td', { textContent: (n => n >= 0.5 ? num(n) : '–')(M.figures([b], rules()).homes[0].n) }));
    if (sunH) { const p = sunH.by.get(b.id); r.append(...(p?.a ? [num(p.a), `${num(p.pct)} %`, p.mean.toFixed(1)] : ['–', '–', '–']).map(x => el('td', { className: 'sunc', textContent: x }))); }
    if (b.pinned) r.firstChild.append(pinMark());
    r.onclick = e => (e.shiftKey ? toggleSel(b.id) : select(b.id));
    t.append(r);
  }
  $('list').replaceChildren(t);
}
function underPanel() {
  const box = $('unders');
  box.replaceChildren();
  const loaded = new Set(underlays.map(u => u.name)), miss = opt.project.underlays.filter(u => !loaded.has(u.name));
  for (const u of underlays) {
    const on = el('input', { type: 'checkbox', checked: u.on, title: 'Show' }), col = el('input', { type: 'color', value: u.colour, title: 'Colour', hidden: u.own });
    const own = el('select', { title: 'Colours' }, el('option', { value: '1', textContent: 'Layer colours' }), el('option', { value: '', textContent: 'One colour' }));
    own.value = u.own ? '1' : '';
    own.onchange = () => { u.own = !!own.value; col.hidden = u.own; for (const b of boxes) paint(b); view.showLayers(); keepLook(u); };
    const paint = b => { b.d.style.background = u.own ? hex(b.l.colour) : u.colour; };
    on.onchange = () => { u.on = on.checked; view.showLayers(); keepLook(u); };
    col.oninput = () => { u.colour = col.value; for (const b of boxes) paint(b); view.showLayers(); };
    col.onchange = () => keepLook(u);
    const x = el('button', { textContent: 'Remove' });
    x.onclick = () => {
      underlays = underlays.filter(v => v !== u);
      change(() => { opt.project.underlays = opt.project.underlays.filter(v => v.name !== u.name); });
      view.setUnderlays(underlays); underPanel(); refresh();
    };
    const rows = u.layers.map((l, i) => ({ l, i })).filter(q => q.l.count).sort((a, b) => a.l.name.localeCompare(b.l.name));
    const boxes = rows.map(({ l }) => {
      const c = el('input', { type: 'checkbox', checked: l.on });
      c.onchange = () => { l.on = c.checked; view.showLayers(); keepLook(u); };
      const d = el('span', { className: 'dot' });
      return { l, c, d, e: el('label', {}, c, d, l.name) };
    });
    boxes.forEach(paint);
    const all = v => () => { for (const b of boxes) b.l.on = b.c.checked = v; view.showLayers(); keepLook(u); };
    const a = el('button', { textContent: 'All' }), n = el('button', { textContent: 'None' });
    a.onclick = all(true); n.onclick = all(false);
    const left = Object.entries(u.ignored).map(([k, v]) => `${num(v)} ${k}`).join(', ');
    box.append(el('div', { className: 'under' }, el('div', { className: 'row' }, on, el('span', { className: 'nm', textContent: u.name, title: u.name }), x),
      el('div', { className: 'row cols' }, own, col),
      el('details', {}, el('summary', { textContent: `${rows.length} layer${rows.length === 1 ? "" : "s"}` }), el('div', { className: 'row' }, a, n), ...boxes.map(b => b.e)),
      ...(left ? [el('p', { className: 'note', textContent: `Not shown: ${left}.` })] : []),
      ...(u.parcels ? [el('p', { className: 'note', textContent: `${num(u.parcels.length)} parcels: indicative extent of each registered title, not the legal boundary. ${CREDIT}` })] : []),
      ...(kcaLayers(u) ? [el('p', {}, Object.assign(el('button', { textContent: 'Import masses', title: 'Import the buildings, site boundary and no-build areas drawn on its KCA layers' }), { onclick: () => buildFrom(u) }))] : [])));
  }
  if (!underlays.length && !miss.length) box.append(el('p', { className: 'note', textContent: 'None yet. You can also drop a DXF on the drawing.' }));
  const coming = miss.filter(u => bringing.has(u.id)), gone = miss.filter(u => !bringing.has(u.id));
  const again = gone.find(u => u.parcels), files = gone.filter(u => !u.parcels);
  if (coming.length) box.append(el('p', { className: 'note', textContent: `Bringing back ${coming.map(u => u.name).join(', ')}…` }));
  if (files.length) box.append(el('p', { className: 'note', textContent: `Drawn over: ${files.map(u => u.name).join(', ')}. There is no copy on this computer: load ${files.length > 1 ? 'them' : 'it'} once and ${files.length > 1 ? 'they come' : 'it comes'} back by ${files.length > 1 ? 'themselves' : 'itself'} from then on.` }));
  if (again) box.append(el('p', { className: 'note' }, 'There is no copy of the HMLR parcels on this computer. ', Object.assign(el('button', { textContent: 'Fetch them again' }), { onclick: () => addParcels(again.parcels) })));
}

// ---------- underlays ----------
// Each one is kept in this browser (keep.js) and comes back with the option that lists it, shown as it was there
const copies = makeKeep(() => new Set([...underlays, ...opt.project.underlays].map(u => u.id).filter(Boolean))), bringing = new Set(); // bringing: ids on their way
const keepLook = u => { if (u.id) copies.look(u, opt.name); };
const isListed = u => opt.project.underlays.some(v => v.name === u.name && (!v.id || v.id === u.id)); // no id: an option saved before the copies
async function keepUnder(u) { if (!await copies.put(u, opt.name)) toast(`This browser could not keep a copy of ${u.name}, so it will need loading again after a refresh.`, 9000); }
// The option's entry for u, in its place if it was there, so loading the same file again changes nothing
function listUnder(entry) {
  const l = opt.project.underlays, i = l.findIndex(v => v.name === entry.name);
  opt.project.underlays = i < 0 ? [...l, entry] : l.map((v, k) => (k === i ? entry : v));
}
// The underlays shown are those the option lists: others go, and those missing come back from their copy.
// looks: also set those already here as this option had them. Says how many files have no copy here.
async function matchUnders(looks = false) {
  const here = underlays.filter(isListed), miss = opt.project.underlays.filter(v => typeof v.id === 'string' && !here.some(u => u.name === v.name) && !bringing.has(v.id)), name = opt.name;
  if (here.length !== underlays.length) { underlays = here; view.setUnderlays(underlays); underPanel(); }
  if (!miss.length && !looks) return 0;
  for (const v of miss) bringing.add(v.id);
  if (miss.length) underPanel();
  const old = looks ? await Promise.all(here.map(u => u.id && copies.get(u.id, name, true))) : [];
  const got = await Promise.all(miss.map(v => copies.get(v.id, name)));
  for (const v of miss) bringing.delete(v.id);
  old.forEach((k, i) => k && setLook(here[i], k.look));
  const blank = !box(true), add = [];
  miss.forEach((v, i) => {
    if (!got[i] || underlays.some(u => u.name === v.name)) return; // no copy, or loaded meanwhile
    const u = new Underlay(v.name, got[i].d, 1);
    u.id = v.id; if (got[i].d.parcels) u.parcels = got[i].d.parcels;
    setLook(u, got[i].look);
    if (isListed(u)) add.push(u); // not if another option was opened meanwhile
  });
  if (add.length) {
    const at = u => opt.project.underlays.findIndex(v => v.name === u.name);
    underlays = [...underlays, ...add].sort((a, b) => at(a) - at(b));
    if (blank) view.near([(add[0].box[0] + add[0].box[2]) / 2, (add[0].box[1] + add[0].box[3]) / 2]);
    view.setUnderlays(underlays);
    if (blank) view.fit(box(true));
  } else if (looks) view.showLayers();
  underPanel(); refresh();
  return opt.project.underlays.filter(v => !v.parcels && !underlays.some(u => u.name === v.name)).length;
}
const readDxf = file => new Promise((ok, no) => {
  const w = new Worker(new URL('./dxfw.js', import.meta.url), { type: 'module' });
  const end = f => v => { w.terminate(); f(v); };
  w.onmessage = e => (e.data.ok ? end(ok)(e.data.ok) : end(no)(new Error(e.data.error)));
  w.onerror = () => end(no)(new Error('This DXF could not be read.'));
  file.arrayBuffer().then(b => w.postMessage(b, [b]), end(no));
});
function askUnits(name, d) {
  const known = { 1: '0.0254', 2: '0.3048', 4: '0.001', 5: '0.01', 6: '1' }[d.units], b = d.box;
  const w = Math.max(b[2] - b[0], b[3] - b[1]);
  $('uname').textContent = name;
  $('uunit').value = known || (w > 10000 ? '0.001' : '1');
  const size = () => {
    const k = Number($('uunit').value);
    $('usize').textContent = `${known ? 'Units read from the file.' : 'The file does not say its units, so this is a guess.'} At this setting the drawing is ${num((b[2] - b[0]) * k)} m wide and ${num((b[3] - b[1]) * k)} m high.`;
  };
  $('uunit').onchange = size; size();
  return new Promise(ok => {
    const q = $('dunits');
    q.returnValue = '';
    q.onclose = () => ok(q.returnValue === 'ok' ? Number($('uunit').value) : null);
    q.showModal();
  });
}
let loading = false;
async function loadDxf(files, imp = false) { // imp: from Import DXF, which says when there is nothing to build
  if (loading) return;
  loading = true;
  for (const f of files) {
    try {
      toast(`Reading ${f.name}…`, 60000);
      const d = await readDxf(f);
      $('toast').hidden = true;
      const k = await askUnits(f.name, d);
      if (!k) continue;
      const id = idOf(new Uint8Array(await f.arrayBuffer()), k), u = Object.assign(new Underlay(f.name, d, k), { id }), old = underlays.find(v => v.name !== f.name), c = v => [(v.box[0] + v.box[2]) / 2, (v.box[1] + v.box[3]) / 2];
      u.colour = ['#7c8794', '#b4532a', '#3f7d58', '#7a5aa6'].find(v => !underlays.some(x => x.colour === v && x.name !== f.name)) || u.colour;
      const work = old ? c(old) : opt.buildings.length ? opt.buildings[0].tiers[0].outline.points[0] : null;
      underlays = [...underlays.filter(v => v.name !== f.name), u];
      change(() => listUnder({ name: f.name, metresPerUnit: k, id }));
      keepUnder(u);
      if (!work) view.near(c(u));
      view.setUnderlays(underlays);
      if (!work) view.fit(u.box);
      underPanel(); refresh();
      if (work && dist(work, c(u)) > 20000) toast(`${f.name} is ${num(dist(work, c(u)) / 1000)} km from the rest. Check its units and coordinates.`, 9000);
      if (kcaLayers(u)) await buildFrom(u);
      else if (imp) toast(`${f.name} has no KCA layers with lines on them, so it came in as context only. See the layer guide under Underlays.`, 9000);
    } catch (e) { toast(`${f.name}: ${e.message}`, 8000); }
  }
  loading = false;
}

// ---------- masses from a CAD plan (imp.js) ----------
// A DXF drawn to the KCA layers builds buildings, the site boundary and no-build areas. What was put right
// and what was left out stay listed under Import checks; a click shows where it is.
let checks = { name: '', list: [] }, look = null;
const kcaLayers = u => u.layers.some(l => l.count && ['site', 'nobuild', 'court', 'mass', 'bad'].includes(layerKind(l.name)?.kind));
const plural = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;
function askBuild(u, pl) {
  const vols = pl.buildings.reduce((s, b) => s + b.tiers.length, 0), courts = pl.buildings.reduce((s, b) => s + b.tiers.reduce((x, t) => x + (t.courts?.length || 0), 0), 0);
  $('iname').textContent = `${u.name} is drawn to the KCA layers. Importing it adds:`;
  $('iwhat').replaceChildren(...[
    pl.buildings.length && plural(pl.buildings.length, 'building') + (vols > pl.buildings.length ? ` (${vols} volumes)` : '') + (courts ? `, with ${plural(courts, 'courtyard')}` : ''),
    pl.sites.length && (pl.sites.length > 1 ? `${pl.sites.length} site boundaries` : 'the site boundary') + (opt.project.sites?.length ? `, in place of the current ${opt.project.sites.length > 1 ? 'ones' : 'one'}` : ''),
    pl.restricted.length && plural(pl.restricted.length, 'no-build area'),
  ].filter(Boolean).map(s => el('li', { textContent: s[0].toUpperCase() + s.slice(1) })));
  if (!$('iwhat').children.length) $('iwhat').append(el('li', { textContent: 'Nothing: every outline on the KCA layers has a problem.' }));
  const before = opt.buildings.filter(b => b.src === u.name).length + (opt.project.restricted || []).filter(r => r.src === u.name).length;
  $('irep').hidden = !before; $('irepc').checked = true;
  $('ireps').textContent = `Replace what was built from ${u.name} before (${plural(before, 'item')})`;
  $('inote').textContent = [pl.fixed.length && `${plural(pl.fixed.length, 'small fault')} put right.`, pl.warn.length && `${plural(pl.warn.length, 'problem')}: left out.`].filter(Boolean).join(' ')
    + (pl.fixed.length || pl.warn.length ? ' Each one is listed under Import checks; click it to see where it is.' : 'No faults found.');
  return new Promise(ok => { const q = $('dimp'); q.returnValue = ''; q.onclose = () => ok(q.returnValue === 'ok'); q.showModal(); });
}
async function buildFrom(u) {
  let pl = readPlan(u, { buildings: opt.buildings.filter(b => b.src !== u.name), project: opt.project }); // names as if what came from this file before were gone
  if (!pl.found) return toast(`${u.name} has nothing on the KCA layers outside the legend, so it came in as context only. See the layer guide under Underlays.`, 9000);
  if (!await askBuild(u, pl)) return;
  if (!$('irepc').checked) pl = readPlan(u, opt); // kept: the new ones take other names
  for (const x of [...pl.buildings, ...pl.restricted]) x.src = u.name; // the file it came from, so loading it again can replace it
  if (pl.buildings.length || pl.sites.length || pl.restricted.length) {
    const swap = !$('irep').hidden && $('irepc').checked;
    change(() => {
      if (swap) {
        opt.buildings = opt.buildings.filter(b => b.src !== u.name);
        opt.project.restricted = (opt.project.restricted || []).filter(r => r.src !== u.name);
        if (sel && !find(sel)) sel = null;
      }
      opt.buildings.push(...pl.buildings);
      if (pl.sites.length) opt.project.sites = pl.sites;
      if (pl.restricted.length) opt.project.restricted = [...(opt.project.restricted || []), ...pl.restricted];
    });
    let b = null;
    for (const q of pl.buildings) for (const t of q.tiers) b = joinBounds(b, bounds(t.outline.points));
    for (const q of pl.sites) b = joinBounds(b, bounds(q.points));
    if (b) { if (view.mode !== 'plan') mode('plan'); view.fit(b); }
    // The KCA layers are now masses: hidden in the underlay, which stays as context. The file is not linked.
    for (const l of u.layers) if (['site', 'nobuild', 'court', 'mass'].includes(layerKind(l.name)?.kind)) l.on = false;
    view.showLayers(); keepLook(u); underPanel();
  }
  checks = { name: u.name, list: [...pl.warn.map(x => ({ ...x, bad: true })), ...pl.fixed] }; look = null;
  showChecks();
}
function showChecks() {
  const { name, list } = checks;
  $('ibox').hidden = !list.length; if (list.some(c => c.bad)) stages?.open('imported'); else stages?.refresh();
  if (!list.length) return $('ilist').replaceChildren();
  const bad = list.filter(c => c.bad).length, clear = el('button', { textContent: 'Clear', title: 'Clear this list' });
  clear.onclick = () => { checks = { name: '', list: [] }; look = null; showChecks(); view.draw(); };
  $('ilist').replaceChildren(el('p', { className: 'note', textContent: `${name}: ${bad ? `${plural(bad, 'problem')} left out` : 'nothing left out'}, ${plural(list.length - bad, 'fault')} put right.` }),
    el('ul', {}, ...list.map(c => {
      const r = el('li', { className: (c.bad ? 'bad' : 'ok') + (c === look ? ' sel' : ''), textContent: (c.bad ? '⚠︎ ' : '✓ ') + c.text, title: 'Show where it is' });
      r.onclick = () => { look = c; if (view.mode !== 'plan') mode('plan'); view.fit(c.box); showChecks(); view.draw(); };
      return r;
    })), el('p', {}, clear));
}
// The one being looked at, in orange on the plan (drawn after everything else: see the end of this file)
function drawLook() {
  if (!look || view.mode !== 'plan') return;
  const g = view.g, p = look.pts.map(q => view.toScreen(q));
  g.save(); g.strokeStyle = '#ea580c'; g.lineWidth = 3; g.setLineDash([8, 5]);
  if (p.length > 2) { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.stroke(); }
  g.setLineDash([]);
  if (p.length <= 2) for (const [x, y] of p) { g.beginPath(); g.arc(x, y, 10, 0, 2 * Math.PI); g.stroke(); }
  g.restore();
}

// ---------- open and save ----------
const types = [{ description: 'Massing option', accept: { 'application/json': ['.json'] } }];
async function save() {
  stopDraw();
  document.activeElement?.blur?.();
  const text = snapText(), data = JSON.stringify(pics.withData(opt), null, 1), name = opt.name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Option';
  try {
    if (window.showSaveFilePicker) {
      handle ||= await showSaveFilePicker({ suggestedName: `${name}.json`, types });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      toast(`Saved to ${handle.name}.`);
    } else {
      const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: `${name}.json` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast('Saved to your downloads folder.');
    }
    saved = text; refresh();
  } catch (e) {
    if (e.name === 'AbortError') return;
    handle = null;
    toast(`Not saved: ${e.message} Press Save again to choose another place.`, 9000);
  }
}
const leaveOk = () => snapText() === saved || !opt.buildings.length || confirm('This option has changes that are not saved. Continue without saving?');
function load(o, h) {
  pics.take(o); // the images in the file, kept apart from the option
  stopDraw(); endLen(false); view.part = null; secs?.drop(); secs?.out(false);
  opt = o; handle = h; sel = null; undo = []; redo = []; seatAll(opt); saved = snapText();
  underPanel(); refresh(); view.placed = false; planWas = null; view.fit(box(false)); sun.refresh();
  if (!opt.buildings.length) stages.go('setup'); else if (stages.now === 'setup') stages.go('draw');
  matchUnders(true);
}
async function open() {
  if (!leaveOk()) return;
  if (!window.showOpenFilePicker) return $('fopt').click();
  let h;
  try { [h] = await showOpenFilePicker({ types }); } catch { return; }
  try { load(M.readOption(await (await h.getFile()).text()), h); } catch (e) { toast(e.message, 8000); }
}
$('fopt').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  try { if (f) load(M.readOption(await f.text()), null); } catch (x) { toast(x.message, 8000); }
};

// ---------- view ----------
function box(all) {
  let b = null;
  for (const q of opt.buildings) for (const t of q.tiers) b = joinBounds(b, bounds(t.outline.points));
  if (all || !b) for (const u of underlays) if (u.on) b = joinBounds(b, u.box);
  if (all || !b) for (const q of opt.project.sites || []) b = joinBounds(b, bounds(q.points));
  if ((all || !b) && pics.bounds().length) b = joinBounds(b, bounds(pics.bounds())); // images under the plan
  const e = view.crop?.extent(); // no further than the model extent, but always all of our buildings
  if (e && b) { const c = [Math.max(b[0], e[0]), Math.max(b[1], e[1]), Math.min(b[2], e[2]), Math.min(b[3], e[3])]; b = c[0] < c[2] && c[1] < c[3] ? c : e; for (const q of opt.buildings) for (const t of q.tiers) b = joinBounds(b, bounds(t.outline.points)); }
  return b;
}
const here = () => box(false) || [view.c[0] - 100, view.c[1] - 100, view.c[0] + 100, view.c[1] + 100];
function setFoot(id) { // edit the footprint of the selected volume in 3D, or stop
  view.foot = id; view.part = null; view.hot = -1; view.gripOn = null; view.snap = null;
  $('gl').style.cursor = ''; $('xy').textContent = '';
  refresh();
}
function mode(m) {
  if (m === view.mode) return;
  if (view.foot) setFoot(null);
  endLen(false); endTag(false); view.part = null; view.hot = -1; zsel = null;
  if (m === '3d' || shifting(tool)) { stopDraw(); setTool('select'); }
  view.snap = null; secs?.drop(); if (m === 'plan') secs?.out(); // a section stays open only in 3D
  view.setMode(m, here());
  $('plan').setAttribute('aria-pressed', m === 'plan'); $('v3d').setAttribute('aria-pressed', m === '3d');
  $('xy').textContent = ''; $('lens').hidden = m !== '3d'; showFrame(); views?.close();
  sun.refresh(); legend();
  hint();
}
function select(id, tid = null, all = false) {
  if (id === sel && !more.length && isWhole() === all && (!id || act(find(id)).id === (tid ?? find(id).tiers[0].id))) return;
  sel = id; tier = tid; whole = all ? id : null; more = []; zsel = null; view.part = null; view.hot = -1; if (id) { notes.drop(); restrict.drop(); site.drop(); spaces.drop(); } refresh();
}
// A click on a building: first the whole of it, if it has several volumes; then the volume clicked
function clickSel(id, tid) {
  const b = id && find(id);
  if (!b) return select(null);
  if (b.tiers.length > 1 && (id !== sel || more.length)) return select(id, null, true);
  return select(id, tid);
}
// Tab: the volume below the selected one, under the cursor where there is one; from the lowest, back to the top
function nextDown() {
  const b = find(sel), t = act(b), top = M.topStoreys(b), w = view.toWorld(...mouse);
  const here = b.tiers.filter(q => inside(w, q.outline.points)).sort((p, q) => top.get(q.id) - top.get(p.id));
  const list = here.some(q => q.id === t.id) ? here : [...b.tiers].sort((p, q) => top.get(q.id) - top.get(p.id));
  const i = isWhole() ? -1 : list.findIndex(q => q.id === t.id), n = list[(i + 1) % list.length];
  if (n && (isWhole() || n.id !== t.id)) { select(sel, n.id); toast(`${n.on ? 'Volume' : 'Base'} of ${b.name}, ${n.storeys} storeys. Tab goes on down.`); }
}
function toggleSel(id) { // Shift+click
  if (!sel) return select(id);
  if (id === sel) { sel = more.shift() ?? null; tier = null; }
  else more = more.includes(id) ? more.filter(i => i !== id) : [...more, id];
  view.part = null; view.hot = -1; refresh();
}
function remove() {
  const b = find(sel), t = act(b);
  if (pinBlock()) return;
  view.part = null;
  if (!b) return;
  if (t.on && !more.length) return change(() => { const gone = M.above(b, t.id); b.tiers = b.tiers.filter(x => !gone.has(x.id)); tier = t.on; });
  const gone = [sel, ...more];
  change(() => { opt.buildings = opt.buildings.filter(x => !gone.includes(x.id)); sel = null; });
}
// ---------- pin ----------
// What Pin and Unpin act on: the selected note, restricted area or ground floor zone, else the selected buildings
function pinTargets() {
  const n = notes.sel && (opt.notes || []).find(x => x.id === notes.sel);
  if (n) return [{ o: n, name: n.type === 'dim' ? 'The dimension' : n.type === 'angle' ? 'The angle' : n.type === 'line' ? 'The reference line' : 'The note' }];
  const r = restrict.sel && (opt.project.restricted || []).find(x => x.id === restrict.sel);
  if (r) return [{ o: r, name: r.name }];
  if (spaces.selected()) return [{ o: spaces.selected(), name: spaces.selected().name }];
  if (site.selected()) return [{ o: site.selected(), name: site.selected().name }];
  const z = zoneOf();
  if (z) return [{ o: z.z, name: 'The zone' }];
  return (sel ? [sel, ...more] : []).map(find).filter(Boolean).map(b => ({ o: b, name: b.name }));
}
// A pinned building in the selection stops the action and says so
function pinBlock() { const p = [sel, ...more].map(find).find(q => q?.pinned); if (p) toast(pin.say(p.name)); return !!p; }
const pinMark = () => el('span', { title: 'Pinned', style: 'color:#374151;margin-left:5px', innerHTML: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><g transform="rotate(36 6 6)" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"><circle cx="6" cy="3" r="2.3" fill="currentColor" stroke="none"/><path d="M3 5.6h6M6 5.6v5"/></g></svg>' });
function pinBtn(list) {
  const on = list.every(b => b.pinned), e = el('button', { textContent: on ? 'Unpin' : 'Pin', title: on ? 'Free it to be moved and changed again (UP)' : 'Stop it being moved or changed by accident (PN)' });
  e.onclick = () => pin.set(pinTargets(), !on);
  return e;
}
// Why a volume cannot take this outline, or null. Not asked of a building that was already wrong.
function misfit(b, t, points) {
  const was = t.outline.points;
  if (M.stackError(b)) return null;
  t.outline.points = points;
  const e = M.stackError(b);
  t.outline.points = was;
  return e;
}

// ---------- several volumes in one building ----------
function askJoin() {
  const list = [sel, ...more].map(find), ways = [M.joinBuildings(list, false), M.joinBuildings(list, true)];
  if (ways.every(w => w.error)) return toast(ways[1].error, 7000);
  const d = $('djoin'), radio = [$('jground'), $('jtop')];
  ways.forEach((w, i) => {
    radio[i].disabled = !!w.error;
    $(i ? 'jtops' : 'jgrounds').textContent = w.error || w.changes.map(c => `${c.name}: ${c.now} storey${c.now === 1 ? '' : 's'} above${c.over ? ', overhanging' : ''}`).join(', ');
  });
  radio[ways[0].error ? 1 : 0].checked = true;
  d.returnValue = '';
  d.onclose = () => {
    if (d.returnValue !== 'ok') return;
    const b = ways[radio[1].checked ? 1 : 0].building, gone = list.map(x => x.id);
    view.part = null;
    change(() => { opt.buildings = opt.buildings.flatMap(x => (x.id === b.id ? [b] : gone.includes(x.id) ? [] : [x])); sel = b.id; tier = null; more = []; });
    toast(`${list.map(x => x.name).join(', ')} are now one building, ${b.name}.`);
  };
  d.showModal();
}
function split() {
  const b = find(sel);
  if (!b || b.tiers.length < 2) return;
  const list = M.splitBuilding(opt, b);
  view.part = null;
  change(() => { opt.buildings = opt.buildings.flatMap(x => (x === b ? list : [x])); tier = null; });
  toast(`Now ${list.map(x => x.name).join(', ')}. Their storeys count from the ground again.`, 7000);
}
// Delete key: the selected corner if there is one, else the building
function removeKey() {
  if (notes.remove() || site.remove() || restrict.remove() || spaces.remove()) return hint();
  const p = outline(), i = (view.mode === 'plan' || view.foot) && view.part?.k === 'corner' ? view.part.i : -1, s = zoneOf();
  if (s && i < 0) { zsel = null; view.part = null; return change(() => { if (s.court) s.t.courts = s.t.courts.filter(q => q !== s.z); else s.t.groundZones = s.t.groundZones.filter(q => q !== s.z); }); } // the zone, not the building
  if (s) {
    if (p.length < 4) return toast(`A ${s.court ? 'courtyard' : 'zone'} needs at least three corners.`);
    const q = p.filter((_, k) => k !== i);
    if (!outlineOk(q)) return toast('Without this corner the zone would cross or touch itself.');
    view.part = null; view.hot = -1; change(() => { s.z.points = q; }); return hint();
  }
  if (i < 0 || !p) return remove();
  if (p.length < 4) return toast('An outline needs at least three corners.');
  const q = p.filter((_, k) => k !== i);
  if (!outlineOk(q)) return toast('Without this corner the outline would cross or touch itself.');
  const b = find(sel), t = act(b), e = misfit(b, t, q);
  if (e) return toast(e);
  view.part = null; view.hot = -1;
  change(() => { t.outline.points = q; });
  hint();
}

// ---------- copy and paste ----------
let clip = null;
function copy() {
  const b = find(sel);
  if (!b || more.length) return toast(b ? 'Select only one building to copy it.' : 'Select a building to copy it.');
  clip = structuredClone(b);
  toast(`${b.name} copied. Ctrl+V pastes it at the cursor.`);
}
// Centred on w if it is free there, else in the next free place to the right of the original
function paste(src, w = null) {
  if (!src || drag || pts.length || busy()) return;
  const b = bounds(src.tiers.flatMap(t => t.outline.points)), c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], r = v => Math.round(v * 10) / 10;
  const make = (dx, dy) => { const n = M.copyBuilding(opt, src, r(dx), r(dy)); return opt.buildings.some(q => M.overlaps([q, n]).length) ? null : n; };
  let n = w && make(w[0] - c[0], w[1] - c[1]);
  const here = !!n;
  for (let i = 1; !n && i < 500; i++) n = make(i * (b[2] - b[0] + 10), 0);
  if (!n) return toast('There is no free place for the copy here.');
  delete n.pinned; for (const t of n.tiers) for (const z of t.groundZones || []) delete z.pinned; // a copy starts unpinned, as in Revit
  if (tool !== 'select') setTool('select');
  view.part = null; view.hot = -1;
  change(() => { opt.buildings.push(n); sel = n.id; tier = null; more = []; });
  if (!here && view.mode === 'plan') {
    const m = n.tiers[0].outline.points[0], [x, y] = view.toScreen(m);
    if (x < 0 || y < 0 || x > view.w || y > view.h) { view.c = [...m]; view.draw(); }
  }
  hint();
}

// ---------- drawing ----------
function setTool(t, id = null, zone = null) { // id: the building a new volume goes on
  library.stop(); secs?.drop();
  if ((t === 'draw' || NOTES.includes(t) || RESTRICT.includes(t)) && view.mode === '3d') mode('plan');
  if (t !== 'draw' || id !== onto) stopDraw();
  if (t === 'select' && onto && !sel) sel = onto;
  if (t === 'select' && zoneFor && !sel) { sel = zoneFor.b; tier = zoneFor.t; }
  if (t !== 'select') zsel = null;
  tool = t; onto = t === 'draw' ? id : null; zoneFor = t === 'draw' ? zone : null; zoneAsk = false; siting = false; site.clearLook();
  if (t !== 'select') site.drop();
  if (shifting(t)) { endLen(false); document.activeElement?.blur?.(); if (view.foot) setFoot(null); view.part = null; view.hot = -1; view.gripOn = null; }
  if (t === 'draw') { endLen(false); sel = null; view.part = null; view.hot = -1; document.activeElement?.blur?.(); }
  $('select').setAttribute('aria-pressed', t === 'select'); $('draw').setAttribute('aria-pressed', t === 'draw'); $('move').setAttribute('aria-pressed', t === 'move'); $('rotate').setAttribute('aria-pressed', t === 'rotate');
  for (const n of NOTES) $(noteBtn[n]).setAttribute('aria-pressed', t === n);
  notes.setTool(NOTES.includes(t) ? t : null); restrict.setTool(RESTRICT.includes(t) ? t : null); if (t !== 'select') spaces.drop(); if (RESTRICT.includes(t)) sel = null; $('nshow').setAttribute('aria-pressed', notes.shown);
  $('ov').className = t === 'select' ? '' : 'draw'; $('gl').style.cursor = shifting(t) ? 'crosshair' : '';
  view.snap = null;
  refresh(); if (over) track();
  if (t !== 'select' && !RESTRICT.includes(t)) queueMicrotask(() => { if (tool === t && !siting) stages?.go('draw'); }); // a tool of Draw from the keyboard; drawing a site or an open space stays in its stage
}
function stopDraw() {
  pts = []; cur = null; bases = [mainAxis()]; view.draft = null; view.snap = null; view.guide = null; view.par = null; closeDim(); view.draw();
}
const edges = p => p.map((a, i) => [a, p[(i + 1) % p.length]]);
function nearSegs(p, r, skip) {
  const out = [];
  if (!view.crop || view.crop.inside(p)) for (const u of underlays) if (u.on) out.push(...u.near(p, r)); // what the model extent hides does not catch
  for (const b of opt.buildings) for (const t of b.tiers) {
    if (!skip?.has(t.id)) out.push(...edges(t.outline.points));
    if (!skip?.has(t.id)) for (const z of t.courts || []) if (!skip?.has(z.id)) out.push(...edges(z.points)); // courtyards catch too
    if (!t.on && !skip?.has(t.id)) for (const z of t.groundZones || []) if (!skip?.has(z.id)) out.push(...edges(M.zoneShape(t, z))); // ground floor zones catch too
  }
  out.push(...restrict.segs()); // and the edges of restricted areas, to draw up to them
  out.push(...spaces.segs()); // of open spaces
  out.push(...site.segs()); // and the site boundary
  out.push(...notes.segs(skip)); // and the reference lines
  if (terrB?.buildings !== false) for (const c of view.crop?.context() || opt.project.context || []) { // and the context buildings near p
    const b = bounds(c.points); if (p[0] > b[0] - r && p[0] < b[2] + r && p[1] > b[1] - r && p[1] < b[3] + r) out.push(...edges(c.points));
  }
  return out;
}
const ortho = () => orthoOn !== shift;
const startAxis = () => axisOf(find(zoneFor?.b ?? onto)); // a zone, courtyard or volume on top follows its building; a new building the active direction
function typed() { // what is in the length and angle boxes, or null when they are empty
  if ($('dim').hidden) return null;
  const n = v => { const s = v.replace(/[\s,]/g, ''); return s === '' ? null : Number(s); };
  const l = n($('dl').value), a = n($('da').value);
  return l === null && a === null ? null : { l, a };
}
// Where the next corner would go for the current mouse position and typed values
function aim() {
  const w = view.toWorld(...mouse), r = 11 / view.px(), from = pts[pts.length - 1], first = pts[0];
  if (from && typed()) {
    const { l, a } = typed();
    let u = null;
    if (a !== null) u = Number.isFinite(a) ? [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)] : null;
    else if (ortho()) u = orthoDir(from, w, bases); // a typed length with ortho on is always square
    else u = !moved && cur?.dir ? cur.dir : free(w, r, from, first).dir; // otherwise held until the mouse moves
    moved = false;
    if (!u) return cur;
    const d = l === null ? Math.max(0, (w[0] - from[0]) * u[0] + (w[1] - from[1]) * u[1]) : l / 1000;
    return { p: [from[0] + u[0] * d, from[1] + u[1] * d], dir: u, kind: null, bad: !Number.isFinite(d) };
  }
  return from ? free(w, r, from, first) : snapOn ? snapTo(w, r, nearSegs(w, r)) || { p: w } : { p: w };
}
let moved = false;
function free(w, r, from, first) {
  const dirTo = p => { const d = dist(from, p); return d > 1e-6 ? [(p[0] - from[0]) / d, (p[1] - from[1]) / d] : null; };
  if (pts.length > 2 && dist(w, first) < r) return { p: first, kind: 'Close', dir: dirTo(first) };
  const segs = snapOn ? nearSegs(w, r) : [];
  const pol = !ortho() && polar(w, r, from, first, segs);
  if (snapOn) {
    const s = snapTo(w, r, [...segs, ...pts.slice(1).map((q, i) => [pts[i], q])]);
    // Only corners and midpoints win over the square direction; a line is caught where the direction meets it
    if (s && dist(s.p, from) > 0.001 && ((!ortho() && !pol) || s.kind !== 'On line')) return { ...s, dir: dirTo(s.p) };
  }
  if (pol) return pol;
  if (ortho()) {
    const u = orthoDir(from, w, bases), on = [from[0] + u[0] * dist(from, w), from[1] + u[1] * dist(from, w)];
    const a = alongRay(from, u, w, r, snapOn ? [...segs, ...nearSegs(on, r)] : [], pts.length > 1 ? first : null);
    return { ...a, dir: u };
  }
  const d = dist(from, w), k = Math.round(d * 10) / 10, u = dirTo(w);
  return u ? { p: [from[0] + u[0] * k, from[1] + u[1] * k], dir: u, kind: null } : { p: w, dir: null };
}
// Ortho off: square to the last side, in line with it, along the main direction, or parallel or square to a line
// nearby (or to a side of the volume a zone is drawn in) catches near it, as polar tracking does
function polar(w, r, from, first, segs) {
  const px = view.px(), tol = 10 / px, list = [];
  for (const a of bases) list.push({ a, kind: pts.length > 1 ? 'last' : 'start' });
  const ds = opt.project.dirs, own = M.activeDir(opt.project);
  for (const d of [own, ...ds.filter(x => x !== own)]) list.push({ a: M.toRad(d), kind: 'main', name: ds.length > 1 && d.name !== 'Main' ? d.name : null }); // every design direction, the active one first
  const zt = zoneFor && find(zoneFor.b)?.tiers.find(t => t.id === zoneFor.t), refs = [...(zt ? edges(zt.outline.points) : []), ...(snapOn ? nearSegs(w, 60 / px) : [])];
  for (const s of refs) if (dist(s[0], s[1]) > 0.5) list.push({ a: Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0]), kind: 'ref', s });
  let best = null;
  list.forEach((c, n) => {
    for (let k = 0; k < 4; k++) {
      const u = [Math.cos(c.a + k * Math.PI / 2), Math.sin(c.a + k * Math.PI / 2)], t = (w[0] - from[0]) * u[0] + (w[1] - from[1]) * u[1];
      const off = Math.abs((w[0] - from[0]) * u[1] - (w[1] - from[1]) * u[0]) + (c.kind === 'ref' ? 1 / px : 0); // the drawing's own directions win a tie
      if (t > 0 && off < tol && (!best || off < best.off)) best = { u: u.map(v => (Math.abs(v) < 1e-12 ? 0 : v)), off, c, k };
    }
  });
  if (!best) return null;
  const { u, c, k } = best, on = [from[0] + u[0] * dist(from, w), from[1] + u[1] * dist(from, w)];
  const a = alongRay(from, u, w, r, snapOn ? [...segs, ...nearSegs(on, r)] : [], pts.length > 1 ? first : null);
  const kind = c.kind === 'last' ? (k % 2 ? 'Perpendicular' : 'In line') : c.kind === 'main' ? (c.name ? `${k % 2 ? 'Square to' : 'Along'} ${c.name}` : k % 2 ? 'Square to main' : 'Main direction') : c.kind === 'start' ? (k % 2 ? 'Square' : 'Along') : k % 2 ? 'Square to line' : 'Parallel';
  return { ...a, dir: u, guide: { p: from, u, colour: '#c2410c', kind }, par: c.kind === 'ref' && k % 2 === 0 ? c.s : null };
}
function track() {
  if (NOTES.includes(tool)) { if (view.mode === 'plan') { coords(notes.track(mouse, shift)); hint(); } return; }
  if (RESTRICT.includes(tool)) { if (view.mode === 'plan') { coords(restrict.track(mouse, shift)); hint(); } return; }
  if (tool === 'move') return trackMove();
  if (tool === 'rotate') return trackRotate();
  if (view.mode !== 'plan' || tool !== 'draw') return;
  if (siting && !pts.length && !shift && site.follow(view.toWorld(...mouse))) { view.snap = null; view.draft = null; coords(view.toWorld(...mouse)); hint(); return view.draw(); }
  site.clearLook();
  cur = aim();
  const n = pts.length, closing = cur.kind === 'Close';
  const bad = n > 0 && !closing && (cur.bad || !pathOk([...pts, cur.p], false));
  view.snap = cur.kind ? cur : null; view.guide = cur.guide || null; view.par = cur.par && pts.length ? [cur.par, [pts[pts.length - 1], cur.p]] : null;
  view.draft = n ? { pts, to: cur.p, bad } : null;
  if (n) {
    showDim(dist(pts[n - 1], cur.p), cur.dir);
  }
  coords(cur.p); hint(); view.draw();
}
function showDim(l, dir) { // length and angle beside the cursor, ready to type
  const d = $('dim'), a = dir ? (Math.atan2(dir[1], dir[0]) * 180 / Math.PI + 360) % 360 : 0;
  d.hidden = false;
  if (!d.contains(document.activeElement)) $('dl').focus({ preventScroll: true });
  $('dl').placeholder = fmtMm(l); $('da').placeholder = String(Number(a.toFixed(2)) % 360);
  d.style.left = Math.min(view.w - 290, mouse[0] + 20) + 'px'; d.style.top = Math.min(view.h - 80, mouse[1] + 26) + 'px';
}
function closeDim() { $('dl').value = ''; $('da').value = ''; $('dim').hidden = true; $('dim').classList.remove('turn'); if ($('dim').contains(document.activeElement)) document.activeElement.blur(); }
function place() {
  if (siting && !pts.length && !shift && site.follow(view.toWorld(...mouse))) return takeLine();
  cur = aim();
  if (!cur) return;
  if (cur.kind === 'Close') return finish();
  if (!pts.length) { bases = cur.angles?.length ? cur.angles : [startAxis()]; pts = [cur.p]; }
  else {
    const from = pts[pts.length - 1], d = dist(from, cur.p);
    if (typed() && !(d >= 0.1)) return toast('Lengths are in millimetres. The shortest side is 100 mm.');
    if (d < 0.001) return;
    if (pts.length > 2 && dist(cur.p, pts[0]) < 0.001) return finish();
    if (!pathOk([...pts, cur.p], false)) return toast('The outline cannot cross or touch itself.');
    pts = [...pts, cur.p];
    bases = [Math.atan2(cur.p[1] - from[1], cur.p[0] - from[0])];
  }
  closeDim(); cur = null; track();
}
function finish() {
  if (pts.length < 3) return toast('An outline needs at least three corners.');
  const p = clean(pts);
  if (!outlineOk(p)) return toast('The outline cannot cross or touch itself.');
  if (siting) {
    const g = dist(pts[pts.length - 1], pts[0]), told = (g > GAP ? `Closed with a straight side of ${fmtMm(g)} mm from the last corner to the first. ` : '') + siteTold;
    if (siting === 'space') spaces.add(p, told.trim()); else site.set(p, told.trim());
    stopDraw(); return setTool('select');
  }
  if (zoneFor) {
    const b = find(zoneFor.b), t = b?.tiers.find(x => x.id === zoneFor.t);
    if (!t) return setTool('select');
    if (zoneFor.court) {
      if (!within(p, t.outline.points)) return toast('A courtyard has to be inside the outline of its volume.');
      if (M.courtsOf(t).some(z => overlap(p, z.points))) return toast('Two courtyards cannot overlap. Make this one apart, or edit the other.');
      const before = snapText(), id = M.zoneId();
      t.courts ??= []; t.courts.push({ id, points: p });
      stopDraw(); commit(before); setTool('select'); zsel = id; refresh();
      return toast(`Courtyard of ${num(area(p))} m², through all ${t.storeys} storeys of this volume.`);
    }
    const zs = Math.min(zoneFor.s || 0, t.storeys - 1); // on the storey the plan shows
    if (!M.zoneParts({ ...t, groundZones: [{ id: 'x', type: 'drawn', points: p, use: 'retail', from: zs, storeys: 1 }] }, zs).parts[0].area) return toast('The zone has to be at least in part inside the volume.');
    const before = snapText();
    const id = M.zoneId();
    t.groundZones.push({ id, type: 'drawn', points: p, use: last.zone || (t.use === 'retail' ? 'residential' : 'retail'), from: zs, storeys: 1 });
    stopDraw(); commit(before); setTool('select'); zsel = id; return refresh();
  }
  const before = snapText(), host = find(onto);
  let b, t = null;
  if (host) {
    const h = M.holder(host, p);
    if (!h) return toast(`The new volume has to stand on ${host.name}, at least in part.`);
    b = host; t = M.newTier(p, last.storeys, last.use, h.id);
    b.tiers.push(t);
    const e = M.stackError(b);
    if (e) { b.tiers.pop(); return toast(e); }
  } else { b = M.newBuilding(opt, p, last.storeys, last.use); b.dir = M.activeDir(opt.project).id; opt.buildings.push(b); }
  stopDraw(); commit(before); setTool('select'); sel = b.id; tier = t?.id ?? null; refresh();
  $('bst').focus(); $('bst').select();
}
// The site boundary from a line of the underlay: the line clicked and those that touch it, on the same layer
let siteTold = '';
function drawSite(kind = 'site') { if (view.mode !== 'plan') mode('plan'); setTool('draw'); siting = kind; siteTold = ''; hint(); }
function takeLine() {
  const c = site.look, jumps = c.jumps ? `A gap under ${fmtMm(GAP)} mm in the line was crossed${c.jumps > 1 ? ` ${c.jumps} times` : ''}.` : '';
  const twisted = `The line on layer ${c.layer} crosses or touches itself, so it cannot be the ${siting === 'space' ? 'open space' : 'boundary'}. Hold Shift and click its corners instead.`;
  site.clearLook();
  if (c.closed) {
    const p = clean(c.points);
    if (!outlineOk(p)) return toast(twisted, 8000);
    const told = [c.gap > TOL ? `A gap of ${fmtMm(c.gap)} mm at its ends was closed.` : '', jumps].join(' ').trim();
    if (siting === 'space') spaces.add(p, told); else site.set(p, told);
    stopDraw(); return setTool('select');
  }
  if (!pathOk(c.points, false)) return toast(twisted, 8000);
  pts = c.points.map(q => [...q]); siteTold = jumps;
  const n = pts.length; bases = [Math.atan2(pts[n - 1][1] - pts[n - 2][1], pts[n - 1][0] - pts[n - 2][0])];
  toast(`The line on layer ${c.layer} is not closed: ${c.stop ? 'it splits in two, and ' : ''}its ends are ${fmtMm(c.gap)} mm apart. Click on along the ${siting === 'space' ? 'edge' : 'boundary'} to the first corner, or press Enter to close it with a straight side.`, 10000);
  closeDim(); cur = null; track();
}
function back() { if (pts.length) { pts = pts.slice(0, -1); if (!pts.length) return stopDraw(); const n = pts.length; if (n > 1) bases = [Math.atan2(pts[n - 1][1] - pts[n - 2][1], pts[n - 1][0] - pts[n - 2][0])]; else bases = [startAxis()]; cur = null; track(); } }

// ---------- move from one point to another ----------
// Always snaps, also with Snap off: it is the tool for exact moves. The option does not change until
// the second click; until then the view shows a moved copy.
// What moves: whole buildings of a group, else the selected volume with what stands on it
const movers = () => (more.length ? new Set([sel, ...more].flatMap(i => find(i).tiers.map(t => t.id))) : M.above(find(sel), act(find(sel)).id));
// Sides of the volumes that move, or of everything else, with their height in 3D, near the mouse
function sides(own) {
  const ids = movers(), d3 = view.mode === '3d', out = [];
  for (const b of opt.buildings) {
    const lv = M.tierLevels(b, rules());
    for (const t of b.tiers) if (ids.has(t.id) === own) for (const z of d3 ? [lv.get(t.id).from, lv.get(t.id).to] : [0]) out.push({ z, segs: edges(t.outline.points) });
  }
  if (!own) for (const u of underlays) if (u.on) out.push({ z: 0, segs: u.near(view.toWorld(...mouse, 0), (d3 ? 44 : 11) / view.px()) });
  if (!own && !d3) out.push({ z: 0, segs: notes.segs() }); // reference lines, in plan
  return out;
}
// Nearest corner on screen, else midpoint, else point on a line
function catchPoint(groups) {
  const best = [null, null, null], kinds = ['Corner', 'Midpoint', 'On line'];
  const take = (k, p, z) => { const d = dist(view.toScreen(p, z), mouse); if (d < (best[k]?.d ?? 11)) best[k] = { d, p, z, kind: kinds[k] }; };
  for (const { z, segs } of groups) {
    const w = view.toWorld(...mouse, z);
    for (const [a, b] of segs) { take(0, a, z); take(0, b, z); take(1, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z); take(2, nearestOnSeg(w, a, b), z); }
  }
  return best.find(Boolean) || null;
}
function aimMove() {
  const others = sides(false);
  if (!mv) {
    const s = catchPoint(sides(true)) || catchPoint(others), z = level();
    return s || { p: view.toWorld(...mouse, z), z, kind: null };
  }
  const o = mv.p, w = view.toWorld(...mouse, mv.z), go = (u, l) => [o[0] + u[0] * l, o[1] + u[1] * l], dir = p => (dist(o, p) > 1e-6 ? unit(o, p) : null);
  const s = catchPoint(others), square = shift && orthoDir(o, s && s.kind !== 'On line' ? s.p : w, [axisOf(find(sel)), mainAxis(), ...mv.angles]), v = typed();
  if (v) {
    const u = v.a !== null ? (Number.isFinite(v.a) ? [Math.cos(v.a * Math.PI / 180), Math.sin(v.a * Math.PI / 180)] : null) : square || (!moved && cur?.dir) || dir(s ? s.p : w);
    moved = false;
    const l = v.l === null ? u && Math.max(0, (w[0] - o[0]) * u[0] + (w[1] - o[1]) * u[1]) : v.l / 1000;
    return u && Number.isFinite(l) ? { p: go(u, l), z: mv.z, dir: u, kind: null } : { p: o, z: mv.z, dir: null, kind: null, bad: true };
  }
  if (square) { // level with a corner or midpoint, or up to a line
    if (s && s.kind !== 'On line') return { p: go(square, (s.p[0] - o[0]) * square[0] + (s.p[1] - o[1]) * square[1]), z: mv.z, dir: square, kind: 'Level', at: s };
    const a = alongRay(o, square, w, 11 / view.px(), others.flatMap(g => g.segs), null);
    return { ...a, z: mv.z, dir: square };
  }
  if (s) return { ...s, dir: dir(s.p) };
  const u = dir(w);
  return { p: u ? go(u, Math.round(dist(o, w) * 10) / 10) : w, z: mv.z, dir: u, kind: null };
}
// All buildings with the chosen volumes moved
function movedBy(d) {
  const ids = movers();
  return opt.buildings.map(b => (b.tiers.some(t => ids.has(t.id)) ? { ...b, tiers: b.tiers.map(t => (ids.has(t.id) ? { ...t, outline: { ...t.outline, points: t.outline.points.map(q => [q[0] + d[0], q[1] + d[1]]) } } : t)) } : b));
}
const moveError = list => (more.length || M.stackError(find(sel)) ? null : M.stackError(list.find(b => b.id === sel)));
function trackMove() {
  if (!sel) return view.draw();
  cur = aimMove();
  view.snap = cur.at || (cur.kind ? cur : null);
  if (mv) {
    const list = movedBy([cur.p[0] - mv.p[0], cur.p[1] - mv.p[1]]);
    view.path = { a: mv.p, za: mv.z, b: cur.p, zb: cur.z, bad: cur.bad || !!moveError(list) };
    view.setBuildings(list, rules());
    showDim(dist(mv.p, cur.p), cur.dir);
  }
  coords(cur.p); hint(); view.draw();
}
function placeMove(e) {
  if (!sel || (e && !mv && (e.shiftKey || e.ctrlKey || e.metaKey))) { // what to move
    const h = view.mode === '3d' ? view.pick(...mouse) : hitVolume(view.toWorld(...mouse)), id = h && (h.id || h.b.id);
    if (id) { if (sel) toggleSel(id); else select(id, h.t ? h.t.id : h.tier); }
    return;
  }
  if (!mv && pinBlock()) return;
  cur = aimMove();
  if (!cur.kind && !typed() && view.mode === '3d' && view.flatOn) return toast('Look from higher up, or click a corner.');
  if (!mv) {
    mv = { p: cur.p, z: cur.z, angles: sides(true).flatMap(g => g.segs).filter(([a, b]) => segDist(cur.p, a, b) < 0.002).map(([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0])) };
    cur = null; moved = true;
    return trackMove();
  }
  if (cur.bad) return toast('Type the distance in millimetres.');
  if (dist(cur.p, mv.p) < 1e-6) return;
  const list = movedBy([cur.p[0] - mv.p[0], cur.p[1] - mv.p[1]]), no = moveError(list);
  if (no) return toast(no);
  const before = snapText();
  opt.buildings = list; tool = 'select';
  commit(before); setTool('select');
}

// ---------- a design direction from the drawing, for a row of Settings ----------
// A click on a line takes its direction; a click on a corner or midpoint, or away from lines, starts two points.
// Settings opens again with the angle in the row, as it was left.
let pickRow = null; // the angle box of the row being picked for
function pickPoint() {
  const w = view.toWorld(...mouse), r = 11 / view.px(), s = snapTo(w, r, nearSegs(w, r)), p = s ? s.p : w;
  let rad = null;
  if (!pickAxis.length) {
    if (s?.kind === 'On line' && s.angles.length) rad = s.angles[0];
    else { pickAxis = [p]; return hint(); }
  } else {
    const a = pickAxis[0];
    if (dist(a, p) < 0.1) { toast('The two points are too close. Click a second point further away.'); return hint(); }
    rad = Math.atan2(p[1] - a[1], p[0] - a[0]);
  }
  endPick(M.fold(rad * 180 / Math.PI));
}
function endPick(deg = null) {
  pickAxis = null; view.snap = null; view.draw(); hint();
  if (pickRow && deg !== null) { pickRow.value = Number(deg.toFixed(3)); pickRow.dispatchEvent(new Event('input')); }
  pickRow = null; $('dset').returnValue = ''; $('dset').showModal();
}

// ---------- rotate about a point ----------
// As in Revit: the centre, a start line, then the end line or a typed angle. Catches points like Move.
const level = () => (more.length ? find(sel).base : M.tierLevels(find(sel), rules()).get(act(find(sel)).id).from);
const norm = a => ((a % 360) + 540) % 360 - 180; // -180 to 180
function aimRotate() {
  const others = sides(false);
  if (!rt) { const s = catchPoint(sides(true)) || catchPoint(others), z = level(); return s || { p: view.toWorld(...mouse, z), z, kind: null }; }
  const c = rt.c, w = view.toWorld(...mouse, rt.z), v = typed();
  if (v && v.a !== null) return Number.isFinite(v.a) ? { p: w, z: rt.z, turn: v.a, ang: (rt.from ?? 0) + v.a, kind: null, typed: true } : { p: w, z: rt.z, bad: true, kind: null };
  const s = catchPoint(rt.from === null ? [...sides(true), ...others] : others), p = s ? s.p : w;
  if (dist(c, p) < 1e-6) return { p, z: rt.z, ang: null, kind: s?.kind ?? null };
  const a = Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI;
  if (rt.from === null) return { p, z: rt.z, ang: a, kind: s?.kind ?? null };
  let d = norm(a - rt.from);
  if (!s) d = shift ? Math.round(d / 15) * 15 : Math.round(d * 10) / 10;
  return { p, z: rt.z, ang: rt.from + d, turn: d, kind: s?.kind ?? null };
}
// All buildings with the chosen volumes turned about c, with their drawn zones
function rotatedBy(c, deg) {
  const ids = movers(), r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
  const f = q => [c[0] + (q[0] - c[0]) * cs - (q[1] - c[1]) * sn, c[1] + (q[0] - c[0]) * sn + (q[1] - c[1]) * cs];
  return opt.buildings.map(b => (b.tiers.some(t => ids.has(t.id)) ? { ...b, tiers: b.tiers.map(t => (ids.has(t.id) ? { ...t, outline: { ...t.outline, points: t.outline.points.map(f) },
    groundZones: (t.groundZones || []).map(z => (z.type === 'drawn' ? { ...z, points: z.points.map(f) } : z)), courts: (t.courts || []).map(z => ({ ...z, points: z.points.map(f) })) } : t)) } : b));
}
function showTurn(deg) { // the angle box beside the cursor, ready to type
  const d = $('dim');
  d.classList.add('turn'); d.hidden = false;
  if (!d.contains(document.activeElement)) $('da').focus({ preventScroll: true });
  $('da').placeholder = String(Number((deg ?? 0).toFixed(2)));
  d.style.left = Math.min(view.w - 160, mouse[0] + 20) + 'px'; d.style.top = Math.min(view.h - 80, mouse[1] + 26) + 'px';
}
function trackRotate() {
  if (!sel) return view.draw();
  cur = aimRotate();
  view.snap = cur.kind ? cur : null;
  view.spin = null;
  if (rt) {
    const r = rt.r ?? (cur.p && dist(rt.c, cur.p)) ?? 0;
    if (rt.from === null) {
      if (cur.turn !== undefined) { const list = rotatedBy(rt.c, cur.turn); view.setBuildings(list, rules()); view.spin = { c: rt.c, z: rt.z, from: 0, to: cur.turn, r: Math.max(r, 10 / view.px() * 4), bad: !!moveError(list) }; }
      else { view.setBuildings(opt.buildings, rules()); if (cur.ang !== null) view.spin = { c: rt.c, z: rt.z, from: null, to: cur.ang, r }; }
      showTurn(cur.turn ?? 0);
    } else if (!cur.bad && cur.turn !== undefined) {
      const list = rotatedBy(rt.c, cur.turn);
      view.setBuildings(list, rules());
      view.spin = { c: rt.c, z: rt.z, from: rt.from, to: cur.ang, r: rt.r, bad: !!moveError(list) };
      showTurn(cur.turn);
    }
  }
  if (cur.p) coords(cur.p);
  hint(); view.draw();
}
function placeRotate(e) {
  if (!sel || (e && !rt && (e.shiftKey || e.ctrlKey || e.metaKey))) { // what to rotate
    const h = view.mode === '3d' ? view.pick(...mouse) : hitVolume(view.toWorld(...mouse)), id = h && (h.id || h.b.id);
    if (id) { if (sel) toggleSel(id); else select(id, h.t ? h.t.id : h.tier); }
    return;
  }
  if (!rt && pinBlock()) return;
  cur = aimRotate();
  if (!rt) {
    if (!cur.kind && view.mode === '3d' && view.flatOn) return toast('Look from higher up, or click a corner.');
    rt = { c: cur.p, z: cur.z, from: null }; cur = null; moved = true;
    return trackRotate();
  }
  if (cur.bad) return toast('Type the angle in degrees.');
  if (rt.from === null && !cur.typed) {
    if (cur.ang === null) return;
    rt.from = cur.ang; rt.r = dist(rt.c, cur.p); $('da').value = '';
    return trackRotate();
  }
  turnBy(cur.turn);
}
function turnBy(d) {
  if (!d || !Number.isFinite(d) || Math.abs(norm(d)) < 1e-9) return;
  const list = rotatedBy(rt.c, d), no = moveError(list);
  if (no) return toast(no);
  const before = snapText();
  opt.buildings = list; tool = 'select';
  commit(before); setTool('select');
}
function rotateMiddle() { // Enter before the centre: about the middle of what turns
  if (pinBlock()) return;
  const ids = movers(), b = bounds(opt.buildings.flatMap(q => q.tiers.filter(t => ids.has(t.id)).flatMap(t => t.outline.points)));
  rt = { c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], z: level(), from: null }; cur = null; moved = true;
  trackRotate();
}

// ---------- editing ----------
// The selected ground floor zone, in plan only
function zoneOf() {
  if (!zsel || more.length || view.mode !== 'plan' || tool !== 'select') return null;
  const t = act(find(sel)), c = t && M.courtsOf(t).find(q => q.id === zsel);
  if (c) return { t, z: c, strip: false, court: true };
  const z = !t?.on && t?.groundZones.find(q => q.id === zsel);
  return z ? { t, z, strip: z.type === 'strip' } : null;
}
// What the handles change: a drawn zone, a strip (its inner edge sets the depth) or the volume
function edited() {
  const s = zoneOf();
  if (!s) return act(find(sel))?.outline;
  if (!s.strip) return s.z;
  const { t, z } = s;
  return {
    get points() { return M.zoneShape(t, z); },
    set points(q) {
      const p = M.zoneShape(t, z), n = [(p[3][0] - p[0][0]) / z.depth, (p[3][1] - p[0][1]) / z.depth];
      const d = (q[3][0] - p[0][0]) * n[0] + (q[3][1] - p[0][1]) * n[1];
      z.depth = Math.min(500, Math.max(0.1, Math.round(d * 1000) / 1000));
    },
  };
}
view.zoneEdit = () => { const s = zoneOf(); return s && { points: edited().points, strip: s.strip }; };
function zoneAt(w) { // the courtyard or zone under a point of the selected volume: the later zone wins
  const t = act(find(sel)), c = t && M.courtsOf(t).find(q => inside(w, q.points));
  if (c) return c;
  const z = t && !t.on && view.zones(t);
  return z ? [...z.parts].reverse().find(q => q.pieces.some(f => inside(w, f)))?.z ?? null : null;
}
function pickZone(id) { zsel = id; view.part = null; view.hot = -1; refresh(); }
const outline = () => (more.length || isWhole() ? undefined : edited()?.points);
const hitCorner = (x, y) => (zoneOf()?.strip ? -1 : outline()?.findIndex(q => dist(view.toScreen(q), [x, y]) < 9) ?? -1);
const segPx = (a, b, p) => segDist(p, view.toScreen(a), view.toScreen(b));
function hitSide(x, y) {
  const p = outline();
  let best = -1, d = 7;
  if (p) edges(p).forEach(([a, b], i) => { const e = segPx(a, b, [x, y]); if (e < d) { d = e; best = i; } });
  return zoneOf()?.strip && best !== 2 ? -1 : best; // a strip moves only by its inner edge
}
function hitArrow(x, y) {
  const p = outline();
  if (!p || view.part?.k !== 'corner') return null;
  const q = p[view.part.i], c = view.toScreen(q), on = (u, k) => [c[0] + u[0] * k, c[1] + u[1] * k];
  return axesAt(p, view.part.i).find(a => { const u = view.dir(q, a.u); return segDist([x, y], on(u, ARROW[0]), on(u, ARROW[1] + 8)) < 8; }) || null;
}
const hitLabel = (x, y) => (sel ? view.labels.find(l => Math.abs(l.x - x) < 25 && Math.abs(l.y - y) < 10) : null);

// Typing over a dimension: the side at one end of it moves, as with Revit's temporary dimensions
let len = null;
function startLen(i) {
  const n = outline().length, s = view.part?.k === 'side' ? view.part.i : -1;
  len = { id: sel, i, far: s !== (i + n - 1) % n || n < 3, zone: zoneOf() };
  const l = view.labels.find(v => v.i === i), e = $('len'), p = outline();
  e.hidden = false;
  e.style.left = l.x + 'px'; e.style.top = l.y + 'px';
  e.value = len.was = String(Math.round(dist(p[i], p[(i + 1) % n]) * 1000));
  e.focus(); e.select();
  showLen();
}
function showLen() { const n = outline().length; view.hot = (len.i + (len.far ? 1 : n - 1)) % n; hint(); view.draw(); }
function endLen(keep) {
  const l = len;
  if (!l) return;
  len = null;
  const e = $('len'), v = Number(e.value.replace(/[\s,]/g, ''));
  e.hidden = true; view.hot = -1;
  const b = find(l.id);
  if (keep && b && e.value.trim() !== l.was) {
    const t = act(b), o = l.zone ? edited() : t.outline, p = v >= 100 ? setLength(o.points, l.i, v / 1000, l.far) : null, no = p && !l.zone && misfit(b, t, p);
    if (l.zone?.strip) { if (v >= 100 && v <= 500000) change(() => { l.zone.z.depth = v / 1000; }); else toast('The depth goes from 100 to 500,000 mm.'); }
    else if (no) toast(no);
    else if (p) change(() => { o.points = p; });
    else toast(v >= 100 ? 'That length does not fit this outline.' : 'Lengths are in millimetres. The shortest side is 100 mm.');
  }
  hint(); view.draw();
}
$('len').onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); endLen(true); }
  else if (e.key === 'Escape') endLen(false);
  else if (e.key === 'Tab') { e.preventDefault(); len.far = !len.far; showLen(); }
  else return;
  e.stopPropagation();
};
$('len').onblur = () => endLen(true);

// Typing over the storeys on the label of the selected volume, in plan and in 3D
let tagged = null;
function startTag() {
  const t = find(sel) && act(find(sel)), l = t && view.tags.find(q => q.id === sel && q.tier === t.id), e = $('tag');
  if (!l || more.length || pinBlock()) return;
  tagged = { id: sel, t: t.id, was: String(t.storeys) };
  e.hidden = false; e.style.left = l.x + 'px'; e.style.top = l.y + 'px';
  e.value = tagged.was; e.focus({ preventScroll: true }); e.select();
}
function endTag(keep) {
  const g = tagged, e = $('tag'), b = g && find(g.id), s = e.value.trim();
  if (!g) return;
  tagged = null; e.hidden = true;
  if (!keep || !b || s === g.was) return;
  const v = Number(s), before = snapText(), wrong = M.stackError(b);
  if (!s || !Number.isInteger(v) || v < 1 || v > 200) return toast('Storeys are whole numbers from 1 to 200.');
  const no = M.setStoreys(b, g.t, v, keepTop ? structuredClone(b) : null) || (!wrong && M.stackError(b));
  if (no) { opt = JSON.parse(before); toast(no); return refresh(); }
  last.storeys = v; commit(before);
}
$('tag').onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTag(e.key === 'Enter'); } };
$('tag').onblur = () => endTag(true);
for (const n of ['pointerdown', 'wheel']) addEventListener(n, e => { if (tagged && e.target !== $('tag') && !$('keep').contains(e.target)) endTag(true); }, { capture: true, passive: true });

// The building and volume under a point, the highest volume first
function hitVolume(w) {
  let m = null;
  for (const b of opt.buildings) { const top = M.topStoreys(b); for (const t of b.tiers) if ((!m || top.get(t.id) >= m.n) && inside(w, t.outline.points)) m = { b, t, n: top.get(t.id) }; }
  return m;
}
// The same for the mouse position. With a footprint open in 3D, only its own volume counts.
function under() {
  if (!view.foot) return hitVolume(view.toWorld(...mouse));
  const v = view.pick(...mouse), b = find(sel), t = act(b);
  return (v ? v.tier === t.id : inside(view.toWorld(...mouse), t.outline.points)) ? { b, t } : null;
}
// ---------- selection box ----------
// Pressing the left button on anything that is not being edited: a click selects, a drag draws the box
function startBox(e, hit) {
  mouse = at(e);
  drag = { box: true, down: mouse, hit, add: e.shiftKey || e.ctrlKey || e.metaKey, touch: e.pointerType === 'touch', live: false };
}
function moveBox() {
  if (!drag.live && dist(mouse, drag.down) < 4) return;
  drag.live = true;
  if (!drag.touch) { view.marquee = [drag.down, mouse]; view.draw(); }
}
function endBox(d, keep) {
  view.marquee = null; view.draw();
  if (!keep || (d.live && d.touch)) return;
  if (!d.live && !d.add && view.tagAt(...d.down)) return startTag();
  if (!d.live) return d.add ? d.hit && toggleSel(d.hit.id) : clickSel(d.hit?.id ?? null, d.hit?.tier);
  const got = opt.buildings.filter(b => boxTakes(view.shapes(b), d.down, mouse)).map(b => b.id);
  const ids = [...new Set([...(d.add && sel ? [sel, ...more] : []), ...got])];
  if (ids.length < 2) return ids.length || !d.add ? select(ids[0] ?? null) : undefined;
  [sel, ...more] = ids; tier = null; view.part = null; view.hot = -1; refresh();
}

// ---------- storeys by dragging a dot in 3D ----------
// The padlock beside the dot or label of a volume that has others on it
const kept = () => keepTop !== (!!drag?.pull && shift); // Shift turns it round while dragging
function placeKeep() {
  const e = $('keep'), b = find(sel), l = b && view.tags.find(q => q.id === sel && q.tier === tier), d = view.mode === '3d' && view.dots.find(q => q.t.id === tier);
  e.hidden = !l || tool !== 'select' || isWhole() || more.length > 0 || !!view.foot || !b.tiers.some(t => t.on === tier);
  if (e.hidden) return;
  e.style.left = (d ? d.p[0] + 16 : l.x + Math.max(l.half, 34) + 2) + 'px'; e.style.top = (d ? d.p[1] : l.y) + 'px';
  e.setAttribute('aria-pressed', kept());
}
view.after = () => { terrB.after(); view.crop?.draw(); ctxB.draw(); carea?.draw(); cextent?.draw(); site.draw(); restrict.draw(); spaces.draw(); notes.draw(); secs?.draw(); library.draw(); placeKeep(); }; // terrB: contour heights in 3D
$('keep').onmousedown = e => e.preventDefault(); // what is being typed stays open
$('keep').onclick = () => { keepTop = !keepTop; placeKeep(); };
const drawn = view.after; view.after = () => { drawn(); sheet.draw(); pin.draw(); }; // the sheet over the plan, pins over everything

function startPull(e, g) {
  if (pinBlock()) return;
  document.activeElement?.blur?.();
  const b = find(sel), fresh = g.t.id !== tier; // the dot of another volume selects it
  if (fresh) select(sel, g.t.id);
  mouse = at(e); view.pulling = true; view.draw();
  drag = { pull: true, fresh, down: mouse, live: false, id: sel, t: act(b).id, c: g.c, z: view.heightAt(...mouse, g.c), was: structuredClone(b), wrong: !!M.stackError(b), before: snapText() };
}
function pull() {
  if (!drag.live && dist(mouse, drag.down) < 4) return;
  drag.live = true;
  const d = drag, b = find(d.id), t = b.tiers.find(x => x.id === d.t), from = d.was.tiers.find(x => x.id === d.t).storeys, old = b.tiers.map(q => q.storeys).join();
  const to = Math.max(1, Math.min(200, from + Math.round((view.heightAt(...mouse, d.c) - d.z) / (t.floorHeights || rules().floorHeights).typical)));
  const set = n => { b.tiers.forEach((q, i) => { q.storeys = d.was.tiers[i].storeys; }); return M.setStoreys(b, d.t, n, kept() ? d.was : null); };
  view.kept = kept() && b.tiers.some(q => q.on === d.t);
  set(from);
  for (let n = from; n !== to;) { // one storey at a time, up to the last one that works
    const next = n + Math.sign(to - n), no = set(next) || (!d.wrong && M.stackError(b));
    if (!no) { n = next; continue; }
    set(n);
    if (!d.told) { d.told = true; toast(no); }
    break;
  }
  if (b.tiers.map(q => q.storeys).join() !== old) refresh(); else view.draw();
}

function dragTo(w) {
  drag.was ??= JSON.parse(drag.before);
  const b = find(drag.id), o = drag.zone ? edited() : act(b).outline, r = 11 / view.px(), was = b.tiers.map(t => t.outline.points);
  view.snap = null; view.guide = null; view.squares = [];
  if (drag.k === 'side') dragSide(w, r, b, o);
  else if (drag.k === 'corner') {
    const c = drag.from[drag.i];
    if (drag.axis) w = [w[0] - drag.at[0] + c[0], w[1] - drag.at[1] + c[1]]; // the arrow was picked away from the corner
    const along = ({ u }) => (w[0] - c[0]) * u[0] + (w[1] - c[1]) * u[1];
    const off = ({ u }) => Math.abs((w[0] - c[0]) * u[1] - (w[1] - c[1]) * u[0]);
    let s = !drag.axis && snapOn && snapTo(w, r, nearSegs(w, r, drag.skip)), q = w;
    // A corner or midpoint of the drawing wins; then right angles; then anything else
    // On a line: the right angle where the line allows one, else just the line; free: any right angle
    const ln = s?.kind === 'On line' && s.angles?.length ? { o: s.p, u: [Math.cos(s.angles[0]), Math.sin(s.angles[0])] } : null;
    const sq = !drag.axis && snapOn && (!s || ln) && squareSnap(drag.from, drag.i, w, 8 / view.px(), ln);
    if (sq) s = { p: sq, kind: 'Perpendicular' };
    // Held to an arrow, or close enough to one of the directions to follow it
    const ax = drag.axis || (!s && axesAt(drag.from, drag.i).filter(a => off(a) < 8 / view.px()).sort((a, b2) => off(a) - off(b2))[0]);
    if (s) q = s.p;
    else if (ax) {
      const t = along(ax), on = [c[0] + ax.u[0] * t, c[1] + ax.u[1] * t], dir = t < 0 ? [-ax.u[0], -ax.u[1]] : ax.u;
      const h = alongRay(c, dir, on, r, snapOn ? nearSegs(on, r, drag.skip) : [], null);
      const k = drag.axis && snapOn && squareSnap(drag.from, drag.i, on, 8 / view.px(), { o: c, u: ax.u });
      q = k || h.p; s = { p: q, kind: k ? 'Perpendicular' : h.kind || ax.kind };
      view.guide = { p: c, u: ax.u, colour: ax.colour };
    }
    if (s) view.snap = s;
    o.points = drag.from.map((v, i) => (i === drag.i ? q : v));
    const n = o.points.length;
    view.squares = [drag.i + n - 1, drag.i, drag.i + 1].map(k => k % n).filter(k => isSquare(o.points, k)).map(k => [o.points[k], o.points[(k + n - 1) % n], o.points[(k + 1) % n]]);
    drag.bad = !outlineOk(o.points);
  } else {
    let d = [Math.round((w[0] - drag.at[0]) * 10) / 10, Math.round((w[1] - drag.at[1]) * 10) / 10];
    const k = drag.from[drag.near], t = [k[0] + w[0] - drag.at[0], k[1] + w[1] - drag.at[1]];
    const s = snapOn && snapTo(t, r, nearSegs(t, r, drag.skip));
    if (s) { d = [s.p[0] - k[0], s.p[1] - k[1]]; view.snap = s; }
    if (drag.zone) o.points = drag.from.map(v => [v[0] + d[0], v[1] + d[1]]);
    for (const [i, q, from] of drag.all) find(i).tiers.find(x => x.id === q).outline.points = from.map(v => [v[0] + d[0], v[1] + d[1]]);
  }
  const no = !drag.wrong && M.stackError(b);
  if (no) { // stop at the last position that works
    b.tiers.forEach((t, i) => { t.outline.points = was[i]; });
    view.snap = null; view.guide = null; view.squares = []; drag.bad = false;
    if (!drag.told) { drag.told = true; toast(no); }
  }
  follow(drag.was);
  if (view.foot) view.build3d();
  coords(w); view.draw(); figs(); selPanel(); list();
}
function dragSide(w, r, b, o) {
  const p = drag.from, n = p.length, a = p[drag.i], u = unit(a, p[(drag.i + 1) % n]), nrm = [-u[1], u[0]];
  const s = snapOn && snapTo(w, r, nearSegs(w, r, drag.skip));
  let d = (w[0] - drag.at[0]) * nrm[0] + (w[1] - drag.at[1]) * nrm[1];
  if (s) { d = (s.p[0] - a[0]) * nrm[0] + (s.p[1] - a[1]) * nrm[1]; view.snap = s; }
  else {
    // Round the length of the side being stretched when it is square to this one, else the move itself
    const z = p[(drag.i + n - 1) % n], h = (a[0] - z[0]) * nrm[0] + (a[1] - z[1]) * nrm[1], sq = Math.abs(Math.abs(h) - dist(a, z)) < 0.001;
    d = sq ? Math.round((h + d) * 10) / 10 - h : Math.round(d * 10) / 10;
  }
  const q = moveSide(p, drag.i, [a[0] + nrm[0] * d, a[1] + nrm[1] * d]);
  if (q) o.points = q; else view.snap = null; // stop at the last position that works
}
function endDrag(keep) {
  const d = drag;
  if (!d) return;
  drag = null; view.snap = null; view.guide = null; view.squares = [];
  if (d.box) return endBox(d, keep);
  if (d.pull) {
    view.pulling = false; view.draw();
    if (!keep) { opt = JSON.parse(d.before); return refresh(); }
    if (!d.live) return d.fresh ? undefined : startTag(); // a click on the dot types the storeys instead
    if (d.before !== snapText()) last.storeys = act(find(d.id)).storeys;
    return commit(d.before);
  }
  if (d.pan) { $('ov').className = tool === 'select' ? '' : 'draw'; return; }
  if (!keep || d.bad) {
    if (keep) toast('The outline cannot cross or touch itself.');
    opt = JSON.parse(d.before); return refresh();
  }
  if (d.k === 'body' && more.length && !d.live) return clickSel(d.id, d.hit.t.id); // a click in a group leaves only that one
  if (d.k === 'body' && !d.live && isWhole()) return clickSel(d.id, d.hit.t.id); // a second click: the volume clicked
  if (d.k === 'body' && !d.live && view.mode === 'plan' && !(d.zone && !zoneOf()?.strip)) { const z = zoneAt(d.at); if ((z?.id ?? null) !== zsel) return pickZone(z?.id ?? null); } // a click on a zone picks it; elsewhere, the building
  const o = d.zone ? edited() : act(find(d.id)).outline;
  if (!d.live) view.part = d.k === 'body' ? null : { k: d.k, i: d.i }; // a click selects the side or corner
  else if (d.k !== 'body') {
    view.part = o.points.length === d.from.length ? { k: d.k, i: d.i } : null; // pulling part of a side adds corners
  }
  hint();
  commit(d.before); view.draw();
  if (d.k === 'body' && !d.live && view.tagAt(...d.down)) startTag();
}
const coords = p => { const z = terrB.heightAt(p); $('xy').textContent = `E ${nf.format(Math.round(p[0] * 1000))}  N ${nf.format(Math.round(p[1] * 1000))} mm` + (z == null ? '' : `  ·  terrain ${z.toFixed(2)} m AOD`); };

const ov = $('ov');
const at = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
carea = makeArea({ view, ov, opt: () => opt, change: f => change(f), hint, panel: () => areaPanel(), before: () => { ctxB.stop(); if (view.mode !== 'plan') mode('plan'); setTool('select'); } });
cextent = makeArea({ key: 'extent', name: 'Model extent', colour: '#b91c1c', what: 'nothing of the context is shown beyond it', on: () => opt.project.crop !== false, view, ov, opt: () => opt, change: f => change(f), hint, panel: () => extentPanel(), before: () => { ctxB.stop(); carea.stop(); if (view.mode !== 'plan') mode('plan'); setTool('select'); } });
ov.addEventListener('contextmenu', e => e.preventDefault());
const cursor = c => { if (view.foot) $('gl').style.cursor = { side: 'pointer', grab: 'move' }[c] || ''; else ov.className = c; };
ov.addEventListener('pointerdown', down);
function down(e) {
  mouse = at(e); e.target.setPointerCapture(e.pointerId);
  if (e.button !== 0) {
    if (drag) return;
    e.preventDefault(); endLen(true); drag = { pan: true, x: e.clientX, y: e.clientY }; ov.className = 'grab';
    return;
  }
  if (drag) return;
  if (tool === 'select' && pin.click(mouse)) { e.preventDefault(); return hint(); } // a click on a pin unpins, as in Revit
  if (pickAxis) { e.preventDefault(); return pickPoint(); }
  if (pics.picking) { e.preventDefault(); return pics.click(view.toWorld(...mouse)); }
  if (zoneAsk) { e.preventDefault(); const i = hitSide(...mouse); return i >= 0 ? addStrip(i) : (zoneAsk = false, hint()); }
  if (NOTES.includes(tool)) { e.preventDefault(); shift = e.shiftKey; notes.track(mouse, shift); notes.click(); return hint(); }
  if (RESTRICT.includes(tool)) { e.preventDefault(); shift = e.shiftKey; restrict.track(mouse, shift); restrict.click(); return hint(); }
  if (tool !== 'select') { moved = true; shift = e.shiftKey; e.preventDefault(); return tool === 'move' ? placeMove(e) : tool === 'rotate' ? placeRotate(e) : place(); }
  document.activeElement?.blur?.();
  const h = under(), box = () => startBox(e, h && { id: h.b.id, tier: h.t.id });
  if (e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); return box(); }
  const l = hitLabel(...mouse);
  if (l) { e.preventDefault(); return startLen(l.i); }
  const w = view.toWorld(...mouse), axis = hitArrow(...mouse), c = axis ? view.part.i : hitCorner(...mouse), side = c < 0 ? hitSide(...mouse) : -1;
  const k = c >= 0 ? 'corner' : side >= 0 ? 'side' : 'body', group = more.length ? [sel, ...more] : null, zs = zoneOf();
  if (k === 'body' && !axis && view.mode === 'plan') { // a dimension, angle or note; a restricted area, an open space, the site boundary: what is selected goes first, then the one on top
    const by = [restrict, site, spaces].sort((p, q) => !!q.sel - !!p.sel), hit = notes.down(mouse) ? notes : by.find(x => x.down(mouse, !!h)); // a setback drawn along the site boundary is reached before it
    if (hit) { for (const x of [notes, ...by]) if (x !== hit) x.drop(); e.preventDefault(); return hint(); }
  }
  if (zs && (k !== 'body' || (!zs.strip && inside(w, zs.z.points)))) { // the handles, or the inside, of the zone
    const from = outline().map(q => [...q]);
    let near = 0;
    from.forEach((q, j) => { if (dist(q, w) < dist(from[near], w)) near = j; });
    view.hot = -1;
    drag = { pinned: zs.z.pinned && pin.say('This ground floor zone'), id: sel, zone: true, k, axis, i: c >= 0 ? c : side, at: w, from, all: [], skip: new Set([zs.z.id]), hit: h, near, before: snapText(), down: mouse, live: false };
    return;
  }
  // The first click selects, so nothing moves by accident
  if (k === 'body' && !(h && (group ? group.includes(h.b.id) : h.b.id === sel && (isWhole() || h.t.id === tier)))) return box();
  const b = group ? h.b : find(sel), from = (group ? h.t.outline.points : isWhole() ? act(b).outline.points : outline()).map(q => [...q]);
  // A volume takes what stands on it; a group moves whole buildings
  const skip = group ? new Set(group.flatMap(i => find(i).tiers.map(t => t.id))) : k === 'body' ? M.above(b, tier) : new Set([tier]);
  const all = (group || [sel]).flatMap(i => find(i).tiers.filter(t => skip.has(t.id)).map(t => [i, t.id, t.outline.points.map(q => [...q])]));
  let near = 0;
  from.forEach((q, k) => { if (dist(q, w) < dist(from[near], w)) near = k; });
  view.hot = -1;
  drag = { pinned: pin.lock((group || [sel]).map(find).find(q => q.pinned)), id: b.id, k, axis, i: c >= 0 ? c : side, at: w, from, all, skip, hit: h, wrong: !!M.stackError(b), near, before: snapText(), down: mouse, live: false };
}
ov.addEventListener('pointermove', hover);
function hover(e) {
  mouse = at(e); over = true; shift = e.shiftKey; moved = true;
  if (drag?.pan) {
    view.pan(e.clientX - drag.x, e.clientY - drag.y);
    drag.x = e.clientX; drag.y = e.clientY;
    return view.draw();
  }
  if (drag?.box) return moveBox();
  if (pics.picking) { coords(view.toWorld(...mouse)); return view.draw(); }
  if (pickAxis && !drag) { const w = view.toWorld(...mouse), r = 11 / view.px(), s = snapTo(w, r, nearSegs(w, r)); view.snap = s; coords(s ? s.p : w); return view.draw(); } // what a click would take
  if (notes.move(mouse) || site.move(mouse) || restrict.move(mouse) || spaces.move(mouse)) return coords(view.toWorld(...mouse));
  if (drag) {
    if (drag.pinned) { if (!drag.told && dist(mouse, drag.down) >= 4) { drag.told = true; toast(drag.pinned); } return; } // pinned: a click still selects
    if (!drag.live && dist(mouse, drag.down) < 4) return;
    drag.live = true;
    return dragTo(view.toWorld(...mouse));
  }
  if (tool !== 'select') return track();
  if (pin.hover(mouse)) return cursor('side');
  const w = view.toWorld(...mouse), on = under();
  const grip = hitArrow(...mouse) || hitCorner(...mouse) >= 0, label = !grip && hitLabel(...mouse), side = grip || label ? -1 : hitSide(...mouse);
  if (!len && side !== view.hot) { view.hot = side; view.draw(); }
  cursor(label || side >= 0 || (!grip && view.tagAt(...mouse)) ? 'side' : grip || (on && (more.length ? on.b.id === sel || more.includes(on.b.id) : on.b.id === sel && (isWhole() || on.t.id === tier))) ? 'grab' : '');
  if (view.mode === 'plan' && notes.hover(grip || label || side >= 0 ? [-1e6, -1e6] : mouse)) cursor('grab');
  else if (view.mode === 'plan' && tool === 'select') { const m = grip || label || side >= 0 ? [-1e6, -1e6] : mouse, c = [restrict, site, spaces].sort((p, q) => !!q.sel - !!p.sel).reduce((x, o) => x || o.hover(m), null); if (c) cursor(c); }
  coords(w);
}
ov.addEventListener('pointerup', e => { if (e.button === 0 && (notes.up() || site.up() || restrict.up() || spaces.up())) return hint(); if (drag?.pan || e.button === 0) endDrag(true); });
ov.addEventListener('pointercancel', () => { notes.esc(); site.esc(); restrict.esc(); spaces.esc(); endDrag(false); });
ov.addEventListener('dblclick', addCorner);
function addCorner(e) { // on a side
  mouse = at(e);
  if (tool === 'select' && !drag && view.mode === 'plan' && (notes.dbl(mouse) || site.dbl(mouse) || restrict.dbl(mouse) || spaces.dbl(mouse))) return hint();
  if (tool !== 'select' || drag || len || e.shiftKey || hitArrow(...mouse) || hitCorner(...mouse) >= 0 || hitLabel(...mouse)) return;
  const i = hitSide(...mouse), p = outline();
  if (i < 0 || zoneOf()?.strip) return;
  const a = p[i], b = p[(i + 1) % p.length], u = unit(a, b), l = dist(a, b), w = nearestOnSeg(view.toWorld(...mouse), a, b);
  const d = Math.abs(dist(a, w) - l / 2) < 11 / view.px() ? l / 2 : Math.round(dist(a, w) * 10) / 10; // the middle catches, else every 100 mm
  if (d < 0.1 || l - d < 0.1) return toast('This side is too short for another corner.');
  const q = [...p.slice(0, i + 1), [a[0] + u[0] * d, a[1] + u[1] * d], ...p.slice(i + 1)];
  change(() => { edited().points = q; });
  view.part = { k: 'corner', i: i + 1 }; view.hot = -1;
  hint(); view.draw();
}
ov.addEventListener('pointerleave', () => { over = false; });
ov.addEventListener('wheel', e => {
  e.preventDefault(); mouse = at(e); endLen(true);
  const d = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
  view.zoomAt(...mouse, Math.exp(-Math.max(-300, Math.min(300, d)) * 0.0016));
  if (tool !== 'select' && !drag) track();
}, { passive: false });

// 3D mouse: left selects, as in Revit. Shift + middle (Revit) or right (Rhino) orbits; the
// middle button alone, or Shift + right, pans and is left to the orbit controls.
let turn3 = null;
const endTurn = () => { turn3 = null; view.turning = false; view.draw(); };
$('gl').addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // no browser autoscroll
$('gl').addEventListener('pointerdown', e => {
  const mod = e.shiftKey || e.ctrlKey || e.metaKey;
  turn3 = null;
  if (shifting(tool) && e.button === 0 && e.pointerType !== 'touch') return down(e);
  if (view.foot && e.button !== 0) endLen(true);
  if (zoneAsk && view.foot && e.button === 0) { mouse = at(e); return down(e); }
  if (view.foot && e.button === 0 && !drag) {
    mouse = at(e); document.activeElement?.blur?.();
    if (!mod && (hitArrow(...mouse) || hitCorner(...mouse) >= 0 || hitLabel(...mouse) || hitSide(...mouse) >= 0 || under())) {
      return view.flatOn ? toast('Look from higher up to edit the footprint.') : down(e);
    }
    setFoot(null); // a click outside finishes, and then selects as usual
  }
  if (e.button === 0 && !drag && tool === 'select' && pin.click(at(e))) return hint();
  const g = e.button === 0 && !drag ? view.onGrip(...at(e)) : null;
  if (g) startPull(e, g);
  else if (e.button === 0 && !drag) { const v = view.pick(...at(e)); startBox(e, v && { id: v.id, tier: v.tier }); }
  turn3 = (e.button === 2 && !mod) || (e.button === 1 && e.shiftKey) || (e.pointerType === 'touch' && !g) ? at(e) : null;
});
$('gl').addEventListener('pointermove', e => {
  const p = at(e);
  shift = e.shiftKey;
  if ((view.foot || shifting(tool)) && !turn3 && !(e.buttons & ~1)) return hover(e);
  if (drag?.box) { mouse = p; moveBox(); }
  else if (drag?.pull) { mouse = p; pull(); }
  else if (tool === 'select') { const on = (!view.turning && view.onGrip(...p)?.t.id) || null; $('gl').style.cursor = on ? 'ns-resize' : view.tagAt(...p) ? 'pointer' : ''; if (on !== view.gripOn) { view.gripOn = on; view.draw(); } }
  if (!turn3 || (!view.turning && dist(turn3, p) < 4)) return;
  view.turn(p[0] - turn3[0], p[1] - turn3[1]);
  turn3 = p;
});
$('gl').addEventListener('pointerup', e => { if (e.button === 0) endDrag(true); endTurn(); });
$('gl').addEventListener('pointercancel', () => { endDrag(false); endTurn(); });
$('gl').addEventListener('wheel', () => { if (len) endLen(true); }, { capture: true, passive: true });
$('gl').addEventListener('dblclick', e => {
  if (view.foot) return addCorner(e);
  const v = tool === 'select' && !tagged && !drag && !e.shiftKey && view.pick(...at(e));
  if (!v) return;
  select(v.id, v.tier); setFoot(v.tier);
});
$('gl').addEventListener('pointerleave', () => { if (view.gripOn) { view.gripOn = null; view.draw(); } });

// ---------- keyboard ----------
const toggle = (id, v) => { $(id).setAttribute('aria-pressed', v); if (tool !== 'select') track(); };
const flipSnap = () => { snapOn = !snapOn; toggle('snap', snapOn); };
const flipOrtho = () => { orthoOn = !orthoOn; toggle('ortho', orthoOn); };
for (const i of [$('dl'), $('da')]) i.addEventListener('input', () => { moved = false; track(); });
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const inDim = $('dim').contains(e.target), inField = !inDim && e.target.matches?.('input, select');
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    const f = { s: save, o: open, z: () => (e.shiftKey ? step(redo, undo) : pts.length ? back() : busy() ? refresh() : step(undo, redo)), y: () => step(redo, undo) }[k];
    if (!inField && !inDim && !pts.length && !busy() && !drag && (k === 'c' || k === 'v') && !e.shiftKey && !e.repeat) {
      e.preventDefault();
      if (k === 'c') return copy();
      return clip ? paste(clip, over && view.mode === 'plan' ? view.toWorld(...mouse) : null) : toast('Nothing to paste yet. Select a building and press Ctrl+C.');
    }
    if (f && !(inField && (k === 'z' || k === 'y') && e.target.id !== 'bst')) { e.preventDefault(); f(); }
    return;
  }
  if (k === 'f3') { e.preventDefault(); return flipSnap(); }
  if (k === 'f8') { e.preventDefault(); return flipOrtho(); }
  if (k === 'shift' && !e.repeat) { shift = true; if (drag?.pull) pull(); if (tool === 'draw' || busy() || NOTES.includes(tool)) { moved = true; track(); } return; }
  if (k === 'escape') {
    if (drag) return endDrag(false);
    if (inField) return e.target.blur();
    if (notes.esc() || site.esc() || restrict.esc() || spaces.esc()) return hint();
    if (inDim && typed()) { $('dl').value = ''; $('da').value = ''; document.activeElement.blur(); return track(); }
    if (pts.length) { stopDraw(); return hint(); }
    if (busy()) return refresh();
    if (zoneAsk) { zoneAsk = false; return hint(); }
    if (pics.cancel()) return;
    if (pickAxis) return endPick(); // back to Settings as it was
    if (tool !== 'select') return setTool('select');
    if (view.part) { view.part = null; view.draw(); return hint(); }
    if (zoneOf()) return pickZone(null);
    if (view.foot) return setFoot(null);
    if (view.uses) { view.uses = null; document.activeElement?.closest?.('#figs') && document.activeElement.blur(); return refresh(); } // a use picked out in the legend: all uses again, before the selection goes
    if (sel && !more.length && !isWhole() && find(sel).tiers.length > 1) return select(sel, null, true); // from a volume back to the whole building
    return select(null);
  }
  if (inField || e.altKey) return;
  if (RESTRICT.includes(tool) && restrict.key(k)) { e.preventDefault(); return hint(); }
  if (tool === 'rotate' && sel && !rt && k === 'enter' && !inField) { e.preventDefault(); return rotateMiddle(); }
  if (pts.length || busy()) {
    if (k === 'enter') { e.preventDefault(); return rt ? typed() && placeRotate() : mv ? typed() && placeMove() : typed() ? place() : finish(); }
    if (k === 'tab' && rt) { e.preventDefault(); return; }
    if (k === 'tab') { e.preventDefault(); const i = document.activeElement === $('dl') ? $('da') : $('dl'); i.focus(); return i.select(); }
    if (k === 'backspace' && !(inDim && e.target.value)) { e.preventDefault(); return busy() ? refresh() : back(); }
    if (inDim && k.length === 1 && !/[0-9.,-]/.test(k)) e.preventDefault();
  }
  if (inDim) return;
  if (k === 'tab' && tool === 'select' && sel && !more.length && find(sel).tiers.length > 1 && !drag) { e.preventDefault(); return nextDown(); }
  if (k === 'p' && Date.now() - rKey < 1000 && !drag) { rKey = 0; e.preventDefault(); return setTool('line'); } // R P: reference line
  if (k === 'r') rKey = Date.now();
  const pk = k.length === 1 && !e.repeat && pin.key(k); // PN pins, UP unpins, as in Revit
  if (pk && !drag) { e.preventDefault(); return pin.set(pinTargets(), pk === 'pin'); }
  const f = { d: () => setTool('draw'), m: () => setTool('move'), r: () => setTool('rotate'), v: () => setTool('select'), i: () => setTool('dim'), g: () => setTool('angle'), t: () => setTool('text'), l: () => library.open(), s: () => (secs.on ? secs.stop() : secs.start()), f: () => view.fit(box(false)), a: () => view.fit(box(true)), delete: removeKey, backspace: removeKey }[k];
  if (f && !drag) { e.preventDefault(); if (!e.repeat) f(); }
});
addEventListener('keyup', e => { if (e.key === 'Shift') { shift = false; if (drag?.pull) pull(); if (tool === 'draw' || busy() || NOTES.includes(tool)) { moved = true; track(); } } });
addEventListener('blur', () => { shift = false; });

// ---------- buttons ----------
$('name').onchange = () => { const v = $('name').value.trim(); if (v) change(() => { opt.name = v; }); else refresh(); };
$('name').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('new').onclick = () => { if (leaveOk()) { const o = M.newOption(); o.project = structuredClone(opt.project); load(o, null); view.fit(box(true)); } };
$('open').onclick = open; $('save').onclick = save;
$('undo').onclick = () => step(undo, redo); $('redo').onclick = () => step(redo, undo);
$('plan').onclick = () => mode('plan'); $('v3d').onclick = () => mode('3d');
const axo = on => { view.setAxo(on); $('axo').setAttribute('aria-pressed', on); $('persp').setAttribute('aria-pressed', !on); };

for (const t of ['pointerdown', 'wheel']) $('gl').addEventListener(t, () => views?.moved(), { passive: true }); // the camera moves: no view is current
$('axo').onclick = () => axo(true); $('persp').onclick = () => axo(false);
// Model view: the 3D view as a photograph of a physical model, saved as a PNG (mview.js)
const styleOf = { frame: () => framing.id, view, opt: () => opt, terrainOn: () => terrB.shown, contextOn: () => terrB.buildings ?? true, treesOn: () => terrB.treesShown ?? terrB.shown, step: () => { try { return +JSON.parse(localStorage.getItem('kca-context-show') || '{}').step || 1; } catch { return 1; } }, axis: mainAxis, toast }; // step: the contour interval picked under Context (terr.js)
const mview = makeModelView(styleOf);
// Sketch view: the 3D view as a pen drawing (skview.js); one of the two at a time
const skview = makeSketchView({ ...styleOf, ground: terrB.ground, pngSize: () => mview.pngSize });
view.model = mview;
// The model extent and the section box (section.js)
view.crop = makeSection({
  view, opt: () => opt, change: f => change(f), toast, ground: terrB.ground, terrain: () => (terrB.shown ? opt.project.terrain : null), context: () => (terrB.buildings === false ? [] : view.crop.context()), axis: mainAxis,
  chosen: () => [sel, ...more].filter(Boolean).map(find).filter(Boolean), free: () => tool === 'select' && !view.foot, changed: () => { secBar(); hint(); }, cut: () => secs?.cut() ?? null, recut: (b, was) => secs.recut(b, was),
});
// The design directions, the active one first, and the sides of the buildings and sites a line from a to w crosses or ends near:
// what section lines and reference lines follow (secs.along)
function designDirs() { const on = M.activeDir(opt.project), l = opt.project.dirs || [on]; return [on, ...l.filter(d => d !== on)].map(d => { const n = d.name === 'Main' ? 'main direction' : d.name; return { a: M.toRad(d), name: n, along: d.name === 'Main' ? 'Main direction' : `Along ${n}` }; }); }
function sidesNear(a, w) { // of the buildings and sites the line crosses, or that its ends are close to
  const r = 30 / view.px(), out = [], cross = (p, q) => { const s = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); return s(a, w, p) !== s(a, w, q) && s(p, q, a) !== s(p, q, w); };
  const add = (p, name, within = true) => { const e = edges(p); if (e.some(([p, q]) => cross(p, q) || segDist(a, p, q) < r || segDist(w, p, q) < r) || (within && inside(w, p))) for (const [p, q] of e) if (dist(p, q) > 1) out.push({ a: Math.atan2(q[1] - p[1], q[0] - p[0]), name, along: `Along ${name}` }); };
  for (const b of opt.buildings) for (const t of b.tiers) add(t.outline.points, b.name);
  for (const s of opt.project.sites || []) add(s.points, s.name || 'the site', false);
  return out;
}
// The style of the 3D: Model, Sketch or colours by use, kept with each saved view and section
const styleNow = () => (mview.on ? 'model' : skview.on ? 'sketch' : 'plain');
const setStyle = s => { if (s === 'model') { if (!mview.on) modelOn(true); } else if (s === 'sketch') { if (!skview.on) sketchOn(true); } else { if (mview.on) modelOn(false); if (skview.on) sketchOn(false); } };
// Section lines in plan: each opens the 3D cut along it (secs.js)
secs = makeSections({
  view, ov, opt: () => opt, change: f => change(f), toast, hint, fly,
  style: styleNow, setStyle, styleOf: id => viewRows(opt, readPres(opt.pres)).find(r => r.section === id)?.style || 'plain', dirs: designDirs, sides: sidesNear,
  snap: () => snapOn, catch: w => { if (!snapOn) return null; const r = 9 / view.px(), c = snapTo(w, r, nearSegs(w, r)); return c && c.kind !== 'On line' ? c : null; },
  free: () => tool === 'select' && !drag && !busy() && !pickAxis && !pics.picking && !zoneAsk && !library.placing && !carea.on && !cextent.on, idle: () => tool === 'select' && !sel && !drag,
  other: () => !!sel, taken: (x, y) => !!sel && !!(hitLabel(x, y) || hitArrow(x, y) || (outline() && (hitCorner(x, y) >= 0 || hitSide(x, y) >= 0))),
  before: () => { carea.stop(); cextent.stop(); if (view.mode !== 'plan') mode('plan'); setTool('select'); if (sel) select(null); }, drop: () => { if (sel) select(null); notes.drop(); restrict.drop(); site.drop(); spaces.drop(); },
  ahead: () => { const r = opt.buildings.flatMap(b => b.tiers.map(t => t.outline.points)); return r.length ? r : (opt.project.sites || []).map(s => s.points); },
  solids: () => [...opt.buildings.flatMap(b => { const lv = M.tierLevels(b, rules()); return b.tiers.map(t => ({ points: t.outline.points, from: lv.get(t.id).from, to: lv.get(t.id).to })); }), ...(terrB.buildings === false ? [] : view.crop.context()).map(c => ({ points: c.points, from: c.base, to: c.base + c.h }))],
  high: p => { const h = terrB.shown ? terrB.heightAt(p) : null; return h == null ? null : h - terrB.ground(); },
  shown: () => notes.shown, show: () => $('nshow').click(), panel: $('xlist'), to3d: () => { $('toast').hidden = true; mode('3d'); }, axo: () => { const a = view.cam === view.axo; $('axo').setAttribute('aria-pressed', a); $('persp').setAttribute('aria-pressed', !a); },
  bar: () => { $('nsect').setAttribute('aria-pressed', secs?.on ?? false); views?.refresh(); secBar(); },
});
$('nsect').onclick = () => { $('nsect').blur(); secs.on ? secs.stop() : secs.start(); };
$('secout').onclick = () => { $('secout').blur(); secs.out(); };
$('secbox').onclick = () => { $('secbox').blur(); view.crop.set(!view.crop.on); };
$('secfit').onclick = () => { $('secfit').blur(); view.crop.fit(); };
let sunByModel = false; // Model view is lit by the real sun: it turns Sun on, and off again if it did
const modelOn = v => { if (v) { sketchOn(false); view.model = mview; } if (v && !sun.on) { $('sun').click(); sunByModel = true; } else if (!v && sunByModel) { if (sun.on) $('sun').click(); sunByModel = false; } mview.set(v); $('mview').setAttribute('aria-pressed', v); $('mplinth').hidden = $('mpng').hidden = $('mwood').hidden = !v; if (!v) woods(false); secBar(); hint(); showFrame(); };
const sketchOn = v => { if (v) { modelOn(false); view.model = skview; } skview.set(v); $('skview').setAttribute('aria-pressed', v); $('skset').hidden = $('mpng').hidden = !v; if (!v) skbox(false); secBar(); hint(); showFrame(); };
const { woods, skbox } = makeLooks($, mview, skview); // the Materials and Style menus
$('skview').onclick = () => { $('skview').blur(); sketchOn(!skview.on); };
$('mview').onclick = () => { $('mview').blur(); modelOn(!mview.on); };
// The saved 3D views, each with its camera, section box and style (views.js)
views = makeViews({ view, opt: () => opt, change: f => change(f), toast, fly, secs: () => secs, stage: $('stage'), style: styleNow, setStyle, home: () => { if (!opt.home && view.cam === view.axo) $('persp').click(); cube.goHome(); } });
$('mpng').onclick = () => { $('mpng').blur(); (skview.on ? skview : mview).png(); };
framing = makeFrame($, view, () => !$('mpng').hidden && !$('lens').hidden);
function showFrame() { framing?.show(); if (stages) legend(); }
// The sun and shadows in 3D (sun.js); the location is in Settings, or comes from National Grid coordinates
const centre = () => { const b = box(true); return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : null; };
sun = makeSun(view, { location: () => opt.project.location || null, centre, to3d: () => mode('3d'), toast });
hours = makeHours(view, { opt: () => opt, rules, location: () => sun.locate(), solid: View.solid, prism: (points, from, to, o) => View.solid({ outline: { points }, courts: [] }, { from, to }, o), stage: $('stage'), panel: $('hours'), toast, editing: () => !!drag || site.editing || spaces.editing, changed: () => { list(); spaces.refresh(); stages?.refresh(); } }); // sun hours (hours.js); its per-building figures go in Buildings
vsc = makeVsc(view, { opt: () => opt, rules, solid: View.solid, prism: (points, from, to, o) => View.solid({ outline: { points }, courts: [] }, { from, to }, o), levels: b => M.tierLevels(b, rules()), panel: $('vsc'), toast, changed: () => stages?.refresh(),
  fit: b => { if (view.mode !== 'plan') mode('plan'); const r = Math.max(b[2] - b[0], b[3] - b[1], 20) * 0.8; view.fit([b[0] - r, b[1] - r, b[2] + r, b[3] + r]); } }); // neighbour daylight, VSC (vsc.js)
const cube = makeCube(view, { north: () => sun.north(), axis: mainAxis, dirs: () => opt.project.dirs.map(d => ({ name: d.name, a: M.toRad(d), on: d === M.activeDir(opt.project) })), settings: () => $('settings').click(), fit: () => box(false), home: () => opt.home, setHome: v => change(() => { if (v) opt.home = v; else delete opt.home; }), moved: () => views?.moved(), toast }); // view cube and Home (cube.js)
$('library').onclick = () => library.open();
$('select').onclick = () => setTool('select'); $('move').onclick = () => setTool('move'); $('rotate').onclick = () => setTool('rotate'); $('draw').onclick = $('draw2').onclick = () => setTool('draw');
$('snap').onclick = flipSnap; $('ortho').onclick = flipOrtho;
$('pin').onclick = () => { $('pin').blur(); const l = pinTargets(); pin.set(l, !(l.length && l.every(t => t.o.pinned))); };
for (const n of NOTES) $(noteBtn[n]).onclick = () => setTool(n);
$('nshow').onclick = () => { notes.toggle(); $('nshow').setAttribute('aria-pressed', notes.shown); if (!notes.shown && NOTES.includes(tool)) setTool('select'); hint(); };
$('nshow').setAttribute('aria-pressed', notes.shown);
// The tabs of Draw, each scrolling on its own, under the summary and the checks. The tab in use is kept in this browser
const aside = document.querySelector('aside');
function tab(t, focus = false) {
  if (!TABS.includes(t)) t = 'all';
  aside.dataset.tab = t;
  for (const b of document.querySelectorAll('#tabs [role=tab]')) { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
  for (const p of document.querySelectorAll('#s-draw .pane')) p.hidden = p.dataset.tab !== t;
  try { localStorage.setItem('kca-tab', t); } catch { /* blocked: the tab is not kept */ }
}
for (const b of document.querySelectorAll('#tabs [role=tab]')) b.onclick = () => tab(b.dataset.tab);
$('tabs').addEventListener('keydown', e => { // arrows, Home and End move between the tabs, as in any tab list
  const i = TABS.indexOf(aside.dataset.tab), n = TABS.length;
  const j = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault(); e.stopPropagation(); tab(TABS[j % n], true);
});
tab(localStorage.getItem('kca-tab') || 'all');
// The stages (stage.js). Check has a wider panel: the plan shows the whole scheme beside it, and comes back as it was
const clearOn = () => opt.buildings.filter(b => b.clearance?.on).length;
const realPlace = () => { const c = centre(); return c && isBng(c[0], c[1]) ? fromBng(c[0], c[1]) : null; };
let planWas = null;
stages = makeStages({
  status: () => ({ n: opt.buildings.length, sites: (opt.project.sites || []).length, ...over2, outside: site.hits(), clear: clearOn(), restricted: (opt.project.restricted || []).length, within: restrict.hits(), sun: hours.summary?.() ?? null, vsc: vsc.summary?.() ?? null }),
  setup: () => {
    const p = opt.project;
    return { n: opt.buildings.length, sites: (p.sites || []).length, siteArea: site.area() || 0, under: underlays.length + (p.pictures || []).length, missing: (p.underlays || []).filter(v => !underlays.some(u => u.name === v.name) && !bringing.has(v.id)).length,
      context: (p.context || []).length, terrain: !!p.terrain, trees: (p.trees || []).length, loc: p.location || null, real: realPlace(), rules: rules(), clear: clearOn(), restricted: (p.restricted || []).length, extent: !!readArea(p.extent), importBad: checks.list.filter(c => c.bad).length };
  },
  siteChecks: () => { // with several sites, how each one stands
    const sl = opt.project.sites || []; if (sl.length < 2 || !opt.buildings.length) return null;
    const { per } = bySite(opt.buildings, sl), sun = hours.summary?.(), has = (l, ids, f) => [...new Set(l.flatMap(f).filter(b => ids.has(b.id)).map(b => b.name))];
    return per.map(({ site: s, buildings }) => {
      const ids = new Set(buildings.map(b => b.id)), say = l => (l.length ? { state: 'bad', text: l.join(', ') } : undefined), q = sun && !sun.stale && sun.bre ? sun.sites.find(x => x.name === s.name) : null, r = { name: s.name };
      const put = (k, l, any) => { const x = say(l) ?? (any ? { state: 'ok', text: 'Passed' } : undefined); if (x) r[k] = x; };
      put('overlap', has(over2.overlaps, ids, x => [x.a, x.b]), over2.overlaps.length); put('clear', has(over2.near, ids, x => [x.a, x.b]), over2.near.length);
      put('site', has(site.hits(), ids, x => [x.b]), site.hits().length); put('restricted', has(restrict.hits(), ids, x => [x.b]), restrict.hits().length);
      if (q) r.sun = q.pct === null ? { state: 'none', text: 'No open ground' } : { state: q.pct < 50 ? 'look' : 'ok', text: `${num(q.pct)}%` };
      return r;
    });
  },
  selected: () => (sel ? [sel, ...more].map(find).filter(Boolean).map(b => b.name).join(', ') : null),
  moved: (was, now) => {
    legend(); if (view.mode !== 'plan' || !was) return;
    if (now === 'check') { planWas = { c: [...view.c], s: view.s }; view.resize(); view.fit(box(false)); }
    else if (was === 'check' && planWas) { view.resize(); view.c = planWas.c; view.s = planWas.s; planWas = null; view.draw(); }
  },
});
// What Set up shows that is not in a panel of its own: the location, the rules and the clearance of all the buildings
function setupPanel() {
  const p = opt.project, real = realPlace(), l = p.location, at = q => `${q.lat.toFixed(4)}°, ${q.lon.toFixed(4)}°, true north ${q.north.toFixed(2)}°`;
  $('ltext').textContent = `${l ? `Saved with the option: ${at(l)}.` : 'None saved with the option.'} ${real ? `The drawing gives ${at(real)}${l ? '' : ', and that is used'}.` : 'The drawing is not in British National Grid coordinates.'}`;
  $('luse').disabled = !real;
  const r = rules(), pc = v => `${num(v * 100)}%`, line = (k, v) => el('tr', {}, el('td', { textContent: k }), el('td', { textContent: v }));
  $('rtext').replaceChildren(el('table', {}, line('GIA, all uses', pc(r.rates.gia)), line('NIA, residential', `${pc(r.rates.niaResidential)}, ground floor ${pc(r.rates.niaResidentialGround)}`), line('NIA, other uses', pc(r.rates.niaOther)),
    line('Floor to floor', `${fmtMm(r.floorHeights.typical)} mm, ground ${fmtMm(r.floorHeights.ground)} mm`), line('Average home, NIA', r.homeSizes.map(h => `${h} m²`).join(' and '))), el('p', { className: 'note', textContent: 'The shares are of the GEA. The design directions and the export origin are in Settings too.' }));
  if (!$('allclear').contains(document.activeElement)) { const x = opt.buildings.length ? clearRow(opt.buildings.map(b => b.id)) : el('p', { className: 'note', textContent: 'There are no buildings yet.' }); if (opt.buildings.length) { for (const n of [x, ...x.querySelectorAll('[id]')]) n.removeAttribute('id'); } $('allclear').replaceChildren(x); }
}
$('luse').onclick = () => { const q = realPlace(); if (q) { change(() => { opt.project.location = { lat: q.lat, lon: q.lon, north: q.north, zone: q.zone }; }); toast('Location taken from the drawing. The sun hours are worked out again.'); } };
$('lset').onclick = () => $('settings').click();
// The key to the colours, on the drawing: only the uses there are
function legend() {
  const f = M.figures(opt.buildings, rules()), l = M.USES.filter(u => f.byUse[u.id].gea), t3 = view.mode === '3d';
  $('legend').hidden = !l.length || (t3 && (mview.on || skview.on));
  $('legend').replaceChildren(el('b', { textContent: t3 ? 'Uses' : 'Ground floor use' }), ...l.map(u => { const d = el('span', { className: 'dot' }); d.style.background = u.colour; return el('div', {}, d, u.name); }));
}
$('presweb').onclick = () => { $('presweb').blur(); $('pres').click(); document.querySelector('#dpres input[name=pmake][value=web]')?.click(); };
$('picopen').onclick = () => { $('picopen').blur(); if (view.mode !== '3d') mode('3d'); if (!mview.on && !skview.on) modelOn(true); toast('Model and Sketch are in the bar over the 3D. Export PNG, beside them, saves the picture.', 7000); };
$('turn').onclick = () => { turned = !turned; localStorage.setItem('kca-plan-turned', turned ? '1' : '0'); turnPlan(); $('turn').blur(); };
$('fit').onclick = () => view.fit(box(false)); $('fitall').onclick = () => view.fit(box(true));
{ // a double click of the wheel fits everything, as in Revit, in plan and 3D, keeping the direction
  let last = null, down = null;
  $('stage').addEventListener('pointerdown', e => { if (e.button === 1) down = [e.clientX, e.clientY]; }, true);
  $('stage').addEventListener('pointerup', e => {
    if (e.button !== 1 || !down) return;
    const still = Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5, now = performance.now(); down = null;
    if (!still) { last = null; return; }
    if (last && now - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8) { last = null; view.fit(box(true)); }
    else last = { t: now, x: e.clientX, y: e.clientY };
  }, true);
}
$('under').onclick = $('under2').onclick = () => $('fdxf').click();
$('impdxf').onclick = () => $('fimp').click();
$('fimp').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) loadDxf(f, true); };
// Context from a Forma export (the zip as it comes): buildings and terrain, in place of the context before. Its few trees
// are not taken (Max, 23/12/2026): Add trees brings the real ones.
// The tool's ground, 0, is set to Forma's terrain at the site (opt.project.ground, m AOD).
$('impforma').onclick = () => { $('impforma').blur(); $('fforma').click(); };
// Land Registry parcels (parcels.js) for what the plan shows, from planning.data.gov.uk: an underlay of their own,
// not in the option file, which keeps the area to fetch them again where there is no copy (keep.js)
let fetching = false;
// The context area row under Underlays: its size, Draw area and Clear
function areaPanel() {
  const a = readArea(opt.project.area), box = $('carea');
  if (!box || !carea) return;
  const draw = el('button', { textContent: carea.on ? 'Drawing…' : a ? 'Redraw' : 'Draw area', title: 'Click two opposite corners in plan: the parcels (and later other context) are brought for this area' });
  draw.onclick = () => { draw.blur(); if (carea.on) carea.stop(); else carea.start(); };
  const parts = [el('span', { className: 'nm', textContent: a ? `Context area: ${sizeText(a)}` : 'Context area: not set' }), draw];
  if (a) parts.push(Object.assign(el('button', { textContent: 'Clear', title: 'Take the context area off' }), { onclick: () => { carea.clear(); areaPanel(); } }));
  box.replaceChildren(el('div', { className: 'row' }, ...parts));
}
// The model extent: how far the context shows, in plan and 3D (crop.js)
function extentPanel() {
  const a = readArea(opt.project.extent), box = $('mextent');
  if (!box || !cextent) return;
  const on = el('input', { type: 'checkbox', checked: !!a && opt.project.crop !== false, disabled: !a });
  on.onchange = () => { on.blur(); change(() => { if (on.checked) delete opt.project.crop; else opt.project.crop = false; }); };
  const but = (textContent, title, f) => { const b = el('button', { textContent, title }); b.onclick = () => { b.blur(); f(); }; return b; };
  const put = v => { change(() => { opt.project.extent = v; delete opt.project.crop; }); toast(`Model extent: ${sizeText(v)}. Nothing of the context shows beyond it.`); };
  const cad = underlays.map(u => [u, u.name === PARCELS ? null : readArea(extentOf(u))]).filter(x => x[1]).sort((p, q) => km2(q[1]) - km2(p[1]))[0]; // the largest drawing loaded
  box.replaceChildren(el('div', { className: 'row' }, el('label', { className: 'nm', title: 'Untick to see all of the context again; the extent is kept' }, on, a ? ` Crop to ${sizeText(a)}` : ' Crop: no extent set')),
    el('p', { className: 'hbtns' }, ...(cad ? [but('From the CAD plan', `The frame of ${cad[0].name}: ${sizeText(cad[1])}`, () => put(cad[1]))] : []),
      but(cextent.on ? 'Drawing…' : a ? 'Redraw' : 'Draw extent', 'Click two opposite corners in plan', () => (cextent.on ? cextent.stop() : cextent.start())),
      ...(a ? [but('Clear', 'Take the model extent off', () => { change(() => { delete opt.project.extent; delete opt.project.crop; }); })] : [])));
}
// The section box buttons over the 3D (section.js)
function secBar() { const on = !!opt.project.section?.on; $('secbox').setAttribute('aria-pressed', on); $('secfit').hidden = !on || !!view.model?.on || !!secs?.active; $('secbox').hidden = !!secs?.active; $('secout').hidden = !secs?.active; } // one cut at a time
// The area the parcels are brought for: the context area; if there is none, one round the sites (else the
// buildings, else what the plan shows), which is then kept as the context area
function parcelArea() {
  const a = readArea(opt.project.area);
  if (a) return { a, made: false };
  const ss = (opt.project.sites || []).map(q => q.points), bs = opt.buildings.flatMap(b => b.tiers.map(t => t.outline.points));
  let b = suggestArea(ss.length ? ss : bs);
  if (!b && view.mode === 'plan') b = bounds([[0, 0], [view.w, 0], [0, view.h], [view.w, view.h]].map(([x, y]) => view.toWorld(x, y, 0)));
  return b ? { a: readArea(b), made: true } : null;
}
async function addParcels(given = null) {
  if (fetching) return;
  if (!given && !readArea(opt.project.area) && !underlays.length && !opt.buildings.length && !(opt.project.sites || []).length && !pics.bounds().length) return toast('Load the site plan (a DXF in real coordinates) or draw the site boundary first, so the tool knows where to look.', 8000);
  const pick = given ? { a: readArea(given), made: false } : parcelArea(), b = pick?.a;
  if (!b) return toast('Draw the context area first (Underlays › Draw area), so the tool knows where to look.', 8000);
  if (!isBng(b[0], b[1]) || !isBng(b[2], b[3])) return toast('The context area is not in British National Grid, so there are no Land Registry parcels to fetch. Load the site in real coordinates first.', 9000);
  if (km2(b) > MOST_KM2) return toast(`The context area is ${km2(b).toFixed(1)} km²; parcels are fetched for up to ${MOST_KM2} km² at a time. Draw a smaller one (Underlays › Redraw).`, 9000);
  if (pick.made) change(() => { opt.project.area = b; }); // shown in plan, so it is clear what was fetched
  fetching = true; $('parcels').disabled = $('trees').disabled = true;
  toast('Fetching the Land Registry parcels…', 60000);
  try {
    const { parcels } = await fetchParcels(b, { progress: n => toast(`Fetching the Land Registry parcels… ${num(n)}`, 60000) });
    if (!parcels.length) return toast('planning.data.gov.uk has no Land Registry parcels here. They cover England only.', 9000);
    const old = underlays.find(v => v.name === PARCELS), u = new Underlay(PARCELS, parcelLines(parcels), 1);
    u.parcels = parcels; u.own = false;
    u.colour = old?.colour || ['#b4532a', '#7a5aa6', '#3f7d58', '#7c8794'].find(v => !underlays.some(x => x.colour === v)) || '#b4532a';
    const first = !underlays.length && !opt.buildings.length && !(opt.project.sites || []).length;
    underlays = [...underlays.filter(v => v.name !== PARCELS), u];
    u.id = idOf(new TextEncoder().encode(JSON.stringify(parcels)), 1);
    change(() => listUnder({ name: PARCELS, metresPerUnit: 1, parcels: b.map(v => Math.round(v)), id: u.id }));
    keepUnder(u);
    view.near([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    view.setUnderlays(underlays);
    if (first) view.fit(b);
    underPanel(); refresh();
    toast(`${num(parcels.length)} Land Registry parcels for the context area (${sizeText(b)}${pick.made ? ', set round the site: Redraw under Underlays changes it' : ''}), whole where its edge cuts them${old ? ', in place of those before' : ''}. They show the indicative extent of each title, not the legal boundary. To take one as a site boundary, press Add site boundary and click inside it, near a side.`, 12000);
  } catch (x) { toast(x.message, 9000); } finally { fetching = false; $('parcels').disabled = $('trees').disabled = false; }
}
$('parcels').onclick = () => { $('parcels').blur(); addParcels(); };
// Real trees (trees.js) for the context area, from environment.data.gov.uk, in place of the trees there were. Kept
// with the option, so they need the internet only once. Those inside a site or a context building are left out.
async function addTrees() {
  if (fetching) return;
  if (!readArea(opt.project.area) && !underlays.length && !opt.buildings.length && !(opt.project.sites || []).length && !pics.bounds().length) return toast('Load the site plan (a DXF in real coordinates) or draw the site boundary first, so the tool knows where to look.', 8000);
  const pick = parcelArea(), b = pick?.a;
  if (!b) return toast('Draw the context area first (Underlays › Draw area), so the tool knows where to look.', 8000);
  if (!isBng(b[0], b[1]) || !isBng(b[2], b[3])) return toast('The context area is not in British National Grid, so there are no trees to fetch. Load the site in real coordinates first.', 9000);
  if (km2(b) > TREES_KM2) return toast(`The context area is ${km2(b).toFixed(1)} km²; trees are fetched for up to ${TREES_KM2} km² at a time. Draw a smaller one (Underlays › Redraw).`, 9000);
  if (pick.made) change(() => { opt.project.area = b; });
  fetching = true; $('trees').disabled = $('parcels').disabled = true;
  toast('Fetching the trees…', 60000);
  try {
    const p0 = opt.project, sites = (p0.sites || []).map(q => q.points), solid = [...sites, ...(p0.context || []).map(c => c.points)].map(q => ({ q, b: bounds(q) }));
    let onSite = 0;
    const skip = p => { const x = solid.findIndex(s => p[0] > s.b[0] && p[0] < s.b[2] && p[1] > s.b[1] && p[1] < s.b[3] && inside(p, s.q)); if (x >= 0 && x < sites.length) onSite++; return x >= 0; };
    const r = await fetchTrees(b, { skip });
    if (opt.project !== p0 && JSON.stringify(readArea(opt.project.area)) !== JSON.stringify(b)) return toast('The option changed while the trees were being fetched, so they were not added. Press Add trees again.', 9000);
    if (!r.trees.length) return toast(`No trees over 2.5 m found here${r.vom && r.tow ? '. The maps cover England only.' : ', but one of the two maps did not answer: try again later.'}`, 9000);
    if (r.trees.length > TREES_MOST) return toast(`There are ${num(r.trees.length)} trees in the context area, too many for a smooth 3D view (${num(TREES_MOST)} at most). Draw a smaller one (Underlays › Redraw).`, 9000);
    const was = (opt.project.trees || []).length;
    change(() => { opt.project.trees = r.trees; seatTrees(opt.project); });
    toast(`${num(r.trees.length)} trees for the context area (${sizeText(b)}${pick.made ? ', set round the site: Redraw under Underlays changes it' : ''}), with their heights${was ? `, in place of the ${num(was)} from before` : ''}.${onSite ? ` ${num(onSite)} inside the site boundary left out: see the tree survey for those.` : ''} In groups and woods their number and places are an estimate.`
      + (r.vom ? '' : ' The LIDAR map did not answer, so woods and some rows are missing: press Add trees again later.') + (r.tow ? '' : ' The Forest Research map did not answer, so some small trees are missing: press Add trees again later.'), 12000);
  } catch (x) { toast(x.message, 9000); } finally { fetching = false; $('trees').disabled = $('parcels').disabled = false; }
}
$('trees').onclick = () => { $('trees').blur(); addTrees(); };
$('fforma').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  toast('Reading the Forma export…', 20000);
  try {
    const ss = (opt.project.sites || []).map(q => q.points), sp = ss.length ? ss.reduce((a, q) => (area(q) > area(a) ? q : a)) : null, bs = opt.buildings.flatMap(b => b.tiers.map(t => t.outline.points)).flat(); // ground level taken in the largest site
    const at = sp ? innerPoint(sp) : bs.length ? (b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])(bounds(bs)) : null;
    const r = await readForma(await f.arrayBuffer(), at);
    if (!r.buildings.length) return toast('There are no buildings in this Forma export.', 8000);
    // in place of all the context before, also that from an underlay (OpenStreetMap): the same neighbours, with no heights.
    // All come in, also those on the site; those that stand where a demolished one stood stay demolished (ctx.js)
    const old = opt.project.context || [], was = old.filter(c => c.src === 'forma').length, osm = old.length - was, all = readContext(r.buildings.map(c => ({ ...c, src: 'forma' })));
    const dem = ctxB.again(all, opt.project.gone || []), list = dem.keep;
    change(() => { const p = opt.project; p.context = list; if (dem.gone.length) p.gone = dem.gone; else delete p.gone; p.ground = r.ground; p.forma = { file: f.name, date: new Date().toISOString().slice(0, 10), ...r.layers }; if (r.terrain) p.terrain = r.terrain; else delete p.terrain; seatTrees(p); }); // the trees there are stay, on the new terrain
    const got = all.length, n = x => x.toLocaleString('en-GB'), on = ss.length ? onSites(list, ss).length : 0, nt = (opt.project.trees || []).length;
    toast(`${n(got)} context buildings from Forma, with their heights${was ? `, in place of the ${n(was)} from before` : ''}${r.terrain ? ' and the terrain' : ''}.${nt ? '' : ' For the trees, press Add trees.'}${osm ? ` The ${n(osm)} from the underlay were removed, as they are the same neighbours with no heights; Ctrl+Z brings them back.` : ''}`
      + (dem.gone.length ? ` ${n(dem.gone.length)} stay demolished, as before.` : '') + (on ? ` ${n(on)} stand on the site: to demolish them, Demolish all on the sites or Demolish, under Context buildings.` : '')
      + (got < r.buildings.length ? ` ${n(r.buildings.length - got)} with a faulty outline left out.` : ''), 12000);
  } catch (x) { toast(x.message, 9000); }
};
$('fdxf').onchange = e => { const f = [...e.target.files]; e.target.value = ''; loadFiles(f); };
// DXF files are underlays; images and PDFs go under the plan to trace over
async function loadFiles(f) {
  for (const x of f.filter(isPicture)) await pics.add(x);
  const d = f.filter(x => /\.dxf$/i.test(x.name));
  if (d.length) loadDxf(d);
  else if (!f.some(isPicture) && f.length) toast('Only DXF files, images and PDFs can be loaded here. Use Open for an option.');
}
$('help').onclick = () => $('dhelp').showModal();
$('notes').onclick = () => $('dnotes').showModal();
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault();
  const f = [...e.dataTransfer.files], d = f.filter(x => /\.dxf$/i.test(x.name));
  if (d.length || f.some(isPicture)) loadFiles(f); else if (f.length) toast('Only DXF files, images and PDFs can be dropped here. Use Open for an option.');
});

const form = $('fset');
// The design directions in Settings: a row each, with its name, angle, Pick (from the drawing) and ×
function dirRow(d) {
  const name = el('input', { className: 'dn', value: d.name, maxLength: 30, autocomplete: 'off' }), a = el('input', { type: 'number', min: -360, max: 360, step: 'any', value: Number(d.a.toFixed(3)), required: true });
  name.setAttribute('aria-label', 'Name of the direction'); a.setAttribute('aria-label', 'Angle in degrees');
  const pick = el('button', { type: 'button', textContent: 'Pick', title: 'From the drawing: click a line, or two points' }), x = el('button', { type: 'button', className: 'x', textContent: '×', title: 'Remove this direction' });
  pick.onclick = () => { pickRow = a; $('dset').close(''); if (view.mode !== 'plan') mode('plan'); setTool('select'); pickAxis = []; hint(); };
  x.onclick = () => { x.closest('tr').remove(); dirButtons(); };
  const r = el('tr', {}, el('td', {}, name), el('td', {}, a, ' °'), el('td', {}, pick), el('td', {}, x));
  r.dataset.id = d.id;
  return r;
}
function dirButtons() { const n = $('dirrows').children.length; for (const x of $('dirrows').querySelectorAll('.x')) x.disabled = n < 2; $('diradd').disabled = n >= M.MAX_DIRS; }
$('diradd').onclick = () => {
  const used = new Set([...$('dirrows').querySelectorAll('.dn')].map(i => i.value.trim()));
  let k = $('dirrows').children.length + 1; while (used.has(`Direction ${k}`)) k++;
  const r = dirRow({ id: M.dirId(), name: `Direction ${k}`, a: 0 }); $('dirrows').append(r); dirButtons(); r.querySelector('.dn').select();
};
// New list of directions: a building whose direction is gone takes the first; so does the active one
function setDirs(list) {
  const p = opt.project, ids = new Set(list.map(d => d.id));
  p.dirs = list.slice(0, M.MAX_DIRS);
  if (!ids.has(p.dir)) p.dir = p.dirs[0].id;
  for (const b of opt.buildings) if (b.dir && !ids.has(b.dir)) delete b.dir;
}
// The active direction, beside Ortho; the last item opens Settings
function dirBar() {
  const s = $('dir'), ds = opt.project.dirs, key = JSON.stringify([ds, opt.project.dir]);
  if (s.dataset.key !== key) {
    s.replaceChildren(...ds.map(d => el('option', { value: d.id, textContent: `${d.name} ${Number(d.a.toFixed(2))}°` })), el('option', { value: '+', textContent: 'Edit directions…' }));
    s.dataset.key = key;
  }
  s.value = M.activeDir(opt.project).id;
}
$('dir').onchange = () => {
  const v = $('dir').value; $('dir').blur();
  if (v === '+') { dirBar(); return $('settings').click(); }
  const d = opt.project.dirs.find(x => x.id === v);
  if (!d) return dirBar();
  change(() => { opt.project.dir = v; });
  toast(`Working on ${d.name}, ${Number(d.a.toFixed(2))}°. Ortho, Shift, the view cube and new buildings follow it; buildings already drawn keep their own.`);
};
function fill(r, dirs = true) {
  if (dirs) { $('dirrows').replaceChildren(...opt.project.dirs.map(dirRow)); dirButtons(); }
  const v = { ground: r.floorHeights.ground * 1000, typical: r.floorHeights.typical * 1000, h0: r.homeSizes[0], h1: r.homeSizes[1] ?? r.homeSizes[0] };
  for (const k in r.rates) v[k] = r.rates[k] * 100;
  for (const k in v) form.elements[k].value = Number(v[k].toFixed(4));
}
function fillLoc(l = opt.project.location) { // the location; empty, the placeholders show what the drawing gives
  const c = centre(), g = c && isBng(c[0], c[1]) ? fromBng(c[0], c[1]) : null;
  for (const k of ['lat', 'lon', 'north', 'zone']) { form.elements[k].value = l?.[k] ?? ''; form.elements[k].placeholder = g ? String(g[k]) : k === 'zone' ? 'Europe/London' : ''; }
  $('locnote').textContent = l ? '' : g ? 'Not set: the sun uses the values shown in grey, from the National Grid coordinates of the drawing.' : 'Not set. Type the latitude and longitude, or draw in British National Grid coordinates.';
}
$('locbng').onclick = () => { const c = centre(); if (c && isBng(c[0], c[1])) fillLoc(fromBng(c[0], c[1])); else toast('The drawing is not in British National Grid coordinates. Type the latitude and longitude.'); };
// The export origin (orig.js): empty, the suggested one shows in grey and the first export keeps it
function fillOrg(o = opt.project.origin) {
  const s = suggest(opt);
  form.elements.oe.value = o?.e ?? ''; form.elements.on.value = o?.n ?? '';
  form.elements.oe.placeholder = s ? String(s.e) : ''; form.elements.on.placeholder = s ? String(s.n) : '';
  const w = o || s ? warning(opt, o || s) : '';
  $('orgnote').textContent = (o ? '' : s ? `Not set: the suggested one, ${fmtEN(s)}, is used and kept at the first export. ` : 'Not set: it is suggested once something is drawn. ') + w;
}
$('orgsug').onclick = () => { const s = suggest(opt); if (s) fillOrg(s); else toast('Draw the site boundary or a building first.'); };
$('settings').onclick = () => { fill(rules()); fillLoc(); fillOrg(); $('dset').returnValue = ''; $('dset').showModal(); };
$('setdef').onclick = () => fill(M.defaultRules(), false); // the rules only: the directions belong to the site
$('setno').onclick = () => $('dset').close('');
$('dset').onclose = () => {
  if ($('dset').returnValue !== 'ok') return;
  const v = k => Number(form.elements[k].value), f = k => form.elements[k].value.trim();
  let loc = null; // both latitude and longitude, or no location
  if (f('lat') && f('lon') && Math.abs(v('lat')) <= 90 && Math.abs(v('lon')) <= 180) {
    const zone = zoneOk(f('zone')) ? f('zone') : 'Europe/London';
    if (f('zone') && zone !== f('zone')) toast(`"${f('zone')}" is not a time zone this browser knows, so Europe/London is used. Write it as Europe/Madrid, Asia/Dubai…`, 7000);
    loc = { lat: v('lat'), lon: v('lon'), north: f('north') ? ((v('north') + 540) % 360) - 180 : 0, zone };
  } else if (f('lat') || f('lon')) toast('The location needs both latitude and longitude; it was not changed.', 6000);
  const org = f('oe') && f('on') ? readOrigin({ e: v('oe'), n: v('on') }) : null;
  if (!org && (f('oe') || f('on'))) toast('The export origin needs both easting and northing; it was not changed.', 6000);
  change(() => {
    if (org) opt.project.origin = org; else if (!f('oe') && !f('on')) delete opt.project.origin;
    if (loc) opt.project.location = loc; else if (!f('lat') && !f('lon')) delete opt.project.location;
    setDirs([...$('dirrows').children].map((r, i) => ({ id: r.dataset.id, name: r.querySelector('.dn').value.trim() || `Direction ${i + 1}`, a: M.fold(Number(r.querySelector('input[type=number]').value) || 0) })));
    opt.project.rules = {
      floorHeights: { ground: v('ground') / 1000, typical: v('typical') / 1000 },
      rates: { gia: v('gia') / 100, niaResidential: v('niaResidential') / 100, niaResidentialGround: v('niaResidentialGround') / 100, niaOther: v('niaOther') / 100 },
      homeSizes: [v('h0'), v('h1')],
    };
  });
};

// ---------- export ----------
// Everything into one folder for Rhino, SketchUp, Revit and Forma (expui.js, exp.js); the export origin shows in plan
const exporter = makeExport({ opt: () => opt, change: f => change(f), toast, dialog: $('dexp'), $, underlays: () => underlays });
$('export').onclick = () => { stopDraw(); $('export').blur(); exporter.open(); };
{ const u = view.under; view.under = () => { u?.(); drawOrigin(view, opt); }; }
{ const a = view.after; view.after = () => { a?.(); drawLook(); pics.draw(mouse); }; } // the import check being looked at; the image being scaled, moved or turned

// Presentation: the option as a PDF of A3 pages (pres.js)
makePres({
  view, opt: () => opt, change: f => change(f), toast, button: $('pres'), step: styleOf.step, plan: (...a) => sheet.plan(...a), sketch: skview, model: mview,
  drop: () => { stopDraw(); if (sel) select(null); notes.drop(); restrict.drop(); site.drop(); spaces.drop(); },
  under: () => { view.g.save(); view.crop?.clip2d(view.g); terrB.under(); shade.under(); ctxB.under(); view.g.restore(); spaces.under(); site.under(); restrict.under(); }, marks: (withNotes, withSections) => { site.draw(); restrict.draw(); if (withNotes) notes.draw(); if (withNotes || withSections) secs.draw(true); }, sectionLook: (id, ratio) => secs.look(id, ratio), siteLine: () => site.draw(),
  sunAt: sunOn, sunNow: () => { const s = sun.at, q = sunOn(s.month, s.day, s.hour); return q && { vec: q.vec, up: q.alt > 0, text: `${s.day} ${new Date(2000, s.month - 1).toLocaleDateString('en-GB', { month: 'long' })}, ${String(Math.floor(s.hour + 1 / 120)).padStart(2, '0')}:${String(Math.floor((s.hour * 60 + 0.5) % 60)).padStart(2, '0')} ${q.zone}` }; },
});

// ---------- start ----------
saved = snapText();
try {
  const k = JSON.parse(localStorage.getItem(KEY));
  if (k) {
    opt = M.readOption(k.opt); saved = k.saved;
    seatAll(opt); if (k.opt === k.saved) saved = snapText(); // placing the buildings is not a change of the user's
    if (opt.buildings.length) toast('Your last option is back.');
  }
} catch { opt = M.newOption(); saved = snapText(); }
view.barH = () => $('bar').offsetHeight; // the bar at the bottom covers this much of the plan: Fit leaves it free
underPanel(); refresh(); view.fit(box(false));
stages.go(opt.buildings.length ? stages.kept() || 'draw' : 'setup', false); // an empty option starts by its set up
matchUnders().then(n => { if (n && opt.buildings.length) toast('Your last option is back. Some underlays have no copy on this computer: load them once, under Underlays in Set up.', 8000); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
