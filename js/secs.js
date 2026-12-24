// Sections (Max, 22/12/2026): lines drawn in plan, as in Revit. Each one opens the 3D cut along it and seen straight on;
// there is no 2D drawing of its own. Kept with the option as opt.project.sections = [{ id, name, p, q, depth, z? }]:
// the line from p to q (E, N, metres), looking to its left (drawn from left to right, it looks up the page), as far as
// depth metres. z = [bottom, top] in metres from our ground, only once dragged; without it, all there is.
// Optional, as for a saved view (views.js): kind 'persp' (without it, axonometric), style, and cam, the camera when it is
// not straight on: { pos, tgt, half, zoom }, placed from the line, so it goes with it when the line moves or is flipped.
// The cut is the one of the section box (crop.js, section.js): the box of the open section takes its place.
import { segDist } from './geom.js';
import { facesOf, cutRing, holds } from './crop.js';
import { FAR, asKind } from './cam.js';

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const mm = v => Math.round(v * 1000) / 1000;
export const SHORT = 1, SHALLOW = 0.5, DEEP = 5000; // metres: the shortest line, the least and the greatest depth

const camOk = c => !!c && [c.pos, c.tgt].every(p => Array.isArray(p) && p.length === 3 && p.every(v => num(v, -1e6, 1e6))) && num(c.half, 0.01, 1e7) && num(c.zoom, 1e-6, 1e6) && Math.hypot(...c.pos.map((v, i) => v - c.tgt[i])) > 0.01;
// Sound sections, from a file or nothing
export function readSections(l) {
  const ids = new Set(), pt = p => Array.isArray(p) && p.length === 2 && p.every(v => num(v, -1e9, 1e9));
  return (Array.isArray(l) ? l : []).slice(0, 200).filter(s => s && typeof s.id === 'string' && s.id && !ids.has(s.id) && pt(s.p) && pt(s.q) && Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]) >= SHORT - 1e-6 && num(s.depth, SHALLOW, DEEP) && ids.add(s.id))
    .map(s => ({ id: s.id, name: (typeof s.name === 'string' && s.name.trim().slice(0, 40)) || 'Section', p: [...s.p], q: [...s.q], depth: s.depth, ...(Array.isArray(s.z) && s.z.length === 2 && s.z.every(v => num(v, -1e4, 1e4)) && s.z[1] - s.z[0] >= 0.5 ? { z: [...s.z] } : {}), ...(s.kind === 'persp' ? { kind: 'persp' } : {}), ...(['model', 'sketch', 'plain'].includes(s.style) ? { style: s.style } : {}), ...(camOk(s.cam) ? { cam: { pos: [...s.cam.pos], tgt: [...s.cam.tgt], half: s.cam.half, zoom: s.cam.zoom } } : {}) }));
}
// The next free name: Section A, B, ... Z, AA, AB, ...
export function nextName(list) {
  const used = new Set(list.map(s => s.name.toLowerCase()));
  for (let i = 0; ; i++) { let n = '', k = i; do { n = String.fromCharCode(65 + k % 26) + n; k = Math.floor(k / 26) - 1; } while (k >= 0); if (!used.has(`section ${n}`.toLowerCase())) return `Section ${n}`; }
}
// What goes in the round head: the last word when it is short, such as the A of Section A
export const markOf = name => { const w = name.trim().split(/\s+/).pop(); return w.length <= 3 ? w : ''; };
// Along the line, the way it looks, and its length
export function axesOf(s) { const l = Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]), u = [(s.q[0] - s.p[0]) / l, (s.q[1] - s.p[1]) / l]; return { u, v: [-u[1], u[0]], l }; }
export const flip = s => ({ ...s, p: [...s.q], q: [...s.p] });
// A direction that a line from a to w is close to: the nearest within tol of dirs [{ a (radians), name }], along or
// square to it, with w moved onto it. The first ones win a tie. null: none is close
export function along(a, w, dirs, tol = 0.035) {
  const dx = w[0] - a[0], dy = w[1] - a[1], t = Math.atan2(dy, dx); let best = null;
  if (Math.hypot(dx, dy) < 1e-6) return null;
  for (const d of dirs) for (let k = 0; k < 4; k++) {
    if (d.only && k % 2) continue; // only: not square to it
    const c = d.a + k * Math.PI / 2, off = Math.abs(Math.atan2(Math.sin(t - c), Math.cos(t - c)));
    if (off <= tol && (!best || off < best.off - 0.002)) best = { off, c, name: k % 2 ? d.square || `Square to ${d.name}` : d.along || d.name };
  }
  if (!best) return null;
  const u = [Math.cos(best.c), Math.sin(best.c)], n = dx * u[0] + dy * u[1];
  return { p: [a[0] + u[0] * n, a[1] + u[1] * n], name: best.name };
}
// The angle of the line in plan: 0 is east, anticlockwise, to a tenth of a degree
export const angleOf = s => { const v = Math.round(Math.atan2(s.q[1] - s.p[1], s.q[0] - s.p[0]) * 1800 / Math.PI) / 10; return v < 0 ? v + 360 : v === 0 ? 0 : v; };
// The compass point it looks to, from grid north
export const looks = s => { const { v } = axesOf(s); return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][((Math.round(Math.atan2(v[0], v[1]) / (Math.PI / 4)) % 8) + 8) % 8]; };
// The box of a section between two heights; earth: where there is no terrain, the ground shows cut too, flat (section.js)
export function boxOf(s, z) { const { u, l } = axesOf(s); return { on: true, a: Math.atan2(u[1], u[0]), o: [...s.p], u: [0, l], v: [0, s.depth], z: [...z], earth: true }; }
// And back: the section after its box has been dragged. was: the box before
export function fromBox(s, b, was) {
  const c = Math.cos(b.a), n = Math.sin(b.a), at = (i, j) => [mm(b.o[0] + i * c - j * n), mm(b.o[1] + i * n + j * c)], z = b.z[0] !== was.z[0] || b.z[1] !== was.z[1] ? [...b.z] : s.z;
  return { ...s, p: at(b.u[0], b.v[0]), q: at(b.u[1], b.v[0]), depth: mm(b.v[1] - b.v[0]), ...(z ? { z } : {}) };
}
// How far a new section looks: past everything ahead of it, among outlines; 50 m when there is nothing
export function reach(s, rings) {
  const { u, v, l } = axesOf(s), wide = facesOf({ a: Math.atan2(u[1], u[0]), o: s.p, u: [0, l], v: [0, DEEP] });
  let d = 0;
  for (const r of rings) { const c = cutRing(r, wide); if (c) for (const q of c) d = Math.max(d, (q[0] - s.p[0]) * v[0] + (q[1] - s.p[1]) * v[1]); }
  return d > 0.01 ? Math.min(DEEP, Math.max(10, Math.ceil(d + 5))) : 50;
}
// The heights that take in all there is in the box. solids: [{ points, from, to }]; high(p): the terrain from our ground, or null
export function heights(s, solids, high) {
  const F = facesOf(boxOf(s, [0, 1])), N = 24, { u, v, l } = axesOf(s);
  let lo = 0, hi = 5;
  for (const x of solids) if (x.points.some(q => holds(F, q)) || cutRing(x.points, F)) { lo = Math.min(lo, x.from); hi = Math.max(hi, x.to); }
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const a = l * i / N, b = s.depth * j / N, h = high([s.p[0] + u[0] * a + v[0] * b, s.p[1] + u[1] * a + v[1] * b]); if (h !== null) { lo = Math.min(lo, h); hi = Math.max(hi, h); } }
  return [Math.floor(lo - 5), Math.ceil(hi + 5)];
}
// The camera straight on to the section; ratio: width over height of the picture
export function lookAt(s, box, ratio) {
  const { v } = axesOf(s), c = [(s.p[0] + s.q[0]) / 2, (s.p[1] + s.q[1]) / 2], z = (box.z[0] + box.z[1]) / 2, w = box.u[1] - box.u[0], h = box.z[1] - box.z[0];
  return { kind: 'axo', pos: [c[0] - v[0] * FAR, c[1] - v[1] * FAR, z], tgt: [...c, z], half: Math.max(h / 2, w / 2 / ratio) * 1.12, zoom: 1, section: box };
}

