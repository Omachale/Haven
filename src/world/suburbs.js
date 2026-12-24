import * as THREE from 'three';
import { mulberry32, clamp, smooth, mix, fbm, V3 } from '../core.js';
import { farScene, atmo } from '../atmosphere.js';
import { windU } from '../core.js';
import { groundAt } from './terrain.js';
import { T, tileUV, buildFacadeAtlas, buildRoofTextures } from './facades.js';
import { makeTree, buildInstanced, impostorMat, VARIANT } from './impostors.js';

/* ======================================================================
   Northern suburbs (arc 2)
   A grid of streets north of the highway, rotated a little off true
   north, filled with NZ houses in various states:
     bungalow (weatherboard, gable, iron) · state house (hip roof)
     brick-and-tile · 70s two-storey
   States: intact-ish, damaged, boarded up, burned out, gone (chimney only)
   Everything is merged into a handful of meshes per sector, so the
   whole suburb costs a few dozen draw calls.
   Grid coordinates: u runs east-ish, v runs north-ish (metres).
   ====================================================================== */
const TH = 0.12;                                     // grid rotation (rad)
const CU = Math.cos(TH), SU = Math.sin(TH);
export const toWorld = (u, v) => [u * CU - v * SU, -(u * SU + v * CU)];   // -> [x, z]
const U = new V3(CU, 0, -SU), Vv = new V3(-SU, 0, -CU);                    // unit vectors of u, v in world

export const SUBURB = { v0: 345, v1: 3300, artU: -150 };
const streetsV = []; { let v = SUBURB.v0; while (v < SUBURB.v1) { streetsV.push(v); v += v < 1800 ? 112 : 150; } }
const streetsU = [-1650, -1250, -850, -480, SUBURB.artU, 420, 820, 1220, 1620];
const halfWidth = (v) => Math.min(1900, 260 + 0.72 * v);
// layout facts other modules need (creature paths)
// lots kept free of houses for the bigger landmarks town.js builds (u0, u1, v0, v1)
const RESERVED = {
  school: [-450, -190, 797, 901], church: [330, 410, 685, 789], shops: [-235, -65, 1133, 1237],
  sports: [470, 770, 1021, 1125], tower: [560, 640, 1693, 1797], substation: [-760, -630, 2045, 2150],
};
export const suburbLayout = { streetsV, halfWidth, CU, SU, litHouses: [], burned: [], reserved: RESERVED };

let rng = mulberry32(777);
const R = (a, b) => a + (b - a) * rng();
const pick = (a) => a[(rng() * a.length) | 0];

