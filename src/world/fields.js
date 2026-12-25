import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smooth, mix, V3, mkCanvas, world, windU } from '../core.js';
import { farScene } from '../atmosphere.js';
import { groundAt, urbanMask, PADDOCK, PT, paddockType, isCrop } from './terrain.js';
import { extraBuilders, fade, hexRGB } from './suburbs.js';
import { VARIANT, makeTree, buildInstanced, impostorMat } from './impostors.js';

/* ======================================================================
   The near fields (0-700 m): old farmland gone to seed around the station.
   - A paddock grid aligned with the highway (shared with the terrain shader,
     which tints each paddock: lush, dry or rank). Each boundary segment is a
     post fence, a ragged gorse/boxthorn hedge, or - only in the diagonal
     directions, so the views to the suburbs, town and lake stay open - a
     row of radiata pines (a shelter belt).
   - Scrub along the boundaries and in paddock corners: gorse, flax, toetoe;
     tussock in the rank paddocks.
   - Farm leftovers: wrapped silage bales, stock yards, a water trough, a
     Southern Cross windmill whose fan still turns, a caravan, a couple of
     wrecks, and dirt tracks from the road.
   Near the station (< 160 m) things go in the near scene (`world`), beyond
   that in farScene.
   ====================================================================== */

let rng = mulberry32(2024);
const R = (a, b) => a + (b - a) * rng();
const pick = (a) => a[(rng() * a.length) | 0];
const NEAR = 160;
const near = [], far = new Map();       // plant instances: near list, far buckets by sector
const addPlant = (t) => {
  const r = Math.hypot(t.x, t.z);
  if (r < NEAR) { if (r > 34) near.push(t); return; }
  const k = Math.floor((Math.atan2(t.x, -t.z) + Math.PI) / (Math.PI / 6));
  if (!far.has(k)) far.set(k, []); far.get(k).push(t);
};
const az = (x, z) => Math.atan2(x, -z);                 // 0 = north, + = east
const inCorridor = (x, z) => { const a = az(x, z), d = (b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  return d(0) < 0.62 || d(Math.PI) < 0.55 || d(Math.PI / 2) < 0.38; };
// places to keep clear: the road, the station grounds, the farm buildings and the car yard
const BLOCK = [[-72, -36, -28, 6], [150, 140, 260, 215], [-275, 200, -195, 280], [195, -50, 325, 10], [-40, -40, 40, 40]];
const blocked = (x, z) => Math.abs(z - 17) < 9 || BLOCK.some(([a, b, c, d]) => x > a && x < c && z > b && z < d) || urbanMask(x, z) > 0.25;
const ph = (i, j) => { const v = Math.sin(i * 41.3 + j * 289.1) * 43758.5; return v - Math.floor(v); };   // same hash as the shader

// ---------------------------------------------------------------- boundaries
function boundaries(A_for) {
  const { x0, z0, dx, dz } = PADDOCK, RMAX = 720;
  const segs = [];
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
    const X = x0 + i * dx, Z = z0 + j * dz;
    segs.push([X, Z, X + dx, Z, i, j, 'h']);       // along x
    segs.push([X, Z, X, Z + dz, i, j, 'v']);       // along z
  }
  for (const [ax, azz, bx, bz, i, j, o] of segs) {
    const mx = (ax + bx) / 2, mz = (azz + bz) / 2, rm = Math.hypot(mx, mz);
    if (rm > RMAX || rm < 60) continue;
    if (o === 'h' && Math.abs(azz - 17) < 1) continue;   // the highway itself
    const h = ph(i * 3 + (o === 'h' ? 1 : 2), j * 7 + 5);
    let kind = h < 0.22 ? 'none' : h < 0.55 ? 'fence' : h < 0.83 ? 'hedge' : 'belt';
    if (kind === 'belt' && (inCorridor(mx, mz) || rm < 200)) kind = 'hedge';
    if (kind === 'hedge' && inCorridor(mx, mz) && rm < 420 && h > 0.75) kind = 'fence';
    const len = Math.hypot(bx - ax, bz - azz), ux = (bx - ax) / len, uz = (bz - azz) / len;
    const step = kind === 'belt' ? 5.5 : kind === 'hedge' ? 2.3 : 4;
    for (let s = R(0, step); s < len; s += step * R(0.8, 1.2)) {
      const x = ax + ux * s + R(-0.6, 0.6), z = azz + uz * s + R(-0.6, 0.6);
      if (blocked(x, z)) continue;
      const r = Math.hypot(x, z);
      if (kind === 'fence') {
        if (rng() < 0.08) continue;                                  // fallen posts
        const A = A_for(x, z); if (!A) continue;
        const lean = rng() < 0.1 ? R(-0.25, 0.25) : 0;
        A.solids.box(new V3(x, groundAt(x, z) + 0.6, z), null, new V3(lean, 0, 1).normalize(), 0.055, 0.62, 0.055, [0.3, 0.27, 0.23]);
        if (rng() < 0.12) addPlant(makeTree(x + R(-1, 1), z + R(-1, 1), pick([VARIANT.gorse[0], VARIANT.toetoe[0], VARIANT.flax[0]]), R(0.6, 1.0)));
      } else if (kind === 'hedge') {
        if (rng() < (h > 0.7 ? 0.25 : 0.1)) continue;               // gaps
        const v = rng() < 0.82 ? VARIANT.gorse[0] : rng() < 0.5 ? VARIANT.flax[0] : VARIANT.broad[(rng() * 3) | 0];
        addPlant(makeTree(x, z, v, v === VARIANT.gorse[0] ? R(0.9, 1.5) : R(0.35, 0.6)));
      } else if (kind === 'belt') {
        if (rng() < 0.06) continue;
        addPlant(makeTree(x, z, rng() < 0.08 ? VARIANT.dead[0] : VARIANT.pine[0], R(0.85, 1.1)));
        if (rng() < 0.4) addPlant(makeTree(x + R(-2, 2), z + R(-2, 2), VARIANT.gorse[0], R(0.7, 1.2)));
      }
    }
  }
}

