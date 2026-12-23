// A small PDF writer that takes the part of the canvas 2D API the plan is drawn with, so the same drawing
// code that draws the plan on screen writes it as vectors on a sheet (sheet.js). One page, or several with pdfFile(); lengths in
// millimetres from the top left corner of the paper, as on screen; text in Helvetica.
const PT = 72 / 25.4; // points per millimetre
const TAU = 2 * Math.PI;

// Helvetica and Helvetica-Bold widths (thousandths of the size), characters 32 to 126, from Adobe's metrics
const W1 = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W2 = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// The characters outside ASCII that WinAnsi has and the tool writes; the rest of Latin-1 maps to itself
const ANSI = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '€': 0x80, '−': 0x2d };
const ansi = ch => { const c = ch.codePointAt(0); return c >= 32 && c < 127 ? c : ANSI[ch] ?? (c >= 0xa0 && c <= 0xff ? c : 63); }; // 63: ?
const WIDE = { 0xb2: 333, 0xb3: 333, 0xb7: 278, 0xd7: 584, 0xf7: 584 }; // ² ³ · × ÷, which are not as wide as a letter
export function textWidth(s, size, bold = false) { // in the units of size
  let w = 0;
  for (const ch of s) { const c = ansi(ch); w += c >= 32 && c < 127 ? (bold ? W2 : W1)[c - 32] : WIDE[c] ?? 556; }
  return w * size / 1000;
}

