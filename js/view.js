// Plan and 3D. The underlay and volumes are WebGL around a local origin;
// in plan the buildings, snaps and dimensions are drawn on a 2D canvas at full precision.
import * as T from '../lib/three.module.js';
import { OrbitControls } from '../lib/orbit.js';
import { clearPoint, signedArea, dist, unit, isFlat, around, inside, onEdge } from './geom.js';
import { tierLevels, topStoreys, heightOf, useOf, zoneParts, zoneShape, zoneBands, overlaps, tooClose, clearOf, courtsOf, cleanCourts, solidPieces } from './model.js';
import { TAN, FAR } from './cam.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const fmtMm = m => mm.format(Math.round(m * 1000));

// Directions a corner can be moved in: X, Y, and along each of its two sides
let axis = 0, axisName = null; // the design direction of the building being edited, radians, and its name when there are several
export const setAxis = (a, name = null) => { axis = a; axisName = name; };
export function axesAt(p, i) {
  const c = Math.cos(axis), s0 = Math.sin(axis), turned = Math.abs(s0) > 1e-9 && Math.abs(c) > 1e-9;
  const nm = axisName && axisName !== 'Main' ? axisName : null;
  const n = p.length, out = [{ u: [c, s0], kind: nm ? `Along ${nm}` : turned ? 'Main direction' : 'X axis', colour: '#c02626' }, { u: [-s0, c], kind: nm ? `Square to ${nm}` : turned ? 'Square to main' : 'Y axis', colour: '#15803d' }];
  const add = (u, kind) => { if (!out.some(o => Math.abs(o.u[0] * u[1] - o.u[1] * u[0]) < 0.02)) out.push({ u, kind, colour: '#1d4ed8' }); };
  for (const q of [p[(i + n - 1) % n], p[(i + 1) % n]]) {
    const u = unit(q, p[i]); // away from the side, so the arrow is not drawn on top of it
    add(u, 'Along side');
  }
  if (isFlat(p, i)) { const u = unit(p[i], p[(i + 1) % n]), s = Math.sign(signedArea(p)); add([u[1] * s, -u[0] * s], 'Square to side'); } // outwards
  return out;
}
export const hex = c => '#' + c.toString(16).padStart(6, '0');
export const ARROW = [12, 54]; // pixels from the corner

const RED = '#dc2626', CALM = '#0f766e'; // a clearance that is invaded, and one that is not

// Three.js does not cut what only shows shadows (ShadowMaterial); this makes it follow the clipping planes too
export function cutShadow(s) {
  s.vertexShader = s.vertexShader.replace('void main() {', '#include <clipping_planes_pars_vertex>\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n#include <clipping_planes_vertex>');
  s.fragmentShader = s.fragmentShader.replace('void main() {', '#include <clipping_planes_pars_fragment>\nvoid main() {\n#include <clipping_planes_fragment>');
}

