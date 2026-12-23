// Where each context dataset of an option comes from and how accurate it is, for the Context panel and Key notes.
// The Forma export does not name its layers; its NOTICE.txt credits each dataset with a link, which tells the
// layer apart (formaLayers). Accuracy: the figure the provider publishes, said so where none is published, and
// what the tool itself does to the data (measured on the Perivale export, 22/12/2026). Kept apart from the page
// so it can be tested.

// One entry for each source: what it is (with the Forma layer, when it comes through Forma), who makes it, and
// how accurate it is
export const SOURCES = {
  'forma-dtm': {
    what: 'Terrain', name: 'Forma layer LIDAR Composite DTM 1 m', by: 'Environment Agency, 2022 (via Forma)',
    acc: 'The 1 m is the grid of the survey, not its error. The Environment Agency gives ±0.15 m (RMSE) in height for each LIDAR survey in it. Forma exports it simplified, as triangles about 10 m across, and the tool keeps it as a grid of 5 m or more (shown under Terrain): on the Perivale export the grid is within 0.15 m of Forma (RMS), 99 % of it within 0.65 m, and up to 2.6 m at the top and foot of embankments. Walls, steps and the edges of banks are rounded off over about 10 m. Not a topographical survey.'
  },
  'forma-terrain': {
    what: 'Terrain', name: 'Forma terrain (the export does not say which layer)', by: 'Forma',
    acc: 'Not known: the NOTICE in the zip does not name the terrain layer. For London, use the layer LIDAR Composite DTM 1 m in Forma and export again.'
  },
  'forma-overture': {
    what: 'Buildings', name: 'Forma layer Overture buildings', by: 'Overture Maps: OpenStreetMap, with Microsoft, Google and Esri where OpenStreetMap has none (via Forma)',
    acc: 'Overture publishes no accuracy, for position or height. Outlines: in London the same as the OpenStreetMap plan, traced from aerial photographs; not checked here against OS mapping. Heights: from OpenStreetMap where someone mapped them, otherwise estimated from imagery, or a default. Each building is a prism with a flat top at one height: no pitched roofs, setbacks or parapets. On the Perivale export over 600 buildings are 3.1 to 3.5 m high, too low for houses of two storeys: a default, not a measurement. Check the heights of the nearest neighbours on site or in Street View.'
  },
  'forma-buildings': {
    what: 'Buildings', name: 'Forma buildings (the export does not say which layer)', by: 'Forma',
    acc: 'Not known: the NOTICE in the zip does not name the buildings layer. For London, use the layer Overture buildings in Forma and export again. Each building is a prism with a flat top: no pitched roofs.'
  },
  'forma-osm-trees': {
    what: 'Trees', name: 'Forma layer OpenStreetMap trees', by: 'OpenStreetMap (via Forma)',
    acc: 'Only the trees someone mapped in OpenStreetMap; no accuracy is published. Forma gives them all the same size (on the Perivale export, 9.6 m high): not measured. Add trees brings the real ones. No longer imported since 23/12/2026.'
  },
  'forma-trees': {
    what: 'Trees', name: 'Forma trees (the export does not say which layer)', by: 'Forma',
    acc: 'Not known: the NOTICE in the zip does not name the trees layer. Add trees brings the real ones.'
  },
  'open-trees': {
    what: 'Trees', name: 'LIDAR Vegetation Object Model and Trees Outside Woodland Map V2', by: 'Environment Agency (flown 2016 to 2021) and Forest Research, with Add trees',
    acc: 'A tree on its own is placed to a metre or two; heights over 10 m to about 2 m. In groups and woods their number and places are an estimate. Trees planted or felled since are not there. Not a tree survey (BS 5837).'
  },
  'osm-dxf': {
    what: 'Buildings', name: 'OpenStreetMap outlines (layer CTX-BUILDINGS of the context DXF)', by: 'OpenStreetMap contributors',
    acc: 'OpenStreetMap publishes no accuracy; the outlines are traced from aerial photographs and not checked here against OS mapping. No heights: they all take the one height typed in. The context DXFs made before 21/12/2026 sit about 1.6 m east of OS mapping (measured against Forma in Perivale).'
  },
  parcels: {
    what: 'Parcels', name: 'HMLR INSPIRE Index Polygons', by: 'HM Land Registry, from planning.data.gov.uk, with Add parcels',
    acc: 'Simplified to 0.5 m by the service. They show the indicative extent of each registered title, not the legal boundary: check against the title plans and the survey.'
  }
};

// Which layers a Forma export holds, from its NOTICE.txt (the credits): { terrain, buildings, trees } keys of SOURCES
export function formaLayers(notice = '') {
  const t = notice || '';
  return {
    // the Environment Agency's LIDAR Composite DTM 1 m (its page on environment.data.gov.uk)
    terrain: /13787b9a-26a4-4775-8523-806d13af58fc/i.test(t) ? 'forma-dtm' : 'forma-terrain',
    buildings: /overturemaps/i.test(t) ? 'forma-overture' : 'forma-buildings',
    trees: /vegetation data from openstreetmap/i.test(t) ? 'forma-osm-trees' : 'forma-trees'
  };
}

// project.forma, as kept in the option: { file (the zip's name), date (yyyy-mm-dd), terrain, buildings, trees }
export function readFormaInfo(f) {
  if (!f || typeof f !== 'object') return undefined;
  const key = (k, ok) => (typeof f[k] === 'string' && ok.includes(f[k]) ? f[k] : undefined);
  const out = {
    file: typeof f.file === 'string' ? f.file.slice(0, 200) : '', date: /^\d{4}-\d\d-\d\d$/.test(f.date) ? f.date : '',
    terrain: key('terrain', ['forma-dtm', 'forma-terrain']), buildings: key('buildings', ['forma-overture', 'forma-buildings']), trees: key('trees', ['forma-osm-trees', 'forma-trees'])
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

// The sources of the context in an option: [{ what, name, by, acc, from (the file and date, if known) }]
export function sourcesOf(p) {
  const f = p.forma || {}, out = [], from = f.file ? `${f.file}${f.date ? `, imported ${f.date.split('-').reverse().join('/')}` : ''}` : '';
  const add = (k, extra = '') => { const s = SOURCES[k]; if (s && !out.some(o => o.key === k)) out.push({ key: k, ...s, from: extra }); };
  const ctx = p.context || [];
  if (ctx.some(c => c.src === 'forma')) add(f.buildings || 'forma-buildings', from);
  if (ctx.some(c => c.src === 'osm')) add('osm-dxf');
  if (p.terrain) add(f.terrain || 'forma-terrain', from);
  const tr = p.trees || [];
  if (tr.some(t => t.src === 'open')) add('open-trees');
  if (tr.some(t => t.src !== 'open')) add(f.trees || 'forma-trees', from);
  return out;
}
