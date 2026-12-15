// Plane geometry for straight-edged polygons. Points are [x, y] in metres.
export const TOL = 0.001; // 1 mm

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function signedArea(p) {
  // Taken relative to the first point: real-world coordinates are in the millions.
  let s = 0;
  const [ox, oy] = p[0];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += (a[0] - ox) * (b[1] - oy) - (b[0] - ox) * (a[1] - oy);
  }
  return s / 2;
}
export const area = p => (p.length < 3 ? 0 : Math.abs(signedArea(p)));

export function nearestOnSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}
export const segDist = (p, a, b) => dist(p, nearestOnSeg(p, a, b));

// Signed distance of c from the line a-b
function side(a, b, c) {
  const l = dist(a, b);
  return l ? ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l : 0;
}
// True only when the segments cross at a point inside both
export function crosses(a, b, c, d) {
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  return ((s1 > TOL && s2 < -TOL) || (s1 < -TOL && s2 > TOL)) &&
         ((s3 > TOL && s4 < -TOL) || (s3 < -TOL && s4 > TOL));
}
export const touches = (a, b, c, d) => crosses(a, b, c, d) ||
  segDist(a, c, d) < TOL || segDist(b, c, d) < TOL || segDist(c, a, b) < TOL || segDist(d, a, b) < TOL;

// Where the ray from o along unit vector u meets the segment a-b (distance along the ray), or null
export function rayHit(o, u, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], den = u[0] * dy - u[1] * dx;
  if (Math.abs(den) < 1e-6 * Math.hypot(dx, dy)) return null;
  const ax = a[0] - o[0], ay = a[1] - o[1];
  const t = (ax * dy - ay * dx) / den, k = (ax * u[1] - ay * u[0]) / den;
  return t > TOL && k >= -1e-9 && k <= 1 + 1e-9 ? t : null;
}

// An open path (while drawing) or a closed outline that never meets itself
export function pathOk(p, closed) {
  const n = p.length, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const a = p[i], b = p[(i + 1) % n];
    if (dist(a, b) < TOL) return false;
    for (let j = i + 1; j < m; j++) {
      const c = p[j], d = p[(j + 1) % n];
      if (j === i + 1 || (closed && i === 0 && j === n - 1)) {
        // Neighbours share a point; they must not fold back over each other
        const [q, r, s] = j === i + 1 ? [a, b, d] : [c, a, b];
        if (segDist(s, q, r) < TOL || segDist(q, r, s) < TOL) return false;
      } else if (touches(a, b, c, d)) return false;
    }
  }
  return true;
}
export const outlineOk = p => p.length >= 3 && area(p) >= 0.01 && pathOk(p, true);

// Drops repeated points and points in the middle of a straight side
export function clean(pts) {
  const p = pts.map(q => [q[0], q[1]]);
  for (let i = 0; i < p.length && p.length > 3;) {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
    if (dist(p[i], a) < TOL || segDist(p[i], a, b) < TOL) { p.splice(i, 1); i = Math.max(0, i - 1); } else i++;
  }
  return p;
}

