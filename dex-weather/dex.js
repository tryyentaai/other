// dex.js — Dex Gale, the Dex Weather weatherman.
// Original character (inline SVG + JS animation, no dependencies, no external assets).
// API: see SPEC.md → mountDex(container) / dexIconSVG()

const NS = 'http://www.w3.org/2000/svg';
let COUNT = 0;

// ---------- palette ----------
const SKIN = '#e9b48d', SKIN_SH = '#d39570', SKIN_DK = '#b8785a', LIP = '#c97e6a';
const HAIR = '#3b2416', HAIR_HI = '#70492f', HAIR_DK = '#24140b';
const BEARD = '#4b2d1d', PANTS = '#272c38', PANTS_HI = '#353b4a', INK = '#1d2433';
const RED = '#c9383f', NAVY = '#2a3570', TAPE = '#3e8ede', HILITE = '#f3ef6b';

// ---------- geometry ----------
const VB_W = 300, VB_H = 430;
const U_LEN = 52, F_LEN = 52;                 // upper arm, forearm (to fist centre)
const SH_P = { x: 201, y: 207 };              // pointing-arm shoulder (viewer's right)
const SH_H = { x: 99, y: 207 };               // phone-arm shoulder (viewer's left)
const NECK = { x: 150, y: 196 };
const HIPS = { x: 150, y: 292 };
const EYE_L = { x: 135, y: 127 }, EYE_R = { x: 165, y: 127 }, ERX = 8.6, ERY = 6.6;

const MOODS = {
  //        lidL  lidR  browY(L,R)  browRot(L,R)   mouth
  chill:     { lid: [0.44, 0.44], by: [2, 2],   br: [-1, 1],   mouth: 'closed' },
  pleased:   { lid: [0.24, 0.24], by: [-3, -3], br: [-3, 3],   mouth: 'smile' },
  serious:   { lid: [0.30, 0.30], by: [2.5, 2.5], br: [11, -11], mouth: 'flat' },
  smirk:     { lid: [0.50, 0.40], by: [1.5, -5], br: [0, -7],  mouth: 'smirk' },
  concerned: { lid: [0.20, 0.20], by: [-2, -2], br: [-12, 12], mouth: 'frown' },
  sleepy:    { lid: [0.70, 0.70], by: [3.5, 3.5], br: [-5, 5], mouth: 'closed' },
};

// arm angles: [shoulder, elbow] in degrees; local arm points along +x (phone arm is mirrored)
const POSES = {
  sit:   { stand: 0, bodyY: 0,   bodyRot: 0,  headRot: 3,  p: [84, -66], h: [70, 60], lift: 0 },
  lean:  { stand: 0, bodyY: 2,   bodyRot: -3, headRot: -6, p: [48, 44], h: [72, 58], lift: 0 },
  stand: { stand: 1, bodyY: -36, bodyRot: 0,  headRot: 2,  p: [80, 16], h: [80, 16], lift: 0 },
  point: { stand: null, bodyY: null, bodyRot: 0, headRot: 0, p: [-35, -8], h: [70, 60], lift: 0 },
  shrug: { stand: null, bodyY: null, bodyRot: 0, headRot: 6, p: [58, -98], h: [58, -98], lift: -7 },
};

// ---------- helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
const f = (n) => Math.round(n * 100) / 100;

// two-link IK in arm-local space (unmirrored). Returns [shoulderDeg, elbowDeg], elbow-down solution.
function ik(tx, ty) {
  let d = Math.hypot(tx, ty);
  d = clamp(d, Math.abs(U_LEN - F_LEN) + 0.5, U_LEN + F_LEN - 0.5);
  const base = Math.atan2(ty, tx);
  const alpha = Math.acos(clamp((U_LEN * U_LEN + d * d - F_LEN * F_LEN) / (2 * U_LEN * d), -1, 1));
  const inner = Math.acos(clamp((U_LEN * U_LEN + F_LEN * F_LEN - d * d) / (2 * U_LEN * F_LEN), -1, 1));
  const sols = [[base + alpha, -(Math.PI - inner)], [base - alpha, Math.PI - inner]];
  const elbowY = (s) => Math.sin(s[0]) * U_LEN;
  const s = elbowY(sols[0]) >= elbowY(sols[1]) ? sols[0] : sols[1];
  return [deg(s[0]), deg(s[1])];
}
function fk(sh, a, b, mirror, lift = 0) {
  const ex = U_LEN * Math.cos(rad(a)), ey = U_LEN * Math.sin(rad(a));
  const hx = ex + F_LEN * Math.cos(rad(a + b)), hy = ey + F_LEN * Math.sin(rad(a + b));
  return { x: sh.x + (mirror ? -hx : hx), y: sh.y + lift + hy };
}

function lashGeom(e, lid) {
  const y = e.y - ERY + 1.62 * ERY * lid;
  const dy = (y - e.y) / ERY;
  const w = Math.max(ERX * Math.sqrt(Math.max(0, 1 - dy * dy)), ERX * 0.72) + 1.4;
  const c = 3.6 - 5.6 * lid;
  return { y, d: `M${f(e.x - w)},${f(y)} Q${e.x},${f(y - c)} ${f(e.x + w)},${f(y)}` };
}

// ---------- markup ----------
function defsMarkup(u) {
  const star = (cx, cy, r1, r2) => {
    let p = '';
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? r2 : r1, a = -Math.PI / 2 + i * Math.PI / 5;
      p += `${i ? 'L' : 'M'}${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`;
    }
    return p + 'Z';
  };
  return `
  <pattern id="plaid${u}" width="26" height="26" patternUnits="userSpaceOnUse">
    <rect width="26" height="26" fill="${RED}"/>
    <rect width="10" height="26" fill="${NAVY}" opacity=".5"/>
    <rect width="26" height="10" fill="${NAVY}" opacity=".5"/>
    <rect x="17" width="2.2" height="26" fill="#86a7ea" opacity=".75"/>
    <rect y="17" width="26" height="2.2" fill="#86a7ea" opacity=".75"/>
    <rect x="4.5" width="1" height="26" fill="#fff" opacity=".4"/>
    <rect y="4.5" width="26" height="1" fill="#fff" opacity=".4"/>
  </pattern>
  <pattern id="mesh${u}" width="5" height="5" patternUnits="userSpaceOnUse">
    <rect width="5" height="5" fill="#5d636c"/>
    <path d="M0,0L5,5M5,0L0,5" stroke="#7a818b" stroke-width=".7"/>
  </pattern>
  <pattern id="sea${u}" width="44" height="44" patternUnits="userSpaceOnUse">
    <rect width="44" height="44" fill="#f4f2ed"/>
    <path d="${star(10, 10, 6, 2.6)}" fill="#9ea4ab"/>
    <path d="M30,30 l0,-10 M30,24 l-4,-4 M30,22 l5,-5 M30,27 l4,-2" stroke="#a7adb4" stroke-width="1.4" stroke-linecap="round" fill="none"/>
    <path d="M30,6 q-5,0 -6,6 q6,1 12,0 q-1,-6 -6,-6z M30,6 l0,6 M27,7 l-2,5 M33,7 l2,5" fill="#c3c7cc" stroke="#9ea4ab" stroke-width=".7"/>
    <path d="M6,33 q4,-4 8,0 q4,-4 8,0 q-4,3 -8,0 q-4,3 -8,0z" fill="#8e949b"/>
    <path d="${star(39, 40, 3.5, 1.5)}" fill="#b9bec3"/>
  </pattern>
  <pattern id="stub${u}" width="3.4" height="3.4" patternUnits="userSpaceOnUse">
    <circle cx="1" cy="1.2" r=".55" fill="${HAIR_DK}" opacity=".55"/>
    <circle cx="2.6" cy="2.8" r=".45" fill="${HAIR_DK}" opacity=".45"/>
  </pattern>
  <clipPath id="eyeL${u}"><ellipse cx="${EYE_L.x}" cy="${EYE_L.y}" rx="${ERX}" ry="${ERY}"/></clipPath>
  <clipPath id="eyeR${u}"><ellipse cx="${EYE_R.x}" cy="${EYE_R.y}" rx="${ERX}" ry="${ERY}"/></clipPath>
  <clipPath id="canopy${u}"><path d="M-92,0 C-86,-40 -46,-52 0,-52 C46,-52 86,-40 92,0 Q69,-11 46,0 Q23,-11 0,0 Q-23,-11 -46,0 Q-69,-11 -92,0Z"/></clipPath>
  <linearGradient id="shade${u}" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/>
  </linearGradient>
  <radialGradient id="glassShine${u}" cx=".3" cy=".25" r=".9">
    <stop offset="0" stop-color="#5b6b86"/><stop offset=".45" stop-color="#1a1d24"/><stop offset="1" stop-color="#0c0d10"/>
  </radialGradient>`;
}

