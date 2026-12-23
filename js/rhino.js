// Rhino 7 .3dm from the data of exp.js rhinoData, with McNeel's rhino3dm (lib/rhino3dm.js, MIT).
// Millimetres, truncated (0,0,0 = the export origin). Layers: Massing with a sub-layer per use and one for the
// floor lines, Site boundary, Restricted areas, Origin, and Context (Existing buildings, Terrain, Trees as two blocks,
// Underlays with a layer for each CAD layer) when it is asked for. Each volume is a closed extrusion named after it, with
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
  const ring3 = pts => new rh.PolylineCurve([...pts, pts[0]].map(([x, y, z]) => ({ X: x, Y: y, Z: z })));
  if (d.sites.length) { const li = layer('Site boundary', [217, 45, 32]); for (const s of d.sites) objects.addCurve(ring3(s.pts), att(li, s.name)); }
  if (d.restricted.length) { const li = layer('Restricted areas', [107, 114, 128]); for (const r of d.restricted) objects.addCurve(ring3(r.pts), att(li, r.name)); }
  const c = d.context;
  if (c && (c.buildings.length || c.terrain || c.trees.length || c.lines.length)) context(c);
  // The context (Max, 23/12/2026), on layers of its own under Context, to be turned off one by one
  function context(c) {
    const top = layer('Context', [120, 120, 120]);
    const mesh = ({ P, T }) => { const m = new rh.Mesh(), v = m.vertices, fc = m.faces; for (const q of P) v.add(q[0], q[1], q[2]); for (const t of T) fc.addFace(t[0], t[1], t[2]); m.normals.computeNormals(); m.compact(); return m; };
    if (c.buildings.length) {
      const li = layer('Existing buildings', [205, 209, 214], top);
      for (const b of c.buildings) {
        const ex = rh.Extrusion.create(curve(b.rings[0], b.z0), b.z1 - b.z0, true);
        if (ex) objects.addExtrusion(ex, att(li, 'Existing building'));
      }
    }
    if (c.terrain) objects.addMesh(mesh(c.terrain), att(layer('Terrain', [214, 205, 186], top), 'Terrain'));
    if (c.trees.length) {
      const li = layer('Trees', [111, 154, 98], top), O = { X: 0, Y: 0, Z: 0 };
      const member = rgb => { const a = att(li); try { a.colorSource = rh.ObjectColorSource.ColorFromObject; a.objectColor = colour(rgb); } catch { /* by layer */ } return a; };
      const crown = f.instanceDefinitions.add('KCA tree crown', 'Crown of a context tree: a ball 1 m round, scaled to each tree', '', '', O, [mesh(c.crown)], [member([156, 193, 143])]);
      const trunk = f.instanceDefinitions.add('KCA tree trunk', 'Trunk of a context tree: 1 m high, scaled to each tree', '', '', O, [mesh(c.trunk)], [member([138, 117, 96])]);
      const X = (sx, sy, sz, x, y, z) => ({ M00: sx, M01: 0, M02: 0, M03: x, M10: 0, M11: sy, M12: 0, M13: y, M20: 0, M21: 0, M22: sz, M23: z, M30: 0, M31: 0, M32: 0, M33: 1 });
      for (const t of c.trees) {
        objects.addInstanceObject(crown, X(t.r / 1000, t.r / 1000, t.cr / 1000, t.x, t.y, t.top), att(li, 'Tree'));
        if (t.top > t.z0) objects.addInstanceObject(trunk, X(1, 1, (t.top - t.z0) / 1000, t.x, t.y, t.z0), att(li, 'Tree'));
      }
    }
    if (c.lines.length) {
      const ul = layer('Underlays', [150, 150, 150], top), unders = {};
      for (const g of c.lines) {
        unders[g.under] ??= layer(g.under, [150, 150, 150], ul);
        const li = layer(g.layer, [110, 116, 125], unders[g.under]);
        for (const l of g.lines) if (l.length > 1) objects.addCurve(new rh.PolylineCurve(l.map(([x, y, z]) => ({ X: x, Y: y, Z: z }))), att(li));
      }
    }
  }
  const oi = layer('Origin', [217, 45, 32]), C = 5000;
  objects.addCurve(new rh.LineCurve(P([-C, 0], 0), P([2 * C, 0], 0)), att(oi, 'Origin X'));
  objects.addCurve(new rh.LineCurve(P([0, -C], 0), P([0, 2 * C], 0)), att(oi, 'Origin Y'));
  try { objects.addTextDot(`0,0 = E ${d.origin.e} N ${d.origin.n}`, P([0, 0], 0), att(oi, 'Origin')); } catch { /* no text dot in this build: the lines are enough */ }
  const o = new rh.File3dmWriteOptions(); o.version = 7;
  return { bytes: f.toByteArray(o), problems };
}
