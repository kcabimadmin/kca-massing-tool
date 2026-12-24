// Neighbour daylight: vertical sky component (VSC, BRE 209, 2022, section 2.2) on the facades of the context
// buildings that face the scheme, with and without the proposal. INDICATIVE MASSING-STAGE SCREENING (Max,
// 21/12/2026): the windows of the neighbours are not known, so points are set on their facades every 3 m or so,
// at the middle of each 3 m storey; the context comes from OpenStreetMap or Forma and its heights are estimates.
// Both cases carry the same errors, so it is for comparing options, not a BRE daylight report.
// VSC: the share of the light of a CIE standard overcast sky falling on a vertical face, against an unobstructed
// horizontal face (the most a vertical face can get is about 40 %). BRE: a window is likely to be noticeably
// affected if its VSC goes below 27 % and below 0.8 of its former value. The usual bands of a report: 0.7 to 0.8
// minor, 0.6 to 0.7 moderate, below 0.6 major.
// Plain functions at the top (the worker, vscw.js, and the tests use them); the page part below.
import { buildBVH, makeOccluded, makeCrossings } from './sunpos.js';
import { signedArea, bounds, dist, nearestOnSeg } from './geom.js';
import { signature } from './ctx.js';
import { footOf } from './seat.js';

export const STEP = 3; // metres between points along a facade
export const STOREY = 3; // metres, the storey height assumed for the neighbours
export const SILL = 1.5; // metres above the floor of each storey: the middle of a window
export const OFFSET = 0.1; // metres off the face
export const MAXPTS = 30000;
export const BANDS = [
  { name: 'Meets BRE', test: (a, b) => a >= 27 - 1e-9 || a >= 0.8 * b - 1e-9, colour: '#16a34a' },
  { name: 'Minor (0.7–0.8)', test: (a, b) => a >= 0.7 * b, colour: '#eab308' },
  { name: 'Moderate (0.6–0.7)', test: (a, b) => a >= 0.6 * b, colour: '#ea580c' },
  { name: 'Major (under 0.6)', test: () => true, colour: '#dc2626' },
];
// The band of a point: after and before, VSC in %
export const band = (after, before) => BANDS.findIndex(x => x.test(after, before));

