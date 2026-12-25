import * as THREE from 'three';
import { mulberry32, mix, V3, mkCanvas } from '../core.js';
import { farScene } from '../atmosphere.js';
import { groundAt, urbanMask, forestDensity, LAKE, PADDOCK, PT, paddockType, paddockCell, isCrop, inClearing } from './terrain.js';
import { extraHouses, extraBuilders } from './suburbs.js';
import { VARIANT, makeTree } from './impostors.js';
import { tw } from './town.js';

/* ======================================================================
   The countryside fills in:
   - crop edges: the paddock table (terrain.js) marks some paddocks as maize,
     wheat, kale or ploughed; the shader colours them, and here each crop gets
     a "wall" of its own height round the edge (maize 2.4 m, wheat 0.9 m,
     kale 0.5 m) so the fields have volume when seen from the side;
   - houses: a ribbon of houses along the highway and Station Road, and
     farmsteads out in the paddocks, each with a shed, a water tank, garden
     trees, a hedge, and often a shelter belt or a row of poplars;
   - Lombardy poplar rows along the roads and some paddock edges.
   ====================================================================== */

let rng = mulberry32(31415);
const R = (a, b) => a + (b - a) * rng();
const pick = (a) => a[(rng() * a.length) | 0];
const az = (x, z) => Math.atan2(x, -z);
const angd = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const inSight = (x, z) => angd(az(x, z), 0) < 0.45 || angd(az(x, z), Math.PI) < 0.4 || angd(az(x, z), Math.PI / 2) < 0.3;
// keep clear of: the station and its neighbours, the lake, real forest, the suburbs and town
const BLOCK = [[150, 120, 300, 245], [-290, 190, -180, 285], [190, -60, 330, 15], [270, -190, 340, -130], [640, -440, 820, -300], [-780, 0, -650, 140]];
const bad = (x, z) => Math.hypot(x, z) < 260 || BLOCK.some(([a, b, c, d]) => x > a && x < c && z > b && z < d) || urbanMask(x, z) > 0.12 ||
  forestDensity(x, z) > 0.55 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 90 || groundAt(x, z) < LAKE.y + 3;
// Station Road, as town.js draws it (computed here because the houses are planned before the town is built)
const roadAt = (t) => { const [ex, ez] = tw(-130, -800), s = t * t * (3 - 2 * t); return [mix(40, ex, s) + Math.sin(t * Math.PI) * 120, mix(24, ez, t)]; };
const STATES = () => { const q = rng(); return q < 0.3 ? 'intact' : q < 0.65 ? 'damaged' : q < 0.8 ? 'boarded' : q < 0.95 ? 'burned' : 'gone'; };

const sites = [];      // { x, z, face, kind }
function chooseSites() {
  sites.length = 0;
  const ok = (x, z) => !bad(x, z) && !sites.some(s => Math.hypot(s.x - x, s.z - z) < 70) && !isCrop(x, z);
  // a ribbon along the highway, set back from the road, facing it
  for (const dir of [1, -1]) for (let x = 320 * dir; Math.abs(x) < 2100; x += dir * R(110, 260)) for (const side of [-1, 1]) {
    if (rng() < 0.35) continue;
    const hx = x + R(-20, 20), hz = 17 + side * R(30, 44);
    if (ok(hx, hz)) sites.push({ x: hx, z: hz, face: new V3(R(-0.1, 0.1), 0, -side).normalize(), kind: 'road' });
  }
  // and along Station Road
  for (let t = 0.14; t < 0.62; t += R(0.05, 0.08)) for (const side of [-1, 1]) {
    if (rng() < 0.4) continue;
    const [x0, z0] = roadAt(t), [x1, z1] = roadAt(t + 0.01), l = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / l, nz = (x1 - x0) / l, off = side * R(28, 40);
    const hx = x0 + nx * off, hz = z0 + nz * off;
    if (ok(hx, hz)) sites.push({ x: hx, z: hz, face: new V3(-nx * side, 0, -nz * side), kind: 'road' });
  }
  // farmsteads out in the paddocks, near a corner where the farm track would come in
  for (let k = 0, n = 0; k < 400 && n < 18; k++) {
    const a = R(0, Math.PI * 2), r = R(420, 1700), x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const [i, j] = paddockCell(x, z), cx = PADDOCK.x0 + (i + (rng() < 0.5 ? 0.12 : 0.88)) * PADDOCK.dx, cz = PADDOCK.z0 + (j + (rng() < 0.5 ? 0.15 : 0.85)) * PADDOCK.dz;
    if (!ok(cx, cz)) continue;
    sites.push({ x: cx, z: cz, face: new V3(-cx, 0, -cz).normalize().applyAxisAngle(new V3(0, 1, 0), R(-0.6, 0.6)), kind: 'farm' }); n++;
  }
}

