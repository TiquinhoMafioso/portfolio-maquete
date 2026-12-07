// ============================================================================
// Site Spatial Hydrology & Grass-Transition Maps (js/siteHydrology.js)
// Builds 128x128 water-distance, flow-direction & terrain height DataTextures.
// ============================================================================

import * as THREE from 'three';

// Build 128x128 spatial hydrology & grass-transition maps
export function buildSiteHydrologyData(terrainMeshes, waterMeshes, rockMeshes, grassMeshes, siteBox, disposableTextures = []) {
  const size = 128;
  const total = size * size;
  const minX = siteBox.min.x;
  const maxX = siteBox.max.x;
  const minZ = siteBox.min.z;
  const maxZ = siteBox.max.z;
  const minY = siteBox.min.y;
  const spanX = Math.max(maxX - minX, 0.1);
  const spanZ = Math.max(maxZ - minZ, 0.1);
  const spanY = Math.max(siteBox.max.y - siteBox.min.y, 0.25);

  const terrainGrid = new Float32Array(total).fill(-9999);
  const waterYGrid = new Float32Array(total).fill(-9999);
  const waterMask = new Uint8Array(total);
  const grassMask = new Uint8Array(total);
  const grassBlend = new Float32Array(total);
  const grassProx = new Float32Array(total);
  const rockProx = new Float32Array(total);
  const cascadeProx = new Float32Array(total);
  const shoreProx = new Float32Array(total);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();

  const worldToGridX = (wx) => ((wx - minX) / spanX) * (size - 1);
  const worldToGridZ = (wz) => ((wz - minZ) / spanZ) * (size - 1);

  const rasterizeMesh = (mesh, onPixel) => {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) return;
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

      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      faceN.crossVectors(e1, e2);
      const areaLen = faceN.length();
      if (areaLen < 1e-8) continue;
      faceN.divideScalar(areaLen);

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
      if (Math.abs(denom) < 1e-6) {
        // Near-vertical triangle (e.g., waterfall drop or cliff edge): stamp endpoints & midpoint
        const samples = [
          [gxA, gzA, vA.y, vA.x, vA.z],
          [gxB, gzB, vB.y, vB.x, vB.z],
          [gxC, gzC, vC.y, vC.x, vC.z],
          [(gxA + gxB + gxC) / 3, (gzA + gzB + gzC) / 3, (vA.y + vB.y + vC.y) / 3, (vA.x + vB.x + vC.x) / 3, (vA.z + vB.z + vC.z) / 3],
        ];
        for (const [sx, sz, sy, wx, wz] of samples) {
          const ix = THREE.MathUtils.clamp(Math.round(sx), 0, size - 1);
          const iz = THREE.MathUtils.clamp(Math.round(sz), 0, size - 1);
          onPixel(iz * size + ix, sy, faceN.y, wx, wz);
        }
        continue;
      }

      for (let gz = minGZ; gz <= maxGZ; gz += 1) {
        for (let gx = minGX; gx <= maxGX; gx += 1) {
          const px = gx + 0.5;
          const pz = gz + 0.5;
          const w0 = ((gzB - gzC) * (px - gxC) + (gxC - gxB) * (pz - gzC)) / denom;
          const w1 = ((gzC - gzA) * (px - gxC) + (gxA - gxC) * (pz - gzC)) / denom;
          const w2 = 1 - w0 - w1;
          if (w0 >= -0.08 && w1 >= -0.08 && w2 >= -0.08) {
            const wy = w0 * vA.y + w1 * vB.y + w2 * vC.y;
            const wx = w0 * vA.x + w1 * vB.x + w2 * vC.x;
            const wz = w0 * vA.z + w1 * vB.z + w2 * vC.z;
            onPixel(gz * size + gx, wy, faceN.y, wx, wz);
          }
        }
      }
    }
  };

  // 1. Rasterize terrain & grass top elevations
  for (const tMesh of terrainMeshes) {
    rasterizeMesh(tMesh, (idx, wy) => {
      if (wy > terrainGrid[idx]) terrainGrid[idx] = wy;
    });
  }

  for (const gMesh of grassMeshes) {
    rasterizeMesh(gMesh, (idx, wy) => {
      grassMask[idx] = 1;
      grassBlend[idx] = 1.0;
      grassProx[idx] = 1.0;
      if (wy > terrainGrid[idx]) terrainGrid[idx] = wy;
    });
  }

  // Dilate grass proximity outward onto adjacent MAT_TERRENO (6 texels ~0.48 world units)
  const grassDilateSteps = 6;
  for (let step = 0; step < grassDilateSteps; step += 1) {
    const prevG = grassProx.slice();
    const falloff = 1 - (step + 1) / (grassDilateSteps + 1);
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (prevG[idx] > 0) continue;
        let hasNbr = false;
        for (let dz = -1; dz <= 1 && !hasNbr; dz += 1) {
          for (let dx = -1; dx <= 1 && !hasNbr; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            if (prevG[nz * size + nx] > 0) hasNbr = true;
          }
        }
        if (hasNbr) grassProx[idx] = Math.max(grassProx[idx], falloff);
      }
    }
  }

  // Fill any tiny unrasterized holes in terrainGrid via local neighbor average
  for (let pass = 0; pass < 3; pass += 1) {
    const copy = terrainGrid.slice();
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (copy[idx] > -9000) continue;
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            const val = copy[nz * size + nx];
            if (val > -9000) {
              sum += val;
              cnt += 1;
            }
          }
        }
        if (cnt > 0) terrainGrid[idx] = sum / cnt;
      }
    }
  }

  // 2. Rasterize MAT_AGUA elevation, waterfall steps, and estimate dominant downhill flow direction
  const cutEps = 0.06;
  let flowAccumX = 0;
  let flowAccumZ = 0;
  let highSumX = 0;
  let highSumZ = 0;
  let highWeight = 0;
  let lowSumX = 0;
  let lowSumZ = 0;
  let lowWeight = 0;

  let waterMinY = Infinity;
  let waterMaxY = -Infinity;
  for (const wMesh of waterMeshes) {
    const wb = new THREE.Box3().setFromObject(wMesh);
    if (!wb.isEmpty()) {
      waterMinY = Math.min(waterMinY, wb.min.y);
      waterMaxY = Math.max(waterMaxY, wb.max.y);
    }
  }
  const waterMidY = Number.isFinite(waterMinY) ? (waterMinY + waterMaxY) * 0.5 : 0;

  for (const wMesh of waterMeshes) {
    rasterizeMesh(wMesh, (idx, wy, normY, wx, wz) => {
      waterMask[idx] = 1;
      if (wy > waterYGrid[idx]) waterYGrid[idx] = wy;

      if (wy >= waterMidY) {
        const w = wy - waterMidY + 0.01;
        highSumX += wx * w;
        highSumZ += wz * w;
        highWeight += w;
      } else {
        const w = waterMidY - wy + 0.01;
        lowSumX += wx * w;
        lowSumZ += wz * w;
        lowWeight += w;
      }

      const isOuterCut =
        wx <= minX + cutEps ||
        wx >= maxX - cutEps ||
        wz <= minZ + cutEps ||
        wz >= maxZ - cutEps;
      if (!isOuterCut && Math.abs(normY) < 0.72) {
        cascadeProx[idx] = 1.0;
      }
    });
  }

  if (highWeight > 0 && lowWeight > 0) {
    flowAccumX = lowSumX / lowWeight - highSumX / highWeight;
    flowAccumZ = lowSumZ / lowWeight - highSumZ / highWeight;
  }
  const flowLen = Math.hypot(flowAccumX, flowAccumZ);
  const flowDir = flowLen > 0.08
    ? new THREE.Vector2(flowAccumX / flowLen, flowAccumZ / flowLen)
    : new THREE.Vector2(0.72, 0.69);

  // 3. Dilate local water surface height outward onto adjacent banks (7 texels)
  const dilatedWaterY = waterYGrid.slice();
  const waterProx = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    if (waterMask[i]) waterProx[i] = 1.0;
  }

  const dilateSteps = 7;
  for (let step = 0; step < dilateSteps; step += 1) {
    const prevY = dilatedWaterY.slice();
    const prevP = waterProx.slice();
    const falloff = 1 - (step + 1) / (dilateSteps + 1);
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (prevP[idx] > 0) continue;
        let maxY = -9999;
        let maxP = 0;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            const nIdx = nz * size + nx;
            if (prevP[nIdx] > maxP) {
              maxP = prevP[nIdx];
              maxY = prevY[nIdx];
            }
          }
        }
        if (maxP > 0) {
          dilatedWaterY[idx] = maxY;
          waterProx[idx] = Math.max(waterProx[idx], falloff);
        }
      }
    }
  }

  // 4. Detect shoreline cells (water cells bordering dry terrain or shallow bed)
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = z * size + x;
      if (!waterMask[idx]) continue;
      let touchesDry = false;
      for (let dz = -1; dz <= 1 && !touchesDry; dz += 1) {
        for (let dx = -1; dx <= 1 && !touchesDry; dx += 1) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
          const nIdx = nz * size + nx;
          if (!waterMask[nIdx] && terrainGrid[nIdx] > -9000) {
            touchesDry = true;
          }
        }
      }
      const depth = terrainGrid[idx] > -9000 ? waterYGrid[idx] - terrainGrid[idx] : 1.0;
      if (touchesDry || depth < 0.08) {
        shoreProx[idx] = 1.0;
      }
    }
  }

  // 5. Rasterize rock intersections with water elevation for rock-collision foam
  for (const rMesh of rockMeshes) {
    rasterizeMesh(rMesh, (idx, wy) => {
      if (waterProx[idx] > 0.25) {
        const localW = dilatedWaterY[idx];
        if (localW > -9000 && wy >= localW - 0.35 && wy <= localW + 0.55) {
          rockProx[idx] = 1.0;
        }
      }
    });
  }

  // Soft blur helper for organic feathered foam collars & splash zones
  const blurField = (field, passes, boost = 1.0) => {
    const tmp = new Float32Array(total);
    for (let p = 0; p < passes; p += 1) {
      for (let z = 0; z < size; z += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -1; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = x + dx;
              const nz = z + dz;
              if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
              sum += field[nz * size + nx];
              cnt += 1;
            }
          }
          tmp[z * size + x] = Math.min(1, (sum / cnt) * boost);
        }
      }
      field.set(tmp);
    }
  };

  blurField(rockProx, 4, 1.28);
  blurField(cascadeProx, 5, 1.32);
  blurField(shoreProx, 3, 1.18);
  // Symmetric diffusion blur of grassBlend (0=MAT_TERRENO -> 0.5 on seam -> 1=MAT_GRAMA)
  if (grassMeshes.length > 0 && terrainMeshes.length > 0) {
    blurField(grassBlend, 9, 1.0);
  }

  // Pack RGBA DataTextures
  const envData = new Uint8Array(total * 4);
  const levelData = new Uint8Array(total * 4);

  for (let i = 0; i < total; i += 1) {
    const tNormY = terrainGrid[i] > -9000
      ? THREE.MathUtils.clamp((terrainGrid[i] - minY) / spanY, 0, 1)
      : 0;
    const wNormY = dilatedWaterY[i] > -9000
      ? THREE.MathUtils.clamp((dilatedWaterY[i] - minY) / spanY, 0, 1)
      : 0;

    const p = i * 4;
    envData[p] = Math.round(tNormY * 255);
    envData[p + 1] = Math.round(THREE.MathUtils.clamp(rockProx[i], 0, 1) * 255);
    envData[p + 2] = Math.round(THREE.MathUtils.clamp(cascadeProx[i], 0, 1) * 255);
    envData[p + 3] = Math.round(THREE.MathUtils.clamp(shoreProx[i], 0, 1) * 255);

    levelData[p] = Math.round(wNormY * 255);
    levelData[p + 1] = Math.round(THREE.MathUtils.clamp(waterProx[i], 0, 1) * 255);
    levelData[p + 2] = Math.round(THREE.MathUtils.clamp(cascadeProx[i], 0, 1) * 255);
    levelData[p + 3] = Math.round(THREE.MathUtils.clamp(grassBlend[i], 0, 1) * 255);
  }

  const waterEnvTexture = new THREE.DataTexture(envData, size, size, THREE.RGBAFormat);
  waterEnvTexture.minFilter = THREE.LinearFilter;
  waterEnvTexture.magFilter = THREE.LinearFilter;
  waterEnvTexture.wrapS = THREE.ClampToEdgeWrapping;
  waterEnvTexture.wrapT = THREE.ClampToEdgeWrapping;
  waterEnvTexture.needsUpdate = true;

  const waterLevelTexture = new THREE.DataTexture(levelData, size, size, THREE.RGBAFormat);
  waterLevelTexture.minFilter = THREE.LinearFilter;
  waterLevelTexture.magFilter = THREE.LinearFilter;
  waterLevelTexture.wrapS = THREE.ClampToEdgeWrapping;
  waterLevelTexture.wrapT = THREE.ClampToEdgeWrapping;
  waterLevelTexture.needsUpdate = true;

  disposableTextures.push(waterEnvTexture, waterLevelTexture);

  function sampleBilinear(field, wx, wz) {
    const fx = THREE.MathUtils.clamp(worldToGridX(wx), 0, size - 1.001);
    const fz = THREE.MathUtils.clamp(worldToGridZ(wz), 0, size - 1.001);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(x0 + 1, size - 1);
    const z1 = Math.min(z0 + 1, size - 1);
    const tx = fx - x0;
    const tz = fz - z0;
    const v00 = field[z0 * size + x0];
    const v10 = field[z0 * size + x1];
    const v01 = field[z1 * size + x0];
    const v11 = field[z1 * size + x1];
    return (v00 * (1 - tx) + v10 * tx) * (1 - tz) + (v01 * (1 - tx) + v11 * tx) * tz;
  }

  function sampleWaterLevelAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const idx = gz * size + gx;
    return {
      waterY: dilatedWaterY[idx],
      proximity: waterProx[idx],
      hasLocalWater: dilatedWaterY[idx] > -9000 && waterProx[idx] > 0.12,
    };
  }

  function sampleGrassProximityAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const idx = gz * size + gx;
    return {
      inGrass: grassMask[idx] === 1,
      proximity: grassProx[idx],
      blend: sampleBilinear(grassBlend, wx, wz),
    };
  }

  function sampleTerrainTopYAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const val = terrainGrid[gz * size + gx];
    return val > -9000 ? val : null;
  }

  return {
    hasWater: waterMeshes.length > 0,
    hasGrassTerrainTransition: grassMeshes.length > 0 && terrainMeshes.length > 0,
    waterMaxY: Number.isFinite(waterMaxY) ? waterMaxY : -999,
    waterMinY: Number.isFinite(waterMinY) ? waterMinY : -999,
    bounds: new THREE.Vector4(minX, minZ, spanX, spanZ),
    minY,
    spanY,
    flowDir,
    waterEnvTexture,
    waterLevelTexture,
    sampleWaterLevelAt,
    sampleGrassProximityAt,
    sampleTerrainTopYAt,
  };
}