export class View {
  constructor(gl, ov) {
    this.gl = gl; this.ov = ov; this.g = ov.getContext('2d');
    this.mode = 'plan';
    this.c = [0, 0]; this.s = 4; this.rot = 0; // plan centre (metres), pixels per metre, and how far the plan is turned (radians, anticlockwise)
    this.o = [0, 0]; // local origin
    this.underlays = []; this.buildings = []; this.rules = null; this.sel = null;
    this.tier = null; this.also = []; this.whole = false; // the selected volume, other buildings selected with it, and whether a building of several volumes is selected whole
    this.tags = []; // storey labels on screen
    this.foot = null; this.footZ = 0; this.after = null; // 3D: id of the volume whose footprint is being edited, and its level; called after each drawing
    this.dots = []; this.gripOn = null; this.pulling = false; // 3D dots: id of the volume whose dot is pointed at; being dragged
    this.hits = []; this.hit = new Set(); // buildings that overlap, and the ids of the volumes that do
    this.spin = null; // Rotate: { c, z, from, to (degrees; from null for the start line only), r, bad }
    this.ghost = null; this.path = null; // Move: ids of the volumes being moved, and its line { a, za, b, zb, bad }
    this.uses = null; // uses picked out from the Figures legend (a Set of ids); the rest fades. null: all shown
    this.tight = []; this.auras = new Map(); // buildings closer than the clearance, and clearance outlines already worked out
    this.zoneCache = new Map();
    this.places = new Map(); // label positions already worked out
    this.draft = null; this.snap = null; this.par = null; this.marquee = null; // marquee: [corner, corner] of the selection box
    this.part = null; this.hot = -1; this.guide = null; this.squares = []; this.labels = []; // selected side or corner, highlighted side, guide line, dimensions on screen
    this.r = new T.WebGLRenderer({ canvas: gl, antialias: true, stencil: true });
    this.r.setPixelRatio(devicePixelRatio);
    this.r.localClippingEnabled = true; this.crop = null; // the model extent and the section box (section.js)
    this.scene = new T.Scene();
    this.scene.background = new T.Color('#f7f8fa');
    this.hemi = new T.HemisphereLight('#ffffff', '#b9c0c9', 2.2);
    this.light = new T.DirectionalLight('#ffffff', 1.8);
    this.light.position.set(-0.6, -1, 1.4);
    this.scene.add(this.hemi, this.light);
    // The sun, for shadows in 3D (sun.js): a light that casts shadows, and a clear ground that only shows them
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFSoftShadowMap;
    this.sunL = new T.DirectionalLight('#fff4e2', 2.4); this.sunL.castShadow = true; this.sunL.visible = false;
    this.sunL.shadow.mapSize.set(4096, 4096); this.sunL.shadow.bias = -0.0004; this.sunL.shadow.normalBias = 0.15;
    this.scene.add(this.sunL, this.sunL.target);
    this.sunVec = null; // towards the sun, in the drawing's axes; null: no shadows
    this.lines = new T.Group(); this.masses = new T.Group();
    this.scene.add(this.lines, this.masses);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 4000);
    this.persp = new T.PerspectiveCamera(40, 1, 1, 60000);
    this.persp.up.set(0, 0, 1);
    this.axo = new T.OrthographicCamera(-1, 1, 1, -1, 1, 4 * FAR);
    this.axo.up.set(0, 0, 1);
    this.half = 100; // metres from the centre to the top of the axonometric view
    this.cam = this.axo;
    this.orbit = new OrbitControls(this.cam, gl);
    this.orbit.maxPolarAngle = Math.PI - 0.01; // all the way round, also from below, as in Rhino
    this.orbit.zoomToCursor = true;
    this.orbit.enableRotate = false; // turn() does it, around the selected building
    this.orbit.mouseButtons = { LEFT: null, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.ROTATE }; // with Shift, RIGHT pans
    this.turning = false;
    this.orbit.addEventListener('change', () => this.draw());
    this.placed = false;
    new ResizeObserver(() => this.resize()).observe(ov.parentElement);
    this.resize();
  }

  resize() {
    const b = this.ov.parentElement.getBoundingClientRect();
    this.w = Math.max(1, b.width); this.h = Math.max(1, b.height);
    this.r.setPixelRatio(devicePixelRatio);
    this.r.setSize(this.w, this.h, false);
    this.ov.width = Math.round(this.w * devicePixelRatio); this.ov.height = Math.round(this.h * devicePixelRatio);
    this.draw();
  }
  // In 3D these two work on the level of the footprint being edited, so editing is the same as in plan
  toScreen(p, z = this.footZ) {
    if (this.mode === '3d') { const v = new T.Vector3(p[0] - this.o[0], p[1] - this.o[1], z).project(this.cam); return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h]; }
    const [x, y] = this.turnBack([p[0] - this.c[0], p[1] - this.c[1]]);
    return [x * this.s + this.w / 2, this.h / 2 - y * this.s];
  }
  // A plan vector on the turned screen and back
  turnBack([x, y]) { const c = Math.cos(this.rot), s = Math.sin(this.rot); return [x * c + y * s, -x * s + y * c]; }
  turnOn([x, y]) { const c = Math.cos(this.rot), s = Math.sin(this.rot); return [x * c - y * s, x * s + y * c]; }
  // Moves the plan by a drag of dx, dy pixels
  pan(dx, dy) { const [x, y] = this.turnOn([dx / this.s, -dy / this.s]); this.c = [this.c[0] - x, this.c[1] - y]; }
  // Turns the plan by a, about the middle of the screen
  setTurn(a) { if (Math.abs(a - this.rot) > 1e-12) { this.rot = a; this.draw(); } }
  toWorld(x, y, z = this.footZ) {
    if (this.mode === '3d') {
      const { origin: o, direction: d } = this.ray(x, y);
      if (d.z < -0.02) { const k = (z - o.z) / d.z; this.lastW = [o.x + d.x * k + this.o[0], o.y + d.y * k + this.o[1]]; }
      return this.lastW || [...this.o]; // at or above the horizon: the last good point
    }
    const [u, v] = this.turnOn([(x - this.w / 2) / this.s, (this.h / 2 - y) / this.s]);
    return [u + this.c[0], v + this.c[1]];
  }
  ray(x, y) {
    const r = new T.Raycaster();
    this.cam.updateMatrixWorld();
    r.setFromCamera(new T.Vector2(x / this.w * 2 - 1, 1 - y / this.h * 2), this.cam);
    return r.ray;
  }
  // Pixels per metre
  px() {
    if (this.mode === 'plan') return this.s;
    const d = this.cam === this.axo ? this.half / this.axo.zoom : this.cam.position.distanceTo(this.orbit.target) * TAN;
    return this.h / 2 / d;
  }
  // A direction in plan as a direction on screen, at point p
  dir(p, u) { if (this.mode === 'plan') { const [x, y] = this.turnBack(u); return [x, -y]; } return unit(this.toScreen(p), this.toScreen([p[0] + u[0], p[1] + u[1]])); }
  // Too close to eye level to work on a footprint
  get flatOn() { return Math.abs(this.cam.getWorldDirection(new T.Vector3()).z) < 0.15; }
  zoomAt(x, y, k) {
    const p = this.toWorld(x, y);
    this.s = Math.min(3000, Math.max(0.002, this.s * k));
    const [u, v] = this.turnOn([(x - this.w / 2) / this.s, (this.h / 2 - y) / this.s]);
    this.c = [p[0] - u, p[1] - v];
    this.draw();
  }

  // Keep the local origin close to the work, so WebGL's single precision stays below a millimetre or so
  near(p) {
    if (Math.hypot(p[0] - this.o[0], p[1] - this.o[1]) < 5000) return;
    this.o = [Math.round(p[0] / 100) * 100, Math.round(p[1] / 100) * 100];
    this.placed = false;
    this.setUnderlays(this.underlays); this.setBuildings(this.buildings, this.rules);
  }

  fit(b) {
    if (!b || !Number.isFinite(b[0] + b[1] + b[2] + b[3])) b = [this.o[0] - 100, this.o[1] - 100, this.o[0] + 100, this.o[1] + 100];
    const w = Math.max(b[2] - b[0], 10), h = Math.max(b[3] - b[1], 10), c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const look = this.mode === '3d' && this.placed && this.cam.position.clone().sub(this.orbit.target).normalize(); // in 3D, Fit keeps the direction the camera looks from, as in Revit
    this.near(c);
    if (this.mode === 'plan') { const k = Math.abs(Math.cos(this.rot)), q = Math.abs(Math.sin(this.rot)); const f = this.barH?.() || 0; this.s = Math.min(this.w / (w * k + h * q), (this.h - f) / (w * q + h * k)) * 0.88; const d = this.turnOn([0, -f / 2 / this.s]); this.c = [c[0] + d[0], c[1] + d[1]]; } // the box as it lies on the turned plan
    else {
      let top = 0;
      if (this.rules) for (const q of this.buildings) for (const l of tierLevels(q, this.rules).values()) top = Math.max(top, l.to);
      const r = Math.hypot(w, h, top) / 2 / Math.min(1, this.w / this.h), iso = this.cam === this.axo;
      this.half = r; this.axo.zoom = 1;
      const t = new T.Vector3(c[0] - this.o[0], c[1] - this.o[1], top / 2);
      this.orbit.target.copy(t);
      this.cam.position.copy(t).add((look && look.lengthSq() > 0.5 ? look : iso ? new T.Vector3(-1, -1, 1) : new T.Vector3(-0.55, -0.75, 0.6)).normalize()
        .multiplyScalar(iso ? FAR : r / Math.sin(Math.PI / 9)));
      this.lens();
      this.orbit.update();
      this.placed = true;
    }
    this.draw();
  }

  lens() {
    const a = this.w / this.h, c = this.axo;
    c.top = this.half; c.bottom = -this.half; c.left = -this.half * a; c.right = this.half * a;
    c.updateProjectionMatrix();
    this.persp.aspect = a; this.persp.updateProjectionMatrix();
  }
  // Switches between axonometric and perspective, keeping direction, centre and apparent size
  setAxo(on) {
    const from = this.cam, to = on ? this.axo : this.persp;
    if (from === to) return;
    const t = this.orbit.target, v = from.position.clone().sub(t), d = v.length() || 1;
    if (on) { this.half = d * TAN; this.axo.zoom = 1; }
    to.position.copy(t).addScaledVector(v, (on ? FAR : this.half / this.axo.zoom / TAN) / d);
    this.cam = this.orbit.object = to;
    this.lens(); this.orbit.update(); this.draw();
  }

  // The 3D camera, in real coordinates, to save as a view, and back
  getView() {
    const o = [this.o[0], this.o[1], 0], p = this.cam.position, t = this.orbit.target;
    return { kind: this.cam === this.axo ? 'axo' : 'persp', pos: [p.x + o[0], p.y + o[1], p.z], tgt: [t.x + o[0], t.y + o[1], t.z], half: this.half, zoom: this.axo.zoom };
  }
  setView(v) {
    this.near(v.tgt);
    const to = v.kind === 'axo' ? this.axo : this.persp;
    this.cam = this.orbit.object = to;
    to.position.set(v.pos[0] - this.o[0], v.pos[1] - this.o[1], v.pos[2]);
    this.orbit.target.set(v.tgt[0] - this.o[0], v.tgt[1] - this.o[1], v.tgt[2]);
    this.half = v.half; this.axo.zoom = v.zoom;
    this.placed = true;
    this.lens(); this.orbit.update(); this.draw();
  }

  // What the 3D view turns around: the selected building, else the middle of all of them
  pivot() {
    const list = this.buildings.filter(b => b.id === this.sel), all = list.length ? list : this.buildings;
    if (!all.length) return this.orbit.target.clone();
    const b = new T.Box3();
    for (const q of all) {
      const lv = tierLevels(q, this.rules);
      for (const t of q.tiers) for (const p of t.outline.points) for (const z of [lv.get(t.id).from, lv.get(t.id).to])
        b.expandByPoint(new T.Vector3(p[0] - this.o[0], p[1] - this.o[1], z));
    }
    return b.getCenter(new T.Vector3());
  }
  // Turns camera and target together around the pivot, so the pivot stays where it is on screen
  turn(dx, dy) {
    const c = this.pivot(), k = 2 * Math.PI / this.h, v = this.cam.position.clone().sub(this.orbit.target);
    const tilt = v.angleTo(this.cam.up), to = Math.max(0.01, Math.min(this.orbit.maxPolarAngle, tilt - dy * k));
    const q = new T.Quaternion().setFromAxisAngle(this.cam.up, -dx * k)
      .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3().crossVectors(this.cam.up, v).normalize(), to - tilt));
    for (const p of [this.cam.position, this.orbit.target]) p.sub(c).applyQuaternion(q).add(c);
    this.turning = true;
    this.orbit.update(); this.draw();
  }

  static wipe(group) {
    group.traverse(o => { if (!o.userData.keep) { o.geometry?.dispose(); o.material?.dispose?.(); } }); // keep: drawn again next time (sun hours)
    group.clear();
  }

  setUnderlays(list) {
    this.underlays = list; this.linesVer = (this.linesVer || 0) + 1;
    View.wipe(this.lines);
    for (const u of list) {
      const n = new Uint32Array(u.layers.length), at = [];
      for (const l of u.segLayer) n[l]++;
      const pos = u.layers.map((_, l) => { at.push(0); return new Float32Array(n[l] * 6); });
      for (let i = 0; i < u.segLayer.length; i++) {
        const l = u.segLayer[i], a = pos[l], k = at[l], s = u.segs;
        a[k] = s[i * 4] - this.o[0]; a[k + 1] = s[i * 4 + 1] - this.o[1];
        a[k + 3] = s[i * 4 + 2] - this.o[0]; a[k + 4] = s[i * 4 + 3] - this.o[1];
        at[l] = k + 6;
      }
      const cols = pos.map(a => new Float32Array(a.length)), known = new Map();
      at.fill(0);
      for (let i = 0; i < u.segLayer.length; i++) {
        const l = u.segLayer[i], h = u.segColour[i];
        let c = known.get(h);
        if (!c) known.set(h, c = new T.Color(h).toArray());
        cols[l].set(c, at[l]); cols[l].set(c, at[l] + 3);
        at[l] += 6;
      }
      u.meshes = pos.map((a, l) => {
        if (!a.length) return null;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(a, 3));
        g.setAttribute('color', new T.BufferAttribute(cols[l], 3));
        const m = new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true }));
        m.frustumCulled = false;
        this.lines.add(m);
        return m;
      });
    }
    this.showLayers();
  }
  // In 3D, the underlay lines lie on the terrain: drapeAt(e, n) gives the height there from our ground, or null
  // (terr.js), and drapeKey() changes when that does. Long lines are cut every 4 m so they follow the ground. Only
  // how they are drawn: the underlay itself stays flat, and in plan the lines are as loaded.
  syncDrape() {
    const on = this.mode === '3d' && this.drapeKey?.() ? this.drapeAt : null, k = on ? JSON.stringify([this.drapeKey(), this.o, this.linesVer]) : '';
    if (k === (this.drapedKey || '')) return;
    this.drapedKey = k;
    for (const u of this.underlays) (u.meshes || []).forEach(m => {
      if (!m) return;
      const g = m.geometry;
      if (!g.userData.flat) g.userData.flat = { p: g.getAttribute('position').array, c: g.getAttribute('color').array };
      const { p, c } = g.userData.flat;
      if (!on) { g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('color', new T.BufferAttribute(c, 3)); return; }
      const P = [], C = [], o = this.o;
      for (let i = 0; i < p.length; i += 6) {
        const ax = p[i], ay = p[i + 1], bx = p[i + 3], by = p[i + 4], n = Math.min(200, Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4)));
        let px, py, pz;
        for (let j = 0; j <= n; j++) {
          const x = ax + (bx - ax) * j / n, y = ay + (by - ay) * j / n, z = (on(x + o[0], y + o[1]) ?? 0) + 0.15;
          if (j) { P.push(px, py, pz, x, y, z); C.push(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5]); }
          px = x; py = y; pz = z;
        }
      }
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3));
    });
  }
  showLayers() {
    for (const u of this.underlays) u.meshes.forEach((m, l) => {
      if (!m) return;
      m.visible = u.on && u.layers[l].on;
      m.material.color.set(u.own ? '#ffffff' : u.colour);
      if (m.material.vertexColors !== u.own) { m.material.vertexColors = u.own; m.material.needsUpdate = true; }
    });
    this.draw();
  }

  setBuildings(list, rules) {
    this.buildings = list; this.rules = rules;
    const b = this.foot && list.find(q => q.tiers.some(t => t.id === this.foot));
    if (b) this.footZ = tierLevels(b, rules).get(this.foot).from;
    if (this.mode === '3d') this.build3d();
    this.draw();
  }
  // The storey whose zones the plan shows for a volume: the one picked for the selected volume, else the ground floor
  planStorey(t) { return this.zlev && this.zlev.t === t.id && this.sel && this.tier === t.id ? Math.min(this.zlev.s, t.storeys - 1) : 0; }
  zones(t, s = this.planStorey(t)) { // zoneParts of a storey, kept while the volume does not change
    if (t.on || !t.groundZones?.length) return null;
    const k = JSON.stringify([s, t.storeys, t.outline.points, t.groundZones, t.courts]);
    if (!this.zoneCache.has(k)) { if (this.zoneCache.size > 300) this.zoneCache.clear(); this.zoneCache.set(k, zoneParts(t, s)); }
    return this.zoneCache.get(k);
  }
  findHits() {
    this.hits = overlaps(this.buildings);
    this.hit = new Set(this.hits.flatMap(h => h.parts.flatMap(x => [x.t.id, x.u.id])));
    this.tight = tooClose(this.buildings);
  }
  // The free distance asked for around a building, or null
  aura(b) {
    const r = clearOf(b);
    if (!r) return null;
    const parts = b.tiers.filter(t => !t.on).map(t => {
      const k = JSON.stringify([t.outline.points, r]);
      if (!this.auras.has(k)) { if (this.auras.size > 200) this.auras.clear(); this.auras.set(k, around(t.outline.points, r)); }
      return this.auras.get(k);
    });
    return { fill: parts.flatMap(x => x.fill), line: parts.flatMap(x => x.line), colour: this.tight.some(x => x.owners.includes(b.id)) ? RED : CALM };
  }
  auras2d() {
    const g = this.g;
    for (const b of this.buildings) {
      const a = this.aura(b);
      if (!a) continue;
      g.beginPath();
      for (const f of a.fill) { f.forEach((q, i) => { const [x, y] = this.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
      g.globalAlpha = 0.1; g.fillStyle = a.colour; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = a.colour; g.lineWidth = 1.5; g.setLineDash([8, 5]);
      for (const l of a.line) { this.trace(l); g.stroke(); }
      g.setLineDash([]);
    }
  }
  // On the ground in 3D, behind the buildings. The stencil paints each clearance once where its shapes overlap.
  auras3d() {
    this.buildings.forEach((b, n) => {
      const a = this.aura(b);
      if (!a) return;
      const z = b.base + 0.02, tri = [], seg = [], at = q => [q[0] - this.o[0], q[1] - this.o[1], z];
      for (const f of a.fill.slice(1)) for (let i = 2; i < f.length; i++) tri.push(...at(f[0]), ...at(f[i - 1]), ...at(f[i])); // the first is under the building
      for (const l of a.line) for (let i = 1; i < l.length; i++) seg.push(...at(l[i - 1]), ...at(l[i]));
      const geo = v => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); return g; };
      const m = new T.Mesh(geo(tri), new T.MeshBasicMaterial({ color: a.colour, transparent: true, opacity: 0.13, depthWrite: false, side: T.DoubleSide,
        stencilWrite: true, stencilRef: n % 255 + 1, stencilFunc: T.NotEqualStencilFunc, stencilZPass: T.ReplaceStencilOp }));
      m.renderOrder = -1;
      this.masses.add(m, new T.LineSegments(geo(seg), new T.LineBasicMaterial({ color: a.colour })));
    });
  }
  // The real distance, where a clearance is invaded
  gaps() {
    const g = this.g;
    for (const { a, b, p, q, d, t, u: v } of this.tight) {
      const z = this.mode === '3d' ? Math.min(tierLevels(a, this.rules).get(t.id).to, tierLevels(b, this.rules).get(v.id).to) : 0; // on the lower roof, where it can be seen
      if (d < 0.001 || (this.mode === '3d' && this.crop && [p, q].some(v => this.crop.gone(v, z)))) continue;
      if (this.mode === '3d' && [p, q].some(v => new T.Vector3(v[0] - this.o[0], v[1] - this.o[1], z).project(this.cam).z >= 1)) continue;
      const s = this.toScreen(p, z), e = this.toScreen(q, z), l = dist(s, e);
      if (l < 4) continue;
      const u = unit(s, e);
      for (const [w, c] of [[4.5, 'rgba(255,255,255,.9)'], [2, RED]]) {
        g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...s); g.lineTo(...e);
        for (const v of [s, e]) { g.moveTo(v[0] - u[1] * 5, v[1] + u[0] * 5); g.lineTo(v[0] + u[1] * 5, v[1] - u[0] * 5); }
        g.stroke();
      }
      this.text(fmtMm(d), (s[0] + e[0]) / 2, (s[1] + e[1]) / 2 - (Math.abs(u[0]) > 0.5 ? 12 : 0), { bold: true, size: 13, colour: RED });
    }
  }
  // The space two buildings share, in red and through whatever is in front of it
  clashes() {
    const g = this.g;
    for (const { a, b, parts } of this.hits) for (const { t, u, zone } of parts) {
      let faces = zone.map(z => z.map(q => this.toScreen(q)));
      if (this.mode === '3d') {
        const l = tierLevels(a, this.rules).get(t.id), m = tierLevels(b, this.rules).get(u.id), lo = Math.max(l.from, m.from), hi = Math.min(l.to, m.to);
        let behind = hi <= lo || !!this.crop && zone.flat().every(q => this.crop.gone(q, lo) && this.crop.gone(q, hi));
        const put = (q, z) => { const v = new T.Vector3(q[0] - this.o[0], q[1] - this.o[1], z).project(this.cam); if (v.z >= 1) behind = true; return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h]; };
        faces = zone.flatMap(z => { const p = z.map(q => put(q, lo)), r = z.map(q => put(q, hi)); return [p, r, ...p.map((q, i) => { const k = (i + 1) % p.length; return [q, p[k], r[k], r[i]]; })]; });
        if (behind) continue;
      }
      g.save(); g.beginPath();
      for (const f of faces) { // all turning the same way, so together they fill as one shape
        const s = signedArea(f) < 0 ? [...f].reverse() : f;
        s.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath();
      }
      g.fillStyle = 'rgba(220,38,38,.4)'; g.fill(); g.clip();
      const all = faces.flat(), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
      const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(this.w, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(this.h, Math.max(...ys)), d = y1 - y0;
      g.beginPath();
      for (let x = Math.floor((x0 - d) / 8) * 8; x < x1; x += 8) { g.moveTo(x, y1); g.lineTo(x + d, y0); }
      g.strokeStyle = RED; g.lineWidth = 1.5; g.stroke(); g.restore();
    }
  }
  build3d() {
    View.wipe(this.masses);
    if (!this.rules) return;
    this.findHits();
    this.auras3d();
    this.ground3d?.(T); // restricted areas, on the ground
    for (const b of this.buildings) {
      const lv = tierLevels(b, this.rules);
      for (const t of b.tiers) {
        const l = lv.get(t.id), sel = b.id === this.sel || this.also.includes(b.id);
        let p = t.outline.points.map(q => [q[0] - this.o[0], q[1] - this.o[1]]);
        if (signedArea(p) < 0) p = p.reverse();
        const cs = courtsOf(t).map(z => z.points.map(q => [q[0] - this.o[0], q[1] - this.o[1]]));
        const g = View.solid(t, { from: l.foot, to: l.to }, this.o); // from down in the ground (seat.js)
        const zoned = !this.tint && !t.on && t.groundZones?.length > 0; // its zones are drawn over its faces, and the edges over both
        const m = new T.Mesh(g, new T.MeshLambertMaterial({ color: this.tint?.(b, t) ?? useOf(t.use).colour, polygonOffset: true, polygonOffsetFactor: zoned ? 2 : 1, polygonOffsetUnits: zoned ? 4 : 1 }));
        if (sel) m.material.emissive.set(b.tiers.length > 1 && (t.id === this.tier || this.whole) && !this.also.length ? '#555555' : '#333333');
        if (this.foot && b.id === this.sel) { m.material.transparent = true; m.material.opacity = t.id === this.foot ? 0.3 : 0.45; m.material.depthWrite = false; } // the rest of the building fades too
        if (this.ghost?.has(t.id)) { m.material.transparent = true; m.material.opacity = 0.45; m.material.depthWrite = false; } // its lower corners have to be seen
        const faded = m.material.transparent, off = this.dim(t.use) && !sel; // a use not picked out in the legend; the selection stays solid
        if (off && !faded) { m.material.transparent = true; m.material.opacity = 0.14; m.material.depthWrite = false; }
        m.position.z = l.foot;
        m.userData = { id: b.id, tier: t.id };
        if (zoned) for (const band of zoneBands(t)) if (band.zones.length) for (const z of this.zones(t, band.s0)?.parts || []) for (const q of z.pieces) { // each zone on its storeys, drawn over the faces of the volume
          const s = new T.Shape(q.map(v => new T.Vector2(v[0] - this.o[0], v[1] - this.o[1]))), z0 = band.s0 ? l.floors[band.s0] : l.foot; // on the ground floor, down in the ground with it
          const zo = faded ? m.material.opacity : this.dim(z.use) && !sel ? 0.14 : 1; // a zone picked out stays solid in a faded volume
          const zm = new T.Mesh(new T.ExtrudeGeometry(s, { depth: l.floors[band.s1] - z0, bevelEnabled: false }), new T.MeshLambertMaterial({ color: useOf(z.use).colour, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, transparent: zo < 1, opacity: zo, depthWrite: zo === 1 }));
          if (sel) zm.material.emissive.set('#333333');
          zm.position.z = z0; zm.userData = { zone: z.use };
          this.masses.add(zm);
        }
        const e = [];
        const zs = l.from - l.foot > 1 ? [l.foot, ...l.floors] : [l.foot, ...l.floors.slice(1)]; // under 1 m, the ground floor runs down with no line at its level: it would look like a step
        for (const z of zs) p.forEach((q, i) => { const r = p[(i + 1) % p.length]; e.push(q[0], q[1], z, r[0], r[1], z); });
        for (const q of p) e.push(q[0], q[1], l.foot, q[0], q[1], l.to);
        for (const c of cs) { for (const z of zs) c.forEach((q, i) => { const r = c[(i + 1) % c.length]; e.push(q[0], q[1], z, r[0], r[1], z); }); for (const q of c) e.push(q[0], q[1], l.foot, q[0], q[1], l.to); }
        const eg = new T.BufferGeometry();
        eg.setAttribute('position', new T.Float32BufferAttribute(e, 3));
        const edges = new T.LineSegments(eg, new T.LineBasicMaterial({ color: this.hit.has(t.id) ? RED : sel ? '#111827' : off ? '#6b7280' : '#ffffff', transparent: true, opacity: this.hit.has(t.id) ? 1 : sel ? 0.9 : off ? 0.25 : 0.6 }));
        edges.userData = { edges: t.id };
        this.masses.add(m, edges);
      }
    }
    this.shade();
    this.over3d?.(T); // sun hours colours (hours.js)
  }
  // Shadows: solid volumes cast and take them, and a clear ground under everything shows them
  shade() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, low = Infinity, top = 0;
    for (const b of this.buildings) for (const [id, l] of tierLevels(b, this.rules)) {
      const t = b.tiers.find(q => q.id === id); if (!t) continue;
      for (const q of t.outline.points) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      low = Math.min(low, l.foot); top = Math.max(top, l.to);
    }
    this.extent = Number.isFinite(x0) ? { c: [(x0 + x1) / 2 - this.o[0], (y0 + y1) / 2 - this.o[1]], r: Math.max(20, Math.hypot(x1 - x0, y1 - y0) / 2), low, top } : null;
    if (!this.sunVec || !this.extent) return;
    for (const m of this.masses.children) if (m.isMesh && !m.material.transparent) m.castShadow = m.receiveShadow = true;
    if (this.noFlat?.()) return; // the terrain takes the shadows (terr.js)
    const { c, r } = this.extent, s = 12 * r + 2000;
    const ground = new T.Mesh(new T.PlaneGeometry(s, s), new T.ShadowMaterial({ opacity: 0.28, depthWrite: false }));
    ground.material.onBeforeCompile = cutShadow;
    ground.position.set(c[0], c[1], low - 0.03); ground.receiveShadow = true; ground.userData.ext = true; ground.renderOrder = -2;
    this.masses.add(ground);
  }
  // Points the sun light along v (towards the sun, drawing axes), or switches it off with null
  setSun(v) {
    const was = !!this.sunVec;
    this.sunVec = v && v[2] > 0 ? v : null;
    if (was !== !!this.sunVec && this.mode === '3d') this.build3d();
    this.draw();
  }
  aimSun() {
    const v = this.sunVec, e = this.extent, on = !!(v && e);
    this.sunL.visible = on; this.light.visible = !on; this.hemi.intensity = on ? 1.5 : 2.2;
    if (!on) return;
    const alt = Math.asin(Math.min(1, v[2])), reach = Math.min(e.top / Math.max(Math.tan(alt), 0.08), 8 * e.r); // how far the longest shadow goes
    const R = e.r + reach * 0.5 + 5, c = new T.Vector3(e.c[0] - v[0] * reach * 0.5, e.c[1] - v[1] * reach * 0.5, e.low), d = R + e.top + 50;
    this.sunL.target.position.copy(c); this.sunL.position.set(c.x + v[0] * d, c.y + v[1] * d, c.z + v[2] * d);
    const k = this.sunL.shadow.camera; k.left = k.bottom = -R; k.right = k.top = R; k.near = 1; k.far = 2 * d + e.top; k.updateProjectionMatrix();
    this.sunL.target.updateMatrixWorld(); this.sunL.updateMatrixWorld();
  }
  // In 3D, whether a point (BNG, z from our 0) is in front of the camera: what is behind it would show mirrored in the sky
  ahead(p, z) {
    if (this.mode !== '3d') return true;
    const v = new T.Vector3(p[0] - this.o[0], p[1] - this.o[1], z).project(this.cam);
    return v.z > -1 && v.z < 1;
  }
  // In 3D, whether one of our buildings stands between the camera and a point (the context and the terrain are
  // tested by terr.js, faster than with their meshes)
  hidden(p, z) {
    if (this.mode !== '3d') return false;
    const to = new T.Vector3(p[0] - this.o[0], p[1] - this.o[1], z), from = this.cam.getWorldPosition(new T.Vector3()), d = to.distanceTo(from);
    if (d < 1) return false;
    const r = this.hider || (this.hider = new T.Raycaster());
    r.set(from, to.clone().sub(from).normalize()); r.far = d - Math.max(1, d * 0.01); // not the ground the point sits on
    const solid = this.masses.children.filter(m => m.isMesh && m.visible && m.userData.id);
    return r.intersectObjects(solid, false).some(h => !this.crop?.gone?.([h.point.x + this.o[0], h.point.y + this.o[1]], h.point.z));
  }
  pick(x, y) {
    const r = new T.Raycaster();
    r.setFromCamera(new T.Vector2(x / this.w * 2 - 1, 1 - y / this.h * 2), this.cam);
    return r.intersectObjects([...this.masses.children.filter(m => m.isMesh && m.userData.id), ...(this.crop?.meshes() || [])])
      .find(h => !this.crop?.gone([h.point.x + this.o[0], h.point.y + this.o[1]], h.point.z))?.object.userData ?? null; // not what the section box has cut away
  }

  // The dots on top of each volume of the selected building; dragging one adds and takes away
  // storeys. None when looking almost straight down, as up and down cannot be told apart there,
  // and none where another volume is in front, except on the selected volume.
  grips() {
    const b = this.mode === '3d' && !this.foot && !this.ghost && !this.also.length && this.buildings.find(x => x.id === this.sel), out = [];
    if (!b) return out;
    const lv = tierLevels(b, this.rules);
    this.cam.updateMatrixWorld(); this.masses.updateMatrixWorld();
    for (const t of b.tiers) {
      const q = this.place(b, t), c = new T.Vector3(q[0] - this.o[0], q[1] - this.o[1], lv.get(t.id).to);
      const look = this.cam === this.axo ? this.cam.getWorldDirection(new T.Vector3()) : c.clone().sub(this.cam.position).normalize();
      const put = v => { v.project(this.cam); return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h, v.z]; };
      const p = put(c.clone());
      if (this.crop?.gone(q, c.z)) continue;
      if (Math.abs(look.z) > 0.98 || p[2] >= 1 || (t.id !== this.tier && this.pick(p[0], p[1])?.tier !== t.id)) continue;
      out.push({ b, t, c, p, u: unit(p, put(c.clone().setZ(c.z + 1))) });
    }
    return out;
  }
  onGrip(x, y) { return this.grips().filter(g => dist([x, y], g.p) < 10).sort((a, b) => dist([x, y], a.p) - dist([x, y], b.p))[0] ?? null; }
  // Height of the point on the vertical line through c that is nearest to what is under the mouse
  heightAt(x, y, c) {
    const r = this.ray(x, y), d = r.direction, w = c.clone().sub(r.origin);
    return c.z + (d.z * d.dot(w) - w.z) / (1 - d.z * d.z);
  }

  setMode(m, box) {
    this.mode = m;
    this.ov.style.pointerEvents = m === 'plan' ? 'auto' : 'none';
    if (m === '3d') { this.near([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]); this.build3d(); if (!this.placed) return this.fit(box); }
    this.draw();
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.render(); });
  }
  render() {
    if (this.held) return; // Presentation is making its pages (pres.js)
    this.syncDrape(); this.crop?.before();
    const g = this.g, k = devicePixelRatio;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    this.tags = [];
    if (this.mode === '3d') {
      this.lens();
      if (this.model?.on) return this.model.render(); // Model view (mview.js): a photograph of a physical model, without the drawing aids
      this.masses.visible = true;
      this.aimSun();
      this.crop?.clip();
      this.r.render(this.scene, this.cam);
      this.cam.updateMatrixWorld();
      this.clashes();
      this.labels3d();
      this.gaps();
      this.labels = [];
      const b = this.foot && this.buildings.find(q => q.id === this.sel), t = b && b.tiers.find(q => q.id === this.foot);
      if (t) {
        this.trace(t.outline.points, true);
        g.fillStyle = 'rgba(29,78,216,.10)'; g.fill(); g.strokeStyle = '#111827'; g.lineWidth = 2; g.stroke();
        this.edits(t.outline.points);
      }
      this.aids();
      this.selecting();
      return this.after?.();
    }
    const c = this.flat, hw = this.w / 2 / this.s, hh = this.h / 2 / this.s;
    c.left = -hw; c.right = hw; c.top = hh; c.bottom = -hh;
    c.position.set(this.c[0] - this.o[0], this.c[1] - this.o[1], 2000); c.rotation.set(0, 0, this.rot);
    c.updateProjectionMatrix();
    this.masses.visible = false; this.crop?.clip();
    this.r.render(this.scene, c);
    this.texts();
    this.under?.(); // restricted areas, under the buildings
    this.labels = [];
    this.findHits();
    this.auras2d();
    for (const b of this.buildings) this.building(b);
    this.clashes();
    for (const b of this.buildings) this.names(b);
    this.gaps();
    this.aids();
    if (this.draft) this.drawing(this.draft);
    this.selecting();
    this.north();
    this.after?.();
  }
  north() { // only when the plan is turned: where north is
    if (Math.abs(this.rot) < 1e-9) return;
    const g = this.g, x = this.w - 34, y = 40, [u, v] = this.dir([0, 0], [0, 1]);
    g.save(); g.strokeStyle = g.fillStyle = '#111827'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, 18, 0, 2 * Math.PI); g.stroke();
    g.beginPath(); g.moveTo(x + u * 15, y + v * 15); g.lineTo(x - v * 5, y + u * 5); g.lineTo(x - u * 12, y - v * 12); g.lineTo(x + v * 5, y - u * 5); g.closePath(); g.fill(); // a needle
    g.restore();
    this.text('N', x + u * 29, y + v * 29, { size: 12, colour: '#111827' });
  }
  aids() { // guide line, right angles and snap
    for (const [a, b] of this.par || []) { // two short strokes across each of two parallel lines
      const p = this.toScreen(a), q = this.toScreen(b), l = dist(p, q) || 1, d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], n = [-d[1], d[0]], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], g = this.g;
      g.strokeStyle = '#dc2626'; g.lineWidth = 2; g.beginPath();
      for (const o of [-4, 4]) { const c = [m[0] + d[0] * o, m[1] + d[1] * o], e = [n[0] * 8 + d[0] * 4, n[1] * 8 + d[1] * 4]; g.moveTo(c[0] - e[0], c[1] - e[1]); g.lineTo(c[0] + e[0], c[1] + e[1]); }
      g.stroke();
    }
    const g = this.g;
    if (this.guide) {
      const { p, u, colour } = this.guide, [x, y] = this.toScreen(p), d = this.dir(p, u);
      g.setLineDash([6, 5]); g.strokeStyle = colour; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - d[0] * 4000, y - d[1] * 4000); g.lineTo(x + d[0] * 4000, y + d[1] * 4000); g.stroke();
      g.setLineDash([]);
    }
    for (const [q, a, b] of this.squares) { // right-angle marks
      const o = this.toScreen(q), [s, e] = [a, b].map(v => { const z = this.toScreen(v), l = dist(o, z) || 1; return [(z[0] - o[0]) / l * 13, (z[1] - o[1]) / l * 13]; });
      g.strokeStyle = '#c2410c'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(o[0] + s[0], o[1] + s[1]); g.lineTo(o[0] + s[0] + e[0], o[1] + s[1] + e[1]); g.lineTo(o[0] + e[0], o[1] + e[1]); g.stroke();
    }
    if (this.path) {
      const { a, za, b, zb, bad } = this.path, p = this.toScreen(a, za), q = this.toScreen(b, zb);
      for (const [w, c] of [[4, 'rgba(255,255,255,.85)'], [1.5, bad ? '#c02626' : '#1d4ed8']]) {
        g.strokeStyle = c; g.lineWidth = w; g.setLineDash(w > 2 ? [] : [6, 4]);
        g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke();
      }
      g.setLineDash([]);
      g.beginPath(); g.arc(...p, 3.5, 0, 2 * Math.PI); g.fillStyle = '#1d4ed8'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
    }
    if (this.spin) {
      const { c, z, from, to, r, bad } = this.spin, o = this.toScreen(c, z), at = a => this.toScreen([c[0] + Math.cos(a * Math.PI / 180) * r, c[1] + Math.sin(a * Math.PI / 180) * r], z);
      const arc = from === null ? [] : Array.from({ length: 33 }, (_, i) => at(from + (to - from) * i / 32));
      for (const [w, col] of [[4, 'rgba(255,255,255,.85)'], [1.5, bad ? '#c02626' : '#1d4ed8']]) {
        g.strokeStyle = col; g.lineWidth = w; g.setLineDash(w > 2 ? [] : [6, 4]);
        g.beginPath();
        for (const a of from === null ? [to] : [from, to]) { g.moveTo(...o); g.lineTo(...at(a)); }
        if (arc.length) { g.moveTo(...arc[0]); for (const q of arc.slice(1)) g.lineTo(...q); }
        g.stroke();
      }
      g.setLineDash([]);
      g.beginPath(); g.arc(...o, 3.5, 0, 2 * Math.PI); g.fillStyle = '#1d4ed8'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
    }
    if (this.snap) this.marker(this.snap);
  }
  selecting() {
    if (!this.marquee) return;
    const g = this.g, [a, b] = this.marquee, all = b[0] >= a[0], r = [a[0], a[1], b[0] - a[0], b[1] - a[1]];
    g.fillStyle = all ? 'rgba(29,78,216,.10)' : 'rgba(21,128,61,.10)'; g.fillRect(...r);
    g.strokeStyle = all ? '#1d4ed8' : '#15803d'; g.lineWidth = 1.5; g.setLineDash(all ? [] : [6, 4]); g.strokeRect(...r); g.setLineDash([]);
  }
  // A building as outlines on screen: its footprints in plan, every face in 3D
  shapes(b) {
    if (this.mode === 'plan') return b.tiers.map(t => t.outline.points.map(q => this.toScreen(q)));
    const lv = tierLevels(b, this.rules), out = [];
    this.cam.updateMatrixWorld();
    for (const t of b.tiers) {
      const p = t.outline.points, l = lv.get(t.id), put = z => p.map(q => {
        const v = new T.Vector3(q[0] - this.o[0], q[1] - this.o[1], z).project(this.cam);
        return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h];
      });
      const lo = put(l.foot), hi = put(l.to);
      out.push(lo, hi, ...lo.map((q, i) => { const k = (i + 1) % lo.length; return [q, lo[k], hi[k], hi[i]]; }));
    }
    return out;
  }

  text(s, x, y, o = {}) {
    const g = this.g;
    g.font = `${o.bold ? 600 : 400} ${o.size || 12}px "Segoe UI", system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.lineJoin = 'round';
    g.strokeStyle = o.halo || 'rgba(255,255,255,.9)'; g.strokeText(s, x, y);
    g.fillStyle = o.colour || '#1f2937'; g.fillText(s, x, y);
  }
  texts() {
    const g = this.g;
    g.save(); this.crop?.clip2d(g); // the model extent
    for (const u of this.underlays) if (u.on) {
      for (const t of u.texts) {
        g.fillStyle = u.own ? hex(t.c) : u.colour;
        const px = t.h * this.s;
        if (px < 6 || px > 300 || !u.layers[t.l].on) continue;
        const [x, y] = this.toScreen([t.x, t.y]);
        if (x < -400 || y < -100 || x > this.w + 100 || y > this.h + 100) continue;
        g.save();
        g.translate(x, y); g.rotate(-t.rot);
        g.font = `${px * 1.3}px "Segoe UI", system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        g.fillText(t.s, 0, 0);
        g.restore();
      }
    }
    g.restore();
  }
  // The solid of a volume with its courtyards, around the local origin o, from its floor (0) to its top
  static solid(t, l, o) {
    const loc = r => r.map(q => [q[0] - o[0], q[1] - o[1]]), cs = courtsOf(t).map(z => loc(z.points)), depth = l.to - l.from;
    let p = loc(t.outline.points);
    if (signedArea(p) < 0) p = p.reverse();
    if (!cs.length || cleanCourts(t)) {
      const s = new T.Shape(p.map(q => new T.Vector2(q[0], q[1])));
      for (const c of cs) s.holes.push(new T.Path((signedArea(c) > 0 ? [...c].reverse() : c).map(q => new T.Vector2(q[0], q[1])))); // a hole runs the other way round
      return new T.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    }
    return View.join(solidPieces(t).map(q => { const r = loc(q); return new T.ExtrudeGeometry(new T.Shape((signedArea(r) < 0 ? r.reverse() : r).map(v => new T.Vector2(v[0], v[1]))), { depth, bevelEnabled: false }); })); // a courtyard past the edge: the pieces left
  }
  // Extrusions in one geometry, for one mesh: they have no index, so their arrays follow on
  static join(list) {
    const g = new T.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, new T.Float32BufferAttribute(list.flatMap(q => [...q.getAttribute(k).array]), k === 'uv' ? 2 : 3));
    return g;
  }
  holes(t) { // the courtyards of a volume, added to the path just traced
    const g = this.g;
    for (const c of courtsOf(t)) { c.points.forEach((q, i) => { const [x, y] = this.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
  }
  trace(p, close) {
    const g = this.g;
    g.beginPath();
    p.forEach((q, i) => { const [x, y] = this.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    if (close) g.closePath();
  }
  dim(use) { return !!this.uses && !this.uses.has(use); } // faded: another use is picked out in the legend
  building(b) {
    const g = this.g, sel = b.id === this.sel || this.also.includes(b.id);
    for (const t of b.tiers) {
      const p = t.outline.points, col = useOf(t.use).colour, off = this.dim(t.use) && !sel;
      this.trace(p, true); this.holes(t);
      g.globalAlpha = sel ? 0.45 : off ? 0.07 : 0.3; g.fillStyle = col; g.fill('evenodd');
      g.globalAlpha = 1;
      if (this.zones2d(t, sel, b)) { this.trace(p, true); this.holes(t); } // the zones leave their own path behind
      g.strokeStyle = sel ? '#111827' : col; g.lineWidth = sel ? 2 : 1.5;
      if (off) g.globalAlpha = 0.3;
      if (this.hit.has(t.id)) { g.strokeStyle = RED; g.lineWidth = 3; g.globalAlpha = 1; }
      g.stroke(); g.globalAlpha = 1;
    }
  }
  // The parts of the edges of p that are not inside or along another of the same use: zones of one use read as one
  seams(p, others) {
    const out = [], n = p.length;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n], d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1];
      if (l2 < 1e-12) continue;
      const ts = [0, 1], at = k => [a[0] + d[0] * k, a[1] + d[1] * k];
      for (const o of others) o.forEach((c, j) => {
        const e = o[(j + 1) % o.length], f = [e[0] - c[0], e[1] - c[1]], den = d[0] * f[1] - d[1] * f[0];
        for (const q of [c, e]) { const k = ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2, r = at(k); if (k > 0 && k < 1 && dist(r, q) < 1e-6) ts.push(k); }
        if (Math.abs(den) < 1e-12) return;
        const k = ((c[0] - a[0]) * f[1] - (c[1] - a[1]) * f[0]) / den, u = ((c[0] - a[0]) * d[1] - (c[1] - a[1]) * d[0]) / den;
        if (k > 0 && k < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(k);
      });
      ts.sort((x, y) => x - y);
      for (let k = 1; k < ts.length; k++) {
        if (ts[k] - ts[k - 1] < 1e-9) continue;
        const m = at((ts[k] + ts[k - 1]) / 2);
        if (!others.some(o => inside(m, o) || onEdge(m, o))) out.push([at(ts[k - 1]), at(ts[k])]);
      }
    }
    return out;
  }
  zones2d(t, sel, b) {
    const z = this.zones(t), g = this.g;
    if (!z) return false;
    for (const { z: q, use, pieces } of z.parts) {
      if (!pieces.length) continue;
      const off = this.dim(use) && !sel;
      g.beginPath();
      for (const f of pieces) { f.forEach((v, i) => { const [x, y] = this.toScreen(v); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
      g.fillStyle = '#fff'; g.globalAlpha = 0.6; g.fill(); g.fillStyle = useOf(use).colour; g.globalAlpha = sel ? 0.5 : off ? 0.07 : 0.38; g.fill(); g.globalAlpha = 1;
      g.save(); this.trace(t.outline.points, true); g.clip();
      g.beginPath(); for (const [a, b] of this.seams(zoneShape(t, q), z.parts.filter(o => o.z !== q && o.use === use).map(o => zoneShape(t, o.z)))) { const s = this.toScreen(a), e = this.toScreen(b); g.moveTo(...s); g.lineTo(...e); }
      g.strokeStyle = useOf(use).colour; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
      g.restore();
      const big = pieces.reduce((m, f) => (Math.abs(signedArea(f)) > Math.abs(signedArea(m)) ? f : m)), xs = big.map(v => this.toScreen(v)), cx = xs.reduce((s, v) => s + v[0], 0) / xs.length, cy = xs.reduce((s, v) => s + v[1], 0) / xs.length;
      const w = Math.max(...xs.map(v => v[0])) - Math.min(...xs.map(v => v[0])), h = Math.max(...xs.map(v => v[1])) - Math.min(...xs.map(v => v[1]));
      if (w > 60 && h > 16) { const s = useOf(use).name.split(' ')[0], at = this.useSpot(s, xs, cx, cy, b, t); if (at) this.text(s, ...at, { size: 11, colour: '#374151' }); }
    }
    return true;
  }
  // Where the name of a zone's use goes, on screen: in the middle of its piece xs, or the nearest place in it clear of the
  // building's name and storeys (names), so the two never sit on each other. null: no room, the colour has to say it
  useSpot(s, xs, cx, cy, b, t) {
    const g = this.g; g.font = '400 11px "Segoe UI", system-ui, sans-serif';
    const hw = g.measureText(s).width / 2 + 2, hh = 7, box = b && this.nameBox(b, t);
    const fits = (x, y) => [[x - hw, y - hh], [x + hw, y - hh], [x + hw, y + hh], [x - hw, y + hh]].every(q => inside(q, xs))
      && (!box || x + hw < box[0] || x - hw > box[2] || y + hh < box[1] || y - hh > box[3]);
    if (fits(cx, cy)) return [cx, cy];
    let best = null;
    for (let dy = -60; dy <= 60; dy += 4) for (let dx = -90; dx <= 90; dx += 6) {
      const x = cx + dx, y = cy + dy, d = dx * dx + 2 * dy * dy;
      if ((!best || d < best.d) && fits(x, y)) best = { d, p: [x, y] };
    }
    return best?.p ?? null;
  }
  // The box of a volume's name and storeys on screen, [x0, y0, x1, y1], as names() writes them; null when it writes none
  nameBox(b, t) {
    const xs = t.outline.points.map(q => q[0]);
    if ((Math.max(...xs) - Math.min(...xs)) * this.s < 26) return null;
    const [x, y] = this.toScreen(this.place(b, t)), g = this.g;
    g.font = '600 13px "Segoe UI", system-ui, sans-serif';
    const n = g.measureText(this.mark(t) + b.name).width, lv = this.planStorey(t);
    g.font = '400 12px "Segoe UI", system-ui, sans-serif';
    const w = Math.max(n, g.measureText(t.on ? `${this.mark(t)}+${t.storeys} st` : `${t.storeys} st${lv ? ` · zones at L${String(lv).padStart(2, '0')}` : ''}`).width) / 2 + 4;
    return t.on ? [x - w, y - 9, x + w, y + 9] : [x - w, y - 17, x + w, y + 16];
  }
  names(b) { // with the handles of the selected volume, or of its selected ground floor zone
    const z = b.id === this.sel && this.zoneEdit?.();
    if (z) {
      this.trace(z.points, true); this.g.strokeStyle = '#111827'; this.g.lineWidth = 1.5; this.g.stroke();
      this.edits(z.points, z.strip);
    } else if (b.id === this.sel && !this.also.length && !this.ghost && !this.whole) for (const t of b.tiers) if (t.id === this.tier) this.edits(t.outline.points);
    else if (b.id === this.sel && this.whole && !this.ghost) for (const t of b.tiers) { this.trace(t.outline.points, true); this.g.strokeStyle = '#1d4ed8'; this.g.lineWidth = 2; this.g.stroke(); } // whole: every volume outlined, no handles
    for (const t of b.tiers) {
      const p = t.outline.points, xs = p.map(q => q[0]);
      if ((Math.max(...xs) - Math.min(...xs)) * this.s < 26) continue;
      const [x, y] = this.toScreen(this.place(b, t));
      const colour = this.tagColour(b, t);
      if (t.on) { this.text(`${this.mark(t)}+${t.storeys} st`, x, y, { bold: true, colour }); this.tag(b, t, x, y, 11); continue; }
      this.text(this.mark(t) + b.name, x, y - 8, { bold: true, size: 13, colour: this.hit.has(t.id) ? RED : undefined });
      const lv = this.planStorey(t); // the zones shown are of another storey than the ground floor
      this.text(`${t.storeys} st${lv ? ` · zones at L${String(lv).padStart(2, '0')}` : ''}`, x, y + 8, { colour });
      this.tag(b, t, x, y + 8, 11, 14);
    }
  }
  edits(p, strip = false) { // handles and dimensions of the outline being edited; of a strip, only its inner edge and depth
    const g = this.g, side = this.hot >= 0 ? this.hot : this.part?.k === 'side' ? this.part.i : -1;
    if (side >= 0 && side < p.length) { this.trace([p[side], p[(side + 1) % p.length]]); g.strokeStyle = '#1d4ed8'; g.lineWidth = 5; g.stroke(); }
    if (strip) { this.trace([p[2], p[3]]); g.strokeStyle = '#1d4ed8'; g.lineWidth = side === 2 ? 5 : 2.5; g.stroke(); return this.dims(p, true, true, [1]); }
    const corner = this.part?.k === 'corner' && this.part.i < p.length ? this.part.i : -1;
    if (corner >= 0) this.arrows(p, corner);
    this.dims(p, true, true);
    for (const [i, q] of p.entries()) {
      const [x, y] = this.toScreen(q);
      g.fillStyle = i === corner ? '#1d4ed8' : '#fff'; g.strokeStyle = '#111827'; g.lineWidth = 1.5;
      g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8);
    }
  }
  // Blue is what can be typed over, as with the dimensions
  tagColour(b, t) { return b.id === this.sel && (t.id === this.tier || this.whole) && !this.also.length ? '#1d4ed8' : this.hit.has(t.id) ? RED : undefined; }
  mark(t) { return this.hit.has(t.id) ? '\u26a0\ufe0e ' : ''; }
  tag(b, t, x, y, down, up = down) { this.tags.push({ id: b.id, tier: t.id, x, y, up, down, half: Math.max(16, this.g.measureText(b.name).width / 2 + 4) }); }
  // The storey label of the selected volume, if that is what is at this point
  tagAt(x, y) {
    if (this.whole) return null;
    return this.also.length ? null : this.tags.find(q => q.id === this.sel && q.tier === this.tier && Math.abs(q.x - x) < q.half && y > q.y - q.up && y < q.y + q.down) || null;
  }
  place(b, t) {
    const top = topStoreys(b), p = t.outline.points, tops = b.tiers.filter(x => top.get(x.id) - x.storeys >= top.get(t.id)).map(x => x.outline.points), k = JSON.stringify([p, tops]);
    if (!this.places.has(k)) { if (this.places.size > 500) this.places.clear(); this.places.set(k, clearPoint(p, tops)); }
    return this.places.get(k);
  }
  arrows(p, i) {
    const g = this.g, [x, y] = this.toScreen(p[i]);
    for (const { u: w, colour, kind } of axesAt(p, i)) {
      const u = this.dir(p[i], w), a = [x + u[0] * ARROW[0], y + u[1] * ARROW[0]], b = [x + u[0] * ARROW[1], y + u[1] * ARROW[1]];
      g.strokeStyle = g.fillStyle = colour; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
      g.beginPath(); g.moveTo(b[0] + u[0] * 8, b[1] + u[1] * 8);
      g.lineTo(b[0] + u[1] * 5, b[1] - u[0] * 5); g.lineTo(b[0] - u[1] * 5, b[1] + u[0] * 5); g.closePath(); g.fill();
      if (colour !== '#1d4ed8') this.text(kind[0], b[0] + u[0] * 17, b[1] + u[1] * 17, { bold: true, colour });
    }
  }
  dims(p, closed, live, only = null) {
    const s = closed ? Math.sign(signedArea(p)) || 1 : 1, n = closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) {
      const a = this.toScreen(p[i]), b = this.toScreen(p[(i + 1) % p.length]), l = dist(a, b);
      if (l < 44 || (only && !only.includes(i))) continue;
      const nx = -(b[1] - a[1]) / l * s, ny = (b[0] - a[0]) / l * s; // outwards
      const off = Math.abs(nx) * 24 + Math.abs(ny) * 9 + 9; // clear of the side at any angle
      const x = (a[0] + b[0]) / 2 + nx * off, y = (a[1] + b[1]) / 2 + ny * off;
      this.text(fmtMm(dist(p[i], p[(i + 1) % p.length])), x, y, live ? { size: 13, colour: '#1d4ed8' } : { size: 12 });
      if (live) this.labels.push({ i, x, y });
    }
  }
  drawing({ pts, to, bad }) {
    const g = this.g, all = to ? [...pts, to] : pts;
    if (all.length > 2) { this.trace(all, true); g.fillStyle = 'rgba(42,120,214,.12)'; g.fill(); }
    this.trace(all); g.strokeStyle = bad ? '#c02626' : '#1d4ed8'; g.lineWidth = 2; g.stroke();
    this.dims(pts, false);
    for (const q of pts) { const [x, y] = this.toScreen(q); g.fillStyle = '#1d4ed8'; g.fillRect(x - 3, y - 3, 6, 6); }
  }
  marker({ p, kind, z }) {
    const g = this.g, [x, y] = this.toScreen(p, z);
    g.strokeStyle = '#c2410c'; g.lineWidth = 2;
    g.beginPath();
    if (kind === 'Midpoint') { g.moveTo(x, y - 7); g.lineTo(x + 7, y + 5); g.lineTo(x - 7, y + 5); g.closePath(); }
    else if (kind === 'On line' || kind === 'Level with start') { g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); }
    else g.rect(x - 6, y - 6, 12, 12);
    g.stroke();
    this.text(kind, x, y + 20, { size: 11, colour: '#c2410c' });
  }
  labels3d() {
    this.cam.updateMatrixWorld();
    if (this.turning) {
      const v = this.pivot().project(this.cam), g = this.g;
      g.beginPath(); g.arc((v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h, 5, 0, 2 * Math.PI);
      g.fillStyle = '#c2410c'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    }
    const grips = this.dots = this.grips();
    for (const b of this.buildings) {
      const lv = tierLevels(b, this.rules);
      for (const t of b.tiers) {
        const q = this.place(b, t), v = new T.Vector3(q[0] - this.o[0], q[1] - this.o[1], lv.get(t.id).to).project(this.cam);
        if (v.z >= 1 || this.crop?.gone(q, lv.get(t.id).to) || (this.foot && b.id === this.sel && t.id !== this.foot)) continue; // leaves room for the dimensions
        const x = (v.x + 1) / 2 * this.w, y = (1 - v.y) / 2 * this.h + (grips.some(q => q.t === t) ? (t.id === this.gripOn || (this.pulling && t.id === this.tier) ? 28 : 17) : -10);
        this.text(this.mark(t) + (t.on ? `+${t.storeys}` : `${b.name} · ${t.storeys}`), x, y, { bold: true, colour: this.tagColour(b, t) });
        this.tag(b, t, x, y, 11);
      }
    }
    for (const { p, u, b, t } of grips) {
      const g = this.g, pulling = this.pulling && t.id === this.tier, on = pulling || t.id === this.gripOn;
      const dot = (r, c) => { g.beginPath(); g.arc(p[0], p[1], r, 0, 2 * Math.PI); g.fillStyle = c; g.fill(); };
      dot(on ? 5.5 : 4, '#fff'); dot(on ? 4 : 2.75, on ? '#1d4ed8' : '#111827');
      if (!on) continue;
      for (const s of [1, -1]) for (const [w, c] of [[4, 'rgba(255,255,255,.85)'], [1.5, '#1d4ed8']]) { // a fine chevron above and below
        const a = [p[0] + u[0] * 15 * s, p[1] + u[1] * 15 * s], k = [p[0] + u[0] * 11 * s, p[1] + u[1] * 11 * s];
        g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round';
        g.beginPath(); g.moveTo(k[0] - u[1] * 4, k[1] + u[0] * 4); g.lineTo(...a); g.lineTo(k[0] + u[1] * 4, k[1] - u[0] * 4); g.stroke();
        g.lineCap = 'butt';
      }
      if (pulling) this.text(`${t.on ? '+' : ''}${t.storeys} storey${t.storeys === 1 ? '' : 's'} · building ${fmtMm(heightOf(b, this.rules))} mm${this.kept ? ' · height above kept' : ''}`, p[0], p[1] - 34, { bold: true, size: 13 });
    }
  }
}