export const unit = (a, b) => { const d = dist(a, b) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
function lineMeet(p, u, q, v) {
  const den = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den;
  return [p[0] + u[0] * t, p[1] + u[1] * t];
}
// Moves side j so that it passes through q. It stays parallel, and the sides next to it
// keep their direction and only get longer or shorter. Where the next side is in line with it
// (a corner added in the middle of a side) a step is made. Null if the outline would break.
export function moveSide(p, j, q) {
  const n = p.length, at = k => p[(k + n) % n], a = at(j), b = at(j + 1), u = unit(a, b);
  const s = lineMeet(q, u, at(j - 1), unit(at(j - 1), a)), t = lineMeet(q, u, at(j + 2), unit(b, at(j + 2)));
  const h = (q[1] - a[1]) * u[0] - (q[0] - a[0]) * u[1], out = v => [v[0] - u[1] * h, v[1] + u[0] * h];
  if ((!s || !t) && Math.abs(h) < TOL) return p.map(v => [...v]);
  const c = s || out(a), d = t || out(b), ahead = (v, w, x) => (w[0] - v[0]) * x[0] + (w[1] - v[1]) * x[1] >= TOL;
  if (!ahead(c, d, u) || (s && !ahead(at(j - 1), s, unit(at(j - 1), a))) || (t && !ahead(t, at(j + 2), unit(b, at(j + 2))))) return null;
  const r = p.flatMap((v, k) => (k === (j + n) % n ? (s ? [s] : [a, c]) : k === (j + 1) % n ? (t ? [t] : [d, b]) : [[v[0], v[1]]]));
  return outlineOk(r) ? r : null;
}
// Gives side i a length by moving the side at its far end, or at its near end
export function setLength(p, i, len, far = true) {
  const n = p.length, a = p[i], b = p[(i + 1) % n], u = unit(a, b);
  // With a corner in the middle of a straight side, only that corner slides along it
  const m = far ? (i + 1) % n : i;
  if (isFlat(p, m)) {
    const r = p.map(v => [...v]);
    r[m] = far ? [a[0] + u[0] * len, a[1] + u[1] * len] : [b[0] - u[0] * len, b[1] - u[1] * len];
    return outlineOk(r) ? r : null;
  }
  return far ? moveSide(p, (i + 1) % n, [a[0] + u[0] * len, a[1] + u[1] * len])
    : moveSide(p, (i + n - 1) % n, [b[0] - u[0] * len, b[1] - u[1] * len]);
}

// Is corner i in the middle of a straight side?
export function isFlat(p, i) {
  const n = p.length, u = unit(p[(i + n - 1) % n], p[i]), v = unit(p[i], p[(i + 1) % n]);
  return Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-6;
}
// Is corner i a right angle?
export function isSquare(p, i) {
  const n = p.length, u = unit(p[i], p[(i + n - 1) % n]), v = unit(p[i], p[(i + 1) % n]);
  return Math.abs(u[0] * v[0] + u[1] * v[1]) < 1e-6;
}
// Where corner i can go, within r of w, to make a right angle at itself or at the corner on
// either side of it. Two right angles at once win over one. With axis { o, u } it stays on that line.
export function squareSnap(p, i, w, r, axis = null) {
  const n = p.length, at = k => p[(k + n) % n], a = at(i - 1), b = at(i + 1), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], R = dist(a, b) / 2;
  const go = (o, u, t) => [o[0] + u[0] * t, o[1] + u[1] * t], dot = (q, o, u) => (q[0] - o[0]) * u[0] + (q[1] - o[1]) * u[1];
  // Right angle at a neighbour: a line through it. Right angle at the corner: the circle across both neighbours.
  const lines = [[a, at(i - 2)], [b, at(i + 2)]].map(([o, z]) => { const u = unit(z, o); return { o, u: [-u[1], u[0]] }; });
  const onCircle = ({ o, u }) => {
    const k = dot(o, c, u), d = k * k - dist(o, c) ** 2 + R * R;
    return d < 0 ? [] : [go(o, u, -k - Math.sqrt(d)), go(o, u, -k + Math.sqrt(d))];
  };
  const best = (list, reach) => list.filter(q => q && dist(q, w) < reach && dist(q, a) > 0.1 && dist(q, b) > 0.1 &&
    outlineOk(p.map((v, k) => (k === i ? q : v)))).sort((s, t) => dist(s, w) - dist(t, w))[0] || null;
  if (axis) return best([...lines.map(l => lineMeet(axis.o, axis.u, l.o, l.u)), ...onCircle(axis)], r);
  const two = best([lineMeet(lines[0].o, lines[0].u, lines[1].o, lines[1].u), ...lines.flatMap(onCircle)], r);
  if (two) return two;
  // One right angle: slide along, with one side rounded to 100 mm
  const one = lines.map(({ o, u }) => { const t = dot(w, o, u); return dist(go(o, u, t), w) < r ? go(o, u, Math.round(t * 10) / 10) : null; });
  const f = go(c, unit(c, w), R);
  if (dist(f, w) < r) {
    const e = unit(a, b), m = [-e[1], e[0]], l = Math.min(2 * R, Math.round(dist(a, f) * 10) / 10), x = l * l / (2 * R);
    one.push(go(go(a, e, x), m, Math.sign(dot(f, a, m)) * Math.sqrt(l * l - x * x)));
  }
  return best(one, r + 0.1);
}

