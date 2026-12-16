// Direct sun hours, as Ladybug's LB Direct Sun Hours and the Direct sun hours app: facades, roofs and the open
// ground are divided into a grid; from each cell, moved a little off its face, a ray goes to the sun every
// 15 minutes of the period, and each one not blocked by a building counts. For comparing options, not a BRE report.
import { gridObject, buildBVH, makeCrossings, castAll, sunVectors, colourAt, daysIn } from './sunpos.js';
import { utcOffset, zoneName } from './geo.js';
import { inside, bounds } from './geom.js';
import { tierLevels } from './model.js';

export const STEP = 4; // sun positions per hour
export const OFFSET = 0.5; // metres off the face
const UP = [0.01234, 0.00567, 1]; // nearly straight up, off any grid, so a ray does not run along a seam between two triangles
const MARGIN = 30; // metres of ground around the buildings when there is no site boundary
const MAXPTS = 600000;
const GREY = [205, 205, 200];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// solids: [{ b: building index, tri: 9 numbers per triangle }]; ground: cell centres [x, y] at level z0, cells gridG wide.
// kind: 0 facade, 1 roof, 2 underside, 3 ground, 4 against another volume (party wall, roof under a volume above): not counted
export function makeCells(solids, ground, z0, grid, gridG) {
  const cells = [];
  for (const s of solids) for (const c of gridObject(s.tri, grid)) { c.obj = s.b; cells.push(c); }
  let n = 0; for (const s of solids) n += s.tri.length;
  const all = new Float32Array(n); let k = 0; for (const s of solids) { all.set(s.tri, k); k += s.tri.length; }
  const bvh = buildBVH(all), cross = makeCrossings(bvh);
  for (const c of cells) if (c.kind < 2 && cross(c.c[0] + c.n[0] * OFFSET, c.c[1] + c.n[1] * OFFSET, c.c[2] + c.n[2] * OFFSET, UP[0], UP[1], UP[2]) % 2) c.kind = 4; // inside another volume
  const h = gridG / 2;
  for (const [x, y] of ground) if (cross(x, y, z0 + 0.05, UP[0], UP[1], UP[2]) % 2 === 0) // not under a building (under an overhang is ground)
    cells.push({ c: [x, y, z0], n: [0, 0, 1], area: gridG * gridG, kind: 3, obj: -1, q: [[x - h, y - h, z0], [x + h, y - h, z0], [x + h, y + h, z0], [x - h, y + h, z0]] });
  const pts = new Float32Array(cells.length * 6);
  cells.forEach((c, i) => { const o = i * 6; for (let j = 0; j < 3; j++) { pts[o + j] = c.c[j] + c.n[j] * OFFSET; pts[o + 3 + j] = c.n[j]; } });
  return { cells, bvh, pts };
}
// Cell centres of a plan grid inside a polygon (local coordinates)
export function groundGrid(poly, size) {
  const b = bounds(poly), out = [];
  for (let x = b[0] + size / 2; x < b[2]; x += size) for (let y = b[1] + size / 2; y < b[3]; y += size) if (inside([x, y], poly)) out.push([x, y]);
  return out;
}
// Figures: open ground and facades (vertical faces) with at least thr hours, by area; and per building
export function summarise(cells, hours, thr, nb) {
  const g = { a: 0, ok: 0 }, f = { a: 0, ok: 0, sum: 0 }, per = Array.from({ length: nb }, () => ({ a: 0, ok: 0, sum: 0 }));
  cells.forEach((c, i) => {
    const h = hours[i], ok = h >= thr - 1e-9;
    if (c.kind === 3) { g.a += c.area; if (ok) g.ok += c.area; }
    else if (c.kind === 0) for (const s of [f, per[c.obj]]) { s.a += c.area; s.sum += c.area * h; if (ok) s.ok += c.area; }
  });
  const pct = s => s.a ? s.ok / s.a * 100 : 0, mean = s => s.a ? s.sum / s.a : 0;
  return { ground: { ...g, pct: pct(g) }, facades: { ...f, pct: pct(f), mean: mean(f) }, per: per.map(s => ({ ...s, pct: pct(s), mean: mean(s) })) };
}

