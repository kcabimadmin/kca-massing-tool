// Building library (phase 0; Max, 15/12/2026): building types to place with one click, each showing its
// footprint and homes. Four samples come with the tool; the team adds its own from any building drawn, kept
// in the browser and shared as a library file (Export / Import), so no one needs Claude to add one.
// In phase 1 the library can move into the project file.
//   type     - id, name, building: { tiers, clearance? } as in the option file, centred on 0, 0 (metres)
//   library  - { format: 'kca-massing-library', version: 1, types: [...] }, only the team's own types
import { area, bounds } from './geom.js';
import * as M from './model.js';

export const FORMAT = 'kca-massing-library';
export const VERSION = 1;
const KEY = 'kca-massing-library';
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const num = v => nf.format(Math.round(v));
const r3 = v => Math.round(v * 1000) / 1000; // to the millimetre

const allPoints = b => b.tiers.flatMap(t => t.outline.points);
const mapPoints = (b, f) => {
  for (const t of b.tiers) {
    t.outline.points = t.outline.points.map(f);
    for (const z of t.groundZones || []) if (z.type === 'drawn') z.points = z.points.map(f);
  }
  return b;
};
// ---------- the samples ----------
const box = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const ell = (w, h, d) => [[0, 0], [w, 0], [w, d], [d, d], [d, h], [0, h]]; // an L: w by h, wings d wide
const gon = (n, side) => { const r = side / 2 / Math.sin(Math.PI / n); return Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + i * 2 * Math.PI / n; return [r * Math.cos(a), r * Math.sin(a)]; }); };
const sample = (id, name, points, storeys = 6, use = 'residential') =>
  ({ id, name, sample: true, building: centred({ tiers: [{ id: 't1', on: null, outline: { type: 'drawn', points }, storeys, use, floorHeights: null, groundZones: [] }] }) });
export const SAMPLES = [
  sample('s-square', 'Square 20 × 20 m', box(20, 20)),
  sample('s-rect', 'Rectangle 40 × 15 m', box(40, 15)),
  sample('s-ell', 'L 30 × 30 m, 12 m wings', ell(30, 30, 12)),
  sample('s-penta', 'Pentagon, 15 m sides', gon(5, 15)),
];

// ---------- geometry, kept apart so it can be tested ----------
// A building as a type: only tiers and clearance, centred on 0, 0, to the millimetre
export function centred(src) {
  const b = { tiers: structuredClone(src.tiers), ...(src.clearance ? { clearance: { ...src.clearance } } : {}) }, q = bounds(allPoints(b));
  const c = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
  return mapPoints(b, ([x, y]) => [r3(x - c[0]), r3(y - c[1])]);
}
// The outlines of a type turned by angle (radians) and moved to at, as the building would stand
export function shapes(type, at, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return mapPoints({ tiers: structuredClone(type.building.tiers) }, ([x, y]) => [r3(at[0] + x * c - y * s), r3(at[1] + x * s + y * c)]);
}
// A new building of this type in the option: its own ids and the next free name
export function placed(opt, type, at, angle) {
  const b = shapes(type, at, angle);
  return M.copyBuilding(opt, { id: '', name: '', base: 0, ...structuredClone(type.building), tiers: b.tiers }, 0, 0);
}
// Footprint and homes of a type under the rules of the option
export function typeFigures(type, rules) {
  const f = M.figures([{ tiers: type.building.tiers }], rules);
  return { footprint: f.footprint, gea: f.total.gea, homes: f.homes, storeys: M.storeysOf({ tiers: type.building.tiers }) };
}
// A type from a building drawn
export function typeFrom(b, name) {
  return { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.trim().slice(0, 80), building: centred(b) };
}
// Checks a type the way an option file is checked; null if it cannot be read
function readType(x) {
  if (typeof x?.id !== 'string' || !x.id || typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80 || !Array.isArray(x.building?.tiers)) return null;
  const o = M.newOption();
  o.buildings = [{ id: 'b', name: 'b', base: 0, ...x.building }];
  try { M.readOption(JSON.stringify(o)); } catch { return null; }
  if (M.stackError(o.buildings[0])) return null;
  return { id: x.id, name: x.name.trim(), building: centred(x.building) };
}
// Reads a library file; throws a message the designer can understand. What cannot be read is left out.
export function readLibrary(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('This is not a library file.'); }
  if (o?.format !== FORMAT || !Array.isArray(o.types)) throw new Error('This is not a building library from the massing tool.');
  if (o.version !== VERSION) throw new Error('This library was saved by a newer version of the tool. Reload the page and try again.');
  const all = o.types.map(readType), types = all.filter(Boolean);
  return { types, skipped: all.length - types.length };
}
export const writeLibrary = types => JSON.stringify({ format: FORMAT, version: VERSION, types: types.map(t => ({ id: t.id, name: t.name, building: t.building })) }, null, 1);