// ---------------------------------------------------------------- crop edges
function cropTexture(kind) {
  const c = mkCanvas(256, 128), g = c.getContext('2d'); g.clearRect(0, 0, 256, 128);
  const rnd = mulberry32(kind * 77 + 5), Rr = (a, b) => a + (b - a) * rnd();
  if (kind === PT.MAIZE) {
    for (let i = 0; i < 70; i++) { const x = Rr(0, 256), top = Rr(8, 24);
      g.strokeStyle = `rgb(${Rr(42, 62) | 0},${Rr(72, 95) | 0},${Rr(24, 38) | 0})`; g.lineWidth = Rr(2, 3.5); g.beginPath(); g.moveTo(x, 128); g.lineTo(x + Rr(-3, 3), top); g.stroke();
      for (let k = 0; k < 6; k++) { const y = Rr(top + 10, 120), s = rnd() < 0.5 ? -1 : 1; g.lineWidth = Rr(2, 4); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + s * 14, y - 10, x + s * Rr(18, 30), y + Rr(0, 14)); g.stroke(); }
      g.strokeStyle = `rgb(${Rr(150, 180) | 0},${Rr(130, 150) | 0},${Rr(80, 100) | 0})`; g.lineWidth = 1.5; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x, top); g.lineTo(x + Rr(-6, 6), top - Rr(4, 9)); g.stroke(); }   // tassels
    }
  } else if (kind === PT.WHEAT) {
    for (let i = 0; i < 420; i++) { const x = Rr(0, 256), top = Rr(10, 40), col = `rgb(${Rr(140, 185) | 0},${Rr(115, 150) | 0},${Rr(55, 80) | 0})`;
      g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, 128); g.lineTo(x + Rr(-4, 4), top); g.stroke(); g.fillStyle = col; g.fillRect(x - 1.5, top - 6, 3, 8); }
  } else {
    for (let i = 0; i < 90; i++) { const x = Rr(0, 256), y = Rr(40, 120), r = Rr(8, 16); g.fillStyle = `rgb(${Rr(45, 70) | 0},${Rr(75, 100) | 0},${Rr(70, 95) | 0})`; g.beginPath(); g.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgb(40,58,52)'; g.fillRect(0, 110, 256, 18);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function cropEdges() {
  const H = { [PT.MAIZE]: 2.4, [PT.WHEAT]: 0.95, [PT.KALE]: 0.55 };
  for (const kind of [PT.MAIZE, PT.WHEAT, PT.KALE]) {
    const pos = [], uv = [], idx = [], h = H[kind];
    const strip = (ax, az2, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az2), n = Math.max(2, Math.ceil(L / 8)), base = pos.length / 3;
      for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az2 + (bz - az2) * t, y = groundAt(x, z);
        pos.push(x, y - 0.2, z, x, y + h * R(0.9, 1.1), z); uv.push(t * L / (h * 2.2), 0, t * L / (h * 2.2), 1); }
      // both windings, drawn one-sided: a double-sided material would light the back faces from below (black)
      for (let k = 0; k < n; k++) { const a = base + k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    };
    for (let j = -16; j < 16; j++) for (let i = -16; i < 16; i++) {
      if (paddockType(i, j) !== kind) continue;
      const x0 = PADDOCK.x0 + i * PADDOCK.dx + 3, x1 = x0 + PADDOCK.dx - 6, z0 = PADDOCK.z0 + j * PADDOCK.dz + 3, z1 = z0 + PADDOCK.dz - 6;
      if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) < 200) continue;
      strip(x0, z0, x1, z0); strip(x1, z0, x1, z1); strip(x1, z1, x0, z1); strip(x0, z1, x0, z0);
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(0).flatMap(() => [0, 1, 0]), 3));   // lit like the ground, not like a wall
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: cropTexture(kind), alphaTest: 0.45 }));
    farScene.add(m);
  }
}

