// Reads an ASCII DXF into flat line work: segments per layer, texts, and what was left out.
// Coordinates stay in drawing units and double precision.

export function decode(buf) {
  const u8 = new Uint8Array(buf);
  const head = new TextDecoder('latin1').decode(u8.subarray(0, 4096));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF. Save it as an ASCII DXF and load it again.');
  if (/^AC10\d\d/.test(head)) throw new Error('This is a DWG. Save it as DXF and load it again.');
  const ver = /\$ACADVER\s+1\s+AC(\d+)/.exec(head);
  // From AutoCAD 2007 (AC1021) DXF text is UTF-8
  return new TextDecoder(ver && +ver[1] < 1021 ? 'windows-1252' : 'utf-8').decode(u8);
}

// AutoCAD colour number to RGB
const BASE = [0, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0];
export function aci(n) {
  if (n < 10) return BASE[n] ?? 0xffffff;
  if (n > 249) return [0x333333, 0x5b5b5b, 0x848484, 0xadadad, 0xd6d6d6, 0xffffff][n - 250] ?? 0xffffff;
  const v = [255, 165, 127, 76, 38][(n % 10) >> 1], lo = n % 2 ? v / 2 : 0, h = (Math.floor(n / 10) - 1) / 4;
  const f = k => { const d = Math.abs(((h - k + 9) % 6) - 3); return Math.round(lo + (v - lo) * Math.max(0, Math.min(1, 2 - d))); };
  return (f(0) << 16) | (f(2) << 8) | f(4);
}
// CAD colours are chosen for a black screen: white becomes dark grey, and pale ones are darkened
export function onPaper(c) {
  let r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
  if (Math.min(r, g, b) > 245) return 0x4b5563;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum > 0.68) { const k = 0.68 / lum; r *= k; g *= k; b *= k; }
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

