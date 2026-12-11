// ============================================================================
// High-Definition Road & Urban Paving PBR Textures (js/roadTextures.js)
// ES Module nativo — mapas procedurais 1024x1024 seamless (map SRGB,
// roughnessMap linear e bumpMap) para MAT_ASFALTO, MAT_CALCADA e MAT_CANTEIRO.
// ============================================================================

import * as THREE from 'three';

const ROAD_TEX_SIZE = 1024;
const INV_UINT32 = 1 / 4294967296;

export const SIDEWALK_SLAB_SIZE_M = 1.2;
export const SIDEWALK_SLABS_PER_TILE = 2;
export const SIDEWALK_TILE_SIZE_M = SIDEWALK_SLAB_SIZE_M * SIDEWALK_SLABS_PER_TILE; // 2.40 m
export const ASPHALT_TILE_SIZE_M = 2.2;
export const LOCAL_ASPHALT_TAG = 'MAT_ASFALTO_LOCAL';
export const MEDIAN_SOIL_TILE_SIZE_M = 1.6;
export const URBAN_PROMENADE_TILE_SIZE_M = 1.6; // 16x16 células de 10 cm -> tijolos 20 cm x 10 cm em espinha-de-peixe
export const RAIN_GARDEN_TILE_SIZE_M = 1.4;

function fastHash2D(ix, iy, seed = 0) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * INV_UINT32;
}

function periodicValueNoise(x, y, period, seed) {
  const gx = x * period;
  const gy = y * period;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const a = fastHash2D(ix0, iy0, seed);
  const b = fastHash2D(ix1, iy0, seed);
  const c = fastHash2D(ix0, iy1, seed);
  const d = fastHash2D(ix1, iy1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture) {
  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

function strokeWrappedPolyline(ctx, size, pts) {
  for (let ox = -1; ox <= 1; ox += 1) {
    for (let oy = -1; oy <= 1; oy += 1) {
      const dx = ox * size;
      const dy = oy * size;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i][0] + dx, pts[i][1] + dy);
      }
      ctx.stroke();
    }
  }
}

/**
 * MAT_ASFALTO / MAT_ASFALTO_LOCAL — 1024x1024 seamless dark mineral asphalt (#34363A),
 * roughnessMap ~0.88 and subtle asphaltic aggregate bumpMap.
 */
