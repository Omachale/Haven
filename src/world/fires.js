import * as THREE from 'three';
import { clamp, smooth, mix, mulberry32, windU } from '../core.js';
import { farScene, atmo } from '../atmosphere.js';
import { groundAt, LAKE } from './terrain.js';
import { suburbLayout } from './suburbs.js';
import { townLayout } from './town.js';

/* ======================================================================
   Distant fires (arc 7)
   A few things are still burning out there: two or three houses in the
   suburbs, the burned block in town, and one small fire on the far side of
   the lake (who lit it?). Each fire is
     - a cluster of flickering flame cards (additive, procedural noise),
     - a soft glow (night only),
     - a smoke column leaning with the wind, grey by day, lit orange from
       below at night.
   They give the night something to see by, and the creatures something to
   pass in front of.
   ====================================================================== */

export const fires = [];   // { x, y, z, size, kind }
const rng = mulberry32(4242);
const R = (a, b) => a + (b - a) * rng();

function chooseFires() {
  fires.length = 0;
  // suburbs: burned houses that are near enough to read through binoculars, spread apart
  const cands = suburbLayout.burned.filter(h => h.v > 450 && h.v < 1700).sort(() => rng() - 0.5);
  for (const h of cands) {
    if (fires.length >= 3) break;
    if (fires.some(f => Math.hypot(f.x - h.x, f.z - h.z) < 350)) continue;
    fires.push({ x: h.x, z: h.z, y: groundAt(h.x, h.z), size: R(0.8, 1.2), kind: 'house' });
  }
  // town: the burned block is still smouldering
  for (const [x, z] of townLayout.burnedBlock) fires.push({ x, z, y: groundAt(x, z), size: R(0.9, 1.3), kind: 'town' });
  // a small fire across the lake, near the far shore
  const a = 1.52, sx = Math.sin(a), sz = -Math.cos(a);
  for (let r = 1500; r < 5000; r += 10) { const y = groundAt(sx * r, sz * r); if (y > LAKE.y + 1.5) { const rr = r + 25; fires.push({ x: sx * rr, z: sz * rr, y: groundAt(sx * rr, sz * rr), size: 0.35, kind: 'camp' }); break; } }
}

// ---------------------------------------------------------------- shaders
const NOISE = `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.1 + 3.7) * 0.3 + vn(p * 4.3 - 1.3) * 0.15; }`;
// additive things must fade towards black in fog, not towards the fog colour
const FOG_ADD = `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float ff = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb *= 1.0 - ff;
  #endif`;
