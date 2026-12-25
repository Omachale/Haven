import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, V3 } from '../core.js';
import { farScene, atmo } from '../atmosphere.js';
import { isCrop, groundAt, LAKE, PADDOCK, urbanMask } from './terrain.js';
import { extraHouses, extraBuilders } from './suburbs.js';
import { VARIANT, makeTree } from './impostors.js';
import { townLayout } from './town.js';

/* ======================================================================
   The east and west flanks.
   East, towards the lake: a dairy farm (house, milking shed, calf sheds,
   silage bunker, effluent pond), old baches at both ends of the near shore,
   and the paddock grid carried on out to ~1.4 km with hedges and shelter
   belts (kept out of the lake sightline).
   West, at the foot of the ridge: a sawmill where the highway meets the
   forest (shed, log stacks, a log truck, a sawdust heap), houses in
   clearings, and a cell tower on the ridge crest whose red warning light
   still blinks at night.
   ====================================================================== */

let rng = mulberry32(8080);
const R = (a, b) => a + (b - a) * rng();
const az = (x, z) => Math.atan2(x, -z);
const lakeSight = (x, z) => Math.abs(az(x, z) - Math.PI / 2) < 0.4;
const DAIRY = { x: 700, z: -380 }, MILL = { x: -720, z: 52 };
let lamp = null;