// Colours as the canvas takes them: #rgb, #rrggbb, rgb(), rgba() and a few names
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0], red: [255, 0, 0, 1] };
export function colour(s) {
  s = String(s).trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return [...m[1]].map(h => parseInt(h + h, 16)).concat(1);
  m = s.match(/^#([0-9a-f]{6})$/);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1].map(x => (Number.isFinite(x) ? x : 0)); }
  return [0, 0, 0, 1];
}
const f = n => { const r = Math.round(n * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

export class PdfPage {
  constructor(wmm, hmm) {
    this.wmm = wmm; this.hmm = hmm;
    this.base = [PT, 0, 0, -PT, 0, hmm * PT]; // millimetres, y down, to points, y up
    this.out = []; this.alphas = new Map(); this.images = [];
    this.st = { m: [1, 0, 0, 1, 0, 0], strokeStyle: '#000', fillStyle: '#000', lineWidth: 1, globalAlpha: 1, lineCap: 'butt', lineJoin: 'miter', dash: [], font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic' };
    this.stack = []; this.path = []; this.at = null;
    this.canvas = { width: wmm, height: hmm };
  }
  // ---------- state ----------
  save() { this.stack.push({ ...this.st, dash: [...this.st.dash] }); this.out.push('q'); }
  restore() { if (!this.stack.length) return; this.st = this.stack.pop(); this.cm = null; this.out.push('Q'); }
  setTransform(a, b, c, d, e, g) { this.st.m = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, g]; this.cm = null; }
  resetTransform() { this.st.m = [1, 0, 0, 1, 0, 0]; this.cm = null; }
  transform(a, b, c, d, e, g) { this.st.m = mul(this.st.m, [a, b, c, d, e, g]); this.cm = null; }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(a) { const c = Math.cos(a), s = Math.sin(a); this.transform(c, s, -s, c, 0, 0); }
  setLineDash(d) { this.st.dash = Array.isArray(d) ? d.filter(x => Number.isFinite(x) && x >= 0) : []; }
  getLineDash() { return [...this.st.dash]; }
  get strokeStyle() { return this.st.strokeStyle; } set strokeStyle(v) { this.st.strokeStyle = v; }
  get fillStyle() { return this.st.fillStyle; } set fillStyle(v) { this.st.fillStyle = v; }
  get lineWidth() { return this.st.lineWidth; } set lineWidth(v) { if (v > 0) this.st.lineWidth = v; }
  get globalAlpha() { return this.st.globalAlpha; } set globalAlpha(v) { if (v >= 0 && v <= 1) this.st.globalAlpha = v; }
  get lineCap() { return this.st.lineCap; } set lineCap(v) { this.st.lineCap = v; }
  get lineJoin() { return this.st.lineJoin; } set lineJoin(v) { this.st.lineJoin = v; }
  get font() { return this.st.font; } set font(v) { this.st.font = v; }
  get textAlign() { return this.st.textAlign; } set textAlign(v) { this.st.textAlign = v; }
  get textBaseline() { return this.st.textBaseline; } set textBaseline(v) { this.st.textBaseline = v; }

  // ---------- paths, kept in points ----------
  dev(x, y) { const m = this.cm ||= mul(this.base, this.st.m); return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; } // cm: the whole transform, kept until it changes
  get k() { const m = this.st.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * PT; } // how much a length grows
  beginPath() { this.path = []; this.at = null; this.first = null; }
  moveTo(x, y) { const p = this.dev(x, y); this.path.push(`${f(p[0])} ${f(p[1])} m`); this.at = [x, y]; this.first = [x, y]; }
  lineTo(x, y) { if (!this.at) return this.moveTo(x, y); const p = this.dev(x, y); this.path.push(`${f(p[0])} ${f(p[1])} l`); this.at = [x, y]; }
  closePath() { if (this.at) { this.path.push('h'); this.at = this.first; } }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  arc(x, y, r, a0, a1, ccw = false) {
    let sweep;
    if (!ccw) sweep = a1 - a0 >= TAU ? TAU : ((a1 - a0) % TAU + TAU) % TAU;
    else sweep = a0 - a1 >= TAU ? -TAU : -(((a0 - a1) % TAU + TAU) % TAU);
    const s = [x + r * Math.cos(a0), y + r * Math.sin(a0)];
    this.at ? this.lineTo(...s) : this.moveTo(...s);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2))), d = sweep / n, k = 4 / 3 * Math.tan(d / 4) * r;
    for (let i = 0; i < n; i++) { // a cubic Bézier for each quarter or less
      const t0 = a0 + d * i, t1 = t0 + d, p1 = [x + r * Math.cos(t0) - k * Math.sin(t0), y + r * Math.sin(t0) + k * Math.cos(t0)];
      const p3 = [x + r * Math.cos(t1), y + r * Math.sin(t1)], p2 = [p3[0] + k * Math.sin(t1), p3[1] - k * Math.cos(t1)];
      const [a, b, c] = [p1, p2, p3].map(p => this.dev(...p));
      this.path.push(`${f(a[0])} ${f(a[1])} ${f(b[0])} ${f(b[1])} ${f(c[0])} ${f(c[1])} c`);
      this.at = p3;
    }
  }

  // ---------- painting ----------
  alpha(a) {
    a = Math.round(Math.max(0, Math.min(1, a)) * 1000) / 1000;
    if (!this.alphas.has(a)) this.alphas.set(a, `A${this.alphas.size}`);
    return `/${this.alphas.get(a)} gs`;
  }
  paint(style, stroke) { // colour and transparency for a fill or a stroke; null if nothing shows
    const c = colour(style), a = c[3] * this.st.globalAlpha;
    if (a <= 0.001) return null;
    const v = x => String(Math.round(Math.max(0, Math.min(255, x)) / 255 * 1000) / 1000);
    return `${this.alpha(a)} ${v(c[0])} ${v(c[1])} ${v(c[2])} ${stroke ? 'RG' : 'rg'}`;
  }
  pen() {
    const k = this.k, d = this.st.dash.length ? `[${this.st.dash.map(x => f(x * k)).join(' ')}] 0 d` : '[] 0 d';
    return `${f(this.st.lineWidth * k)} w ${{ butt: 0, round: 1, square: 2 }[this.st.lineCap] ?? 0} J ${{ miter: 0, round: 1, bevel: 2 }[this.st.lineJoin] ?? 0} j ${d}`;
  }
  fill(rule) { if (!this.path.length || typeof rule === 'object') return; const p = this.paint(this.st.fillStyle, false); if (p) this.out.push(p, ...this.path, rule === 'evenodd' ? 'f*' : 'f'); }
  stroke() { if (!this.path.length) return; const p = this.paint(this.st.strokeStyle, true); if (p) this.out.push(p, this.pen(), ...this.path, 'S'); }
  clip(rule) { if (typeof rule === 'object') return; this.out.push(...(this.path.length ? this.path : ['0 0 m', 'h']), rule === 'evenodd' ? 'W* n' : 'W n'); }
  fillRect(x, y, w, h) { const p = this.path, a = this.at; this.beginPath(); this.rect(x, y, w, h); this.fill(); this.path = p; this.at = a; }
  strokeRect(x, y, w, h) { const p = this.path, a = this.at; this.beginPath(); this.rect(x, y, w, h); this.stroke(); this.path = p; this.at = a; }
  clearRect() { } // the paper is white already

  // ---------- text ----------
  face() { // size and weight from a CSS font, such as 600 13px "Segoe UI"
    const s = this.st.font, size = Number(s.match(/([\d.]+)px/)?.[1]) || 10, w = s.match(/\b(bold|[6-9]00)\b/);
    return { size, bold: !!w };
  }
  measureText(s) { const { size, bold } = this.face(); return { width: textWidth(String(s), size, bold) }; }
  text(s, x, y, how) {
    s = String(s);
    if (!s) return;
    const { size, bold } = this.face(), w = textWidth(s, size, bold), al = this.st.textAlign, bl = this.st.textBaseline;
    const dx = al === 'center' ? -w / 2 : al === 'right' || al === 'end' ? -w : 0;
    const dy = bl === 'middle' ? size * 0.35 : bl === 'top' || bl === 'hanging' ? size * 0.75 : bl === 'bottom' || bl === 'ideographic' ? -size * 0.21 : 0;
    const m = mul(mul(this.base, this.st.m), [1, 0, 0, -1, x + dx, y + dy]), p = this.paint(how === 'fill' ? this.st.fillStyle : this.st.strokeStyle, how !== 'fill');
    if (!p) return;
    const bytes = [...s].map(ansi).map(c => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c))).join('');
    const mode = how === 'fill' ? '0 Tr' : `1 Tr ${f(this.st.lineWidth * this.k)} w 1 j`;
    this.out.push(p, `BT /${bold ? 'F2' : 'F1'} ${f(size)} Tf ${mode} ${m.map(v => (Math.round(v * 10000) / 10000)).join(' ')} Tm (${bytes}) Tj ET`);
  }
  fillText(s, x, y) { this.text(s, x, y, 'fill'); }
  strokeText(s, x, y) { this.text(s, x, y, 'stroke'); }

  // A JPEG { data: Uint8Array, w, h (pixels) } laid on x, y, w, h
  image(jpg, x, y, w, h) {
    const a = this.dev(x, y + h), b = this.dev(x + w, y + h), c = this.dev(x, y);
    this.images.push(jpg);
    this.out.push('q', this.alpha(1), `${f(b[0] - a[0])} ${f(b[1] - a[1])} ${f(c[0] - a[0])} ${f(c[1] - a[1])} ${f(a[0])} ${f(a[1])} cm /I${this.images.length - 1} Do`, 'Q');
  }
  bytes(title = 'Drawing') { return pdfFile([this], title); }
}

