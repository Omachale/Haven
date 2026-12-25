import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, mix, V3 } from '../core.js';
import { farScene } from '../atmosphere.js';
import { groundAt, isCrop } from './terrain.js';
import { extraHouses, extraBuilders } from './suburbs.js';
import { VARIANT, makeTree } from './impostors.js';
import { townLayout } from './town.js';

/* ======================================================================
   South of the station, between the fields and the town:
   - the railway: a single line running east-west about 950 m out on a low
     embankment, a level crossing on Station Road (St Andrew's crosses,
     dead lamps), and a freight train that stopped and was never moved:
     a locomotive, box wagons, container flats and tankers, the last few
     derailed;
   - lifestyle blocks on the grassy slope to the south-west: a handful of
     houses, each with a shed, a pine shelter belt on its windward side,
     a hedge, a few in ruins.
   ====================================================================== */

let rng = mulberry32(5150);
const R = (a, b) => a + (b - a) * rng();
// east of x = 900 the line swings south, round the lake
const RAIL_Z = (x) => 950 + 40 * Math.sin(x / 1400) + Math.max(0, x - 900) ** 2 / 900;
// the line can't follow every bump: a smoothed bed height, a little proud of the ground
const bedY = (x) => { let s = 0, n = 0; for (let k = -60; k <= 60; k += 15) { s += groundAt(x + k, RAIL_Z(x + k)); n++; } return Math.max(s / n, groundAt(x, RAIL_Z(x))) + 0.9; };

function railway() {
  const geos = { ballast: [], rail: [], sleeper: [] };
  const X0 = -3600, X1 = 2400;
  const ys = new Map(); const Y = (x) => { const k = Math.round(x / 10) * 10; if (!ys.has(k)) ys.set(k, bedY(k)); return ys.get(k); };
  // ballast: a trapezoid ribbon; rails: two thin bars; no sleepers beyond what can be seen
  const pos = [], idx = [];
  for (let x = X0, i = 0; x <= X1; x += 10, i++) {
    const z = RAIL_Z(x), y = Y(x), gy = groundAt(x, z);
    pos.push(x, Math.min(gy, y - 1.0), z - 4.2, x, y, z - 1.9, x, y, z + 1.9, x, Math.min(gy, y - 1.0), z + 4.2);
    if (i > 0) { const a = (i - 1) * 4, b = i * 4; for (let k = 0; k < 3; k++) idx.push(a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  farScene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x5a5248, side: THREE.DoubleSide })));
  for (let x = X0; x < X1; x += 20) for (const off of [-0.55, 0.55]) {
    const xa = x, xb = x + 20, a = new V3(xa, Y(xa) + 0.18, RAIL_Z(xa) + off), b = new V3(xb, Y(xb) + 0.18, RAIL_Z(xb) + off);
    const d = new V3().subVectors(b, a), L = d.length(), bx = new THREE.BoxGeometry(0.09, 0.16, L);
    bx.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), d.normalize())); bx.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); geos.rail.push(bx);
  }
  farScene.add(new THREE.Mesh(mergeGeometries(geos.rail), new THREE.MeshLambertMaterial({ color: 0x3a2e26 })));
  return Y;
}

// the level crossing where Station Road crosses the line
function levelCrossing(Y) {
  const road = townLayout.stationRoad; if (!road) return;
  let best = 0, bd = 1e9; for (let t = 0; t <= 1; t += 0.002) { const [x, z] = road(t), d = Math.abs(z - RAIL_Z(x)); if (d < bd) { bd = d; best = t; } }
  const [cx] = road(best), cz = RAIL_Z(cx), y = Y(cx);
  const parts = [];
  const add = (g, x, yy, z, rotY = 0, rotZ = 0) => { g.rotateZ(rotZ); g.rotateY(rotY); g.translate(x, yy, z); parts.push(g); };
  for (const [sx, sz] of [[-6, -7], [6, 7]]) {
    const x = cx + sx, z = cz + sz, gy = groundAt(x, z);
    add(new THREE.BoxGeometry(0.15, 4.2, 0.15), x, gy + 2.1, z);
    for (const a of [0.6, -0.6]) add(new THREE.BoxGeometry(1.8, 0.28, 0.06), x, gy + 3.6, z, 0, a);   // St Andrew's cross
    for (const dx of [-0.35, 0.35]) add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 10), x + dx, gy + 2.9, z, 0, Math.PI / 2);   // dead lamps
  }
  const m = new THREE.Mesh(mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)), new THREE.MeshLambertMaterial({ color: 0xb8b4ac }));
  farScene.add(m);
  // the boom arms: one down across the road, one snapped off and lying in the grass
  const boomMat = new THREE.MeshLambertMaterial({ color: 0xc23a2c });
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(7, 0.18, 0.18), boomMat); b1.position.set(cx - 2.5, groundAt(cx - 6, cz - 7) + 1.1, cz - 7); farScene.add(b1);
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.18, 0.18), boomMat); b2.position.set(cx + 9, groundAt(cx + 9, cz + 9) + 0.15, cz + 9); b2.rotation.y = 0.6; farScene.add(b2);
}

