import * as THREE from 'three';
import { mulberry32, smooth, mix, V3, mkCanvas, world } from '../core.js';
import { farScene } from '../atmosphere.js';
import { heightAt } from './terrain.js';
import { extraHouses, extraBuilders, fade, hexRGB } from './suburbs.js';
import { VARIANT, makeTree } from './impostors.js';

/* ======================================================================
   Near ring (arc 6, first pass) — what you see from the roof without
   binoculars, 40 m – 600 m out.
   - The old highway continues east and west (near-scene strips out to
     170 m, then a far-scene ribbon to the horizon).
   - Power poles along the highway, paddock fences, scrub.
   - A farmhouse and sheds across the road, a ruined car yard, a billboard,
     a burned-out truck on the highway.
   Things inside ~160 m must be in the near scene (`world`); beyond, in farScene.
   ====================================================================== */
let rng = mulberry32(31337);
const R = (a, b) => a + (b - a) * rng();
const ROAD_Z = 17;

function asphalt() {
  const c = mkCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#3a3a3b'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) { const k = 40 + Math.random() * 50 | 0; g.fillStyle = `rgba(${k},${k},${k},0.6)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  g.strokeStyle = 'rgba(15,15,15,0.8)'; g.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) { g.beginPath(); let x = Math.random() * 256, y = Math.random() * 256; g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(55,70,35,${0.25 + Math.random() * 0.3})`; g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 12, 2 + Math.random() * 5, 0, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(200,200,190,0.35)'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 124, 24, 6);   // faded centre dashes
  g.fillStyle = 'rgba(200,200,190,0.25)'; g.fillRect(0, 12, 256, 4); g.fillRect(0, 240, 256, 4);        // edge lines
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

export function planNearRing() {
  rng = mulberry32(31337);
  // farmhouse across the road, south-east, plus a couple of sheds handled in the builder
  extraHouses.push({ x: 175, z: 150, face: new V3(-0.55, 0, -0.83).normalize(), style: 'bungalow', state: 'damaged' });
  extraHouses.push({ x: -260, z: 210, face: new V3(0.6, 0, -0.8).normalize(), style: 'state', state: 'burned' });
  extraHouses.push({ x: 420, z: -230, face: new V3(-0.7, 0, 0.7).normalize(), style: 'bungalow', state: 'boarded' });

  extraBuilders.push((chunkFor, house, Rr, trees) => {
    const up = new V3(0, 1, 0);
    const shed = (A, x, z, f, w, d, h, col, roofCol) => { const y = heightAt(x, z), o = new V3(x, y + h / 2, z); A.solids.box(o, null, f, w / 2, h / 2, d / 2, col);
      const r = new V3().crossVectors(up, f).normalize(); const P = (a, b, hh) => new V3(x, y, z).addScaledVector(r, a).addScaledVector(f, b).add(new V3(0, hh, 0));
      A.iron.quad(P(-w / 2 - 0.3, d / 2 + 0.3, h), P(w / 2 + 0.3, d / 2 + 0.3, h), P(w / 2 + 0.3, 0, h + 1.6), P(-w / 2 - 0.3, 0, h + 1.6), [0, 0, w / 2.2, 2], roofCol);
      A.iron.quad(P(w / 2 + 0.3, -d / 2 - 0.3, h), P(-w / 2 - 0.3, -d / 2 - 0.3, h), P(-w / 2 - 0.3, 0, h + 1.6), P(w / 2 + 0.3, 0, h + 1.6), [0, 0, w / 2.2, 2], roofCol); };
    // farm sheds and a hay barn with a half-collapsed end
    { const A = chunkFor(200, 180); shed(A, 205, 185, new V3(0, 0, -1), 14, 9, 4, [0.42, 0.36, 0.3], [0.45, 0.25, 0.15]); shed(A, 225, 160, new V3(-1, 0, 0), 9, 7, 3, [0.38, 0.38, 0.36], [0.5, 0.5, 0.48]);
      const tank = new V3(160, heightAt(160, 170), 170); A.solids.box(tank.clone().add(new V3(0, 1.5, 0)), null, new V3(0, 0, 1), 1.6, 1.5, 1.6, [0.4, 0.42, 0.4]); }
    { const A = chunkFor(-240, 230); shed(A, -230, 240, new V3(1, 0, 0), 18, 11, 5, [0.36, 0.3, 0.24], [0.4, 0.22, 0.14]); }
    // ruined car yard on the highway north side, east of the station
    { const A = chunkFor(260, -20);
      const lot = (x, z) => new V3(x, heightAt(x, z) + 0.06, z);
      A.solids.quad(lot(200, 5), lot(320, 5), lot(320, -45), lot(200, -45), [0, 0, 1, 1], [0.3, 0.29, 0.27]);
      house(A, 300, -36, new V3(0, 0, 1), 'two70s', 'damaged', false);
      for (let i = 0; i < 26; i++) { if (rng() < 0.2) continue; const x = 206 + (i % 9) * 10 + R(-1, 1), z = -4 - Math.floor(i / 9) * 13 + R(-1, 1); const y = heightAt(x, z);
        const burnt = rng() < 0.35, col = burnt ? [0.1, 0.07, 0.05] : fade(hexRGB(['#7a1e1a', '#1e3a5a', '#cfcfcf', '#2a2a2a', '#5a5a3a', '#8a6a2a', '#e0e0d8'][(rng() * 7) | 0]), R(0.2, 0.6));
        const f = new V3(Math.sin(R(-0.2, 0.2)), 0, Math.cos(R(-0.2, 0.2)));
        A.solids.box(new V3(x, y + 0.55, z), null, f, 0.9, 0.38, 2.2, col); A.solids.box(new V3(x, y + 1.15, z), null, f, 0.82, 0.27, 1.2, burnt ? col : [0.08, 0.09, 0.1]); }
      for (const px of [200, 320]) A.solids.box(new V3(px, heightAt(px, 6) + 4, 6), null, new V3(0, 0, 1), 0.15, 4, 0.15, [0.5, 0.5, 0.5]);
      trees.push(makeTree(250, -50, VARIANT.dead[0], 0.9), makeTree(312, 2, VARIANT.broad[0], 0.5)); }
    // burned-out truck across the westbound lane
    { const A = chunkFor(-380, 18), y = heightAt(-380, 18); const f = new V3(0.95, 0, 0.3).normalize();
      A.solids.box(new V3(-380, y + 1.6, 18), null, f, 1.25, 1.6, 5.5, [0.09, 0.06, 0.05]); A.solids.box(new V3(-380, y + 1.4, 18).addScaledVector(f, 4.2), null, f, 1.2, 1.4, 1.3, [0.12, 0.08, 0.06]); }
    // highway power poles (north verge) beyond the station grounds, and their wires
    for (const sgn of [-1, 1]) for (let x = 180; x < 3000; x += 48) { const X = sgn * x, Z = 5.5, y = heightAt(X, Z); const A = chunkFor(X, Z);
      const lean = rng() < 0.12 ? R(-0.2, 0.2) : 0; A.solids.box(new V3(X + lean * 4, y + 4.8, Z), null, new V3(0, 0, 1), 0.13, 4.8, 0.13, [0.42, 0.4, 0.37]); A.solids.box(new V3(X + lean * 9, y + 9.2, Z), null, new V3(1, 0, 0), 1.0, 0.07, 0.07, [0.3, 0.28, 0.25]); }
    // paddock fences (post-and-wire) and scrub
    for (let k = 0; k < 14; k++) {
      const a0 = R(0, Math.PI * 2), r0 = R(180, 600), len = R(80, 260), dir = a0 + Math.PI / 2 + R(-0.4, 0.4);
      const x0 = Math.sin(a0) * r0, z0 = -Math.cos(a0) * r0; if (Math.abs(z0 - ROAD_Z) < 20) continue;
      for (let s = 0; s < len; s += 3.2) { const x = x0 + Math.cos(dir) * s, z = z0 + Math.sin(dir) * s; if (Math.hypot(x, z) < 175 || rng() < 0.1) continue; const A = chunkFor(x, z);
        A.solids.box(new V3(x, heightAt(x, z) + 0.55, z), null, new V3(R(-0.1, 0.1), 0, 1).normalize(), 0.05, 0.6, 0.05, [0.32, 0.29, 0.25]); }
    }
    for (let k = 0; k < 220; k++) { const a = R(0, Math.PI * 2), r = R(170, 700), x = Math.sin(a) * r, z = -Math.cos(a) * r; if (Math.abs(z - ROAD_Z) < 12) continue;
      trees.push(makeTree(x, z, rng() < 0.35 ? VARIANT.fern[0] : rng() < 0.3 ? VARIANT.cabbage[0] : VARIANT.broad[(rng() * 3) | 0], R(0.18, 0.45))); }
  });
}

export function buildNearRing() {
  rng = mulberry32(4711);
  const tex = asphalt();
  // highway: near-scene strips from the station road's ends to 170 m, then far ribbon to the horizon
  const nearMat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const sgn of [-1, 1]) {
    const g = new THREE.PlaneGeometry(130, 8.6); g.rotateX(-Math.PI / 2); g.translate(sgn * (40 + 65), 0.035, ROAD_Z);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 130 / 8.6, uv.getY(i));
    const m = new THREE.Mesh(g, nearMat); m.receiveShadow = true; world.add(m);
  }
  const farMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pos = [], uvs = [], idx = [];
  for (const sgn of [-1, 1]) {
    let x = 150, base = pos.length / 3;
    const rows = [];
    while (x < 7000) { rows.push(x); x += x < 600 ? 20 : x < 2000 ? 50 : 120; }
    rows.forEach((xx, i) => { const X = sgn * xx, y = heightAt(X, ROAD_Z) + 0.08; pos.push(X, y, ROAD_Z - 4.3, X, y, ROAD_Z + 4.3); uvs.push(xx / 8.6, 0, xx / 8.6, 1);
      if (i > 0) { const a = base + (i - 1) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  farScene.add(new THREE.Mesh(g, farMat));
  // billboard by the highway east of the station, angled to face it
  const c = mkCanvas(512, 256), cg = c.getContext('2d');
  const gr = cg.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#7fa7c4'); gr.addColorStop(1, '#d8e4d0'); cg.fillStyle = gr; cg.fillRect(0, 0, 512, 256);
  cg.fillStyle = '#3e6a3a'; cg.beginPath(); cg.moveTo(0, 200); for (let x = 0; x <= 512; x += 32) cg.lineTo(x, 170 + Math.sin(x * 0.03) * 20); cg.lineTo(512, 256); cg.lineTo(0, 256); cg.fill();
  cg.fillStyle = '#fff'; cg.font = '800 46px Arial'; cg.fillText('PINE RIDGE', 30, 70); cg.font = '600 26px Arial'; cg.fillText('A safe place to raise a family', 30, 110);
  cg.fillStyle = '#c8281e'; cg.fillRect(340, 190, 150, 44); cg.fillStyle = '#fff'; cg.font = '700 24px Arial'; cg.fillText('NOW SELLING', 348, 220);
  // weathering: peeled strips and grime
  for (let i = 0; i < 26; i++) { cg.fillStyle = `rgba(${150 + Math.random() * 60},${140 + Math.random() * 50},${120 + Math.random() * 40},0.9)`; cg.fillRect(Math.random() * 512, Math.random() * 256, 20 + Math.random() * 70, 8 + Math.random() * 30); }
  cg.fillStyle = 'rgba(40,30,20,0.35)'; cg.fillRect(0, 0, 512, 256);
  cg.save(); cg.translate(260, 140); cg.rotate(-0.08); cg.fillStyle = 'rgba(150,20,15,0.85)'; cg.font = '700 60px "Comic Sans MS",Arial'; cg.fillText('LIES', -60, 20); cg.restore();
  const bt = new THREE.CanvasTexture(c); bt.colorSpace = THREE.SRGBColorSpace;
  const bx = 185, bz = 34, by = heightAt(bx, bz);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshLambertMaterial({ map: bt, side: THREE.DoubleSide }));
  board.position.set(bx, by + 7, bz); board.lookAt(0, by + 7, 0); board.rotateZ(0.04); farScene.add(board);
  const postM = new THREE.MeshLambertMaterial({ color: 0x3a3a38 });
  for (const s of [-4, 4]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7, 0.3), postM); p.position.copy(board.position).add(new V3(0, -3.5 - 0.5, 0)); p.position.x += s * Math.cos(board.rotation.y); p.position.z -= s * Math.sin(board.rotation.y); farScene.add(p); }
}
