import * as THREE from 'three';
import { clamp, smooth, mix, TEST } from '../core.js';
import { farScene, atmo } from '../atmosphere.js';
import { weather } from '../weather.js';
import { groundAt } from './terrain.js';
import { suburbLayout } from './suburbs.js';
import { townLayout, tw } from './town.js';
import { fires } from './fires.js';

/* ======================================================================
   The things in the dark (arc 7, first part)
   A few shadowy creatures walk the distant world at night. They are never
   meant to be seen clearly:
   - they only come out in darkness (dusk, night, dawn, heavy rain) and
     dissolve into the dark if daylight arrives;
   - each walks a route chosen so that something hides most of it: behind a
     row of houses (glimpses in the gaps), just behind the ridge skyline (only
     the upper body shows against the sky), behind the main-street buildings,
     behind the hotel's neon sign, or past a lit window (a shape crossing the
     light, nothing more);
   - they are near-black cut-outs with seething, smoky edges, and stay
     hundreds of metres away.
   Three kinds, each a hand-made silhouette with an 8-frame walk cycle drawn
   procedurally onto a canvas:
     0 strider  - very tall, three reverse-kneed legs, arms that drag the ground
     1 crawler  - long and low, many high-kneed legs, spined back
     2 hunched  - a heavy hunched mass that walks on three pairs of thin arms
   ====================================================================== */

const FR = 8, TILE = 256, GROUND = 250;
const KIND = [
  { name: 'strider', ppm: 23, stride: 2.6, speed: [1.6, 2.4] },
  { name: 'crawler', ppm: 26, stride: 1.2, speed: [2.0, 3.4] },
  { name: 'hunched', ppm: 30, stride: 1.5, speed: [0.9, 1.5] },
];

