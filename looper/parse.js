import {drawSign, pushSign, curveOf, windowFor} from './engine.js';
const ONES = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').map((w,i) => [w,i]));
const TENS = {twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
// "one forty eight" -> 148, "one oh five" -> 105, "a hundred and ten" -> 110
export function digits(text){
  const out = []; let cur = null; const push = () => { if (cur != null) out.push(String(cur)); cur = null; };
  for (const w of text.toLowerCase().replace(/[^a-z0-9.' ]/g, ' ').replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean)) {
    if (w in TENS) { cur = cur == null ? TENS[w] : cur >= 1 && cur <= 9 ? cur * 100 + TENS[w] : cur % 100 === 0 ? cur + TENS[w] : (push(), TENS[w]); }
    else if (w in ONES) { const n = ONES[w]; cur = cur == null ? n : n >= 10 && cur >= 1 && cur <= 9 ? cur * 100 + n : cur % 100 === 0 && cur ? cur + n : cur % 10 === 0 && n < 10 && cur > 10 ? cur + n : (push(), n); }
    else if (w === 'hundred') cur = (cur ?? 1) * 100;
    else if (w === 'oh' && cur >= 1 && cur <= 9) cur *= 100;
    else if (w === 'and' && cur != null && cur % 100 === 0 && cur) continue;
    else { push(); out.push(w); }
  }
  push(); return out.join(' ').replace(/\b(a) (\d)/g, '$2').replace(/\b(\d+(?:\.\d+)?) ?(?:feet|foot|ft)\b/g, (_, n) => String(Math.max(1, Math.round(n / 3)))).replace(/(\d) ?(?:yards?|yds?)\b/g, '$1');
}
const CMDS = [
  ['repeat', /\b(repeat|say (that|it) again|what was (that|it)|come again|one more time)\b/], ['undo', /\b(undo|scratch (that|it)|delete (that|it)|take (that|it) back|wrong shot)\b/],
  ['skip', /\b(skip|new shot|different shot|another shot|change it|next shot|next ball)\b/], ['end', /\b(end session|i'?m done|all done|finish(ed)? up|that'?s it for (me|today))\b/],
  ['pause', /\b(pause|take a break|hold on|time ?out)\b/], ['resume', /\b(resume|i'?m back|back to work|keep going)\b/], ['harder', /\b(harder|make it tougher|too easy)\b/], ['easier', /\b(easier|too hard)\b/]];

export function parseUtterance(raw, call, ctx){
  const said = (raw || '').replace(/\u2019/g, "'").replace(/\bthat'?s the one\b/ig, 'nailed').replace(/\b(that|this|good|great|nice|last|bad|next|the) one\b/ig, '$1 ball');
  let t = ' ' + digits(said).trim() + ' '; if (t.trim() === '') return null;
  for (const [cmd, re] of CMDS) if (re.test(t)) return {type:'cmd', cmd};
  if (!call) return null;
  if (/\b(not|didn't|did not|never|wasn't)\b[^.]{0,14}\b(nail|pure|flush|good|great|perfect)/.test(t)) t = t.replace(/\b(nail\w*|pure\w*|flush\w*|good|great|perfect)\b/g, 'missed');
  t = t.replace(/\b(almost|nearly) (perfect|nailed|pured|flushed)\b/g, 'okay').replace(/\b(no good|no bueno|good miss|not (my best|great|pretty)|mis ?hit|mis ?hits)\b/g, 'missed').replace(/\b(a )?long way\b/g, 'way').replace(/\b(hit (it|that) (well|good|great|pure)|got all of (it|that))\b/g, 'nailed').replace(/\b(all ?right|alright)\b/g, 'okay').replace(/\bleft (it|that|this|him|her)\b/g, ' ').replace(/\bright (where\b.*|there\b|in there\b|in the (middle|center|heart)|down\b|through it|(at|on|over) (it|the|line|target|him|that|top)\b)/g, 'nailed');
  const has = re => re.test(t), win = windowFor(call.carry, ctx.hcp, call.level);
  const big = has(/\b(way|far|big|huge|wide|miles|badly|massive|lot)\b/), small = has(/\b(little|slightly|bit|just|touch|hair|barely|tad|slight)\b/);
  const missed = has(/\bmiss\w*\b/), k = big ? 2.4 : small ? (missed ? 1.15 : .7) : 1.35;
  let off = null, long = null, shape = null, strike = null, d, m = null;
  const L = has(/\bleft\b/), R = has(/\bright\b/);
  let dir = L && !R ? -1 : R && !L ? 1 : 0;
  const want = curveOf(call, ctx.hand), ds = drawSign(ctx.hand);
  const curved = has(/\b(hook\w*|snap\w*|duck\w*|over ?(drew|draw\w*|cooked)|too much draw)\b/) ? ds : has(/\b(slic\w*|over ?(faded|fade|cut)|too much (fade|cut)|cut (it|that) too much|banana)\b/) ? -ds : 0;
  if (curved) { dir ||= curved; shape = want === 0 ? 'wrong' : Math.sign(want) === curved ? 'over' : 'wrong'; }
  if (has(/\b(too much curve|over ?cooked|curved too much|over ?did it)\b/) && want) { shape = 'over'; dir ||= Math.sign(want); }
  const straight = want === 0 && !dir && has(/\b(dead|stayed|went|perfectly|nice and|so) straight\b|^ straight $/);
  if (straight) { shape = 'ok'; } else if (has(/\b(didn'?t (draw|fade|move|curve|turn|work|cut)|no (curve|draw|fade|shape|movement)|stayed straight|dead straight|went straight|hung out)\b/)) { shape = want ? 'none' : 'ok'; if (want) dir ||= -Math.sign(want); }
  if (has(/\b(wrong way|opposite way|double cross\w*)\b/)) { shape = 'wrong'; if (want) dir ||= -Math.sign(want); }
  if (!dir) { if (has(/\b(push\w*|block\w*)\b/)) dir = pushSign(ctx.hand); else if (has(/\b(pull\w*|yank\w*|over the top)\b/)) dir = -pushSign(ctx.hand); }
  if (has(/\b(fat|chunk\w*|heavy|duff\w*|behind it|laid sod)\b/)) { strike = 'fat'; long = -win.dist * (small ? .9 : 2); }
  if (has(/\b(thin\w*|bladed?|skull\w*|caught it low)\b/)) { strike = 'thin'; long = win.dist * (small ? .6 : 1.3) * (call.carry < 110 ? 1 : -1); }
  if (has(/\b(topped|cold top\w*|worm ?burner|top (it|that))\b|^ top $/)) { strike = 'top'; long = -win.dist * 4; }
  if (has(/\b(skied|sky ?ball|popped (it|that)?|pop(ped)? up|got under (it|that))\b/)) { strike = 'sky'; long = -win.dist * 2; }
  if (has(/\b(toe\w*)\b/)) strike = 'toe';
  if (has(/\b(shank\w*|hosel\w*)\b/)) { strike = 'shank'; off = pushSign(ctx.hand) * win.lat * 3; long = -win.dist * 3; }
  if (has(/\b(short)\b/)) long = -win.dist * k; if (has(/\b(long|over the (back|green)|airmailed|flew (it|the green))\b/)) long = win.dist * k;
  // spoken numbers: "carried 148", "148 carry", "6 left", "10 short"
  let c = t.match(/\b(?:carr(?:y|ied)|went|flew|distance)(?: it| about| was)? (\d{2,3}(?:\.\d+)?)\b( (?:[a-z]+ )?(?:left|right|short|long|off)\b)?/) ?? t.match(/\b(\d{2,3}(?:\.\d+)?) (?:carry|in the air)\b/);
  const o = t.match(/\b(\d{1,2}(?:\.\d+)?) (?:\w+ )?(left|right)\b/) ?? t.match(/\b(left|right) (?:by )?(\d{1,2}(?:\.\d+)?)\b/), sl = t.match(/\b(\d{1,2}(?:\.\d+)?) (short|long)\b/) ?? t.match(/\b(short|long) (?:by )?(\d{1,2}(?:\.\d+)?)\b/);
  if (c && (+c[1] < 30 || (c[2] && +c[1] < 60))) c = null;   // "went 10 left" is a miss, "carried 146 left" is a carry
  const num = x => isNaN(+x[1]) ? [+x[2], x[1]] : [+x[1], x[2]];
  if (dir && off == null) off = dir * win.lat * k;
  if (o) { const [n, side] = num(o); off = n * (side === 'left' ? -1 : 1); }
  if (sl) { const [n, side] = num(sl); long = n * (side === 'short' ? -1 : 1); }
  if (c) { long = +c[1] - call.carry; m = {carry: +c[1], ...(o ? {offline: off} : {})}; }
  const good = has(/\b(nail\w*|pure\w*|flush\w*|strip\w*|perfect\w*|money|stuff\w*|dead on|great|crush\w*|beaut\w*|awesome|love (it|that)|yes sir|bang|dart|good (one|shot|ball)|on line|all over it|that'?s the one|excellent|smoked|solid|good)\b/) || straight;
  const meh = has(/\b(okay|ok|not bad|decent|fine|playable|that'?ll play|so ?so|pin high|hole high)\b/);
  if (good && off == null && long == null && !shape) { off = 0; long = 0; shape = 'ok'; }
  else if (good && off == null && long == null) { off = 0; long = 0; }
  else if (off == null && long == null) { if (meh) d = .75; else if (strike) d = 1.6; else if (shape) d = 1.2; else if (has(/\b(miss\w*|bad|terrible|awful|ugly|garbage|brutal)\b/)) d = 1.8; else return null; }
  return {type:'shot', off: d == null ? off ?? 0 : null, long: d == null ? long ?? 0 : null, d, shape, strike, m, said: raw.trim()};
}
