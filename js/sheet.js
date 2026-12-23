// Sheet (Max, 16/12/2026): a paper frame from A4 to A0 laid over the plan at a chosen scale, with the KCA
// title block, a north arrow, a scale bar and, if wanted, the areas. It moves and turns over the plan, and
// Export PDF writes what is inside it as vectors at that exact scale, to print at 100 %.
// Kept in the option as opt.sheet; the project name, client and job number go in opt.project, so a new
// option keeps them. Paper lengths in millimetres, from the top left corner, y down.
import { PdfPage, textWidth } from './pdf.js';
import { figures, USES, activeDir } from './model.js';

export const SIZES = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] }; // landscape
export const SCALES = [100, 200, 250, 500, 1000, 1250, 2000, 2500, 5000];
export const STATUS = ['Preliminary', 'For information', 'For comment', 'For planning', 'Draft'];
const PX = 4; // plan "pixels" per paper millimetre, when the plan is drawn on the sheet: 1.5 px lines are 0.375 mm
const INK = '#111827', GREY = '#6b7280', ON = '#1d4ed8';
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const fin = v => typeof v === 'number' && Number.isFinite(v);
const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');

// A sheet read from a file, or null when it is not one
export function readSheet(s) {
  if (!s || typeof s !== 'object' || !SIZES[s.size] || (s.orient !== 'landscape' && s.orient !== 'portrait')) return null;
  if (!fin(s.scale) || s.scale < 1 || s.scale > 100000 || !Array.isArray(s.c) || s.c.length !== 2 || !s.c.every(v => fin(v) && Math.abs(v) < 1e9) || !fin(s.rot)) return null;
  return {
    size: s.size, orient: s.orient, scale: Math.round(s.scale), c: [s.c[0], s.c[1]], rot: ((s.rot % 360) + 540) % 360 - 180, table: s.table !== false,
    title: str(s.title), number: str(s.number, 40), rev: str(s.rev, 10), status: STATUS.includes(s.status) ? s.status : STATUS[0], drawn: str(s.drawn, 40), checked: str(s.checked, 40), date: str(s.date, 30),
  };
}
export const newSheet = (c = [0, 0], rot = 0) => ({ size: 'A3', orient: 'landscape', scale: 500, c, rot, table: true, title: 'Site plan', number: '', rev: '', status: STATUS[0], drawn: '', checked: '', date: '' });