function eyeMarkup(u, e, side, lid) {
  const lg = lashGeom(e, lid);
  return `
  <g class="dx-eye" data-side="${side}">
    <path d="M${e.x - 10},${e.y - 9.5} Q${e.x},${e.y - 14} ${e.x + 10},${e.y - 9.5}" stroke="${SKIN_DK}" stroke-width="1.3" fill="none" stroke-linecap="round" opacity=".55"/>
    <g class="dx-white" clip-path="url(#eye${side}${u})">
      <ellipse cx="${e.x}" cy="${e.y}" rx="${ERX}" ry="${ERY}" fill="#fbf8f3"/>
      <g class="dx-iris">
        <circle cx="${e.x}" cy="${e.y + 0.5}" r="4.9" fill="#4a2f1d"/>
        <circle cx="${e.x}" cy="${e.y + 0.5}" r="2.5" fill="#120a06"/>
        <circle cx="${e.x + 1.7}" cy="${e.y - 1.2}" r="1.25" fill="#fff"/>
      </g>
      <rect class="dx-lid" x="${e.x - 11}" y="${e.y - ERY - 2}" width="22" height="${f(lg.y - (e.y - ERY - 2))}" fill="${SKIN}"/>
    </g>
    <path class="dx-lash" d="${lg.d}" stroke="#3a2418" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M${e.x - 7},${e.y + 9} Q${e.x},${e.y + 11.5} ${e.x + 7},${e.y + 9}" stroke="${SKIN_DK}" stroke-width="1" fill="none" stroke-linecap="round" opacity=".45"/>
  </g>`;
}

function headMarkup(u, { live = true } = {}) {
  const curls = [[112, 96, 13], [117, 80, 14], [129, 68, 15], [145, 61, 15.5], [162, 61, 15], [177, 68, 14.5],
    [189, 81, 13], [194, 97, 11.5], [105, 110, 9], [197, 111, 9], [136, 76, 12], [156, 73, 12],
    [172, 80, 11], [123, 88, 10], [184, 92, 9]];
  const fringe = [[127, 92, 8.5], [141, 88, 8.5], [156, 89, 9], [170, 93, 8], [148, 96, 5.5], [118, 99, 6]];
  const hiCurls = [
    'M114,84 a6,6 0 1 1 9,4', 'M131,64 a6,6 0 1 1 9,3', 'M150,57 a6,6 0 1 1 9,4', 'M170,63 a6,6 0 1 1 8,5',
    'M185,78 a5,5 0 1 1 7,5', 'M122,98 a5,5 0 1 1 8,1', 'M139,85 a5,5 0 1 1 8,3', 'M156,86 a5,5 0 1 1 8,4',
    'M107,107 a4,4 0 1 1 6,2', 'M191,104 a4,4 0 1 1 6,3', 'M160,70 a4,4 0 1 1 6,2'];
  const dkCurls = ['M120,92 a5,5 0 1 0 8,-3', 'M136,74 a5,5 0 1 0 8,-2', 'M165,76 a5,5 0 1 0 7,-3',
    'M178,88 a5,5 0 1 0 7,-2', 'M146,96 a4,4 0 1 0 7,-1', 'M110,116 a4,4 0 1 0 5,-3', 'M188,118 a4,4 0 1 0 5,-3'];
  const circ = (a, fill) => a.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`).join('');
  const strokes = (a, c, w) => a.map(d => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`).join('');
  const lid = MOODS.chill.lid[0];
  return `
  <g class="dx-head">
    <!-- back hair -->
    <path d="M105,142 C96,118 97,88 115,70 C127,56 143,50 158,51 C179,52 197,64 203,86 C208,107 203,128 195,143 C192,124 188,108 182,100 L118,100 C112,108 108,124 105,142Z" fill="${HAIR}"/>
    <!-- ears -->
    <g><ellipse cx="111" cy="134" rx="6.5" ry="10" fill="${SKIN_SH}"/><path d="M112,128 q-4,5 0,11" stroke="${SKIN_DK}" stroke-width="1.4" fill="none"/></g>
    <g><ellipse cx="189" cy="134" rx="6.5" ry="10" fill="${SKIN_SH}"/><path d="M188,128 q4,5 0,11" stroke="${SKIN_DK}" stroke-width="1.4" fill="none"/></g>
    <!-- face -->
    <path d="M112,118 C112,92 128,80 150,80 C172,80 188,92 188,118 L187,140 C185,163 168,179 150,179 C132,179 115,163 113,140Z" fill="${SKIN}"/>
    <path d="M182,104 C188,118 188,140 184,154 C180,150 182,128 176,110Z" fill="${SKIN_SH}" opacity=".5"/>
    <ellipse cx="127" cy="146" rx="8" ry="5" fill="#e48f78" opacity=".22"/>
    <ellipse cx="173" cy="146" rx="8" ry="5" fill="#e48f78" opacity=".22"/>
    <!-- beard -->
    <g class="dx-beard">
      <path d="M111,128 C110,150 118,172 132,182 C140,189 160,189 168,182 C182,172 190,150 189,128 C186,142 180,151 171,152 C164,150 157,149 150,149 C143,149 136,150 129,152 C120,151 114,142 111,128Z" fill="${BEARD}" opacity=".9"/>
      <path d="M111,128 C110,150 118,172 132,182 C140,189 160,189 168,182 C182,172 190,150 189,128 C186,142 180,151 171,152 C164,150 157,149 150,149 C143,149 136,150 129,152 C120,151 114,142 111,128Z" fill="url(#stub${u})"/>
      <path d="M113,134 C116,142 122,147 129,149" stroke="${HAIR_DK}" stroke-width="1" opacity=".35" fill="none"/>
      <path d="M187,134 C184,142 178,147 171,149" stroke="${HAIR_DK}" stroke-width="1" opacity=".35" fill="none"/>
      <ellipse cx="150" cy="161.5" rx="9.5" ry="3.6" fill="#d9937c" opacity=".7"/>
      <path d="M133,157 C139,149 146,150 150,152.5 C154,150 161,149 167,157 C161,155 155,155.5 150,156.5 C145,155.5 139,155 133,157Z" fill="${HAIR_DK}" opacity=".92"/>
      <path d="M144,170 q6,3 12,0" stroke="${HAIR_DK}" stroke-width="1.4" fill="none" opacity=".5"/>
    </g>
    <!-- nose -->
    <path d="M151,126 C151,135 148,141 145,145 C148,149 154,149 157,146" stroke="${SKIN_DK}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="149" cy="140" rx="5" ry="6" fill="${SKIN_SH}" opacity=".35"/>
    <!-- mouth shapes -->
    <g class="dx-mouth">
      <path data-m="closed" d="M141,160.5 Q150,162.5 159.5,159" stroke="#4a1f18" stroke-width="2.7" fill="none" stroke-linecap="round"/>
      <path data-m="smirk" d="M141,161.5 Q152,163 160.5,155.5" stroke="#4a1f18" stroke-width="2.7" fill="none" stroke-linecap="round"/>
      <path data-m="smile" d="M139,157.5 Q150,169 161,157.5" stroke="#4a1f18" stroke-width="2.8" fill="none" stroke-linecap="round"/>
      <path data-m="flat" d="M142,160.5 L158,160.5" stroke="#4a1f18" stroke-width="2.7" fill="none" stroke-linecap="round"/>
      <path data-m="frown" d="M141.5,163.5 Q150,156.5 158.5,163.5" stroke="#4a1f18" stroke-width="2.7" fill="none" stroke-linecap="round"/>
      <ellipse data-m="small" cx="150" cy="160.5" rx="5" ry="3" fill="#5a2320"/>
      <g data-m="open"><path d="M141,157.5 Q150,155.5 159,157.5 Q157.5,168 150,169 Q142.5,168 141,157.5Z" fill="#5a2320"/><path d="M143,158 Q150,157 157,158 L156.5,160.5 Q150,161.5 143.5,160.5Z" fill="#f6f1ea"/><ellipse cx="150" cy="166" rx="4.6" ry="2.3" fill="#c25a55"/></g>
      <ellipse data-m="O" cx="150" cy="161" rx="4.2" ry="5.2" fill="#5a2320"/>
    </g>
    <!-- eyes -->
    ${eyeMarkup(u, EYE_L, 'L', lid)}
    ${eyeMarkup(u, EYE_R, 'R', lid)}
    <!-- brows -->
    <path class="dx-brow" data-side="L" d="M124,113 C129,109.5 137,109 146,111" stroke="${HAIR}" stroke-width="4.6" fill="none" stroke-linecap="round" transform="translate(0,2)"/>
    <path class="dx-brow" data-side="R" d="M154,111 C163,109 171,109.5 176,113" stroke="${HAIR}" stroke-width="4.6" fill="none" stroke-linecap="round" transform="translate(0,2)"/>
    <!-- front hair -->
    <g class="dx-hairtop dx-hide-beanie">${circ(curls, HAIR)}${strokes(dkCurls.slice(0, 5), HAIR_DK, 1.8)}${strokes(hiCurls.slice(0, 8), HAIR_HI, 1.9)}</g>
    <g class="dx-fringe">${circ(fringe, HAIR)}${strokes(['M122,98 a5,5 0 1 1 8,1', 'M139,92 a5,5 0 1 1 8,3', 'M155,93 a5,5 0 1 1 8,4'], HAIR_HI, 1.7)}${strokes(['M146,96 a4,4 0 1 0 7,-1'], HAIR_DK, 1.5)}</g>
    <g class="dx-sides">
      <circle cx="105" cy="122" r="7.5" fill="${HAIR}"/><circle cx="195" cy="124" r="7.5" fill="${HAIR}"/>
      <circle cx="104" cy="133" r="5" fill="${HAIR}"/><circle cx="196" cy="135" r="5" fill="${HAIR}"/>
      ${strokes(['M101,112 a4,4 0 1 1 6,1', 'M193,108 a4,4 0 1 1 6,2'], HAIR_HI, 1.6)}
    </g>
    ${live ? accHeadMarkup(u) : ''}
  </g>`;
}

