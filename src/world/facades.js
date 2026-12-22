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
