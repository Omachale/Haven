import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { renderer, world, GeoBuf, bufToGeo, cylBetween, R, rng, clamp, smooth, mix, V3, ih } from '../core.js';
import { MAT, leafAtlas } from '../textures.js';
import { LEAF, BARK, STRAPS, broadleafTree, cabbageTree, addLeafCard, addStrap } from '../vegetation.js';
import { farScene } from '../atmosphere.js';
import { groundAt, groundUnder, forestDensity, LAKE, inClearing } from './terrain.js';

/* ======================================================================
   Impostor trees
   Real 3D trees are rendered once into an atlas (one tile per variant),
   then drawn as flat cut-outs that always face the station. Because the
   player never leaves the station, a single facing is all we need, so
   thousands of trees cost about as much as a few hundred real ones.
   Variants: 0-2 bush broadleaf, 3 cabbage tree, 4-5 podocarp, 6 tree fern, 7 dead,
   8-9 open street trees.
   ====================================================================== */
export const TILES = 16, TILE_W = 256, TILE_H = 512;
export const VARIANT = { broad: [0, 1, 2], cabbage: [3], podo: [4, 5], fern: [6], dead: [7], street: [8, 9], gorse: [10], flax: [11], toetoe: [12], pine: [13], tussock: [14], poplar: [15] };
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
  const tint = new THREE.Color().setHSL(0.27 + 0.03 * rng(), 0.33, 0.36 + 0.08 * rng());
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
// Native bush tree for the distant forest: a stout trunk and a dense crown built from
// several leafy lobes, so at a distance it reads as a solid canopy, not a tuft on a stick.
// shape: 'dome' (tawa, puriri), 'oval' (kanuka), 'spread' (wide, leaning)
function bushTree(height, shape) {
  const S = { dome: [0.60, 0.36, 0.34, 0.06], oval: [0.62, 0.22, 0.38, 0.04], spread: [0.58, 0.50, 0.28, 0.12] }[shape];
  const [cy, rx, ry, lean] = S;
  const tint = new THREE.Color().setHSL(R(0.22, 0.29), R(0.38, 0.5), R(0.34, 0.42));
  const top = new V3(R(-lean, lean) * height, cy * height, R(-lean, lean) * height);
  BARK.push(cylBetween(new V3(0, -0.3, 0), top.clone().multiplyScalar(0.75), height * 0.034, height * 0.022, 9));
  const base = top.clone().multiplyScalar(0.55);
  const lobes = shape === 'oval' ? 7 : 9;
  const sz = height / 11;
  for (let l = 0; l < lobes; l++) {
    // lobe centres spread over the crown envelope, upper half favoured
    const az = l / lobes * 6.28 + R(-0.3, 0.3), el = R(-0.25, 0.85);
    const c = top.clone().add(new V3(Math.cos(az) * Math.cos(el) * rx * height * 0.62, Math.sin(el) * ry * height * 0.62, Math.sin(az) * Math.cos(el) * rx * height * 0.62));
    BARK.push(cylBetween(base, c, height * 0.014, height * 0.007, 5));
    const lr = (shape === 'oval' ? 0.16 : 0.2) * height * R(0.85, 1.15);
    for (let k = 0; k < 46; k++) {
      // points on the lobe's outer shell, flattened underneath
      const u = R(0, 6.28), v = Math.acos(R(-0.55, 1)), d = R(0.7, 1.05) * lr;
      const p = c.clone().add(new V3(Math.sin(v) * Math.cos(u) * d, Math.cos(v) * d * 0.85, Math.sin(v) * Math.sin(u) * d));
      addLeafCard(c, p, R(1.3, 2.1) * sz, 0, tint, 0.5);
    }
  }
  // a cap on top so the crown has no hole in the middle
  for (let k = 0; k < 40; k++) { const p = top.clone().add(new V3(R(-1, 1) * rx * height * 0.5, R(0.1, 1) * ry * height * 0.7, R(-1, 1) * rx * height * 0.5)); addLeafCard(top, p, R(1.4, 2.2) * sz, 0, tint, 0.5); }
}
// Gorse: a dense, low, wide dome, dark green with yellow flowers
function gorse(h) {
  const dark = new THREE.Color().setHSL(0.27, 0.45, 0.22), yellow = new THREE.Color(0.4, 0.31, 0.04);
  for (let l = 0; l < 6; l++) {
    const a = l / 6 * 6.28 + R(-0.4, 0.4), c = new V3(Math.cos(a) * h * 0.45, h * R(0.4, 0.6), Math.sin(a) * h * 0.45), lr = h * R(0.45, 0.6);
    for (let k = 0; k < 34; k++) {
      const u = R(0, 6.28), v = Math.acos(R(-0.3, 1)), d = R(0.75, 1.05) * lr;
      const p = c.clone().add(new V3(Math.sin(v) * Math.cos(u) * d, Math.cos(v) * d * 0.8, Math.sin(v) * Math.sin(u) * d));
      p.y = Math.max(p.y, 0.15);
      addLeafCard(c, p, R(0.45, 0.7), 0, dark, 0.3);
      // yellow flowers: small untextured flecks on the upper surface (the leaf texture is green)
      if (p.y > c.y && rng() < 0.22) { const d = new V3(R(-1, 1), R(0.2, 1), R(-1, 1)).normalize(); addStrap(p.clone().addScaledVector(d, 0.1), d, R(0.18, 0.3), R(0.14, 0.22), 0, yellow, yellow, 0.3, 1, 0.8); }
    }
  }
}
// Flax (harakeke): a fan of long sword leaves, and a few tall dark flower stalks
function flax(h) {
  const c0 = new THREE.Color(0.05, 0.075, 0.035), c1 = new THREE.Color(0.1, 0.13, 0.055);
  for (let i = 0; i < 44; i++) {
    const az = R(0, 6.28), el = R(0.95, 1.45), dir = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    addStrap(new V3(R(-0.15, 0.15), 0, R(-0.15, 0.15)), dir, h * R(0.7, 1.0), 0.1, R(0.12, 0.35), c0, c1, 0.2, 6, 0.1);
  }
  for (let i = 0; i < 2; i++) { const top = new V3(R(-0.4, 0.4), h * R(1.2, 1.45), R(-0.4, 0.4)); BARK.push(cylBetween(new V3(0, 0, 0), top, 0.025, 0.015, 4));
    for (let k = 0; k < 5; k++) BARK.push(cylBetween(top.clone().add(new V3(0, -k * 0.18, 0)), top.clone().add(new V3(R(-0.25, 0.25), -k * 0.18 + 0.1, R(-0.25, 0.25))), 0.02, 0.01, 3)); }
}
// Toetoe: a fountain of thin arching leaves, with pale feathery plumes on tall stems
function toetoe(h) {
  const c0 = new THREE.Color(0.12, 0.14, 0.06), c1 = new THREE.Color(0.26, 0.26, 0.12);
  for (let i = 0; i < 110; i++) {
    const az = R(0, 6.28), el = R(0.75, 1.4), dir = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    addStrap(new V3(R(-0.25, 0.25), 0, R(-0.25, 0.25)), dir, h * R(0.5, 0.75), 0.05, R(0.45, 0.85), c0, c1, 0.3, 5, 0.1);
  }
  const cream = new THREE.Color(0.29, 0.27, 0.2);
  for (let i = 0; i < 7; i++) {
    const lean = new V3(R(-0.3, 0.3), 0, R(-0.3, 0.3)), top = new V3(lean.x * h, h * R(0.75, 0.92), lean.z * h);
    BARK.push(cylBetween(new V3(0, 0, 0), top, 0.014, 0.008, 3));
    // a drooping plume hanging off the top of the stem
    for (let k = 0; k < 9; k++) { const d = new V3(lean.x * 1.2 + R(-0.25, 0.25), R(-1, -0.55), lean.z * 1.2 + R(-0.25, 0.25)).normalize(); addStrap(top.clone().add(new V3(0, 0.1, 0)), d, R(0.45, 0.7), R(0.07, 0.12), 0.05, cream, cream.clone().multiplyScalar(0.8), 0.6, 3, 0.4); }
  }
}
// Tussock: a dense tuft of fine golden-green blades, no plumes
function tussock(h) {
  const c0 = new THREE.Color(0.13, 0.13, 0.06), c1 = new THREE.Color(0.3, 0.27, 0.12);
  for (let i = 0; i < 90; i++) {
    const az = R(0, 6.28), el = R(0.6, 1.45), dir = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    addStrap(new V3(R(-0.12, 0.12), 0, R(-0.12, 0.12)), dir, h * R(0.7, 1.1), 0.04, R(0.3, 0.7), c0, c1, 0.3, 4, 0.1);
  }
}
// Lombardy poplar: a tall narrow column, branches swept upward, the classic farm windbreak
function poplar(h) {
  const tint = new THREE.Color().setHSL(0.22, 0.45, 0.32);
  BARK.push(cylBetween(new V3(0, -0.3, 0), new V3(R(-0.2, 0.2), h * 0.75, R(-0.2, 0.2)), h * 0.016, h * 0.006, 8));
  for (let y = h * 0.06; y < h * 0.98; y += R(0.35, 0.55)) {
    const t = y / h, wid = h * 0.085 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.9)) + 0.5;   // widest a third of the way up
    for (let k = 0; k < 13; k++) {   // dense foliage hugging the trunk, swept upward
      const a = R(0, 6.28), d = wid * Math.sqrt(R(0.15, 1));
      addLeafCard(new V3(0, y - 0.8, 0), new V3(Math.cos(a) * d, y + R(-0.2, 0.4), Math.sin(a) * d), R(1.1, 1.7), 0, tint, 0.45);
    }
  }
}
// Radiata pine: tall straight trunk, dark tufted crown in the top half, dead lower branches
function pine(h) {
  const tint = new THREE.Color().setHSL(0.3, 0.3, 0.2);
  BARK.push(cylBetween(new V3(0, -0.3, 0), new V3(R(-0.3, 0.3), h * 0.97, R(-0.3, 0.3)), h * 0.022, h * 0.007, 9));
  for (let y = h * 0.2; y < h * 0.42; y += R(1.2, 2.2)) { const a = R(0, 6.28), L = R(1, 2.5); BARK.push(cylBetween(new V3(0, y, 0), new V3(Math.cos(a) * L, y - L * 0.3, Math.sin(a) * L), 0.06, 0.02, 3)); }
  // an irregular, broad, rounded crown of dense tufts
  for (let y = h * 0.42; y < h * 0.98; y += R(1.1, 1.7)) {
    const t = (y - h * 0.42) / (h * 0.56), L = (t < 0.7 ? h * 0.15 : h * 0.15 * (1 - (t - 0.7) / 0.3) * 0.8) * R(0.7, 1.2) + 1.0;
    for (let b = 0; b < 5; b++) {
      if (rng() < 0.15) continue;
      const a = b / 5 * 6.28 + R(-0.5, 0.5), end = new V3(Math.cos(a) * L, y + R(0, 0.9), Math.sin(a) * L);
      BARK.push(cylBetween(new V3(0, y, 0), end, 0.09, 0.03, 3));
      for (let k = 0; k < 18; k++) { const f = R(0.3, 1.1), p = new V3(end.x * f, y + (end.y - y) * f + R(-0.2, 0.9), end.z * f).add(new V3(R(-0.8, 0.8), 0, R(-0.8, 0.8))); addLeafCard(new V3(0, y - 0.5, 0), p, R(1.3, 2.0), 0, tint, 0.4); }
    }
    for (let k = 0; k < 6; k++) addLeafCard(new V3(0, y - 0.5, 0), new V3(R(-1.5, 1.5), y + R(0, 1), R(-1.5, 1.5)), R(1.3, 1.9), 0, tint, 0.4);   // fill round the trunk
  }
}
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
    () => bushTree(11, 'dome'), () => bushTree(13, 'oval'), () => bushTree(9, 'spread'),
    () => cabbageTree(0, 0, 6.5), () => podocarp(24, 1), () => podocarp(19, 2), () => treeFern(5.2),
    () => broadleafTree(0, 0, 12, { lean: 0.15 }),
    // open, high-pruned street trees: you can see the houses through and under them
    () => broadleafTree(0, 0, 11), () => broadleafTree(0, 0, 13, { lean: 0.12 }),
    // farmland: gorse, flax, toetoe, and the pines of a shelter belt
    () => gorse(2.2), () => flax(2.3), () => toetoe(3.0), () => pine(27), () => tussock(1.0), () => poplar(21),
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
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTile;\nattribute float aFlip;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.x=aFlip>0.0?vMapUv.x:1.0-vMapUv.x;vMapUv.x=(vMapUv.x*0.96+0.02+aTile)/${TILES}.0;`);
    // keep thin trunks and twigs solid at a distance: mipmapping averages them with the
    // transparent background, so boost alpha by the mip level before the alpha test
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `{
        vec2 ts = vec2(textureSize(map, 0)), dx = dFdx(vMapUv * ts), dy = dFdy(vMapUv * ts);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        diffuseColor.a *= 1.0 + lod * 0.3;
      }
      #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'impostor';
  return m;
}
const quad = (() => { const g = new THREE.PlaneGeometry(1, 2); g.translate(0, 1, 0);
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0.82, 0.57); return g; })();

