// ============================================================================
// Urban Promenade Flush Edging & Automatic Central Rain Garden System
// (js/rainGardenPromenade.js)
// Submódulo de js/roadEmbellishment.js para MAT_PASSEIO_URBANO e
// MAT_JARDIM_CHUVA: guia nivelada discreta (0,03 m x 0,10 m, #D6D2C8),
// borda de contenção de canteiros manuais e jardim de chuva central automático
// por campo de distância euclidiano + eixo medial + Marching Squares.
// ============================================================================

import * as THREE from 'three';

export const PROMENADE_CURB_WIDTH_M = 0.10;
export const PROMENADE_CURB_HEIGHT_M = 0.03;
export const RAIN_GARDEN_BORDER_HEIGHT_M = 0.035;
export const PROMENADE_CURB_COLOR = 0xd6d2c8;

export const RAIN_GARDEN_WIDTH_PCT_MIN = 20;
export const RAIN_GARDEN_WIDTH_PCT_MAX = 45;
export const DEFAULT_RAIN_GARDEN_WIDTH_PCT = 32;

const MIN_CORRIDOR_HALF_WIDTH_M = 1.35; // Corredores >= 2,70 m permitem ilha central
const MIN_LATERAL_LANE_M = 0.85; // Faixa livre mínima em cada lateral para pedestres/ciclistas
const MIN_GARDEN_HALF_WIDTH_M = 0.28; // Largura mínima útil do jardim central (~0,56 m)

/**
 * Builds a consolidated BufferGeometry for discreet flush concrete edging
 * (#D6D2C8, e.g. 0.03 m high x 0.10 m wide) along chained boundary polylines/loops.
 */
export function createFlushBorderMesh(
  chains,
  modelScale,
  {
    widthM = PROMENADE_CURB_WIDTH_M,
    heightM = PROMENADE_CURB_HEIGHT_M,
    color = PROMENADE_CURB_COLOR,
    name = 'Procedural_Promenade_Edging',
  } = {}
) {
  if (!chains || chains.length === 0) return null;

  const curbW = widthM * modelScale;
  const curbH = heightM * modelScale;
  const skirt = 0.022 * modelScale;
  const positions = [];

  const pushQuad = (a, b, c, d) => {
    positions.push(
      a[0], a[1], a[2],
      b[0], b[1], b[2],
      c[0], c[1], c[2],
      a[0], a[1], a[2],
      c[0], c[1], c[2],
      d[0], d[1], d[2]
    );
  };

  for (const chain of chains) {
    const { points, segInwards, isClosed } = chain;
    const nPts = points.length;
    const segCount = isClosed ? nPts : nPts - 1;
    if (segCount < 1) continue;

    const outerPts = new Array(nPts);
    const innerPts = new Array(nPts);

    for (let i = 0; i < nPts; i += 1) {
      const pt = points[i];
      const prevSeg = i > 0 ? i - 1 : isClosed ? segCount - 1 : 0;
      const nextSeg = i < segCount ? i : segCount - 1;
      const in0 = segInwards[prevSeg];
      const in1 = segInwards[nextSeg];

      let mx = in0.x + in1.x;
      let mz = in0.z + in1.z;
      const mLen = Math.hypot(mx, mz);
      let miterScale = 1.0;
      if (mLen > 1e-4) {
        mx /= mLen;
        mz /= mLen;
        const dot = Math.max(0.38, mx * in0.x + mz * in0.z);
        miterScale = Math.min(1.65, 1.0 / dot);
      } else {
        mx = in0.x;
        mz = in0.z;
      }

      const yTop = pt.y + curbH;
      const yBot = pt.y - skirt;
      outerPts[i] = { x: pt.x, z: pt.z, yTop, yBot };
      innerPts[i] = {
        x: pt.x + mx * curbW * miterScale,
        z: pt.z + mz * curbW * miterScale,
        yTop,
        yBot,
      };
    }

    for (let s = 0; s < segCount; s += 1) {
      const i0 = s;
      const i1 = (s + 1) % nPts;
      const o0 = outerPts[i0];
      const o1 = outerPts[i1];
      const n0 = innerPts[i0];
      const n1 = innerPts[i1];

      const dx = o1.x - o0.x;
      const dz = o1.z - o0.z;
      const crossY = dz * segInwards[s].x - dx * segInwards[s].z;
      const flip = crossY < 0;

      const A0 = flip ? o1 : o0;
      const A1 = flip ? o0 : o1;
      const B0 = flip ? n1 : n0;
      const B1 = flip ? n0 : n1;

      pushQuad([A0.x, A0.yBot, A0.z], [A1.x, A1.yBot, A1.z], [A1.x, A1.yTop, A1.z], [A0.x, A0.yTop, A0.z]);
      pushQuad([A0.x, A0.yTop, A0.z], [A1.x, A1.yTop, A1.z], [B1.x, B1.yTop, B1.z], [B0.x, B0.yTop, B0.z]);
      pushQuad([B1.x, B1.yBot, B1.z], [B0.x, B0.yBot, B0.z], [B0.x, B0.yTop, B0.z], [B1.x, B1.yTop, B1.z]);

      if (!isClosed && s === 0) {
        pushQuad([B0.x, B0.yBot, B0.z], [A0.x, A0.yBot, A0.z], [A0.x, A0.yTop, A0.z], [B0.x, B0.yTop, B0.z]);
      }
      if (!isClosed && s === segCount - 1) {
        pushQuad([A1.x, A1.yBot, A1.z], [B1.x, B1.yBot, B1.z], [B1.x, B1.yTop, B1.z], [A1.x, A1.yTop, A1.z]);
      }
    }
  }

  if (positions.length === 0) return null;

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.originalMaterial = mat;
  mesh.userData.isRoadEmbellishment = true;
  return mesh;
}

