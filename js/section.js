// The model extent and the section box on screen (crop.js has the geometry): what the graphics card cuts, the solid cut
// faces, and the box with its arrows, one for each side, dragged in 3D as in Revit. The cut faces are worked out from the
// outlines, not from triangles, so dragging stays quick with thousands of context buildings.
import * as T from '../lib/three.module.js';
import { tierLevels, useOf, courtsOf, cleanCourts, solidPieces, zoneBands } from './model.js';
import { signedArea, bounds } from './geom.js';
import { meshAt } from './terr.js';
import { footOf } from './seat.js';
import { readSection, boxRound, facesOf, depth, holds, capsOf, groundCut, groundTop, cropContext, LEAST } from './crop.js';
import { readArea } from './area.js';
import { signature } from './ctx.js';

const BLUE = '#1d4ed8', CUTCTX = '#8b929c', EARTH = '#b9a88c', INK = '#111827';
const EDGE = -0.005; // metres: the cut is made just inside the faces drawn on it, so nothing shows past them
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

// ctx: view, opt(), change(f), toast(text), ground() (our ground, m AOD), terrain() and context() (as shown, or null),
//      axis() (radians, for a new box), chosen() (outlines selected: [building, ...]), free() (true when the arrows may be used), changed(),
//      cut() (the box of the section line that is open, or null: secs.js), recut(box, was) (it was dragged)
export function makeSection(ctx) {
  const { view } = ctx, gl = view.gl, proj = () => ctx.opt().project;
  let live = null, drag = null, hot = -1, solid = null; // live: the box while an arrow is dragged
  const extent = () => (proj().crop === false ? null : readArea(proj().extent));
  const box = () => { const s = live || ctx.cut?.() || proj().section; return s?.on ? s : null; };
  // What is cut: kept until the extent changes
  let ek = null, ef = null;
  const faces = () => { const e = extent(), k = e ? e.join() : ''; if (k !== ek) { ek = k; ef = e ? facesOf(e) : null; } return ef; };
  let from = null, fk = null, cropped = null; // the context buildings as cut by the extent
  const context = () => { const l = proj().context || [], f = faces(); if (!f) return l; const k = ek + signature(l); if (l !== from || fk !== k) { from = l; fk = k; cropped = cropContext(l, f); } return cropped; };

  // ---------- the planes for the graphics card ----------
  const planes = { ext: [], sec: [], both: [] }; // arrays kept, so the materials follow them
  function aim() {
    const o = view.o, up = (a, list) => { a.length = 0; a.push(...list); };
    const side = f => new T.Plane(new T.Vector3(f.n[0], f.n[1], 0), -((f.p[0] - o[0]) * f.n[0] + (f.p[1] - o[1]) * f.n[1]) + EDGE), s = view.mode === '3d' ? box() : null;
    up(planes.ext, (faces() || []).map(side));
    up(planes.sec, s ? [...facesOf(s).map(side), new T.Plane(new T.Vector3(0, 0, 1), -s.z[0] + EDGE), new T.Plane(new T.Vector3(0, 0, -1), s.z[1] + EDGE)] : []);
    up(planes.both, [...planes.ext, ...planes.sec]);
  }
  const put = (m, a) => { for (const x of Array.isArray(m) ? m : [m]) if (x.clippingPlanes !== a) { x.clippingPlanes = a; x.clipShadows = true; } };
  // Before the view draws itself: our buildings are cut by the box; the context and the drawings under it by both
  function clip() {
    aim();
    view.masses.traverse(m => { if (m.material) put(m.material, m.userData.context || m.userData.ext || m.parent?.userData.context ? planes.both : planes.sec); });
    view.lines.traverse(m => { if (m.material) put(m.material, planes.both); });
    view.scene.getObjectByName('pictures')?.traverse(m => { if (m.material) put(m.material, planes.both); });
    group.visible = view.mode === '3d'; frame.visible = view.mode === '3d' && !!box();
  }

  // ---------- the cut faces ----------
  const tri = rings => { // triangles of an outline with its courtyards
    const v = rings.map((r, i) => ((signedArea(r) > 0) === (i === 0) ? r : [...r].reverse()).map(q => new T.Vector2(q[0] - rings[0][0][0], q[1] - rings[0][0][1])));
    const all = v.flat(), o = rings[0][0];
    return T.ShapeUtils.triangulateShape(v[0], v.slice(1)).map(f => f.map(i => [all[i].x + o[0], all[i].y + o[1]]));
  };
  // The solids of a building: [{ rings, z0, z1, levels, use, tier, off }]
  function solids(b) {
    const out = [], lv = tierLevels(b, view.rules);
    for (const t of b.tiers) {
      const l = lv.get(t.id); if (!l) continue;
      const cs = courtsOf(t).map(c => c.points), whole = !cs.length || cleanCourts(t);
      for (const rings of whole ? [[t.outline.points, ...cs]] : solidPieces(t).map(p => [p])) out.push({ rings, z0: l.foot, z1: l.to, levels: l.floors, use: t.use, tier: t.id, off: 0 });
      if (!t.on && t.groundZones?.length) for (const d of zoneBands(t)) if (d.zones.length) for (const z of view.zones(t, d.s0)?.parts || []) for (const p of z.pieces) out.push({ rings: [p], z0: d.s0 ? l.floors[d.s0] : l.foot, z1: l.floors[d.s1], use: z.use, tier: t.id, off: 0.008 }); // a zone, just in front of its volume
    }
    return out;
  }
  // Every cut face, for the 3D, Model and Sketch views: { ours: [{ id, tier, use, tris, lines }], context, ground, rim: { tris, lines } }, in real coordinates.
  // ground: the terrain cut by the box; rim: its edge at the model extent, which the box's planes cut too
  function cuts() {
    const s = box(), e = faces(), out = { ours: [], context: { tris: [], lines: [] }, ground: { tris: [], lines: [] }, rim: { tris: [], lines: [] } };
    const add = (to, c) => { for (const q of c.tris) to.tris.push(q); for (const q of c.lines) to.lines.push(q); };
    const t = ctx.terrain(), g0 = ctx.ground();
    if (t && (s || e)) {
      const high = p => { if (s && e && !holds(e, p)) return null; const h = meshAt(t, p[0], p[1]); return h === null ? null : h - g0 - 0.05; };
      if (s) {
        add(out.ground, groundCut(facesOf(s), high, s.z[0], s.z[1], t.step / 4));
        for (const q of groundTop(t, g0, [...facesOf(s), ...(e || [])], s.z[1])) out.ground.tris.push(q);
      }
      if (e) { // the edge of the extent: a block of ground, to a little under its lowest point
        let lo = Infinity;
        for (const f of e) for (let d = 0; d <= f.len; d += t.step) { const h = high0(t, g0, [f.p[0] + f.t[0] * d + f.n[0] * 0.01, f.p[1] + f.t[1] * d + f.n[1] * 0.01]); if (h !== null) lo = Math.min(lo, h); }
        if (lo < Infinity) for (const c of [groundCut(e, p => high0(t, g0, p), Math.floor(lo) - 4, Infinity, t.step / 2)]) add(out.rim, s ? inBox(c, s) : c);
      }
    }
    if (s?.earth && !t && s.z[0] < -0.1 && s.z[1] > -0.1) { // a section with no terrain: flat ground, cut
      const F = facesOf(s), [a, b, c, d] = [F[2].p, F[1].p, F[3].p, F[0].p].map(q => [q[0], q[1], -0.1]);
      add(out.ground, groundCut(F, () => -0.1, s.z[0], s.z[1], Infinity)); out.ground.tris.push(a, b, c, a, c, d);
    }
    if (s) { // our cut faces 10 mm in front of the ground's, which a basement would share
      for (const b of ctx.opt().buildings) for (const x of solids(b)) { const c = capsOf(x, s, tri, x.off + 0.01); if (c.tris.length) out.ours.push({ id: b.id, tier: x.tier, use: x.use, ...c }); }
      const F = facesOf(s), P = F.map(f => f.p), bb = bounds(P);
      for (const c of ctx.context() || []) {
        const q = c.points[0]; if (q[0] < bb[0] - 500 || q[0] > bb[2] + 500 || q[1] < bb[1] - 500 || q[1] > bb[3] + 500) continue; // far away
        add(out.context, capsOf({ rings: [c.points], z0: footOf(c), z1: c.base + c.h }, s, tri));
      }
    }
    return out;
  }
  const high0 = (t, g0, p) => { const h = meshAt(t, p[0], p[1]); return h === null ? null : h - g0 - 0.05; };
  // The ground at the extent's edge, where the box holds it (its flat pieces by their middle; the box's planes do the rest)
  const inBox = (c, s) => { const F = facesOf(s), some = l => F.every(f => l.some(q => depth(f, q) >= 0)) && l.some(q => q[2] >= s.z[0]) && l.some(q => q[2] <= s.z[1]), out = { tris: [], lines: c.lines.filter(some) }; for (let i = 0; i < c.tris.length; i += 3) { const l = c.tris.slice(i, i + 3); if (some(l)) out.tris.push(...l); } return out; };

  // ---------- in the normal 3D ----------
  const group = new T.Group(), frame = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: BLUE, transparent: true, opacity: 0.7 }));
  frame.frustumCulled = false; view.scene.add(group, frame);
  const local = l => { const a = new Float32Array(l.length * 3), o = view.o; l.forEach((q, i) => { a[i * 3] = q[0] - o[0]; a[i * 3 + 1] = q[1] - o[1]; a[i * 3 + 2] = q[2]; }); return new T.BufferAttribute(a, 3); };
  const geo = l => new T.BufferGeometry().setAttribute('position', local(l));
  const corners = s => { const F = facesOf(s), p = [F[2].p, F[1].p, F[3].p, F[0].p]; return [s.z[0], s.z[1]].map(z => p.map(q => [q[0], q[1], z])); };
  function build() {
    group.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); group.clear();
    solid = null;
    const s = box(); if (!s && !faces()) return;
    const c = solid = cuts(), all = [];
    const face = (l, colour, data) => { if (!l.length) return; const g = geo(l); g.computeVertexNormals(); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: colour, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })); m.userData = data; put(m.material, data.ext ? planes.sec : NONE); group.add(m); };
    const line = (l, colour, ext) => { if (!l.length) return; const m = new T.LineSegments(geo(l.flat()), new T.LineBasicMaterial({ color: colour })); put(m.material, ext ? planes.sec : NONE); group.add(m); };
    for (const x of c.ours) { const col = new T.Color(useOf(x.use).colour).multiplyScalar(view.dim(x.use) ? 1 : 0.62); face(x.tris, col, { id: x.id, tier: x.tier }); for (const q of x.lines) all.push(q); }
    face(c.context.tris, CUTCTX, {}); face(c.ground.tris, EARTH, {}); face(c.rim.tris, EARTH, { ext: true });
    line(all, INK); line(c.context.lines, '#4b5563'); line(c.ground.lines, '#6b5b40'); line(c.rim.lines, '#6b5b40', true);
    if (s) { const [a, b] = corners(s), l = []; for (let i = 0; i < 4; i++) l.push(a[i], a[(i + 1) % 4], b[i], b[(i + 1) % 4], a[i], b[i]); frame.geometry.dispose(); frame.geometry = geo(l); }
  }
  const NONE = [];
  const b3 = view.build3d.bind(view);
  view.build3d = (...a) => { b3(...a); build(); };

  // ---------- the arrows ----------
  // [{ k: 'u' | 'v' | 'z', i: 0 | 1, c: its place, d: outwards, p: on screen, s: its direction on screen, face on: hidden }]
  function arrows() {
    const s = box();
    if (!s || view.mode !== '3d' || view.model?.on || !ctx.free()) return [];
    const c = Math.cos(s.a), n = Math.sin(s.a), mid = k => (s[k][0] + s[k][1]) / 2, at = (u, v, z) => new T.Vector3(s.o[0] + u * c - v * n - view.o[0], s.o[1] + u * n + v * c - view.o[1], z), out = [];
    view.cam.updateMatrixWorld();
    const flat = q => { const v = q.clone().project(view.cam); return [(v.x + 1) / 2 * view.w, (1 - v.y) / 2 * view.h, v.z]; };
    for (const k of ['u', 'v', 'z']) for (const i of [0, 1]) {
      const q = { u: mid('u'), v: mid('v'), z: mid('z'), [k]: s[k][i] }, w = at(q.u, q.v, q.z), g = i ? 1 : -1, d = new T.Vector3(k === 'u' ? c * g : k === 'v' ? -n * g : 0, k === 'u' ? n * g : k === 'v' ? c * g : 0, k === 'z' ? g : 0);
      const look = view.cam === view.axo ? view.cam.getWorldDirection(new T.Vector3()) : w.clone().sub(view.cam.position).normalize();
      if (Math.abs(look.dot(d)) > 0.985) continue; // seen end on, there is no telling how far it is dragged
      const p = flat(w), e = flat(w.clone().addScaledVector(d, 1 / view.px())); if (p[2] >= 1) continue;
      const l = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1;
      out.push({ k, i, w, d, p, s: [(e[0] - p[0]) / l, (e[1] - p[1]) / l] });
    }
    return out;
  }
  const hit = (x, y) => arrows().filter(a => Math.hypot(a.p[0] - x, a.p[1] - y) < 16).sort((a, b) => Math.hypot(a.p[0] - x, a.p[1] - y) - Math.hypot(b.p[0] - x, b.p[1] - y))[0] || null;
  function draw() { // over the 3D: a blue double arrow in the middle of each side
    const g = view.g;
    for (const a of arrows()) {
      const on = drag ? drag.k === a.k && drag.i === a.i : hot === a.k + a.i, [x, y] = a.p, [u, v] = a.s, L = on ? 15 : 13, H = 6;
      for (const [w, c] of [[6, 'rgba(255,255,255,.95)'], [on ? 3 : 2, BLUE]]) {
        g.strokeStyle = c; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath();
        g.moveTo(x - u * L, y - v * L); g.lineTo(x + u * L, y + v * L);
        for (const m of [1, -1]) { const tx = x + u * L * m, ty = y + v * L * m; g.moveTo(tx - (u * m + v) * H, ty - (v * m - u) * H); g.lineTo(tx, ty); g.lineTo(tx - (u * m - v) * H, ty - (v * m + u) * H); }
        g.stroke();
      }
      g.lineCap = 'butt'; g.lineJoin = 'miter';
      if (drag && on) { const s = box(); view.text(a.k === 'z' ? `${a.i ? 'Top' : 'Bottom'} at ${nf.format(s.z[a.i] * 1000)} mm from our ground` : `${nf.format((s[a.k][1] - s[a.k][0]) * 1000)} mm across`, x, y - 28, { bold: true, size: 13, colour: BLUE }); }
    }
  }
  const at = e => { const b = gl.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  // How far along an arrow's line (metres from its place) the mouse is
  function along(a, x, y) { const r = view.ray(x, y), w = r.origin.clone().sub(a.w), b = a.d.dot(r.direction); return (a.d.dot(w) - b * r.direction.dot(w)) / Math.max(1e-6, 1 - b * b); }
  // before the other tools (capture), and only on an arrow
  gl.addEventListener('pointerdown', e => {
    if (e.button !== 0 || drag) return;
    const a = hit(...at(e)); if (!a) return;
    e.stopImmediatePropagation(); e.preventDefault();
    try { gl.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
    live = structuredClone(box());
    drag = { ...a, from: live[a.k][a.i], t0: along(a, ...at(e)) };
    view.draw();
  }, true);
  gl.addEventListener('pointermove', e => {
    if (drag) {
      e.stopImmediatePropagation();
      const g = drag.i ? 1 : -1, x = Math.round((drag.from + g * (along(drag, ...at(e)) - drag.t0)) * 10) / 10, o = live[drag.k][1 - drag.i]; // every 100 mm
      const to = drag.i ? Math.max(o + LEAST, x) : Math.min(o - LEAST, x);
      if (to !== live[drag.k][drag.i]) { live[drag.k][drag.i] = to; drag.stale = true; view.draw(); }
      return;
    }
    if (e.buttons) return;
    const a = hit(...at(e)), h = a ? a.k + a.i : -1;
    if (h !== hot) { hot = h; view.draw(); }
    if (a) { e.stopImmediatePropagation(); gl.style.cursor = 'grab'; }
  }, true);
  const end = keep => { const s = live; drag = live = null; if (keep && s && readSection(s)) { const line = ctx.cut?.(); if (line) ctx.recut(s, line); else ctx.change(() => { proj().section = s; }); } refresh(); };
  gl.addEventListener('pointerup', e => { if (!drag) return; e.stopImmediatePropagation(); end(true); }, true);
  gl.addEventListener('pointercancel', e => { if (!drag) return; e.stopImmediatePropagation(); end(false); }, true);
  addEventListener('keydown', e => { if (drag && e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); end(false); } }, true);

  // ---------- on, off and its size ----------
  function around() { // a box round what is selected, else round the scheme, else the site
    const sel = ctx.chosen(), list = sel.length ? sel : ctx.opt().buildings, rings = list.flatMap(b => b.tiers.map(t => t.outline.points));
    if (!rings.length) rings.push(...(proj().sites || []).map(s => s.points));
    if (!rings.length) return null;
    let low = 0, top = 10; const t = ctx.terrain(), g0 = ctx.ground();
    for (const b of list) for (const l of tierLevels(b, view.rules).values()) { low = Math.min(low, l.foot); top = Math.max(top, l.to); }
    if (t) for (const q of rings.flat()) { const h = meshAt(t, q[0], q[1]); if (h !== null) { low = Math.min(low, h - g0); top = Math.max(top, h - g0 + 3); } }
    return boxRound(rings, ctx.axis(), low - 5, top + 5, 10);
  }
  function set(v) {
    const s = v ? proj().section || around() : proj().section;
    if (!s) return v ? ctx.toast('Draw a building or a site boundary first: the section box is made round it.', 5000) : undefined;
    ctx.change(() => { proj().section = { ...s, on: !!v }; });
    refresh();
  }
  function fit() { const s = around(); if (!s) return; ctx.change(() => { proj().section = s; }); refresh(); }
  function refresh() { if (view.mode === '3d') view.build3d(); view.draw(); ctx.changed(); }

  return {
    clip, draw, set, fit, cuts, frame, planes, aim, faces, context, extent,
    get on() { return !!proj().section?.on; }, get box() { const s = box(); return s && structuredClone(s); }, get busy() { return !!drag; }, get key() { return JSON.stringify([ek, extent(), box()]); }, get solid() { return solid; },
    before() { if (drag?.stale) { drag.stale = false; build(); } }, // one new cut for each picture, however fast the mouse goes
    meshes: () => group.children.filter(m => m.isMesh && m.userData.id),
    // Is a point cut away? ours: of our scheme, which the extent does not cut
    gone(p, z, ours = true) { const f = faces(), s = view.mode === '3d' ? box() : null; return !!((!ours && f && !holds(f, p)) || (s && (z < s.z[0] - 0.05 || z > s.z[1] + 0.05 || !holds(facesOf(s), p, 0.05)))); },
    inside: p => { const f = faces(); return !f || holds(f, p); }, // by the extent alone
    // The extent as the clipping of a 2D canvas or of the PDF; between save() and restore()
    clip2d(g) { const e = extent(); if (!e) return; g.beginPath(); [[e[0], e[1]], [e[2], e[1]], [e[2], e[3]], [e[0], e[3]]].forEach((q, i) => { const [x, y] = view.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.clip(); g.beginPath(); },
  };
}
