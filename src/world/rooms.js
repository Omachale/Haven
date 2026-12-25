import * as THREE from 'three';
import { mulberry32, mkCanvas } from '../core.js';
import { atmo } from '../atmosphere.js';

/* ======================================================================
   Rooms inside the tower, seen only through its windows.
   Each room is a real 3D space behind a full-height balcony door cut into
   the front facade: back and side walls, floor, ceiling and furniture,
   built from boxes and quads into ONE mesh per room, with ONE material whose
   map is a per-room canvas atlas (wallpaper, floor, ceiling, posters, books,
   a plain patch that furniture tints with vertex colours).
   Lit rooms glow by themselves at night: the material's emissive light is
   multiplied per vertex by a baked falloff from the room's lamps (no real
   lights, so it costs nothing per pixel elsewhere). Unlit rooms are only
   seen by daylight, dimly.
   Viewers on the station roof look UP into most rooms, so the story is
   told high: posters, shelves, tall furniture, bulbs, writing on walls.
   ====================================================================== */

export const ROOM_W = 5.4, ROOM_D = 4.6, ROOM_H = 2.75;
let rng = mulberry32(777);
const R = (a, b) => a + (b - a) * rng();
const pick = (a) => a[(rng() * a.length) | 0];
const rooms = [];          // { mat, level, flicker, tv }

// ---------------------------------------------------------------- atlas
// regions (x, y, w, h) in a 1024 canvas
const REG = { wall: [0, 0, 512, 256], floor: [0, 256, 512, 256], ceil: [512, 0, 256, 256], plain: [768, 0, 256, 256],
  poster: (i) => [(i % 8) * 128, 512 + Math.floor(i / 8) * 192, 128, 192], books: [0, 896, 256, 128], tins: [256, 896, 256, 128], wide: [512, 896, 512, 128] };
