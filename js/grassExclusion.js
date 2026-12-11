// ============================================================================
// Grass Surface Area & Building Footprint Exclusion Field (js/grassExclusion.js)
// Submódulo de js/grass.js: calcula área real de malhas MAT_GRAMA / MAT_LOTE_GRADIL
// e gera campo de distância 2D (XZ) da projeção de edificações para impedir
// tufos de grama e flores dentro de volumes construídos.
// ============================================================================

import * as THREE from 'three';

const NON_BUILDING_SEMANTIC_TAGS = new Set([
  'MAT_GRAMA',
  'MAT_GRAMA_PARQUE',
  'MAT_LOTE_GRADIL',
  'MAT_TERRENO',
  'MAT_CORTE_SOLO',
  'MAT_AGUA',
  'MAT_PEDRA',
  'PEDRA_',
  'MAT_ASFALTO',
  'MAT_ASFALTO_LOCAL',
  'MAT_CALCADA',
  'MAT_CANTEIRO',
  'MAT_PASSEIO_URBANO',
  'MAT_JARDIM_CHUVA',
  'MAT_CAMINHO',
  'MAT_COPA',
  'MAT_COPA_FOLHOSA',
  'MAT_COPA_PINHEIRO',
  'COPA_',
  'PINHEIRO_',
  'MAT_TRONCO',
  'MAT_TRONCO_CLARO',
  'TRONCO_CLARO_',
  'MAT_ARVORE_PROXY',
  'MAT_ESCALA_HUMANA',
  'ESCALA_HUMANA_',
  'MAT_FUMACA',
  'FUMACA_',
  'MAT_LUZ_QUENTE',
  'MAT_LUZ_FRIA',
  'LUZ_',
]);

/**
 * Computes exact upward-facing triangle surface area in XZ so MAT_GRAMA and
 * MAT_LOTE_GRADIL receive identical grass tuft density per m² regardless of
 * how SketchUp groups or splits lots.
 */
export function computeUpwardSurfaceAreaXZ(mesh) {
  const pos = mesh?.geometry?.attributes?.position;
  if (!pos) return 0;
  mesh.updateMatrixWorld(true);
  const wm = mesh.matrixWorld;
  const index = mesh.geometry.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  if (triCount <= 0) return 0;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  let area = 0;

  for (let t = 0; t < triCount; t += 1) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    vA.fromBufferAttribute(pos, i0).applyMatrix4(wm);
    vB.fromBufferAttribute(pos, i1).applyMatrix4(wm);
    vC.fromBufferAttribute(pos, i2).applyMatrix4(wm);

    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    n.crossVectors(e1, e2);
    const nLen = n.length();
    if (nLen < 1e-8 || n.y / nLen < 0.45) continue;

    area += Math.abs((vB.x - vA.x) * (vC.z - vA.z) - (vC.x - vA.x) * (vB.z - vA.z)) * 0.5;
  }

  return area;
}

/**
 * Collects visible architectural / building meshes from a GLB hierarchy,
 * excluding ground, paving, vegetation, water, figures, lights and hidden proxies.
 */
export function collectBuildingMeshes(root) {
  const buildings = [];
  if (!root) return buildings;

  root.traverse((node) => {
    if (!node.isMesh || !node.visible) return;
    const ud = node.userData || {};
    if (
      ud.isHiddenCanopyBase ||
      ud.isHiddenTrafficRoute ||
      ud.isHiddenPedestrianRoute ||
      ud.isHiddenTreeProxy ||
      ud.isMeadowScatter ||
      ud.isProceduralScatter ||
      ud.isRoadEmbellishment ||
      ud.isProxyTree ||
      ud.isFoliage ||
      ud.isTrunk ||
      ud.isWater ||
      ud.isAsphalt ||
      ud.isSidewalk ||
      ud.isUrbanPromenade ||
      ud.isRainGarden ||
      ud.isMedian ||
      ud.isPath ||
      ud.isScaleFigure ||
      ud.isContourGround
    ) {
      return;
    }

    const sem = ud.semanticTag || '';
    if (sem && NON_BUILDING_SEMANTIC_TAGS.has(sem)) return;

    buildings.push(node);
  });

  return buildings;
}

/**
 * Builds a fast 2D XZ Euclidean distance field around building footprints
 * (ignoring sub-ground base slabs below local grass elevation) so grass tufts
 * and wildflowers never spawn inside or poke through building projections.
 */