export function planFlanks() {
  rng = mulberry32(8080);
  // dairy farmhouse, a worker's cottage
  extraHouses.push({ x: DAIRY.x - 40, z: DAIRY.z - 25, face: new V3(-0.8, 0, 0.6).normalize(), style: 'bungalow', state: 'damaged' });
  extraHouses.push({ x: DAIRY.x + 90, z: DAIRY.z + 60, face: new V3(-1, 0, 0.2).normalize(), style: 'state', state: 'boarded' });
  // baches at the two ends of the near lake shore, facing the water
  for (const [a0, n] of [[1.3, 4], [2.0, 4]]) for (let i = 0; i < n; i++) {   // the lake spans ~71-125 deg from the station
    const a = a0 + i * 0.035, sx = Math.sin(a), sz = -Math.cos(a);
    let r = 1000; while (r < 2600 && groundAt(sx * r, sz * r) > LAKE.y + 0.3) r += 6;
    const rr = r - 30 - R(0, 15), x = sx * rr, z = sz * rr;
    extraHouses.push({ x, z, face: new V3(LAKE.x - x, 0, LAKE.z - z).normalize(), style: 'bungalow', state: ['intact', 'damaged', 'boarded', 'burned'][(rng() * 4) | 0] });
  }
  // west: houses in clearings at the forest edge
  extraHouses.push({ x: -610, z: -320, face: new V3(0.85, 0, 0.5).normalize(), style: 'two70s', state: 'damaged' });
  extraHouses.push({ x: -640, z: 360, face: new V3(0.9, 0, -0.4).normalize(), style: 'bungalow', state: 'intact' });

  extraBuilders.push((chunkFor, house, Rr, trees) => {
    const box = (x, z, y, f, w, h, d, col) => { const A = chunkFor(x, z); A.solids.box(new V3(x, groundAt(x, z) + y, z), null, f, w, h, d, col); };
    const roof = (x, z, f, w, d, h, col) => { const A = chunkFor(x, z), y = groundAt(x, z), r = new V3().crossVectors(new V3(0, 1, 0), f).normalize();
      const P = (a, b, hh) => new V3(x, y + hh, z).addScaledVector(r, a).addScaledVector(f, b);
      A.iron.quad(P(-w, d, h), P(w, d, h), P(w, 0, h + 1.4), P(-w, 0, h + 1.4), [0, 0, w / 2, 2], col); A.iron.quad(P(w, -d, h), P(-w, -d, h), P(-w, 0, h + 1.4), P(w, 0, h + 1.4), [0, 0, w / 2, 2], col); };
    // ---- the dairy farm
    { const { x, z } = DAIRY, f = new V3(0, 0, 1);
      box(x, z, 2, f, 18, 2, 7, [0.55, 0.55, 0.52]); roof(x, z, new V3(0, 0, 1), 18.5, 7.5, 4, [0.5, 0.5, 0.48]);            // milking shed (rotary)
      box(x + 35, z - 10, 1.6, new V3(1, 0, 0), 6, 1.6, 12, [0.36, 0.3, 0.24]); roof(x + 35, z - 10, new V3(1, 0, 0), 6.5, 12.5, 3.2, [0.45, 0.24, 0.14]);   // calf sheds
      box(x - 10, z + 30, 1.2, f, 14, 1.2, 0.3, [0.42, 0.41, 0.38]); box(x - 10, z + 42, 1.2, f, 14, 1.2, 0.3, [0.42, 0.41, 0.38]);   // silage bunker walls
      box(x - 10, z + 36, 1.0, f, 13, 1.0, 5.5, [0.03, 0.03, 0.03]);                                                     // black plastic over the silage
      box(x + 20, z + 22, 1.6, f, 1.4, 1.6, 1.4, [0.6, 0.6, 0.58]);                                                      // milk vat
      const A = chunkFor(x + 50, z + 40), py = groundAt(x + 50, z + 40) + 0.05;                                          // effluent pond, scummed over
      A.solids.quad(new V3(x + 38, py, z + 52), new V3(x + 62, py, z + 52), new V3(x + 62, py, z + 30), new V3(x + 38, py, z + 30), [0, 0, 1, 1], [0.06, 0.07, 0.03]);
      for (let i = 0; i < 26; i++) { const t = i / 25; box(x - 30 + t * 80, z - 22, 0.6, new V3(0, 0, 1), 0.05, 0.6, 0.05, [0.3, 0.27, 0.23]); }   // races and fences
      for (let i = 0; i < 18; i++) trees.push(makeTree(x - 80 + i * 5.5 + R(-1, 1), z - 60 + R(-1, 1), VARIANT.pine[0], R(0.8, 1.05)));   // shelter belt to the north
      for (let i = 0; i < 5; i++) trees.push(makeTree(x - 50 + R(-12, 12), z - 15 + R(-10, 10), i < 2 ? VARIANT.cabbage[0] : VARIANT.street[(rng() * 2) | 0], R(0.6, 1)));
    }
    // ---- the paddock grid carried further out, east and west (not across the lake sightline)
    { const { x0, z0, dx, dz } = PADDOCK;
      for (let i = -9; i <= 9; i++) for (let j = -6; j <= 6; j++) for (const o of ['h', 'v']) {
        const ax = x0 + i * dx, azz = z0 + j * dz, bx = o === 'h' ? ax + dx : ax, bz = o === 'h' ? azz : azz + dz, mx = (ax + bx) / 2, mz = (azz + bz) / 2, rm = Math.hypot(mx, mz);
        if (rm < 720 || rm > 1500 || Math.abs(mx) < 450 || urbanMask(mx, mz) > 0.2) continue;
        if (Math.hypot(mx - LAKE.x, mz - LAKE.z) < LAKE.r + 60) continue;
        if (o === 'h' && Math.abs(azz - 17) < 1) continue;
        const h = Math.abs(Math.sin(i * 12.9 + j * 78.2 + (o === 'h' ? 3 : 7)) * 43758.5) % 1;
        let kind = h < 0.35 ? 'none' : h < 0.75 ? 'hedge' : 'belt';
        if (lakeSight(mx, mz) && kind === 'belt') kind = 'hedge';
        if (lakeSight(mx, mz) && h > 0.6) kind = 'none';
        if (kind === 'none') continue;
        const len = Math.hypot(bx - ax, bz - azz), step = kind === 'belt' ? 5.5 : 2.5;
        for (let s = R(0, step); s < len; s += step * R(0.8, 1.2)) {
          if (rng() < 0.1) continue;
          const x = ax + (bx - ax) * s / len + R(-0.6, 0.6), z = azz + (bz - azz) * s / len + R(-0.6, 0.6);
          if (Math.abs(z - 17) < 9 || groundAt(x, z) < LAKE.y + 2) continue;
          trees.push(makeTree(x, z, kind === 'belt' ? (rng() < 0.07 ? VARIANT.dead[0] : VARIANT.pine[0]) : rng() < 0.85 ? VARIANT.gorse[0] : VARIANT.flax[0], kind === 'belt' ? R(0.8, 1.05) : R(0.9, 1.5)));
        }
      }
      // scrub and cabbage trees over the eastern paddocks
      for (let k = 0; k < 220; k++) { const x = R(450, 1500), z = R(-900, 900); if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 40 || Math.abs(z - 17) < 10) continue;
        if (groundAt(x, z) < LAKE.y + 1.5 || isCrop(x, z)) continue; const q = rng(); trees.push(makeTree(x, z, q < 0.35 ? VARIANT.cabbage[0] : q < 0.75 ? VARIANT.gorse[0] : q < 0.88 ? VARIANT.flax[0] : VARIANT.tussock[0], R(0.7, 1.3))); }
      // flax and cabbage trees along the near lake shore
      for (let a = 1.0; a < 2.15; a += 0.006) { if (rng() < 0.4) continue; const sx = Math.sin(a), sz = -Math.cos(a); let r = 1000; while (r < 2600 && groundAt(sx * r, sz * r) > LAKE.y + 1) r += 6;
        const rr = r - R(4, 30); if (groundAt(sx * rr, sz * rr) < LAKE.y + 1.2) continue; trees.push(makeTree(sx * rr, sz * rr, rng() < 0.6 ? VARIANT.flax[0] : rng() < 0.5 ? VARIANT.cabbage[0] : VARIANT.toetoe[0], R(0.8, 1.3))); }
    }
    // ---- the sawmill where the highway meets the forest
    { const { x, z } = MILL, f = new V3(0, 0, 1);
      box(x, z + 25, 4.5, f, 22, 4.5, 11, [0.4, 0.38, 0.34]); roof(x, z + 25, f, 22.5, 11.5, 9, [0.42, 0.36, 0.3]);
      box(x + 30, z + 30, 3, new V3(1, 0, 0), 4, 3, 6, [0.35, 0.3, 0.25]);                                           // office/workshop
      const logs = [], A = chunkFor(x, z);
      for (let st = 0; st < 4; st++) { const sx = x - 25 + st * 13, sz = z + 55, gy = groundAt(sx, sz);
        for (let row = 0; row < 3; row++) for (let k = 0; k < 6 - row; k++) { if (rng() < 0.1) continue;
          const g = new THREE.CylinderGeometry(0.35, 0.4, 11, 7); g.rotateZ(Math.PI / 2); g.rotateY(R(-0.05, 0.05) + Math.PI / 2); g.translate(sx + R(-0.3, 0.3), gy + 0.4 + row * 0.7, sz + (k - (5 - row) / 2) * 0.78); logs.push(g); } }
      const lm = new THREE.Mesh(mergeGeometries(logs), new THREE.MeshLambertMaterial({ color: 0x5a4632 })); farScene.add(lm);
      const sd = new THREE.Mesh(new THREE.ConeGeometry(7, 4.5, 14), new THREE.MeshLambertMaterial({ color: 0x8a7350 })); sd.position.set(x + 20, groundAt(x + 20, z + 60) + 2, z + 62); farScene.add(sd);   // sawdust heap
      box(x - 18, z + 6, 1.5, new V3(1, 0, 0.05).normalize(), 1.2, 1.5, 4, [0.45, 0.32, 0.1]); box(x - 25, z + 6, 0.8, new V3(1, 0, 0.05).normalize(), 1.2, 0.3, 9, [0.12, 0.11, 0.1]);   // log truck, empty trailer
      for (let k = 0; k < 4; k++) trees.push(makeTree(x - 30 + R(0, 60), z + R(10, 70), VARIANT.street[(rng() * 2) | 0], R(0.5, 0.8)));
    }
  });
}

