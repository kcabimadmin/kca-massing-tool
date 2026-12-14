// Plan and 3D. The underlay and volumes are WebGL around a local origin;
// in plan the buildings, snaps and dimensions are drawn on a 2D canvas at full precision.
import * as T from '../lib/three.module.js';
import { OrbitControls } from '../lib/orbit.js';
import { innerPoint, signedArea, dist } from './geom.js';
import { tierLevels, useOf } from './model.js';

const mm = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const fmtMm = m => mm.format(Math.round(m * 1000));

export class View {
  constructor(gl, ov) {
    this.gl = gl; this.ov = ov; this.g = ov.getContext('2d');
    this.mode = 'plan';
    this.c = [0, 0]; this.s = 4; // plan centre (metres) and pixels per metre
    this.o = [0, 0]; // local origin
    this.underlays = []; this.buildings = []; this.rules = null; this.sel = null;
    this.draft = null; this.snap = null;
    this.r = new T.WebGLRenderer({ canvas: gl, antialias: true });
    this.r.setPixelRatio(devicePixelRatio);
    this.scene = new T.Scene();
    this.scene.background = new T.Color('#f7f8fa');
    this.scene.add(new T.HemisphereLight('#ffffff', '#b9c0c9', 2.2));
    const sun = new T.DirectionalLight('#ffffff', 1.8);
    sun.position.set(-0.6, -1, 1.4);
    this.scene.add(sun);
    this.lines = new T.Group(); this.masses = new T.Group();
    this.scene.add(this.lines, this.masses);
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 4000);
    this.persp = new T.PerspectiveCamera(40, 1, 1, 60000);
    this.persp.up.set(0, 0, 1);
    this.orbit = new OrbitControls(this.persp, gl);
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.01;
    this.orbit.zoomToCursor = true;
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
  toScreen(p) { return [(p[0] - this.c[0]) * this.s + this.w / 2, this.h / 2 - (p[1] - this.c[1]) * this.s]; }
  toWorld(x, y) { return [(x - this.w / 2) / this.s + this.c[0], (this.h / 2 - y) / this.s + this.c[1]]; }
  zoomAt(x, y, k) {
    const p = this.toWorld(x, y);
    this.s = Math.min(3000, Math.max(0.002, this.s * k));
    this.c = [p[0] - (x - this.w / 2) / this.s, p[1] + (y - this.h / 2) / this.s];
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
    this.near(c);
    if (this.mode === 'plan') { this.c = c; this.s = Math.min(this.w / w, this.h / h) * 0.88; }
    else {
      let top = 0;
      if (this.rules) for (const q of this.buildings) for (const l of tierLevels(q, this.rules).values()) top = Math.max(top, l.to);
      const r = Math.hypot(w, h, top) / 2, d = r / Math.sin(T.MathUtils.degToRad(20)) / Math.min(1, this.w / this.h);
      const t = new T.Vector3(c[0] - this.o[0], c[1] - this.o[1], top / 2);
      this.orbit.target.copy(t);
      this.persp.position.copy(t).add(new T.Vector3(-0.55, -0.75, 0.6).normalize().multiplyScalar(d));
      this.orbit.update();
      this.placed = true;
    }
    this.draw();
  }

  static wipe(group) {
    group.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    group.clear();
  }

