// solar.js : the Solar System view. A schematic map, not an ephemeris: distances from the Sun are
// compressed so that Mercury and Neptune fit on one screen, planet sizes are exaggerated, orbits are
// drawn as circles in one plane, and each mission is a simple arc from Earth to the place it went.
// Planet positions follow their real mean motion, so the layout for any year is roughly right.
import { D, NOW } from './data.js';
import { FatLines, fatMaterial, makeGlobe, makeHalo, makeStars } from './dial.js';

export const RS = au => 3.0 * Math.pow(au, 0.38);
// key, label, a (au), period (yr), mean longitude at J2000 (deg), drawn radius, look
export const BODIES = [
  { k: 'sun', label: 'Sun', a: 0, rad: 0.7 },
  { k: 'mercury', label: 'Mercury', a: 0.387, P: 0.2408, L0: 252.25, rad: 0.13, look: { A: '#8f8983', B: '#5d5853', C: '#3f3b38', scale: 5, cAmt: 0.6 } },
  { k: 'venus', label: 'Venus', a: 0.723, P: 0.6152, L0: 181.98, rad: 0.2, look: { A: '#d6b271', B: '#f0dca6', C: '#b98f4f', bands: 3, turb: 0.9, scale: 2.2, cAmt: 0.3 } },
  { k: 'earth', label: 'Earth', a: 1, P: 1, L0: 100.46, rad: 0.23 },
  { k: 'moon', label: 'Moon', rad: 0.065 },
  { k: 'lagrange', label: 'L1, L2 & near-Earth space', rad: 0.05 },
  { k: 'mars', label: 'Mars', a: 1.524, P: 1.8808, L0: 355.43, rad: 0.17, look: { A: '#b9562b', B: '#dc9159', C: '#5b2c1d', scale: 2.6, cAmt: 0.75, cap: 0.9 } },
  { k: 'small', label: 'Asteroids & comets', a: 2.77, P: 4.6, L0: 80, rad: 0.09, look: { A: '#8a8178', B: '#5c554e', C: '#3a3531', scale: 4, cAmt: 0.7 } },
  { k: 'jupiter', label: 'Jupiter', a: 5.203, P: 11.862, L0: 34.4, rad: 0.5, look: { A: '#d9b88f', B: '#a66a3f', C: '#efe3c9', bands: 9, turb: 0.55, scale: 3, cAmt: 0.35 } },
  { k: 'saturn', label: 'Saturn', a: 9.537, P: 29.457, L0: 49.94, rad: 0.42, ring: true, look: { A: '#e5d2a3', B: '#c8ab74', C: '#f1e6c4', bands: 7, turb: 0.25, scale: 3, cAmt: 0.2 } },
  { k: 'uranus', label: 'Uranus', a: 19.19, P: 84.01, L0: 313.23, rad: 0.3, look: { A: '#a9e2e6', B: '#8ccfd8', C: '#c9f0f0', bands: 2, turb: 0.15, scale: 2, cAmt: 0.15 } },
  { k: 'neptune', label: 'Neptune', a: 30.07, P: 164.8, L0: 304.88, rad: 0.29, look: { A: '#3257d4', B: '#4d80f2', C: '#27399a', bands: 3, turb: 0.5, scale: 2.4, cAmt: 0.4 } },
  { k: 'interstellar', label: 'Interstellar space', rad: 0.09 },
];
const HOME = { ground: 'earth', sub: 'earth', earth: 'earth' };
export const bodyOf = band => HOME[band] || band;

