import * as THREE from 'three';
import { mulberry32, clamp, smooth, mix, V3, fbm, mkCanvas } from '../core.js';
import { farScene, atmo, skyMat, fog } from '../atmosphere.js';
import { heightAt, forestDensity, LAKE } from './terrain.js';
import { extraHouses, extraBuilders, fade } from './suburbs.js';
import { VARIANT, makeTree } from './impostors.js';

/* ======================================================================
   The lake (arc 5) — east of the station, 1.3–3.7 km away, 22 m below eye.
   Water: a custom shader. Real reflections would mean rendering the world
   twice, so instead we bake, for each viewing direction from the station,
   how far away the far shore is and how tall its treeline stands. The shader
   then works out where the mirrored shore must appear (the dark band under
   the far bank) and shows the sky everywhere else, with animated ripples,
   a moon path at night and sun glitter at dawn.
   Also: drifting mist, a jetty and boatshed on the near shore, a capsized
   dinghy, and a handful of houses around the shores.
   ====================================================================== */
const AZ0 = 0.9, AZ1 = 2.5, NAZ = 256;
let rng = mulberry32(55);
const R = (a, b) => a + (b - a) * rng();
const lakeU = {
  tShore: { value: null }, tNoise: { value: null }, uTime: { value: 0 }, uWaterY: { value: LAKE.y },
  uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunDir: { value: new V3() }, uMoonDir: { value: new V3() },
  uNight: { value: 1 }, uSunVis: { value: 1 }, uShoreCol: { value: new THREE.Color() }, uRain: { value: 0 },
};

// for each azimuth: distance to the far shore and the height of what stands on it
function bakeShore() {
  const data = new Uint8Array(NAZ * 4);
  for (let i = 0; i < NAZ; i++) {
    const az = AZ0 + (AZ1 - AZ0) * i / (NAZ - 1), sx = Math.sin(az), sz = -Math.cos(az);
    let r = 300, wet = false, D = 0, H = 0;
    for (; r < 9000; r += 12) { const h = heightAt(sx * r, sz * r); if (!wet && h < LAKE.y - 0.3) wet = true; else if (wet && h > LAKE.y + 0.3) { D = r; break; } }
    if (D) { for (let q = D; q < D + 600; q += 15) { const x = sx * q, z = sz * q; const h = heightAt(x, z) - LAKE.y + 18 * smooth(0.25, 0.6, forestDensity(x, z)); H = Math.max(H, h * D / q); } }
    data[i * 4] = clamp(D / 9000, 0, 1) * 255; data[i * 4 + 1] = clamp(H / 200, 0, 1) * 255; data[i * 4 + 2] = wet ? 255 : 0; data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, NAZ, 1); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
function rippleNoise() {
  const N = 256, c = mkCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4;
    d[k] = (fbm(x / N * 8, y / N * 8, 4, 8, 8) * 0.5 + 0.5) * 255; d[k + 1] = (fbm(x / N * 8 + 5, y / N * 8 + 9, 4, 8, 8) * 0.5 + 0.5) * 255; d[k + 2] = 0; d[k + 3] = 255; }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function waterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    fog: true,
    vertexShader: `varying vec3 vWP;
      #include <fog_pars_vertex>
      void main(){vec4 wp=modelMatrix*vec4(position,1.0);vWP=wp.xyz;vec4 mvPosition=viewMatrix*wp;gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D tShore,tNoise;uniform float uTime,uWaterY,uNight,uSunVis,uRain;uniform vec3 uZen,uHor,uSunDir,uMoonDir,uShoreCol;varying vec3 vWP;
      #include <fog_pars_fragment>
      void main(){
        vec3 V=normalize(vWP-cameraPosition);
        float d=length(vWP.xz), az=atan(vWP.x,-vWP.z);
        vec4 sh=texture2D(tShore,vec2((az-${AZ0.toFixed(3)})/${(AZ1 - AZ0).toFixed(3)},0.5));
        float D=sh.r*9000.0, H=sh.g*200.0;
        // ripples: two scrolling noise layers, stronger in rain
        vec2 p=vWP.xz;
        vec2 n1=texture2D(tNoise,p/38.0+vec2(uTime*0.012,uTime*0.007)).rg-0.5, n2=texture2D(tNoise,p/11.0-vec2(uTime*0.02,-uTime*0.016)).rg-0.5;
        float amp=0.0045+0.03*uRain;
        vec3 N=normalize(vec3((n1.x+n2.x*0.6)*amp,1.0,(n1.y+n2.y*0.6)*amp));
        vec3 Rf=reflect(V,N);
        // does the reflected ray hit the far bank?
        float shoreAng=H/max(D-d,1.0);
        float shore=(D>d)?smoothstep(-0.0015,0.0015,shoreAng-Rf.y):0.0;
        vec3 sky=mix(uHor,uZen,pow(clamp(Rf.y,0.0,1.0),0.55));
        vec3 col=mix(sky,uShoreCol,shore*0.92);
        float fres=0.02+0.98*pow(1.0-max(dot(-V,N),0.0),5.0);
        col=mix(vec3(0.008,0.012,0.014),col,fres);
        float sg=pow(max(dot(Rf,uSunDir),0.0),350.0)*uSunVis*step(-0.02,uSunDir.y);
        float mg=pow(max(dot(Rf,uMoonDir),0.0),220.0)*uNight;
        col+=vec3(1.0,0.82,0.6)*sg*7.0+vec3(0.75,0.82,1.0)*mg*2.2*(1.0-shore);
        gl_FragColor=vec4(col,1.0);
        #include <fog_fragment>
      }`,
  });
}

