import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { renderer, world, GeoBuf, bufToGeo, cylBetween, R, rng, clamp, smooth, mix, V3, ih } from '../core.js';
import { MAT, leafAtlas } from '../textures.js';
import { LEAF, BARK, STRAPS, broadleafTree, cabbageTree, addLeafCard, addStrap } from '../vegetation.js';
import { farScene } from '../atmosphere.js';
import { heightAt, forestDensity, LAKE } from './terrain.js';

/* ======================================================================
   Impostor trees
   Real 3D trees are rendered once into an atlas (one tile per variant),
   then drawn as flat cut-outs that always face the station. Because the
   player never leaves the station, a single facing is all we need, so
   thousands of trees cost about as much as a few hundred real ones.
   Variants: 0-2 broadleaf, 3 cabbage tree, 4-5 podocarp, 6 tree fern, 7 dead.
   ====================================================================== */
export const TILES = 8, TILE_W = 256, TILE_H = 512;
export const VARIANT = { broad: [0, 1, 2], cabbage: [3], podo: [4, 5], fern: [6], dead: [7] };
export let atlas = null;
const frames = [];   // per variant: {H (frame height in m), treeH (actual tree height)}

// capture a generator's output from the shared vegetation buffers into standalone geometry
function capture(fn) {
  const oldLeaf = LEAF.buf; LEAF.buf = GeoBuf();
  const s0 = { pos: STRAPS.pos.length, nor: STRAPS.nor.length, uv: STRAPS.uv.length, col: STRAPS.col.length, flex: STRAPS.flex.length, idx: STRAPS.idx.length };
  const b0 = BARK.length;
  fn();
  const leaf = LEAF.buf.pos.length ? bufToGeo(LEAF.buf) : null; LEAF.buf = oldLeaf;
  let straps = null;
  if (STRAPS.pos.length > s0.pos) {
    const vb = s0.pos / 3; const sb = GeoBuf();
    sb.pos = STRAPS.pos.slice(s0.pos); sb.nor = STRAPS.nor.slice(s0.nor); sb.uv = STRAPS.uv.slice(s0.uv); sb.col = STRAPS.col.slice(s0.col); sb.flex = STRAPS.flex.slice(s0.flex);
    sb.idx = STRAPS.idx.slice(s0.idx).map(i => i - vb); straps = bufToGeo(sb);
    for (const k of Object.keys(s0)) STRAPS[k].length = s0[k];
  }
  const barkG = BARK.length > b0 ? mergeGeometries(BARK.splice(b0)) : null;
  return { leaf, straps, bark: barkG };
}

// tall emergent podocarp (rimu / kahikatea-ish): straight trunk, narrow layered crown
function podocarp(height, seed) {
  const tint = new THREE.Color().setHSL(0.27 + 0.03 * rng(), 0.35, 0.28 + 0.08 * rng());
  const top = new V3(R(-0.3, 0.3), height, R(-0.3, 0.3));
  BARK.push(cylBetween(new V3(0, -0.2, 0), top, height * 0.025, height * 0.01, 8));
  const tiers = 9 + (seed % 3);
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = height * (0.38 + 0.6 * f), rad = height * 0.16 * Math.pow(1 - f, 0.55) + 0.6;
    const c = new V3(top.x * f, y, top.z * f);
    const arms = 4 + (rng() * 3 | 0);
    for (let a = 0; a < arms; a++) {
      const ang = rng() * 6.28, end = c.clone().add(new V3(Math.cos(ang) * rad, -rad * 0.2, Math.sin(ang) * rad));
      BARK.push(cylBetween(c, end, height * 0.006, height * 0.003, 4));
      for (let k = 0; k < 14; k++) { const p = c.clone().lerp(end, R(0.35, 1.05)).add(new V3(R(-1, 1), R(-0.7, 0.4), R(-1, 1)).multiplyScalar(rad * 0.4 + 0.5)); addLeafCard(c, p, R(1.5, 2.5), 1, tint, 0.5); }
    }
    for (let k = 0; k < 10; k++) addLeafCard(c, c.clone().add(new V3(R(-1, 1), R(-0.4, 0.7), R(-1, 1)).multiplyScalar(rad * 0.55 + 0.6)), R(1.6, 2.6), 1, tint, 0.5);
  }
}
// ponga / tree fern: fibrous trunk, arching crown of fronds, a skirt of dead fronds
function treeFern(height) {
  const top = new V3(R(-0.2, 0.2), height, R(-0.2, 0.2));
  BARK.push(cylBetween(new V3(0, -0.1, 0), top, 0.16, 0.13, 7));
  const g0 = new THREE.Color(0.05, 0.08, 0.03), g1 = new THREE.Color(0.16, 0.22, 0.08), d0 = new THREE.Color(0.16, 0.12, 0.07), d1 = new THREE.Color(0.28, 0.22, 0.13);
  for (let i = 0; i < 16; i++) { const az = i / 16 * 6.28 + R(-0.15, 0.15), el = R(0.35, 1.0); const dir = new V3(Math.sin(el) * Math.cos(az), Math.cos(el), Math.sin(el) * Math.sin(az));
    addStrap(top, dir, R(2.2, 3.0), R(0.45, 0.6), R(0.35, 0.6), g0, g1, 0.2, 7, 0.1); }
  for (let i = 0; i < 9; i++) { const az = R(0, 6.28); const dir = new V3(Math.cos(az) * 0.2, -1, Math.sin(az) * 0.2).normalize();
    addStrap(top.clone().add(new V3(0, -0.15, 0)), dir, R(1.4, 2.0), 0.35, 0, d0, d1, 0.1, 4, 0.3); }
}