const NOISE = `
float h3(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return 0.55*vn(p)+0.3*vn(p*2.1+3.1)+0.15*vn(p*4.3+7.7); }`;
const PL_V = 'varying vec3 vP; varying vec3 vN; varying vec3 vW; void main(){ vP=normalize(position); vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
const PL_F = `precision highp float;
uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uBands; uniform float uTurb; uniform float uScale; uniform float uCAmt; uniform float uCap; uniform vec3 uL;
varying vec3 vP; varying vec3 vN; varying vec3 vW;
${NOISE}
void main(){
  float n=fbm(vP*uScale+4.0);
  float band=0.5+0.5*sin(vP.y*uBands*3.14159+(n-0.5)*uTurb*6.0);
  vec3 col=mix(uA,uB,uBands>0.5?band:n);
  col=mix(col,uC,smoothstep(0.5,0.78,fbm(vP*uScale*0.6+15.0))*uCAmt);
  if(uCap>0.0) col=mix(col,vec3(0.95),smoothstep(uCap,uCap+0.06,abs(vP.y)+0.06*n));
  vec3 N=normalize(vN); float d=dot(N,normalize(uL)); float lit=smoothstep(-0.1,0.45,d);
  float f=pow(1.0-max(dot(N,normalize(cameraPosition-vW)),0.0),3.0);
  gl_FragColor=vec4(col*(0.07+1.0*lit)+col*f*0.25*lit,1.0);
}`;
const SUN_F = `precision highp float; uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vW;
${NOISE}
void main(){ float n=fbm(vP*4.0+vec3(0.0,uTime*0.08,uTime*0.05)); float f=max(dot(normalize(vN),normalize(cameraPosition-vW)),0.0);
  vec3 c=mix(vec3(1.0,0.55,0.12),vec3(1.0,0.93,0.6),n)*(0.75+0.45*f); gl_FragColor=vec4(c,1.0); }`;
const RING_V = 'varying float vR; varying vec3 vW; void main(){ vR=length(position.xy); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
const RING_F = 'precision highp float; uniform float uIn; uniform float uOut; varying float vR; void main(){ float u=(vR-uIn)/(uOut-uIn); float a=0.55+0.35*sin(u*38.0)*sin(u*11.0+1.0); a*=smoothstep(0.0,0.05,u)*smoothstep(1.0,0.94,u); a*=1.0-0.85*smoothstep(0.035,0.0,abs(u-0.62)); gl_FragColor=vec4(vec3(0.86,0.78,0.6)*(0.7+0.3*u),a*0.85); }';

