// Images under the plan: a photo or scan of a hand sketch, or a page of a PDF, to trace over (Max, 16/12/2026).
// Kept per option in opt.project.pictures:
//   { id, name, w, h (pixels), mpp (metres per pixel), x, y (centre, real metres), rot (degrees, anticlockwise),
//     opacity (0.1 to 1), on, locked, scaled (set by Scale) }
// The image itself is not in the option while working, as undo copies the option at every change: it is kept by id
// in memory and in this browser (IndexedDB), and written into the saved file as pictureData { id: data URL }.
// It is scaled from two points and a known distance, moved from one point to another and turned about a point.
import * as T from '../lib/three.module.js';
import { dist } from './geom.js';

const RAD = Math.PI / 180, MAX = 4096; // pixels on the long side: what every graphics card takes as a texture
const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
let seq = 0;

// ---------- geometry, kept apart so it can be tested ----------
export function corners(p) {
  const hw = p.w * p.mpp / 2, hh = p.h * p.mpp / 2, c = Math.cos(p.rot * RAD), s = Math.sin(p.rot * RAD);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [p.x + x * c - y * s, p.y + x * s + y * c]);
}
// Scaled by k about point a, which stays where it is
export const scaled = (p, a, k) => ({ ...p, mpp: p.mpp * k, x: a[0] + (p.x - a[0]) * k, y: a[1] + (p.y - a[1]) * k });
// Turned by deg about point c
export function turned(p, c, deg) {
  const r = deg * RAD, dx = p.x - c[0], dy = p.y - c[1];
  return { ...p, rot: (((p.rot + deg) % 360) + 540) % 360 - 180, x: c[0] + dx * Math.cos(r) - dy * Math.sin(r), y: c[1] + dx * Math.sin(r) + dy * Math.cos(r) };
}
export const moved = (p, d) => ({ ...p, x: p.x + d[0], y: p.y + d[1] });
// ---------- kept in this browser ----------
const db = () => new Promise((ok, no) => { const r = indexedDB.open('kca-massing-pictures', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function keep(id, url) { try { const d = await db(); d.transaction('p', 'readwrite').objectStore('p').put(url, id); } catch { /* private window: the saved file still has it */ } }
async function kept(id) {
  try { const d = await db(); return await new Promise(ok => { const q = d.transaction('p').objectStore('p').get(id); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch { return null; }
}

// ---------- reading a file ----------
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return [c, g]; };
async function fromImage(f) {
  const b = await createImageBitmap(f), k = Math.min(1, MAX / Math.max(b.width, b.height)), w = Math.round(b.width * k), h = Math.round(b.height * k);
  const [c, g] = canvasOf(w, h);
  g.drawImage(b, 0, 0, w, h);
  return { url: c.toDataURL('image/jpeg', 0.9), w, h };
}
async function fromPdf(f, page) {
  const pdf = await import('../lib/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdf.getDocument({ data: await f.arrayBuffer() }), doc = await task.promise;
  const n = doc.numPages > 1 ? await page(doc.numPages) : 1;
  if (!n) return null;
  const p = await doc.getPage(n), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: MAX / Math.max(v0.width, v0.height) });
  const [c, g] = canvasOf(Math.round(v.width), Math.round(v.height));
  await p.render({ canvasContext: g, canvas: c, viewport: v }).promise;
  const pages = doc.numPages;
  task.destroy?.();
  return { url: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height, page: pages > 1 ? n : 0 };
}
export const isPicture = f => /\.(png|jpe?g|webp|gif|bmp|pdf)$/i.test(f.name);

// ---------- on the plan and in the panel ----------
// ctx: { view, opt(), change(f), toast(s), hint(), catchAt(w) (a point caught from the drawing, or null), ask(title, text, value) (a value typed, or null),
//        plan() (to plan view), panel }
export function makePics(ctx) {
  const { view } = ctx, data = new Map(), tex = new Map(), group = new T.Group(), meshes = new Map(), asked = new Set();
  group.name = 'pictures'; view.scene.add(group); // the name: for the crop (section.js)
  const list = () => ctx.opt().project.pictures || [];
  const find = id => list().find(p => p.id === id);
  let pick = null; // { kind: 'scale' | 'move' | 'rotate', id, pts }
  let shown = null; // id of the picture whose outline is shown while working on it

  function texture(id) {
    if (tex.has(id)) return tex.get(id);
    const url = data.get(id);
    if (!url) {
      if (!asked.has(id)) { asked.add(id); kept(id).then(u => { if (u) { data.set(id, u); place(); } panel(); }); }
      return null;
    }
    const img = new Image(), t = new T.Texture(img);
    t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
    img.onload = () => { t.needsUpdate = true; view.draw(); };
    img.src = url;
    tex.set(id, t);
    return t;
  }
  // Meshes as the option says, around the view's local origin
  function place() {
    const ids = new Set(list().map(p => p.id));
    for (const [id, m] of meshes) if (!ids.has(id)) { group.remove(m); m.geometry.dispose(); m.material.dispose(); meshes.delete(id); }
    list().forEach((p, i) => {
      const t = texture(p.id);
      let m = meshes.get(p.id);
      if (!m) {
        m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide }));
        m.frustumCulled = false;
        meshes.set(p.id, m); group.add(m);
      }
      if (t && m.material.map !== t) { m.material.map = t; m.material.needsUpdate = true; }
      m.visible = p.on && !!t;
      m.material.opacity = p.opacity;
      m.scale.set(p.w * p.mpp, p.h * p.mpp, 1);
      m.rotation.set(0, 0, p.rot * RAD);
      m.renderOrder = -100 + i;
      m.position.set(p.x - view.o[0], p.y - view.o[1], -0.1 + i * 0.001); // under the CAD lines; the later image on top
    });
    view.draw();
  }

  // ---------- adding ----------
  async function add(f) {
    let r;
    try {
      ctx.toast(`Reading ${f.name}…`, 60000);
      r = /\.pdf$/i.test(f.name) ? await fromPdf(f, n => ctx.ask('Which page?', `${f.name} has ${n} pages. Type the page to use.`, '1').then(v => { const k = Math.round(Number(v)); return v === null ? 0 : k >= 1 && k <= n ? k : 1; })) : await fromImage(f);
    } catch (e) { return ctx.toast(`${f.name} could not be read${e?.message ? `: ${e.message}` : '.'}`, 8000); }
    if (!r) return ctx.toast('Not loaded.');
    ctx.toast(`${f.name} is on the plan. Use Scale to give it its size: click two points a known distance apart.`, 9000);
    const id = 'p' + Date.now().toString(36) + (seq++).toString(36);
    data.set(id, r.url); keep(id, r.url);
    const span = Math.max(view.w, 200) / view.px() * 0.6, mpp = span / Math.max(r.w, r.h);
    ctx.plan();
    ctx.change(() => {
      const o = ctx.opt();
      o.project.pictures = [...list(), { id, name: f.name + (r.page ? ` (page ${r.page})` : ''), w: r.w, h: r.h, mpp, x: view.c[0], y: view.c[1], rot: 0, opacity: 0.6, on: true, locked: false }];
    });
  }
  // A new file for a picture whose image is missing, keeping where it is; the size of a pixel follows the new width
  async function reload(p, f) {
    let r;
    try { r = /\.pdf$/i.test(f.name) ? await fromPdf(f, () => ctx.ask('Which page?', `Type the page of ${f.name} to use.`, '1').then(v => (v === null ? 0 : Math.max(1, Math.round(Number(v)) || 1)))) : await fromImage(f); } catch (e) { return ctx.toast(`${f.name} could not be read.`, 8000); }
    if (!r) return;
    data.set(p.id, r.url); keep(p.id, r.url); tex.delete(p.id);
    ctx.change(() => { const q = find(p.id); Object.assign(q, { mpp: q.mpp * q.w / r.w, w: r.w, h: r.h }); });
  }

  // ---------- Scale, Move, Rotate: points clicked in plan ----------
  function start(kind, id) {
    const p = find(id);
    if (!p || p.locked) return;
    ctx.plan();
    pick = { kind, id, pts: [] }; shown = id;
    ctx.hint(); view.draw();
  }
  function cancel() { if (!pick) return false; pick = null; shown = null; view.snap = null; ctx.hint(); view.draw(); return true; }
  const caught = w => ctx.catchAt(w)?.p || w;
  async function click(w) {
    const p = find(pick.id);
    if (!p) return cancel();
    const q = pick.kind === 'scale' ? w : caught(w); // on the image there is nothing to catch
    pick.pts.push(q);
    const [a, b, c] = pick.pts;
    if (pick.kind === 'scale' && b) {
      const d = dist(a, b);
      if (d < 1e-6) { pick.pts.pop(); return ctx.toast('Click a second point, away from the first.'); }
      const was = pick; pick = null;
      const v = await ctx.ask('Scale the image', 'The real distance between the two points, in millimetres:', mm.format(Math.round(d * 1000)).replace(/,/g, ''));
      const k = Number(String(v ?? '').replace(/[,\s]/g, '')) / 1000 / d;
      shown = null; ctx.hint();
      if (v === null) return view.draw();
      if (!(k > 0) || !Number.isFinite(k)) return ctx.toast('Type the distance in millimetres.');
      ctx.change(() => { Object.assign(find(was.id), scaled(find(was.id), a, k), { scaled: true }); });
      const now = find(was.id);
      return now && ctx.toast(`Scaled: 1 pixel is ${(now.mpp * 1000).toPrecision(3)} mm.`);
    }
    if (pick.kind === 'move' && b) {
      pick = null; shown = null; ctx.hint();
      return ctx.change(() => { Object.assign(find(p.id), moved(find(p.id), [b[0] - a[0], b[1] - a[1]])); });
    }
    if (pick.kind === 'rotate' && c) {
      pick = null; shown = null; ctx.hint();
      const deg = (Math.atan2(c[1] - a[1], c[0] - a[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) / RAD;
      return ctx.change(() => { Object.assign(find(p.id), turned(find(p.id), a, deg)); });
    }
    ctx.hint(); view.draw();
  }
  function hint() {
    if (!pick) return null;
    const n = pick.pts.length;
    if (pick.kind === 'scale') return n ? 'Click the second point. Then type the real distance between them.' : 'Click a point on the image whose distance to another is known, such as the end of a dimension line. Esc cancels.';
    if (pick.kind === 'move') return n ? 'Click the point to move to. It catches corners and lines of the drawing.' : 'Click the point of the image to move from. Esc cancels.';
    return !n ? 'Click the centre of rotation. Esc cancels.' : n === 1 ? 'Click a point of the image to turn from.' : 'Click where that point turns to.';
  }
  // The outline of the image being worked on and the line being picked
  function draw(mouse) {
    if (view.mode !== 'plan') return;
    const p = shown && find(shown), g = view.g;
    if (!p) return;
    const c = corners(p).map(q => view.toScreen(q));
    g.save(); g.strokeStyle = '#1d4ed8'; g.lineWidth = 1.5; g.setLineDash([6, 4]);
    g.beginPath(); c.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.stroke(); g.setLineDash([]);
    if (pick?.pts.length) {
      const w = view.toWorld(...mouse), end = pick.kind === 'scale' ? w : caught(w), pts = [...pick.pts, end].map(q => view.toScreen(q));
      g.strokeStyle = '#ea580c'; g.lineWidth = 2; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.stroke();
      for (const [x, y] of pts) { g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fillStyle = '#ea580c'; g.fill(); }
      if (pick.kind === 'scale') { const [x, y] = pts[pts.length - 1]; g.fillStyle = '#111827'; g.font = '12px system-ui, sans-serif'; g.fillText(`${mm.format(Math.round(dist(pick.pts[0], end) * 1000))} mm on the image`, x + 10, y - 10); }
    }
    g.restore();
  }

  // ---------- the panel ----------
  function panel() {
    const box = ctx.panel;
    box.replaceChildren();
    for (const p of list()) {
      const set = f => ctx.change(() => f(find(p.id)));
      const on = Object.assign(document.createElement('input'), { type: 'checkbox', checked: p.on, title: 'Show' });
      on.onchange = () => set(q => { q.on = on.checked; });
      const x = btn('Remove', 'Remove this image', () => set(() => { const o = ctx.opt(); o.project.pictures = list().filter(q => q.id !== p.id); }));
      const op = Object.assign(document.createElement('input'), { type: 'range', min: 10, max: 100, value: Math.round(p.opacity * 100), title: 'How solid the image is' });
      op.oninput = () => { const m = meshes.get(p.id); if (m) { m.material.opacity = op.value / 100; view.draw(); } };
      op.onchange = () => set(q => { q.opacity = op.value / 100; });
      const lock = Object.assign(document.createElement('input'), { type: 'checkbox', checked: p.locked });
      lock.onchange = () => set(q => { q.locked = lock.checked; });
      const ang = Object.assign(document.createElement('input'), { inputmode: 'decimal', value: Number(p.rot.toFixed(2)), title: 'Angle in degrees, anticlockwise', disabled: p.locked, className: 'ang' });
      ang.onchange = () => { const v = Number(ang.value.replace(',', '.')); if (Number.isFinite(v)) set(q => Object.assign(q, turned(q, [q.x, q.y], v - q.rot))); else ang.value = p.rot; };
      const tools = ['Scale', 'Move', 'Rotate'].map(k => btn(k, { Scale: 'Click two points a known distance apart and type the distance', Move: 'Click a point of the image, then where it goes', Rotate: 'Click the centre, a point of the image, then where it turns to' }[k], () => start(k.toLowerCase(), p.id)));
      for (const b of tools) b.disabled = p.locked;
      const missing = !data.has(p.id) && asked.has(p.id);
      const file = Object.assign(document.createElement('input'), { type: 'file', accept: '.png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf', hidden: true });
      file.onchange = () => { const f = file.files[0]; if (f) reload(p, f); };
      const row = (...k) => { const d = document.createElement('div'); d.className = 'row'; d.append(...k); return d; };
      const lab = (t, ...k) => { const l = document.createElement('label'); l.append(...k, t); return l; };
      const nm = Object.assign(document.createElement('span'), { className: 'nm', textContent: p.name, title: p.name });
      const d = document.createElement('div');
      d.className = 'under pic';
      d.append(row(on, nm, x),
        row(lab(' Opacity', op), lab(' Lock', lock)),
        row(...tools, lab(' °', ang)),
        Object.assign(document.createElement('p'), { className: 'note', textContent: missing ? 'The image is not in this browser. Load the file again to see it.' : p.scaled ? `1 pixel = ${(p.mpp * 1000).toPrecision(3)} mm.` : 'Not scaled yet: use Scale.' }));
      if (missing) d.append(row(btn('Load the image again', 'Choose the file; it keeps its place', () => file.click()), file));
      box.append(d);
    }
  }
  function btn(t, title, f) { const b = document.createElement('button'); b.textContent = t; b.title = title; b.onclick = f; return b; }

  // ---------- the saved file ----------
  // The option with the images it uses, for Save
  function withData(o) {
    const pd = {};
    for (const p of o.project.pictures || []) if (data.has(p.id)) pd[p.id] = data.get(p.id);
    return Object.keys(pd).length ? { ...o, pictureData: pd } : o;
  }
  // Takes the images out of an opened file, before it becomes the option
  function take(o) {
    const pd = o.pictureData;
    delete o.pictureData;
    if (pd && typeof pd === 'object') for (const [id, url] of Object.entries(pd)) if (typeof url === 'string' && url.startsWith('data:image/')) { data.set(id, url); tex.delete(id); keep(id, url); }
  }

  // The extent of the images shown, for Fit all
  const bounds = () => list().filter(p => p.on).flatMap(corners);
  return { add, place, bounds, panel, start, cancel, click, hint, draw, withData, take, get picking() { return !!pick; } };
}