// ============================================================================
// Promenade Occupancy, Distance Transform & Medial Ridge Field Analysis
// ============================================================================

function rasterizeMeshesXZ(meshes, grid, minX, minZ, cellW, cellH, nx, nz) {
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();
  const edgeFn = (ax, az, bx, bz, px, pz) => (px - ax) * (bz - az) - (pz - az) * (bx - ax);

  let any = false;
  for (const mesh of meshes) {
    const pos = mesh?.geometry?.attributes?.position;
    if (!pos) continue;
    mesh.updateMatrixWorld(true);
    const wm = mesh.matrixWorld;
    const index = mesh.geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      va.fromBufferAttribute(pos, i0).applyMatrix4(wm);
      vb.fromBufferAttribute(pos, i1).applyMatrix4(wm);
      vc.fromBufferAttribute(pos, i2).applyMatrix4(wm);

      e1.subVectors(vb, va);
      e2.subVectors(vc, va);
      triN.crossVectors(e1, e2);
      const nLen = triN.length();
      if (nLen < 1e-8 || triN.y / nLen < 0.45) continue;

      const area2 = edgeFn(va.x, va.z, vb.x, vb.z, vc.x, vc.z);
      if (Math.abs(area2) < 1e-7) continue;
      const sign = area2 > 0 ? 1 : -1;

      const gx0 = Math.max(0, Math.floor((Math.min(va.x, vb.x, vc.x) - minX) / cellW));
      const gx1 = Math.min(nx - 1, Math.ceil((Math.max(va.x, vb.x, vc.x) - minX) / cellW));
      const gz0 = Math.max(0, Math.floor((Math.min(va.z, vb.z, vc.z) - minZ) / cellH));
      const gz1 = Math.min(nz - 1, Math.ceil((Math.max(va.z, vb.z, vc.z) - minZ) / cellH));

      for (let gz = gz0; gz <= gz1; gz += 1) {
        const pz = minZ + (gz + 0.5) * cellH;
        const rowOff = gz * nx;
        for (let gx = gx0; gx <= gx1; gx += 1) {
          if (grid[rowOff + gx]) continue;
          const px = minX + (gx + 0.5) * cellW;
          if (edgeFn(va.x, va.z, vb.x, vb.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vb.x, vb.z, vc.x, vc.z, px, pz) * sign < -1e-5) continue;
          if (edgeFn(vc.x, vc.z, va.x, va.z, px, pz) * sign < -1e-5) continue;
          grid[rowOff + gx] = 1;
          any = true;
        }
      }
    }
  }
  return any;
}