// A camera kept with the section, from the middle of its line: along it, the way it looks, and up. And back
export function camOf(s, v) { const { u, v: n } = axesOf(s), c = [(s.p[0] + s.q[0]) / 2, (s.p[1] + s.q[1]) / 2], at = p => { const x = p[0] - c[0], y = p[1] - c[1]; return [x * u[0] + y * u[1], x * n[0] + y * n[1], p[2]].map(mm); }; return { pos: at(v.pos), tgt: at(v.tgt), half: v.half, zoom: v.zoom }; }
export function fromCam(s) { const { u, v: n } = axesOf(s), c = [(s.p[0] + s.q[0]) / 2, (s.p[1] + s.q[1]) / 2], at = p => [c[0] + p[0] * u[0] + p[1] * n[0], c[1] + p[0] * u[1] + p[1] * n[1], p[2]]; return { kind: s.kind || 'axo', pos: at(s.cam.pos), tgt: at(s.cam.tgt), half: s.cam.half, zoom: s.cam.zoom }; }
// The section as its page and the 3D show it: its own camera, or straight on
export const viewOf = (s, box, ratio) => (s.cam ? { ...fromCam(s), section: box } : asKind(lookAt(s, box, ratio), s.kind || 'axo'));
// The section with the other kind of camera
export function toKind(s, kind) { const { kind: _, ...r } = s; if (s.cam) r.cam = camOf(s, asKind(fromCam(s), kind)); return kind === 'persp' ? { ...r, kind } : r; }