function accHeadMarkup(u) {
  return `
    <g class="dx-acc" data-acc="beanie">
      <path d="M97,108 C95,72 120,46 150,45 C180,46 207,72 205,108Z" fill="#d9a23a"/>
      <path d="M115,66 L117,104 M131,54 L132,104 M150,49 L150,104 M169,54 L168,104 M185,66 L183,104" stroke="#b9841f" stroke-width="2" opacity=".55"/>
      <rect x="94" y="94" width="112" height="19" rx="9" fill="#c38d27"/>
      <path d="M106,97 v13 M114,96 v15 M122,96 v15 M130,96 v15 M138,96 v15 M146,96 v15 M154,96 v15 M162,96 v15 M170,96 v15 M178,96 v15 M186,96 v15 M194,97 v13" stroke="#a87518" stroke-width="1.6"/>
      <circle cx="150" cy="42" r="12" fill="${NAVY}"/><circle cx="146" cy="38" r="4" fill="#3b4a92"/>
    </g>
    <g class="dx-acc" data-acc="sunglasses">
      <path d="M113,118 L187,118" stroke="#121317" stroke-width="3"/>
      <path d="M118,117 L148,117 L146,131 C145,136 141,138 135,138 C126,138 121,135 119,129Z" fill="url(#glassShine${u})" stroke="#121317" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M152,117 L182,117 L181,129 C179,135 174,138 165,138 C159,138 155,136 154,131Z" fill="url(#glassShine${u})" stroke="#121317" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M123,121 l7,0 M157,121 l7,0" stroke="#fff" stroke-width="1.6" opacity=".55" stroke-linecap="round"/>
      <path d="M113,118 L108,122 M187,118 L192,122" stroke="#121317" stroke-width="2.6" stroke-linecap="round"/>
    </g>
    <g class="dx-acc" data-acc="fan"><path d="M193,100 c0,0 -4,6 -4,8.5 a4,4 0 0 0 8,0 c0,-2.5 -4,-8.5 -4,-8.5z" fill="#8fd0f2" stroke="#4aa3d6" stroke-width="1"/></g>`;
}

