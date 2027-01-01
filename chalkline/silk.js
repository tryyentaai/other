/* Chalkline silk: one sheet of cloth, lit and folded in a shader.
   It fills the hero, then slides down as uCut falls to reveal the portrait behind it. */
window.Silk = (function () {
  const HEIGHT = `
    precision highp float;
    uniform float uTime,uFold,uCut; uniform vec3 uHand; uniform vec2 uPull; uniform vec4 uQuiet;
    float folds(vec2 p,float t){
      vec2 q=p+vec2(.34*sin(p.y*1.15+t*.21)+.12*sin(p.y*2.7-t*.17),.28*sin(p.x*.95-t*.19)+.1*sin(p.x*2.3+t*.23));
      float a=.5+.5*sin(dot(q,vec2(2.35,1.35))+1.3*sin(q.y*.8+t*.13));
      float b=.5+.5*sin(dot(q,vec2(4.7,-1.9))+1.7*sin(q.x*.9-t*.11)+1.4);
      float c=.5+.5*sin(dot(q,vec2(1.7,6.1))+2.*sin(q.x*1.4+t*.1));
      return .34*pow(a,1.7)+.13*pow(b,2.4)*(.35+.65*a)+.035*c*c;
    }
    // top edge of the silk as it slides down off her: a soft neckline, higher at the shoulders
    float edge(float x){ float a=abs(x); return uCut+.2*smoothstep(.12,1.05,a)+.03*sin(x*4.3+1.+uTime*.25)+.013*sin(x*9.7-uTime*.3); }
    float height(vec2 p){
      // quieter cloth behind the text (uQuiet: side start, side end, bottom rise, amount)
      float open=mix(1.,smoothstep(uQuiet.x,uQuiet.y,p.x+p.y*uQuiet.z),uQuiet.w);
      // one hand under the cloth: a broad, slow swell that carries the folds with it a little
      vec2 o=p-uHand.xy; float near=exp(-dot(o,o)*1.15)*uHand.z*mix(.3,1.,open);
      float h=folds(p-uPull*near,uTime)*uFold*mix(.5,1.,open)+.085*near,d=edge(p.x)-p.y;
      h+=(.12*exp(-pow((d-.055)/.05,2.))+.065*exp(-pow((d-.2-.03*sin(p.x*3.))/.07,2.))+.04*exp(-pow((d-.37+.04*sin(p.x*2.2+1.))/.08,2.)))*step(uCut,3.);
      return h;
    }`;
  const VERT = HEIGHT + `
    varying vec2 vP; varying vec3 vW;
    void main(){vP=position.xy;float on=smoothstep(-.02,.1,edge(position.x)-position.y);vec3 q=vec3(position.xy,mix(.1,height(position.xy),on));vec4 w=modelMatrix*vec4(q,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
  const FRAG = HEIGHT + `
    varying vec2 vP; varying vec3 vW; uniform sampler2D uTex,uTex2; uniform float uReady,uRing,uArm; uniform vec2 uBox; uniform vec4 uSel; uniform vec2 uTilt,uLight; uniform vec3 uDeep,uBase,uLit,uSheen;
    // portrait, or the arms-up pose when uArm is 1 (uBox: half width, bottom edge)
    vec4 photo(vec2 u,float b){return uArm>.5?texture2D(uTex2,u,b):texture2D(uTex,u,b);}
    vec2 toUv(vec2 p){return uArm>.5?vec2(p.x/uBox.x*.5+.5,(p.y-uBox.y)/(uBox.x*2.*1040./1216.)):vec2((p.x+1.117)/2.234,(p.y+1.563)/2.76);}
    float inside(vec2 u){return step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);}
    void main(){
      float e=.0085; float h=height(vP),hx=height(vP+vec2(e,0.)),hy=height(vP+vec2(0.,e)),hm=height(vP-vec2(e,0.)),hn=height(vP-vec2(0.,e));
      vec3 n=normalize(vec3((hm-hx)/(2.*e),(hn-hy)/(2.*e),1.));
      float curv=(hx+hm+hy+hn-4.*h)/(e*e),w1=sin(vP.x*640.)*sin(vP.y*640.);
      vec3 V=normalize(cameraPosition-vW),L=normalize(vec3(uLight,.62)),L2=normalize(vec3(.85,-.35,.35));
      float dif=dot(n,L),wrap=clamp(dif*.78+.22,0.,1.);
      vec3 T=normalize(vec3(1.,.25,-(n.x+.25*n.y)/max(n.z,.2))),H=normalize(L+V);
      float th=dot(T,H),an=pow(sqrt(max(0.,1.-th*th)),70.)*smoothstep(-.1,.6,dif),sp=pow(max(dot(n,H),0.),26.),fr=pow(1.-max(dot(n,V),0.),2.6);
      float occ=clamp(1.-curv*.012,.35,1.12);
      vec3 c=mix(uDeep,uBase,smoothstep(.12,.78,wrap)); c=mix(c,uLit,smoothstep(.74,1.,wrap)*.62);
      c*=mix(.55,1.,smoothstep(.0,.6,wrap))*occ;
      c+=uSheen*(an*.2+sp*.3)+uLit*fr*.16+uSheen*pow(max(dot(n,L2),0.),5.)*.12; c*=.985+.03*w1;
      float open=mix(1.,smoothstep(uQuiet.x,uQuiet.y+.35,vP.x+vP.y*uQuiet.z),uQuiet.w),lum=dot(c,vec3(.4,.4,.2));
      c=mix(mix(uBase*.62,c,.42)*mix(1.,.72,smoothstep(.12,.45,lum)),c,open);   // deeper, flatter colour behind the text
      float d=vP.y-edge(vP.x);                       // above 0: the silk has slid past this point
      if(d>-.02&&uReady>.0){
        vec3 bg=c*vec3(.46,.4,.43);
        vec2 q=vP; float r=length((q-vec2(0.,.1))/vec2(.62,.95));
        float depth=exp(-r*r*r)+.32*exp(-dot((q-vec2(0.,-.1))/vec2(.1,.2),(q-vec2(0.,-.1))/vec2(.1,.2)));
        if(uArm>.5)depth=.35+.5*exp(-dot(q,q)*2.);
        vec2 uv=toUv(q)-uTilt*(depth-.35)*.05; vec4 m=photo(uv,0.)*inside(uv);
        float sh=photo(toUv(q)+vec2(-.03,.035),5.2).a*smoothstep(0.,.14,toUv(q).x)*smoothstep(1.,.86,toUv(q).x)*smoothstep(1.,.93,toUv(q).y)*step(0.,toUv(q).y);
        bg*=1.-.55*sh*(1.-m.a);
        vec3 ph=m.rgb;
        if(uRing>.001){                              // chalk line around the chosen area, on both sides of the face
          vec2 mm=vec2(abs(q.x),q.y)-uSel.xy; float k=length(mm/uSel.zw),g=length(mm/(uSel.zw*uSel.zw))/max(k,.001),dist=abs(k-1.)/g;
          float a=atan(mm.y/uSel.w,mm.x/uSel.z),per=(uSel.z+uSel.w)*3.14159,nd=floor(per/.052),dash=smoothstep(.62,.54,abs(fract(a/6.28318*nd)-.5)*2.);
          float drawn=step(a/6.28318+.5,uRing),line=smoothstep(.0072,.0036,dist)*dash*drawn;
          ph+=ph*.07*smoothstep(1.02,.7,k)*uRing; ph=mix(ph*(1.-.35*smoothstep(.02,.004,dist)*dash*drawn),vec3(1.),line);
        }
        vec3 up=mix(bg,ph,m.a); up*=1.-.62*smoothstep(.2,.0,d);        // the silk's own shadow
        c=mix(c,up,smoothstep(-.004,.004,d)*uReady);
      }
      gl_FragColor=vec4(c,1.);
    }`;

  function uniforms(T, tex) {
    const v = (n) => Array.from({ length: n }, () => new T.Vector4(0, 0, 0.1, 0));
    const col = (h) => { const c = new T.Color(); c.r = parseInt(h.slice(1, 3), 16) / 255; c.g = parseInt(h.slice(3, 5), 16) / 255; c.b = parseInt(h.slice(5, 7), 16) / 255; return c; };
    return { uTex: { value: tex }, uTex2: { value: tex }, uArm: { value: 0 }, uBox: { value: new T.Vector2(1.38, -1.2) }, uReady: { value: 0 }, uTime: { value: 0 }, uFold: { value: 1 }, uCut: { value: 9 }, uHand: { value: new T.Vector3(0, 0, 0) }, uPull: { value: new T.Vector2() }, uQuiet: { value: new T.Vector4(-1.3, 0.75, 0.12, 0) }, uSel: { value: new T.Vector4(0, 0.3, 0.1, 0.1) }, uRing: { value: 0 }, uTilt: { value: new T.Vector2() },
      uDeep: { value: col('#4a3334') }, uBase: { value: col('#a7797b') }, uLit: { value: col('#dcbcbb') }, uSheen: { value: col('#fff3ee') }, uLight: { value: new T.Vector2(-0.62, 0.66) } };
  }

  function create(canvas, photo, arms) {
    const T = window.THREE; if (!T) return null;
    let R; try { R = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false }); } catch (e) { return null; }
    R.outputColorSpace = T.LinearSRGBColorSpace;
    const tex = new T.Texture(), U = uniforms(T, tex), scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 0.1, 40);
    const small = Math.min(innerWidth, innerHeight) < 620;
    const load = (src, done) => new T.TextureLoader().load(src, (t) => { t.generateMipmaps = true; t.premultiplyAlpha = false; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); done(t); });
    if (photo) load(photo, (t) => { U.uTex.value = t; U.uReady.value = 1; load(arms, (q) => { U.uTex2.value = q; }); });
    const mesh = new T.Mesh(innerWidth < 900 ? new T.PlaneGeometry(7, 9, small ? 130 : 190, small ? 170 : 240) : new T.PlaneGeometry(9, 5.6, 270, 180), new T.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG }));
    mesh.frustumCulled = false; scene.add(mesh);
    const view = { x: 0, y: 0, d: 5.2, tx: 0, ty: 0 };
    let W = 1, Hh = 1;
    const ray = new T.Raycaster(), pl = new T.Plane(new T.Vector3(0, 0, 1), -0.25), hit = new T.Vector3();
    function size(w, h) { W = w; Hh = h; R.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 1.6)); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    function place() { cam.position.set(view.x + view.tx, view.y + view.ty, view.d); cam.lookAt(view.x, view.y, 0.1); cam.updateMatrixWorld(); }
    function world(px, py) { ray.setFromCamera(new T.Vector2(px / W * 2 - 1, 1 - py / Hh * 2), cam); return ray.ray.intersectPlane(pl, hit) ? [hit.x, hit.y] : null; }
    const hand = { x: 0, y: 0, s: 0, idle: 9 };
    function touch(px, py, s) { const p = world(px, py); if (!p) return; const H = U.uHand.value; if (H.z < 0.02) { H.x = p[0]; H.y = p[1]; } hand.x = p[0]; hand.y = p[1]; hand.s = s; hand.idle = 0; }
    function settle(dt) {   // follow slowly, rise slowly, and let go more slowly still
      const H = U.uHand.value, P = U.uPull.value, e = (r) => 1 - Math.exp(-dt * r); hand.idle += dt; const up = hand.idle < 0.35 ? hand.s : 0;
      const dx = hand.x - H.x, dy = hand.y - H.y, m = Math.min(1, 0.22 / (Math.hypot(dx, dy) * 0.4 + 1e-4)) * 0.4;
      H.x += dx * e(2.6); H.y += dy * e(2.6); H.z += (up - H.z) * e(up > H.z ? 2.2 : 0.9); P.x += (dx * m - P.x) * e(2.4); P.y += (dy * m - P.y) * e(2.4);
    }
    const v3 = new T.Vector3();
    function project(x, y) { const z = 0.1; v3.set(x, y, z).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * Hh]; }
    function render(dt) { U.uTime.value += dt * 0.45; settle(Math.min(dt, 0.05)); place(); R.render(scene, cam); }
    // a still of loose silk, used on page headers
    function still(o, w, h) {
      Object.assign(view, { x: o.x, y: o.y, d: o.d, tx: 0, ty: 0 }); U.uTime.value = o.t; R.setPixelRatio(1); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); place(); R.render(scene, cam);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(canvas, 0, 0, w, h); return c;
    }
    return { U, view, size, render, touch, project, still, world };
  }
  return { create };
})();