// The sky in patches of d degrees: [x, y, z, weight] per patch, the weight being its CIE overcast luminance times
// its solid angle, divided by the light on an unobstructed horizontal face. So the VSC of a face with normal n is
// 100 × the sum of weight × (direction · n) over the patches it sees.
export function skyPatches(d = 5) {
  const out = [], r = Math.PI / 180, da = d * r;
  let eh = 0;
  for (let a = d / 2; a < 90; a += d) {
    const alt = a * r, L = (1 + 2 * Math.sin(alt)) / 3, dOm = Math.cos(alt) * da * da;
    for (let z = d / 2; z < 360; z += d) {
      const az = z * r;
      out.push([Math.cos(alt) * Math.cos(az), Math.cos(alt) * Math.sin(az), Math.sin(alt), L * dOm]);
      eh += L * dOm * Math.sin(alt);
    }
  }
  return Float32Array.from(out.flatMap(p => [p[0], p[1], p[2], p[3] / eh]));
}
// pts: x, y, z, nx, ny, nz per point (already off the face); sky: skyPatches(). Returns VSC in % per point.
export function vscAll(bvh, pts, sky, onProgress) {
  const occ = makeOccluded(bvh), np = pts.length / 6, out = new Float32Array(np), ns = sky.length / 4;
  for (let i = 0; i < np; i++) {
    const o = i * 6, nx = pts[o + 3], ny = pts[o + 4], nz = pts[o + 5];
    let v = 0;
    for (let k = 0; k < ns; k++) {
      const q = k * 4, c = nx * sky[q] + ny * sky[q + 1] + nz * sky[q + 2];
      if (c <= 0) continue;
      if (!occ(pts[o], pts[o + 1], pts[o + 2], sky[q], sky[q + 1], sky[q + 2])) v += sky[q + 3] * c;
    }
    out[i] = v * 100;
    if (onProgress && (i & 1023) === 0) onProgress(i / np);
  }
  return out;
}
// Points on the facades of the context buildings that face the scheme, as BRE 209 (2022) picks the windows
// to test: those with some part of the new building in front of them closer than 3 times its height above the
// window. So a point at height z is kept where a tier of the scheme, with its top at height to, has a part in front
// of the face (on its outer side) at a plan distance d < 3 × (to − z), measured to the nearest point of its sides,
// not only of its corners. Each tier counts at its full height over its whole outline.
// ctx: [{ points, base, h }]; scheme: [{ points, to }] (local coordinates, heights in the same frame). Returns
// [{ c: [x, y, z], n: [nx, ny, 0], ci (context index), e (side), col (position along it) }]
export const RULE = 3;
export function facadePoints(ctx, scheme) {
  const tiers = scheme.map(t => ({ p: t.points, to: t.to, bb: bounds(t.points) })), top = Math.max(...tiers.map(t => t.to)), sb = bounds(scheme.flatMap(t => t.points));
  const out = [];
  // the plan distance from x (on a face looking along n) to the part of the outline p in front of it, or Infinity
  const before = (x, n, p) => {
    let best = Infinity;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], sa = (a[0] - x[0]) * n[0] + (a[1] - x[1]) * n[1] - 0.5, sbb = (b[0] - x[0]) * n[0] + (b[1] - x[1]) * n[1] - 0.5;
      if (sa <= 0 && sbb <= 0) return; // behind the face
      let u = a, v = b;
      if (sa <= 0) { const t = sa / (sa - sbb); u = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
      else if (sbb <= 0) { const t = sa / (sa - sbb); v = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
      best = Math.min(best, dist(x, nearestOnSeg(x, u, v)));
    });
    return best;
  };
  ctx.forEach((b, ci) => {
    const bb = bounds(b.points), reach = RULE * (top - b.base - SILL); // no point of this building can be kept beyond it
    if (reach <= 0 || bb[0] > sb[2] + reach || bb[2] < sb[0] - reach || bb[1] > sb[3] + reach || bb[3] < sb[1] - reach) return;
    const p = signedArea(b.points) < 0 ? [...b.points].reverse() : b.points; // anticlockwise: the outside is on the right
    p.forEach((a, e) => {
      const q = p[(e + 1) % p.length], len = dist(a, q);
      if (len < 1) return;
      const n = [(q[1] - a[1]) / len, -(q[0] - a[0]) / len], k = Math.max(1, Math.round(len / STEP));
      for (let j = 0; j < k; j++) {
        const t = (j + 0.5) / k, x = [a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t];
        let zmax = -Infinity; // the highest window that still has to be tested here
        for (const s of tiers) {
          const r = RULE * (s.to - b.base - SILL);
          if (r <= 0 || x[0] < s.bb[0] - r || x[0] > s.bb[2] + r || x[1] < s.bb[1] - r || x[1] > s.bb[3] + r) continue;
          const d = before(x, n, s.p);
          if (d < Infinity) zmax = Math.max(zmax, s.to - d / RULE);
        }
        for (let z = b.base + SILL; z < b.base + b.h - 0.5 && z < zmax; z += STOREY) out.push({ c: [x[0], x[1], z], n: [n[0], n[1], 0], ci, e, col: j });
      }
    });
  });
  return out;
}
export function toPts(list) {
  const pts = new Float32Array(list.length * 6);
  list.forEach((p, i) => { const o = i * 6; for (let j = 0; j < 3; j++) { pts[o + j] = p.c[j] + p.n[j] * OFFSET; pts[o + 3 + j] = p.n[j]; } });
  return pts;
}
// Points inside another context building (a party wall): a ray straight up crosses an odd number of faces
export function covered(bvh, pts) {
  const cross = makeCrossings(bvh), np = pts.length / 6, out = new Uint8Array(np);
  for (let i = 0; i < np; i++) { const o = i * 6; out[i] = cross(pts[o], pts[o + 1], pts[o + 2], 0.01234, 0.00567, 1) % 2; }
  return out;
}