// the cell tower on the west ridge crest: a lattice mast and a blinking red light
function cellTower() {
  // highest point of the ridge seen from the station, roughly west
  let best = -1e9, bx = 0, bz = 0;
  for (let a = -1.75; a < -1.35; a += 0.01) for (let r = 900; r < 2400; r += 20) { const x = Math.sin(a) * r, z = -Math.cos(a) * r, y = groundAt(x, z); if (y > best) { best = y; bx = x; bz = z; } }
  const H = 42, grp = new THREE.Group(), steel = new THREE.MeshLambertMaterial({ color: 0x6a6a66 });
  const leg = (a, b, w) => { const d = new V3().subVectors(b, a), L = d.length(); const m = new THREE.Mesh(new THREE.BoxGeometry(w, L, w), steel); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); grp.add(m); };
  const c3 = [0, 2.094, 4.189].map(t => [Math.cos(t), Math.sin(t)]);
  for (const [cx, cz] of c3) leg(new V3(cx * 2.2, 0, cz * 2.2), new V3(cx * 0.6, H, cz * 0.6), 0.25);
  for (let k = 0; k < 8; k++) for (let e = 0; e < 3; e++) { const t0 = k / 8, t1 = (k + 1) / 8, w0 = 2.2 + (0.6 - 2.2) * t0, w1 = 2.2 + (0.6 - 2.2) * t1, [ax, az2] = c3[e], [bx2, bz2] = c3[(e + 1) % 3];
    leg(new V3(ax * w0, t0 * H, az2 * w0), new V3(bx2 * w1, t1 * H, bz2 * w1), 0.1); }
  for (const t of [0, 2.094, 4.189]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.4, 0.15), new THREE.MeshLambertMaterial({ color: 0xcfcfca })); m.position.set(Math.cos(t) * 1.1, H - 3, Math.sin(t) * 1.1); m.rotation.y = -t; grp.add(m); }   // panel antennas
  lamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0x000000, fog: true }));
  lamp.position.set(0, H + 0.8, 0); grp.add(lamp);
  // a soft additive halo so the light reads from kilometres away
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uI: { value: 0 } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform float uI;varying vec2 vUv;void main(){float r=length(vUv-0.5)*2.0;float g=(exp(-r*r*9.0)*0.9+exp(-r*3.0)*0.12)*(1.0-smoothstep(0.7,1.0,r));gl_FragColor=vec4(vec3(1.0,0.12,0.06)*g*uI,1.0);}' }));
  halo.position.set(0, H + 0.8, 0); grp.add(halo); lamp.userData.halo = halo;
  grp.position.set(bx, best - 0.5, bz); farScene.add(grp);
  grp.updateMatrixWorld(); halo.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new V3(bx, best + H, bz), new V3(0, 7, 0), new V3(0, 1, 0)));
}