// ---- geometry accumulator ------------------------------------------------
export class Acc {
  constructor(extra = []) { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; this.ex = {}; for (const e of extra) this.ex[e.name] = { size: e.size, data: [] }; this.cur = {}; }
  vert(p, n, uv, c) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(uv[0], uv[1]); this.c.push(c[0], c[1], c[2]);
    for (const k in this.ex) { const e = this.ex[k], v = this.cur[k]; if (e.size === 1) e.data.push(v); else e.data.push(...v); } return this.p.length / 3 - 1; }
  // a,b,c,d: counter-clockwise seen from the front; rect = [u0,v0,u1,v1]; cols per vertex optional
  quad(a, b, c, d, rect, col, colTop) {
    const n = new V3().subVectors(b, a).cross(new V3().subVectors(d, a)).normalize();
    const ct = colTop || col;
    const i0 = this.vert(a, n, [rect[0], rect[1]], col), i1 = this.vert(b, n, [rect[2], rect[1]], col), i2 = this.vert(c, n, [rect[2], rect[3]], ct), i3 = this.vert(d, n, [rect[0], rect[3]], ct);
    this.i.push(i0, i1, i2, i0, i2, i3);
  }
  tri(a, b, c, uvs, col) {
    const n = new V3().subVectors(b, a).cross(new V3().subVectors(c, a)).normalize();
    const i0 = this.vert(a, n, uvs[0], col), i1 = this.vert(b, n, uvs[1], col), i2 = this.vert(c, n, uvs[2], col); this.i.push(i0, i1, i2);
  }
  // axis-aligned-in-local-frame box: centre o, half extents along r, up, f
  box(o, r, f, hr, hu, hf, col, top = true) {
    const up = new V3(0, 1, 0); r = new V3().crossVectors(up, f).normalize();
    const P = (a, b, c) => o.clone().addScaledVector(r, a * hr).addScaledVector(up, b * hu).addScaledVector(f, c * hf), R0 = [0, 0, 1, 1];
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), R0, col);
    this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), R0, col);
    this.quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), R0, col);
    this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), R0, col);
    if (top) this.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), R0, col);
  }
  geo() {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    for (const k in this.ex) g.setAttribute(k, new THREE.Float32BufferAttribute(this.ex[k].data, this.ex[k].size));
    g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

// ---- palettes ----------------------------------------------------------
const PAINT = ['#e8e4da', '#efe6cf', '#cfd8c4', '#c6d3d9', '#d9c7a8', '#b9c2b0', '#dcd2c4', '#a8b6b8', '#e2d6b8', '#c9a58a', '#9fb09a'];
const IRON = ['#7a2e24', '#4a5a44', '#5e6064', '#2e3236', '#6b4a32', '#8a8f90', '#3d4f5a'];
const TILE = ['#7a3a28', '#3a3634', '#5a4436', '#6e2f22'];
export const hexRGB = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export const fade = (c, k) => { const l = (c[0] + c[1] + c[2]) / 3; return [mix(c[0], l, k), mix(c[1], l, k), mix(c[2], l, k)]; };

// ---- house builder -----------------------------------------------------
const STYLES = {
  bungalow: { fam: () => (rng() < 0.85 ? 'WB' : 'ST'), roof: 'gable', mat: 'iron', W: [9.5, 13], D: [9, 11], H: 2.7, pitch: [26, 34], storeys: 1 },
  state:    { fam: () => (rng() < 0.6 ? 'WB' : 'BR'), roof: 'hip', mat: () => (rng() < 0.6 ? 'tiles' : 'iron'), W: [10.5, 13], D: [8, 9.5], H: 2.5, pitch: [24, 28], storeys: 1 },
  brick:    { fam: () => 'BR', roof: 'hip', mat: 'tiles', W: [13, 17], D: [10, 12.5], H: 2.6, pitch: [22, 26], storeys: 1 },
  two70s:   { fam: () => (rng() < 0.5 ? 'ST' : 'WB'), roof: 'gable', mat: 'iron', W: [10, 13], D: [8.5, 10], H: 2.6, pitch: [12, 16], storeys: 2 },
};
const FAM_BASE = { WB: T.WB, BR: T.BR, ST: T.ST };

function chooseState(v) {
  const r = rng(), burnK = 0.11 + 0.05 * smooth(400, 2000, v);
  if (r < 0.06) return 'gone';
  if (r < 0.06 + burnK) return 'burned';
  if (r < 0.06 + burnK + 0.17) return 'boarded';
  if (r < 0.06 + burnK + 0.17 + 0.32) return 'damaged';
  return 'intact';
}

const LIT = { count: 0, here: 0 };
// lit windows have their own random stream so tuning them doesn't reshuffle the suburb
let litRng = mulberry32(31337);
function house(A, x, z, face, styleName, state, far) {
  const st = STYLES[styleName];
  const fam = typeof st.fam === 'function' ? st.fam() : st.fam;
  const base = FAM_BASE[fam];
  const roofMat = typeof st.mat === 'function' ? st.mat() : st.mat;
  const W = R(...st.W), D = R(...st.D), storeys = st.storeys, H = st.H * storeys;
  const pitch = THREE.MathUtils.degToRad(R(...st.pitch)), oh = 0.45;
  const up = new V3(0, 1, 0), f = face.clone().normalize(), r = new V3().crossVectors(up, f).normalize();
  // floor level: highest ground under the footprint, so nothing floats or sinks badly
  let y0 = -1e9; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) y0 = Math.max(y0, groundAt(x + r.x * a * W / 2 + f.x * b * D / 2, z + r.z * a * W / 2 + f.z * b * D / 2));
  y0 += 0.25;
  const o = new V3(x, y0, z);
  const P = (a, b, h) => o.clone().addScaledVector(r, a).addScaledVector(f, b).addScaledVector(up, h);
  const paint = fade(hexRGB(pick(PAINT)), R(0.1, 0.45));
  const burned = state === 'burned', gone = state === 'gone';
  const shadeBot = [0.72, 0.72, 0.72], shadeTop = [1, 1, 1];
  A.walls.cur.aTint = paint; A.walls.cur.aLit = 0;
  const solidsCol = (c) => c;

  // foundation plinth (cheap and grounds the house)
  if (!far || gone) A.solids.box(P(0, 0, -0.35), r, f, W / 2 + 0.05, 0.6, D / 2 + 0.05, [0.33, 0.32, 0.3], !gone);
  // chimney
  const hasChim = styleName !== 'two70s' && (rng() < 0.55 || gone);
  const chimA = (rng() < 0.5 ? -1 : 1) * (W / 2 - 0.6), chimB = R(-D / 4, D / 4);
  const ridgeH = H + (D / 2 + oh) * Math.tan(pitch);
  if (hasChim) A.solids.box(P(chimA, chimB, (ridgeH + 0.9) / 2), r, f, 0.38, (ridgeH + 0.9) / 2, 0.38, burned ? [0.22, 0.12, 0.09] : [0.42, 0.22, 0.16]);
  if (gone) { // just rubble and a chimney in an overgrown lot
    for (let k = 0; k < 4; k++) A.solids.box(P(R(-W / 3, W / 3), R(-D / 3, D / 3), 0.25), r, f, R(0.6, 1.6), R(0.2, 0.45), R(0.5, 1.4), [0.2, 0.18, 0.16]);
    return;
  }

  // ---- walls (segments ~2.5 m wide, tile per segment)
  const fill = (kind) => {
    if (burned) return kind === 'door' ? T.CHAR_DOOR : (rng() < 0.55 ? T.CHAR_WIN : T.CHAR);
    const b = base;
    switch (state) {
      case 'boarded': return kind === 'door' ? (fam === 'WB' ? T.BOARDED_DOOR : b + T.DOOR) : kind === 'win' ? (rng() < 0.85 ? b + T.BOARDED : b + T.BROKEN) : b + T.PLAIN;
      case 'damaged': return kind === 'door' ? b + T.DOOR : kind === 'win' ? (rng() < 0.6 ? b + T.BROKEN : b + T.WIN) : (rng() < 0.12 && fam !== 'ST' ? (fam === 'WB' ? T.STAINED : b + T.PLAIN) : b + T.PLAIN);
      default: return kind === 'door' ? b + T.DOOR : kind === 'win' ? (rng() < 0.12 ? b + T.CURTAIN : rng() < 0.2 ? b + T.BROKEN : b + T.WIN) : b + T.PLAIN;
    }
  };
  const wall = (ax, az, bx, bz, len, front) => {
    const n = Math.max(1, Math.round(len / (far ? 3.5 : 2.5)));
    const doorAt = front ? 1 + ((rng() * Math.max(1, n - 2)) | 0) : -1;
    const garageAt = front && !far && n >= 4 && rng() < 0.25 ? (doorAt === n - 1 ? 0 : n - 1) : -1;
    for (let s = 0; s < storeys; s++) for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      let tile;
      if (s === 0 && k === doorAt) tile = fill('door');
      else if (s === 0 && k === garageAt) tile = burned ? T.CHAR : base + T.GARAGE;
      else if (!front && rng() < 0.35) tile = fill('plain');
      else tile = rng() < (front ? 0.62 : 0.45) ? fill('win') : fill('plain');
      if (state === 'boarded' && fam !== 'ST' && rng() < 0.06) tile = fam === 'WB' ? T.GRAFFITI_WB : T.GRAFFITI_BR;
      if (state === 'damaged' && front && fam === 'BR' && rng() < 0.04) tile = T.GRAFFITI_BR;
      // a lit house: one or two of its front windows get curtains and a glow
      let lit = 0;
      if (front && LIT.allow && tile < 24 && (tile % 8 === T.CURTAIN || tile % 8 === T.WIN) && LIT.count < 10 && LIT.here < 2 && litRng() < 0.5) { tile = tile - (tile % 8) + T.CURTAIN; lit = 1; LIT.here++; }
      if (lit) LIT.count++;
      A.walls.cur.aLit = lit;
      let hTop = H / storeys * (s + 1), hBot = H / storeys * s;
      if (burned) { hTop = s === 0 ? H / storeys * R(0.35, 1.0) : hBot + R(0, 0.6) * H / storeys; if (hTop <= hBot + 0.05) continue; }
      const a = P(mix(ax, bx, t0), mix(az, bz, t0), hBot), b = P(mix(ax, bx, t1), mix(az, bz, t1), hBot);
      const c = P(mix(ax, bx, t1), mix(az, bz, t1), hTop), d = P(mix(ax, bx, t0), mix(az, bz, t0), hTop);
      const uv = tileUV(tile);
      if (burned) uv[3] = mix(uv[1], uv[3], (hTop - hBot) / (H / storeys));
      A.walls.quad(a, b, c, d, uv, s === 0 ? shadeBot : [0.86, 0.86, 0.86], s === storeys - 1 ? shadeTop : [0.86, 0.86, 0.86]);
    }
    A.walls.cur.aLit = 0;
  };
  wall(-W / 2, D / 2, W / 2, D / 2, W, true);         // front
  wall(W / 2, D / 2, W / 2, -D / 2, D, false);         // right
  wall(W / 2, -D / 2, -W / 2, -D / 2, W, false);       // back
  wall(-W / 2, -D / 2, -W / 2, D / 2, D, false);       // left

  // dark interior seen through holes, missing roof sheets and broken windows
  if (burned || state === 'damaged' || state === 'boarded') A.solids.quad(P(-W / 2 + 0.05, D / 2 - 0.05, H - 0.05), P(W / 2 - 0.05, D / 2 - 0.05, H - 0.05), P(W / 2 - 0.05, -D / 2 + 0.05, H - 0.05), P(-W / 2 + 0.05, -D / 2 + 0.05, H - 0.05), [0, 0, 1, 1], [0.02, 0.02, 0.02]);
  if (burned) {
    A.solids.quad(P(-W / 2 - 3, D / 2 + 3, 0.02 - y0 + groundAt(x, z)), P(W / 2 + 3, D / 2 + 3, 0.02 - y0 + groundAt(x, z)), P(W / 2 + 3, -D / 2 - 3, 0.02 - y0 + groundAt(x, z)), P(-W / 2 - 3, -D / 2 - 3, 0.02 - y0 + groundAt(x, z)), [0, 0, 1, 1], [0.035, 0.032, 0.03]);
    for (let k = 0; k < 5; k++) A.solids.box(P(R(-W / 2, W / 2), R(-D / 2, D / 2), 0.45), r, f, R(0.5, 1.5), R(0.15, 0.5), R(0.4, 1.2), [0.06, 0.05, 0.045]);
    if (rng() < 0.45) { // a roof slab that slid down into the shell
      const rc = [0.16, 0.1, 0.07], s0 = R(-W / 2, 0), s1 = s0 + R(W * 0.3, W * 0.55);
      A.iron.quad(P(s0, D / 2 + 0.3, R(0.4, 1.2)), P(s1, D / 2 + 0.3, R(0.4, 1.2)), P(s1 + R(-0.5, 0.5), R(-0.5, 0.8), H * R(0.6, 1.1)), P(s0 + R(-0.5, 0.5), R(-0.5, 0.8), H * R(0.6, 1.1)), [0, 0, 2, 2], rc);
    }
    A.solids.quad(P(-W / 2 + 0.05, D / 2 - 0.05, 0.3), P(W / 2 - 0.05, D / 2 - 0.05, 0.3), P(W / 2 - 0.05, -D / 2 + 0.05, 0.3), P(-W / 2 + 0.05, -D / 2 + 0.05, 0.3), [0, 0, 1, 1], [0.05, 0.045, 0.04]);
    // a few charred rafters still standing
    const nR = (rng() * 5) | 0;
    for (let k = 0; k < nR; k++) { const a = R(-W / 2 + 0.5, W / 2 - 0.5), tilt = R(0.2, 0.7); A.solids.box(P(a, D / 4, H * 0.6 + D / 4 * Math.tan(pitch) * tilt), r, f, 0.06, 0.06 + D / 4 * Math.tan(pitch) * tilt * 0.3, D / 4 + 0.3, [0.07, 0.06, 0.05]); }
    return;
  }

  // ---- roof
  const RA = roofMat === 'tiles' ? A.tiles : A.iron;
  const rc = fade(hexRGB(roofMat === 'tiles' ? pick(TILE) : pick(IRON)), R(0.1, 0.5));
  const lowH = H - oh * Math.tan(pitch), slopeLen = (D / 2 + oh) / Math.cos(pitch);
  const holes = state === 'damaged' ? R(0.1, 0.4) : state === 'boarded' ? R(0, 0.12) : 0;
  const strips = holes > 0 && !far ? Math.max(2, Math.round((W + 2 * oh) / 1.8)) : 1;
  const hip = st.roof === 'hip' ? Math.min(D / 2 + oh, W / 2) : 0;
  const sag = state === 'damaged' && rng() < 0.35 ? R(0.8, 2.2) * (rng() < 0.5 ? -1 : 1) : 0;
  const slope = (sgn) => {   // sgn +1 front, -1 back
    for (let k = 0; k < strips; k++) {
      if (strips > 1 && rng() < holes) continue;
      const t0 = k / strips, t1 = (k + 1) / strips;
      const ex0 = -W / 2 - oh, ex1 = W / 2 + oh;         // eave ends
      const rx0 = -W / 2 - oh + hip, rx1 = W / 2 + oh - hip;   // ridge ends
      const e0 = mix(ex0, ex1, t0), e1 = mix(ex0, ex1, t1), r0 = mix(rx0, rx1, t0), r1 = mix(rx0, rx1, t1);
      const a = sgn > 0 ? P(e0, D / 2 + oh, lowH) : P(-e0, -D / 2 - oh, lowH), b = sgn > 0 ? P(e1, D / 2 + oh, lowH) : P(-e1, -D / 2 - oh, lowH);
      const sagAt = (u) => sag === 0 ? 0 : -Math.max(0, (sag > 0 ? u : -u) / (W / 2 + oh)) * Math.abs(sag);
      const c = sgn > 0 ? P(r1, 0, ridgeH + sagAt(r1)) : P(-r1, 0, ridgeH + sagAt(-r1)), d = sgn > 0 ? P(r0, 0, ridgeH + sagAt(r0)) : P(-r0, 0, ridgeH + sagAt(-r0));
      const uvR = [e0 / 2.2, 0, e1 / 2.2, slopeLen / 2.2];
      RA.quad(a, b, c, d, uvR, rc);
    }
  };
  slope(1); slope(-1);
  if (hip > 0) {
    RA.tri(P(W / 2 + oh, D / 2 + oh, lowH), P(W / 2 + oh, -D / 2 - oh, lowH), P(W / 2 + oh - hip, 0, ridgeH), [[0, 0], [D / 2.2, 0], [D / 4.4, slopeLen / 2.2]], fade(rc, 0.05));
    RA.tri(P(-W / 2 - oh, -D / 2 - oh, lowH), P(-W / 2 - oh, D / 2 + oh, lowH), P(-W / 2 - oh + hip, 0, ridgeH), [[0, 0], [D / 2.2, 0], [D / 4.4, slopeLen / 2.2]], fade(rc, 0.05));
  } else {
    // gable ends in the wall family's plain tile
    const uv = tileUV(base + T.PLAIN);
    A.walls.cur.aTint = paint;
    A.walls.tri(P(W / 2, D / 2, H), P(W / 2, -D / 2, H), P(W / 2, 0, ridgeH), [[uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]]], shadeTop);
    A.walls.tri(P(-W / 2, -D / 2, H), P(-W / 2, D / 2, H), P(-W / 2, 0, ridgeH), [[uv[0], uv[1]], [uv[2], uv[1]], [(uv[0] + uv[2]) / 2, uv[3]]], shadeTop);
  }
  // sagging: a collapsed corner on some damaged houses (dark wedge reads as a hole from afar)
  // gutters: a thin dark line under the eaves on the front
  if (!far) A.solids.box(P(0, D / 2 + oh - 0.05, lowH - 0.08), r, f, W / 2 + oh, 0.07, 0.07, [0.18, 0.18, 0.17]);
}

