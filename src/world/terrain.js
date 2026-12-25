import * as THREE from 'three';
import { fbm, vn, ih, mkCanvas, tex, clamp, smooth, mix, genTex, mulberry32 } from '../core.js';
import { farScene } from '../atmosphere.js';

/* ======================================================================
   World terrain
   Compass: north = -z (mountains), south = +z (town), east = +x (lake),
   west = -x (forest ridge). The station sits at the origin, valley floor y=0.

   Two polar meshes centred on the station (the only viewpoint), so vertex
   density falls off with distance exactly as screen size does:
   - base: all directions, 120 m .. 22 km
   - mountains: a finer sector facing north for crisp ridgelines in binoculars
   Biomes (valley grass, bush, scrub, rock, snow) are worked out per pixel
   from height, slope and a baked region map (forest/lake/urban masks).
   ====================================================================== */

export const LAKE = { x: 2500, z: 350, r: 1150, y: -15 };
export const WORLD_HALF = 22000;

const ridged = (x, z, oct) => { let s = 0, a = 0.5, n = 0, w = 1; for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(vn(x, z)); v *= v; v *= w; w = clamp(v * 1.6, 0, 1); s += a * v; n += a; x *= 2.03; z *= 2.03; a *= 0.5; } return s / n; };
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));

// ---- height field ----------------------------------------------------
export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  const n = -z;                                   // distance north
  const w = smooth(170, 700, r);                  // flat pad around the station
  let h = (fbm(x * 0.0009 + 3.1, z * 0.0009, 4) * 15 + fbm(x * 0.004, z * 0.004 + 9, 3) * 3) * w;
  // the old highway corridor runs east-west through the station (flattens only the valley floor)
  const roadK = (1 - smooth(14, 70, Math.abs(z - 17))) * (1 - smooth(5000, 7000, Math.abs(x)));
  h *= 1 - 0.85 * roadK;

  // south: town plain stays fairly flat, low hills on the far horizon
  if (z > 600) h += 26 * smooth(900, 3300, z) * (1 - smooth(1600, 2700, Math.abs(x - 120)));
  if (z > 0) { h *= mix(1, 0.45, smooth(600, 1500, z)); h += smooth(6500, 11000, z) * (120 + 140 * (fbm(x * 0.0005, z * 0.0005, 4) * 0.5 + 0.5)); }

  // north: the suburbs sit on a gentle rise facing the station, so rows of houses
  // stack up in view instead of hiding behind each other
  if (n > 200) h += 34 * smooth(240, 2700, n) * (1 - smooth(2400, 3600, Math.abs(x)));
  // north: foothills, bush-clad front range, snowy main range
  if (n > 1200) {
    const fh = smooth(1600, 5200, n);
    h += fh * (40 + 190 * (fbm(x * 0.0007, z * 0.0007 + 4, 4) * 0.5 + 0.5)) * (0.6 + 0.4 * ridged(x * 0.0016, z * 0.0016, 4));
    const cF = 6900 + 700 * Math.sin(x * 0.00033 + 0.7) + 450 * fbm(x * 0.0003, 3.3, 3);
    const pF = gauss(n - cF, 1550);
    if (pF > 0.002) {
      const HF = 480 + 420 * (fbm(x * 0.00042, 7.1, 4) * 0.5 + 0.5);
      h += pF * HF * (0.45 + 0.55 * ridged(x * 0.00105, z * 0.00105 + 2, 6));
    }
    const wx = x + 1100 * fbm(x * 0.00025, z * 0.00025 + 5, 3);
    const cM = 11800 + 900 * Math.sin(x * 0.00021 + 2.0) + 500 * fbm(x * 0.0002, 9.9, 3);
    const pM = gauss(n - cM, 2500);
    if (pM > 0.002) {
      const HM = 1450 + 1000 * (fbm(x * 0.00038, 11.3, 4) * 0.5 + 0.5);
      let m = pM * HM * (0.3 + 0.7 * ridged(wx * 0.00078, z * 0.00078, 7));
      // a few named-feeling peaks
      m += 950 * gauss(Math.hypot(x + 2600, n - 12300), 1500) + 720 * gauss(Math.hypot(x - 4300, n - 11600), 1300) + 560 * gauss(Math.hypot(x + 8200, n - 11000), 1600) + 500 * gauss(Math.hypot(x - 9800, n - 12600), 1700);
      h += m;
    }
    // valleys between front and main ranges carry a little less height
    h -= 120 * gauss(n - (cF + cM) / 2, 900) * smooth(3000, 6000, n);
  }

  // west: forested ridge that closes the view along the highway
  if (x < -250) {
    const xR = -1250 + 260 * Math.sin(z * 0.0011) + 120 * fbm(z * 0.002, 1.7, 3);
    const along = smooth(-4200, -1500, z) * (1 - smooth(2500, 5200, z));
    const pr = gauss(x - xR, 640) * along;
    h += pr * (175 + 70 * fbm(z * 0.0012, 4.4, 3)) * (0.75 + 0.25 * ridged(x * 0.003, z * 0.003, 4));
    h += smooth(-1800, -5000, x) * (60 + 90 * (fbm(x * 0.0006, z * 0.0006 + 8, 4) * 0.5 + 0.5));
  }
  // east: basin with a lake, then low forested hills far beyond
  if (x > 300) {
    const d = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.35);
    h -= 34 * gauss(d, LAKE.r * 1.25) + 8 * gauss(d, LAKE.r * 2.4);
    h += smooth(5500, 9500, x) * (90 + 160 * (fbm(x * 0.0006, z * 0.0006 + 2, 4) * 0.5 + 0.5));
  }
  return h;
}