// a freight train that stopped and was never moved
function train(Y) {
  const geos = [], cols = [];
  const push = (g, col) => { const n = (g.index ? g.toNonIndexed() : g); const c = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) c.set(col, i); n.setAttribute('color', new THREE.BufferAttribute(c, 3)); n.deleteAttribute('uv'); geos.push(n); };
  const place = (g, x, lift, roll = 0, yawOff = 0, side = 0) => {
    const z = RAIL_Z(x) + side, y = Y(x) + 0.3 + lift, dz = RAIL_Z(x + 1) - RAIL_Z(x - 1), yaw = Math.atan2(dz, 2) + yawOff;
    g.rotateX(roll); g.rotateY(-yaw); g.translate(x, y, z); return g; };
  let x = 230;
  // locomotive: long hood, cab at one end, KiwiRail-ish grey with a yellow nose, faded
  { const L = 17;
    push(place(new THREE.BoxGeometry(L, 0.5, 2.7), x + L / 2, 0.9), [0.12, 0.12, 0.12]);
    push(place(new THREE.BoxGeometry(L - 4.5, 2.4, 2.2), x + L / 2 - 1.6, 2.35), [0.32, 0.32, 0.31]);
    push(place(new THREE.BoxGeometry(3.4, 3.0, 2.7), x + L - 2.4, 2.65), [0.6, 0.48, 0.1]);
    push(place(new THREE.BoxGeometry(3.0, 0.7, 2.5), x + L - 2.4, 4.4), [0.2, 0.2, 0.2]);
    x += L + 1.2; }
  // wagons: box wagons, container flats, tankers; the last three derailed and slewed
  const kinds = ['box', 'box', 'cont', 'tank', 'cont', 'box', 'tank', 'cont', 'box', 'box'];
  kinds.forEach((k, i) => {
    const L = k === 'tank' ? 12 : 14.5, der = i >= kinds.length - 3, roll = der ? R(0.1, 0.35) * (i % 2 ? 1 : -1) : 0, yo = der ? R(-0.25, 0.25) : 0, side = der ? R(-1.5, 2.5) : 0, drop = der ? -0.6 : 0;
    const cx = x + L / 2;
    push(place(new THREE.BoxGeometry(L, 0.45, 2.6), cx, 0.85 + drop, roll, yo, side), [0.1, 0.09, 0.08]);
    if (k === 'box') push(place(new THREE.BoxGeometry(L - 0.4, 3.0, 2.7), cx, 2.6 + drop, roll, yo, side), [R(0.28, 0.4), R(0.14, 0.2), R(0.08, 0.12)]);
    if (k === 'cont') for (const o of [-3.4, 3.4]) { if (rng() < 0.2) continue; push(place(new THREE.BoxGeometry(6, 2.6, 2.45), cx + o, 2.4 + drop, roll, yo, side), [[0.55, 0.12, 0.08], [0.1, 0.25, 0.45], [0.15, 0.35, 0.2], [0.6, 0.45, 0.1], [0.75, 0.75, 0.72]][(rng() * 5) | 0]); }
    if (k === 'tank') { const c = new THREE.CylinderGeometry(1.35, 1.35, L - 1, 14); c.rotateZ(Math.PI / 2); push(place(c, cx, 2.5 + drop, roll, yo, side), [0.08, 0.08, 0.085]); }
    x += L + 1.0;
  });
  const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  farScene.add(m);
}

