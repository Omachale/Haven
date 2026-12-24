import * as THREE from 'three';
import { mulberry32, clamp, smooth, mix, V3, windU, mkCanvas } from '../core.js';
import { farScene, atmo } from '../atmosphere.js';
import { groundAt } from './terrain.js';
import { TT, tileUV, buildTownAtlas, buildRoofTextures } from './facades.js';
import { Acc, hexRGB, fade, suburbLayout, toWorld } from './suburbs.js';
import { makeTree, buildInstanced, impostorMat, VARIANT } from './impostors.js';

/* ======================================================================
   Town centre (arc 4) — south of the highway, 1.5–3.5 km from the station.
   A rotated street grid on land rising gently away from the station, so the
   rows of buildings stack up in view. Main street runs east–west.
   Building kinds: heritage shops (2–3 storeys, verandas), offices (4–8),
   flats (3–5), industrial sheds, plus landmarks: hotel with a dying neon
   sign, church with spire, post office clock tower, water tower, car park.
   States: intact-ish, damaged, burned, collapsed.
   Local grid coords: a = east-ish, b = south-ish (metres from TOWN centre).
   ====================================================================== */
export const TOWN = { x: 120, z: 2350, th: -0.07 };
const CA = Math.cos(TOWN.th), SA = Math.sin(TOWN.th);
export const tw = (a, b) => [TOWN.x + a * CA - b * SA, TOWN.z + a * SA + b * CA];
const EA = new V3(CA, 0, SA), EB = new V3(-SA, 0, CA);
const STREET_B = [-760, -520, -300, -90, 130, 360, 600];   // east–west streets (main street at -90)
const STREET_A = [-900, -640, -380, -130, 130, 390, 650, 900];
const MAIN_B = -90;
let rng = mulberry32(2026);
const R = (a, b) => a + (b - a) * rng();
const pick = (a) => a[(rng() * a.length) | 0];
const FLOOR = 3.5;

