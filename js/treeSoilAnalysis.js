// ============================================================================
// Tree Base Soil & Trunk Component Analysis (js/treeSoilAnalysis.js)
// Splits merged trunk meshes and builds Float DataTexture for understory soil.
// ============================================================================

import * as THREE from 'three';
import { MAX_TREE_SOIL_BASES, hash21JS, organicNoise2D } from './textures.js';

// Split a potentially merged SketchUp mesh into individual spatially connected world components
export function extractMeshConnectedComponentsWorld(mesh, weldScale = 50) {
  const geom = mesh?.geometry;
  const posAttr = geom?.attributes?.position;
  if (!posAttr || posAttr.count < 3) return [];

  mesh.updateMatrixWorld(true);
  const vCount = posAttr.count;
  const worldCoords = new Float32Array(vCount * 3);
  const v = new THREE.Vector3();

  // Map welded spatial vertex keys to compact Union-Find node indices
  const weldMap = new Map();
  const vertToNode = new Int32Array(vCount);
  let nodeCount = 0;

  for (let i = 0; i < vCount; i += 1) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
    worldCoords[i * 3] = v.x;
    worldCoords[i * 3 + 1] = v.y;
    worldCoords[i * 3 + 2] = v.z;

    const key = `${Math.round(v.x * weldScale)},${Math.round(v.y * weldScale)},${Math.round(v.z * weldScale)}`;
    let nid = weldMap.get(key);
    if (nid === undefined) {
      nid = nodeCount;
      nodeCount += 1;
      weldMap.set(key, nid);
    }
    vertToNode[i] = nid;
  }

  const parent = new Int32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) parent[i] = i;

  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (parent[c] !== r) {
      const next = parent[c];
      parent[c] = r;
      c = next;
    }
    return r;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const indexAttr = geom.index;
  if (indexAttr) {
    const arr = indexAttr.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const n0 = vertToNode[arr[i]];
      const n1 = vertToNode[arr[i + 1]];
      const n2 = vertToNode[arr[i + 2]];
      unite(n0, n1);
      unite(n1, n2);
    }
  } else {
    for (let i = 0; i + 2 < vCount; i += 3) {
      const n0 = vertToNode[i];
      const n1 = vertToNode[i + 1];
      const n2 = vertToNode[i + 2];
      unite(n0, n1);
      unite(n1, n2);
    }
  }

  const groups = new Map();
  for (let i = 0; i < vCount; i += 1) {
    const root = find(vertToNode[i]);
    let g = groups.get(root);
    if (!g) {
      g = {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        verts: [],
      };
      groups.set(root, g);
    }
    const wx = worldCoords[i * 3];
    const wy = worldCoords[i * 3 + 1];
    const wz = worldCoords[i * 3 + 2];
    if (wx < g.minX) g.minX = wx;
    if (wx > g.maxX) g.maxX = wx;
    if (wy < g.minY) g.minY = wy;
    if (wy > g.maxY) g.maxY = wy;
    if (wz < g.minZ) g.minZ = wz;
    if (wz > g.maxZ) g.maxZ = wz;
    g.verts.push(wx, wy, wz);
  }

  const components = [];
  for (const g of groups.values()) {
    const height = g.maxY - g.minY;
    const spanX = g.maxX - g.minX;
    const spanZ = g.maxZ - g.minZ;
    if (g.verts.length < 9 || height < 0.04) continue;

    // Extract accurate ground-contact center & base radius from bottom ~14% of trunk vertices
    const bottomBandY = g.minY + Math.max(0.06, height * 0.14);
    let bSumX = 0;
    let bSumZ = 0;
    let bCount = 0;
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinZ = Infinity;
    let bMaxZ = -Infinity;

    for (let k = 0; k < g.verts.length; k += 3) {
      const vx = g.verts[k];
      const vy = g.verts[k + 1];
      const vz = g.verts[k + 2];
      if (vy <= bottomBandY) {
        bSumX += vx;
        bSumZ += vz;
        bCount += 1;
        if (vx < bMinX) bMinX = vx;
        if (vx > bMaxX) bMaxX = vx;
        if (vz < bMinZ) bMinZ = vz;
        if (vz > bMaxZ) bMaxZ = vz;
      }
    }

    const fullCenterX = (g.minX + g.maxX) * 0.5;
    const fullCenterZ = (g.minZ + g.maxZ) * 0.5;
    const fullRadius = Math.max(spanX, spanZ) * 0.5;
    const baseX = bCount >= 2 ? bSumX / bCount : fullCenterX;
    const baseZ = bCount >= 2 ? bSumZ / bCount : fullCenterZ;
    const bottomRadius =
      bCount >= 2 ? Math.max(bMaxX - bMinX, bMaxZ - bMinZ) * 0.5 : fullRadius;

    components.push({
      x: baseX,
      z: baseZ,
      fullCenterX,
      fullCenterZ,
      minY: g.minY,
      maxY: g.maxY,
      height,
      trunkRadius: Math.max(bottomRadius, 0.025),
      fullRadius: Math.max(fullRadius, 0.03),
    });
  }

  return components;
}