// ---------------------------------------------------------------- drawing
function drawAtlas() {
  const c = document.createElement('canvas'); c.width = TILE * FR; c.height = TILE * KIND.length;
  const g = c.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let k = 0; k < KIND.length; k++) for (let f = 0; f < FR; f++) {
    g.save(); g.beginPath(); g.rect(f * TILE, k * TILE, TILE, TILE); g.clip();
    const s = KIND[k].ppm, ox = f * TILE + TILE / 2, oy = k * TILE + GROUND;
    const P = (x, y) => [ox + x * s, oy - y * s];
    // a tapered limb through points (metres), width w0 -> w1 (metres)
    const limb = (pts, w0, w1) => {
      g.strokeStyle = '#000';
      for (let i = 0; i < pts.length - 1; i++) {
        const t = i / Math.max(1, pts.length - 2);
        g.lineWidth = Math.max(1, mix(w0, w1, t) * s);
        g.beginPath(); g.moveTo(...P(...pts[i])); g.lineTo(...P(...pts[i + 1])); g.stroke();
      }
    };
    const blob = (x, y, rx, ry, rot = 0) => { g.fillStyle = '#000'; g.beginPath(); g.ellipse(...P(x, y), rx * s, ry * s, -rot, 0, Math.PI * 2); g.fill(); };
    const eye = (x, y, r) => { g.fillStyle = '#f00'; g.beginPath(); g.arc(...P(x, y), Math.max(1.1, r * s), 0, Math.PI * 2); g.fill(); };
    // two-bone reach from a to b with lengths l1, l2; bend +1 / -1 picks the side of the joint
    const ik = (a, b, l1, l2, bend) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.min(Math.hypot(dx, dy), l1 + l2 - 1e-3);
      const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), base = Math.atan2(dy, dx), A = base + bend * Math.acos(cosA);
      return [a[0] + Math.cos(A) * l1, a[1] + Math.sin(A) * l1];
    };
    // foot on a walk cycle: stance (sliding back along the ground) then swing (lifted, forward)
    const foot = (ph, stride, lift, x0 = 0) => {
      const u = ((ph / (Math.PI * 2)) % 1 + 1) % 1;
      if (u < 0.62) return [x0 + stride / 2 - (u / 0.62) * stride, 0];
      const t = (u - 0.62) / 0.38; return [x0 - stride / 2 + t * stride, Math.sin(Math.PI * t) * lift];
    };
    const ph = f / FR * Math.PI * 2;

    if (k === 0) {            // ---- strider
      const hip = [0, 5.0 + 0.14 * Math.cos(2 * ph)];
      for (let i = 0; i < 3; i++) {
        const fp = foot(ph + i * Math.PI * 2 / 3, 2.6, 0.9, i === 1 ? 0.3 : 0);
        const ankle = [fp[0] - 0.35, fp[1] + 1.15];
        const knee = ik(hip, ankle, 2.3, 2.7, -1);      // knee points backwards
        limb([hip, knee], 0.34, 0.2); limb([knee, ankle], 0.2, 0.1); limb([ankle, fp, [fp[0] + 0.45, fp[1]]], 0.1, 0.05);
      }
      const sh = [0.95, 7.55 + 0.1 * Math.cos(2 * ph)];
      limb([hip, [0.35, 6.3], sh], 0.75, 0.95);                       // torso
      limb([[-0.1, 5.4], [0.25, 6.4], [0.7, 7.3]], 0.35, 0.2);         // ribcage bulge behind
      for (let i = 0; i < 4; i++) { const b = [0.1 + i * 0.25, 5.7 + i * 0.5]; limb([b, [b[0] - 0.75, b[1] + 0.35 + i * 0.12]], 0.07, 0.02); }   // spines
      const nk = [1.9, 8.15], hd = [2.45, 7.55];
      limb([sh, nk, hd], 0.38, 0.22);                                  // neck
      limb([hd, [2.85, 6.9], [3.05, 6.25]], 0.34, 0.1);                // long hanging skull
      limb([[2.75, 6.75], [2.6, 6.05]], 0.06, 0.03);                   // jaw
      eye(2.83, 7.08, 0.065);
      for (const o of [0, Math.PI]) {                                  // arms dragging to the ground
        const sw = Math.sin(ph + o);
        const el = [0.5 + 0.35 * sw, 5.2], wr = [0.9 + 0.6 * sw, 1.25];
        limb([sh, el, wr], 0.17, 0.08);
        for (let q = -1; q <= 1; q++) limb([wr, [wr[0] + 0.25 + q * 0.22, 0.25], [wr[0] + 0.45 + q * 0.3, 0.05]], 0.05, 0.02);
      }
    } else if (k === 1) {     // ---- crawler
      const N = 8, seg = [];
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1), x = -3.9 + t * 7.4, y = 1.15 + 0.75 * Math.sin(Math.PI * t) + 0.12 * Math.sin(ph + t * 6), r = 0.42 + 0.26 * Math.sin(Math.PI * t);
        seg.push([x, y, r]);
      }
      // legs behind the body first, then the body, then the near legs
      const legs = (far) => seg.forEach(([x, y, r], i) => {
        if (i === 0) return;
        const fp = foot(ph + i * 0.85 + (far ? Math.PI : 0), 1.2, 0.45, x + (far ? 0.25 : 0) + 0.3);
        const base = [x, y - r * 0.4], knee = [(base[0] + fp[0]) / 2 + 0.25, Math.max(base[1], fp[1]) + 0.85];
        limb([base, knee, fp], far ? 0.1 : 0.13, 0.04);
      });
      legs(true);
      seg.forEach(([x, y, r]) => blob(x, y, 0.62, r));
      seg.forEach(([x, y, r], i) => { if (i > 0 && i < N - 1) limb([[x, y + r * 0.8], [x - 0.45, y + r + 0.45 + 0.25 * (i % 2)]], 0.09, 0.02); });   // dorsal spines
      const [hx, hy] = seg[N - 1];
      blob(hx + 0.55, hy - 0.35, 0.55, 0.28, -0.5);                     // low, wedge-shaped head
      limb([[hx + 0.9, hy - 0.5], [hx + 1.5, hy - 0.2 + 0.1 * Math.sin(ph * 2)], [hx + 2.0, hy - 0.6]], 0.06, 0.02);   // feelers
      limb([[hx + 0.9, hy - 0.6], [hx + 1.3, hy - 1.0]], 0.07, 0.03);
      eye(hx + 0.75, hy - 0.25, 0.05); eye(hx + 0.62, hy - 0.18, 0.04); eye(hx + 0.88, hy - 0.34, 0.035);
      legs(false);
    } else {                  // ---- hunched
      const bob = 0.15 * Math.sin(2 * ph);
      const arms = (far) => [[0.75, 3.0], [0.2, 2.7], [-0.35, 2.6]].forEach(([sx, sy], i) => {
        const shp = [sx, sy + bob], hand = foot(ph + i * 2.1 + (far ? Math.PI : 0), 1.5, 0.5, 1.6 + i * 0.35 + (far ? 0.2 : 0));
        const el = [(shp[0] + hand[0]) / 2 + 0.2, Math.max(shp[1], hand[1]) + 1.1];   // elbows jut up above the back line
        limb([shp, el, hand], far ? 0.13 : 0.16, 0.05);
        for (let q = -1; q <= 1; q++) limb([hand, [hand[0] + 0.3 + q * 0.12, 0.02]], 0.04, 0.02);
      });
      arms(true);
      for (const o of [0, Math.PI]) { const fp = foot(ph + o, 1.0, 0.3, -1.5); const hp = [-1.3, 2.3 + bob]; limb([hp, ik(hp, fp, 1.3, 1.3, 1), fp], 0.4, 0.14); }   // stubby hind legs
      blob(-0.3, 3.2 + bob, 1.65, 1.25, -0.35);
      blob(-0.75, 4.15 + bob, 1.15, 0.85, -0.2);                        // hump
      blob(0.65, 3.35 + bob, 0.9, 0.8, -0.6);
      limb([[1.0, 3.5 + bob], [1.7, 3.0 + bob], [2.05, 2.35 + bob]], 0.5, 0.32);   // neck hanging forward
      blob(2.2, 2.05 + bob, 0.5, 0.3, 0.9);                             // head, low
      limb([[2.35, 1.85 + bob], [2.45, 1.25 + bob]], 0.08, 0.03);       // hanging jaw
      eye(2.4, 2.15 + bob, 0.05);
      arms(false);
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- material
function creatureMaterial(map) {
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tMap: { value: null }, uTime: { value: 0 } }]);
  u.tMap.value = map;
  return new THREE.ShaderMaterial({
    uniforms: u, fog: true, side: THREE.DoubleSide,
    vertexShader: `
      attribute float aType, aFrame, aFade, aFlip, aEye, aSeed;
      varying vec2 vUv, vAt; varying float vFade, vEye, vSeed;
      #include <fog_pars_vertex>
      void main(){
        vUv = uv; vec2 q = uv; if (aFlip < 0.0) q.x = 1.0 - q.x;
        vAt = vec2((q.x + floor(aFrame)) / ${FR}.0, (q.y + ${KIND.length - 1}.0 - aType) / ${KIND.length}.0);
        vFade = aFade; vEye = aEye; vSeed = aSeed;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D tMap; uniform float uTime;
      varying vec2 vUv, vAt; varying float vFade, vEye, vSeed;
      #include <fog_pars_fragment>
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec4 c = texture2D(tMap, vAt);
        // keep thin limbs solid when the texture is minified
        vec2 ts = vec2(textureSize(tMap, 0)), dx = dFdx(vAt * ts), dy = dFdy(vAt * ts);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        float a = c.a * (1.0 + lod * 0.35);
        // seething, smoky edges, and a dissolve for arriving / leaving
        float n = vn(vUv * 22.0 + vec2(vSeed * 7.0, uTime * 0.7)) * 0.6 + vn(vUv * 55.0 - vec2(uTime * 1.3, vSeed)) * 0.4;
        float thr = 0.42 + n * 0.3 + (1.0 - vFade) * 0.75;
        if (a < thr) discard;
        vec3 col = vec3(0.0);   // pure black: any fixed "dark" colour ends up lighter than a moonlit scene
        float eye = smoothstep(0.35, 0.8, c.r) * vEye;
        col += vec3(1.0, 0.82, 0.55) * eye * 1.6;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- routes
const routes = [];
function polyRoute(pts, kinds, weight, name, fixedY = null) {
  const P = pts.map(([x, z, y]) => new THREE.Vector3(x, y ?? fixedY ?? 0, z));
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
  routes.push({ P, cum, len: cum[cum.length - 1], kinds, weight, name, onGround: fixedY === null && pts[0][2] === undefined });
}
const uvWorld = (u, v) => { const { CU, SU } = suburbLayout; return [u * CU - v * SU, -(u * SU + v * CU)]; };
function buildRoutes() {
  routes.length = 0;
  // suburbs: back yards behind the station-facing row of houses (glimpses between them,
  // a head above the roofs), and in front of a lit window (a shape crossing the light)
  for (const v of suburbLayout.streetsV) {
    if (v > 1700) break;
    const hw = suburbLayout.halfWidth(v) * 0.85, vb = v + 41;
    for (let u0 = -hw; u0 < hw - 150; u0 += 260) {
      const pts = []; for (let u = u0; u <= u0 + 240; u += 12) pts.push(uvWorld(u, vb));
      polyRoute(pts, [0, 2, 2], 3, 'backyard');
    }
  }
  // the paddock edge behind the first row of houses: the nearest and least hidden route,
  // screened only by back fences, shrubs and the dark
  { const v0 = suburbLayout.streetsV[0] - 48;
    for (let u0 = -330; u0 < 330; u0 += 220) { const pts = []; for (let u = u0; u <= u0 + 200; u += 10) pts.push(uvWorld(u, v0)); polyRoute(pts, [2, 0, 1], 2.5, 'fence'); } }
  for (const h of suburbLayout.litHouses) {
    const pts = []; for (let u = h.u - 34; u <= h.u + 34; u += 4) pts.push(uvWorld(u, h.v - h.depth / 2 - 3.2));
    polyRoute(pts, [2, 0], 2, 'window');
  }
  // fires: a short pass between the station and the flames - a shape against the glow
  for (const f of fires) {
    const r = Math.hypot(f.x, f.z), a0 = Math.atan2(f.x, -f.z), d = r - (f.kind === 'camp' ? 8 : 16), half = (f.kind === 'camp' ? 30 : 45) / d;
    const pts = []; for (let a = a0 - half; a <= a0 + half; a += 3 / d) pts.push([Math.sin(a) * d, -Math.cos(a) * d]);
    polyRoute(pts, f.kind === 'camp' ? [0] : [0, 2, 1], f.kind === 'camp' ? 1.5 : 3.5, f.kind === 'camp' ? 'campfire' : 'fire');
  }
  // town: along the main street, behind the station-side row of buildings
  for (let a0 = -760; a0 < 700; a0 += 320) {
    const pts = []; for (let a = a0; a <= a0 + 300; a += 15) pts.push(tw(a, townLayout.MAIN_B + 1.5));
    polyRoute(pts, [0, 1, 2], 2, 'mainstreet');
  }
  // the hotel roof, behind the HOTEL sign: only the upper body clears it
  if (townLayout.hotelRoof) { const { a, b } = townLayout.hotelRoof; polyRoute([[a.x, a.z, a.y], [b.x, b.z, b.y]], [0], 1.2, 'hotelroof'); }
  // skylines: walk just behind the crest seen from the roof, so only the top of the body shows against the sky
  const eye = 7.4;
  const skyline = (a0, a1, name, kinds, w) => {
    let run = [], lastR = 0;
    const flush = () => { if (run.length > 8) polyRoute(run, kinds, w, name); run = []; };
    for (let a = a0; a <= a1; a += 0.004) {
      const sx = Math.sin(a), sz = -Math.cos(a); let best = -1e9, bestR = 0;
      for (let r = 350; r < 4800; r += r < 1500 ? 12 : 30) { const e = (groundAt(sx * r, sz * r) - eye) / r; if (e > best) { best = e; bestR = r; } }
      // behind the crest, find where the ground has dropped 4.5-6.5 m below the line of sight:
      // a tall walker there shows only its shoulders and head above the crest
      let spot = 0;
      if (bestR >= 500) for (let r = bestR + 6; r < bestR + 500; r += 6) {
        const below = eye + best * r - groundAt(sx * r, sz * r);
        if (below > 6.5) break;
        if (below > 4.5) { spot = r; break; }
      }
      if (!spot || (lastR && Math.abs(spot - lastR) > 60)) flush();
      if (spot) run.push([sx * spot, sz * spot]);
      lastR = spot;
    }
    flush();
  };
  skyline(-2.2, -1.0, 'ridge', [0], 2);      // west ridge
  skyline(1.15, 1.95, 'lakeshore', [0], 1.2);     // far side of the lake
  skyline(2.4, 3.0, 'southhills', [0], 0.8);      // behind the town's hills
  // each group's weight is shared among its routes, so 80 back yards don't crowd out the rest
  const n = {}; for (const r of routes) n[r.name] = (n[r.name] || 0) + 1;
  for (const r of routes) r.weight /= n[r.name];
}

// ---------------------------------------------------------------- simulation
const MAX = 4;
let mesh = null, mat = null, attr = {};
const active = [];
let nextSpawn = 12, lastT = null, forced = false;
const rnd = Math.random;

function darkness() { return Math.max(smooth(0.35, 0.85, atmo.night), smooth(0.55, 0.95, weather.amt) * 0.8); }

function spawn() {
  let tot = 0; for (const r of routes) tot += r.weight;
  let pick = rnd() * tot, route = routes[0];
  for (const r of routes) { pick -= r.weight; if (pick <= 0) { route = r; break; } }
  if (active.some(c => c.route === route)) return;
  const kind = route.kinds[(rnd() * route.kinds.length) | 0], K = KIND[kind];
  const dir = rnd() < 0.5 ? 1 : -1;
  // walk a stretch of a long route, not all of it
  const L = Math.min(route.len, mix(200, 450, rnd())), a = rnd() * (route.len - L), s0 = dir > 0 ? a : a + L, s1 = dir > 0 ? a + L : a;
  active.push({ route, kind, dir, s: s0, end: s1, speed: mix(K.speed[0], K.speed[1], rnd()), scale: mix(0.85, 1.2, rnd()),
    phase: rnd() * 8, fade: 0, eye: 0, pause: 0, seed: rnd() * 100, leaving: false });
}
function placeOn(c) {
  const r = c.route; let i = 1; while (i < r.cum.length - 1 && r.cum[i] < c.s) i++;
  const t = clamp((c.s - r.cum[i - 1]) / Math.max(1e-6, r.cum[i] - r.cum[i - 1]), 0, 1);
  const p = r.P[i - 1].clone().lerp(r.P[i], t);
  if (r.onGround) p.y = groundAt(p.x, p.z);
  const d = r.P[i].clone().sub(r.P[i - 1]).multiplyScalar(c.dir);
  return { p, d };
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function write() {
  active.forEach((c, i) => {
    const K = KIND[c.kind], size = TILE / K.ppm * c.scale;
    const { p, d } = placeOn(c);
    const yaw = Math.atan2(-p.x, -p.z);
    q.setFromAxisAngle(up, yaw);
    const localX = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    p.y -= (TILE - GROUND) / K.ppm * c.scale;
    sc.set(size, size, 1); m4.compose(p, q, sc); mesh.setMatrixAt(i, m4);
    attr.aType.array[i] = c.kind; attr.aFrame.array[i] = Math.floor(c.phase) % FR; attr.aFade.array[i] = c.fade;
    attr.aFlip.array[i] = d.dot(localX) >= 0 ? 1 : -1; attr.aEye.array[i] = c.eye; attr.aSeed.array[i] = c.seed;
  });
  mesh.count = active.length;
  mesh.instanceMatrix.needsUpdate = true;
  for (const k in attr) attr[k].needsUpdate = true;
}

export function buildCreatures() {
  buildRoutes();
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  for (const k of ['aType', 'aFrame', 'aFade', 'aFlip', 'aEye', 'aSeed']) { attr[k] = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); attr[k].setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, attr[k]); }
  mat = creatureMaterial(drawAtlas());
  mesh = new THREE.InstancedMesh(g, mat, MAX); mesh.count = 0; mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  farScene.add(mesh);
  console.log('creatures', JSON.stringify({ routes: routes.length, byName: routes.reduce((o, r) => (o[r.name] = (o[r.name] || 0) + 1, o), {}) }));
}

export function updateCreatures(t) {
  if (!mesh) return;
  mat.uniforms.uTime.value = t;
  if (forced) { write(); return; }
  const dt = lastT === null ? 0 : clamp(t - lastT, 0, 0.1); lastT = t;
  const dark = darkness();
  nextSpawn -= dt;
  if (nextSpawn <= 0) { nextSpawn = mix(10, 45, rnd()); if (dark > 0.5 && active.length < 3) spawn(); }
  for (let i = active.length - 1; i >= 0; i--) {
    const c = active[i], K = KIND[c.kind];
    const left = (c.end - c.s) * c.dir;
    c.leaving = c.leaving || left < 5 || (dark < 0.25 && !c.summoned);
    c.fade = clamp(c.fade + dt * (c.leaving ? -0.45 : 0.4), 0, 1);
    if (c.leaving && c.fade <= 0) { active.splice(i, 1); continue; }
    if (c.pause > 0) {
      c.pause -= dt;
      if (c.look) c.eye = clamp(c.eye + dt * 0.5, 0, 1);
    } else {
      c.eye = clamp(c.eye - dt * 0.8, 0, 1);
      const ds = c.speed * dt;
      c.s = clamp(c.s + ds * c.dir, Math.min(c.end, c.s), Math.max(c.end, c.s));
      c.phase += ds / (K.stride * c.scale) * FR;
      if (rnd() < dt * 0.04) { c.pause = mix(2, 8, rnd()); c.look = rnd() < 0.35; }
    }
  }
  write();
}

// C key: bring a creature out on a route in the direction the camera is looking,
// at any time of day (a viewing aid while building; it ignores the darkness rule)
export function summonInView(cam) {
  if (!mesh) return null;
  const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
  const look = Math.atan2(dir.x, -dir.z), half = THREE.MathUtils.degToRad(cam.fov) * cam.aspect * 0.4;
  // for each route, the stretch that lies nearest the centre of the view
  const cands = [];
  for (const r of routes) {
    if (active.some(c => c.route === r)) continue;
    let best = 1e9, bs = 0;
    for (let i = 0; i < r.P.length; i++) { const p = r.P[i]; let d = Math.atan2(p.x - cam.position.x, -(p.z - cam.position.z)) - look; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < best) { best = Math.abs(d); bs = r.cum[i]; } }
    if (best < half) cands.push({ r, s: bs, d: best });
  }
  if (!cands.length) return null;
  // back yards hide a creature almost completely, so use them only if nothing else is in view
  const open = cands.filter(c => c.r.name !== 'backyard'), pool = open.length ? open : cands;
  pool.sort((a, b) => a.d - b.d);
  const { r, s } = pool[Math.floor(rnd() * Math.min(3, pool.length))];
  if (active.length >= MAX) active.shift();
  const kind = r.kinds[(rnd() * r.kinds.length) | 0], K = KIND[kind], dir2 = rnd() < 0.5 ? 1 : -1;
  const L = Math.min(r.len, 160), a = clamp(s - L / 2, 0, r.len - L);
  active.push({ route: r, kind, dir: dir2, s: clamp(s - dir2 * 25, a, a + L), end: dir2 > 0 ? a + L : a, speed: mix(K.speed[0], K.speed[1], rnd()), scale: mix(0.9, 1.15, rnd()),
    phase: rnd() * 8, fade: 0, eye: 0, pause: 0, seed: rnd() * 100, leaving: false, summoned: true });
  const p = r.P[0];
  return `${K.name} · ${r.name} · ${Math.round(Math.hypot(p.x, p.z))} m`;
}

// test hook: pin a creature on a route for screenshots
if (typeof window !== 'undefined') window.__creatures = {
  routes: () => routes.map((r, i) => [i, r.name, Math.round(r.len), Math.round(r.P[0].x), Math.round(r.P[0].z)]),
  pin(list) {   // [[routeIndex, frac, kind, frame, eye, dir]]
    forced = true; active.length = 0;
    for (const [ri, frac, kind, frame = 0, eye = 0, dir = 1] of list) {
      const route = routes[ri]; active.push({ route, kind, dir, s: route.len * frac, speed: 0, scale: 1, phase: frame, fade: 1, eye, pause: 0, seed: ri });
    }
    write(); return active.length;
  },
  where(ri, frac) { const r = routes[ri]; const c = { route: r, s: r.len * frac, dir: 1 }; const { p } = placeOn(c); return [p.x, p.y, p.z]; },
  free() { forced = false; active.length = 0; },
  summon: (cam) => summonInView(cam),
  step(t0, t1, dt = 0.05) { forced = false; lastT = null; for (let t = t0; t <= t1; t += dt) updateCreatures(t); return active.map(c => [c.route.name, KIND[c.kind].name, c.fade.toFixed(2)]); },
  sim(seconds, dt = 0.05) {   // run the night for a while; report who walked where
    forced = false; active.length = 0; lastT = null; nextSpawn = 2; const seen = [];
    for (let t = 0; t < seconds; t += dt) { updateCreatures(t); for (const c of active) if (!seen.includes(c)) seen.push(c); }
    return { active: active.length, spawned: seen.map(c => [c.route.name, KIND[c.kind].name, Math.round(Math.abs(c.end - c.s))]) };
  },
};
