import * as THREE from 'three';
import { params, renderer, scene, world, clamp, smooth, mix } from './core.js';
import { weather } from './weather.js';
import { moths } from './sky.js';

/* ======================================================================
   Atmosphere: far scene, sky, sun & moon, time of day, haze
   - The world is drawn in two layers: farScene (terrain, mountains, distant
     forest; drawn first with farCam, near=20 m far=30 km) then the near
     station scene on top (depth cleared between). See post.js.
   - Both scenes share ONE FogExp2 so the haze matches at the seam.
   - Southern hemisphere: the sun rises in the east (+x), crosses the
     NORTH (-z, behind the mountains at noon) and sets in the west (-x).
   ====================================================================== */
export const farScene = new THREE.Scene();
export const farCam = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 20, 32000);
export const fog = new THREE.FogExp2(0x10161f, 0.0001);
scene.fog = fog; farScene.fog = fog;
scene.background = null;

export const SKY_R = 24000;
export let skyMat, skyMesh;
export const atmo = {
  sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(-0.32, Math.sin(THREE.MathUtils.degToRad(26)), -0.9).normalize(),
  sunElev: 0, night: 1, lastCaptureTime: -99, dirty: true, dirtyAt: 0,
  dirNear: null, hemiNear: null, dirFar: null, hemiFar: null,
};

// colour keyframes by sun elevation (degrees)
const K = [
  { e: -18, zen: 0x020306, hor: 0x10161f, fog: 0x10161f, glow: 0x000000, sun: 0x8ea6d6, sunI: 0.0, hs: 0x3a4e6a, hg: 0x0d0c0a, hI: 1.5, cloud: 0x0b0f16, exp: 1.0 },
  { e: -7,  zen: 0x07101f, hor: 0x283349, fog: 0x1f2738, glow: 0x5a3a3a, sun: 0x8ea6d6, sunI: 0.0, hs: 0x4a5f85, hg: 0x14120f, hI: 1.6, cloud: 0x1a2030, exp: 1.0 },
  { e: -1,  zen: 0x1a2f55, hor: 0xc07f58, fog: 0x6e6670, glow: 0xff8a4a, sun: 0xff7a3a, sunI: 0.3, hs: 0x7c88a8, hg: 0x2a2420, hI: 1.3, cloud: 0x6a5a60, exp: 0.95 },
  { e: 6,   zen: 0x2e5088, hor: 0xe2aa80, fog: 0xa89a90, glow: 0xffb070, sun: 0xffb877, sunI: 2.0, hs: 0xa0b4d2, hg: 0x40382c, hI: 1.3, cloud: 0xc0a6a0, exp: 0.9 },
  { e: 22,  zen: 0x3a66a3, hor: 0xb7c5d2, fog: 0xa7b5c2, glow: 0xfff0d0, sun: 0xfff0dc, sunI: 3.0, hs: 0xb4c8de, hg: 0x585040, hI: 1.5, cloud: 0xd8dde2, exp: 0.85 },
  { e: 60,  zen: 0x3762a0, hor: 0xb4c4d2, fog: 0xa5b4c2, glow: 0xfff4e0, sun: 0xfff4e6, sunI: 3.3, hs: 0xb4c8de, hg: 0x5a5242, hI: 1.6, cloud: 0xe0e4e8, exp: 0.85 },
];
const C = (h) => new THREE.Color(h);
const KC = K.map(k => ({ ...k, zen: C(k.zen), hor: C(k.hor), fog: C(k.fog), glow: C(k.glow), sun: C(k.sun), hs: C(k.hs), hg: C(k.hg), cloud: C(k.cloud) }));
const cur = { zen: new THREE.Color(), hor: new THREE.Color(), fog: new THREE.Color(), glow: new THREE.Color(), sun: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), cloud: new THREE.Color(), sunI: 0, hI: 0, exp: 1 };
function sampleKeys(e) {
  let i = 0; while (i < KC.length - 2 && e > KC[i + 1].e) i++;
  const a = KC[i], b = KC[i + 1], t = clamp((e - a.e) / (b.e - a.e), 0, 1);
  for (const k of ['zen', 'hor', 'fog', 'glow', 'sun', 'hs', 'hg', 'cloud']) cur[k].copy(a[k]).lerp(b[k], t);
  for (const k of ['sunI', 'hI', 'exp']) cur[k] = mix(a[k], b[k], t);
}