function torsoMarkup(u) {
  return `
    <g class="dx-acc" data-acc="raincoat"><path d="M114,200 C112,178 188,178 186,200 C176,192 124,192 114,200Z" fill="#dca91d"/></g>
    <rect x="136" y="166" width="28" height="36" fill="${SKIN_SH}"/>
    <path d="M136,182 C142,190 158,190 164,182 L164,196 L136,196Z" fill="${SKIN_DK}" opacity=".35"/>
    <path d="M90,214 C92,202 108,196 132,192 L168,192 C192,196 208,202 210,214 L216,288 C214,297 196,301 150,301 C104,301 86,297 84,288Z" fill="url(#plaid${u})"/>
    <path d="M90,214 C92,202 108,196 132,192 L168,192 C192,196 208,202 210,214 L216,288 C214,297 196,301 150,301 C104,301 86,297 84,288Z" fill="url(#shade${u})"/>
    <path d="M90,214 L84,288 C88,292 96,294 104,296 L100,230Z" fill="#000" opacity=".14"/>
    <path d="M210,214 L216,288 C212,292 204,294 196,296 L200,230Z" fill="#000" opacity=".14"/>
    <path d="M136,192 L150,232 L164,192Z" fill="${SKIN}"/>
    <path d="M140,194 L150,222 L160,194 Q150,200 140,194Z" fill="${SKIN_SH}" opacity=".55"/>
    <path d="M147,208 q2,2 0,4 M153,210 q-2,2 0,4 M150,216 q2,2 0,4" stroke="${HAIR}" stroke-width=".9" fill="none" opacity=".55"/>
    <path d="M150,232 L150,299" stroke="#7e2129" stroke-width="1.6"/>
    <g fill="#f1ede5" stroke="#b8b2a6" stroke-width=".6"><circle cx="153.5" cy="246" r="2.3"/><circle cx="153.5" cy="262" r="2.3"/><circle cx="153.5" cy="278" r="2.3"/><circle cx="153.5" cy="293" r="2.3"/></g>
    <g><rect x="114" y="232" width="22" height="20" rx="2" fill="url(#plaid${u})" stroke="#7e2129" stroke-width="1"/><path d="M113,231 h24 l-2,8 h-20z" fill="url(#plaid${u})" stroke="#7e2129" stroke-width="1"/><circle cx="125" cy="236" r="1.6" fill="#f1ede5"/></g>
    <g><rect x="164" y="232" width="22" height="20" rx="2" fill="url(#plaid${u})" stroke="#7e2129" stroke-width="1"/><path d="M163,231 h24 l-2,8 h-20z" fill="url(#plaid${u})" stroke="#7e2129" stroke-width="1"/><circle cx="175" cy="236" r="1.6" fill="#f1ede5"/></g>
    <path d="M133,189 L121,205 L144,228 L139,197Z" fill="url(#plaid${u})" stroke="#6d1c24" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M167,189 L179,205 L156,228 L161,197Z" fill="url(#plaid${u})" stroke="#6d1c24" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M112,276 q10,4 20,1 M170,278 q10,3 20,-2" stroke="#000" stroke-width="1" opacity=".18" fill="none"/>
    <g class="dx-acc" data-acc="raincoat">
      <path d="M88,214 C90,200 108,194 129,189 L139,193 L146,301 C118,301 96,298 82,290Z" fill="#f4c430" stroke="#c99a12" stroke-width="1.4"/>
      <path d="M212,214 C210,200 192,194 171,189 L161,193 L154,301 C182,301 204,298 218,290Z" fill="#f4c430" stroke="#c99a12" stroke-width="1.4"/>
      <path d="M129,189 L120,204 L141,222 L139,193Z M171,189 L180,204 L159,222 L161,193Z" fill="#e3b11e"/>
      <path d="M92,226 L88,288 M208,226 L212,288 M110,262 h26 M164,262 h26" stroke="#c99a12" stroke-width="1.6" fill="none"/>
      <g fill="#c99a12"><circle cx="157" cy="238" r="2"/><circle cx="157" cy="256" r="2"/><circle cx="157" cy="274" r="2"/></g>
      <path d="M88,214 C90,200 108,194 129,189 L139,193 L146,301 C118,301 96,298 82,290Z" fill="url(#shade${u})"/>
    </g>
    <g class="dx-acc" data-acc="scarf">
      <path d="M128,186 C136,198 164,198 172,186 C176,192 176,200 170,206 C160,212 140,212 130,206 C124,200 124,192 128,186Z" fill="${TAPE}"/>
      <path d="M131,192 C140,201 160,201 169,192" stroke="#fff" stroke-width="2.4" fill="none" opacity=".85"/>
      <path d="M133,202 C131,222 133,242 136,258 L152,258 C150,240 150,222 152,206Z" fill="${TAPE}"/>
      <path d="M134,226 h17 M135,240 h17" stroke="#fff" stroke-width="2.6" opacity=".85"/>
      <path d="M137,258 v6 M141,258 v6 M145,258 v6 M149,258 v6" stroke="${TAPE}" stroke-width="1.6" stroke-linecap="round"/>
    </g>`;
}

function armMarkup(u, kind) {
  const marker = kind === 'point' ? `
        <g class="dx-marker">
          <rect x="38" y="-3.8" width="42" height="7.6" rx="2.4" fill="#f6f5ef" stroke="#c7c4b8" stroke-width=".8"/>
          <rect x="38" y="-3.8" width="8" height="7.6" rx="2" fill="${TAPE}"/>
          <path d="M80,-3.4 L87,-1 L87,1 L80,3.4Z" fill="${NAVY}"/>
          <rect x="62" y="-3.8" width="2" height="7.6" fill="${TAPE}" opacity=".7"/>
        </g>` : '';
  return `
  <g class="dx-arm" data-arm="${kind}">
    <g class="dx-upper">
      <path d="M-6,-14.5 C10,-15.5 40,-12.5 55,-10.5 L55,10.5 C40,12.5 10,15.5 -6,14.5Z" fill="url(#plaid${u})"/>
      <circle cx="0" cy="0" r="14.5" fill="url(#plaid${u})"/>
      <path d="M-4,10 C14,13 38,11 54,9" stroke="#000" stroke-width="5" opacity=".12" fill="none"/>
      <g class="dx-acc" data-acc="raincoat"><circle cx="0" cy="0" r="15" fill="#f4c430"/><path d="M-7,-15 C10,-16 40,-13 56,-11 L56,11 C40,13 10,16 -7,15" fill="#f4c430" stroke="#c99a12" stroke-width="1.4"/><path d="M-4,10 C14,13 38,11 54,9" stroke="#c99a12" stroke-width="2" fill="none"/></g>
      <g class="dx-fore">
        <path d="M6,-9.8 C22,-9.2 36,-7.8 46,-7.2 L46,7.2 C36,7.8 22,9.2 6,9.8Z" fill="${SKIN}"/>
        <path d="M8,5 C22,7 34,6.5 46,5.5 L46,7.2 C36,7.8 22,9.2 6,9.8Z" fill="${SKIN_SH}" opacity=".6"/>
        <path d="M16,-3 l3,-1 M24,-4 l3,-1 M30,-2 l3,-1 M21,1 l3,-1" stroke="${HAIR}" stroke-width=".8" opacity=".35"/>
        <rect class="dx-cuff" x="-5" y="-12.5" width="15" height="25" rx="5.5" fill="url(#plaid${u})"/>
        <path class="dx-cuff" d="M-1,-12 v24 M5,-12 v24" stroke="${NAVY}" stroke-width="1.3" opacity=".6"/>
        <g class="dx-acc" data-acc="raincoat"><path d="M-6,-13 C20,-12.5 38,-10.5 46,-10 L46,10 C38,10.5 20,12.5 -6,13Z" fill="#f4c430" stroke="#c99a12" stroke-width="1.4"/><rect x="38" y="-10.5" width="8" height="21" rx="2" fill="#e3b11e"/></g>
        ${marker}
        <g class="dx-fist">
          <ellipse cx="52" cy="0" rx="10.5" ry="9.8" fill="${SKIN}"/>
          <path d="M57,-7 C61,-4 61,4 57,7" stroke="${SKIN_DK}" stroke-width="1.2" fill="none" opacity=".7"/>
          <path d="M54,-9 q3,3 0,6 M55,-2 q3,2 0,5" stroke="${SKIN_DK}" stroke-width="1" fill="none" opacity=".6"/>
          <path d="M44,-6 C48,-11 56,-11 58,-7 C54,-6 49,-5 46,-2Z" fill="${SKIN_SH}"/>
        </g>
      </g>
    </g>
  </g>`;
}