  setUnderlays(list) {
    this.underlays = list;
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
      u.meshes = pos.map((a, l) => {
        if (!a.length) return null;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(a, 3));
        const m = new T.LineSegments(g, new T.LineBasicMaterial({ color: u.colour }));
        m.frustumCulled = false;
        this.lines.add(m);
        return m;
      });
    }
    this.showLayers();
  }
  showLayers() {
    for (const u of this.underlays) u.meshes.forEach((m, l) => {
      if (m) { m.visible = u.on && u.layers[l].on; m.material.color.set(u.colour); }
    });
    this.draw();
  }

  setBuildings(list, rules) {
    this.buildings = list; this.rules = rules;
    if (this.mode === '3d') this.build3d();
    this.draw();
  }
  build3d() {
    View.wipe(this.masses);
    if (!this.rules) return;
    for (const b of this.buildings) {
      const lv = tierLevels(b, this.rules);
      for (const t of b.tiers) {
        const l = lv.get(t.id), sel = b.id === this.sel;
        let p = t.outline.points.map(q => [q[0] - this.o[0], q[1] - this.o[1]]);
        if (signedArea(p) < 0) p = p.reverse();
        const g = new T.ExtrudeGeometry(new T.Shape(p.map(q => new T.Vector2(q[0], q[1]))), { depth: l.to - l.from, bevelEnabled: false });
        const m = new T.Mesh(g, new T.MeshLambertMaterial({ color: useOf(t.use).colour, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
        if (sel) m.material.emissive.set('#333333');
        m.position.z = l.from;
        m.userData.id = b.id;
        const e = [];
        for (const z of l.floors) p.forEach((q, i) => { const r = p[(i + 1) % p.length]; e.push(q[0], q[1], z, r[0], r[1], z); });
        for (const q of p) e.push(q[0], q[1], l.from, q[0], q[1], l.to);
        const eg = new T.BufferGeometry();
        eg.setAttribute('position', new T.Float32BufferAttribute(e, 3));
        this.masses.add(m, new T.LineSegments(eg, new T.LineBasicMaterial({ color: sel ? '#111827' : '#ffffff', transparent: true, opacity: sel ? 0.9 : 0.6 })));
      }
    }
  }
  pick(x, y) {
    const r = new T.Raycaster();
    r.setFromCamera(new T.Vector2(x / this.w * 2 - 1, 1 - y / this.h * 2), this.persp);
    return r.intersectObjects(this.masses.children.filter(m => m.isMesh))[0]?.object.userData.id ?? null;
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
    const g = this.g, k = devicePixelRatio;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (this.mode === '3d') {
      this.persp.aspect = this.w / this.h; this.persp.updateProjectionMatrix();
      this.masses.visible = true;
      this.r.render(this.scene, this.persp);
      return this.labels3d();
    }
    const c = this.flat, hw = this.w / 2 / this.s, hh = this.h / 2 / this.s;
    c.left = -hw; c.right = hw; c.top = hh; c.bottom = -hh;
    c.position.set(this.c[0] - this.o[0], this.c[1] - this.o[1], 2000);
    c.updateProjectionMatrix();
    this.masses.visible = false;
    this.r.render(this.scene, c);
    this.texts();
    for (const b of this.buildings) this.building(b);
    if (this.draft) this.drawing(this.draft);
    if (this.snap) this.marker(this.snap);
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
    for (const u of this.underlays) if (u.on) {
      g.fillStyle = u.colour;
      for (const t of u.texts) {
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
  }
  trace(p, close) {
    const g = this.g;
    g.beginPath();
    p.forEach((q, i) => { const [x, y] = this.toScreen(q); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    if (close) g.closePath();
  }
  building(b) {
    const g = this.g, sel = b.id === this.sel;
    for (const t of b.tiers) {
      const p = t.outline.points, col = useOf(t.use).colour;
      this.trace(p, true);
      g.globalAlpha = sel ? 0.45 : 0.3; g.fillStyle = col; g.fill();
      g.globalAlpha = 1; g.strokeStyle = sel ? '#111827' : col; g.lineWidth = sel ? 2 : 1.5; g.stroke();
      if (sel) {
        this.dims(p, true);
        for (const q of p) {
          const [x, y] = this.toScreen(q);
          g.fillStyle = '#fff'; g.strokeStyle = '#111827'; g.lineWidth = 1.5;
          g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 4, y - 4, 8, 8);
        }
      }
    }
    const t = b.tiers[0], p = t.outline.points, xs = p.map(q => q[0]);
    if ((Math.max(...xs) - Math.min(...xs)) * this.s < 26) return;
    const [x, y] = this.toScreen(innerPoint(p));
    this.text(b.name, x, y - 8, { bold: true, size: 13 });
    this.text(`${t.storeys} st`, x, y + 8);
  }
  dims(p, closed) {
    const s = closed ? Math.sign(signedArea(p)) || 1 : 1, n = closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) {
      const a = this.toScreen(p[i]), b = this.toScreen(p[(i + 1) % p.length]), l = dist(a, b);
      if (l < 44) continue;
      const nx = -(b[1] - a[1]) / l * s, ny = (b[0] - a[0]) / l * s; // outwards
      this.text(fmtMm(dist(p[i], p[(i + 1) % p.length])), (a[0] + b[0]) / 2 + nx * 24, (a[1] + b[1]) / 2 + ny * 14, { size: 12 });
    }
  }
  drawing({ pts, to, bad }) {
    const g = this.g, all = to ? [...pts, to] : pts;
    if (all.length > 2) { this.trace(all, true); g.fillStyle = 'rgba(42,120,214,.12)'; g.fill(); }
    this.trace(all); g.strokeStyle = bad ? '#c02626' : '#1d4ed8'; g.lineWidth = 2; g.stroke();
    this.dims(pts, false);
    for (const q of pts) { const [x, y] = this.toScreen(q); g.fillStyle = '#1d4ed8'; g.fillRect(x - 3, y - 3, 6, 6); }
  }
  marker({ p, kind }) {
    const g = this.g, [x, y] = this.toScreen(p);
    g.strokeStyle = '#c2410c'; g.lineWidth = 2;
    g.beginPath();
    if (kind === 'Midpoint') { g.moveTo(x, y - 7); g.lineTo(x + 7, y + 5); g.lineTo(x - 7, y + 5); g.closePath(); }
    else if (kind === 'On line' || kind === 'Level with start') { g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); }
    else g.rect(x - 6, y - 6, 12, 12);
    g.stroke();
    this.text(kind, x, y + 20, { size: 11, colour: '#c2410c' });
  }
  labels3d() {
    this.persp.updateMatrixWorld();
    for (const b of this.buildings) {
      const lv = tierLevels(b, this.rules), t = b.tiers[b.tiers.length - 1], q = innerPoint(t.outline.points);
      const v = new T.Vector3(q[0] - this.o[0], q[1] - this.o[1], lv.get(t.id).to).project(this.persp);
      if (v.z < 1) this.text(`${b.name} · ${t.storeys}`, (v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h - 10, { bold: true });
    }
  }
}