// ---------------------------------------------------------------- scrub and rank grass
function scrub() {
  const { x0, z0, dx, dz } = PADDOCK;
  // gorse thickets, flax by the wet low spots, toetoe in drains
  for (let k = 0; k < 120; k++) {
    const a = R(0, Math.PI * 2), r = R(60, 650), cx = Math.sin(a) * r, cz = -Math.cos(a) * r;
    if (blocked(cx, cz) || isCrop(cx, cz)) continue;
    const low = groundAt(cx, cz) < groundAt(cx + 30, cz) - 0.5;
    const v = low ? (rng() < 0.6 ? VARIANT.flax[0] : VARIANT.toetoe[0]) : rng() < 0.8 ? VARIANT.gorse[0] : VARIANT.toetoe[0];
    const n = 3 + (rng() * 12 | 0), spread = R(4, 14);
    for (let i = 0; i < n; i++) { const x = cx + R(-spread, spread), z = cz + R(-spread, spread); if (!blocked(x, z) && !isCrop(x, z)) addPlant(makeTree(x, z, rng() < 0.85 ? v : VARIANT.cabbage[0], v === VARIANT.gorse[0] ? R(0.8, 1.6) : R(0.7, 1.15))); }
  }
  // clumps of longer green grass across the near fields: tussock cut-outs tinted green (2 triangles each)
  for (let k = 0; k < 9000; k++) {
    const r = 38 + Math.pow(rng(), 1.6) * 380, a = R(0, Math.PI * 2), x = Math.sin(a) * r, z = -Math.cos(a) * r;
    if (blocked(x, z) || isCrop(x, z)) continue;
    const t = makeTree(x, z, VARIANT.tussock[0], R(0.65, 1.15)), g = R(0.6, 0.85);
    t.tint = [0.42 * g, 0.8 * g, 0.32 * g]; addPlant(t);
  }
  // every paddock: the odd cabbage tree, a dead tree, a lone gorse bush or flax
  for (let k = 0; k < 260; k++) {
    const a = R(0, Math.PI * 2), r = R(70, 700), x = Math.sin(a) * r, z = -Math.cos(a) * r;
    if (blocked(x, z) || isCrop(x, z)) continue;
    const q = rng(), v = q < 0.32 ? VARIANT.cabbage[0] : q < 0.42 ? VARIANT.dead[0] : q < 0.72 ? VARIANT.gorse[0] : q < 0.86 ? VARIANT.flax[0] : VARIANT.tussock[0];
    addPlant(makeTree(x, z, v, v === VARIANT.dead[0] ? R(0.4, 0.7) : v === VARIANT.cabbage[0] ? R(0.7, 1.2) : v === VARIANT.tussock[0] ? R(0.9, 1.4) : R(0.7, 1.3)));
  }
  // rank paddocks: tussock everywhere (small toetoe without much plume showing)
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    if (paddockType(i, j) !== PT.RANK) continue;                       // rank paddocks only (same table as the shader)
    const X = x0 + i * dx, Z = z0 + j * dz;
    for (let k = 0; k < 70; k++) {
      const x = X + R(3, dx - 3), z = Z + R(3, dz - 3), r = Math.hypot(x, z);
      if (r > 650 || r < 50 || blocked(x, z)) continue;
      addPlant(makeTree(x, z, rng() < 0.93 ? VARIANT.tussock[0] : VARIANT.toetoe[0], rng() < 0.93 ? R(0.8, 1.4) : R(0.6, 0.9)));
    }
  }
}

