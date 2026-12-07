// ============================================================================
// Architectural PBR Materials System (js/archMaterials.js)
// ES Module nativo — MAT_MADEIRA_RIPADO & alias MAT_LAMINADO com texturas PBR
// procedurais 1024x1024 seamless (map SRGB, roughnessMap, normalMap) e
// projeção métrica triplanar em coordenadas reais do mundo.
// ============================================================================

import * as THREE from 'three';

const WOOD_TEX_SIZE = 1024;
const WOOD_PLANKS_X = 8;
const WOOD_PLANKS_Y = 2;
const WOOD_TILE_WIDTH_M = 1.28;  // 8 réguas x 16 cm cada
const WOOD_TILE_LENGTH_M = 2.56; // 2 tábuas x 1,28 m em amarração running bond

// Running-bond staggered vertical offsets per column (fraction of 1024px height)
const PLANK_ROW_OFFSETS = [0.0, 0.37, 0.71, 0.19, 0.56, 0.88, 0.29, 0.64];

// Curated warm honey / amber / caramel / medium chestnut RGB palette (matching reference)
const WOOD_PLANK_PALETTE = [
  [212, 140, 68], // Mel claro luminoso
  [184, 108, 48], // Âmbar médio quente
  [148, 78, 33],  // Castanho médio tostado
  [202, 128, 60], // Mel dourado
  [168, 94, 41],  // Caramelo amadeirado
  [220, 150, 78], // Mel claro quente
  [134, 67, 28],  // Castanho profundo aconchegante
  [192, 118, 54], // Âmbar dourado
  [158, 86, 37],  // Castanho âmbar
  [206, 134, 65], // Mel acetinado
  [142, 73, 31],  // Castanho médio escuro
  [176, 102, 45], // Âmbar rico
  [214, 144, 72], // Mel solar
  [126, 61, 25],  // Castanho acento escuro
  [188, 114, 51], // Caramelo quente
  [164, 91, 39],  // Madeira mel-castanho
];

