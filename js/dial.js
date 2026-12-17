// dial.js : the 3D stage. It owns one WebGL canvas and two scenes:
//   "dial"  : angle = calendar time, ring = how far from Earth, line = one record's life
//   "solar" : the Sun and planets, with a line from Earth to wherever each mission went (see solar.js)
// Built to run on modest hardware: it draws only when something moves, keeps a slow idle tick,
// caps the pixel ratio and lowers it by itself when frames get slow.
import * as THREE from '../vendor/three.module.min.js';
import { D, DIAL, NOW, fmtLight } from './data.js';
import { Solar } from './solar.js';

const SPAN = Math.PI * 2 * 0.9, GAP = Math.PI * 2 - SPAN, A0 = Math.PI / 2 + GAP / 2;
export const ang = t => A0 + ((t - DIAL.T0) / (DIAL.T1 - DIAL.T0)) * SPAN;
const bowl = r => 0.011 * r * r;
const P = (t, r, out = new THREE.Vector3()) => { const a = ang(t); return out.set(r * Math.cos(a), bowl(r), r * Math.sin(a)); };

// ---------- screen-space lines: constant pixel width at any zoom, soft edge, one draw call ----------
const FAT_V = `
attribute vec3 aPrev; attribute vec3 aNext; attribute float aSide; attribute float aT; attribute float aLen; attribute float aKind; attribute float aAlpha; attribute vec3 aColor;
uniform vec2 uRes; uniform float uWidth;
varying float vT; varying float vSide; varying float vLen; varying float vKind; varying float vAlpha; varying vec3 vColor;
void main(){
  vT=aT; vSide=aSide; vLen=aLen; vKind=aKind; vAlpha=aAlpha; vColor=aColor;
  mat4 m=projectionMatrix*modelViewMatrix;
  vec4 c=m*vec4(position,1.0), p=m*vec4(aPrev,1.0), n=m*vec4(aNext,1.0);
  vec2 ps=p.xy/max(p.w,1e-4)*uRes, ns=n.xy/max(n.w,1e-4)*uRes;
  vec2 d=ns-ps; float l=length(d); d=l>1e-4?d/l:vec2(1.0,0.0);
  c.xy+=vec2(-d.y,d.x)*aSide*uWidth/uRes*c.w;
  gl_Position=c;
}`;
const FAT_F = `
precision highp float;
uniform float uSweep; uniform float uHead; uniform float uDash; uniform vec3 uTint; uniform float uTintAmt;
varying float vT; varying float vSide; varying float vLen; varying float vKind; varying float vAlpha; varying vec3 vColor;
void main(){
  if(vT>uSweep) discard;
  if(vKind>0.5 && fract(vLen*uDash)>0.55) discard;
  float e=1.0-abs(vSide);
  float core=smoothstep(0.42,0.72,e), halo=e*e*0.3;
  float head=uHead*smoothstep(uSweep-2.2,uSweep,vT);
  vec3 c=mix(vColor,uTint,uTintAmt)*(1.0+1.2*head)+vec3(head*0.25);
  float a=vAlpha*(core+halo)*(vKind>0.5?0.8:1.0);
  if(a<0.004) discard;
  gl_FragColor=vec4(c,a);
}`;
export function fatMaterial(shared, o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uRes: shared.uRes, uWidth: { value: o.width || 3 }, uSweep: o.sweep || { value: 1e9 }, uHead: o.head || { value: 0 }, uDash: { value: o.dash || 7 }, uTint: { value: new THREE.Color(o.tint || '#ffffff') }, uTintAmt: { value: o.tint ? 1 : 0 } },
    vertexShader: FAT_V, fragmentShader: FAT_F, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
}
/** lines: [{ world: Float32Array(n*3), n, t?: number[] , kind?: 0|1 }] */
export class FatLines {
  constructor(lines, mat) {
    this.lines = lines; let nv = 0, ni = 0;
    for (const l of lines) { l.v0 = nv; nv += l.n * 2; ni += (l.n - 1) * 6; }
    const f = k => new Float32Array(nv * k);
    this.a = { position: f(3), aPrev: f(3), aNext: f(3), aSide: f(1), aT: f(1), aLen: f(1), aKind: f(1), aAlpha: f(1), aColor: f(3) };
    const idx = new Uint32Array(ni); let ii = 0;
    for (const l of lines) for (let i = 0; i < l.n - 1; i++) { const q = l.v0 + i * 2; idx.set([q, q + 1, q + 2, q + 1, q + 3, q + 2], ii); ii += 6; }
    const g = this.geometry = new THREE.BufferGeometry();
    for (const k in this.a) g.setAttribute(k, new THREE.BufferAttribute(this.a[k], k === 'position' || k === 'aPrev' || k === 'aNext' || k === 'aColor' ? 3 : 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    lines.forEach((l, i) => this.write(i));
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
  }
  write(i) {
    const l = this.lines[i], w = l.world, n = l.n, A = this.a; let len = 0;
    for (let k = 0; k < n; k++) {
      const p = Math.max(0, k - 1) * 3, q = Math.min(n - 1, k + 1) * 3, c = k * 3;
      if (k) len += Math.hypot(w[c] - w[c - 3], w[c + 1] - w[c - 2], w[c + 2] - w[c - 1]);
      for (let s = 0; s < 2; s++) {
        const v = l.v0 + k * 2 + s, o = v * 3;
        A.position[o] = w[c]; A.position[o + 1] = w[c + 1]; A.position[o + 2] = w[c + 2];
        A.aPrev[o] = w[p]; A.aPrev[o + 1] = w[p + 1]; A.aPrev[o + 2] = w[p + 2];
        A.aNext[o] = w[q]; A.aNext[o + 1] = w[q + 1]; A.aNext[o + 2] = w[q + 2];
        A.aSide[v] = s ? 1 : -1; A.aT[v] = l.t ? l.t[k] : 0; A.aLen[v] = len; A.aKind[v] = l.kind || 0;
      }
    }
  }
  moved() { const g = this.geometry.attributes; g.position.needsUpdate = g.aPrev.needsUpdate = g.aNext.needsUpdate = g.aLen.needsUpdate = true; }
  paint(i, c, alpha) { const l = this.lines[i], A = this.a; for (let v = l.v0; v < l.v0 + l.n * 2; v++) { A.aColor[v * 3] = c.r; A.aColor[v * 3 + 1] = c.g; A.aColor[v * 3 + 2] = c.b; A.aAlpha[v] = alpha; } }
  painted() { const g = this.geometry.attributes; g.aColor.needsUpdate = g.aAlpha.needsUpdate = true; }
}

const PT_V = `
attribute float aT; attribute float aKind; attribute float aAlpha; attribute float aSize; attribute vec3 aColor;
uniform float uSweep; uniform float uPx; uniform float uTime;
varying float vKind; varying float vAlpha; varying vec3 vColor;
void main(){
  vKind=aKind; vColor=aColor; vAlpha=aT>uSweep?0.0:aAlpha;
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  float pulse=aKind<0.5?1.0+0.22*sin(uTime*2.4+position.x*3.0):1.0;
  gl_PointSize=aSize*uPx*pulse*clamp(14.0/-mv.z,0.35,2.6);
  gl_Position=projectionMatrix*mv;
}`;
const PT_F = `
precision highp float;
varying float vKind; varying float vAlpha; varying vec3 vColor;
void main(){
  if(vAlpha<0.01) discard;
  vec2 p=gl_PointCoord*2.0-1.0; float d=length(p); float a=0.0;
  if(vKind<0.5){ a=smoothstep(1.0,0.0,d)*0.55+smoothstep(0.42,0.3,d); }
  else if(vKind<1.5){ a=smoothstep(0.5,0.38,d); }
  else if(vKind<2.5){ float x=min(abs(p.x-p.y),abs(p.x+p.y)); a=(1.0-smoothstep(0.1,0.24,x))*step(d,0.85); }
  else { a=smoothstep(0.16,0.06,abs(d-0.55)); }
  gl_FragColor=vec4(vColor,a*vAlpha);
}`;

// ---------- a lit, textured globe (Earth and the Moon) ----------
const GLOBE_V = 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
const GLOBE_F = `
precision highp float;
uniform sampler2D uDay; uniform sampler2D uNight; uniform sampler2D uSpec; uniform vec3 uL; uniform float uHas; uniform float uAtmo; uniform vec3 uFlat;
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main(){
  vec3 N=normalize(vN), V=normalize(cameraPosition-vW), L=normalize(uL);
  float d=dot(N,L), lit=smoothstep(-0.12,0.35,d);
  vec3 day=mix(uFlat,texture2D(uDay,vUv).rgb,uHas);
  vec3 c=day*(0.06+1.05*lit);
  if(uAtmo>0.5){
    float ocean=texture2D(uSpec,vUv).r*uHas;
    vec3 H=normalize(L+V); c+=vec3(0.9,0.85,0.7)*pow(max(dot(N,H),0.0),48.0)*ocean*lit*0.55;
    c+=texture2D(uNight,vUv).rgb*vec3(1.0,0.82,0.55)*(1.0-smoothstep(-0.25,0.1,d))*uHas*0.9;
    float f=pow(1.0-max(dot(N,V),0.0),2.4);
    c+=vec3(0.32,0.58,1.0)*f*(0.25+0.9*lit);
  }
  gl_FragColor=vec4(c,1.0);
}`;
const HALO_V = 'varying vec3 vN; varying vec3 vV; void main(){ vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }';
const HALO_F = 'precision highp float; uniform vec3 uC; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(max(dot(-vN,vV),0.0),3.0); gl_FragColor=vec4(uC,f*0.55); }';
const texCache = new Map();
export function loadTex(url, onload) {
  if (!texCache.has(url)) { const t = new THREE.TextureLoader().load(url, () => { t._ok = true; (t._cbs || []).forEach(f => f()); }); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t._cbs = []; texCache.set(url, t); }
  const t = texCache.get(url); if (t._ok) onload && onload(); else onload && t._cbs.push(onload); return t;
}
export function makeGlobe(radius, kind, invalidate, seg = 48) {
  const u = { uDay: { value: null }, uNight: { value: null }, uSpec: { value: null }, uL: { value: new THREE.Vector3(-0.6, 0.45, 0.65).normalize() }, uHas: { value: 0 }, uAtmo: { value: kind === 'earth' ? 1 : 0 }, uFlat: { value: new THREE.Color(kind === 'earth' ? '#17447e' : '#8d8a84') } };
  const ok = () => { u.uHas.value = 1; invalidate(); };
  if (kind === 'earth') { u.uDay.value = loadTex('tex/earth_day.jpg', ok); u.uNight.value = loadTex('tex/earth_night.jpg', invalidate); u.uSpec.value = loadTex('tex/earth_spec.jpg', invalidate); }
  else { u.uDay.value = loadTex('tex/moon.jpg', ok); u.uNight.value = u.uSpec.value = u.uDay.value; }
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, seg, Math.round(seg * 0.66)), new THREE.ShaderMaterial({ uniforms: u, vertexShader: GLOBE_V, fragmentShader: GLOBE_F }));
  mesh.userData.u = u; return mesh;
}
export function makeHalo(radius, color = '#4d99ff') {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(color) } }, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, vertexShader: HALO_V, fragmentShader: HALO_F }));
}
export function makeStars(n = 1800) {
  const sp = new Float32Array(n * 3), sc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, th = Math.random() * 6.283, rr = 150 + Math.random() * 120, s = Math.sqrt(1 - u * u);
    sp.set([rr * s * Math.cos(th), rr * u, rr * s * Math.sin(th)], i * 3);
    const b = 0.25 + Math.pow(Math.random(), 3) * 0.75, w = Math.random();
    sc.set([b * (0.85 + 0.15 * w), b * 0.88, b * (1 - 0.2 * w)], i * 3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  return new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
}

export class Dial {
  constructor(canvas, labels) {
    this.canvas = canvas; this.labelEl = labels;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.dpr <= 1.25, alpha: false, powerPreference: 'default' });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setClearColor(0x05060b, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 900);
    this.cams = { dial: { cam: { az: 0, pol: 0.86, dist: 22, tx: 0, ty: 0, tz: 0 } }, solar: { cam: { az: 0.5, pol: 0.9, dist: 38, tx: 0, ty: 0, tz: 0 } } };
    for (const k in this.cams) this.cams[k].goal = { ...this.cams[k].cam };
    this.mode = 'dial'; this.cam = this.cams.dial.cam; this.goal = this.cams.dial.goal;
    this.offset = { x: 0, y: 0 }; this.offGoal = { x: 0, y: 0 };
    this.sweep = NOW + 9; this.sweepGoal = this.sweep; this.head = 0;
    this.interactive = false; this.active = true; this.hoverId = null; this.selId = null; this.listeners = {};
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.labels = []; this.shared = { uRes: { value: new THREE.Vector2(1, 1) } };
    this.last = performance.now(); this.idleAcc = 0; this.need = 3; this.slow = 0; this.fast = 0;
    this._build(); this._events(); this.resize();
    this.solar = new Solar(this, THREE);
    const loop = () => { requestAnimationFrame(loop); this._frame(); }; loop();
    document.addEventListener('visibilitychange', () => { this.last = performance.now(); this.invalidate(); });
  }
  on(ev, fn) { this.listeners[ev] = fn; return this; }
  emit(ev, ...a) { this.listeners[ev] && this.listeners[ev](...a); }
  invalidate(n = 2) { this.need = Math.max(this.need, n); }
  /** Stop drawing altogether when the canvas is covered by another view. */
  setActive(v) { this.active = v; this.last = performance.now(); this.invalidate(3); }
  setScene(m) {
    if (m === this.mode) return; this.mode = m; this.cam = this.cams[m].cam; this.goal = this.cams[m].goal;
    for (const l of this.labels) l.el.style.display = l.scene === m ? '' : 'none';
    this._hover(null); this.resize(); this.invalidate(3);
  }

  _build() {
    const R = DIAL.rMax; this.R = R; const inv = () => this.invalidate();
    this.cam.dist = this.goal.dist = R * 2.55;
    this.stars = makeStars(); this.scene.add(this.stars);
    // ---- Earth at the hub
    this.earth = makeGlobe(DIAL.rEarth * 0.62, 'earth', inv); this.earth.position.y = 0.05; this.earth.rotation.z = 0.41; this.scene.add(this.earth);
    const halo = makeHalo(DIAL.rEarth * 0.78); halo.position.y = 0.05; this.scene.add(halo);
    // ---- graticule
    const seg = (pts, color, op) => { const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false })); this.scene.add(l); return l; };
    const ringPts = [], N = 180;
    for (const r of [...DIAL.bands.map(b => b.r0), R]) for (let i = 0; i < N; i++) { const t0 = DIAL.T0 + (DIAL.T1 - DIAL.T0) * i / N, t1 = DIAL.T0 + (DIAL.T1 - DIAL.T0) * (i + 1) / N; ringPts.push(P(t0, r), P(t1, r)); }
    seg(ringPts, 0xb9c2e8, 0.14);
    const spoke = [], tick = [];
    for (let y = 1940; y <= 2030; y += 10) for (let k = 0; k < 20; k++) { const r0 = DIAL.rEarth + (R - DIAL.rEarth) * k / 20, r1 = DIAL.rEarth + (R - DIAL.rEarth) * (k + 1) / 20; spoke.push(P(y, r0), P(y, r1)); }
    seg(spoke, 0xb9c2e8, 0.085);
    for (let y = Math.ceil(DIAL.T0); y <= DIAL.T1; y++) tick.push(P(y, R), P(y, R + (y % 10 === 0 ? 0.34 : y % 5 === 0 ? 0.2 : 0.1)));
    seg(tick, 0xe9e4d4, 0.4);
    const now = []; for (let k = 0; k < 20; k++) { const r0 = DIAL.rEarth + (R + 0.5 - DIAL.rEarth) * k / 20, r1 = DIAL.rEarth + (R + 0.5 - DIAL.rEarth) * (k + 1) / 20; now.push(P(NOW, r0), P(NOW, r1)); }
    seg(now, 0xffc857, 0.75);
    // ---- labels
    const gapT = DIAL.T0 - (DIAL.T1 - DIAL.T0) * (GAP / SPAN) / 2;
    for (const b of DIAL.bands) this.label(P(gapT, b.mid), `<b>${b.label}</b>${b.au != null ? `<i>${fmtLight(b.au)}</i>` : ''}`, 'band', 'dial');
    for (let y = 1940; y <= 2030; y += 10) this.label(P(y, R + 0.75), String(y), 'decade', 'dial');
    this.label(P(NOW, R + 1.25), 'Dec 2026', 'now', 'dial');
    this.label(P(DIAL.T0 + 1.5, R + 0.75), '1936', 'decade dim', 'dial');
    // ---- mission lines
    const ms = this.ms = D.missions.filter(r => r._dial && r._dial.pts.length > 1);
    const lines = ms.map(r => {
      const d = r._dial, n = d.pts.length, world = d.world = new Float32Array(n * 3), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) { P(d.pts[i].t, d.pts[i].r, v); world[i * 3] = v.x; world[i * 3 + 1] = v.y + 0.004; world[i * 3 + 2] = v.z; }
      return { world, n, t: d.pts.map(p => p.t), kind: d.ghost || d.future ? 1 : 0 };
    });
    this.ribU = { uSweep: { value: this.sweep }, uHead: { value: 0 } };
    this.fat = new FatLines(lines, fatMaterial(this.shared, { width: 3.2, sweep: this.ribU.uSweep, head: this.ribU.uHead }));
    this.fat.mesh.renderOrder = 2; this.scene.add(this.fat.mesh);
    // ---- end markers
    const m = ms.length, pp = new Float32Array(m * 3), pT = new Float32Array(m), pK = new Float32Array(m), pA = new Float32Array(m), pS = new Float32Array(m), pC = new Float32Array(m * 3);
    ms.forEach((r, i) => {
      const d = r._dial, w = d.world, n = d.pts.length; d.pi = i; d.li = i;
      pp.set([w[(n - 1) * 3], w[(n - 1) * 3 + 1] + 0.01, w[(n - 1) * 3 + 2]], i * 3);
      pT[i] = d.future || d.ghost ? d.pts[0].t : d.pts[n - 1].t;
      const alive = !d.ghost && !d.future && d.end >= NOW - 0.01;
      pK[i] = d.ghost || d.future ? 3 : d.failed ? 2 : alive ? 0 : 1; pS[i] = alive ? 15 : d.failed ? 12 : d.ghost || d.future ? 10 : 6.5;
    });
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('aT', new THREE.BufferAttribute(pT, 1)); pg.setAttribute('aKind', new THREE.BufferAttribute(pK, 1));
    pg.setAttribute('aAlpha', new THREE.BufferAttribute(pA, 1)); pg.setAttribute('aSize', new THREE.BufferAttribute(pS, 1)); pg.setAttribute('aColor', new THREE.BufferAttribute(pC, 3));
    this.ptU = { uSweep: this.ribU.uSweep, uPx: { value: 1 }, uTime: { value: 0 } };
    this.points = new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: this.ptU, vertexShader: PT_V, fragmentShader: PT_F, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false; this.points.renderOrder = 3; this.scene.add(this.points);
    // ---- hover / selection overlays (rebuilt for one line at a time)
    this.hlMat = fatMaterial(this.shared, { width: 5.5, tint: '#ffffff' }); this.selMat = fatMaterial(this.shared, { width: 7, tint: '#ffc857' });
    this.hl = null; this.sel = null;
    // ---- era wedge used by the story
    this.wedge = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.0, depthTest: false, depthWrite: false, side: THREE.DoubleSide })); this.wedge.renderOrder = 1; this.wedge.frustumCulled = false; this.scene.add(this.wedge);
    this.wedgeOp = 0;
  }
  label(p, html, cls, scene) { const el = document.createElement('div'); el.className = 'dl ' + cls; el.innerHTML = html; if (scene !== this.mode) el.style.display = 'none'; this.labelEl.appendChild(el); const l = { p, el, band: cls === 'band', scene }; this.labels.push(l); return l; }
  _overlay(slot, mat, world, n, scene) {
    if (this[slot]) { this[slot].mesh.parent && this[slot].mesh.parent.remove(this[slot].mesh); this[slot].geometry.dispose(); this[slot] = null; }
    if (!world) return;
    const f = this[slot] = new FatLines([{ world, n }], mat); f.paint(0, { r: 1, g: 1, b: 1 }, 1); f.mesh.renderOrder = slot === 'sel' ? 6 : 5; scene.add(f.mesh);
  }
  lineOf(id) {
    const r = id && D.byId.get(id); if (!r) return null;
    if (this.mode === 'solar') { const a = this.solar.arcOf(id); return a ? { world: a.world, n: a.n, scene: this.solar.scene } : null; }
    return r._dial && r._dial.world ? { world: r._dial.world, n: r._dial.pts.length, scene: this.scene } : null;
  }

  /** colorFn(record) -> css colour; match: Set of ids to keep bright (null = all); focus: Set of ids to spotlight. */
  style(colorFn, match, focus) {
    this._style = [colorFn, match, focus];
    const pg = this.points.geometry, pc = pg.attributes.aColor, pa = pg.attributes.aAlpha, c = new THREE.Color();
    for (const r of this.ms) {
      const d = r._dial; c.set(colorFn(r));
      const inM = !match || match.has(r.id), inF = !focus || focus.has(r.id);
      d.vis = inM && inF;
      this.fat.paint(d.li, c, inM ? (inF ? (focus ? 1 : 0.85) : 0.12) : 0.05);
      pc.setXYZ(d.pi, c.r, c.g, c.b); pa.setX(d.pi, inM ? (inF ? 1 : 0.15) : 0.04);
    }
    this.fat.painted(); pc.needsUpdate = pa.needsUpdate = true;
    this.solar && this.solar.style(colorFn, match, focus);
    this.invalidate();
  }
  select(id) { this.selId = id; const l = this.lineOf(id); this._overlay('sel', this.selMat, l && l.world, l && l.n, l && l.scene); this.invalidate(); }
  _hover(id) {
    if (id === this.hoverId) return; this.hoverId = id; const l = this.lineOf(id);
    this._overlay('hl', this.hlMat, l && l.world, l && l.n, l && l.scene);
    this.canvas.style.cursor = l ? 'pointer' : this.interactive ? 'grab' : ''; this.invalidate();
  }
  /** Hover a record from outside (the story uses this while the canvas itself takes no pointer events). */
  hover(id) { this._hover(id); }
  focusYears(from, to, opts = {}) {
    const g = this.cams.dial.goal, c = this.cams.dial.cam; this.invalidate();
    if (from == null) { this.wedgeOp = 0; g.az = opts.az ?? g.az; g.dist = this.R * (opts.dist || 2.55); g.pol = opts.pol || 0.86; g.tx = g.tz = 0; return; }
    const pts = [], idx = [], n = 48, r0 = DIAL.rEarth, r1 = this.R + 0.02;
    for (let i = 0; i <= n; i++) { const t = from + (to - from) * i / n, p0 = P(t, r0), p1 = P(t, r1); pts.push(p0.x, p0.y - 0.01, p0.z, p1.x, p1.y - 0.01, p1.z); if (i < n) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setIndex(idx);
    this.wedge.geometry.dispose(); this.wedge.geometry = geo; this.wedgeOp = 0.055;
    const mid = ang((from + to) / 2);
    let az = Math.PI / 2 - mid; while (az - c.az > Math.PI) az -= Math.PI * 2; while (az - c.az < -Math.PI) az += Math.PI * 2;
    g.az = az; g.pol = opts.pol || 0.74; g.dist = this.R * (opts.dist || 1.75);
    const rf = opts.r ?? this.R * 0.42; g.tx = rf * Math.cos(mid); g.tz = rf * Math.sin(mid);
  }
  setSweep(t, instant) { this.sweepGoal = t; if (instant || this.reduced) this.sweep = t; this.invalidate(); }
  play(done) { this.playing = { t: DIAL.T0, done }; this.sweep = this.sweepGoal = DIAL.T0; this.head = 1; }
  stop() { if (this.playing) { this.playing = null; this.head = 0; this.sweep = this.sweepGoal = NOW + 9; this.emit('year', null); } this.solar && this.solar.stop(); }
  setInteractive(v) { this.interactive = v; this.canvas.style.pointerEvents = v ? 'auto' : 'none'; this.canvas.style.cursor = v ? 'grab' : ''; if (!v) this._hover(null); }
  setOffset(x, y = 0) { this.offGoal = { x, y }; this.invalidate(); }
  home(k = 2.55) {
    const asp = innerWidth / Math.max(1, innerHeight), f = asp < 1 ? Math.min(1.9, 0.25 + 0.75 / asp) : 1; // pull back on tall, narrow screens so the whole picture fits
    if (this.mode === 'solar') { this.solar.follow = null; Object.assign(this.goal, { az: 0.5, pol: 0.9, dist: 38 * f, tx: 0, ty: 0, tz: 0 }); }
    else { Object.assign(this.goal, { az: 0, pol: 0.86, dist: this.R * k * f, tx: 0, ty: 0, tz: 0 }); this.wedgeOp = 0; }
    this.invalidate();
  }
  /** Fly the dial camera in close to Earth. */
  visitEarth() { Object.assign(this.goal, { tx: 0, ty: 0, tz: 0, dist: 3.4, pol: 1.25 }); this.invalidate(); }

  // ---------- pointer: drag to turn and tilt, right-drag / shift-drag / two fingers to pan, wheel or pinch to zoom ----------
  _events() {
    const c = this.canvas, ptrs = new Map(); let moved = 0, pinch = 0, panning = false;
    const lim = () => (this.mode === 'solar' ? { d0: 1.1, d1: 90, pan: 26 } : { d0: 1.6, d1: this.R * 6.5, pan: this.R * 1.2 });
    const pan = (dx, dy) => {
      const g = this.goal, k = g.dist * 0.0011, ca = Math.cos(g.az), sa = Math.sin(g.az), L = lim().pan;
      g.tx = Math.max(-L, Math.min(L, g.tx - (dx * ca + dy * sa) * k)); g.tz = Math.max(-L, Math.min(L, g.tz - (-dx * sa + dy * ca) * k));
      if (this.mode === 'solar') this.solar.follow = null;
    };
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      if (!this.interactive) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; panning = e.button === 2 || e.button === 1 || e.shiftKey;
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } c.style.cursor = 'grabbing';
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    c.addEventListener('pointermove', e => {
      if (!this.interactive) return; const p = ptrs.get(e.pointerId);
      if (!p) { this._point(e.clientX, e.clientY); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), L = lim();
        if (pinch) this.goal.dist = Math.max(L.d0, Math.min(L.d1, this.goal.dist * pinch / d)); pinch = d; pan(dx / 2, dy / 2);
      } else if (panning) pan(dx, dy);
      else { this.goal.az -= dx * 0.005; this.goal.pol = Math.min(1.5, Math.max(0.06, this.goal.pol - dy * 0.004)); }
      this.invalidate();
    });
    const up = e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); pinch = 0; c.style.cursor = 'grab';
      if (moved < 5 && e.type === 'pointerup' && e.button === 0) this._click(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this._hover(null); this.emit('hover', null); this.emit('hoverBody', null); });
    c.addEventListener('wheel', e => { if (!this.interactive) return; e.preventDefault(); const L = lim(); this.goal.dist = Math.min(L.d1, Math.max(L.d0, this.goal.dist * Math.exp(e.deltaY * 0.0012))); this.invalidate(); }, { passive: false });
    c.addEventListener('dblclick', e => { if (!this.interactive) return; if (!this.bodyAt(e.clientX, e.clientY)) this.home(this.mode === 'dial' ? 3 : 0); });
    window.addEventListener('resize', () => this.resize());
  }
  _point(x, y) {
    if (this._pp) { this._pp = [x, y]; return; } this._pp = [x, y];
    requestAnimationFrame(() => {
      const [px, py] = this._pp; this._pp = null; if (!this.interactive) return;
      const body = this.bodyAt(px, py);
      if (body) { this._hover(null); this.canvas.style.cursor = 'pointer'; this.emit('hover', null); this.emit('hoverBody', body, px, py); return; }
      this.emit('hoverBody', null); const id = this.pick(px, py); this._hover(id); this.emit('hover', id, px, py);
    });
  }
  _click(x, y) {
    const body = this.bodyAt(x, y);
    if (body) { if (this.mode === 'solar') { this.solar.travel(body); this.emit('body', body); } else { this.visitEarth(); this.emit('body', 'earth'); } return; }
    const id = this.pick(x, y); if (id) this.emit('pick', id);
  }
  _screen(v) { const r = this.canvas.getBoundingClientRect(); v.project(this.camera); return v.z > 1 ? null : { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top }; }
  /** Is a globe under the pointer? Returns a body key or null. */
  bodyAt(x, y) {
    const v = new THREE.Vector3(), pxPerUnit = d => this.h / (2 * Math.tan(this.camera.fov * Math.PI / 360) * d);
    const test = (pos, rad) => { const dist = this.camera.position.distanceTo(pos); const s = this._screen(v.copy(pos)); return s && Math.hypot(s.x - x, s.y - y) < Math.max(9, rad * pxPerUnit(dist)); };
    if (this.mode === 'dial') return test(this.earth.position, DIAL.rEarth * 0.62) ? 'earth' : null;
    let best = null, bd = 1e9;
    for (const b of this.solar.bodies) if (test(b.pos, b.rad)) { const d = this.camera.position.distanceTo(b.pos); if (d < bd) { bd = d; best = b.k; } }
    return best;
  }
  pick(x, y) {
    const rect = this.canvas.getBoundingClientRect(), w = rect.width, h = rect.height, v = new THREE.Vector3(); let best = null, bd = 12 * 12;
    const scan = (id, wd, n, tOf) => {
      for (let i = 0; i < n; i++) {
        if (tOf && tOf(i) > this.sweep) break;
        v.set(wd[i * 3], wd[i * 3 + 1], wd[i * 3 + 2]).project(this.camera); if (v.z > 1) continue;
        const dx = (v.x * 0.5 + 0.5) * w + rect.left - x, dy = (-v.y * 0.5 + 0.5) * h + rect.top - y, dd = dx * dx + dy * dy;
        if (dd < bd) { bd = dd; best = id; }
      }
    };
    if (this.mode === 'solar') { for (const a of this.solar.arcs) if (a.vis !== false && a.shown) scan(a.id, a.world, a.n); }
    else for (const r of this.ms) { const d = r._dial; if (d.vis === false) continue; scan(r.id, d.world, d.pts.length, i => d.pts[i].t); }
    return best;
  }
  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.w = w; this.h = h; this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 52 : 36; this.ptU.uPx.value = this.dpr * Math.min(1.25, Math.max(0.7, h / 900));
    this.shared.uRes.value.set(w, h);
    this._applyOffset(); this.invalidate(3);
  }
  _applyOffset() { const o = this.offset; this.camera.setViewOffset(this.w, this.h, -o.x * this.w, -o.y * this.h, this.w, this.h); this.camera.updateProjectionMatrix(); }
  _frame() {
    const t = performance.now(); let dt = (t - this.last) / 1000;
    if (!this.active || document.hidden) { this.last = t; return; }
    const c = this.cam, g = this.goal, solar = this.mode === 'solar';
    let moving = this.need > 0 || !!this.playing || (solar && this.solar.playing);
    let diff = 0; for (const key of ['az', 'pol', 'dist', 'tx', 'ty', 'tz']) diff += Math.abs(g[key] - c[key]) / (key === 'dist' ? c.dist : 1);
    if (diff > 4e-4) moving = true;
    if (Math.abs(this.sweepGoal - this.sweep) > 0.01 || this.head > 0.01 || Math.abs(this.wedgeOp - this.wedge.material.opacity) > 0.002) moving = true;
    if (Math.abs(this.offGoal.x - this.offset.x) + Math.abs(this.offGoal.y - this.offset.y) > 1e-4) moving = true;
    if (!moving && dt < (this.reduced ? 2 : 0.085)) return;   // idle: a slow tick keeps Earth turning without burning the GPU
    // from here on a frame is drawn
    dt = Math.min(moving ? 0.05 : 0.2, dt); this.last = t; if (this.need > 0) this.need--;
    if (moving) this._budget(dt);
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 3.4);
    if (solar) this.solar.update(dt, g);
    for (const key of ['az', 'pol', 'dist', 'tx', 'ty', 'tz']) c[key] += (g[key] - c[key]) * k;
    if (Math.abs(this.offGoal.x - this.offset.x) + Math.abs(this.offGoal.y - this.offset.y) > 1e-4) { this.offset.x += (this.offGoal.x - this.offset.x) * k; this.offset.y += (this.offGoal.y - this.offset.y) * k; this._applyOffset(); }
    const sp = Math.sin(c.pol);
    this.camera.position.set(c.tx + c.dist * sp * Math.sin(c.az), c.ty + c.dist * Math.cos(c.pol), c.tz + c.dist * sp * Math.cos(c.az));
    this.camera.lookAt(c.tx, c.ty + (solar ? 0 : 0.2 * Math.min(1, c.dist / 10)), c.tz);
    if (!solar) {
      if (this.playing) {
        const span = NOW - DIAL.T0; this.playing.t += dt * span / (this.reduced ? 0.01 : 16);
        this.sweep = this.sweepGoal = this.playing.t; this.emit('year', Math.floor(Math.min(this.sweep, NOW)));
        if (this.playing.t >= NOW + 0.2) { const d = this.playing.done; this.playing = null; this.sweep = this.sweepGoal = NOW + 9; this.emit('year', null); d && d(); }
      } else { this.sweep += (this.sweepGoal - this.sweep) * (this.reduced ? 1 : 1 - Math.exp(-dt * 2.2)); this.head += (0 - this.head) * k; }
      this.ribU.uSweep.value = this.sweep; this.ribU.uHead.value = this.playing ? 1 : this.head; this.ptU.uTime.value += dt;
      this.wedge.material.opacity += (this.wedgeOp - this.wedge.material.opacity) * k;
      this.earth.rotation.y += dt * 0.05;
    }
    if (!this.reduced) { this.stars.rotation.y += dt * 0.004; this.solar.stars.rotation.y = this.stars.rotation.y; }
    this.renderer.render(solar ? this.solar.scene : this.scene, this.camera);
    this._labels();
  }
  /** Keep frames cheap: lower the pixel ratio a step when motion runs slow, never below 0.75. */
  _budget(dt) {
    if (dt > 0.034) this.slow++; else this.fast++;
    if (this.slow + this.fast < 45) return;
    if (this.slow > 30 && this.dpr > 0.75) { this.dpr = Math.max(0.75, this.dpr - 0.25); this.resize(); }
    this.slow = this.fast = 0;
  }
  _labels() {
    const v = new THREE.Vector3(), rect = this.canvas.getBoundingClientRect();
    for (const l of this.labels) {
      if (l.scene !== this.mode) continue;
      v.copy(l.p).project(this.camera);
      if (l.hide || v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) { l.el.style.opacity = 0; l.on = false; continue; }
      l.el.style.opacity = ''; l.x = (v.x * 0.5 + 0.5) * rect.width + rect.left; l.y = (-v.y * 0.5 + 0.5) * rect.height + rect.top - (l.lift ? l.lift * this.h / (2 * Math.tan(this.camera.fov * Math.PI / 360) * this.camera.position.distanceTo(l.p)) : 0); l.on = true;
    }
    if (this.mode === 'solar') {
      const placed = [];
      for (const l of this.labels.filter(l => l.on && l.pri).sort((a, b) => a.pri - b.pri)) {
        let guard = 0; while (guard++ < 8 && placed.some(q => Math.abs(q.x - l.x) < 64 && Math.abs(q.y - l.y) < 24)) l.y -= 13;
        placed.push(l);
      }
    }
    let prev = null;
    for (const l of this.labels) {
      if (!l.on) continue; l.on = false;
      if (l.band) { if (prev && Math.abs(l.y - prev.y) < 13 && Math.abs(l.x - prev.x) < 160) l.y = prev.y + (l.y >= prev.y ? 13 : -13); prev = l; }
      l.el.style.transform = `translate(-50%,-50%) translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px)`;
    }
  }
}
