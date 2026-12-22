// Rhino 7 .3dm from the data of exp.js rhinoData, with McNeel's rhino3dm (lib/rhino3dm.js, MIT).
// Millimetres, truncated (0,0,0 = the export origin). Layers: Massing with a sub-layer per use and one for the
// floor lines, Site boundary, Restricted areas, Origin. Each volume is a closed extrusion named after it, with
// its figures as attribute user text (Properties › Attribute User Text in Rhino).
export function make3dm(rh, d) {
  const f = new rh.File3dm(), P = ([x, y], z) => ({ X: x, Y: y, Z: z });
  f.settings.modelUnitSystem = rh.UnitSystem.Millimeters;
  f.settings.modelAbsoluteTolerance = 1;
  f.applicationName = 'KCA Massing Tool';
  f.strings.setString('KCA origin', `0,0 = E ${d.origin.e} N ${d.origin.n} (real coordinates, metres)`);
  const layers = f.layers, colour = ([r, g, b]) => ({ r, g, b, a: 255 });
  const layer = (name, rgb, parent) => {
    const i = parent ? layers.addLayer(name, colour(rgb), layers.get(parent).id) : layers.addLayer(name, colour(rgb));
    return i;
  };
  const top = layer('Massing', [40, 40, 40]), byUse = {};
  for (const u of d.uses) if (d.vols.some(v => v.use === u.id)) byUse[u.id] = layer(u.name, u.colour, top);
  const fl = d.vols.some(v => v.floors.length) ? layer('Floor lines', [90, 90, 90], top) : null;
  const att = (li, name, text) => {
    const a = new rh.ObjectAttributes(); a.layerIndex = li; if (name) a.name = name;
    for (const [k, v] of Object.entries(text || {})) a.setUserString(k, v);
    return a;
  };
  const curve = (ring, z) => new rh.PolylineCurve([...ring, ring[0]].map(p => P(p, z)));
  const objects = f.objects, problems = [];
  for (const v of [...d.vols, ...(d.bases || [])]) {
    const [outer, ...holes] = v.rings;
    const ex = rh.Extrusion.create(curve(outer, v.z0), v.z1 - v.z0, true);
    if (!ex) { problems.push(v.id); continue; }
    // inner profiles are given in the profile's own plane: origin at the first corner of the outline, X along its
    // first side (Max, 16/12/2026: courtyards of turned buildings came out turned too)
    const pl = ex.getPathPlane(0), O = pl.Origin, X = pl.XAxis, Y = pl.YAxis;
    const local = ([x, y]) => [(x - O.X) * X.X + (y - O.Y) * X.Y, (x - O.X) * Y.X + (y - O.Y) * Y.Y];
    for (const h of holes) if (!ex.addInnerProfile(curve(h.map(local), 0))) problems.push(v.id + ' (courtyard)');
    objects.addExtrusion(ex, att(byUse[v.use], v.id, v.text));
    for (const z of v.floors) for (const r of v.rings) objects.addCurve(curve(r, z), att(fl, `${v.id} floor`));
  }
  if (d.sites.length) { const li = layer('Site boundary', [217, 45, 32]); for (const s of d.sites) objects.addCurve(curve(s.ring, 0), att(li, s.name)); }
  if (d.restricted.length) { const li = layer('Restricted areas', [107, 114, 128]); for (const r of d.restricted) objects.addCurve(curve(r.ring, 0), att(li, r.name)); }
  const oi = layer('Origin', [217, 45, 32]), C = 5000;
  objects.addCurve(new rh.LineCurve(P([-C, 0], 0), P([2 * C, 0], 0)), att(oi, 'Origin X'));
  objects.addCurve(new rh.LineCurve(P([0, -C], 0), P([0, 2 * C], 0)), att(oi, 'Origin Y'));
  try { objects.addTextDot(`0,0 = E ${d.origin.e} N ${d.origin.n}`, P([0, 0], 0), att(oi, 'Origin')); } catch { /* no text dot in this build: the lines are enough */ }
  const o = new rh.File3dmWriteOptions(); o.version = 7;
  return { bytes: f.toByteArray(o), problems };
}
