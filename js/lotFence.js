// ============================================================================
// Procedural Inset Metallic Lot Fence System (js/lotFence.js)
// Submódulo de js/roadEmbellishment.js para MAT_LOTE_GRADIL:
// offset interno 2D com limite de miter, projeção vertical sobre o terreno,
// guia/mureta baixa de concreto (#D8D6CF, 0,12×0,12 m), longarinas horizontais
// consolidadas em aço grafite (#2B2E33, metalness 0,65, roughness 0,45),
// InstancedMesh de montantes (2,0 m) e barras verticais (0,14 m), além de
// abertura de acesso opcional (3,2 m) voltada para a calçada/passeio próximo.
// ============================================================================

import * as THREE from 'three';
import { offsetChainInwardXZ } from './roadBoundary.js';

export const FENCE_SETBACK_MIN = 0.15;
export const FENCE_SETBACK_MAX = 1.50;
export const DEFAULT_FENCE_SETBACK = 0.40;

export const FENCE_HEIGHT_MIN = 0.80;
export const FENCE_HEIGHT_MAX = 2.20;
export const DEFAULT_FENCE_HEIGHT = 1.20;

export const FENCE_PLINTH_HEIGHT_M = 0.12;
export const FENCE_PLINTH_WIDTH_M = 0.12;
export const FENCE_PLINTH_COLOR = 0xd8d6cf;

export const FENCE_METAL_COLOR = 0x2b2e33;
export const FENCE_POST_SPACING_M = 2.0;
export const FENCE_PICKET_SPACING_M = 0.14;
export const FENCE_GATE_WIDTH_M = 3.2;

