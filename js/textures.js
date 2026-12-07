// ============================================================================
// Procedural Canvas Textures Facade & Architectural Maps (js/textures.js)
// Backdrop, rocks, geological soil cut, asphalt, sidewalk & shared bundle.
// ============================================================================

import * as THREE from 'three';
import {
  seededNoise2D,
  hash21JS,
  valueNoise2DJS,
  organicNoise2D,
  createBarkTextures,
  createLightBarkTextures,
  createTerrainTextures,
  createSmokePuffTexture,
  createFoliageClusterTexture,
  createPineFrondTexture,
  createPathTextures,
} from './organicTextures.js';

export {
  seededNoise2D,
  hash21JS,
  valueNoise2DJS,
  organicNoise2D,
  createBarkTextures,
  createLightBarkTextures,
  createTerrainTextures,
  createSmokePuffTexture,
  createFoliageClusterTexture,
  createPineFrondTexture,
  createPathTextures,
};

export const MAX_TREE_SOIL_BASES = 128;

export function createStudioBackdrop(registerSharedTexture = (t) => t) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = registerSharedTexture(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastPaletteKey = '';

  function update(topHex, midHex, bottomHex, glowRgba, vignetteRgba) {
    const key = `${topHex}|${midHex}|${bottomHex}|${glowRgba}|${vignetteRgba}`;
    if (key === lastPaletteKey) return;
    lastPaletteKey = key;

    const linear = ctx.createLinearGradient(0, 0, 0, canvas.height);
    linear.addColorStop(0, topHex);
    linear.addColorStop(0.56, midHex);
    linear.addColorStop(1, bottomHex);
    ctx.fillStyle = linear;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const radial = ctx.createRadialGradient(
      canvas.width * 0.52,
      canvas.height * 0.38,
      canvas.width * 0.04,
      canvas.width * 0.52,
      canvas.height * 0.44,
      canvas.width * 0.68
    );
    radial.addColorStop(0, glowRgba);
    radial.addColorStop(0.55, 'rgba(182, 187, 195, 0.08)');
    radial.addColorStop(1, vignetteRgba);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    texture.needsUpdate = true;
  }

  // Initial neutral architectural studio sweep (light-to-medium gray)
  update(
    '#c4c8ce',
    '#b5bac2',
    '#8c929c',
    'rgba(222, 225, 230, 0.52)',
    'rgba(110, 116, 126, 0.26)'
  );

  return { texture, update };
}

