// Direct sun hours, as Ladybug's LB Direct Sun Hours and the Direct sun hours app: facades, roofs and the open
// ground are divided into a grid; from each cell, moved a little off its face, a ray goes to the sun every
// 15 minutes of the period, and each one not blocked by a building counts. Sun at 10° or lower is left out (BR 209, 2022 edition, 3.3.8, page 27). For comparing options, not a BRE report.
// The context buildings (ctx.js) cast shade too. Each open space (space.js) is tested on its own, with the
// proposal and without it (context only), for the BRE 209 test of gardens and open spaces.
import { gridObject, buildBVH, makeCrossings, castAll, sunVectors, colourAt, daysIn } from './sunpos.js';
import { near, signature } from './ctx.js';
import { utcOffset, zoneName } from './geo.js';
import { inside, bounds } from './geom.js';
import { verdict } from './space.js';
import { byName } from './site.js';
import { tierLevels } from './model.js';
import { meshAt } from './terr.js';
import { onTerrain, groundOf, beneath, footOf } from './seat.js';

export const STEP = 4; // sun positions per hour
export const LOW = 10; // degrees: the sun counts only when higher than this
export const OFFSET = 0.5; // metres off the face
const UP = [0.01234, 0.00567, 1]; // nearly straight up, off any grid, so a ray does not run along a seam between two triangles
const MARGIN = 30; // metres of ground around the buildings when there is no site boundary
const REACH = 400; // metres: context buildings further than this from what is tested are left out (a 20 m block on 21 March casts about 35 m at noon)
const MAXPTS = 600000;
const GREY = [205, 205, 200];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// solids: [{ b: building index, tri: 9 numbers per triangle }]; ground: cell centres [x, y] at level z0, a number or a
// function of x, y (on the terrain), cells gridG wide.
// kind: 0 facade, 1 roof, 2 underside, 3 ground, 4 against another volume (party wall, roof under a volume above): not counted
// others: closed solids that cast shade but are not divided (context buildings), 9 numbers per triangle
export function makeCells(solids, ground, z0, grid, gridG, others = []) {
  const cells = [];
  for (const s of solids) for (const c of gridObject(s.tri, grid)) { c.obj = s.b; cells.push(c); }
  const bvh = buildBVH(joinTris([...solids.map(s => s.tri), ...others])), cross = makeCrossings(bvh);
  for (const c of cells) if (c.kind < 2 && cross(c.c[0] + c.n[0] * OFFSET, c.c[1] + c.n[1] * OFFSET, c.c[2] + c.n[2] * OFFSET, UP[0], UP[1], UP[2]) % 2) c.kind = 4; // inside another volume
  const h = gridG / 2, at = typeof z0 === 'function' ? z0 : () => z0;
  for (const [x, y] of ground) if (cross(x, y, at(x, y) + 0.05, UP[0], UP[1], UP[2]) % 2 === 0) // not under a building (under an overhang is ground)
    cells.push({ c: [x, y, at(x, y)], n: [0, 0, 1], area: gridG * gridG, kind: 3, obj: -1, q: [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]].map(q => [...q, at(...q)]) });
  const pts = new Float32Array(cells.length * 6);
  cells.forEach((c, i) => { const o = i * 6; for (let j = 0; j < 3; j++) { pts[o + j] = c.c[j] + c.n[j] * OFFSET; pts[o + 3 + j] = c.n[j]; } });
  return { cells, bvh, pts };
}
export function joinTris(list) {
  let n = 0; for (const t of list) n += t.length;
  const all = new Float32Array(n); let k = 0; for (const t of list) { all.set(t, k); k += t.length; }
  return all;
}
// Cell centres of one plan grid, lined up on the local origin, inside any of the polygons (local coordinates)
export function groundCells(polys, size) {
  const out = [];
  if (!polys.length) return out;
  const b = polys.map(bounds).reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])]);
  const pb = polys.map(bounds);
  for (let i = Math.floor(b[0] / size); (i + 0.5) * size < b[2]; i++) for (let j = Math.floor(b[1] / size); (j + 0.5) * size < b[3]; j++) {
    const q = [(i + 0.5) * size, (j + 0.5) * size];
    if (polys.some((p, k) => q[0] >= pb[k][0] && q[0] <= pb[k][2] && q[1] >= pb[k][1] && q[1] <= pb[k][3] && inside(q, p))) out.push(q);
  }
  return out;
}
// Each open space: its ground cells, by area, with at least thr hours, with the proposal (hours) and without it
// (before, or null: nothing else shades it). polys: local coordinates. Returns [{ a, pct, before }]
export function spaceFigures(cells, hours, before, polys, thr) {
  return polys.map(p => {
    const b = bounds(p);
    let a = 0, ok = 0, ok0 = 0;
    cells.forEach((c, i) => {
      if (c.kind !== 3 || c.c[0] < b[0] || c.c[0] > b[2] || c.c[1] < b[1] || c.c[1] > b[3] || !inside(c.c, p)) return;
      a += c.area; if (hours[i] >= thr - 1e-9) ok += c.area; if (!before || before[i] >= thr - 1e-9) ok0 += c.area;
    });
    return { a, pct: a ? ok / a * 100 : 0, before: a ? ok0 / a * 100 : 0 };
  });
}
// Cell centres of a plan grid inside a polygon (local coordinates)
export function groundGrid(poly, size) {
  const b = bounds(poly), out = [];
  for (let x = b[0] + size / 2; x < b[2]; x += size) for (let y = b[1] + size / 2; y < b[3]; y += size) if (inside([x, y], poly)) out.push([x, y]);
  return out;
}
// Figures: open ground and facades (vertical faces) with at least thr hours, by area; and per building
export function summarise(cells, hours, thr, nb) {
  const g = { a: 0, ok: 0 }, f = { a: 0, ok: 0, sum: 0 }, per = Array.from({ length: nb }, () => ({ a: 0, ok: 0, sum: 0 })), sites = [];
  cells.forEach((c, i) => {
    const h = hours[i], ok = h >= thr - 1e-9;
    if (c.kind === 3 && c.site !== false) { g.a += c.area; if (ok) g.ok += c.area; if (c.site !== undefined) { const s = sites[c.site] ||= { a: 0, ok: 0 }; s.a += c.area; if (ok) s.ok += c.area; } } // site: false, ground of an open space outside every site; else the site it is in
    else if (c.kind === 0) for (const s of [f, per[c.obj]]) { s.a += c.area; s.sum += c.area * h; if (ok) s.ok += c.area; }
  });
  const pct = s => s.a ? s.ok / s.a * 100 : 0, mean = s => s.a ? s.sum / s.a : 0;
  return { ground: { ...g, pct: pct(g) }, facades: { ...f, pct: pct(f), mean: mean(f) }, per: per.map(s => ({ ...s, pct: pct(s), mean: mean(s) })), sites: Array.from(sites, s => (s ? { ...s, pct: pct(s) } : { a: 0, ok: 0, pct: 0 })) };
}