export function createAsphaltTextures(registerSharedTexture = (t) => t) {
  const size = ROAD_TEX_SIZE;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Precompute periodic trigonometric harmonics for seamless low-frequency bitumen mottle
  const invSize = 1 / size;
  const sin2X = new Float32Array(size);
  const cos2X = new Float32Array(size);
  const sin3X = new Float32Array(size);
  const cos3X = new Float32Array(size);
  for (let k = 0; k < size; k += 1) {
    const a = k * invSize * Math.PI * 2;
    sin2X[k] = Math.sin(a * 2);
    cos2X[k] = Math.cos(a * 2);
    sin3X[k] = Math.sin(a * 3);
    cos3X[k] = Math.cos(a * 3);
  }

  // Target base #34363A -> RGB (52, 54, 58), roughness ~0.88 (224/255)
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    const ny = y * invSize;
    const yHalf = y >> 1;
    const yQuarter = y >> 2;
    const s2y = sin2X[y];
    const c2y = cos2X[y];
    const c3y = cos3X[y];

    for (let x = 0; x < size; x += 1) {
      const idx = (rowOff + x) * 4;
      const nx = x * invSize;

      const patch =
        0.5 +
        0.22 * (sin2X[x] * c2y + cos2X[x] * s2y) +
        0.16 * (c3y - sin3X[x] * 0.65) +
        0.12 * (periodicValueNoise(nx, ny, 8, 11) - 0.5);

      const grainFine = fastHash2D(x, y, 17);
      const grainMed = fastHash2D(x >> 1, yHalf, 31);
      const grainCoarse = fastHash2D(x >> 2, yQuarter, 53);

      // Basalt + subtle quartz mineral aggregate & micro-pores
      const quartzFleck = grainFine > 0.925 ? (grainFine - 0.925) * 320 : 0;
      const darkPore = grainFine < 0.13 ? (0.13 - grainFine) * 115 : 0;
      const delta =
        (patch - 0.5) * 15 +
        (grainCoarse - 0.5) * 11 +
        (grainMed - 0.5) * 15 +
        (grainFine - 0.5) * 12 +
        quartzFleck -
        darkPore;

      cData[idx] = clampByte(52 + delta * 0.96);
      cData[idx + 1] = clampByte(54 + delta * 1.0);
      cData[idx + 2] = clampByte(58 + delta * 1.04);
      cData[idx + 3] = 255;

      const bump = clampByte(
        126 +
          (grainFine - 0.5) * 98 +
          (grainMed - 0.5) * 46 +
          (grainCoarse - 0.5) * 20 +
          quartzFleck * 0.42 -
          darkPore * 0.72
      );
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
      bData[idx + 3] = 255;

      // Roughness tightly centered around 0.88 (224/255)
      const rough = clampByte(
        224 + (0.5 - patch) * 14 + (grainFine - 0.5) * 18 - quartzFleck * 0.3 + darkPore * 0.18
      );
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rough;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle seamless hairline bitumen micro-cracks
  cCtx.strokeStyle = 'rgba(20, 22, 26, 0.22)';
  bCtx.strokeStyle = 'rgba(42, 42, 42, 0.36)';
  cCtx.lineWidth = 1.25;
  bCtx.lineWidth = 1.6;
  for (let k = 0; k < 6; k += 1) {
    let cx = fastHash2D(k, 3, 71) * size;
    let cy = fastHash2D(k, 9, 73) * size;
    const pts = [[cx, cy]];
    for (let s = 0; s < 10; s += 1) {
      cx += (fastHash2D(k * 13 + s, 5, 79) - 0.5) * 58;
      cy += (fastHash2D(k * 7 + s, 11, 83) - 0.5) * 58;
      pts.push([cx, cy]);
    }
    strokeWrappedPolyline(cCtx, size, pts);
    strokeWrappedPolyline(bCtx, size, pts);
  }

  return finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture);
}

/**
 * MAT_CALCADA — 1024x1024 seamless light architectural concrete (#D8D6CF) with
 * subtle 1.20 m x 1.20 m slab expansion joints (2x2 slabs = 2.40 m tile),
 * roughnessMap ~0.85 and fine concrete micro-relief bumpMap.
 */
