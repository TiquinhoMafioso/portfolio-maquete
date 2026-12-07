// ============================================================================
// Dirt Trail Spatial Mask & Boundary Geometry (js/pathAnalysis.js)
// Computes MAT_CAMINHO distance field and per-vertex aEdgeDist boundary data.
// ============================================================================

import * as THREE from 'three';

// Build 128x128 spatial distance mask for MAT_CAMINHO (tracks compacted trail center & outer edge without affecting MAT_TERRENO/MAT_AGUA)
export function buildPathMaskData(pathMeshes, siteBox, disposableTextures = []) {
  if (!pathMeshes || pathMeshes.length === 0) {
    return { hasPath: false };
  }

  const size = 128;
  const total = size * size;
  const minX = siteBox.min.x;
  const maxX = siteBox.max.x;
  const minZ = siteBox.min.z;
  const maxZ = siteBox.max.z;
  const spanX = Math.max(maxX - minX, 0.1);
  const spanZ = Math.max(maxZ - minZ, 0.1);
  const cellWorldSize = Math.max(spanX, spanZ) / size;

  const pathMask = new Uint8Array(total);
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const worldToGridX = (wx) => ((wx - minX) / spanX) * (size - 1);
  const worldToGridZ = (wz) => ((wz - minZ) / spanZ) * (size - 1);

  for (const mesh of pathMeshes) {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      const gxA = worldToGridX(vA.x);
      const gzA = worldToGridZ(vA.z);
      const gxB = worldToGridX(vB.x);
      const gzB = worldToGridZ(vB.z);
      const gxC = worldToGridX(vC.x);
      const gzC = worldToGridZ(vC.z);

      const minGX = Math.max(0, Math.floor(Math.min(gxA, gxB, gxC)));
      const maxGX = Math.min(size - 1, Math.ceil(Math.max(gxA, gxB, gxC)));
      const minGZ = Math.max(0, Math.floor(Math.min(gzA, gzB, gzC)));
      const maxGZ = Math.min(size - 1, Math.ceil(Math.max(gzA, gzB, gzC)));

      const denom = (gzB - gzC) * (gxA - gxC) + (gxC - gxB) * (gzA - gzC);
      if (Math.abs(denom) < 1e-6) continue;

      for (let gz = minGZ; gz <= maxGZ; gz += 1) {
        for (let gx = minGX; gx <= maxGX; gx += 1) {
          const w1 = ((gzB - gzC) * (gx - gxC) + (gxC - gxB) * (gz - gzC)) / denom;
          const w2 = ((gzC - gzA) * (gx - gxC) + (gxA - gxC) * (gz - gzC)) / denom;
          const w3 = 1 - w1 - w2;
          if (w1 >= -0.02 && w2 >= -0.02 && w3 >= -0.02) {
            pathMask[gz * size + gx] = 1;
          }
        }
      }
    }
  }

  // Two-pass chamfer distance inside path (0 at outer edge -> higher toward compacted centerline)
  const distIn = new Float32Array(total).fill(0);
  const distOut = new Float32Array(total).fill(0);
  const INF = 9999;

  for (let i = 0; i < total; i += 1) {
    distIn[i] = pathMask[i] ? INF : 0;
    distOut[i] = pathMask[i] ? 0 : INF;
  }

  const runChamfer = (arr) => {
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        let d = arr[idx];
        if (d === 0) continue;
        if (x > 0) d = Math.min(d, arr[idx - 1] + 1);
        if (z > 0) d = Math.min(d, arr[idx - size] + 1);
        if (x > 0 && z > 0) d = Math.min(d, arr[idx - size - 1] + 1.414);
        if (x < size - 1 && z > 0) d = Math.min(d, arr[idx - size + 1] + 1.414);
        arr[idx] = d;
      }
    }
    for (let z = size - 1; z >= 0; z -= 1) {
      for (let x = size - 1; x >= 0; x -= 1) {
        const idx = z * size + x;
        let d = arr[idx];
        if (d === 0) continue;
        if (x < size - 1) d = Math.min(d, arr[idx + 1] + 1);
        if (z < size - 1) d = Math.min(d, arr[idx + size] + 1);
        if (x < size - 1 && z < size - 1) d = Math.min(d, arr[idx + size + 1] + 1.414);
        if (x > 0 && z < size - 1) d = Math.min(d, arr[idx + size - 1] + 1.414);
        arr[idx] = d;
      }
    }
  };

  runChamfer(distIn);
  runChamfer(distOut);

  let maxInDist = 1.5;
  for (let i = 0; i < total; i += 1) {
    if (pathMask[i] && distIn[i] < INF && distIn[i] > maxInDist) {
      maxInDist = distIn[i];
    }
  }
  const refCenterDist = Math.min(maxInDist, 4.5);
  const refMaxWorldDist = Math.max(maxInDist * cellWorldSize, 0.22);

  const rgba = new Uint8Array(total * 4);
  for (let i = 0; i < total; i += 1) {
    const inside = pathMask[i] === 1;
    const din = inside ? distIn[i] : 0;
    const centerCompact = inside ? THREE.MathUtils.clamp((din - 0.65) / Math.max(refCenterDist - 0.5, 0.8), 0, 1) : 0;
    const edgeProx = inside ? THREE.MathUtils.clamp(1 - (din - 0.5) / 2.2, 0, 1) : 1;
    const normWorldInDist = inside ? THREE.MathUtils.clamp((din * cellWorldSize) / refMaxWorldDist, 0, 1) : 0;

    rgba[i * 4] = Math.round(centerCompact * 255);
    rgba[i * 4 + 1] = Math.round(edgeProx * 255);
    rgba[i * 4 + 2] = Math.round(normWorldInDist * 255);
    rgba[i * 4 + 3] = 255;
  }

  const pathMaskTexture = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  pathMaskTexture.minFilter = THREE.LinearFilter;
  pathMaskTexture.magFilter = THREE.LinearFilter;
  pathMaskTexture.wrapS = THREE.ClampToEdgeWrapping;
  pathMaskTexture.wrapT = THREE.ClampToEdgeWrapping;
  pathMaskTexture.needsUpdate = true;
  disposableTextures.push(pathMaskTexture);

  const sampleAt = (wx, wz) => {
    const gx = Math.round(THREE.MathUtils.clamp(((wx - minX) / spanX) * (size - 1), 0, size - 1));
    const gz = Math.round(THREE.MathUtils.clamp(((wz - minZ) / spanZ) * (size - 1), 0, size - 1));
    const idx = gz * size + gx;
    const inPath = pathMask[idx] === 1;
    const centerCompact = inPath
      ? THREE.MathUtils.clamp((distIn[idx] - 0.65) / Math.max(refCenterDist - 0.5, 0.8), 0, 1)
      : 0;
    const outsideDist = inPath ? 0 : distOut[idx] * cellWorldSize;
    return { inPath, centerCompact, outsideDist };
  };

  return {
    hasPath: true,
    bounds: new THREE.Vector4(minX, minZ, spanX, spanZ),
    pathMaskTexture,
    sampleAt,
    size,
    minX,
    minZ,
    spanX,
    spanZ,
    cellWorldSize,
    pathMask,
    distIn,
    refMaxWorldDist,
    boundarySegments: [],
    totalPerimeter: 0,
    blendWidth: Math.min(Math.max(refMaxWorldDist * 0.36, 0.11), 0.28),
  };
}