/**
 * Computes the cached medial-axis ridge field for MAT_PASSEIO_URBANO so
 * central rain gardens can be built/resized instantaneously on slider change.
 */
export function analyzePromenadeMedialField(promenadeMeshes, manualRainGardenMeshes, siteBox, modelScale) {
  if (!promenadeMeshes || promenadeMeshes.length === 0) return null;

  const pBox = new THREE.Box3();
  for (const m of promenadeMeshes) pBox.expandByObject(m);
  if (pBox.isEmpty()) return null;

  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const invScale = 1.0 / safeScale;
  const padWorld = 0.5 * safeScale;
  const minX = pBox.min.x - padWorld;
  const maxX = pBox.max.x + padWorld;
  const minZ = pBox.min.z - padWorld;
  const maxZ = pBox.max.z + padWorld;

  const spanX = Math.max(maxX - minX, 0.2);
  const spanZ = Math.max(maxZ - minZ, 0.2);
  const maxSpanM = Math.max(spanX, spanZ) * invScale;
  const targetCellM = THREE.MathUtils.clamp(maxSpanM / 180, 0.14, 0.28);
  const cellWorld = targetCellM * safeScale;

  const nx = THREE.MathUtils.clamp(Math.ceil(spanX / cellWorld), 24, 196);
  const nz = THREE.MathUtils.clamp(Math.ceil(spanZ / cellWorld), 24, 196);
  const cellW = spanX / nx;
  const cellH = spanZ / nz;
  const cellWM = cellW * invScale;
  const cellHM = cellH * invScale;
  const diagM = Math.hypot(cellWM, cellHM);

  const occupied = new Uint8Array(nx * nz);
  const anyOcc = rasterizeMeshesXZ(promenadeMeshes, occupied, minX, minZ, cellW, cellH, nx, nz);
  if (!anyOcc) return null;

  // Rasterize manual MAT_JARDIM_CHUVA + small clearance margin to avoid overlap
  const excluded = new Uint8Array(nx * nz);
  if (manualRainGardenMeshes && manualRainGardenMeshes.length > 0) {
    rasterizeMeshesXZ(manualRainGardenMeshes, excluded, minX, minZ, cellW, cellH, nx, nz);
    const dilateR = Math.max(1, Math.ceil(0.45 / Math.min(cellWM, cellHM)));
    const copy = excluded.slice();
    for (let gz = 0; gz < nz; gz += 1) {
      for (let gx = 0; gx < nx; gx += 1) {
        if (!copy[gz * nx + gx]) continue;
        for (let dz = -dilateR; dz <= dilateR; dz += 1) {
          const nzIdx = gz + dz;
          if (nzIdx < 0 || nzIdx >= nz) continue;
          for (let dx = -dilateR; dx <= dilateR; dx += 1) {
            const nxIdx = gx + dx;
            if (nxIdx >= 0 && nxIdx < nx) excluded[nzIdx * nx + nxIdx] = 1;
          }
        }
      }
    }
  }

  // Two-pass Chamfer Euclidean Distance Transform (in real meters) to promenade borders
  const distM = new Float32Array(nx * nz);
  const INF = 1e6;
  for (let i = 0; i < distM.length; i += 1) {
    distM[i] = occupied[i] ? INF : 0;
  }

  for (let gz = 0; gz < nz; gz += 1) {
    const row = gz * nx;
    for (let gx = 0; gx < nx; gx += 1) {
      let d = distM[row + gx];
      if (d === 0) continue;
      if (gx > 0) d = Math.min(d, distM[row + gx - 1] + cellWM);
      if (gz > 0) {
        const up = (gz - 1) * nx;
        d = Math.min(d, distM[up + gx] + cellHM);
        if (gx > 0) d = Math.min(d, distM[up + gx - 1] + diagM);
        if (gx < nx - 1) d = Math.min(d, distM[up + gx + 1] + diagM);
      }
      distM[row + gx] = d;
    }
  }
  for (let gz = nz - 1; gz >= 0; gz -= 1) {
    const row = gz * nx;
    for (let gx = nx - 1; gx >= 0; gx -= 1) {
      let d = distM[row + gx];
      if (d === 0) continue;
      if (gx < nx - 1) d = Math.min(d, distM[row + gx + 1] + cellWM);
      if (gz < nz - 1) {
        const dn = (gz + 1) * nx;
        d = Math.min(d, distM[dn + gx] + cellHM);
        if (gx > 0) d = Math.min(d, distM[dn + gx - 1] + diagM);
        if (gx < nx - 1) d = Math.min(d, distM[dn + gx + 1] + diagM);
      }
      distM[row + gx] = d;
    }
  }

  // Extract medial-axis ridge points (works on straight/curved wide corridors & circular widenings)
  const rawRidges = [];
  const ridgeTol = 0.04;
  const outerPadWorld = 0.42 * safeScale;
  const hasSiteBox = siteBox && !siteBox.isEmpty();

  for (let gz = 1; gz < nz - 1; gz += 1) {
    const row = gz * nx;
    const wz = minZ + (gz + 0.5) * cellH;
    for (let gx = 1; gx < nx - 1; gx += 1) {
      const idx = row + gx;
      if (!occupied[idx] || excluded[idx]) continue;
      const d = distM[idx];
      if (d < MIN_CORRIDOR_HALF_WIDTH_M) continue;

      const wx = minX + (gx + 0.5) * cellW;
      if (
        hasSiteBox &&
        (wx < siteBox.min.x + outerPadWorld ||
          wx > siteBox.max.x - outerPadWorld ||
          wz < siteBox.min.z + outerPadWorld ||
          wz > siteBox.max.z - outerPadWorld)
      ) {
        continue;
      }

      const isRidgeEW = d >= distM[idx - 1] - ridgeTol && d >= distM[idx + 1] - ridgeTol;
      const isRidgeNS = d >= distM[idx - nx] - ridgeTol && d >= distM[idx + nx] - ridgeTol;
      const isRidgeD1 = d >= distM[idx - nx - 1] - ridgeTol && d >= distM[idx + nx + 1] - ridgeTol;
      const isRidgeD2 = d >= distM[idx - nx + 1] - ridgeTol && d >= distM[idx + nx - 1] - ridgeTol;
      const ridgeCount = (isRidgeEW ? 1 : 0) + (isRidgeNS ? 1 : 0) + (isRidgeD1 ? 1 : 0) + (isRidgeD2 ? 1 : 0);
      if (ridgeCount >= 2) {
        rawRidges.push({ x: wx, z: wz, rMedialM: d });
      }
    }
  }

  if (rawRidges.length === 0) return null;

  // Sort by largest radius first and thin slightly (~0.26 m spacing) for fast smooth SDF evaluation
  rawRidges.sort((a, b) => b.rMedialM - a.rMedialM);
  const ridges = [];
  const minSpaceWorldSq = Math.pow(0.26 * safeScale, 2);
  for (const r of rawRidges) {
    let tooClose = false;
    for (let i = 0; i < ridges.length; i += 1) {
      const dx = ridges[i].x - r.x;
      const dz = ridges[i].z - r.z;
      if (dx * dx + dz * dz < minSpaceWorldSq) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) ridges.push(r);
  }

  return {
    minX,
    minZ,
    cellW,
    cellH,
    nx,
    nz,
    safeScale,
    invScale,
    occupied,
    excluded,
    ridges,
    refMaxY: pBox.max.y,
    refMinY: pBox.min.y,
  };
}