export function createSidewalkTextures(registerSharedTexture = (t) => t) {
  const size = ROAD_TEX_SIZE;
  const slabsPerTile = SIDEWALK_SLABS_PER_TILE; // 2 slabs per axis -> 512px = 1.20 m
  const slabPx = size / slabsPerTile;

  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Precompute subtle per-slab tint/roughness biases (2x2 slabs)
  const slabTone = new Float32Array(slabsPerTile * slabsPerTile);
  const slabWarm = new Float32Array(slabsPerTile * slabsPerTile);
  for (let sy = 0; sy < slabsPerTile; sy += 1) {
    for (let sx = 0; sx < slabsPerTile; sx += 1) {
      const id = sy * slabsPerTile + sx;
      slabTone[id] = (fastHash2D(sx, sy, 101) - 0.5) * 7.5;
      slabWarm[id] = (fastHash2D(sx, sy, 109) - 0.5) * 3.5;
    }
  }

  // Target light concrete #D8D6CF -> RGB (216, 214, 207), roughness ~0.85 (217/255)
  const invSize = 1 / size;
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    const ny = y * invSize;
    const slabY = (y / slabPx) | 0;
    const ly = y - slabY * slabPx;
    const dY = Math.min(ly, slabPx - 1 - ly);
    const yHalf = y >> 1;

    for (let x = 0; x < size; x += 1) {
      const idx = (rowOff + x) * 4;
      const nx = x * invSize;
      const slabX = (x / slabPx) | 0;
      const lx = x - slabX * slabPx;
      const dX = Math.min(lx, slabPx - 1 - lx);
      const dEdge = Math.min(dX, dY);

      const slabId = slabY * slabsPerTile + slabX;

      // Subtle troweled concrete macro clouding + fine sand/cement mineral micro-relief
      const trowel = periodicValueNoise(nx, ny, 6, 127) - 0.5;
      const midVar = periodicValueNoise(nx, ny, 24, 137) - 0.5;
      const fineGrain = fastHash2D(x, y, 149) - 0.5;
      const medGrain = fastHash2D(x >> 1, yHalf, 163) - 0.5;
      const darkSpeck = fineGrain < -0.45 ? -9 : 0;
      const lightSpeck = fineGrain > 0.45 ? 5 : 0;

      // Subtle saw-cut expansion joint (junta de dilatação) at 1.20 m spacing
      const jointCore = 1.0 - smoothstep(1.2, 2.8, dEdge);
      const bevelMask = smoothstep(1.4, 6.2, dEdge);
      const bevelShade = 0.90 + 0.10 * bevelMask;
      const edgeHighlight = dEdge >= 3 && dEdge <= 6 ? 3.5 * (1.0 - (dEdge - 3) / 3) : 0;

      const microDelta =
        slabTone[slabId] +
        trowel * 11.0 +
        midVar * 6.5 +
        medGrain * 7.0 +
        fineGrain * 8.5 +
        darkSpeck +
        lightSpeck +
        edgeHighlight;

      // Blend concrete surface (#D8D6CF) with subtle recessed expansion joint (#A8A59C)
      const rSurf = (216 + microDelta + slabWarm[slabId]) * bevelShade;
      const gSurf = (214 + microDelta + slabWarm[slabId] * 0.5) * bevelShade;
      const bSurf = (207 + microDelta - slabWarm[slabId] * 0.4) * bevelShade;

      cData[idx] = clampByte(rSurf * (1 - jointCore) + 166 * jointCore);
      cData[idx + 1] = clampByte(gSurf * (1 - jointCore) + 163 * jointCore);
      cData[idx + 2] = clampByte(bSurf * (1 - jointCore) + 155 * jointCore);
      cData[idx + 3] = 255;

      // Micro-relief concrete bump + crisp recessed expansion joint
      const surfaceBump = 188 + trowel * 14 + midVar * 12 + medGrain * 18 + fineGrain * 26;
      const jointDrop = (1.0 - bevelMask) * 62 + jointCore * 82;
      const bump = clampByte(surfaceBump - jointDrop);
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
      bData[idx + 3] = 255;

      // Matte concrete roughness centered at ~0.85 (217/255), slightly rougher in joints (~0.94)
      const baseRough = 217 - trowel * 12 + midVar * 8 + fineGrain * 10;
      const rough = clampByte(baseRough + (240 - baseRough) * Math.max(jointCore, (1 - bevelMask) * 0.55));
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rough;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture);
}

/**
 * MAT_CANTEIRO — 1024x1024 seamless dark organic garden soil / humus base
 * beneath procedural median vegetation (#3B2D22..#4C3A2B, roughness ~0.92).
 */