// Detect true topological boundary edges across MAT_CAMINHO meshes (excluding maquete outer cut borders)
// and stamp exact per-vertex distance to the nearest side edge into attribute `aEdgeDist`.
export function preparePathBoundaryGeometry(pathMeshes, siteBox, pathData) {
  if (!pathMeshes || pathMeshes.length === 0 || !pathData?.hasPath) return;

  const spanX = Math.max(siteBox.max.x - siteBox.min.x, 0.1);
  const spanZ = Math.max(siteBox.max.z - siteBox.min.z, 0.1);
  const cutTol = Math.max(Math.max(spanX, spanZ) * 0.011, 0.042);

  // Weld vertices across SketchUp UV/smoothing splits at 0.5mm precision
  const quantScale = 2000;
  const keyOf = (x, y, z) =>
    `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;

  const edgeMap = new Map();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const registerEdge = (p0, k0, p1, k1, opp) => {
    if (k0 === k1) return;
    const swap = k0 > k1;
    const ek = swap ? `${k1}|${k0}` : `${k0}|${k1}`;
    const existing = edgeMap.get(ek);
    if (existing) {
      existing.count += 1;
      return;
    }
    edgeMap.set(ek, {
      count: 1,
      ax: swap ? p1.x : p0.x,
      ay: swap ? p1.y : p0.y,
      az: swap ? p1.z : p0.z,
      bx: swap ? p0.x : p1.x,
      by: swap ? p0.y : p1.y,
      bz: swap ? p0.z : p1.z,
      ox: opp.x,
      oz: opp.z,
    });
  };

  for (const mesh of pathMeshes) {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      const kA = keyOf(vA.x, vA.y, vA.z);
      const kB = keyOf(vB.x, vB.y, vB.z);
      const kC = keyOf(vC.x, vC.y, vC.z);

      registerEdge(vA, kA, vB, kB, vC);
      registerEdge(vB, kB, vC, kC, vA);
      registerEdge(vC, kC, vA, kA, vB);
    }
  }

  const isOnMaqueteCutFace = (ax, az, bx, bz) => {
    const onMinX = Math.abs(ax - siteBox.min.x) < cutTol && Math.abs(bx - siteBox.min.x) < cutTol;
    const onMaxX = Math.abs(ax - siteBox.max.x) < cutTol && Math.abs(bx - siteBox.max.x) < cutTol;
    const onMinZ = Math.abs(az - siteBox.min.z) < cutTol && Math.abs(bz - siteBox.min.z) < cutTol;
    const onMaxZ = Math.abs(az - siteBox.max.z) < cutTol && Math.abs(bz - siteBox.max.z) < cutTol;
    return onMinX || onMaxX || onMinZ || onMaxZ;
  };

  const boundarySegments = [];
  let totalPerimeter = 0;

  for (const e of edgeMap.values()) {
    if (e.count !== 1) continue;
    const dx = e.bx - e.ax;
    const dz = e.bz - e.az;
    const lenXZ = Math.hypot(dx, dz);
    if (lenXZ < 0.008) continue;
    if (isOnMaqueteCutFace(e.ax, e.az, e.bx, e.bz)) continue;

    // Horizontal unit normal pointing INWARD toward the owning triangle's opposite vertex
    let nx = -dz / lenXZ;
    let nz = dx / lenXZ;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    if ((e.ox - mx) * nx + (e.oz - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }

    boundarySegments.push({
      ax: e.ax,
      ay: e.ay,
      az: e.az,
      bx: e.bx,
      by: e.by,
      bz: e.bz,
      nx,
      nz,
      len: lenXZ,
      minX: Math.min(e.ax, e.bx),
      maxX: Math.max(e.ax, e.bx),
      minZ: Math.min(e.az, e.bz),
      maxZ: Math.max(e.az, e.bz),
    });
    totalPerimeter += lenXZ;
  }

  // Build lightweight 2D spatial hash for fast vertex-to-boundary distance queries
  const cellW = 0.45;
  const segGrid = new Map();
  for (let sIdx = 0; sIdx < boundarySegments.length; sIdx += 1) {
    const s = boundarySegments[sIdx];
    const gx0 = Math.floor(s.minX / cellW);
    const gx1 = Math.floor(s.maxX / cellW);
    const gz0 = Math.floor(s.minZ / cellW);
    const gz1 = Math.floor(s.maxZ / cellW);
    for (let gz = gz0; gz <= gz1; gz += 1) {
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const gk = `${gx},${gz}`;
        let bucket = segGrid.get(gk);
        if (!bucket) {
          bucket = [];
          segGrid.set(gk, bucket);
        }
        bucket.push(sIdx);
      }
    }
  }

  const distSqToSegXZ = (px, pz, s) => {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const lSq = dx * dx + dz * dz;
    if (lSq < 1e-8) return (px - s.ax) * (px - s.ax) + (pz - s.az) * (pz - s.az);
    const t = THREE.MathUtils.clamp(((px - s.ax) * dx + (pz - s.az) * dz) / lSq, 0, 1);
    const cx = s.ax + t * dx;
    const cz = s.az + t * dz;
    return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
  };

  const queryEdgeDistXZ = (wx, wz) => {
    if (boundarySegments.length === 0) return 1.0;
    const gx = Math.floor(wx / cellW);
    const gz = Math.floor(wz / cellW);
    let bestSq = Infinity;

    // Expand ring 0..2 in spatial hash; fall back to full scan only if empty
    for (let ring = 0; ring <= 2; ring += 1) {
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (ring > 0 && Math.abs(dx) < ring && Math.abs(dz) < ring) continue;
          const bucket = segGrid.get(`${gx + dx},${gz + dz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i += 1) {
            const dSq = distSqToSegXZ(wx, wz, boundarySegments[bucket[i]]);
            if (dSq < bestSq) bestSq = dSq;
          }
        }
      }
      if (bestSq < (ring + 0.5) * cellW * ((ring + 0.5) * cellW)) break;
    }

    if (!Number.isFinite(bestSq)) {
      for (let i = 0; i < boundarySegments.length; i += 1) {
        const dSq = distSqToSegXZ(wx, wz, boundarySegments[i]);
        if (dSq < bestSq) bestSq = dSq;
      }
    }
    return Math.sqrt(bestSq);
  };

  const interiorDists = [];
  const wp = new THREE.Vector3();

  for (const mesh of pathMeshes) {
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
    const geom = mesh.geometry.clone();
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const edgeDistArr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i += 1) {
      wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = queryEdgeDistXZ(wp.x, wp.z);
      edgeDistArr[i] = d;
      if (d > 0.035) interiorDists.push(d);
    }

    geom.setAttribute('aEdgeDist', new THREE.BufferAttribute(edgeDistArr, 1));
    mesh.geometry.dispose();
    mesh.geometry = geom;
  }

  interiorDists.sort((a, b) => a - b);
  const p75HalfWidth =
    interiorDists.length > 0
      ? interiorDists[Math.floor(interiorDists.length * 0.75)]
      : pathData.refMaxWorldDist * 0.72;
  const effectiveHalfWidth = Math.max(p75HalfWidth, pathData.refMaxWorldDist * 0.65, 0.16);
  const blendWidth = THREE.MathUtils.clamp(effectiveHalfWidth * 0.44, 0.09, 0.27);

  pathData.boundarySegments = boundarySegments;
  pathData.totalPerimeter = totalPerimeter;
  pathData.refHalfWidth = effectiveHalfWidth;
  pathData.blendWidth = blendWidth;
}

// Path & bark world-space shaders extracted to js/surfaceShaders.js & js/vegetationShaders.js

// Grass & wildflower geometry/materials extracted to js/grass.js (createGrassSystem)