// ---- sightline corridors --------------------------------------------
// The player only looks out from the station roof (eye ~7.4 m), so nearby
// trees would wall off the horizon. Keep three corridors fairly clear:
// east down to the lake, north over the suburbs, south towards the town.
export function viewCorridor(x, z) {
  const r = Math.hypot(x, z); if (r < 150) return 1;
  const az = Math.atan2(x, -z);                       // 0 north, +PI/2 east
  const band = (c, w, r1) => (1 - smooth(w * 0.6, w, Math.abs(Math.atan2(Math.sin(az - c), Math.cos(az - c))))) * (1 - smooth(r1 * 0.8, r1, r));
  const k = Math.max(band(Math.PI / 2 + 0.05, 0.42, 1700) * 0.92, band(0, 0.75, 700) * 0.75, band(Math.PI, 0.55, 1300) * 0.7);
  return 1 - k;
}

// ---- region masks: forest density, lake, urban (0..1) -----------------
export function forestDensity(x, z) {
  const r = Math.hypot(x, z), n = -z;
  // scattered regrowth, gathered into groves and gully bush with open paddock between
  const regrow = smooth(0.25, 0.6, fbm(x * 0.0012 + 7, z * 0.0012, 4) * 0.5 + 0.5);
  const grove = smooth(0.44, 0.6, fbm(x * 0.0021 + 3.1, z * 0.0021 - 5.3, 3) * 0.5 + 0.5);
  let f = 0.05 + regrow * (0.12 + 0.62 * grove);
  f = Math.max(f, smooth(-450, -900, x) * 0.95);                                         // west ridge forest
  if (x > 300) { const d = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.35); f = Math.max(f, smooth(700, 1500, x) * 0.85 * smooth(LAKE.r * 0.95, LAKE.r * 1.12, d) * smooth(LAKE.x - 700, LAKE.x + 300, x + Math.abs(z - LAKE.z) * 0.6)); }
  f = Math.max(f, smooth(2800, 5200, n) * 0.9 * mix(0.25 + 0.75 * grove, 1, smooth(4300, 5600, n)));   // foothills (patchy) & front range bush
  // suburbs (north, 0.3-3.5 km) and town (south, 1.2-4 km) are mostly cleared land
  const sub = smooth(250, 450, n) * (1 - smooth(3200, 4200, n)) * (1 - smooth(2200, 3400, Math.abs(x)));
  const town = smooth(900, 1400, z) * (1 - smooth(3800, 4800, z)) * (1 - smooth(1800, 2800, Math.abs(x)));
  f *= 1 - 0.92 * Math.max(sub, town);
  f *= smooth(110, 200, r);
  f *= viewCorridor(x, z);
  return clamp(f, 0, 1);
}
export function urbanMask(x, z) {
  const n = -z;
  const sub = smooth(250, 450, n) * (1 - smooth(3200, 4200, n)) * (1 - smooth(2200, 3400, Math.abs(x)));
  const town = smooth(900, 1400, z) * (1 - smooth(3800, 4800, z)) * (1 - smooth(1800, 2800, Math.abs(x)));
  return Math.max(sub, town);
}