// ---------------------------------------------------------------- plan (houses, trees) and build
export function planRural() {
  rng = mulberry32(31415);
  chooseSites();
  for (const s of sites) extraHouses.push({ x: s.x, z: s.z, face: s.face, style: pick(s.kind === 'farm' ? ['bungalow', 'bungalow', 'two70s', 'state'] : ['bungalow', 'state', 'state', 'brick', 'two70s']), state: STATES() });
  extraBuilders.push((chunkFor, house, Rr, trees) => {
    const tree = (x, z, v, sc) => { if (!bad(x, z)) trees.push(makeTree(x, z, v, sc)); };
    for (const s of sites) {
      const f = s.face, r = new V3().crossVectors(new V3(0, 1, 0), f).normalize(), P = (a, b) => [s.x + r.x * a + f.x * b, s.z + r.z * a + f.z * b];
      // shed and water tank behind the house
      { const [x, z] = P(R(-20, 20), -R(18, 28)), A = chunkFor(x, z), y = groundAt(x, z);
        A.solids.box(new V3(x, y + 1.7, z), null, f, R(3.5, 6), 1.7, R(3, 4.5), pick([[0.32, 0.3, 0.27], [0.35, 0.22, 0.15], [0.28, 0.32, 0.28]]));
        const [tx, tz] = P(R(-12, 12), -R(10, 14)); chunkFor(tx, tz).solids.box(new V3(tx, groundAt(tx, tz) + 1.3, tz), null, f, 1.4, 1.3, 1.4, [0.22, 0.27, 0.24]); }
      // garden trees, a cabbage tree by the drive, a hedge or flax along the front
      for (let k = 0; k < 3 + (rng() * 4 | 0); k++) { const [x, z] = P(R(-28, 28), R(-24, 12)); tree(x, z, pick([VARIANT.street[0], VARIANT.street[1], VARIANT.broad[0], VARIANT.cabbage[0], VARIANT.cabbage[0]]), R(0.55, 1.0)); }
      if (rng() < 0.7) for (let a = -18; a <= 18; a += 2.4) { if (rng() < 0.15) continue; const [x, z] = P(a, R(12, 15)); tree(x, z, rng() < 0.7 ? VARIANT.gorse[0] : VARIANT.flax[0], R(0.8, 1.3)); }
      // a shelter belt or a poplar row on one side (not where it would wall off a sightline)
      if (!inSight(s.x, s.z) || rng() < 0.3) {
        const pop = rng() < 0.5, side = rng() < 0.5 ? -1 : 1, b0 = R(-40, -20);
        for (let b = b0; b < b0 + R(50, 90); b += pop ? 5 : 5.5) { const [x, z] = P(side * R(30, 36), b); tree(x, z, pop ? VARIANT.poplar[0] : VARIANT.pine[0], R(0.8, 1.05)); }
      }
    }
    // poplar rows along the highway and Station Road, and a few along paddock edges
    for (const [xa, xb] of [[260, 1250], [-260, -1150]]) for (const side of [-1, 1]) {
      for (let x = xa; Math.abs(x) < Math.abs(xb); x += Math.sign(xb) * R(5.5, 7)) {
        if (rng() < 0.12 || Math.sin(x * 0.006 + side * 3) < -0.35) continue;   // the rows come and go
        const z = 17 + side * R(10.5, 12); tree(x, z, rng() < 0.06 ? VARIANT.dead[0] : VARIANT.poplar[0], R(0.85, 1.1));
      }
    }
    for (let t = 0.1; t < 0.4; t += 0.004) { if (rng() < 0.35 || Math.sin(t * 55) < 0.3) continue; /* short gappy clumps: the town is behind them */ const [x0, z0] = roadAt(t), [x1, z1] = roadAt(t + 0.01), l = Math.hypot(x1 - x0, z1 - z0);
      tree(x0 - (z1 - z0) / l * 11, z0 + (x1 - x0) / l * 11, VARIANT.poplar[0], R(0.85, 1.1)); }
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(R(-7, 7)), j = Math.floor(R(-7, 7)), alongX = rng() < 0.5, x0 = PADDOCK.x0 + i * PADDOCK.dx, z0 = PADDOCK.z0 + j * PADDOCK.dz;
      for (let s = 0; s < (alongX ? PADDOCK.dx : PADDOCK.dz); s += 6) { const x = x0 + (alongX ? s : 0) + R(-0.5, 0.5), z = z0 + (alongX ? 0 : s) + R(-0.5, 0.5);
        if (bad(x, z) || inSight(x, z) || Math.abs(z - 17) < 9) continue; trees.push(makeTree(x, z, VARIANT.poplar[0], R(0.85, 1.1))); }
    }
  });
}
export function buildRural() { rng = mulberry32(27182); cropEdges(); console.log('TEST rural', sites.length, 'houses'); }