// ============================================================================
// Marching Squares Smooth Loop & Exact Bed Triangulation Builder
// ============================================================================

function buildSdfAndPolygons(field, widthPct) {
  const { minX, minZ, cellW, cellH, nx, nz, safeScale, invScale, occupied, excluded, ridges } = field;
  const f = THREE.MathUtils.clamp(Number(widthPct) || DEFAULT_RAIN_GARDEN_WIDTH_PCT, RAIN_GARDEN_WIDTH_PCT_MIN, RAIN_GARDEN_WIDTH_PCT_MAX) / 100;

  // Vertex grid is (nx + 1) x (nz + 1) so cell (gx, gz) spans [gx..gx+1] x [gz..gz+1]
  const vx = nx + 1;
  const vz = nz + 1;
  const phi = new Float32Array(vx * vz);
  phi.fill(999);

  let anyInside = false;
  for (let i = 0; i < ridges.length; i += 1) {
    const r = ridges[i];
    const rGardenM = Math.min(r.rMedialM * f, r.rMedialM - MIN_LATERAL_LANE_M);
    if (rGardenM < MIN_GARDEN_HALF_WIDTH_M) continue;

    const rWorld = rGardenM * safeScale;
    const pad = rWorld + Math.max(cellW, cellH) * 1.5;
    const ix0 = Math.max(0, Math.floor((r.x - pad - minX) / cellW));
    const ix1 = Math.min(vx - 1, Math.ceil((r.x + pad - minX) / cellW));
    const iz0 = Math.max(0, Math.floor((r.z - pad - minZ) / cellH));
    const iz1 = Math.min(vz - 1, Math.ceil((r.z + pad - minZ) / cellH));

    for (let iz = iz0; iz <= iz1; iz += 1) {
      const wz = minZ + iz * cellH;
      const row = iz * vx;
      for (let ix = ix0; ix <= ix1; ix += 1) {
        const wx = minX + ix * cellW;
        const dM = Math.hypot(wx - r.x, wz - r.z) * invScale - rGardenM;
        const pIdx = row + ix;
        if (dM < phi[pIdx]) {
          phi[pIdx] = dM;
          if (dM < 0) anyInside = true;
        }
      }
    }
  }

  if (!anyInside) return { loops: [], bedTrisXZ: [] };

  // Enforce promenade interior & manual rain garden exclusion on SDF vertices
  for (let iz = 0; iz < vz; iz += 1) {
    const row = iz * vx;
    const cz = Math.min(nz - 1, Math.max(0, iz));
    const czm = Math.min(nz - 1, Math.max(0, iz - 1));
    for (let ix = 0; ix < vx; ix += 1) {
      const cx = Math.min(nx - 1, Math.max(0, ix));
      const cxm = Math.min(nx - 1, Math.max(0, ix - 1));
      const blocked =
        !occupied[cz * nx + cx] ||
        !occupied[cz * nx + cxm] ||
        !occupied[czm * nx + cx] ||
        !occupied[czm * nx + cxm] ||
        excluded[cz * nx + cx] ||
        excluded[cz * nx + cxm] ||
        excluded[czm * nx + cx] ||
        excluded[czm * nx + cxm];
      if (blocked && phi[row + ix] < 0.05) {
        phi[row + ix] = 0.05;
      }
    }
  }

  // Extract boundary segments & exact clipped cell triangles (negative phi = interior)
  const contourSegs = [];
  const bedTrisXZ = [];
  const interp = (a, b, va, vb) => {
    const denom = vb - va;
    const t = Math.abs(denom) > 1e-6 ? THREE.MathUtils.clamp(-va / denom, 0.02, 0.98) : 0.5;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };

  for (let gz = 0; gz < nz; gz += 1) {
    const z0 = minZ + gz * cellH;
    const z1 = z0 + cellH;
    const r0 = gz * vx;
    const r1 = (gz + 1) * vx;
    for (let gx = 0; gx < nx; gx += 1) {
      const v0 = phi[r0 + gx];
      const v1 = phi[r0 + gx + 1];
      const v2 = phi[r1 + gx + 1];
      const v3 = phi[r1 + gx];
      const mask = (v0 < 0 ? 1 : 0) | (v1 < 0 ? 2 : 0) | (v2 < 0 ? 4 : 0) | (v3 < 0 ? 8 : 0);
      if (mask === 0) continue;

      const x0 = minX + gx * cellW;
      const x1 = x0 + cellW;
      const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      const v = [v0, v1, v2, v3];

      if (mask === 15) {
        bedTrisXZ.push(c[0], c[2], c[1], c[0], c[3], c[2]);
        continue;
      }

      // Clip quad against phi <= 0 (handles all 14 partial Marching Squares cases cleanly)
      const poly = [];
      const crossings = [];
      for (let e = 0; e < 4; e += 1) {
        const ne = (e + 1) & 3;
        const inA = v[e] < 0;
        const inB = v[ne] < 0;
        if (inA) poly.push(c[e]);
        if (inA !== inB) {
          const pCross = interp(c[e], c[ne], v[e], v[ne]);
          poly.push(pCross);
          crossings.push({ pt: pCross, entering: !inA });
        }
      }

      if (poly.length >= 3) {
        for (let k = 1; k + 1 < poly.length; k += 1) {
          bedTrisXZ.push(poly[0], poly[k + 1], poly[k]);
        }
      }

      if (crossings.length === 2) {
        // Orient segment so interior (phi < 0) is consistently on one side
        const a = crossings[0].entering ? crossings[1].pt : crossings[0].pt;
        const b = crossings[0].entering ? crossings[0].pt : crossings[1].pt;
        contourSegs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1] });
      } else if (crossings.length === 4) {
        contourSegs.push({ ax: crossings[0].pt[0], az: crossings[0].pt[1], bx: crossings[1].pt[0], bz: crossings[1].pt[1] });
        contourSegs.push({ ax: crossings[2].pt[0], az: crossings[2].pt[1], bx: crossings[3].pt[0], bz: crossings[3].pt[1] });
      }
    }
  }

  // Chain contour segments into closed smooth loops
  const keyScale = 1 / Math.max(cellW * 0.02, 1e-5);
  const ptKey = (x, z) => `${Math.round(x * keyScale)}_${Math.round(z * keyScale)}`;
  const adj = new Map();
  for (let i = 0; i < contourSegs.length; i += 1) {
    const s = contourSegs[i];
    const ka = ptKey(s.ax, s.az);
    const kb = ptKey(s.bx, s.bz);
    if (ka === kb) continue;
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka).push({ idx: i, toKey: kb, x: s.bx, z: s.bz });
    adj.get(kb).push({ idx: i, toKey: ka, x: s.ax, z: s.az });
  }

  const used = new Uint8Array(contourSegs.length);
  const loops = [];
  const minPerimeterWorld = 1.6 * safeScale;

  for (let i = 0; i < contourSegs.length; i += 1) {
    if (used[i]) continue;
    const s = contourSegs[i];
    used[i] = 1;
    const pts = [{ x: s.ax, z: s.az }, { x: s.bx, z: s.bz }];
    let currKey = ptKey(s.bx, s.bz);
    const startKey = ptKey(s.ax, s.az);

    for (let step = 0; step < contourSegs.length; step += 1) {
      if (currKey === startKey) break;
      const list = adj.get(currKey) || [];
      let moved = false;
      for (const nxt of list) {
        if (!used[nxt.idx]) {
          used[nxt.idx] = 1;
          currKey = nxt.toKey;
          pts.push({ x: nxt.x, z: nxt.z });
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }

    if (currKey === startKey && pts.length > 3) pts.pop();
    if (pts.length < 6) continue;

    // Gentle Laplacian smoothing (2 passes) for crisp architectural curves
    for (let pass = 0; pass < 2; pass += 1) {
      const n = pts.length;
      const next = new Array(n);
      for (let k = 0; k < n; k += 1) {
        const prev = pts[(k - 1 + n) % n];
        const curr = pts[k];
        const nxt = pts[(k + 1) % n];
        next[k] = {
          x: curr.x * 0.54 + (prev.x + nxt.x) * 0.23,
          z: curr.z * 0.54 + (prev.z + nxt.z) * 0.23,
        };
      }
      for (let k = 0; k < n; k += 1) pts[k] = next[k];
    }

    let perim = 0;
    let signedArea2 = 0;
    for (let k = 0; k < pts.length; k += 1) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      perim += Math.hypot(b.x - a.x, b.z - a.z);
      signedArea2 += a.x * b.z - b.x * a.z;
    }
    if (perim < minPerimeterWorld) continue;

    // Ensure CCW in XZ so inward normal is always (-tz, tx) or (tz, -tx) pointing into the rain garden
    const ccw = signedArea2 > 0;
    const segInwards = [];
    for (let k = 0; k < pts.length; k += 1) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const tx = (b.x - a.x) / len;
      const tz = (b.z - a.z) / len;
      segInwards.push(ccw ? { x: -tz, z: tx } : { x: tz, z: -tx });
    }
    loops.push({ points: pts, segInwards, isClosed: true });
  }

  return { loops, bedTrisXZ };
}

