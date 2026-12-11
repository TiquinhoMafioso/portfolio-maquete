// ============================================================================
// Corner Detection & Automatic Crosswalk InstancedMesh (js/roadCrosswalks.js)
// ES Module nativo — submódulo de js/roadEmbellishment.js para detecção de
// esquinas (55°–125° adjacentes a MAT_ASFALTO), raycast horizontal entre guias
// opostas e projeção vertical de faixas termoplásticas (+0,015 m sobre asfalto).
// ============================================================================

import * as THREE from 'three';

function isEdgeOnOuterBox(ax, az, bx, bz, siteBox, tol) {
  if (!siteBox || siteBox.isEmpty()) return false;
  if (Math.abs(ax - siteBox.min.x) <= tol && Math.abs(bx - siteBox.min.x) <= tol) return true;
  if (Math.abs(ax - siteBox.max.x) <= tol && Math.abs(bx - siteBox.max.x) <= tol) return true;
  if (Math.abs(az - siteBox.min.z) <= tol && Math.abs(bz - siteBox.min.z) <= tol) return true;
  if (Math.abs(az - siteBox.max.z) <= tol && Math.abs(bz - siteBox.max.z) <= tol) return true;
  return false;
}

/**
 * Extracts welded free boundary edges (edges belonging to a single upward-facing triangle)
 * excluding edges resting on the outer terrain bounding box.
 */
export function extractFreeBoundaryEdges(meshes, siteBox, modelScale) {
  if (!meshes || meshes.length === 0) return [];

  const weldTol = Math.max(0.004 * modelScale, 1e-4);
  const invWeld = 1 / weldTol;
  const minEdgeLenSq = Math.pow(0.02 * modelScale, 2);
  const boxSpan =
    siteBox && !siteBox.isEmpty()
      ? Math.max(siteBox.max.x - siteBox.min.x, siteBox.max.z - siteBox.min.z)
      : 10;
  const outerTol = Math.max(0.08 * modelScale, boxSpan * 0.004);

  const vertMap = new Map();
  const vertices = [];
  const edgeMap = new Map();

  const getWeldedId = (x, y, z) => {
    const key = `${Math.round(x * invWeld)}_${Math.round(y * invWeld)}_${Math.round(z * invWeld)}`;
    let id = vertMap.get(key);
    if (id === undefined) {
      id = vertices.length;
      vertMap.set(key, id);
      vertices.push({ x, y, z, count: 1 });
    } else {
      const v = vertices[id];
      const n = v.count + 1;
      v.x += (x - v.x) / n;
      v.y += (y - v.y) / n;
      v.z += (z - v.z) / n;
      v.count = n;
    }
    return id;
  };

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();

  const addEdge = (i0, i1, oppId) => {
    if (i0 === i1) return;
    const lo = i0 < i1 ? i0 : i1;
    const hi = i0 < i1 ? i1 : i0;
    const key = `${lo}_${hi}`;
    const existing = edgeMap.get(key);
    if (existing) existing.count += 1;
    else edgeMap.set(key, { a: i0, b: i1, opp: oppId, count: 1 });
  };

  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const pos = geom?.attributes?.position;
    if (!pos) continue;
    mesh.updateMatrixWorld(true);
    const wm = mesh.matrixWorld;
    const index = geom.index;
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

      const wa = getWeldedId(va.x, va.y, va.z);
      const wb = getWeldedId(vb.x, vb.y, vb.z);
      const wc = getWeldedId(vc.x, vc.y, vc.z);

      addEdge(wa, wb, wc);
      addEdge(wb, wc, wa);
      addEdge(wc, wa, wb);
    }
  }

  const boundaryEdges = [];
  for (const edge of edgeMap.values()) {
    if (edge.count !== 1) continue;
    const pA = vertices[edge.a];
    const pB = vertices[edge.b];
    const pOpp = vertices[edge.opp];

    const dx = pB.x - pA.x;
    const dz = pB.z - pA.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < minEdgeLenSq) continue;
    if (isEdgeOnOuterBox(pA.x, pA.z, pB.x, pB.z, siteBox, outerTol)) continue;

    const len = Math.sqrt(lenSq);
    const tx = dx / len;
    const tz = dz / len;
    const mx = (pA.x + pB.x) * 0.5;
    const mz = (pA.z + pB.z) * 0.5;
    const leftDot = -tz * (pOpp.x - mx) + tx * (pOpp.z - mz);
    const inX = leftDot >= 0 ? -tz : tz;
    const inZ = leftDot >= 0 ? tx : -tx;

    boundaryEdges.push({
      aId: edge.a,
      bId: edge.b,
      ax: pA.x,
      ay: pA.y,
      az: pA.z,
      bx: pB.x,
      by: pB.y,
      bz: pB.z,
      inX,
      inZ,
      len,
    });
  }

  return boundaryEdges;
}

