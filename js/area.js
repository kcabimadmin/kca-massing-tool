// The context area (Max, 22/12/2026): a rectangle in plan that says where context is brought from, kept with
// the option as opt.project.area = [x0, y0, x1, y1] (National Grid, metres). Add parcels fetches the parcels
// that touch it, each one whole, also those it cuts. It shows as a dashed frame in plan; Draw area sets it with
// two clicks at opposite corners (Esc stops).
const GREY = '#64748b';
export const MARGIN = 200; // round the sites (or buildings) when none is drawn: metres

// A sound area or null: four numbers, west < east, south < north
export function readArea(a) {
  if (!Array.isArray(a) || a.length !== 4 || !a.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = a;
  return x1 - x0 >= 1 && y1 - y0 >= 1 ? a.map(v => Math.round(v * 1000) / 1000) : null;
}
// A rectangle from two opposite corners
export const fromCorners = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
// The area suggested from outlines (the sites, else the buildings): their box and a margin, to whole 10 m
export function suggest(outlines, m = MARGIN) {
  const pts = outlines.flat();
  if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), r = (v, f) => f(v / 10) * 10;
  return [r(Math.min(...xs) - m, Math.floor), r(Math.min(...ys) - m, Math.floor), r(Math.max(...xs) + m, Math.ceil), r(Math.max(...ys) + m, Math.ceil)];
}
export const km2 = a => (a[2] - a[0]) * (a[3] - a[1]) / 1e6;
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const sizeText = a => `${nf.format(a[2] - a[0])} × ${nf.format(a[3] - a[1])} m`;

// ctx: { key ('area', or 'extent' for the model extent of crop.js), name, colour, what (for the hint), on() (false: set but not in use),
//        view, ov (the canvas over the plan), opt(), change(f), hint(), panel() (redraw the side panel), before() (ends other tools) }
export function makeArea(ctx) {
  const { view, ov, key = 'area', name = 'Context area', colour = GREY, what = 'the parcels and other context are brought for what it takes' } = ctx;
  let on = false, first = null, cur = null;
  const at = e => { const b = ov.getBoundingClientRect(); return view.toWorld(e.clientX - b.left, e.clientY - b.top, 0); };
  const area = () => readArea(ctx.opt().project[key]);
  function stop() { if (!on) return; on = false; first = cur = null; ov.style.cursor = ''; view.draw(); ctx.hint(); ctx.panel(); }
  function start() { ctx.before(); on = true; first = cur = null; ov.style.cursor = 'crosshair'; view.draw(); ctx.hint(); ctx.panel(); }
  // ahead of the other tools while setting the area: only the left button; the others still pan and orbit
  ov.addEventListener('pointerdown', e => {
    if (!on || e.button !== 0) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const p = at(e);
    if (!first) { first = cur = p; ctx.hint(); return; }
    const a = readArea(fromCorners(first, p));
    if (!a) return;
    ctx.change(() => { ctx.opt().project[key] = a; });
    stop();
  }, true);
  ov.addEventListener('pointermove', e => { if (on && first) { cur = at(e); view.draw(); } }, true);
  ov.addEventListener('pointerup', e => { if (on && e.button === 0) e.stopImmediatePropagation(); }, true);
  addEventListener('keydown', e => { if (on && e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); stop(); } }, true);

  function frame(a, live) {
    const g = view.g, c = [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]].map(q => view.toScreen(q, 0));
    g.save();
    g.beginPath(); c.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath();
    const used = ctx.on ? ctx.on() : false; // in use: a solid line
    g.setLineDash(used && !live ? [] : [10, 6]); g.lineWidth = live || used ? 1.5 : 2; g.strokeStyle = colour; g.stroke(); g.setLineDash([]);
    const top = c.reduce((m, q) => (q[1] < m[1] || (q[1] === m[1] && q[0] < m[0]) ? q : m)); // the corner highest on screen
    g.font = '600 12px system-ui, sans-serif'; g.fillStyle = colour; g.textAlign = 'left'; g.textBaseline = 'bottom';
    g.fillText(`${name}  ${sizeText(a)}`, top[0] + 4, top[1] - 4);
    g.restore();
  }
  return {
    get on() { return on; },
    start, stop,
    get() { return area(); },
    set(a) { const b = readArea(a); if (b) ctx.change(() => { ctx.opt().project[key] = b; }); return b; },
    clear() { ctx.change(() => { delete ctx.opt().project[key]; }); view.draw(); },
    hint() { return on ? (first ? `Click the opposite corner of the ${name.toLowerCase()}. Esc stops.` : `Click a corner of the ${name.toLowerCase()}: ${what}. Esc stops.`) : null; },
    draw() {
      if (view.mode !== 'plan') return;
      const a = area();
      if (a && !(on && first)) frame(a, false);
      if (on && first && cur) { const b = fromCorners(first, cur); if (b[2] > b[0] && b[3] > b[1]) frame(b, true); }
    },
  };
}