function pointToEdgesDistXZ(px, pz, edges) {
  let minSq = Infinity;
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    const abx = e.bx - e.ax;
    const abz = e.bz - e.az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 1e-8 ? THREE.MathUtils.clamp(((px - e.ax) * abx + (pz - e.az) * abz) / lenSq, 0, 1) : 0;
    const dx = px - (e.ax + abx * t);
    const dz = pz - (e.az + abz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

/**
 * Samples a point along a closed/open polyline at cumulative horizontal arc distance `targetS`.
 */
function samplePolylineAtDist(pts, segLens, targetS, isClosed) {
  const n = pts.length;
  const segCount = isClosed ? n : n - 1;
  let accum = 0;
  for (let s = 0; s < segCount; s += 1) {
    const len = segLens[s];
    if (accum + len >= targetS || s === segCount - 1) {
      const t = len > 1e-6 ? THREE.MathUtils.clamp((targetS - accum) / len, 0, 1) : 0;
      const a = pts[s];
      const b = pts[(s + 1) % n];
      return {
        segIdx: s,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      };
    }
    accum += len;
  }
  return { segIdx: 0, x: pts[0].x, y: pts[0].y, z: pts[0].z };
}

/**
 * Splits a closed lot loop to carve a `gateWidthWorld` (3.2 m) access opening
 * centered on the straight frontage side facing the nearest MAT_CALCADA or
 * MAT_PASSEIO_URBANO edge. Returns an array of open/closed polylines to build.
 */
function applyFrontageGateOpening(loop, frontageEdges, gateWidthWorld, modelScale) {
  if (!loop.isClosed || loop.points.length < 3 || !frontageEdges || frontageEdges.length === 0) {
    return [loop];
  }

  const pts = loop.points;
  const n = pts.length;
  const segLens = new Float64Array(n);
  const segDirs = new Array(n);
  let totalPerim = 0;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    segLens[i] = len;
    segDirs[i] = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: 1, z: 0 };
    totalPerim += len;
  }

  const minGateRun = gateWidthWorld + 0.4 * modelScale;
  if (totalPerim < minGateRun + 2.0 * modelScale) return [loop];

  // Group collinear adjacent segments (< 12°) into logical frontage sides
  const cosCollinear = Math.cos((12 * Math.PI) / 180);
  const segStartS = new Float64Array(n);
  let runAcc = 0;
  for (let i = 0; i < n; i += 1) {
    segStartS[i] = runAcc;
    runAcc += segLens[i];
  }

  const visited = new Uint8Array(n);
  const runs = [];
  for (let i = 0; i < n; i += 1) {
    if (visited[i] || segLens[i] < 1e-4) continue;
    // Walk backward to start of collinear run
    let start = i;
    for (let step = 0; step < n; step += 1) {
      const prev = (start - 1 + n) % n;
      if (visited[prev] || segLens[prev] < 1e-4) break;
      const dot = segDirs[prev].x * segDirs[start].x + segDirs[prev].z * segDirs[start].z;
      if (dot < cosCollinear) break;
      start = prev;
      if (start === i) break;
    }

    let curr = start;
    let runLen = 0;
    const startS = segStartS[start];
    for (let step = 0; step < n; step += 1) {
      if (visited[curr]) break;
      visited[curr] = 1;
      runLen += segLens[curr];
      const next = (curr + 1) % n;
      if (visited[next] || segLens[next] < 1e-4) break;
      const dot = segDirs[curr].x * segDirs[next].x + segDirs[curr].z * segDirs[next].z;
      if (dot < cosCollinear) break;
      curr = next;
    }

    if (runLen >= minGateRun) {
      runs.push({ startS, len: runLen });
    }
  }

  if (runs.length === 0) return [loop];

  // Pick the frontage side closest to MAT_CALCADA / MAT_PASSEIO_URBANO (within 14 m)
  const maxFrontageDist = 14.0 * modelScale;
  let bestRun = null;
  let bestDist = Infinity;
  for (const run of runs) {
    const midS = (run.startS + run.len * 0.5) % totalPerim;
    const q1S = (run.startS + run.len * 0.25) % totalPerim;
    const q3S = (run.startS + run.len * 0.75) % totalPerim;
    const pMid = samplePolylineAtDist(pts, segLens, midS, true);
    const pQ1 = samplePolylineAtDist(pts, segLens, q1S, true);
    const pQ3 = samplePolylineAtDist(pts, segLens, q3S, true);
    const d = Math.min(
      pointToEdgesDistXZ(pMid.x, pMid.z, frontageEdges),
      pointToEdgesDistXZ(pQ1.x, pQ1.z, frontageEdges),
      pointToEdgesDistXZ(pQ3.x, pQ3.z, frontageEdges)
    );
    if (d < bestDist) {
      bestDist = d;
      bestRun = run;
    }
  }

  if (!bestRun || bestDist > maxFrontageDist) return [loop];

  // Carve centered 3.2 m opening along bestRun -> convert closed loop into one open polyline
  const openStartS = (bestRun.startS + (bestRun.len - gateWidthWorld) * 0.5) % totalPerim;
  const openEndS = (openStartS + gateWidthWorld) % totalPerim;
  const pEnd = samplePolylineAtDist(pts, segLens, openEndS, true);
  const pStart = samplePolylineAtDist(pts, segLens, openStartS, true);

  // Trace around the loop from openEndS forward to openStartS
  const openPts = [{ x: pEnd.x, y: pEnd.y, z: pEnd.z, isCorner: true }];
  const remainDist = totalPerim - gateWidthWorld;
  let walked = 0;
  let segIdx = pEnd.segIdx;
  let currX = pEnd.x;
  let currZ = pEnd.z;

  for (let step = 0; step <= n + 2; step += 1) {
    const nextVertIdx = (segIdx + 1) % n;
    const nv = pts[nextVertIdx];
    const segRemain = Math.hypot(nv.x - currX, nv.z - currZ);
    if (walked + segRemain >= remainDist - 1e-4) {
      openPts.push({ x: pStart.x, y: pStart.y, z: pStart.z, isCorner: true });
      break;
    }
    if (segRemain > 1e-4) {
      openPts.push({ x: nv.x, y: nv.y, z: nv.z, isCorner: true });
    }
    walked += segRemain;
    currX = nv.x;
    currZ = nv.z;
    segIdx = nextVertIdx;
  }

  return openPts.length >= 2 ? [{ points: openPts, isClosed: false }] : [loop];
}

/**
 * Subdivides each polyline span (<= 1.0 m steps) and raycasts every vertex
 * vertically onto the terrain/lot meshes so the fence follows ground slopes.
 */