function bakeAtlas() {
  const W = TILE_W * TILES, H = TILE_H;
  atlas = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.75));
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-0.4, 1, 0.8); scene.add(key);
  const leafTex = leafAtlas();
  const leafMat = new THREE.MeshLambertMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
  const strapMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const barkMat = MAT.bark;
  const makers = [
    () => broadleafTree(0, 0, 11), () => broadleafTree(0, 0, 13, { lean: 0.12 }), () => broadleafTree(0, 0, 9),
    () => cabbageTree(0, 0, 6.5), () => podocarp(24, 1), () => podocarp(19, 2), () => treeFern(5.2),
    () => broadleafTree(0, 0, 12, { lean: 0.15 }),
  ];
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  cam.position.set(0, 0, 50); cam.lookAt(0, 0, 0);
  const prevTM = renderer.toneMapping, prevCol = new THREE.Color(); renderer.getClearColor(prevCol); const prevA = renderer.getClearAlpha();
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(atlas);
  renderer.setClearColor(new THREE.Color(0.045, 0.06, 0.03), 0); renderer.clear();
  renderer.setScissorTest(true);
  makers.forEach((mk, v) => {
    const g = capture(mk);
    const grp = new THREE.Group();
    if (g.leaf && v !== 7) grp.add(new THREE.Mesh(g.leaf, leafMat));
    if (g.straps) grp.add(new THREE.Mesh(g.straps, strapMat));
    if (g.bark) grp.add(new THREE.Mesh(g.bark, barkMat));
    scene.add(grp);
    const box = new THREE.Box3().setFromObject(grp);
    const treeH = box.max.y, halfW = Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z));
    const Hf = Math.max(treeH * 1.03, halfW * 4.1);
    frames[v] = { H: Hf, treeH };
    cam.left = -Hf / 4; cam.right = Hf / 4; cam.bottom = 0; cam.top = Hf; cam.updateProjectionMatrix();
    renderer.setViewport(v * TILE_W, 0, TILE_W, TILE_H); renderer.setScissor(v * TILE_W, 0, TILE_W, TILE_H);
    renderer.render(scene, cam);
    scene.remove(grp);
    grp.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  });
  renderer.setScissorTest(false);
  renderer.setRenderTarget(null);
  renderer.setViewport(0, 0, renderer.domElement.width / renderer.getPixelRatio(), renderer.domElement.height / renderer.getPixelRatio());
  renderer.toneMapping = prevTM; renderer.setClearColor(prevCol, prevA);
  leafTex.dispose();
}

