// Weather effects over the studio glass: rain streaks, snow, wind gusts, sun glow, fog, lightning.
export function mountFX(canvas, { reduced = false } = {}) {
  const ctx = canvas.getContext('2d');
  let mode = 'none', parts = [], raf = 0, w = 0, h = 0, dpr = 1, flashT = 0, last = 0;

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(size).observe(canvas);
  size();

  function seed() {
    parts = [];
    const n = { rain: 140, storm: 220, snow: 90, wind: 26, fog: 0, sun: 0, night: 40, none: 0 }[mode] || 0;
    for (let i = 0; i < n; i++) parts.push(spawn(true));
  }
  function spawn(anywhere) {
    const y = anywhere ? Math.random() * h : -10;
    if (mode === 'rain' || mode === 'storm') return { x: Math.random() * (w + 80) - 40, y, v: 9 + Math.random() * 7, l: 10 + Math.random() * 12 };
    if (mode === 'snow') return { x: Math.random() * w, y, v: 0.6 + Math.random() * 1.1, r: 1.2 + Math.random() * 2.4, p: Math.random() * 6 };
    if (mode === 'wind') return { x: anywhere ? Math.random() * w : -120, y: Math.random() * h * 0.8, v: 6 + Math.random() * 6, l: 40 + Math.random() * 80 };
    if (mode === 'night') return { x: Math.random() * w, y: Math.random() * h * 0.45, r: Math.random() * 1.2 + 0.3, p: Math.random() * 6 };
    return {};
  }

  function frame(t) {
    const dt = Math.min(2, (t - last) / 16.7 || 1); last = t;
    ctx.clearRect(0, 0, w, h);
    if (mode === 'sun') {
      const g = ctx.createRadialGradient(w * 0.88, h * 0.02, 0, w * 0.88, h * 0.02, w * 0.75);
      const pulse = 0.22 + Math.sin(t / 1800) * 0.04;
      g.addColorStop(0, `rgba(255,214,120,${pulse + 0.2})`); g.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    if (mode === 'fog') {
      for (let i = 0; i < 3; i++) {
        const x = ((t / (60 + i * 25)) % (w * 2)) - w;
        const g = ctx.createLinearGradient(0, h * (0.2 + i * 0.25), 0, h * (0.5 + i * 0.25));
        g.addColorStop(0, 'rgba(240,242,245,0)'); g.addColorStop(0.5, 'rgba(240,242,245,0.45)'); g.addColorStop(1, 'rgba(240,242,245,0)');
        ctx.fillStyle = g; ctx.fillRect(x, 0, w * 2, h);
      }
    }
    if (mode === 'rain' || mode === 'storm') {
      ctx.strokeStyle = 'rgba(70,110,170,0.45)'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (const p of parts) {
        p.y += p.v * dt; p.x -= p.v * 0.18 * dt;
        if (p.y > h + 20) Object.assign(p, spawn(false));
        ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.l * 0.18, p.y - p.l);
      }
      ctx.stroke();
      if (mode === 'storm') {
        if (flashT <= 0 && Math.random() < 0.004 * dt) flashT = 1;
        if (flashT > 0) { ctx.fillStyle = `rgba(255,255,255,${flashT * 0.55})`; ctx.fillRect(0, 0, w, h); flashT -= 0.06 * dt; }
      }
    }
    if (mode === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (const p of parts) {
        p.y += p.v * dt; p.p += 0.02 * dt; p.x += Math.sin(p.p) * 0.4;
        if (p.y > h + 10) Object.assign(p, spawn(false));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      }
    }
    if (mode === 'wind') {
      ctx.strokeStyle = 'rgba(29,36,51,0.18)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      for (const p of parts) {
        p.x += p.v * dt;
        if (p.x > w + 140) Object.assign(p, spawn(false));
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + p.l / 2, p.y - 6, p.x + p.l, p.y); ctx.stroke();
      }
    }
    if (mode === 'night') {
      for (const p of parts) {
        p.p += 0.03 * dt;
        ctx.fillStyle = `rgba(255,255,255,${0.35 + Math.sin(p.p) * 0.3})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      }
    }
    raf = requestAnimationFrame(frame);
  }

  function set(next) {
    if (next === mode) return;
    mode = next || 'none';
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, w, h);
    canvas.dataset.fx = mode;
    if (mode === 'none') return;
    seed();
    if (reduced) { frame(performance.now()); cancelAnimationFrame(raf); return; }
    raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else if (mode !== 'none' && !reduced) raf = requestAnimationFrame(frame);
  });
  return { set, get mode() { return mode; } };
}
