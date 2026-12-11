// ============================================================================
// Corner Detection, Cul-de-Sac Filter & Crosswalk InstancedMesh
// (js/roadCrosswalks.js)
// Submódulo de js/roadEmbellishment.js: detecção de balões de retorno
// (turnaround bulbs, raio 5–18 m, zona de exclusão 18 m), validação de esquina
// verdadeira (braços >= 4,0 m e boca de via válida), exclusão de
// MAT_ASFALTO_LOCAL e projeção de faixas termoplásticas (+0,015 m).
// ============================================================================

import * as THREE from 'three';
import { LOCAL_ASPHALT_TAG } from './roadTextures.js';

export const CUL_DE_SAC_MIN_RADIUS_M = 5.0;
export const CUL_DE_SAC_MAX_RADIUS_M = 18.0;
export const CUL_DE_SAC_EXCLUSION_RADIUS_M = 18.0;
export const TRUE_CORNER_MIN_ARM_M = 4.0;

function matchesTagCI(name, tag) {
  if (!name) return false;
  const upper = String(name).trim().toUpperCase();
  return (
    upper === tag ||
    upper.startsWith(`${tag}_`) ||
    upper.startsWith(`${tag}.`) ||
    upper.startsWith(`${tag} `)
  );
}

export function isLocalAsphaltMesh(mesh) {
  if (!mesh) return false;
  if (mesh.userData?.isLocalAsphalt || mesh.userData?.semanticTag === LOCAL_ASPHALT_TAG) {
    return true;
  }
  const rawMat = mesh.userData?.originalMaterial ?? mesh.material;
  const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
  return mats.some((m) => matchesTagCI(m?.name, LOCAL_ASPHALT_TAG));
}

// ============================================================================
// Cul-de-Sac Turnaround Bulb Detector (Arc Runs + Kåsa Least-Squares Circle Fit)
// ============================================================================

function fitCircleXZ(pts, invScale) {
  const n = pts.length;
  if (n < 5) return null;

  let mx = 0;
  let mz = 0;
  for (let i = 0; i < n; i += 1) {
    mx += pts[i].x * invScale;
    mz += pts[i].z * invScale;
  }
  mx /= n;
  mz /= n;

  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;

  for (let i = 0; i < n; i += 1) {
    const u = pts[i].x * invScale - mx;
    const v = pts[i].z * invScale - mz;
    const uu = u * u;
    const vv = v * v;
    suu += uu;
    suv += u * v;
    svv += vv;
    suuu += uu * u;
    svvv += vv * v;
    suvv += u * vv;
    svuu += v * uu;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-6) return null;

  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + svuu);
  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;

  const cxM = mx + uc;
  const czM = mz + vc;

  let sumR = 0;
  const radii = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const r = Math.hypot(pts[i].x * invScale - cxM, pts[i].z * invScale - czM);
    radii[i] = r;
    sumR += r;
  }
  const radiusM = sumR / n;
  if (radiusM < CUL_DE_SAC_MIN_RADIUS_M || radiusM > CUL_DE_SAC_MAX_RADIUS_M) return null;

  let sqErr = 0;
  for (let i = 0; i < n; i += 1) {
    const dr = radii[i] - radiusM;
    sqErr += dr * dr;
  }
  const rmsErrM = Math.sqrt(sqErr / n);
  const maxAllowedErr = Math.max(0.45, radiusM * 0.13);
  if (rmsErrM > maxAllowedErr) return null;

  return { cxM, czM, radiusM, rmsErrM };
}

/**
 * Analyzes free boundary chains of MAT_ASFALTO and MAT_CALCADA to detect
 * closed or semi-closed circular turnaround bulbs (>= 4 consecutive segments
 * with uniform angular step, total sweep >= 135°, fitted radius 5.0–18.0 m).
 */