export function buildBuildingExclusionField(buildingMeshes, grassMeshes, siteBox, modelScale = 1.0) {
  const empty = {
    hasBuildings: false,
    clearanceWorld: 0,
    featherEndWorld: 0,
    sampleDistAt: () => 999,
  };
  if (!buildingMeshes || buildingMeshes.length === 0 || !siteBox || siteBox.isEmpty()) {
    return empty;
  }

  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const pad = 0.5;
  const minX = siteBox.min.x - pad;
  const maxX = siteBox.max.x + pad;
  const minZ = siteBox.min.z - pad;
  const maxZ = siteBox.max.z + pad;
  const spanX = Math.max(maxX - minX, 0.5);
  const spanZ = Math.max(maxZ - minZ, 0.5);

  const gridSize = 224;
  const cellW = spanX / gridSize;
  const cellH = spanZ / gridSize;
  const totalCells = gridSize * gridSize;

  // Rasterize approximate local grass elevation so sub-ground plinth slabs are ignored
  const grassY = new Float32Array(totalCells);
  grassY.fill(-1e9);
  let globalGrassMinY = Infinity;
  let globalGrassMaxY = -Infinity;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const edgeFn = (ax, az, bx, bz, px, pz) => (px - ax) * (bz - az) - (pz - az) * (bx - ax);

  for (const gm of grassMeshes || []) {
    const pos = gm?.geometry?.attributes?.position;
    if (!pos) continue;
    gm.updateMatrixWorld(true);
    const wm = gm.matrixWorld;
    const index = gm.geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      vA.fromBufferAttribute(pos, i0).applyMatrix4(wm);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(wm);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(wm);

      const minY = Math.min(vA.y, vB.y, vC.y);
      const maxY = Math.max(vA.y, vB.y, vC.y);
      if (minY < globalGrassMinY) globalGrassMinY = minY;
      if (maxY > globalGrassMaxY) globalGrassMaxY = maxY;

      const area2 = edgeFn(vA.x, vA.z, vB.x, vB.z, vC.x, vC.z);
      if (Math.abs(area2) < 1e-6) continue;
      const sign = area2 > 0 ? 1 : -1;
      const avgY = (vA.y + vB.y + vC.y) / 3;

      const gx0 = Math.max(0, Math.floor((Math.min(vA.x, vB.x, vC.x) - minX) / cellW));
      const gx1 = Math.min(gridSize - 1, Math.ceil((Math.max(vA.x, vB.x, vC.x) - minX) / cellW));
      const gz0 = Math.max(0, Math.floor((Math.min(vA.z, vB.z, vC.z) - minZ) / cellH));
      const gz1 = Math.min(gridSize - 1, Math.ceil((Math.max(vA.z, vB.z, vC.z) - minZ) / cellH));

      for (let gz = gz0; gz <= gz1; gz += 1) {
        const pz = minZ + (gz + 0.5) * cellH;
        const row = gz * gridSize;
        for (let gx = gx0; gx <= gx1; gx += 1) {
          const px = minX + (gx + 0.5) * cellW;
          if (edgeFn(vA.x, vA.z, vB.x, vB.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vB.x, vB.z, vC.x, vC.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vC.x, vC.z, vA.x, vA.z, px, pz) * sign < -1e-5) continue;
          if (avgY > grassY[row + gx]) grassY[row + gx] = avgY;
        }
      }
    }
  }

  if (!Number.isFinite(globalGrassMinY)) {
    globalGrassMinY = siteBox.min.y;
    globalGrassMaxY = siteBox.max.y;
  }

  const minAboveGrass = 0.04 * safeScale;
  const maxAboveGrass = 45.0 * safeScale;
  const occupied = new Uint8Array(totalCells);
  let anyRasterized = false;

  const markSegmentXZ = (ax, az, bx, bz, triTopY) => {
    const steps = Math.max(1, Math.ceil(Math.hypot((bx - ax) / cellW, (bz - az) / cellH) * 1.5));
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const gx = Math.floor((ax + (bx - ax) * t - minX) / cellW);
      const gz = Math.floor((az + (bz - az) * t - minZ) / cellH);
      if (gx < 0 || gz < 0 || gx >= gridSize || gz >= gridSize) continue;
      const idx = gz * gridSize + gx;
      const refY = grassY[idx] > -1e8 ? grassY[idx] : globalGrassMinY;
      if (triTopY > refY + minAboveGrass) {
        occupied[idx] = 1;
        anyRasterized = true;
      }
    }
  };

  const bBox = new THREE.Box3();
  for (const mesh of buildingMeshes) {
    const pos = mesh?.geometry?.attributes?.position;
    if (!pos) continue;
    mesh.updateMatrixWorld(true);
    bBox.setFromObject(mesh);
    if (bBox.isEmpty()) continue;
    // Ignore sub-ground slabs sitting completely below the grass plane
    if (bBox.max.y <= globalGrassMinY + minAboveGrass) continue;
    // Ignore flat untagged site-wide backdrop planes
    const bSpanX = bBox.max.x - bBox.min.x;
    const bSpanZ = bBox.max.z - bBox.min.z;
    const bSpanY = bBox.max.y - bBox.min.y;
    if (bSpanX > spanX * 0.88 && bSpanZ > spanZ * 0.88 && bSpanY < 0.08 * safeScale) continue;

    const wm = mesh.matrixWorld;
    const index = mesh.geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(wm);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(wm);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(wm);

      const triTopY = Math.max(vA.y, vB.y, vC.y);
      const triBotY = Math.min(vA.y, vB.y, vC.y);
      if (triTopY <= globalGrassMinY + minAboveGrass || triBotY > globalGrassMaxY + maxAboveGrass) {
        continue;
      }

      const area2 = edgeFn(vA.x, vA.z, vB.x, vB.z, vC.x, vC.z);
      if (Math.abs(area2) < 1e-6) {
        // Strictly vertical wall triangle: mark its XZ wall footprint line
        markSegmentXZ(vA.x, vA.z, vB.x, vB.z, triTopY);
        markSegmentXZ(vB.x, vB.z, vC.x, vC.z, triTopY);
        continue;
      }

      const sign = area2 > 0 ? 1 : -1;
      const gx0 = Math.max(0, Math.floor((Math.min(vA.x, vB.x, vC.x) - minX) / cellW));
      const gx1 = Math.min(gridSize - 1, Math.ceil((Math.max(vA.x, vB.x, vC.x) - minX) / cellW));
      const gz0 = Math.max(0, Math.floor((Math.min(vA.z, vB.z, vC.z) - minZ) / cellH));
      const gz1 = Math.min(gridSize - 1, Math.ceil((Math.max(vA.z, vB.z, vC.z) - minZ) / cellH));

      for (let gz = gz0; gz <= gz1; gz += 1) {
        const pz = minZ + (gz + 0.5) * cellH;
        const row = gz * gridSize;
        for (let gx = gx0; gx <= gx1; gx += 1) {
          const idx = row + gx;
          if (occupied[idx]) continue;
          const px = minX + (gx + 0.5) * cellW;
          if (edgeFn(vA.x, vA.z, vB.x, vB.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vB.x, vB.z, vC.x, vC.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vC.x, vC.z, vA.x, vA.z, px, pz) * sign < -1e-5) continue;
          const refY = grassY[idx] > -1e8 ? grassY[idx] : globalGrassMinY;
          if (triTopY > refY + minAboveGrass) {
            occupied[idx] = 1;
            anyRasterized = true;
          }
        }
      }
    }
  }

  if (!anyRasterized) return empty;

  // Two-pass Chamfer Euclidean distance transform in world units
  const distGrid = new Float32Array(totalCells);
  const INF = 1e6;
  for (let i = 0; i < totalCells; i += 1) {
    distGrid[i] = occupied[i] ? 0 : INF;
  }

  const diagStep = Math.hypot(cellW, cellH);
  for (let z = 0; z < gridSize; z += 1) {
    const row = z * gridSize;
    for (let x = 0; x < gridSize; x += 1) {
      let d = distGrid[row + x];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, distGrid[row + x - 1] + cellW);
      if (z > 0) {
        const up = (z - 1) * gridSize;
        d = Math.min(d, distGrid[up + x] + cellH);
        if (x > 0) d = Math.min(d, distGrid[up + x - 1] + diagStep);
        if (x < gridSize - 1) d = Math.min(d, distGrid[up + x + 1] + diagStep);
      }
      distGrid[row + x] = d;
    }
  }
  for (let z = gridSize - 1; z >= 0; z -= 1) {
    const row = z * gridSize;
    for (let x = gridSize - 1; x >= 0; x -= 1) {
      let d = distGrid[row + x];
      if (d === 0) continue;
      if (x < gridSize - 1) d = Math.min(d, distGrid[row + x + 1] + cellW);
      if (z < gridSize - 1) {
        const dn = (z + 1) * gridSize;
        d = Math.min(d, distGrid[dn + x] + cellH);
        if (x > 0) d = Math.min(d, distGrid[dn + x - 1] + diagStep);
        if (x < gridSize - 1) d = Math.min(d, distGrid[dn + x + 1] + diagStep);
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

  return {
    hasBuildings: true,
    clearanceWorld: Math.max(0.06 * safeScale, Math.min(cellW, cellH) * 0.5),
    featherEndWorld: Math.max(0.24 * safeScale, Math.min(cellW, cellH) * 1.8),
    sampleDistAt,
  };
}
