import test from 'node:test'; import assert from 'node:assert/strict';
import * as E from '../engine.js'; import {parseUtterance as P, digits} from '../parse.js'; import * as L from '../launch.js';
const ctx = {hand:'L', hcp:19, bag:E.defaultBag(), history:[]}, rh = {...ctx, hand:'R'};
const call = {club:'I7', shape:'D', amt:5, traj:'mid', carry:144, level:2}, W = E.windowFor(144,19,2);

test('lefty geometry', () => { assert.equal(E.curveOf(call,'L'), 5); assert.equal(E.curveOf(call,'R'), -5); assert.ok(P('pushed it',call,ctx).off < 0); assert.ok(P('pushed it',call,rh).off > 0); assert.ok(P('pulled it',call,ctx).off > 0); assert.ok(P('hooked it',call,ctx).off > 0); assert.ok(P('sliced it',call,ctx).off < 0); });
test('spoken feedback', () => {
  const r = s => P(s,call,ctx);
  for (const s of ['nailed it','Pured it','flushed that one','striped','right at it','right down the middle','that\'s the one']) { const x = r(s); assert.equal(x.type,'shot',s); assert.equal(x.off,0,s); assert.equal(x.long,0,s); }
  assert.ok(r('pushed left').off < 0); assert.ok(r('pushed right').off > 0); assert.ok(r('a little left').off > -W.lat); assert.ok(r('way right').off > 2*W.lat);
  const s = r('left it short'); assert.equal(s.off,0); assert.ok(s.long < 0);
  assert.equal(r('chunked it').strike,'fat'); assert.equal(r("didn't draw").shape,'none'); assert.ok(r("didn't draw").off < 0); assert.equal(r('over cooked it').shape,'over'); assert.equal(r('double crossed it').shape,'wrong');
  assert.ok(!E.grade(call,r("didn't nail it"),ctx).hit); assert.ok(E.grade(call,r('not bad'),ctx).hit); assert.equal(r('all right').d,.75);
  assert.equal(r('did you see the game last night'),null); assert.equal(r(''),null);
  const n = r('carried one forty eight six left'); assert.equal(n.m.carry,148); assert.equal(n.off,-6); assert.equal(r('10 short').long,-10); assert.equal(r('12 yards right').off,12);
});
test('commands', () => { for (const [s,c] of [['say that again','repeat'],['scratch that','undo'],['skip','skip'],["I'm done",'end'],['harder','harder'],['hold on','pause']]) assert.equal(P(s,call,ctx)?.cmd,c,s); });
test('digits', () => { assert.equal(digits('one forty eight'),'148'); assert.equal(digits('one oh five'),'105'); assert.equal(digits('a hundred and ten'),'110'); assert.equal(digits('two fifteen'),'215'); assert.equal(digits('sixty four'),'64'); assert.equal(digits('six left'),'6 left'); });
test('grading', () => {
  assert.equal(E.grade(call,{off:0,long:0,shape:'ok'},ctx).score,100); assert.ok(E.grade(call,{off:W.lat,long:0},ctx).hit); assert.ok(!E.grade(call,{off:W.lat*1.1,long:0},ctx).hit);
  const m = {carry:146, side:-1.6, offline:1}; const g = E.grade(call,{m},ctx); assert.equal(g.shape,'ok'); assert.ok(g.hit);
  assert.equal(E.grade(call,{m:{carry:146,side:2,offline:-3}},ctx).shape,'wrong'); assert.equal(E.grade(call,{m:{carry:146,side:0,offline:16}},ctx).shape,'over');
});
test('shuffle never repeats a club, spreads shapes, adapts', () => {
  for (let seed = 1; seed < 60; seed++) { const s = E.newSession('shuffle',ctx,{seed,balls:40}); let c, prev; while ((c = E.nextCall(s,ctx))) { assert.notEqual(c.club,prev); prev = c.club; assert.ok(c.amt <= 15); if (c.carry < 75) assert.equal(c.shape,'S'); E.record(s,c,{off:0,long:0,shape:'ok'},ctx); } assert.equal(s.shots.length,40); assert.equal(s.level,5); assert.ok(new Set(s.shots.map(x=>x.call.shape)).size===3); }
  const s = E.newSession('shuffle',ctx,{seed:3}); let c; while ((c = E.nextCall(s,ctx))) E.record(s,c,{off:-60,long:0},ctx); assert.equal(s.level,1);
});
test('weak clubs come up more', () => { const history = []; for (let i=0;i<60;i++) for (const b of ctx.bag.filter(x=>x.on)) history.push({call:{club:b.id,shape:'S',amt:0},hit:b.id!=='I6'}); let n = 0, t = 0; for (let seed=1;seed<80;seed++){ const s=E.newSession('shuffle',{...ctx,history},{seed}); let c; while((c=E.nextCall(s,ctx.bag&&{...ctx,history}))){ t++; if(c.club==='I6')n++; E.record(s,c,{off:0,long:0},ctx);} } assert.ok(n/t > .12, n/t); });
test('every mode terminates', () => { for (const mode of Object.keys(E.MODES)) for (let seed=1;seed<150;seed++) { const s = E.newSession(mode,ctx,{seed}), r = E.mulberry(seed); let c, i = 0; while ((c = E.nextCall(s,ctx)) && i++ < 400) { assert.ok(c.carry >= 30 && c.carry <= 300, mode+c.carry); const w = E.windowFor(c.carry,19,c.level); E.record(s,c,{off:(r()-.5)*4*w.lat,long:(r()-.6)*4*w.dist},ctx); } assert.ok(s.over && i < 400, mode); E.headline(s); if (mode==='course') assert.ok(s.holes.every(h=>h.score>0)); } });
test('undo restores state', () => { for (const mode of Object.keys(E.MODES)) { const s = E.newSession(mode,ctx,{seed:9}); const c = E.nextCall(s,ctx), b = JSON.stringify([s.level,s.lives,s.grid,s.pos,s.hole]); E.record(s,c,{off:0,long:0},ctx); E.nextCall(s,ctx); E.undo(s); assert.equal(JSON.stringify([s.level,s.lives,s.grid,s.pos,s.hole]),b); assert.equal(s.shots.length,0); assert.equal(s.calls.at(-1),c); } });
test('combine is identical each time', () => { const run = seed => { const s=E.newSession('combine',ctx,{seed}); const o=[]; let c; while((c=E.nextCall(s,ctx))){o.push(c.club+c.shape+c.amt);E.record(s,c,{off:0,long:0},ctx);} return o.join(); }; assert.equal(run(1),run(77)); assert.equal(run(1).split(',').length,30); });
const CSV = `Session,Range\n\nShot,Club,Ball Speed (mph),Launch Angle (deg),Side Angle (deg),Back Spin,Side Spin,Total Spin,Carry (yds),Total (yds),Offline (yds),Peak Height (yds),Club Speed (mph),Club Path,Face to Target\n1,7 Iron,110.2,17.1,1.2 L,"6,210",300 R,"6,217",146.3,151,2.1 R,29,82.1,1.1,0.3\n2,Driver,142,12.2,2.0 R,2500,400 L,2532,214,236,12.4 L,30,98,-2,1\nAverage,,126,14,,,,,180,,,,,,\n`;
test('Foresight style CSV', () => { const r = L.parseLaunchCSV(CSV); assert.equal(r.shots.length,2); assert.equal(r.shots[0].spin,6217); assert.equal(r.shots[0].side,-1.2); assert.equal(r.shots[1].offline,-12.4); assert.equal(r.shots[1].club,'D'); assert.equal(r.shots[0].club,'I7');
  const m = L.parseLaunchCSV('Club;Carry;Offline;Ball Speed\n;[m];[m];[mph]\nPW;100;-5;90'); assert.ok(Math.abs(m.shots[0].carry-109.36)<.01); assert.ok(L.parseLaunchCSV('a,b\n1,2').error); });
