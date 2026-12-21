// node test/tpl.mjs   Writes docs/template.dxf: the sample plan for the team, drawn to the KCA layers (js/imp.js).
// R12 ASCII, millimetres, real coordinates (British National Grid, a made-up site near E 530 000, N 180 000).
// Layer names in capitals, as R12 wants them; the tool does not mind the case.
import { writeFileSync } from 'node:fs';

export const LAYERS = [['KCA_SITE_BOUNDARY', 1], ['KCA_NO_BUILD', 8], ['KCA_COURTYARD', 4], ['KCA_MASS_RESIDENTIAL', 5], ['KCA_MASS_RETAIL', 30],
  ['KCA_MASS_COMMERCIAL', 3], ['KCA_MASS_COMMUNITY', 6], ['KCA_MASS_PARKING', 9]];

export function template() {
  const E = 530000000, N = 180000000; // mm
  const out = [], put = (...kv) => { for (let i = 0; i < kv.length; i += 2) out.push(String(kv[i]), String(kv[i + 1])); };
  const layers = [...LAYERS, ['GUIDE', 7]];
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const [n, c] of layers) put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const poly = (lay, pts, z = 0) => { // closed polyline, points in metres from the corner of the site; z: elevation in metres
    put(0, 'POLYLINE', 8, lay, 66, 1, 10, 0, 20, 0, 30, z * 1000, 70, 1);
    for (const [x, y] of pts) put(0, 'VERTEX', 8, lay, 10, E + x * 1000, 20, N + y * 1000, 30, z * 1000);
    put(0, 'SEQEND', 8, lay);
  };
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const text = (lay, x, y, s, h = 1.2) => put(0, 'TEXT', 8, lay, 10, E + x * 1000, 20, N + y * 1000, 30, 0, 40, h * 1000, 1, s);

  poly('KCA_SITE_BOUNDARY', [[0, 0], [150, 0], [158, 46], [140, 96], [0, 96]]);
  poly('KCA_NO_BUILD', [[0, 0], [150, 0], [151.04, 6], [0, 6]]); // a 6 m easement along the south side
  // Block A: a retail podium with a residential tower on it (8 storeys from the ground: 1 + 7)
  poly('KCA_MASS_RETAIL', rect(10, 14, 44, 24)); text('KCA_MASS_RETAIL', 12, 16, 'Block A'); text('KCA_MASS_RETAIL', 40, 16, '1');
  poly('KCA_MASS_RESIDENTIAL', rect(14, 18, 18, 16)); text('KCA_MASS_RESIDENTIAL', 16, 20, '8');
  // Block B: a perimeter block round a courtyard, its storeys from the polyline's elevation (20.2 m: 4.2 + 5 x 3.2)
  poly('KCA_MASS_RESIDENTIAL', rect(64, 44, 40, 40), 20.2); text('KCA_MASS_RESIDENTIAL', 66, 46, 'Block B');
  poly('KCA_COURTYARD', rect(76, 56, 16, 16));
  // Block C: offices / workshops, L-shaped
  poly('KCA_MASS_COMMERCIAL', [[112, 14], [146, 14], [149, 32], [130, 32], [130, 60], [112, 60]]); text('KCA_MASS_COMMERCIAL', 114, 16, 'Block C'); text('KCA_MASS_COMMERCIAL', 114, 19, '3 storeys');
  // Block D: community hall; E: a parking deck
  poly('KCA_MASS_COMMUNITY', rect(12, 54, 26, 18)); text('KCA_MASS_COMMUNITY', 14, 56, 'Block D'); text('KCA_MASS_COMMUNITY', 14, 59, '2');
  poly('KCA_MASS_PARKING', rect(64, 14, 36, 22)); text('KCA_MASS_PARKING', 66, 16, 'Block E'); text('KCA_MASS_PARKING', 66, 19, '1');

  const g = (y, s) => text('GUIDE', 0, 115 - y * 3.2, s, 1.6);
  [
    'KCA MASSING TOOL - SAMPLE PLAN. Millimetres, real coordinates. One closed polyline per outline, drawn ON the layer (not just its colour).',
    'KCA_SITE_BOUNDARY  site boundaries (each)        KCA_NO_BUILD  no-build areas (easements, tunnels, trees)          KCA_COURTYARD  courtyards, inside a volume',
    'KCA_MASS_RESIDENTIAL, _RETAIL, _COMMERCIAL, _COMMUNITY, _PARKING   a volume, by use, as named in the tool',
    'Storeys from the ground: a text with the number inside the outline, on the SAME layer (8, 8 storeys, G+7), or the polyline elevation as the roof height in mm.',
    'An outline inside another stands on it (Block A). Any other text inside a volume, on its layer, names the building.',
    'Any other layer (like this one) comes in as context only. In the tool: Import DXF.',
  ].forEach((s, i) => g(i, s));
  put(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

if (import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  writeFileSync(new URL('../docs/template.dxf', import.meta.url), template());
  console.log('docs/template.dxf written');
}