export function createMedianSoilTextures(registerSharedTexture = (t) => t) {
  const size = ROAD_TEX_SIZE;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  const invSize = 1 / size;
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    const ny = y * invSize;
    const yHalf = y >> 1;
    const yQuarter = y >> 2;

    for (let x = 0; x < size; x += 1) {
      const idx = (rowOff + x) * 4;
      const nx = x * invSize;

      // Multi-octave organic humus & soil clumping
      const macroHumus = periodicValueNoise(nx, ny, 8, 211);
      const midClump = periodicValueNoise(nx, ny, 24, 223);
      const fineClump = periodicValueNoise(nx, ny, 64, 233);
      const crumbMed = fastHash2D(x >> 2, yQuarter, 241);
      const crumbFine = fastHash2D(x >> 1, yHalf, 251);
      const grit = fastHash2D(x, y, 263);

      // Rich dark humus (#3B2D22) with warmer organic peat/mulch flecks (#5C4532)
      const humusBlend = macroHumus * 0.5 + midClump * 0.32 + fineClump * 0.18;
      const mulchFleck = grit > 0.94 ? (grit - 0.94) * 260 : 0;
      const darkPocket = crumbMed < 0.18 ? (0.18 - crumbMed) * 70 : 0;

      const r = 54 + humusBlend * 22 + (crumbFine - 0.5) * 14 + mulchFleck * 1.15 - darkPocket;
      const g = 42 + humusBlend * 17 + (crumbFine - 0.5) * 11 + mulchFleck * 0.85 - darkPocket * 0.9;
      const b = 32 + humusBlend * 12 + (crumbFine - 0.5) * 9 + mulchFleck * 0.55 - darkPocket * 0.8;

      cData[idx] = clampByte(r);
      cData[idx + 1] = clampByte(g);
      cData[idx + 2] = clampByte(b);
      cData[idx + 3] = 255;

      const bump = clampByte(
        118 +
          (midClump - 0.5) * 62 +
          (fineClump - 0.5) * 48 +
          (crumbMed - 0.5) * 42 +
          (crumbFine - 0.5) * 34 +
          mulchFleck * 0.45 -
          darkPocket * 0.85
      );
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
      bData[idx + 3] = 255;

      // Matte fertile organic earth (roughness ~0.88..0.96, slightly damp in dark humus pockets)
      const rough = clampByte(236 - (1 - macroHumus) * 16 + (crumbFine - 0.5) * 14 - darkPocket * 0.25);
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rough;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture);
}

/**
 * MAT_PASSEIO_URBANO — 1024x1024 seamless permeable interlocking pavers
 * in 90° herringbone pattern (20 cm x 10 cm blocks, warm sand/concrete #C4B8A6),
 * dark permeable drainage joints, subtle per-block tone variation,
 * roughnessMap ~0.86 and chamfered mineral bumpMap.
 */