export function createRockTextures(registerSharedTexture = (t) => t) {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const broad =
        Math.sin(nx * 2 + Math.cos(ny * 2)) * 0.5 +
        Math.cos(ny * 3 - Math.sin(nx * 3)) * 0.35;
      const medium =
        Math.sin(nx * 7 + ny * 5) * 0.3 +
        Math.cos(nx * 11 - ny * 9) * 0.2;
      const speckle = seededNoise2D(x * 0.9, y * 0.9);
      const grain = seededNoise2D(x * 0.25 + 17, y * 0.25 + 31);

      // Granite mineral speckles (quartz, feldspar, mica)
      let base = 118 + broad * 18 + medium * 10 + (grain - 0.5) * 26;
      if (speckle > 0.86) base += 28;
      else if (speckle < 0.14) base -= 32;

      const r = THREE.MathUtils.clamp(Math.round(base + 3), 45, 210);
      const g = THREE.MathUtils.clamp(Math.round(base + 1), 45, 206);
      const b = THREE.MathUtils.clamp(Math.round(base - 3), 42, 200);

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(128 + broad * 42 + medium * 30 + (speckle - 0.5) * 58),
        0,
        255
      );
      const roughVal = THREE.MathUtils.clamp(
        Math.round(215 - (speckle > 0.86 ? 48 : 0) + (grain - 0.5) * 30),
        120,
        250
      );

      const idx = (y * size + x) * 4;
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle mineral fracture veins
  aCtx.strokeStyle = 'rgba(42, 40, 38, 0.26)';
  bCtx.strokeStyle = 'rgba(30, 30, 30, 0.55)';
  aCtx.lineWidth = 1.2;
  bCtx.lineWidth = 1.6;
  for (let i = 0; i < 10; i += 1) {
    const sx = seededNoise2D(i, 4) * size;
    const sy = seededNoise2D(i, 12) * size;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(sx, sy);
    bCtx.moveTo(sx, sy);
    let cx = sx;
    let cy = sy;
    for (let s = 0; s < 5; s += 1) {
      cx += (seededNoise2D(i * 11 + s, 21) - 0.45) * 34;
      cy += (seededNoise2D(i * 11 + s, 37) - 0.5) * 28;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(albedoCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { map, bumpMap, roughnessMap };
}

export function createSoilCutTextures(registerSharedTexture = (t) => t) {
  const width = 512;
  const height = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = width;
  colorCanvas.height = bumpCanvas.height = height;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const cImg = cCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);

  const strata = [
    { end: 0.065, rgb: [78, 98, 56], bump: 165 },   // Grama / topo orgânico
    { end: 0.27, rgb: [74, 57, 43], bump: 145 },    // Terra escura com húmus
    { end: 0.55, rgb: [122, 95, 69], bump: 128 },   // Faixa intermediária argilosa/ocre
    { end: 0.77, rgb: [106, 97, 86], bump: 158 },   // Camada de cascalho/sedimento
    { end: 1.0, rgb: [74, 77, 82], bump: 112 },     // Rocha base estratificada
  ];

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const u = (x / width) * Math.PI * 2;
      // Seamless horizontal undulation along X
      const wave =
        Math.sin(u * 2) * 0.015 +
        Math.cos(u * 5 + 1.2) * 0.008 +
        Math.sin(u * 9 + 0.4) * 0.004;
      const vWarped = THREE.MathUtils.clamp(v + wave, 0, 1);

      let layerIdx = 0;
      while (layerIdx < strata.length - 1 && vWarped > strata[layerIdx].end) {
        layerIdx += 1;
      }

      const curr = strata[layerIdx];
      let r = curr.rgb[0];
      let g = curr.rgb[1];
      let b = curr.rgb[2];
      let bump = curr.bump;

      // Soft stratigraphic transition blend
      if (layerIdx < strata.length - 1) {
        const distToEdge = curr.end - vWarped;
        const blendSpan = 0.032;
        if (distToEdge < blendSpan) {
          const t = 1 - distToEdge / blendSpan;
          const next = strata[layerIdx + 1];
          r = THREE.MathUtils.lerp(r, next.rgb[0], t * 0.75);
          g = THREE.MathUtils.lerp(g, next.rgb[1], t * 0.75);
          b = THREE.MathUtils.lerp(b, next.rgb[2], t * 0.75);
          bump = THREE.MathUtils.lerp(bump, next.bump, t * 0.75);
        }
      }

      const fine = seededNoise2D(x * 0.7, y * 0.7) - 0.5;
      const striation = Math.sin(vWarped * 140 + Math.sin(u * 3) * 1.8) * 6;
      const idx = (y * width + x) * 4;

      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(r + fine * 24 + striation), 20, 220);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g + fine * 22 + striation * 0.9), 20, 220);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b + fine * 20 + striation * 0.8), 20, 220);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(bump + fine * 52 + striation * 2.4), 0, 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Fine roots dangling from topsoil into dark earth
  cCtx.strokeStyle = 'rgba(138, 114, 78, 0.45)';
  bCtx.strokeStyle = 'rgba(215, 215, 215, 0.5)';
  cCtx.lineWidth = 1.1;
  bCtx.lineWidth = 1.4;
  for (let i = 0; i < 65; i += 1) {
    const rx = seededNoise2D(i, 7) * width;
    const ry = height * (0.04 + seededNoise2D(i, 13) * 0.04);
    const len = height * (0.04 + seededNoise2D(i, 19) * 0.11);
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(rx, ry);
    bCtx.moveTo(rx, ry);
    cCtx.quadraticCurveTo(
      rx + (seededNoise2D(i, 29) - 0.5) * 16,
      ry + len * 0.5,
      rx + (seededNoise2D(i, 41) - 0.5) * 20,
      ry + len
    );
    cCtx.stroke();
    bCtx.stroke();
  }

  // Gravel pebbles in the gravel band (56%–77%)
  for (let i = 0; i < 240; i += 1) {
    const px = seededNoise2D(i, 53) * width;
    const py = height * (0.55 + seededNoise2D(i, 61) * 0.22);
    const rx = 2.2 + seededNoise2D(i, 67) * 5.2;
    const ry = 1.6 + seededNoise2D(i, 71) * 3.1;
    const rot = seededNoise2D(i, 73) * Math.PI;
    const shade = Math.round(85 + seededNoise2D(i, 79) * 78);

    cCtx.save();
    cCtx.translate(px, py);
    cCtx.rotate(rot);
    cCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 9})`;
    cCtx.beginPath();
    cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.restore();

    bCtx.save();
    bCtx.translate(px, py);
    bCtx.rotate(rot);
    bCtx.fillStyle = 'rgb(225, 225, 225)';
    bCtx.beginPath();
    bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Bedrock horizontal bedding fissures (78%–100%)
  cCtx.strokeStyle = 'rgba(32, 34, 38, 0.45)';
  bCtx.strokeStyle = 'rgba(24, 24, 24, 0.72)';
  cCtx.lineWidth = 1.5;
  bCtx.lineWidth = 2.0;
  for (let i = 0; i < 14; i += 1) {
    const fy = height * (0.78 + (i / 14) * 0.21);
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(0, fy);
    bCtx.moveTo(0, fy);
    for (let sx = 0; sx <= width; sx += 32) {
      const dy = Math.sin((sx / width) * Math.PI * 4 + i * 1.7) * 3.5;
      cCtx.lineTo(sx, fy + dy);
      bCtx.lineTo(sx, fy + dy);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

// Procedural urban asphalt textures (matte mineral grain, subtle patch variation, bump & roughness)
export function createAsphaltTextures(registerSharedTexture = (t) => t) {
  const size = 512;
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

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;

      // Tileable low-frequency bitumen/weathering mottle
      const patch =
        0.5 +
        0.24 * Math.sin(u * 2 + Math.cos(v * 2) * 0.9) +
        0.16 * Math.cos(v * 3 - Math.sin(u * 2) * 0.8) +
        0.1 * Math.sin((u + v) * 4);

      // Multi-scale mineral aggregate grain (basalt + subtle lighter quartz flecks)
      const grainFine = seededNoise2D(x * 0.93, y * 0.93);
      const grainMed = seededNoise2D(Math.floor(x * 0.5) * 1.17, Math.floor(y * 0.5) * 1.17);
      const lightFleck = grainFine > 0.91 ? (grainFine - 0.91) * 280 : 0;
      const darkPore = grainFine < 0.14 ? (0.14 - grainFine) * 110 : 0;

      const base = 56 + patch * 16 + (grainMed - 0.5) * 18 + (grainFine - 0.5) * 14 + lightFleck - darkPore;
      cImg.data[i] = THREE.MathUtils.clamp(Math.round(base * 0.98), 34, 118);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(base * 1.0), 36, 120);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(base * 1.05), 39, 126);
      cImg.data[i + 3] = 255;

      const bump = THREE.MathUtils.clamp(
        Math.round(122 + (grainFine - 0.5) * 115 + (grainMed - 0.5) * 42 + lightFleck * 0.45 - darkPore * 0.7),
        18,
        245
      );
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bump;
      bImg.data[i + 3] = 255;

      // Matte urban asphalt (roughness ~0.82..0.95)
      const rough = THREE.MathUtils.clamp(
        Math.round(226 - patch * 16 + (grainFine - 0.5) * 22 - lightFleck * 0.35),
        196,
        248
      );
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
      rImg.data[i + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle weathered bitumen hairline micro-cracks (seamless wrap)
  cCtx.strokeStyle = 'rgba(24, 26, 30, 0.24)';
  bCtx.strokeStyle = 'rgba(35, 35, 35, 0.42)';
  cCtx.lineWidth = 1.1;
  bCtx.lineWidth = 1.3;
  for (let k = 0; k < 5; k += 1) {
    let cx = seededNoise2D(k * 9.3, 1.7) * size;
    let cy = seededNoise2D(k * 4.1, 8.9) * size;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s += 1) {
      cx += (seededNoise2D(k * 13 + s, 3.1) - 0.5) * 34;
      cy += (seededNoise2D(k * 7 + s, 11.4) - 0.5) * 34;
      cCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}


// Procedural light concrete / interlocking sidewalk pavers with crisp recessed joints & subtle bump
export function createSidewalkTextures(registerSharedTexture = (t) => t) {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  // Recessed mortar/sand joint base
  cCtx.fillStyle = '#97938a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#3c3c3c';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#f2f2f2';
  rCtx.fillRect(0, 0, size, size);

  // Running-bond architectural concrete pavers (4 cols x 8 rows)
  const cols = 4;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;
  const joint = 3.2;

  for (let r = 0; r < rows; r += 1) {
    const rowShift = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const tileIdX = ((c % cols) + cols) % cols;
      const toneN = seededNoise2D(tileIdX * 7.3 + 2.1, r * 11.7 + 4.3);
      const warmN = seededNoise2D(tileIdX * 3.7 + 19.2, r * 5.9 + 8.1);

      const px = c * cellW + rowShift + joint * 0.5;
      const py = r * cellH + joint * 0.5;
      const pw = cellW - joint;
      const ph = cellH - joint;

      const lum = 200 + (toneN - 0.5) * 18;
      const cr = Math.round(lum + 4 + (warmN - 0.5) * 5);
      const cg = Math.round(lum + 1 + (warmN - 0.5) * 3);
      const cb = Math.round(lum - 5);

      cCtx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
      cCtx.fillRect(px, py, pw, ph);

      // Subtle beveled top highlight on each concrete block
      cCtx.strokeStyle = 'rgba(248, 245, 238, 0.28)';
      cCtx.lineWidth = 1.2;
      cCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      const bumpLum = Math.round(192 + (toneN - 0.5) * 24);
      bCtx.fillStyle = `rgb(${bumpLum}, ${bumpLum}, ${bumpLum})`;
      bCtx.fillRect(px + 1, py + 1, pw - 2, ph - 2);

      const roughLum = Math.round(216 + (toneN - 0.5) * 16);
      rCtx.fillStyle = `rgb(${roughLum}, ${roughLum}, ${roughLum})`;
      rCtx.fillRect(px, py, pw, ph);
    }
  }

  // Fine mineral concrete grain over tiles & joints
  const cImg = cCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const g = (seededNoise2D(x * 0.87, y * 0.87) - 0.5) * 13;
      const speck = seededNoise2D(x * 1.41 + 11, y * 1.41 + 29) > 0.94 ? -11 : 0;
      cImg.data[i] = THREE.MathUtils.clamp(Math.round(cImg.data[i] + g + speck), 90, 244);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(cImg.data[i + 1] + g + speck), 88, 242);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(cImg.data[i + 2] + g + speck), 84, 238);
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = THREE.MathUtils.clamp(
        Math.round(bImg.data[i] + g * 1.35),
        28,
        245
      );
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}


export function createSharedTextureBundle(registerSharedTexture = (t) => t) {
  const studioBackdrop = createStudioBackdrop(registerSharedTexture);
  const rockTextures = createRockTextures(registerSharedTexture);
  const terrainTextures = createTerrainTextures(registerSharedTexture);
  const soilCutTextures = createSoilCutTextures(registerSharedTexture);
  const barkTextures = createBarkTextures(registerSharedTexture);
  const lightBarkTextures = createLightBarkTextures(registerSharedTexture);
  const asphaltTextures = createAsphaltTextures(registerSharedTexture);
  const sidewalkTextures = createSidewalkTextures(registerSharedTexture);
  const pathTextures = createPathTextures(registerSharedTexture);
  const smokePuffTexture = createSmokePuffTexture(registerSharedTexture);
  const foliageClusterTexture = createFoliageClusterTexture(registerSharedTexture);
  const pineFrondTexture = createPineFrondTexture(registerSharedTexture);

  const emptyHydrologyTexture = registerSharedTexture(
    new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat)
  );
  emptyHydrologyTexture.needsUpdate = true;

  const emptyTreeBaseTexture = registerSharedTexture(
    new THREE.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType)
  );
  emptyTreeBaseTexture.minFilter = THREE.NearestFilter;
  emptyTreeBaseTexture.magFilter = THREE.NearestFilter;
  emptyTreeBaseTexture.wrapS = THREE.ClampToEdgeWrapping;
  emptyTreeBaseTexture.wrapT = THREE.ClampToEdgeWrapping;
  emptyTreeBaseTexture.generateMipmaps = false;
  emptyTreeBaseTexture.needsUpdate = true;

  return {
    studioBackdrop,
    rockTextures,
    terrainTextures,
    soilCutTextures,
    barkTextures,
    lightBarkTextures,
    asphaltTextures,
    sidewalkTextures,
    pathTextures,
    smokePuffTexture,
    foliageClusterTexture,
    pineFrondTexture,
    emptyHydrologyTexture,
    emptyTreeBaseTexture,
  };
}