export function buildInstanced(list, mat, parent) {
  // nothing grows under the lake
  list = list.filter(t => Math.hypot(t.x - LAKE.x, t.z - LAKE.z) > LAKE.r * 1.5 || groundAt(t.x, t.z) > LAKE.y + 0.6);
  if (!list.length) return null;
  const g = new THREE.InstancedBufferGeometry().copy(quad);
  const tiles = new Float32Array(list.length), flips = new Float32Array(list.length);
  const im = new THREE.InstancedMesh(g, mat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V3(), p = new V3(), c = new THREE.Color(), up = new V3(0, 1, 0);
  list.forEach((t, i) => {
    const fr = frames[t.v], k = (t.h / fr.treeH) * fr.H / 2;
    q.setFromAxisAngle(up, Math.atan2(-t.x, -t.z) + R(-0.25, 0.25));
    // mirror through the texture, not a negative scale: a negative scale flips the face,
    // and a double-sided material then lights it from below (half the trees went black)
    s.set(k, k, k); p.set(t.x, t.y, t.z); flips[i] = rng() < 0.5 ? -1 : 1;
    m4.compose(p, q, s); im.setMatrixAt(i, m4);
    c.setRGB(t.tint[0], t.tint[1], t.tint[2]); im.setColorAt(i, c);
    tiles[i] = t.v;
  });
  g.setAttribute('aTile', new THREE.InstancedBufferAttribute(tiles, 1));
  g.setAttribute('aFlip', new THREE.InstancedBufferAttribute(flips, 1));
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
const HEIGHTS = [[10, 16], [11, 18], [8, 13], [5.5, 8.5], [20, 30], [17, 25], [4.5, 7], [9, 15], [10, 16], [11, 18], [1.6, 2.8], [1.8, 2.6], [2.4, 3.4], [22, 32], [0.7, 1.2], [17, 25]];
export function makeTree(x, z, v, scale = 1) {
  const hr = HEIGHTS[v], h = R(hr[0], hr[1]) * scale;
  // stand on the ground as drawn, sunk to the lowest point under the cut-out's width
  const y = groundUnder(x, z, h * 0.3) - 0.4 - h * 0.03;
  const k = R(0.95, 1.35), warm = R(-0.06, 0.08);
  const tint = v === 7 ? [k * 0.9, k * 0.88, k * 0.85] : [k * (1 + warm), k, k * (1 - warm * 1.5)];
  return { x, y, z, h, v, tint };
}

export let impostorStats = {};
export let impostorMat = null;
export function buildImpostors(fineGrid) {
  bakeAtlas();
  const mat = impostorMat = impostorMaterial();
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
      let v = chooseVariant(x, z);
      // farmland near the station: open specimen trees that you can see past, not bush domes
      if (r < 1500 && x > -450 && VARIANT.broad.includes(v)) v = pick(VARIANT.street);
      const t = makeTree(x, z, v);
      if (t.y > 1250) continue;
      (r < 165 ? near : far).push(t); n++;
    }
  };
  // near band: scattered regrowth only, sparse, and the view north kept fairly open
  // sightlines from the roof to the suburbs (N), the town (S) and the lake (E) keep their regrowth thin
  const sight = (x, z) => { const a = Math.atan2(x, -z), d = (b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    return d(0) < 0.45 || d(Math.PI) < 0.42 || d(Math.PI / 2) < 0.3 ? 0.25 : 1; };
  scatter(50, 700, 60000, 2000, (d, r, x, z) => inClearing(x, z) ? 0 : Math.pow(d, 2.2) * 0.9 * smooth(50, 90, r) * (x < -450 ? 1 : 0.4) * sight(x, z));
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
            const t = makeTree(jx, jz, rng() < 0.55 ? pick(VARIANT.podo) : pick(VARIANT.broad), 1.15); far.push(t); crest++; } }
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

// test helper: the tree atlas as a PNG data URL (alpha shown over grey)
if (typeof window !== 'undefined') window.__atlas = () => {
  const W = TILE_W * TILES, H = TILE_H, px = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(atlas, 0, 0, W, H, px);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); const im = x.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { const s = ((H - 1 - y) * W + i) * 4, d = (y * W + i) * 4, a = px[s + 3] / 255;
    for (let k = 0; k < 3; k++) im.data[d + k] = Math.min(255, px[s + k] * a * 2.2 + 128 * (1 - a)); im.data[d + 3] = 255; }
  x.putImageData(im, 0, 0); return c.toDataURL('image/png');
};