// ---------- the dialog and placing ----------
// ctx: { view, opt(), rules(), axis() (radians), selected() (one building or null), add(b), plan(), done(id), toast(s), hint(), button }
export function makeTypes(ctx) {
  const { view } = ctx;
  let own = [], placing = null, at = null, last = null, swallow = false;
  try { own = readLibrary(localStorage.getItem(KEY) || '').types; } catch { own = []; }
  const keep = () => { try { localStorage.setItem(KEY, writeLibrary(own)); } catch { ctx.toast('This browser could not keep the library. Export it to keep a copy.'); } };
  const all = () => [...SAMPLES, ...own];
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  // The dialog, made here so it stays in this file
  const name = el('input', { id: 'libname', maxLength: 80, autocomplete: 'off', placeholder: 'Name, such as Tower 25 × 25 m' });
  const addBtn = el('button', { type: 'button', textContent: 'Add to library' });
  const cards = el('div', { className: 'cards' });
  const file = el('input', { type: 'file', accept: '.json', hidden: true });
  const imp = el('button', { type: 'button', textContent: 'Import library' }), exp = el('button', { type: 'button', textContent: 'Export library' });
  const fromSel = el('p', { className: 'note' });
  const dlg = el('dialog', { id: 'dlib' }, el('form', { method: 'dialog' },
    el('h2', { textContent: 'Building library' }),
    el('p', { textContent: 'Click a type, then click in plan to place it. Space turns it 90°; Esc finishes. Homes use the rules in Settings.' }),
    cards,
    el('fieldset', {}, el('legend', { textContent: 'Add your own' }), fromSel, el('div', { className: 'libadd' }, name, addBtn)),
    el('p', { className: 'note', textContent: 'Your types are kept in this browser. Export the library to share it with the team or keep a copy; Import adds the types of a library file.' }),
    el('menu', {}, imp, exp, el('span', { className: 'fill' }), el('button', { className: 'main', textContent: 'Close' }))), file);
  document.body.append(dlg);

  function thumb(t) {
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), q = bounds(allPoints(t.building)), m = Math.max(q[2] - q[0], q[3] - q[1]) * 0.08 || 1;
    s.setAttribute('viewBox', `${q[0] - m} ${-q[3] - m} ${q[2] - q[0] + 2 * m} ${q[3] - q[1] + 2 * m}`);
    s.setAttribute('aria-hidden', 'true');
    for (const tier of t.building.tiers) {
      const p = document.createElementNS(ns, 'polygon');
      p.setAttribute('points', tier.outline.points.map(([x, y]) => `${x},${-y}`).join(' '));
      p.setAttribute('fill', M.useOf(tier.use).colour); p.setAttribute('fill-opacity', tier.on ? '0.55' : '0.3');
      p.setAttribute('stroke', '#111827'); p.setAttribute('stroke-width', '1.2'); p.setAttribute('vector-effect', 'non-scaling-stroke');
      s.append(p);
    }
    return s;
  }
  function render() {
    const rules = ctx.rules();
    cards.replaceChildren(...all().map(t => {
      const f = typeFigures(t, rules), uses = [...new Set(t.building.tiers.map(x => M.useOf(x.use).name))].join(', ');
      const card = el('button', { type: 'button', className: 'card', title: `Place ${t.name}` }, thumb(t), el('b', { textContent: t.name }),
        el('span', { textContent: `Footprint ${num(f.footprint)} m²` }),
        el('span', { textContent: `${f.storeys} storeys · ${uses}` }),
        el('span', { className: 'hm', textContent: f.homes.map(h => `${num(h.n)} homes at ${h.m2} m²`).join(' · ') }));
      card.onclick = () => start(t);
      if (t.sample) return el('div', { className: 'slot' }, card, el('small', { textContent: 'Example' }));
      const del = el('button', { type: 'button', className: 'del', textContent: '×', title: `Remove ${t.name} from the library` });
      del.onclick = () => { if (confirm(`Remove ${t.name} from the library in this browser?`)) { own = own.filter(x => x !== t); keep(); render(); } };
      return el('div', { className: 'slot' }, card, del);
    }));
    const b = ctx.selected();
    fromSel.textContent = b ? `Adds ${b.name} as it is: its volumes, storeys, uses and ground floor zones.` : 'Select a building in plan first, then come back here to add it.';
    name.disabled = addBtn.disabled = !b;
  }
  addBtn.onclick = () => {
    const b = ctx.selected();
    if (!b) return;
    if (!name.value.trim()) { name.focus(); return ctx.toast('Give the type a name first.'); }
    own.push(typeFrom(b, name.value)); keep(); name.value = ''; render();
    ctx.toast('Added to the library in this browser. Export the library to share it.');
  };
  exp.onclick = async () => {
    if (!own.length) return ctx.toast('There are no types of your own to export yet. The examples come with the tool.');
    const data = writeLibrary(own);
    try {
      if (window.showSaveFilePicker) {
        const h = await showSaveFilePicker({ suggestedName: 'KCA building library.json', types: [{ description: 'Building library', accept: { 'application/json': ['.json'] } }] });
        const w = await h.createWritable(); await w.write(data); await w.close();
        ctx.toast(`Library saved to ${h.name}.`);
      } else {
        const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: 'KCA building library.json' });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        ctx.toast('Library saved to your downloads folder.');
      }
    } catch (e) { if (e.name !== 'AbortError') ctx.toast(`Not saved: ${e.message}`, 9000); }
  };
  imp.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    try {
      const { types, skipped } = readLibrary(await f.text());
      for (const t of types) { const i = own.findIndex(x => x.id === t.id); if (i >= 0) own[i] = t; else own.push(t); }
      keep(); render();
      ctx.toast(`${types.length} type${types.length === 1 ? '' : 's'} added from ${f.name}.${skipped ? ` ${skipped} could not be read.` : ''}`);
    } catch (e) { ctx.toast(e.message, 9000); }
  };

  // ---------- placing ----------
  function start(t) {
    dlg.close();
    ctx.plan(); // plan view, select tool, nothing selected
    placing = { type: t, angle: ctx.axis() }; at = null; last = null;
    view.ov.classList.add('draw'); ctx.button?.setAttribute('aria-pressed', 'true');
    const empty = document.getElementById('empty'); if (empty) empty.hidden = true; // the prompt of an empty option would take the clicks
    ctx.hint(); view.draw();
  }
  function stop(select = false) {
    if (!placing) return false;
    placing = null; at = null; view.ov.classList.remove('draw'); ctx.button?.setAttribute('aria-pressed', 'false');
    const id = last; last = null;
    if (select) ctx.done(id); else { ctx.hint(); view.draw(); }
    return true;
  }
  const rel = e => { const r = view.ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onStage = e => placing && e.target === view.ov && view.mode === 'plan';
  addEventListener('pointermove', e => { if (onStage(e)) { at = view.toWorld(...rel(e)); view.draw(); } }, { capture: true, passive: true });
  view.ov.addEventListener('pointerleave', () => { if (placing) { at = null; view.draw(); } });
  addEventListener('pointerdown', e => {
    if (!onStage(e) || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault(); swallow = true;
    at = view.toWorld(...rel(e));
    const b = placed(ctx.opt(), placing.type, at, placing.angle);
    ctx.add(b); last = b.id; view.draw();
  }, { capture: true });
  addEventListener('pointerup', e => { if (swallow && e.button === 0) { swallow = false; e.stopPropagation(); } }, { capture: true });
  addEventListener('dblclick', e => { if (placing && e.target === view.ov) e.stopPropagation(); }, { capture: true });
  addEventListener('keydown', e => {
    if (!placing || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); placing.angle += Math.PI / 2; return view.draw(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(true); }
  }, { capture: true });

  function draw() {
    if (!placing || !at || view.mode !== 'plan') return;
    const g = view.g, b = shapes(placing.type, at, placing.angle), clash = M.overlaps([...ctx.opt().buildings, { id: '', name: '', tiers: b.tiers }]).some(x => x.b.id === '');
    g.save(); g.setLineDash([6, 4]); g.lineWidth = 1.5;
    for (const t of b.tiers) {
      g.beginPath(); t.outline.points.forEach((q, i) => { const [x, y] = view.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
      g.fillStyle = clash ? 'rgba(220,38,38,.18)' : M.useOf(t.use).colour + '33'; g.fill();
      g.strokeStyle = clash ? '#dc2626' : '#111827'; g.stroke();
    }
    const [x, y] = view.toScreen(at), f = typeFigures(placing.type, ctx.rules());
    g.setLineDash([]); g.font = '12px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#111827';
    g.fillText(placing.type.name, x, y - 4);
    g.fillStyle = '#4b5563'; g.fillText(`${num(f.footprint)} m² · ${num(f.homes[0].n)} homes`, x, y + 12);
    g.restore();
  }
  function hint() {
    if (!placing) return null;
    return `Click to place ${placing.type.name}; it stays on for the next one. Space turns it 90°. Esc finishes and selects the last one.`;
  }
  return {
    open() { if (placing) stop(); render(); dlg.showModal(); },
    stop: () => stop(false), draw, hint, get placing() { return !!placing; },
  };
}