export function sunDirection(hours, out) {
  const a = (hours - 6) / 12 * Math.PI;                 // 0 at 6:00, PI at 18:00
  const elev = Math.sin(a) * THREE.MathUtils.degToRad(58); // max ~58 deg at noon
  const hx = Math.cos(a), hz = -Math.sin(a) * 0.85 - 0.15; // east -> north -> west
  const hl = Math.hypot(hx, hz) || 1;
  out.set(hx / hl * Math.cos(elev), Math.sin(elev), hz / hl * Math.cos(elev)).normalize();
  return THREE.MathUtils.radToDeg(elev);
}

export function buildAtmosphere() {
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
      uCloudCol: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uMoonDir: { value: atmo.moonDir },
      uNight: { value: 1 }, uCover: { value: 0.3 }, uSky: { value: 1 }, uSunVis: { value: 1 },
    },
    vertexShader: `varying vec3 vP;void main(){vP=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position=p.xyww;}`,
    fragmentShader: `varying vec3 vP;uniform vec3 uZen,uHor,uGlow,uCloudCol,uSunDir,uMoonDir;uniform float uTime,uNight,uCover,uSky,uSunVis;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}
      void main(){vec3 d=normalize(vP);float y=d.y;float hy=max(y,0.0);
        vec3 c=mix(uHor,uZen,pow(hy,0.55));
        if(y<0.0)c=uHor*(1.0-0.25*clamp(-y*5.0,0.0,1.0));
        float cs=max(dot(d,uSunDir),0.0);
        c+=uGlow*(pow(cs,6.0)*0.45+pow(cs,48.0)*0.6)*uSunVis;
        c+=uGlow*0.6*pow(cs,2.5)*exp(-hy*7.0)*uSunVis;
        c+=uGlow*smoothstep(0.99955,0.9998,cs)*18.0*uSunVis*step(-0.02,uSunDir.y);
        float cm=max(dot(d,uMoonDir),0.0);
        float moon=smoothstep(0.99986,0.99993,cm);
        c+=vec3(0.85,0.9,1.0)*(moon*2.2+pow(cm,300.0)*0.08+pow(cm,30.0)*0.015)*uNight;
        // stars
        vec3 sd=d*420.0;vec3 cell=floor(sd);float sh=h3(cell);
        float star=step(0.9965,sh)*smoothstep(0.5,0.0,length(fract(sd)-0.5))*(0.6+0.4*sin(uTime*(1.0+sh*4.0)+sh*50.0));
        // clouds
        vec2 uv=d.xz/(hy+0.18)*1.4+vec2(uTime*0.003,uTime*0.0015);
        float cl=smoothstep(0.62-uCover*0.55,0.95-uCover*0.4,fb(uv))*smoothstep(-0.02,0.25,y);
        c+=vec3(0.75,0.8,0.9)*star*uNight*smoothstep(0.02,0.25,y)*(1.0-cl)*0.9;
        c=mix(c,uCloudCol*(1.0+0.6*pow(cs,4.0)*uSunVis)+uGlow*0.25*pow(cs,3.0)*uSunVis,cl*0.92);
        c*=uSky;
        gl_FragColor=vec4(c,1.0);
        #include <colorspace_fragment>
      }`,
  });
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 48, 24), skyMat);
  skyMesh.frustumCulled = false; skyMesh.renderOrder = -10;
  farScene.add(skyMesh);

  // near lights (station scene). The directional light is the sun by day and the moon by night.
  const dn = new THREE.DirectionalLight(0xffffff, 0.5);
  dn.castShadow = true; dn.shadow.mapSize.set(2048, 2048);
  const sc = dn.shadow.camera; sc.left = -72; sc.right = 72; sc.top = 72; sc.bottom = -72;   // wide enough for the tower to the WNW sc.near = 1; sc.far = 400;
  dn.shadow.bias = -0.0006; dn.shadow.normalBias = 0.05;
  dn.target.position.set(0, 0, -4);
  world.add(dn, dn.target);
  const hn = new THREE.HemisphereLight(0x3a4e6a, 0x0d0c0a, 1.5); world.add(hn);
  // far lights
  const df = new THREE.DirectionalLight(0xffffff, 0.5); df.target.position.set(0, 0, 0); farScene.add(df, df.target);
  const hf = new THREE.HemisphereLight(0x3a4e6a, 0x0d0c0a, 1.5); farScene.add(hf);
  Object.assign(atmo, { dirNear: dn, hemiNear: hn, dirFar: df, hemiFar: hf });
}