let regionTex = null;
function buildRegionMap() {
  const N = 512, c = mkCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N * 2 * WORLD_HALF - WORLD_HALF, z = (j + 0.5) / N * 2 * WORLD_HALF - WORLD_HALF;
    const k = (j * N + i) * 4;
    d[k] = forestDensity(x, z) * 255;
    const ld = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.35); d[k + 1] = smooth(LAKE.r * 1.3, LAKE.r * 0.9, ld) * 255;
    d[k + 2] = urbanMask(x, z) * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  return t;
}

// ---- detail textures ------------------------------------------------
function canopyTexture() {
  // bush canopy seen from afar: rounded crowns with dark gaps (R) + tonal variety (G)
  const N = 512, c = mkCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  const cells = 22;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * cells, v = y / N * cells; let f1 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = Math.floor(u) + i, cy = Math.floor(v) + j, wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
      const px = cx + ih(wx, wy), py = cy + ih(wy + 77, wx + 13); const dd = Math.hypot(px - u, py - v) / (0.55 + 0.5 * ih(wx + 5, wy + 9));
      if (dd < f1) { f1 = dd; id = ih(wx * 3 + 1, wy * 7 + 2); }
    }
    const crown = clamp(1 - f1 * f1, 0, 1);
    const lit = clamp(crown + (fbm(x / N * 40, y / N * 40, 3, 40, 40)) * 0.25, 0, 1);
    const k = (y * N + x) * 4; d[k] = lit * 255; d[k + 1] = id * 255; d[k + 2] = (fbm(x / N * 6, y / N * 6, 4, 6, 6) * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = tex(c, { srgb: false }); t.anisotropy = 8; return t;
}
function noiseTexture() {
  const N = 256, c = mkCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4;
    d[k] = (fbm(x / N * 4, y / N * 4, 5, 4, 4) * 0.5 + 0.5) * 255;
    d[k + 1] = (fbm(x / N * 16 + 3, y / N * 16, 4, 16, 16) * 0.5 + 0.5) * 255;
    d[k + 2] = (1 - Math.abs(fbm(x / N * 8 + 9, y / N * 8, 4, 8, 8))) * 255; // ridgy streaks for rock
    d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = tex(c, { srgb: false }); t.anisotropy = 8; return t;
}

