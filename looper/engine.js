// Looper engine: pure logic, no DOM. Yards everywhere. offline: + is right, - is left (from behind the ball).
export const CLUBS = {
  D:['Driver',215,1], W3:['3 Wood',195,1], W5:['5 Wood',185,0], W7:['7 Wood',178,0], H3:['3 Hybrid',182,0], H4:['4 Hybrid',175,1], H5:['5 Hybrid',168,0],
  I3:['3 Iron',178,0], I4:['4 Iron',172,0], I5:['5 Iron',164,1], I6:['6 Iron',154,1], I7:['7 Iron',144,1], I8:['8 Iron',132,1], I9:['9 Iron',120,1],
  PW:['Pitching Wedge',108,1], GW:['Gap Wedge',95,1], SW:['Sand Wedge',80,1], LW:['Lob Wedge',64,0] };
export const defaultBag = () => Object.entries(CLUBS).map(([id,[,carry,on]]) => ({id, carry, on:!!on}));
export const clubName = id => CLUBS[id]?.[0] ?? id;
export const MODES = {
  shuffle:{name:'Shuffle', line:'Random calls that lean on your weak spots', balls:30},
  windows:{name:'Nine Windows', line:'Low, stock, high. Fade, straight, draw. Fill the grid', balls:0},
  course:{name:'Nine Holes', line:'Your last shot decides your next one', balls:0},
  lives:{name:'Three Lives', line:'Gets tighter until you miss three', balls:0},
  combine:{name:'Combine', line:'30 fixed balls, one score out of 100', balls:30} };

const clamp = (x,a,b) => Math.max(a, Math.min(b, x));
export const drawSign = hand => hand === 'L' ? 1 : -1;       // a draw curves toward the golfer's own side
export const pushSign = hand => -drawSign(hand);             // a push misses away from it
export const curveOf = (call, hand) => call.shape === 'S' ? 0 : call.amt * drawSign(hand) * (call.shape === 'D' ? 1 : -1);
export const shapeText = c => c.shape === 'S' ? 'Straight' : `${c.amt} yd ${c.shape === 'D' ? 'draw' : 'fade'}`;
export const trajText = c => ({lo:'Low', mid:'Stock', hi:'High'})[c.traj];