/**
 * Generates the auto central rain garden bed mesh (MAT_JARDIM_CHUVA substrate),
 * flush containment border (#D6D2C8) and boundary edge list for dense vegetation.
 */
export function buildAutoRainGardenGeometry({
  field,
  widthPct,
  promenadeMeshes,
  rainGardenMaterial,
}) {
  if (!field || !promenadeMeshes?.length) {
    return { bedMesh: null, borderMesh: null, borderEdges: [], islandCount: 0 };
  }

  const { loops, bedTrisXZ } = buildSdfAndPolygons(field, widthPct);
  if (loops.length === 0 || bedTrisXZ.length === 0) {
    return { bedMesh: null, borderMesh: null, borderEdges: [], islandCount: 0 };
  }

  const modelScale = field.safeScale;
  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);
  const rayOrigin = new THREE.Vector3();
  const rayTopY = field.refMaxY + 2.0 * modelScale;
  const rayFar = (field.refMaxY - field.refMinY) + 4.5 * modelScale;
  const fallbackY = field.refMinY;

  // Spatial cache for surface Y queries (avoids redundant raycasts on shared grid vertices)
  const yCache = new Map();
  const qScale = 1 / Math.max(field.cellW * 0.05, 1e-4);
  const samplePromenadeY = (x, z) => {
    const key = `${Math.round(x * qScale)}_${Math.round(z * qScale)}`;
    const cached = yCache.get(key);
    if (cached !== undefined) return cached;
    rayOrigin.set(x, rayTopY, z);
    raycaster.set(rayOrigin, downDir);
    raycaster.far = rayFar;
    const hits = raycaster.intersectObjects(promenadeMeshes, false);
    const y = hits.length > 0 ? hits[0].point.y : fallbackY;
    yCache.set(key, y);
    return y;
  };

  // Project loop points to exact promenade elevation & collect border edges for vegetation inset
  const borderEdges = [];
  for (const loop of loops) {
    for (let i = 0; i < loop.points.length; i += 1) {
      const p = loop.points[i];
      p.y = samplePromenadeY(p.x, p.z);
    }
    for (let i = 0; i < loop.points.length; i += 1) {
      const a = loop.points[i];
      const b = loop.points[(i + 1) % loop.points.length];
      borderEdges.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z });
    }
  }

  const borderMesh = createFlushBorderMesh(loops, modelScale, {
    widthM: PROMENADE_CURB_WIDTH_M,
    heightM: RAIN_GARDEN_BORDER_HEIGHT_M,
    color: PROMENADE_CURB_COLOR,
    name: 'Procedural_Auto_RainGarden_Border',
  });

  // Build raised bioretention substrate bed mesh (+0.012 m above promenade pavers)
  const bedLift = 0.012 * modelScale;
  const positions = new Float32Array(bedTrisXZ.length * 3);
  for (let i = 0; i < bedTrisXZ.length; i += 1) {
    const pt = bedTrisXZ[i];
    positions[i * 3] = pt[0];
    positions[i * 3 + 1] = samplePromenadeY(pt[0], pt[1]) + bedLift;
    positions[i * 3 + 2] = pt[1];
  }

  const bedGeo = new THREE.BufferGeometry();
  bedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  bedGeo.computeVertexNormals();
  bedGeo.computeBoundingBox();
  bedGeo.computeBoundingSphere();

  const bedMesh = new THREE.Mesh(bedGeo, rainGardenMaterial);
  bedMesh.name = 'Procedural_Auto_RainGarden_Bed';
  bedMesh.castShadow = false;
  bedMesh.receiveShadow = true;
  bedMesh.userData.originalMaterial = rainGardenMaterial;
  bedMesh.userData.isRainGarden = true;
  bedMesh.userData.isContourGround = true;
  bedMesh.userData.isRoadEmbellishment = true;

  return { bedMesh, borderMesh, borderEdges, islandCount: loops.length };
}