// Where everything goes on the paper. rows: lines of the areas table (0: none)
export function layout(s, rows = 0) {
  const [a, b] = SIZES[s.size], W = s.orient === 'portrait' ? b : a, H = s.orient === 'portrait' ? a : b;
  const small = s.size === 'A4' || s.size === 'A3', k = small ? 0.75 : 1, m = small ? 7 : 10;
  const bw = 180 * k, tb = 70 * k, nb = 22 * k, th = rows ? rows * 5 * k + 3 * k : 0, bh = tb + nb + th;
  return { W, H, k, m, inner: [m, m, W - m, H - m], block: [W - m - bw, H - m - bh, W - m, H - m], bw, bh, tb, nb, th };
}
// A point of the paper in the plan (metres), and back
export function toWorld(s, L, [x, y]) {
  const k = s.scale / 1000, r = s.rot * Math.PI / 180, u = (x - L.W / 2) * k, v = (L.H / 2 - y) * k;
  return [s.c[0] + u * Math.cos(r) - v * Math.sin(r), s.c[1] + u * Math.sin(r) + v * Math.cos(r)];
}
export function toPaper(s, L, [X, Y]) {
  const k = s.scale / 1000, r = s.rot * Math.PI / 180, dx = X - s.c[0], dy = Y - s.c[1];
  return [L.W / 2 + (dx * Math.cos(r) + dy * Math.sin(r)) / k, L.H / 2 - (-dx * Math.sin(r) + dy * Math.cos(r)) / k];
}
// The largest scale of the list at which the points fit beside or above the title block, and the centre that puts them in the middle of that space
export function fitSheet(s, L, pts) {
  if (!pts.length) return null;
  const r = s.rot * Math.PI / 180, ex = [Math.cos(r), Math.sin(r)], ey = [-Math.sin(r), Math.cos(r)];
  const us = pts.map(p => p[0] * ex[0] + p[1] * ex[1]), vs = pts.map(p => p[0] * ey[0] + p[1] * ey[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), du = Math.max(u1 - u0, 1), dv = Math.max(v1 - v0, 1);
  const [x0, y0, x1, y1] = L.inner, gap = 4 * L.k;
  const spaces = [[x0, y0, x1 - L.bw - gap, y1], [x0, y0, x1, y1 - L.bh - gap]]; // beside the title block, or above it
  let best = null;
  for (const [a, b, c, d] of spaces) {
    if (c - a < 20 || d - b < 20) continue;
    const need = Math.max(du * 1000 / (c - a), dv * 1000 / (d - b)) * 1.06, scale = SCALES.find(q => q >= need) ?? Math.ceil(need / 1000) * 1000;
    if (!best || scale < best.scale) best = { scale, at: [(a + c) / 2, (b + d) / 2] };
  }
  if (!best) return null;
  const k = best.scale / 1000, ou = (best.at[0] - L.W / 2) * k, ov = (L.H / 2 - best.at[1]) * k, mu = (u0 + u1) / 2 - ou, mv = (v0 + v1) / 2 - ov;
  return { scale: best.scale, c: [mu * ex[0] + mv * ey[0], mu * ex[1] + mv * ey[1]] };
}
// A length for the scale bar, in metres, that is some 40 to 60 mm long on the paper
export function barLength(scale, k = 1) {
  const list = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  return [...list].reverse().find(m => m * 1000 / scale <= 60 * k) ?? 1;
}
// The areas, for the table on the sheet
export function areaRows(opt) {
  if (!opt.buildings.length) return null;
  const f = figures(opt.buildings, opt.project.rules), uses = USES.filter(u => f.byUse[u.id].gea > 0.5).map(u => ({ name: u.name, colour: u.colour, ...f.byUse[u.id], excluded: !!u.excluded }));
  return { uses, total: f.total, homes: f.homes };
}
const tableLines = t => (t ? t.uses.length + 3 : 0); // heading, uses, total, homes

// ---------- the frame, the title block, the north arrow, the scale bar and the areas, in paper millimetres ----------
export function fit(g, s, w) { // the words cut to a width
  if (g.measureText(s).width <= w) return s;
  while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s + '…';
}
export function write(g, s, x, y, size, o = {}) {
  g.font = `${o.bold ? 700 : 400} ${size}px Helvetica, Arial, sans-serif`;
  g.textAlign = o.align || 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = o.colour || INK;
  g.fillText(o.w ? fit(g, s, o.w) : s, x, y);
}
export function furniture(g, s, L, info) {
  const { k } = L, [x0, y0, x1, y1] = L.block, w = L.bw;
  g.save();
  g.setLineDash([]); g.lineCap = 'butt'; g.lineJoin = 'miter'; g.globalAlpha = 1;
  g.strokeStyle = INK; g.lineWidth = 0.5; g.strokeRect(L.inner[0], L.inner[1], L.inner[2] - L.inner[0], L.inner[3] - L.inner[1]);
  g.fillStyle = '#fff'; g.fillRect(x0, y0, w, y1 - y0);
  g.lineWidth = 0.25;
  const cell = (x, y, cw, h, label, value, o = {}) => {
    g.strokeStyle = INK; g.lineWidth = 0.25; g.strokeRect(x, y, cw, h);
    if (label) write(g, label, x + 1.5 * k, y + 3 * k, 2.1 * k, { colour: GREY });
    if (value) write(g, value, x + 1.5 * k, y + h - 2.2 * k, (o.size || 3) * k, { bold: o.bold, w: cw - 3 * k });
  };
  let y = y0;
  // the areas
  const t = info.table;
  if (t && L.th) {
    const rh = 5 * k, cols = [x0 + 1.5 * k, x0 + w * 0.62, x0 + w * 0.81, x0 + w - 1.5 * k], size = 2.3 * k;
    g.strokeRect(x0, y, w, L.th);
    let ry = y + 1.5 * k + rh;
    const line = (a, b, c, d, o = {}) => {
      write(g, a, cols[0] + (o.dot ? 4 * k : 0), ry - 1.5 * k, size, { bold: o.bold, colour: o.colour, w: cols[1] - cols[0] - 12 * k });
      for (const [i, v] of [b, c, d].entries()) write(g, v, i === 0 ? cols[1] : i === 1 ? cols[2] : cols[3], ry - 1.5 * k, size, { align: 'right', bold: o.bold, colour: o.colour });
      if (o.dot) { g.fillStyle = o.dot; g.fillRect(cols[0], ry - 4 * k, 2.6 * k, 2.6 * k); }
      if (o.rule) { g.strokeStyle = INK; g.lineWidth = 0.18; g.beginPath(); g.moveTo(x0 + 1.5 * k, ry - rh + 0.6 * k); g.lineTo(x0 + w - 1.5 * k, ry - rh + 0.6 * k); g.stroke(); }
      ry += rh;
    };
    line('Area by use (m²)', 'GEA', 'GIA', 'NIA', { colour: GREY });
    for (const u of t.uses) line(u.name + (u.excluded ? ' (not in total)' : ''), nf.format(u.gea), nf.format(u.gia), nf.format(u.nia), { dot: u.colour });
    line('Total', nf.format(t.total.gea), nf.format(t.total.gia), nf.format(t.total.nia), { bold: true, rule: true });
    line(`Homes at ${t.homes.map(h => nf.format(h.m2)).join(' / ')} m² NIA average`, '', '', t.homes.map(h => nf.format(Math.round(h.n))).join(' / '));
    y += L.th;
  }
  // scale bar and north arrow
  g.strokeStyle = INK; g.lineWidth = 0.25; g.strokeRect(x0, y, w, L.nb);
  const len = barLength(s.scale, k), lmm = len * 1000 / s.scale, bx = x0 + 5 * k, by = y + 9 * k, bh = 1.8 * k, n = len % 5 === 0 || len === 1 ? 5 : 4;
  write(g, 'Scale bar (metres)', bx, y + 4.5 * k, 1.9 * k, { colour: GREY });
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#fff' : INK; g.fillRect(bx + lmm * i / n, by, lmm / n, bh); }
  g.lineWidth = 0.2; g.strokeRect(bx, by, lmm, bh);
  const lab = v => nf.format(v) === String(v) ? nf.format(v) : String(Math.round(v * 10) / 10);
  for (const [i, v] of [[0, 0], [n / 2, len / 2], [n, len]]) if (Number.isInteger(i) || n % 2 === 0) write(g, lab(v), bx + lmm * i / n, by + bh + 3.4 * k, 2.2 * k, { align: 'center' });
  write(g, info.scale, bx + lmm + 6 * k, by + bh, 3 * k, { bold: true });
  const cx = x1 - 11 * k, cy = y + L.nb / 2, r = 7 * k, [nx, ny] = info.north, px = -ny, py = nx;
  g.lineWidth = 0.3; g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.stroke();
  g.beginPath(); g.moveTo(cx + nx * r * 0.85, cy + ny * r * 0.85); g.lineTo(cx + px * r * 0.3, cy + py * r * 0.3); g.lineTo(cx - nx * r * 0.6, cy - ny * r * 0.6); g.lineTo(cx - px * r * 0.3, cy - py * r * 0.3); g.closePath();
  g.fillStyle = INK; g.fill();
  g.save(); g.translate(cx + nx * (r + 2.6 * k), cy + ny * (r + 2.6 * k)); g.font = `700 ${2.6 * k}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; g.fillText('N', 0, 0); g.restore();
  y += L.nb;
  // the title block
  const row = (h, cells) => { let x = x0; for (const [share, label, value, o] of cells) { cell(x, y, w * share, h, label, value, o); x += w * share; } y += h; };
  g.strokeRect(x0, y, w, 14 * k);
  write(g, 'KCA', x0 + 3 * k, y + 10.5 * k, 8 * k, { bold: true });
  write(g, 'Massing study', x1 - 3 * k, y + 6 * k, 2.6 * k, { align: 'right', colour: GREY });
  write(g, 'KCA Massing Tool', x1 - 3 * k, y + 10 * k, 1.9 * k, { align: 'right', colour: GREY });
  y += 14 * k;
  row(10 * k, [[0.6, 'Project', info.project], [0.4, 'Client', info.client]]);
  row(12 * k, [[1, 'Drawing title', info.title, { bold: true, size: 4 }]]);
  row(9 * k, [[0.4, 'Option', info.option], [0.3, 'Scale', info.scale], [0.3, 'Date', info.date]]);
  row(9 * k, [[0.4, 'Status', info.status], [0.3, 'Drawn', info.drawn], [0.3, 'Checked', info.checked]]);
  row(10 * k, [[0.3, 'Job no.', info.job, { bold: true, size: 3.4 }], [0.5, 'Drawing no.', info.number, { bold: true, size: 3.4 }], [0.2, 'Revision', info.rev, { bold: true, size: 3.4 }]]);
  g.strokeRect(x0, y, w, 6 * k);
  write(g, 'Early-stage massing study. Areas are estimates. Check all dimensions before use.', x0 + 1.5 * k, y + 4 * k, 1.8 * k, { colour: GREY, w: w - 3 * k });
  g.restore();
}

// ---------- on screen, and the PDF ----------
export function makeSheet(ctx) {
  const { view } = ctx, ov = view.ov;
  let shown = false, drag = null, hot = false, shownKey = '';
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const opt = () => ctx.opt();
  const sheet = () => readSheet(opt().sheet);
  const lay = s => layout(s, s.table ? tableLines(areaRows(opt())) : 0);

  // ---------- the bar ----------
  const opts = (list, label = v => v) => list.map(v => el('option', { value: String(v), textContent: label(v) }));
  const size = el('select', { title: 'Paper size' }, ...opts(Object.keys(SIZES)));
  const orient = el('select', { title: 'Orientation' }, ...opts(['landscape', 'portrait'], v => v[0].toUpperCase() + v.slice(1)));
  const scale = el('select', { title: 'Scale of the plan on the paper' }, ...opts(SCALES, v => '1:' + nf.format(v)));
  const rot = el('input', { type: 'number', step: 'any', min: -180, max: 180, title: 'How far the sheet is turned, anticlockwise from east', className: 'shrot' });
  const table = el('input', { type: 'checkbox' });
  const btn = (text, title, f, cls = '') => { const b = el('button', { type: 'button', textContent: text, title, className: cls }); b.onclick = f; return b; };
  const bar = el('div', { id: 'sheetbar', hidden: true },
    el('b', { textContent: 'Sheet' }), size, orient, el('label', {}, 'Scale ', scale), el('label', {}, 'Angle ', rot, ' °'),
    btn('Main direction', 'Turn the sheet to the design direction picked beside Ortho', () => set(s => { s.rot = mainTurn(); })),
    btn('Fit', 'Centre the sheet on the buildings at the largest scale that fits', () => set(s => { refit(s); })),
    el('label', { title: 'Areas by use and homes, above the title block' }, table, ' Areas'),
    btn('Title block…', 'Project, drawing title, number, revision and who drew it', () => openTitles()),
    btn('Shadow study', 'A PDF of nine plans of this sheet with the shadows on the ground: 21 March, 21 June and 21 December at 09:00, 12:00 and 15:00', () => exportStudy()),
    btn('Export PDF', 'A vector PDF of the sheet at its scale; print it at 100 % (actual size)', () => exportPdf(), 'main'),
    btn('×', 'Close the sheet', () => show(false), 'x'));
  ctx.stage.append(bar);
  size.onchange = () => set(s => { s.size = size.value; });
  orient.onchange = () => set(s => { s.orient = orient.value; });
  scale.onchange = () => set(s => { s.scale = Number(scale.value); });
  rot.onchange = () => { const v = Number(rot.value); if (rot.value.trim() && fin(v)) set(s => { s.rot = v; }); else fill(); };
  table.onchange = () => set(s => { s.table = table.checked; });
  function fill() {
    const s = sheet();
    if (!s) return;
    if (![...scale.options].some(o => Number(o.value) === s.scale)) scale.append(...opts([s.scale], v => '1:' + nf.format(v)));
    size.value = s.size; orient.value = s.orient; scale.value = String(s.scale); table.checked = s.table;
    if (document.activeElement !== rot) rot.value = String(Math.round(s.rot * 1000) / 1000);
  }
  // A change to the sheet, as one step of undo
  function set(f) { ctx.change(() => { const s = sheet() || newSheet(here(), mainTurn()); f(s); opt().sheet = s; }); fill(); view.draw(); }
  const mainTurn = () => { let a = activeDir(opt().project).a % 180; if (a > 90) a -= 180; if (a <= -90) a += 180; return a; };
  const here = () => [...view.c];
  function refit(s) {
    const pts = opt().buildings.flatMap(b => b.tiers.flatMap(t => t.outline.points)), site = (opt().project.sites || []).flatMap(q => q.points);
    const r = fitSheet(s, layout(s, s.table ? tableLines(areaRows(opt())) : 0), pts.length ? pts : site.length ? site : ctx.underlayPoints());
    if (r) { s.scale = r.scale; s.c = r.c; } else s.c = here();
  }

  // ---------- title block ----------
  const field = (label, input) => el('label', {}, label, input);
  const t = {
    project: el('input', { maxLength: 120 }), client: el('input', { maxLength: 120 }), job: el('input', { maxLength: 40 }),
    title: el('input', { maxLength: 120 }), number: el('input', { maxLength: 40 }), rev: el('input', { maxLength: 10 }),
    status: el('select', {}, ...opts(STATUS)), drawn: el('input', { maxLength: 40 }), checked: el('input', { maxLength: 40 }), date: el('input', { maxLength: 30, placeholder: 'Today, when exported' }),
  };
  const dlg = el('dialog', { id: 'dsheet' }, el('form', { method: 'dialog' },
    el('h2', { textContent: 'Title block' }),
    el('fieldset', {}, el('legend', { textContent: 'Project, for every option' }), field('Project', t.project), field('Client', t.client), field('Job number', t.job)),
    el('fieldset', {}, el('legend', { textContent: 'This drawing' }), field('Drawing title', t.title), field('Drawing number', t.number), field('Revision', t.rev), field('Status', t.status),
      field('Drawn by', t.drawn), field('Checked by', t.checked), field('Date', t.date)),
    el('p', { className: 'note', textContent: 'The option name and the scale are filled in by the tool.' }),
    el('menu', {}, el('button', { value: '', textContent: 'Cancel' }), el('button', { value: 'ok', className: 'main', textContent: 'Apply' }))));
  document.body.append(dlg);
  function openTitles() {
    const s = sheet() || newSheet(), p = opt().project;
    t.project.value = str(p.name); t.client.value = str(p.client); t.job.value = str(p.job);
    for (const k of ['title', 'number', 'rev', 'status', 'drawn', 'checked', 'date']) t[k].value = s[k];
    dlg.returnValue = ''; dlg.showModal();
  }
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    set(s => {
      const p = opt().project;
      p.name = t.project.value.trim(); p.client = t.client.value.trim(); p.job = t.job.value.trim();
      for (const k of ['title', 'number', 'rev', 'drawn', 'checked', 'date']) s[k] = t[k].value.trim();
      s.status = t.status.value;
    });
  };
  function info(s) {
    const o = opt(), r = s.rot * Math.PI / 180;
    return {
      project: str(o.project.name), client: str(o.project.client), job: str(o.project.job), option: o.name, title: s.title, number: s.number, rev: s.rev, status: s.status,
      drawn: s.drawn, checked: s.checked, date: s.date || new Date().toLocaleDateString('en-GB'), scale: `1:${nf.format(s.scale)} @ ${s.size}`,
      north: [Math.sin(r), -Math.cos(r)], // grid north, up the drawing, on the paper
      table: s.table ? areaRows(o) : null,
    };
  }

  // ---------- on screen ----------
  function draw() {
    const on = shown && view.mode === 'plan';
    bar.hidden = !on;
    if (!on) return;
    const s = sheet();
    if (!s) return;
    const key = JSON.stringify(s);
    if (key !== shownKey) { shownKey = key; fill(); } // undo, redo or another option
    const L = lay(s), g = view.g, S = (x, y) => view.toScreen(toWorld(s, L, [x, y])), o = S(0, 0), ex = S(1, 0), ey = S(0, 1);
    const p = [S(0, 0), S(L.W, 0), S(L.W, L.H), S(0, L.H)];
    g.save();
    g.beginPath(); g.rect(-10, -10, view.w + 20, view.h + 20); p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath();
    g.fillStyle = 'rgba(55,65,81,.16)'; g.fill('evenodd');
    g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath();
    g.setLineDash([]); g.strokeStyle = hot || drag ? ON : '#374151'; g.lineWidth = hot || drag ? 3 : 1.5; g.stroke();
    g.transform(ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]);
    furniture(g, s, L, info(s));
    if (hot === 'block' || drag) { const [a, b, c, d] = L.block; g.strokeStyle = ON; g.lineWidth = 3 / (view.s * s.scale / 1000); g.strokeRect(a, b, c - a, d - b); }
    g.restore();
  }
  // What of the sheet is at a point on screen: its edge or its title block, which drag it
  function hit(m) {
    const s = shown && view.mode === 'plan' && sheet();
    if (!s) return null;
    const L = lay(s), [x, y] = toPaper(s, L, view.toWorld(...m)), px = view.s * s.scale / 1000, band = 7 / px; // pixels per paper millimetre
    const [a, b, c, d] = L.block;
    if (x >= a && x <= c && y >= b && y <= d) return 'block';
    const inX = x > -band && x < L.W + band, inY = y > -band && y < L.H + band;
    if ((inY && (Math.abs(x) < band || Math.abs(x - L.W) < band)) || (inX && (Math.abs(y) < band || Math.abs(y - L.H) < band))) return 'edge';
    return null;
  }
  const pos = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  // Before the plan's own handlers: a drag on the edge or the title block moves the sheet
  ov.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !ctx.idle() || e.shiftKey || e.ctrlKey || e.metaKey) return;
    const m = pos(e), h = hit(m);
    if (!h) return;
    e.stopImmediatePropagation(); e.preventDefault();
    ov.setPointerCapture(e.pointerId);
    drag = { w: view.toWorld(...m), c: [...sheet().c], before: ctx.snap() };
    view.draw();
  }, { capture: true });
  ov.addEventListener('pointermove', e => {
    const m = pos(e);
    if (drag) {
      e.stopImmediatePropagation();
      const w = view.toWorld(...m), s = opt().sheet;
      s.c = [drag.c[0] + w[0] - drag.w[0], drag.c[1] + w[1] - drag.w[1]];
      return view.draw();
    }
    if (e.buttons || !ctx.idle()) return;
    const h = hit(m);
    if (h !== hot) { hot = h; view.draw(); }
    if (h) { e.stopImmediatePropagation(); ov.className = 'grab'; ctx.say('Drag the edge or the title block to move the sheet. Set its size, scale and angle in the bar below.'); }
  }, { capture: true });
  const end = e => {
    if (!drag) return;
    e.stopImmediatePropagation();
    const before = drag.before; drag = null;
    ctx.commit(before); fill(); view.draw();
  };
  ov.addEventListener('pointerup', end, { capture: true });
  ov.addEventListener('pointercancel', end, { capture: true });

  function show(on) {
    shown = on;
    ctx.button.setAttribute('aria-pressed', String(on));
    if (on) {
      if (view.mode !== 'plan') ctx.plan();
      if (!sheet()) set(s => { s.rot = Math.round(view.rot * 180 / Math.PI * 1000) / 1000; refit(s); });
      fill();
      const s = sheet(), L = lay(s), ps = [[0, 0], [L.W, 0], [L.W, L.H], [0, L.H]].map(p => toWorld(s, L, p)), qs = ps.map(p => view.toScreen(p));
      if (qs.some(q => q[0] < 0 || q[1] < 0 || q[0] > view.w || q[1] > view.h) || L.W * view.s * s.scale / 1000 < 60) { // not all in sight, or too small to see: show all of it
        const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]);
        view.fit([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
    }
    hot = false; view.draw();
  }
  ctx.button.onclick = () => show(!shown);

  // ---------- the PDF ----------
  // The plan as it is drawn in Plan, without the selection, the snaps or the cursor, on the paper at the sheet's scale
  function plan(page, s, L, paper = ctx.paper) {
    const v = view, keys = ['g', 's', 'c', 'rot', 'w', 'h', 'sel', 'also', 'tier', 'whole', 'part', 'hot', 'ghost', 'path', 'spin', 'guide', 'squares', 'snap', 'par', 'draft', 'marquee', 'zoneEdit', 'uses', 'labels', 'tags'], keep = {};
    for (const k of keys) keep[k] = v[k];
    Object.assign(v, { g: page, s: PX * 1000 / s.scale, c: [...s.c], rot: s.rot * Math.PI / 180, w: L.W * PX, h: L.H * PX, sel: null, also: [], tier: null, whole: false, part: null, hot: -1, ghost: null, path: null, spin: null, guide: null, squares: [], snap: null, par: null, draft: null, marquee: null, zoneEdit: null, uses: null, labels: [], tags: [] });
    try {
      underlay(page);
      v.texts(); v.under?.();
      v.findHits(); v.auras2d();
      for (const b of v.buildings) v.building(b);
      v.clashes();
      for (const b of v.buildings) v.names(b);
      v.gaps();
      paper(); // site boundary, restricted areas, annotations
    } finally { Object.assign(v, keep); v.draw(); }
  }
  function underlay(g) {
    const v = view, W = v.w, H = v.h;
    g.save(); v.crop?.clip2d(g); // the model extent
    for (const u of ctx.underlays()) {
      if (!u.on) continue;
      const groups = new Map(), s = u.segs;
      for (let i = 0; i < u.segLayer.length; i++) {
        if (!u.layers[u.segLayer[i]].on) continue;
        const a = v.toScreen([s[i * 4], s[i * 4 + 1]]), b = v.toScreen([s[i * 4 + 2], s[i * 4 + 3]]);
        if (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > W || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > H) continue;
        const c = u.own ? '#' + u.segColour[i].toString(16).padStart(6, '0') : u.colour;
        let l = groups.get(c); if (!l) groups.set(c, l = []); l.push(a, b);
      }
      g.lineWidth = 0.6; g.setLineDash([]); g.globalAlpha = 1;
      for (const [c, l] of groups) {
        g.beginPath();
        for (let i = 0; i < l.length; i += 2) { g.moveTo(...l[i]); g.lineTo(...l[i + 1]); }
        g.strokeStyle = c === '#ffffff' ? '#000000' : c; g.stroke(); // white in CAD prints black
      }
    }
    g.restore();
  }
  async function exportPdf() {
    if (view.mode !== 'plan') ctx.plan();
    const s = sheet();
    if (!s) return;
    ctx.drop();
    const L = lay(s), page = new PdfPage(L.W, L.H), [x0, y0, x1, y1] = L.inner;
    page.save(); page.beginPath(); page.rect(x0, y0, x1 - x0, y1 - y0); page.clip(); page.beginPath();
    page.transform(1 / PX, 0, 0, 1 / PX, 0, 0);
    plan(page, s, L);
    page.restore();
    furniture(page, s, L, info(s));
    const o = opt(), name = `${(o.name || 'Option').replace(/[\\/:*?"<>|]/g, '-').trim()} - ${s.title.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Sheet'} - ${s.size} 1-${s.scale}.pdf`;
    await save(page, name, `${o.name} - ${s.title || 'Sheet'}`, s, s.scale);
  }
  // Shadow study: the area of the sheet, nine times smaller, with the shadows on the ground at three times
  // of three days. The usual set for a planning report in London; the clock is local (GMT, or BST in June).
  async function exportStudy() {
    if (view.mode !== 'plan') ctx.plan();
    const s = sheet();
    if (!s) return;
    if (!ctx.sunAt(3, 21, 12)) return ctx.toast('Set the project location in Settings first: the sun needs to know where the site is.', 6000);
    ctx.drop();
    const L = layout(s, 0), page = new PdfPage(L.W, L.H), [x0, y0, x1, y1] = L.inner, gap = 4 * L.k;
    const beside = [x0, y0, L.block[0] - gap, y1], above = [x0, y0, x1, L.block[1] - gap], ar = r => (r[2] - r[0]) * (r[3] - r[1]);
    const A = ar(beside) >= ar(above) ? beside : above, cw = (A[2] - A[0]) / 3, ch = (A[3] - A[1] - 8 * L.k) / 3, cap = 5 * L.k;
    const need = s.scale * Math.max((A[2] - A[0]) / cw, (A[3] - A[1]) / (ch - cap)), cs = SCALES.find(v => v >= need * 0.999) ?? Math.ceil(need / 1000) * 1000;
    const c = toWorld(s, L, [(A[0] + A[2]) / 2, (A[1] + A[3]) / 2]), days = [[3, 21, 'March'], [6, 21, 'June'], [12, 21, 'December']], times = [9, 12, 15];
    let loc = null;
    days.forEach(([m, d, month], r) => times.forEach((h, k) => {
      const sun = ctx.sunAt(m, d, h), bx = A[0] + k * cw, by = A[1] + r * ch, w = cw - 2 * L.k, hh = ch - cap - 2 * L.k; loc = sun.loc;
      page.save(); page.beginPath(); page.rect(bx, by + cap, w, hh); page.clip(); page.beginPath();
      page.transform(1 / PX, 0, 0, 1 / PX, bx, by + cap);
      view.studySun = sun.alt > 0 ? sun.vec : null; view.study = true;
      try { plan(page, { ...s, scale: cs, c }, { W: w, H: hh }); } finally { delete view.studySun; delete view.study; view.draw(); }
      page.restore();
      page.strokeStyle = INK; page.lineWidth = 0.25; page.strokeRect(bx, by + cap, w, hh);
      write(page, `${d} ${month}, ${String(h).padStart(2, '0')}:00 ${sun.zone}`, bx, by + cap - 1.4 * L.k, 3 * L.k, { bold: true });
      write(page, sun.alt > 0 ? `Sun ${Math.round(sun.alt)}° high` : 'Sun down', bx + w, by + cap - 1.4 * L.k, 2.2 * L.k, { align: 'right', colour: GREY });
    }));
    write(page, `Shadows on the ground of the buildings drawn and the context buildings, local clock, at ${loc.lat.toFixed(3)}°, ${loc.lon.toFixed(3)}°. Context heights are estimates until checked. Shade on roofs and facades is not shown.`, A[0], A[3] - 1 * L.k, 2 * L.k, { colour: GREY, w: A[2] - A[0] });
    const t = { ...s, scale: cs, table: false };
    furniture(page, t, L, { ...info(t), title: 'Shadow study', table: null });
    const o = opt(), name = `${(o.name || 'Option').replace(/[\\/:*?"<>|]/g, '-').trim()} - Shadow study - ${s.size}.pdf`;
    await save(page, name, `${o.name} - Shadow study`, s, cs);
  }
  async function save(page, name, title, s, scale) {
    let bytes;
    try { bytes = await page.bytes(title); } catch (e) { return ctx.toast(`The PDF could not be made: ${e.message}`, 8000); }
    try {
      if (window.showSaveFilePicker) {
        const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
        const w = await h.createWritable(); await w.write(bytes); await w.close();
        ctx.toast(`Saved ${h.name}. Print it at 100 % (actual size) on ${s.size} for 1:${nf.format(scale)}.`, 7000);
      } else {
        const a = el('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), download: name });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        ctx.toast(`Saved to your downloads folder. Print it at 100 % (actual size) on ${s.size} for 1:${nf.format(scale)}.`, 7000);
      }
    } catch (e) { if (e.name !== 'AbortError') ctx.toast(`Not saved: ${e.message}`, 8000); }
  }

  return { draw, plan, refresh: fill, get shown() { return shown; }, show, textWidth };
}