// ---- material ---------------------------------------------------------
export const terrainU = { tCanopy: { value: null }, tNoise: { value: null }, tRegion: { value: null }, tPaddock: { value: null }, uSnow: { value: 1750 }, uTree: { value: 1250 }, uWorld: { value: WORLD_HALF } };
export function terrainMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, terrainU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;attribute float aCav;varying float vCav;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);vCav=aCav;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP;varying vec3 vWN;varying float vCav;uniform sampler2D tCanopy,tNoise,tRegion,tPaddock;uniform float uSnow,uTree,uWorld;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 wp=vWP.xz; float y=vWP.y; vec3 N=normalize(vWN); float steep=1.0-N.y;
        vec4 reg=texture2D(tRegion,(wp+uWorld)/(2.0*uWorld));
        vec4 nA=texture2D(tNoise,wp/1400.0), nB=texture2D(tNoise,wp/160.0), nC=texture2D(tNoise,wp/27.0);
        // canopy: top-down on flat ground; on slopes a cylindrical projection around the station
        // (the only viewpoint) so crowns stay round on screen however foreshortened the slope is.
        // Sampled only where there is forest (with explicit gradients, so skipping is safe).
        float rr=length(wp);vec2 cyl=vec2(atan(wp.x,-wp.y)*rr,y*1.15);
        vec2 dwx=dFdx(wp),dwy=dFdy(wp),dcx=dFdx(cyl),dcy=dFdy(cyl);
        float face=smoothstep(0.025,0.12,length(N.xz));
        float jitter=(nB.r-0.5)*160.0+(nC.g-0.5)*40.0;
        // biome weights
        float snow=smoothstep(uSnow-80.0,uSnow+120.0,y+jitter*1.6-steep*520.0);
        float rock=clamp(smoothstep(0.42,0.75,steep+(nB.g-0.5)*0.25)+smoothstep(uTree+150.0,uTree+600.0,y+jitter),0.0,1.0)*(1.0-snow);
        float forestLine=1.0-smoothstep(uTree-120.0,uTree+120.0,y+jitter);
        float forest=clamp(reg.r*1.25+(nA.r-0.55)*0.6,0.0,1.0);forest=smoothstep(0.35,0.65,forest)*forestLine*(1.0-rock)*(1.0-snow);
        float scrub=(1.0-forestLine)*(1.0-rock)*(1.0-snow);
        float grass=clamp(1.0-forest-scrub-rock-snow,0.0,1.0);
        vec3 col=vec3(0.0);
        if(forest>0.002){
          vec4 cp=vec4(0.0),cp2=vec4(0.0);
          if(face<0.999){cp+=textureGrad(tCanopy,wp/70.0,dwx/70.0,dwy/70.0)*(1.0-face);cp2+=textureGrad(tCanopy,wp/23.0+0.37,dwx/23.0,dwy/23.0)*(1.0-face);}
          if(face>0.001){cp+=textureGrad(tCanopy,cyl/120.0,dcx/120.0,dcy/120.0)*face;cp2+=textureGrad(tCanopy,cyl/41.0+0.37,dcx/41.0,dcy/41.0)*face;}
          float crown=cp.r*0.7+cp2.r*0.3;
          vec3 cForest=mix(vec3(0.020,0.032,0.016),vec3(0.075,0.105,0.045),crown);
          cForest*=mix(0.75,1.25,cp.g)*(0.85+0.3*nA.g);
          cForest=mix(cForest,cForest*vec3(1.25,1.05,0.7),smoothstep(0.6,0.9,cp.g)*0.6); // some yellower crowns
          col+=cForest*forest;
        }
        vec3 cGrass=mix(vec3(0.065,0.1,0.032),vec3(0.125,0.165,0.058),nC.g)*(0.8+0.4*nA.r);
        cGrass=mix(cGrass,cGrass*vec3(0.75,0.8,0.7),reg.b*0.6);
        // farmland patchwork near the station: each paddock (grid shared with fields.js) gets its
        // own character - lush, dry, rank - with rougher, darker grass along the fence lines
        {
          vec2 pc=(wp-vec2(${PADDOCK.x0.toFixed(1)},${PADDOCK.z0.toFixed(1)}))/vec2(${PADDOCK.dx.toFixed(1)},${PADDOCK.dz.toFixed(1)});
          vec2 cell=floor(pc),fr=fract(pc);
          // paddock type from the table built in JS (paddockType): 0-3 grass, 4 maize, 5 wheat, 6 kale, 7 ploughed
          float pt=floor(texelFetch(tPaddock,ivec2(clamp(cell+16.0,vec2(0.0),vec2(31.0))),0).r*255.0+0.5);
          float edge=min(min(fr.x,1.0-fr.x)*${PADDOCK.dx.toFixed(1)},min(fr.y,1.0-fr.y)*${PADDOCK.dz.toFixed(1)});
          float near=(1.0-smoothstep(1200.0,1700.0,rr))*(1.0-reg.b);
          // crop rows run along x; they fade to an even tone where they'd be finer than a pixel
          float rowc=wp.y/0.85,fw=fwidth(rowc),sr=abs(fract(rowc)-0.5)*2.0;
          float stripe=mix(smoothstep(0.15,0.85,sr),0.5,clamp(fw*1.5,0.0,1.0));
          vec3 cP;
          if(pt<3.5){
            vec3 tintP=pt<0.5?vec3(0.95,1.06,0.9):pt<1.5?vec3(1.14,1.06,0.82):pt<2.5?vec3(0.85,0.9,0.8):vec3(1.03,1.0,0.9);
            tintP=mix(vec3(1.0),tintP,0.6+0.4*nB.g);   // and not uniform within a paddock
            cP=cGrass*tintP*mix(0.72,1.0,smoothstep(1.5,6.0,edge));
          } else {
            vec3 crop;
            if(pt<4.5) crop=mix(vec3(0.028,0.05,0.018),vec3(0.065,0.1,0.032),stripe)*(0.8+0.4*nB.g);                         // maize
            else if(pt<5.5) crop=mix(vec3(0.19,0.15,0.06),vec3(0.26,0.21,0.085),0.5*stripe+0.5*nC.g)*mix(0.72,1.0,smoothstep(0.32,0.5,nB.r));   // wheat, lodged patches darker
            else if(pt<6.5) crop=mix(vec3(0.045,0.032,0.02),vec3(0.055,0.09,0.075),smoothstep(0.25,0.75,stripe))*(0.85+0.3*nA.g);   // kale rows on bare soil
            else crop=mix(vec3(0.045,0.032,0.02),vec3(0.08,0.058,0.038),stripe)*(0.85+0.3*nC.r);                                 // ploughed furrows
            cP=mix(cGrass*0.8,crop,smoothstep(2.5,5.5,edge));      // a grassy headland round the edge
          }
          cGrass=mix(cGrass,cP,near);
          // close in: rank, mottled pasture that blends into the station's own ground (< 160 m)
          if(rr<1500.0){ float m=texture2D(tNoise,wp/8.5+0.3).g; cGrass*=mix(1.0,mix(0.72,1.18,m),near); }
          float closeIn=1.0-smoothstep(150.0,380.0,rr);
          cGrass=mix(cGrass,vec3(0.07,0.11,0.034)*(0.75+0.5*nC.r),closeIn*(pt<3.5?0.6:0.2));
        }
        vec3 cScrub=mix(vec3(0.16,0.14,0.08),vec3(0.24,0.21,0.12),nC.r)*(0.85+0.3*nB.r);
        col+=cGrass*grass+cScrub*scrub;
        if(rock>0.002){
          vec2 sp=vec2(wp.x/90.0,y/35.0);
          float st=textureGrad(tNoise,sp,vec2(dwx.x/90.0,dFdx(y)/35.0),vec2(dwy.x/90.0,dFdy(y)/35.0)).b;
          col+=mix(vec3(0.09,0.085,0.08),vec3(0.24,0.23,0.215),st*0.7+nC.g*0.3)*rock;
        }
        col+=vec3(0.82,0.86,0.92)*(0.88+0.12*nC.r)*snow;
        col=mix(col,vec3(0.07,0.06,0.045),reg.g*smoothstep(-6.0,-15.0,y));
        float cav=vCav;col*=mix(0.5,1.15,smoothstep(0.15,0.75,cav));
        diffuseColor.rgb=col;
      }`);
  };
  m.customProgramCacheKey = () => 'terrain';
  return m;
}

// ---- polar mesh builder ------------------------------------------------
// azimuth a: 0 = north (-z), increasing clockwise towards east (+x)
const P = (a, r, out) => { out[0] = Math.sin(a) * r; out[1] = -Math.cos(a) * r; return out; };
function buildPolar({ a0, a1, cols, r0, r1, rows, chunks, bands = 4, mat, drop = null, skirt = 0, polygonOffset = false }) {
  const W = cols + 1, Hh = rows + 1;
  const pos = new Float32Array(W * Hh * 3), nor = new Float32Array(W * Hh * 3);
  const xz = [0, 0];
  const k = Math.log(r1 / r0);
  for (let j = 0; j < Hh; j++) {
    const r = r0 * Math.exp(k * j / rows);
    for (let i = 0; i < W; i++) {
      const a = a0 + (a1 - a0) * i / cols; P(a, r, xz);
      let y = heightAt(xz[0], xz[1]);
      if (drop && drop(a, r)) y -= 90;
      if (skirt && (i === 0 || i === W - 1 || j === 0)) y -= skirt;
      const o = (j * W + i) * 3; pos[o] = xz[0]; pos[o + 1] = y; pos[o + 2] = xz[1];
    }
  }
  // normals from grid neighbours
  const v = (i, j) => (clamp(j, 0, Hh - 1) * W + clamp(i, 0, W - 1)) * 3;
  // cavity: height relative to the average of neighbours two cells away, scaled by local spacing
  const cav = new Float32Array(W * Hh);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const o = v(i, j), a = v(i - 2, j), b = v(i + 2, j), c = v(i, j - 2), d = v(i, j + 2);
    const avg = (pos[a + 1] + pos[b + 1] + pos[c + 1] + pos[d + 1]) / 4;
    const sp = Math.max(4, Math.hypot(pos[b] - pos[a], pos[b + 2] - pos[a + 2]) * 0.5 + Math.hypot(pos[d] - pos[c], pos[d + 2] - pos[c + 2]) * 0.5);
    cav[j * W + i] = clamp(0.5 + (pos[o + 1] - avg) / sp * 1.8, 0, 1);
  }
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const a = v(i - 1, j), b = v(i + 1, j), c = v(i, j - 1), d = v(i, j + 1);
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[d] - pos[c], wy = pos[d + 1] - pos[c + 1], wz = pos[d + 2] - pos[c + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1, o = v(i, j); nor[o] = nx / l; nor[o + 1] = ny / l; nor[o + 2] = nz / l;
  }
  const meshes = [];
  const per = Math.ceil(cols / chunks), perR = Math.ceil(rows / bands);
  for (let c = 0; c < chunks; c++) for (let bnd = 0; bnd < bands; bnd++) {
    const i0 = c * per, i1 = Math.min(cols, i0 + per); if (i1 <= i0) continue;
    const j0 = bnd * perR, j1 = Math.min(rows, j0 + perR); if (j1 <= j0) continue;
    const cw = i1 - i0 + 1, ch = j1 - j0 + 1;
    const p = new Float32Array(cw * ch * 3), nn = new Float32Array(cw * ch * 3), cv = new Float32Array(cw * ch);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const s = (j * W + i) * 3, t = ((j - j0) * cw + (i - i0)) * 3;
      p[t] = pos[s]; p[t + 1] = pos[s + 1]; p[t + 2] = pos[s + 2]; nn[t] = nor[s]; nn[t + 1] = nor[s + 1]; nn[t + 2] = nor[s + 2];
      cv[(j - j0) * cw + (i - i0)] = cav[j * W + i];
    }
    const idx = [];
    for (let j = 0; j < ch - 1; j++) for (let i = 0; i < cw - 1; i++) {
      const q = j * cw + i; idx.push(q, q + 1, q + cw, q + 1, q + cw + 1, q + cw);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('aCav', new THREE.BufferAttribute(cv, 1));
    g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    if (polygonOffset) m.renderOrder = 1;
    meshes.push(m);
  }
  meshes.grid = { pos, W, Hh, a0, a1, r0, r1 };
  return meshes;
}

// ---- height of the ground as DRAWN ------------------------------------
// The far terrain is a coarse polar mesh (cells 40-200 m across at 3-9 km), so on humps
// and ridges the drawn surface sits well below heightAt(). Anything standing on the
// far terrain (trees, houses, poles) must use groundAt() or it floats.
let GRIDS = null;
function gridHeight(g, x, z) {
  const W = g.W, Hh = g.Hh, cols = W - 1, rows = Hh - 1;
  const r = Math.hypot(x, z); if (r < g.r0 || r >= g.r1) return null;
  let a = Math.atan2(x, -z);
  if (g.a1 - g.a0 > 6.2) { if (a < g.a0) a += Math.PI * 2; } else if (a < g.a0 || a > g.a1) return null;
  const fi = (a - g.a0) / (g.a1 - g.a0) * cols, fj = Math.log(r / g.r0) / Math.log(g.r1 / g.r0) * rows;
  const i = Math.min(cols - 1, Math.floor(fi)), j = Math.min(rows - 1, Math.floor(fj)), u = fi - i, v = fj - j;
  const Y = (ii, jj) => g.pos[(jj * W + ii) * 3 + 1];
  // same split as the index buffer: (q, q+1, q+W) and (q+1, q+W+1, q+W)
  if (u + v <= 1) return Y(i, j) + (Y(i + 1, j) - Y(i, j)) * u + (Y(i, j + 1) - Y(i, j)) * v;
  return Y(i + 1, j + 1) + (Y(i, j + 1) - Y(i + 1, j + 1)) * (1 - u) + (Y(i + 1, j) - Y(i + 1, j + 1)) * (1 - v);
}
// inner edge of the fine mountain grid is a lowered skirt: trust it only a few cells in
function fineInside(g, x, z) { const a = Math.atan2(x, -z), r = Math.hypot(x, z); return r > g.r0 * 1.06 && a > g.a0 + 0.006 && a < g.a1 - 0.006; }
export function groundAt(x, z) {
  if (!GRIDS || x * x + z * z < 160 * 160) return heightAt(x, z);
  const b = gridHeight(GRIDS.base, x, z);
  const f = fineInside(GRIDS.fine, x, z) ? gridHeight(GRIDS.fine, x, z) : null;
  if (b === null && f === null) return heightAt(x, z);
  return Math.max(b ?? -1e9, f ?? -1e9);
}
// lowest drawn ground across a cut-out of half-width w facing the station
export function groundUnder(x, z, w) {
  const r = Math.hypot(x, z) || 1, tx = -z / r * w, tz = x / r * w;
  return Math.min(groundAt(x, z), groundAt(x + tx, z + tz), groundAt(x - tx, z - tz));
}

// farm paddock grid near the station (shared by the terrain shader and fields.js);
// the highway (z = 17) is one of the grid lines
export const PADDOCK = { x0: 35, z0: 17, dx: 170, dz: 150 };
// open ground kept clear of regrowth trees: the tower, farm buildings and yards, the car yard
export const CLEARINGS = [[-72, -36, -28, 6], [140, 130, 300, 245], [-290, 190, -180, 285], [190, -60, 330, 15], [270, -190, 340, -130]];
export const inClearing = (x, z) => CLEARINGS.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);

// what each paddock is: grass of some kind, or a crop. One table, used by the terrain
// shader (as a 32x32 texture) and by fields.js / flanks.js / rural.js, so they always agree.
export const PT = { LUSH: 0, DRY: 1, RANK: 2, ROUGH: 3, MAIZE: 4, WHEAT: 5, KALE: 6, PLOUGH: 7 };
const PN = 32; let ptable = null;
export const paddockCell = (x, z) => [Math.floor((x - PADDOCK.x0) / PADDOCK.dx), Math.floor((z - PADDOCK.z0) / PADDOCK.dz)];
function buildPaddockTable() {
  const r = mulberry32(1777); ptable = new Uint8Array(PN * PN);
  for (let j = -16; j < 16; j++) for (let i = -16; i < 16; i++) {
    const cx = PADDOCK.x0 + (i + 0.5) * PADDOCK.dx, cz = PADDOCK.z0 + (j + 0.5) * PADDOCK.dz, rr = Math.hypot(cx, cz);
    const q = r(), q2 = r(), q3 = r();
    const ok = rr > 230 && rr < 1700 && urbanMask(cx, cz) < 0.15 && forestDensity(cx, cz) < 0.45 && Math.hypot(cx - LAKE.x, cz - LAKE.z) > LAKE.r + 200 && !inClearing(cx, cz);
    let t = q < 0.35 ? PT.LUSH : q < 0.6 ? PT.DRY : q < 0.85 ? PT.RANK : PT.ROUGH;
    if (ok && q2 < 0.42) {
      t = q3 < 0.3 ? PT.MAIZE : q3 < 0.58 ? PT.WHEAT : q3 < 0.75 ? PT.KALE : PT.PLOUGH;
      if (t === PT.MAIZE && rr < 500 && Math.abs(Math.atan2(cx, -cz)) < 0.6) t = PT.WHEAT;   // tall maize would wall off the view north
    }
    ptable[(j + 16) * PN + (i + 16)] = t;
  }
}
export function paddockType(i, j) { if (!ptable) buildPaddockTable(); return i < -16 || i > 15 || j < -16 || j > 15 ? PT.LUSH : ptable[(j + 16) * PN + (i + 16)]; }
export const paddockAt = (x, z) => { const [i, j] = paddockCell(x, z); return paddockType(i, j); };
export const isCrop = (x, z) => paddockAt(x, z) >= PT.MAIZE;
function paddockTexture() { paddockType(0, 0); const t = new THREE.DataTexture(ptable, PN, PN, THREE.RedFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; }

export const MTN = { a0: THREE.MathUtils.degToRad(-82), a1: THREE.MathUtils.degToRad(82), r0: 3300 };
export let terrainMeshes = [];
export function buildTerrain() {
  terrainU.tCanopy.value = canopyTexture();
  terrainU.tNoise.value = noiseTexture();
  terrainU.tRegion.value = regionTex = buildRegionMap();
  terrainU.tPaddock.value = paddockTexture();
  const mat = terrainMaterial();
  const matFine = terrainMaterial(); matFine.polygonOffset = true; matFine.polygonOffsetFactor = -1; matFine.polygonOffsetUnits = -6;
  const inMtn = (a, r) => r > MTN.r0 + 250 && a > MTN.a0 + 0.02 && a < MTN.a1 - 0.02;
  const base = buildPolar({ a0: -Math.PI, a1: Math.PI, cols: 480, r0: 60, r1: WORLD_HALF, rows: 270, chunks: 24, bands: 4, mat,
    drop: (a, r) => inMtn(a, r) });
  const fine = buildPolar({ a0: MTN.a0, a1: MTN.a1, cols: 660, r0: MTN.r0, r1: WORLD_HALF, rows: 260, chunks: 16, bands: 3, mat: matFine, skirt: 30, polygonOffset: true });
  terrainMeshes = [...base, ...fine];
  terrainMeshes.fineGrid = fine.grid;
  terrainMeshes.forEach(m => { m.receiveShadow = false; m.castShadow = false; farScene.add(m); });
  GRIDS = { base: base.grid, fine: fine.grid };

  return terrainMeshes;
}

// test helper
if (typeof window !== 'undefined') window.__terrain = { heightAt, groundAt, forestDensity, urbanMask, viewCorridor, paddockType, PADDOCK };
