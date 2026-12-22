// Sketch view: the 3D view as a pen drawing on paper, in the style of the office's competition sketches: white roofs
// and warm grey walls with a pale wash of the use, storeys as fine lines, pen lines that waver and run a little past
// the corners, the context in light grey, a green wash and trees on the site. It moves live as the normal 3D, and
// Export PNG saves it at high resolution. With Sun on, the shadows are laid as a wash.
// Every line is a strip bent on the graphics card, always in the same way, so it does not shake while the view turns.
// Line widths are a share of the picture, so the PNG looks as the screen does. Nothing here changes the option.
import * as T from '../lib/three.module.js';
import { View, cutShadow } from './view.js';
import { tierLevels, useOf, zoneBands, courtsOf } from './model.js';
import { inside, signedArea } from './geom.js';
import { contours } from './terr.js';
import { cutLine } from './crop.js';
import { savePng, pngName } from './mview.js';

const TILE = 2048; // the largest piece of a PNG rendered at once
const REF = 1500; // widths below are in pixels of a picture this long
const LIGHT = [-0.4509, 0.5511, 0.7014]; // from the north-west, high
const MOST_LINES = 150000; // underlay and contour lines drawn, at most
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const PAPER = rgb('#f5f0e6'), PEN = rgb('#2b2723'), PENCIL = rgb('#6f6860'), CTXLINE = rgb('#a69f95'), STREET = rgb('#7f786d');
const CUT = rgb('#8d8478'); // what the section box cuts
const LIT = rgb('#fbf8f1'), SHADE = rgb('#b9b0a2'), GREEN = lerp(PAPER, rgb('#c9d7a8'), 0.55), ROOFGARDEN = rgb('#d3e0b4');
export const SKETCH = { line: 1, hand: 1, colours: true, green: true, under: true }; // as first shown

