// The Export button: picks the formats, then writes everything into one folder (Chrome and Edge, network
// drives included) or, in other browsers, downloads the same folder as a ZIP. See exp.js for the files.
import * as X from './exp.js';
import { originOf, isSet, suggest, warning, fmtEN } from './orig.js';
import { isBng } from './geo.js';
import { zip } from './zip.js';

const KEYS = ['rhino', 'sketchup', 'context', 'revit', 'ifc', 'csv']; // the choices; the option file and README always go
const STORE = 'kca-export-formats';

export function makeExport({ opt, change, toast, dialog, $, underlays = () => [] }) {
  const chosen = () => KEYS.filter(k => $(`x_${k}`).checked);
  // kept as { on, all }: a choice added later (context, 23/12/2026) starts ticked for those who exported before it
  try { const s = JSON.parse(localStorage.getItem(STORE)), on = Array.isArray(s) ? s : s?.on, all = Array.isArray(s) ? ['rhino', 'sketchup', 'revit', 'ifc', 'csv'] : s?.all; if (Array.isArray(on) && Array.isArray(all)) for (const k of KEYS) if (all.includes(k)) $(`x_${k}`).checked = on.includes(k); } catch { /* defaults */ }

  function open() {
    const o = opt();
    if (!o.buildings.length) return toast('There is nothing to export yet: draw a building first.');
    const p = X.plan(o), og = originOf(o), w = warning(o, og);
    $('xwhere').textContent = `Into one new folder, ${p.root}, with the option file and a README. Each file is named for the software it is for.`;
    $('xorg').textContent = `Export origin ${fmtEN(og)}${isSet(o) ? '' : ' (suggested: it is kept with the option from this export on; change it in Settings)'}. Revit, Rhino, SketchUp and the DXF are truncated to it; the IFC keeps the real coordinates.`;
    $('xwarn').textContent = w; $('xwarn').hidden = !w;
    $('xgo').textContent = window.showDirectoryPicker ? 'Choose a folder and export' : 'Download as ZIP';
    dialog.returnValue = ''; dialog.showModal();
  }

  let worker = null;
  const rhino = data => new Promise((resolve, reject) => {
    worker ||= new Worker(new URL('./rhinow.js', import.meta.url), { type: 'module' });
    const t = setTimeout(() => { worker.terminate(); worker = null; reject(new Error('the Rhino file took too long')); }, 60000);
    worker.onmessage = e => { clearTimeout(t); if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data); };
    worker.onerror = e => { clearTimeout(t); worker.terminate(); worker = null; reject(new Error(e.message || 'the Rhino library could not be loaded')); };
    worker.postMessage(data);
  });

  async function run() {
    const want = chosen();
    localStorage.setItem(STORE, JSON.stringify({ on: want, all: KEYS }));
    if (!isSet(opt())) { const s = suggest(opt()); change(() => { opt().project.origin = s; }); }
    const o = opt(), og = originOf(o), p = X.plan(o), vols = X.volumes(o), when = new Date(), enc = new TextEncoder(), out = [], problems = [];
    const put = (key, data) => { const f = p.files.find(x => x.key === key); out.push({ key, path: f.name, data: typeof data === 'string' ? enc.encode(data) : data }); };
    // pick the folder first: browsers only allow it straight after the click
    let dir = null;
    if (window.showDirectoryPicker) {
      try { dir = await showDirectoryPicker({ id: 'kca-export', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    }
    toast('Exporting…', 60000);
    put('option', JSON.stringify(o, null, 1));
    // the context goes into Rhino and SketchUp only (Max, 23/12/2026)
    const ctx = want.includes('context') && (want.includes('rhino') || want.includes('sketchup')) ? X.contextOf(o, og, underlays()) : null;
    if (want.includes('rhino')) {
      try { const r = await rhino(X.rhinoData(o, og, vols, ctx)); put('rhino', r.ok); if (r.problems.length) problems.push(`Rhino: ${r.problems.join(', ')} could not be made as solids.`); } catch (e) { problems.push(`Rhino file not made: ${e.message}.`); }
    }
    if (want.includes('sketchup')) put('sketchup', X.dae(o, og, vols, when, ctx));
    if (want.includes('revit')) { put('revit', X.revitJson(o, og, vols, when)); put('dxf', X.dxf(o, og, vols)); }
    if (want.includes('ifc')) { const c = vols[0]?.polys[0][0][0]; put('ifc', X.ifc(o, vols, when, !!c && isBng(c[0], c[1]))); }
    if (want.includes('csv')) put('csv', X.csv(o, vols));
    put('readme', X.readme(o, og, p, out.map(f => f.key), when, ctx));
    try {
      if (dir) {
        let root;
        try { root = await dir.getDirectoryHandle(p.root); } catch { root = null; }
        if (root && !confirm(`There is already a folder ${p.root} there. Replace the files in it?`)) return toast('Not exported.');
        root ||= await dir.getDirectoryHandle(p.root, { create: true });
        for (const f of out) {
          const w = await (await root.getFileHandle(f.path, { create: true })).createWritable();
          await w.write(f.data); await w.close();
        }
        toast(`Exported ${out.length} files to ${dir.name}\\${p.root}.${problems.length ? ' ' + problems.join(' ') : ''}`, problems.length ? 12000 : 6000);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zip(out.map(f => ({ path: `${p.root}/${f.path}`, data: f.data })), when)); a.download = `${p.root}.zip`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
        toast(`${p.root}.zip is in your downloads folder.${problems.length ? ' ' + problems.join(' ') : ''}`, problems.length ? 12000 : 6000);
      }
    } catch (e) {
      toast(`Not exported: ${e.message}`, 9000);
    }
  }
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'ok') run().catch(e => toast(`Not exported: ${e.message}`, 9000)); });
  return { open };
}
