// The two cameras of the 3D, axonometric and perspective, and how a view goes from one to the other.
// A view: { kind: 'axo' | 'persp', pos, tgt (E, N, metres), half, zoom } (View.getView)
export const TAN = Math.tan(Math.PI / 9); // half the perspective's field of view, 20°
export const FAR = 8000; // the axonometric camera stands this far back; distance does not change its scale
export const KINDS = { axo: 'Axonometric', persp: 'Perspective' };
// The same view in the other kind of camera, from the same side and at the same size (as View.setAxo does live)
export function asKind(v, kind) {
  if (v.kind === kind) return v;
  const d = Math.hypot(...v.pos.map((p, i) => p - v.tgt[i])) || 1, axo = kind === 'axo', half = axo ? d * TAN : v.half, far = axo ? FAR : v.half / v.zoom / TAN;
  return { ...v, kind, half, zoom: axo ? 1 : v.zoom, pos: v.tgt.map((t, i) => t + (v.pos[i] - t) / d * far) };
}
