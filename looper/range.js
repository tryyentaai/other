// A small perspective driving range on canvas. x = yards right, y = yards up, z = yards downrange.
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function pathFor(carry, curve, traj = 'mid', off = 0, long = 0){
  const c = Math.max(15, carry + long), peak = (12 + Math.min(carry, 220) * .085) * ({lo:.55, mid:1, hi:1.35}[traj]), start = off - curve, out = [];
  for (let i = 0; i <= 48; i++) { const u = i / 48; out.push([start * u + curve * u * u * (1.35 - .35 * u), peak * 4 * Math.pow(u, 1.18) * (1 - Math.pow(u, 1.18)), c * u]); }
  return out;
}
export class Range {
  constructor(cv, {drag = false} = {}){ this.cv = cv; this.g = cv.getContext('2d'); this.yaw = 0; this.tilt = 0; this.t = 1; this.shots = []; this.top = .42; this.carry = 145; this.win = {lat:12, dist:10}; this.col();
    new ResizeObserver(() => { this.size(); this.draw(); }).observe(cv); this.size();
    if (drag) { let p = null; cv.addEventListener('pointerdown', e => { p = [e.clientX, e.clientY, this.yaw, this.tilt, false]; }); addEventListener('pointermove', e => { if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (!p[4] && Math.abs(dx) < 6) return; p[4] = true; this.yaw = Math.max(-.5, Math.min(.5, p[2] + dx / 420)); this.tilt = Math.max(-.2, Math.min(.6, p[3] + dy / 500)); this.draw(); }); const up = () => { if (!p) return; const m = p[4]; p = null; if (m) this.dragged = Date.now(); }; addEventListener('pointerup', up); addEventListener('pointercancel', up); } }
  col(){ this.c = {bg:css('--bg'), ink:css('--ink'), mut:css('--muted'), go:css('--go'), miss:css('--hot'), sky1:css('--sky1'), sky2:css('--sky2'), g1:css('--turf1'), g2:css('--turf2')}; }
  size(){ const d = Math.min(2, devicePixelRatio || 1), r = this.cv.getBoundingClientRect(); this.w = r.width; this.h = r.height; this.cv.width = Math.max(1, r.width * d); this.cv.height = Math.max(1, r.height * d); this.d = d; }
  set(o){ Object.assign(this, o); this.draw(); }
  cam(){ const far = this.carry; this.eye = [0, 9 + far * (.17 + this.tilt * .9), -(20 + far * .3)]; this.pitch = Math.atan2(this.eye[1] * .8, far * 1.3 + 20); this.lx = 2.1; this.f = Math.min(this.w * 1.7, this.h * 1.9); this.hy = this.h * this.top; }
  p([x,y,z]){ x *= this.lx; const c = Math.cos(this.yaw), s = Math.sin(this.yaw), pz = this.carry * .6, dx = x * c - (z - pz) * s, dz = x * s + (z - pz) * c + pz - this.eye[2], dy = y - this.eye[1], cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), zz = dz * cp - dy * sp, yy = dy * cp + dz * sp; if (zz < 2) return null; const k = this.f / zz; return [this.w / 2 + dx * k, this.hy - yy * k + this.h * .12, k]; }
  line(pts, close){ const g = this.g; let on = false; g.beginPath(); for (const q of pts) { const a = this.p(q); if (!a) { on = false; continue; } on ? g.lineTo(a[0], a[1]) : g.moveTo(a[0], a[1]); on = true; } if (close) g.closePath(); }
  ring(z, rx, rz, x = 0){ const o = []; for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; o.push([x + Math.cos(a) * rx, 0, z + Math.sin(a) * rz]); } return o; }
  draw(){
    const g = this.g, {w, h, c} = this; if (w < 2) return; this.cam(); g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, w, h);
    const hz = this.p([0, 0, 4000])?.[1] ?? h * .3; let s = g.createLinearGradient(0, 0, 0, hz); s.addColorStop(0, c.bg); s.addColorStop(.55, c.sky1); s.addColorStop(1, c.sky2); g.fillStyle = s; g.fillRect(0, 0, w, hz + 1);
    // treeline
    g.fillStyle = c.bg; g.beginPath(); g.moveTo(0, hz + 1); for (let i = 0; i <= 60; i++) { const x = i / 60 * w, n = i + this.yaw * 60; g.lineTo(x, hz - 5 - 5 * Math.abs(Math.sin(n * 1.7)) - 4 * Math.abs(Math.sin(n * .63 + 1))); } g.lineTo(w, hz + 1); g.fill();
    s = g.createLinearGradient(0, hz, 0, h); s.addColorStop(0, c.g1); s.addColorStop(1, c.g2); g.fillStyle = s; g.fillRect(0, hz, w, h - hz);
    const far = this.carry * 1.7; g.globalAlpha = .05; g.fillStyle = c.ink; for (let i = -7; i < 7; i += 2) { this.line([[i*6, 0, -8], [i*6 + 6, 0, -8], [i*6 + 6, 0, far * 3], [i*6, 0, far * 3]], true); g.fill(); } g.globalAlpha = 1;
    g.lineWidth = 1; g.font = '600 10px "IBM Plex Mono",monospace'; g.textAlign = 'left';
    let ly = 1e9; for (let z = 50; z <= Math.min(300, far); z += 50) { const a = []; for (let i = -14; i <= 14; i++) { const t = i / 14 * .3; a.push([Math.sin(t) * z, 0, Math.cos(t) * z]); } this.line(a); g.strokeStyle = c.ink; g.globalAlpha = .2; g.stroke(); g.globalAlpha = .75; const q = this.p([Math.sin(.1) * z + 3, 0, Math.cos(.1) * z]); if (q && q[0] < w - 24 && ly - q[1] > 14 && Math.abs(z - this.carry) > 9) { g.fillStyle = c.mut; g.fillText(z, q[0], q[1] - 3); ly = q[1]; } } g.globalAlpha = 1;
    // target window
    this.line(this.ring(this.carry, this.win.lat, this.win.dist), true); g.fillStyle = c.go; g.globalAlpha = .16; g.fill(); g.globalAlpha = .9; g.strokeStyle = c.go; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
    for (const o of this.shots.slice(-14)) { if (o.off == null) continue; const q = this.p([o.off, 0, this.carry + o.long]); if (!q) continue; g.fillStyle = o.hit ? c.go : c.miss; g.globalAlpha = .55; g.beginPath(); g.ellipse(q[0], q[1], 3, 2, 0, 0, 7); g.fill(); } g.globalAlpha = 1;
    const a = this.p([0,0,this.carry]), b = this.p([0,this.carry * .07 + 3,this.carry]); if (a && b) { g.strokeStyle = c.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); g.stroke(); const fh = (a[1]-b[1]) * .34; g.fillStyle = c.miss; g.beginPath(); g.moveTo(b[0],b[1]); g.lineTo(b[0]+fh*1.6,b[1]+fh/2); g.lineTo(b[0],b[1]+fh); g.fill(); }
    if (this.ghost) this.trace(this.ghost, this.t, c.go, !!this.result); if (this.result) this.trace(this.result, this.rt ?? 1, this.resultHit ? c.go : c.miss, false);
    const o = this.p([0,0,0]); if (o) { g.fillStyle = c.ink; g.beginPath(); g.arc(o[0], o[1], 3.5, 0, 7); g.fill(); }
  }
  trace(path, t, color, faint){
    const g = this.g, n = Math.max(1, Math.floor((path.length - 1) * t)), pts = path.slice(0, n + 1); if (t < 1 && path[n+1]) { const f = (path.length - 1) * t - n; pts.push(path[n].map((v,i) => v + (path[n+1][i] - v) * f)); }
    this.line(pts.map(q => [q[0], 0, q[2]])); g.strokeStyle = '#000'; g.globalAlpha = .3; g.lineWidth = 2; g.stroke();
    this.line(pts); g.strokeStyle = color; g.lineJoin = g.lineCap = 'round';
    if (faint) { g.globalAlpha = .45; g.setLineDash([3,6]); g.lineWidth = 2; g.stroke(); g.setLineDash([]); } else { g.globalAlpha = .18; g.lineWidth = 11; g.stroke(); g.globalAlpha = .35; g.lineWidth = 6; g.stroke(); g.globalAlpha = 1; g.lineWidth = 2.6; g.stroke(); const q = this.p(pts.at(-1)); if (q) { g.fillStyle = '#fff'; g.beginPath(); g.arc(q[0], q[1], 3.6, 0, 7); g.fill(); } }
    g.globalAlpha = 1;
  }
}
