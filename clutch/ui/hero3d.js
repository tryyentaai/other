// Live 3D hero: the user's real wallet as a fan of procedural card meshes (Three.js),
// breathing, drag-to-rotate with inertia, device tilt, scroll-driven un-fan.
// CSS-3D fan renders instantly (no layout shift) and stays as the fallback when WebGL is
// unavailable or motion is reduced. three.js is lazy-loaded after first paint.
import { cardArt, paintCardFace, artOf } from './cardart.js';
import { spatial, level, onMotionChange } from './motion.js';
import { esc } from './dom.js';

const MAX = 5;
let threePromise = null;
const loadThree = () => (threePromise ||= import('../vendor/three/three.module.js'));

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

let orientationAsked = false;
async function askOrientation() {
  if (orientationAsked) return;
  orientationAsked = true;
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') {
    try { await D.requestPermission(); } catch { /* denied — drag still works */ }
  }
}

/**
 * mountHero(container, { entries:[{card,item}], onCardTap(cardId), label })
 * returns { setEntries, setProgress, destroy }
 */
export function mountHero(container, { entries = [], onCardTap, label = 'Your cards' } = {}) {
  container.classList.add('hero3d');
  container.innerHTML = `<div class="hero-css" aria-hidden="true"></div><canvas class="hero-gl" aria-hidden="true"></canvas>
    <p class="sr-only">${esc(label)}</p>`;
  const cssLayer = container.querySelector('.hero-css');
  const canvas = container.querySelector('.hero-gl');
  let list = entries.slice(0, MAX);
  let progress = 0;
  let gl = null;           // three.js state once built
  let destroyed = false;

  // ── CSS fallback fan ──────────────────────────────────
  function renderCss() {
    const n = list.length;
    cssLayer.innerHTML = list.map(({ card, item }, i) => {
      const t = i - (n - 1) / 2;
      return `<div class="hero-css-card" style="--t:${t};--i:${i};--abs:${Math.abs(t)}" data-card="${esc(card.id)}">${cardArt(card, { item, size: 'lg', label: false })}</div>`;
    }).join('');
  }
  renderCss();
  cssLayer.addEventListener('click', e => {
    const c = e.target.closest('[data-card]');
    if (c) onCardTap?.(c.dataset.card);
  });
  // CSS drag tilt
  let cssDrag = null;
  cssLayer.addEventListener('pointerdown', e => { cssDrag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('pointerup', () => { if (cssDrag) { cssDrag = null; container.style.setProperty('--dragx', '0deg'); container.style.setProperty('--dragy', '0deg'); } });
  cssLayer.addEventListener('pointermove', e => {
    if (!cssDrag || level() === 'off') return;
    container.style.setProperty('--dragy', `${Math.max(-25, Math.min(25, (e.clientX - cssDrag.x) * 0.2))}deg`);
    container.style.setProperty('--dragx', `${Math.max(-15, Math.min(15, -(e.clientY - cssDrag.y) * 0.12))}deg`);
  });

  const useGL = () => spatial() && webglAvailable();
  function syncMode() {
    const on = !!gl && spatial();
    container.classList.toggle('is-gl', on);
    if (on) gl.start(); else gl?.stop();
  }

  // lazy-build WebGL after first paint
  const build = () => {
    if (destroyed || gl || !useGL()) return;
    Promise.all([loadThree(), document.fonts?.ready]).then(([THREE]) => {
      if (destroyed || gl) return;
      try { gl = buildGL(THREE, canvas, container, () => list, () => progress, onCardTap); }
      catch (err) { console.warn('[clutch] 3D hero unavailable, using CSS fallback', err); gl = null; return; }
      syncMode();
    }).catch(err => console.warn('[clutch] three.js failed to load', err));
  };
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 200));
  requestAnimationFrame(() => idle(build, { timeout: 1200 }));

  const offMotion = onMotionChange(() => { if (!gl) build(); else syncMode(); });

  container.addEventListener('pointerup', () => { if (spatial()) askOrientation(); }, { once: true });

  return {
    setEntries(next) {
      list = next.slice(0, MAX);
      renderCss();
      gl?.rebuild();
    },
    setProgress(p) {
      progress = Math.max(0, Math.min(1, p));
      container.style.setProperty('--p', progress.toFixed(3));
    },
    destroy() { destroyed = true; offMotion(); gl?.dispose(); container.innerHTML = ''; },
  };
}