function atlas(theme) {
  const c = mkCanvas(1024, 1024), g = c.getContext('2d'), r = mulberry32(theme.seed), Rr = (a, b) => a + (b - a) * r();
  const at = ([x, y, w, h], fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore(); };
  const speckle = (w, h, n, col) => { for (let i = 0; i < n; i++) { g.fillStyle = col(); g.fillRect(Rr(0, w), Rr(0, h), Rr(1, 4), Rr(1, 4)); } };
  // wallpaper
  at(REG.wall, (w, h) => { g.fillStyle = theme.wall; g.fillRect(0, 0, w, h); theme.wallPattern?.(g, w, h, Rr);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(40,30,20,${Rr(0.03, 0.1)})`; g.beginPath(); g.ellipse(Rr(0, w), Rr(0, h), Rr(10, 70), Rr(10, 50), 0, 0, 7); g.fill(); }   // grime
    if (theme.stain) { const gs = g.createLinearGradient(0, 0, 0, h); gs.addColorStop(0, 'rgba(60,45,25,0.5)'); gs.addColorStop(0.4, 'rgba(60,45,25,0)'); g.fillStyle = gs; g.fillRect(0, 0, w, h); }
    theme.wallExtra?.(g, w, h, Rr); });
  // floor
  at(REG.floor, (w, h) => { g.fillStyle = theme.floor; g.fillRect(0, 0, w, h); theme.floorPattern?.(g, w, h, Rr); speckle(w, h, 600, () => `rgba(0,0,0,${Rr(0.05, 0.2)})`); });
  // ceiling, water-stained
  at(REG.ceil, (w, h) => { g.fillStyle = theme.ceil || '#bdb8ae'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) { g.strokeStyle = `rgba(110,85,50,${Rr(0.2, 0.45)})`; g.lineWidth = Rr(2, 5); g.fillStyle = `rgba(150,120,70,${Rr(0.08, 0.2)})`; g.beginPath(); g.ellipse(Rr(0, w), Rr(0, h), Rr(20, 70), Rr(15, 50), Rr(0, 3), 0, 7); g.fill(); g.stroke(); }
    if (theme.charred) { g.fillStyle = 'rgba(8,8,8,0.85)'; g.fillRect(0, 0, w, h); } });
  // plain patch for furniture (tinted by vertex colour): soft fabric/wood noise
  at(REG.plain, (w, h) => { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h); speckle(w, h, 3000, () => `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${Rr(0.03, 0.09)})`); });
  // posters and pictures
  (theme.posters || []).forEach((p, i) => at(REG.poster(i), (w, h) => p(g, w, h, Rr)));
  // book spines
  at(REG.books, (w, h) => { let x = 0; while (x < w) { const bw = Rr(6, 16); g.fillStyle = `hsl(${Rr(0, 360)},${Rr(20, 50)}%,${Rr(15, 45)}%)`; g.fillRect(x, Rr(0, 30), bw - 1, h); g.fillStyle = 'rgba(230,220,190,0.6)'; g.fillRect(x + 2, Rr(40, 70), bw - 5, 3); x += bw; } });
  // tins and bottles
  at(REG.tins, (w, h) => { g.fillStyle = '#2a2622'; g.fillRect(0, 0, w, h); for (let row = 0; row < 3; row++) for (let i = 0; i < 12; i++) { const x = i * 21 + 2, y = row * 42 + 4;
    g.fillStyle = pick(['#b03028', '#d8c040', '#3a6aa8', '#e8e4d8', '#3a8a4a']); g.fillRect(x, y, 18, 36); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 3, y + 10, 12, 8); } });
  // wide strip: writing, a calendar, photos - whatever the theme wants
  at(REG.wide, (w, h) => { g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, w, h); g.fillStyle = theme.wall; g.fillRect(0, 0, w, h); theme.wide?.(g, w, h, Rr); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// small poster painters
const txt = (g, s, x, y, size, col, font = 'Arial', weight = 'bold') => { g.fillStyle = col; g.font = `${weight} ${size}px ${font}`; g.textAlign = 'center'; g.fillText(s, x, y); };
const P = {
  band: (name, sub, bg, fg) => (g, w, h, Rr) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(255,255,255,${Rr(0.05, 0.2)})`; g.beginPath(); g.arc(Rr(0, w), Rr(40, 150), Rr(10, 40), 0, 7); g.fill(); } txt(g, name, w / 2, 40, 20, fg); txt(g, sub, w / 2, h - 20, 11, fg, 'Arial', 'normal'); },
  travel: (place, bg) => (g, w, h, Rr) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, bg); gr.addColorStop(1, '#f0d8a0'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a4a3a'; g.beginPath(); g.moveTo(0, 150); g.lineTo(40, 90); g.lineTo(70, 120); g.lineTo(100, 70); g.lineTo(128, 130); g.lineTo(128, 192); g.lineTo(0, 192); g.fill(); txt(g, 'VISIT', w / 2, 30, 14, '#fff'); txt(g, place, w / 2, 50, 17, '#fff'); },
  photo: (g, w, h, Rr) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.fillStyle = `hsl(${Rr(20, 200)},25%,${Rr(30, 50)}%)`; g.fillRect(10, 10, w - 20, h - 50); for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(40,30,25,0.8)'; g.beginPath(); g.arc(30 + i * 30, 90, 10, 0, 7); g.fill(); g.fillRect(22 + i * 30, 100, 16, 40); } },
  map: (g, w, h, Rr) => { g.fillStyle = '#d8d0b0'; g.fillRect(0, 0, w, h); g.fillStyle = '#8aa870'; g.beginPath(); g.moveTo(70, 10); g.lineTo(90, 50); g.lineTo(80, 90); g.lineTo(60, 80); g.fill(); g.beginPath(); g.moveTo(55, 95); g.lineTo(70, 105); g.lineTo(45, 170); g.lineTo(25, 160); g.fill();
    g.strokeStyle = '#b02020'; g.lineWidth = 3; for (let i = 0; i < 5; i++) { const x = Rr(30, 90), y = Rr(20, 160); g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); g.stroke(); } },
  space: (g, w, h, Rr) => { g.fillStyle = '#0a1030'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = '#fff'; g.fillRect(Rr(0, w), Rr(0, h), 1.5, 1.5); } g.fillStyle = '#d88040'; g.beginPath(); g.arc(80, 70, 30, 0, 7); g.fill(); g.strokeStyle = '#e8c080'; g.lineWidth = 3; g.beginPath(); g.ellipse(80, 70, 48, 10, -0.3, 0, 7); g.stroke(); txt(g, 'THE PLANETS', w / 2, h - 18, 13, '#fff'); },
  drawing: (g, w, h, Rr) => { g.fillStyle = '#f4f0e6'; g.fillRect(0, 0, w, h); g.lineWidth = 3; g.strokeStyle = pick(['#2050c0', '#c02020', '#20a040']); g.beginPath(); g.arc(64, 60, 25, 0, 7); g.stroke(); g.beginPath(); g.moveTo(64, 85); g.lineTo(64, 140); g.moveTo(40, 110); g.lineTo(88, 110); g.moveTo(64, 140); g.lineTo(44, 175); g.moveTo(64, 140); g.lineTo(84, 175); g.stroke();
    g.fillStyle = '#e8c020'; g.beginPath(); g.arc(Rr(10, 30), 20, 12, 0, 7); g.fill(); },
  dark: (msg) => (g, w, h, Rr) => { g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, w, h); txt(g, msg, w / 2, h / 2, 16, '#c8c0b0'); },
  calendar: (month) => (g, w, h, Rr) => { g.fillStyle = '#f2eee4'; g.fillRect(0, 0, w, h); g.fillStyle = '#5a8ac0'; g.fillRect(8, 8, w - 16, 70); txt(g, month, w / 2, 100, 16, '#222'); g.strokeStyle = '#999'; for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) g.strokeRect(10 + i * 18, 110 + j * 18, 18, 18);
    g.strokeStyle = '#c02020'; g.lineWidth = 2; for (let k = 0; k < 9; k++) { const x = 10 + (k % 6) * 18, y = 110 + Math.floor(k / 6) * 18; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18, y + 18); g.stroke(); } },
  clock: (g, w, h) => { g.fillStyle = '#5a3a20'; g.fillRect(0, 0, w, h); g.fillStyle = '#f0ead8'; g.beginPath(); g.arc(64, 70, 44, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 3; g.beginPath(); g.moveTo(64, 70); g.lineTo(64, 38); g.moveTo(64, 70); g.lineTo(88, 80); g.stroke(); },
};

