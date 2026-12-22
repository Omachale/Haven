import * as THREE from 'three';
import { mkCanvas, mulberry32, fbm, vn, ih, clamp } from '../core.js';

/* ======================================================================
   Façade atlas for distant houses
   An 8x4 grid of 256 px tiles; each tile is a 2.5 m x 2.5 m piece of wall.
   Two textures share the same layout:
     colour — what you see (painted surfaces are drawn light grey)
     mask   — R: paint (tinted per house), G: window glass that can glow at night
   Tile index = row*8 + col. Rows: 0 weatherboard, 1 brick, 2 stucco, 3 damage.
   ====================================================================== */
export const T = {
  WB: 0, BR: 8, ST: 16,                       // + offset below
  PLAIN: 0, WIN: 1, BROKEN: 2, BOARDED: 3, DOOR: 4, CURTAIN: 5, GARAGE: 6, SLIDER: 7,
  CHAR: 24, CHAR_WIN: 25, CHAR_DOOR: 26, SCORCHED: 27, GRAFFITI_WB: 28, GRAFFITI_BR: 29, STAINED: 30, BOARDED_DOOR: 31,
};
export const ATLAS_COLS = 8, ATLAS_ROWS = 4, TS = 256;
const PX = TS / 2.5;   // pixels per metre

export function tileUV(t) {
  const c = t % ATLAS_COLS, r = Math.floor(t / ATLAS_COLS), pad = 3 / (TS * ATLAS_COLS);
  const u0 = c / ATLAS_COLS + pad, u1 = (c + 1) / ATLAS_COLS - pad;
  // canvas row 0 is at the top; textures are flipped (flipY), so tile row r sits at v = 1 - (r+1)/ROWS
  const v0 = 1 - (r + 1) / ATLAS_ROWS + pad * 2, v1 = 1 - r / ATLAS_ROWS - pad * 2;
  return [u0, v0, u1, v1];
}