// ---- runtime material & meshes ---------------------------------------
export function impostorMaterial() {
  const m = new THREE.MeshLambertMaterial({ map: atlas.texture, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTile;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.x=(vMapUv.x*0.96+0.02+aTile)/${TILES}.0;`);
  };
  m.customProgramCacheKey = () => 'impostor';
  return m;
}
const quad = (() => { const g = new THREE.PlaneGeometry(1, 2); g.translate(0, 1, 0);
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0.82, 0.57); return g; })();

function buildInstanced(list, mat, parent) {
  if (!list.length) return null;
  const g = new THREE.InstancedBufferGeometry().copy(quad);
  const tiles = new Float32Array(list.length);
  const im = new THREE.InstancedMesh(g, mat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V3(), p = new V3(), c = new THREE.Color(), up = new V3(0, 1, 0);
  list.forEach((t, i) => {
    const fr = frames[t.v], k = (t.h / fr.treeH) * fr.H / 2;
    q.setFromAxisAngle(up, Math.atan2(-t.x, -t.z) + R(-0.25, 0.25));
    s.set(k * (rng() < 0.5 ? -1 : 1), k, k); p.set(t.x, t.y, t.z);
    m4.compose(p, q, s); im.setMatrixAt(i, m4);
    c.setRGB(t.tint[0], t.tint[1], t.tint[2]); im.setColorAt(i, c);
    tiles[i] = t.v;
  });
  g.setAttribute('aTile', new THREE.InstancedBufferAttribute(tiles, 1));
  im.computeBoundingSphere(); im.boundingSphere.radius += 40;
  im.castShadow = false; im.receiveShadow = false;
  parent.add(im);
  return im;
}

// ---- placement -------------------------------------------------------
const pick = (arr) => arr[(rng() * arr.length) | 0];
function chooseVariant(x, z, h) {
  const n = -z, rnd = rng();
  if (rnd < 0.05) return VARIANT.dead[0];
  if (x < -450) return rnd < 0.5 ? pick(VARIANT.broad) : rnd < 0.82 ? pick(VARIANT.podo) : rnd < 0.94 ? VARIANT.fern[0] : VARIANT.dead[0];
  if (x > 600 && Math.abs(z - LAKE.z) < 2500) { const shore = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.35) < LAKE.r * 1.35; return shore && rnd < 0.3 ? VARIANT.cabbage[0] : rnd < 0.62 ? pick(VARIANT.broad) : rnd < 0.82 ? pick(VARIANT.podo) : VARIANT.dead[0]; }
  if (n > 2600) return rnd < 0.45 ? pick(VARIANT.podo) : rnd < 0.88 ? pick(VARIANT.broad) : VARIANT.fern[0];
  return rnd < 0.68 ? pick(VARIANT.broad) : rnd < 0.84 ? VARIANT.cabbage[0] : rnd < 0.93 ? pick(VARIANT.podo) : VARIANT.dead[0];
}
const HEIGHTS = [[10, 16], [11, 18], [8, 13], [5.5, 8.5], [20, 30], [17, 25], [4.5, 7], [9, 15]];
function makeTree(x, z, v, scale = 1) {
  const y = heightAt(x, z) - 0.4;
  const hr = HEIGHTS[v], h = R(hr[0], hr[1]) * scale;
  const k = R(0.95, 1.35), warm = R(-0.06, 0.08);
  const tint = v === 7 ? [k * 0.9, k * 0.88, k * 0.85] : [k * (1 + warm), k, k * (1 - warm * 1.5)];
  return { x, y, z, h, v, tint };
}

export let impostorStats = {};
export function buildImpostors(fineGrid) {
  bakeAtlas();
  const mat = impostorMaterial();
  const near = [], far = [];
  // 1) polar-log scatter: roughly constant density per unit of screen area
  const scatter = (r0, r1, tries, cap, accept) => {
    const L0 = Math.log(r0), L1 = Math.log(r1); let n = 0;
    for (let i = 0; i < tries && n < cap; i++) {
      const a = rng() * Math.PI * 2, r = Math.exp(L0 + (L1 - L0) * rng());
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      if (Math.abs(z - 17) < 14 && Math.abs(x) < 6000) continue;   // keep the old highway clear
      if (Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.35) < LAKE.r * 0.97) continue;
      const d = forestDensity(x, z);
      if (rng() > accept(d, r, x, z)) continue;
      const t = makeTree(x, z, chooseVariant(x, z));
      if (t.y > 1250) continue;
      (r < 165 ? near : far).push(t); n++;
    }
  };
  // near band: scattered regrowth only, sparse, and the view north kept fairly open
  const openNorth = (x, z) => (-z > 0 && Math.abs(Math.atan2(x, -z)) < 0.9) ? 0.35 : 1;
  scatter(50, 700, 60000, 2600, (d, r, x, z) => Math.pow(d, 2.2) * 0.9 * smooth(50, 90, r) * openNorth(x, z));
  // far band: forests proper
  scatter(700, 9500, 260000, 46000, (d) => Math.pow(d, 1.6));
  // 2) tree fringe along visible crests of the foothills and front range
  let crest = 0;
  if (fineGrid) {
    const { pos, W, Hh } = fineGrid, eye = 7.4;
    for (let i = 0; i < W; i += 1) {
      let maxA = -1;
      for (let j = 0; j < Hh - 1; j++) {
        const o = (j * W + i) * 3, x = pos[o], y = pos[o + 1], z = pos[o + 2], r = Math.hypot(x, z);
        const a = (y - eye) / r;
        const o2 = ((j + 1) * W + i) * 3, a2 = (pos[o2 + 1] - eye) / Math.hypot(pos[o2], pos[o2 + 2]);
        if (a >= maxA) { if (a2 < a && y < 1150 && y > 60 && forestDensity(x, z) > 0.4 && r < 16000) {
          const lat = r * 0.0038;
          for (let k = 0; k < 3; k++) { const jx = x + R(-lat, lat) * Math.cos(Math.atan2(x, -z)), jz = z + R(-lat, lat) * Math.sin(Math.atan2(x, -z));
            const t = makeTree(jx, jz, rng() < 0.55 ? pick(VARIANT.podo) : pick(VARIANT.broad), 1.15); t.y = y - 1.5; far.push(t); crest++; } }
          maxA = a; }
      }
    }
  }
  // sector the far trees so off-screen ones are culled
  const SECT = 24, BANDS = [0, 600, 2500, 1e9];
  const buckets = new Map();
  for (const t of far) { const a = Math.atan2(t.x, -t.z), s = Math.floor((a + Math.PI) / (2 * Math.PI) * SECT) % SECT, r = Math.hypot(t.x, t.z);
    const b = BANDS.findIndex((v, k) => r >= v && r < BANDS[k + 1]); const key = s * 4 + b; if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(t); }
  for (const l of buckets.values()) buildInstanced(l, mat, farScene);
  buildInstanced(near, mat, world);
  impostorStats = { near: near.length, far: far.length, crest, meshes: buckets.size + 1 };
  console.log('impostors', JSON.stringify(impostorStats));
}