// ---------------------------------------------------------------- geometry builder for one room
function builder(lamps) {
  const pos = [], uv = [], col = [], lit = [], idx = [];
  const light = (x, y, z) => { let s = 0.04; for (const [lx, ly, lz, k] of lamps) { const d2 = (x - lx) ** 2 + (y - ly) ** 2 + (z - lz) ** 2; s += k / (1 + d2 * 1.6); } return Math.min(s, 1.5); };
  const toUV = ([x, y, w, h], u, v) => [(x + u * w) / 1024, 1 - (y + v * h) / 1024];
  // a quad p0 p1 p2 p3 (counter-clockwise seen from the viewer), subdivided n x m for smooth baked light
  const quad = (p0, p1, p2, p3, reg, c = [1, 1, 1], n = 1, m = 1, uvs = [0, 1, 0, 1], glow = 0) => {
    const base = pos.length / 3;
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
      const a = i / n, b = j / m, lerp = (k) => (p0[k] * (1 - a) + p1[k] * a) * (1 - b) + (p3[k] * (1 - a) + p2[k] * a) * b;
      const x = lerp(0), y = lerp(1), z = lerp(2);
      pos.push(x, y, z); uv.push(...toUV(reg, uvs[0] + (uvs[1] - uvs[0]) * a, uvs[3] - (uvs[3] - uvs[2]) * b)); col.push(...c); lit.push(glow || light(x, y, z));
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = base + j * (n + 1) + i; idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
  };
  // an axis-aligned box (all faces outward), optionally turned about y
  const box = (cx, cy, cz, sx, sy, sz, c, reg = REG.plain, rot = 0, glow = 0) => {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const f = [[P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)], [P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz)],
      [P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz)], [P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz)],
      [P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz)]];
    const sh = [1, 0.8, 0.9, 0.9, 1.08];   // a touch of baked shading per face
    f.forEach((q, i) => quad(...q, reg, c.map(v => v * sh[i]), 1, 1, [0, 1, 0, 1], glow));
  };
  // a picture on the back wall (z = depth) or a side wall
  const back = (x, y, w, h, reg, depth = ROOM_D - 0.02) => quad([x + w / 2, y - h / 2, depth], [x - w / 2, y - h / 2, depth], [x - w / 2, y + h / 2, depth], [x + w / 2, y + h / 2, depth], reg);
  const side = (sgn, z, y, w, h, reg) => { const x = sgn * (ROOM_W / 2 - 0.02); quad([x, y - h / 2, z - sgn * w / 2], [x, y - h / 2, z + sgn * w / 2], [x, y + h / 2, z + sgn * w / 2], [x, y + h / 2, z - sgn * w / 2], reg); };
  const geometry = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aLight', new THREE.Float32BufferAttribute(lit, 1)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  return { quad, box, back, side, geometry };
}
// the shell: back wall, side walls, floor, ceiling, all facing inward (room space: x right, y up, z into the room)
function shell(B, wallTile = 2.2) {
  const W2 = ROOM_W / 2, D = ROOM_D, H = ROOM_H;
  B.quad([W2, 0, D], [-W2, 0, D], [-W2, H, D], [W2, H, D], REG.wall, [1, 1, 1], 8, 4, [0, ROOM_W / wallTile, 0, 1]);                // back
  B.quad([-W2, 0, D], [-W2, 0, 0], [-W2, H, 0], [-W2, H, D], REG.wall, [0.92, 0.92, 0.92], 6, 4, [0, D / wallTile, 0, 1]);           // left
  B.quad([W2, 0, 0], [W2, 0, D], [W2, H, D], [W2, H, 0], REG.wall, [0.92, 0.92, 0.92], 6, 4, [0, D / wallTile, 0, 1]);              // right
  B.quad([-W2, 0, D], [W2, 0, D], [W2, 0, 0], [-W2, 0, 0], REG.floor, [1, 1, 1], 8, 6, [0, ROOM_W / 2.5, 0, D / 2.5]);               // floor (faces up)
  B.quad([-W2, H, 0], [W2, H, 0], [W2, H, D], [-W2, H, D], REG.ceil, [1, 1, 1], 8, 6, [0, 2, 0, 1.6]);                               // ceiling (faces down)
  B.quad([W2, 0.001, D - 0.01], [-W2, 0.001, D - 0.01], [-W2, 0.1, D - 0.01], [W2, 0.1, D - 0.01], REG.plain, [0.25, 0.22, 0.2]);  // skirting
}

