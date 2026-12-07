// ============================================================================
// Procedural Organic & Terrain Canvas Textures (js/organicTextures.js)
// Noise helpers, barks, foliage cutouts, smoke puff, terrain & dirt path maps.
// ============================================================================

import * as THREE from 'three';

export function seededNoise2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Smooth 4-octave rotated value FBM noise in XZ (0..1), matching GLSL fbm2D for seamless CPU/GPU masks
export function hash21JS(x, y) {
  let px = (x * 123.34) % 1;
  let py = (y * 456.21) % 1;
  if (px < 0) px += 1;
  if (py < 0) py += 1;
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d;
  py += d;
  const r = (px * py) % 1;
  return r < 0 ? r + 1 : r;
}

export function valueNoise2DJS(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash21JS(ix, iy);
  const b = hash21JS(ix + 1, iy);
  const c = hash21JS(ix, iy + 1);
  const d = hash21JS(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function organicNoise2D(x, z) {
  let px = x;
  let pz = z;
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 4; i += 1) {
    v += a * valueNoise2DJS(px, pz);
    const nx = (0.8 * px - 0.6 * pz) * 2.04 + 17.1;
    const nz = (0.6 * px + 0.8 * pz) * 2.04 + 31.7;
    px = nx;
    pz = nz;
    a *= 0.5;
  }
  return THREE.MathUtils.clamp(v, 0, 1);
}

export function createBarkTextures(registerSharedTexture = (t) => t) {
  const size = 256;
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
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const ridge =
        Math.sin(nx * 14 + Math.sin(ny * 2) * 1.4) * 0.55 +
        Math.cos(nx * 26 - Math.cos(ny * 3) * 0.9) * 0.3;
      const grain = seededNoise2D(x * 0.8, y * 0.2) - 0.5;
      const tone = 82 + ridge * 22 + grain * 24;

      const idx = (y * size + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(tone + 14), 34, 150);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(tone), 26, 130);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(tone - 14), 18, 110);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(128 + ridge * 78 + grain * 44), 0, 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // Deep fissures very matte (~0.97), fibrous ridges slightly less rough (~0.84)
      const rVal = THREE.MathUtils.clamp(Math.round(232 - ridge * 22 + grain * 18), 196, 252);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}