// transmission pylons from the substation up to the foothills, with sagging conductors
function pylons() {
  const line = townLayout.pylonLine; if (!line || line.length < 2) return;
  const H = 36, parts = [];
  const bar = (a, b, w) => { const d = new V3().subVectors(b, a), L = d.length(); const g = new THREE.BoxGeometry(w, L, w); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); parts.push(g); };
  const c4 = [[1, 1], [1, -1], [-1, -1], [-1, 1]], wAt = (t) => 4.5 + (1.0 - 4.5) * Math.min(1, t * 1.15);
  for (const [sx, sz] of c4) bar(new V3(sx * 4.5, 0, sz * 4.5), new V3(sx * 1.0, H * 0.87, sz * 1.0), 0.28);
  for (let k = 0; k < 7; k++) for (let e = 0; e < 4; e++) { const t0 = k / 7 * 0.87, t1 = (k + 1) / 7 * 0.87, [ax, az2] = c4[e], [bx, bz] = c4[(e + 1) % 4];
    bar(new V3(ax * wAt(t0), t0 * H, az2 * wAt(t0)), new V3(bx * wAt(t1), t1 * H, bz * wAt(t1)), 0.1); }
  for (const y of [0.62, 0.75, 0.87]) bar(new V3(-8, y * H, 0), new V3(8, y * H, 0), 0.25);          // cross-arms
  bar(new V3(0, H * 0.87, 0), new V3(0, H, 0), 0.3);                                                  // earth peak
  const geo = mergeGeometries(parts);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x5d5e5c }), line.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new V3(0, 1, 0), tops = [];
  line.forEach(([x, z], i) => { const [nx, nz] = line[Math.min(line.length - 1, i + 1)], [px, pz] = line[Math.max(0, i - 1)];
    const yaw = Math.atan2(nx - px, nz - pz) + Math.PI / 2, y = groundAt(x, z) - 0.5;
    q.setFromAxisAngle(up, yaw); m4.compose(new V3(x, y, z), q, new V3(1, 1, 1)); mesh.setMatrixAt(i, m4);
    tops.push({ x, y, z, yaw }); });
  mesh.frustumCulled = false; farScene.add(mesh);
  // conductors: three per side, sagging between towers
  const pts = [];
  for (let i = 0; i < tops.length - 1; i++) { const a = tops[i], b = tops[i + 1];
    for (const y of [0.62, 0.75, 0.87]) for (const s2 of [-7.5, 7.5]) {
      const pa = new V3(Math.cos(a.yaw) * s2, y * H - 1.5, -Math.sin(a.yaw) * s2).add(new V3(a.x, a.y, a.z)), pb = new V3(Math.cos(b.yaw) * s2, y * H - 1.5, -Math.sin(b.yaw) * s2).add(new V3(b.x, b.y, b.z));
      let prev = pa; for (let k = 1; k <= 10; k++) { const t = k / 10, p = pa.clone().lerp(pb, t); p.y -= Math.sin(Math.PI * t) * 9; pts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p; } } }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  farScene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1c1c1c, fog: true })));
}

export function buildFlanks() { rng = mulberry32(9191); cellTower(); pylons(); }
export function updateFlanks(t) {
  if (!lamp) return;
  // aviation red: a slow blink, brighter at night
  const on = (t % 2.2) < 0.9 ? 1 : 0, I = on * (0.25 + 0.75 * atmo.night);
  lamp.material.color.setRGB(I * 2.5, I * 0.25, I * 0.12);
  lamp.userData.halo.material.uniforms.uI.value = I * atmo.night;
}