// ---------- kept apart so it can be tested ----------
// The settings of this computer, each within its limits
export function readSketch(s) {
  const o = { ...SKETCH, ...(s && typeof s === 'object' ? s : {}) };
  const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  return { line: num(o.line, 0.5, 2.5, 1), hand: num(o.hand, 0, 2.5, 1), colours: !!o.colours, green: !!o.green, under: !!o.under };
}
// The colour of a face of ours with normal n; tint: the use's colour, or null
export function wallColour(n, tint, wash = 0.45) {
  const lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
  if (Math.abs(n[2]) > 0.7) return LIT;
  const c = LIT.map((v, i) => Math.min(1, v * (0.35 + 0.65 * lam) + SHADE[i] * (0.65 - 0.65 * lam)));
  return tint ? lerp(c, lerp(tint, [1, 1, 1], 0.4), wash) : c;
}
// The edges of a prism: [a, b, soft, n1, n2] with points [x, y, z]. A side edge between two nearly aligned walls (a
// curve drawn as short sides) is soft: drawn only where it is the outline of the building; n1, n2: the walls' normals
export function prismEdges(ring, z0, z1) {
  const p = signedArea(ring) < 0 ? [...ring].reverse() : ring, n = p.length, out = [];
  const nor = p.map((a, i) => { const b = p[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
  p.forEach((a, i) => {
    const b = p[(i + 1) % n], m = nor[(i + n - 1) % n], k = nor[i];
    out.push([[...a, z0], [...b, z0], false], [[...a, z1], [...b, z1], false], [[...a, z0], [...a, z1], m[0] * k[0] + m[1] * k[1] > 0.95, m, k]);
  });
  return out;
}
// Height of the terrain at a point as its mesh is drawn, two triangles a cell, in m AOD, or null
export function meshAt(t, e, n) {
  const fx = (e - t.x0) / t.step, fy = (n - t.y0) / t.step, i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= t.nx - 1 || j >= t.ny - 1) return null;
  const q = (a, b) => t.z[b * t.nx + a], a = q(i, j), b = q(i + 1, j), c = q(i, j + 1), d = q(i + 1, j + 1), u = fx - i, v = fy - j;
  if ([a, b, c, d].some(x => x === null)) return null;
  return t.base + (u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v) / 10;
}
// Trees for the look of the drawing: spread over the sites, clear of every building; always the same for a site
export function siteTrees(sites, blocks, most = 500) {
  const out = [], pad = 4;
  let a = 7;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const box = r => [Math.min(...r.map(q => q[0])), Math.min(...r.map(q => q[1])), Math.max(...r.map(q => q[0])), Math.max(...r.map(q => q[1]))];
  const near = (q, r) => r.some((c, i) => { const d = r[(i + 1) % r.length], ux = d[0] - c[0], uy = d[1] - c[1], k = Math.max(0, Math.min(1, ((q[0] - c[0]) * ux + (q[1] - c[1]) * uy) / (ux * ux + uy * uy || 1))); return Math.hypot(q[0] - c[0] - ux * k, q[1] - c[1] - uy * k) < pad; });
  const area = sites.reduce((s, r) => s + Math.abs(signedArea(r)), 0), bl = blocks.map(r => ({ r, b: box(r) }));
  const signed = signedArea([[0, 0], [1, 0], [1, 1], [0, 1]]); // 1 or 2, as the function counts
  for (const s of sites) {
    const b = box(s), want = Math.min(most * Math.abs(signedArea(s)) / (area || 1), Math.abs(signedArea(s) / signed) / 220);
    let got = 0;
    for (let i = 0; i < want * 12 && got < want; i++) {
      const q = [b[0] + rnd() * (b[2] - b[0]), b[1] + rnd() * (b[3] - b[1])], r = 2.4 + rnd() * 1.8, h = 6.5 + rnd() * 3.5;
      if (!inside(q, s) || out.some(t => Math.hypot(t.p[0] - q[0], t.p[1] - q[1]) < 4.5)) continue;
      if (bl.some(({ r: k, b: e }) => q[0] > e[0] - pad && q[0] < e[2] + pad && q[1] > e[1] - pad && q[1] < e[3] + pad && (inside(q, k) || near(q, k)))) continue;
      out.push({ p: q, r, h }); got++;
    }
  }
  return out;
}

// ---------- the shaders ----------
const HASH = 'float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); } float wave(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f) * 2.0 - 1.0; }';
const GRAIN = `uniform vec2 goff; uniform float unit;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float grain() { vec2 p = (gl_FragCoord.xy + goff) / (unit * 2.4), i = floor(p), f = fract(p); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y) - 0.5; }`;
const STROKE_V = `attribute vec3 a, b, col; attribute vec4 sty, nn; attribute vec2 way;
  uniform vec2 res; uniform float unit, line, hand; varying vec3 vC; varying float vA, vD, vW;
  #include <clipping_planes_pars_vertex>
  ${HASH}
  void main() {
    float seed = sty.w, L = distance(a, b); vec3 d = (b - a) / max(L, 1e-6);
    float o = way.x * min(L * 0.045, 2.5) * min(hand, 1.0);
    vec4 va = modelViewMatrix * vec4(a - d * o * hash(seed + 1.7), 1.0), vb = modelViewMatrix * vec4(b + d * o * hash(seed + 5.3), 1.0);
    bool persp = projectionMatrix[2][3] < -0.5; float nearZ = -1.5;
    vC = col; vD = 0.0; vW = 1.0; vA = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    if (persp) {
      if (va.z > nearZ && vb.z > nearZ) return;
      if (va.z > nearZ) va = mix(va, vb, (nearZ - va.z) / (vb.z - va.z)); else if (vb.z > nearZ) vb = mix(vb, va, (nearZ - vb.z) / (va.z - vb.z));
    }
    if (way.y > 0.5) { // a soft edge: only as the outline
      vec3 toCam = persp ? -(modelViewMatrix * vec4(a, 1.0)).xyz : vec3(0.0, 0.0, 1.0);
      if (dot(normalMatrix * vec3(nn.xy, 0.0), toCam) * dot(normalMatrix * vec3(nn.zw, 0.0), toCam) > 0.0) return;
    }
    vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;
    vec2 sa = ca.xy / ca.w * res * 0.5, sb = cb.xy / cb.w * res * 0.5, dir = sb - sa; float Lp = length(dir);
    dir = Lp > 1e-4 ? dir / Lp : vec2(1.0, 0.0);
    float t = position.x, f = clamp(L / 5.0, 1.5, 9.0), amp = 1.65 * unit * hand * sty.z * min(1.0, Lp / (45.0 * unit));
    float env = min(1.0, 5.0 * min(t, 1.0 - t));
    float off = (wave(seed * 7.0 + t * f) * 0.75 + wave(seed * 3.0 + t * f * 2.7) * 0.25) * env * amp + (hash(seed + 9.1) - 0.5) * 0.7 * amp * way.x;
    float w = max(sty.x * unit * line * (1.0 + 0.22 * wave(seed + t * f * 1.6)), 0.05), wd = max(w, 1.0);
    vec4 v = mix(va, vb, t);
    float m = 2.0 * unit * (persp ? -v.z : 1.0) * 2.0 / (projectionMatrix[1][1] * res.y) + 0.03; // towards the eye by about two pixels, so its own wall does not hide it
    vec4 mvPosition = v;
    #include <clipping_planes_vertex>
    if (persp) v.xyz *= max(0.5, 1.0 + m / v.z); else v.z += m;
    vec4 c = projectionMatrix * v;
    vW = wd; vD = position.y * (wd * 0.5 + 1.0); vA = sty.y * w / wd;
    c.xy += (vec2(-dir.y, dir.x) * (off + vD) + dir * position.z) / (res * 0.5) * c.w;
    gl_Position = c;
  }`;
const CLIP_F = '\n#include <clipping_planes_pars_fragment>\n', CLIPPED = '\n#include <clipping_planes_fragment>\n'; // for the section box (section.js)
const CLIP_V = '\n#include <clipping_planes_pars_vertex>\n', PLACE = '\nvec4 mvPosition = modelViewMatrix * vec4(position, 1.0);\n#include <clipping_planes_vertex>\n';
const STROKE_F = 'varying vec3 vC; varying float vA, vD, vW;' + CLIP_F + 'void main() {' + CLIPPED + 'float k = clamp(vW * 0.5 + 0.5 - abs(vD), 0.0, 1.0) * vA; if (k < 0.004) discard; gl_FragColor = vec4(vC, k); }';
const TREE_V = `attribute vec3 at; attribute vec2 rs; uniform vec2 res; uniform float unit, line; varying vec3 vC;
  #include <clipping_planes_pars_vertex>
  ${HASH}
  void main() { // a ragged crown that always faces the eye; position: angle number, how far out, 1 for its outline
    float n = mod(position.x, 22.0), g = n / 22.0 * 6.28318, r = rs.x * (1.0 + 0.24 * (hash(n + rs.y * 31.0) - 0.5) + 0.1 * sin(g * 3.0 + rs.y));
    vec4 v = modelViewMatrix * vec4(at, 1.0); bool persp = projectionMatrix[2][3] < -0.5;
    float px = (persp ? -v.z : 1.0) * 2.0 / (projectionMatrix[1][1] * res.y);
    float q = position.y * r + (position.z > 0.5 ? max(0.9 * line * unit, 0.8) * px : 0.0);
    v.xy += vec2(cos(g), sin(g) * 0.92) * q; if (position.z > 0.5) v.z -= 0.05;
    vC = position.z > 0.5 ? vec3(0.31, 0.42, 0.227) : mix(vec3(0.6157, 0.7255, 0.4784), vec3(0.70, 0.79, 0.56), hash(rs.y * 3.3) * 0.5);
    vec4 mvPosition = v;
    #include <clipping_planes_vertex>
    gl_Position = projectionMatrix * v;
  }`;

// ctx: view, opt(), terrainOn(), contextOn(), treesOn(), step() (contour interval, m), ground(), pngSize(), toast(text, ms)
export function makeSketchView(ctx) {
  const { view } = ctx, r = view.r;
  const set = readSketch((() => { try { return JSON.parse(localStorage.getItem('kca-sketch') || '{}'); } catch { return {}; } })());
  let on = false, busy = false, scene = null, key = '', ver = 0, sphere = new T.Sphere(new T.Vector3(), 50), reach = sphere;
  const uni = { res: { value: new T.Vector2(1, 1) }, goff: { value: new T.Vector2() }, unit: { value: 1 }, line: { value: 1 }, hand: { value: 1 } };

  const fillMat = (offset, extra = {}) => new T.ShaderMaterial({ uniforms: uni, clipping: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
    vertexShader: 'attribute vec3 col; varying vec3 vC;' + CLIP_V + 'void main() { vC = col;' + PLACE + 'gl_Position = projectionMatrix * mvPosition; }',
    fragmentShader: `varying vec3 vC; ${GRAIN} ${CLIP_F} void main() { ${CLIPPED} gl_FragColor = vec4(vC * (1.0 + 0.022 * grain()), 1.0); }`, ...extra });
  const mat = {
    paper: new T.ShaderMaterial({ uniforms: uni, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: `${GRAIN} void main() { gl_FragColor = vec4(vec3(${PAPER.map(v => v.toFixed(4)).join(', ')}) * (1.0 + 0.036 * grain()), 1.0); }` }),
    solid: fillMat(1), zone: fillMat(0), wash: fillMat(3),
    ground: fillMat(4, { uniforms: { ...uni, mask: { value: null }, area: { value: new T.Vector4(0, 0, 1, 1) } }, // the terrain; the sites are painted on it from a picture of them (mask), which covers area: x, y, width, height
      vertexShader: 'varying vec2 vP;' + CLIP_V + 'void main() { vP = position.xy;' + PLACE + 'gl_Position = projectionMatrix * mvPosition; }',
      fragmentShader: `varying vec2 vP; uniform sampler2D mask; uniform vec4 area; ${GRAIN} ${CLIP_F} void main() { ${CLIPPED} vec2 q = (vP - area.xy) / area.zw; float k = q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 ? texture2D(mask, q).r : 0.0;
        gl_FragColor = vec4(mix(vec3(${PAPER.join(', ')}), vec3(${GREEN.join(', ')}), k) * (1.0 + 0.036 * grain()), 1.0); }` }),
    stroke: new T.ShaderMaterial({ uniforms: uni, clipping: true, vertexShader: STROKE_V, fragmentShader: STROKE_F, transparent: true, depthWrite: false, side: T.DoubleSide }),
    strokeC: new T.ShaderMaterial({ uniforms: uni, vertexShader: STROKE_V, fragmentShader: STROKE_F, transparent: true, depthWrite: false, side: T.DoubleSide }), // the lines on the cut faces, not cut themselves
    tree: new T.ShaderMaterial({ uniforms: uni, clipping: true, vertexShader: TREE_V, fragmentShader: 'varying vec3 vC;' + CLIP_F + 'void main() {' + CLIPPED + 'gl_FragColor = vec4(vC, 1.0); }', side: T.DoubleSide }),
    cut: fillMat(1), edge: fillMat(1), // the cut faces of the section box, and the ground's
    shadow: new T.ShadowMaterial({ opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: T.DoubleSide }),
  };
  mat.shadowG = mat.shadow.clone(); // on the ground, which the model extent cuts too
  for (const m of [mat.shadow, mat.shadowG]) m.color.setRGB(0.30, 0.27, 0.25, T.LinearSRGBColorSpace);
  const towards = { value: new T.Vector3(0, 0, 1) }; // the sun
  mat.shadow.onBeforeCompile = mat.shadowG.onBeforeCompile = s => { cutShadow(s); // the colours here are final, on screen and in the PNG; a wall turned from the sun is all in shade, and one it only grazes nearly so
    s.uniforms.towards = towards;
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vNo; void main() { vNo = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <colorspace_fragment>', '').replace('void main() {', 'varying vec3 vNo; uniform vec3 towards; void main() {')
      .replace('getShadowMask()', '(abs(vNo.z) > 0.7 ? getShadowMask() : min(getShadowMask(), smoothstep(0.02, 0.25, dot(normalize(vNo), towards))))');
  };
  const sunL = new T.DirectionalLight('#ffffff', 1);
  sunL.castShadow = true; sunL.shadow.mapSize.set(4096, 4096); sunL.shadow.bias = -0.0004;

  const paint = rings => { // the sites as white shapes on black, for the terrain
    const u = mat.ground.uniforms, pts = rings.flat(), c = document.createElement('canvas'), g = c.getContext('2d');
    u.mask.value?.dispose();
    const x0 = pts.length ? Math.min(...pts.map(q => q[0])) - 2 : 0, y0 = pts.length ? Math.min(...pts.map(q => q[1])) - 2 : 0, w = pts.length ? Math.max(...pts.map(q => q[0])) + 2 - x0 : 1, h = pts.length ? Math.max(...pts.map(q => q[1])) + 2 - y0 : 1;
    const k = pts.length ? 4096 / Math.max(w, h) : 4; c.width = Math.max(4, Math.round(w * k)); c.height = Math.max(4, Math.round(h * k));
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff';
    for (const s of rings) { g.beginPath(); s.forEach((q, i) => { const p = [(q[0] - x0) / w * c.width, (1 - (q[1] - y0) / h) * c.height]; i ? g.lineTo(...p) : g.moveTo(...p); }); g.closePath(); g.fill(); }
    u.mask.value = new T.CanvasTexture(c); u.mask.value.anisotropy = 8; u.area.value.set(x0, y0, w, h);
  };
  const strip = n => { // the strip every line is made from: along 0-1, across -1 to 1
    const g = new T.InstancedBufferGeometry(), p = [], ix = [];
    for (let i = 0; i <= n; i++) p.push(i / n, -1, 0, i / n, 1, 0);
    for (let i = 0; i < n; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g;
  };
  const crown = () => {
    const g = new T.InstancedBufferGeometry(), p = [], ix = [];
    for (const e of [1, 0]) { const at = p.length / 3; p.push(0, 0, 0); for (let i = 0; i <= 22; i++) p.push(i, 1, e); for (let i = 1; i <= 22; i++) ix.push(at, at + i, at + i + 1); } // the outline: a slightly larger one behind
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g;
  };

  const b3 = view.build3d.bind(view);
  view.build3d = (...a) => { b3(...a); ver++; };

  // ---------- the drawing ----------
  function build() {
    const k = JSON.stringify([ver, view.o, set.colours, set.green, set.under, !!view.sunVec, ctx.terrainOn(), ctx.contextOn(), ctx.treesOn(), ctx.step(), ctx.ground(), view.crop?.key, view.drapeKey?.(), view.linesVer, view.underlays.map(u => [u.name, u.on, u.layers.map(l => (l.on ? 1 : 0)).join('')])]);
    if (scene && k === key) return;
    if (scene) scene.traverse(m => m.geometry?.dispose());
    key = k; scene = new T.Scene(); scene.add(sunL, sunL.target);
    const o = view.o, p = ctx.opt().project, loc = q => [q[0] - o[0], q[1] - o[1]], all = new T.Box3();
    const bg = new T.Mesh(new T.PlaneGeometry(2, 2), mat.paper); bg.frustumCulled = false; bg.renderOrder = -10; scene.add(bg);
    let seed = 0;
    const sets = { cut: { n: 4, a: [], b: [], col: [], sty: [], nn: [], way: [] }, pen: { n: 14, a: [], b: [], col: [], sty: [], nn: [], way: [] }, fine: { n: 4, a: [], b: [], col: [], sty: [], nn: [], way: [] } };
    // a line from a to b; w: width in pixels of a 1,500 px picture, over: runs past its ends, e: from prismEdges
    const stroke = (to, a, b, col, w, alpha, hand = 1, over = 1, e = null) => {
      const s = sets[to]; seed = (seed + 0.6180339887) % 97;
      s.a.push(a[0], a[1], a[2]); s.b.push(b[0], b[1], b[2]); s.col.push(col[0], col[1], col[2]); s.sty.push(w, alpha, hand, seed);
      s.way.push(over, e?.[2] ? 1 : 0); if (e?.[3]) s.nn.push(e[3][0], e[3][1], e[4][0], e[4][1]); else s.nn.push(0, 0, 0, 0);
    };
    const pen = (e, col, w, twice) => { stroke('pen', e[0], e[1], col, w, 1, 1, 1, e); if (twice) stroke('pen', e[0], e[1], col, w * 0.55, 0.55, 1.4, 1, e); };
    const fills = { solid: { p: [], c: [] }, zone: { p: [], c: [] } };
    const fill = (to, g, z, colour) => { // every triangle in the colour of its face
      const q = g.getAttribute('position').array, f = fills[to];
      for (let i = 0; i < q.length; i += 9) {
        const u = [q[i + 3] - q[i], q[i + 4] - q[i + 1], q[i + 5] - q[i + 2]], v = [q[i + 6] - q[i], q[i + 7] - q[i + 1], q[i + 8] - q[i + 2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, c = colour(n.map(x => x / l));
        for (let j = 0; j < 9; j += 3) { f.p.push(q[i + j], q[i + j + 1], q[i + j + 2] + z); f.c.push(c[0], c[1], c[2]); }
      }
      g.dispose();
    };

    // Our buildings
    const blocks = [];
    for (const b of ctx.opt().buildings) {
      const lv = tierLevels(b, view.rules);
      for (const t of b.tiers) {
        const l = lv.get(t.id); if (!l) continue;
        blocks.push(t.outline.points);
        const tint = id => (set.colours && id !== 'residential' ? rgb(useOf(id).colour) : null), own = tint(t.use);
        const garden = set.green && b.tiers.some(x => x.on === t.id); // the roof of a podium
        fill('solid', View.solid(t, l, o), l.from, n => (garden && n[2] > 0.7 ? ROOFGARDEN : wallColour(n, own)));
        if (set.colours && !t.on && t.groundZones?.length) for (const band of zoneBands(t)) if (band.zones.length) for (const z of view.zones(t, band.s0)?.parts || []) for (const q of z.pieces) {
          const s = new T.Shape(q.map(v => new T.Vector2(...loc(v)))), ztint = tint(z.use);
          fill('zone', new T.ExtrudeGeometry(s, { depth: l.floors[band.s1] - l.floors[band.s0] - 0.02, bevelEnabled: false }), l.floors[band.s0] + 0.01, n => wallColour(n, ztint));
        }
        for (const ring of [t.outline.points, ...courtsOf(t).map(c => c.points)]) {
          const q = ring.map(loc);
          for (const e of prismEdges(q, l.from, l.to)) pen(e, PEN, 1.6, true);
          for (const z of l.floors) if (z > l.from + 0.5 && z < l.to - 0.5) q.forEach((v, i) => stroke('pen', [...v, z], [...q[(i + 1) % q.length], z], PENCIL, 0.42, 0.75, 0.5, 0));
        }
      }
    }
    // The context
    if (ctx.contextOn()) for (const x of view.crop ? view.crop.context() : p.context || []) {
      if (!(x.points?.length > 2)) continue;
      const z0 = x.base || 0;
      blocks.push(x.points);
      fill('solid', View.solid({ outline: { points: x.points }, courts: [] }, { from: 0, to: x.h }, o), z0, n => {
        const g = Math.abs(n[2]) > 0.7 ? 0.9 : 0.8 + 0.12 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1]);
        return [0.5 * g + 0.48, 0.4925 * g + 0.47, 0.48 * g + 0.45];
      });
      for (const e of prismEdges(x.points.map(loc), z0, z0 + x.h)) stroke('fine', e[0], e[1], CTXLINE, 0.5, 1, 0.8, 0.5, e);
    }
    const mesh = (P, C, m, idx) => {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); if (C) g.setAttribute('col', new T.Float32BufferAttribute(C, 3)); if (idx) g.setIndex(idx); g.computeVertexNormals(); // the shadows need the normals
      const x = new T.Mesh(g, m); scene.add(x); g.computeBoundingBox(); return x;
    };
    let ground = null; // the last of them, the ground
    const takes = []; // what the shadows fall on
    for (const [k2, f] of Object.entries(fills)) if (f.p.length) { const m = mesh(f.p, f.c, mat[k2]); m.castShadow = k2 === 'solid'; all.union(m.geometry.boundingBox); if (m.castShadow) takes.push(m.geometry); }

    // What the section box and the model extent cut, in solid tones, with a firm outline
    const F = view.crop?.faces() || null, within = (a, b) => (F ? cutLine(a, b, F) : [a, b]), cut = view.crop?.cuts();
    if (cut) {
      const lay = (l, col, m) => { if (!l.length) return; const P = [], C = []; for (const q of l) { P.push(...loc(q), q[2]); C.push(...col); } all.union(mesh(P, C, m).geometry.boundingBox); };
      const line3 = (l, col, w, to = 'cut') => { for (const [a, b] of l) stroke(to, [...loc(a), a[2]], [...loc(b), b[2]], col, w, 1, 0.4, 0); };
      for (const x of cut.ours) { lay(x.tris, set.colours && x.use !== 'residential' ? lerp(rgb(useOf(x.use).colour), CUT, 0.45) : CUT, mat.cut); line3(x.lines, PEN, 1.1); }
      if (ctx.contextOn()) { lay(cut.context.tris, lerp(CUT, PAPER, 0.4), mat.cut); line3(cut.context.lines, PENCIL, 0.7); }
      lay(cut.ground.tris, lerp(CUT, PAPER, 0.62), mat.cut); line3(cut.ground.lines, PENCIL, 0.8); lay(cut.rim.tris, lerp(CUT, PAPER, 0.62), mat.edge); line3(cut.rim.lines, PENCIL, 0.8, 'fine');
    }

    // The ground: bare paper, or the terrain with its contours; the site in a green wash
    const tr = ctx.terrainOn() ? p.terrain : null, g0 = ctx.ground(), high = q => { const h = tr ? meshAt(tr, q[0], q[1]) : null; return h === null ? 0 : h - g0; };
    const sites = [...(Array.isArray(p.sites) ? p.sites : []), ...(p.site ? [p.site] : [])].map(s => s?.points).filter(s => s?.length > 2);
    if (tr) {
      const P = [], ix = [];
      for (let j = 0; j < tr.ny; j++) for (let i = 0; i < tr.nx; i++) {
        const v = tr.z[j * tr.nx + i], q = [tr.x0 + i * tr.step, tr.y0 + j * tr.step];
        P.push(...loc(q), v === null ? 0 : tr.base + v / 10 - g0 - 0.05);
      }
      for (let j = 0; j < tr.ny - 1; j++) for (let i = 0; i < tr.nx - 1; i++) { const a = j * tr.nx + i, b = a + 1, c = a + tr.nx, d = c + 1; if (F && F.some(f => [[0, 0], [1, 0], [0, 1], [1, 1]].every(([u, v]) => (tr.x0 + (i + u) * tr.step - f.p[0]) * f.n[0] + (tr.y0 + (j + v) * tr.step - f.p[1]) * f.n[1] < 0))) continue; if ([a, b, c, d].every(q => tr.z[q] !== null)) ix.push(a, b, d, a, d, c); }
      ground = mesh(P, null, mat.ground, ix).geometry; takes.push(ground);
      paint(set.green ? sites.map(s => s.map(loc)) : []);
      const c = contours(tr, ctx.step()); let n = 0;
      for (const [ls, w, al] of [[c.major, 0.6, 0.6], [c.lines, 0.4, 0.4]]) for (const q of ls) { if (n > MOST_LINES) break; const l = within([q[0], q[1]], [q[2], q[3]]); if (!l) continue; n++; stroke('fine', [...loc(l[0]), q[4] - g0], [...loc(l[1]), q[4] - g0], CTXLINE, w, al, 0, 0); }
    }
    for (const s of sites) {
      const n = s.length;
      if (set.green && !tr) {
        const g = new T.ShapeGeometry(new T.Shape(s.map(q => new T.Vector2(...loc(q))))), q = g.getAttribute('position').array, ix = [...g.index.array];
        const P = [], C = []; for (let i = 0; i < q.length; i += 3) { P.push(q[i], q[i + 1], -0.05); C.push(...GREEN); }
        const m = mesh(P, C, mat.wash, ix); all.union(m.geometry.boundingBox); g.dispose();
      }
      s.forEach((a, i) => { // its outline, in short pieces over the terrain
        const b = s[(i + 1) % n], k2 = tr ? Math.min(100, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6))) : 1, at = j => { const q = [a[0] + (b[0] - a[0]) * j / k2, a[1] + (b[1] - a[1]) * j / k2]; return [...loc(q), high(q) + 0.15]; };
        for (let j = 0; j < k2; j++) stroke('pen', at(j), at(j + 1), PENCIL, 0.8, 0.9, tr ? 0.4 : 1, tr ? 0 : 0.6);
      });
    }
    // The underlay, as thin street lines
    if (set.under) {
      let n = 0;
      for (const u of view.underlays) if (u.on && u.segs?.length) for (let i = 0; i < u.segLayer.length && n < MOST_LINES; i++) {
        if (!u.layers[u.segLayer[i]]?.on) continue;
        const l = within([u.segs[i * 4], u.segs[i * 4 + 1]], [u.segs[i * 4 + 2], u.segs[i * 4 + 3]]); if (!l) continue;
        const [a, b] = l, drape = tr && view.drapeKey?.(), k2 = drape ? Math.min(100, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6))) : 1;
        const at = j => { const q = [a[0] + (b[0] - a[0]) * j / k2, a[1] + (b[1] - a[1]) * j / k2]; return [...loc(q), drape ? high(q) + 0.12 : 0]; };
        for (let j = 0; j < k2; j++, n++) stroke('fine', at(j), at(j + 1), STREET, 0.55, 0.7, 0.6, 0);
      }
    }
    // Trees: the ones of the context, and some on the site for the look of the drawing
    const plants = [];
    if (ctx.treesOn()) for (const t of p.trees || []) if (!view.crop || view.crop.inside(t.p)) plants.push({ p: t.p, r: t.r, h: t.h, z: t.aod - g0 });
    if (set.green) for (const t of siteTrees(sites, blocks)) if (!plants.some(q => Math.hypot(q.p[0] - t.p[0], q.p[1] - t.p[1]) < q.r + t.r)) plants.push({ ...t, z: high(t.p) });
    if (plants.length) {
      const g = crown(), at = [], rs = [];
      plants.forEach((t, i) => { const q = loc(t.p), c = t.z + Math.max(t.h - t.r, t.r * 0.8); at.push(...q, c); rs.push(t.r, i % 89 + 0.37); stroke('fine', [...q, t.z], [...q, c - t.r * 0.5], rgb('#5b4a3a'), 0.65, 1, 0.5, 0); });
      g.setAttribute('at', new T.InstancedBufferAttribute(new Float32Array(at), 3)); g.setAttribute('rs', new T.InstancedBufferAttribute(new Float32Array(rs), 2));
      const m = new T.Mesh(g, mat.tree); m.frustumCulled = false; scene.add(m);
    }
    for (const s of Object.values(sets)) if (s.a.length) {
      const g = strip(s.n);
      for (const [k2, w] of [['a', 3], ['b', 3], ['col', 3], ['sty', 4], ['nn', 4], ['way', 2]]) g.setAttribute(k2, new T.InstancedBufferAttribute(new Float32Array(s[k2]), w));
      const m = new T.Mesh(g, s === sets.cut ? mat.strokeC : mat.stroke); m.frustumCulled = false; m.renderOrder = s === sets.pen ? 3 : 2; scene.add(m);
    }
    if (all.isEmpty()) all.set(new T.Vector3(-50, -50, 0), new T.Vector3(50, 50, 20));
    sphere = all.getBoundingSphere(new T.Sphere());
    const x = view.extent; reach = sphere.clone(); // the shadows: sharp round the scheme, none far away in a large context
    if (x && x.r * 5 + 100 < sphere.radius) reach.set(new T.Vector3(x.c[0], x.c[1], x.top / 2), x.r * 5 + 100);
    if (view.sunVec) { // the shadows, over the faces and the ground
      if (!tr) { const g = new T.PlaneGeometry(sphere.radius * 12, sphere.radius * 12); g.translate(sphere.center.x, sphere.center.y, -0.04); ground = g; takes.push(g); }
      for (const g of takes) { const m = new T.Mesh(g, g === ground ? mat.shadowG : mat.shadow); m.receiveShadow = true; m.renderOrder = 1; m.frustumCulled = false; scene.add(m); }
    }
  }

  // w, h: the whole picture in pixels; off: the piece of it to draw { x, y, size }
  function draw(target, w, h, off = null) {
    const c = view.cam, tw = off ? off.size : w, th = off ? off.size : h;
    sunL.visible = !!view.sunVec;
    if (view.sunVec) {
      const d = new T.Vector3(...view.sunVec).normalize(), R = reach.radius + 2, s = sunL.shadow.camera; towards.value.copy(d);
      sunL.target.position.copy(reach.center); sunL.position.copy(reach.center).addScaledVector(d, R + 10);
      s.left = s.bottom = -R; s.right = s.top = R; s.near = 1; s.far = 2 * R + 20; s.updateProjectionMatrix();
      sunL.shadow.normalBias = 2 * R / 4096 * 2;
    }
    uni.res.value.set(tw, th); uni.unit.value = Math.max(w, h) / REF; uni.line.value = set.line; uni.hand.value = set.hand;
    uni.goff.value.set(off ? off.x : 0, off ? h - off.y - th : 0); // the grain of the paper goes on from piece to piece
    if (off) c.setViewOffset(w, h, off.x, off.y, tw, th);
    if (view.crop) { const P = view.crop.planes; view.crop.aim(); for (const [k, a] of [['solid', P.sec], ['zone', P.sec], ['wash', P.sec], ['stroke', P.sec], ['tree', P.sec], ['shadow', P.sec], ['edge', P.sec], ['ground', P.both], ['shadowG', P.both]]) { mat[k].clippingPlanes = a; mat[k].clipShadows = true; } }
    r.setRenderTarget(target); r.render(scene, c); r.setRenderTarget(null);
    if (off) c.clearViewOffset();
  }
  // Called by the view instead of its own 3D drawing
  function render() {
    if (busy) return;
    build();
    view.cam.updateMatrixWorld(); view.scene.updateMatrixWorld(); // the volumes are still picked with the mouse
    const s = r.getDrawingBufferSize(new T.Vector2());
    draw(null, s.x, s.y);
  }

  // ---------- PNG ----------
  // The view as it is now, on a canvas of w x h pixels, in tiles; also for Presentation (pres.js)
  async function picture(w, h) {
    build(); busy = true;
    const size = Math.min(TILE, r.capabilities.maxTextureSize);
    const out = new T.WebGLRenderTarget(size, size, { samples: 4 }), px = new Uint8Array(size * size * 4), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    try {
      view.cam.updateMatrixWorld();
      for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
        draw(out, w, h, { x, y, size });
        await r.readRenderTargetPixelsAsync(out, 0, 0, size, size, px);
        const img = g.createImageData(size, size);
        for (let k = 0; k < size; k++) img.data.set(px.subarray((size - 1 - k) * size * 4, (size - k) * size * 4), k * size * 4); // WebGL counts rows from the bottom
        g.putImageData(img, x, y);
      }
      return c;
    } finally { out.dispose(); busy = false; view.draw(); }
  }
  async function png() {
    if (!on || busy) return;
    if (!ctx.opt().buildings.length) return ctx.toast('Nothing to show yet: draw a building first.');
    ctx.toast('Making the sketch…', 60000);
    const a = view.w / view.h, L = ctx.pngSize(), w = Math.round(a >= 1 ? L : L * a), h = Math.round(a >= 1 ? L / a : L);
    try {
      const c = await picture(w, h), blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('the picture is too large for this browser');
      await savePng(blob, pngName(ctx.opt().name, 'Sketch'), `${w} × ${h} px`, ctx.toast);
    } catch (e) { ctx.toast(`The PNG could not be made: ${e.message}`, 8000); }
  }

  return { render, png, picture, set(v) { on = !!v; view.draw(); }, get on() { return on; }, get busy() { return busy; }, get choices() { return { ...set }; },
    choose(k, v) { if (!(k in SKETCH)) return; Object.assign(set, readSketch({ ...set, [k]: v })); localStorage.setItem('kca-sketch', JSON.stringify(set)); view.draw(); } };
}