// ---- shore features, queued into the suburb kit (same materials, same draw calls)
function shorePoint(az, extra = 10) {   // walk out from the lake centre until on dry land
  const dx = Math.cos(az), dz = Math.sin(az) / 1.35;
  for (let r = LAKE.r * 0.7; r < LAKE.r * 2; r += 4) { const x = LAKE.x + dx * r, z = LAKE.z + dz * r; if (heightAt(x, z) > LAKE.y + 1.2) return [LAKE.x + dx * (r + extra), LAKE.z + dz * (r + extra), r]; }
  return null;
}
export function planLake() {
  rng = mulberry32(55);
  // houses around the shores, facing the water (east shore ones face the station)
  const spots = [-1.2, -0.9, -0.55, -0.2, 0.15, 0.4, 0.75, 1.05, 1.35, 2.3, 2.6];
  for (const a of spots) {
    if (rng() < 0.15) continue;
    const s = shorePoint(a + R(-0.06, 0.06), R(14, 40)); if (!s) continue;
    const face = new V3(LAKE.x - s[0], 0, LAKE.z - s[1]).normalize();
    const sr = rng(); const state = sr < 0.15 ? 'burned' : sr < 0.22 ? 'gone' : sr < 0.5 ? 'damaged' : sr < 0.65 ? 'boarded' : 'intact';
    extraHouses.push({ x: s[0], z: s[1], face, style: rng() < 0.6 ? 'bungalow' : 'state', state, far: false });
  }
  // jetty + boatshed + dinghy on the near (west) shore, the part closest to the station
  extraBuilders.push((chunkFor, house, Rr, trees) => {
    const s = shorePoint(Math.PI, -2); if (!s) return;
    const [x, z] = s, A = chunkFor(x, z), out = new V3(1, 0, 0), side = new V3(0, 0, 1);
    const wood = [0.32, 0.27, 0.2], dark = [0.17, 0.14, 0.11];
    // jetty: deck planks on piles, out into the water, last section broken and tilted
    for (let k = 0; k < 9; k++) {
      const c = new V3(x + k * 4 + 2, LAKE.y + 0.9, z + 18);
      if (k === 7) { A.solids.quad(c.clone().add(new V3(-2, -0.2, -1)), c.clone().add(new V3(2, -1.4, -1)), c.clone().add(new V3(2, -1.4, 1)), c.clone().add(new V3(-2, -0.2, 1)), [0, 0, 1, 1], wood); continue; }
      if (k === 8) continue;
      A.solids.box(c, out, side, 2, 0.08, 1.0, fade(wood, Rr(0, 0.3)));
      for (const sz of [-0.9, 0.9]) A.solids.box(c.clone().add(new V3(1.8, -1.6, sz)), out, side, 0.12, 1.6, 0.12, dark);
    }
    // boatshed on the water's edge: weatherboard shed, iron roof, doors facing the lake
    house(A, x - 4, z - 6, out.clone(), 'bungalow', Rr(0, 1) < 0.5 ? 'damaged' : 'boarded', false);
    // capsized dinghy
    const b = new V3(x + 26, LAKE.y + 0.1, z + 5); A.solids.box(b, out, side, 1.8, 0.25, 0.7, [0.55, 0.52, 0.48]);
    // flax and cabbage trees on the shore
    for (let k = 0; k < 10; k++) trees.push(makeTree(x + Rr(-25, 5), z + Rr(-40, 45), Rr(0, 1) < 0.5 ? VARIANT.cabbage[0] : VARIANT.fern[0], Rr(0.7, 1.1)));
  });
}