// ---------------------------------------------------------------- farm leftovers (far scene, via the suburb builder)
function farmStuff(chunkFor, house, trees) {
  const box = (x, z, y, f, w, h, d, col) => { const A = chunkFor(x, z); A.solids.box(new V3(x, groundAt(x, z) + y, z), null, f, w, h, d, col); };
  // stock yards beside the farm sheds: post-and-rail pens and a loading race
  { const cx = 250, cz = 210, f = new V3(0, 0, 1), rail = [0.2, 0.17, 0.13];
    for (const [x0, z0, x1, z1] of [[0, 0, 24, 0], [24, 0, 24, 18], [24, 18, 0, 18], [0, 18, 0, 0], [12, 0, 12, 18], [0, 9, 12, 9]]) {
      const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, ff = new V3(ux, 0, uz);
      for (let s = 0; s <= L; s += 2.5) box(cx + x0 + ux * s, cz + z0 + uz * s, 0.75, f, 0.07, 0.75, 0.07, rail);
      if (rng() < 0.85) for (const hgt of [0.6, 1.15]) box(cx + (x0 + x1) / 2, cz + (z0 + z1) / 2, hgt, ff, 0.03, 0.06, L / 2, rail);
    }
    box(cx - 6, cz + 4, 0.7, new V3(1, 0, 0.1).normalize(), 0.9, 0.7, 4, [0.17, 0.16, 0.14]);   // loading ramp
  }
  // concrete water troughs in a few paddocks
  for (const [x, z] of [[300, -150], [-200, -260], [-420, 120], [380, 290]]) box(x, z, 0.35, new V3(1, 0, 0), 1.4, 0.35, 0.45, [0.3, 0.29, 0.27]);
  // an old caravan by the western shed, and a rusted ute nose-down in a ditch
  { const f = new V3(0.8, 0, 0.6).normalize(); box(-200, 262, 1.35, f, 1.15, 1.1, 3.2, [0.5, 0.48, 0.42]); box(-200, 262, 2.5, f, 1.1, 0.06, 3.1, [0.5, 0.49, 0.46]);
    box(-200, 262, 0.35, f, 1.2, 0.18, 0.5, [0.12, 0.1, 0.09]); }
  { const f = new V3(0.2, -0.25, 1).normalize(); box(-130, -230, 0.55, f, 0.9, 0.42, 2.4, fade(hexRGB('#6a2418'), 0.5)); box(-130, -230, 1.15, f, 0.85, 0.3, 0.9, [0.08, 0.08, 0.09]); }
  { const f = new V3(1, 0, 0.3).normalize(); box(420, 160, 0.5, f, 0.95, 0.4, 2.3, [0.1, 0.07, 0.05]); }      // a burned-out car
  // a broken gate leaning on its post where a track leaves the road
  box(-230, 26, 0.6, new V3(1, 0, 0.5).normalize(), 1.8, 0.55, 0.04, [0.45, 0.45, 0.43]);
}

