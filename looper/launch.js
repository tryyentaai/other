// Launch monitor input: Foresight FSX CSV exports, FSX LastShot.CSV lines and Open Connect JSON, all to one metric shape.
const ALIAS = {
  clubName:['club','club name','club type','clubtype'], ball:['ball speed','ballspeed','ball velocity'], launch:['launch angle','vla','vertical launch','launch angle vertical','launch','vert launch'],
  side:['side angle','hla','azimuth','horizontal launch','launch direction','side angle horizontal','horizontal launch angle'], spin:['total spin','spin rate','totalspin','spin'], back:['back spin','backspin'], sideSpin:['side spin','sidespin'],
  axis:['spin axis','spin tilt axis','tilt angle','spin tilt','spin axis tilt'], carry:['carry','carry distance','carrydistance'], total:['total','total distance'], offline:['offline','offline carry','carry offline','deviation','lateral','side carry','carry deviation','offline distance'],
  peak:['peak height','apex','max height','height'], descent:['descent angle','landing angle','angle of descent'], clubSpeed:['club speed','club head speed','clubhead speed','head speed'], path:['club path','path','swing path'], face:['face angle','face to target','face target'],
  ftp:['face to path','face path'], aoa:['angle of attack','attack angle','aoa'], smash:['smash factor','smash','efficiency'], time:['time','date','timestamp','date time','shot time'] };