let water, mists = [];
export function buildLake() {
  lakeU.tShore.value = bakeShore(); lakeU.tNoise.value = rippleNoise();
  const m = waterMaterial(); Object.assign(m.uniforms, lakeU);
  const g = new THREE.CircleGeometry(LAKE.r * 1.6, 128); g.rotateX(-Math.PI / 2); g.scale(1, 1, 1 / 1.35); g.translate(LAKE.x, LAKE.y, LAKE.z);
  water = new THREE.Mesh(g, m); farScene.add(water);
  // mist: soft banks hanging low over the water, facing the station
  const c = mkCanvas(256, 64), cg = c.getContext('2d'), img = cg.createImageData(256, 64), d = img.data;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 256; x++) { const k = (y * 256 + x) * 4; const v = (fbm(x / 40, y / 20, 4) * 0.5 + 0.5) * Math.sin(Math.PI * y / 63) * Math.sin(Math.PI * x / 255);
    d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = clamp(v * 1.6 - 0.25, 0, 1) * 255; }
  cg.putImageData(img, 0, 0); const mt = new THREE.CanvasTexture(c);
  for (let i = 0; i < 9; i++) {
    const a = R(-0.9, 0.9) + Math.PI, rr = LAKE.r * R(0.1, 0.85);
    const x = LAKE.x + Math.cos(a + Math.PI) * rr * R(-1, 1), z = LAKE.z + Math.sin(a) * rr * 0.7;
    const mat = new THREE.MeshBasicMaterial({ map: mt, transparent: true, depthWrite: false, opacity: 0, color: 0xffffff, fog: true });
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(R(250, 600), R(10, 22)), mat);
    pl.position.set(x, LAKE.y + R(3, 7), z); pl.lookAt(0, LAKE.y + 5, 0); farScene.add(pl);
    mists.push({ pl, base: pl.position.clone(), ph: R(0, 6.28), sp: R(0.5, 1.5) });
  }
}
export function updateLake(t, rain) {
  if (!water) return;
  const u = lakeU, s = skyMat.uniforms;
  u.uTime.value = t; u.uZen.value.copy(s.uZen.value); u.uHor.value.copy(s.uHor.value); u.uSunDir.value.copy(atmo.sunDir); u.uMoonDir.value.copy(atmo.moonDir);
  u.uNight.value = s.uNight.value; u.uSunVis.value = s.uSunVis.value; u.uRain.value = rain;
  // reflected far bank: dark bush, lifted towards the haze colour
  u.uShoreCol.value.setRGB(0.02, 0.03, 0.02).lerp(fog.color, 0.25).multiplyScalar(1 - 0.6 * atmo.night);
  // mist thickest in the small hours and at dawn, gone by mid-morning
  const e = atmo.sunElev, mistK = (1 - smooth(4, 16, e)) * (0.55 + 0.45 * atmo.night);
  for (const m of mists) { m.pl.material.opacity = mistK * (0.35 + 0.15 * Math.sin(t * 0.05 + m.ph)); m.pl.material.color.copy(fog.color).lerp(new THREE.Color(1, 1, 1), 0.25 * (1 - atmo.night));
    m.pl.position.x = m.base.x + Math.sin(t * 0.01 * m.sp + m.ph) * 60; }
}