// one building: centre (x,z) at ground, facing f (towards its street)
function building(A, x, z, f, w, d, floors, kind, state, opts = {}) {
  const up = new V3(0, 1, 0), r = new V3().crossVectors(up, f).normalize();
  let y0 = 1e9; for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) y0 = Math.min(y0, groundAt(x + r.x * p * w / 2 + f.x * q * d / 2, z + r.z * p * w / 2 + f.z * q * d / 2));
  y0 -= 0.3;
  const o = new V3(x, y0, z), P = (a, b, h) => o.clone().addScaledVector(r, a).addScaledVector(f, b).addScaledVector(up, h);
  const tint = fade(hexRGB(pick(['#e6dccb', '#d8c7a8', '#c9d1cf', '#e3d3bd', '#b9b1a3', '#d4c4b0', '#a9b6ad', '#cfc6b9'])), R(0.1, 0.4));
  A.walls.cur.aTint = tint; A.walls.cur.aLit = 0;
  const burned = state === 'burned', collapsed = state === 'collapsed';
  let top = floors;
  if (collapsed) top = Math.max(1, Math.round(floors * R(0.25, 0.6)));
  const parapet = kind === 'heritage' ? 0.9 : kind === 'office' || kind === 'flats' || kind === 'carpark' ? 0.5 : 0;
  const tileFor = (fl, front, k, n) => {
    if (burned) return fl === 0 && front ? TT.SHOP_BURNED : (rng() < 0.15 ? TT.CHAR : TT.CHAR_UP);
    const dmg = state === 'damaged' || collapsed;
    switch (kind) {
      case 'heritage':
        if (fl === 0) return front ? (dmg ? pick([TT.SHOP_BROKEN, TT.SHOP_BOARDED, TT.SHUTTER, TT.SHOP_BROKEN]) : pick([TT.SHOP, TT.SHOP2, TT.SHOP_BOARDED, TT.SHUTTER, TT.ENTRY, TT.SHOP_BROKEN])) : (k === 1 ? TT.BACK_DOOR : TT.PLASTER);
        return opts.brick ? (dmg && rng() < 0.6 ? TT.BRICK_BROKEN : TT.BRICK_WIN) : (dmg && rng() < 0.6 ? pick([TT.SASH_BROKEN, TT.SASH_BOARDED]) : rng() < 0.1 ? TT.SASH_BOARDED : TT.SASH);
      case 'office':
        if (fl === 0 && front) return dmg ? pick([TT.SHOP_BROKEN, TT.SHOP_BOARDED]) : pick([TT.ENTRY, TT.SHOP2, TT.SHOP_BROKEN]);
        return opts.glass ? (dmg || rng() < 0.15 ? TT.GLASS_BROKEN : TT.GLASS) : (dmg || rng() < 0.12 ? TT.RIBBON_BROKEN : TT.RIBBON);
      case 'flats': return fl === 0 && !front ? TT.PLASTER : (dmg && rng() < 0.5 ? TT.FLAT_BROKEN : TT.FLAT);
      case 'carpark': return fl === 0 ? TT.CONCRETE : TT.CARPARK;
      case 'shed': return front && k % 3 === 1 ? TT.IRON_DOOR : TT.IRON;
      case 'church': return k % 2 === 1 ? TT.CHURCH_WIN : TT.STONE;
      case 'stone': return fl === 0 && front && k === Math.floor(n / 2) ? TT.ENTRY : TT.STONE_WIN;
      default: return TT.PLASTER;
    }
  };
  const wall = (ax, az, bx, bz, len, front) => {
    const n = Math.max(1, Math.round(len / 3.5));
    for (let fl = 0; fl < top; fl++) for (let k = 0; k < n; k++) {
      let tile = tileFor(fl, front, k, n);
      if (opts.litFloor === fl && front && k === opts.litBay) { tile = TT.LIT_WIN; A.walls.cur.aLit = 1; }
      const t0 = k / n, t1 = (k + 1) / n, h0 = fl * FLOOR, h1 = (fl + 1) * FLOOR;
      let hTop = h1; if ((burned || collapsed) && fl === top - 1) hTop = h0 + FLOOR * R(0.3, 1);
      const uv = tileUV(tile); if (hTop < h1) uv[3] = mix(uv[1], uv[3], (hTop - h0) / FLOOR);
      A.walls.quad(P(mix(ax, bx, t0), mix(az, bz, t0), h0), P(mix(ax, bx, t1), mix(az, bz, t1), h0), P(mix(ax, bx, t1), mix(az, bz, t1), hTop), P(mix(ax, bx, t0), mix(az, bz, t0), hTop), uv, fl === 0 ? [0.78, 0.78, 0.78] : [0.92, 0.92, 0.92], [1, 1, 1]);
      A.walls.cur.aLit = 0;
    }
    if (parapet && !burned && !collapsed) { // parapet strip in the plain tile of the family
      const pt = kind === 'heritage' ? TT.PARAPET : TT.CONCRETE, uv = tileUV(pt); uv[3] = mix(uv[1], uv[3], parapet / FLOOR);
      for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, h0 = top * FLOOR; A.walls.quad(P(mix(ax, bx, t0), mix(az, bz, t0), h0), P(mix(ax, bx, t1), mix(az, bz, t1), h0), P(mix(ax, bx, t1), mix(az, bz, t1), h0 + parapet), P(mix(ax, bx, t0), mix(az, bz, t0), h0 + parapet), kind === 'heritage' && front ? tileUV(TT.PARAPET) : uv, [1, 1, 1]); }
    }
  };
  wall(-w / 2, d / 2, w / 2, d / 2, w, true); wall(w / 2, d / 2, w / 2, -d / 2, d, false); wall(w / 2, -d / 2, -w / 2, -d / 2, w, false); wall(-w / 2, -d / 2, -w / 2, d / 2, d, false);
  const H = top * FLOOR;
  // roof: flat (dark membrane) for most, pitched iron for sheds/church
  if (burned || collapsed) {
    A.solids.quad(P(-w / 2, d / 2, H * 0.5), P(w / 2, d / 2, H * 0.5), P(w / 2, -d / 2, H * 0.5), P(-w / 2, -d / 2, H * 0.5), [0, 0, 1, 1], [0.025, 0.022, 0.02]);
    if (collapsed) { // rubble spilling out of the front and a leaning floor slab
      for (let k = 0; k < 9; k++) A.solids.box(P(R(-w / 2, w / 2), d / 2 + R(-2, 4), R(0.3, 1.5)), r, f, R(1, 3), R(0.5, 1.8), R(1, 2.5), fade([0.45, 0.43, 0.4], R(0, 0.3)));
      const s0 = P(-w / 2 + 1, d / 2 + 2, 0.3), s1 = P(w / 2 - 1, d / 2 + 2, 0.3), s2 = P(w / 2 - 1, -d / 4, H + R(1, 4)), s3 = P(-w / 2 + 1, -d / 4, H + R(1, 4));
      A.solids.quad(s0, s1, s2, s3, [0, 0, 1, 1], [0.4, 0.39, 0.37]);
    }
    if (burned) A.solids.quad(P(-w / 2 - 4, d / 2 + 6, 0.35), P(w / 2 + 4, d / 2 + 6, 0.35), P(w / 2 + 4, -d / 2 - 3, 0.35), P(-w / 2 - 4, -d / 2 - 3, 0.35), [0, 0, 1, 1], [0.03, 0.028, 0.026]);
    return { H, P, r };
  }
  if (kind === 'shed' || kind === 'church') {
    const pitch = kind === 'church' ? 0.75 : 0.18, rise = (d / 2) * Math.tan(pitch);
    const rc = kind === 'church' ? [0.32, 0.3, 0.3] : fade(hexRGB(pick(['#8a8f90', '#6b4a32', '#4a5a44'])), 0.3);
    A.iron.quad(P(-w / 2 - 0.3, d / 2 + 0.3, H), P(w / 2 + 0.3, d / 2 + 0.3, H), P(w / 2 + 0.3, 0, H + rise), P(-w / 2 - 0.3, 0, H + rise), [0, 0, w / 2.2, d / 4], rc);
    A.iron.quad(P(w / 2 + 0.3, -d / 2 - 0.3, H), P(-w / 2 - 0.3, -d / 2 - 0.3, H), P(-w / 2 - 0.3, 0, H + rise), P(w / 2 + 0.3, 0, H + rise), [0, 0, w / 2.2, d / 4], rc);
    const uv = tileUV(kind === 'church' ? TT.STONE : TT.IRON);
    A.walls.tri(P(w / 2, d / 2, H), P(w / 2, -d / 2, H), P(w / 2, 0, H + rise), [[uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]]], [1, 1, 1]);
    A.walls.tri(P(-w / 2, -d / 2, H), P(-w / 2, d / 2, H), P(-w / 2, 0, H + rise), [[uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]]], [1, 1, 1]);
  } else {
    A.solids.quad(P(-w / 2, d / 2, H + 0.1), P(w / 2, d / 2, H + 0.1), P(w / 2, -d / 2, H + 0.1), P(-w / 2, -d / 2, H + 0.1), [0, 0, 1, 1], fade([0.22, 0.21, 0.2], R(0, 0.3)));
    // rooftop clutter
    const nb = kind === 'office' || kind === 'flats' ? 2 + ((rng() * 3) | 0) : (rng() < 0.4 ? 1 : 0);
    for (let k = 0; k < nb; k++) A.solids.box(P(R(-w / 3, w / 3), R(-d / 3, d / 3), H + 0.9), r, f, R(0.8, 2.5), R(0.6, 1.2), R(0.8, 2), [0.42, 0.42, 0.41]);
  }
  // verandah over the footpath on heritage shops
  if (kind === 'heritage' && !opts.noVerandah) {
    const vc = rng() < 0.5 ? [0.3, 0.3, 0.3] : fade(hexRGB(pick(['#7a2e24', '#4a5a44', '#3d4f5a'])), 0.4);
    const sag = state === 'damaged' && rng() < 0.4;
    A.solids.box(P(0, d / 2 + 1.6, 3.3 - (sag ? 0.6 : 0)), r, f, w / 2 - 0.05, 0.12, 1.6, vc);
    if (!sag) for (const px of [-w / 2 + 0.3, w / 2 - 0.3]) A.solids.box(P(px, d / 2 + 3.0, 1.65), r, f, 0.06, 1.65, 0.06, [0.5, 0.5, 0.5]);
  }
  return { H, P, r };
}