export function detectCulDeSacCenters(asphaltChains = [], sidewalkChains = [], modelScale = 1.0) {
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const invScale = 1.0 / safeScale;
  const allChains = [...(asphaltChains || []), ...(sidewalkChains || [])];
  if (allChains.length === 0) return [];

  const minTurnRad = (4.0 * Math.PI) / 180;
  const maxTurnRad = (68.0 * Math.PI) / 180;
  const minSweepRad = (135.0 * Math.PI) / 180; // Distinguishes turnaround bulbs from 90° intersection fillets
  const rawCenters = [];

  for (const chain of allChains) {
    const { points, isClosed } = chain;
    const n = points.length;
    if (n < 5) continue;

    const segCount = isClosed ? n : n - 1;
    const segVecs = new Array(segCount);
    for (let s = 0; s < segCount; s += 1) {
      const a = points[s];
      const b = points[(s + 1) % n];
      const dx = (b.x - a.x) * invScale;
      const dz = (b.z - a.z) * invScale;
      const len = Math.hypot(dx, dz);
      segVecs[s] = len > 1e-4 ? { dx: dx / len, dz: dz / len, len } : { dx: 0, dz: 0, len: 0 };
    }

    // Signed turn angle at vertex i between seg (i-1) and seg i
    const turnCount = isClosed ? n : n - 2;
    if (turnCount < 3) continue;
    const turns = new Float64Array(turnCount);
    const validTurn = new Uint8Array(turnCount);

    for (let k = 0; k < turnCount; k += 1) {
      const prevIdx = isClosed ? (k - 1 + segCount) % segCount : k;
      const nextIdx = isClosed ? k : k + 1;
      const s0 = segVecs[prevIdx];
      const s1 = segVecs[nextIdx];
      if (s0.len < 0.25 || s1.len < 0.25 || s0.len > 14.0 || s1.len > 14.0) continue;
      const dot = THREE.MathUtils.clamp(s0.dx * s1.dx + s0.dz * s1.dz, -1, 1);
      const cross = s0.dx * s1.dz - s0.dz * s1.dx;
      const ang = Math.atan2(cross, dot);
      const absA = Math.abs(ang);
      if (absA >= minTurnRad && absA <= maxTurnRad) {
        turns[k] = ang;
        validTurn[k] = 1;
      }
    }

    // Scan contiguous runs of same-sign arc turns (wrap around once for closed loops)
    const scanLen = isClosed ? turnCount * 2 : turnCount;
    let runStart = -1;
    let runSign = 0;

    const evaluateRun = (startIdx, endIdx) => {
      const len = Math.min(endIdx - startIdx, turnCount);
      // >= 4 consecutive segments requires >= 3 consecutive interior turns
      if (len < 3) return;

      let sweep = 0;
      let sumAbs = 0;
      let minAbs = Infinity;
      let maxAbs = 0;
      for (let r = 0; r < len; r += 1) {
        const a = Math.abs(turns[(startIdx + r) % turnCount]);
        sweep += a;
        sumAbs += a;
        if (a < minAbs) minAbs = a;
        if (a > maxAbs) maxAbs = a;
      }
      if (sweep < minSweepRad) return;

      // Uniform angular variation check (robust to slight SketchUp end-segment variance)
      const meanAbs = sumAbs / len;
      let varSum = 0;
      for (let r = 0; r < len; r += 1) {
        const da = Math.abs(turns[(startIdx + r) % turnCount]) - meanAbs;
        varSum += da * da;
      }
      const stdAbs = Math.sqrt(varSum / len);
      if (stdAbs > meanAbs * 0.45 && maxAbs > minAbs * 2.5) return;

      // Collect unique arc vertices spanned by the (len + 1) consecutive segments
      const arcPts = [];
      const seenVerts = new Set();
      const firstSeg = isClosed ? (startIdx - 1 + segCount) % segCount : startIdx;
      const segsInRun = Math.min(len + 1, segCount);
      for (let sOff = 0; sOff <= segsInRun; sOff += 1) {
        const vIdx = (firstSeg + sOff) % n;
        if (!seenVerts.has(vIdx)) {
          seenVerts.add(vIdx);
          arcPts.push(points[vIdx]);
        }
      }

      const fit = fitCircleXZ(arcPts, invScale);
      if (fit) {
        rawCenters.push({
          x: fit.cxM * safeScale,
          z: fit.czM * safeScale,
          radiusM: fit.radiusM,
        });
      }
    };

    for (let i = 0; i <= scanLen; i += 1) {
      const idx = i % turnCount;
      const ok = i < scanLen && validTurn[idx] === 1;
      const sgn = ok ? (turns[idx] > 0 ? 1 : -1) : 0;

      if (ok && runStart === -1) {
        runStart = i;
        runSign = sgn;
      } else if (ok && sgn === runSign) {
        if (i - runStart >= turnCount) {
          evaluateRun(runStart, i);
          runStart = -1;
          runSign = 0;
        }
      } else {
        if (runStart !== -1) {
          evaluateRun(runStart, i);
        }
        if (ok) {
          runStart = i;
          runSign = sgn;
        } else {
          runStart = -1;
          runSign = 0;
        }
      }
    }
  }

  // Deduplicate concentric detections (e.g., inner MAT_ASFALTO bulb + outer MAT_CALCADA bulb)
  const mergeDistSq = Math.pow(6.0 * safeScale, 2);
  const clusters = [];
  for (const c of rawCenters) {
    let merged = false;
    for (const cl of clusters) {
      const dx = c.x - cl.x;
      const dz = c.z - cl.z;
      if (dx * dx + dz * dz <= mergeDistSq) {
        const nextN = cl.count + 1;
        cl.x += (c.x - cl.x) / nextN;
        cl.z += (c.z - cl.z) / nextN;
        cl.radiusM = (cl.radiusM * cl.count + c.radiusM) / nextN;
        cl.count = nextN;
        merged = true;
        break;
      }
    }
    if (!merged) clusters.push({ x: c.x, z: c.z, radiusM: c.radiusM, count: 1 });
  }

  return clusters;
}

