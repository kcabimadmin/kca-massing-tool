// The Export button: picks the formats, then writes everything into one folder (Chrome and Edge, network
// drives included) or, in other browsers, downloads the same folder as a ZIP. See exp.js for the files.
import * as X from './exp.js';
import { originOf, isSet, suggest, warning, fmtEN } from './orig.js';
import { isBng } from './geo.js';
import { zip } from './zip.js';

const KEYS = ['rhino', 'sketchup', 'revit', 'ifc', 'csv']; // the choices; the option file and README always go
const STORE = 'kca-export-formats';

export function makeExport({ opt, change, toast, dialog, $ }) {
  const chosen = () => KEYS.filter(k => $(`x_${k}`).checked);
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (Array.isArray(s)) for (const k of KEYS) $(`x_${k}`).checked = s.includes(k); } catch { /* defaults */ }

  function open() {
    const o = opt();
    if (!o.buildings.length) return toast('There is nothing to export yet: draw a building first.');
    const p = X.plan(o), og = originOf(o), w = warning(o, og);
    $('xwhere').textContent = `Into a new folder ${p.root}, with the option file and a README.`;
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
    localStorage.setItem(STORE, JSON.stringify(want));
    if (!isSet(opt())) { const s = suggest(opt()); change(() => { opt().project.origin = s; }); }
    const o = opt(), og = originOf(o), p = X.plan(o), vols = X.volumes(o), when = new Date(), enc = new TextEncoder(), out = [], problems = [];
    const put = (key, data) => { const f = p.files.find(x => x.key === key); out.push({ key, path: `${f.folder}/${f.name}`, data: typeof data === 'string' ? enc.encode(data) : data }); };
    // pick the folder first: browsers only allow it straight after the click
    let dir = null;
    if (window.showDirectoryPicker) {
      try { dir = await showDirectoryPicker({ id: 'kca-export', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    }
    toast('Exporting…', 60000);
    put('option', JSON.stringify(o, null, 1));
    if (want.includes('rhino')) {
      try { const r = await rhino(X.rhinoData(o, og, vols)); put('rhino', r.ok); if (r.problems.length) problems.push(`Rhino: ${r.problems.join(', ')} could not be made as solids.`); } catch (e) { problems.push(`Rhino file not made: ${e.message}.`); }
    }
    if (want.includes('sketchup')) put('sketchup', X.dae(o, og, vols, when));
    if (want.includes('revit')) { put('revit', X.revitJson(o, og, vols, when)); put('dxf', X.dxf(o, og, vols)); }
    if (want.includes('ifc')) { const c = vols[0]?.polys[0][0][0]; put('ifc', X.ifc(o, vols, when, !!c && isBng(c[0], c[1]))); }
    if (want.includes('csv')) put('csv', X.csv(o, vols));
    put('readme', X.readme(o, og, p, out.map(f => f.key), when));
    try {
      if (dir) {
        let root;
        try { root = await dir.getDirectoryHandle(p.root); } catch { root = null; }
        if (root && !confirm(`There is already a folder ${p.root} there. Replace the files in it?`)) return toast('Not exported.');
        root ||= await dir.getDirectoryHandle(p.root, { create: true });
        for (const f of out) {
          const [folder, name] = f.path.split('/'), d = await root.getDirectoryHandle(folder, { create: true });
          const w = await (await d.getFileHandle(name, { create: true })).createWritable();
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