export function createUrbanPromenadeTextures(registerSharedTexture = (t) => t) {
  const size = ROAD_TEX_SIZE;
  const cells = 16; // 16 x 10 cm = 1.60 m (divisible by 4 -> exact seamless herringbone)
  const cellPx = size / cells; // 64 px per 10 cm unit -> 128 px x 64 px brick

  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Target warm sand/concrete #C4B8A6 -> RGB (196, 184, 166), roughness ~0.86 (219/255)
  const invSize = 1 / size;
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    const ny = y * invSize;
    const gy = (y / cellPx) | 0;
    const ly = y - gy * cellPx;
    const yHalf = y >> 1;

    for (let x = 0; x < size; x += 1) {
      const idx = (rowOff + x) * 4;
      const nx = x * invSize;
      const gx = (x / cellPx) | 0;
      const lx = x - gx * cellPx;

      // Exact seamless 2:1 herringbone bijection on Z^2 mod 4
      const mod4 = (gx - gy + 64) & 3;
      let bx;
      let by;
      let uPx;
      let vPx;
      let brickW;
      let brickH;
      if (mod4 === 0) {
        bx = gx;
        by = gy;
        uPx = lx;
        vPx = ly;
        brickW = cellPx * 2;
        brickH = cellPx;
      } else if (mod4 === 1) {
        bx = (gx - 1 + cells) % cells;
        by = gy;
        uPx = lx + cellPx;
        vPx = ly;
        brickW = cellPx * 2;
        brickH = cellPx;
      } else if (mod4 === 2) {
        bx = gx;
        by = (gy - 1 + cells) % cells;
        uPx = lx;
        vPx = ly + cellPx;
        brickW = cellPx;
        brickH = cellPx * 2;
      } else {
        bx = gx;
        by = gy;
        uPx = lx;
        vPx = ly;
        brickW = cellPx;
        brickH = cellPx * 2;
      }

      const dEdge = Math.min(uPx, brickW - 1 - uPx, vPx, brickH - 1 - vPx);

      // Per-paver architectural tonal & warmth variation
      const toneN = fastHash2D(bx, by, 307) - 0.5;
      const warmN = fastHash2D(bx, by, 317) - 0.5;
      const heightBias = (fastHash2D(bx, by, 331) - 0.5) * 14;

      const macroVar = periodicValueNoise(nx, ny, 8, 347) - 0.5;
      const porousFine = fastHash2D(x, y, 359) - 0.5;
      const porousMed = fastHash2D(x >> 1, yHalf, 373) - 0.5;
      const darkPore = porousFine < -0.42 ? -14 : 0;
      const lightGrit = porousFine > 0.44 ? 8 : 0;

      // Dark permeable drainage joints (wide recessed channel + chamfered paver bevel)
      const jointCore = 1.0 - smoothstep(1.8, 3.8, dEdge);
      const bevelMask = smoothstep(2.4, 7.2, dEdge);
      const bevelAO = 0.80 + 0.20 * bevelMask;

      const delta = toneN * 20 + macroVar * 10 + porousMed * 8 + porousFine * 10 + darkPore + lightGrit;
      const rBrick = (196 + delta + warmN * 9) * bevelAO;
      const gBrick = (184 + delta + warmN * 5) * bevelAO;
      const bBrick = (166 + delta - warmN * 5) * bevelAO;

      // Dark permeable basalt/sand drainage joint (#48433D + fine grit)
      const jointGrit = (porousFine + 0.5) * 26;
      const rJoint = 64 + jointGrit;
      const gJoint = 60 + jointGrit * 0.94;
      const bJoint = 54 + jointGrit * 0.88;

      cData[idx] = clampByte(rBrick * (1 - jointCore) + rJoint * jointCore);
      cData[idx + 1] = clampByte(gBrick * (1 - jointCore) + gJoint * jointCore);
      cData[idx + 2] = clampByte(bBrick * (1 - jointCore) + bJoint * jointCore);
      cData[idx + 3] = 255;

      // Chamfered block heightfield + porous stone micro-relief
      const surfaceBump = 194 + heightBias + porousMed * 16 + porousFine * 24 + darkPore * 0.8;
      const jointDrop = (1 - bevelMask) * 70 + jointCore * 94;
      const bump = clampByte(surfaceBump - jointDrop);
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
      bData[idx + 3] = 255;

      // Roughness ~0.86 (219/255) on permeable concrete block, ~0.95 in drainage joints
      const brickRough = 219 - toneN * 14 + porousMed * 10 + porousFine * 12;
      const rough = clampByte(brickRough + (244 - brickRough) * Math.max(jointCore, (1 - bevelMask) * 0.5));
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rough;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture);
}

/**
 * MAT_JARDIM_CHUVA — 1024x1024 seamless bioretention drainage substrate:
 * dark organic soil/humus base embedded with rounded drainage pebbles & gravel.
 */