function projectPolylineToTerrain(poly, raycastTargets, modelScale, refMaxY, refMinY) {
  const maxStep = 1.0 * modelScale;
  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);
  const rayOrigin = new THREE.Vector3();
  const rayTop = refMaxY + 2.5 * modelScale;
  const rayFar = (refMaxY - refMinY) + 6.0 * modelScale;

  const sampleY = (x, fallbackY, z) => {
    if (!raycastTargets || raycastTargets.length === 0) return fallbackY;
    rayOrigin.set(x, rayTop, z);
    raycaster.set(rayOrigin, downDir);
    raycaster.far = rayFar;
    const hits = raycaster.intersectObjects(raycastTargets, false);
    return hits.length > 0 ? hits[0].point.y : fallbackY;
  };

  const src = poly.points;
  const n = src.length;
  const segCount = poly.isClosed ? n : n - 1;
  const projected = [];

  for (let s = 0; s < segCount; s += 1) {
    const a = src[s];
    const b = src[(s + 1) % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-4) continue;
    const subs = Math.max(1, Math.ceil(len / maxStep));

    for (let k = 0; k < subs; k += 1) {
      const t = k / subs;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const fy = a.y + (b.y - a.y) * t;
      projected.push({ x, y: sampleY(x, fy, z), z, isCorner: k === 0 });
    }
  }

  if (!poly.isClosed && n > 0) {
    const last = src[n - 1];
    projected.push({ x: last.x, y: sampleY(last.x, last.y, last.z), z: last.z, isCorner: true });
  }

  return { points: projected, isClosed: poly.isClosed };
}

/**
 * Appends a swept rectangular bar (top, bottom, left, right faces + end caps on open polylines)
 * along a projected polyline into `positions` for consolidated BufferGeometry output.
 */