// ---------- in the page ----------
// opts: opt(), rules(), location() or null, solid(t, levels, origin) a three.js geometry, stage, panel, toast(text)
export function makeHours(view, opts) {
  const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let s = { month: 3, day: 21, h0: 0, h1: 24, thr: 2, grid: 2, auto: true };
  try { s = { ...s, ...JSON.parse(localStorage.getItem('kca-hours')) }; } catch { }
  let res = null, shown = false, stale = false, busy = false, mesh = null, timer = 0, failed = null;
  const nf = (x, d = 0) => x.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

  // --- the panel ---
  const month = el('select', { 'aria-label': 'Month' }, ...MONTHS.map((m, i) => new Option(m, i + 1))), day = el('input', { type: 'number', min: 1, max: 31, 'aria-label': 'Day' });
  const num = (k, w, step, min, max, label) => { const i = el('input', { type: 'number', step, min, max, 'aria-label': label }); i.style.width = w; i.dataset.k = k; return i; };
  const h0 = num('h0', '42px', 1, 0, 24, 'From hour'), h1 = num('h1', '42px', 1, 0, 24, 'To hour'), thr = num('thr', '46px', 0.25, 0, 24, 'Threshold in hours'), grid = num('grid', '72px', 250, 500, 10000, 'Grid in millimetres');
  const go = el('button', { className: 'main', textContent: 'Calculate' }), out = el('div', { id: 'hres' });
  const auto = el('input', { type: 'checkbox', id: 'hauto' }), autoL = el('label', { className: 'hauto', title: 'Works the sun hours out again in the background a second after each change, so the figures in Buildings stay up to date. Turns itself off if a calculation takes more than 2 seconds' }, auto, ' Auto: recalculate after each change');
  const rows = [
    el('div', { className: 'hrow' }, el('span', { textContent: 'Day' }), month, day, ...[[3, 21, '21 Mar'], [6, 21, '21 Jun'], [12, 21, '21 Dec']].map(([m, d, t]) => { const b = el('button', { textContent: t, className: 'hday' }); b.onclick = () => { s.month = m; s.day = d; put(); keep(); }; return b; })),
    el('div', { className: 'hrow' }, el('span', { textContent: 'From' }), h0, el('span', { textContent: 'to' }), h1, el('span', { textContent: 'h' }), el('span', { className: 'fill' }), el('span', { textContent: 'Target' }), thr, el('span', { textContent: 'h' })),
    el('div', { className: 'hrow' }, el('span', { textContent: 'Grid' }), grid, el('span', { textContent: 'mm' }), el('span', { className: 'fill' }), go),
    autoL,
  ];
  opts.panel.replaceChildren(...rows, el('p', { className: 'note', textContent: '0 to 24 is the whole day; steps of 15 minutes, local clock. BRE 209 checks open space on 21 March: at least half of it with 2 hours of sun.' }), out);
  function put() {
    auto.checked = s.auto; month.value = s.month; day.value = s.day; h0.value = s.h0; h1.value = s.h1; thr.value = s.thr; grid.value = Math.round(s.grid * 1000);
    for (const b of opts.panel.querySelectorAll('.hday')) b.setAttribute('aria-pressed', b.textContent === `${s.day} ${MONTHS[s.month - 1].slice(0, 3)}`);
  }
  const keep = () => { try { localStorage.setItem('kca-hours', JSON.stringify(s)); } catch { } };
  const read = () => {
    s.month = +month.value; s.day = Math.min(daysIn(s.month), Math.max(1, Math.round(+day.value) || 1));
    s.h0 = Math.min(24, Math.max(0, +h0.value || 0)); s.h1 = Math.min(24, Math.max(s.h0, +h1.value || 0));
    s.auto = auto.checked; s.thr = Math.max(0, +thr.value || 0); s.grid = Math.min(10, Math.max(0.5, (+grid.value || 2000) / 1000));
    put(); keep(); if (res) { results(); opts.changed?.(); } later();
  };
  for (const i of [month, day, h0, h1, thr, grid, auto]) i.onchange = read;
  opts.panel.addEventListener('keydown', e => e.stopPropagation()); // typing here is not a shortcut of the drawing
  go.onclick = () => run();
  put();

  // --- the legend, on the drawing ---
  const legend = el('div', { id: 'hlegend', hidden: true });
  opts.stage.append(legend);
  function drawLegend() {
    const on = !!(res && shown && !stale);
    legend.hidden = !on; if (!on) return;
    const max = res.max, stops = Array.from({ length: 11 }, (_, i) => `rgb(${colourAt(i / 10).join(',')}) ${i * 10}%`).join(',');
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => el('span', { textContent: nf(max * f, max * f % 1 ? 1 : 0) }));
    ticks.forEach((t, i) => { t.style.left = `${i * 25}%`; });
    const bar = el('div', { className: 'hbar' }); bar.style.background = `linear-gradient(90deg,${stops})`;
    legend.replaceChildren(el('b', { textContent: 'Direct sun hours' }), el('small', { textContent: ` ${res.label}` }), bar, el('div', { className: 'hticks' }, ...ticks));
  }

  // --- the key of what was calculated: geometry, rules, site and location ---
  const key = () => { const o = opts.opt(); return JSON.stringify([o.buildings.map(b => [b.base, b.tiers.map(t => [t.id, t.on, t.outline.points, t.storeys, t.floorHeights, t.courts])]), opts.rules().floorHeights, o.project.site?.points, opts.location()]); };

  // --- the calculation ---
  const workerURL = new URL('./sunw.js', import.meta.url);
  function cast(bvh, pts, suns, prog) {
    const np = pts.length / 6, N = np < 20000 ? 1 : Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    return new Promise((done, fail) => {
      let ws;
      try { ws = Array.from({ length: N }, () => new Worker(workerURL, { type: 'module' })); } catch { return setTimeout(() => { try { done(castAll(bvh, pts, suns)); } catch (e) { fail(e); } }, 20); }
      const outA = new Uint16Array(np), part = new Array(N).fill(0), chunk = Math.ceil(np / N); let left = N;
      ws.forEach((w, i) => {
        const a = i * chunk, b = Math.min(np, a + chunk);
        w.onmessage = e => {
          if (e.data.progress !== undefined) { part[i] = e.data.progress * (b - a); prog(part.reduce((x, y) => x + y, 0) / np); return; }
          outA.set(e.data.res, a); w.terminate(); if (--left === 0) done(outA);
        };
        w.onerror = e => { ws.forEach(x => x.terminate()); fail(new Error(e.message || 'the calculation stopped')); };
        w.postMessage({ bvh, pts: pts.slice(a * 6, b * 6), suns });
      });
    });
  }
  // quiet: started by Auto, so no messages, and the last figures stay on until the new ones are ready
  async function run(quiet = false) {
    if (busy) return;
    if (!quiet) read();
    const o = opts.opt(), rules = opts.rules(), loc = opts.location(), tell = (m, ms) => { if (!quiet) opts.toast(m, ms); };
    if (!o.buildings.length) return tell('Draw some buildings first.');
    if (!loc) return tell('Set the project location in Settings first: the sun needs to know where the site is.', 6000);
    const suns = sunVectors({ lat: loc.lat, lon: loc.lon, north: loc.north || 0, tz: 0 }, s.month, s.day, s.h0, s.h1, STEP, h => utcOffset(loc.zone, s.month, s.day, h));
    if (!suns.length) return tell('The sun is not up in that period.');
    busy = true; go.disabled = true;
    const k0 = key(), say = t => { if (!quiet) out.replaceChildren(el('p', { className: 'note', textContent: t })); };
    say('Dividing the faces into a grid…'); await new Promise(r => setTimeout(r, 30));
    try {
      const t0 = performance.now();
      let bb = null; for (const b of o.buildings) for (const t of b.tiers) { const q = bounds(t.outline.points); bb = bb ? [Math.min(bb[0], q[0]), Math.min(bb[1], q[1]), Math.max(bb[2], q[2]), Math.max(bb[3], q[3])] : q; }
      const org = [Math.round((bb[0] + bb[2]) / 2), Math.round((bb[1] + bb[3]) / 2)], loc2 = p => [p[0] - org[0], p[1] - org[1]];
      const solids = [];
      let z0 = Infinity;
      o.buildings.forEach((b, bi) => {
        const lv = tierLevels(b, rules); z0 = Math.min(z0, b.base);
        for (const t of b.tiers) {
          const l = lv.get(t.id), g = opts.solid(t, l, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose();
          for (let i = 2; i < p.length; i += 3) p[i] += l.from;
          solids.push({ b: bi, tri: p });
        }
      });
      const site = o.project.site?.points;
      const area = site ? site.map(loc2) : [[bb[0] - MARGIN, bb[1] - MARGIN], [bb[2] + MARGIN, bb[1] - MARGIN], [bb[2] + MARGIN, bb[3] + MARGIN], [bb[0] - MARGIN, bb[3] + MARGIN]].map(loc2);
      const ground = groundGrid(area, s.grid);
      if (ground.length > MAXPTS) throw new Error('The ground grid is too fine for this site: make the grid larger.');
      const { cells, bvh, pts } = makeCells(solids, ground, z0, s.grid, s.grid);
      if (cells.length > MAXPTS) throw new Error(`${nf(cells.length)} points are too many: make the grid larger.`);
      say(`Casting ${nf(cells.length * suns.length)} rays…`);
      const counts = await cast(bvh, pts, suns.map(x => x.vec), f => say(`Casting rays… ${Math.round(f * 100)} %`));
      const hours = Float32Array.from(counts, c => c / STEP);
      const zn = zoneName(loc.zone, s.month, s.day, 12);
      res = { cells, hours, org, site: !!site, key: k0, names: o.buildings.map(b => b.name), ids: o.buildings.map(b => b.id), p: { ...s }, n: suns.length,
        max: Math.max(1, Math.ceil(suns.length / STEP)), secs: (performance.now() - t0) / 1000,
        label: `${s.day} ${MONTHS[s.month - 1]}, ${String(s.h0).padStart(2, '0')}:00–${String(s.h1).padStart(2, '0')}:00 ${zn}` };
      mesh?.geometry.dispose(); mesh?.material.dispose(); mesh = null; stale = key() !== k0; failed = null; if (!quiet) shown = true; // Auto keeps the drawing as it was: colours only when asked // the option may have changed while it ran
      if (s.auto && res.secs > 2) { s.auto = false; put(); keep(); opts.toast(`Auto is off: this option takes ${nf(res.secs, 1)} s to calculate. Press Calculate when you need the sun hours.`, 7000); }
      results(); show(); opts.changed?.();
    } catch (e) { console.error(e); failed = k0; out.replaceChildren(el('p', { className: 'note warnt', textContent: 'Could not calculate: ' + (e.message || e) })); }
    busy = false; go.disabled = false;
    later();
  }
  function later() { // Auto: a second after the last change, if the figures are not this option's
    clearTimeout(timer);
    if (!s.auto || !opts.opt().buildings.length || !opts.location() || (res && !stale)) return;
    timer = setTimeout(() => { if (busy) return later(); if (failed !== key()) run(true); }, 1000);
  }

  // --- the figures ---
  function results() {
    if (!res) return out.replaceChildren();
    const t = res.p.thr, f = summarise(res.cells, res.hours, t, res.names.length), h = `${nf(t, t % 1 ? 2 : 0)} h`;
    const head = el('p', { className: 'note' }, stale ? el('b', { className: 'warnt', textContent: 'Out of date: the option changed after this calculation. ' }) : '', `${res.label} · ${nf(res.cells.length)} points · ${nf(res.secs, 1)} s`);
    const big = el('div', { className: 'homes' });
    if (res.site) big.append(el('div', { title: 'Open ground inside the site boundary, outside the buildings' }, el('b', { textContent: `${nf(f.ground.pct)} %` }), `open space ≥ ${h}`, el('small', { className: f.ground.pct >= 50 ? 'okt' : 'warnt', textContent: f.ground.pct >= 50 ? ' at least half' : ' less than half' })));
    big.append(el('div', {}, el('b', { textContent: `${nf(f.facades.pct)} %` }), `facades ≥ ${h}`), el('div', {}, el('b', { textContent: nf(f.facades.mean, 1) }), 'mean hours, facades'));
    const tog = el('button', { textContent: shown ? 'Hide colours' : 'Show colours', disabled: stale }), clr = el('button', { textContent: 'Clear' });
    tog.onclick = () => { shown = !shown; results(); show(); };
    clr.onclick = () => { res = null; mesh = null; s.auto = false; put(); keep(); results(); show(); opts.changed?.(); };
    out.replaceChildren(head, big, el('p', { className: 'note', textContent: 'Per building: the ☀ columns in Buildings.' }), el('p', { className: 'hbtns' }, tog, clr),
      el('p', { className: 'note', textContent: (res.site ? '' : 'Draw the site boundary to get the open space figure; the colours on the ground reach 30 m round the buildings. ') + 'Facades are the vertical faces; faces against another volume are grey and not counted. Only the buildings drawn cast shade.' }));
  }
  function show() { drawLegend(); view.setBuildings(view.buildings, view.rules); }

  // --- drawing the colours ---
  const colourOf = (c, h) => c.kind === 2 || c.kind === 4 ? GREY : colourAt(h / res.max);
  function over3d(T) { // in 3D, every cell as a coloured square just off its face
    if (!res || !shown || stale) return;
    const o = view.o;
    if (!mesh || mesh.userData.o[0] !== o[0] || mesh.userData.o[1] !== o[1]) {
      const n = res.cells.length, P = new Float32Array(n * 12), C = new Float32Array(n * 12), I = new Uint32Array(n * 6), col = new T.Color(), dx = res.org[0] - o[0], dy = res.org[1] - o[1], lift = 0.06;
      res.cells.forEach((c, i) => {
        const [r, g, b] = colourOf(c, res.hours[i]); col.setRGB(r / 255, g / 255, b / 255, T.SRGBColorSpace);
        c.q.forEach((q, v) => { const k = i * 12 + v * 3; P[k] = q[0] + dx + c.n[0] * lift; P[k + 1] = q[1] + dy + c.n[1] * lift; P[k + 2] = q[2] + c.n[2] * lift; C[k] = col.r; C[k + 1] = col.g; C[k + 2] = col.b; });
        const b4 = i * 4; I.set([b4, b4 + 1, b4 + 2, b4, b4 + 2, b4 + 3], i * 6);
      });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3)); g.setIndex(new T.BufferAttribute(I, 1));
      mesh?.geometry.dispose(); mesh?.material.dispose();
      mesh = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
      mesh.userData = { o: [...o], keep: true }; // kept between drawings
    }
    view.masses.add(mesh);
  }
  view.over3d = over3d;

  function under() { // in plan, the ground and the roofs, under the buildings' own colours
    if (!res || !shown || stale) return;
    const g = view.g, groups = new Map(), [ox, oy] = res.org;
    res.cells.forEach((c, i) => {
      if (c.kind !== 1 && c.kind !== 3) return;
      const col = colourOf(c, res.hours[i]).join(','); let l = groups.get(col); if (!l) groups.set(col, l = []); l.push(c);
    });
    g.save(); g.globalAlpha = 0.9;
    for (const [col, list] of groups) {
      g.beginPath();
      for (const c of list) c.q.forEach((q, v) => { const [x, y] = view.toScreen([q[0] + ox, q[1] + oy]); v ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.fillStyle = `rgb(${col})`; g.fill();
    }
    g.restore();
  }

  return {
    under,
    refresh() { // after any change: is the result still for this option? With Auto, work it out again
      if (res) { const was = stale; stale = key() !== res.key; if (was !== stale) { results(); drawLegend(); opts.changed?.(); } }
      later();
    },
    // per building id: facade m², share of it with the target, mean hours; null before a calculation
    perBuilding() {
      if (!res) return null;
      const f = summarise(res.cells, res.hours, res.p.thr, res.ids.length), by = new Map(res.ids.map((id, i) => [id, f.per[i]]));
      return { by, thr: res.p.thr, stale, label: res.label };
    },
    get result() { return res; },
  };
}
