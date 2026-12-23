// The menus of the Model and Sketch views, and the frame of Export PNG: for the 3D bar (main.js) and for the pages that
// are exported to turn the Model and the Sketch in a browser (pageview.js), so both always have the same.
import { WOODS, PNG_SIZES, FRAMES, frameOf, frameRect } from './mview.js';
import { TREES } from './mtree.js';

const pct = v => (+v ? `${Math.round(v * 100)} %` : 'none'), px = v => (+v ? `${v} px` : 'none');

// $: an element by its id. Returns what opens and closes the two menus
export function makeLooks($, mview, skview) {
  const skbox = show => { $('skbox').hidden = !show; $('skset').setAttribute('aria-expanded', show); if (show) $('sk-png').value = mview.pngSize; };
  for (const k of ['line', 'hand']) { const e = $('sk-' + k), v = () => { $(`sk-${k}v`).textContent = pct(e.value); }; e.value = skview.choices[k]; v(); e.oninput = () => { skview.choose(k, e.value); v(); }; }
  for (const k of ['colours', 'green', 'under']) { const e = $('sk-' + k); e.checked = skview.choices[k]; e.onchange = () => { skview.choose(k, e.checked); e.blur(); }; }
  for (const s of [$('sk-png'), $('mw-png')]) { // one PNG size for both
    s.append(...PNG_SIZES.map(n => new Option(`${n.toLocaleString('en-GB')} px`, n))); s.value = mview.pngSize;
    s.onchange = () => { mview.setPng(s.value); $('mw-png').value = $('sk-png').value = mview.pngSize; s.blur(); };
  }
  $('skset').onclick = () => { $('skset').blur(); skbox($('skbox').hidden); };
  const woods = show => { $('mwoods').hidden = !show; $('mwood').setAttribute('aria-expanded', show); };
  for (const role of ['base', 'context', 'proposal']) { const s = $('mw-' + role); s.append(...WOODS.map(w => new Option(w.name, w.id))); s.value = mview.woods[role]; s.onchange = () => { mview.setWood(role, s.value); s.blur(); }; }
  { const s = $('mw-trees'); s.append(...TREES.map(t => new Option(t.name, t.id))); s.value = mview.tree; s.onchange = () => { mview.setTree(s.value); s.blur(); }; } // the kind of model tree
  { const e = $('mw-edge'), v = () => { $('mw-edgev').textContent = px(e.value); }; e.value = mview.edge; v(); e.oninput = () => { mview.setEdge(e.value); v(); }; } // the width of the building edges
  { const c = $('mw-bare'); c.checked = mview.bare; c.onchange = () => mview.setBare(c.checked); } // Export PNG with no backdrop
  for (const k of ['site', 'under', 'contact']) { const e = $('mw-' + k), v = () => { $(`mw-${k}v`).textContent = pct(e.value); }; e.value = mview.lines[k]; v(); e.oninput = v; e.onchange = () => mview.setLine(k, e.value); } // the engraved lines: made again when let go
  $('mwood').onclick = () => { $('mwood').blur(); woods($('mwoods').hidden); };
  $('mplinth').value = mview.size;
  $('mplinth').onchange = () => { mview.setSize($('mplinth').value); $('mplinth').blur(); };
  return { woods, skbox };
}

// The frame of Export PNG over the 3D, as a render program's safe frame: what is outside it is dimmed and left out of the
// PNG. A choice of each computer. on(): is there a PNG to export now
export function makeFrame($, view, on) {
  const s = $('mframe'); let id = frameOf(localStorage.getItem('kca-model-frame'))[0];
  function show() {
    const f = $('frame'), r = frameOf(id)[2], here = on();
    s.hidden = !here; f.hidden = !here || !r; if (f.hidden) return;
    const q = frameRect(r, view.w, view.h); Object.assign(f.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` });
  }
  s.append(...FRAMES.map(([k, name]) => new Option(name, k))); s.value = id;
  s.onchange = () => { id = frameOf(s.value)[0]; localStorage.setItem('kca-model-frame', id); show(); s.blur(); };
  new ResizeObserver(show).observe($('stage'));
  return { show, get id() { return id; } };
}
