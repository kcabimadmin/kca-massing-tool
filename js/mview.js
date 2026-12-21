// Model view: the 3D view as a photograph of a physical model. Our buildings in light timber, the context
// buildings, terrain and trees in white card, on a plinth with a dark edge, under a studio light with soft
// shadows and ambient occlusion. Everything is drawn in the browser: each frame is the average of many
// renders, each lit from a slightly different direction (the key light) and from two points of the sky,
// so the shadows soften and corners darken as in a photograph. Export PNG writes the view at high resolution.
// Nothing here changes the option; the plinth size is a choice of each computer.
import * as T from '../lib/three.module.js';
import { View } from './view.js';
import { tierLevels } from './model.js';
import { terrainAt } from './terr.js';

export const PLINTHS = { tight: [1.25, 15], medium: [1.8, 30], wide: [2.8, 50] }; // times the scheme's half size, plus metres
const LIVE = 48, PRINT = 160; // renders averaged on screen and for the PNG
const LONG = 4000; // pixels on the long side of the PNG

// ---------- geometry, kept apart so it can be tested ----------
// The plinth: a rectangle along the main direction a (radians) around the scheme (and the site boundary)
// { c: [E, N], a, hu, hv } or null when there is nothing to show
export function plinthOf(rings, a, size = 'medium') {
  const u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]], pts = rings.flat();
  if (!pts.length) return null;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) { const x = p[0] * u[0] + p[1] * u[1], y = p[0] * v[0] + p[1] * v[1]; u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, y); v1 = Math.max(v1, y); }
  const [k, pad] = PLINTHS[size] || PLINTHS.medium, up = x => Math.ceil(x / 5) * 5;
  const half = Math.max((u1 - u0) / 2, (v1 - v0) / 2, 10), hu = up(Math.max((u1 - u0) / 2, half * 0.6) * k + pad), hv = up(Math.max((v1 - v0) / 2, half * 0.6) * k + pad);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { c: [cu * u[0] + cv * v[0], cu * u[1] + cv * v[1]], a, hu, hv };
}
// Real coordinates to the plinth's own (along, across, from its centre), and back
export const toLocal = (P, p) => { const dx = p[0] - P.c[0], dy = p[1] - P.c[1], c = Math.cos(P.a), s = Math.sin(P.a); return [dx * c + dy * s, -dx * s + dy * c]; };
export const toReal = (P, q) => { const c = Math.cos(P.a), s = Math.sin(P.a); return [P.c[0] + q[0] * c - q[1] * s, P.c[1] + q[0] * s + q[1] * c]; };
// An outline cut by the plinth's edge (Sutherland-Hodgman against its four sides), in real coordinates; null if nothing is left
export function cutToPlinth(P, pts) {
  let ring = pts.map(p => toLocal(P, p));
  for (const [k, lim] of [[0, P.hu], [0, -P.hu], [1, P.hv], [1, -P.hv]]) {
    const ins = q => (lim > 0 ? q[k] <= lim : q[k] >= lim), out = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], ia = ins(a), ib = ins(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (lim - a[k]) / (b[k] - a[k]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    ring = out;
    if (ring.length < 3) return null;
  }
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2 < 1 ? null : ring.map(q => toReal(P, q));
}

// ---------- in the page ----------
// ctx: view, opt(), terrainOn(), contextOn(), treesOn(), axis() (radians), toast(text, ms)
export function makeModelView(ctx) {
  const { view } = ctx, r = view.r;
  let on = false, size = localStorage.getItem('kca-plinth') || 'medium';
  if (!PLINTHS[size]) size = 'medium';
  let scene = null, key = '', ver = 0, n = 0, busy = false, ticking = false, sky = [], sphere = null;
  const targets = { w: 0, h: 0, pass: null, acc: [null, null] };

  // Materials: matte, as card and timber are
  const grain = (() => { // light timber with a faint grain, repeated every 8 m
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 512);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) { const y = rnd() * 512, w = 0.6 + rnd() * 2.2; g.strokeStyle = `rgba(120,80,40,${0.03 + rnd() * 0.07})`; g.lineWidth = w; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 90 + i) * 3); g.stroke(); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / 8, 1 / 8); t.anisotropy = 8;
    return t;
  })();
  const mat = {
    timber: new T.MeshStandardMaterial({ color: '#dcb98c', map: grain, roughness: 0.85, metalness: 0 }),
    card: new T.MeshStandardMaterial({ color: '#f6f4ef', roughness: 0.95, metalness: 0 }),
    board: new T.MeshStandardMaterial({ color: '#f1eee7', roughness: 0.95, metalness: 0 }),
    tree: new T.MeshStandardMaterial({ color: '#ebe8e1', roughness: 0.95, metalness: 0, flatShading: true }),
    edge: new T.MeshStandardMaterial({ color: '#3f3229', roughness: 0.7, metalness: 0 }),
  };
  const backdrop = (() => { // a studio backdrop, lighter at the top
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256);
    l.addColorStop(0, '#f4f2ee'); l.addColorStop(1, '#d6d1c9'); g.fillStyle = l; g.fillRect(0, 0, 4, 256);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })();

  // Lights: a key light that moves a little each render (soft shadows), two sky lights that go round the
  // sky (ambient occlusion), and a faint fill so nothing is black
  const key1 = new T.DirectionalLight('#fff4e6', 8), skyL = [new T.DirectionalLight('#f1f4fb', 1.7), new T.DirectionalLight('#f1f4fb', 1.7)];
  const fill = new T.HemisphereLight('#ffffff', '#cfc8bd', 0.8);
  for (const [l, s] of [[key1, 4096], ...skyL.map(l => [l, 2048])]) { l.castShadow = true; l.shadow.mapSize.set(s, s); l.shadow.bias = -0.0004; }

  // Fullscreen passes: one to average, one to show (tone, sRGB, a faint vignette)
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), quadScene = new T.Scene();
  quad.frustumCulled = false; quadScene.add(quad);
  const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const mix = new T.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, w: { value: 1 } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: 'uniform sampler2D a, b; uniform float w; varying vec2 vUv; void main() { gl_FragColor = mix(texture2D(a, vUv), texture2D(b, vUv), w); }' });
  const show = new T.ShaderMaterial({ uniforms: { a: { value: null }, k: { value: 0.8 } }, vertexShader: vs, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D a; uniform float k; varying vec2 vUv;
      vec3 tone(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      void main() { vec3 c = tone(texture2D(a, vUv).rgb * k); vec2 d = vUv - 0.5; c *= 1.0 - 0.18 * dot(d, d) * 2.0; gl_FragColor = vec4(srgb(c), 1.0); }` });

  // ---------- the model ----------
  function rings() {
    const o = ctx.opt(), out = o.buildings.flatMap(b => b.tiers.map(t => t.outline.points));
    for (const s of [o.project.site, ...(Array.isArray(o.project.sites) ? o.project.sites : [])]) if (s?.points) out.push(s.points);
    return out;
  }
  // Made again when the view's 3D is (after each change), or the plinth, direction or what is shown changes
  const b3 = view.build3d.bind(view);
  view.build3d = (...a) => { b3(...a); ver++; };
  function build() {
    const k = JSON.stringify([ver, view.o, size, ctx.axis(), ctx.terrainOn(), ctx.contextOn(), ctx.treesOn()]);
    if (scene && k === key) return scene;
    if (scene) scene.traverse(m => { if (m.isMesh) m.geometry.dispose(); });
    key = k;
    scene = new T.Scene(); scene.background = backdrop;
    scene.add(key1, key1.target, fill, ...skyL, ...skyL.map(l => l.target));
    const o = view.o, p = ctx.opt().project, P = plinthOf(rings(), ctx.axis(), size);
    if (!P) { sphere = new T.Sphere(new T.Vector3(), 50); return scene; }
    const add = (g, m) => { const x = new T.Mesh(g, m); x.castShadow = x.receiveShadow = true; scene.add(x); return x; };
    const loc = q => [q[0] - o[0], q[1] - o[1]];
    // Our buildings
    for (const b of ctx.opt().buildings) {
      const lv = tierLevels(b, view.rules);
      for (const t of b.tiers) { const l = lv.get(t.id); if (!l) continue; const m = add(View.solid(t, l, o), mat.timber); m.position.z = l.from; }
    }
    // The ground: the terrain cut to the plinth, or a flat board at 0
    const tr = ctx.terrainOn() ? p.terrain : null, g0 = p.ground ?? tr?.base ?? 0, span = 2 * Math.max(P.hu, P.hv), board = Math.max(1, span * 0.012);
    const at = (u, v) => { const q = toReal(P, [u, v]), h = tr ? terrainAt(tr, q[0], q[1]) : null; return h === null ? 0 : h - g0 - 0.05; };
    const nu = tr ? Math.min(200, Math.max(2, Math.ceil(2 * P.hu / tr.step))) : 1, nv = tr ? Math.min(200, Math.max(2, Math.ceil(2 * P.hv / tr.step))) : 1;
    const top = [];
    let low = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = -P.hu + 2 * P.hu * i / nu, v = -P.hv + 2 * P.hv * j / nv, z = at(u, v); low = Math.min(low, z); top.push([u, v, z]); }
    const zb = low - board, pos = [], put = (q, z = q[2]) => { const w = loc(toReal(P, q)); pos.push(w[0], w[1], z); };
    const V = (i, j) => top[j * (nu + 1) + i];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1); [a, b, c, a, c, d].forEach(q => put(q)); }
    const side = list => { for (let i = 0; i + 1 < list.length; i++) { const a = list[i], b = list[i + 1]; put(a); put(a, zb); put(b, zb); put(a); put(b, zb); put(b); } };
    const ring = [];
    for (let i = 0; i <= nu; i++) ring.push(V(i, 0));
    for (let j = 1; j <= nv; j++) ring.push(V(nu, j));
    for (let i = nu - 1; i >= 0; i--) ring.push(V(i, nv));
    for (let j = nv - 1; j >= 0; j--) ring.push(V(0, j));
    side(ring);
    const gg = new T.BufferGeometry(); gg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals();
    add(gg, mat.board);
    // The plinth under it: a little wider, with a dark edge
    const e = span * 0.012, eh = Math.max(2, span * 0.05), c = loc(P.c);
    const base = add(new T.BoxGeometry(2 * (P.hu + e), 2 * (P.hv + e), eh), mat.edge);
    base.position.set(c[0], c[1], zb - eh / 2); base.rotation.z = P.a;
    // Context buildings, cut at the plinth's edge
    for (const x of ctx.contextOn() ? p.context || [] : []) {
      const q = cutToPlinth(P, x.points);
      if (!q) continue;
      const m = add(View.solid({ outline: { points: q }, courts: [] }, { from: 0, to: x.h }, o), mat.card); m.position.z = x.base || 0;
    }
    // Trees, as model trees: a ball on a stick
    if (ctx.treesOn()) for (const t of p.trees || []) {
      const lq = toLocal(P, t.p);
      if (Math.abs(lq[0]) > P.hu - t.r || Math.abs(lq[1]) > P.hv - t.r) continue;
      const w = loc(t.p), z0 = t.aod - g0, cr = Math.min(t.r, t.h * 0.45), cz = z0 + t.h - cr;
      const s = new T.IcosahedronGeometry(1, 2); s.scale(t.r, t.r, cr); s.translate(w[0], w[1], cz); add(s, mat.tree);
      const k = new T.CylinderGeometry(0.18, 0.22, Math.max(0.5, cz - z0), 6); k.rotateX(Math.PI / 2); k.translate(w[0], w[1], (z0 + cz) / 2); add(k, mat.tree);
    }
    const bb = new T.Box3().setFromObject(scene, true);
    sphere = bb.getBoundingSphere(new T.Sphere());
    return scene;
  }

  // ---------- rendering ----------
  function fit(l, d, mapSize) { // a shadow-casting light along d (towards the light), over the whole model
    const R = sphere.radius + 2, c = sphere.center;
    l.target.position.copy(c); l.position.copy(c).addScaledVector(d, R + 10);
    const k = l.shadow.camera; k.left = k.bottom = -R; k.right = k.top = R; k.near = 1; k.far = 2 * R + 20; k.updateProjectionMatrix();
    l.shadow.normalBias = 2 * R / mapSize * 1.5;
    l.target.updateMatrixWorld(); l.updateMatrixWorld();
  }
  function keyDir() { // towards the key light: the sun when it is on, else from the far left, as in a model photograph
    if (view.sunVec) return new T.Vector3(...view.sunVec).normalize();
    const f = view.cam.getWorldDirection(new T.Vector3()); f.z = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 1, 0);
    f.normalize();
    const az = Math.atan2(f.y, f.x) + 1.1, el = 0.7; // ahead and to the left, 40° high, so the shadows fall towards the camera's right
    return new T.Vector3(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el));
  }
  function skySet(count) { // points spread over the sky, turned at random each time
    const out = [], turn = Math.random() * 2 * Math.PI, g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) { const s = Math.sqrt((i + 0.5) / count), z = Math.sqrt(1 - s * s), a = i * g + turn; out.push(new T.Vector3(Math.cos(a) * s, Math.sin(a) * s, Math.max(0.08, z)).normalize()); } // more of them high up, as the sky lights more from there
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  function makeTargets(w, h) {
    const t = { w, h, pass: new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: true }), acc: [0, 1].map(() => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false })) };
    return t;
  }
  function drop(t) { t.pass?.dispose(); t.acc.forEach(a => a?.dispose()); }
  // One more render into the average; i: its number, from 0
  function pass(t, i, cam, total) {
    if (i === 0) sky = skySet(2 * total);
    const kd = keyDir(), j = new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(i ? 0.09 : 0); // the key light's size: about 3°
    fit(key1, kd.add(j).normalize(), 4096);
    skyL.forEach((l, k) => fit(l, sky[(2 * i + k) % sky.length], 2048));
    const jx = i ? Math.random() - 0.5 : 0, jy = i ? Math.random() - 0.5 : 0; // a fraction of a pixel, so the edges are smooth
    cam.setViewOffset(t.w, t.h, jx, jy, t.w, t.h);
    r.setRenderTarget(t.pass); r.render(scene, cam);
    cam.clearViewOffset();
    mix.uniforms.a.value = t.acc[i % 2].texture; mix.uniforms.b.value = t.pass.texture; mix.uniforms.w.value = 1 / (i + 1);
    quad.material = mix; r.setRenderTarget(t.acc[(i + 1) % 2]); r.render(quadScene, quadCam);
    return t.acc[(i + 1) % 2];
  }
  function present(src, to = null) { show.uniforms.a.value = src.texture; quad.material = show; r.setRenderTarget(to); r.render(quadScene, quadCam); }

  // Called by the view instead of its own 3D drawing
  function render() {
    build();
    const s = r.getDrawingBufferSize(new T.Vector2()), w = s.x, h = s.y;
    if (targets.w !== w || targets.h !== h) { drop(targets); Object.assign(targets, makeTargets(w, h)); }
    n = 0;
    view.cam.updateMatrixWorld(); view.scene.updateMatrixWorld(); // the volumes are still picked with the mouse
    present(pass(targets, n++, view.cam, LIVE));
    r.setRenderTarget(null);
    if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  }
  function tick() {
    if (!on || view.mode !== '3d' || busy || n >= LIVE) { ticking = false; return; }
    let src = null;
    for (let k = 0; k < 2 && n < LIVE; k++) src = pass(targets, n++, view.cam, LIVE);
    present(src); r.setRenderTarget(null);
    requestAnimationFrame(tick);
  }

  // ---------- PNG ----------
  async function png() {
    if (!on || busy) return;
    if (!ctx.opt().buildings.length) return ctx.toast('Nothing to show yet: draw a building first.');
    busy = true;
    ctx.toast('Making the model view…', 60000);
    const gl = r.getContext(), most = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 8192);
    const a = view.w / view.h, L = Math.min(LONG, most), w = Math.round(a >= 1 ? L : L * a), h = Math.round(a >= 1 ? L / a : L);
    const t = makeTargets(w, h), out = new T.WebGLRenderTarget(w, h);
    try {
      build();
      view.cam.updateMatrixWorld();
      let src = null;
      for (let i = 0; i < PRINT; i++) { src = pass(t, i, view.cam, PRINT); if (i % 4 === 3) await new Promise(ok => requestAnimationFrame(ok)); }
      present(src, out);
      const px = new Uint8Array(w * h * 4);
      await r.readRenderTargetPixelsAsync(out, 0, 0, w, h, px);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'), img = g.createImageData(w, h);
      for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // WebGL reads from the bottom up
      g.putImageData(img, 0, 0);
      const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
      const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const name = `${(ctx.opt().name || 'Option').replace(/[\\/:*?"<>|]/g, '-').trim()} - Model view - ${day}.png`;
      await save(blob, name, `${w} × ${h} px`);
    } catch (e) { ctx.toast(`The PNG could not be made: ${e.message}`, 8000); }
    finally { drop(t); out.dispose(); r.setRenderTarget(null); busy = false; view.draw(); }
  }
  async function save(blob, name, what) {
    try {
      if (window.showSaveFilePicker) {
        const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
        ctx.toast(`Saved ${h.name} (${what}).`, 6000);
      } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        ctx.toast(`Saved to your downloads folder (${what}).`, 6000);
      }
    } catch (e) { if (e.name !== 'AbortError') ctx.toast(`Not saved: ${e.message}`, 8000); else ctx.toast('Not saved.', 2000); }
  }

  function set(v) { on = !!v; view.draw(); }
  function setSize(s) { if (!PLINTHS[s]) return; size = s; localStorage.setItem('kca-plinth', s); view.draw(); }
  return { render, png, set, setSize, get on() { return on; }, get size() { return size; }, get busy() { return busy; } };
}
