'use strict';
// Builds the PDF (with jsPDF) and the Excel workbook (written by hand, no library) from the current trip.
const TripFiles = (() => {
const enc = new TextEncoder();
const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- zip, stored without compression ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const out = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), c = crc(d);
    const common = v => { v.setUint16(0, 20, true); v.setUint16(6, 0, true); v.setUint16(8, 0x5c21, true); v.setUint32(10, c, true); v.setUint32(14, d.length, true); v.setUint32(18, d.length, true); v.setUint16(22, n.length, true); };
    const h = new Uint8Array(30), hv = new DataView(h.buffer); hv.setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4));
    const e = new Uint8Array(46), ev = new DataView(e.buffer); ev.setUint32(0, 0x02014b50, true); ev.setUint16(4, 20, true); common(new DataView(e.buffer, 6)); ev.setUint32(42, at, true);
    out.push(h, n, d); dir.push(e, n); at += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), z = new Uint8Array(22), v = new DataView(z.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  return [...out, ...dir, z];
}

/* ---------- Excel ---------- */
const col = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
// cell: string | number | {v, s: style, f: formula, link: url}
const ST = { text: 0, title: 1, head: 2, money: 3, bold: 4, moneyB: 5, input: 6, inputM: 7, link: 8, date: 9, sub: 10 };
function sheet({ rows, widths, head, land }) {
  const links = [];
  const body = rows.map((r, i) => `<row r="${i + 1}"${i === 0 ? ' ht="30" customHeight="1"' : ''}>` + r.map((c, j) => {
    if (c === null || c === undefined) return '';
    const o = typeof c === 'object' ? c : { v: c }, ref = col(j) + (i + 1), s = ` s="${o.s ?? 0}"`;
    if (o.link) links.push([ref, o.link]);
    if (o.f) return `<c r="${ref}"${s}><f>${xml(o.f)}</f>${o.v === undefined ? '' : `<v>${o.v}</v>`}</c>`;
    if (o.v === '' || o.v === undefined) return `<c r="${ref}"${s}/>`;
    if (typeof o.v === 'number') return `<c r="${ref}"${s}><v>${o.v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(o.v)}</t></is></c>`;
  }).join('') + '</row>').join('');
  const pane = head ? `<pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return {
    xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${links.length ? `<hyperlinks>${links.map(([r], i) => `<hyperlink ref="${r}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="${land ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`,
    rels: links.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([, u], i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(u)}" TargetMode="External"/>`).join('')}</Relationships>` : ''
  };
}
const H = a => a.map(v => ({ v, s: ST.head }));
const serial = d => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 864e5);
function xlsx(x) {
  const { c, S, hm, clock, conv, fD, dist, EZ, CHECK, MO } = x, cur = S.cur === 'USD' ? '"$"#,##0' : '"€"#,##0';
  const when = c.days[0].date ? 'Leaving ' + fD(c.days[0].date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : 'Priced for ' + MO[S.month];
  // 1 itinerary
  const it = [[{ v: 'Lake Como to Rome: ' + c.name, s: ST.title }], [{ v: `${when}. ${hm(c.TM)} of driving, ${dist(c.TK)}.`, s: ST.sub }], [], H(['Day', 'Date', 'Time', 'Plan', 'Town', 'Drive', 'Distance', 'Roads', 'Details', 'Why it is on your route', 'On the drive', 'Directions'])];
  c.days.forEach(D => D.rows.forEach((r, k) => it.push([
    k ? '' : { v: D.i + 1, s: ST.bold }, k || !D.date ? '' : { v: serial(D.date), s: ST.date }, clock(r.t),
    r.k === 'leave' ? 'Leave' : r.k === 'stop' ? `Stop, ${r.h} hour${r.h > 1 ? 's' : ''}` : 'Arrive', { v: r.town.n, s: ST.bold },
    r.min ? hm(r.min) : '', r.km ? dist(r.km) : '', (r.roads || []).join(', '),
    r.k === 'stop' ? r.town.top : r.k === 'sleep' && r.hotel && r.nights ? `Sleep at ${r.hotel.n}, ${r.nights} night${r.nights > 1 ? 's' : ''}` : '',
    r.why ? `${r.why} ${r.place}`.trim() : '', (r.notes || []).join(' '),
    k ? '' : { v: 'Open in Google Maps', s: ST.link, link: D.maps }])));
  // 2 hotels and costs
  const ho = [[{ v: 'Hotels and costs', s: ST.title }], [{ v: 'Yellow cells are for you: fill in what you actually booked.', s: ST.sub }], [], H(['Night', 'Check in', 'Check out', 'Town', 'Hotel', 'Nights', 'Estimate per night', 'Estimated total', 'Booked per night', 'Booked total', 'Confirmation number', 'Notes', 'Live rates'])];
  let n = 1;
  c.days.forEach(D => { const r = D.rows.at(-1); if (!r.hotel || !r.nights) return; const i = ho.length + 1, out = D.date && new Date(D.date.getFullYear(), D.date.getMonth(), D.date.getDate() + r.nights), e = conv(r.rate);
    ho.push([n, D.date ? { v: serial(D.date), s: ST.date } : '', out ? { v: serial(out), s: ST.date } : '', r.town.n, { v: r.hotel.n, s: ST.bold }, r.nights, { v: e, s: ST.money }, { f: `F${i}*G${i}`, v: e * r.nights, s: ST.money }, { v: '', s: ST.inputM }, { f: `IF(I${i}="","",F${i}*I${i})`, s: ST.money }, { v: '', s: ST.input }, { v: '', s: ST.input }, { v: 'Check rates', s: ST.link, link: x.rate({ ...r.hotel, t: r.town.id }) }]); n += r.nights; });
  const end = ho.length, sumE = c.days.reduce((a, D) => { const r = D.rows.at(-1); return a + (r.hotel ? conv(r.rate) * r.nights : 0); }, 0), dr = conv(c.drive);
  const some = end > 4;
  ho.push([], ['', '', '', { v: 'Hotels', s: ST.bold }, '', '', '', { ...(some ? { f: `SUM(H5:H${end})` } : {}), v: sumE, s: ST.money }, '', some ? { f: `SUM(J5:J${end})`, v: 0, s: ST.money } : '']);
  ho.push(['', '', '', { v: 'Tolls and fuel', s: ST.bold }, '', '', '', { v: dr, s: ST.money }, '', { v: '', s: ST.inputM }]);
  ho.push(['', '', '', { v: 'Rental car', s: ST.bold }, '', '', '', '', '', { v: '', s: ST.inputM }], ['', '', '', { v: 'Meals and tickets', s: ST.bold }, '', '', '', '', '', { v: '', s: ST.inputM }]);
  const a = end + 2, b = end + 5; ho.push(['', '', '', { v: 'Total', s: ST.bold }, '', '', '', { f: `SUM(H${a}:H${b})`, v: sumE + dr, s: ST.moneyB }, '', { f: `SUM(J${a}:J${b})`, v: 0, s: ST.moneyB }]);
  // 3 towns
  const seen = new Set, tw = [[{ v: 'Your towns', s: ST.title }], [{ v: 'What to see, eat and know in each place.', s: ST.sub }], [], H(['Town', 'Region', 'About', 'Why it is on your route', 'Don’t miss', 'Also worth doing', 'What to eat', 'Parking', 'On foot'])];
  c.days.forEach(D => D.rows.forEach(({ town: t }) => { if (seen.has(t.id)) return; seen.add(t.id); tw.push([{ v: t.n, s: ST.bold }, t.r, t.b, x.WHY[t.id] || '', t.top, t.do.join('; '), t.eat, t.park, EZ[t.ez]]); }));
  // 4 checklist
  const ck = [[{ v: 'Before you go', s: ST.title }], [{ v: 'Type an x in the yellow column when it is done.', s: ST.sub }], [], H(['Done', 'What', 'Type', 'Notes'])];
  CHECK.forEach(([k, name, l]) => l.forEach((v, i) => ck.push([{ v: S.chk[k + i] ? 'x' : '', s: ST.input }, v, name, { v: '', s: ST.input }])));
  const sh = [['Itinerary', sheet({ rows: it, widths: [6, 21, 11, 15, 26, 10, 12, 24, 40, 60, 50, 22], head: 4, land: 1 })], ['Hotels and costs', sheet({ rows: ho, widths: [7, 21, 21, 24, 32, 8, 13, 13, 13, 13, 20, 28, 14], head: 4, land: 1 })], ['Towns', sheet({ rows: tw, widths: [24, 16, 46, 60, 42, 46, 34, 42, 20], head: 4, land: 1 })], ['Checklist', sheet({ rows: ck, widths: [8, 64, 14, 40], head: 4 })]];
  const NS = 'http://schemas.openxmlformats.org/', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const font = (o = '') => `<font>${o}<name val="Calibri"/></font>`, box = '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCFDAEA"/></bottom></border>';
  const xf = (f, fill, num, br, wrap = 1) => `<xf numFmtId="${num}" fontId="${f}" fillId="${fill}" borderId="${br}" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${wrap ? ' wrapText="1"' : ''} horizontal="left"/></xf>`;
  const styles = `${X}<styleSheet xmlns="${NS}spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="${xml(cur)}"/><numFmt numFmtId="165" formatCode="ddd, mmm d, yyyy"/></numFmts><fonts count="6">${font('<sz val="12"/>')}${font('<b/><sz val="20"/><color rgb="FF0B4EA2"/>')}${font('<b/><sz val="12"/><color rgb="FFFFFFFF"/>')}${font('<b/><sz val="12"/>')}${font('<u/><sz val="12"/><color rgb="FF0B4EA2"/>')}${font('<sz val="12"/><color rgb="FF4D5A75"/>')}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B4EA2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF1C9"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/></border>${box}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">${xf(0, 0, 0, 1)}${xf(1, 0, 0, 0, 0)}${xf(2, 2, 0, 0)}${xf(0, 0, 164, 1)}${xf(3, 0, 0, 1)}${xf(3, 0, 164, 1)}${xf(0, 3, 0, 1)}${xf(0, 3, 164, 1)}${xf(4, 0, 0, 1)}${xf(0, 0, 165, 1)}${xf(5, 0, 0, 0, 0)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const files = [
    ['[Content_Types].xml', `${X}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sh.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><sheets>${sh.map(([nme], i) => `<sheet name="${nme}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${NS}package/2006/relationships">${sh.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId9" Type="${NS}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles]];
  sh.forEach(([, s], i) => { files.push([`xl/worksheets/sheet${i + 1}.xml`, s.xml]); if (s.rels) files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, s.rels]); });
  return new Blob(zip(files), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ---------- PDF, US Letter, points ---------- */
let lib;
const load = () => window.jspdf ? Promise.resolve() : lib ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = ok; s.onerror = () => { lib = null; s.remove(); no(new Error('jsPDF did not load')); }; document.head.append(s); });
async function pdf(x) {
  await load();
  const { c, S, GEO, hm, clock, mon, fD, dist, MO, CHECK, EZ } = x;
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' }), PW = 612, PH = 792, M = 48, W = PW - 2 * M;
  const INK = '#14213f', MUT = '#4d5a75', BLUE = '#0b4ea2', SUN = '#ffc93c';
  let y = 0, z = 1;
  doc.setProperties({ title: 'Lake Como to Rome', subject: c.name });
  const font = (size, bold, color = INK) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color); };
  const need = h => { if (y + h > PH - 44) { doc.addPage(); y = M + 8; return true; } return false; };
  const lines = (s, w) => doc.splitTextToSize(String(s), w);
  const text = (s, px, size, { bold, color, w = W, gap = 4, url } = {}) => { size *= z; gap *= z; font(size, bold, color); const l = lines(s, w), lh = size * 1.32; for (const q of l) { need(lh); font(size, bold, color); url ? doc.textWithLink(q, px, y + size, { url }) : doc.text(q, px, y + size); y += lh; } y += gap; };
  const measure = (s, size, w, bold) => { font(size, bold); return lines(s, w).length * size * 1.32; };

  /* cover band */
  doc.setFillColor(BLUE); doc.rect(0, 0, PW, 122, 'F'); font(30, 1, '#ffffff'); doc.text('Lake Como to Rome', M, 58);
  const when = c.days[0].date ? 'Leaving ' + fD(c.days[0].date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : 'Priced for travel in ' + MO[S.month];
  font(14, 0, '#ffffff'); doc.text(c.name, M, 82); doc.text(when, M, 101);

  /* map */
  const MX = M, MY = 142, MW = 262, MH = 330, pts = c.days.flatMap(D => D.rows.map(r => GEO.nodes[r.town.id]));
  const px = l => l * .7193, xs = pts.map(p => px(p[0])), ys = pts.map(p => -p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((MW - 90) / (x1 - x0), (MH - 60) / (y1 - y0)), ox = MX + MW / 2 - (x0 + x1) / 2 * k, oy = MY + MH / 2 - (y0 + y1) / 2 * k, P = p => [px(p[0]) * k + ox, -p[1] * k + oy];
  const path = (ps, style, closed) => { const q = ps.map(P); doc.lines(q.slice(1).map((a, i) => [a[0] - q[i][0], a[1] - q[i][1]]), q[0][0], q[0][1], [1, 1], style, closed); };
  doc.saveGraphicsState(); doc.rect(MX, MY, MW, MH, null); doc.clip(); doc.discardPath();
  doc.setFillColor('#b5dcec'); doc.rect(MX, MY, MW, MH, 'F'); doc.setFillColor('#eceee6'); GEO.land.forEach(r => path(r, 'F', true));
  doc.setFillColor('#e3eabf'); doc.setDrawColor('#ffffff'); doc.setLineWidth(.8); Object.values(GEO.regions).forEach(rs => rs.forEach(r => path(r, 'FD', true)));
  doc.setFillColor('#b5dcec'); Object.values(GEO.lakes).forEach(rs => rs.forEach(r => path(r, 'F', true)));
  doc.setLineCap('round'); doc.setLineJoin('round');
  for (const [w, col2] of [[5, '#ffffff'], [2.8, '#c8321f']]) { doc.setLineWidth(w); doc.setDrawColor(col2); x.roads.forEach(e => path(e, 'S', false)); }
  const used = [], order = []; c.days.forEach(D => D.rows.forEach(r => { if (!order.some(o => o.t === r.town)) order.push({ t: r.town, s: r.k === 'sleep' }); }));
  order.forEach(o => { const [a, b] = P(GEO.nodes[o.t.id]); o.a = a; o.b = b; used.push([a - 5, b - 5, a + 5, b + 5]); doc.setLineWidth(1.6); doc.setDrawColor(INK); doc.setFillColor(o.s ? SUN : '#ffffff'); doc.circle(a, b, o.s ? 4.6 : 3.4, 'FD'); });
  order.forEach(({ t, a, b, s }) => { font(10, 1); const nme = t.n.replace(/ (&|sul|dei|di|della) .*/, ''), w = doc.getTextWidth(nme); for (const [dx, dy] of [[8, 3.5], [-8 - w, 3.5], [-w / 2, -8], [-w / 2, 15]]) { const r = [a + dx, b + dy - 8, a + dx + w, b + dy + 2]; if (r[0] < MX + 2 || r[2] > MX + MW - 2 || used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) continue; used.push(r); doc.setDrawColor('#ffffff'); doc.setLineWidth(2.5); doc.text(nme, a + dx, b + dy, { renderingMode: 'stroke' }); doc.text(nme, a + dx, b + dy); break; } });
  doc.restoreGraphicsState();

  /* summary beside the map */
  const RX = MX + MW + 24, RW = PW - M - RX; y = MY - 2;
  c.days.forEach(D => { const r = D.rows.at(-1), stops = D.rows.filter(q => q.k === 'stop').map(q => q.town.n);
    text(`Day ${D.i + 1}${D.date ? ': ' + fD(D.date, { weekday: 'short', month: 'short', day: 'numeric' }) : ''}`, RX, 13, { bold: 1, color: BLUE, w: RW, gap: 0 });
    text(`${D.from.n} to ${D.to.n}, ${hm(D.mn)}`, RX, 11, { w: RW, gap: 0 }); if (stops.length) text('Stops: ' + stops.join(', '), RX, 11, { w: RW, gap: 0, color: MUT }); if (r.hotel && r.nights) text(`Sleep: ${r.hotel.n}`, RX, 11, { w: RW, gap: 0, color: MUT }); y += 9; });
  y = Math.max(y, MY + MH) + 16;
  const box = [[hm(c.TM), 'driving in total'], [dist(c.TK), 'door to door'], [mon(c.hotels), `hotels, ${c.nights} night${c.nights === 1 ? '' : 's'}`], [mon(c.drive), 'tolls and fuel']];
  need(62); doc.setFillColor('#eef4fb'); doc.rect(M, y, W, 56, 'F'); box.forEach(([a, b], i) => { const bx = M + 14 + i * W / 4; font(16, 1); doc.text(a, bx, y + 25); font(10, 0, MUT); doc.text(b, bx, y + 42); }); y += 68;
  if (c.about) { text('Why this route', M, 15, { bold: 1, color: BLUE, gap: 1 }); text(c.about.s, M, 11.5, { gap: 3 }); text('What you give up: ' + c.about.k, M, 11.5, { gap: 6 }); }
  text('Costs are estimates, not quotes. Drive times do not include traffic.', M, 10, { color: MUT, gap: 2 });
  text('Open this trip online', M, 11, { color: BLUE, url: x.link });

  /* one page flow per day */
  const drawDay = D => {
    doc.addPage(); y = M;
    doc.setFillColor(BLUE); doc.rect(0, 0, PW, 72, 'F'); font(22, 1, '#ffffff'); doc.text(`Day ${D.i + 1}${D.date ? ': ' + fD(D.date) : ''}`, M, 38); font(13, 0, '#ffffff'); doc.text(`${D.from.n} to ${D.to.n}, ${hm(D.mn)} of driving, ${dist(D.km)}`, M, 57); y = 82;
    text('Open directions in Google Maps', M, 12, { color: BLUE, bold: 1, url: D.maps, gap: 3 }); text(D.story, M, 12, { gap: 7 });
    D.rows.forEach(r => {
      const t = r.town, LX = M + 74, LW = W - 74, title = r.k === 'leave' ? `Leave ${t.n}` : r.k === 'stop' ? `Stop in ${t.n}, about ${r.h} hour${r.h > 1 ? 's' : ''}` : `Arrive in ${t.n}`;
      const facts = r.k === 'leave' ? [] : [['Don’t miss', t.top], ['More to do', t.do.join('; ')], ['Eat', t.eat], ['Parking', t.park], ['On foot', EZ[t.ez]]];
      const h0 = 60 + (facts.length ? measure(r.why + r.place, 11.5, LW) + measure((r.notes || []).join(' '), 11, LW) : 0); need(Math.min(h0 + 60, 300));
      doc.setDrawColor('#cfdaea'); doc.setLineWidth(1); doc.line(M, y, PW - M, y); y += 7;
      font(13, 1, BLUE); doc.text(clock(r.t), M, y + 14); text(title, LX, 14, { bold: 1, w: LW, gap: 1 });
      if (r.min) text(`${hm(r.min)} drive, ${dist(r.km)}${r.roads.length ? ', on ' + r.roads.join(', ') : ''}`, LX, 11, { color: MUT, w: LW });
      if (facts.length) text(`${r.k === 'stop' ? 'Why stop here' : t.end ? 'Why it ends here' : 'Why sleep here'}: ${r.why} ${r.place}`, LX, 11.5, { w: LW }); if (r.notes?.length) text('On the drive: ' + r.notes.join(' '), LX, 11, { w: LW, color: MUT });
      const rest = () => facts.forEach(([a, b]) => { const ww = 74, l = lines((font(11.5 * z, 0), b), LW - ww); need(l.length * 14 * z); font(11.5 * z, 1); doc.text(a, LX, y + 11.5); font(11.5 * z, 0); l.forEach(q => { doc.text(q, LX + ww, y + 11.5); y += 14 * z; }); y += .5; });
      if (r.hotel && r.nights) { const d = lines((font(11, 0), r.hotel.d), LW - 24), hh = 52 + d.length * 14.5; y += 2; need(hh + 6); doc.setFillColor('#fff1c9'); doc.rect(LX, y, LW, hh, 'F'); font(13, 1); doc.text(`Sleep at ${r.hotel.n}`, LX + 12, y + 20); font(11, 0); d.forEach((q, i) => doc.text(q, LX + 12, y + 37 + i * 14.5)); const by = y + 37 + d.length * 14.5; doc.text(`${r.nights} night${r.nights > 1 ? 's' : ''}, about ${mon(r.rate)} a night`, LX + 12, by + 3); font(11, 1, BLUE); doc.textWithLink('Check today’s price', LX + LW - 118, by + 3, { url: x.rate({ ...r.hotel, t: t.id }) }); y += hh + 6; }
      if (facts.length) { need(facts.length * 17 * z); rest(); }
      y += 5;
    });
  };

  // Shrink a day slightly when that saves it from spilling a few lines onto another page.
  c.days.forEach(D => {
    const start = doc.getNumberOfPages();
    for (z of [1, .95, .9, 1]) {
      while (doc.getNumberOfPages() > start) doc.deletePage(doc.getNumberOfPages());
      doc.setPage(start); drawDay(D);
      if (doc.getNumberOfPages() === start + 1) break;
    }
    z = 1;
  });

  /* bookings record + reminders */
  doc.addPage(); y = M; text('Bookings', M, 22, { bold: 1, color: BLUE, gap: 6 }); text('Write in the details as you book.', M, 12, { color: MUT, gap: 8 });
  c.days.forEach(D => { const r = D.rows.at(-1); if (!r.hotel || !r.nights) return; need(92); doc.setDrawColor('#cfdaea'); doc.setLineWidth(1); doc.rect(M, y, W, 80); font(13, 1); doc.text(r.hotel.n, M + 12, y + 21); font(11, 0, MUT); doc.text(`${r.town.n}. ${D.date ? 'Check in ' + fD(D.date, { month: 'long', day: 'numeric' }) + '. ' : ''}${r.nights} night${r.nights > 1 ? 's' : ''}.`, M + 12, y + 37); ['Confirmation', 'Price', 'Phone'].forEach((l, i) => { const bx = M + 12 + i * 170; font(11, 0, MUT); doc.text(l, bx, y + 64); doc.setDrawColor('#8b95a8'); doc.line(bx + doc.getTextWidth(l) + 6, y + 65, bx + 150, y + 65); }); y += 92; });
  y += 10; need(200); text('Before you go', M, 22, { bold: 1, color: BLUE, gap: 6 });
  CHECK.forEach(([key, name, l]) => { need(50); text(name, M, 13, { bold: 1, gap: 2 }); l.forEach((s, i) => { need(18); doc.setDrawColor(INK); doc.setLineWidth(1); doc.rect(M + 1, y + 3, 10, 10); if (S.chk[key + i]) { doc.line(M + 3, y + 8, M + 5.5, y + 11); doc.line(M + 5.5, y + 11, M + 10, y + 5); } text(s, M + 20, 11.5, { w: W - 20, gap: 2 }); }); y += 7; });
  need(150); text('Driving in Italy', M, 22, { bold: 1, color: BLUE, gap: 6 });
  ['ZTL signs mean no entry without a permit. Cameras check every plate. Ask each hotel to register your car first.', 'US drivers need an International Driving Permit with their license.', 'Highway tolls: take a ticket going in, pay by card or cash coming out. Avoid lanes marked only Telepass.', 'Blue parking lines are paid, white are usually free, yellow are reserved.', 'Emergency number for everything: 112.'].forEach(s => { need(34); doc.setFillColor(BLUE); doc.circle(M + 5, y + 8, 2.4, 'F'); text(s, M + 20, 11.5, { w: W - 20, gap: 4 }); });
  const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); font(10, 0, MUT); doc.text(`Page ${i} of ${n}`, PW - M, PH - 26, { align: 'right' }); doc.text('Lake Como to Rome', M, PH - 26); }
  return doc.output('blob');
}
return { pdf, xlsx };
})();