const VS = `
  attribute float aSeed, aSize; attribute vec3 aCentre;
  uniform float uTime; uniform vec3 uWindDir; uniform float uWind;
  varying vec2 vUv; varying float vSeed;
  #include <fog_pars_vertex>
  void main(){
    vUv = uv; vSeed = aSeed;
    vec3 p = position;
    #ifdef SMOKE
      // the column leans downwind as it rises
      p.xz += uWindDir.xz * pow(clamp(uv.y, 0.0, 1.0), 1.6) * (14.0 + 18.0 * uWind) / max(aSize, 0.2);
    #endif
    // face the station (the only viewpoint)
    vec3 fwd = normalize(vec3(-aCentre.x, 0.0, -aCentre.z)), right = normalize(cross(vec3(0, 1, 0), fwd));
    vec3 wp = aCentre + (right * p.x + vec3(0, p.y, 0) + fwd * p.z) * aSize;
    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

function flameMat() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uWindDir: windU.uWindDir, uWind: windU.uWind, uDay: { value: 0 } }]),
    fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: VS,
    fragmentShader: `uniform float uTime, uDay; varying vec2 vUv; varying float vSeed;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        vec2 q = clamp(vUv, 0.0, 1.0); /* with MSAA, edge pixels can see uv slightly outside 0..1, and pow() of a negative is NaN */ float x = (q.x - 0.5) * 2.0;
        // tongues: noise rising fast, cut by a narrowing envelope, broken up again at a finer scale
        float n = fbm(vec2(q.x * 4.0 + vSeed, q.y * 3.0 - uTime * 2.6 - vSeed));
        float n2 = vn(vec2(q.x * 11.0 - vSeed, q.y * 8.0 - uTime * 4.0));
        float env = max(0.0, 1.0 - pow(abs(x), 1.6)) * (1.0 - q.y);
        float f = smoothstep(0.32, 0.62, env + (n - 0.55) * 0.95 - q.y * 0.25) * (0.55 + 0.45 * n2);
        f *= smoothstep(0.0, 0.08, q.y);
        float flick = 0.7 + 0.3 * vn(vec2(uTime * 7.0, vSeed));
        vec3 col = mix(vec3(0.75, 0.12, 0.02), vec3(1.0, 0.5, 0.12), smoothstep(0.25, 0.8, f));
        col = mix(col, vec3(1.0, 0.82, 0.45), smoothstep(0.8, 1.0, f) * 0.6);
        gl_FragColor = vec4(col * f * flick * mix(1.5, 0.8, uDay), 1.0);
        ${FOG_ADD}
      }`,
  });
}
function glowMat() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uWindDir: windU.uWindDir, uWind: windU.uWind, uNight: { value: 1 } }]),
    fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: VS,
    fragmentShader: `uniform float uTime, uNight; varying vec2 vUv; varying float vSeed;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        vec2 d = (vUv - vec2(0.5, 0.3)) * vec2(1.0, 1.25); float r = length(d);
        float g = exp(-r * r * 18.0) * 0.32 + exp(-r * 6.0) * 0.06;
        float flick = 0.8 + 0.2 * vn(vec2(uTime * 3.5, vSeed * 3.0));
        gl_FragColor = vec4(vec3(1.0, 0.36, 0.08) * g * flick * uNight, 1.0);
        ${FOG_ADD}
      }`,
  });
}
function smokeMat() {
  return new THREE.ShaderMaterial({
    defines: { SMOKE: '' },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uWindDir: windU.uWindDir, uWind: windU.uWind, uNight: { value: 1 }, uSky: { value: new THREE.Color() } }]),
    fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: VS,
    fragmentShader: `uniform float uTime, uNight; uniform vec3 uSky; varying vec2 vUv; varying float vSeed;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        vec2 q = clamp(vUv, 0.0, 1.0); /* with MSAA, edge pixels can see uv slightly outside 0..1, and pow() of a negative is NaN */ float x = (q.x - 0.5) * 2.0;
        float width = mix(0.22, 0.95, pow(q.y, 0.7));          // narrow at the base, spreading as it rises
        float n = fbm(vec2(q.x * 4.0 + vSeed, q.y * 3.0 - uTime * 0.18 - vSeed));
        float n2 = fbm(vec2(q.x * 9.0 - vSeed, q.y * 7.0 - uTime * 0.35));
        float body = 1.0 - smoothstep(width * 0.35, width, abs(x + (n - 0.5) * 0.5));
        float a = body * smoothstep(0.0, 0.08, q.y) * (1.0 - smoothstep(0.45, 1.0, q.y)) * smoothstep(0.25, 0.75, n * 0.6 + n2 * 0.6);
        a = clamp(a * 0.85, 0.0, 0.85);
        vec3 col = mix(vec3(0.11, 0.105, 0.1), uSky * 0.5, 0.3) * (0.7 + 0.5 * n2);
        col = mix(col, vec3(0.015, 0.013, 0.012), uNight * 0.9);
        col += vec3(1.0, 0.33, 0.07) * pow(1.0 - q.y, 14.0) * uNight * 0.55 * (0.4 + 0.6 * n2);   // lit from the flames just below
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- build
const mats = {};
function cards(list, mat, w, h, y0) {
  const base = new THREE.PlaneGeometry(w, h).translate(0, h / 2 + y0, 0);
  const g = new THREE.InstancedBufferGeometry().copy(base); g.instanceCount = list.length;
  const C = new Float32Array(list.length * 3), S = new Float32Array(list.length), Z = new Float32Array(list.length);
  list.forEach((c, i) => { C.set([c.x, c.y, c.z], i * 3); S[i] = c.seed; Z[i] = c.size; });
  g.setAttribute('aCentre', new THREE.InstancedBufferAttribute(C, 3));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(S, 1));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(Z, 1));
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; farScene.add(m); return m;
}
export function buildFires() {
  chooseFires();
  const flames = [], glows = [], smokes = [];
  for (const f of fires) {
    const n = f.kind === 'camp' ? 2 : 6;
    for (let i = 0; i < n; i++) flames.push({ x: f.x + R(-5, 5) * f.size, y: f.y - 0.5, z: f.z + R(-5, 5) * f.size, seed: rng() * 50, size: f.size * R(0.7, 1.2) });
    glows.push({ x: f.x, y: f.y, z: f.z, seed: rng() * 50, size: f.size });
    if (f.kind !== 'camp') smokes.push({ x: f.x, y: f.y + 3, z: f.z, seed: rng() * 50, size: f.size });
  }
  mats.flame = flameMat(); mats.glow = glowMat(); mats.smoke = smokeMat();
  for (const m of Object.values(mats)) { m.uniforms.uWindDir = windU.uWindDir; m.uniforms.uWind = windU.uWind; }   // share, don't copy
  const sm = cards(smokes, mats.smoke, 34, 110, 0); sm.renderOrder = 2;
  const gl = cards(glows, mats.glow, 46, 30, -4); gl.renderOrder = 3;
  const fl = cards(flames, mats.flame, 6, 7.5, 0); fl.renderOrder = 4;
  console.log('fires', JSON.stringify(fires.map(f => [f.kind, Math.round(f.x), Math.round(f.z)])));
}
export function updateFires(t, skyCol) {
  if (!mats.flame) return;
  for (const m of Object.values(mats)) m.uniforms.uTime.value = t;
  mats.glow.uniforms.uNight.value = atmo.night;
  mats.smoke.uniforms.uNight.value = atmo.night;
  mats.flame.uniforms.uDay.value = 1 - atmo.night;
  if (skyCol) mats.smoke.uniforms.uSky.value.copy(skyCol);
}
