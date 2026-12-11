import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { buildRainGardenVegetationSet } from './rainGardenVegetation.js';
import {
  collectBuildingMeshes,
  buildBuildingExclusionField,
  computeUpwardSurfaceAreaXZ,
} from './grassExclusion.js';

export const DEFAULT_GRASS_CONFIG = Object.freeze({
  alturaGrama: 1.0,
  densidadeGrama: 1.0,
});

export const GRASS_HEIGHT_MIN = 0.35;
export const GRASS_HEIGHT_MAX = 1.8;
export const GRASS_DENSITY_MIN = 0.4;
export const GRASS_DENSITY_MAX = 1.0;

export function normalizeGrassConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedHeight = Number(src.alturaGrama);
  const alturaGrama = Number.isFinite(parsedHeight)
    ? THREE.MathUtils.clamp(Math.round(parsedHeight * 20) / 20, GRASS_HEIGHT_MIN, GRASS_HEIGHT_MAX)
    : DEFAULT_GRASS_CONFIG.alturaGrama;
  const parsedDensity = Number(src.densidadeGrama);
  const densidadeGrama = Number.isFinite(parsedDensity)
    ? THREE.MathUtils.clamp(Math.round(parsedDensity * 20) / 20, GRASS_DENSITY_MIN, GRASS_DENSITY_MAX)
    : DEFAULT_GRASS_CONFIG.densidadeGrama;
  return { alturaGrama, densidadeGrama };
}

const GLSL_GRASS_NOISE = `
float grassHash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

float grassNoise2D( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = grassHash21( i );
  float b = grassHash21( i + vec2( 1.0, 0.0 ) );
  float c = grassHash21( i + vec2( 0.0, 1.0 ) );
  float d = grassHash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}

float grassFbm2D( vec2 p ) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2( 0.80, 0.60, -0.60, 0.80 );
  for ( int i = 0; i < 4; i++ ) {
    v += a * grassNoise2D( p );
    p = rot * p * 2.03;
    a *= 0.5;
  }
  return v;
}
`;

// Fast 2D XZ distance field to MAT_CALCADA / MAT_ASFALTO edges for smooth architectural curb feathering
function buildHardscapeFeatherField(hardscapeMeshes, siteBox) {
  if (!hardscapeMeshes || hardscapeMeshes.length === 0 || !siteBox || siteBox.isEmpty()) {
    return { hasHardscape: false, sampleDistAt: () => 999 };
  }

  const pad = 0.6;
  const minX = siteBox.min.x - pad;
  const maxX = siteBox.max.x + pad;
  const minZ = siteBox.min.z - pad;
  const maxZ = siteBox.max.z + pad;
  const spanX = Math.max(maxX - minX, 0.5);
  const spanZ = Math.max(maxZ - minZ, 0.5);

  const gridSize = 144;
  const cellW = spanX / gridSize;
  const cellH = spanZ / gridSize;
  const occupied = new Uint8Array(gridSize * gridSize);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  let anyRasterized = false;

  const edgeFn = (ax, az, bx, bz, px, pz) => (px - ax) * (bz - az) - (pz - az) * (bx - ax);

  for (const mesh of hardscapeMeshes) {
    if (!mesh?.geometry?.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const posAttr = mesh.geometry.attributes.position;
    const indexAttr = mesh.geometry.index;
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    if (triCount <= 0) continue;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mesh.matrixWorld);

      const area2 = edgeFn(vA.x, vA.z, vB.x, vB.z, vC.x, vC.z);
      if (Math.abs(area2) < 1e-6) continue;

      const tMinX = Math.min(vA.x, vB.x, vC.x);
      const tMaxX = Math.max(vA.x, vB.x, vC.x);
      const tMinZ = Math.min(vA.z, vB.z, vC.z);
      const tMaxZ = Math.max(vA.z, vB.z, vC.z);

      const gx0 = Math.max(0, Math.floor((tMinX - minX) / cellW));
      const gx1 = Math.min(gridSize - 1, Math.ceil((tMaxX - minX) / cellW));
      const gz0 = Math.max(0, Math.floor((tMinZ - minZ) / cellH));
      const gz1 = Math.min(gridSize - 1, Math.ceil((tMaxZ - minZ) / cellH));

      const sign = area2 > 0 ? 1 : -1;
      for (let gz = gz0; gz <= gz1; gz += 1) {
        const pz = minZ + (gz + 0.5) * cellH;
        const rowOff = gz * gridSize;
        for (let gx = gx0; gx <= gx1; gx += 1) {
          if (occupied[rowOff + gx]) continue;
          const px = minX + (gx + 0.5) * cellW;
          const w0 = edgeFn(vA.x, vA.z, vB.x, vB.z, px, pz) * sign;
          if (w0 < -1e-5) continue;
          const w1 = edgeFn(vB.x, vB.z, vC.x, vC.z, px, pz) * sign;
          if (w1 < -1e-5) continue;
          const w2 = edgeFn(vC.x, vC.z, vA.x, vA.z, px, pz) * sign;
          if (w2 < -1e-5) continue;
          occupied[rowOff + gx] = 1;
          anyRasterized = true;
        }
      }
    }
  }

  if (!anyRasterized) {
    return { hasHardscape: false, sampleDistAt: () => 999 };
  }

  // Two-pass Chamfer Euclidean distance transform in world units
  const distGrid = new Float32Array(gridSize * gridSize);
  const INF = 1e6;
  for (let i = 0; i < distGrid.length; i += 1) {
    distGrid[i] = occupied[i] ? 0 : INF;
  }

  const dxStep = cellW;
  const dzStep = cellH;
  const diagStep = Math.hypot(cellW, cellH);

  for (let z = 0; z < gridSize; z += 1) {
    const row = z * gridSize;
    for (let x = 0; x < gridSize; x += 1) {
      let d = distGrid[row + x];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, distGrid[row + x - 1] + dxStep);
      if (z > 0) {
        const upRow = (z - 1) * gridSize;
        d = Math.min(d, distGrid[upRow + x] + dzStep);
        if (x > 0) d = Math.min(d, distGrid[upRow + x - 1] + diagStep);
        if (x < gridSize - 1) d = Math.min(d, distGrid[upRow + x + 1] + diagStep);
      }
      distGrid[row + x] = d;
    }
  }

  for (let z = gridSize - 1; z >= 0; z -= 1) {
    const row = z * gridSize;
    for (let x = gridSize - 1; x >= 0; x -= 1) {
      let d = distGrid[row + x];
      if (d === 0) continue;
      if (x < gridSize - 1) d = Math.min(d, distGrid[row + x + 1] + dxStep);
      if (z < gridSize - 1) {
        const dnRow = (z + 1) * gridSize;
        d = Math.min(d, distGrid[dnRow + x] + dzStep);
        if (x > 0) d = Math.min(d, distGrid[dnRow + x - 1] + diagStep);
        if (x < gridSize - 1) d = Math.min(d, distGrid[dnRow + x + 1] + diagStep);
      }
      distGrid[row + x] = d;
    }
  }

  function sampleDistAt(wx, wz) {
    const fx = (wx - minX) / cellW - 0.5;
    const fz = (wz - minZ) / cellH - 0.5;
    if (fx < 0 || fz < 0 || fx >= gridSize - 1 || fz >= gridSize - 1) return 999;
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const i00 = z0 * gridSize + x0;
    const d0 = distGrid[i00] * (1 - tx) + distGrid[i00 + 1] * tx;
    const d1 = distGrid[i00 + gridSize] * (1 - tx) + distGrid[i00 + gridSize + 1] * tx;
    return d0 * (1 - tz) + d1 * tz;
  }

  return { hasHardscape: true, sampleDistAt };
}

/**
 * Creates a lightweight, airy grass tuft made of 7–10 whisper-thin curved blades
 * (3 vertical segments per blade, sharp mid-to-tip taper, micro-radius base spread, 5 tris/blade).
 * Variants:
 * - 'base'   : 9 slender airy blades (45 tris/tuft) for feathery continuous meadow carpet
 * - 'tall'   : 10 slender taller arched blades (50 tris/tuft) for lush wild grass waves
 * - 'border' : 7 slender compact blades (35 tris/tuft) for soft trail/edge encroachment
 */