// ---- material for walls: atlas colour, per-house paint tint, glowing window glass at night --
const litU = { uLit: { value: 0 }, uTime: windU.uTime };
function wallMaterial(atlas) {
  const m = new THREE.MeshLambertMaterial({ map: atlas.color, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tMask = { value: atlas.mask }; sh.uniforms.uLit = litU.uLit; sh.uniforms.uTime = litU.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTint;attribute float aLit;varying vec3 vTint;varying float vLitW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint=aTint;vLitW=aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMask;uniform float uLit,uTime;varying vec3 vTint;varying float vLitW;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 mk=texture2D(tMask,vMapUv);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vTint*1.15,mk.r);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float flick=0.75+0.25*sin(uTime*7.3+vLitW*3.0)*sin(uTime*3.1);
        totalEmissiveRadiance+=vec3(1.0,0.55,0.22)*mk.g*vLitW*uLit*flick*2.2;`);
  };
  m.customProgramCacheKey = () => 'suburbWalls';
  return m;
}

// ---- streets ------------------------------------------------------------------
function asphaltTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) { const k = 150 + Math.random() * 90 | 0; g.fillStyle = `rgba(${k},${k},${k},0.5)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  g.strokeStyle = 'rgba(40,40,40,0.6)'; g.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) { g.beginPath(); let x = Math.random() * 256, y = Math.random() * 256; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (Math.random() - 0.5) * 50; y += (Math.random() - 0.5) * 50; g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 25; i++) { g.fillStyle = `rgba(60,80,40,${0.15 + Math.random() * 0.25})`; g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 14, 2 + Math.random() * 6, Math.random() * 3, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
// a ribbon draped over the terrain between two grid points
function ribbon(A, u0, v0, u1, v1, halfW, col, lift = 0.12, step = 18, uvScale = 8) {
  const len = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.ceil(len / step));
  const du = (u1 - u0) / len, dv = (v1 - v0) / len, pu = -dv, pv = du;
  const at = (t, s) => { const u = mix(u0, u1, t) + pu * s, v = mix(v0, v1, t) + pv * s; const [x, z] = toWorld(u, v); return new V3(x, groundAt(x, z) + lift, z); };
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    const a = at(t0, -halfW), b = at(t0, halfW), c = at(t1, halfW), d = at(t1, -halfW);
    A.quad(a, b, c, d, [0, t0 * len / uvScale, 1, t1 * len / uvScale], col);
  }
}

