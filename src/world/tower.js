import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, mkCanvas, world, V3 } from '../core.js';
import { atmo } from '../atmosphere.js';
import { groundAt } from './terrain.js';
import { VARIANT, makeTree, buildInstanced, impostorMat } from './impostors.js';
import { buildRooms, updateRooms } from './rooms.js';

/* ======================================================================
   The tower: a twelve-storey 1970s council block about 50 m west-north-west
   of the station (bearing ~287°), its long face turned to the station.
   Concrete frame, a balcony slab on every floor of the front, a mix of dark,
   broken, boarded and curtained windows, rust and water stains, a graffitied
   and boarded ground floor, plant room, tanks and aerials on the roof.
   One or two windows still glow at night.
   It is in the near scene (`world`), so it casts and receives the station's
   shadows and gets wet in the rain.
   ====================================================================== */

export const TOWER = { x: -50, z: -15, W: 24, D: 14, floors: 12, fh: 3.0 };
const rng = mulberry32(1212);
const R = (a, b) => a + (b - a) * rng();
let emissiveMat = null;

// a facade texture: bays x floors of windows over weathered concrete, and its matching glow map
function facade(bays, bayW, floors, fh, kind, lit, burntList = [], openings = []) {
  const PPM = 40, Wm = bays * bayW, Hm = floors * fh, c = mkCanvas(Math.round(Wm * PPM), Math.round(Hm * PPM)), g = c.getContext('2d');
  const e = mkCanvas(c.width, c.height), ge = e.getContext('2d'); ge.fillStyle = '#000'; ge.fillRect(0, 0, e.width, e.height);
  const al = mkCanvas(c.width, c.height), ga = al.getContext('2d'); ga.fillStyle = '#fff'; ga.fillRect(0, 0, al.width, al.height);
  const X = (m) => m * PPM, Y = (m) => c.height - m * PPM;
  // concrete, darker towards the ground, blotchy
  const grd = g.createLinearGradient(0, 0, 0, c.height); grd.addColorStop(0, '#5e5b55'); grd.addColorStop(1, '#4a4843'); g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(${rng() < 0.65 ? '40,38,34' : '120,116,108'},${R(0.05, 0.16)})`; g.beginPath(); g.ellipse(R(0, c.width), R(0, c.height), R(10, 60), R(10, 50), 0, 0, Math.PI * 2); g.fill(); }
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    g.fillStyle = 'rgba(70,68,62,0.55)'; g.fillRect(0, Y(y0 + fh), c.width, X(0.32));                    // slab edge
    for (let b = 0; b < bays; b++) {
      const x0 = b * bayW, ground = f === 0;
      if (kind === 'side' && b !== Math.floor(bays / 2) && !ground) {                                 // side walls: blank but for a stair window column
        continue;
      }
      const ww = kind === 'side' ? 1.0 : bayW - 0.75, wx = x0 + (bayW - ww) / 2, wy = y0 + (ground ? 0.1 : 0.95), wh = ground ? 2.5 : 1.55;
      // a room behind: a full-height balcony door, cut right through (alpha), with a heavy frame
      if (openings.some(([of, ob]) => of === f && ob === b)) {
        const oy = y0 + 0.15, oh = 2.6;
        g.fillStyle = '#2e2c28'; g.fillRect(X(wx) - 6, Y(oy + oh) - 6, X(ww) + 12, X(oh) + 12); g.fillRect(X(wx + ww / 2) - 3, Y(oy + oh), 6, X(oh));
        ga.fillStyle = '#000'; ga.fillRect(X(wx), Y(oy + oh), X(ww / 2) - 3, X(oh)); ga.fillRect(X(wx + ww / 2) + 3, Y(oy + oh), X(ww / 2) - 3, X(oh));
        continue;
      }
      // window state
      const q = rng();
      let st = ground ? (q < 0.6 ? 'boarded' : 'void') : q < 0.34 ? 'glass' : q < 0.5 ? 'curtain' : q < 0.68 ? 'broken' : q < 0.8 ? 'boarded' : q < 0.92 ? 'void' : 'glass';
      if (lit.some(([lf, lb]) => lf === f && lb === b)) st = 'lit';
      const burnt = kind === 'front' && burntList.some(([bf, bb]) => bf === f && bb === b); if (burnt) st = 'void';
      g.fillStyle = '#3d3b37'; g.fillRect(X(wx) - 3, Y(wy + wh) - 3, X(ww) + 6, X(wh) + 6);           // frame
      if (st === 'glass') { const gg = g.createLinearGradient(0, Y(wy + wh), 0, Y(wy)); gg.addColorStop(0, '#4a5560'); gg.addColorStop(1, '#1c2228'); g.fillStyle = gg; g.fillRect(X(wx), Y(wy + wh), X(ww), X(wh));
        g.fillStyle = 'rgba(200,210,220,0.12)'; g.beginPath(); g.moveTo(X(wx), Y(wy + wh)); g.lineTo(X(wx + ww * 0.4), Y(wy + wh)); g.lineTo(X(wx), Y(wy + wh * 0.3)); g.fill(); }
      else if (st === 'curtain' || st === 'lit') { g.fillStyle = st === 'lit' ? '#c8a070' : ['#7a6a52', '#6a5a5a', '#5a6470'][(rng() * 3) | 0]; g.fillRect(X(wx), Y(wy + wh), X(ww), X(wh));
        g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 8; k++) g.fillRect(X(wx + ww * k / 8), Y(wy + wh), 2, X(wh));
        if (st === 'lit') { ge.fillStyle = '#ffb860'; ge.fillRect(X(wx), Y(wy + wh), X(ww), X(wh)); ge.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < 8; k++) ge.fillRect(X(wx + ww * k / 8), Y(wy + wh), 2, X(wh)); } }
      else if (st === 'broken') { g.fillStyle = '#0c0c0d'; g.fillRect(X(wx), Y(wy + wh), X(ww), X(wh)); g.fillStyle = '#3e4850';
        for (let k = 0; k < 3; k++) { g.beginPath(); const sx = X(wx + R(0, ww)), sy = Y(wy + wh); g.moveTo(sx - 12, sy); g.lineTo(sx + 14, sy); g.lineTo(sx + R(-10, 10), sy + X(R(0.3, 0.9))); g.fill(); } }
      else if (st === 'boarded') { g.fillStyle = '#7a6448'; g.fillRect(X(wx), Y(wy + wh), X(ww), X(wh)); g.strokeStyle = 'rgba(40,30,20,0.6)'; g.lineWidth = 2;
        for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(X(wx + ww * k / 3), Y(wy + wh)); g.lineTo(X(wx + ww * k / 3), Y(wy)); g.stroke(); } }
      else { g.fillStyle = '#060606'; g.fillRect(X(wx), Y(wy + wh), X(ww), X(wh)); }
      // soot from a fire, scorching the concrete up past the floor above
      if (burnt) { const gs = g.createLinearGradient(0, Y(wy + wh + 3.5), 0, Y(wy + wh * 0.4)); gs.addColorStop(0, 'rgba(8,8,8,0)'); gs.addColorStop(0.5, 'rgba(10,9,8,0.7)'); gs.addColorStop(1, 'rgba(10,9,8,0.9)');
        g.fillStyle = gs; g.beginPath(); g.moveTo(X(wx - 0.3), Y(wy + wh * 0.4)); g.lineTo(X(wx + ww + 0.3), Y(wy + wh * 0.4)); g.lineTo(X(wx + ww + 1.2), Y(wy + wh + 3.5)); g.lineTo(X(wx - 1.2), Y(wy + wh + 3.5)); g.fill(); }
      // water and rust streaks running down from the sill
      for (let k = 0; k < 5; k++) { const sx = X(wx + R(0, ww)), len = X(R(0.6, 3.5)), gs = g.createLinearGradient(0, Y(wy), 0, Y(wy) + len);
        gs.addColorStop(0, rng() < 0.3 ? 'rgba(110,60,30,0.45)' : 'rgba(40,40,36,0.4)'); gs.addColorStop(1, 'rgba(40,40,36,0)'); g.fillStyle = gs; g.fillRect(sx, Y(wy), R(2, 6), len); }
    }
  }
  // moss and grime creeping up from the ground, graffiti on the ground floor
  const gm = g.createLinearGradient(0, Y(2.5), 0, c.height); gm.addColorStop(0, 'rgba(50,70,30,0)'); gm.addColorStop(1, 'rgba(50,70,30,0.55)'); g.fillStyle = gm; g.fillRect(0, Y(2.5), c.width, X(2.5));
  if (kind === 'front') { g.font = 'bold 44px Arial'; for (const [t, col, x] of [['NO ONE HOME', '#b8382c', 0.12], ['ITS IN THE WALLS', '#e8e2d0', 0.45], ['1987', '#3a78c0', 0.82]]) { g.save(); g.translate(c.width * x, Y(1.0)); g.rotate(R(-0.06, 0.06)); g.fillStyle = col; g.globalAlpha = 0.8; g.fillText(t, 0, 0); g.restore(); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const te = new THREE.CanvasTexture(e); te.colorSpace = THREE.SRGBColorSpace;
  const ta = openings.length ? new THREE.CanvasTexture(al) : null;
  return { map: t, emissive: te, alpha: ta };
}

export function buildTower() {
  const { x, z, W, D, floors, fh } = TOWER, H = floors * fh, y0 = groundAt(x, z) - 0.3;
  const grp = new THREE.Group(); grp.position.set(x, y0, z); grp.rotation.y = Math.atan2(-x, -z);   // +z (the front) faces the station
  // rooms you can see into (rooms.js): floor, bay, theme, and what's left of the glass
  const OPEN = [[7, 2, 'lounge', 'glass'], [3, 5, 'hideout', 'none'], [2, 3, 'kitchen', 'glass'], [4, 0, 'nan', 'glass'], [6, 4, 'student', 'glass'],
    [8, 6, 'child', 'glass'], [10, 3, 'ransacked', 'broken'], [5, 6, 'burnt', 'none']];
  const lit = [];
  const front = facade(8, W / 8, floors, fh, 'front', lit, [[5, 6], [9, 1], [10, 1]], OPEN.map(o => [o[0], o[1]])), back = facade(8, W / 8, floors, fh, 'back', []), side = facade(5, D / 5, floors, fh, 'side', []);
  emissiveMat = [];
  const mat = (f) => { const m = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.92, metalness: 0, alphaMap: f.alpha, alphaTest: f.alpha ? 0.5 : 0 }); emissiveMat.push(m); return m; };
  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z (back)
  const concrete = new THREE.MeshStandardMaterial({ color: 0x5a5852, roughness: 0.95 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D).translate(0, H / 2, 0), [mat(side), mat(side), concrete, concrete, mat(front), mat(back)]);
  body.castShadow = body.receiveShadow = true; grp.add(body);
  // balcony slabs and parapet panels on the front, frame fins between bays
  const parts = [], cols = [];
  // colours below are written as sRGB-ish values; vertex colours are linear, so square them
  const box = (w, h, d, px, py, pz, col) => { const g = new THREE.BoxGeometry(w, h, d).translate(px, py, pz).toNonIndexed(); const c = new Float32Array(g.attributes.position.count * 3); const lc = col.map(v => v * v * 0.9); for (let i = 0; i < c.length; i += 3) c.set(lc, i); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g); };
  const paint = [[0.5, 0.48, 0.44], [0.42, 0.46, 0.48], [0.52, 0.42, 0.34], [0.46, 0.46, 0.43]];
  for (let f = 1; f < floors; f++) {
    box(W + 0.4, 0.22, 1.4, 0, f * fh, D / 2 + 0.7, [0.5, 0.49, 0.46]);
    for (let b = 0; b < 8; b++) {
      if (rng() < 0.16) continue;                                                     // missing parapet panels
      const px = -W / 2 + (b + 0.5) * W / 8, sag = rng() < 0.05 ? R(-0.3, 0) : 0;
      if (OPEN.some(o => o[0] === f && o[1] === b)) {                                  // the rooms get open railings, so you can see in from below
        const rc = [0.2, 0.2, 0.2]; box(W / 8 - 0.15, 0.05, 0.06, px, f * fh + 1.05, D / 2 + 1.35, rc); box(W / 8 - 0.15, 0.04, 0.04, px, f * fh + 0.2, D / 2 + 1.35, rc);
        for (let k = 0; k <= 7; k++) box(0.025, 0.9, 0.025, px - (W / 8 - 0.2) / 2 + k * (W / 8 - 0.2) / 7, f * fh + 0.6, D / 2 + 1.35, rc);
        continue;
      }
      box(W / 8 - 0.15, 0.95, 0.1, px, f * fh + 0.58 + sag, D / 2 + 1.35, paint[(f * 3 + b) % 4].map(v => v * R(0.85, 1.05)));
    }
  }
  for (let b = 0; b <= 8; b++) box(0.35, H, 1.5, -W / 2 + b * W / 8, H / 2, D / 2 + 0.7, [0.52, 0.5, 0.47]);
  // roof: parapet, lift overrun, water tanks, aerials, a dish
  for (const [w, d, px, pz] of [[W, 0.3, 0, D / 2], [W, 0.3, 0, -D / 2], [0.3, D, W / 2, 0], [0.3, D, -W / 2, 0]]) box(w, 1.1, d, px, H + 0.55, pz, [0.48, 0.47, 0.44]);
  box(6, 3.6, 4.5, -4, H + 1.8, -1.5, [0.5, 0.49, 0.46]);
  box(4, 2.2, 3, 5, H + 1.1, 2, [0.45, 0.46, 0.44]);
  for (const ax of [6.5, 8.5]) box(0.12, 7, 0.12, ax, H + 3.5, -4, [0.3, 0.3, 0.3]);
  box(2.6, 0.08, 0.08, 7.5, H + 6, -4, [0.3, 0.3, 0.3]);
  // ground floor: an entrance canopy, and planters gone wild
  box(7, 0.3, 3, 0, 3.0, D / 2 + 1.6, [0.45, 0.44, 0.41]);
  for (const px of [-3.2, 3.2]) box(0.3, 3.0, 0.3, px, 1.5, D / 2 + 3, [0.5, 0.49, 0.46]);
  for (const px of [-9, 9]) box(3.5, 0.6, 1.5, px, 0.3, D / 2 + 3.5, [0.42, 0.41, 0.38]);
  const deco = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  deco.castShadow = deco.receiveShadow = true; grp.add(deco);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.6, 14).translate(5, H + 3.5, -3), new THREE.MeshStandardMaterial({ color: 0x4a4f4c, roughness: 0.7 })); tank.castShadow = true; grp.add(tank);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, 0.9).rotateX(-1.1).translate(-8, H + 1.6, 4), new THREE.MeshStandardMaterial({ color: 0xb0aea8, side: THREE.DoubleSide })); grp.add(dish);
  // the rooms, and glass (or shards, or planks) in their openings
  buildRooms(grp, TOWER, OPEN.map(([floor, bay, theme]) => ({ floor, bay, theme })));
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a242a, transparent: true, opacity: 0.32, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.6, depthWrite: false });
  const plankM = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.9 });
  for (const [f, b, , gl] of OPEN) {
    const cx = -W / 2 + (b + 0.5) * W / 8, y = f * fh + 0.15, ww = W / 8 - 0.75;
    if (gl === 'glass') for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(ww / 2 - 0.05, 2.6), glass); p.position.set(cx + s * ww / 4, y + 1.3, D / 2 - 0.05); p.renderOrder = 3; grp.add(p); }
    if (gl === 'broken') { const sh = new THREE.BufferGeometry(), pts = [];
      for (let k = 0; k < 5; k++) { const x = cx + R(-ww / 2, ww / 2), top = rng() < 0.5; const yy = top ? y + 2.6 : y; pts.push(x - R(0.1, 0.3), yy, D / 2 - 0.05, x + R(0.1, 0.3), yy, D / 2 - 0.05, x + R(-0.1, 0.1), yy + (top ? -1 : 1) * R(0.3, 0.9), D / 2 - 0.05); }
      sh.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); sh.computeVertexNormals(); const m = new THREE.Mesh(sh, new THREE.MeshStandardMaterial({ color: 0x2a3438, transparent: true, opacity: 0.5, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false })); grp.add(m); }
    if (f === 3 && b === 5) for (let k = 0; k < 5; k++) { const pl = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.3, 0.2, 0.04), plankM); pl.position.set(cx + R(-0.1, 0.1), y + 0.4 + k * 0.38 + (k > 2 ? 0.5 : 0), D / 2 + 0.03); pl.rotation.z = R(-0.12, 0.12); pl.castShadow = true; grp.add(pl); }
  }
  world.add(grp);
  // rubble at the foot, a burned-out car, flax and toetoe in the old planters
  const rub = [];
  for (let k = 0; k < 14; k++) { const g = new THREE.DodecahedronGeometry(R(0.3, 1.1), 0).translate(R(-W / 2, W / 2), R(0, 0.3), D / 2 + R(4, 9)); rub.push(g.toNonIndexed()); }
  const rm = new THREE.Mesh(mergeGeometries(rub), new THREE.MeshStandardMaterial({ color: 0x6e6a62, roughness: 1, flatShading: true })); rm.castShadow = rm.receiveShadow = true; grp.add(rm);
  const car = new THREE.Group(); const cm = new THREE.MeshStandardMaterial({ color: 0x1a1614, roughness: 0.9 });
  const cb = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.75, 4.3).translate(0, 0.55, 0), cm), ct = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 2.1).translate(0, 1.2, -0.2), cm);
  car.add(cb, ct); car.position.set(-6, 0, D / 2 + 9); car.rotation.y = 0.5; car.traverse(o => { if (o.isMesh) o.castShadow = true; }); grp.add(car);
  grp.updateMatrixWorld(true);
  const plants = [];
  for (const px of [-9, 9]) for (let k = 0; k < 3; k++) { const p = new V3(px + R(-1.4, 1.4), 0, D / 2 + 3.5 + R(-0.5, 0.5)).applyMatrix4(grp.matrixWorld); plants.push(makeTree(p.x, p.z, k ? VARIANT.flax[0] : VARIANT.toetoe[0], R(0.6, 0.9))); }
  for (let k = 0; k < 10; k++) { const p = new V3(R(-W / 2 - 4, W / 2 + 4), 0, R(-D / 2 - 6, D / 2 + 10)); if (Math.abs(p.x) < W / 2 + 1 && Math.abs(p.z) < D / 2 + 1.5) continue; p.applyMatrix4(grp.matrixWorld); plants.push(makeTree(p.x, p.z, rng() < 0.5 ? VARIANT.gorse[0] : VARIANT.tussock[0], R(0.6, 1.1))); }
  buildInstanced(plants, impostorMat, world);
}

export function updateTower(t) {
  if (!emissiveMat) return;
  const flick = 0.85 + 0.15 * Math.sin(t * 13.1) * Math.sin(t * 3.7);
  for (const m of emissiveMat) m.emissiveIntensity = atmo.night * 1.6 * flick;
  updateRooms(t);
}
