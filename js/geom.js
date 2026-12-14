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
// keep their direction and only get longer or shorter. Null if the outline would break.
export function moveSide(p, j, q) {
  const n = p.length, at = k => p[(k + n) % n], a = at(j), b = at(j + 1), u = unit(a, b);
  const s = lineMeet(q, u, at(j - 1), unit(at(j - 1), a)), t = lineMeet(q, u, at(j + 2), unit(b, at(j + 2)));
  if (!s || !t) return null;
  const r = p.map(v => [v[0], v[1]]);
  r[(j + n) % n] = s; r[(j + 1) % n] = t;
  for (const k of [j - 1, j, j + 1]) {
    const v = unit(at(k), at(k + 1)), c = r[(k + n) % n], d = r[(k + 1 + n) % n];
    if ((d[0] - c[0]) * v[0] + (d[1] - c[1]) * v[1] < TOL) return null;
  }
  return outlineOk(r) ? r : null;
}
// Gives side i a length by moving the side at its far end, or at its near end
export function setLength(p, i, len, far = true) {
  const n = p.length, a = p[i], b = p[(i + 1) % n], u = unit(a, b);
  return far ? moveSide(p, (i + 1) % n, [a[0] + u[0] * len, a[1] + u[1] * len])
    : moveSide(p, (i + n - 1) % n, [b[0] - u[0] * len, b[1] - u[1] * len]);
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
