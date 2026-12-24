// Pin, as in Revit: a pinned building, ground floor zone, restricted area or note can still be selected
// and read, but it cannot be moved, reshaped or deleted until it is unpinned. PN pins, UP unpins, and a
// click on the pin unpins. Saved in the option as pinned: true on the thing itself.
import { zoneShape } from './model.js';
import { shapeOf } from './restrict.js';
import { dimLine } from './notes.js';

const INK = '#374151';
export const pinned = o => !!o?.pinned;
const say = s => `${s} is pinned. Unpin it first: UP, or click the pin.`;
const noteName = n => (n.type === 'dim' ? 'This dimension' : n.type === 'angle' ? 'This angle' : n.type === 'line' ? 'This reference line' : n.type === 'spot' ? 'This spot height' : 'This note');
const text = (o, free = []) => { const c = { ...o }; for (const k of ['pinned', ...free]) delete c[k]; return JSON.stringify(c); };
// What a pin holds of a building: its outlines and storeys. Its name, uses, clearance and zones stay free.
const shape = b => JSON.stringify(b.tiers.map(t => ({ ...t, use: 0, groundZones: 0 })));

// The first pinned thing that changed between two states of the option, as a message; null if none did.
// A zone or a dimension that follows its building when the building changes is not held back.
export function broken(was, now) {
  const tiers = new Map(now.buildings.flatMap(b => b.tiers.map(t => [t.id, t])));
  for (const b of was.buildings) {
    const n = now.buildings.find(x => x.id === b.id);
    if (b.pinned && (!n || (n.pinned && shape(n) !== shape(b)))) return say(b.name);
    for (const t of b.tiers) for (const z of t.groundZones || []) {
      const nt = tiers.get(t.id), nz = nt?.groundZones?.find(x => x.id === z.id);
      if (!z.pinned || !nt) continue; // gone with its building
      if (!nz || (nz.pinned && JSON.stringify(nt.outline) === JSON.stringify(t.outline) && text(nz, ['use', 'from', 'storeys']) !== text(z, ['use', 'from', 'storeys']))) return say('This ground floor zone');
    }
  }
  const areas = now.project.restricted || [];
  for (const r of was.project.restricted || []) {
    const n = areas.find(x => x.id === r.id);
    if (r.pinned && (!n || (n.pinned && text(n, ['name']) !== text(r, ['name'])))) return say(r.name);
  }
  const spaces = now.project.spaces || []; // the open spaces, the same
  for (const r of was.project.spaces || []) {
    const n = spaces.find(x => x.id === r.id);
    if (r.pinned && (!n || (n.pinned && text(n, ['name']) !== text(r, ['name'])))) return say(r.name);
  }
  const sites = now.project.sites || []; // the site boundaries: the name stays free
  for (const s of was.project.sites || []) {
    const n = sites.find(x => x.id === s.id);
    if (s.pinned && (!n || (n.pinned && JSON.stringify(n.points) !== JSON.stringify(s.points)))) return say(s.name);
  }
  const still = JSON.stringify(was.buildings) === JSON.stringify(now.buildings), notes = now.notes || [];
  for (const o of was.notes || []) {
    const n = notes.find(x => x.id === o.id);
    if (o.pinned && (!n || (n.pinned && (o.type === 'text' || o.type === 'spot' || still) && text(n) !== text(o)))) return say(noteName(o));
  }
  return null;
}