// spire / pyramid helper
function pyramid(A, base, half, h, col) {
  const c = [base.clone().add(new V3(-half, 0, -half)), base.clone().add(new V3(half, 0, -half)), base.clone().add(new V3(half, 0, half)), base.clone().add(new V3(-half, 0, half))];
  const tip = base.clone().add(new V3(0, h, 0));
  for (let i = 0; i < 4; i++) { const a = c[(i + 1) % 4], b = c[i]; A.tri(b, a, tip, [[0, 0], [1, 0], [0.5, 1]], col); }
}
function cylinder(A, base, rad, h, col, seg = 12, cap = true) {
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    const p0 = base.clone().add(new V3(Math.cos(a0) * rad, 0, Math.sin(a0) * rad)), p1 = base.clone().add(new V3(Math.cos(a1) * rad, 0, Math.sin(a1) * rad));
    A.quad(p1, p0, p0.clone().add(new V3(0, h, 0)), p1.clone().add(new V3(0, h, 0)), [0, 0, 1, 1], col);
    if (cap) A.tri(p1.clone().add(new V3(0, h, 0)), p0.clone().add(new V3(0, h, 0)), base.clone().add(new V3(0, h + rad * 0.4, 0)), [[0, 0], [1, 0], [0.5, 1]], col);
  }
}