export function mulberry(seed){ let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const LEVEL = [0, 1.25, 1, .85, .7, .56];
// Half-width of a "hit" for this golfer, club distance and level.
export function windowFor(carry, hcp = 19, level = 2){
  const k = LEVEL[clamp(level,1,5)];
  return { lat: Math.max(4, carry * (.05 + .0018 * hcp) * k), dist: Math.max(4, carry * (.04 + .0015 * hcp) * k) };
}

export function measuredCurve(m){
  if (m?.offline == null || m?.side == null || m?.carry == null) return null;
  return m.offline - Math.tan(m.side * Math.PI / 180) * m.carry;
}
// shape verdict: 'ok' | 'none' | 'over' | 'wrong' | null (unknown)
export function shapeVerdict(curve, want, carry){
  if (curve == null) return null;
  const tol = 4 + carry * .02;
  if (Math.abs(curve - want) <= tol) return 'ok';
  if (want === 0) return 'wrong';
  const along = curve * Math.sign(want);
  return along < -tol / 2 ? 'wrong' : along < Math.abs(want) ? 'none' : 'over';
}
const SHAPE_PTS = {ok:100, none:45, over:45, wrong:0};

// res: {off, long, d?, shape?, m?}. d overrides position when the golfer only told us quality.
export function grade(call, res, ctx){
  const win = windowFor(call.carry, ctx.hcp, call.level), m = res.m;
  const off = m?.offline ?? res.off ?? 0, long = m?.carry != null ? m.carry - call.carry : res.long ?? 0;
  const known = m ? (m.offline != null || m.carry != null) : res.d == null;
  const d = known ? Math.hypot(off / win.lat, long / win.dist) : res.d;
  const shape = shapeVerdict(measuredCurve(m), curveOf(call, ctx.hand), call.carry) ?? res.shape ?? null;
  const pos = d <= .25 ? 100 : 100 * Math.exp(-.45 * (d - .25) ** 1.35);
  const score = Math.round(shape ? pos * .7 + SHAPE_PTS[shape] * .3 : pos);
  return { off: known ? off : null, long: known ? long : null, d, shape, score, hit: d <= 1.0001 && (!shape || shape === 'ok') };
}

const SHAPES = { 1:[['S',0],['D',5],['F',5]], 2:[['S',0],['D',5],['F',5],['D',10],['F',10]], 3:[['S',0],['D',5],['F',5],['D',10],['F',10]], 4:[['D',5],['F',5],['D',10],['F',10],['D',15],['F',15],['S',0]], 5:[['D',5],['F',5],['D',10],['F',10],['D',15],['F',15],['S',0]] };
const maxCurve = carry => carry < 75 ? 0 : carry < 115 ? 5 : carry < 150 ? 10 : 15;
const activeBag = ctx => { const b = ctx.bag.filter(c => c.on); return b.length ? b : defaultBag().filter(c => c.on); };

// History -> miss rate per key with a prior, so one bad swing doesn't dominate.
export function weakness(shots, key){
  const g = {}; for (const s of shots) { const k = key(s.call); (g[k] ??= [0,0]); g[k][0]++; if (!s.hit) g[k][1]++; }
  return k => { const [n,m] = g[k] ?? [0,0]; return (m + 1.5) / (n + 3); };
}
function pick(items, weight, rnd){
  const w = items.map(weight), t = w.reduce((a,b) => a+b, 0); let r = rnd() * t;
  for (let i = 0; i < items.length; i++) if ((r -= w[i]) <= 0) return items[i];
  return items.at(-1);
}
function randomCall(s, ctx, level){
  const bag = activeBag(ctx), hist = [...(ctx.history ?? []).slice(-300), ...s.shots], rnd = s.rnd;
  const prev = s.calls.at(-1), wc = weakness(hist, c => c.club), ws = weakness(hist, c => c.shape + c.amt);
  const recentD = s.calls.slice(-5).some(c => c.club === 'D');
  let clubs = bag.filter(c => c.id !== prev?.club && !(c.id === 'D' && recentD)); if (!clubs.length) clubs = bag;
  const club = pick(clubs, c => .35 + 2 * wc(c.id), rnd);
  // wedges get in-between numbers once you're warm
  const carry = level >= 2 && club.carry < 115 && rnd() < .5 ? Math.max(30, Math.round(club.carry * (.72 + rnd() * .22))) : club.carry;
  let shapes = SHAPES[level].filter(([,a]) => a <= maxCurve(carry));
  const same = s.calls.slice(-2); if (shapes.length > 1 && same.length === 2 && same[0].shape === same[1].shape) shapes = shapes.filter(x => x[0] !== same[0].shape);
  if (!shapes.length) shapes = [['S',0]];
  const [shape, amt] = pick(shapes, x => .35 + 2 * ws(x[0]+x[1]), rnd);
  const p = level >= 3 && club.carry >= 90 ? .45 : 0;
  const traj = rnd() < p ? (club.id === 'D' || rnd() < .5 ? 'lo' : 'hi') : 'mid';
  return {club:club.id, shape, amt, traj, carry, level};
}
const nearest = (bag, carry) => bag.reduce((a,b) => Math.abs(b.carry - carry) < Math.abs(a.carry - carry) ? b : a);

const COMBINE = [[.0,'S',0],[.55,'D',5],[.2,'S',0],[.8,'S',0],[.4,'F',5],[1,'S',0],[.3,'D',5],[.65,'S',0],[.12,'S',0],[.9,'S',0]]; // position through the bag, longest = 0

export function newSession(mode, ctx, opt = {}){
  const seed = opt.seed ?? (Math.random() * 2**32) >>> 0;
  const s = { id: opt.id ?? Date.now(), mode, seed, start: Date.now(), balls: opt.balls ?? MODES[mode].balls, shots: [], calls: [], over: false,
    level: mode === 'lives' ? 1 : ctx.hcp > 22 ? 1 : ctx.hcp < 9 ? 3 : 2, streak: 0, since: 0 };
  Object.defineProperty(s, 'rnd', {value: mulberry(seed), enumerable:false});
  if (mode === 'windows') { const club = activeBag(ctx).find(c => c.id === opt.club) ?? nearest(activeBag(ctx), 144); s.club = club.id; s.grid = {}; }
  if (mode === 'lives') { s.lives = 3; }
  if (mode === 'course') { s.holes = makeCourse(s.rnd, activeBag(ctx)); s.hole = 0; s.pos = {left: s.holes[0].len, strokes: 0}; }
  return s;
}
export function makeCourse(rnd, bag){
  const long = Math.max(...bag.map(c => c.carry)), r5 = x => Math.round(x / 5) * 5, mids = bag.filter(c => c.carry >= 100 && c.carry <= 190);
  return [4,5,3,4,4,3,5,4,4].map(par => { const len = par === 3 ? r5((mids.length ? mids[Math.floor(rnd() * mids.length)].carry : 145) + 3) : par === 4 ? r5(long * (1.42 + rnd() * .45)) : r5(long * (2.15 + rnd() * .35));
    return {par, len: Math.min(len, 570), bend: par === 3 ? 0 : [-1,0,1][Math.floor(rnd() * 3)], score: null}; });
}

export function nextCall(s, ctx){
  if (s.over) return null;
  let c;
  if (s.mode === 'windows') {
    const open = []; for (const t of ['lo','mid','hi']) for (const sh of ['F','S','D']) if (!s.grid[t+sh]) open.push([t,sh]);
    if (!open.length) { s.over = true; return null; }
    const prev = s.calls.at(-1); const o = open.filter(([t,sh]) => !(prev && prev.traj === t && prev.shape === sh));
    const [traj, shape] = pick(o.length ? o : open, () => 1, s.rnd);
    c = {club: s.club, shape, amt: shape === 'S' ? 0 : 5, traj, carry: activeBag(ctx).find(b => b.id === s.club)?.carry ?? 144, level: 2};
  } else if (s.mode === 'combine') {
    const bag = activeBag(ctx).slice().sort((a,b) => b.carry - a.carry), i = s.shots.length;
    const [p, shape, amt] = COMBINE[i % 10], club = bag[Math.round(p * (bag.length - 1))];
    const a = Math.min(amt, maxCurve(club.carry)); c = {club: club.id, shape: a ? shape : 'S', amt: a, traj:'mid', carry: club.carry, level: 2};
  } else if (s.mode === 'course') {
    const h = s.holes[s.hole], bag = activeBag(ctx), left = Math.round(s.pos.left), max = Math.max(...bag.map(b => b.carry));
    const tee = s.pos.strokes === 0, reach = left <= max * 1.04;
    let club = reach ? nearest(bag, left) : tee ? nearest(bag, max) : nearest(bag.filter(b => b.id !== 'D').length ? bag.filter(b => b.id !== 'D') : bag, Math.min(max, left - 95));
    const carry = reach ? Math.max(30, left) : club.carry;
    const mc = maxCurve(carry); let shape = 'S', amt = 0;
    if (mc) { if (tee && h.bend) { shape = h.bend === drawSign(ctx.hand) ? 'D' : 'F'; amt = Math.min(mc, s.level > 2 ? 10 : 5); } else if (s.rnd() < .55) { shape = s.rnd() < .5 ? 'D' : 'F'; amt = 5; } }
    c = {club: club.id, shape, amt, traj:'mid', carry, level: 2, hole: s.hole, par: h.par, left, approach: reach, tee};
  } else {
    if (s.balls && s.shots.length >= s.balls) { s.over = true; return null; }
    c = randomCall(s, ctx, s.level);
  }
  s.calls.push(c); return c;
}

// Records a result and returns events the voice and UI react to.
export function record(s, call, res, ctx){
  const g = grade(call, res, ctx);
  const shot = {t: Date.now(), call, ...g, strike: res.strike ?? null, src: res.src ?? 'tap', said: res.said ?? null, m: res.m ?? null};
  const snap = JSON.stringify({level:s.level, streak:s.streak, since:s.since, lives:s.lives, grid:s.grid, holes:s.holes, hole:s.hole, pos:s.pos});
  s.shots.push(shot); (s.undo ??= []).push(snap); if (s.undo.length > 8) s.undo.shift();
  s.streak = g.hit ? s.streak + 1 : 0; s.since++;
  const ev = [];
  if (s.streak === 3) ev.push('row3'); if (s.streak === 5) ev.push('row5');
  if (s.mode === 'shuffle' && s.since >= 5) {
    const h = s.shots.slice(-5).filter(x => x.hit).length;
    if (h >= 4 && s.level < 5) { s.level++; s.since = 0; ev.push('harder'); } else if (h <= 1 && s.level > 1) { s.level--; s.since = 0; ev.push('easier'); }
  }
  if (s.mode === 'lives') { if (!g.hit) { s.lives--; ev.push('life' + s.lives); if (s.lives <= 0) s.over = true; } else if (s.shots.filter(x => x.hit).length % 3 === 0 && s.level < 5) { s.level++; ev.push('harder'); } }
  if (s.mode === 'windows' && g.hit) { s.grid[call.traj + call.shape] = s.shots.length; const full = Object.keys(s.grid).length === 9; ev.push(full ? 'grid' : 'window'); if (full) s.over = true; }
  if (s.mode === 'course') {
    const h = s.holes[s.hole], P = s.pos; P.strokes++;
    const w = windowFor(call.carry, ctx.hcp, 2), off = g.off ?? (g.d ?? 1) * w.lat * .7, lng = g.long ?? -(g.d ?? 1) * w.dist * .7;
    const left = Math.hypot(P.left - (call.carry + lng), off); let fin = null;
    if (call.approach && left <= 12) { fin = P.strokes + (left <= 2 ? 1 : 2); ev.push('green'); }
    else if (left <= 40) fin = P.strokes + 3;                       // chip and two putts
    else { if (Math.abs(off) > 38) { P.strokes++; ev.push('trees'); } P.left = left; if (P.strokes >= h.par + 3) fin = h.par + 4; }
    if (fin != null) {
      h.score = fin; const r = fin - h.par; ev.push(r <= -2 ? 'eagle' : r === -1 ? 'birdie' : r === 0 ? 'par' : r === 1 ? 'bogey' : r === 2 ? 'double' : 'other');
      s.hole++; if (s.hole >= 9) s.over = true; else s.pos = {left: s.holes[s.hole].len, strokes: 0};
    }
  }
  if (!g.hit && s.shots.length >= 3) { const l3 = s.shots.slice(-3), side = x => x.off == null || x.hit ? 0 : Math.abs(x.off) < 3 ? 0 : Math.sign(x.off);
    if (l3.every(x => side(x) === -1)) ev.push('patL'); else if (l3.every(x => side(x) === 1)) ev.push('patR'); else if (l3.every(x => !x.hit && x.long != null && x.long < -3)) ev.push('patS'); }
  if (s.balls && s.shots.length === Math.floor(s.balls / 2) && s.balls >= 20) ev.push('half');
  if (s.balls && s.shots.length === s.balls - 1) ev.push('last');
  if (s.balls && s.shots.length >= s.balls) s.over = true;
  return {shot, ev};
}
export function undo(s){
  if (!s.shots.length || !s.undo?.length) return null;
  const shot = s.shots.pop(); Object.assign(s, JSON.parse(s.undo.pop())); s.over = false; s.calls.length = s.calls.lastIndexOf(shot.call) + 1; return shot;
}
export const sessionScore = s => s.shots.length ? Math.round(s.shots.reduce((a,x) => a + x.score, 0) / s.shots.length) : 0;
export function headline(s){
  const hits = s.shots.filter(x => x.hit).length;
  if (s.mode === 'windows') return {v: Object.keys(s.grid).length + '/9', l: `windows in ${s.shots.length} balls`};
  if (s.mode === 'lives') return {v: hits, l: 'shots survived'};
  if (s.mode === 'course') { const d = s.holes.filter(h => h.score != null), t = d.reduce((a,h) => a + h.score - h.par, 0); return {v: t > 0 ? '+' + t : t === 0 ? 'E' : t, l: `through ${d.length}`}; }
  return {v: sessionScore(s), l: s.mode === 'combine' ? 'combine score' : 'average score'};
}
// Is this session a personal best against earlier finished ones of the same game?
export function isBest(s, past){
  const p = past.filter(x => x.mode === s.mode && x.id !== s.id && x.over && x.shots.length); if (!p.length || !s.over) return false;
  const v = x => x.mode === 'windows' ? -x.shots.length : x.mode === 'lives' ? x.shots.filter(y => y.hit).length : x.mode === 'course' ? -x.holes.reduce((a,h) => a + (h.score ?? 0) - h.par, 0) : sessionScore(x);
  return v(s) > Math.max(...p.map(v));
}
export function tendencies(shots){
  const miss = shots.filter(s => !s.hit), pct = f => { const k = miss.filter(s => s.off != null); return k.length ? Math.round(100 * k.filter(f).length / k.length) : 0; };
  const by = key => { const g = {}; for (const s of shots) { const k = key(s.call); (g[k] ??= {k, n:0, hits:0, sum:0}); g[k].n++; g[k].hits += s.hit ? 1 : 0; g[k].sum += s.score; } return Object.values(g).map(x => ({...x, avg: Math.round(x.sum / x.n), rate: x.hits / x.n})); };
  return {n: shots.length, hits: shots.length - miss.length, left: pct(s => s.off < -2), right: pct(s => s.off > 2), short: pct(s => s.long < -3), long: pct(s => s.long > 3), clubs: by(c => c.club), shapes: by(c => c.shape)};
}