// ---------------------------------------------------------------- bales, windmill, tracks (built directly)
let fan = null;
function bales() {
  const geos = [];
  const cols = [[0.025, 0.025, 0.025], [0.025, 0.025, 0.025], [0.06, 0.12, 0.06], [0.55, 0.55, 0.53]];
  const row = (x0, z0, ux, uz, n, col, onEnd) => {
    for (let i = 0; i < n; i++) {
      if (rng() < 0.08) continue;
      const x = x0 + ux * i * 1.45, z = z0 + uz * i * 1.45, y = groundAt(x, z);
      const g = new THREE.CylinderGeometry(0.66, 0.66, 1.2, 12);
      if (!onEnd) { g.rotateZ(Math.PI / 2); g.rotateY(Math.atan2(ux, uz) + Math.PI / 2 + R(-0.1, 0.1)); g.translate(x, y + 0.64, z); }
      else g.translate(x + R(-0.1, 0.1), y + 0.6, z + R(-0.1, 0.1));
      const c = col.map(v => v * R(0.85, 1.15)), n2 = g.attributes.position.count, cc = new Float32Array(n2 * 3);
      for (let k = 0; k < n2; k++) cc.set(c, k * 3); g.setAttribute('color', new THREE.BufferAttribute(cc, 3)); geos.push(g);
    }
  };
  row(180, 222, 1, 0, 14, cols[0], true); row(181, 223.4, 1, 0, 10, cols[1], true);    // a double row by the farm sheds
  row(-300, 160, 0, 1, 9, cols[2], false);
  row(320, -120, 1, -0.2, 6, cols[3], false);
  const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40, specular: 0x222222 }));
  farScene.add(m);
}
function windmill() {
  const x = 300, z = -158, y = groundAt(x, z), grp = new THREE.Group(), H = 10.5;
  const steel = new THREE.MeshLambertMaterial({ color: 0x55534f });
  const leg = (a, b, w) => { const d = new V3().subVectors(b, a), L = d.length(); const m = new THREE.Mesh(new THREE.BoxGeometry(w, L, w), steel);
    m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); grp.add(m); };
  const c4 = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (const [sx, sz] of c4) leg(new V3(sx * 1.6, 0, sz * 1.6), new V3(sx * 0.3, H, sz * 0.3), 0.08);
  for (let k = 0; k < 5; k++) { const t0 = k / 5, t1 = (k + 1) / 5, w0 = mix(1.6, 0.3, t0), w1 = mix(1.6, 0.3, t1);
    for (let e = 0; e < 4; e++) { const [ax, az2] = c4[e], [bx, bz] = c4[(e + 1) % 4]; leg(new V3(ax * w0, t0 * H, az2 * w0), new V3(bx * w1, t1 * H, bz * w1), 0.04); } }
  // the fan: 18 sheet-steel blades on a ring, and the tail vane
  fan = new THREE.Group(); fan.position.set(0, H + 0.4, 0.5);
  const blade = new THREE.MeshLambertMaterial({ color: 0x8a8780, side: THREE.DoubleSide });
  for (let b = 0; b < 18; b++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.5).translate(0, 1.1, 0), blade); m.rotation.z = b / 18 * Math.PI * 2; m.rotateY(0.45); fan.add(m); }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.04, 4, 24), steel); fan.add(ring);
  const head = new THREE.Group(); head.position.set(0, 0, 0); head.add(fan);
  const vane = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0).translate(0, 0, 0), blade); vane.position.set(0, H + 0.5, -2.2); vane.rotation.y = Math.PI / 2; head.add(vane);
  leg(new V3(0, H + 0.4, 0.4), new V3(0, H + 0.4, -2.2), 0.06);
  grp.add(head);
  grp.position.set(x, y, z); grp.rotation.y = 0.6;
  grp.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  farScene.add(grp);
}
function trackTexture() {
  const c = mkCanvas(64, 256), g = c.getContext('2d');
  g.fillStyle = '#4a5a2a'; g.fillRect(0, 0, 64, 256);
  for (const x0 of [8, 44]) { g.fillStyle = '#5e5240'; g.fillRect(x0, 0, 12, 256); }
  for (let i = 0; i < 900; i++) { const k = Math.random(); g.fillStyle = k < 0.5 ? 'rgba(40,36,28,0.5)' : 'rgba(90,100,50,0.5)'; g.fillRect(Math.random() * 64, Math.random() * 256, 2, 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function tracks() {
  const paths = [
    [[205, 22], [205, 90], [210, 150], [215, 178]],                        // to the farm sheds
    [[-230, 23], [-228, 120], [-226, 225]],                                // to the western shed
    [[120, 11], [125, -60], [205, -110], [300, -150]],                     // to the windmill and trough
    [[-140, 11], [-150, -120], [-200, -255]],                              // a track up the western paddocks
  ];
  const tex = trackTexture(), W = 3.2;
  for (const [maxR, minR, parent] of [[165, 0, world], [1e9, 110, farScene]]) {
    const pos = [], uv = [], idx = [];
    for (const P of paths) {
      const pts = []; for (let i = 0; i < P.length - 1; i++) { const [ax, az2] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az2); for (let s = 0; s < L; s += 3) pts.push([ax + (bx - ax) * s / L, az2 + (bz - az2) * s / L]); }
      pts.push(P[P.length - 1]);
      let v = 0, open = false, base = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i], r = Math.hypot(x, z), ok = r < maxR && r > minR;
        if (!ok) { open = false; continue; }
        const [px, pz] = pts[Math.max(0, i - 1)], [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
        let tx = nx - px, tz = nz - pz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const y = groundAt(x, z) + 0.05; v += 3 / 12;
        if (!open) { base = pos.length / 3; open = true; } else { const a = pos.length / 3 - 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
        pos.push(x - tz * W / 2, y, z + tx * W / 2, x + tz * W / 2, y, z - tx * W / 2); uv.push(0, v, 1, v);
      }
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, transparent: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide }));
    m.receiveShadow = parent === world; parent.add(m);
  }
}