function propsMarkup(u) {
  return `
  <g class="dx-prop" data-prop="phone">
    <g transform="rotate(-14)">
      <rect x="-7.5" y="-26" width="15" height="27" rx="3" fill="#191b21"/>
      <rect x="-5.8" y="-24" width="11.6" height="21" rx="1.6" fill="#33557e"/>
      <path d="M-4,-21 h7 M-4,-18 h5" stroke="#9cc4f0" stroke-width="1.1" opacity=".7"/>
    </g>
  </g>
  <g class="dx-prop" data-prop="umbrella">
    <path class="dx-shaft" d="M0,14 L0,-196" stroke="#2b2f38" stroke-width="2.6"/>
    <path d="M0,14 q0,9 -8,9 q-7,0 -7,-6" stroke="#6b3b22" stroke-width="4.5" fill="none" stroke-linecap="round"/>
    <g transform="translate(0,-194)">
      <g clip-path="url(#canopy${u})">
        <rect x="-95" y="-56" width="190" height="60" fill="${TAPE}"/>
        <path d="M-46,4 L0,-55 L-12,4Z M46,4 L0,-55 L12,4Z" fill="#f4f6fb"/>
        <path d="M-92,4 L0,-55 L-70,4Z M92,4 L0,-55 L70,4Z" fill="#f4f6fb" opacity=".0"/>
        <path d="M-95,-4 C-60,-36 60,-36 95,-4" stroke="#fff" stroke-width="0" fill="none"/>
      </g>
      <path d="M-92,0 C-86,-40 -46,-52 0,-52 C46,-52 86,-40 92,0 Q69,-11 46,0 Q23,-11 0,0 Q-23,-11 -46,0 Q-69,-11 -92,0Z" fill="none" stroke="#2a6fb6" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M0,-52 L-46,0 M0,-52 L46,0 M0,-52 L0,0 M0,-52 L-92,0 M0,-52 L92,0" stroke="#2a6fb6" stroke-width="1" opacity=".6"/>
      <path d="M0,-52 L0,-60" stroke="#2b2f38" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  </g>
  <g class="dx-prop" data-prop="fan">
    <rect x="-3.5" y="-24" width="7" height="26" rx="3" fill="#9fd8c9" stroke="#6fb3a2" stroke-width="1"/>
    <circle cx="0" cy="-36" r="14" fill="#e9f7f2" opacity=".55" stroke="#6fb3a2" stroke-width="1.6"/>
    <g class="dx-blades" transform="translate(0,-36)">
      <ellipse cx="0" cy="-6" rx="3.6" ry="6.5" fill="#f2a9b8"/><ellipse cx="0" cy="6" rx="3.6" ry="6.5" fill="#f2a9b8"/>
      <ellipse cx="-6" cy="0" rx="6.5" ry="3.6" fill="#f7c3cd"/><ellipse cx="6" cy="0" rx="6.5" ry="3.6" fill="#f7c3cd"/>
      <circle r="2.4" fill="#6fb3a2"/>
    </g>
  </g>
  <g class="dx-prop" data-prop="cup">
    <path d="M-8.5,-26 L8.5,-26 L6.5,2 L-6.5,2Z" fill="#fbfaf6" stroke="#cfcac0" stroke-width=".8"/>
    <path d="M-7.6,-15 L7.6,-15 L7,-7 L-7,-7Z" fill="${TAPE}"/>
    <rect x="-9.5" y="-30" width="19" height="5" rx="2" fill="#e7e3da" stroke="#cfcac0" stroke-width=".8"/>
  </g>`;
}

function chairBackMarkup(u) {
  return `
    <path d="M80,160 C80,142 96,134 116,134 L184,134 C204,134 220,142 220,160 L222,300 L78,300Z" fill="#2f333a"/><path d="M84,160 C84,146 98,138 116,138 L184,138 C202,138 216,146 216,160 L218,300 L82,300Z" fill="url(#mesh${u})"/>
    <path d="M84,160 C84,146 98,138 116,138 L184,138 C202,138 216,146 216,160 L216,170 L84,170Z" fill="#3f444b"/>
    <path d="M82,166 C82,150 98,142 116,142 L184,142 C202,142 218,150 218,166 L220,236 C190,246 110,246 80,236Z" fill="url(#sea${u})" stroke="#d8d4cb" stroke-width="1"/>
    <path d="M80,236 C110,246 190,246 220,236 L220,240 C190,250 110,250 80,240Z" fill="#cbc6bc"/>`;
}

function chairBaseMarkup() {
  const legs = [[66, 398], [110, 404], [190, 404], [234, 398], [150, 392]];
  return `
    <ellipse cx="150" cy="417" rx="116" ry="9" fill="#000" opacity=".12"/>
    <rect x="144" y="300" width="12" height="80" rx="3" fill="#8a9099"/>
    <rect x="141" y="352" width="18" height="30" rx="4" fill="#33373e"/>
    ${legs.map(([x, y]) => `<path d="M150,382 L${x},${y}" stroke="#2c3036" stroke-width="7" stroke-linecap="round"/>`).join('')}
    <g class="dx-wheels">${legs.map(([x, y]) => `<g transform="translate(${x},${y + 8})"><circle r="8" fill="#1c1f24"/><g class="dx-spoke"><path d="M-5,0 L5,0" stroke="#5a6069" stroke-width="2"/></g><circle r="2" fill="#5a6069"/></g>`).join('')}</g>`;
}

function seatMarkup() {
  return `
    <path d="M74,286 C74,278 90,276 150,276 C210,276 226,278 226,286 L224,304 C210,310 90,310 76,304Z" fill="#4a4f57"/>
    <path d="M76,300 C90,306 210,306 224,300 L224,304 C210,310 90,310 76,304Z" fill="#2f333a"/>
    <path d="M70,306 L70,272 M230,306 L230,272" stroke="#2c3036" stroke-width="7" stroke-linecap="round"/>
    <rect x="52" y="262" width="38" height="12" rx="6" fill="#2c3036"/>
    <rect x="210" y="262" width="38" height="12" rx="6" fill="#2c3036"/>`;
}

function legsMarkup() {
  return `
    <g class="dx-legs">
      <path class="dx-thighL" stroke="${PANTS}" stroke-width="34" stroke-linecap="round" fill="none"/>
      <path class="dx-thighR" stroke="${PANTS}" stroke-width="34" stroke-linecap="round" fill="none"/>
      <path class="dx-shinL" stroke="${PANTS}" stroke-width="27" stroke-linecap="round" fill="none"/>
      <path class="dx-shinR" stroke="${PANTS}" stroke-width="27" stroke-linecap="round" fill="none"/>
      <path class="dx-creaseL" stroke="${PANTS_HI}" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path class="dx-creaseR" stroke="${PANTS_HI}" stroke-width="2" fill="none" stroke-linecap="round"/>
      <ellipse class="dx-kneeL" rx="11" ry="7" fill="${PANTS_HI}" opacity=".7"/>
      <ellipse class="dx-kneeR" rx="11" ry="7" fill="${PANTS_HI}" opacity=".7"/>
      <g class="dx-shoeL"><path d="M-17,4 C-17,-7 17,-7 17,4 L18,9 C18,13 -18,13 -18,9Z" fill="#1d2027"/><path d="M-18,8.5 L18,8.5 L18,10 C18,13 -18,13 -18,10Z" fill="#ece8e0"/><path d="M-8,-2 l16,0" stroke="#444a55" stroke-width="1.4"/></g>
      <g class="dx-shoeR"><path d="M-17,4 C-17,-7 17,-7 17,4 L18,9 C18,13 -18,13 -18,9Z" fill="#1d2027"/><path d="M-18,8.5 L18,8.5 L18,10 C18,13 -18,13 -18,10Z" fill="#ece8e0"/><path d="M-8,-2 l16,0" stroke="#444a55" stroke-width="1.4"/></g>
    </g>`;
}