/**
 * Chains unordered boundary edges into ordered open polylines or closed loops,
 * keeping consistent inward normal orientation per segment.
 */
export function chainBoundaryEdges(edges) {
  if (!edges || edges.length === 0) return [];

  const adj = new Map();
  const addAdj = (vid, idx) => {
    let list = adj.get(vid);
    if (!list) {
      list = [];
      adj.set(vid, list);
    }
    list.push(idx);
  };

  for (let i = 0; i < edges.length; i += 1) {
    addAdj(edges[i].aId, i);
    addAdj(edges[i].bId, i);
  }

  const visited = new Uint8Array(edges.length);
  const chains = [];

  const traceFrom = (startEdgeIdx, startVid) => {
    const pts = [];
    const segInwards = [];
    let currEdgeIdx = startEdgeIdx;
    let currVid = startVid;

    while (currEdgeIdx !== -1 && !visited[currEdgeIdx]) {
      visited[currEdgeIdx] = 1;
      const e = edges[currEdgeIdx];
      const forward = e.aId === currVid;
      const sx = forward ? e.ax : e.bx;
      const sy = forward ? e.ay : e.by;
      const sz = forward ? e.az : e.bz;
      const ex = forward ? e.bx : e.ax;
      const ey = forward ? e.by : e.ay;
      const ez = forward ? e.bz : e.az;
      const nextVid = forward ? e.bId : e.aId;

      if (pts.length === 0) pts.push({ id: currVid, x: sx, y: sy, z: sz });
      pts.push({ id: nextVid, x: ex, y: ey, z: ez });
      segInwards.push({ x: e.inX, z: e.inZ });

      currVid = nextVid;
      const neighbors = adj.get(currVid) || [];
      currEdgeIdx = -1;
      for (const nIdx of neighbors) {
        if (!visited[nIdx]) {
          currEdgeIdx = nIdx;
          break;
        }
      }
    }

    const isClosed = pts.length >= 4 && pts[0].id === pts[pts.length - 1].id;
    if (isClosed) pts.pop();
    return { points: pts, segInwards, isClosed };
  };

  for (const [vid, list] of adj.entries()) {
    if (list.length !== 1) continue;
    const eIdx = list[0];
    if (!visited[eIdx]) {
      const chain = traceFrom(eIdx, vid);
      if (chain.points.length >= 2) chains.push(chain);
    }
  }
  for (let i = 0; i < edges.length; i += 1) {
    if (!visited[i]) {
      const chain = traceFrom(i, edges[i].aId);
      if (chain.points.length >= 2) chains.push(chain);
    }
  }

  return chains;
}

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
 * projected +0.015 m above MAT_ASFALTO at detected sidewalk corners (55°–125°).
 */