export function createRainGardenSubstrateTextures(registerSharedTexture = (t) => t) {
  const size = ROAD_TEX_SIZE;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Pass 1: Dark organic humus & moist soil base
  const invSize = 1 / size;
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    const ny = y * invSize;
    const yHalf = y >> 1;
    const yQuarter = y >> 2;

    for (let x = 0; x < size; x += 1) {
      const idx = (rowOff + x) * 4;
      const nx = x * invSize;

      const macro = periodicValueNoise(nx, ny, 8, 401);
      const mid = periodicValueNoise(nx, ny, 24, 419);
      const crumb = fastHash2D(x >> 2, yQuarter, 431) - 0.5;
      const fine = fastHash2D(x >> 1, yHalf, 443) - 0.5;

      const blend = macro * 0.55 + mid * 0.45;
      cData[idx] = clampByte(48 + blend * 22 + crumb * 14 + fine * 10);
      cData[idx + 1] = clampByte(39 + blend * 17 + crumb * 12 + fine * 8);
      cData[idx + 2] = clampByte(31 + blend * 13 + crumb * 10 + fine * 7);
      cData[idx + 3] = 255;

      const bVal = clampByte(88 + (mid - 0.5) * 46 + crumb * 34 + fine * 22);
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bVal;
      bData[idx + 3] = 255;

      const rVal = clampByte(236 - (1 - macro) * 18 + fine * 12);
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rVal;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Pass 2: Seamless scattered drainage gravel & rounded bioretention river pebbles
  const stonePalette = [
    [126, 122, 114], // Seixo cinza quente
    [94, 93, 91],    // Brita granítica média
    [152, 145, 134], // Seixo areia claro
    [76, 78, 82],    // Basalto escuro
    [136, 124, 108], // Pedra ocre-bege
    [110, 106, 100], // Seixo neutro
  ];

  const drawWrappedStone = (px, py, rx, ry, rot, rgb, roughGray, bumpGray) => {
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oy = -1; oy <= 1; oy += 1) {
        const cx = px + ox * size;
        const cy = py + oy * size;
        if (cx + rx < -4 || cx - rx > size + 4 || cy + ry < -4 || cy - ry > size + 4) continue;

        // Soft dark soil contact AO ring
        cCtx.save();
        cCtx.translate(cx, cy);
        cCtx.rotate(rot);
        cCtx.fillStyle = 'rgba(22, 18, 14, 0.45)';
        cCtx.beginPath();
        cCtx.ellipse(1.2, 1.5, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2);
        cCtx.fill();

        const grad = cCtx.createRadialGradient(-rx * 0.25, -ry * 0.25, rx * 0.12, 0, 0, Math.max(rx, ry));
        grad.addColorStop(0, `rgb(${clampByte(rgb[0] * 1.15)}, ${clampByte(rgb[1] * 1.15)}, ${clampByte(rgb[2] * 1.14)})`);
        grad.addColorStop(0.75, `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
        grad.addColorStop(1, `rgb(${clampByte(rgb[0] * 0.72)}, ${clampByte(rgb[1] * 0.72)}, ${clampByte(rgb[2] * 0.72)})`);
        cCtx.fillStyle = grad;
        cCtx.beginPath();
        cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.restore();

        bCtx.save();
        bCtx.translate(cx, cy);
        bCtx.rotate(rot);
        const bGrad = bCtx.createRadialGradient(-rx * 0.15, -ry * 0.15, 0, 0, 0, Math.max(rx, ry));
        bGrad.addColorStop(0, `rgb(${bumpGray}, ${bumpGray}, ${bumpGray})`);
        bGrad.addColorStop(1, 'rgb(112, 112, 112)');
        bCtx.fillStyle = bGrad;
        bCtx.beginPath();
        bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();

        rCtx.save();
        rCtx.translate(cx, cy);
        rCtx.rotate(rot);
        rCtx.fillStyle = `rgb(${roughGray}, ${roughGray}, ${roughGray})`;
        rCtx.beginPath();
        rCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        rCtx.fill();
        rCtx.restore();
      }
    }
  };

  // Medium-to-fine crushed drainage gravel + rounded cobbles
  for (let i = 0; i < 1450; i += 1) {
    const px = fastHash2D(i, 1, 503) * size;
    const py = fastHash2D(i, 2, 509) * size;
    const isLarge = i < 320;
    const rx = isLarge ? 8 + fastHash2D(i, 3, 521) * 13 : 3.2 + fastHash2D(i, 3, 523) * 6.5;
    const ry = rx * (0.58 + fastHash2D(i, 4, 541) * 0.36);
    const rot = fastHash2D(i, 5, 547) * Math.PI;
    const pal = stonePalette[i % stonePalette.length];
    const shade = 0.86 + fastHash2D(i, 6, 557) * 0.28;
    const rgb = [clampByte(pal[0] * shade), clampByte(pal[1] * shade), clampByte(pal[2] * shade)];
    const roughGray = clampByte(168 + fastHash2D(i, 7, 563) * 44); // ~0.66..0.83 damp mineral pebbles
    const bumpGray = clampByte((isLarge ? 214 : 184) + fastHash2D(i, 8, 569) * 34);
    drawWrappedStone(px, py, rx, ry, rot, rgb, roughGray, bumpGray);
  }

  return finalizePbrTriple(colorCanvas, bumpCanvas, roughCanvas, registerSharedTexture);
}
