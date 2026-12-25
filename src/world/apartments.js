import * as THREE from 'three';
import { mkCanvas } from '../core.js';
import { farScene } from '../atmosphere.js';
import { groundAt } from './terrain.js';

/* ======================================================================
   Candidate spots for an eight-storey apartment block, all within 200 m of
   the station, shown as see-through outlines with a letter above each so
   Luke can choose. Remove this file (and its call in world.js) once a spot
   is picked and the real building goes in.
   ====================================================================== */

export const APARTMENT_SPOTS = [
  { id: 'A', x: -165, z: -50, col: 0xff9a3c },   // west-north-west, ~172 m: the forested ridge behind
  { id: 'B', x: -115, z: 115, col: 0x3cd0ff },   // south-west, ~163 m: the lower SW slope behind
  { id: 'C', x: 125, z: 105, col: 0xff4fd8 },    // south-east, ~163 m: farm sheds and east paddocks behind
];
const W = 22, D = 14, H = 8 * 3.1 + 1.5;

export function buildApartmentSpots() {
  for (const s of APARTMENT_SPOTS) {
    const y = groundAt(s.x, s.z), grp = new THREE.Group();
    const geo = new THREE.BoxGeometry(W, H, D).translate(0, H / 2, 0);
    grp.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: s.col, transparent: true, opacity: 0.22, depthWrite: false, fog: false })));
    grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: s.col, fog: false })));
    for (let f = 1; f < 8; f++) {   // floor lines, so the storeys read
      const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(W, 0.01, D)).translate(0, f * 3.1, 0);
      grp.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: s.col, transparent: true, opacity: 0.45, fog: false })));
    }
    const c = mkCanvas(128, 128), g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#' + s.col.toString(16).padStart(6, '0'); g.font = 'bold 84px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.id, 64, 68);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, fog: false }));
    sp.scale.set(9, 9, 1); sp.position.set(0, H + 8, 0); sp.renderOrder = 20; grp.add(sp);
    grp.position.set(s.x, y, s.z); grp.rotation.y = Math.atan2(-s.x, -s.z);   // long side facing the station
    farScene.add(grp);
  }
}