export function createCrosswalksInstancedMesh({
  sidewalkChains,
  allCurbEdges,
  asphaltMeshes,
  modelScale,
}) {
  if (!sidewalkChains.length || !asphaltMeshes.length || !allCurbEdges.length) return null;

  const setbackDist = 1.6 * modelScale;
  const stripeWidth = 0.40 * modelScale;
  const stripeGap = 0.40 * modelScale;
  const stripePitch = stripeWidth + stripeGap;
  const stripeLength = 3.0 * modelScale;
  const stripeLift = 0.015 * modelScale;
  const curbMargin = 0.35 * modelScale;
  const minRoadWidth = 2.6 * modelScale;
  const maxRoadWidth = 26.0 * modelScale;
  const dedupDist = 2.8 * modelScale;
  const minArmLen = 1.8 * modelScale;
  const filletMaxSeg = 2.6 * modelScale;

  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);
  const rayOrigin = new THREE.Vector3();

  const sampleAsphalt = (x, refY, z) => {
    rayOrigin.set(x, refY + 2.5 * modelScale, z);
    raycaster.set(rayOrigin, downDir);
    raycaster.far = 5.5 * modelScale;
    const hits = raycaster.intersectObjects(asphaltMeshes, false);
    return hits.length > 0 ? hits[0] : null;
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

      if (angleDeg >= 55 && angleDeg <= 125) {
        const corner = points[i];
        if (prevSeg.len >= minArmLen) {
          candidateArms.push({
            cx: corner.x, cy: corner.y, cz: corner.z,
            dirX: -prevSeg.dx, dirZ: -prevSeg.dz,
            outX: prevSeg.outX, outZ: prevSeg.outZ,
            armLen: prevSeg.len,
          });
        }
        if (nextSeg.len >= minArmLen) {
          candidateArms.push({
            cx: corner.x, cy: corner.y, cz: corner.z,
            dirX: nextSeg.dx, dirZ: nextSeg.dz,
            outX: nextSeg.outX, outZ: nextSeg.outZ,
            armLen: nextSeg.len,
          });
        }
        continue;
      }

      // Rounded SketchUp corner fillet (consecutive short segments summing to 55°–125°)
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
    const maxOffset = Math.max(setbackDist, arm.armLen - stripeLength * 0.5);
    const bandCenterAlongArm =
      arm.armLen >= setbackDist + stripeLength
        ? setbackDist + stripeLength * 0.5
        : Math.min(maxOffset, Math.max(setbackDist, arm.armLen * 0.5));

    const ox = arm.cx + arm.dirX * bandCenterAlongArm;
    const oz = arm.cz + arm.dirZ * bandCenterAlongArm;
    const oy = arm.cy;

    const nearAsphalt = sampleAsphalt(ox + arm.outX * (0.55 * modelScale), oy, oz + arm.outZ * (0.55 * modelScale));
    if (!nearAsphalt) continue;

    let bestT = Infinity;
    for (let eIdx = 0; eIdx < allCurbEdges.length; eIdx += 1) {
      const e = allCurbEdges[eIdx];
      const hit = rayIntersectSegment2D(ox, oz, arm.outX, arm.outZ, e.ax, e.az, e.bx, e.bz);
      if (!hit || hit.t < minRoadWidth || hit.t > maxRoadWidth || hit.t >= bestT) continue;
      const hitY = e.ay + (e.by - e.ay) * hit.u;
      if (Math.abs(hitY - oy) > 2.5 * modelScale) continue;
      bestT = hit.t;
    }
    if (!Number.isFinite(bestT)) continue;

    const midHit = sampleAsphalt(ox + arm.outX * (bestT * 0.5), oy, oz + arm.outZ * (bestT * 0.5));
    const q1Hit = sampleAsphalt(ox + arm.outX * (bestT * 0.25), oy, oz + arm.outZ * (bestT * 0.25));
    const q3Hit = sampleAsphalt(ox + arm.outX * (bestT * 0.75), oy, oz + arm.outZ * (bestT * 0.75));
    if (!midHit || !q1Hit || !q3Hit) continue;

    const midX = ox + arm.outX * (bestT * 0.5);
    const midZ = oz + arm.outZ * (bestT * 0.5);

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

      const cHit = sampleAsphalt(sx, midHit.point.y, sz);
      if (!cHit) continue;

      const fHit = sampleAsphalt(sx + arm.dirX * halfLen, cHit.point.y, sz + arm.dirZ * halfLen);
      const bHit = sampleAsphalt(sx - arm.dirX * halfLen, cHit.point.y, sz - arm.dirZ * halfLen);
      const rHit = sampleAsphalt(sx + arm.outX * halfWid, cHit.point.y, sz + arm.outZ * halfWid);
      const lHit = sampleAsphalt(sx - arm.outX * halfWid, cHit.point.y, sz - arm.outZ * halfWid);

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

  for (let i = 0; i < stripeMatrices.length; i += 1) {
    instanced.setMatrixAt(i, stripeMatrices[i]);
  }
  instanced.instanceMatrix.needsUpdate = true;

  return instanced;
}