function appendSweptProfile(positions, poly, { halfW, yBottomOff, yTopOff }) {
  const pts = poly.points;
  const n = pts.length;
  const segCount = poly.isClosed ? n : n - 1;
  if (segCount < 1) return;

  const leftPts = new Array(n);
  const rightPts = new Array(n);

  const getSegLeft = (sIdx) => {
    const a = pts[sIdx];
    const b = pts[(sIdx + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: -dz / len, z: dx / len };
  };

  for (let i = 0; i < n; i += 1) {
    const p = pts[i];
    const prevS = i > 0 ? i - 1 : poly.isClosed ? segCount - 1 : 0;
    const nextS = i < segCount ? i : segCount - 1;
    const n0 = getSegLeft(prevS);
    const n1 = getSegLeft(nextS);
    let nx = n0.x + n1.x;
    let nz = n0.z + n1.z;
    const nLen = Math.hypot(nx, nz);
    let miter = 1.0;
    if (nLen > 1e-4) {
      nx /= nLen;
      nz /= nLen;
      miter = Math.min(1.6, 1.0 / Math.max(0.4, nx * n0.x + nz * n0.z));
    } else {
      nx = n0.x;
      nz = n0.z;
    }
    const ox = nx * halfW * miter;
    const oz = nz * halfW * miter;
    leftPts[i] = { x: p.x + ox, z: p.z + oz, yB: p.y + yBottomOff, yT: p.y + yTopOff };
    rightPts[i] = { x: p.x - ox, z: p.z - oz, yB: p.y + yBottomOff, yT: p.y + yTopOff };
  }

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

  for (let s = 0; s < segCount; s += 1) {
    const i0 = s;
    const i1 = (s + 1) % n;
    const L0 = leftPts[i0];
    const L1 = leftPts[i1];
    const R0 = rightPts[i0];
    const R1 = rightPts[i1];

    // Top (+Y)
    pushQuad([R0.x, R0.yT, R0.z], [R1.x, R1.yT, R1.z], [L1.x, L1.yT, L1.z], [L0.x, L0.yT, L0.z]);
    // Bottom (-Y)
    pushQuad([L0.x, L0.yB, L0.z], [L1.x, L1.yB, L1.z], [R1.x, R1.yB, R1.z], [R0.x, R0.yB, R0.z]);
    // Left side
    pushQuad([L0.x, L0.yB, L0.z], [L0.x, L0.yT, L0.z], [L1.x, L1.yT, L1.z], [L1.x, L1.yB, L1.z]);
    // Right side
    pushQuad([R1.x, R1.yB, R1.z], [R1.x, R1.yT, R1.z], [R0.x, R0.yT, R0.z], [R0.x, R0.yB, R0.z]);

    if (!poly.isClosed && s === 0) {
      pushQuad([L0.x, L0.yB, L0.z], [R0.x, R0.yB, R0.z], [R0.x, R0.yT, R0.z], [L0.x, L0.yT, L0.z]);
    }
    if (!poly.isClosed && s === segCount - 1) {
      pushQuad([R1.x, R1.yB, R1.z], [L1.x, L1.yB, L1.z], [L1.x, L1.yT, L1.z], [R1.x, R1.yT, R1.z]);
    }
  }
}

/**
 * Builds the complete procedural 3D inset metallic lot fence group for MAT_LOTE_GRADIL:
 * - Consolidated low concrete plinth (#D8D6CF, 0.12 m x 0.12 m)
 * - Consolidated top & bottom horizontal rails (#2B2E33, metalness 0.65, roughness 0.45)
 * - InstancedMesh structural main posts (every 2.0 m + corners/jambs)
 * - InstancedMesh fine vertical pickets (every 0.14 m)
 */
export function buildLotFenceGroup({
  lotChains = [],
  lotFenceMeshes = [],
  terrainMeshes = [],
  frontageEdges = [],
  modelScale = 1.0,
  recuoGradil = DEFAULT_FENCE_SETBACK,
  alturaGradil = DEFAULT_FENCE_HEIGHT,
  portaoGradil = true,
}) {
  if (!lotChains || lotChains.length === 0) return { group: null, lotCount: 0, postCount: 0, picketCount: 0 };

  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const setbackWorld = THREE.MathUtils.clamp(Number(recuoGradil) || DEFAULT_FENCE_SETBACK, FENCE_SETBACK_MIN, FENCE_SETBACK_MAX) * safeScale;
  const heightWorld = THREE.MathUtils.clamp(Number(alturaGradil) || DEFAULT_FENCE_HEIGHT, FENCE_HEIGHT_MIN, FENCE_HEIGHT_MAX) * safeScale;
  const plinthH = FENCE_PLINTH_HEIGHT_M * safeScale;
  const plinthHalfW = (FENCE_PLINTH_WIDTH_M * 0.5) * safeScale;
  const skirtDepth = 0.045 * safeScale;
  const gateWidthWorld = FENCE_GATE_WIDTH_M * safeScale;
  const postSpacing = FENCE_POST_SPACING_M * safeScale;
  const picketSpacing = FENCE_PICKET_SPACING_M * safeScale;

  const rayTargets = [...(lotFenceMeshes || []), ...(terrainMeshes || [])];
  const refBox = new THREE.Box3();
  for (const m of lotFenceMeshes) refBox.expandByObject(m);
  const refMaxY = refBox.isEmpty() ? 5 : refBox.max.y;
  const refMinY = refBox.isEmpty() ? 0 : refBox.min.y;

  const projectedPolys = [];
  let lotCount = 0;

  for (const chain of lotChains) {
    const inset = offsetChainInwardXZ(chain, setbackWorld, {
      maxMiter: 1.75,
      minSegLen: 0.05 * safeScale,
      minAreaWorld: 1.0 * safeScale * safeScale,
    });
    if (!inset) continue;
    lotCount += 1;

    const pieces = portaoGradil
      ? applyFrontageGateOpening(inset, frontageEdges, gateWidthWorld, safeScale)
      : [inset];

    for (const piece of pieces) {
      const proj = projectPolylineToTerrain(piece, rayTargets, safeScale, refMaxY, refMinY);
      if (proj.points.length >= 2) projectedPolys.push(proj);
    }
  }

  if (projectedPolys.length === 0) {
    return { group: null, lotCount: 0, postCount: 0, picketCount: 0 };
  }

  // 1. Consolidated concrete plinth + top/bottom metal rails
  const plinthPositions = [];
  const railPositions = [];
  const railHalfW = 0.021 * safeScale;
  const railThickness = 0.034 * safeScale;
  const lowerRailBot = plinthH + 0.055 * safeScale;
  const upperRailTop = Math.max(lowerRailBot + railThickness * 2.5, heightWorld - 0.025 * safeScale);

  const postTransforms = []; // [{ x, y, z, yaw, h }]
  const picketTransforms = []; // [{ x, y, z, yaw, h }]
  const postClearSq = Math.pow(0.055 * safeScale, 2);

  for (const poly of projectedPolys) {
    appendSweptProfile(plinthPositions, poly, {
      halfW: plinthHalfW,
      yBottomOff: -skirtDepth,
      yTopOff: plinthH,
    });
    appendSweptProfile(railPositions, poly, {
      halfW: railHalfW,
      yBottomOff: lowerRailBot,
      yTopOff: lowerRailBot + railThickness,
    });
    appendSweptProfile(railPositions, poly, {
      halfW: railHalfW,
      yBottomOff: upperRailTop - railThickness,
      yTopOff: upperRailTop,
    });

    const pts = poly.points;
    const n = pts.length;
    const segCount = poly.isClosed ? n : n - 1;
    const localPosts = [];

    // Sample posts every 2.0 m (plus corners/endpoints) and pickets every 0.14 m
    const postH = Math.max(0.25 * safeScale, heightWorld - plinthH + 0.02 * safeScale);
    const postBaseOff = plinthH - 0.02 * safeScale;
    const picketH = Math.max(0.15 * safeScale, upperRailTop - lowerRailBot - railThickness * 0.5);
    const picketBaseOff = lowerRailBot + railThickness * 0.25;

    let distSincePost = 0;
    const pushPost = (x, y, z, yaw) => {
      for (let k = 0; k < localPosts.length; k += 1) {
        const dx = localPosts[k].x - x;
        const dz = localPosts[k].z - z;
        if (dx * dx + dz * dz < postClearSq * 2.2) return;
      }
      const entry = { x, y: y + postBaseOff + postH * 0.5, z, yaw, h: postH };
      localPosts.push(entry);
      postTransforms.push(entry);
    };

    for (let s = 0; s < segCount; s += 1) {
      const a = pts[s];
      const b = pts[(s + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-4) continue;
      const yaw = Math.atan2(dx, dz);

      if (a.isCorner || s === 0) {
        pushPost(a.x, a.y, a.z, yaw);
        distSincePost = 0;
      }

      // Intermediate posts every 2.0 m along long runs
      let cursor = postSpacing - distSincePost;
      while (cursor < segLen - 0.35 * safeScale) {
        const t = cursor / segLen;
        pushPost(a.x + dx * t, a.y + (b.y - a.y) * t, a.z + dz * t, yaw);
        cursor += postSpacing;
        distSincePost = 0;
      }
      distSincePost = segLen - (cursor - postSpacing);

      if (!poly.isClosed && s === segCount - 1) {
        pushPost(b.x, b.y, b.z, yaw);
      }

      // Fine vertical pickets every 0.14 m (skipping overlaps with structural posts)
      const pCount = Math.floor(segLen / picketSpacing);
      for (let p = 1; p < pCount; p += 1) {
        const t = (p * picketSpacing) / segLen;
        const px = a.x + dx * t;
        const py = a.y + (b.y - a.y) * t;
        const pz = a.z + dz * t;
        let nearPost = false;
        for (let k = 0; k < localPosts.length; k += 1) {
          const pdx = localPosts[k].x - px;
          const pdz = localPosts[k].z - pz;
          if (pdx * pdx + pdz * pdz < postClearSq) {
            nearPost = true;
            break;
          }
        }
        if (!nearPost) {
          picketTransforms.push({ x: px, y: py + picketBaseOff + picketH * 0.5, z: pz, yaw, h: picketH });
        }
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'Procedural_Lot_Fences';
  group.userData.isRoadEmbellishment = true;
  group.userData.lotCount = lotCount;

  // Plinth mesh (#D8D6CF)
  if (plinthPositions.length > 0) {
    const plinthGeo = new THREE.BufferGeometry();
    plinthGeo.setAttribute('position', new THREE.Float32BufferAttribute(plinthPositions, 3));
    plinthGeo.computeVertexNormals();
    plinthGeo.computeBoundingBox();
    plinthGeo.computeBoundingSphere();

    const plinthMat = new THREE.MeshStandardMaterial({
      color: FENCE_PLINTH_COLOR,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.26,
    });

    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.name = 'Procedural_LotFence_Plinth';
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    plinthMesh.userData.originalMaterial = plinthMat;
    plinthMesh.userData.isRoadEmbellishment = true;
    group.add(plinthMesh);
  }

  // Shared matte graphite steel material (#2B2E33, metalness 0.65, roughness 0.45)
  const metalMat = new THREE.MeshStandardMaterial({
    color: FENCE_METAL_COLOR,
    metalness: 0.65,
    roughness: 0.45,
    envMapIntensity: 0.65,
  });

  // Consolidated horizontal rails mesh
  if (railPositions.length > 0) {
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPositions, 3));
    railGeo.computeVertexNormals();
    railGeo.computeBoundingBox();
    railGeo.computeBoundingSphere();

    const railsMesh = new THREE.Mesh(railGeo, metalMat);
    railsMesh.name = 'Procedural_LotFence_Rails';
    railsMesh.castShadow = true;
    railsMesh.receiveShadow = true;
    railsMesh.userData.originalMaterial = metalMat;
    railsMesh.userData.isRoadEmbellishment = true;
    group.add(railsMesh);
  }

  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const dummyMat = new THREE.Matrix4();
  const upAxis = new THREE.Vector3(0, 1, 0);

  // InstancedMesh: Structural main posts (2.0 m spacing)
  if (postTransforms.length > 0) {
    const postW = 0.055 * safeScale;
    const postGeo = new THREE.BoxGeometry(postW, 1, postW);
    const postInst = new THREE.InstancedMesh(postGeo, metalMat, postTransforms.length);
    postInst.name = 'Procedural_LotFence_Posts';
    postInst.castShadow = true;
    postInst.receiveShadow = true;
    postInst.userData.originalMaterial = metalMat;
    postInst.userData.isRoadEmbellishment = true;

    for (let i = 0; i < postTransforms.length; i += 1) {
      const p = postTransforms[i];
      dummyPos.set(p.x, p.y, p.z);
      dummyQuat.setFromAxisAngle(upAxis, p.yaw);
      dummyScale.set(1, p.h, 1);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      postInst.setMatrixAt(i, dummyMat);
    }
    postInst.instanceMatrix.needsUpdate = true;
    group.add(postInst);
  }

  // InstancedMesh: Fine vertical pickets (0.14 m spacing)
  if (picketTransforms.length > 0) {
    const picketW = 0.016 * safeScale;
    const picketGeo = new THREE.BoxGeometry(picketW, 1, picketW);
    const picketInst = new THREE.InstancedMesh(picketGeo, metalMat, picketTransforms.length);
    picketInst.name = 'Procedural_LotFence_Pickets';
    picketInst.castShadow = true;
    picketInst.receiveShadow = true;
    picketInst.userData.originalMaterial = metalMat;
    picketInst.userData.isRoadEmbellishment = true;

    for (let i = 0; i < picketTransforms.length; i += 1) {
      const p = picketTransforms[i];
      dummyPos.set(p.x, p.y, p.z);
      dummyQuat.setFromAxisAngle(upAxis, p.yaw);
      dummyScale.set(1, p.h, 1);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      picketInst.setMatrixAt(i, dummyMat);
    }
    picketInst.instanceMatrix.needsUpdate = true;
    group.add(picketInst);
  }

  return {
    group,
    lotCount,
    postCount: postTransforms.length,
    picketCount: picketTransforms.length,
  };
}

export function disposeLotFenceGroup(group) {
  if (!group) return;
  if (group.parent) group.parent.remove(group);
  const disposedMats = new Set();
  group.traverse((child) => {
    if (!child.isMesh) return;
    child.geometry?.dispose?.();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (m && !disposedMats.has(m)) {
        disposedMats.add(m);
        m.dispose?.();
      }
    }
    const orig = child.userData?.originalMaterial;
    if (orig && !disposedMats.has(orig)) {
      disposedMats.add(orig);
      orig.dispose?.();
    }
  });
}