// ── WebGL implementation ─────────────────────────────────
const VERT = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vViewPos; varying float vNz;
void main(){
  vUv = uv; vNz = normal.z;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */`
uniform sampler2D map; uniform float uFinish; uniform float uTime; uniform vec3 uLight; uniform vec3 uEdge; uniform float uSweep;
varying vec2 vUv; varying vec3 vN; varying vec3 vViewPos; varying float vNz;
float hash(float n){ return fract(sin(n) * 43758.5453123); }
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(-vViewPos);
  vec3 L = normalize(uLight - vViewPos);
  vec3 base;
  if (vNz > 0.6) base = texture2D(map, vUv).rgb;
  else if (vNz < -0.6) {
    base = uEdge * 0.85;
    if (vUv.y > 0.70 && vUv.y < 0.84) base = vec3(0.05, 0.045, 0.04);
  } else base = uEdge * 0.6;
  bool metal = uFinish > 0.5 && uFinish < 1.5;
  bool gloss = uFinish > 1.5;
  float ndl = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);
  float shin = gloss ? 120.0 : (metal ? 26.0 : 7.0);
  float amt = gloss ? 0.65 : (metal ? 0.38 : 0.07);
  float spec = pow(max(dot(N, H), 0.0), shin) * amt;
  if (metal) {
    float n = hash(floor(vUv.y * 700.0));
    base *= 0.988 + n * 0.024;
    spec *= 0.8 + n * 0.4;
  }
  float s = vUv.x * 0.85 + vUv.y * 0.55 - (0.7 + N.x * 2.4 + N.y * 1.2 + uSweep);
  float band = exp(-s * s * (gloss ? 90.0 : 30.0)) * (gloss ? 0.28 : (metal ? 0.16 : 0.035));
  vec3 col = base * (0.78 + 0.22 * ndl) + vec3(1.0, 0.95, 0.86) * (spec + band);
  gl_FragColor = vec4(col, 1.0);
}`;

function hexToVec(THREE, hex) {
  const h = String(hex || '#333').replace('#', '');
  const v = h.length === 3 ? h.split('').map(x => x + x).join('') : h.padEnd(6, '0');
  return new THREE.Vector3(parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255);
}

function buildGL(THREE, canvas, container, getList, getProgress, onCardTap) {
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 100);
  camera.position.set(0, 0.15, 10.5);

  const W = 3.37, H = 2.125, R = 0.13;
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2 + R, -H / 2);
  shape.lineTo(W / 2 - R, -H / 2); shape.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + R);
  shape.lineTo(W / 2, H / 2 - R); shape.quadraticCurveTo(W / 2, H / 2, W / 2 - R, H / 2);
  shape.lineTo(-W / 2 + R, H / 2); shape.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - R);
  shape.lineTo(-W / 2, -H / 2 + R); shape.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + R, -H / 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + W / 2) / W, (pos.getY(i) + H / 2) / H);
  uv.needsUpdate = true;
  geo.computeVertexNormals();

  const root = new THREE.Group();
  scene.add(root);
  const light = new THREE.Vector3(-3, 4, 6);
  const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;
  let cards = [];  // { pivot, mesh, mat, tex, id }

  function makeCard({ card, item }) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 646;
    paintCardFace(cv.getContext('2d'), card, 1024, 646, { item });
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    const a = artOf(card);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        map: { value: tex }, uFinish: { value: a.finish === 'metal' ? 1 : a.finish === 'gloss' ? 2 : 0 },
        uTime: { value: 0 }, uLight: { value: light }, uEdge: { value: hexToVec(THREE, a.to) }, uSweep: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 1.55;
    mesh.userData.id = card.id;
    const pivot = new THREE.Group();
    pivot.position.y = -1.55;
    pivot.add(mesh);
    root.add(pivot);
    return { pivot, mesh, mat, tex, id: card.id };
  }
  function rebuild() {
    cards.forEach(c => { root.remove(c.pivot); c.mat.dispose(); c.tex.dispose(); });
    cards = getList().map(makeCard);
  }
  rebuild();

  // size
  function resize() {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    // keep the fan fully in frame on narrow screens
    const fitW = 7.6;
    const visW = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    root.scale.setScalar(Math.min(1, visW / fitW));
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // interaction: drag with inertia, device tilt
  const st = { rotY: 0, rotX: 0, vY: 0, vX: 0, dragging: false, lastX: 0, lastY: 0, downX: 0, downY: 0, moved: false, tiltX: 0, tiltY: 0, tgtTiltX: 0, tgtTiltY: 0 };
  const onDown = e => {
    st.dragging = true; st.moved = false;
    st.lastX = st.downX = e.clientX; st.lastY = st.downY = e.clientY;
    st.vX = st.vY = 0;
  };
  const onMove = e => {
    if (!st.dragging) return;
    const dx = e.clientX - st.lastX, dy = e.clientY - st.lastY;
    st.lastX = e.clientX; st.lastY = e.clientY;
    if (Math.abs(e.clientX - st.downX) + Math.abs(e.clientY - st.downY) > 6) st.moved = true;
    st.vY = dx * 0.006; st.vX = dy * 0.004;
    st.rotY += st.vY; st.rotX += st.vX;
  };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const onUp = e => {
    if (!st.dragging) return;
    st.dragging = false;
    if (!st.moved && onCardTap) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(cards.map(c => c.mesh))[0];
      if (hit) onCardTap(hit.object.userData.id);
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', () => { st.dragging = false; });
  const onOrient = e => {
    if (e.gamma == null) return;
    st.tgtTiltY = THREE.MathUtils.clamp(e.gamma / 45, -1, 1) * 0.35;
    st.tgtTiltX = THREE.MathUtils.clamp((e.beta - 45) / 45, -1, 1) * 0.22;
  };
  window.addEventListener('deviceorientation', onOrient);

  // render loop, paused offscreen / hidden
  let raf = 0, running = false, visible = true, t0 = performance.now();
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; loopCtl(); });
  io.observe(container);
  const onVis = () => loopCtl();
  document.addEventListener('visibilitychange', onVis);
  function loopCtl() {
    const want = running && visible && !document.hidden;
    if (want && !raf) { t0 = performance.now() - (t0 ? 0 : 0); raf = requestAnimationFrame(frame); }
    if (!want && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  const clock = { t: 0, last: performance.now() };
  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - clock.last) / 1000);
    clock.last = now; clock.t += dt;
    const t = clock.t;
    const p = getProgress();
    const ease = p * p * (3 - 2 * p);
    // inertia + spring back to rest
    if (!st.dragging) {
      st.rotY += st.vY; st.rotX += st.vX;
      st.vY *= 0.92; st.vX *= 0.9;
      st.rotY += (0 - st.rotY) * 0.045;
      st.rotX += (0 - st.rotX) * 0.06;
    }
    st.rotY = THREE.MathUtils.clamp(st.rotY, -1.1, 1.1);
    st.rotX = THREE.MathUtils.clamp(st.rotX, -0.5, 0.5);
    st.tiltX += (st.tgtTiltX - st.tiltX) * 0.08;
    st.tiltY += (st.tgtTiltY - st.tiltY) * 0.08;
    const n = cards.length;
    const breathe = 1 + Math.sin(t * 0.9) * 0.06;
    const spread = (n > 3 ? 0.17 : 0.22) * breathe * (1 - ease);
    cards.forEach((c, i) => {
      const k = i - (n - 1) / 2;
      c.pivot.rotation.z = -k * spread;
      c.pivot.position.x = k * 0.42 * (1 - ease);
      c.pivot.position.z = i * 0.06 * (1 - ease * 0.7);
      c.mesh.position.y = 1.55 + Math.sin(t * 1.1 + i * 0.9) * 0.03 * (1 - ease) - ease * i * 0.06;
      c.mat.uniforms.uTime.value = t;
      c.mat.uniforms.uSweep.value = Math.sin(t * 0.35 + i) * 0.15 + st.rotY * 0.8;
    });
    root.rotation.y = st.rotY + st.tiltY + Math.sin(t * 0.4) * 0.06 * (1 - ease);
    root.rotation.x = st.rotX + st.tiltX - 0.08 + ease * 0.85;
    root.position.y = -0.3 + ease * 1.1;
    renderer.render(scene, camera);
    if (running && visible && !document.hidden) raf = requestAnimationFrame(frame);
  }

  return {
    start() { running = true; clock.last = performance.now(); loopCtl(); },
    stop() { running = false; loopCtl(); },
    rebuild() { rebuild(); },
    dispose() {
      running = false; loopCtl();
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('deviceorientation', onOrient);
      cards.forEach(c => { c.mat.dispose(); c.tex.dispose(); });
      geo.dispose(); renderer.dispose();
    },
  };
}