// ---------- in the page ----------
// opts: opt(), rules(), location() or null, solid(t, levels, origin) a three.js geometry, prism(points, from, to, origin)
// one for a context building, stage, panel, toast(text)
export function makeHours(view, opts) {
  const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let s = { month: 3, day: 21, h0: 0, h1: 24, thr: 2, grid: 2, auto: true };
  try { const k = JSON.parse(localStorage.getItem('kca-hours')); s = { ...s, ...k, ...(k?.v ? {} : { h0: 0, h1: 24 }), v: 1 }; } catch { } // kept before the 24-hour default (no v): start from the whole day
  let other = !(s.h0 === 0 && s.h1 === 24); // other hours than the whole day
  let res = null, shown = false, stale = false, busy = false, mesh = null, timer = 0, failed = null;
  const nf = (x, d = 0) => x.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

  // --- the panel ---
  const month = el('select', { 'aria-label': 'Month' }, ...MONTHS.map((m, i) => new Option(m, i + 1))), day = el('input', { type: 'number', min: 1, max: 31, 'aria-label': 'Day' });
  const num = (k, w, step, min, max, label) => { const i = el('input', { type: 'number', step, min, max, 'aria-label': label }); i.style.width = w; i.dataset.k = k; return i; };
  const h0 = num('h0', '54px', 1, 0, 24, 'From hour'), h1 = num('h1', '54px', 1, 0, 24, 'To hour'), thr = num('thr', '46px', 0.25, 0, 24, 'Threshold in hours'), grid = num('grid', '72px', 250, 500, 10000, 'Grid in millimetres');
  const period = el('select', { id: 'hper', 'aria-label': 'Hours of the analysis' }, new Option('24-hour analysis (0 to 24)', 'day'), new Option('Other hours', 'other'));
  const span = el('span', { className: 'hspan' }, 'From ', h0, ' to ', h1, ' h');
  const go = el('button', { className: 'main', textContent: 'Calculate' }), out = el('div', { id: 'hres' });
  const auto = el('input', { type: 'checkbox', id: 'hauto' }), autoL = el('label', { className: 'hauto', title: 'Works the sun hours out again in the background a second after each change, so the figures in Buildings stay up to date. Turns itself off if a calculation takes more than 2 seconds' }, auto, ' Auto: recalculate after each change');
  const rows = [
    el('div', { className: 'hrow' }, el('span', { textContent: 'Day' }), month, day, ...[[3, 21, '21 Mar'], [6, 21, '21 Jun'], [12, 21, '21 Dec']].map(([m, d, t]) => { const b = el('button', { textContent: t, className: 'hday' }); b.onclick = () => { s.month = m; s.day = d; put(); keep(); }; return b; })),
    el('div', { className: 'hrow' }, el('span', { textContent: 'Hours' }), period, span),
    el('div', { className: 'hrow' }, el('span', { textContent: 'Target' }), thr, el('span', { textContent: 'h' }), el('span', { className: 'fill' }), el('span', { textContent: 'Grid' }), grid, el('span', { textContent: 'mm' })),
    el('div', { className: 'hrow' }, el('span', { className: 'fill' }), go),
    autoL,
  ];
  opts.panel.replaceChildren(...rows, el('p', { className: 'note', textContent: `BRE 209: at least half of each open space should get 2 hours of sun on 21 March. It sets no hours, so the whole day counts, but only once the sun is more than ${LOW}° high. Steps of 15 minutes, local clock.` }),
    el('p', { className: 'note', textContent: 'Source: ' }, el('i', { textContent: 'Site layout planning for daylight and sunlight: a guide to good practice' }), ', BRE (BR 209), 2022 edition: 2 hours, paragraph 3.3.7, page 27; low sun, paragraph 3.3.8, page 27.'), out);
  function put() {
    auto.checked = s.auto; month.value = s.month; day.value = s.day; h0.value = s.h0; h1.value = s.h1; period.value = other ? 'other' : 'day'; span.hidden = !other; thr.value = s.thr; grid.value = Math.round(s.grid * 1000);
    for (const b of opts.panel.querySelectorAll('.hday')) b.setAttribute('aria-pressed', b.textContent === `${s.day} ${MONTHS[s.month - 1].slice(0, 3)}`);
  }
  const keep = () => { try { localStorage.setItem('kca-hours', JSON.stringify(s)); } catch { } };
  const read = () => {
    s.month = +month.value; s.day = Math.min(daysIn(s.month), Math.max(1, Math.round(+day.value) || 1));
    s.h0 = Math.min(24, Math.max(0, +h0.value || 0)); s.h1 = Math.min(24, Math.max(s.h0, +h1.value || 0));
    s.auto = auto.checked; s.thr = Math.max(0, +thr.value || 0); s.grid = Math.min(10, Math.max(0.5, (+grid.value || 2000) / 1000));
    put(); keep(); if (res) { results(); opts.changed?.(); } later();
  };
  period.onchange = () => { other = period.value === 'other'; if (!other) { h0.value = 0; h1.value = 24; } read(); if (other) h0.focus(); };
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
  const key = () => { const o = opts.opt(); return JSON.stringify([o.buildings.map(b => [b.base, b.foot, b.tiers.map(t => [t.id, t.on, t.outline.points, t.storeys, t.floorHeights, t.courts])]), opts.rules().floorHeights, (o.project.sites || []).map(q => q.points), opts.location(),
    signature(o.project.context), onTerrain(o.project) ? [groundOf(o.project), o.project.terrain.x0, o.project.terrain.y0, o.project.terrain.base, o.project.terrain.z.length] : 0, (o.project.spaces || []).map(s => [s.id, s.points])]); };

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
    const suns = sunVectors({ lat: loc.lat, lon: loc.lon, north: loc.north || 0, tz: 0 }, s.month, s.day, s.h0, s.h1, STEP, h => utcOffset(loc.zone, s.month, s.day, h), LOW);
    if (!suns.length) return tell(`The sun is never more than ${LOW}° high in that period.`);
    busy = true; go.disabled = true;
    const k0 = key(), say = t => { if (!quiet) out.replaceChildren(el('p', { className: 'note', textContent: t })); };
    say('Dividing the faces into a grid…'); await new Promise(r => setTimeout(r, 30));
    try {
      const t0 = performance.now();
      let bb = null; for (const b of o.buildings) for (const t of b.tiers) { const q = bounds(t.outline.points); bb = bb ? [Math.min(bb[0], q[0]), Math.min(bb[1], q[1]), Math.max(bb[2], q[2]), Math.max(bb[3], q[3])] : q; }
      const org = [Math.round((bb[0] + bb[2]) / 2), Math.round((bb[1] + bb[3]) / 2)], loc2 = p => [p[0] - org[0], p[1] - org[1]];
      const solids = [], feet = []; // feet: what runs down under the ground floors to the terrain: it casts shade, and is no facade
      let z0 = Infinity;
      o.buildings.forEach((b, bi) => {
        const lv = tierLevels(b, rules); z0 = Math.min(z0, b.base);
        for (const t of b.tiers) {
          const l = lv.get(t.id), g = opts.solid(t, l, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose();
          for (let i = 2; i < p.length; i += 3) p[i] += l.from;
          solids.push({ b: bi, tri: p });
          if (l.foot < l.from) { const g = opts.solid(t, { from: l.foot, to: l.from }, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose(); for (let i = 2; i < p.length; i += 3) p[i] += l.foot; feet.push(p); }
        }
      });
      const sites = (o.project.sites || []).map(q => ({ name: q.name, poly: q.points.map(loc2) })), site = sites.length > 0, spaces = (o.project.spaces || []).map(q => ({ id: q.id, name: q.name, poly: q.points.map(loc2) }));
      const areas = site ? sites.map(q => q.poly) : [[[bb[0] - MARGIN, bb[1] - MARGIN], [bb[2] + MARGIN, bb[1] - MARGIN], [bb[2] + MARGIN, bb[3] + MARGIN], [bb[0] - MARGIN, bb[3] + MARGIN]].map(loc2)];
      // the open ground: on the terrain where our buildings stand on it, else flat, at the lowest base
      const flat = z0, tr = onTerrain(o.project) ? o.project.terrain : null, g0 = groundOf(o.project), at = tr ? (x, y) => { const h = meshAt(tr, x + org[0], y + org[1]); return h === null ? 0 : h - g0; } : () => flat;
      let ground = groundCells([...areas, ...spaces.map(q => q.poly)], s.grid);
      if (tr) ground = ground.filter(q => !beneath(o.buildings, [q[0] + org[0], q[1] + org[1]], at(...q)));
      if (ground.length > MAXPTS) throw new Error('The ground grid is too fine for this site: make the grid larger.');
      // context buildings near enough to shade what is tested: the buildings, the site and the open spaces
      let reach = bb; for (const p of [...areas, ...spaces.map(q => q.poly)]) { const q = bounds(p); reach = [Math.min(reach[0], q[0] + org[0]), Math.min(reach[1], q[1] + org[1]), Math.max(reach[2], q[2] + org[0]), Math.max(reach[3], q[3] + org[1])]; }
      const others = near(o.project.context || [], reach, REACH).map(c => { const z = footOf(c), g = opts.prism(c.points, z, c.base + c.h, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose(); for (let i = 2; i < p.length; i += 3) p[i] += z; return p; });
      const { cells, bvh, pts } = makeCells(solids, ground, at, s.grid, s.grid, [...others, ...feet]);
      if (cells.length > MAXPTS) throw new Error(`${nf(cells.length)} points are too many: make the grid larger.`);
      if (site) for (const c of cells) if (c.kind === 3) { const i = areas.findIndex(p => inside(c.c, p)); c.site = i >= 0 ? i : false; } // the site each piece of open ground is in
      say(`Casting ${nf(cells.length * suns.length)} rays…`);
      const counts = await cast(bvh, pts, suns.map(x => x.vec), f => say(`Casting rays… ${Math.round(f * 100)} %`));
      const hours = Float32Array.from(counts, c => c / STEP);
      // the open spaces without the proposal: the same ground, shaded by the context buildings only
      let before = null;
      if (spaces.length && others.length) {
        const idx = []; cells.forEach((c, i) => { if (c.kind === 3 && spaces.some(q => inside(c.c, q.poly))) idx.push(i); });
        const p0 = new Float32Array(idx.length * 6); idx.forEach((i, k) => p0.set(pts.subarray(i * 6, i * 6 + 6), k * 6));
        say('Without the proposal…');
        const c0 = idx.length ? await cast(buildBVH(joinTris(others)), p0, suns.map(x => x.vec), f => say(`Without the proposal… ${Math.round(f * 100)} %`)) : [];
        before = new Float32Array(cells.length).fill(suns.length / STEP); idx.forEach((i, k) => { before[i] = c0[k] / STEP; });
      }
      const zn = zoneName(loc.zone, s.month, s.day, 12);
      res = { cells, hours, before, spaces, nctx: others.length, org, site, sites: sites.map(q => q.name), key: k0, names: o.buildings.map(b => b.name), ids: o.buildings.map(b => b.id), p: { ...s }, n: suns.length,
        max: Math.max(1, Math.ceil(suns.length / STEP)), secs: (performance.now() - t0) / 1000,
        label: `${s.day} ${MONTHS[s.month - 1]}, ${String(s.h0).padStart(2, '0')}:00–${String(s.h1).padStart(2, '0')}:00 ${zn}, sun above ${LOW}°` };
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
    timer = setTimeout(() => { if (busy || opts.editing?.()) return later(); if (failed !== key()) run(true); }, 1000); // not while a drag is still going on
  }

  // --- the figures ---
  function results() {
    if (!res) return out.replaceChildren();
    const t = res.p.thr, f = summarise(res.cells, res.hours, t, res.names.length), h = `${nf(t, t % 1 ? 2 : 0)} h`;
    const head = el('p', { className: 'note' }, stale ? el('b', { className: 'warnt', textContent: 'Out of date: the option changed after this calculation. ' }) : '', `${res.label} · ${nf(res.cells.length)} points · ${nf(res.secs, 1)} s`);
    const big = el('div', { className: 'homes' });
    if (res.site) big.append(el('div', { title: res.sites?.length > 1 ? 'Open ground inside the site boundaries, outside the buildings: all sites together' : 'Open ground inside the site boundary, outside the buildings' }, el('b', { textContent: `${nf(f.ground.pct)} %` }), `open space ≥ ${h}`, el('small', { className: f.ground.pct >= 50 ? 'okt' : 'warnt', textContent: f.ground.pct >= 50 ? ' at least half' : ' less than half' })));
    const perSite = res.sites?.length > 1 ? [el('table', { id: 'hsites', className: 'stbl', title: 'BRE 209: at least half of each open space should get 2 hours of sun on 21 March' }, el('tr', {}, ...['Site', `Open space ≥ ${h}`, ''].map(x => el('th', { textContent: x }))),
      ...byName(res.sites.map((name, i) => ({ name, i }))).map(({ name: n, i }) => { const x = f.sites[i] || { a: 0, pct: 0 }; return el('tr', {}, el('td', { textContent: n }), el('td', { textContent: x.a ? `${nf(x.pct)} %` : '–' }), el('td', { className: x.pct >= 50 ? 'okt' : 'warnt', textContent: x.a ? (x.pct >= 50 ? 'at least half' : 'less than half') : 'no open ground' })); }))] : [];
    big.append(el('div', {}, el('b', { textContent: `${nf(f.facades.pct)} %` }), `facades ≥ ${h}`), el('div', {}, el('b', { textContent: nf(f.facades.mean, 1) }), 'mean hours, facades'));
    const sp = res.spaces.length ? spaceFigures(res.cells, res.hours, res.before, res.spaces.map(q => q.poly), t) : [], bad = sp.filter(x => !verdict(x.pct, x.before).ok).length;
    const tog = el('button', { textContent: shown ? 'Hide colours' : 'Show colours', disabled: stale }), clr = el('button', { textContent: 'Clear' });
    tog.onclick = () => { shown = !shown; results(); show(); };
    clr.onclick = () => { res = null; mesh = null; s.auto = false; put(); keep(); results(); show(); opts.changed?.(); };
    const bre = res.p.month === 3 && res.p.day === 21 && res.p.h0 === 0 && res.p.h1 === 24 && res.p.thr === 2;
    out.replaceChildren(head, big, ...perSite,
      ...(sp.length ? [el('p', { className: 'note' }, el('b', { className: bad ? 'warnt' : 'okt', textContent: bad ? `${bad} of ${sp.length} open spaces below the BRE test. ` : `All ${sp.length} open spaces pass. ` }), bre ? 'See Open spaces.' : 'See Open spaces; the BRE test is on 21 March, 0 to 24 h, target 2 h.')] : []),
      el('p', { className: 'note', textContent: 'Per building: the ☀ columns in the list of buildings.' }), el('p', { className: 'hbtns' }, tog, clr),
      el('p', { className: 'note', textContent: (res.site ? '' : 'Draw the site boundary to get the open space figure; the colours on the ground reach 30 m round the buildings. ') + 'Facades are the vertical faces; faces against another volume are grey and not counted. '
        + (res.nctx ? `The buildings drawn and ${nf(res.nctx)} context buildings cast shade.` : 'Only the buildings drawn cast shade: add context buildings for the neighbours.') }));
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
    if (!res || !shown || stale || view.studySun !== undefined) return; // not on the shadow study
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
    // the open space of the sites against the target, for the list of checks (stage.js); null before a calculation
    summary() {
      if (!res) return null;
      const f = summarise(res.cells, res.hours, res.p.thr, res.names.length), p = res.p;
      return { stale, bre: p.month === 3 && p.day === 21 && p.h0 === 0 && p.h1 === 24 && p.thr === 2, pct: res.site ? f.ground.pct : null, facades: f.facades.pct, sites: (res.sites || []).map((name, i) => ({ name, pct: f.sites[i]?.a ? f.sites[i].pct : null })) };
    },
    // per building id: facade m², share of it with the target, mean hours; null before a calculation
    perBuilding() {
      if (!res) return null;
      const f = summarise(res.cells, res.hours, res.p.thr, res.ids.length), by = new Map(res.ids.map((id, i) => [id, f.per[i]]));
      return { by, thr: res.p.thr, stale, label: res.label };
    },
    // per open space id: { a, pct, before } (shares of its area with the target, %); null before a calculation
    perSpace() {
      if (!res || stale || !res.spaces.length) return null;
      const f = spaceFigures(res.cells, res.hours, res.before, res.spaces.map(q => q.poly), res.p.thr);
      return new Map(res.spaces.map((q, i) => [q.id, f[i]]));
    },
    get result() { return res; },
  };
}