// ---------- in the page ----------
// opts: opt(), rules(), solid(t, levels, origin), prism(points, from, to, origin), levels(b), panel, toast(text), fit(box)
export function makeVsc(view, opts) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const nf = (x, d = 0) => x.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  let res = null, shown = false, busy = false, mesh = null, pick = null;
  const key = () => { const o = opts.opt(); return JSON.stringify([o.buildings.map(b => [b.base, b.foot, b.tiers.map(t => [t.id, t.on, t.outline.points, t.storeys, t.floorHeights, t.courts])]), opts.rules().floorHeights, signature(o.project.context)]); };
  const stale = () => !!res && key() !== res.key;
  const workerURL = new URL('./vscw.js', import.meta.url);
  function cast(bvh, pts, sky, prog) { // in workers, as Sun hours does
    const np = pts.length / 6, N = np < 2000 ? 1 : Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    return new Promise((done, fail) => {
      let ws;
      try { ws = Array.from({ length: N }, () => new Worker(workerURL, { type: 'module' })); } catch { return setTimeout(() => { try { done(vscAll(bvh, pts, sky)); } catch (e) { fail(e); } }, 20); }
      const outA = new Float32Array(np), part = new Array(N).fill(0), chunk = Math.ceil(np / N); let left = N;
      ws.forEach((w, i) => {
        const a = i * chunk, b = Math.min(np, a + chunk);
        w.onmessage = e => {
          if (e.data.progress !== undefined) { part[i] = e.data.progress * (b - a); prog(part.reduce((x, y) => x + y, 0) / np); return; }
          outA.set(e.data.res, a); w.terminate(); if (--left === 0) done(outA);
        };
        w.onerror = e => { ws.forEach(x => x.terminate()); fail(new Error(e.message || 'the calculation stopped')); };
        w.postMessage({ bvh, pts: pts.slice(a * 6, b * 6), sky });
      });
    });
  }
  const say = t => out.replaceChildren(el('p', { className: 'note', textContent: t }));
  async function run() {
    if (busy) return;
    const o = opts.opt(), ctx = o.project.context || [];
    if (!o.buildings.length) return opts.toast('Draw some buildings first.');
    if (!ctx.length) return opts.toast('Add the context buildings first (Context buildings): the VSC is measured on their facades.', 6000);
    busy = true; go.disabled = true;
    try {
      const t0 = performance.now();
      let bb = null, top = 0;
      const solids = [];
      for (const b of o.buildings) { const lv = opts.levels(b); for (const t of b.tiers) { const q = bounds(t.outline.points), l = lv.get(t.id); top = Math.max(top, l.to - b.base + (b.foot || 0)); bb = bb ? [Math.min(bb[0], q[0]), Math.min(bb[1], q[1]), Math.max(bb[2], q[2]), Math.max(bb[3], q[3])] : q; } }
      const org = [Math.round((bb[0] + bb[2]) / 2), Math.round((bb[1] + bb[3]) / 2)], loc = p => [p[0] - org[0], p[1] - org[1]];
      const reach = RULE * top; // the farthest a facade can be and still be tested (BRE: 3 times the height)
      say('Setting the points on the neighbours…'); await new Promise(r => setTimeout(r, 30));
      for (const b of o.buildings) { const lv = opts.levels(b); for (const t of b.tiers) { const l = lv.get(t.id), g = opts.solid(t, { from: l.foot, to: l.to }, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose(); for (let i = 2; i < p.length; i += 3) p[i] += l.foot; solids.push(p); } }
      const near = ctx.filter(c => { const q = bounds(c.points); return q[0] < bb[2] + reach + 200 && q[2] > bb[0] - reach - 200 && q[1] < bb[3] + reach + 200 && q[3] > bb[1] - reach - 200; }); // what can block the sky of a point
      const others = near.map(c => { const z = footOf(c), g = opts.prism(c.points, z, c.base + c.h, org), p = Float32Array.from(g.getAttribute('position').array); g.dispose(); for (let i = 2; i < p.length; i += 3) p[i] += z; return p; });
      const join = list => { let n = 0; for (const t of list) n += t.length; const a = new Float32Array(n); let k = 0; for (const t of list) { a.set(t, k); k += t.length; } return a; };
      const scheme = o.buildings.flatMap(b => { const lv = opts.levels(b); return b.tiers.map(t => ({ points: t.outline.points.map(loc), to: lv.get(t.id).to })); });
      let list = facadePoints(near.map(c => ({ points: c.points.map(loc), base: c.base, h: c.h })), scheme);
      if (!list.length) throw new Error('No neighbouring facade faces the scheme within 3 times its height above the windows.');
      if (list.length > MAXPTS) throw new Error(`${nf(list.length)} points are too many: fewer context buildings near the scheme, please.`);
      const before0 = buildBVH(join(others)), pts0 = toPts(list), inside = covered(before0, pts0);
      list = list.filter((_, i) => !inside[i]);
      const pts = toPts(list), sky = skyPatches(5), after = buildBVH(join([...others, ...solids]));
      say(`Without the proposal: ${nf(list.length)} points…`);
      const v0 = await cast(before0, pts, sky, f => say(`Without the proposal… ${Math.round(f * 100)} %`));
      say('With the proposal…');
      const v1 = await cast(after, pts, sky, f => say(`With the proposal… ${Math.round(f * 100)} %`));
      list.forEach((p, i) => { p.v0 = v0[i]; p.v1 = v1[i]; p.b = band(v1[i], v0[i]); p.id = near[p.ci].id; });
      res = { list: list.filter(p => p.v0 >= 0.5), org, key: key(), reach, secs: (performance.now() - t0) / 1000 };
      shown = true; mesh?.geometry.dispose(); mesh?.material.dispose(); mesh = null; pick = null;
    } catch (e) { console.error(e); out.replaceChildren(el('p', { className: 'note warnt', textContent: 'Could not calculate: ' + (e.message || e) })); busy = false; go.disabled = false; return; }
    busy = false; go.disabled = false;
    results(); view.setBuildings(view.buildings, view.rules);
  }

  // --- the panel ---
  const go = el('button', { className: 'main', textContent: 'Calculate' }), out = el('div', { id: 'vres' });
  go.onclick = () => { go.blur(); run(); };
  opts.panel.replaceChildren(el('p', { className: 'note' }, el('b', { textContent: 'Indicative massing-stage screening. ' }), 'VSC on the facades of the context buildings that face the scheme, with and without it. No windows are known and the context heights are estimates: use it to compare options, not as a BRE report.'),
    el('p', { className: 'hbtns' }, go), out);
  function results() {
    opts.changed?.();
    if (!res) return out.replaceChildren();
    const L = res.list, n = BANDS.map((_, k) => L.filter(p => p.b === k).length), old = stale();
    const by = new Map(); for (const p of L) { let q = by.get(p.id); if (!q) by.set(p.id, q = { id: p.id, n: 0, bad: 0, worst: 1, pts: [] }); q.n++; q.pts.push(p.c); if (p.b > 0) q.bad++; q.worst = Math.min(q.worst, p.v0 > 0 ? p.v1 / p.v0 : 1); }
    const hit = [...by.values()].filter(q => q.bad).sort((a, b) => a.worst - b.worst);
    const bar = el('div', { className: 'vbar' }, ...BANDS.map((x, k) => { const s = el('span', { title: `${x.name}: ${nf(n[k])} points` }); s.style.flex = String(n[k] || 0); s.style.background = x.colour; return s; }));
    const legend = el('div', { className: 'vleg' }, ...BANDS.map((x, k) => { const d = el('span', { className: 'dot' }); d.style.background = x.colour; return el('div', {}, d, `${x.name}: ${nf(n[k])}`); }));
    const rows = hit.slice(0, 10).map((q, i) => {
      const r = el('tr', { className: 'pick' + (pick === q.id ? ' sel' : ''), title: 'Show it on the plan' }, el('td', { textContent: `Neighbour ${i + 1}` }), el('td', { textContent: `${q.bad} of ${q.n} points` }), el('td', { textContent: `worst ${nf(q.worst, 2)}×` }));
      r.onclick = () => { pick = pick === q.id ? null : q.id; results(); if (pick) { const b = bounds(q.pts).map((v, k) => v + res.org[k % 2]); opts.fit(b); } view.draw(); };
      return r;
    });
    const tog = el('button', { textContent: shown ? 'Hide colours' : 'Show colours', disabled: old }), clr = el('button', { textContent: 'Clear' });
    tog.onclick = () => { shown = !shown; results(); view.setBuildings(view.buildings, view.rules); };
    clr.onclick = () => { res = null; mesh = null; pick = null; results(); view.setBuildings(view.buildings, view.rules); };
    out.replaceChildren(
      el('p', { className: 'note' }, old ? el('b', { className: 'warnt', textContent: 'Out of date: the option changed after this calculation. ' }) : '', `${nf(L.length)} points on ${nf(by.size)} neighbours: facades with the scheme in front closer than 3 times its height above the window (up to ${nf(res.reach)} m) · ${nf(res.secs, 1)} s`),
      bar, legend,
      ...(rows.length ? [el('table', { id: 'vtab' }, ...rows)] : [el('p', { className: 'note okt', textContent: 'Every point meets BRE: 27 % or more, or at least 0.8 of before.' })]),
      el('p', { className: 'hbtns' }, tog, clr),
      el('p', { className: 'note', textContent: `Points every ${STEP} m, ${SILL} m above each ${STOREY} m storey. BRE: a window is likely to be noticeably affected below 27 % VSC and below 0.8 of before.` }));
  }
  function refresh() { if (res) results(); }

  // --- drawing ---
  const on = () => res && shown && !stale() && view.studySun === undefined;
  function under() { // in plan: the worst band of each column of points, as a dot on the facade
    if (!on() || view.mode !== 'plan') return;
    const g = view.g, worst = new Map(), [ox, oy] = res.org;
    for (const p of res.list) { const k = `${p.id}|${p.e}|${p.col}`, w = worst.get(k); if (!w || p.b > w.b) worst.set(k, p); }
    const groups = BANDS.map(() => []);
    for (const p of worst.values()) groups[p.b].push(p);
    g.save();
    groups.forEach((l, k) => {
      g.beginPath();
      for (const p of l) { const [x, y] = view.toScreen([p.c[0] + ox + p.n[0] * 0.8, p.c[1] + oy + p.n[1] * 0.8]); g.moveTo(x + 4, y); g.arc(x, y, 4, 0, 2 * Math.PI); }
      g.fillStyle = BANDS[k].colour; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
    });
    if (pick) { g.beginPath(); for (const p of res.list) if (p.id === pick) { const [x, y] = view.toScreen([p.c[0] + ox, p.c[1] + oy]); g.moveTo(x + 9, y); g.arc(x, y, 9, 0, 2 * Math.PI); } g.strokeStyle = '#1d4ed8'; g.lineWidth = 2; g.stroke(); }
    g.restore();
  }
  function over3d(T) { // in 3D: a coloured square on the facade at each point
    if (!on()) return;
    const o = view.o;
    if (!mesh || mesh.userData.o[0] !== o[0] || mesh.userData.o[1] !== o[1]) {
      const n = res.list.length, P = new Float32Array(n * 12), C = new Float32Array(n * 12), I = new Uint32Array(n * 6), col = new T.Color(), dx = res.org[0] - o[0], dy = res.org[1] - o[1], h = 0.7;
      res.list.forEach((p, i) => {
        col.set(BANDS[p.b].colour);
        const t = [-p.n[1], p.n[0]], c = [p.c[0] + dx + p.n[0] * 0.08, p.c[1] + dy + p.n[1] * 0.08, p.c[2]];
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], j) => { const k = i * 12 + j * 3; P[k] = c[0] + t[0] * u * h; P[k + 1] = c[1] + t[1] * u * h; P[k + 2] = c[2] + v * h; C[k] = col.r; C[k + 1] = col.g; C[k + 2] = col.b; });
        const b4 = i * 4; I.set([b4, b4 + 1, b4 + 2, b4, b4 + 2, b4 + 3], i * 6);
      });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3)); g.setIndex(new T.BufferAttribute(I, 1));
      mesh = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
      mesh.userData = { o: [...o], keep: true };
    }
    view.masses.add(mesh);
  }
  { const prev = view.over3d; view.over3d = T => { prev?.(T); over3d(T); }; } // after the sun hours colours (hours.js)
  opts.panel.addEventListener('keydown', e => e.stopPropagation());

  return { under, refresh, get result() { return res; }, summary: () => (res ? { stale: stale(), hit: new Set(res.list.filter(p => p.b > 0).map(p => p.id)).size } : null) }; // for the list of checks (stage.js)
}