// ctx: { view, opt(), change(f), toast(s), notesShown() }
export function makePin(ctx) {
  const { view } = ctx;
  let spots = [], keys = '', keyT = 0; // pins on screen, for clicks: { x, y, o, name }; the last letters typed

  // Where each pinned thing shows its pin, on screen
  function where() {
    const o = ctx.opt(), plan = view.mode === 'plan', out = [];
    const corner = (p, z) => { const s = p.map(q => view.toScreen(q, z)); return s.reduce((m, q) => (q[0] - q[1] > m[0] - m[1] ? q : m)); }; // top right on screen
    for (const b of o.buildings) {
      if (b.pinned) {
        const l = view.tags.find(q => q.id === b.id && q.tier === b.tiers[0].id) || view.tags.find(q => q.id === b.id);
        const [x, y] = l ? [l.x - l.half - 13, plan && !b.tiers.find(t => t.id === l.tier)?.on ? l.y - 16 : l.y] : corner(b.tiers[0].outline.points, 0);
        out.push({ x, y, o: b, name: b.name });
      }
      if (plan) for (const t of b.tiers) if (!t.on) for (const z of t.groundZones || []) if (z.pinned) out.push({ ...xy(corner(zoneShape(t, z)), 12, -12), o: z, name: 'The zone' });
    }
    if (!plan) return out;
    for (const r of [...(o.project.restricted || []), ...(o.project.spaces || [])]) if (r.pinned) out.push({ ...xy(corner(shapeOf(r)), 12, -12), o: r, name: r.name });
    for (const s of o.project.sites || []) if (s.pinned) out.push({ ...xy(corner(s.points), 12, -12), o: s, name: s.name });
    if (ctx.notesShown()) for (const n of o.notes || []) if (n.pinned) {
      const p = n.type === 'text' || n.type === 'spot' ? n.p : n.type === 'angle' ? n.c : n.type === 'line' ? [(n.a[0] + n.b[0]) / 2, (n.a[1] + n.b[1]) / 2] : (({ A, B }) => [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2])(dimLine(n));
      out.push({ ...xy(view.toScreen(p), 0, n.type === 'text' ? -20 : -14), o: n, name: noteName(n) });
    }
    return out;
  }
  const xy = ([x, y], dx, dy) => ({ x: x + dx, y: y + dy });

  // A small grey push pin: a round head and its point
  function glyph(x, y, on) {
    const g = view.g;
    g.save();
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(x, y, 8, 0, 2 * Math.PI); g.fill();
    g.translate(x, y); g.rotate(Math.PI / 5);
    g.strokeStyle = g.fillStyle = on ? '#1d4ed8' : INK; g.lineWidth = 1.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 6.5); g.stroke();
    g.beginPath(); g.moveTo(-3.5, 0); g.lineTo(3.5, 0); g.stroke();
    g.beginPath(); g.arc(0, -3.2, 2.8, 0, 2 * Math.PI); g.fill();
    g.restore();
  }
  let hot = null;
  function draw() {
    spots = where();
    for (const s of spots) glyph(s.x, s.y, s.o === hot);
  }
  const at = m => spots.find(s => Math.hypot(s.x - m[0], s.y - m[1]) < 9) || null;

  // Pins or unpins a list of { o, name }; says what happened
  function set(list, on) {
    const todo = list.filter(t => pinned(t.o) !== on);
    if (!list.length) return ctx.toast(on ? 'Select what to pin first: a building, a zone, a restricted area, an open space or a note.' : 'Select what to unpin first.');
    if (!todo.length) return ctx.toast(list.length === 1 ? `${list[0].name} is ${on ? 'already' : 'not'} pinned.` : `They are ${on ? 'already' : 'not'} pinned.`);
    ctx.change(() => { for (const t of todo) { if (on) t.o.pinned = true; else delete t.o.pinned; } });
    const what = todo.length === 1 ? todo[0].name : `${todo.length} items`;
    ctx.toast(on ? `${what} pinned: ${todo.length === 1 ? 'it' : 'they'} cannot be moved or changed until unpinned (UP).` : `${what} unpinned.`);
  }

  return {
    draw, set, pinned, broken,
    lock: o => (pinned(o) ? say(o.name || noteName(o)) : null), // why this cannot change, or null
    // A click on a pin unpins it, as in Revit. True if it took the click.
    click(m) { const s = at(m); if (!s) return false; set([s], false); hot = null; return true; },
    hover(m) { const s = at(m)?.o || null; if (s !== hot) { hot = s; view.draw(); } return !!s; },
    // Two-letter shortcuts, as in Revit: PN pins, UP unpins. Returns 'pin', 'unpin' or null.
    key(k) {
      const now = performance.now();
      if (now - keyT > 1200) keys = '';
      keyT = now; keys = (keys + k).slice(-2);
      if (keys === 'pn') { keys = ''; return 'pin'; }
      if (keys === 'up') { keys = ''; return 'unpin'; }
      return null;
    },
    say,
  };
}