// ---------------------------------------------------------------- furniture
const F = {
  couch: (B, x, z, rot, c) => { B.box(x, 0.22, z, 2.1, 0.44, 0.9, c, REG.plain, rot); const r = (dx, dz) => [x + dx * Math.cos(rot) + dz * Math.sin(rot), z - dx * Math.sin(rot) + dz * Math.cos(rot)];
    { const [bx, bz] = r(0, 0.36); B.box(bx, 0.62, bz, 2.1, 0.55, 0.2, c.map(v => v * 0.9), REG.plain, rot); }
    for (const s of [-1, 1]) { const [ax, az] = r(s * 1.0, 0); B.box(ax, 0.5, az, 0.18, 0.35, 0.9, c.map(v => v * 0.85), REG.plain, rot); }
    for (const s of [-0.5, 0.5]) { const [cx, cz] = r(s, -0.05); B.box(cx, 0.5, cz, 0.95, 0.14, 0.7, c.map(v => v * 1.08), REG.plain, rot); } },
  armchair: (B, x, z, rot, c) => { B.box(x, 0.22, z, 0.9, 0.44, 0.85, c, REG.plain, rot); B.box(x + 0.33 * Math.sin(rot), 0.72, z + 0.33 * Math.cos(rot), 0.9, 0.6, 0.2, c, REG.plain, rot); },
  table: (B, x, z, w, d, h, c) => { B.box(x, h, z, w, 0.05, d, c); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + sx * (w / 2 - 0.05), h / 2, z + sz * (d / 2 - 0.05), 0.05, h, 0.05, c.map(v => v * 0.8)); },
  chair: (B, x, z, rot, c, fallen = false) => { if (fallen) { B.box(x, 0.22, z, 0.45, 0.45, 0.08, c, REG.plain, rot); B.box(x, 0.06, z + 0.3, 0.45, 0.08, 0.5, c, REG.plain, rot); return; }
    B.box(x, 0.45, z, 0.45, 0.05, 0.45, c, REG.plain, rot); B.box(x + 0.2 * Math.sin(rot), 0.72, z + 0.2 * Math.cos(rot), 0.45, 0.5, 0.05, c, REG.plain, rot); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + sx * 0.19, 0.22, z + sz * 0.19, 0.04, 0.45, 0.04, c); },
  fridge: (B, x, z, rot, open = false) => { const c = [0.86, 0.85, 0.8]; B.box(x, 0.85, z, 0.7, 1.7, 0.68, c, REG.plain, rot); B.box(x, 1.25, z - 0.35 * Math.cos(rot), 0.66, 0.02, 0.01, [0.3, 0.3, 0.3], REG.plain, rot);
    if (open) { B.box(x - 0.55, 0.85, z - 0.55, 0.05, 1.6, 0.68, c, REG.plain, rot + 1.2); B.box(x, 0.85, z - 0.33 * Math.cos(rot), 0.6, 1.5, 0.02, [0.12, 0.12, 0.12], REG.plain, rot); } },
  tv: (B, x, z, rot, on = false) => { B.box(x, 0.3, z, 0.9, 0.6, 0.45, [0.25, 0.18, 0.12], REG.plain, rot); B.box(x, 0.85, z + 0.05, 0.62, 0.5, 0.48, [0.12, 0.12, 0.12], REG.plain, rot);
    B.box(x - 0.26 * Math.sin(rot), 0.86, z - 0.26 * Math.cos(rot), 0.5, 0.38, 0.01, on ? [0.55, 0.65, 0.9] : [0.06, 0.07, 0.08], REG.plain, rot, on ? 1.6 : 0); },
  shelf: (B, x, z, rot, w = 1.0, h = 1.9, c = [0.45, 0.32, 0.2], books = true) => { B.box(x, h / 2, z, w, h, 0.32, c, REG.plain, rot);
    if (books) for (let k = 0; k < 4; k++) B.box(x - 0.17 * Math.sin(rot), 0.25 + k * h / 4.4, z - 0.17 * Math.cos(rot), w - 0.1, h / 5.5, 0.01, [1, 1, 1], REG.books, rot); },
  lamp: (B, x, z, on) => { B.box(x, 0.02, z, 0.3, 0.04, 0.3, [0.2, 0.2, 0.2]); B.box(x, 0.8, z, 0.03, 1.55, 0.03, [0.25, 0.25, 0.25]); B.box(x, 1.62, z, 0.42, 0.32, 0.42, on ? [1, 0.85, 0.6] : [0.6, 0.55, 0.45], REG.plain, 0.4, on ? 2.2 : 0); },
  bulb: (B, x, z, on) => { B.box(x, ROOM_H - 0.25, z, 0.015, 0.5, 0.015, [0.1, 0.1, 0.1]); B.box(x, ROOM_H - 0.53, z, 0.09, 0.12, 0.09, on ? [1, 0.95, 0.8] : [0.7, 0.7, 0.65], REG.plain, 0, on ? 2.4 : 0); },
  bed: (B, x, z, rot, c, w = 1.4) => { B.box(x, 0.25, z, w, 0.5, 2.0, [0.4, 0.3, 0.2], REG.plain, rot); B.box(x, 0.55, z, w - 0.05, 0.12, 1.95, c, REG.plain, rot); B.box(x + 0.75 * Math.sin(rot), 0.68, z + 0.75 * Math.cos(rot), w - 0.4, 0.14, 0.35, [0.9, 0.88, 0.82], REG.plain, rot);
    B.box(x + 1.02 * Math.sin(rot), 0.6, z + 1.02 * Math.cos(rot), w, 1.2, 0.06, [0.4, 0.3, 0.2], REG.plain, rot); },
  wardrobe: (B, x, z, rot, open) => { B.box(x, 1.0, z, 1.2, 2.0, 0.6, [0.5, 0.38, 0.26], REG.plain, rot); if (open) { B.box(x - 0.9, 1.0, z - 0.4, 0.04, 1.9, 0.58, [0.5, 0.38, 0.26], REG.plain, rot + 1.3); B.box(x, 1.0, z - 0.25, 1.1, 1.85, 0.02, [0.1, 0.08, 0.07], REG.plain, rot); } },
  curtains: (B, x0, x1, z, y0, y1, c, glow = 0) => { const n = 6; for (let k = 0; k < n; k++) { const a = x0 + (x1 - x0) * k / n, b = x0 + (x1 - x0) * (k + 1) / n, dz = k % 2 ? 0.06 : 0; B.quad([b, y0, z + dz], [a, y0, z + 0.06 - dz], [a, y1, z + 0.06 - dz], [b, y1, z + dz], REG.plain, c.map(v => v * (k % 2 ? 0.85 : 1)), 1, 2, [0, 1, 0, 1], glow); } },
  rug: (B, x, z, w, d, c) => B.box(x, 0.008, z, w, 0.016, d, c),
  clutter: (B, n, area, cols) => { for (let k = 0; k < n; k++) { const s = R(0.15, 0.45); B.box(R(-area, area), s / 2, R(0.8, ROOM_D - 0.4), s * R(0.8, 1.6), s, s * R(0.8, 1.4), pick(cols), REG.plain, R(0, 3)); } },
};