function hash2D(ix, iy) {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmWood2D(x, y) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  for (let o = 0; o < 3; o += 1) {
    sum += amp * valueNoise2D(x * freq, y * freq);
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Generates seamless 1024x1024 PBR CanvasTextures for MAT_MADEIRA_RIPADO / MAT_LAMINADO:
 * - map (SRGBColorSpace): staggered running-bond honey/amber/chestnut planks with organic grain & dark joints
 * - roughnessMap (linear): satin semi-matte varnish 0.30–0.42 per plank + 0.86–0.92 in recessed grooves
 * - normalMap (linear tangent-space): Sobel normal map derived from aligned plank bevels, seams & fibers
 */
export function createWoodPlankTextures({ maxAnisotropy = 8 } = {}) {
  const size = WOOD_TEX_SIZE;
  const plankW = size / WOOD_PLANKS_X; // 128 px
  const plankH = size / WOOD_PLANKS_Y; // 512 px
  const pixelCount = size * size;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d');
  const albedoImg = albedoCtx.createImageData(size, size);
  const albedoData = albedoImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(size, size);
  const roughData = roughImg.data;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d');
  const normalImg = normalCtx.createImageData(size, size);
  const normalData = normalImg.data;

  const heightField = new Float32Array(pixelCount);

  // Precompute deterministic per-plank properties for all 8 x 2 planks
  const plankProps = [];
  for (let c = 0; c < WOOD_PLANKS_X; c += 1) {
    const colArr = [];
    for (let r = 0; r < WOOD_PLANKS_Y; r += 1) {
      const h1 = hash2D(c * 13.7 + 1.9, r * 29.3 + 5.1);
      const h2 = hash2D(c * 23.1 + 7.3, r * 17.9 + 11.4);
      const h3 = hash2D(c * 31.3 + 3.7, r * 41.1 + 2.3);
      const h4 = hash2D(c * 19.7 + 9.2, r * 11.3 + 15.8);
      const palIdx = (c * 5 + r * 7 + Math.floor(h1 * 3)) % WOOD_PLANK_PALETTE.length;
      const baseRgb = WOOD_PLANK_PALETTE[palIdx];
      // Subtle per-plank brightness & warm tint variation (0.89..1.10)
      const lumMult = 0.89 + h2 * 0.21;
      const warmShift = (h3 - 0.5) * 14;
      // Satin semi-matte base roughness per plank within 0.31..0.40
      const baseRough = 0.31 + h4 * 0.09;
      colArr.push({
        r: baseRgb[0] * lumMult + warmShift * 0.85,
        g: baseRgb[1] * lumMult + warmShift * 0.25,
        b: baseRgb[2] * lumMult - warmShift * 0.35,
        baseRough,
        heightBias: (h2 - 0.5) * 0.14, // subtle real-world lippage between planks
        seedX: c * 17.3 + r * 43.1 + h1 * 19.0,
        seedY: r * 27.7 + c * 11.9 + h3 * 23.0,
        grainFreq: 4.5 + h1 * 4.2,
        grainSlope: (h3 - 0.5) * 0.45,
        gradDir: h4 > 0.5 ? 1 : -1,
        cathedralCenter: 0.22 + h2 * 0.56,
      });
    }
    plankProps.push(colArr);
  }

  const rowOffsetPx = PLANK_ROW_OFFSETS.map((f) => Math.floor(f * size));

  // Pass 1: Albedo, Roughness & Float Heightfield
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    for (let x = 0; x < size; x += 1) {
      const col = x >> 7; // 0..7
      const lx = x & 127; // 0..127
      const yShift = (y + rowOffsetPx[col]) & 1023;
      const row = yShift >> 9; // 0..1
      const ly = yShift & 511; // 0..511

      const p = plankProps[col][row];
      const uLocal = (lx + 0.5) / plankW; // 0..1 across plank width
      const vLocal = (ly + 0.5) / plankH; // 0..1 along plank length

      // Organic longitudinal wood grain (smooth cathedral arches + silky fiber streaks)
      const warp = fbmWood2D(uLocal * 2.4 + p.seedX, vLocal * 1.85 + p.seedY);
      const fineFiber = valueNoise2D(uLocal * 28.0 + p.seedX * 1.7, vLocal * 2.4 + p.seedY * 0.8);
      const microStreak = valueNoise2D(uLocal * 64.0 + p.seedY, vLocal * 5.0 + p.seedX);

      const uArch = (uLocal - p.cathedralCenter) + (vLocal - 0.5) * p.grainSlope;
      const ringCoord = uArch * p.grainFreq + (warp - 0.5) * 2.15;
      const ringWave = Math.sin(ringCoord * Math.PI * 2.0) * 0.5 + 0.5;
      // Soft latewood darker grain bands + warm lighter earlywood
      const grainBand = Math.pow(ringWave, 1.55);
      const fiberShade = (grainBand - 0.5) * 0.20 + (fineFiber - 0.5) * 0.12 + (microStreak - 0.5) * 0.05;

      // Gentle longitudinal board luminance sweep + soft end-grain darkening near butt joints
      const longSweep = 1.0 + (vLocal - 0.5) * 0.11 * p.gradDir;
      const endEdge = Math.min(vLocal, 1.0 - vLocal);
      const endDarken = 0.88 + 0.12 * smoothstep(0.0, 0.085, endEdge);

      // Subtle lateral edge warmth/shading across each plank
      const sideEdge = Math.min(uLocal, 1.0 - uLocal);
      const edgeCamber = 0.93 + 0.07 * smoothstep(0.0, 0.12, sideEdge);

      let colR = p.r * longSweep * endDarken * edgeCamber;
      let colG = p.g * longSweep * endDarken * edgeCamber;
      let colB = p.b * longSweep * endDarken * edgeCamber;

      // Apply warm organic grain modulation (darker veins skew warmer chestnut)
      colR *= 1.0 + fiberShade * 0.88;
      colG *= 1.0 + fiberShade * 1.04;
      colB *= 1.0 + fiberShade * 1.18;

      // Crisp V-beveled longitudinal grooves (dX) & running-bond butt joints (dY)
      const dX = Math.min(lx, plankW - 1 - lx);
      const dY = Math.min(ly, plankH - 1 - ly);

      // Longitudinal groove: deep dark core (<= 1.8px) + crisp beveled edge (1.8..5.6px)
      const grooveCoreX = 1.0 - smoothstep(1.2, 2.5, dX);
      const bevelMaskX = smoothstep(1.2, 5.6, dX);

      // Butt joint: sharp transverse seam (<= 1.4px) + micro-bevel (1.4..4.2px)
      const grooveCoreY = 1.0 - smoothstep(0.9, 2.0, dY);
      const bevelMaskY = smoothstep(0.9, 4.2, dY);

      const grooveDark = Math.max(grooveCoreX, grooveCoreY * 0.92);
      const bevelAO = Math.min(0.62 + 0.38 * bevelMaskX, 0.70 + 0.30 * bevelMaskY);

      // Blend plank color with dark espresso seam/groove
      const seamR = 36;
      const seamG = 17;
      const seamB = 8;
      colR = colR * bevelAO * (1.0 - grooveDark) + seamR * grooveDark;
      colG = colG * bevelAO * (1.0 - grooveDark) + seamG * grooveDark;
      colB = colB * bevelAO * (1.0 - grooveDark) + seamB * grooveDark;

      // Heightfield: plank surface + subtle fiber relief + crisp recessed V-grooves
      const fiberHeight = (grainBand - 0.5) * 0.055 + (fineFiber - 0.5) * 0.035;
      const grooveDepthX = -(1.0 - bevelMaskX) * 0.98 - grooveCoreX * 0.22;
      const grooveDepthY = -(1.0 - bevelMaskY) * 0.76 - grooveCoreY * 0.16;
      const hVal = p.heightBias + fiberHeight + Math.min(grooveDepthX, grooveDepthY);
      heightField[rowOff + x] = hVal;

      // Satin semi-matte roughness (strictly 0.30..0.42 on wood planks; 0.86..0.92 inside dark joints)
      const woodRough = THREE.MathUtils.clamp(
        p.baseRough + (0.5 - grainBand) * 0.035 + (fineFiber - 0.5) * 0.025,
        0.30,
        0.42
      );
      const jointFactor = Math.max(1.0 - bevelMaskX, (1.0 - bevelMaskY) * 0.92);
      const finalRough = woodRough + (0.90 - woodRough) * smoothstep(0.15, 0.85, jointFactor);

      const idx4 = (rowOff + x) * 4;
      albedoData[idx4] = clampByte(colR);
      albedoData[idx4 + 1] = clampByte(colG);
      albedoData[idx4 + 2] = clampByte(colB);
      albedoData[idx4 + 3] = 255;

      const rByte = clampByte(finalRough * 255);
      roughData[idx4] = rByte;
      roughData[idx4 + 1] = rByte;
      roughData[idx4 + 2] = rByte;
      roughData[idx4 + 3] = 255;
    }
  }

  // Pass 2: Seamless Tangent-Space Normal Map via wrapped 3x3 Sobel filter
  const normalStrength = 2.35;
  const mask = size - 1;
  for (let y = 0; y < size; y += 1) {
    const ym = ((y - 1) & mask) * size;
    const y0 = y * size;
    const yp = ((y + 1) & mask) * size;

    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = heightField[ym + xm];
      const tc = heightField[ym + x];
      const tr = heightField[ym + xp];
      const ml = heightField[y0 + xm];
      const mr = heightField[y0 + xp];
      const bl = heightField[yp + xm];
      const bc = heightField[yp + x];
      const br = heightField[yp + xp];

      const dX = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
      const dY = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);

      let nx = -dX * normalStrength;
      let ny = dY * normalStrength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx4 = (y0 + x) * 4;
      normalData[idx4] = clampByte((nx * 0.5 + 0.5) * 255);
      normalData[idx4 + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      normalData[idx4 + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      normalData[idx4 + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  normalCtx.putImageData(normalImg, 0, 0);

  const configureTex = (canvas, isSRGB) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.max(1, maxAnisotropy);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (isSRGB) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configureTex(albedoCanvas, true),
    roughnessMap: configureTex(roughCanvas, false),
    normalMap: configureTex(normalCanvas, false),
  };
}

/**
 * Generates real-scale world-space triplanar/box-projected UVs directly on the mesh geometry
 * so SketchUp faces without UVs render crisply on both vertical panels/brises and horizontal floors
 * without stretching or triplanar corner ghosting.
 */
export function applyMetricWorldUVs(
  mesh,
  {
    modelScale = 1.0,
    tileWidthM = WOOD_TILE_WIDTH_M,
    tileLengthM = WOOD_TILE_LENGTH_M,
  } = {}
) {
  if (!mesh?.geometry?.attributes?.position) return;

  mesh.updateWorldMatrix(true, false);
  const srcGeom = mesh.geometry;
  // Convert to non-indexed so 90° corners between floors & vertical slats never share stretched UVs
  const geom = srcGeom.index ? srcGeom.toNonIndexed() : srcGeom.clone();
  const posAttr = geom.attributes.position;
  const vertCount = posAttr.count;
  const uvs = new Float32Array(vertCount * 2);

  const invScale = 1.0 / Math.max(modelScale, 0.0001);
  const worldMat = mesh.matrixWorld;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();

  for (let i = 0; i + 2 < vertCount; i += 3) {
    v0.fromBufferAttribute(posAttr, i).applyMatrix4(worldMat);
    v1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(worldMat);
    v2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(worldMat);

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    faceNormal.crossVectors(e1, e2);

    const ax = Math.abs(faceNormal.x);
    const ay = Math.abs(faceNormal.y);
    const az = Math.abs(faceNormal.z);

    const triVerts = [v0, v1, v2];
    for (let k = 0; k < 3; k += 1) {
      const vp = triVerts[k];
      const wx = vp.x * invScale;
      const wy = vp.y * invScale;
      const wz = vp.z * invScale;

      let u = 0;
      let v = 0;
      if (ay >= ax && ay >= az) {
        // Horizontal face (floors, ceilings, top/bottom faces): planks run along Z, across X
        u = wx / tileWidthM;
        v = wz / tileLengthM;
      } else if (ax >= az) {
        // Vertical face oriented along ±X (walls, vertical slats/brises): slats run vertically along Y
        u = wz / tileWidthM;
        v = wy / tileLengthM;
      } else {
        // Vertical face oriented along ±Z (walls, vertical slats/brises): slats run vertically along Y
        u = wx / tileWidthM;
        v = wy / tileLengthM;
      }

      const uvIdx = (i + k) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = v;
    }
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (!geom.attributes.normal) {
    geom.computeVertexNormals();
  }
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  mesh.geometry = geom;
  srcGeom.dispose();
}

/**
 * Architectural Materials Controller (js/archMaterials.js)
 * Plugged into createMaterialSystem({ archMaterials }) in js/materials.js.
 */
export function createArchitecturalMaterials({
  maxAnisotropy = 8,
  getActiveModelScale = () => 1.0,
} = {}) {
  let activeWoodTextures = null;
  let activeWoodMaterial = null;

  function getOrCreateWoodPlankMaterial() {
    if (activeWoodMaterial) return activeWoodMaterial;

    activeWoodTextures = createWoodPlankTextures({ maxAnisotropy });
    activeWoodMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: activeWoodTextures.map,
      roughnessMap: activeWoodTextures.roughnessMap,
      normalMap: activeWoodTextures.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0, // Driven directly by roughnessMap (0.30–0.42 satin wood, 0.86–0.92 joints)
      metalness: 0.0,
      envMapIntensity: 0.52,
    });
    return activeWoodMaterial;
  }

  function applyToMesh(node, tag) {
    if (tag !== 'MAT_MADEIRA_RIPADO' && tag !== 'MAT_LAMINADO') return false;

    const modelScale = getActiveModelScale();
    applyMetricWorldUVs(node, {
      modelScale,
      tileWidthM: WOOD_TILE_WIDTH_M,
      tileLengthM: WOOD_TILE_LENGTH_M,
    });

    const woodMat = getOrCreateWoodPlankMaterial();
    node.material = woodMat;
    node.userData.originalMaterial = woodMat;
    node.userData.semanticTag = tag;
    node.userData.isArchWood = true;
    node.castShadow = true;
    node.receiveShadow = true;
    return true;
  }

  function onModelDisposed() {
    if (activeWoodTextures) {
      activeWoodTextures.map?.dispose();
      activeWoodTextures.roughnessMap?.dispose();
      activeWoodTextures.normalMap?.dispose();
      activeWoodTextures = null;
    }
    if (activeWoodMaterial) {
      activeWoodMaterial.dispose();
      activeWoodMaterial = null;
    }
  }

  return {
    applyToMesh,
    onModelDisposed,
    dispose: onModelDisposed,
  };
}