// ---------- the file: one page after another ----------
export async function pdfFile(pages, title = 'Drawing') {
  const latin = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
  const str = s => '(' + [...s].map(ansi).map(c => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c))).join('') + ')';
  const objs = [null, null, // the catalogue and the list of pages, filled in at the end
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const add = o => objs.push(o), kids = [], seen = new Map(); // add gives the object's number; a picture on several pages is written once
  for (const p of pages) {
    let content = latin(p.out.join('\n')), filter = '';
    if (typeof CompressionStream === 'function') {
      try { content = new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); filter = '/Filter /FlateDecode '; } catch { /* left as it is */ }
    }
    const c = add({ head: filter, data: content });
    const pics = p.images.map((j, i) => {
      if (!seen.has(j)) seen.set(j, add({ head: `/Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, data: j.data }));
      return `/I${i} ${seen.get(j)} 0 R`;
    });
    const gs = [...p.alphas].map(([a, n]) => `/${n} << /Type /ExtGState /ca ${a} /CA ${a} >>`).join(' ');
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(p.wmm * PT)} ${f(p.hmm * PT)}] /Contents ${c} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /ExtGState << ${gs} >>${pics.length ? ` /XObject << ${pics.join(' ')} >>` : ''} >> >>`));
  }
  objs[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${str(title)} /Producer (KCA Massing Tool) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
  const parts = [], offs = [];
  let len = 0;
  const put = b => { parts.push(b); len += b.length; };
  put(latin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  objs.forEach((o, i) => {
    offs.push(len);
    if (typeof o === 'object') { put(latin(`${i + 1} 0 obj\n<< ${o.head}/Length ${o.data.length} >>\nstream\n`)); put(o.data); put(latin('\nendstream\nendobj\n')); }
    else put(latin(`${i + 1} 0 obj\n${o}\nendobj\n`));
  });
  const xref = len;
  put(latin(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(len);
  let at = 0;
  for (const b of parts) { out.set(b, at); at += b.length; }
  return out;
}