// ---- build -----------------------------------------------------------------
export let suburbStats = {};
// other areas can queue houses ({x, z, face: V3, style, state, far}) or builders (fn(chunkFor, house, R))
export const extraHouses = [], extraBuilders = [];
export function buildSuburbs() {
  rng = mulberry32(777); litRng = mulberry32(31337); LIT.count = 0;
  const atlas = buildFacadeAtlas(), roofTex = buildRoofTextures();
  const mats = {
    walls: wallMaterial(atlas),
    iron: new THREE.MeshLambertMaterial({ map: roofTex.iron, vertexColors: true, side: THREE.DoubleSide }),
    tiles: new THREE.MeshLambertMaterial({ map: roofTex.tiles, vertexColors: true, side: THREE.DoubleSide }),
    solids: new THREE.MeshLambertMaterial({ vertexColors: true }),
    street: new THREE.MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  // sectors (angle around the station) x near/far, so off-screen chunks are culled
  const SECT = 10, chunks = new Map();
  const chunkFor = (x, z) => { const a = Math.atan2(x, -z), s = clamp(Math.floor((a + 1.6) / 3.2 * SECT), 0, SECT - 1), far = Math.hypot(x, z) > 1500 ? 1 : 0; const k = s * 2 + far;
    if (!chunks.has(k)) chunks.set(k, { walls: new Acc([{ name: 'aTint', size: 3 }, { name: 'aLit', size: 1 }]), iron: new Acc(), tiles: new Acc(), solids: new Acc(), street: new Acc() }); return chunks.get(k); };
  const trees = [], wires = [];
  let nHouses = 0, nBurned = 0;

  // streets: E-W "avenues" and N-S streets, plus the arterial road
  for (const v of streetsV) {
    const hw = halfWidth(v) + fbm(v * 0.01, 3.3) * 120;
    for (let u = -hw; u < hw; u += 240) { const u1 = Math.min(hw, u + 240), [x, z] = toWorld((u + u1) / 2, v); const A = chunkFor(x, z);
      ribbon(A.street, u, v, u1, v, 4.6, [0.26, 0.26, 0.27]);
      ribbon(A.street, u, v - 6.6, u1, v - 6.6, 1.3, [0.5, 0.49, 0.46], 0.16); ribbon(A.street, u, v + 6.6, u1, v + 6.6, 1.3, [0.5, 0.49, 0.46], 0.16); }
  }
  for (const u of streetsU) {
    const v0 = u === SUBURB.artU ? 30 : SUBURB.v0, art = u === SUBURB.artU;
    for (let v = v0; v < SUBURB.v1; v += 220) { if (Math.abs(u) > halfWidth(v) + 40) continue; const v1 = Math.min(SUBURB.v1, v + 220), [x, z] = toWorld(u, (v + v1) / 2); const A = chunkFor(x, z);
      ribbon(A.street, u, v, u, v1, art ? 6.5 : 4.6, [0.25, 0.25, 0.26]); }
  }

  // lots along each avenue, both sides
  for (const v of streetsV) {
    const hw = halfWidth(v), farBand = v > 1500;
    const occ = farBand ? 0.5 : 0.85;
    for (const side of [1, -1]) {
      let u = -hw + R(0, 10);
      while (u < hw) {
        const front = R(18, 24); const uc = u + front / 2; u += front;
        if (streetsU.some(su => Math.abs(uc - su) < 16)) continue;
        if (rng() > occ * (1 - 0.6 * smooth(hw * 0.8, hw, Math.abs(uc)))) continue;
        // parks and a sports field leave some blocks empty
        if (fbm(uc * 0.004, v * 0.004 + 7, 3) > 0.32) continue;
        const setback = R(6, 10), depth = R(8, 12);
        const vc = v + side * (6.6 + 1.5 + setback + depth / 2);
        if (Object.values(RESERVED).some(([a, b, c, d]) => uc > a - 10 && uc < b + 10 && vc > c && vc < d)) continue;
        const [x, z] = toWorld(uc, vc);
        const faceDir = Vv.clone().multiplyScalar(-side);       // front faces the street
        const style = farBand ? pick(['bungalow', 'state', 'state', 'brick', 'two70s']) : pick(['bungalow', 'bungalow', 'state', 'state', 'brick', 'two70s']);
        const state = chooseState(v);
        const A = chunkFor(x, z);
        const litBefore = LIT.count; LIT.here = 0; LIT.allow = side === 1 && state !== 'burned' && state !== 'gone' && v < 1500 && litRng() < 0.1;
        house(A, x, z, faceDir, style, state, farBand);
        if (LIT.count > litBefore) { LIT.where = (LIT.where || []).concat([[Math.round(x), Math.round(z)]]); suburbLayout.litHouses.push({ u: uc, v: vc, depth, x, z }); }
        nHouses++; if (state === 'burned') { nBurned++; suburbLayout.burned.push({ u: uc, v: vc, x, z, side }); }
        // gardens: overgrown trees and shrubs (more where the house is gone or burned)
        const nT = (state === 'gone' || state === 'burned' ? 3 : 1) + (rng() < 0.5 ? 1 : 0);
        for (let k = 0; k < nT; k++) {
          const tu = uc + R(-front / 2 + 2, front / 2 - 2), tv = v + side * (6.6 + 1.5 + setback + depth + R(2, 18) * (rng() < 0.7 ? 1 : -0.35));
          const [tx, tz] = toWorld(tu, tv);
          const vv = rng() < 0.12 ? VARIANT.cabbage[0] : rng() < 0.1 ? VARIANT.dead[0] : pick(VARIANT.street);
          trees.push(makeTree(tx, tz, vv, R(0.45, 1.0)));
        }
        if (state !== 'intact' || rng() < 0.4) {
          const nS = state === 'intact' ? 1 : 2 + ((rng() * 3) | 0);
          for (let k = 0; k < nS; k++) {
            const tu = uc + R(-front / 2 + 1, front / 2 - 1), tv = v + side * (6.6 + 1.5 + setback + R(-1.5, 1.2));
            const [tx, tz] = toWorld(tu, tv);
            trees.push(makeTree(tx, tz, rng() < 0.2 ? VARIANT.fern[0] : pick(VARIANT.broad), R(0.22, 0.4)));
          }
        }
        // front fence on near lots
        if (!farBand && rng() < 0.6) {
          const fv = v + side * 8.2, a = toWorld(uc - front / 2 + 0.3, fv), b = toWorld(uc + front / 2 - 0.3, fv);
          const mid = new V3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2); mid.y = groundAt(mid.x, mid.z) + 0.5;
          const fc = rng() < 0.35 ? [0.5, 0.49, 0.46] : rng() < 0.5 ? [0.3, 0.26, 0.21] : [0.36, 0.38, 0.38];
          const pieces = 1 + ((rng() * 3) | 0);
          for (let k = 0; k < pieces; k++) { if (rng() < 0.3) continue; const t0 = k / pieces, t1 = (k + 1) / pieces - 0.05;
            const pa = new V3(mix(a[0], b[0], t0), 0, mix(a[1], b[1], t0)), pb = new V3(mix(a[0], b[0], t1), 0, mix(a[1], b[1], t1)); const pm = pa.clone().lerp(pb, 0.5); pm.y = groundAt(pm.x, pm.z) + 0.45;
            A.solids.box(pm, U, Vv, pa.distanceTo(pb) / 2, R(0.3, 0.5), 0.05, fade(fc, R(0, 0.3))); }
        }
        // abandoned car in the drive or on the street
        if (!farBand && rng() < 0.16) {
          const cu = uc + R(-4, 4), cv = v + side * (rng() < 0.5 ? R(2.5, 3.5) : 6.6 + 1.5 + R(1, 4));
          const [cx, cz] = toWorld(cu, cv); const cy = groundAt(cx, cz);
          const burnt = rng() < 0.3, col = burnt ? [0.12, 0.08, 0.06] : fade(hexRGB(pick(['#7a1e1a', '#1e3a5a', '#cfcfcf', '#2a2a2a', '#5a5a3a', '#8a6a2a'])), R(0.2, 0.6));
          const ang = R(-0.3, 0.3), cr = U.clone().applyAxisAngle(new V3(0, 1, 0), ang), cf = Vv.clone().applyAxisAngle(new V3(0, 1, 0), ang);
          A.solids.box(new V3(cx, cy + 0.55, cz), cr, cf, 2.2, 0.38, 0.88, col);
          A.solids.box(new V3(cx, cy + 1.15, cz).addScaledVector(cr, -0.2), cr, cf, 1.15, 0.27, 0.8, burnt ? col : [0.08, 0.09, 0.1]);
        }
      }
      // street trees along this side of the avenue ("roads lined with trees")
      if (!(v > 2400 && rng() < 0.5)) {
        const sp = farBand ? 16 : 13;
        for (let tu = -hw; tu < hw; tu += sp) {
          // the nearest streets get fewer trees so the binoculars can see into the suburb
          if (rng() < 0.22 + 0.5 * (1 - smooth(700, 1300, v)) || streetsU.some(su => Math.abs(tu - su) < 10)) continue;
          const [tx, tz] = toWorld(tu + R(-1.5, 1.5), v + side * R(7.4, 8.6));
          trees.push(makeTree(tx, tz, rng() < 0.08 ? VARIANT.dead[0] : pick(VARIANT.street), R(0.75, 1.05)));
        }
      }
    }
    // power poles and sagging wires along the north verge
    let prev = null;
    for (let pu = -hw; pu < hw; pu += 42) {
      const [px, pz] = toWorld(pu, v + 7.9); const py = groundAt(px, pz);
      const lean = rng() < 0.1 ? R(-0.25, 0.25) : R(-0.03, 0.03);
      const A = chunkFor(px, pz);
      const top = new V3(px + Math.sin(lean) * 9, py + 9 * Math.cos(lean), pz);
      A.solids.box(new V3(px, py + 4.5, pz), U.clone(), Vv.clone(), 0.12, 4.5, 0.12, [0.45, 0.44, 0.41]);
      A.solids.box(top.clone().add(new V3(0, -0.4, 0)), U, Vv, 0.9, 0.06, 0.06, [0.3, 0.28, 0.25]);
      if (prev && rng() > 0.08) for (const off of [-0.75, 0, 0.75]) {
        const a = prev.clone().addScaledVector(U, off).add(new V3(0, -0.35, 0)), b = top.clone().addScaledVector(U, off).add(new V3(0, -0.35, 0));
        for (let s = 0; s < 6; s++) { const t0 = s / 6, t1 = (s + 1) / 6; const p0 = a.clone().lerp(b, t0), p1 = a.clone().lerp(b, t1); p0.y -= Math.sin(t0 * Math.PI) * 0.9; p1.y -= Math.sin(t1 * Math.PI) * 0.9; wires.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z); }
      }
      prev = top;
    }
  }
  for (const h of extraHouses) { const A = chunkFor(h.x, h.z); house(A, h.x, h.z, h.face, h.style, h.state, !!h.far); nHouses++; }
  for (const fn of extraBuilders) fn(chunkFor, house, R, trees);
  // assemble
  let draws = 0, tris = 0;
  for (const c of chunks.values()) for (const k of ['street', 'walls', 'iron', 'tiles', 'solids']) {
    const g = c[k].geo(); if (!g) continue;
    const m = new THREE.Mesh(g, mats[k]); m.matrixAutoUpdate = false; farScene.add(m); draws++; tris += g.index.count / 3;
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.7 })); farScene.add(wl);
  buildInstanced(trees, impostorMat, farScene);
  suburbStats = { houses: nHouses, burned: nBurned, lit: LIT.count, litAt: LIT.where, draws, tris, trees: trees.length };
  console.log('suburbs', JSON.stringify(suburbStats));
}
export function updateSuburbs() { litU.uLit.value = atmo.night; }

// test helper
if (typeof window !== 'undefined') window.__suburbs = { toWorld, layout: suburbLayout };