const INK = '#111827', BLUE = '#1d4ed8', R = 12; // R: the round head, in pixels
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// ctx: { view, ov (the canvas over the plan), opt(), change(f), toast, hint(), dirs() ([{ a, name }], the one in use first), sides(a, w) (the same, of the buildings near a line), snap() (Snap is on), catch(w) (a corner or midpoint, or null), free() (the plan is at rest),
//        taken(x, y) (a handle of the selected building is there), before() (ends other tools), solids() (ours and the context, for the heights),
//        ahead() (outlines a new section looks past), high(p), shown(), show() (annotations), panel (the list's element), bar() (redraw the buttons),
//        other() (something else is selected), drop() (lets go of it), idle() (3D with nothing selected), to3d(), axo() (the camera is axonometric again), fly(view, v), style() and setStyle(id) (Model, Sketch or colours by use), styleOf(id) (the one of a section) }
export function makeSections(ctx) {
  const { view, ov } = ctx, screen = view.g, list = () => ctx.opt().project.sections || [], find = id => list().find(s => s.id === id) || null;
  let on = false, first = null, cur = null, snapped = null; // drawing: the first point, and where the line would go
  let sel = null, hot = null, drag = null, active = null, back = null, dressed = null, boxed = null; // active: the section open in 3D; back: the camera before it; dressed: [the style before it, its own]
  const here = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const put = (id, f) => ctx.change(() => { const l = list(), i = l.findIndex(s => s.id === id); if (i >= 0) l[i] = f(l[i]); });
  const world = m => view.toWorld(m[0], m[1], 0);
  // Where an end goes, from the other end a: anywhere, at any angle. With Snap on, close to a corner or a midpoint it catches it,
  // and close to one of the directions of the scheme or of a building nearby it follows it. square (Shift): only along
  // or across the direction in use; own: the line it had, when an end is dragged. Returns { p, name, dir }
  function aim(a, w, square, own = null) {
    if (square) return own ? along(a, w, [own], Math.PI) : along(a, w, ctx.dirs().slice(0, 1), Math.PI);
    if (!ctx.snap()) return { p: w };
    const c = ctx.catch(w); if (c && Math.hypot(c.p[0] - a[0], c.p[1] - a[1]) >= SHORT) return { p: c.p, name: c.kind, at: true };
    return along(a, w, [...(own ? [own] : []), ...ctx.dirs(), ...ctx.sides(a, w)]) || { p: w };
  }

  // ---------- the 3D ----------
  function boxNow(s) { return boxOf(s, s.z || heights(s, ctx.solids(), ctx.high)); }
  function cut() { // the box of the open section, in place of the section box
    if (!active || view.held || view.mode !== '3d') return null;
    const s = find(active); if (!s) return null;
    return boxed ||= boxNow(s);
  }
  { const b3 = view.build3d.bind(view); view.build3d = (...a) => { boxed = null; b3(...a); }; } // the heights may have changed
  { // the 3D turns about the middle of the open section, unless a building is selected
    const pivot = view.pivot.bind(view);
    view.pivot = () => { const s = !view.sel && cut(); if (!s) return pivot(); const c = Math.cos(s.a), n = Math.sin(s.a), i = (s.u[0] + s.u[1]) / 2, j = (s.v[0] + s.v[1]) / 2, q = pivot(); return q.set(s.o[0] + i * c - j * n - view.o[0], s.o[1] + i * n + j * c - view.o[1], (s.z[0] + s.z[1]) / 2); };
  }
  const look = (s, ratio) => viewOf(s, boxNow(s), ratio);
  function open(id) {
    const s = find(id); if (!s) return;
    stop(); sel = null; hot = null; ov.style.cursor = '';
    if (!active && view.placed) back = view.getView();
    const flat = view.mode !== '3d';
    active = id; boxed = null;
    if (flat) ctx.to3d(); else view.build3d();
    { const own = ctx.styleOf(id); dressed = [dressed ? dressed[0] : ctx.style(), own]; ctx.setStyle(own); }
    const v = look(s, view.w / view.h);
    if (flat) view.setView(v); else ctx.fly(view, v);
    ctx.axo(); ctx.bar(); ctx.hint(); panel();
  }
  // Back to the whole model, with the camera it had
  function out(camera = true) {
    if (!active) return;
    active = boxed = null;
    if (view.mode === '3d') view.build3d();
    if (camera && back) { view.setView(back); ctx.axo(); }
    if (camera && dressed && ctx.style() === dressed[1]) ctx.setStyle(dressed[0]); // the style it had too, unless another was pressed
    back = dressed = null; ctx.bar(); ctx.hint(); panel(); view.draw();
  }
  const recut = (b, was) => { const id = active; put(id, s => fromBox(s, b, was)); }; // its box was dragged in 3D

  // ---------- drawing one ----------
  function stop() { if (!on) return; on = false; first = cur = snapped = null; ov.style.cursor = ''; ctx.bar(); ctx.hint(); view.draw(); }
  function start() { ctx.before(); if (!ctx.shown()) ctx.show(); sel = null; on = true; first = cur = snapped = null; ov.style.cursor = 'crosshair'; ctx.bar(); ctx.hint(); view.draw(); }
  function add(p, q) {
    const l = list(), used = new Set(l.map(s => s.id)); let n = l.length + 1; while (used.has(`x${n}`)) n++;
    const s = { id: `x${n}`, name: nextName(l), p: p.map(mm), q: q.map(mm), depth: 50 };
    s.depth = reach(s, ctx.ahead());
    sel = s.id; stop();
    ctx.change(() => { ctx.opt().project.sections = [...l, s]; });
    ctx.toast(`${s.name}, looking ${looks(s)}. Click its round head to open it in 3D.`);
  }
  const remove = id => { const s = find(id); if (!s) return; if (active === id) out(); if (sel === id) sel = null; ctx.change(() => { const l = list().filter(x => x.id !== id); if (l.length) ctx.opt().project.sections = l; else delete ctx.opt().project.sections; }); ctx.toast(`${s.name} deleted. Ctrl+Z brings it back.`); };
  const turn = id => put(id, s => { const f = flip(s); f.depth = reach(f, ctx.ahead()); return f; });

  // ---------- on the plan ----------
  // Where things are on screen: the ends, their heads, the far side, the flip arrows
  function lay(s) {
    const { u, v, l } = axesOf(s), a = view.toScreen(s.p, 0), b = view.toScreen(s.q, 0), d = view.dir(s.p, u), n = view.dir(s.p, v), far = [s.p, s.q].map(q => view.toScreen([q[0] + v[0] * s.depth, q[1] + v[1] * s.depth], 0));
    return { u, v, l, a, b, d, n, far, heads: [[a[0] - d[0] * R, a[1] - d[1] * R], [b[0] + d[0] * R, b[1] + d[1] * R]], deep: [(far[0][0] + far[1][0]) / 2, (far[0][1] + far[1][1]) / 2], flip: [(a[0] + b[0]) / 2 - n[0] * 20, (a[1] + b[1]) / 2 - n[1] * 20] };
  }
  const near = (p, q, r) => Math.hypot(p[0] - q[0], p[1] - q[1]) < r;
  function hit(m) { // { id, k: 'head' (i: which end) | 'line' | 'deep' | 'flip' }
    if (!ctx.shown()) return null;
    const l = [...list()].sort((a, b) => (b.id === sel) - (a.id === sel));
    for (const s of l) { const g = lay(s); if (s.id === sel) { if (near(m, g.deep, 11)) return { id: s.id, k: 'deep' }; if (near(m, g.flip, 11)) return { id: s.id, k: 'flip' }; } const i = g.heads.findIndex(h => near(m, h, R + 2)); if (i >= 0) return { id: s.id, k: 'head', i }; }
    if (ctx.taken(...m)) return null;
    for (const s of l) { const g = lay(s); if (segDist(m, g.a, g.b) < 5) return { id: s.id, k: 'line' }; }
    return null;
  }
  const ready = () => view.mode === 'plan' && ctx.free();
  ov.addEventListener('pointerdown', e => { // ahead of the other tools; the wheel and the right button still pan
    if (e.button !== 0 || view.mode !== 'plan') return;
    const m = here(e), eat = () => { e.stopImmediatePropagation(); e.preventDefault(); document.activeElement?.blur?.(); };
    if (on) {
      eat();
      const w = world(m);
      if (!first) { first = ctx.catch(w)?.p ?? w; cur = first; return ctx.hint(); }
      const q = aim(first, w, e.shiftKey).p;
      if (Math.hypot(q[0] - first[0], q[1] - first[1]) >= SHORT) add(first, q);
      return;
    }
    const h = ready() && !e.shiftKey && !e.ctrlKey && !e.metaKey ? hit(m) : null;
    if (!h) { if (sel) { sel = null; view.draw(); ctx.hint(); } return; }
    eat();
    if (h.k === 'flip') return turn(h.id);
    ov.setPointerCapture(e.pointerId);
    drag = { ...h, m, w: world(m), was: structuredClone(find(h.id)), can: sel === h.id, live: null };
  }, true);
  ov.addEventListener('pointermove', e => {
    const m = here(e);
    if (on) { const w = world(m); if (first) { snapped = aim(first, w, e.shiftKey); cur = snapped.p; } else { const c = ctx.catch(w); snapped = c && { p: c.p, name: c.kind, at: true }; } view.draw(); return; }
    if (drag) {
      e.stopImmediatePropagation();
      if (!drag.can || (!drag.live && near(m, drag.m, 4))) return; // the first click selects, so nothing moves by accident
      const s = drag.was, w = world(m), dx = [w[0] - drag.w[0], w[1] - drag.w[1]], { u, v, l } = axesOf(s), n = structuredClone(s);
      const across = dx[0] * v[0] + dx[1] * v[1], go = (p, d, k) => [mm(p[0] + d[0] * k), mm(p[1] + d[1] * k)];
      if (drag.k === 'deep') n.depth = Math.min(DEEP, Math.max(SHALLOW, Math.round((s.depth + across) * 10) / 10)); // every 100 mm
      else if (drag.k === 'line') { n.p = go(s.p, v, across); n.q = go(s.q, v, across); }
      else { // an end: anywhere, about the other end, so the line turns; Shift keeps its angle
        const k = drag.i ? 'q' : 'p', o = drag.i ? s.p : s.q;
        snapped = aim(o, go(s[k], dx, 1), e.shiftKey, { a: Math.atan2(u[1], u[0]), only: true, name: 'Same angle' }); n[k] = snapped.p.map(mm);
        if (Math.hypot(n[k][0] - o[0], n[k][1] - o[1]) < SHORT) return;
      }
      drag.live = n; view.draw(); return;
    }
    if (e.buttons || !ready()) return;
    const h = hit(m), k = h ? `${h.id}${h.k}${h.i ?? ''}` : null;
    if (k !== hot) { hot = k; ov.style.cursor = !h ? '' : h.k === 'line' ? (h.id === sel ? 'move' : 'pointer') : h.k === 'deep' ? 'move' : 'pointer'; view.draw(); }
    if (h) { e.stopImmediatePropagation(); ctx.hint(); }
  }, true);
  ov.addEventListener('pointerup', e => {
    if (on && e.button === 0) return e.stopImmediatePropagation();
    if (!drag || e.button !== 0) return;
    e.stopImmediatePropagation();
    const d = drag; drag = null; snapped = null;
    if (d.live) return put(d.id, () => d.live);
    if (d.k === 'head') return open(d.id);
    ctx.drop(); sel = d.id; view.draw(); ctx.hint(); // a click on the line selects it
  }, true);
  ov.addEventListener('pointercancel', () => { drag = snapped = null; view.draw(); }, true);
  addEventListener('keydown', e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
    const eat = () => { e.stopImmediatePropagation(); e.preventDefault(); };
    if (e.key === 'Escape') {
      if (drag) { eat(); drag = snapped = null; return view.draw(); }
      if (on) { eat(); if (first) { first = cur = snapped = null; ctx.hint(); return view.draw(); } return stop(); }
      if (sel) { eat(); sel = null; view.draw(); ctx.hint(); }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !drag && view.mode === 'plan') { eat(); remove(sel); }
  }, true);

  function one(s, o = {}) { // paper: in black, with no handles
    const g = view.g, { a, b, d, n, far, heads, deep, flip: f } = lay(s), chosen = !o.paper && (o.live || s.id === sel), col = chosen ? BLUE : INK, mark = markOf(s.name);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 6) return;
    g.save(); g.lineCap = 'butt'; g.lineJoin = 'miter';
    if (chosen) { // how far it looks
      g.beginPath(); [a, b, far[1], far[0]].forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath();
      g.fillStyle = 'rgba(29,78,216,.06)'; g.fill();
      g.beginPath(); g.moveTo(...a); g.lineTo(...far[0]); g.lineTo(...far[1]); g.lineTo(...b); g.setLineDash([6, 5]); g.lineWidth = 1.5; g.strokeStyle = BLUE; g.stroke(); g.setLineDash([]);
    }
    for (const [w, c, dash] of [[4, 'rgba(255,255,255,.8)', []], [1.5, col, [16, 4, 3, 4]]]) { g.setLineDash(dash); g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    g.setLineDash([]);
    heads.forEach((h, i) => { // as Revit: a round head with a solid arrow the way it looks
      g.fillStyle = g.strokeStyle = !o.paper && hot === `${s.id}head${i}` ? BLUE : col; g.lineWidth = 1.5;
      const k = R * 1.42; g.beginPath(); g.moveTo(h[0] - d[0] * k, h[1] - d[1] * k); g.lineTo(h[0] + n[0] * k, h[1] + n[1] * k); g.lineTo(h[0] + d[0] * k, h[1] + d[1] * k); g.closePath(); g.fill();
      g.beginPath(); g.arc(h[0], h[1], R, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill(); g.stroke();
      if (mark) view.text(mark, h[0], h[1] + 0.5, { bold: true, size: mark.length > 2 ? 9 : 12, colour: g.strokeStyle, halo: '#fff' });
    });
    if (!mark || chosen) { const h = heads[0][0] <= heads[1][0] ? heads[0] : heads[1]; view.text(s.name, h[0], h[1] - (n[1] < -0.5 ? -R - 11 : R + 11), { bold: true, size: 12, colour: col }); }
    if (chosen) {
      view.text(`${nf.format(axesOf(s).l * 1000)} long · ${angleOf(s)}°`, (a[0] + b[0]) / 2 - n[0] * 42, (a[1] + b[1]) / 2 - n[1] * 42, { size: 12, colour: BLUE });
      view.text(`${nf.format(s.depth * 1000)} deep`, deep[0] + n[0] * 20, deep[1] + n[1] * 20, { size: 12, colour: BLUE });
      if (!o.live) for (const [c, both] of [[deep, false], [f, true]]) { // the depth: one arrow each way on the far side; flip: two arrows side by side
        g.beginPath(); g.arc(c[0], c[1], 9, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1.5; g.stroke();
        g.beginPath();
        for (const m of [1, -1]) { const o2 = both ? 2.5 * m : 0, x = c[0] + d[0] * o2, y = c[1] + d[1] * o2, t = [x + n[0] * 5.5 * m, y + n[1] * 5.5 * m], z = both ? -5 * m : 0; g.moveTo(x + n[0] * z, y + n[1] * z); g.lineTo(...t); for (const w of [1, -1]) { g.moveTo(...t); g.lineTo(t[0] - n[0] * 2.5 * m + d[0] * 2.5 * w, t[1] - n[1] * 2.5 * m + d[1] * 2.5 * w); } }
        g.stroke();
      }
    }
    g.restore();
  }
  function draw(always = false) {
    if (view.mode !== 'plan' || (!always && !ctx.shown())) return;
    const paper = view.g !== screen;
    for (const s of list()) if (paper || s.id !== sel) one(drag?.live && drag.id === s.id ? drag.live : s, { paper });
    if (paper) return;
    if (sel && find(sel)) one(drag?.live && drag.id === sel ? drag.live : find(sel));
    if (snapped?.name && (on || drag)) { if (snapped.at) view.marker({ p: snapped.p, kind: snapped.name }); else { const [x, y] = view.toScreen(snapped.p, 0); view.text(snapped.name, x, y - 32, { bold: true, size: 12, colour: '#c2410c' }); } }
    if (on && first && cur && Math.hypot(cur[0] - first[0], cur[1] - first[1]) >= SHORT) { const s = { id: '', name: nextName(list()), p: first, q: cur, depth: 50 }; s.depth = reach(s, ctx.ahead()); one(s, { live: true }); }
  }

  // ---------- the list ----------
  let key = '';
  function panel() {
    const l = list(), k = JSON.stringify([l, active, on]); if (k === key || !ctx.panel) return; key = k;
    const but = (textContent, title, f, more = {}) => { const b = el('button', { textContent, title, ...more }); b.onclick = () => { b.blur(); f(); }; return b; };
    const draw1 = but(on ? 'Drawing…' : 'Draw section', 'Click the two ends of the line in plan', () => (on ? stop() : start()));
    const rows = l.map(s => {
      const name = el('input', { value: s.name, maxLength: 40, className: 'xname', ariaLabel: 'Name of the section' }), depth = el('input', { value: nf.format(s.depth * 1000), inputMode: 'decimal', className: 'xdepth', ariaLabel: `Depth of ${s.name} in millimetres`, title: 'How far it looks, in mm' });
      name.onchange = () => { const v = name.value.trim(); if (v) put(s.id, x => ({ ...x, name: v })); else name.value = s.name; };
      depth.onchange = () => { const v = Number(depth.value.replace(/[\s,]/g, '')) / 1000; if (num(v, SHALLOW, DEEP)) put(s.id, x => ({ ...x, depth: v })); else { depth.value = nf.format(s.depth * 1000); ctx.toast(`The depth goes from ${nf.format(SHALLOW * 1000)} to ${nf.format(DEEP * 1000)} mm.`); } };
      for (const i of [name, depth]) i.onkeydown = e => { if (e.key === 'Enter') i.blur(); };
      const o = but(s.id === active ? 'Opened' : 'Open', `Open ${s.name} in 3D, looking ${looks(s)}`, () => open(s.id)); o.setAttribute('aria-pressed', String(s.id === active));
      return el('div', { className: 'row xsec' }, name, depth, el('span', { textContent: 'mm' }), o, but('Flip', 'Look the other way', () => { turn(s.id); if (active === s.id) open(s.id); }), but('×', `Delete ${s.name}`, () => remove(s.id), { ariaLabel: `Delete ${s.name}` }));
    });
    ctx.panel.replaceChildren(...rows, el('p', { className: 'hbtns' }, draw1), ...(l.length ? [] : [el('p', { className: 'note', textContent: 'A line in plan that opens the 3D cut along it, seen straight on.' })]));
  }
  function refresh() {
    if (sel && (!find(sel) || ctx.other())) sel = null; // gone, or a building is selected now
    if (active && !find(active)) out(); // deleted, or undone
    panel();
  }
  return {
    draw, start, stop, open, out, cut, recut, refresh, panel, put, remove,
    drop() { stop(); if (sel) { sel = null; view.draw(); } },
    get on() { return on; }, get active() { return active; }, list,
    look(id, ratio) { const s = find(id); return s && look(s, ratio); }, // for Presentation: the camera, with its box
    hint() {
      if (on) return first ? 'Click the other end, at any angle. With Snap on it catches corners, the directions of the scheme and the sides of the buildings near it. Shift keeps it square. From left to right it looks up the plan.' : 'Click one end of the section line. Esc stops.';
      if (view.mode === '3d') { const s = active && find(active); return s && !view.model?.on && ctx.idle() ? `${s.name}, looking ${looks(s)}. Pick another under Views, or press Close section. Right drag orbits; the blue arrows change where it ends.` : null; }
      if (hot?.includes('head')) return 'Click the head to open this section in 3D.';
      return sel && find(sel) ? `${find(sel).name}: click a head to open it. Drag a head to turn or lengthen it (Shift keeps its angle), the line to move it, the far side for its depth. Delete removes it.` : null;
    },
  };
}
