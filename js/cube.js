// View cube for the 3D view, as in Revit: click a face, edge or corner to look from there; the house goes Home.
// The cube is square to the main direction (Revit's project north), or to true north or another direction
// picked under it; the ring shows true north. Looking straight down or up, two arrows turn the view 90°.
// Also fly(), the smooth camera move used by the cube, Home and the saved views.
import * as T from '../lib/three.module.js';
import { tierLevels } from './model.js';

const SIZE = 150, S = 30, C = 0.6, RING = 1.75; // canvas (px), pixels per half cube, where the edge strips start, ring radius
const TIME = 500; // ms
const EPS = 0.0005; // from straight above or below the camera leans this far to the front, so north stays up
const FACES = [ // normal, and the face's right and up as read from outside
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], name: 'TOP' },
  { n: [0, 0, -1], u: [1, 0, 0], v: [0, -1, 0], name: 'BOTTOM' },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], name: 'FRONT' },
  { n: [0, 1, 0], u: [-1, 0, 0], v: [0, 0, 1], name: 'BACK' },
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], name: 'RIGHT' },
  { n: [-1, 0, 0], u: [0, -1, 0], v: [0, 0, 1], name: 'LEFT' },
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const words = d => { // a direction such as [1, -1, 1] as "Top front right"
  const w = [['Bottom', '', 'Top'][d[2] + 1], ['Front', '', 'Back'][d[1] + 1], ['Left', '', 'Right'][d[0] + 1]].filter(Boolean);
  return w.map((x, i) => i ? x.toLowerCase() : x).join(' ') + (w.length === 3 ? ' corner' : '');
};
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- the smooth move ----------
let flight = 0; // the move under way; a new one, or a click or wheel in the view, stops it
export const stopFly = () => { flight++; };
// Moves the 3D camera to a view in real coordinates: { kind?, pos, tgt, half, zoom }
export function fly(view, to, done) {
  const id = ++flight;
  if (to.kind && (to.kind === 'axo') !== (view.cam === view.axo)) {
    view.setAxo(to.kind === 'axo');
    for (const [b, on] of [['axo', to.kind === 'axo'], ['persp', to.kind !== 'axo']]) document.getElementById(b)?.setAttribute('aria-pressed', on);
  }
  const from = view.getView();
  view.near(to.tgt); // may move the local origin: work in real coordinates
  const o = [view.o[0], view.o[1], 0], sub = p => new T.Vector3(p[0] - o[0], p[1] - o[1], p[2]);
  const sph = v => { const r = v.length() || 1; return { r, a: Math.atan2(v.y, v.x), p: Math.acos(Math.max(-1, Math.min(1, v.z / r))) }; };
  const t0 = sub(from.tgt), t1 = sub(to.tgt), s0 = sph(sub(from.pos).sub(t0)), s1 = sph(sub(to.pos).sub(t1));
  let da = s1.a - s0.a; da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI; // the shorter way round
  const lg = (a, b, k) => a * (b / a) ** k;
  const put = k => {
    const t = t0.clone().lerp(t1, k), r = lg(s0.r, s1.r, k), a = s0.a + da * k, p = s0.p + (s1.p - s0.p) * k;
    view.orbit.target.copy(t);
    view.cam.position.set(t.x + r * Math.sin(p) * Math.cos(a), t.y + r * Math.sin(p) * Math.sin(a), t.z + r * Math.cos(p));
    view.half = lg(from.half, to.half, k); view.axo.zoom = lg(from.zoom, to.zoom, k);
    view.lens(); view.orbit.update(); view.draw();
  };
  const end = () => {
    view.cam.position.copy(sub(to.pos)); view.orbit.target.copy(t1);
    view.half = to.half; view.axo.zoom = to.zoom; view.placed = true;
    view.lens(); view.orbit.update(); view.draw(); done?.();
  };
  if (still()) return end();
  const start = performance.now();
  const frame = now => {
    if (id !== flight) return;
    const k = Math.min(1, (now - start) / TIME);
    if (k >= 1) return end();
    put(ease(k)); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- the cube ----------
// opts: axis() active design direction (radians, from east anticlockwise), dirs() all of them as { name, a (radians), on },
// fit() box to fit for Home, home() / setHome(v) the saved Home view, moved() after the camera moves,
// settings() opens Settings, toast(text)
export function makeCube(view, opts) {
  const box = document.createElement('div'); box.id = 'cube'; box.hidden = true;
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE * devicePixelRatio;
  const home = document.createElement('button'); home.id = 'chome'; home.title = 'Home: the whole scheme from the front left corner. Right-click the cube to set your own';
  home.setAttribute('aria-label', 'Home view');
  home.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8.2 8 2.8l6 5.4M4 7v6.2h3V9.6h2v3.6h3V7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const pick = document.createElement('button'); pick.id = 'calign'; pick.title = 'Turn the cube to true north or to a design direction';
  pick.setAttribute('aria-label', 'Direction of the cube');
  pick.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const menu = document.createElement('div'); menu.id = 'cmenu'; menu.hidden = true;
  box.append(cv, home, pick, menu);
  view.ov.parentElement.append(box);
  const g = cv.getContext('2d');
  let cells = [], knobs = [], hover = null, press = null;
  let align = null; // the direction the cube is square to, radians; null: the main direction

  const small = a => { a %= Math.PI; if (a > Math.PI / 2) a -= Math.PI; if (a <= -Math.PI / 2) a += Math.PI; return a; }; // the smaller turn, as the plan does
  const turnOf = () => small(align ?? (opts.axis() || 0));
  const toWorld = (d, a) => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a), d[2]];
  const Z = new T.Vector3(0, 0, 1);

  function draw() {
    const on = view.mode === '3d';
    box.hidden = !on;
    if (!on) { menu.hidden = true; return; }
    const k = devicePixelRatio;
    if (cv.width !== SIZE * k) cv.width = cv.height = SIZE * k;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, SIZE, SIZE);
    const m = view.cam.matrixWorld.elements, R = [m[0], m[1], m[2]], U = [m[4], m[5], m[6]], B = [m[8], m[9], m[10]];
    const a = turnOf(), c = SIZE / 2 + 2;
    const scr = p => { const w = toWorld(p, a); return [c + S * dot(w, R), c - S * dot(w, U), dot(w, B)]; };
    const scrW = w => [c + S * dot(w, R), c - S * dot(w, U), dot(w, B)]; // already in world directions

    // ring and true north: the part behind the cube first
    const ring = [];
    for (let i = 0; i <= 72; i++) { const t = i / 72 * 2 * Math.PI; ring.push(scrW([RING * Math.cos(t), RING * Math.sin(t), -1])); }
    const tn = opts.north?.() || 0, letters = [['N', [0, 1]], ['E', [1, 0]], ['S', [0, -1]], ['W', [-1, 0]]].map(([l, d]) => { const w = toWorld([d[0], d[1], 0], tn); return { l, p: scrW([w[0] * (RING + 0.32), w[1] * (RING + 0.32), -1]) }; }); // true north, from the project location
    const ringPart = back => {
      g.strokeStyle = '#9aa3ae'; g.lineWidth = 5; g.lineCap = 'round'; g.globalAlpha = 0.45;
      g.beginPath();
      for (let i = 1; i < ring.length; i++) if ((ring[i][2] + ring[i - 1][2] < 0) === back) { g.moveTo(ring[i - 1][0], ring[i - 1][1]); g.lineTo(ring[i][0], ring[i][1]); }
      g.stroke(); g.globalAlpha = 1;
      g.font = '600 11px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const q of letters) if ((q.p[2] < 0) === back) { g.fillStyle = q.l === 'N' ? '#b91c1c' : '#4b5563'; g.fillText(q.l, q.p[0], q.p[1]); }
    };
    ringPart(true);

    // the faces turned to the camera, each in nine parts: middle, four edges, four corners
    cells = [];
    const cut = [-1, -C, C, 1];
    for (const f of FACES) {
      if (dot(toWorld(f.n, a), B) <= 1e-6) continue;
      const lit = 0.93 + 0.07 * Math.max(0, dot(toWorld(f.n, a), [0.3, -0.4, 0.86]));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const at = (x, y) => scr([0, 1, 2].map(q => f.n[q] + f.u[q] * x + f.v[q] * y));
        const poly = [at(cut[i], cut[j]), at(cut[i + 1], cut[j]), at(cut[i + 1], cut[j + 1]), at(cut[i], cut[j + 1])];
        const d = [0, 1, 2].map(q => f.n[q] + f.u[q] * (i - 1) + f.v[q] * (j - 1));
        cells.push({ poly, d, key: d.join(','), lit });
      }
    }
    for (const q of cells) {
      g.beginPath(); q.poly.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath();
      const v = Math.round(240 * q.lit), w = Math.min(255, v + 12);
      g.fillStyle = q.key === hover ? '#bcd3f7' : `rgb(${v},${v + 2},${w})`; g.fill();
      g.strokeStyle = q.key === hover ? '#1d4ed8' : 'rgba(120,130,145,.35)'; g.lineWidth = q.key === hover ? 1.2 : 0.6; g.stroke();
    }
    for (const f of FACES) { // outline and name
      const n = toWorld(f.n, a); if (dot(n, B) <= 1e-6) continue;
      const corner = (x, y) => scr([0, 1, 2].map(q => f.n[q] + f.u[q] * x + f.v[q] * y));
      g.beginPath(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => { const p = corner(x, y); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath();
      g.strokeStyle = '#6b7280'; g.lineWidth = 1; g.stroke();
      const o = corner(0, 0), u = corner(1, 0), v = corner(0, 1), t = 30; // 30 text pixels to half a face
      const ux = (u[0] - o[0]) / t, uy = (u[1] - o[1]) / t, vx = (v[0] - o[0]) / t, vy = (v[1] - o[1]) / t;
      if (Math.abs(ux * vy - uy * vx) < 0.02) continue; // seen edge on
      g.save(); g.setTransform(k * ux, k * uy, -k * vx, -k * vy, k * o[0], k * o[1]);
      g.font = '600 11px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#374151';
      g.fillText(f.name, 0, 0); g.restore();
    }
    ringPart(false);

    // straight down or up: two arrows turn the view a quarter, as in Revit
    knobs = [];
    if (Math.abs(B[2]) > 0.999) {
      const down = B[2] > 0;
      for (const [x, cw] of [[SIZE - 44, false], [SIZE - 16, true]]) {
        const y = 15, key = cw ? 'cw' : 'ccw', on = hover === key;
        knobs.push({ x, y, key, title: cw ? 'Turn the view 90° clockwise' : 'Turn the view 90° anticlockwise', go: () => spin((cw ? 1 : -1) * (down ? 1 : -1) * Math.PI / 2) });
        g.beginPath(); g.arc(x, y, 11, 0, 2 * Math.PI); g.fillStyle = on ? '#bcd3f7' : 'rgba(255,255,255,.9)'; g.fill();
        g.strokeStyle = on ? '#1d4ed8' : '#9aa3ae'; g.lineWidth = 1; g.stroke();
        const s = cw ? 1 : -1, a0 = -Math.PI / 2 - s * 1.9, a1 = -Math.PI / 2 + s * 0.9; // an arc over the top with a head at its end
        g.beginPath(); g.arc(x, y + 1, 5.5, Math.min(a0, a1), Math.max(a0, a1)); g.strokeStyle = on ? '#1d4ed8' : '#4b5563'; g.lineWidth = 1.6; g.stroke();
        const hx = x + 5.5 * Math.cos(a1), hy = y + 1 + 5.5 * Math.sin(a1), tx = -Math.sin(a1) * s, ty = Math.cos(a1) * s; // the tangent where it ends
        g.beginPath(); g.moveTo(hx + tx * 3.5, hy + ty * 3.5); g.lineTo(hx - ty * 3, hy + tx * 3); g.lineTo(hx + ty * 3, hy - tx * 3); g.closePath();
        g.fillStyle = on ? '#1d4ed8' : '#4b5563'; g.fill();
      }
    }
  }

  // ---------- views ----------
  const real = (p, t, half = view.half, zoom = view.axo.zoom) => { const o = view.o; return { pos: [p.x + o[0], p.y + o[1], p.z], tgt: [t.x + o[0], t.y + o[1], t.z], half, zoom }; };
  // The view from direction n: the selection fitted, or the whole scheme when nothing is selected (zoom extents, as in Revit)
  function fitFrom(n, all = false) {
    const ids = new Set(all ? [] : [view.sel, ...(view.also || [])].filter(Boolean)), sel = view.buildings.filter(b => ids.has(b.id)), list = sel.length ? sel : view.buildings;
    const r0 = view.cam.position.distanceTo(view.orbit.target);
    if (!list.length) { const t = view.orbit.target.clone(); return real(t.clone().addScaledVector(n, r0), t); }
    const bb = new T.Box3();
    for (const q of list) {
      const lv = tierLevels(q, view.rules);
      for (const t of q.tiers) for (const p of t.outline.points) for (const z of [lv.get(t.id).from, lv.get(t.id).to])
        bb.expandByPoint(new T.Vector3(p[0] - view.o[0], p[1] - view.o[1], z));
    }
    const c = bb.getCenter(new T.Vector3()), x = new T.Vector3().crossVectors(Z, n).normalize(), y = new T.Vector3().crossVectors(n, x);
    let w = 0, h = 0, d = 0;
    for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) {
      const p = new T.Vector3(i ? bb.max.x : bb.min.x, j ? bb.max.y : bb.min.y, k ? bb.max.z : bb.min.z).sub(c);
      w = Math.max(w, Math.abs(p.dot(x))); h = Math.max(h, Math.abs(p.dot(y))); d = Math.max(d, Math.abs(p.dot(n)));
    }
    const half = Math.max(h, w / (view.w / view.h), 5) * 1.15;
    if (view.cam === view.axo) return real(c.clone().addScaledVector(n, r0), c, half, 1);
    return real(c.clone().addScaledVector(n, half / Math.tan(Math.PI / 9) + d), c); // perspective: 20° half field of view, as view.js
  }
  function viewFor(d) {
    const a = turnOf(), n = new T.Vector3(...toWorld(d, a)).normalize();
    if (Math.abs(n.z) > 0.999) n.add(new T.Vector3(...toWorld([0, -EPS, 0], a))).normalize(); // straight above or below: front to the bottom of the screen
    return fitFrom(n);
  }
  const go = v => { fly(view, v); opts.moved?.(); };
  // Turns the camera about the upright through what it looks at
  function spin(by) {
    const t = view.orbit.target, p = view.cam.position.clone().sub(t).applyAxisAngle(Z, by).add(t);
    go(real(p, t.clone()));
  }
  const okView = v => v && ['pos', 'tgt'].every(q => Array.isArray(v[q]) && v[q].length === 3 && v[q].every(Number.isFinite)) && v.half > 0 && v.zoom > 0;
  // Home: the saved one, else the whole scheme fitted and seen from the front left corner
  function goHome() {
    const h = opts.home?.();
    if (okView(h)) return go(h);
    if (view.buildings.length) return go(fitFrom(new T.Vector3(...toWorld([-1, -1, 1], turnOf())).normalize(), true));
    const now = view.getView();
    view.fit(opts.fit()); // works out the fit, then flies there from where the camera was
    const f = view.getView(), a = turnOf(), n = new T.Vector3(...toWorld([-1, -1, 1], a)).normalize(), r = Math.hypot(...[0, 1, 2].map(q => f.pos[q] - f.tgt[q]));
    f.pos = [f.tgt[0] + n.x * r, f.tgt[1] + n.y * r, f.tgt[2] + n.z * r];
    view.setView(now);
    go(f);
  }
  // Turns the cube to another direction, and the view with it, so it still looks from the same side of the cube
  function turnTo(a) {
    const from = turnOf(); align = a; const to = turnOf();
    if (Math.abs(to - from) > 1e-9) spin(to - from); else view.draw();
  }

  // ---------- menus ----------
  const deg = a => `${Number((a * 180 / Math.PI).toFixed(2))}°`;
  function openMenu(items, x, y, right) {
    menu.replaceChildren(...items.map(([t, f, on]) => {
      const b = document.createElement('button'); b.textContent = t; if (on) b.className = 'on';
      if (f) b.onclick = () => { menu.hidden = true; f(); }; else b.disabled = true;
      return b;
    }));
    menu.className = right ? 'up' : ''; menu.style.left = `${x}px`; menu.style.top = `${y}px`; menu.hidden = false;
  }
  pick.onclick = e => {
    e.stopPropagation(); pick.blur();
    if (!menu.hidden && menu.className === 'up') { menu.hidden = true; return; }
    const cur = turnOf(), same = a => Math.abs(small(a) - cur) < 1e-9;
    const tn = opts.north?.() || 0, items = [['True north', () => turnTo(tn), same(tn)]];
    for (const d of opts.dirs?.() || [{ name: 'Main', a: opts.axis() || 0, on: true }]) items.push([`${d.name}, ${deg(d.a)}`, () => turnTo(d.on ? null : d.a), same(d.a)]); // the active one follows it when it changes
    items.push(['Add or change directions in Settings…', () => opts.settings?.()]);
    openMenu(items, SIZE, SIZE + 4, true);
  };

  // ---------- mouse ----------
  const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const inPoly = (p, poly) => { let o = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) o = !o; } return o; };
  const hit = p => knobs.find(q => Math.hypot(p[0] - q.x, p[1] - q.y) < 12) || cells.find(q => inPoly(p, q.poly)) || null;
  cv.addEventListener('pointermove', e => {
    if (press) {
      const dx = e.clientX - press.x, dy = e.clientY - press.y;
      if (!press.moved && Math.hypot(dx, dy) < 4) return;
      press.moved = true; press.x = e.clientX; press.y = e.clientY;
      stopFly(); view.turn(dx * 2, dy * 2); opts.moved?.(); // dragging the cube orbits, a little faster than the view
      return;
    }
    const q = hit(at(e)), key = q?.key ?? null;
    if (key !== hover) { hover = key; cv.title = q ? q.title || words(q.d) : 'Drag to orbit'; draw(); }
  });
  cv.addEventListener('pointerleave', () => { if (hover !== null && !press) { hover = null; draw(); } });
  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); cv.setPointerCapture(e.pointerId); menu.hidden = true;
    press = { x: e.clientX, y: e.clientY, moved: false };
  });
  cv.addEventListener('pointerup', e => {
    if (!press) return;
    const moved = press.moved; press = null;
    if (moved) { view.turning = false; view.draw(); return; }
    const q = hit(at(e)); if (!q) return;
    if (q.go) q.go(); else go(viewFor(q.d));
  });
  cv.addEventListener('contextmenu', e => {
    e.preventDefault();
    const items = [['Go to Home', goHome], ['Set current view as Home', () => { opts.setHome(view.getView()); opts.toast?.('Home view set. Save the option to keep it.'); }]];
    if (okView(opts.home?.())) items.push(['Reset Home', () => { opts.setHome(null); opts.toast?.('Home is the whole scheme again.'); }]);
    const [x, y] = at(e); openMenu(items, Math.min(x, 10), y + 6, false);
  });
  addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && e.target !== pick && !pick.contains(e.target)) menu.hidden = true; }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') menu.hidden = true; }, true);
  home.onclick = () => { home.blur(); goHome(); };
  // a click or the wheel in the view stops a move under way
  for (const n of ['pointerdown', 'wheel']) for (const el of [view.gl, view.ov]) el.addEventListener(n, stopFly, { capture: true, passive: true });

  // drawn after every frame of the view
  const render = view.render.bind(view);
  view.render = () => { render(); draw(); };
  view.draw();
  return { goHome };
}