const mul = (m, n) => [ // m after n
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const ID = [1, 0, 0, 1, 0, 0], FLIP = [-1, 0, 0, 1, 0, 0], RAD = Math.PI / 180;

export function parseDxf(text) {
  const L = text.split(/\r\n|\n|\r/);
  const n = L.length - 1;
  let i = 0;
  const code = () => parseInt(L[i], 10), val = () => L[i + 1].trim();
  if (!/^\s*(0|999)\s*$/.test(L[0])) throw new Error('This file is not a DXF.');

  let units = 0;
  const layers = [], layerId = new Map(), blocks = new Map(), ignored = {};
  const layer = name => {
    const key = name.toUpperCase();
    if (!layerId.has(key)) { layerId.set(key, layers.length); layers.push({ name, on: true, count: 0, colour: 0x4b5563 }); }
    return layerId.get(key);
  };

  // One entity: its type and its (code, value) pairs
  function readEnt() {
    const e = { t: val(), c: [], v: [] };
    for (i += 2; i < n; i += 2) {
      const c = code();
      if (c === 0) break;
      e.c.push(c); e.v.push(L[i + 1]);
    }
    return e;
  }
  const get = (e, c, d = 0) => { const k = e.c.indexOf(c); return k < 0 ? d : parseFloat(e.v[k]); };
  const str = (e, c, d = '') => { const k = e.c.indexOf(c); return k < 0 ? d : e.v[k].trim(); };

  // True colour first, then colour number; none or 256 follows the layer, 0 follows the block
  function colourOf(e, byLayer, byBlock) {
    const t = e.c.lastIndexOf(420), n = Math.abs(get(e, 62, 256));
    if (t >= 0) return onPaper(parseInt(e.v[t], 10) & 0xffffff);
    return n === 256 ? onPaper(byLayer) : n === 0 ? onPaper(byBlock) : onPaper(aci(n));
  }

  function readEnts(end) {
    const out = [];
    let poly = null;
    while (i < n) {
      if (code() !== 0) { i += 2; continue; }
      const t = val();
      if (t === end || t === 'ENDSEC' || t === 'EOF') break;
      const e = readEnt();
      if (t === 'POLYLINE') { poly = e; e.verts = []; out.push(e); }
      else if (t === 'VERTEX' && poly) poly.verts.push(e);
      else if (t === 'SEQEND') poly = null;
      else out.push(e);
    }
    return out;
  }

  let ents = [];
  while (i < n) {
    if (code() !== 0 || val() !== 'SECTION') { i += 2; continue; }
    i += 2;
    const name = val();
    i += 2;
    if (name === 'ENTITIES') ents = readEnts('ENDSEC');
    else while (i < n && !(code() === 0 && val() === 'ENDSEC')) {
      if (name === 'HEADER' && code() === 9 && val() === '$INSUNITS') { i += 2; units = parseInt(val(), 10) || 0; }
      else if (name === 'TABLES' && code() === 0 && val() === 'LAYER') {
        const e = readEnt();
        const l = layers[layer(str(e, 2))];
        l.colour = colourOf(e, 0xffffff, 0xffffff);
        if (get(e, 70) & 1 || get(e, 62, 7) < 0) l.on = false; // frozen or off in the drawing
        continue;
      } else if (name === 'BLOCKS' && code() === 0 && val() === 'BLOCK') {
        const b = readEnt();
        blocks.set(str(b, 2).toUpperCase(), { x: get(b, 10), y: get(b, 20), ents: readEnts('ENDBLK') });
        continue;
      }
      i += 2;
    }
  }

  let seg = new Float64Array(1 << 16), ns = 0;
  const segLayer = [], segColour = [], segEnt = [], entClosed = [], entElev = [], texts = [];
  let col = 0; // colour of the entity being drawn
  let ent = -1; // the line, polyline or arc being drawn: the importer (imp.js) takes each one as a whole
  const start = (closed, z = 0) => { entClosed.push(!!closed); entElev.push(Number.isFinite(z) ? z : 0); ent = entClosed.length - 1; }; // z: elevation, as a polyline's (imp.js reads it as a height)
  function line(a, b, l) {
    if (!(Number.isFinite(a[0] + a[1] + b[0] + b[1])) || (a[0] === b[0] && a[1] === b[1])) return;
    if (ns * 4 + 4 > seg.length) { const s = new Float64Array(seg.length * 2); s.set(seg); seg = s; }
    seg.set([a[0], a[1], b[0], b[1]], ns * 4);
    ns++; segLayer.push(l); segColour.push(col); segEnt.push(ent); layers[l].count++;
  }
  function path(p, m, l, closed) {
    const q = p.map(v => ap(m, v[0], v[1]));
    for (let k = 0; k + 1 < q.length; k++) line(q[k], q[k + 1], l);
    if (closed && q.length > 2) line(q[q.length - 1], q[0], l);
  }
  function arc(cx, cy, r, a0, a1) { // radians, anticlockwise when a1 > a0
    const k = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (7.5 * RAD))), out = [];
    for (let j = 0; j <= k; j++) { const a = a0 + (a1 - a0) * j / k; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out;
  }
  function bulged(v, closed) { // v: [x, y, bulge]
    const out = [];
    for (let k = 0; k < v.length; k++) {
      const a = v[k], b = v[(k + 1) % v.length];
      out.push(a);
      if (!a[2] || (k === v.length - 1 && !closed)) continue;
      const th = 4 * Math.atan(a[2]), dx = b[0] - a[0], dy = b[1] - a[1];
      if (!dx && !dy) continue;
      const h = 1 / Math.tan(th / 2) / 2, cx = (a[0] + b[0]) / 2 - dy * h, cy = (a[1] + b[1]) / 2 + dx * h;
      const s = Math.atan2(a[1] - cy, a[0] - cx);
      out.push(...arc(cx, cy, Math.hypot(a[0] - cx, a[1] - cy), s, s + th).slice(1, -1));
    }
    return out;
  }
  function spline(e) {
    const deg = get(e, 71, 3), K = [], W = [], P = [];
    e.c.forEach((c, k) => {
      const v = parseFloat(e.v[k]);
      if (c === 40) K.push(v); else if (c === 41) W.push(v); else if (c === 10) P.push([v, 0]); else if (c === 20 && P.length) P[P.length - 1][1] = v;
    });
    if (P.length <= deg || K.length < P.length + deg + 1) return null;
    const out = [], steps = Math.min(400, (P.length - deg) * 8), t0 = K[deg], t1 = K[P.length];
    for (let s = 0; s <= steps; s++) {
      const t = t0 + (t1 - t0) * s / steps;
      let k = deg;
      while (k < P.length - 1 && t >= K[k + 1]) k++;
      const d = [];
      for (let j = 0; j <= deg; j++) { const p = P[k - deg + j], w = W[k - deg + j] || 1; d.push([p[0] * w, p[1] * w, w]); }
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const lo = K[j + k - deg], span = K[j + 1 + k - r] - lo, a = span ? (t - lo) / span : 0;
        d[j] = d[j].map((x, q) => (1 - a) * d[j - 1][q] + a * x);
      }
      out.push([d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]]);
    }
    return out;
  }
  const plain = s => s.replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[uUoO]/g, '');
  const mplain = s => plain(s.replace(/\\P/g, ' ').replace(/\\[ACcFfHhQTWp][^;\\]*;/g, '').replace(/\\[LlOoKk]/g, '')
    .replace(/\\S([^;]*);/g, '$1').replace(/\\~/g, ' ').replace(/[{}]/g, ''));
  function label(e, m, l, s, h, rot) {
    const alt = e.t !== 'MTEXT' && (get(e, 72) || get(e, 73)) && e.c.includes(11);
    const [x, y] = ap(m, get(e, alt ? 11 : 10), get(e, alt ? 21 : 20));
    if (!s || !Number.isFinite(x + y)) return;
    const k = Math.hypot(m[2], m[3]);
    texts.push({ x, y, h: h * k, rot: rot + Math.atan2(m[1], m[0]), s: s.slice(0, 200), l, c: col });
    layers[l].count++;
  }

  function emit(list, m0, parent, depth, block = 0x4b5563) {
    for (const e of list) {
      if (get(e, 67) === 1 || get(e, 60) === 1) continue; // paper space, invisible
      const name = str(e, 8, '0');
      const l = name === '0' && parent !== null ? parent : layer(name);
      const own = col = colourOf(e, layers[l].colour, block);
      const ocs = ['LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'TEXT', 'ATTRIB', 'INSERT'].includes(e.t);
      const m = ocs && get(e, 230, 1) < 0 ? mul(m0, FLIP) : m0;
      switch (e.t) {
        case 'LINE': start(false); line(ap(m, get(e, 10), get(e, 20)), ap(m, get(e, 11), get(e, 21)), l); break;
        case 'LWPOLYLINE': {
          const v = [];
          e.c.forEach((c, k) => {
            if (c === 10) v.push([parseFloat(e.v[k]), 0, 0]);
            else if (c === 20 && v.length) v[v.length - 1][1] = parseFloat(e.v[k]);
            else if (c === 42 && v.length) v[v.length - 1][2] = parseFloat(e.v[k]);
          });
          const closed = !!(get(e, 70) & 1);
          start(closed, get(e, 38));
          path(bulged(v, closed), m, l, closed);
          break;
        }
        case 'POLYLINE': {
          const f = get(e, 70);
          if (f & 80) { ignored.MESH = (ignored.MESH || 0) + 1; break; }
          const v = e.verts.filter(q => !(get(q, 70) & 16)).map(q => [get(q, 10), get(q, 20), get(q, 42)]);
          start(f & 1, f & 8 ? 0 : get(e, 30)); // 3D polylines: no one elevation
          path(bulged(v, !!(f & 1)), m, l, !!(f & 1));
          break;
        }
        case 'CIRCLE': start(true); path(arc(get(e, 10), get(e, 20), get(e, 40), 0, 2 * Math.PI), m, l); break;
        case 'ARC': {
          const a = get(e, 50) * RAD;
          let b = get(e, 51) * RAD;
          while (b <= a) b += 2 * Math.PI;
          start(false);
          path(arc(get(e, 10), get(e, 20), get(e, 40), a, b), m, l);
          break;
        }
        case 'ELLIPSE': {
          const mx = get(e, 11), my = get(e, 21), r = get(e, 40, 1) * (get(e, 230, 1) < 0 ? -1 : 1);
          const a = get(e, 41);
          let b = get(e, 42, 2 * Math.PI);
          while (b <= a) b += 2 * Math.PI;
          start(false);
          path(arc(0, 0, 1, a, b), mul(m, [mx, my, -my * r, mx * r, get(e, 10), get(e, 20)]), l);
          break;
        }
        case 'SPLINE': {
          const p = spline(e);
          start(false);
          if (p) path(p, m, l); else ignored.SPLINE = (ignored.SPLINE || 0) + 1;
          break;
        }
        case 'TEXT': case 'ATTRIB': label(e, m, l, plain(str(e, 1)), get(e, 40, 1), get(e, 50) * RAD); break;
        case 'MTEXT': {
          const s = e.v.filter((_, k) => e.c[k] === 3).join('') + str(e, 1);
          label(e, m, l, mplain(s), get(e, 40, 1), e.c.includes(11) ? Math.atan2(get(e, 21), get(e, 11)) : get(e, 50) * RAD);
          break;
        }
        case 'INSERT': case 'DIMENSION': {
          const b = blocks.get(str(e, 2).toUpperCase());
          if (!b || depth > 12) { ignored[e.t] = (ignored[e.t] || 0) + 1; break; }
          if (e.t === 'DIMENSION') { emit(b.ents, m, l, depth + 1, own); break; }
          const a = get(e, 50) * RAD, sx = get(e, 41, 1), sy = get(e, 42, 1), c = Math.cos(a), s = Math.sin(a);
          const cols = Math.max(1, get(e, 70, 1)), rows = Math.max(1, get(e, 71, 1));
          if (cols * rows > 10000) { ignored.INSERT = (ignored.INSERT || 0) + 1; break; }
          for (let q = 0; q < cols; q++) for (let w = 0; w < rows; w++) {
            const dx = q * get(e, 44), dy = w * get(e, 45);
            const put = [c * sx, s * sx, -s * sy, c * sy, get(e, 10) + c * dx - s * dy, get(e, 20) + s * dx + c * dy];
            emit(b.ents, mul(mul(m, put), [1, 0, 0, 1, -b.x, -b.y]), l, depth + 1, own);
          }
          break;
        }
        case 'VIEWPORT': case 'ATTDEF': break;
        default: ignored[e.t] = (ignored[e.t] || 0) + 1;
      }
    }
  }
  emit(ents, ID, null, 0);
  if (!ns && !texts.length) throw new Error('No lines were found in this DXF.');
  return { units, layers, segs: seg.slice(0, ns * 4), segLayer: Uint16Array.from(segLayer), segColour: Uint32Array.from(segColour), segEnt: Uint32Array.from(segEnt), entClosed, entElev: Float64Array.from(entElev), texts, ignored, box: mainBox(seg, ns, texts) };
}