const edges = p => p.map((a, i) => [a, p[(i + 1) % p.length]]);
export const onEdge = (q, p) => edges(p).some(([a, b]) => segDist(q, a, b) < TOL);
export function inside(q, p) {
  let r = false;
  for (const [a, b] of edges(p))
    if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) r = !r;
  return r;
}
export const strictIn = (q, p) => inside(q, p) && !onEdge(q, p);

export function bounds(list) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of list) {
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  }
  return b;
}
export const joinBounds = (a, b) => !a ? b : !b ? a :
  [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

// Does outline p lie fully within q? Sharing part of a side is fine.
export function within(p, q) {
  const on = v => onEdge(v, q) || inside(v, q), ep = edges(p), eq = edges(q);
  return p.every(on) && ep.every(([a, b]) => on([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) &&
    !ep.some(([a, b]) => eq.some(([c, d]) => crosses(a, b, c, d))) && !q.some(v => strictIn(v, p));
}
// Shortest distance between two outlines, and the points where it is. 0 if they overlap or touch.
export function gap(p, q) {
  if (overlap(p, q)) return { d: 0, a: p[0], b: p[0] };
  let best = { d: Infinity };
  for (const [s, t, turn] of [[p, q, false], [q, p, true]]) for (const v of s) for (const [a, b] of edges(t)) {
    const w = nearestOnSeg(v, a, b), d = dist(v, w);
    if (d < best.d) best = turn ? { d, a: w, b: v } : { d, a: v, b: w };
  }
  return best;
}
// Everything within r of an outline: shapes that fill it together, all turning the same way, and
// its edge as open lines
export function around(p, r) {
  if (signedArea(p) < 0) p = [...p].reverse();
  const n = p.length, STEP = Math.PI / 36, fill = [p], line = [];
  const far = q => p.every((a, i) => segDist(q, a, p[(i + 1) % n]) > r - 1e-4) && !inside(q, p);
  let run = [];
  const add = q => { if (far(q)) run.push(q); else { if (run.length > 1) line.push(run); run = []; } };
  p.forEach((a, i) => {
    const b = p[(i + 1) % n], c = p[(i + 2) % n], u = unit(a, b), v = unit(b, c), o = [u[1] * r, -u[0] * r];
    fill.push([[a[0] + o[0], a[1] + o[1]], [b[0] + o[0], b[1] + o[1]], b, a]);
    fill.push(Array.from({ length: 48 }, (_, k) => [b[0] + r * Math.cos(k * Math.PI / 24), b[1] + r * Math.sin(k * Math.PI / 24)]));
    const m = Math.max(1, Math.ceil(dist(a, b) / Math.max(0.5, r / 20)));
    for (let k = 0; k <= m; k++) add([a[0] + (b[0] - a[0]) * k / m + o[0], a[1] + (b[1] - a[1]) * k / m + o[1]]);
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]), t0 = Math.atan2(o[1], o[0]), s = Math.ceil(turn / STEP);
    for (let k = 1; k < s; k++) add([b[0] + r * Math.cos(t0 + turn * k / s), b[1] + r * Math.sin(t0 + turn * k / s)]);
  });
  if (run.length > 1) line.push(run);
  if (line.length === 1 && line[0].length && far(line[0][0])) line[0].push(line[0][0]);
  return { fill, line };
}
// The area two outlines share, cut into pieces with two level sides (no piece if they share none)
export const shared = (p, q) => pieces([p, q], f => f[0] && f[1]);
// Where several outlines overlay one another, the part for which keep(inside) is true, where inside[k]
// says whether the point is inside outline k. Cut into pieces with two level sides.
export function pieces(list, keep) {
  const [ox, oy] = list[0][0], es = list.flatMap((r, k) => edges(r.map(v => [v[0] - ox, v[1] - oy])).map(e => [...e, k]));
  const ys = es.map(e => e[0][1]);
  for (const [i, [a, b, k]] of es.entries()) for (const [c, d, l] of es.slice(i + 1)) { // where sides cross
    if (k === l) continue;
    const u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - c[0], d[1] - c[1]], den = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(den) < 1e-12) continue;
    const t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / den, s = ((c[0] - a[0]) * u[1] - (c[1] - a[1]) * u[0]) / den;
    if (t > 0 && t < 1 && s > 0 && s < 1) ys.push(a[1] + u[1] * t);
  }
  ys.sort((a, b) => a - b);
  const x = ([a, b], y) => a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), out = [];
  for (let i = 1; i < ys.length; i++) {
    const lo = ys[i - 1], hi = ys[i], m = (lo + hi) / 2;
    if (hi - lo < 1e-6) continue;
    const on = es.filter(([a, b]) => (a[1] > m) !== (b[1] > m)).sort((e, f) => x(e, m) - x(f, m)), g = list.map(() => false), spans = [];
    for (let j = 0; j < on.length - 1; j++) { // spans between neighbouring sides where keep holds, joined up
      g[on[j][2]] = !g[on[j][2]];
      if (!keep(g) || x(on[j + 1], m) - x(on[j], m) <= 1e-9) continue;
      const s = spans[spans.length - 1];
      if (s && s.r === on[j]) s.r = on[j + 1]; else spans.push({ l: on[j], r: on[j + 1] });
    }
    for (const { l, r } of spans) if (x(r, m) - x(l, m) > TOL) out.push([[l, lo], [r, lo], [r, hi], [l, hi]].map(([e, y]) => [x(e, y) + ox, y + oy]));
  }
  return out;
}
const keepAt = () => false;
// A place for a label: inside the outline and clear of the outlines standing on it
export function clearPoint(p, tops) {
  const c = innerPoint(p);
  if (!tops.some(t => inside(c, t))) return c;
  const b = bounds(p), sides = [p, ...tops].flatMap(edges), n = 20;
  let best = null;
  for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) {
    const q = [b[0] + (b[2] - b[0]) * i / n, b[1] + (b[3] - b[1]) * j / n];
    if (!inside(q, p) || tops.some(t => inside(q, t))) continue;
    const d = Math.min(...sides.map(([s, e]) => segDist(q, s, e)));
    if (!best || d > best.d) best = { d, q };
  }
  return best ? best.q : c;
}