// ---------------------------------------------------------------- the eight rooms
const THEMES = [
  { name: 'lounge', lit: 1.0, tv: true, seed: 11, wall: '#8a9a7a', floor: '#6a4a3a', stain: true,
    wallPattern: (g, w, h, R) => { g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 6; for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } },
    floorPattern: (g, w, h) => { g.strokeStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } },
    posters: [P.band('THE GREY LYNN SET', 'TOWN HALL · ONE NIGHT ONLY', '#802018', '#f0e0b0'), P.travel('ROTORUA', '#4a80b0'), P.photo, P.map],
    furnish(B) { F.rug(B, 0, 2.4, 2.4, 1.6, [0.5, 0.2, 0.15]); F.couch(B, -0.3, 3.7, 0, [0.42, 0.3, 0.2]); F.tv(B, 1.4, 1.4, Math.PI + 0.5, true); F.table(B, -0.2, 2.5, 1.0, 0.55, 0.42, [0.4, 0.28, 0.18]);
      F.lamp(B, -2.2, 4.0, true); F.fridge(B, 2.2, 4.0, Math.PI); F.shelf(B, 2.3, 2.2, -Math.PI / 2, 1.1, 1.6); F.bulb(B, 0, 2.3, true);
      B.back(-1.8, 1.75, 0.5, 0.75, REG.poster(0)); B.back(0.2, 1.8, 0.45, 0.65, REG.poster(1)); B.back(1.0, 1.7, 0.3, 0.42, REG.poster(2)); B.side(-1, 2.0, 1.7, 0.55, 0.8, REG.poster(3));
      F.curtains(B, -1.7, -0.8, 0.25, 0.1, 2.5, [0.7, 0.55, 0.35], 0.5); F.curtains(B, 0.8, 1.7, 0.25, 0.1, 2.5, [0.7, 0.55, 0.35], 0.5);
      B.box(-0.1, 0.47, 2.5, 0.09, 0.1, 0.09, [0.85, 0.85, 0.8]); B.box(0.15, 0.47, 2.45, 0.09, 0.1, 0.09, [0.8, 0.3, 0.2]); },
    lamps: [[-2.2, 1.6, 4.0, 1.4], [0, 2.2, 2.3, 0.9], [1.4, 0.9, 1.4, 0.35]] },
  { name: 'hideout', lit: 0.75, flicker: true, seed: 23, wall: '#6a6058', floor: '#4a4038', stain: true,
    wallExtra: (g, w, h, R) => { g.fillStyle = 'rgba(20,15,10,0.85)'; g.font = 'bold 26px Arial'; g.fillText('DONT LOOK OUT', 40, 60); g.fillText('THEY SEE THE LIGHT', 180, 200); },
    posters: [P.map, P.photo, P.photo, P.dark('DAY 212'), P.calendar('MARCH')],
    furnish(B) { B.box(-1.2, 0.12, 3.6, 1.0, 0.24, 1.9, [0.55, 0.5, 0.42]); B.box(-1.2, 0.27, 3.6, 0.95, 0.08, 1.8, [0.3, 0.32, 0.38]);   // mattress, blanket
      B.box(0.6, 0.15, 3.9, 0.25, 0.3, 0.25, [0.15, 0.15, 0.15], REG.plain, 0); B.box(0.6, 0.38, 3.9, 0.14, 0.18, 0.14, [1, 0.75, 0.4], REG.plain, 0, 2.6);   // lantern
      for (let k = 0; k < 4; k++) B.box(1.9, 0.3 + k * 0.42, 4.1, 0.9, 0.4, 0.5, [1, 1, 1], REG.tins);                                                       // stacked tins
      for (let k = 0; k < 6; k++) B.box(2.3, 0.18, 2.8 + k * 0.22, 0.2, 0.36, 0.2, [0.55, 0.7, 0.85]);                                                      // water bottles
      F.wardrobe(B, -2.4, 1.6, Math.PI / 2, false); F.table(B, -2.2, 0.9, 0.8, 0.5, 0.75, [0.35, 0.28, 0.2]); F.chair(B, -2.2, 2.4, 0, [0.35, 0.28, 0.2], true);   // barricade at the door
      B.back(-0.4, 1.7, 0.6, 0.85, REG.poster(0)); B.back(0.4, 1.9, 0.3, 0.42, REG.poster(1)); B.back(0.85, 1.5, 0.3, 0.42, REG.poster(2)); B.back(1.6, 1.9, 0.4, 0.55, REG.poster(3)); B.side(1, 2.2, 1.7, 0.5, 0.75, REG.poster(4));
      for (const [ax, ay, bx, by] of [[-0.4, 1.9, 0.4, 2.05], [0.4, 1.8, 0.85, 1.65], [0.85, 1.6, 1.6, 2.0]]) B.quad([bx, by, ROOM_D - 0.03], [ax, ay, ROOM_D - 0.03], [ax, ay + 0.015, ROOM_D - 0.03], [bx, by + 0.015, ROOM_D - 0.03], REG.plain, [0.7, 0.1, 0.08]);   // red string
      for (let k = 0; k < 5; k++) B.box(R(-1.6, 1.6), R(0.6, 2.6), 0.08, 0.22, 0.02, 0.02, [0.45, 0.35, 0.25]);    // planks across the window (also done on the facade side)
      F.clutter(B, 6, 2.2, [[0.3, 0.3, 0.3], [0.4, 0.32, 0.22], [0.2, 0.25, 0.3]]); },
    lamps: [[0.6, 0.45, 3.9, 1.8]] },
  { name: 'kitchen', seed: 31, wall: '#d8d0a8', floor: '#8a8070', stain: true,
    floorPattern: (g, w, h) => { for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) { g.fillStyle = ((x + y) / 32) % 2 ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)'; g.fillRect(x, y, 32, 32); } },
    posters: [P.calendar('JULY'), P.photo],
    furnish(B) { for (let k = 0; k < 4; k++) { B.box(-1.8 + k * 0.62, 0.45, ROOM_D - 0.32, 0.6, 0.9, 0.6, [0.55, 0.62, 0.5]); B.box(-1.8 + k * 0.62, 1.75, ROOM_D - 0.18, 0.6, 0.7, 0.35, [0.55, 0.62, 0.5]); }
      B.box(-0.88, 0.92, ROOM_D - 0.32, 2.5, 0.04, 0.62, [0.75, 0.72, 0.65]); B.box(-1.18, 1.75, ROOM_D - 0.38, 0.05, 0.66, 0.6, [0.55, 0.62, 0.5], REG.plain, 1.0);   // a cupboard door hanging open
      F.fridge(B, 1.4, ROOM_D - 0.4, Math.PI, true); F.table(B, 0.1, 2.0, 1.2, 0.8, 0.74, [0.6, 0.5, 0.35]); F.chair(B, -0.7, 2.0, Math.PI / 2, [0.5, 0.4, 0.3]); F.chair(B, 0.9, 1.6, 0, [0.5, 0.4, 0.3], true); F.chair(B, 0.2, 2.9, 2.5, [0.5, 0.4, 0.3], true);
      F.bulb(B, 0.1, 2.0, false); B.back(2.2, 1.6, 0.35, 0.5, REG.poster(0)); B.side(-1, 1.5, 1.7, 0.3, 0.42, REG.poster(1)); F.clutter(B, 8, 2.0, [[0.8, 0.8, 0.75], [0.6, 0.2, 0.15], [0.3, 0.5, 0.7]]); } },
  { name: 'nan', seed: 41, wall: '#c8b8a0', floor: '#5a3a3a',
    wallPattern: (g, w, h, R) => { for (let i = 0; i < 90; i++) { const x = (i % 15) * 36 + 10, y = Math.floor(i / 15) * 45 + 15; g.fillStyle = 'rgba(160,80,90,0.5)'; for (let p = 0; p < 5; p++) { g.beginPath(); g.arc(x + Math.cos(p * 1.26) * 6, y + Math.sin(p * 1.26) * 6, 4, 0, 7); g.fill(); } g.fillStyle = 'rgba(90,120,70,0.5)'; g.fillRect(x - 1, y + 8, 2, 10); } },
    posters: [P.photo, P.photo, P.photo, P.clock, P.photo],
    furnish(B) { F.armchair(B, -1.2, 3.4, 0.4, [0.5, 0.35, 0.4]); F.armchair(B, 1.4, 3.5, -0.4, [0.5, 0.35, 0.4]); F.rug(B, 0, 2.6, 2.2, 1.6, [0.45, 0.3, 0.25]); F.table(B, 0.1, 2.6, 0.7, 0.5, 0.5, [0.35, 0.22, 0.14]);
      B.box(0.15, 0.95, ROOM_D - 0.25, 1.2, 1.9, 0.45, [0.38, 0.24, 0.15]); B.box(0.15, 1.35, ROOM_D - 0.47, 1.1, 1.0, 0.01, [0.55, 0.6, 0.6]);   // china cabinet with glass doors
      for (let k = 0; k < 5; k++) B.box(-0.3 + k * 0.22, 1.1 + (k % 2) * 0.35, ROOM_D - 0.3, 0.12, 0.14, 0.12, [0.9, 0.9, 0.95]);
      B.back(-1.7, 1.8, 0.3, 0.4, REG.poster(0)); B.back(-1.3, 1.65, 0.25, 0.32, REG.poster(1)); B.back(1.6, 1.75, 0.32, 0.42, REG.poster(2)); B.back(-1.5, 2.3, 0.35, 0.35, REG.poster(3)); B.side(1, 2.4, 1.7, 0.3, 0.4, REG.poster(4));
      F.curtains(B, -1.8, -0.7, 0.2, 0.3, 2.55, [0.92, 0.9, 0.85]); F.curtains(B, 0.9, 1.8, 0.2, 0.3, 2.55, [0.92, 0.9, 0.85]); F.bulb(B, 0, 2.4, false); F.lamp(B, 2.2, 4.1, false); } },
  { name: 'student', seed: 53, wall: '#6a7a9a', floor: '#5a5a5a',
    posters: [P.band('KAIKOURA KIDS', 'LIVE AT THE BASEMENT', '#202020', '#e8e050'), P.band('NIGHT TIDE', 'IN CINEMAS', '#103040', '#80d0e0'), P.space, P.band('SURF', 'RAGLAN', '#e08030', '#fff'), P.travel('QUEENSTOWN', '#6080c0')],
    furnish(B) { B.box(-1.0, 0.28, 3.0, 0.9, 0.56, 0.9, [0.7, 0.25, 0.2]); B.box(1.6, 0.38, ROOM_D - 0.4, 1.4, 0.04, 0.7, [0.75, 0.72, 0.68]); B.box(1.6, 0.19, ROOM_D - 0.4, 1.3, 0.38, 0.65, [0.3, 0.3, 0.3]);
      B.box(1.6, 0.98, ROOM_D - 0.45, 1.4, 0.04, 0.7, [0.75, 0.72, 0.68]); B.box(1.6, 0.68, ROOM_D - 0.75, 0.04, 0.6, 0.04, [0.3, 0.3, 0.3]); B.box(1.5, 1.25, ROOM_D - 0.5, 0.5, 0.4, 0.35, [0.82, 0.8, 0.72]);   // desk + monitor
      F.shelf(B, -2.3, 3.5, Math.PI / 2, 1.0, 2.0); B.box(-0.3, 0.65, ROOM_D - 0.2, 0.36, 1.1, 0.1, [0.55, 0.3, 0.12], REG.plain, 0.1);   // guitar against the wall
      for (let k = 0; k < 4; k++) B.box(0.4, 0.03 + k * 0.05, 1.8, 0.45, 0.04, 0.45, [0.75, 0.62, 0.4], REG.plain, k * 0.3);   // pizza boxes
      B.back(-1.6, 1.7, 0.5, 0.75, REG.poster(0)); B.back(-0.9, 1.9, 0.45, 0.65, REG.poster(1)); B.back(0.6, 1.85, 0.4, 0.6, REG.poster(2)); B.side(1, 2.0, 1.8, 0.5, 0.72, REG.poster(3)); B.side(-1, 1.2, 1.8, 0.5, 0.72, REG.poster(4));
      F.bulb(B, 0, 2.3, false); F.clutter(B, 10, 2.0, [[0.2, 0.3, 0.5], [0.8, 0.8, 0.8], [0.5, 0.2, 0.2], [0.2, 0.2, 0.2]]); } },
  { name: 'child', lit: 0.5, glow: 0x8aa0ff, seed: 61, lamps: [[-0.5, 0.25, 4.2, 1.4]], wall: '#d8c8e0', floor: '#7a6a8a',
    wallPattern: (g, w, h) => { g.fillStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 40; i++) { const x = (i % 10) * 52 + 20, y = Math.floor(i / 10) * 64 + 30; g.beginPath(); for (let p = 0; p < 10; p++) { const a = p * Math.PI / 5, r = p % 2 ? 5 : 11; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); } },
    posters: [P.space, P.drawing, P.drawing, P.drawing, P.band('DINO WORLD', 'ROAR!', '#40a060', '#ffe040')],
    furnish(B) { F.bed(B, -1.6, 3.4, 0, [0.3, 0.5, 0.8], 1.0); F.wardrobe(B, 1.9, ROOM_D - 0.35, Math.PI, true); F.shelf(B, 2.4, 2.0, -Math.PI / 2, 0.9, 1.2, [0.85, 0.85, 0.8]);
      for (let k = 0; k < 6; k++) B.box(R(-1, 1.5), 0.1, R(1.2, 3.0), 0.2, 0.2, 0.2, pick([[0.9, 0.2, 0.2], [0.2, 0.5, 0.9], [0.95, 0.85, 0.2], [0.3, 0.75, 0.35]]), REG.plain, R(0, 3));   // toys
      B.back(-1.0, 1.75, 0.45, 0.65, REG.poster(0)); B.back(0.1, 1.5, 0.3, 0.42, REG.poster(1)); B.back(0.5, 1.7, 0.3, 0.42, REG.poster(2)); B.side(-1, 1.8, 1.4, 0.3, 0.42, REG.poster(3)); B.back(0.9, 2.1, 0.4, 0.58, REG.poster(4));
      F.bulb(B, 0, 2.2, false); F.curtains(B, -1.8, -1.0, 0.25, 0.1, 2.5, [0.85, 0.6, 0.75]);
      B.box(-0.5, 0.1, 4.2, 0.22, 0.2, 0.22, [0.85, 0.9, 1], REG.plain, 0.5, 2.5); } },   // a star nightlight, still on
  { name: 'ransacked', seed: 71, wall: '#a89070', floor: '#6a5a48', stain: true,
    wallExtra: (g, w, h, R) => { for (let i = 0; i < 6; i++) { g.fillStyle = '#8a7a68'; g.beginPath(); g.moveTo(R(0, w), R(0, h)); for (let k = 0; k < 5; k++) g.lineTo(R(0, w), R(0, h)); g.fill(); } g.fillStyle = '#0a0806'; g.beginPath(); g.ellipse(380, 150, 40, 55, 0.2, 0, 7); g.fill(); },
    posters: [P.photo, P.travel('NAPIER', '#a05030')],
    furnish(B) { B.box(-0.8, 0.5, 2.8, 2.1, 0.9, 0.5, [0.35, 0.4, 0.3], REG.plain, 0.3); B.box(-0.8, 0.22, 3.15, 2.1, 0.44, 0.35, [0.3, 0.35, 0.26], REG.plain, 0.3);   // couch on its side
      B.box(1.2, 0.25, 2.0, 0.62, 0.5, 0.48, [0.12, 0.12, 0.12], REG.plain, 1.1); F.shelf(B, 2.2, 3.0, -1.2, 1.0, 1.9, [0.42, 0.3, 0.2], false);   // smashed TV on the floor, toppled shelf
      F.chair(B, -2.0, 1.5, 0.5, [0.4, 0.3, 0.2], true); B.back(-1.5, 1.4, 0.35, 0.5, REG.poster(1)); B.box(1.5, 1.7, ROOM_D - 0.02, 0.3, 0.42, 0.01, [1, 1, 1], REG.poster(0), 0.4);
      F.clutter(B, 22, 2.3, [[0.85, 0.83, 0.78], [0.4, 0.3, 0.2], [0.25, 0.25, 0.25], [0.6, 0.55, 0.45]]); F.bulb(B, 0, 2.4, false); } },
  { name: 'burnt', seed: 83, wall: '#2a2622', floor: '#1a1816', ceil: '#141210', charred: true,
    wallExtra: (g, w, h, R) => { for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${R(0.3, 0.7)})`; g.beginPath(); g.ellipse(R(0, w), R(0, h * 0.5), R(20, 90), R(20, 80), 0, 0, 7); g.fill(); } },
    furnish(B) { const c = [0.08, 0.07, 0.06]; for (let k = 0; k < 6; k++) B.box(-1.2 + k * 0.4, 0.3, 3.3, 0.06, 0.55, 0.85, c);   // the springs and frame of a couch
      B.box(-0.2, 0.08, 3.3, 2.2, 0.06, 0.85, c); B.box(1.6, 0.85, ROOM_D - 0.4, 0.7, 1.7, 0.68, [0.12, 0.11, 0.1]); F.table(B, 0, 1.8, 1.0, 0.7, 0.6, c);
      for (let k = 0; k < 12; k++) B.box(R(-2.2, 2.2), 0.05, R(0.6, 4.2), R(0.4, 1.5), 0.06, 0.12, c, REG.plain, R(0, 3));   // fallen battens
      B.box(0.6, ROOM_H - 0.4, 2.4, 2.5, 0.06, 0.15, c, REG.plain, 0.2); B.box(-0.8, 1.6, 2.6, 0.08, 2.4, 0.15, c, REG.plain, 0); } },
];

// ---------------------------------------------------------------- build
function roomMaterial(map, glow = 0xffd8a0) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, emissive: glow, emissiveMap: map, emissiveIntensity: 0, side: THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLight;\nvarying float vLight;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb * vLight;');
  };
  return m;
}
// openings: [{ floor, bay, theme }] in tower-local space; parent is the tower group
export function buildRooms(parent, { W, D, fh }, openings) {
  rng = mulberry32(777);
  for (const o of openings) {
    const th = THEMES.find(t => t.name === o.theme), B = builder(th.lamps || []);
    shell(B); th.furnish(B);
    const mat = roomMaterial(atlas(th), th.glow);
    const mesh = new THREE.Mesh(B.geometry(), mat);
    // room space -> tower space: room z runs into the building from just behind the facade
    const half = W / 2 - ROOM_W / 2 - 0.35, cx = Math.max(-half, Math.min(half, -W / 2 + (o.bay + 0.5) * W / 8));   // corner flats shift inward, never poke through the side walls
    mesh.rotation.y = Math.PI; mesh.position.set(cx, o.floor * fh + 0.12, D / 2 - 0.22);
    mesh.receiveShadow = true; mesh.castShadow = false; parent.add(mesh);
    rooms.push({ mat, level: th.lit || 0, flick: !!th.flicker, tv: !!th.tv, seed: rng() * 10 });
  }
}
export function updateRooms(t) {
  for (const r of rooms) {
    if (!r.level) continue;
    const f = r.flick ? 0.8 + 0.2 * Math.sin(t * 9.3 + r.seed) * Math.sin(t * 4.1) : 0.96 + 0.04 * Math.sin(t * 2 + r.seed);
    r.mat.emissiveIntensity = atmo.night * r.level * f * 0.55;
  }
}