// ============================================================================
// Chain Simplification & Crosswalk InstancedMesh Generation
// ============================================================================

function simplifyChainForCorners(chain) {
  const { points, segInwards, isClosed } = chain;
  const n = points.length;
  if (n < 3) return chain;

  const keptPts = [];
  const keptIn = [];
  const cosStraight = Math.cos((8 * Math.PI) / 180);

  for (let i = 0; i < n; i += 1) {
    if (!isClosed && (i === 0 || i === n - 1)) {
      keptPts.push(points[i]);
      if (i < n - 1) keptIn.push(segInwards[i]);
      continue;
    }
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 1e-5 || l2 < 1e-5) continue;
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
    if (dot < cosStraight) {
      keptPts.push(curr);
      keptIn.push(segInwards[Math.min(i, segInwards.length - 1)]);
    }
  }

  if (keptPts.length < 3) return chain;
  const segCount = isClosed ? keptPts.length : keptPts.length - 1;
  const rebuiltIn = [];
  for (let s = 0; s < segCount; s += 1) {
    const a = keptPts[s];
    const b = keptPts[(s + 1) % keptPts.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const tx = (b.x - a.x) / len;
    const tz = (b.z - a.z) / len;
    const ref = keptIn[Math.min(s, keptIn.length - 1)] || { x: -tz, z: tx };
    const dotLeft = -tz * ref.x + tx * ref.z;
    rebuiltIn.push(dotLeft >= 0 ? { x: -tz, z: tx } : { x: tz, z: -tx });
  }
  return { points: keptPts, segInwards: rebuiltIn, isClosed };
}

function rayIntersectSegment2D(ox, oz, dx, dz, ax, az, bx, bz) {
  const sx = bx - ax;
  const sz = bz - az;
  const denom = dx * sz - dz * sx;
  if (Math.abs(denom) < 1e-7) return null;
  const qpx = ax - ox;
  const qpz = az - oz;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * dz - qpz * dx) / denom;
  if (t > 0 && u >= -0.01 && u <= 1.01) {
    return { t, u: THREE.MathUtils.clamp(u, 0, 1) };
  }
  return null;
}

/**
 * Generates an InstancedMesh of white thermoplastic zebra crosswalk stripes
 * (#F2F2EE, roughness 0.85, 0.40 m wide, 0.40 m spacing, 3.0 m crossing length)
 * projected +0.015 m above MAT_ASFALTO at validated true corners (both arms >= 4.0 m),
 * suppressing MAT_ASFALTO_LOCAL and detected cul-de-sac turnaround exclusion zones (18.0 m).
 */