// Selection box from corner a to corner b, on shapes already on screen. Left to right takes only
// what is fully inside; right to left takes anything it touches.
export function boxTakes(shapes, a, b) {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const on = q => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1, box = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  if (b[0] >= a[0]) return shapes.length > 0 && shapes.every(p => p.every(on));
  return shapes.some(p => p.some(on) || inside(box[0], p) || edges(p).some(([c, d]) => edges(box).some(([e, f]) => crosses(c, d, e, f))));
}

// A point well inside the outline: the centroid, or the middle of the widest span on a horizontal cut
export function innerPoint(p) {
  const [ox, oy] = p[0];
  let cx = 0, cy = 0;
  for (const [a, b] of edges(p)) {
    const k = (a[0] - ox) * (b[1] - oy) - (b[0] - ox) * (a[1] - oy);
    cx += (a[0] + b[0] - 2 * ox) * k; cy += (a[1] + b[1] - 2 * oy) * k;
  }
  const s = 6 * signedArea(p), c = [ox + cx / s, oy + cy / s];
  if (s && strictIn(c, p)) return c;
  const ys = [...new Set(p.map(q => q[1]))].sort((a, b) => a - b);
  let best = null;
  for (let i = 0; i < ys.length - 1; i++) {
    const y = (ys[i] + ys[i + 1]) / 2, h = ys[i + 1] - ys[i];
    const xs = edges(p).filter(([a, b]) => (a[1] > y) !== (b[1] > y))
      .map(([a, b]) => (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]).sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const score = Math.min(xs[k + 1] - xs[k], h * 3);
      if (!best || score > best.score) best = { score, p: [(xs[k] + xs[k + 1]) / 2, y] };
    }
  }
  return best ? best.p : p[0];
}

// Do two outlines share floor area? Touching along a side does not count.
export function overlap(p, q) {
  const a = bounds(p), b = bounds(q);
  if (a[0] > b[2] - TOL || b[0] > a[2] - TOL || a[1] > b[3] - TOL || b[1] > a[3] - TOL) return false;
  const ep = edges(p), eq = edges(q);
  if (ep.some(([s, t]) => eq.some(([u, v]) => crosses(s, t, u, v)))) return true;
  const probe = (e, r) => e.some(([s, t]) => strictIn(s, r) || strictIn([(s[0] + t[0]) / 2, (s[1] + t[1]) / 2], r));
  return probe(ep, q) || probe(eq, p) || strictIn(innerPoint(p), q) || strictIn(innerPoint(q), p);
}