export function hazeDensity() {
  // clear-air aerial perspective plus rain. At 0.00011, 10 km ~ 30% visible.
  const a = weather.amt;
  return params.haze * 0.00006 + Math.pow(a, 1.4) * 0.0085;
}

let lastTime = -1;
export function updateAtmosphere(t, snap = false) {
  if (params.time !== lastTime) { lastTime = params.time; atmo.dirty = true; atmo.dirtyAt = performance.now(); }
  const e = sunDirection(params.time, atmo.sunDir);
  atmo.sunElev = e;
  sampleKeys(e);
  const rain = weather.amt;
  atmo.night = 1 - smooth(-10, -2, e);
  // overcast: rain greys and darkens everything, hides the sun
  const grey = (c, k) => { const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15; c.lerp(new THREE.Color(l, l, l * 1.05), k); };
  const oc = Math.min(1, rain * 1.2);
  for (const k of ['zen', 'hor', 'fog', 'cloud']) { grey(cur[k], oc * 0.75); cur[k].multiplyScalar(1 - 0.35 * oc * (1 - atmo.night)); }
  fog.color.copy(cur.fog);
  fog.density = hazeDensity();
  const u = skyMat.uniforms;
  u.uZen.value.copy(cur.zen); u.uHor.value.copy(cur.fog).lerp(cur.hor, 0.55); u.uGlow.value.copy(cur.glow);
  u.uCloudCol.value.copy(cur.cloud); u.uSunDir.value.copy(atmo.sunDir); u.uNight.value = atmo.night * (1 - oc);
  u.uCover.value = 0.25 + 0.75 * oc; u.uSky.value = params.sky; u.uSunVis.value = 1 - oc * 0.85; u.uTime.value = t;
  // lights: sun by day, moon by night
  const sunUp = smooth(-4, 2, e);
  const lightDir = new THREE.Vector3().copy(sunUp > 0.5 ? atmo.sunDir : atmo.moonDir);
  if (lightDir.y < 0.08) lightDir.y = 0.08;
  lightDir.normalize();
  const dirCol = new THREE.Color().copy(cur.sun);
  const dirI = (sunUp > 0.5 ? cur.sunI * (1 - 0.8 * oc) : 0.5 * (1 - 0.6 * oc) * atmo.night) * params.sky;
  for (const [d, h, near] of [[atmo.dirNear, atmo.hemiNear, true], [atmo.dirFar, atmo.hemiFar, false]]) {
    d.color.copy(sunUp > 0.5 ? dirCol : new THREE.Color(0x8ea6d6)); d.intensity = dirI;
    d.position.copy(lightDir).multiplyScalar(near ? 200 : 20000).add(d.target.position);
    h.color.copy(cur.hs); h.groundColor.copy(cur.hg); h.intensity = cur.hI * params.sky * (1 - 0.25 * oc * (1 - atmo.night));
  }
  renderer.toneMappingExposure = params.exposure * cur.exp;
  // re-bake shadows + reflections once the time has settled
  if (snap || (atmo.dirty && performance.now() - atmo.dirtyAt > 400)) { atmo.dirty = false; recaptureEnv(); renderer.shadowMap.needsUpdate = true; }
}

export function recaptureEnv() {
  const pm = new THREE.PMREMGenerator(renderer);
  // sky-only environment for distant water
  const tmp = new THREE.Scene(); tmp.add(skyMesh);
  const rtSky = pm.fromScene(tmp, 0.04, 1, SKY_R * 1.5);
  if (farScene.environment) farScene.environment.dispose();
  farScene.environment = rtSky.texture;
  // station environment (sky + station), captured from 1.7 m above the forecourt
  scene.add(skyMesh);
  const mv = moths ? moths.visible : false; if (moths) moths.visible = false;
  world.position.set(0, -1.7, -3.0);
  const rt = pm.fromScene(scene, 0.02, 0.1, SKY_R * 1.5);
  world.position.set(0, 0, 0); if (moths) moths.visible = mv;
  farScene.add(skyMesh);
  if (scene.environment) scene.environment.dispose();
  scene.environment = rt.texture;
  pm.dispose();
}

// keep the far camera aligned with whichever camera is active
export function syncFarCam(cam) {
  farCam.position.copy(cam.position); farCam.quaternion.copy(cam.quaternion);
  if (cam.isPerspectiveCamera) { farCam.fov = cam.fov; farCam.aspect = cam.aspect; farCam.zoom = cam.zoom; }
  farCam.updateProjectionMatrix();
}