const STYLE = `
.dx-acc{transition:opacity .32s ease}
.dx-prop{transition:opacity .25s ease}
@media (prefers-reduced-motion: reduce){.dx-acc,.dx-prop{transition:none}}`;

function fullMarkup(u) {
  return `<svg xmlns="${NS}" viewBox="0 0 ${VB_W} ${VB_H}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="Dex Gale, your weatherman" style="width:100%;height:100%;display:block;overflow:visible">
  <style>${STYLE}</style>
  <defs>${defsMarkup(u)}</defs>
  <g class="dx-rig">
    ${chairBaseMarkup()}
    <g class="dx-chairback">${chairBackMarkup(u)}</g>
    ${seatMarkup()}
    ${legsMarkup()}
    <g class="dx-body">
      ${torsoMarkup(u)}
      <g class="dx-headwrap">${headMarkup(u)}</g>
      <g class="dx-props-back">${propsMarkup(u)}</g>
      <g class="dx-sh-h">${armMarkup(u, 'phone')}</g>
      <g class="dx-sh-p">${armMarkup(u, 'point')}</g>
    </g>
  </g>
</svg>`;
}

// ---------- public: icon ----------
export function dexIconSVG() {
  const u = 'icon';
  return `<svg xmlns="${NS}" viewBox="0 0 512 512" width="512" height="512">
  <defs>${defsMarkup(u)}<clipPath id="iconclip"><rect width="512" height="512" rx="112"/></clipPath></defs>
  <g clip-path="url(#iconclip)">
    <rect width="512" height="512" fill="${TAPE}"/>
    <path d="M0,0 H512 V512 H0Z" fill="url(#shade${u})" opacity=".6"/>
    <path d="M30,176 C110,128 220,104 360,98 L364,146 C232,150 128,170 44,224Z" fill="${HILITE}" opacity=".95"/>
    <g transform="translate(256,246) scale(2.45) translate(-150,-130)">
      <rect x="136" y="166" width="28" height="36" fill="${SKIN_SH}"/>
      <path d="M90,214 C92,202 108,196 132,192 L168,192 C192,196 208,202 210,214 L216,288 L84,288Z" fill="url(#plaid${u})"/>
      <path d="M136,192 L150,232 L164,192Z" fill="${SKIN}"/>
      <path d="M133,189 L121,205 L144,228 L139,197Z" fill="url(#plaid${u})" stroke="#6d1c24" stroke-width="1.2"/>
      <path d="M167,189 L179,205 L156,228 L161,197Z" fill="url(#plaid${u})" stroke="#6d1c24" stroke-width="1.2"/>
      <g class="icon-m">${headMarkup(u, { live: false })}</g>
    </g>
    <style>.icon-m [data-m]{display:none}.icon-m [data-m="closed"]{display:inline}</style>
  </g>
</svg>`;
}