// neon sign: one plane per letter so each can flicker or be dead
const neon = { letters: [], t: 0 };
function neonSign(pos, f, text, height) {
  const r = new V3().crossVectors(new V3(0, 1, 0), f).normalize();
  const W = text.length * height * 0.75;
  [...text].forEach((ch, i) => {
    const c = mkCanvas(128, 160), g = c.getContext('2d');
    g.font = '700 140px Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeText(ch, 64, 84);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.3, 0.08, 0.06), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(height * 0.8, height), mat);
    const p = pos.clone().addScaledVector(r, -W / 2 + (i + 0.5) * height * 0.75);
    m.position.copy(p); m.lookAt(p.clone().add(f)); farScene.add(m);
    // backing board
    neon.letters.push({ mat, mode: ch === 'T' ? 'dead' : ch === 'E' ? 'flicker' : 'on', seed: i * 1.7 });
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(W + 1, height * 1.3), new THREE.MeshLambertMaterial({ color: 0x1a1a1a, side: THREE.DoubleSide }));
  board.position.copy(pos).addScaledVector(f, -0.2); board.lookAt(board.position.clone().add(f)); farScene.add(board);
}

function townWallMaterial(atlas) {
  const m = new THREE.MeshLambertMaterial({ map: atlas.color, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tMask = { value: atlas.mask }; sh.uniforms.uLit = townU.uLit; sh.uniforms.uTime = windU.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTint;attribute float aLit;varying vec3 vTint;varying float vLitW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint=aTint;vLitW=aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMask;uniform float uLit,uTime;varying vec3 vTint;varying float vLitW;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n vec4 mk=texture2D(tMask,vMapUv);\n diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vTint*1.12,mk.r);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance+=vec3(1.0,0.62,0.3)*mk.g*vLitW*uLit*(0.8+0.2*sin(uTime*2.1))*1.8;`);
  };
  m.customProgramCacheKey = () => 'townWalls';
  return m;
}
const townU = { uLit: { value: 0 } };

export let townStats = {};
export const townLayout = { MAIN_B, STREET_A, STREET_B, hotelRoof: null, burnedBlock: [], stationRoad: null, pylonLine: [] };
export function buildTown() {
  rng = mulberry32(2026); neon.letters.length = 0;
  const atlas = buildTownAtlas(), roofTex = buildRoofTextures();
  const mats = {
    walls: townWallMaterial(atlas),
    iron: new THREE.MeshLambertMaterial({ map: roofTex.iron, vertexColors: true, side: THREE.DoubleSide }),
    solids: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    street: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  const SECT = 6, chunks = new Map();
  // town chunks fan out to the south; the northern suburb landmarks get chunks of their own
  const chunkFor = (x, z) => { const nth = z < 0, a = nth ? Math.atan2(x, -z) : Math.atan2(x, z); const s = (nth ? 100 : 0) + clamp(Math.floor((a + (nth ? 1.6 : 0.9)) / (nth ? 3.2 : 1.8) * SECT), 0, SECT - 1);
    if (!chunks.has(s)) chunks.set(s, { walls: new Acc([{ name: 'aTint', size: 3 }, { name: 'aLit', size: 1 }]), iron: new Acc(), solids: new Acc(), street: new Acc() }); return chunks.get(s); };
  const trees = [];
  const occupied = [];   // [a0,a1,b0,b1] footprints of landmarks, so plain buildings avoid them
  const free = (a, b, w, d) => !occupied.some(o => a + w / 2 > o[0] && a - w / 2 < o[1] && b + d / 2 > o[2] && b - d / 2 < o[3]);

  // streets
  const strip = (A, a0, b0, a1, b1, hw, col, lift = 0.15) => {
    const len = Math.hypot(a1 - a0, b1 - b0), n = Math.max(1, Math.ceil(len / 20)), da = (a1 - a0) / len, db = (b1 - b0) / len;
    for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n;
      const pt = (t, s) => { const [x, z] = tw(mix(a0, a1, t) - db * s, mix(b0, b1, t) + da * s); return new V3(x, groundAt(x, z) + lift, z); };
      A.quad(pt(t0, -hw), pt(t0, hw), pt(t1, hw), pt(t1, -hw), [0, 0, 1, 1], col); }
  };
  for (const b of STREET_B) for (let a = -980; a < 980; a += 200) { const [x, z] = tw(a + 100, b); const A = chunkFor(x, z); strip(A.street, a, b, Math.min(980, a + 200), b, b === MAIN_B ? 9 : 6, [0.13, 0.13, 0.135]); }
  for (const a of STREET_A) for (let b = -800; b < 700; b += 200) { const [x, z] = tw(a, b + 100); const A = chunkFor(x, z); strip(A.street, a, b, a, Math.min(700, b + 200), 6, [0.13, 0.13, 0.135]); }
  // "Station Road" connects the town to the highway (towards Haven)
  { // a gently curving road from the highway (just east of the station) to the town's west street
    const [ex, ez] = tw(-130, -800), c = (t) => { const x = mix(40, ex, t * t * (3 - 2 * t)) + Math.sin(t * Math.PI) * 120, z = mix(24, ez, t); return [x, z]; };
    townLayout.stationRoad = c;
    const A = chunkFor(0, 1200), N = 60;
    for (let k = 0; k < N; k++) { const [x0, z0] = c(k / N), [x1, z1] = c((k + 1) / N); const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz), px = -dz / l * 4.5, pz = dx / l * 4.5;
      const p = (x, z) => new V3(x, groundAt(x, z) + 0.2, z);
      A.street.quad(p(x0 - px, z0 - pz), p(x0 + px, z0 + pz), p(x1 + px, z1 + pz), p(x1 - px, z1 - pz), [0, 0, 1, 1], [0.12, 0.12, 0.125]); } }

  // ---- landmarks --------------------------------------------------------
  const place = (a, b, w, d, f) => { occupied.push([a - w / 2 - 4, a + w / 2 + 4, b - d / 2 - 4, b + d / 2 + 4]); const [x, z] = tw(a, b); return { x, z, A: chunkFor(x, z), f }; };
  const north = EB.clone().negate();   // facing back towards the station
  { // hotel: 7 storeys on the main street, dying neon on the roof facing the station
    const L = place(-150, MAIN_B - 22, 24, 18, north);
    const res = building(L.A, L.x, L.z, north, 24, 18, 7, 'heritage', 'damaged', { noVerandah: false, litFloor: 4, litBay: 2 });
    neonSign(res.P(0, 9.5, res.H + 3.2), north, 'HOTEL', 3.2);
    townLayout.hotelRoof = { a: res.P(-11, 3.5, res.H), b: res.P(11, 3.5, res.H) };   // behind the sign: only the upper body shows above it
  }
  { // post office with clock tower at the main street corner
    const L = place(140, MAIN_B - 18, 22, 16, north);
    const res = building(L.A, L.x, L.z, north, 22, 16, 2, 'stone', 'intact');
    const t = building(L.A, ...tw(140 + 7, MAIN_B - 26), north, 6, 6, 6, 'stone', 'intact');
    // clock faces on the top storey: replace by an extra storey of CLOCK tiles
    const P = t.P, uv = tileUV(TT.CLOCK); L.A.walls.cur.aLit = 0;
    for (const [a0, b0, a1, b1] of [[-3, 3, 3, 3], [3, 3, 3, -3], [3, -3, -3, -3], [-3, -3, -3, 3]]) L.A.walls.quad(P(a0, b0, t.H), P(a1, b1, t.H), P(a1, b1, t.H + 4), P(a0, b0, t.H + 4), uv, [1, 1, 1]);
    pyramid(L.A.iron, P(0, 0, t.H + 4), 3.4, 6, [0.3, 0.34, 0.3]);
  }
  { // church with a tall spire
    const L = place(-330, 210, 16, 32, EA.clone());
    building(L.A, L.x, L.z, EA.clone(), 16, 32, 3, 'church', rng() < 0.5 ? 'intact' : 'damaged');
    const [tx, tz] = tw(-330, 210 - 20); const ty = groundAt(tx, tz) - 0.3;
    const T0 = new V3(tx, ty, tz);
    building(L.A, tx, tz, north, 7, 7, 5, 'stone', 'intact');
    pyramid(L.A.iron, T0.clone().add(new V3(0, 5 * FLOOR, 0)), 3.6, 22, [0.28, 0.3, 0.3]);
  }
  { // water tower on the higher ground at the back of town
    const [x, z] = tw(520, 560); const y = groundAt(x, z); const A = chunkFor(x, z);
    for (const [dx, dz] of [[-4, -4], [4, -4], [4, 4], [-4, 4]]) A.solids.box(new V3(x + dx, y + 11, z + dz), new V3(1, 0, 0), new V3(0, 0, 1), 0.3, 11, 0.3, [0.4, 0.4, 0.38]);
    cylinder(A.solids, new V3(x, y + 22, z), 6.5, 7, [0.62, 0.62, 0.6], 16);
    occupied.push([510 - 12, 530 + 12, 550 - 12, 570 + 12]);
  }
  { // multi-storey car park
    const L = place(330, 230, 36, 40, north); building(L.A, L.x, L.z, north, 36, 40, 5, 'carpark', 'damaged');
  }
  { // collapsed office block and a burned-out block on the main street
    const L = place(-420, MAIN_B + 26, 26, 22, EB.clone()); building(L.A, L.x, L.z, EB.clone(), 26, 22, 7, 'office', 'collapsed');
    for (let a = 240; a < 420; a += 18) { const Lb = place(a + 9, MAIN_B - 16, 18, 16, north); building(Lb.A, Lb.x, Lb.z, north, 16, 16, 2, 'heritage', 'burned'); }
    townLayout.burnedBlock = [tw(290, MAIN_B - 16), tw(375, MAIN_B - 14)];
  }
  { // supermarket box with car park
    const L = place(640, -380, 60, 42, north); const res = building(L.A, L.x, L.z, north, 60, 42, 2, 'shed', 'damaged');
    const c = mkCanvas(512, 96), g = c.getContext('2d'); g.fillStyle = '#c8281e'; g.fillRect(0, 0, 512, 96); g.fillStyle = '#fff'; g.font = '800 70px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FRESHMART', 256, 52);
    g.fillStyle = 'rgba(40,30,20,0.55)'; for (let i = 0; i < 30; i++) g.fillRect(Math.random() * 512, Math.random() * 96, 30, 10);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(22, 4), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c) })); sign.material.map.colorSpace = THREE.SRGBColorSpace;
    sign.position.copy(res.P(0, 21.3, 8.2)); sign.lookAt(sign.position.clone().add(north)); sign.rotateZ(0.05); farScene.add(sign);
  }

  // ---- the edge of town along Station Road -------------------------------------
  // a derelict rival petrol station, a motel, warehouses and a container yard, a rural
  // supplies store: the usual NZ town entrance, all facing the road
  {
    const road = townLayout.stationRoad, up = new V3(0, 1, 0);
    const at = (t, off) => { const [x0, z0] = road(t), [x1, z1] = road(Math.min(1, t + 0.01)); const l = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / l, nz = (x1 - x0) / l;
      return { x: x0 + nx * off, z: z0 + nz * off, toRoad: new V3(-nx * Math.sign(off), 0, -nz * Math.sign(off)) }; };
    const board = (text, bg, fg, pos, f, w, h, font = 800) => { const c = mkCanvas(512, Math.round(512 * h / w)), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = fg; g.font = `${font} ${Math.round(c.height * 0.62)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, c.height * 0.54);
      g.fillStyle = 'rgba(40,30,20,0.5)'; for (let i = 0; i < 24; i++) g.fillRect(Math.random() * 512, Math.random() * c.height, 20 + Math.random() * 40, 6 + Math.random() * 12);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide })); m.position.copy(pos); m.lookAt(pos.clone().add(f)); farScene.add(m); return m; };
    const pole = (A, x, z, h) => A.solids.box(new V3(x, groundAt(x, z) + h / 2, z), null, new V3(0, 0, 1), 0.18, h / 2, 0.18, [0.3, 0.3, 0.29]);
    const toStation = (x, z) => new V3(-x, 0, -z).normalize();
    // derelict petrol station, west side
    { const p = at(0.93, -30), A = chunkFor(p.x, p.z), f = p.toRoad, r = new V3().crossVectors(up, f).normalize(), y = groundAt(p.x, p.z);
      building(A, p.x - f.x * 18, p.z - f.z * 18, f, 14, 9, 1, 'heritage', 'boarded');
      const C = (a, b) => new V3(p.x, y, p.z).addScaledVector(r, a).addScaledVector(f, b);
      for (const [a, b] of [[-8, -4], [8, -4], [-8, 4], [8, 4]]) A.solids.box(C(a, b).add(new V3(0, 2.6, 0)), null, f, 0.2, 2.6, 0.2, [0.55, 0.55, 0.52]);
      A.solids.box(C(0, 0).add(new V3(0, 5.4, 0)), null, f, 10, 0.4, 6, [0.62, 0.6, 0.56]);
      A.solids.box(C(-1.5, 3.4).add(new V3(0, 5.35, 0)), null, f, 4, 0.5, 0.3, [0.06, 0.06, 0.06]);    // a fallen fascia panel hangs off
      for (const a of [-4, 4]) A.solids.box(C(a, 0).add(new V3(0, 0.8, 0)), null, f, 0.5, 0.8, 0.4, [0.5, 0.15, 0.12]);
      const sp = C(10, 7); pole(A, sp.x, sp.z, 8);
      board('FUEL', '#1d4f2e', '#f2d23a', sp.clone().add(new V3(0, groundAt(sp.x, sp.z) + 7.6 - sp.y, 0)), toStation(sp.x, sp.z), 4, 2);
    }
    // motel, east side: a long row of units facing the road, an office at the end, a neon MOTEL sign by the road
    { const p = at(0.86, 34), A = chunkFor(p.x, p.z), f = p.toRoad, r = new V3().crossVectors(up, f).normalize();
      building(A, p.x, p.z, f, 46, 9, 1, 'flats', 'damaged');
      const o = new V3(p.x, 0, p.z).addScaledVector(r, -27).addScaledVector(f, 4); building(A, o.x, o.z, f, 9, 9, 1, 'heritage', 'intact');
      const sp = new V3(p.x, 0, p.z).addScaledVector(f, 24).addScaledVector(r, -26); pole(A, sp.x, sp.z, 9);
      neonSign(new V3(sp.x, groundAt(sp.x, sp.z) + 9.6, sp.z), toStation(sp.x, sp.z), 'MOTEL', 2.0);
    }
    // warehouses and a container yard, west side
    { for (const [t, off, w, d] of [[0.78, -55, 44, 26], [0.72, -62, 36, 30]]) { const p = at(t, off); building(chunkFor(p.x, p.z), p.x, p.z, p.toRoad, w, d, 2, 'shed', rng() < 0.5 ? 'damaged' : 'intact'); }
      const p = at(0.81, -30), A = chunkFor(p.x, p.z), f = p.toRoad, r = new V3().crossVectors(up, f).normalize();
      const cols = [[0.55, 0.12, 0.08], [0.1, 0.25, 0.45], [0.15, 0.35, 0.2], [0.6, 0.45, 0.1], [0.4, 0.4, 0.38], [0.5, 0.2, 0.05]];
      for (let i = 0; i < 16; i++) { const a = (i % 4) * 7 - 10 + R(-0.5, 0.5), b = Math.floor(i / 4) % 2 * 3.2 + R(-0.2, 0.2), lvl = i >= 8 ? 1 : 0;
        if (rng() < 0.2) continue; const c = new V3(p.x, groundAt(p.x, p.z), p.z).addScaledVector(r, a).addScaledVector(f, b + (lvl ? 0 : 0)).add(new V3(0, 1.3 + lvl * 2.6, 0));
        A.solids.box(c, null, r.clone().applyAxisAngle(up, R(-0.08, 0.08)), 6, 1.3, 1.25, cols[(rng() * cols.length) | 0].map(v => v * R(0.8, 1.1))); }
    }
    // rural supplies store, east side, with its sign and a row of tanks
    { const p = at(0.7, 40), A = chunkFor(p.x, p.z), f = p.toRoad, r = new V3().crossVectors(up, f).normalize();
      const res = building(A, p.x, p.z, f, 32, 20, 2, 'shed', 'intact');
      board('RURAL SUPPLIES', '#2a5a2a', '#f0f0e0', res.P(0, 10.4, 6.6), f, 16, 2.4);
      for (let i = 0; i < 4; i++) { const c = new V3(p.x, 0, p.z).addScaledVector(r, 20 + i * 4).addScaledVector(f, 4); A.solids.box(c.clone().setY(groundAt(c.x, c.z) + 1.6), null, f, 1.5, 1.6, 1.5, [0.2, 0.3, 0.22]); }
    }
    // power poles down the east verge of Station Road, a few leaning
    for (let t = 0.04; t < 0.97; t += 0.028) { const p = at(t, 8), A = chunkFor(p.x, p.z), y = groundAt(p.x, p.z), lean = rng() < 0.15 ? R(-0.12, 0.12) : 0;
      A.solids.box(new V3(p.x, y + 4.8, p.z), null, new V3(lean, 0, 1).normalize(), 0.13, 4.8, 0.13, [0.3, 0.28, 0.26]); A.solids.box(new V3(p.x, y + 9.2, p.z), null, p.toRoad, 0.07, 0.07, 1.0, [0.22, 0.2, 0.18]); }
    // an abandoned stock truck on the verge
    { const p = at(0.66, 7), A = chunkFor(p.x, p.z), f = new V3().crossVectors(p.toRoad, up).normalize(), y = groundAt(p.x, p.z);
      A.solids.box(new V3(p.x, y + 1.7, p.z), null, f, 1.25, 1.5, 5, [0.35, 0.3, 0.22]); A.solids.box(new V3(p.x, y + 1.5, p.z).addScaledVector(f, 6), null, f, 1.2, 1.3, 1.2, [0.55, 0.1, 0.08]); }
  }

  // ---- landmarks among the northern suburbs ------------------------------------
  // a school, a church, a row of shops on the arterial, a sports ground with floodlight
  // towers, a water tower, and a substation fed by a line of pylons from the foothills
  {
    const RS = suburbLayout.reserved, up = new V3(0, 1, 0);
    const Uw = new V3(suburbLayout.CU, 0, -suburbLayout.SU), Vw = new V3(-suburbLayout.SU, 0, -suburbLayout.CU), south = Vw.clone().negate();
    const W = (u, v) => toWorld(u, v);
    const bld = (u, v, f, w, d, floors, kind, state, opts) => { const [x, z] = W(u, v); return building(chunkFor(x, z), x, z, f, w, d, floors, kind, state, opts); };
    const post = (u, v, h, col, r = 0.12) => { const [x, z] = W(u, v); chunkFor(x, z).solids.box(new V3(x, groundAt(x, z) + h / 2, z), null, Vw, r, h / 2, r, col); };
    // school: three classroom blocks, a hall, a playing field with rugby posts
    { const [u0, u1, v0, v1] = RS.school;
      for (let k = 0; k < 3; k++) bld(u0 + 30 + k * 0, v0 + 22 + k * 26, south, 46, 9, 1, 'office', k === 1 ? 'burned' : 'damaged', { glass: false });
      bld(u0 + 92, v0 + 40, south, 26, 18, 2, 'shed', 'damaged');
      const fu = (u0 + u1) / 2 + 55, fv = (v0 + v1) / 2;
      for (const du of [-45, 45]) { post(fu + du, fv - 2.8, 7, [0.75, 0.75, 0.72], 0.1); post(fu + du, fv + 2.8, 7, [0.75, 0.75, 0.72], 0.1);
        const [x, z] = W(fu + du, fv); chunkFor(x, z).solids.box(new V3(x, groundAt(x, z) + 3, z), null, Uw, 0.06, 0.06, 2.8, [0.75, 0.75, 0.72]); }
      for (let u = u0; u <= u1; u += 4) { post(u, v0 + 2, 1.8, [0.3, 0.32, 0.3], 0.04); }
    }
    // church on a corner, with a timber spire
    { const [u0, u1, v0, v1] = RS.church, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      const res = bld(uc, vc, south, 14, 26, 1, 'church', 'damaged');
      const [x, z] = W(uc, vc - 15), A = chunkFor(x, z), g = groundAt(x, z);
      A.solids.box(new V3(x, g + 6, z), null, south, 2.6, 6, 2.6, [0.62, 0.6, 0.55]);
      pyramid(A.iron, new V3(x, g + 12, z), 2.8, 12, [0.25, 0.27, 0.27]);
    }
    // shops on the arterial: a corner dairy and a short row with a verandah, facing the road
    { const [u0, u1, v0, v1] = RS.shops;
      for (let k = 0; k < 4; k++) bld(u0 + 12, v0 + 14 + k * 22, Uw.clone(), 20, 14, 1, 'heritage', ['damaged', 'boarded', 'burned', 'intact'][k], {});
      for (let k = 0; k < 3; k++) bld(u1 - 14, v0 + 20 + k * 26, Uw.clone().negate(), 24, 16, k === 1 ? 2 : 1, 'heritage', ['intact', 'damaged', 'boarded'][k], {});
    }
    // sports ground: a field, rugby posts, four floodlight towers, a small stand
    { const [u0, u1, v0, v1] = RS.sports, fu = (u0 + u1) / 2, fv = (v0 + v1) / 2;
      for (const du of [-55, 55]) for (const dv of [-3, 3]) post(fu + du, fv + dv, 8, [0.8, 0.8, 0.78], 0.1);
      for (const [du, dv] of [[-70, -42], [70, -42], [-70, 42], [70, 42]]) { post(fu + du, fv + dv, 26, [0.45, 0.45, 0.43], 0.3);
        const [x, z] = W(fu + du, fv + dv); chunkFor(x, z).solids.box(new V3(x, groundAt(x, z) + 26.5, z), null, Vw, 2.2, 0.9, 0.4, [0.15, 0.15, 0.15]); }
      bld(fu, v0 + 6, Vw.clone(), 30, 8, 1, 'shed', 'damaged');
    }
    // water tower: a concrete tank on a column, on the rise
    { const [u0, u1, v0, v1] = RS.tower, [x, z] = W((u0 + u1) / 2, (v0 + v1) / 2), A = chunkFor(x, z), g = groundAt(x, z);
      cylinder(A.solids, new V3(x, g, z), 2.4, 22, [0.5, 0.49, 0.46], 12, false);
      cylinder(A.solids, new V3(x, g + 22, z), 7.5, 8, [0.56, 0.55, 0.52], 16, true);
      A.solids.box(new V3(x, g + 21.6, z), null, south, 7.8, 0.4, 7.8, [0.4, 0.39, 0.37], false);
    }
    // substation and a line of transmission pylons marching up to the foothills
    { const [u0, u1, v0, v1] = RS.substation, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      for (let k = 0; k < 6; k++) { const [x, z] = W(uc - 40 + (k % 3) * 40, vc - 20 + Math.floor(k / 3) * 40); chunkFor(x, z).solids.box(new V3(x, groundAt(x, z) + 2.2, z), null, south, 2.5, 2.2, 3.5, [0.42, 0.43, 0.42]); }
      for (let u = u0; u <= u1; u += 3) { post(u, v0, 2.4, [0.4, 0.4, 0.4], 0.04); post(u, v1, 2.4, [0.4, 0.4, 0.4], 0.04); }
      townLayout.pylonLine = []; for (let v = v1 + 260; v < 8200; v += 380) townLayout.pylonLine.push(W(uc + Math.sin(v / 1300) * 120, v));
    }
  }

  // ---- ordinary blocks along the streets ---------------------------------------
  let n = 0; const states = {};
  for (const b of STREET_B) for (const side of [-1, 1]) {
    let a = -960 + R(0, 20);
    const f = side < 0 ? EB.clone() : north;           // face the street
    while (a < 960) {
      const core = Math.abs(a) < 520 && b > -560 && b < 420;
      const w = core ? R(8, 22) : R(14, 30);
      const ac = a + w / 2; a += w + (core ? 0 : R(4, 30));
      if (STREET_A.some(sa => Math.abs(ac - sa) < w / 2 + 8)) continue;
      const d = core ? R(18, 30) : R(16, 26);
      const bc = b + side * (b === MAIN_B ? 12 : 9) + side * d / 2;
      if (!free(ac, bc, w, d)) continue;
      if (!core && rng() < 0.25) continue;            // vacant lots on the fringes
      let kind, floors, opts = {};
      if (core) { const k = rng(); if (k < 0.62) { kind = 'heritage'; floors = rng() < 0.75 ? 2 : 3; opts.brick = rng() < 0.35; }
        else if (k < 0.84) { kind = 'office'; floors = 4 + ((rng() * 5) | 0); opts.glass = rng() < 0.4; } else { kind = 'flats'; floors = 3 + ((rng() * 3) | 0); } }
      else { const k = rng(); if (k < 0.45) { kind = 'shed'; floors = 2; } else if (k < 0.75) { kind = 'flats'; floors = 2 + ((rng() * 3) | 0); } else { kind = 'heritage'; floors = 1 + ((rng() * 2) | 0); } }
      if (kind === 'heritage' && b !== MAIN_B && rng() < 0.6) opts.noVerandah = true;
      const sr = rng(), state = sr < 0.12 ? 'burned' : sr < 0.18 ? 'collapsed' : sr < 0.62 ? 'damaged' : 'intact';
      states[state] = (states[state] || 0) + 1;
      const [x, z] = tw(ac, bc);
      building(chunkFor(x, z), x, z, f, w, d, floors, kind, state, opts);
      n++;
      if (rng() < 0.25) { const [tx, tz] = tw(ac + R(-w / 2, w / 2), bc - side * (d / 2 + R(2, 6))); trees.push(makeTree(tx, tz, rng() < 0.2 ? VARIANT.dead[0] : VARIANT.street[(rng() * 2) | 0], R(0.4, 0.9))); }
    }
    // street trees along the main street and the avenues
    if (b === MAIN_B || rng() < 0.5) for (let ta = -900; ta < 900; ta += 16) { if (rng() < 0.35) continue; const [tx, tz] = tw(ta, b + side * (b === MAIN_B ? 7.5 : 5.5)); trees.push(makeTree(tx, tz, rng() < 0.15 ? VARIANT.dead[0] : VARIANT.street[(rng() * 2) | 0], R(0.6, 0.95))); }
  }
  // abandoned cars on the streets
  for (let k = 0; k < 140; k++) {
    const b = pick(STREET_B), a = R(-900, 900), [x, z] = tw(a, b + R(-4, 4)); const y = groundAt(x, z); const A = chunkFor(x, z);
    const ang = R(-0.5, 0.5) + (rng() < 0.15 ? 1.4 : 0), cr = EA.clone().applyAxisAngle(new V3(0, 1, 0), ang), cf = EB.clone().applyAxisAngle(new V3(0, 1, 0), ang);
    const burnt = rng() < 0.3, col = burnt ? [0.1, 0.07, 0.05] : fade(hexRGB(pick(['#7a1e1a', '#1e3a5a', '#cfcfcf', '#2a2a2a', '#5a5a3a', '#8a6a2a', '#e0e0d8'])), R(0.2, 0.6));
    A.solids.box(new V3(x, y + 0.55, z), cr, cf, 0.88, 0.38, 2.2, col); A.solids.box(new V3(x, y + 1.15, z).addScaledVector(cf, -0.2), cr, cf, 0.8, 0.27, 1.15, burnt ? col : [0.08, 0.09, 0.1]);
  }

  let draws = 0, tris = 0;
  for (const c of chunks.values()) for (const k of ['street', 'walls', 'iron', 'solids']) { const g = c[k].geo(); if (!g) continue; const m = new THREE.Mesh(g, mats[k]); m.matrixAutoUpdate = false; farScene.add(m); draws++; tris += g.index.count / 3; }
  buildInstanced(trees, impostorMat, farScene);
  townStats = { buildings: n, states, draws, tris, trees: trees.length };
  console.log('town', JSON.stringify(townStats));
}
export function updateTown(t) {
  const night = atmo.night;
  townU.uLit.value = night;
  for (const L of neon.letters) {
    let k = 1;
    if (L.mode === 'dead') k = (Math.sin(t * 0.37 + L.seed) > 0.985) ? 0.6 : 0.02;   // very occasionally sputters
    else if (L.mode === 'flicker') { const s = Math.sin(t * 13.0 + Math.sin(t * 3.1) * 4.0); k = s > 0.2 ? 1 : (Math.sin(t * 1.3) > 0.6 ? 0.05 : 0.7); }
    const i = (0.15 + 0.85 * night) * k;
    L.mat.color.setRGB(3.2 * i + 0.25, 0.55 * i + 0.06, 0.45 * i + 0.05);
  }
}