// Procedural pale Birch / Eucalyptus bark (silvery off-white #d8d5ce, dark horizontal lenticels, organic knots)
export function createLightBarkTextures(registerSharedTexture = (t) => t) {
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
    const ny = (y / size) * Math.PI * 2;
    const horizBand =
      Math.sin(ny * 7 + Math.cos(ny * 3) * 0.6) * 0.5 +
      Math.cos(ny * 15) * 0.3;

    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const paperWave = Math.sin(nx * 2 + Math.sin(ny * 5) * 0.9) * 0.45;
      const grain = seededNoise2D(x * 0.35, y * 1.15) - 0.5;
      const fine = seededNoise2D(x * 0.95 + 17, y * 0.95 + 31) - 0.5;

      // Silvery-warm birch/eucalyptus pale base centered near #d8d5ce (216, 213, 206)
      const lum = 214 + horizBand * 11 + paperWave * 8 + grain * 14 + fine * 7;
      const idx = (y * size + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(lum + 2), 165, 240);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(lum - 1), 162, 237);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(lum - 7), 154, 230);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(148 + horizBand * 22 + grain * 28 + fine * 16), 40, 230);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = THREE.MathUtils.clamp(Math.round(212 - horizBand * 10 + fine * 18), 182, 246);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle horizontal peeling paper-bark bands (warm beige / cream-gray streaks)
  for (let i = 0; i < 42; i += 1) {
    const py = seededNoise2D(i * 3.1, 1.7) * size;
    const px = seededNoise2D(i * 5.7, 9.3) * size;
    const w = 48 + seededNoise2D(i * 2.3, 4.1) * 145;
    const h = 4 + seededNoise2D(i * 6.1, 2.9) * 11;
    const warm = seededNoise2D(i, 12.4) > 0.5;
    cCtx.fillStyle = warm ? 'rgba(182, 171, 155, 0.24)' : 'rgba(148, 145, 138, 0.22)';
    bCtx.fillStyle = 'rgba(110, 110, 110, 0.28)';
    for (const ox of [0, -size, size]) {
      cCtx.fillRect(px + ox, py, w, h);
      bCtx.fillRect(px + ox, py, w, h);
    }
  }

  // Signature dark horizontal birch/eucalyptus lenticel striations
  for (let i = 0; i < 165; i += 1) {
    const lx = seededNoise2D(i * 7.1, 3.3) * size;
    const ly = seededNoise2D(i * 4.3, 8.7) * size;
    const len = 14 + seededNoise2D(i * 9.7, 2.1) * 62;
    const thick = 1.2 + seededNoise2D(i * 2.9, 6.5) * 3.1;
    const alpha = 0.42 + seededNoise2D(i * 5.3, 1.9) * 0.44;
    const dark = Math.round(48 + seededNoise2D(i, 14.2) * 36);

    cCtx.fillStyle = `rgba(${dark}, ${dark - 4}, ${dark - 9}, ${alpha.toFixed(2)})`;
    bCtx.fillStyle = `rgba(42, 42, 42, ${(alpha * 0.9).toFixed(2)})`;
    rCtx.fillStyle = `rgba(245, 245, 245, ${(alpha * 0.85).toFixed(2)})`;

    for (const ox of [0, -size, size]) {
      cCtx.beginPath();
      cCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, (seededNoise2D(i, 21) - 0.5) * 0.08, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.beginPath();
      bCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, 0, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.beginPath();
      rCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, 0, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Organic dark branch knots & bark scars (9 knots with soft ragged edge)
  for (let k = 0; k < 9; k += 1) {
    const kx = seededNoise2D(k * 11.3, 5.1) * size;
    const ky = seededNoise2D(k * 6.7, 13.9) * size;
    const rx = 9 + seededNoise2D(k * 3.7, 2.3) * 14;
    const ry = 5 + seededNoise2D(k * 8.1, 7.7) * 9;

    for (const ox of [0, -size, size]) {
      const grad = cCtx.createRadialGradient(kx + ox, ky, 1, kx + ox, ky, rx);
      grad.addColorStop(0, 'rgba(42, 38, 34, 0.86)');
      grad.addColorStop(0.55, 'rgba(66, 60, 52, 0.62)');
      grad.addColorStop(1, 'rgba(95, 89, 80, 0.0)');
      cCtx.fillStyle = grad;
      cCtx.beginPath();
      cCtx.ellipse(kx + ox, ky, rx, ry, (seededNoise2D(k, 31) - 0.5) * 0.25, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.fillStyle = 'rgba(30, 30, 30, 0.72)';
      bCtx.beginPath();
      bCtx.ellipse(kx + ox, ky, rx * 0.75, ry * 0.75, 0, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.fillStyle = 'rgba(250, 250, 250, 0.85)';
      rCtx.beginPath();
      rCtx.ellipse(kx + ox, ky, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

export function createTerrainTextures(registerSharedTexture = (t) => t) {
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
      const strata =
        Math.sin(ny * 4 + Math.sin(nx * 2) * 0.9) * 0.4 +
        Math.cos(nx * 3 - ny * 2) * 0.35;
      const micro =
        Math.sin(nx * 9 + ny * 7) * 0.25 +
        (seededNoise2D(x * 0.65, y * 0.65) - 0.5) * 0.9;
      const grit = seededNoise2D(x * 1.1 + 19, y * 1.1 + 43) - 0.5;

      // Neutral-warm earthy multiplier centered around ~215 so SketchUp albedo stays faithful
      const lum = 212 + strata * 18 + micro * 16 + grit * 22;
      const r = THREE.MathUtils.clamp(Math.round(lum + 6), 130, 248);
      const g = THREE.MathUtils.clamp(Math.round(lum + 1), 124, 244);
      const b = THREE.MathUtils.clamp(Math.round(lum - 7), 116, 238);

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(128 + strata * 42 + micro * 46 + grit * 54),
        0,
        255
      );
      const roughVal = THREE.MathUtils.clamp(
        Math.round(224 + strata * 12 + grit * 26),
        165,
        252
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

  const map = registerSharedTexture(new THREE.CanvasTexture(albedoCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

export function createSmokePuffTexture(registerSharedTexture = (t) => t) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.05,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(242, 240, 236, 0.72)');
  grad.addColorStop(0.45, 'rgba(224, 222, 218, 0.34)');
  grad.addColorStop(1, 'rgba(210, 210, 210, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}


// Lush high-luminance cutout foliage bouquet texture (opaque dense center + crisp leafy rim)
export function createFoliageClusterTexture(registerSharedTexture = (t) => t) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  const drawLeaf = (x, y, rx, ry, rot, shade) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(-rx * 0.15, -ry, rx, 0);
    ctx.quadraticCurveTo(-rx * 0.15, ry, -rx, 0);
    ctx.closePath();
    ctx.fill();

    const rib = Math.min(255, shade + 14);
    ctx.strokeStyle = `rgba(${rib}, ${rib}, ${rib}, 0.35)`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.6, 0);
    ctx.lineTo(rx * 0.72, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Dense core leaves so each cluster feels full and solid without sparse holes (18 leaves)
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2 + (seededNoise2D(i, 5) - 0.5) * 0.45;
    const r = 4 + seededNoise2D(i, 9) * 38;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 26 + seededNoise2D(i, 13) * 16;
    const ry = 14 + seededNoise2D(i, 19) * 10;
    const rot = a + (seededNoise2D(i, 21) - 0.5) * 1.1;
    const shade = Math.round(210 + seededNoise2D(i, 27) * 26);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  // Mid-ring overlapping leafy mass (20 leaves)
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2 + 0.14 + (seededNoise2D(i, 33) - 0.5) * 0.35;
    const r = 28 + seededNoise2D(i, 39) * 44;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 24 + seededNoise2D(i, 41) * 15;
    const ry = 12 + seededNoise2D(i, 47) * 9;
    const rot = a + (seededNoise2D(i, 51) - 0.5) * 0.85;
    const shade = Math.round(224 + seededNoise2D(i, 57) * 24);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  // Outer crisp sunlit sprig tips defining an organic leafy silhouette (18 leaves)
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2 + 0.28 + (seededNoise2D(i, 61) - 0.5) * 0.32;
    const r = 52 + seededNoise2D(i, 67) * 34;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 20 + seededNoise2D(i, 71) * 14;
    const ry = 10 + seededNoise2D(i, 73) * 7;
    const rot = a + (seededNoise2D(i, 79) - 0.5) * 0.65;
    const shade = Math.round(236 + seededNoise2D(i, 83) * 19);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}


// Procedural conifer bough / pine needle frond spray cutout texture (anchored at left U=0.06, radiating to tip U=0.96)
export function createPineFrondTexture(registerSharedTexture = (t) => t) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const drawNeedle = (x, y, len, angle, width, shade) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
    ctx.beginPath();
    ctx.moveTo(0, -width * 0.5);
    ctx.quadraticCurveTo(len * 0.58, -width * 0.52, len, 0);
    ctx.quadraticCurveTo(len * 0.58, width * 0.52, 0, width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawTwigWithNeedles = (x0, y0, x1, y1, needleCount, maxLen, baseShade) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const twigAngle = Math.atan2(dy, dx);

    // Core woody/needle spine so fronds stay cohesive at distance
    ctx.strokeStyle = `rgb(${baseShade - 14}, ${baseShade - 14}, ${baseShade - 14})`;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    for (let i = 0; i < needleCount; i += 1) {
      const t = (i + 0.35) / needleCount;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const taper = Math.sin(Math.min(1, t * 0.92 + 0.08) * Math.PI * 0.88);
      const len = maxLen * (0.45 + 0.65 * taper);
      const shade = Math.min(254, Math.round(baseShade + t * 24 + (seededNoise2D(i, x1) - 0.5) * 14));

      // Paired feathery conifer needles sweeping forward along the bough
      for (const side of [-1, 1]) {
        const splay = side * (0.46 + (1 - t) * 0.32 + (seededNoise2D(i + side * 7, y1) - 0.5) * 0.16);
        drawNeedle(px, py, len, twigAngle + splay, 4.6 + (1 - t) * 1.6, shade);
      }
      // Center fill needle for dense full pine spray
      if (i % 2 === 0) {
        drawNeedle(px, py, len * 0.82, twigAngle + (seededNoise2D(i, 91) - 0.5) * 0.28, 4.4, Math.min(254, shade + 6));
      }
    }
  };

  const cy = size * 0.5;
  // Lateral conifer sub-branches fanning out from the bough base
  const subBranches = [
    [22, cy, 128, cy - 86, 15, 34, 212],
    [22, cy, 128, cy + 86, 15, 34, 212],
    [62, cy, 182, cy - 72, 16, 33, 220],
    [62, cy, 182, cy + 72, 16, 33, 220],
    [116, cy, 222, cy - 46, 14, 28, 228],
    [116, cy, 222, cy + 46, 14, 28, 228],
    [164, cy, 238, cy - 22, 10, 22, 234],
    [164, cy, 238, cy + 22, 10, 22, 234],
  ];
  for (const [x0, y0, x1, y1, cnt, len, sh] of subBranches) {
    drawTwigWithNeedles(x0, y0, x1, y1, cnt, len, sh);
  }
  // Main central bough shoot extending to the outer sunlit tip
  drawTwigWithNeedles(14, cy, 246, cy, 26, 36, 224);

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}


// Procedural compacted dirt trail textures (warm earthen browns #8a7056..#6b543f, fine grain & subtle pebbles)
export function createPathTextures(registerSharedTexture = (t) => t) {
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
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const i = (y * size + x) * 4;

      // Tileable low-frequency compacted earth mottling (#6b543f -> #8a7056)
      const mottle =
        0.5 +
        0.24 * Math.sin(u * 2 + Math.cos(v * 2) * 0.85) +
        0.16 * Math.cos(v * 3 - Math.sin(u * 2) * 0.75) +
        0.1 * Math.sin((u - v) * 4);
      const grainMed = seededNoise2D(Math.floor(x * 0.5) * 1.13 + 7, Math.floor(y * 0.5) * 1.13 + 19);
      const grainFine = seededNoise2D(x * 0.91 + 31, y * 0.91 + 11);
      const sandSpeck = grainFine > 0.9 ? (grainFine - 0.9) * 180 : 0;

      // Interpolate warm compacted soil between #6b543f (107, 84, 63) and #8a7056 (138, 112, 86)
      const t = THREE.MathUtils.clamp(mottle * 0.72 + (grainMed - 0.5) * 0.34 + (grainFine - 0.5) * 0.22, 0, 1);
      const cr = THREE.MathUtils.lerp(107, 140, t) + sandSpeck * 0.75;
      const cg = THREE.MathUtils.lerp(84, 114, t) + sandSpeck * 0.62;
      const cb = THREE.MathUtils.lerp(63, 88, t) + sandSpeck * 0.45;

      cImg.data[i] = THREE.MathUtils.clamp(Math.round(cr), 72, 186);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(cg), 56, 158);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(cb), 42, 128);
      cImg.data[i + 3] = 255;

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(126 + (grainFine - 0.5) * 95 + (grainMed - 0.5) * 48 + sandSpeck * 0.4),
        24,
        242
      );
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bumpVal;
      bImg.data[i + 3] = 255;

      // Matte natural packed earth (roughness ~0.84..0.96)
      const roughVal = THREE.MathUtils.clamp(
        Math.round(234 - t * 18 + (grainFine - 0.5) * 20),
        204,
        248
      );
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = roughVal;
      rImg.data[i + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle small embedded pebbles & fine trail gravel (tiled seamlessly across edges)
  for (let k = 0; k < 220; k += 1) {
    const px = seededNoise2D(k * 7.3, 2.9) * size;
    const py = seededNoise2D(k * 4.7, 9.1) * size;
    const rx = 1.4 + seededNoise2D(k * 3.1, 6.7) * 3.4;
    const ry = 1.0 + seededNoise2D(k * 8.9, 1.3) * 2.3;
    const rot = seededNoise2D(k * 5.3, 14.2) * Math.PI;
    const isLight = seededNoise2D(k, 27.4) > 0.45;
    const shade = isLight
      ? Math.round(142 + seededNoise2D(k, 31.1) * 34)
      : Math.round(78 + seededNoise2D(k, 37.7) * 24);

    for (const ox of [0, -size, size]) {
      for (const oy of [0, -size, size]) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx < -10 || cx > size + 10 || cy < -10 || cy > size + 10) continue;

        cCtx.save();
        cCtx.translate(cx, cy);
        cCtx.rotate(rot);
        cCtx.fillStyle = `rgba(${shade}, ${Math.round(shade * 0.84)}, ${Math.round(shade * 0.68)}, 0.58)`;
        cCtx.beginPath();
        cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.restore();

        bCtx.save();
        bCtx.translate(cx, cy);
        bCtx.rotate(rot);
        bCtx.fillStyle = 'rgba(218, 218, 218, 0.72)';
        bCtx.beginPath();
        bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();

        rCtx.save();
        rCtx.translate(cx, cy);
        rCtx.rotate(rot);
        rCtx.fillStyle = 'rgba(182, 182, 182, 0.65)';
        rCtx.beginPath();
        rCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        rCtx.fill();
        rCtx.restore();
      }
    }
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}