const LOOK = Object.fromEntries(Object.entries(ALIAS).flatMap(([k, a]) => a.map(x => [x, k])));
const norm = h => h.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[_/\\-]/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\b(yds?|yards|mph|rpm|deg|degrees|avg|ft)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function csvRows(text){
  text = text.replace(/^\uFEFF/, ''); const head = text.split(/\r?\n/).slice(0, 12).join('\n'), n = c => head.split(c).length;
  const sep = n('\t') > n(',') && n('\t') > n(';') ? '\t' : n(';') > n(',') ? ';' : ',';
  const rows = [[]]; let f = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i+1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === sep) { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); } else if (c !== '\r') f += c; }
  rows.at(-1).push(f); return rows.filter(r => r.some(x => x.trim()));
}
// "12.4 L", "L12.4", "-12.4", "12.4" -> signed number, right positive
export function signed(v){
  if (v == null || v === '') return null; if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim(), m = s.match(/-?\d[\d,]*(?:\.\d+)?|-?\.\d+/); if (!m) return null;
  const n = parseFloat(m[0].replace(/,/g, '')); return /\bL(eft)?\b|\dL\b|^L/i.test(s) ? -Math.abs(n) : /\bR(ight)?\b|\dR\b|^R/i.test(s) ? Math.abs(n) : n;
}
export function clubId(name){
  if (!name) return null; const s = String(name).toLowerCase().trim(), n = s.match(/\d+/)?.[0];
  if (/^(d|dr|1w)$|driver/.test(s)) return 'D';
  if (/pitch|^pw$/.test(s)) return 'PW'; if (/gap|approach|^[gau]w$/.test(s)) return 'GW'; if (/sand|^sw$/.test(s)) return 'SW'; if (/lob|^lw$/.test(s)) return 'LW';
  if (n >= 44) return n <= 48 ? 'PW' : n <= 53 ? 'GW' : n <= 57 ? 'SW' : 'LW';
  if (!n) return null; if (/hy|resc|\dh|h\d/.test(s)) return 'H' + n; if (/wood|\dw|w\d|fw/.test(s)) return 'W' + n; if (/iron|\di|i\d|^\d$/.test(s)) return 'I' + n; return null;
}
export function parseLaunchCSV(text){
  const rows = csvRows(text); let hi = -1, best = 0;
  rows.slice(0, 25).forEach((r, i) => { const n = new Set(r.map(h => LOOK[norm(h)]).filter(Boolean)).size; if (n > best) { best = n; hi = i; } });
  if (best < 3) return {shots: [], cols: [], error: 'No launch monitor columns found in that file.'};
  const cols = {}, metric = {}; rows[hi].forEach((h, i) => { const k = LOOK[norm(h)]; if (k && !(k in cols)) { cols[k] = i; metric[k] = /\b(m|meters|metres)\b|\(m\)/i.test(h.replace(/m\/s|mph/ig, '')); } });
  const unit = rows[hi+1] ?? []; for (const k of ['carry','total','offline']) if (cols[k] != null && /^\(?\[?m(eters|etres)?\]?\)?$/i.test((unit[cols[k]] ?? '').trim())) metric[k] = true;
  let section = null; const shots = [];
  for (const r of rows.slice(hi + 1)) {
    if (/^(avg|average|mean|std|standard|dev|deviation|total|min|max)\b/i.test((r.find(x => x.trim()) ?? '').trim())) continue;
    const filled = r.filter(x => x.trim()); if (filled.length === 1 && clubId(filled[0])) { section = clubId(filled[0]); continue; }
    const m = {}; for (const [k, i] of Object.entries(cols)) { if (k === 'clubName' || k === 'time') { if (r[i]?.trim()) m[k] = r[i].trim(); continue; } let v = signed(r[i]); if (v != null && metric[k] && ['carry','total','offline'].includes(k)) v *= 1.09361; if (v != null) m[k] = Math.round(v * 100) / 100; }
    if (m.carry == null && m.ball == null) continue; if ((m.carry ?? 1) <= 0 && (m.ball ?? 0) <= 0) continue;
    m.club = clubId(m.clubName) ?? section; shots.push(m);
  }
  return {shots, cols: Object.keys(cols)};
}
// GSPro Open Connect v1 style message
export function fromOpenConnect(j){
  if (!j || j.ShotDataOptions?.IsHeartBeat || (!j.BallData && !j.ClubData) || j.ShotDataOptions?.ContainsBallData === false) return null;
  const b = j.BallData ?? {}, c = j.ShotDataOptions?.ContainsClubData === false ? {} : j.ClubData ?? {}, y = j.Units === 'Meters' ? 1.09361 : 1, o = {};
  const put = (k, v, s = 1) => { const n = signed(v); if (n != null) o[k] = Math.round(n * s * 100) / 100; };
  put('ball', b.Speed); put('launch', b.VLA); put('side', b.HLA); put('spin', b.TotalSpin); put('back', b.BackSpin); put('sideSpin', b.SideSpin); put('axis', b.SpinAxis); put('carry', b.CarryDistance || null, y);
  put('clubSpeed', c.Speed || null); put('path', c.Path); put('face', c.FaceToTarget); put('aoa', c.AngleOfAttack);
  if (!(o.ball > 0)) return null; return fillFlight(o);
}
// Some feeds carry launch numbers but no carry/offline. Estimate them with a simple drag+lift flight so grading still works, and say so.
export function fillFlight(m){
  if (m.carry != null && m.offline != null) return m; if (!(m.ball > 0) || m.launch == null) return m;
  const f = flight(m); const o = {...m, est: true}; if (o.carry == null) o.carry = f.carry; if (o.offline == null) o.offline = Math.round((f.offline * o.carry / f.carry) * 10) / 10; if (o.peak == null) o.peak = f.peak; return o;
}
export function flight(m){
  const v0 = m.ball * .44704, la = m.launch * Math.PI/180, ha = (m.side ?? 0) * Math.PI/180, spin = m.spin ?? (Math.hypot(m.back ?? 0, m.sideSpin ?? 0) || 4000);
  const ax = (m.axis ?? (m.back ? Math.atan2(m.sideSpin ?? 0, m.back) * 180/Math.PI : 0)) * Math.PI/180, w = spin * 2*Math.PI/60, R = .02134, A = Math.PI*R*R, K = .5*1.2*A/.04593, dt = .01;
  let p = [0,0,0], v = [v0*Math.cos(la)*Math.sin(ha), v0*Math.sin(la), v0*Math.cos(la)*Math.cos(ha)], pk = 0, t = 0;
  while (t < 15) { const s = Math.hypot(...v), S = R*w*Math.exp(-t/22)/s, cd = .19 + .35*S, cl = Math.min(.34, .4*Math.pow(S, .4));
    const u = v.map(x => x/s), h = Math.hypot(u[0],u[2]) || 1, up = [-u[1]*u[0]/h, h, -u[1]*u[2]/h], rt = [u[2]/h, 0, -u[0]/h], l = up.map((x,i) => x*Math.cos(ax) + rt[i]*Math.sin(ax));
    v = v.map((x,i) => x + dt*(K*s*s*(-cd*u[i] + cl*l[i]) - (i === 1 ? 9.81 : 0))); p = p.map((x,i) => x + dt*v[i]); pk = Math.max(pk, p[1]); t += dt; if (p[1] < 0) break; }
  return {carry: Math.round(p[2]*1.09361*10)/10, offline: Math.round(p[0]*1.09361*10)/10, peak: Math.round(pk*1.09361)};
}
// Line imported shots up with the shots you called, allowing for warm-ups and dropped readings.
export function matchShots(session, imported){
  const a = session, b = imported, n = a.length, k = b.length, GAP_A = 1.1, GAP_B = .75;
  const cost = (s, m) => { let c = 0; if (m.club && m.club !== s.call.club) c += 1.6; if (m.carry != null) c += Math.min(1.1, Math.abs(m.carry - (s.call.carry + (s.long ?? 0))) / Math.max(20, s.call.carry * .22)); if (s.off != null && m.offline != null && Math.abs(s.off) > 3 && Math.abs(m.offline) > 3 && Math.sign(s.off) !== Math.sign(m.offline)) c += .5; return c; };
  const D = Array.from({length:n+1}, (_, i) => Array.from({length:k+1}, (_, j) => i ? 0 : j * GAP_B)), T = D.map(r => r.map(() => 0));
  for (let i = 1; i <= n; i++) { D[i][0] = i * GAP_A; for (let j = 1; j <= k; j++) { const x = [D[i-1][j-1] + cost(a[i-1], b[j-1]), D[i-1][j] + GAP_A, D[i][j-1] + GAP_B]; const w = x.indexOf(Math.min(...x)); D[i][j] = x[w]; T[i][j] = w; } }
  const pairs = []; let i = n, j = k; while (i > 0 && j > 0) { if (T[i][j] === 0) { pairs.unshift([i-1, j-1]); i--; j--; } else if (T[i][j] === 1) i--; else j--; }
  return pairs;
}