export function createGrassTuftGeometry(variant = 'base') {
  const positions = [];
  const normals = [];
  const bladeTs = [];
  const bladeSeeds = [];
  const bladeSides = [];

  let bladeSpecs;
  if (variant === 'tall') {
    // 10 slender airy blades spread across micro-radius (0.005..0.048), varied lean & uneven heights
    bladeSpecs = [
      { baseAngle: 0.25, leanAngle: 0.42, offsetR: 0.006, h: 0.148, w0: 0.0046, arch: 0.046, seed: 0.08 },
      { baseAngle: 1.55, leanAngle: 1.18, offsetR: 0.022, h: 0.118, w0: 0.0042, arch: 0.032, seed: 0.21 },
      { baseAngle: 2.85, leanAngle: 3.12, offsetR: 0.034, h: 0.164, w0: 0.0048, arch: 0.058, seed: 0.35 },
      { baseAngle: 4.10, leanAngle: 3.74, offsetR: 0.017, h: 0.106, w0: 0.0040, arch: 0.026, seed: 0.47 },
      { baseAngle: 5.38, leanAngle: 5.72, offsetR: 0.041, h: 0.152, w0: 0.0046, arch: 0.052, seed: 0.61 },
      { baseAngle: 0.92, leanAngle: 0.64, offsetR: 0.046, h: 0.128, w0: 0.0043, arch: 0.038, seed: 0.72 },
      { baseAngle: 2.18, leanAngle: 2.54, offsetR: 0.014, h: 0.138, w0: 0.0044, arch: 0.042, seed: 0.83 },
      { baseAngle: 3.48, leanAngle: 3.92, offsetR: 0.048, h: 0.114, w0: 0.0041, arch: 0.031, seed: 0.92 },
      { baseAngle: 4.76, leanAngle: 4.38, offsetR: 0.029, h: 0.168, w0: 0.0050, arch: 0.062, seed: 0.29 },
      { baseAngle: 5.95, leanAngle: 0.15, offsetR: 0.036, h: 0.122, w0: 0.0042, arch: 0.035, seed: 0.54 },
    ];
  } else if (variant === 'border') {
    // 7 fine delicate blades for soft path/edge transition
    bladeSpecs = [
      { baseAngle: 0.30, leanAngle: 0.52, offsetR: 0.005, h: 0.088, w0: 0.0041, arch: 0.022, seed: 0.14 },
      { baseAngle: 1.48, leanAngle: 1.15, offsetR: 0.018, h: 0.068, w0: 0.0038, arch: 0.015, seed: 0.31 },
      { baseAngle: 2.66, leanAngle: 2.95, offsetR: 0.026, h: 0.096, w0: 0.0043, arch: 0.027, seed: 0.49 },
      { baseAngle: 3.84, leanAngle: 3.46, offsetR: 0.013, h: 0.060, w0: 0.0037, arch: 0.013, seed: 0.66 },
      { baseAngle: 5.02, leanAngle: 5.38, offsetR: 0.031, h: 0.082, w0: 0.0040, arch: 0.021, seed: 0.81 },
      { baseAngle: 0.94, leanAngle: 1.32, offsetR: 0.029, h: 0.074, w0: 0.0039, arch: 0.018, seed: 0.94 },
      { baseAngle: 4.35, leanAngle: 4.02, offsetR: 0.023, h: 0.092, w0: 0.0042, arch: 0.025, seed: 0.23 },
    ];
  } else {
    // 'base': 9 whisper-thin airy blades spread over micro-radius (0.004..0.042) with varied heights & lean
    bladeSpecs = [
      { baseAngle: 0.18, leanAngle: 0.44, offsetR: 0.005, h: 0.112, w0: 0.0043, arch: 0.028, seed: 0.09 },
      { baseAngle: 1.62, leanAngle: 1.28, offsetR: 0.021, h: 0.082, w0: 0.0039, arch: 0.018, seed: 0.22 },
      { baseAngle: 3.04, leanAngle: 3.38, offsetR: 0.033, h: 0.126, w0: 0.0045, arch: 0.039, seed: 0.36 },
      { baseAngle: 4.42, leanAngle: 4.06, offsetR: 0.015, h: 0.074, w0: 0.0038, arch: 0.015, seed: 0.48 },
      { baseAngle: 5.78, leanAngle: 6.08, offsetR: 0.038, h: 0.104, w0: 0.0042, arch: 0.027, seed: 0.61 },
      { baseAngle: 0.96, leanAngle: 0.62, offsetR: 0.041, h: 0.094, w0: 0.0041, arch: 0.023, seed: 0.74 },
      { baseAngle: 2.34, leanAngle: 2.72, offsetR: 0.013, h: 0.118, w0: 0.0044, arch: 0.034, seed: 0.85 },
      { baseAngle: 3.74, leanAngle: 4.18, offsetR: 0.042, h: 0.088, w0: 0.0040, arch: 0.021, seed: 0.93 },
      { baseAngle: 5.12, leanAngle: 4.74, offsetR: 0.027, h: 0.122, w0: 0.0044, arch: 0.036, seed: 0.28 },
    ];
  }

  const pushVert = (pos, norm, t, seed, sideVec) => {
    positions.push(pos[0], pos[1], pos[2]);
    normals.push(norm[0], norm[1], norm[2]);
    bladeTs.push(t);
    bladeSeeds.push(seed);
    bladeSides.push(sideVec[0], sideVec[1], sideVec[2]);
  };

  // 3 vertical segments with stronger mid-to-tip taper: t = 0.0 -> 0.36 -> 0.72 -> 1.0
  const t1 = 0.36;
  const t2 = 0.72;
  const zeroSide = [0, 0, 0];

  for (let b = 0; b < bladeSpecs.length; b += 1) {
    const spec = bladeSpecs[b];
    const cosB = Math.cos(spec.baseAngle);
    const sinB = Math.sin(spec.baseAngle);
    const cosA = Math.cos(spec.leanAngle);
    const sinA = Math.sin(spec.leanAngle);
    const perpX = -sinA;
    const perpZ = cosA;

    const cx = cosB * spec.offsetR;
    const cz = sinB * spec.offsetR;

    // Slender grass filament taper: base -> quickly narrowing mid -> whisper-thin upper needle -> fine tip
    const w0 = spec.w0;
    const w1 = spec.w0 * 0.58;
    const w2 = spec.w0 * 0.22;

    // Smooth parabolic arch profile (graceful upright lower stem, delicate curving tip)
    const arch1 = spec.arch * 0.14;
    const arch2 = spec.arch * 0.52;
    const arch3 = spec.arch;

    const y1 = spec.h * t1;
    const y2 = spec.h * t2;
    const y3 = spec.h;

    const s0L = [-w0 * perpX, 0, -w0 * perpZ];
    const s0R = [w0 * perpX, 0, w0 * perpZ];
    const s1L = [-w1 * perpX, 0, -w1 * perpZ];
    const s1R = [w1 * perpX, 0, w1 * perpZ];
    const s2L = [-w2 * perpX, 0, -w2 * perpZ];
    const s2R = [w2 * perpX, 0, w2 * perpZ];

    const p0L = [cx + s0L[0], 0, cz + s0L[2]];
    const p0R = [cx + s0R[0], 0, cz + s0R[2]];

    const p1L = [cx + cosA * arch1 + s1L[0], y1, cz + sinA * arch1 + s1L[2]];
    const p1R = [cx + cosA * arch1 + s1R[0], y1, cz + sinA * arch1 + s1R[2]];

    const p2L = [cx + cosA * arch2 + s2L[0], y2, cz + sinA * arch2 + s2L[2]];
    const p2R = [cx + cosA * arch2 + s2R[0], y2, cz + sinA * arch2 + s2R[2]];

    const p3Tip = [cx + cosA * arch3, y3, cz + sinA * arch3];

    // Geometric outward-facing blade normal per segment (mixed 25% with terrain up in vertex shader)
    const buildBladeNorm = (dArch, dY) => {
      const len = Math.hypot(dY, dArch) || 1;
      const horiz = dY / len;
      const vert = dArch / len;
      return [cosA * horiz, Math.max(0.18, vert), sinA * horiz];
    };

    const n0 = buildBladeNorm(arch1, y1);
    const n1 = buildBladeNorm(arch2 - arch1, y2 - y1);
    const n2 = buildBladeNorm(arch3 - arch2, y3 - y2);

    // Segment 1 (lower quad, 2 tris)
    pushVert(p0L, n0, 0.0, spec.seed, s0L);
    pushVert(p0R, n0, 0.0, spec.seed, s0R);
    pushVert(p1R, n1, t1, spec.seed, s1R);

    pushVert(p0L, n0, 0.0, spec.seed, s0L);
    pushVert(p1R, n1, t1, spec.seed, s1R);
    pushVert(p1L, n1, t1, spec.seed, s1L);

    // Segment 2 (mid quad, 2 tris)
    pushVert(p1L, n1, t1, spec.seed, s1L);
    pushVert(p1R, n1, t1, spec.seed, s1R);
    pushVert(p2R, n2, t2, spec.seed, s2R);

    pushVert(p1L, n1, t1, spec.seed, s1L);
    pushVert(p2R, n2, t2, spec.seed, s2R);
    pushVert(p2L, n2, t2, spec.seed, s2L);

    // Segment 3 (pointed tapered tip, 1 tri)
    pushVert(p2L, n2, t2, spec.seed, s2L);
    pushVert(p2R, n2, t2, spec.seed, s2R);
    pushVert(p3Tip, n2, 1.0, spec.seed, zeroSide);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('aBladeT', new THREE.Float32BufferAttribute(bladeTs, 1));
  geom.setAttribute('aBladeSeed', new THREE.Float32BufferAttribute(bladeSeeds, 1));
  geom.setAttribute('aBladeSide', new THREE.Float32BufferAttribute(bladeSides, 3));
  return geom;
}

// Delicate slender stem + 4-petal wildflower bloom geometry (6 tris/flower)
export function createWildflowerGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];
  const bladeTs = [];

  const petalCount = 4;
  const bloomY = 0.084;
  const petalLen = 0.0175;
  const petalW = 0.0076;

  const stemW = 0.0024;
  const stemBaseCol = new THREE.Color(0x314a1f);
  const stemTopCol = new THREE.Color(0x5c8432);
  const petalTint = new THREE.Color(0xffffff);
  const centerTint = new THREE.Color(0xf6f0d8);

  positions.push(
    -stemW, 0, 0,
    stemW, 0, 0,
    0, bloomY, 0,
    0, 0, -stemW,
    0, 0, stemW,
    0, bloomY, 0
  );
  normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  colors.push(
    stemBaseCol.r, stemBaseCol.g, stemBaseCol.b,
    stemBaseCol.r, stemBaseCol.g, stemBaseCol.b,
    stemTopCol.r, stemTopCol.g, stemTopCol.b,
    stemBaseCol.r, stemBaseCol.g, stemBaseCol.b,
    stemBaseCol.r, stemBaseCol.g, stemBaseCol.b,
    stemTopCol.r, stemTopCol.g, stemTopCol.b
  );
  bladeTs.push(0.0, 0.0, 0.92, 0.0, 0.0, 0.92);

  for (let p = 0; p < petalCount; p += 1) {
    const a = (p / petalCount) * Math.PI * 2 + 0.4;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const px = -sinA;
    const pz = cosA;

    const c = [0, bloomY, 0];
    const p1 = [cosA * petalLen - px * petalW, bloomY + 0.005, sinA * petalLen - pz * petalW];
    const p2 = [cosA * petalLen + px * petalW, bloomY + 0.005, sinA * petalLen + pz * petalW];

    positions.push(...c, ...p1, ...p2);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    colors.push(
      centerTint.r, centerTint.g, centerTint.b,
      petalTint.r, petalTint.g, petalTint.b,
      petalTint.r, petalTint.g, petalTint.b
    );
    bladeTs.push(0.92, 1.0, 1.0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setAttribute('aBladeT', new THREE.Float32BufferAttribute(bladeTs, 1));
  return geom;
}

function fisherYatesShuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

/**
 * Creates the modular instanced grass & meadow wildflowers system for MAT_GRAMA.
 * Dependencies are passed explicitly (zero implicit globals).
 */
export function createGrassSystem({
  sharedAnimUniforms,
  whiteMeadowMaterial,
  organicNoise2D,
  getPixelRatio = null,
  onRegisterGrassObject,
  onSetFlowerMesh,
} = {}) {
  const MAX_PARK_CLEAR_ZONES = 20;
  const uGrassHeightScale = { value: DEFAULT_GRASS_CONFIG.alturaGrama };
  const uFireflyNightFactor = { value: 0.0 };
  const uFireflyPixelRatio = { value: getPixelRatio ? getPixelRatio() : 1.0 };
  const uParkClearZones = {
    value: Array.from({ length: MAX_PARK_CLEAR_ZONES }, () => new THREE.Vector3(0, 0, 0)),
  };
  const uParkClearCount = { value: 0 };

  // Painterly sunlit grass palette (linear-sRGB auto-converted by THREE.Color)
  const grassPaletteUniforms = {
    uGrassRootDark: { value: new THREE.Color(0x2f4720) },
    uGrassRootLight: { value: new THREE.Color(0x3d5a26) },
    uGrassMidDark: { value: new THREE.Color(0x5c902c) },
    uGrassMidLight: { value: new THREE.Color(0x7fb238) },
    uGrassTipDark: { value: new THREE.Color(0x9ec940) },
    uGrassTipLight: { value: new THREE.Color(0xb8d64c) },
  };

  let trackedGrassEntries = []; // [{ mesh, maxCount }]
  let trackedMedianGrassEntries = []; // [{ mesh, maxCount }]
  let trackedManualRainGarden = null;
  let trackedAutoRainGarden = null;
  let trackedFlowerMesh = null;
  let trackedFlowerBaseCount = 0;
  let trackedFlowerMaxPool = 0;
  let trackedFireflies = null;
  let trackedFireflyMaxCount = 0;
  let qualityGrassDensityMult = 1.0;
  let qualityParticlesMult = 1.0;
  let lastSunElevationDeg = 37;
  let lastGrassConfig = { ...DEFAULT_GRASS_CONFIG, grama: true, ocultarGramaCurvas: true };
  let lastIsContoursEnabled = false;
  let lastIsClayMode = false;

  function createFirefliesPoints(basePool, totalArea, parentGroup) {
    if (!basePool || basePool.length === 0 || !parentGroup) return null;

    const targetCount = THREE.MathUtils.clamp(
      Math.round(35 + Math.min(totalArea, 48) * (35 / 48)),
      35,
      70
    );

    const chosen = [];
    const minSepSq = 0.22 * 0.22;
    const tempP = new THREE.Vector3();
    const stride = Math.max(1, Math.floor(basePool.length / (targetCount * 3)));

    for (let i = 0; i < basePool.length && chosen.length < targetCount; i += stride) {
      tempP.setFromMatrixPosition(basePool[i].matrix);
      let tooClose = false;
      for (let j = 0; j < chosen.length; j += 1) {
        const dx = chosen[j].x - tempP.x;
        const dz = chosen[j].z - tempP.z;
        if (dx * dx + dz * dz < minSepSq) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        chosen.push(tempP.clone());
      }
    }

    // Fallback fill if the lawn is very small so we still reach at least min(35, basePool.length)
    for (let i = 0; i < basePool.length && chosen.length < Math.min(targetCount, basePool.length); i += 1) {
      const idx = (i * 17) % basePool.length;
      tempP.setFromMatrixPosition(basePool[idx].matrix);
      chosen.push(tempP.clone());
    }

    const count = chosen.length;
    if (count === 0) return null;

    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const drifts = new Float32Array(count * 3);

    for (let i = 0; i < count; i += 1) {
      const p = chosen[i];
      // Hover softly just above grass tips (0.08 to 0.45 normalized units)
      const hoverY = 0.08 + Math.random() * 0.37;
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y + hoverY;
      positions[i * 3 + 2] = p.z;

      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.55 + Math.random() * 0.85;
      sizes[i] = 0.78 + Math.random() * 0.62;

      drifts[i * 3] = 0.055 + Math.random() * 0.085;
      drifts[i * 3 + 1] = 0.022 + Math.random() * 0.036;
      drifts[i * 3 + 2] = 0.055 + Math.random() * 0.085;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aDrift', new THREE.BufferAttribute(drifts, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: sharedAnimUniforms.uTime,
        uWindStrength: sharedAnimUniforms.uWindStrength,
        uNightFactor: uFireflyNightFactor,
        uPixelRatio: uFireflyPixelRatio,
        uCoreColor: { value: new THREE.Color(0xf4ff9e) },
        uHaloColor: { value: new THREE.Color(0xb8f24e) },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aSize;
        attribute vec3 aDrift;
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uPixelRatio;
        varying float vPulse;

        void main() {
          float t = uTime * aSpeed;
          float windSway = sin( uTime * ( 0.82 + uWindStrength * 0.58 ) + position.x * 0.55 + position.z * 0.45 )
            * ( 0.015 + uWindStrength * 0.045 );

          vec3 offset = vec3(
            sin( t * 0.73 + aPhase ) * aDrift.x + cos( t * 0.37 + aPhase * 1.7 ) * aDrift.x * 0.45 + windSway,
            sin( t * 1.13 + aPhase * 2.1 ) * aDrift.y + cos( t * 0.51 + aPhase ) * aDrift.y * 0.38,
            cos( t * 0.67 + aPhase * 1.3 ) * aDrift.z + sin( t * 0.41 + aPhase * 2.3 ) * aDrift.z * 0.45 + windSway * 0.55
          );
          vec3 displaced = position + offset;

          // Slow irregular asynchronous breathing/blinking cycle
          float w1 = sin( uTime * ( 0.62 + aSpeed * 0.52 ) + aPhase * 3.17 );
          float w2 = sin( uTime * ( 0.27 + aSpeed * 0.25 ) + aPhase * 5.41 + 1.3 );
          float rawPulse = w1 * 0.62 + w2 * 0.38;
          float p = smoothstep( -0.34, 0.82, rawPulse );
          vPulse = mix( 0.04, 1.0, p * p );

          vec4 mvPosition = modelViewMatrix * vec4( displaced, 1.0 );
          float dist = max( -mvPosition.z, 0.55 );
          float px = ( 124.0 * aSize * ( 0.72 + 0.38 * vPulse ) ) * uPixelRatio / dist;
          gl_PointSize = clamp( px, 3.0 * uPixelRatio, 38.0 * uPixelRatio );
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform float uNightFactor;
        uniform vec3 uCoreColor;
        uniform vec3 uHaloColor;
        varying float vPulse;

        void main() {
          vec2 uv = gl_PointCoord - vec2( 0.5 );
          float r = length( uv ) * 2.0;
          if ( r >= 1.0 ) discard;

          float core = exp( -r * r * 11.5 );
          float halo = exp( -r * r * 2.7 ) * smoothstep( 1.0, 0.14, r );
          vec3 col = uHaloColor * halo * 0.68 + uCoreColor * core * 1.15;
          float alpha = clamp( halo * 0.72 + core * 0.95, 0.0, 1.0 ) * vPulse * uNightFactor;
          if ( alpha < 0.004 ) discard;

          gl_FragColor = vec4( col * alpha, alpha );
        }
      `,
    });

    const points = new THREE.Points(geo, mat);
    points.name = 'Procedural_MAT_GRAMA_Fireflies';
    points.frustumCulled = false;
    points.renderOrder = 4;
    points.visible = false;
    points.userData.isFireflies = true;
    points.userData.isGlass = false;
    parentGroup.add(points);
    return points;
  }

  function syncFirefliesState() {
    if (getPixelRatio) {
      uFireflyPixelRatio.value = getPixelRatio();
    }

    // Smooth dusk/dawn transition: 0.0 above +4 deg -> smoothstep -> 1.0 at or below -4 deg
    let nightFactor = 0.0;
    if (lastSunElevationDeg <= -4.0) {
      nightFactor = 1.0;
    } else if (lastSunElevationDeg < 4.0) {
      const t = (4.0 - lastSunElevationDeg) / 8.0;
      nightFactor = t * t * (3.0 - 2.0 * t);
    }
    uFireflyNightFactor.value = nightFactor;

    if (!trackedFireflies) return;
    const hideForContours = Boolean(lastIsContoursEnabled && lastGrassConfig?.ocultarGramaCurvas);
    const grassEnabled = Boolean(lastGrassConfig?.grama !== false);
    const densityOk = Number(lastGrassConfig?.densidadeGrama ?? 1.0) > 0;
    const showFireflies = grassEnabled && densityOk && !hideForContours && !lastIsClayMode && nightFactor > 0.002;
    const fireflyCount =
      trackedFireflyMaxCount > 0 && qualityParticlesMult > 0
        ? THREE.MathUtils.clamp(
            Math.round(trackedFireflyMaxCount * qualityParticlesMult),
            1,
            trackedFireflyMaxCount
          )
        : 0;
    trackedFireflies.geometry.setDrawRange(0, fireflyCount);
    trackedFireflies.visible = showFireflies && fireflyCount > 0;
  }

  function createPainterlyGrassMaterial(options = {}) {
    const windScale = Number(options.windScale) || 1.0;
    const cacheTag = options.cacheTag || 'base';
    const isTall = cacheTag === 'tall';

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: false,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.30,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = sharedAnimUniforms.uTime;
      shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
      shader.uniforms.uSunDir = sharedAnimUniforms.uSunDir;
      shader.uniforms.uSunWarmth = sharedAnimUniforms.uSunWarmth;
      shader.uniforms.uGoldenFactor = sharedAnimUniforms.uGoldenFactor;
      shader.uniforms.uNightFactor = sharedAnimUniforms.uNightFactor;
      shader.uniforms.uGrassHeightScale = uGrassHeightScale;
      shader.uniforms.uGrassWindScale = { value: windScale };
      shader.uniforms.uGrassTipBoost = { value: isTall ? 1.10 : 1.0 };
      shader.uniforms.uParkClearZones = uParkClearZones;
      shader.uniforms.uParkClearCount = uParkClearCount;

      shader.uniforms.uGrassRootDark = grassPaletteUniforms.uGrassRootDark;
      shader.uniforms.uGrassRootLight = grassPaletteUniforms.uGrassRootLight;
      shader.uniforms.uGrassMidDark = grassPaletteUniforms.uGrassMidDark;
      shader.uniforms.uGrassMidLight = grassPaletteUniforms.uGrassMidLight;
      shader.uniforms.uGrassTipDark = grassPaletteUniforms.uGrassTipDark;
      shader.uniforms.uGrassTipLight = grassPaletteUniforms.uGrassTipLight;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aBladeT;
          attribute float aBladeSeed;
          attribute vec3 aBladeSide;
          uniform float uTime;
          uniform float uWindStrength;
          uniform float uGrassHeightScale;
          uniform float uGrassWindScale;
          uniform vec3 uParkClearZones[20];
          uniform int uParkClearCount;
          varying float vHeight;
          varying float vBladeSeed;
          varying float vWindWave;
          varying vec3 vGrassWorldPos;
          varying vec3 vGrassSoftViewNormal;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float gHeightNorm = clamp( aBladeT, 0.0, 1.0 );
          transformed.y *= uGrassHeightScale;
          transformed.xz *= mix( 1.0, clamp( 0.84 + 0.16 * uGrassHeightScale, 0.78, 1.24 ), gHeightNorm );`
        )
        .replace(
          '#include <project_vertex>',
          `vec4 localPosG = vec4( transformed, 1.0 );
          vec4 instPosG = localPosG;
          vec4 instRootG = vec4( 0.0, 0.0, 0.0, 1.0 );
          mat3 instBasis = mat3( 1.0 );
          #ifdef USE_INSTANCING
            instPosG = instanceMatrix * localPosG;
            instRootG = instanceMatrix * instRootG;
            instBasis = mat3( instanceMatrix );
          #endif
          vec4 worldPosG = modelMatrix * instPosG;
          vec4 worldRootG = modelMatrix * instRootG;

          // Flatten grass smoothly beneath active seated/picnic park figures (MAT_GRAMA_PARQUE)
          float parkFlatten = 1.0;
          if ( uParkClearCount > 0 ) {
            for ( int p = 0; p < 20; p++ ) {
              if ( p >= uParkClearCount ) break;
              vec3 cz = uParkClearZones[p];
              float distP = length( worldRootG.xz - cz.xy );
              if ( distP < cz.z * 1.45 ) {
                float localFlat = mix( 0.14, 1.0, smoothstep( cz.z * 0.45, cz.z * 1.40, distP ) );
                parkFlatten = min( parkFlatten, localFlat );
              }
            }
            worldPosG.y = mix( worldRootG.y, worldPosG.y, parkFlatten );
          }

          // Smooth upward-blended painterly normal: mix(terrainNormal, bladeNormal, 0.25)
          mat3 worldBasis = mat3( modelMatrix ) * instBasis;
          // Subtle camera-distance anti-aliasing width floor prevents thin-filament shimmer in distant aerial views
          float camDistG = distance( cameraPosition, worldPosG.xyz );
          float distWiden = mix( 1.0, 1.95, smoothstep( 4.5, 22.0, camDistG ) );
          worldPosG.xyz += ( worldBasis * aBladeSide ) * ( distWiden - 1.0 );

          vec3 terrainUpW = normalize( worldBasis * vec3( 0.0, 1.0, 0.0 ) );
          vec3 bladeNormW = normalize( worldBasis * normal );
          vec3 softNormW = normalize( mix( terrainUpW, bladeNormW, 0.25 ) );

          // Continuous parabolic wind waves (root locked at vHeight = 0.0)
          float tBend = gHeightNorm * gHeightNorm;
          float windScaleH = clamp( 0.55 + 0.45 * uGrassHeightScale, 0.55, 1.55 );
          float macroPhase = worldPosG.x * 0.72 + worldPosG.z * 0.48;
          float rollWave = sin( uTime * ( 1.35 + uWindStrength * 0.92 ) - macroPhase );
          float secondaryWave = sin( uTime * ( 2.25 + uWindStrength * 1.15 ) + worldPosG.x * 1.65 - worldPosG.z * 1.35 );
          float microFlutter = sin( uTime * 3.8 + worldPosG.x * 6.4 + worldPosG.z * 5.7 + aBladeSeed * 6.2831 ) * 0.18;

          float amp = ( 0.015 + uWindStrength * 0.044 ) * uGrassWindScale * windScaleH;
          float windX = ( rollWave * 0.62 + secondaryWave * 0.26 + microFlutter ) * amp;
          float windZ = ( cos( uTime * ( 1.12 + uWindStrength * 0.72 ) - macroPhase * 1.12 ) * 0.52 + secondaryWave * 0.20 ) * amp * 0.68;

          worldPosG.x += windX * tBend;
          worldPosG.z += windZ * tBend;
          // Arc-length conservation: blades dip subtly as they bend in gusts
          float leanMag = length( vec2( windX, windZ ) );
          worldPosG.y -= min( leanMag * 0.30, 0.045 * windScaleH ) * tBend;

          // Subtle normal tilt following the rolling gust crest for velvety sheen
          softNormW = normalize( softNormW + vec3( windX, 0.0, windZ ) * ( 1.65 * gHeightNorm ) );
          vGrassSoftViewNormal = normalize( ( viewMatrix * vec4( softNormW, 0.0 ) ).xyz );

          vHeight = gHeightNorm;
          vBladeSeed = aBladeSeed;
          vWindWave = clamp( rollWave * 0.5 + 0.5, 0.0, 1.0 );
          vGrassWorldPos = worldPosG.xyz;

          vec4 mvPosition = viewMatrix * worldPosG;
          gl_Position = projectionMatrix * mvPosition;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          ${GLSL_GRASS_NOISE}
          uniform vec3 uSunDir;
          uniform float uSunWarmth;
          uniform float uGoldenFactor;
          uniform float uNightFactor;
          uniform float uGrassTipBoost;
          uniform vec3 uGrassRootDark;
          uniform vec3 uGrassRootLight;
          uniform vec3 uGrassMidDark;
          uniform vec3 uGrassMidLight;
          uniform vec3 uGrassTipDark;
          uniform vec3 uGrassTipLight;
          varying float vHeight;
          varying float vBladeSeed;
          varying float vWindWave;
          varying vec3 vGrassWorldPos;
          varying vec3 vGrassSoftViewNormal;`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          // Keep smoothed upward-blended painterly normal on BOTH front & back blade faces
          normal = normalize( vGrassSoftViewNormal );`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Painterly root-to-tip gradient (#2f4720..#3d5a26 -> #7fb238 -> #b8d64c)
          vec3 rootCol = mix( uGrassRootDark, uGrassRootLight, vBladeSeed );
          vec3 midCol = mix( uGrassMidDark, uGrassMidLight, vBladeSeed );
          vec3 tipCol = mix( uGrassTipDark, uGrassTipLight, vBladeSeed ) * uGrassTipBoost;

          vec3 bladeGrad = mix( rootCol, midCol, smoothstep( 0.0, 0.44, vHeight ) );
          bladeGrad = mix( bladeGrad, tipCol, smoothstep( 0.38, 1.0, vHeight ) );

          // World-space FBM meadow patches: warm sunlit lime fields <-> cooler mossy hollows
          float meadowPatch = grassFbm2D( vGrassWorldPos.xz * 0.54 );
          float finePatch = grassFbm2D( vGrassWorldPos.xz * 1.95 + vec2( 7.3, -4.1 ) );
          vec3 warmSunTint = vec3( 1.12, 1.08, 0.86 );
          vec3 coolMossTint = vec3( 0.82, 0.90, 0.84 );
          vec3 patchTint = mix( coolMossTint, warmSunTint, smoothstep( 0.22, 0.78, meadowPatch * 0.72 + finePatch * 0.28 ) );

          // Combine painterly gradient with per-instance color tint (diffuseColor.rgb) & world patches
          diffuseColor.rgb = diffuseColor.rgb * bladeGrad * patchTint;

          // Soft root ambient occlusion grounding blades seamlessly into MAT_GRAMA soil (gentle for airy fine tufts)
          float rootAO = mix( 0.84, 1.0, smoothstep( 0.0, 0.36, vHeight ) );
          diffuseColor.rgb *= rootAO;

          // Solar subsurface translucency (24h cycle: warm lime-yellow day, golden sunset, soft teal-blue night)
          vec3 sunDirN = normalize( uSunDir );
          vec3 viewWorldDir = normalize( cameraPosition - vGrassWorldPos );
          float backLight = pow( clamp( dot( viewWorldDir, -sunDirN ), 0.0, 1.0 ), 2.2 );
          float sunUp = smoothstep( -0.06, 0.26, sunDirN.y );
          float tipMask = pow( clamp( vHeight, 0.0, 1.0 ), 1.45 );

          vec3 daySss = vec3( 0.38, 0.48, 0.11 );
          vec3 goldenSss = vec3( 0.54, 0.36, 0.08 );
          vec3 nightSss = vec3( 0.05, 0.13, 0.16 );

          vec3 sssDayGolden = mix( daySss, goldenSss, clamp( uGoldenFactor, 0.0, 1.0 ) );
          vec3 sssDayTerm = sssDayGolden * ( 0.32 + 0.74 * backLight ) * sunUp * max( uSunWarmth, 0.45 );
          vec3 sssNightTerm = nightSss * ( 0.45 + 0.55 * backLight );
          vec3 sssFinal = mix( sssDayTerm, sssNightTerm, clamp( uNightFactor, 0.0, 1.0 ) );

          // Rolling wind-crest sunlit highlight across meadow waves
          vec3 crestColor = mix( vec3( 0.18, 0.22, 0.06 ), vec3( 0.26, 0.17, 0.04 ), clamp( uGoldenFactor, 0.0, 1.0 ) );
          float crestSheen = vWindWave * tipMask * 0.14 * sunUp * ( 1.0 - clamp( uNightFactor, 0.0, 1.0 ) );

          diffuseColor.rgb += sssFinal * tipMask * 0.65 + crestColor * crestSheen;`
        );
    };

    mat.customProgramCacheKey = () => `painterly-sunlit-grass-v5-${cacheTag}`;
    mat.needsUpdate = true;
    return mat;
  }

  function createWildflowerMaterial() {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = sharedAnimUniforms.uTime;
      shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
      shader.uniforms.uGrassHeightScale = uGrassHeightScale;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aBladeT;
          uniform float uTime;
          uniform float uWindStrength;
          uniform float uGrassHeightScale;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float flowerHeightScale = mix( 1.0, uGrassHeightScale, 0.55 );
          transformed.y *= flowerHeightScale;`
        )
        .replace(
          '#include <project_vertex>',
          `vec4 worldPosF = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            worldPosF = instanceMatrix * worldPosF;
          #endif
          worldPosF = modelMatrix * worldPosF;

          float tBend = clamp( aBladeT, 0.0, 1.0 );
          tBend = tBend * tBend;
          float macroPhase = worldPosF.x * 0.72 + worldPosF.z * 0.48;
          float rollWave = sin( uTime * ( 1.35 + uWindStrength * 0.92 ) - macroPhase );
          float secondaryWave = sin( uTime * ( 2.25 + uWindStrength * 1.15 ) + worldPosF.x * 1.65 - worldPosF.z * 1.35 );
          float amp = 0.014 + uWindStrength * 0.040;
          float windX = ( rollWave * 0.62 + secondaryWave * 0.26 ) * amp;
          float windZ = cos( uTime * ( 1.12 + uWindStrength * 0.72 ) - macroPhase * 1.12 ) * amp * 0.36;

          worldPosF.x += windX * tBend;
          worldPosF.z += windZ * tBend;
          worldPosF.y -= abs( windX ) * 0.24 * tBend;

          vec4 mvPosition = viewMatrix * worldPosF;
          gl_Position = projectionMatrix * mvPosition;`
        );
    };
    mat.customProgramCacheKey = () => 'painterly-wildflower-v2';
    mat.needsUpdate = true;
    return mat;
  }

  // Exact FBM-warped grass transition mask matching the GPU ground shader + water bank feathering
  function evaluateGrassMaskAt(wx, wy, wz, normalY, hydrology, waterBankData, defaultGrass) {
    const macroFbm = organicNoise2D(wx * 0.92, wz * 0.92);
    const midFbm = organicNoise2D(wx * 2.45 + 5.3, wz * 2.45 - 3.7);
    const rawField = hydrology?.hasGrassTerrainTransition
      ? hydrology.sampleGrassProximityAt(wx, wz).blend
      : defaultGrass;
    const warped = rawField + (macroFbm - 0.5) * 0.64 + (midFbm - 0.5) * 0.24;
    let mask = THREE.MathUtils.smoothstep(warped, 0.22, 0.74);

    const slopeSteep = 1 - THREE.MathUtils.smoothstep(Math.abs(normalY), 0.36, 0.86);
    mask *= 1 - slopeSteep * 0.78;

    if (hydrology?.hasWater) {
      const lh = hydrology.sampleWaterLevelAt(wx, wz);
      if (lh.hasLocalWater) {
        const dy = wy - lh.waterY;
        if (dy <= 0.025) return 0;
        const noisyH = dy + (midFbm - 0.5) * 0.08;
        mask *= THREE.MathUtils.smoothstep(noisyH, 0.025, 0.34);
      }
    }

    // Horizontal organic shoreline feathering along MAT_AGUA banks
    if (waterBankData?.hasBanks && typeof waterBankData.sampleBankDistAt === 'function') {
      const bankDist = waterBankData.sampleBankDistAt(wx, wz);
      if (bankDist < 0.44) {
        const bankWarp = (midFbm - 0.5) * 0.14;
        mask *= THREE.MathUtils.smoothstep(bankDist + bankWarp, 0.04, 0.36);
      }
    }

    return THREE.MathUtils.clamp(mask, 0, 1);
  }

  function registerExternalGrassMesh(instMesh, maxCount = null) {
    if (!instMesh) return;
    const resolvedMax = maxCount ?? instMesh.count ?? 0;
    trackedGrassEntries.push({ mesh: instMesh, maxCount: resolvedMax });
  }

  function scatter({
    grassMeshes = [],
    lotFenceMeshes = [],
    terrainMeshes = [],
    asphaltMeshes = [],
    sidewalkMeshes = [],
    medianMeshes = [],
    rainGardenMeshes = [],
    hydrology = null,
    waterBankData = null,
    parentGroup,
    pathData = null,
    treeSoilData = null,
    siteBox = null,
    sceneRoot = null,
    modelScale = 1.0,
    initialConfig = null,
  }) {
    const allGrassMeshes = Array.from(new Set([...(grassMeshes || []), ...(lotFenceMeshes || [])]));
    if (allGrassMeshes.length === 0 || !parentGroup) {
      return { grassCount: 0, tallClumpCount: 0, flowerCount: 0, flowerPatches: [] };
    }

    const cfg = {
      ...DEFAULT_GRASS_CONFIG,
      densidadeFlores: 1.0,
      ...(initialConfig || {}),
    };

    // Build fast 2D distance fields around hardscape edges & building footprints (XZ projection)
    const hardscapeMeshes = [
      ...asphaltMeshes,
      ...sidewalkMeshes,
      ...medianMeshes,
      ...rainGardenMeshes,
    ];
    const hardscapeField = buildHardscapeFeatherField(hardscapeMeshes, siteBox);
    const buildingMeshes = sceneRoot ? collectBuildingMeshes(sceneRoot) : [];
    const buildingField = buildBuildingExclusionField(buildingMeshes, allGrassMeshes, siteBox, modelScale);

    const maxTotalInstances = 19000;
    const spilloverBudget = terrainMeshes.length > 0 ? 3800 : 0;
    const primaryBudget = maxTotalInstances - spilloverBudget;
    const maxTallClumps = 3600;
    const maxFlowerPool = 4600;
    const flowerBaseTarget = 1840;

    const meshEntries = [];
    let totalArea = 0;

    for (const mesh of allGrassMeshes) {
      if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
      let sampler;
      try {
        sampler = new MeshSurfaceSampler(mesh).build();
      } catch {
        continue;
      }
      mesh.updateMatrixWorld(true);
      const exactArea = computeUpwardSurfaceAreaXZ(mesh);
      const meshBox = new THREE.Box3().setFromObject(mesh);
      const meshSize = meshBox.getSize(new THREE.Vector3());
      const approxArea = Math.max(exactArea > 1e-4 ? exactArea : meshSize.x * meshSize.z, 0.08);
      totalArea += approxArea;
      meshEntries.push({ mesh, sampler, approxArea });
    }

    if (meshEntries.length === 0) {
      return { grassCount: 0, tallClumpCount: 0, flowerCount: 0, flowerPatches: [] };
    }

    const basePool = []; // [{ matrix, x, z }]
    const tallPool = []; // [{ matrix, x, z }]
    const flowerPool = []; // [{ matrix, color }]
    const flowerPatches = []; // [{ center: Vector3, radius, count }]
    const maxFlowerPatches = 24;

    const flowerPalette = [
      new THREE.Color(0xedd14c), // Field buttercup yellow
      new THREE.Color(0xf6e073), // Soft sunlit yellow
      new THREE.Color(0xf6f4ec), // Meadow daisy white
      new THREE.Color(0xf1eee2), // Warm cream-white
      new THREE.Color(0x9ca5e4), // Soft sky-lavender
      new THREE.Color(0xb89de0), // Delicate wild lilac
      new THREE.Color(0xe87b43), // Warm poppy orange accent
      new THREE.Color(0xde563a), // Coral-red meadow accent
    ];

    const registerFlowerPatchCenter = (wx, wy, wz, countAdded) => {
      for (let i = 0; i < flowerPatches.length; i += 1) {
        const p = flowerPatches[i];
        const d = Math.hypot(p.center.x - wx, p.center.z - wz);
        if (d < 0.72) {
          const total = p.count + countAdded;
          p.center.x = (p.center.x * p.count + wx * countAdded) / total;
          p.center.y = (p.center.y * p.count + wy * countAdded) / total;
          p.center.z = (p.center.z * p.count + wz * countAdded) / total;
          p.count = total;
          p.radius = Math.min(0.65, Math.max(p.radius, d * 0.65 + 0.18));
          return;
        }
      }
      if (flowerPatches.length < maxFlowerPatches) {
        flowerPatches.push({
          center: new THREE.Vector3(wx, wy, wz),
          radius: 0.24,
          count: countAdded,
        });
      }
    };

    // Evaluates combined edge feathering near MAT_CAMINHO, MAT_CALCADA, MAT_ASFALTO, trunks & MAT_AGUA
    const evaluateEdgeFeather = (wx, wz) => {
      let heightMul = 1.0;
      let keepProb = 1.0;
      let tallKeepProb = 1.0;
      let nearEdge = false;

      // 1. MAT_CAMINHO dirt path feathering
      if (pathData?.hasPath) {
        const pInfo = pathData.sampleAt(wx, wz);
        if (pInfo.inPath) {
          nearEdge = true;
          if (pInfo.centerCompact > 0.11) return null;
          const rimNoise = organicNoise2D(wx * 4.2 + 3.1, wz * 4.2 - 1.7);
          keepProb *= rimNoise * 0.30;
          heightMul *= 0.34 + rimNoise * 0.24;
          tallKeepProb = 0.0;
        } else if (pInfo.outsideDist < 0.24) {
          const edgeWarp = (organicNoise2D(wx * 3.4 - 2.1, wz * 3.4 + 4.7) - 0.5) * 0.08;
          const t = THREE.MathUtils.clamp((pInfo.outsideDist + edgeWarp) / 0.24, 0, 1);
          nearEdge = t < 0.55;
          heightMul *= THREE.MathUtils.lerp(0.42, 1.0, THREE.MathUtils.smoothstep(t, 0, 1));
          keepProb *= THREE.MathUtils.lerp(0.45, 1.0, t);
          tallKeepProb *= THREE.MathUtils.smoothstep(t, 0.35, 1.0);
        }
      }

      // 2. MAT_CALCADA, MAT_PASSEIO_URBANO, MAT_ASFALTO & hardscape curb setback/feathering
      if (hardscapeField.hasHardscape) {
        const hDist = hardscapeField.sampleDistAt(wx, wz);
        const hClear = Math.max(0.015, 0.04 * modelScale);
        if (hDist <= hClear) return null;
        if (hDist < 0.28) {
          const curbWarp = (organicNoise2D(wx * 4.6 + 8.1, wz * 4.6 - 5.3) - 0.5) * 0.07;
          const t = THREE.MathUtils.clamp((hDist + curbWarp) / 0.28, 0, 1);
          nearEdge = nearEdge || t < 0.55;
          heightMul *= THREE.MathUtils.lerp(0.36, 1.0, THREE.MathUtils.smoothstep(t, 0, 1));
          keepProb *= THREE.MathUtils.lerp(0.32, 1.0, t);
          tallKeepProb *= THREE.MathUtils.smoothstep(t, 0.42, 1.0);
        }
      }

      // 2.5 Building footprint exclusion (prevents tufts inside edifications & feathers along walls)
      if (buildingField.hasBuildings) {
        const bldgDist = buildingField.sampleDistAt(wx, wz);
        if (bldgDist <= buildingField.clearanceWorld) return null;
        if (bldgDist < buildingField.featherEndWorld) {
          const t = THREE.MathUtils.clamp(
            (bldgDist - buildingField.clearanceWorld) /
              Math.max(buildingField.featherEndWorld - buildingField.clearanceWorld, 1e-4),
            0,
            1
          );
          nearEdge = true;
          heightMul *= THREE.MathUtils.lerp(0.40, 1.0, THREE.MathUtils.smoothstep(t, 0, 1));
          keepProb *= THREE.MathUtils.lerp(0.38, 1.0, t);
          tallKeepProb *= THREE.MathUtils.smoothstep(t, 0.45, 1.0);
        }
      }

      // 3. Tree trunks (preserve organic exposed humus soil circle around trunks)
      if (treeSoilData?.hasTrees) {
        const tSoil = treeSoilData.sampleAt(wx, wz);
        if (tSoil) {
          if (tSoil.inTrunk) return null;
          keepProb *= tSoil.keepProb;
          heightMul *= tSoil.heightScale;
          tallKeepProb *= tSoil.tallKeepProb;
          if (tSoil.keepProb < 0.65) nearEdge = true;
        }
      }

      // 4. Water bank proximity feathering (MAT_AGUA)
      if (waterBankData?.hasBanks && typeof waterBankData.sampleBankDistAt === 'function') {
        const bDist = waterBankData.sampleBankDistAt(wx, wz);
        if (bDist < 0.04) return null;
        if (bDist < 0.36) {
          const bankNoise = (organicNoise2D(wx * 3.1 - 6.4, wz * 3.1 + 2.8) - 0.5) * 0.09;
          const t = THREE.MathUtils.clamp((bDist + bankNoise) / 0.36, 0, 1);
          nearEdge = nearEdge || t < 0.50;
          heightMul *= THREE.MathUtils.lerp(0.38, 1.0, THREE.MathUtils.smoothstep(t, 0, 1));
          keepProb *= THREE.MathUtils.lerp(0.35, 1.0, t);
          tallKeepProb *= THREE.MathUtils.smoothstep(t, 0.35, 1.0);
        }
      }

      return { heightMul, keepProb, tallKeepProb, nearEdge };
    };

    const tempPos = new THREE.Vector3();
    const tempNorm = new THREE.Vector3();
    const worldPos = new THREE.Vector3();
    const tuftPos = new THREE.Vector3();
    const worldNorm = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const tangentU = new THREE.Vector3();
    const tangentV = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const rotY = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();

    // Pass 1: Continuous painterly meadow carpet + organic FBM tall mounds + clustered wildflower beds
    for (const { mesh, sampler, approxArea } of meshEntries) {
      const share = totalArea > 0 ? approxArea / totalArea : 1 / meshEntries.length;
      const areaDesired = Math.round(approxArea * 820);
      const quota = Math.max(300, Math.round(primaryBudget * share));
      const targetCount = Math.min(quota, Math.max(300, areaDesired));

      normalMatrix.getNormalMatrix(mesh.matrixWorld);

      let accepted = 0;
      const maxAttempts = targetCount * 6;
      for (
        let attempt = 0;
        attempt < maxAttempts && accepted < targetCount && basePool.length < primaryBudget;
        attempt += 1
      ) {
        sampler.sample(tempPos, tempNorm);
        worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
        worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

        if (worldNorm.y < 0.55) continue;

        const gMask = evaluateGrassMaskAt(
          worldPos.x,
          worldPos.y,
          worldPos.z,
          worldNorm.y,
          hydrology,
          waterBankData,
          1.0
        );
        if (gMask <= 0.08 || Math.random() > gMask) continue;

        tangentU.set(1, 0, 0);
        if (Math.abs(worldNorm.x) > 0.9) tangentU.set(0, 0, 1);
        tangentV.crossVectors(worldNorm, tangentU).normalize();
        tangentU.crossVectors(tangentV, worldNorm).normalize();

        // Multi-scale FBM drives organic lush mounds vs lower grazed hollows (zero grid look)
        const macroFbm =
          organicNoise2D(worldPos.x * 0.48 + 11.7, worldPos.z * 0.48 - 8.3) * 0.68 +
          organicNoise2D(worldPos.x * 1.42 - 3.2, worldPos.z * 1.42 + 6.4) * 0.32;
        const densityBias = THREE.MathUtils.lerp(0.68, 1.0, THREE.MathUtils.smoothstep(macroFbm, 0.18, 0.72));
        if (Math.random() > densityBias) continue;

        const inTallPatch = macroFbm > 0.55 && gMask > 0.32;
        const fbmHeightWave = THREE.MathUtils.lerp(0.66, 1.38, THREE.MathUtils.smoothstep(macroFbm, 0.18, 0.84));
        const maskScale = THREE.MathUtils.lerp(0.44, 1.0, gMask);

        // Each tuft already fans 9–10 fine blades over a micro-radius, so lighter clumping avoids closed dark bushes
        const clumpSize =
          gMask > 0.58 && Math.random() < 0.38
            ? 2
            : 1;

        for (let c = 0; c < clumpSize && accepted < targetCount && basePool.length < primaryBudget; c += 1) {
          const jitterR = c === 0 ? 0 : 0.036 + Math.random() * 0.064;
          const jitterA = Math.random() * Math.PI * 2;
          tuftPos
            .copy(worldPos)
            .addScaledVector(tangentU, Math.cos(jitterA) * jitterR)
            .addScaledVector(tangentV, Math.sin(jitterA) * jitterR)
            .addScaledVector(worldNorm, -0.005);

          const feather = evaluateEdgeFeather(tuftPos.x, tuftPos.z);
          if (!feather || Math.random() > feather.keepProb) continue;

          quat.setFromUnitVectors(upVec, worldNorm);
          rotY.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
          quat.multiply(rotY);

          if (
            inTallPatch &&
            !feather.nearEdge &&
            tallPool.length < maxTallClumps &&
            Math.random() < 0.38 * feather.tallKeepProb
          ) {
            const tallStrength = THREE.MathUtils.smoothstep(macroFbm, 0.55, 0.80);
            const tallH =
              THREE.MathUtils.lerp(1.18, 1.72, Math.min(1, 0.22 + tallStrength * 0.52 + Math.random() * 0.42)) *
              feather.heightMul *
              maskScale;
            const tallXZ = (0.92 + Math.random() * 0.28) * (0.88 + 0.12 * maskScale);
            scale.set(tallXZ, tallH, tallXZ);
            mat4.compose(tuftPos, quat, scale);
            tallPool.push({ matrix: mat4.clone(), x: tuftPos.x, z: tuftPos.z });
            accepted += 1;
            continue;
          }

          const sXZ = (0.84 + Math.random() * 0.34) * (0.82 + 0.18 * maskScale);
          const sY = (0.72 + Math.random() * 0.48) * fbmHeightWave * maskScale * feather.heightMul;
          scale.set(sXZ, sY, sXZ);
          mat4.compose(tuftPos, quat, scale);

          basePool.push({ matrix: mat4.clone(), x: tuftPos.x, z: tuftPos.z });
          accepted += 1;
        }

        // Clustered wildflower beds (preserved & harmonized with hardscape/water feathering)
        if (gMask > 0.48 && flowerPool.length < maxFlowerPool) {
          const flowerBedN =
            organicNoise2D(worldPos.x * 0.66 - 14.3, worldPos.z * 0.66 + 7.9) * 0.68 +
            organicNoise2D(worldPos.x * 2.05 + 4.8, worldPos.z * 2.05 - 11.2) * 0.32;

          const centerTreeSoil = treeSoilData?.hasTrees ? treeSoilData.sampleAt(worldPos.x, worldPos.z) : null;
          const isDenseBed = flowerBedN > 0.55;
          const isTreeEdgeAccent = Boolean(centerTreeSoil?.onSoilEdge && !centerTreeSoil.inSoilCore);
          const spawnChance = isDenseBed
            ? 0.055 + (flowerBedN - 0.55) * 0.24
            : flowerBedN > 0.47
              ? 0.014
              : isTreeEdgeAccent
                ? 0.016 * centerTreeSoil.edgeStrength
                : 0.0;

          if (spawnChance > 0 && Math.random() < spawnChance) {
            if (pathData?.hasPath && pathData.sampleAt(worldPos.x, worldPos.z).inPath) continue;
            if (hardscapeField.hasHardscape && hardscapeField.sampleDistAt(worldPos.x, worldPos.z) < 0.14) continue;
            if (buildingField.hasBuildings && buildingField.sampleDistAt(worldPos.x, worldPos.z) < buildingField.featherEndWorld * 0.75) continue;
            if (centerTreeSoil && (centerTreeSoil.inTrunk || centerTreeSoil.inSoilCore)) continue;

            const bedSpeciesHash = organicNoise2D(worldPos.x * 0.45 + 29.1, worldPos.z * 0.45 - 17.4);
            const primarySpeciesIdx = Math.floor(bedSpeciesHash * (flowerPalette.length - 1)) % flowerPalette.length;
            const secondarySpeciesIdx = (primarySpeciesIdx + 2) % flowerPalette.length;
            const driftCount = isDenseBed
              ? 6 + Math.floor(Math.random() * 10)
              : isTreeEdgeAccent && flowerBedN <= 0.47
                ? 1 + Math.floor(Math.random() * 3)
                : 2 + Math.floor(Math.random() * 4);
            const spreadMax = isDenseBed ? 0.24 : isTreeEdgeAccent && flowerBedN <= 0.47 ? 0.10 : 0.13;
            let addedInDrift = 0;

            for (let f = 0; f < driftCount && flowerPool.length < maxFlowerPool; f += 1) {
              const fr = 0.015 + Math.pow(Math.random(), 0.72) * spreadMax;
              const fa = Math.random() * Math.PI * 2;
              tuftPos
                .copy(worldPos)
                .addScaledVector(tangentU, Math.cos(fa) * fr)
                .addScaledVector(tangentV, Math.sin(fa) * fr)
                .addScaledVector(worldNorm, -0.003);

              if (pathData?.hasPath && pathData.sampleAt(tuftPos.x, tuftPos.z).inPath) continue;
              if (hardscapeField.hasHardscape && hardscapeField.sampleDistAt(tuftPos.x, tuftPos.z) < 0.12) continue;
              if (buildingField.hasBuildings && buildingField.sampleDistAt(tuftPos.x, tuftPos.z) < buildingField.clearanceWorld * 1.4) continue;

              let treeFlowerScale = 1.0;
              if (treeSoilData?.hasTrees) {
                const fSoil = treeSoilData.sampleAt(tuftPos.x, tuftPos.z);
                if (fSoil) {
                  if (fSoil.inTrunk || fSoil.inSoilCore || Math.random() > fSoil.flowerKeepProb) continue;
                  treeFlowerScale = fSoil.flowerHeightScale;
                }
              }
              if (hydrology?.hasWater) {
                const lh = hydrology.sampleWaterLevelAt(tuftPos.x, tuftPos.z);
                if (lh.hasLocalWater && tuftPos.y <= lh.waterY + 0.04) continue;
              }
              if (waterBankData?.hasBanks && waterBankData.sampleBankDistAt(tuftPos.x, tuftPos.z) < 0.14) continue;

              quat.setFromUnitVectors(upVec, worldNorm);
              rotY.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
              quat.multiply(rotY);

              const tallBoost = inTallPatch ? 1.18 : 1.0;
              const fs = (0.76 + Math.random() * 0.60) * (0.72 + 0.28 * treeFlowerScale);
              const stemY = (0.78 + Math.random() * 0.82) * tallBoost * treeFlowerScale;
              scale.set(fs, stemY, fs);
              mat4.compose(tuftPos, quat, scale);

              const rCol = Math.random();
              const chosenColor =
                rCol < 0.70
                  ? flowerPalette[primarySpeciesIdx]
                  : rCol < 0.90
                    ? flowerPalette[secondarySpeciesIdx]
                    : flowerPalette[6 + (Math.random() < 0.5 ? 0 : 1)];

              flowerPool.push({ matrix: mat4.clone(), color: chosenColor });
              addedInDrift += 1;
            }

            if (addedInDrift >= 3) {
              registerFlowerPatchCenter(worldPos.x, worldPos.y, worldPos.z, addedInDrift);
            }
          }
        }
      }
    }

    // Pass 2: Seamless FBM-masked organic spillover onto MAT_TERRENO
    if (spilloverBudget > 0 && hydrology?.hasGrassTerrainTransition) {
      const perTerrainAttempts = Math.max(5400, Math.round(17000 / terrainMeshes.length));
      for (const tMesh of terrainMeshes) {
        if (basePool.length >= maxTotalInstances) break;
        if (!tMesh.geometry || !tMesh.geometry.attributes?.position) continue;
        let tSampler;
        try {
          tSampler = new MeshSurfaceSampler(tMesh).build();
        } catch {
          continue;
        }

        tMesh.updateMatrixWorld(true);
        normalMatrix.getNormalMatrix(tMesh.matrixWorld);

        for (let attempt = 0; attempt < perTerrainAttempts && basePool.length < maxTotalInstances; attempt += 1) {
          tSampler.sample(tempPos, tempNorm);
          worldPos.copy(tempPos).applyMatrix4(tMesh.matrixWorld);
          worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

          if (worldNorm.y < 0.52) continue;

          const gMask = evaluateGrassMaskAt(
            worldPos.x,
            worldPos.y,
            worldPos.z,
            worldNorm.y,
            hydrology,
            waterBankData,
            0.0
          );
          if (gMask <= 0.1 || Math.random() > gMask * 0.92) continue;

          tangentU.set(1, 0, 0);
          if (Math.abs(worldNorm.x) > 0.9) tangentU.set(0, 0, 1);
          tangentV.crossVectors(worldNorm, tangentU).normalize();
          tangentU.crossVectors(tangentV, worldNorm).normalize();

          const maskScale = THREE.MathUtils.lerp(0.38, 0.94, gMask);
          const spillClump = gMask > 0.45 && Math.random() < 0.55 ? 2 : 1;
          for (let c = 0; c < spillClump && basePool.length < maxTotalInstances; c += 1) {
            const jitterR = c === 0 ? 0 : 0.015 + Math.random() * 0.04;
            const jitterA = Math.random() * Math.PI * 2;
            tuftPos
              .copy(worldPos)
              .addScaledVector(tangentU, Math.cos(jitterA) * jitterR)
              .addScaledVector(tangentV, Math.sin(jitterA) * jitterR)
              .addScaledVector(worldNorm, -0.006);

            const feather = evaluateEdgeFeather(tuftPos.x, tuftPos.z);
            if (!feather || Math.random() > feather.keepProb) continue;

            quat.setFromUnitVectors(upVec, worldNorm);
            rotY.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
            quat.multiply(rotY);

            const sXZ = (0.78 + Math.random() * 0.48) * (0.74 + 0.26 * maskScale);
            const sY = (0.58 + Math.random() * 0.52) * maskScale * feather.heightMul;
            scale.set(sXZ, sY, sXZ);
            mat4.compose(tuftPos, quat, scale);

            basePool.push({ matrix: mat4.clone(), x: tuftPos.x, z: tuftPos.z });
          }
        }
      }
    }

    if (basePool.length === 0 && tallPool.length === 0) {
      return { grassCount: 0, tallClumpCount: 0, flowerCount: 0, flowerPatches: [] };
    }

    // Shuffle pools so adjusting densidadeGrama (40%..100%) via InstancedMesh.count thins uniformly across the site
    fisherYatesShuffleInPlace(basePool);
    fisherYatesShuffleInPlace(tallPool);
    fisherYatesShuffleInPlace(flowerPool);

    const tint = new THREE.Color();

    // 1. Primary sunlit painterly grass InstancedMesh
    if (basePool.length > 0) {
      const tuftGeo = createGrassTuftGeometry('base');
      const grassMat = createPainterlyGrassMaterial({ windScale: 1.0, cacheTag: 'base' });
      const instanced = new THREE.InstancedMesh(tuftGeo, grassMat, basePool.length);
      instanced.name = 'Procedural_MAT_GRAMA_Instanced';
      instanced.castShadow = false;
      instanced.receiveShadow = true;

      const texCols = new Float32Array(basePool.length * 3);
      const clayCols = new Float32Array(basePool.length * 3);

      for (let i = 0; i < basePool.length; i += 1) {
        const entry = basePool[i];
        instanced.setMatrixAt(i, entry.matrix);
        const patch = organicNoise2D(entry.x * 0.65 + 3.2, entry.z * 0.65 - 1.9);
        // Subtle sunlit hue/value modulation around white (multiplied by the painterly shader gradient)
        const h = THREE.MathUtils.lerp(0.18, 0.28, patch) + (Math.random() - 0.5) * 0.03;
        const s = THREE.MathUtils.lerp(0.08, 0.22, patch) + (Math.random() - 0.5) * 0.05;
        const l = THREE.MathUtils.lerp(0.84, 1.0, patch) + (Math.random() - 0.5) * 0.08;
        tint.setHSL(h, THREE.MathUtils.clamp(s, 0.04, 0.28), THREE.MathUtils.clamp(l, 0.74, 1.0));
        instanced.setColorAt(i, tint);

        texCols[i * 3] = tint.r;
        texCols[i * 3 + 1] = tint.g;
        texCols[i * 3 + 2] = tint.b;

        const cL = 0.87 + Math.random() * 0.07;
        clayCols[i * 3] = cL;
        clayCols[i * 3 + 1] = cL * 0.99;
        clayCols[i * 3 + 2] = cL * 0.96;
      }

      instanced.instanceMatrix.needsUpdate = true;
      if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

      instanced.userData.originalMaterial = grassMat;
      instanced.userData.isMeadowScatter = true;
      instanced.userData.isGlass = false;
      instanced.userData.isProceduralScatter = true;
      instanced.userData.texturedInstanceColors = texCols;
      instanced.userData.clayInstanceColors = clayCols;
      parentGroup.add(instanced);
      trackedGrassEntries.push({ mesh: instanced, maxCount: basePool.length });
      if (onRegisterGrassObject) onRegisterGrassObject(instanced);
    }

    // 2. Lush tall meadow clumps InstancedMesh
    if (tallPool.length > 0) {
      const tallGeo = createGrassTuftGeometry('tall');
      const tallMat = createPainterlyGrassMaterial({ windScale: 1.48, cacheTag: 'tall' });
      const instTall = new THREE.InstancedMesh(tallGeo, tallMat, tallPool.length);
      instTall.name = 'Procedural_MAT_GRAMA_TallClumps';
      instTall.castShadow = false;
      instTall.receiveShadow = true;

      const texCols = new Float32Array(tallPool.length * 3);
      const clayCols = new Float32Array(tallPool.length * 3);

      for (let i = 0; i < tallPool.length; i += 1) {
        const entry = tallPool[i];
        instTall.setMatrixAt(i, entry.matrix);
        const pN = organicNoise2D(entry.x * 0.82 - 5.4, entry.z * 0.82 + 7.1);
        const h = THREE.MathUtils.lerp(0.15, 0.26, pN) + (Math.random() - 0.5) * 0.03;
        const s = THREE.MathUtils.lerp(0.10, 0.26, pN) + (Math.random() - 0.5) * 0.05;
        const l = THREE.MathUtils.lerp(0.85, 1.0, pN) + (Math.random() - 0.5) * 0.07;
        tint.setHSL(h, THREE.MathUtils.clamp(s, 0.05, 0.30), THREE.MathUtils.clamp(l, 0.76, 1.0));
        instTall.setColorAt(i, tint);

        texCols[i * 3] = tint.r;
        texCols[i * 3 + 1] = tint.g;
        texCols[i * 3 + 2] = tint.b;

        const cL = 0.86 + Math.random() * 0.08;
        clayCols[i * 3] = cL;
        clayCols[i * 3 + 1] = cL * 0.99;
        clayCols[i * 3 + 2] = cL * 0.96;
      }

      instTall.instanceMatrix.needsUpdate = true;
      if (instTall.instanceColor) instTall.instanceColor.needsUpdate = true;

      instTall.userData.originalMaterial = tallMat;
      instTall.userData.isMeadowScatter = true;
      instTall.userData.isGlass = false;
      instTall.userData.texturedInstanceColors = texCols;
      instTall.userData.clayInstanceColors = clayCols;
      parentGroup.add(instTall);
      trackedGrassEntries.push({ mesh: instTall, maxCount: tallPool.length });
      if (onRegisterGrassObject) onRegisterGrassObject(instTall);
    }

    // 3. Clustered wildflower InstancedMesh
    let baseFlowerCount = 0;
    if (flowerPool.length > 0) {
      const flowerGeo = createWildflowerGeometry();
      const flowerMat = createWildflowerMaterial();
      const instFlowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerPool.length);
      instFlowers.name = 'Procedural_MAT_GRAMA_Wildflowers';
      instFlowers.castShadow = false;
      instFlowers.receiveShadow = true;

      const texCols = new Float32Array(flowerPool.length * 3);
      const clayCols = new Float32Array(flowerPool.length * 3);
      const fTint = new THREE.Color();

      for (let i = 0; i < flowerPool.length; i += 1) {
        instFlowers.setMatrixAt(i, flowerPool[i].matrix);
        fTint.copy(flowerPool[i].color).offsetHSL((Math.random() - 0.5) * 0.018, 0, (Math.random() - 0.5) * 0.06);
        instFlowers.setColorAt(i, fTint);

        texCols[i * 3] = fTint.r;
        texCols[i * 3 + 1] = fTint.g;
        texCols[i * 3 + 2] = fTint.b;

        const cL = 0.89 + Math.random() * 0.07;
        clayCols[i * 3] = cL;
        clayCols[i * 3 + 1] = cL * 0.99;
        clayCols[i * 3 + 2] = cL * 0.965;
      }

      instFlowers.instanceMatrix.needsUpdate = true;
      if (instFlowers.instanceColor) instFlowers.instanceColor.needsUpdate = true;

      baseFlowerCount = Math.min(
        flowerPool.length,
        Math.max(Math.round(flowerPool.length / 2.5), Math.min(flowerBaseTarget, flowerPool.length))
      );
      instFlowers.count = THREE.MathUtils.clamp(
        Math.round(baseFlowerCount * cfg.densidadeFlores),
        0,
        flowerPool.length
      );

      instFlowers.userData.originalMaterial = flowerMat;
      instFlowers.userData.isMeadowScatter = true;
      instFlowers.userData.isGlass = false;
      instFlowers.userData.maxFlowerPool = flowerPool.length;
      instFlowers.userData.texturedInstanceColors = texCols;
      instFlowers.userData.clayInstanceColors = clayCols;
      parentGroup.add(instFlowers);

      trackedFlowerMesh = instFlowers;
      trackedFlowerBaseCount = baseFlowerCount;
      trackedFlowerMaxPool = flowerPool.length;

      if (onRegisterGrassObject) onRegisterGrassObject(instFlowers);
      if (onSetFlowerMesh) onSetFlowerMesh(instFlowers, baseFlowerCount);
    }

    // 4. Subtle nocturnal fireflies hovering gently above MAT_GRAMA (1 THREE.Points draw call, 35–70 particles)
    let fireflyCount = 0;
    if (basePool.length > 0 && Number(cfg.densidadeGrama ?? 1.0) > 0) {
      trackedFireflies = createFirefliesPoints(basePool, totalArea, parentGroup);
      fireflyCount = trackedFireflies?.geometry?.attributes?.position?.count || 0;
      trackedFireflyMaxCount = fireflyCount;
    }

    // Fallback patch for butterflies when grass exists with few blooms
    if (flowerPatches.length === 0 && basePool.length > 0) {
      const stride = Math.max(1, Math.floor(basePool.length / 6));
      for (let i = 0; i < basePool.length && flowerPatches.length < 6; i += stride) {
        const p = new THREE.Vector3().setFromMatrixPosition(basePool[i].matrix);
        flowerPatches.push({ center: p, radius: 0.35, count: 1 });
      }
    }

    applyConfig(cfg, { isContoursEnabled: false, isClayMode: false });

    return {
      grassCount: basePool.length,
      tallClumpCount: tallPool.length,
      flowerCount: baseFlowerCount,
      fireflyCount,
      flowerPatches,
    };
  }

  function pointToEdgesDistXZ(px, pz, edges) {
    let minSq = Infinity;
    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      const abx = e.bx - e.ax;
      const abz = e.bz - e.az;
      const lenSq = abx * abx + abz * abz;
      let t = 0;
      if (lenSq > 1e-8) {
        t = THREE.MathUtils.clamp(((px - e.ax) * abx + (pz - e.az) * abz) / lenSq, 0, 1);
      }
      const dx = px - (e.ax + abx * t);
      const dz = pz - (e.az + abz * t);
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
  }

  /**
   * Scatters low manicured grass / vegetation on MAT_CANTEIRO medians while
   * respecting the 0.15 m inner setback from the procedural concrete curb.
   */
  function scatterMedianGrass({
    medianMeshes = [],
    curbEdges = [],
    modelScale = 1.0,
    parentGroup,
    treeSoilData = null,
    initialConfig = null,
  } = {}) {
    if (!medianMeshes || medianMeshes.length === 0 || !parentGroup) return 0;

    const curbSetback = 0.15 * modelScale; // Recuo interno exato de 0.15 m da guia
    const featherEnd = 0.26 * modelScale;
    const maxMedianInstances = 4200;
    const pool = [];

    const tempPos = new THREE.Vector3();
    const tempNorm = new THREE.Vector3();
    const worldPos = new THREE.Vector3();
    const worldNorm = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion();
    const rotY = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();

    for (const mesh of medianMeshes) {
      if (!mesh.geometry?.attributes?.position || pool.length >= maxMedianInstances) continue;
      let sampler;
      try {
        sampler = new MeshSurfaceSampler(mesh).build();
      } catch {
        continue;
      }
      mesh.updateMatrixWorld(true);
      normalMatrix.getNormalMatrix(mesh.matrixWorld);
      const mBox = new THREE.Box3().setFromObject(mesh);
      const mSize = mBox.getSize(new THREE.Vector3());
      const approxArea = Math.max(mSize.x * mSize.z, 0.05);
      const target = Math.min(maxMedianInstances - pool.length, Math.max(120, Math.round(approxArea * 950)));
      const maxAttempts = target * 5;

      let accepted = 0;
      for (let a = 0; a < maxAttempts && accepted < target && pool.length < maxMedianInstances; a += 1) {
        sampler.sample(tempPos, tempNorm);
        worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
        worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();
        if (worldNorm.y < 0.65) continue;

        let edgeMul = 1.0;
        if (curbEdges.length > 0) {
          const edgeDist = pointToEdgesDistXZ(worldPos.x, worldPos.z, curbEdges);
          if (edgeDist < curbSetback) continue;
          edgeMul = THREE.MathUtils.lerp(0.58, 1.0, THREE.MathUtils.smoothstep(edgeDist, curbSetback, featherEnd));
        }

        if (treeSoilData?.hasTrees) {
          const soil = treeSoilData.sampleAt(worldPos.x, worldPos.z);
          if (soil && (soil.inTrunk || soil.inSoilCore || Math.random() > soil.keepProb)) continue;
        }

        const macroN = organicNoise2D(worldPos.x * 0.9 + 4.3, worldPos.z * 0.9 - 2.7);
        quat.setFromUnitVectors(upVec, worldNorm);
        rotY.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
        quat.multiply(rotY);

        const sXZ = (0.82 + Math.random() * 0.30) * (0.86 + 0.14 * edgeMul);
        const sY = (0.56 + Math.random() * 0.34) * THREE.MathUtils.lerp(0.84, 1.18, macroN) * edgeMul;
        scale.set(sXZ, sY, sXZ);
        worldPos.addScaledVector(worldNorm, -0.004 * modelScale);
        mat4.compose(worldPos, quat, scale);
        pool.push({ matrix: mat4.clone(), x: worldPos.x, z: worldPos.z });
        accepted += 1;
      }
    }

    if (pool.length === 0) return 0;
    fisherYatesShuffleInPlace(pool);

    const geo = createGrassTuftGeometry('base');
    const mat = createPainterlyGrassMaterial({ windScale: 0.92, cacheTag: 'median' });
    const inst = new THREE.InstancedMesh(geo, mat, pool.length);
    inst.name = 'Procedural_MAT_CANTEIRO_Grass';
    inst.castShadow = false;
    inst.receiveShadow = true;

    const texCols = new Float32Array(pool.length * 3);
    const clayCols = new Float32Array(pool.length * 3);
    const tint = new THREE.Color();

    for (let i = 0; i < pool.length; i += 1) {
      const entry = pool[i];
      inst.setMatrixAt(i, entry.matrix);
      const pN = organicNoise2D(entry.x * 0.95 + 1.9, entry.z * 0.95 - 4.1);
      tint.setHSL(
        THREE.MathUtils.lerp(0.18, 0.27, pN) + (Math.random() - 0.5) * 0.025,
        THREE.MathUtils.clamp(THREE.MathUtils.lerp(0.12, 0.24, pN), 0.06, 0.28),
        THREE.MathUtils.clamp(THREE.MathUtils.lerp(0.84, 0.98, pN), 0.78, 1.0)
      );
      inst.setColorAt(i, tint);
      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;
      const cL = 0.88 + Math.random() * 0.07;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.96;
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.originalMaterial = mat;
    inst.userData.isMeadowScatter = true;
    inst.userData.isMedianGrass = true;
    inst.userData.isGlass = false;
    inst.userData.texturedInstanceColors = texCols;
    inst.userData.clayInstanceColors = clayCols;

    parentGroup.add(inst);
    trackedMedianGrassEntries.push({ mesh: inst, maxCount: pool.length });
    if (onRegisterGrassObject) onRegisterGrassObject(inst);

    applyConfig(initialConfig || lastGrassConfig, {
      isContoursEnabled: lastIsContoursEnabled,
      isClayMode: lastIsClayMode,
    });
    return pool.length;
  }

  function scatterManualRainGarden({
    meshes = [],
    borderEdges = [],
    modelScale = 1.0,
    parentGroup,
    treeSoilData = null,
    initialConfig = null,
  } = {}) {
    trackedManualRainGarden?.dispose?.();
    trackedManualRainGarden = null;
    if (!meshes || meshes.length === 0 || !parentGroup) return 0;

    trackedManualRainGarden = buildRainGardenVegetationSet({
      meshes,
      borderEdges,
      modelScale,
      parentGroup,
      treeSoilData,
      createGrassTuftGeometry,
      createWildflowerGeometry,
      createPainterlyGrassMaterial,
      organicNoise2D,
      sharedAnimUniforms,
      tagPrefix: 'MAT_JARDIM_CHUVA',
    });
    applyConfig(initialConfig || lastGrassConfig, {
      isContoursEnabled: lastIsContoursEnabled,
      isClayMode: lastIsClayMode,
    });
    return trackedManualRainGarden.totalCount;
  }

  function scatterAutoRainGarden({
    meshes = [],
    borderEdges = [],
    modelScale = 1.0,
    parentGroup,
    treeSoilData = null,
    initialConfig = null,
  } = {}) {
    trackedAutoRainGarden?.dispose?.();
    trackedAutoRainGarden = null;
    if (!meshes || meshes.length === 0 || !parentGroup) return 0;

    trackedAutoRainGarden = buildRainGardenVegetationSet({
      meshes,
      borderEdges,
      modelScale,
      parentGroup,
      treeSoilData,
      createGrassTuftGeometry,
      createWildflowerGeometry,
      createPainterlyGrassMaterial,
      organicNoise2D,
      sharedAnimUniforms,
      tagPrefix: 'AutoRainGarden',
    });
    applyConfig(initialConfig || lastGrassConfig, {
      isContoursEnabled: lastIsContoursEnabled,
      isClayMode: lastIsClayMode,
    });
    return trackedAutoRainGarden.totalCount;
  }

  function applyConfig(config, { isContoursEnabled = false, isClayMode = false } = {}) {
    const grassCfg = normalizeGrassConfig(config);
    uGrassHeightScale.value = grassCfg.alturaGrama;

    lastGrassConfig = { ...(config || {}), ...grassCfg };
    lastIsContoursEnabled = Boolean(isContoursEnabled);
    lastIsClayMode = Boolean(isClayMode);

    const hideForContours = Boolean(isContoursEnabled && config?.ocultarGramaCurvas);
    const showGrass = Boolean(config?.grama !== false) && !hideForContours;
    const showMedianGrass = Boolean(config?.canteiroVivo !== false) && !hideForContours;
    const showManualRainGarden = !hideForContours;
    const showAutoRainGarden = Boolean(config?.jardimChuvaPasseio !== false) && !hideForContours;

    for (const entry of trackedGrassEntries) {
      const mesh = entry.mesh;
      if (!mesh) continue;
      const desiredCount = THREE.MathUtils.clamp(
        Math.round(entry.maxCount * grassCfg.densidadeGrama * qualityGrassDensityMult),
        0,
        entry.maxCount
      );
      mesh.count = desiredCount;
      mesh.visible = (mesh.userData?.hideInClayMode ? !isClayMode && showGrass : showGrass) && desiredCount > 0;
    }

    for (const entry of trackedMedianGrassEntries) {
      const mesh = entry.mesh;
      if (!mesh) continue;
      const desiredCount = THREE.MathUtils.clamp(
        Math.round(entry.maxCount * grassCfg.densidadeGrama * qualityGrassDensityMult),
        0,
        entry.maxCount
      );
      mesh.count = desiredCount;
      mesh.visible = showMedianGrass && desiredCount > 0;
    }

    const syncRainGardenEntries = (set, visible) => {
      if (!set?.entries) return;
      for (const entry of set.entries) {
        const mesh = entry.mesh;
        if (!mesh) continue;
        const desired = THREE.MathUtils.clamp(
          Math.round(entry.maxCount * qualityGrassDensityMult),
          0,
          entry.maxCount
        );
        mesh.count = desired;
        mesh.visible = visible && desired > 0;
      }
    };
    syncRainGardenEntries(trackedManualRainGarden, showManualRainGarden);
    syncRainGardenEntries(trackedAutoRainGarden, showAutoRainGarden);

    if (trackedFlowerMesh) {
      const flowerDensity = Number.isFinite(Number(config?.densidadeFlores))
        ? Number(config.densidadeFlores)
        : 1.0;
      const desiredFlowers = THREE.MathUtils.clamp(
        Math.round(trackedFlowerBaseCount * flowerDensity * qualityGrassDensityMult),
        0,
        trackedFlowerMaxPool
      );
      trackedFlowerMesh.count = desiredFlowers;
      trackedFlowerMesh.visible = showGrass && desiredFlowers > 0;
    }

    syncFirefliesState();
  }

  function setQualityMultipliers({ grassDensityMult = 1.0, particlesMult = 1.0 } = {}) {
    const parsedGrass = Number(grassDensityMult);
    const parsedParticles = Number(particlesMult);
    qualityGrassDensityMult = Number.isFinite(parsedGrass)
      ? THREE.MathUtils.clamp(parsedGrass, 0.05, 1.0)
      : 1.0;
    qualityParticlesMult = Number.isFinite(parsedParticles)
      ? THREE.MathUtils.clamp(parsedParticles, 0.0, 1.0)
      : 1.0;
    applyConfig(lastGrassConfig, {
      isContoursEnabled: lastIsContoursEnabled,
      isClayMode: lastIsClayMode,
    });
  }

  function setParkClearZones(zones = []) {
    const arr = uParkClearZones.value;
    const count = Math.min(Array.isArray(zones) ? zones.length : 0, MAX_PARK_CLEAR_ZONES);
    for (let i = 0; i < count; i += 1) {
      const z = zones[i];
      arr[i].set(Number(z.x) || 0, Number(z.z) || 0, Math.max(Number(z.radius) || 0.12, 0.05));
    }
    uParkClearCount.value = count;
  }

  function updateFireflies(sunElevationDeg) {
    if (Number.isFinite(sunElevationDeg)) {
      lastSunElevationDeg = sunElevationDeg;
    }
    syncFirefliesState();
  }

  function onModelDisposed() {
    trackedGrassEntries = [];
    trackedMedianGrassEntries = [];
    trackedManualRainGarden?.dispose?.();
    trackedManualRainGarden = null;
    trackedAutoRainGarden?.dispose?.();
    trackedAutoRainGarden = null;
    trackedFlowerMesh = null;
    trackedFlowerBaseCount = 0;
    trackedFlowerMaxPool = 0;
    trackedFireflies = null;
    trackedFireflyMaxCount = 0;
    uParkClearCount.value = 0;
  }

  function dispose() {
    onModelDisposed();
  }

  return {
    uGrassHeightScale,
    whiteMeadowMaterial,
    createTuftGeometry: createGrassTuftGeometry,
    createGrassMaterial: createPainterlyGrassMaterial,
    registerExternalGrassMesh,
    scatter,
    scatterMedianGrass,
    scatterManualRainGarden,
    scatterAutoRainGarden,
    applyConfig,
    setQualityMultipliers,
    setParkClearZones,
    updateFireflies,
    onModelDisposed,
    dispose,
  };
}