// ---------------------------------------------------------------- entry points
export function planFields() {
  rng = mulberry32(2024); near.length = 0; far.clear();
  extraBuilders.push((chunkFor, house, Rr, trees) => {
    boundaries((x, z) => Math.hypot(x, z) < NEAR ? null : chunkFor(x, z));
    farmStuff(chunkFor, house, trees);
  });
}
export function buildFields() {
  rng = mulberry32(99);
  scrub();
  // fences inside the near ring go in the near scene as one merged mesh
  const posts = [];
  { const { x0, z0, dx, dz } = PADDOCK;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of ['h', 'v']) {
      const ax = x0 + i * dx, azz = z0 + j * dz, bx = o === 'h' ? ax + dx : ax, bz = o === 'h' ? azz : azz + dz;
      if (o === 'h' && Math.abs(azz - 17) < 1) continue;
      const h = ph(i * 3 + (o === 'h' ? 1 : 2), j * 7 + 5); if (h < 0.22 || h >= 0.55) continue;
      const len = Math.hypot(bx - ax, bz - azz);
      for (let s = 0; s < len; s += 4) { const x = ax + (bx - ax) * s / len, z = azz + (bz - azz) * s / len, r = Math.hypot(x, z);
        if (r >= NEAR || r < 45 || blocked(x, z) || rng() < 0.08) continue;
        const g = new THREE.BoxGeometry(0.11, 1.24, 0.11); g.rotateZ(rng() < 0.1 ? R(-0.25, 0.25) : 0); g.translate(x, groundAt(x, z) + 0.6, z); posts.push(g); }
    } }
  if (posts.length) { const m = new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: 0x4a4238 })); m.castShadow = false; m.receiveShadow = true; world.add(m); }
  buildInstanced(near, impostorMat, world);
  for (const l of far.values()) buildInstanced(l, impostorMat, farScene);
  bales(); windmill(); tracks();
  console.log('fields', JSON.stringify({ near: near.length, far: [...far.values()].reduce((n, l) => n + l.length, 0) }));
}
export function updateFields(t) {
  if (fan) fan.rotation.z -= (0.4 + windU.uWind.value * 1.4) * 0.016;
}