// ---------- public: mount ----------
export function mountDex(container) {
  const u = `dx${++COUNT}`;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const el = document.createElement('div');
  el.className = 'dex';
  el.style.cssText = 'position:absolute;bottom:0;left:28%;width:var(--dex-w,min(46%,260px));aspect-ratio:300/430;transform:translateX(-50%);';
  el.innerHTML = fullMarkup(u);
  container.appendChild(el);
  const svg = el.querySelector('svg');
  const q = (s) => svg.querySelector(s), qa = (s) => [...svg.querySelectorAll(s)];

  const R = {
    rig: q('.dx-rig'), body: q('.dx-body'), head: q('.dx-headwrap'),
    shP: q('.dx-sh-p'), shH: q('.dx-sh-h'),
    upP: q('.dx-sh-p .dx-upper'), foP: q('.dx-sh-p .dx-fore'),
    upH: q('.dx-sh-h .dx-upper'), foH: q('.dx-sh-h .dx-fore'),
    irisL: q('.dx-eye[data-side="L"] .dx-iris'), irisR: q('.dx-eye[data-side="R"] .dx-iris'),
    lidL: q('.dx-eye[data-side="L"] .dx-lid'), lidR: q('.dx-eye[data-side="R"] .dx-lid'),
    lashL: q('.dx-eye[data-side="L"] .dx-lash'), lashR: q('.dx-eye[data-side="R"] .dx-lash'),
    whiteL: q('.dx-eye[data-side="L"] .dx-white'), whiteR: q('.dx-eye[data-side="R"] .dx-white'),
    browL: q('.dx-brow[data-side="L"]'), browR: q('.dx-brow[data-side="R"]'),
    mouths: qa('.dx-mouth [data-m]'),
    legs: {
      thighL: q('.dx-thighL'), thighR: q('.dx-thighR'), shinL: q('.dx-shinL'), shinR: q('.dx-shinR'),
      creaseL: q('.dx-creaseL'), creaseR: q('.dx-creaseR'), kneeL: q('.dx-kneeL'), kneeR: q('.dx-kneeR'),
      shoeL: q('.dx-shoeL'), shoeR: q('.dx-shoeR'),
    },
    props: { phone: q('[data-prop="phone"]'), umbrella: q('[data-prop="umbrella"]'), fan: q('[data-prop="fan"]'), cup: q('[data-prop="cup"]') },
    blades: q('.dx-blades'), spokes: qa('.dx-spoke'), cuffs: qa('.dx-cuff'), hairTop: q('.dx-hairtop'),
  };
  const setT = (node, t) => node && node.setAttribute('transform', t);

  // ----- state -----
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let reduced = mq.matches;
  const onMQ = (e) => { reduced = e.matches; };
  mq.addEventListener && mq.addEventListener('change', onMQ);

  let pose = 'sit', mood = 'chill', standing = 0;
  const outfit = { sunglasses: false, umbrella: false, beanie: false, scarf: false, fan: false, raincoat: false };
  let talking = false, talkShape = 'closed', mouthOverride = null, sipping = false;
  let pointTarget = null;            // {x,y} client coords
  let idleGlance = { x: 0, y: 0 };
  const extra = {};                  // additive offsets from react()

  const T = {                        // targets
    stand: 0, bodyY: 0, bodyRot: 0, headRot: 3, headY: 0, lift: 0,
    pS: 70, pE: 60, hS: 70, hE: 60,
    lidL: .44, lidR: .44, byL: 2, byR: 2, brL: -1, brR: 1, eyeX: 0, eyeY: 0, tilt: 0,
  };
  const C = { ...T };               // current
  const SPEED = { lidL: .07, lidR: .07, eyeX: .06, eyeY: .06, tilt: .12, stand: .1, bodyY: .1 };

  function applyMood() {
    const m = MOODS[mood];
    T.lidL = m.lid[0]; T.lidR = m.lid[1];
    T.byL = m.by[0]; T.byR = m.by[1]; T.brL = m.br[0]; T.brR = m.br[1];
  }
  function applyPose() {
    const p = POSES[pose];
    if (p.stand !== null) standing = p.stand;
    T.stand = standing;
    T.bodyY = p.bodyY !== null ? p.bodyY : (standing ? -36 : 0);
    T.bodyRot = p.bodyRot; T.headRot = p.headRot; T.lift = p.lift;
    [T.pS, T.pE] = p.p;
    [T.hS, T.hE] = p.h;
    if (pose === 'point' && standing) { T.hS = 80; T.hE = 16; }
  }

  // ----- render -----
  function legGeom(s) {
    const L = {
      hip: [lerp(130, 134, s), lerp(292, 258, s)], knee: [lerp(118, 131, s), lerp(324, 332, s)], ankle: [lerp(121, 130, s), lerp(392, 397, s)],
    };
    const Rr = {
      hip: [300 - L.hip[0], L.hip[1]], knee: [300 - L.knee[0], L.knee[1]], ankle: [300 - L.ankle[0], L.ankle[1]],
    };
    return { L, R: Rr };
  }
  function renderLegs(s) {
    const g = legGeom(s), Lg = R.legs;
    for (const side of ['L', 'R']) {
      const p = g[side];
      Lg['thigh' + side].setAttribute('d', `M${f(p.hip[0])},${f(p.hip[1])} L${f(p.knee[0])},${f(p.knee[1])}`);
      Lg['shin' + side].setAttribute('d', `M${f(p.knee[0])},${f(p.knee[1])} L${f(p.ankle[0])},${f(p.ankle[1] - 4)}`);
      const dir = side === 'L' ? 1 : -1;
      Lg['crease' + side].setAttribute('d', `M${f(p.knee[0] + dir * 2)},${f(p.knee[1] + 10)} L${f(p.ankle[0] + dir * 1.5)},${f(p.ankle[1] - 10)}`);
      Lg['knee' + side].setAttribute('cx', f(p.knee[0])); Lg['knee' + side].setAttribute('cy', f(p.knee[1] - 4));
      Lg['knee' + side].setAttribute('opacity', f(0.7 * (1 - s)));
      setT(Lg['shoe' + side], `translate(${f(p.ankle[0])},${f(p.ankle[1] + 2)})`);
    }
  }

  let last = performance.now(), t0 = last, raf = 0, blinkAt = last + 2000, blinkStart = -1, nextGlance = last + 3500;
  let wheelAngle = 0, fanAngle = 0, pointAngle = 0;
  const v = (k) => T[k] + (extra[k] || 0);

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000;
    // easing toward targets
    for (const k in T) {
      const tau = reduced ? 0 : (SPEED[k] ?? 0.085);
      const target = v(k);
      C[k] = tau === 0 ? target : C[k] + (target - C[k]) * (1 - Math.exp(-dt / tau));
    }
    // idle: blink & glance
    if (now >= blinkAt) { blinkStart = now; blinkAt = now + 3000 + Math.random() * 3000; if (Math.random() < .18) blinkAt = now + 260; }
    let blink = 0;
    if (blinkStart >= 0) {
      const b = now - blinkStart;
      blink = b < 70 ? b / 70 : b < 100 ? 1 : b < 200 ? 1 - (b - 100) / 100 : 0;
      if (b >= 200) blinkStart = -1;
    }
    if (!pointTarget && now >= nextGlance) {
      const roll = Math.random();
      idleGlance = roll < .45 ? { x: 0, y: 0 } : { x: (Math.random() * 2 - 1) * 2.6, y: (Math.random() * 2 - 1) * 1.0 };
      nextGlance = now + 1800 + Math.random() * 4500;
    }

    // pointing: aim at target (uses the left arm when the target is on Dex's other side)
    let leftPoint = false;
    if (pointTarget && pose === 'point') {
      try {
        const m = R.body.getScreenCTM();
        if (m) {
          const pt = svg.createSVGPoint(); pt.x = pointTarget.x; pt.y = pointTarget.y;
          const lp = pt.matrixTransform(m.inverse());
          const handsBusy = outfit.umbrella || outfit.fan || sipping;
          leftPoint = lp.x < NECK.x - 8 && !handsBusy;
          const sh = leftPoint ? SH_H : SH_P;
          const dx = (lp.x - sh.x) * (leftPoint ? -1 : 1), dy = lp.y - (sh.y + C.lift);
          let a = deg(Math.atan2(dy, dx));
          if (a > 150) a -= 360;
          a = clamp(a, -102, 32);
          const rest = standing ? POSES.stand : POSES.sit;
          if (leftPoint) { [T.pS, T.pE] = rest.p; }
          else { T.pS = a; T.pE = -6; }
          pointAngle = a;
          const side = leftPoint ? -1 : 1;
          T.headRot = side * clamp((a + 60) / 9, -6, 7);
          T.eyeX = side * clamp(Math.cos(rad(a)) * 3.2, -3, 3); T.eyeY = clamp(Math.sin(rad(a)) * 1.6, -1.6, 1.2);
        }
      } catch (e) { /* layout not ready */ }
    } else {
      T.eyeX = idleGlance.x; T.eyeY = idleGlance.y;
    }

    // phone-arm overrides for props
    let hTarget = null;
    if (sipping) hTarget = { x: 141, y: 186 };
    else if (outfit.umbrella) hTarget = { x: 114, y: 236 };
    else if (outfit.fan) hTarget = { x: 123, y: 182 };
    if (hTarget) { const [a, b] = ik(-(hTarget.x - SH_H.x), hTarget.y - (SH_H.y + T.lift)); T.hS = a; T.hE = b; }
    else if (leftPoint) { T.hS = pointAngle; T.hE = -6; }
    else { const p = POSES[pose]; [T.hS, T.hE] = (pose === 'point' && standing) ? [80, 16] : p.h; }

    // breathing & sway
    const breath = reduced ? 0 : Math.sin(t * 2 * Math.PI / 4.2) * 0.9;
    const sway = reduced ? 0 : Math.sin(t * 2 * Math.PI / 7.3) * 0.7;

    renderLegs(C.stand);
    setT(R.rig, `rotate(${f(C.tilt)} 150 410)`);
    setT(R.body, `translate(0,${f(C.bodyY + breath * 0.6)}) rotate(${f(C.bodyRot + sway)} ${HIPS.x} ${HIPS.y})`);
    setT(R.head, `translate(0,${f(C.headY - breath * 0.25)}) rotate(${f(C.headRot)} ${NECK.x} ${NECK.y})`);
    const lift = C.lift - breath * 0.5;
    setT(R.shP, `translate(${SH_P.x},${f(SH_P.y + lift)})`);
    setT(R.upP, `rotate(${f(C.pS)})`); setT(R.foP, `translate(${U_LEN},0) rotate(${f(C.pE)})`);
    setT(R.shH, `translate(${SH_H.x},${f(SH_H.y + lift)}) scale(-1,1)`);
    setT(R.upH, `rotate(${f(C.hS)})`); setT(R.foH, `translate(${U_LEN},0) rotate(${f(C.hE)})`);

    // eyes
    const lidL = Math.max(C.lidL, blink), lidR = Math.max(C.lidR, blink);
    for (const [e, lid, lidEl, lash, iris, white] of [[EYE_L, lidL, R.lidL, R.lashL, R.irisL, R.whiteL], [EYE_R, lidR, R.lidR, R.lashR, R.irisR, R.whiteR]]) {
      const g = lashGeom(e, lid);
      lidEl.setAttribute('height', f(Math.max(0, g.y - (e.y - ERY - 2))));
      lash.setAttribute('d', g.d);
      white.setAttribute('opacity', lid > 0.94 ? 0 : 1);
      setT(iris, `translate(${f(C.eyeX)},${f(C.eyeY + lid * 1.2)})`);
    }
    setT(R.browL, `translate(0,${f(C.byL)}) rotate(${f(C.brL)} 135 111)`);
    setT(R.browR, `translate(0,${f(C.byR)}) rotate(${f(C.brR)} 165 111)`);

    // mouth
    const shape = mouthOverride || (talking ? talkShape : MOODS[mood].mouth);
    for (const m of R.mouths) m.style.display = m.dataset.m === shape ? '' : 'none';

    // props in phone hand (body space)
    const hand = fk(SH_H, C.hS, C.hE, true, lift);
    const showUmb = outfit.umbrella && !sipping, showFan = outfit.fan && !outfit.umbrella && !sipping;
    const showPhone = !outfit.umbrella && !outfit.fan && !sipping;
    R.props.umbrella.style.opacity = showUmb ? 1 : 0;
    R.props.fan.style.opacity = showFan ? 1 : 0;
    R.props.phone.style.opacity = showPhone ? 1 : 0;
    R.props.cup.style.opacity = sipping ? 1 : 0;
    setT(R.props.phone, `translate(${f(hand.x + 1)},${f(hand.y - 2)})`);
    setT(R.props.umbrella, `translate(${f(hand.x)},${f(hand.y)})`);
    setT(R.props.fan, `translate(${f(hand.x + 1)},${f(hand.y - 4)}) rotate(14)`);
    setT(R.props.cup, `translate(${f(hand.x + 3)},${f(hand.y - 4)}) rotate(-8)`);
    if (showFan && !reduced) { fanAngle = (fanAngle + dt * 1400) % 360; }
    setT(R.blades, `translate(0,-36) rotate(${f(fanAngle)})`);

    raf = requestAnimationFrame(frame);
  }

  function setAccVisibility() {
    for (const n of svg.querySelectorAll('.dx-acc')) n.style.opacity = outfit[n.dataset.acc] ? 1 : 0;
    R.hairTop.style.opacity = outfit.beanie ? 0 : 1;
    for (const c of R.cuffs) c.style.opacity = outfit.raincoat ? 0 : 1;
  }

  // ----- talking -----
  let talkTimer = 0;
  const TALK_SEQ = ['small', 'open', 'closed', 'open', 'small', 'O', 'open', 'small', 'closed'];
  let talkIdx = 0;
  function talkStep() {
    talkIdx = (talkIdx + 1 + (Math.random() < .25 ? 1 : 0)) % TALK_SEQ.length;
    talkShape = TALK_SEQ[talkIdx];
    talkTimer = setTimeout(talkStep, 110 + Math.random() * 55 + (talkShape === 'closed' ? 30 : 0));
  }

  // ----- react sequences -----
  const sleep = (ms) => new Promise(r => setTimeout(r, reduced ? Math.min(ms, 60) : ms));
  async function seq(steps, total) {
    let elapsed = 0;
    for (const [at, fn] of steps) { await sleep(at - elapsed); elapsed = at; fn(); }
    await sleep(total - elapsed);
  }
  const clearExtra = () => { for (const k in extra) delete extra[k]; };

  const api = {
    el,
    setPose(p) {
      if (!POSES[p]) return;
      pose = p;
      if (p !== 'point') pointTarget = null;
      applyPose();
    },
    setMood(m) { if (!MOODS[m]) return; mood = m; applyMood(); },
    setOutfit(o = {}) {
      for (const k of Object.keys(outfit)) outfit[k] = !!o[k];
      setAccVisibility();
    },
    setTalking(on) {
      if (on && !talking) { talking = true; talkStep(); }
      else if (!on && talking) { talking = false; clearTimeout(talkTimer); talkShape = 'closed'; }
    },
    pointAt(x, y) {
      pointTarget = { x, y };
      if (pose !== 'point') { pose = 'point'; applyPose(); }
    },
    lookAt(x, y) {   // eyes only; pass null to release
      if (x == null) { idleGlance = { x: 0, y: 0 }; return; }
      const r = svg.getBoundingClientRect();
      const ex = r.left + r.width * 0.5, ey = r.top + r.height * 0.3;
      const a = Math.atan2(y - ey, x - ex);
      idleGlance = { x: Math.cos(a) * 2.8, y: Math.sin(a) * 1.3 };
      nextGlance = performance.now() + 4000;
    },
    async react(name) {
      clearExtra();
      if (name === 'nod') {
        await seq([[0, () => { extra.headY = 4.5; extra.headRot = -1; }], [170, () => { extra.headY = -0.5; }],
          [320, () => { extra.headY = 3.5; }], [480, () => { clearExtra(); }]], 640);
      } else if (name === 'eyebrow') {
        await seq([[0, () => { extra.byR = -7; extra.brR = -6; extra.lidR = -0.18; extra.lidL = 0.06; }],
          [850, () => clearExtra()]], 950);
      } else if (name === 'sigh') {
        await seq([[0, () => { extra.lift = -5; extra.headRot = -2; }],
          [420, () => { extra.lift = 4; extra.bodyY = 3; extra.lidL = .22; extra.lidR = .22; extra.headY = 2; mouthOverride = 'O'; }],
          [900, () => { mouthOverride = null; }], [1150, () => clearExtra()]], 1300);
      } else if (name === 'lookup') {
        await seq([[0, () => { extra.headY = -2; extra.headRot = -2; extra.lidL = -0.2; extra.lidR = -0.2; idleGlance = { x: 0.5, y: -3 }; }],
          [950, () => { clearExtra(); idleGlance = { x: 0, y: 0 }; }]], 1050);
      } else if (name === 'sip') {
        await seq([[0, () => { sipping = true; }], [380, () => { extra.headRot = -3; extra.lidL = .25; extra.lidR = .25; mouthOverride = 'small'; }],
          [1100, () => { mouthOverride = null; extra.headRot = 0; }], [1300, () => { sipping = false; clearExtra(); }]], 1600);
        mouthOverride = null;
      }
    },
    rollTo(xPercent) {
      const container = el.parentElement;
      const from = parseFloat(el.style.left) || 28;
      const to = clamp(xPercent, 0, 100);
      if (reduced || Math.abs(to - from) < 0.2) { el.style.left = to + '%'; return Promise.resolve(); }
      const cw = container.getBoundingClientRect().width || 400;
      const dist = Math.abs(to - from) / 100 * cw;
      const dur = clamp(450 + dist * 2.4, 500, 1400);
      const dir = Math.sign(to - from);
      return new Promise(res => {
        const start = performance.now();
        let prev = from;
        const step = (now) => {
          const k = clamp((now - start) / dur, 0, 1);
          const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          const x = lerp(from, to, e);
          el.style.left = x + '%';
          wheelAngle += (x - prev) / 100 * cw * 6; prev = x;
          for (const s of R.spokes) s.setAttribute('transform', `rotate(${f(wheelAngle)})`);
          T.tilt = k < .85 ? -dir * 2.2 * Math.sin(k * Math.PI) : 0;
          extra.bodyRot = -dir * 2.5 * Math.sin(k * Math.PI);
          if (k < 1) requestAnimationFrame(step);
          else { T.tilt = 0; delete extra.bodyRot; res(); }
        };
        requestAnimationFrame(step);
      });
    },
    get state() { return { pose, mood, outfit: { ...outfit }, talking }; },
    destroy() {
      cancelAnimationFrame(raf); clearTimeout(talkTimer);
      mq.removeEventListener && mq.removeEventListener('change', onMQ);
      el.remove();
    },
  };

  applyMood(); applyPose(); setAccVisibility();
  Object.assign(C, T);
  raf = requestAnimationFrame(frame);
  return api;
}