export function createCrosswalksInstancedMesh({
  sidewalkChains,
  asphaltChains = [],
  allCurbEdges,
  asphaltMeshes,
  modelScale,
  ignorarCulDeSac = true,
}) {
  if (!sidewalkChains.length || !asphaltMeshes.length || !allCurbEdges.length) return null;

  // Exclude MAT_ASFALTO_LOCAL faces completely from crosswalk eligibility
  const eligibleAsphaltMeshes = asphaltMeshes.filter((m) => !isLocalAsphaltMesh(m));
  if (eligibleAsphaltMeshes.length === 0) return null;

  const culDeSacCenters = ignorarCulDeSac
    ? detectCulDeSacCenters(asphaltChains, sidewalkChains, modelScale)
    : [];
  const exclusionRadiusSq = Math.pow(CUL_DE_SAC_EXCLUSION_RADIUS_M * modelScale, 2);

  const isInsideCulDeSacZone = (x, z) => {
    for (let i = 0; i < culDeSacCenters.length; i += 1) {
      const dx = x - culDeSacCenters[i].x;
      const dz = z - culDeSacCenters[i].z;
      if (dx * dx + dz * dz <= exclusionRadiusSq) return true;
    }
    return false;
  };

  const setbackDist = 1.6 * modelScale;
  const stripeWidth = 0.40 * modelScale;
  const stripeGap = 0.40 * modelScale;
  const stripePitch = stripeWidth + stripeGap;
  const stripeLength = 3.0 * modelScale;
  const stripeLift = 0.015 * modelScale;
  const curbMargin = 0.35 * modelScale;
  const minRoadWidth = 3.2 * modelScale;
  const maxRoadWidth = 24.0 * modelScale;
  const dedupDist = 2.8 * modelScale;
  const minArmLen = TRUE_CORNER_MIN_ARM_M * modelScale; // 4.0 m on BOTH adjacent segments
  const filletMaxSeg = 2.6 * modelScale;

  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);
  const rayOrigin = new THREE.Vector3();

  // Raycast against all asphalt meshes so MAT_ASFALTO_LOCAL actively blocks any hit on top of it
  const sampleValidAsphalt = (x, refY, z) => {
    rayOrigin.set(x, refY + 2.5 * modelScale, z);
    raycaster.set(rayOrigin, downDir);
    raycaster.far = 5.5 * modelScale;
    const hits = raycaster.intersectObjects(asphaltMeshes, false);
    if (hits.length === 0) return null;
    if (isLocalAsphaltMesh(hits[0].object)) return null;
    return hits[0];
  };

  const candidateArms = [];

  for (const rawChain of sidewalkChains) {
    const chain = simplifyChainForCorners(rawChain);
    const { points, segInwards, isClosed } = chain;
    const n = points.length;
    const segCount = isClosed ? n : n - 1;
    if (segCount < 2) continue;

    const getSeg = (idx) => {
      const i0 = ((idx % n) + n) % n;
      const i1 = (i0 + 1) % n;
      const a = points[i0];
      const b = points[i1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const inv = len > 1e-6 ? 1 / len : 0;
      const inN = segInwards[((idx % segCount) + segCount) % segCount];
      return { a, b, dx: dx * inv, dz: dz * inv, len, outX: -inN.x, outZ: -inN.z };
    };

    const startIdx = isClosed ? 0 : 1;
    const endIdx = isClosed ? n : n - 1;

    for (let i = startIdx; i < endIdx; i += 1) {
      const prevSeg = getSeg(i - 1);
      const nextSeg = getSeg(i);
      if (prevSeg.len < 1e-4 || nextSeg.len < 1e-4) continue;

      const dotInner = THREE.MathUtils.clamp(
        -(prevSeg.dx * nextSeg.dx + prevSeg.dz * nextSeg.dz),
        -1,
        1
      );
      const angleDeg = (Math.acos(dotInner) * 180) / Math.PI;

      // True corner validation: BOTH adjacent sidewalk segments must be >= 4.0 m
      if (angleDeg >= 55 && angleDeg <= 125) {
        if (prevSeg.len >= minArmLen && nextSeg.len >= minArmLen) {
          const corner = points[i];
          candidateArms.push({
            cx: corner.x, cy: corner.y, cz: corner.z,
            dirX: -prevSeg.dx, dirZ: -prevSeg.dz,
            outX: prevSeg.outX, outZ: prevSeg.outZ,
            armLen: prevSeg.len,
          });
          candidateArms.push({
            cx: corner.x, cy: corner.y, cz: corner.z,
            dirX: nextSeg.dx, dirZ: nextSeg.dz,
            outX: nextSeg.outX, outZ: nextSeg.outZ,
            armLen: nextSeg.len,
          });
        }
        continue;
      }

      // Rounded SketchUp corner fillet: both entry and exit arms must be >= 4.0 m
      if (prevSeg.len >= minArmLen && nextSeg.len < filletMaxSeg && angleDeg > 125 && angleDeg < 172) {
        let j = i;
        let accumLen = 0;
        let exitSeg = null;
        for (let step = 0; step < 10; step += 1) {
          if (!isClosed && j + 1 >= segCount) break;
          const s = getSeg(j);
          accumLen += s.len;
          if (accumLen > 8.0 * modelScale) break;
          const after = getSeg(j + 1);
          const turnDot = THREE.MathUtils.clamp(
            -(prevSeg.dx * after.dx + prevSeg.dz * after.dz),
            -1,
            1
          );
          const totalDeg = (Math.acos(turnDot) * 180) / Math.PI;
          if (after.len >= minArmLen && totalDeg >= 55 && totalDeg <= 125) {
            exitSeg = { seg: after, startPt: points[(j + 1) % n] };
            break;
          }
          j += 1;
        }
        if (exitSeg) {
          const entryPt = points[i];
          candidateArms.push({
            cx: entryPt.x, cy: entryPt.y, cz: entryPt.z,
            dirX: -prevSeg.dx, dirZ: -prevSeg.dz,
            outX: prevSeg.outX, outZ: prevSeg.outZ,
            armLen: prevSeg.len,
          });
          candidateArms.push({
            cx: exitSeg.startPt.x, cy: exitSeg.startPt.y, cz: exitSeg.startPt.z,
            dirX: exitSeg.seg.dx, dirZ: exitSeg.seg.dz,
            outX: exitSeg.seg.outX, outZ: exitSeg.seg.outZ,
            armLen: exitSeg.seg.len,
          });
        }
      }
    }
  }

  const acceptedCrossings = [];
  const stripeMatrices = [];

  const basisX = new THREE.Vector3();
  const basisY = new THREE.Vector3();
  const basisZ = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const instMat = new THREE.Matrix4();

  for (const arm of candidateArms) {
    if (ignorarCulDeSac && isInsideCulDeSacZone(arm.cx, arm.cz)) continue;

    const bandCenterAlongArm =
      arm.armLen >= setbackDist + stripeLength
        ? setbackDist + stripeLength * 0.5
        : Math.max(setbackDist, Math.min(arm.armLen - stripeLength * 0.5, arm.armLen * 0.5));

    const ox = arm.cx + arm.dirX * bandCenterAlongArm;
    const oz = arm.cz + arm.dirZ * bandCenterAlongArm;
    const oy = arm.cy;

    if (ignorarCulDeSac && isInsideCulDeSacZone(ox, oz)) continue;

    const nearAsphalt = sampleValidAsphalt(ox + arm.outX * (0.55 * modelScale), oy, oz + arm.outZ * (0.55 * modelScale));
    if (!nearAsphalt) continue;

    // Trace perpendicular crossing until opposite facing curb edge (MAT_CALCADA or MAT_CANTEIRO)
    let bestT = Infinity;
    for (let eIdx = 0; eIdx < allCurbEdges.length; eIdx += 1) {
      const e = allCurbEdges[eIdx];
      // Opposite curb inward normal must generally point away from the road along arm.out
      const oppFaceDot = arm.outX * e.inX + arm.outZ * e.inZ;
      if (oppFaceDot < 0.45) continue;

      const hit = rayIntersectSegment2D(ox, oz, arm.outX, arm.outZ, e.ax, e.az, e.bx, e.bz);
      if (!hit || hit.t < minRoadWidth || hit.t > maxRoadWidth || hit.t >= bestT) continue;
      const hitY = e.ay + (e.by - e.ay) * hit.u;
      if (Math.abs(hitY - oy) > 2.5 * modelScale) continue;
      bestT = hit.t;
    }
    if (!Number.isFinite(bestT)) continue;

    const midX = ox + arm.outX * (bestT * 0.5);
    const midZ = oz + arm.outZ * (bestT * 0.5);
    if (ignorarCulDeSac && isInsideCulDeSacZone(midX, midZ)) continue;

    // Validate continuous non-local MAT_ASFALTO across the road mouth & along the street corridor
    const midHit = sampleValidAsphalt(midX, oy, midZ);
    const q1Hit = sampleValidAsphalt(ox + arm.outX * (bestT * 0.25), oy, oz + arm.outZ * (bestT * 0.25));
    const q3Hit = sampleValidAsphalt(ox + arm.outX * (bestT * 0.75), oy, oz + arm.outZ * (bestT * 0.75));
    if (!midHit || !q1Hit || !q3Hit) continue;

    const mouthAhead = sampleValidAsphalt(midX + arm.dirX * (1.8 * modelScale), midHit.point.y, midZ + arm.dirZ * (1.8 * modelScale));
    const mouthBack = sampleValidAsphalt(midX - arm.dirX * (1.2 * modelScale), midHit.point.y, midZ - arm.dirZ * (1.2 * modelScale));
    if (!mouthAhead || !mouthBack) continue;

    let isDuplicate = false;
    for (const prev of acceptedCrossings) {
      const d = Math.hypot(midX - prev.midX, midZ - prev.midZ);
      const align = Math.abs(arm.outX * prev.outX + arm.outZ * prev.outZ);
      if (d < dedupDist && align > 0.78) {
        isDuplicate = true;
        break;
      }
    }
    if (isDuplicate) continue;

    const usableSpan = bestT - curbMargin * 2;
    const stripeCount = Math.floor((usableSpan + stripeGap) / stripePitch);
    if (stripeCount < 2) continue;

    acceptedCrossings.push({ midX, midZ, outX: arm.outX, outZ: arm.outZ });

    const totalArraySpan = stripeCount * stripeWidth + (stripeCount - 1) * stripeGap;
    const startT = (bestT - totalArraySpan) * 0.5 + stripeWidth * 0.5;
    const halfLen = stripeLength * 0.5;
    const halfWid = stripeWidth * 0.5;

    for (let s = 0; s < stripeCount; s += 1) {
      const distT = startT + s * stripePitch;
      const sx = ox + arm.outX * distT;
      const sz = oz + arm.outZ * distT;

      const cHit = sampleValidAsphalt(sx, midHit.point.y, sz);
      if (!cHit) continue;

      const fHit = sampleValidAsphalt(sx + arm.dirX * halfLen, cHit.point.y, sz + arm.dirZ * halfLen);
      const bHit = sampleValidAsphalt(sx - arm.dirX * halfLen, cHit.point.y, sz - arm.dirZ * halfLen);
      const rHit = sampleValidAsphalt(sx + arm.outX * halfWid, cHit.point.y, sz + arm.outZ * halfWid);
      const lHit = sampleValidAsphalt(sx - arm.outX * halfWid, cHit.point.y, sz - arm.outZ * halfWid);

      const yCenter = cHit.point.y;
      const yFwd = fHit ? fHit.point.y : yCenter;
      const yBack = bHit ? bHit.point.y : yCenter;
      const yRight = rHit ? rHit.point.y : yCenter;
      const yLeft = lHit ? lHit.point.y : yCenter;

      basisZ.set(arm.dirX * stripeLength, yFwd - yBack, arm.dirZ * stripeLength).normalize();
      basisX.set(arm.outX * stripeWidth, yRight - yLeft, arm.outZ * stripeWidth).normalize();
      basisY.crossVectors(basisZ, basisX);
      if (basisY.y < 0) basisY.negate();
      if (basisY.lengthSq() < 1e-6) basisY.set(0, 1, 0);
      else basisY.normalize();

      basisX.crossVectors(basisY, basisZ).normalize();
      rotMat.makeBasis(basisX, basisY, basisZ);
      quat.setFromRotationMatrix(rotMat);

      const surfY = Math.max(yCenter, (yFwd + yBack) * 0.5, (yLeft + yRight) * 0.5);
      posVec.set(sx, surfY, sz).addScaledVector(basisY, stripeLift);
      scaleVec.set(stripeWidth, 1, stripeLength);
      instMat.compose(posVec, quat, scaleVec);
      stripeMatrices.push(instMat.clone());
    }
  }

  if (stripeMatrices.length === 0) return null;

  const stripeGeo = new THREE.PlaneGeometry(1, 1);
  stripeGeo.rotateX(-Math.PI / 2);

  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf2f2ee,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0.24,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const instanced = new THREE.InstancedMesh(stripeGeo, stripeMat, stripeMatrices.length);
  instanced.name = 'Procedural_Road_Crosswalks';
  instanced.castShadow = false;
  instanced.receiveShadow = true;
  instanced.userData.originalMaterial = stripeMat;
  instanced.userData.isRoadEmbellishment = true;
  instanced.userData.crossingCount = acceptedCrossings.length;
  instanced.userData.culDeSacCount = culDeSacCenters.length;

  for (let i = 0; i < stripeMatrices.length; i += 1) {
    instanced.setMatrixAt(i, stripeMatrices[i]);
  }
  instanced.instanceMatrix.needsUpdate = true;

  return instanced;
}
