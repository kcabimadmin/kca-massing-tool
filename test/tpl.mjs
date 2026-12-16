// node test/tpl.mjs   Writes docs/template.dxf: the sample plan for the team, drawn to the KCA layers (js/imp.js).
// R12 ASCII, millimetres, real coordinates (British National Grid, a made-up site near E 530 000, N 180 000).
import { writeFileSync } from 'node:fs';

export function template() {
  const E = 530000000, N = 180000000; // mm
  const out = [], put = (...kv) => { for (let i = 0; i < kv.length; i += 2) out.push(String(kv[i]), String(kv[i + 1])); };
  const layers = [['KCA-SITE', 1], ['KCA-NOBUILD', 8], ['KCA-COURT', 4], ['KCA-RES-08', 5], ['KCA-RES-06', 5], ['KCA-RET-01', 30], ['KCA-COM-03', 3], ['KCA-CMY-02', 6], ['KCA-PRK-01', 9], ['GUIDE', 7]];
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const [n, c] of layers) put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const poly = (lay, pts) => { // closed polyline, points in metres from the corner of the site
    put(0, 'POLYLINE', 8, lay, 66, 1, 10, 0, 20, 0, 30, 0, 70, 1);
    for (const [x, y] of pts) put(0, 'VERTEX', 8, lay, 10, E + x * 1000, 20, N + y * 1000, 30, 0);
    put(0, 'SEQEND', 8, lay);
  };
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const text = (lay, x, y, s, h = 1.2) => put(0, 'TEXT', 8, lay, 10, E + x * 1000, 20, N + y * 1000, 30, 0, 40, h * 1000, 1, s);

  poly('KCA-SITE', [[0, 0], [150, 0], [158, 46], [140, 96], [0, 96]]);
  poly('KCA-NOBUILD', [[0, 0], [150, 0], [151.04, 6], [0, 6]]); // a 6 m easement along the south side
  // Block A: a retail podium with a residential tower on it (8 storeys from the ground: 1 + 7)
  poly('KCA-RET-01', rect(10, 14, 44, 24)); text('KCA-RET-01', 12, 16, 'Block A');
  poly('KCA-RES-08', rect(14, 18, 18, 16));
  // Block B: a perimeter block round a courtyard
  poly('KCA-RES-06', rect(64, 44, 40, 40)); text('KCA-RES-06', 66, 46, 'Block B');
  poly('KCA-COURT', rect(76, 56, 16, 16));
  // Block C: offices / workshops, L-shaped
  poly('KCA-COM-03', [[112, 14], [146, 14], [149, 32], [130, 32], [130, 60], [112, 60]]); text('KCA-COM-03', 114, 16, 'Block C');
  // Block D: community hall; E: a parking deck
  poly('KCA-CMY-02', rect(12, 54, 26, 18)); text('KCA-CMY-02', 14, 56, 'Block D');
  poly('KCA-PRK-01', rect(64, 14, 36, 22)); text('KCA-PRK-01', 66, 16, 'Block E');

  const g = (y, s) => text('GUIDE', 0, 112 - y * 3.2, s, 1.6);
  [
    'KCA MASSING TOOL - SAMPLE PLAN. Millimetres, real coordinates. One closed polyline per outline.',
    'KCA-SITE      site boundary (one)                KCA-NOBUILD   no-build areas (easements, tunnels, trees)',
    'KCA-COURT     courtyards, inside a volume        KCA-<USE>-<STOREYS>   a volume, e.g. KCA-RES-08',
    'Uses: RES residential, RET retail, COM commercial / light industrial, CMY community, PRK parking.',
    'Storeys count from the ground. An outline inside another stands on it (Block A). A text inside a volume names the building.',
    'Any other layer (like this one) is shown as an underlay only. Load the DXF with Load underlay and press Build masses.',
  ].forEach((s, i) => g(i, s));
  put(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

if (import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  writeFileSync(new URL('../docs/template.dxf', import.meta.url), template());
  console.log('docs/template.dxf written');
}