// lifestyle blocks on the grassy slope to the south-west
const BLOCKS = [[-520, 940, 'bungalow', 'intact'], [-780, 1180, 'two70s', 'damaged'], [-980, 820, 'bungalow', 'burned'], [-660, 1480, 'state', 'boarded'],
  [-1120, 1260, 'two70s', 'intact'], [-380, 1260, 'bungalow', 'damaged'], [-860, 1600, 'bungalow', 'gone']];
export function planSouth() {
  rng = mulberry32(5150);
  for (const [x, z, style, state] of BLOCKS) extraHouses.push({ x, z, face: new V3(-x, 0, -z).normalize().applyAxisAngle(new V3(0, 1, 0), R(-0.4, 0.4)), style, state });
  extraBuilders.push((chunkFor, house, Rr, trees) => {
    for (const [x, z] of BLOCKS) {
      // a shed beside the house
      const A = chunkFor(x, z), sx = x + R(-28, 28), sz = z + R(14, 26), y = groundAt(sx, sz), f = new V3(R(-1, 1), 0, R(-1, 1)).normalize();
      A.solids.box(new V3(sx, y + 1.6, sz), null, f, 4.5, 1.6, 3.5, [0.32, 0.3, 0.27]);
      A.iron.quad(new V3(sx - 5, y + 3.4, sz - 4), new V3(sx + 5, y + 3.4, sz - 4), new V3(sx + 5, y + 3.9, sz + 4), new V3(sx - 5, y + 3.9, sz + 4), [0, 0, 2, 2], [0.45, 0.25, 0.15]);
      // a pine shelter belt on the windward (west and south) sides, and a hedge along the front
      const bx = x - R(45, 60), bz = z + R(40, 55);
      for (let k = -55; k <= 55; k += 5.5) { if (rng() < 0.08) continue; trees.push(makeTree(bx + R(-1, 1), z + k + R(-1, 1), rng() < 0.08 ? VARIANT.dead[0] : VARIANT.pine[0], R(0.75, 1.0))); }
      for (let k = -50; k <= 40; k += 5.5) { if (rng() < 0.08) continue; trees.push(makeTree(x + k + R(-1, 1), bz + R(-1, 1), VARIANT.pine[0], R(0.7, 0.95))); }
      const hz = z - R(22, 30);
      for (let k = -30; k <= 30; k += 2.4) { if (rng() < 0.15) continue; trees.push(makeTree(x + k, hz + R(-0.6, 0.6), rng() < 0.8 ? VARIANT.gorse[0] : VARIANT.flax[0], R(0.9, 1.4))); }
      // a garden tree or two, a cabbage tree by the drive
      for (let k = 0; k < 3; k++) trees.push(makeTree(x + R(-25, 25), z + R(-15, 25), k === 0 ? VARIANT.cabbage[0] : VARIANT.street[(rng() * 2) | 0], R(0.6, 1.0)));
    }
    // long shelter belts and gorse lines across the slope
    for (let k = 0; k < 7; k++) {
      const x0 = R(-1400, -300), z0 = R(700, 1700), ang = R(-0.3, 0.3) + (rng() < 0.5 ? 0 : Math.PI / 2), len = R(150, 380), pine = rng() < 0.55;
      for (let s = 0; s < len; s += pine ? 5.5 : 2.5) { if (rng() < 0.08) continue; const x = x0 + Math.cos(ang) * s, z = z0 + Math.sin(ang) * s;
        trees.push(makeTree(x, z, pine ? VARIANT.pine[0] : VARIANT.gorse[0], pine ? R(0.75, 1.05) : R(0.9, 1.5))); }
    }
    // scattered scrub and cabbage trees over the slope
    for (let k = 0; k < 160; k++) { const x = R(-1500, -250), z = R(650, 1750); const q = rng(); if (isCrop(x, z)) continue;
      trees.push(makeTree(x, z, q < 0.3 ? VARIANT.cabbage[0] : q < 0.75 ? VARIANT.gorse[0] : q < 0.9 ? VARIANT.flax[0] : VARIANT.dead[0], R(0.6, 1.2))); }
  });
}
export function buildSouth() {
  rng = mulberry32(6262);
  const Y = railway();
  levelCrossing(Y);
  train(Y);
}
