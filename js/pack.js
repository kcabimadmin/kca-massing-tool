// The Model and the Sketch as web pages of their own (Max, 23/12/2026): beside the interactive page (web.js), one page
// with the physical model and one with the pen drawing, to turn, change their graphics and take pictures of, with a double
// click and no internet. They are not copies of the two views: the page carries the tool's own code (js/pageview.js and
// all it imports), its menus and its styles, read when it is exported, so it always looks as the tool does. All of it goes
// inside web/view.html.
import { groundOf } from './seat.js';

export const VIEWS = { model: ['Model', 'the scheme as a physical model'], sketch: ['Sketch', 'the scheme as a pen drawing'] };
const MENUS = ['frame', 'mwoods', 'skbox', 'sunbar', 'toast'], BAR = ['mplinth', 'mwood', 'skset', 'mframe', 'mpng']; // taken from index.html as they are
export const LOOK = /^kca-(plinth|model-(?!frame$)[a-z]+|sketch|sun)$/; // the settings of the looks, as this computer has them; not the frame: the pages open with the whole view (Max, 23/12/2026)

const FROM = /^((?:import|export)\b[^'"`;]*?\bfrom\s*|import\s*|\}\s*from\s*)(['"])(\.{1,2}\/[^'"]+)\2/gm; // what a file imports when it loads
export const importsOf = text => [...text.matchAll(FROM)].map(m => m[3]);
export const joinPath = (from, to) => { const p = from.split('/').slice(0, -1); for (const s of to.split('/')) if (s === '..') p.pop(); else if (s !== '.') p.push(s); return p.join('/'); };
// A file and all it needs, as one plain script: window.kcaRun() runs it and gives what the file exports. It is written
// in the page as it is, neither as modules nor compressed: what opens a file on a phone may only run what it finds there. Each file becomes a function that runs once, after the
// ones it imports, so no two may import each other. get(path): the text of a file;
// names(path): what it exports, from the browser itself, which has it loaded
const THREE = 'lib/three.module.js', ALL = 'lib/three.all.js'; // three.js goes as one file, made smaller
export async function gather(entry, get, names) {
  const text = {}, has = {}, go = async p => { if (p in text) return; text[p] = ''; text[p] = (await get(p === THREE ? ALL : p)).replace(/\r\n/g, '\n'); if (p !== THREE) await Promise.all(importsOf(text[p]).map(q => go(joinPath(p, q)))); };
  await go(entry);
  await Promise.all(Object.keys(text).filter(p => p !== THREE).map(async p => { has[p] = await names(p); }));
  const order = [], open = new Set(), sort = p => {
    if (order.includes(p)) return;
    if (open.has(p)) throw new Error(`${p} is in a loop of imports`);
    open.add(p); if (p !== THREE) for (const q of importsOf(text[p])) sort(joinPath(p, q)); order.push(p);
  };
  sort(entry);
  return { files: order, script: `window.kcaRun = () => {\nconst kcaFiles = {};\n${order.map(p => `kcaFiles['${p}'] = ${p === THREE ? `(() => {\n${text[p]}\nreturn { ...THREE };\n})()` : plain(p, text[p], has[p])};`).join('\n')}\nreturn kcaFiles['${entry}'];\n};` };
}
const NAMES = /^(import|export)\s*(\{[^}]*\}|\*\s*as\s+\w+)\s*(?:from\s*(['"])(\.{1,2}\/[^'"]+)\3)?\s*;?/gm; // import { a, b as c } from, import * as T from, export { a, b as c }, and the same from another file
function plain(path, text, has) {
  const top = [], out = [], listed = new Set(), pairs = l => l.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean).map(s => { const [a, b = a] = s.split(/\s+as\s+/); return [a, b]; });
  let body = text.replace(NAMES, (_, kind, names, q, from) => {
    const file = from && `kcaFiles['${joinPath(path, from)}']`;
    if (kind === 'import') top.push(names[0] === '*' ? `const ${names.split(/\s+/).pop()} = ${file};` : `const { ${pairs(names).map(([a, b]) => (a === b ? a : `${a}: ${b}`)).join(', ')} } = ${file};`);
    else for (const [a, b] of pairs(names)) listed.add(b) && out.push(`${b}: ${file ? `${file}.${a}` : a}`);
    return '';
  });
  body = body.replace(/^export\s+(?=(?:async\s+)?(?:function\*?|class|const)\s)/gm, '');
  out.push(...has.filter(k => !listed.has(k)));
  const left = body.match(/^(import|export)\b.*/m); if (left) throw new Error(`${path}: cannot be put in a page: ${left[0].slice(0, 80)}`);
  return `(() => { 'use strict';\n${top.join('\n')}\n${body}\nreturn { ${out.join(', ')} };\n})()`;
}

const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const squeeze = async text => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

// The underlay lines that are switched on, in whole centimetres from a point, one array: x, y, x, y
export function linesOf(underlays, inside = () => true) {
  const out = [];
  for (const u of underlays) {
    if (!u.on || !u.segs?.length) continue;
    const q = [], o = [Math.round(u.segs[0]), Math.round(u.segs[1])];
    for (let i = 0; i < u.segLayer.length; i++) {
      const s = [0, 1, 2, 3].map(k => u.segs[i * 4 + k]);
      if (u.layers[u.segLayer[i]]?.on && (inside([s[0], s[1]]) || inside([s[2], s[3]]) || inside([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]))) s.forEach((v, k) => q.push(Math.round((v - o[k % 2]) * 100)));
    }
    if (q.length) out.push({ o, q });
  }
  return out;
}

// What the pages know of the option: what the two views draw and nothing else (no notes, restricted areas, demolished
// buildings or pictures). views: the saved ones and the sections, as { name, kind, pos, tgt, half, zoom, section }
export function viewData(opt, { context = true, views = [], lines = [], step = 1, inside = () => true, when = new Date() } = {}) {
  const p = opt.project, own = {};
  for (const k of ['name', 'job', 'client', 'rules', 'dirs', 'dir', 'location', 'seat', 'sites', 'extent', 'crop']) if (p[k] !== undefined) own[k] = p[k];
  own.ground = groundOf(p);
  if (context) { if (p.terrain) own.terrain = p.terrain; if (p.context) own.context = p.context; if (p.trees) own.trees = p.trees.filter(t => inside(t.p)); }
  return { name: opt.name, date: when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), opt: { name: opt.name, buildings: opt.buildings, project: own, ...(opt.home ? { home: opt.home } : {}) }, views, lines: context ? lines : [], step };
}

const safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// The page as text. shell: web/view.html; css: its styles; bar, menus: the controls, as HTML; code: the script; pack: the option and the settings, compressed
export const fillPage = (shell, { title, css, bar, menus, code, pack, tex }) => shell.replace('<!--TITLE-->', () => safe(title)).replace('/*CSS*/', () => css).replace('<!--BAR-->', () => bar).replace('<!--MENUS-->', () => menus)
  .replace('/*TEX*/null', () => JSON.stringify(tex)).replace('/*PACK*/', () => pack)
  .replace('/*CODE*/', () => code.replace(/<(?=\/script|!--)/gi, '\\x3c')); // these would end the script

// The two pages of an option: [{ kind, html }]. D: viewData(); sun: is Sun on now (for the sketch; a model always has it)
export async function viewPages(D, sun) {
  const root = new URL('../', import.meta.url), bad = () => new Error('part of the page could not be loaded; reload the tool and try again');
  const load = async p => { const r = await fetch(new URL(p, root)); if (!r.ok) throw bad(); return r; }, text = async p => (await load(p)).text();
  const [index, shell, app, cube, code] = await Promise.all([text('./'), text('web/view.html'), text('css/app.css'), text('css/cube.css'), gather('js/pageview.js', text, async p => Object.keys(await import(new URL(p, root).href)))]);
  const doc = new DOMParser().parseFromString(index, 'text/html'), html = ids => ids.map(id => { const e = doc.getElementById(id); if (!e) throw bad(); return e.outerHTML; }).join('\n');
  const { WOODS } = await import('./mview.js'), tex = {};
  await Promise.all(WOODS.filter(w => w.file).map(async w => { tex[w.file] = b64(new Uint8Array(await (await load(w.file)).arrayBuffer())); }));
  const look = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (LOOK.test(k)) look[k] = localStorage.getItem(k); }
  return Promise.all(Object.keys(VIEWS).map(async kind => ({ kind, html: fillPage(shell, {
    title: `${D.name} – ${VIEWS[kind][0]}`, css: `${app}\n${cube}`, bar: html(BAR), menus: html(MENUS), tex: kind === 'model' ? tex : {}, code: code.script,
    pack: b64(await squeeze(JSON.stringify({ look, data: { ...D, kind, sun: sun || kind === 'model' } }))) }) })));
}