export class Solar {
  constructor(stage, THREE) {
    this.stage = stage; this.T3 = THREE; this.T = NOW; this.dirty = true; this.playing = null; this.follow = null;
    const scene = this.scene = new THREE.Scene(); this.stars = makeStars(1400); scene.add(this.stars);
    const inv = () => stage.invalidate(), V = () => new THREE.Vector3();
    this.bodies = []; this.byKey = {};
    this.sunU = { uTime: { value: 0 } };
    for (const b of BODIES) {
      const o = { ...b, pos: V(), R: b.a ? RS(b.a) : 0 }; let mesh;
      if (b.k === 'sun') {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(b.rad, 32, 20), new THREE.ShaderMaterial({ uniforms: this.sunU, vertexShader: PL_V, fragmentShader: SUN_F }));
        const glow = makeHalo(b.rad * 2.1, '#ffb347'); mesh.add(glow);
      } else if (b.k === 'earth') { mesh = makeGlobe(b.rad, 'earth', inv, 40); mesh.rotation.z = 0.41; const h = makeHalo(b.rad * 1.22); mesh.add(h); }
      else if (b.k === 'moon') mesh = makeGlobe(b.rad, 'moon', inv, 20);
      else if (b.k === 'lagrange' || b.k === 'interstellar') mesh = new THREE.Mesh(new THREE.OctahedronGeometry(b.rad), new THREE.MeshBasicMaterial({ color: b.k === 'lagrange' ? 0xb79cff : 0xffc857, wireframe: true }));
      else {
        const L = b.look, u = { uA: { value: new THREE.Color(L.A) }, uB: { value: new THREE.Color(L.B) }, uC: { value: new THREE.Color(L.C) }, uBands: { value: L.bands || 0 }, uTurb: { value: L.turb || 0 }, uScale: { value: L.scale || 3 }, uCAmt: { value: L.cAmt || 0 }, uCap: { value: L.cap || 0 }, uL: { value: V() } };
        mesh = new THREE.Mesh(b.k === 'small' ? new THREE.IcosahedronGeometry(b.rad, 1) : new THREE.SphereGeometry(b.rad, 32, 20), new THREE.ShaderMaterial({ uniforms: u, vertexShader: PL_V, fragmentShader: PL_F }));
        o.u = u;
        if (b.ring) { const ri = b.rad * 1.3, ro = b.rad * 2.3, ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 72, 1), new THREE.ShaderMaterial({ uniforms: { uIn: { value: ri }, uOut: { value: ro } }, vertexShader: RING_V, fragmentShader: RING_F, transparent: true, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2 + 0.3; ring.rotation.y = 0.2; mesh.add(ring); }
      }
      o.mesh = mesh; scene.add(mesh); this.bodies.push(o); this.byKey[b.k] = o;
      // orbit circle
      if (o.R) { const pts = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * 6.2832; pts.push(new THREE.Vector3(o.R * Math.cos(a), 0, o.R * Math.sin(a))); } scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: b.k === 'earth' ? 0x6ec8ff : 0xb9c2e8, transparent: true, opacity: b.k === 'earth' ? 0.4 : b.k === 'small' ? 0.08 : 0.2, depthWrite: false }))); }
    }
    // heliopause (schematic) and the asteroid belt
    { const pts = [], R = 13.6; for (let i = 0; i < 120; i++) if (i % 2 === 0) { const a = i / 120 * 6.2832, b = (i + 1) / 120 * 6.2832; pts.push(new THREE.Vector3(R * Math.cos(a), 0, R * Math.sin(a)), new THREE.Vector3(R * Math.cos(b), 0, R * Math.sin(b))); } scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.3 }))); }
    { const n = 700, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * 6.2832, r = RS(2.2 + Math.random() * 1.2); p.set([r * Math.cos(a), (Math.random() - 0.5) * 0.12, r * Math.sin(a)], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9a9388, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }))); }
    // ---- who went where
    this.by = new Map(BODIES.map(b => [b.k, []]));
    const arcs = this.arcs = [], pair = new Map(), SEG = 26;
    for (const r of [...D.missions].sort((a, b) => (a._t0 ?? 9e9) - (b._t0 ?? 9e9))) {
      const d = r._dial, home = bodyOf(r._band);
      const stops = d && r.path ? [...new Set(r.path.map(p => bodyOf(p[1])))] : [home];
      for (const s of new Set(stops)) this.by.get(s) && this.by.get(s).push(r);
      if (!d || home === 'earth') continue;
      const legs = []; let from = 'earth';
      for (const s of stops) { if (s === from || !this.byKey[s]) continue; const key = from + '>' + s, k = pair.get(key) || 0; pair.set(key, k + 1); legs.push({ a: from, b: s, k }); from = s; }
      if (!legs.length) continue;
      const n = legs.length * SEG + 1;
      arcs.push({ id: r.id, rec: r, legs, n, world: new Float32Array(n * 3), kind: d.ghost || d.future ? 1 : 0, t0: r._t0, end: d.ghost ? null : d.end, ghost: d.ghost, future: d.future });
    }
    this.SEG = SEG;
    this.fat = new FatLines(arcs, fatMaterial(stage.shared, { width: 2.6, dash: 5 })); this.fat.mesh.renderOrder = 2; scene.add(this.fat.mesh);
    for (const o of this.bodies) { const n = this.by.get(o.k).length; o.lab = stage.label(o.pos, `<b>${o.k === 'lagrange' ? 'L1 / L2' : o.k === 'small' ? 'Asteroids' : o.label}</b>${n ? `<i>${n}</i>` : ''}`, 'body', 'solar'); o.lab.pri = o.k === 'moon' || o.k === 'lagrange' ? 2 : 1; o.lab.lift = o.rad; }
    this._colors = [() => '#ffc857', null, null];
    this._place(); this._arcs(); this._paint();
  }
  arcOf(id) { return this.arcs.find(a => a.id === id && a.shown) || null; }
  style(colorFn, match, focus) { this._colors = [colorFn, match, focus]; this._paint(); }
  setYear(T) { this.T = Math.max(1957, Math.min(2036, T)); this.dirty = true; this.stage.invalidate(); }
  play(done) { this.playing = { done }; this.T = 1958; this.dirty = true; }
  stop() { if (this.playing) { const d = this.playing.done; this.playing = null; d && d(); } }
  travel(k) {
    const b = this.byKey[k]; if (!b) return; this.follow = b; const g = this.stage.cams.solar.goal;
    g.dist = k === 'sun' ? 8 : k === 'earth' ? 3.4 : k === 'moon' || k === 'lagrange' ? 2.6 : Math.max(2.2, b.rad * 16); g.pol = 1.2; this.stage.invalidate();
  }
  _place() {
    const T = this.T, V3 = this.T3.Vector3;
    for (const o of this.bodies) {
      if (o.P) { const L = (o.L0 + 360 / o.P * (T - 2000)) * Math.PI / 180; o.pos.set(o.R * Math.cos(L), 0, -o.R * Math.sin(L)); }
    }
    const e = this.byKey.earth.pos, m = T * 13.37 * 0.35;
    this.byKey.moon.pos.set(e.x + 0.62 * Math.cos(m), 0.04, e.z + 0.62 * Math.sin(m));
    const out = new V3(e.x, 0, e.z).normalize(); this.byKey.lagrange.pos.set(e.x + out.x * 1.0, 0.3, e.z + out.z * 1.0);
    this.byKey.interstellar.pos.set(14.2 * Math.cos(-1.28), 1.6, 14.2 * Math.sin(-1.28));
    for (const o of this.bodies) {
      o.mesh.position.copy(o.pos);
      if (o.u) o.u.uL.value.set(-o.pos.x, -o.pos.y, -o.pos.z);
      if (o.k === 'earth' || o.k === 'moon') o.mesh.userData.u.uL.value.set(-o.pos.x, 0.0001, -o.pos.z);
    }
    this.byKey.earth.mesh.rotation.y = T * 40;
  }
  _arcs() {
    const SEG = this.SEG, V3 = this.T3.Vector3, a = new V3(), b = new V3(), c = new V3(), dir = new V3(), side = new V3(), up = new V3(0, 1, 0);
    for (const arc of this.arcs) {
      const w = arc.world; let o = 0;
      arc.legs.forEach((leg, li) => {
        a.copy(this.byKey[leg.a].pos); b.copy(this.byKey[leg.b].pos); dir.subVectors(b, a); const L = dir.length() || 1; dir.normalize();
        side.crossVectors(dir, up); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
        const f1 = (leg.k * 0.618034) % 1, f2 = (leg.k * 0.381966 + 0.19) % 1;
        c.copy(a).add(b).multiplyScalar(0.5).addScaledVector(up, L * (0.1 + 0.42 * f1)).addScaledVector(side, L * 0.55 * (f2 - 0.5));
        for (let i = li ? 1 : 0; i <= SEG; i++) { const u = i / SEG, v = 1 - u; w[o++] = v * v * a.x + 2 * v * u * c.x + u * u * b.x; w[o++] = v * v * a.y + 2 * v * u * c.y + u * u * b.y; w[o++] = v * v * a.z + 2 * v * u * c.z + u * u * b.z; }
      });
    }
    this.arcs.forEach((x, i) => this.fat.write(i)); this.fat.moved();
  }
  _paint() {
    const [colorFn, match, focus] = this._colors, c = new this.T3.Color(), T = this.T;
    this.arcs.forEach((a, i) => {
      a.shown = a.ghost || a.future ? T >= Math.min(a.t0, NOW) - 0.01 : a.t0 <= T;
      const inM = !match || match.has(a.id), inF = !focus || focus.has(a.id); a.vis = inM && inF;
      const live = a.end != null && a.end >= T - 0.01;
      c.set(colorFn(a.rec)); this.fat.paint(i, c, !a.shown ? 0 : !inM ? 0.04 : !inF ? 0.1 : a.kind ? 0.5 : live ? 0.95 : 0.4);
    });
    this.fat.painted(); this.stage.invalidate();
  }
  update(dt, goal) {
    this.sunU.uTime.value += dt;
    if (this.playing) {
      this.T += dt * (NOW - 1958) / (this.stage.reduced ? 0.01 : 30); this.dirty = true;
      if (this.T >= NOW) { this.T = NOW; const d = this.playing.done; this.playing = null; d && d(); }
      this.stage.emit('solarYear', this.T);
    }
    if (this.dirty) { this.dirty = false; this._place(); this._arcs(); this._paint(); if (this.stage.selId) this.stage.select(this.stage.selId); }
    const far = this.stage.cam.dist > 16; this.byKey.moon.lab.hide = this.byKey.lagrange.lab.hide = far;
    if (this.follow) { goal.tx = this.follow.pos.x; goal.ty = this.follow.pos.y; goal.tz = this.follow.pos.z; }
  }
}