// Automatically detect individual tree trunk bases (MAT_TRONCO, MAT_TRONCO_CLARO / TRONCO_CLARO_)
// and build a lightweight RGBA Float DataTexture (x, z, radius, intensity) + CPU spatial sampler
// for seamless organic understory soil patches & grass thinning on MAT_GRAMA.
export function extractTreeBaseSoilData(trunkPreMeshes, canopyPreMeshes, siteBox, { emptyTreeBaseTexture, disposableTextures = [], onSetTreeSoilTexture } = {}) {
  if (!trunkPreMeshes || trunkPreMeshes.length === 0) {
    return {
      hasTrees: false,
      count: 0,
      legibleCount: 0,
      subtleCount: 0,
      texWidth: 1,
      texture: emptyTreeBaseTexture,
      bases: [],
      sampleAt: () => null,
    };
  }

  const rawTrunks = [];
  for (const mesh of trunkPreMeshes) {
    const comps = extractMeshConnectedComponentsWorld(mesh, 50);
    for (const c of comps) {
      rawTrunks.push(c);
    }
  }

  if (rawTrunks.length === 0) {
    return {
      hasTrees: false,
      count: 0,
      legibleCount: 0,
      subtleCount: 0,
      texWidth: 1,
      texture: emptyTreeBaseTexture,
      bases: [],
      sampleAt: () => null,
    };
  }

  // Deduplicate closely overlapping sub-meshes belonging to the same trunk base
  const mergedTrunks = [];
  for (const t of rawTrunks) {
    let merged = false;
    for (const m of mergedTrunks) {
      const dist = Math.hypot(m.x - t.x, m.z - t.z);
      if (dist < Math.max(0.11, Math.min(m.trunkRadius, t.trunkRadius) * 1.4)) {
        const w1 = m.trunkRadius + 0.05;
        const w2 = t.trunkRadius + 0.05;
        m.x = (m.x * w1 + t.x * w2) / (w1 + w2);
        m.z = (m.z * w1 + t.z * w2) / (w1 + w2);
        m.minY = Math.min(m.minY, t.minY);
        m.maxY = Math.max(m.maxY, t.maxY);
        m.height = m.maxY - m.minY;
        m.trunkRadius = Math.max(m.trunkRadius, t.trunkRadius);
        m.fullRadius = Math.max(m.fullRadius, t.fullRadius);
        merged = true;
        break;
      }
    }
    if (!merged) mergedTrunks.push({ ...t });
  }

  // Extract canopy footprints (supporting both individual and merged canopy meshes) to inform organic soil spread
  const canopies = [];
  if (canopyPreMeshes && canopyPreMeshes.length > 0) {
    for (const cMesh of canopyPreMeshes) {
      const comps = extractMeshConnectedComponentsWorld(cMesh, 25);
      for (const c of comps) {
        canopies.push({
          x: c.fullCenterX,
          z: c.fullCenterZ,
          maxY: c.maxY,
          radius: c.fullRadius,
        });
      }
    }
  }

  const siteSize = siteBox && !siteBox.isEmpty() ? siteBox.getSize(new THREE.Vector3()) : new THREE.Vector3(10, 4, 10);
  const siteSpan = Math.max(siteSize.x, siteSize.z, 1.0);

  // Rank trunk sizes so larger/thicker trunks are naturally prioritized in the ~70% legible soil group
  const sizeMetrics = mergedTrunks.map((t) => t.trunkRadius * 0.68 + t.height * 0.32);
  let minMetric = Infinity;
  let maxMetric = -Infinity;
  for (const sm of sizeMetrics) {
    if (sm < minMetric) minMetric = sm;
    if (sm > maxMetric) maxMetric = sm;
  }
  const metricSpan = Math.max(maxMetric - minMetric, 1e-4);

  const bases = [];
  let legibleCount = 0;
  let subtleCount = 0;

  for (let i = 0; i < mergedTrunks.length; i += 1) {
    const t = mergedTrunks[i];
    const sizeRank = mergedTrunks.length > 1 ? (sizeMetrics[i] - minMetric) / metricSpan : 0.72;

    // Match nearest overhanging canopy if present
    let bestCanopy = null;
    let bestCanopyDist = Infinity;
    for (const c of canopies) {
      if (c.maxY <= t.minY + 0.12) continue;
      const d = Math.hypot(c.x - t.x, c.z - t.z);
      const maxMatchDist = Math.max(0.32, c.radius * 1.15);
      if (d < maxMatchDist && d < bestCanopyDist) {
        bestCanopyDist = d;
        bestCanopy = c;
      }
    }

    // Deterministic position hash (reproducible per tree across reloads)
    const qx = Math.round(t.x * 40) * 0.37;
    const qz = Math.round(t.z * 40) * 0.37;
    const h1 = hash21JS(qx + 17.3, qz - 11.9);
    const h2 = hash21JS(qx * 1.91 - 5.4, qz * 1.91 + 23.1);

    // ~70% legible patches prioritizing thicker/larger trunks; ~30% subtle or near-zero
    const score = h1 * 0.66 + sizeRank * 0.34;
    let intensity = 0.0;
    let radiusMul = 1.0;

    if (score >= 0.30) {
      intensity = THREE.MathUtils.lerp(0.68, 1.0, THREE.MathUtils.clamp((score - 0.30) / 0.70, 0, 1));
      legibleCount += 1;
    } else if (score >= 0.12) {
      intensity = THREE.MathUtils.lerp(0.14, 0.34, (score - 0.12) / 0.18);
      radiusMul = 0.78;
      subtleCount += 1;
    } else {
      intensity = 0.04;
      radiusMul = 0.66;
      subtleCount += 1;
    }

    const rFromTrunk = t.trunkRadius * 3.6 + 0.15;
    const rFromCanopy = bestCanopy ? bestCanopy.radius * 0.54 : Math.max(rFromTrunk, t.height * 0.19);
    let radius = bestCanopy ? THREE.MathUtils.lerp(rFromTrunk, rFromCanopy, 0.46) : rFromTrunk;
    radius *= (0.84 + h2 * 0.34) * radiusMul;

    const minR = Math.max(0.16, t.trunkRadius * 2.2);
    const maxR = Math.min(siteSpan * 0.18, Math.max(0.62, t.trunkRadius * 6.8));
    radius = THREE.MathUtils.clamp(radius, minR, Math.max(minR, maxR));

    bases.push({
      x: t.x,
      z: t.z,
      radius,
      intensity,
      trunkRadius: t.trunkRadius,
    });
  }

  // Cap to MAX_TREE_SOIL_BASES prioritizing most visually prominent trees
  if (bases.length > MAX_TREE_SOIL_BASES) {
    bases.sort((a, b) => b.intensity * b.radius - a.intensity * a.radius);
    bases.length = MAX_TREE_SOIL_BASES;
  }

  const count = bases.length;
  const texWidth = Math.max(1, count);
  const texData = new Float32Array(texWidth * 4);
  for (let i = 0; i < count; i += 1) {
    const b = bases[i];
    texData[i * 4] = b.x;
    texData[i * 4 + 1] = b.z;
    texData[i * 4 + 2] = b.radius;
    texData[i * 4 + 3] = b.intensity;
  }

  const texture = new THREE.DataTexture(texData, texWidth, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  disposableTextures.push(texture);
  if (onSetTreeSoilTexture) onSetTreeSoilTexture(texture);

  // CPU spatial sampler using identical organicNoise2D (matching GLSL fbm2D) so grass thinning aligns with shader edges
  function sampleAt(wx, wz) {
    let keepProb = 1.0;
    let tallKeepProb = 1.0;
    let heightScale = 1.0;
    let flowerKeepProb = 1.0;
    let flowerHeightScale = 1.0;
    let inTrunk = false;
    let inSoilCore = false;
    let onSoilEdge = false;
    let maxSoilEdgeStrength = 0.0;

    for (let i = 0; i < count; i += 1) {
      const b = bases[i];
      const dx = wx - b.x;
      const dz = wz - b.z;
      const maxCheckR = b.radius * 1.48;
      const dSq = dx * dx + dz * dz;
      if (dSq >= maxCheckR * maxCheckR) continue;

      const d = Math.sqrt(dSq);
      if (d < b.trunkRadius * 1.05) {
        inTrunk = true;
        return {
          inTrunk: true,
          inSoilCore: true,
          onSoilEdge: false,
          edgeStrength: 0,
          keepProb: 0,
          tallKeepProb: 0,
          heightScale: 0,
          flowerKeepProb: 0,
          flowerHeightScale: 0,
        };
      }

      if (b.intensity <= 0.05) continue;

      const dirWarp = organicNoise2D(wx * 2.15 + b.x * 1.37, wz * 2.15 + b.z * 1.37);
      const edgeDetail = organicNoise2D(wx * 5.6 + 7.3, wz * 5.6 - 4.1);
      const organicRadius = b.radius * (0.72 + dirWarp * 0.54 + (edgeDetail - 0.5) * 0.22);
      const normDist = d / Math.max(organicRadius, 0.04);

      if (normDist >= 1.15) continue;

      const eff = b.intensity;
      if (normDist < 0.55) {
        // Immediate core around trunk: suppress most grass tufts to expose organic soil clearly
        if (eff > 0.42) inSoilCore = true;
        const coreRatio = normDist / 0.55;
        const localKeep = THREE.MathUtils.lerp(1.0, 0.04 + coreRatio * 0.09, eff);
        const localH = THREE.MathUtils.lerp(1.0, 0.36 + coreRatio * 0.16, eff);
        keepProb = Math.min(keepProb, localKeep);
        tallKeepProb = Math.min(tallKeepProb, THREE.MathUtils.lerp(1.0, 0.0, eff));
        heightScale = Math.min(heightScale, localH);
        flowerKeepProb = Math.min(flowerKeepProb, THREE.MathUtils.lerp(1.0, 0.02, eff));
        flowerHeightScale = Math.min(flowerHeightScale, 0.62);
      } else if (normDist < 1.10) {
        // Intermediate transition band (0.55..1.10): gradual density & height ramp + occasional small edge flowers
        const t = (normDist - 0.55) / 0.55;
        const s = t * t * (3 - 2 * t);
        const localKeep = THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.14, 1.0, s), eff);
        const localH = THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.44, 1.0, s), eff);
        const tallS = THREE.MathUtils.smoothstep(normDist, 0.72, 1.12);
        const localTallKeep = THREE.MathUtils.lerp(1.0, tallS, eff);

        keepProb = Math.min(keepProb, localKeep);
        tallKeepProb = Math.min(tallKeepProb, localTallKeep);
        heightScale = Math.min(heightScale, localH);

        const flS = THREE.MathUtils.smoothstep(normDist, 0.62, 1.05);
        flowerKeepProb = Math.min(flowerKeepProb, THREE.MathUtils.lerp(1.0, 0.25 + flS * 0.75, eff));
        flowerHeightScale = Math.min(flowerHeightScale, THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.68, 0.96, flS), eff));

        if (eff >= 0.55 && normDist >= 0.70 && normDist <= 1.08) {
          onSoilEdge = true;
          const rimPeak = 1.0 - Math.abs((normDist - 0.89) / 0.19);
          maxSoilEdgeStrength = Math.max(maxSoilEdgeStrength, Math.max(0, rimPeak) * eff);
        }
      }
    }

    return {
      inTrunk,
      inSoilCore,
      onSoilEdge,
      edgeStrength: maxSoilEdgeStrength,
      keepProb,
      tallKeepProb,
      heightScale,
      flowerKeepProb,
      flowerHeightScale,
    };
  }

  return {
    hasTrees: count > 0,
    count,
    legibleCount,
    subtleCount,
    texWidth,
    texture,
    bases,
    sampleAt,
  };
}

// Ground, rock, soil-cut, asphalt & sidewalk shaders extracted to js/groundShaders.js & js/surfaceShaders.js