// Extent of the drawing. Strays (often something left at 0,0) are dropped when they dwarf the rest.
export function mainBox(seg, ns, texts) {
  const xs = [], ys = [], step = Math.max(1, Math.floor(ns / 20000));
  let full = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x, y) => { full = [Math.min(full[0], x), Math.min(full[1], y), Math.max(full[2], x), Math.max(full[3], y)]; };
  for (let k = 0; k < ns; k++) {
    const o = k * 4;
    grow(seg[o], seg[o + 1]); grow(seg[o + 2], seg[o + 3]);
    if (k % step === 0) { xs.push(seg[o], seg[o + 2]); ys.push(seg[o + 1], seg[o + 3]); }
  }
  if (!ns) { for (const t of texts) grow(t.x, t.y); return full; }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const at = (a, f) => a[Math.round((a.length - 1) * f)];
  const core = [at(xs, 0.02), at(ys, 0.02), at(xs, 0.98), at(ys, 0.98)];
  const cs = Math.max(core[2] - core[0], core[3] - core[1]), fs = Math.max(full[2] - full[0], full[3] - full[1]);
  if (!cs || fs < 20 * cs) return full;
  return [core[0] - cs * 0.1, core[1] - cs * 0.1, core[2] + cs * 0.1, core[3] + cs * 0.1];
}