test('open connect', () => { const o = L.fromOpenConnect({Units:'Yards',BallData:{Speed:120,SpinAxis:0,TotalSpin:7000,HLA:0,VLA:16},ShotDataOptions:{ContainsBallData:true}}); assert.ok(o.est); assert.ok(Math.abs(o.offline)<1); assert.equal(L.fromOpenConnect({ShotDataOptions:{IsHeartBeat:true}}),null); });
test('flight model lands near tour averages', () => { for (const [ball,launch,spin,carry] of [[171,10.4,2545,282],[127,14.1,6204,176],[123,16.1,7124,176],[104,24.2,9304,136]]) { const f = L.flight({ball,launch,spin,side:0,axis:0}); console.log(ball,f.carry,'vs',carry,'peak',f.peak); assert.ok(Math.abs(f.carry-carry)/carry < .09, `${ball}: ${f.carry} vs ${carry}`); } assert.ok(L.flight({ball:130,launch:15,spin:5000,axis:8}).offline > 5); });
test('matching survives warm-ups and drops', () => { const calls = ['I7','D','PW','I5','I9','H4'].map((club,i)=>({call:{club,carry:ctx.bag.find(b=>b.id===club).carry},off:i%2?8:-8,long:0})); const imp = calls.map(c=>({club:c.call.club,carry:c.call.carry+2,offline:c.off})); imp.unshift({club:'SW',carry:70,offline:0},{club:'SW',carry:75,offline:1}); imp.splice(4,1); const p = L.matchShots(calls,imp); assert.equal(p.length,5); for (const [i,j] of p) assert.equal(calls[i].call.club,imp[j].club); });
test('phrases the critic broke', () => {
  const st = {...call, shape:'S', amt:0}, g = (s, c = call) => { const r = P(s,c,ctx); assert.ok(r, 'null: ' + s); return {...r, ...E.grade(c,r,ctx), raw:r}; };
  for (const s of ['no good','that was no good','good miss','not my best','mishit','just missed left','barely missed it right','toed it','skied it','popped it up','thinned it','too much cut','cut it too much','flew the green']) assert.ok(!g(s).hit, s);
  for (const s of ['solid','that was solid','hit it well','got all of it','right where I wanted it','right there','right in the middle','almost perfect','pin high']) assert.ok(g(s).hit, s);
  for (const s of ['dead straight','went straight','stayed straight']) { assert.ok(g(s,st).hit, s); assert.ok(!g(s).hit, s); }
  let r = P('it went 10 left',call,ctx); assert.equal(r.m,null); assert.equal(r.off,-10); assert.equal(r.long,0); r = P('went about 15 right',call,ctx); assert.equal(r.off,15); assert.equal(r.m,null);
  assert.equal(P('went 148',call,ctx).m.carry,148); assert.equal(P('six yards short',call,ctx).long,-6); assert.equal(P('five yards long',call,ctx).long,5); assert.equal(P('ten feet left',call,ctx).off,-3);
  r = P('a long way right',call,ctx); assert.equal(r.long,0); assert.ok(r.off > 2*W.lat); r = P('came over the top',call,ctx); assert.equal(r.strike,null); assert.ok(r.off > 0); assert.ok(P('right at it but short',call,ctx).long < 0);
});
test('carry plus side keeps both', () => { const r = P('carried one forty six left',call,ctx); assert.equal(r.m.carry,146); assert.ok(r.off < 0); assert.equal(P('went 40 left',call,ctx).off,-40); assert.equal(P('went 40 left',call,ctx).m,null); });