export function buildFacadeAtlas() {
  const W = TS * ATLAS_COLS, H = TS * ATLAS_ROWS;
  const col = mkCanvas(W, H), g = col.getContext('2d');
  const msk = mkCanvas(W, H), m = msk.getContext('2d');
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  const rnd = mulberry32(4242);
  const R = (a, b) => a + (b - a) * rnd();

  const at = (t) => [(t % ATLAS_COLS) * TS, Math.floor(t / ATLAS_COLS) * TS];
  const clip = (t, fn) => { const [x, y] = at(t); g.save(); m.save(); g.beginPath(); g.rect(x, y, TS, TS); g.clip(); m.beginPath(); m.rect(x, y, TS, TS); m.clip(); g.translate(x, y); m.translate(x, y); fn(); g.restore(); m.restore(); };
  // in-tile coordinates: metres from bottom-left
  const X = (mx) => mx * PX, Y = (my) => TS - my * PX;
  const rectM = (ctx, x0, y0, x1, y1) => ctx.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1));
  const noise = (alpha, scale = 1) => { const id = g.getImageData(0, 0, 1, 1); };   // (placeholder; grain is added per pixel below)

  // --- base materials
  function weatherboard(paintMask = true, dirt = 0.25) {
    g.fillStyle = '#d6d6d2'; g.fillRect(0, 0, TS, TS);
    for (let y = 0.3; y < 2.6; y += 0.18) {
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, Y(y) - 2, TS, 2);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, Y(y) - 4, TS, 1);
    }
    // grime: darker near the ground and in streaks
    const gr = g.createLinearGradient(0, TS, 0, 0); gr.addColorStop(0, `rgba(40,34,26,${0.35 * dirt + 0.1})`); gr.addColorStop(0.5, 'rgba(40,34,26,0)'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(50,45,35,${R(0.03, 0.08)})`; g.fillRect(R(0, TS), 0, R(3, 10), TS); }
    // foundation strip (not painted)
    g.fillStyle = '#7d7a74'; rectM(g, 0, 0, 2.5, 0.3);
    if (paintMask) { m.fillStyle = '#ff0000'; rectM(m, 0, 0.3, 2.5, 2.6); }
  }
  function brick() {
    g.fillStyle = '#8a8178'; g.fillRect(0, 0, TS, TS);
    const bh = 0.076 * PX, bw = 0.23 * PX;
    for (let row = 0, y = TS; y > -bh; row++, y -= bh) {
      for (let x = (row % 2) * -bw / 2; x < TS; x += bw) {
        const k = R(0.8, 1.15), rr = (138 + R(-18, 18)) * k, gg = (66 + R(-10, 10)) * k, bb = (48 + R(-8, 8)) * k;
        g.fillStyle = `rgb(${rr | 0},${gg | 0},${bb | 0})`; g.fillRect(x + 1, y - bh + 1, bw - 2, bh - 2);
      }
    }
    const gr = g.createLinearGradient(0, TS, 0, 0); gr.addColorStop(0, 'rgba(30,25,20,0.35)'); gr.addColorStop(0.6, 'rgba(30,25,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
  }
  function stucco(paintMask = true) {
    g.fillStyle = '#d2d0cb'; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.03, 0.08)})`; g.fillRect(R(0, TS), R(0, TS), R(1, 3), R(1, 3)); }
    const gr = g.createLinearGradient(0, TS, 0, 0); gr.addColorStop(0, 'rgba(40,34,26,0.35)'); gr.addColorStop(0.5, 'rgba(40,34,26,0)'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 5; i++) { const x = R(0, TS); const s = g.createLinearGradient(0, R(60, 120), 0, TS); s.addColorStop(0, 'rgba(50,45,35,0.15)'); s.addColorStop(1, 'rgba(50,45,35,0)'); g.fillStyle = s; g.fillRect(x, R(40, 120), R(4, 12), TS); }
    g.fillStyle = '#7d7a74'; rectM(g, 0, 0, 2.5, 0.25);
    if (paintMask) { m.fillStyle = '#ff0000'; rectM(m, 0, 0.25, 2.5, 2.6); }
  }
  function charred() {
    g.fillStyle = '#1b1816'; g.fillRect(0, 0, TS, TS);
    for (let y = 0.3; y < 2.6; y += 0.18) { g.fillStyle = `rgba(${R(30, 60)},${R(25, 45)},${R(20, 35)},0.9)`; g.fillRect(0, Y(y) - R(6, 14), TS, R(4, 10)); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${R(0.3, 0.7)})`; g.fillRect(R(0, TS), R(0, TS), R(6, 30), R(2, 6)); }
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(120,110,100,${R(0.15, 0.35)})`; g.fillRect(R(0, TS), R(0, TS), R(2, 8), R(1, 4)); } // ash flecks
  }
  // --- openings
  function windowAt(cx, y0, w, h, kind) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y1 = y0 + h;
    // frame
    g.fillStyle = '#e4e2dc'; rectM(g, x0 - 0.08, y0 - 0.1, x1 + 0.08, y1 + 0.08);
    m.fillStyle = '#000'; rectM(m, x0 - 0.08, y0 - 0.1, x1 + 0.08, y1 + 0.08);
    g.fillStyle = 'rgba(0,0,0,0.35)'; rectM(g, x0 - 0.08, y0 - 0.14, x1 + 0.08, y0 - 0.1);   // sill shadow
    if (kind === 'glass' || kind === 'curtain') {
      const gr = g.createLinearGradient(0, Y(y1), 0, Y(y0)); gr.addColorStop(0, '#3f4a52'); gr.addColorStop(0.5, '#1c2227'); gr.addColorStop(1, '#0e1114'); g.fillStyle = gr; rectM(g, x0, y0, x1, y1);
      g.fillStyle = 'rgba(200,215,225,0.18)'; g.beginPath(); g.moveTo(X(x0 + w * 0.15), Y(y1)); g.lineTo(X(x0 + w * 0.45), Y(y1)); g.lineTo(X(x0 + w * 0.1), Y(y0)); g.lineTo(X(x0), Y(y0)); g.lineTo(X(x0), Y(y1 - h * 0.2)); g.fill();
      if (kind === 'curtain') {
        for (let i = 0; i < 2; i++) { const cx0 = i ? x1 - w * 0.42 : x0, cx1 = i ? x1 : x0 + w * 0.42;
          g.fillStyle = '#b9a688'; rectM(g, cx0, y0, cx1, y1);
          for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(60,45,30,0.3)'; rectM(g, cx0 + (cx1 - cx0) * k / 6, y0, cx0 + (cx1 - cx0) * k / 6 + 0.03, y1); } }
        m.fillStyle = '#00ff00'; rectM(m, x0, y0, x1, y1);
      }
      g.fillStyle = '#e4e2dc'; rectM(g, cx - 0.03, y0, cx + 0.03, y1); rectM(g, x0, y0 + h * 0.62, x1, y0 + h * 0.62 + 0.05);
    } else if (kind === 'broken') {
      g.fillStyle = '#050505'; rectM(g, x0, y0, x1, y1);
      g.fillStyle = 'rgba(70,85,95,0.75)';
      const shard = (ax, ay, pts) => { g.beginPath(); g.moveTo(X(ax), Y(ay)); pts.forEach(p => g.lineTo(X(p[0]), Y(p[1]))); g.fill(); };
      shard(x0, y1, [[x0 + w * R(0.2, 0.5), y1], [x0 + w * R(0.05, 0.2), y1 - h * R(0.2, 0.5)], [x0, y1 - h * R(0.3, 0.6)]]);
      shard(x1, y0, [[x1 - w * R(0.2, 0.5), y0], [x1 - w * R(0.05, 0.25), y0 + h * R(0.2, 0.4)], [x1, y0 + h * R(0.3, 0.6)]]);
      g.fillStyle = '#d8d6d0'; rectM(g, cx - 0.03, y0, cx + 0.03, y1);
    } else if (kind === 'boarded') {
      g.fillStyle = '#0b0b0b'; rectM(g, x0, y0, x1, y1);
      const ply = ['#9c8462', '#8a7556', '#a99372', '#7e6a4e'];
      g.fillStyle = ply[(rnd() * 4) | 0]; rectM(g, x0 - 0.05, y0 - 0.02, x1 + 0.05, y1 + 0.02);
      g.fillStyle = 'rgba(0,0,0,0.25)'; rectM(g, x0 - 0.05, y0 + h * 0.5 - 0.01, x1 + 0.05, y0 + h * 0.5 + 0.01);
      g.save(); g.translate(X(cx), Y(y0 + h / 2)); g.rotate(R(-0.6, -0.4)); g.fillStyle = '#6e5a40'; g.fillRect(-w * PX * 0.75, -0.06 * PX, w * PX * 1.5, 0.12 * PX); g.restore();
      for (let i = 0; i < 10; i++) { g.fillStyle = '#2b2b2b'; g.fillRect(X(R(x0, x1)), Y(R(y0, y1)), 2, 2); }
    } else if (kind === 'hole') {
      g.fillStyle = '#030303'; rectM(g, x0, y0, x1, y1);
      g.fillStyle = '#0d0b0a'; rectM(g, x0 - 0.12, y1, x1 + 0.12, y1 + 0.25);   // soot above
    }
  }
  function door(cx, w, h, kind) {
    const x0 = cx - w / 2, x1 = cx + w / 2;
    g.fillStyle = '#e4e2dc'; rectM(g, x0 - 0.08, 0.3, x1 + 0.08, 0.3 + h + 0.08);
    m.fillStyle = '#000'; rectM(m, x0 - 0.08, 0.3, x1 + 0.08, 0.3 + h + 0.08);
    if (kind === 'hole') { g.fillStyle = '#030303'; rectM(g, x0, 0.3, x1, 0.3 + h); return; }
    if (kind === 'boarded') { g.fillStyle = '#8f7a5a'; rectM(g, x0, 0.3, x1, 0.3 + h); g.fillStyle = '#6a573e'; for (let i = 0; i < 3; i++) rectM(g, x0 - 0.05, 0.6 + i * 0.6, x1 + 0.05, 0.75 + i * 0.6); return; }
    const dc = ['#5a2a22', '#2c3a44', '#3e4a2e', '#6b5a3a', '#7a6a58'][(rnd() * 5) | 0];
    g.fillStyle = dc; rectM(g, x0, 0.3, x1, 0.3 + h);
    g.fillStyle = 'rgba(0,0,0,0.25)'; rectM(g, x0 + 0.1, 0.5, x1 - 0.1, 0.3 + h * 0.45); rectM(g, x0 + 0.1, 0.3 + h * 0.55, x1 - 0.1, 0.3 + h - 0.15);
    g.fillStyle = '#c8b070'; g.fillRect(X(x1 - 0.12), Y(1.3), 4, 4);
    g.fillStyle = '#6f6d68'; rectM(g, x0 - 0.3, 0, x1 + 0.3, 0.3);   // step
  }
  function garage() { g.fillStyle = '#b8b5ae'; rectM(g, 0.1, 0.0, 2.4, 2.15); for (let y = 0.05; y < 2.15; y += 0.1) { g.fillStyle = 'rgba(0,0,0,0.18)'; rectM(g, 0.1, y, 2.4, y + 0.025); }
    m.fillStyle = '#ff0000'; rectM(m, 0.1, 0, 2.4, 2.15); g.fillStyle = 'rgba(40,30,20,0.4)'; rectM(g, 0.1, 0, 2.4, 0.5); }
  function slider(kind) { const x0 = 0.15, x1 = 2.35; g.fillStyle = '#9a9c9c'; rectM(g, x0 - 0.06, 0.25, x1 + 0.06, 2.3); m.fillStyle = '#000'; rectM(m, x0 - 0.06, 0.25, x1 + 0.06, 2.3);
    if (kind === 'broken') { g.fillStyle = '#040404'; rectM(g, x0, 0.3, x1, 2.25); g.fillStyle = 'rgba(70,85,95,0.6)'; g.beginPath(); g.moveTo(X(x1), Y(2.25)); g.lineTo(X(x1 - 0.5), Y(2.25)); g.lineTo(X(x1), Y(1.4)); g.fill(); }
    else { const gr = g.createLinearGradient(0, Y(2.25), 0, Y(0.3)); gr.addColorStop(0, '#3c464e'); gr.addColorStop(1, '#0c0f12'); g.fillStyle = gr; rectM(g, x0, 0.3, x1, 2.25); g.fillStyle = '#9a9c9c'; rectM(g, 1.22, 0.3, 1.28, 2.25); } }
  function graffiti(text, colour) { g.save(); g.translate(X(1.25), Y(1.35)); g.rotate(R(-0.12, 0.08)); g.font = `700 ${R(46, 60) | 0}px "Comic Sans MS","Segoe Print",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = colour; g.globalAlpha = 0.85; text.split('\n').forEach((l, i, a) => g.fillText(l, R(-4, 4), (i - (a.length - 1) / 2) * 58)); g.restore();
    g.globalAlpha = 1; for (let i = 0; i < 14; i++) { g.fillStyle = colour; g.fillRect(X(R(0.3, 2.2)), Y(R(0.6, 1.1)), 2, R(6, 22)); } }

  const families = [[0, () => weatherboard()], [8, () => brick()], [16, () => stucco()]];
  for (const [base, fill] of families) {
    clip(base + T.PLAIN, () => { fill(); });
    clip(base + T.WIN, () => { fill(); windowAt(1.25, 0.95, 1.3, 1.15, 'glass'); });
    clip(base + T.BROKEN, () => { fill(); windowAt(1.25, 0.95, 1.3, 1.15, 'broken'); });
    clip(base + T.BOARDED, () => { fill(); windowAt(1.25, 0.95, 1.3, 1.15, 'boarded'); });
    clip(base + T.DOOR, () => { fill(); door(1.25, 0.86, 2.0, 'door'); });
    clip(base + T.CURTAIN, () => { fill(); windowAt(1.25, 0.95, 1.3, 1.15, 'curtain'); });
    clip(base + T.GARAGE, () => { fill(); garage(); });
    clip(base + T.SLIDER, () => { fill(); slider(rnd() < 0.5 ? 'broken' : 'glass'); });
  }
  clip(T.CHAR, () => charred());
  clip(T.CHAR_WIN, () => { charred(); windowAt(1.25, 0.95, 1.3, 1.15, 'hole'); });
  clip(T.CHAR_DOOR, () => { charred(); door(1.25, 0.9, 2.0, 'hole'); });
  clip(T.SCORCHED, () => { weatherboard(true, 0.6); const gr = g.createLinearGradient(0, TS, 0, 0); gr.addColorStop(0, 'rgba(10,8,6,0.1)'); gr.addColorStop(0.55, 'rgba(10,8,6,0.75)'); gr.addColorStop(1, 'rgba(5,4,3,0.95)'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS); windowAt(1.25, 0.95, 1.3, 1.15, 'hole'); });
  clip(T.GRAFFITI_WB, () => { weatherboard(true, 0.5); windowAt(0.7, 1.0, 0.9, 1.05, 'boarded'); graffiti('DONT\nGO OUT\nAT NIGHT', '#8b1a14'); });
  clip(T.GRAFFITI_BR, () => { brick(); graffiti('KEEP\nOUT', '#e8e4d8'); });
  clip(T.STAINED, () => { weatherboard(true, 0.9); for (let i = 0; i < 7; i++) { const x = R(10, TS - 10); const s = g.createLinearGradient(0, R(30, 90), 0, TS); s.addColorStop(0, 'rgba(60,50,30,0.35)'); s.addColorStop(1, 'rgba(60,50,30,0)'); g.fillStyle = s; g.fillRect(x, R(30, 90), R(5, 14), TS); } });
  clip(T.BOARDED_DOOR, () => { weatherboard(true, 0.5); door(1.25, 0.9, 2.0, 'boarded'); });

  // per-pixel grain so painted surfaces aren't flat
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, n = (ih(x, y) - 0.5) * 14 + vn(x / 7, y / 7) * 8; d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n, 0, 255); }
  g.putImageData(id, 0, 0);

  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  return { color: mk(col, true), mask: mk(msk, false) };
}

// corrugated iron and concrete tiles (tile-able, tinted per house)
export function buildRoofTextures() {
  const mkT = (draw) => { const c = mkCanvas(256, 256), g = c.getContext('2d'); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const iron = mkT(g => {
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, '#a0a0a0'); gr.addColorStop(0.5, '#e6e6e6'); gr.addColorStop(1, '#a0a0a0'); g.fillStyle = gr; g.fillRect(x, 0, 16, 256); }
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(110,55,25,${0.08 + Math.random() * 0.25})`; g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 22, 3 + Math.random() * 12, 0, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 256, 3);   // sheet lap
  });
  const tiles = mkT(g => {
    g.fillStyle = '#bdbdbd'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) for (let x = (y / 32) % 2 * 16; x < 256 + 32; x += 32) {
      const k = 170 + Math.random() * 50 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x - 15, y + 2, 30, 28);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 15, y + 26, 30, 5);
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(40,60,20,${Math.random() * 0.2})`; g.fillRect(Math.random() * 256, Math.random() * 256, 10, 6); }  // lichen
  });
  return { iron, tiles };
}

/* ======================================================================
   Town atlas: 8x4 tiles, each tile one bay x one storey (3.5 m x 3.5 m)
   Same layout for colour and mask (R paint tint, G glass that can glow).
   ====================================================================== */
export const TT = {
  SHOP: 0, SHOP2: 1, SHOP_BROKEN: 2, SHOP_BOARDED: 3, SHUTTER: 4, ENTRY: 5, SHOP_BURNED: 6, BACK_DOOR: 7,
  SASH: 8, SASH_BROKEN: 9, SASH_BOARDED: 10, BRICK_WIN: 11, BRICK_BROKEN: 12, PARAPET: 13, PLASTER: 14, CHAR_UP: 15,
  RIBBON: 16, RIBBON_BROKEN: 17, GLASS: 18, GLASS_BROKEN: 19, CONCRETE: 20, CARPARK: 21, FLAT: 22, FLAT_BROKEN: 23,
  CHURCH_WIN: 24, STONE: 25, CLOCK: 26, LIT_WIN: 27, STONE_WIN: 28, IRON: 29, IRON_DOOR: 30, CHAR: 31,
};
export function buildTownAtlas() {
  const W = TS * ATLAS_COLS, H = TS * ATLAS_ROWS;
  const col = mkCanvas(W, H), g = col.getContext('2d');
  const msk = mkCanvas(W, H), m = msk.getContext('2d');
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  const rnd = mulberry32(99), R = (a, b) => a + (b - a) * rnd();
  const P = TS / 3.5;
  const X = (mx) => mx * P, Y = (my) => TS - my * P;
  const rectM = (ctx, x0, y0, x1, y1) => ctx.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1));
  const clip = (t, fn) => { const x = (t % ATLAS_COLS) * TS, y = Math.floor(t / ATLAS_COLS) * TS; g.save(); m.save(); g.beginPath(); g.rect(x, y, TS, TS); g.clip(); m.beginPath(); m.rect(x, y, TS, TS); m.clip(); g.translate(x, y); m.translate(x, y); fn(); g.restore(); m.restore(); };
  const grime = (k = 0.35) => { const gr = g.createLinearGradient(0, 0, 0, TS); gr.addColorStop(0, `rgba(30,26,20,${k * 0.5})`); gr.addColorStop(0.15, 'rgba(30,26,20,0)'); gr.addColorStop(0.8, 'rgba(30,26,20,0)'); gr.addColorStop(1, `rgba(30,26,20,${k})`); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 6; i++) { const x = R(0, TS); const s = g.createLinearGradient(0, R(0, 60), 0, TS); s.addColorStop(0, `rgba(45,40,30,${R(0.08, 0.2)})`); s.addColorStop(1, 'rgba(45,40,30,0)'); g.fillStyle = s; g.fillRect(x, R(0, 80), R(3, 10), TS); } };
  const plaster = (tint = true) => { g.fillStyle = '#d3cfc6'; g.fillRect(0, 0, TS, TS); for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.02, 0.07)})`; g.fillRect(R(0, TS), R(0, TS), R(1, 4), R(1, 4)); } if (tint) { m.fillStyle = '#f00'; m.fillRect(0, 0, TS, TS); } };
  const brickT = () => { g.fillStyle = '#7c6f66'; g.fillRect(0, 0, TS, TS); const bh = 0.076 * P, bw = 0.23 * P; for (let row = 0, y = TS; y > -bh; row++, y -= bh) for (let x = (row % 2) * -bw / 2; x < TS; x += bw) { const k = R(0.8, 1.15); g.fillStyle = `rgb(${(128 + R(-15, 15)) * k | 0},${(60 + R(-8, 8)) * k | 0},${(44 + R(-8, 8)) * k | 0})`; g.fillRect(x + 1, y - bh + 1, bw - 2, bh - 2); } };
  const concrete = () => { g.fillStyle = '#a9a7a1'; g.fillRect(0, 0, TS, TS); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${R(0.02, 0.06)})`; g.fillRect(R(0, TS), R(0, TS), R(1, 3), R(1, 3)); } g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, 0, TS, 2); g.fillRect(0, 0, 2, TS); };
  const stone = () => { g.fillStyle = '#9b958a'; g.fillRect(0, 0, TS, TS); for (let y = 0; y < TS; y += 22) for (let x = (y / 22 % 2) * 30; x < TS; x += 60) { const k = R(0.85, 1.1); g.fillStyle = `rgb(${160 * k | 0},${153 * k | 0},${140 * k | 0})`; g.fillRect(x + 2, y + 2, 56, 18); } };
  const charT = () => { g.fillStyle = '#161412'; g.fillRect(0, 0, TS, TS); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${R(30, 70)},${R(25, 55)},${R(20, 40)},${R(0.3, 0.8)})`; g.fillRect(R(0, TS), R(0, TS), R(10, 60), R(3, 10)); } };
  const glassPane = (x0, y0, x1, y1, broken = false, frame = '#3a3c3e') => {
    g.fillStyle = frame; rectM(g, x0 - 0.06, y0 - 0.06, x1 + 0.06, y1 + 0.06); m.fillStyle = '#000'; rectM(m, x0 - 0.06, y0 - 0.06, x1 + 0.06, y1 + 0.06);
    if (broken) { g.fillStyle = '#040404'; rectM(g, x0, y0, x1, y1); g.fillStyle = 'rgba(80,95,105,0.6)'; g.beginPath(); g.moveTo(X(x0), Y(y1)); g.lineTo(X(x0 + (x1 - x0) * R(0.2, 0.6)), Y(y1)); g.lineTo(X(x0), Y(y1 - (y1 - y0) * R(0.3, 0.7))); g.fill(); return; }
    const gr = g.createLinearGradient(0, Y(y1), 0, Y(y0)); gr.addColorStop(0, '#4a5660'); gr.addColorStop(0.45, '#20272d'); gr.addColorStop(1, '#0d1013'); g.fillStyle = gr; rectM(g, x0, y0, x1, y1);
    g.fillStyle = 'rgba(210,220,230,0.14)'; g.beginPath(); g.moveTo(X(x0 + (x1 - x0) * 0.1), Y(y1)); g.lineTo(X(x0 + (x1 - x0) * 0.4), Y(y1)); g.lineTo(X(x0 + (x1 - x0) * 0.05), Y(y0)); g.lineTo(X(x0), Y(y0)); g.fill();
  };
  const signBand = (name, bg) => { g.fillStyle = bg; rectM(g, 0, 2.9, 3.5, 3.5); g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = `700 ${0.36 * P | 0}px Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, X(1.75), Y(3.2)); g.fillStyle = 'rgba(30,25,20,0.35)'; rectM(g, 0, 2.9, 3.5, 3.0); };
  const shopfront = (name, bg, kind) => {
    plaster(); grime(0.3); signBand(name, bg);
    g.fillStyle = '#4a4440'; rectM(g, 0, 0, 3.5, 0.35);
    if (kind === 'glass') { glassPane(0.15, 0.4, 3.35, 2.75); g.fillStyle = 'rgba(160,140,110,0.25)'; rectM(g, 0.4, 0.4, 3.1, 0.9); }
    else if (kind === 'broken') { glassPane(0.15, 0.4, 3.35, 2.75, true); for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(60,55,50,${R(0.4, 0.9)})`; g.fillRect(X(R(0.2, 3.3)), Y(R(0.35, 0.8)), R(6, 22), R(3, 9)); } }
    else if (kind === 'boarded') { g.fillStyle = '#8f7b5c'; rectM(g, 0.1, 0.35, 3.4, 2.8); g.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 1; i < 3; i++) rectM(g, 0.1 + i * 1.1, 0.35, 0.12 + i * 1.1, 2.8);
      g.save(); g.translate(X(1.75), Y(1.6)); g.rotate(R(-0.1, 0.1)); g.font = `700 ${0.5 * P | 0}px "Comic Sans MS",Arial`; g.textAlign = 'center'; g.fillStyle = 'rgba(140,25,20,0.85)'; g.fillText(['NO ONE', 'LEFT', 'GONE', 'HELP US'][(rnd() * 4) | 0], 0, 0); g.restore(); }
    else if (kind === 'shutter') { g.fillStyle = '#8d8e8c'; rectM(g, 0.1, 0.35, 3.4, 2.8); for (let y = 0.4; y < 2.8; y += 0.09) { g.fillStyle = 'rgba(0,0,0,0.2)'; rectM(g, 0.1, y, 3.4, y + 0.02); } g.fillStyle = 'rgba(30,120,60,0.6)'; g.font = `700 ${0.45 * P | 0}px Arial`; g.fillText('&%$#', X(1.3), Y(1.4)); }
    else if (kind === 'entry') { glassPane(0.3, 0.35, 1.7, 2.7); glassPane(1.8, 0.35, 3.2, 2.7); g.fillStyle = '#b8b2a6'; rectM(g, 1.7, 0.35, 1.8, 2.7); }
    else if (kind === 'burned') { charT(); g.fillStyle = '#020202'; rectM(g, 0.2, 0.35, 3.3, 2.75); g.fillStyle = '#0b0908'; rectM(g, 0, 2.75, 3.5, 3.5); m.fillStyle = '#000'; m.fillRect(0, 0, TS, TS); }
  };
  clip(TT.SHOP, () => shopfront('DAIRY', '#2d5a3a', 'glass'));
  clip(TT.SHOP2, () => shopfront('CHEMIST', '#3a4c6a', 'glass'));
  clip(TT.SHOP_BROKEN, () => shopfront('BAKERY', '#7a3a24', 'broken'));
  clip(TT.SHOP_BOARDED, () => shopfront('HARDWARE', '#5a4a24', 'boarded'));
  clip(TT.SHUTTER, () => shopfront('TAKEAWAYS', '#8a2a1e', 'shutter'));
  clip(TT.ENTRY, () => shopfront('', '#3e3e3e', 'entry'));
  clip(TT.SHOP_BURNED, () => shopfront('', '#222', 'burned'));
  clip(TT.BACK_DOOR, () => { plaster(); grime(0.45); g.fillStyle = '#5a5146'; rectM(g, 1.3, 0.2, 2.2, 2.3); m.fillStyle = '#000'; rectM(m, 1.3, 0.2, 2.2, 2.3); g.fillStyle = '#3c3c3c'; rectM(g, 2.8, 0, 2.95, 3.5); });
  const sashPair = (kind, base) => { base(); grime(0.3); for (const cx of [0.95, 2.55]) { if (kind === 'boarded') { g.fillStyle = '#8a7656'; rectM(g, cx - 0.5, 1.0, cx + 0.5, 2.7); m.fillStyle = '#000'; rectM(m, cx - 0.5, 1.0, cx + 0.5, 2.7); continue; }
    g.fillStyle = '#e2ddd2'; rectM(g, cx - 0.55, 0.92, cx + 0.55, 2.78); m.fillStyle = '#000'; rectM(m, cx - 0.55, 0.92, cx + 0.55, 2.78);
    glassPane(cx - 0.45, 1.0, cx + 0.45, 2.7, kind === 'broken' && rnd() < 0.8, '#e2ddd2'); g.fillStyle = '#e2ddd2'; rectM(g, cx - 0.45, 1.82, cx + 0.45, 1.88); } };
  clip(TT.SASH, () => sashPair('glass', plaster));
  clip(TT.SASH_BROKEN, () => sashPair('broken', plaster));
  clip(TT.SASH_BOARDED, () => sashPair('boarded', plaster));
  clip(TT.BRICK_WIN, () => sashPair('glass', brickT));
  clip(TT.BRICK_BROKEN, () => sashPair('broken', brickT));
  clip(TT.PARAPET, () => { plaster(); grime(0.25); g.fillStyle = 'rgba(0,0,0,0.25)'; rectM(g, 0, 0.55, 3.5, 0.62); rectM(g, 0, 3.0, 3.5, 3.06); g.fillStyle = '#c9c3b6'; rectM(g, 0.6, 1.2, 2.9, 2.4); g.fillStyle = 'rgba(70,60,50,0.8)'; g.font = `700 ${0.45 * P | 0}px Georgia,serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(1905 + ((rnd() * 30) | 0)), X(1.75), Y(1.8)); });
  clip(TT.PLASTER, () => { plaster(); grime(0.35); });
  clip(TT.CHAR_UP, () => { charT(); g.fillStyle = '#020202'; for (const cx of [0.95, 2.55]) rectM(g, cx - 0.45, 1.0, cx + 0.45, 2.7); });
  clip(TT.RIBBON, () => { concrete(); grime(0.3); glassPane(0, 1.0, 3.5, 2.6); });
  clip(TT.RIBBON_BROKEN, () => { concrete(); grime(0.4); glassPane(0, 1.0, 1.75, 2.6, rnd() < 0.5); glassPane(1.75, 1.0, 3.5, 2.6, true); });
  const curtain = (broken) => { g.fillStyle = '#2a3036'; g.fillRect(0, 0, TS, TS); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const x0 = 0.05 + i * 1.75, y0 = 0.05 + j * 1.75; if (broken && rnd() < 0.45) { g.fillStyle = '#030303'; rectM(g, x0, y0, x0 + 1.65, y0 + 1.65); } else { const gr = g.createLinearGradient(0, Y(y0 + 1.65), X(1.7), Y(y0)); gr.addColorStop(0, '#5c6b78'); gr.addColorStop(1, '#1c242b'); g.fillStyle = gr; rectM(g, x0, y0, x0 + 1.65, y0 + 1.65); } } };
  clip(TT.GLASS, () => curtain(false));
  clip(TT.GLASS_BROKEN, () => curtain(true));
  clip(TT.CONCRETE, () => { concrete(); grime(0.5); });
  clip(TT.CARPARK, () => { concrete(); g.fillStyle = '#0b0b0c'; rectM(g, 0, 1.0, 3.5, 3.2); g.fillStyle = '#8a8a86'; rectM(g, 0, 1.0, 3.5, 1.15); if (rnd() < 2) { g.fillStyle = 'rgba(60,60,64,0.9)'; rectM(g, 0.6, 1.15, 2.6, 1.75); } });
  clip(TT.FLAT, () => { plaster(); grime(0.35); glassPane(0.6, 1.0, 2.9, 2.5); g.fillStyle = '#5c5c5a'; rectM(g, 0.3, 0.9, 3.2, 1.0); for (let x = 0.35; x < 3.2; x += 0.18) rectM(g, x, 0.3, x + 0.03, 0.95); rectM(g, 0.3, 0.3, 3.2, 0.36); });
  clip(TT.FLAT_BROKEN, () => { charT(); g.fillStyle = '#020202'; rectM(g, 0.6, 1.0, 2.9, 2.5); g.fillStyle = '#2a2826'; rectM(g, 0.3, 0.9, 1.8, 1.0); });
  clip(TT.CHURCH_WIN, () => { stone(); g.fillStyle = '#3a3530'; g.beginPath(); g.moveTo(X(1.05), Y(0.5)); g.lineTo(X(1.05), Y(2.4)); g.arc(X(1.75), Y(2.4), 0.7 * P, Math.PI, 0); g.lineTo(X(2.45), Y(0.5)); g.fill();
    const cs = ['#5a2a6a', '#2a4a7a', '#7a2a2a', '#3a6a3a', '#8a7a2a']; for (let i = 0; i < 40; i++) { g.fillStyle = cs[(rnd() * 5) | 0]; g.fillRect(X(R(1.1, 2.3)), Y(R(0.6, 2.9)), 7, 9); }
    m.fillStyle = '#0f0'; m.beginPath(); m.moveTo(X(1.05), Y(0.5)); m.lineTo(X(1.05), Y(2.4)); m.arc(X(1.75), Y(2.4), 0.7 * P, Math.PI, 0); m.lineTo(X(2.45), Y(0.5)); m.fill(); });
  clip(TT.STONE, () => { stone(); grime(0.3); });
  clip(TT.CLOCK, () => { stone(); g.fillStyle = '#e8e2d0'; g.beginPath(); g.arc(X(1.75), Y(1.8), 1.15 * P, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 4; g.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; g.fillStyle = '#222'; g.fillRect(X(1.75) + Math.sin(a) * 0.95 * P - 2, Y(1.8) - Math.cos(a) * 0.95 * P - 5, 4, 10); }
    g.lineWidth = 6; g.beginPath(); g.moveTo(X(1.75), Y(1.8)); g.lineTo(X(1.75) + 0.5 * P * Math.sin(5.6), Y(1.8) - 0.5 * P * Math.cos(5.6)); g.stroke(); g.lineWidth = 4; g.beginPath(); g.moveTo(X(1.75), Y(1.8)); g.lineTo(X(1.75) + 0.85 * P * Math.sin(2.1), Y(1.8) - 0.85 * P * Math.cos(2.1)); g.stroke(); });
  clip(TT.LIT_WIN, () => { plaster(); grime(0.35); for (const cx of [0.95, 2.55]) { g.fillStyle = '#e2ddd2'; rectM(g, cx - 0.55, 0.92, cx + 0.55, 2.78); m.fillStyle = '#000'; rectM(m, cx - 0.55, 0.92, cx + 0.55, 2.78); g.fillStyle = '#b39a78'; rectM(g, cx - 0.45, 1.0, cx + 0.45, 2.7); m.fillStyle = '#0f0'; rectM(m, cx - 0.45, 1.0, cx + 0.45, 2.7); } });
  clip(TT.STONE_WIN, () => { stone(); grime(0.3); glassPane(1.0, 0.9, 2.5, 2.8, rnd() < 0.5, '#6a645a'); });
  const iron = (door) => { g.fillStyle = '#8e9192'; g.fillRect(0, 0, TS, TS); for (let x = 0; x < TS; x += 10) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 3, TS); } for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(120,60,25,${R(0.1, 0.4)})`; g.fillRect(R(0, TS), R(0, TS), R(6, 30), R(10, 60)); } m.fillStyle = '#f00'; m.fillRect(0, 0, TS, TS);
    if (door) { g.fillStyle = '#6e6f6d'; rectM(g, 0.3, 0, 3.2, 3.0); for (let y = 0.05; y < 3; y += 0.1) { g.fillStyle = 'rgba(0,0,0,0.2)'; rectM(g, 0.3, y, 3.2, y + 0.025); } m.fillStyle = '#000'; rectM(m, 0.3, 0, 3.2, 3.0); } };
  clip(TT.IRON, () => iron(false));
  clip(TT.IRON_DOOR, () => iron(true));
  clip(TT.CHAR, () => charT());
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, n = (ih(x + 7, y) - 0.5) * 12 + vn(x / 9, y / 9) * 8; d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n, 0, 255); }
  g.putImageData(id, 0, 0);
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { color: mk(col, true), mask: mk(msk, false) };
}
