// ============================================================================
// Road Mesh Free Boundary Edge Extraction & Chaining (js/roadBoundary.js)
// ES Module nativo — submódulo compartilhado entre js/roadEmbellishment.js e
// js/roadCrosswalks.js para soldagem de vértices, extração de bordas livres
// (ignorando o bounding box externo da maquete) e encadeamento em polilinhas/loops.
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

/**
 * Offsets a boundary chain (closed polygon loop or open polyline) inward in the XZ plane
 * by `offsetWorld` units, using miter clamping (and bevel protection on sharp acute angles)
 * to prevent stretched spikes on acute or curved corners.
 */
export function offsetChainInwardXZ(
  chain,
  offsetWorld,
  { maxMiter = 1.75, minSegLen = 1e-4, minAreaWorld = 0.05 } = {}
) {
  if (!chain || !Array.isArray(chain.points) || chain.points.length < 2) return null;
  const { points, segInwards, isClosed } = chain;
  const n = points.length;
  const segCount = isClosed ? n : n - 1;
  if (segCount < 1 || !segInwards || segInwards.length < segCount) return null;

  const dist = Math.max(0, Number(offsetWorld) || 0);
  if (dist < 1e-5) {
    return {
      points: points.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      isClosed,
    };
  }

  const rawOffset = [];
  for (let i = 0; i < n; i += 1) {
    const pt = points[i];
    const prevSeg = i > 0 ? i - 1 : isClosed ? segCount - 1 : 0;
    const nextSeg = i < segCount ? i : segCount - 1;
    const in0 = segInwards[prevSeg];
    const in1 = segInwards[nextSeg];

    let bx = in0.x + in1.x;
    let bz = in0.z + in1.z;
    const bLen = Math.hypot(bx, bz);

    if (bLen > 1e-4) {
      bx /= bLen;
      bz /= bLen;
      const cosHalf = bx * in0.x + bz * in0.z;
      if (cosHalf < 0.45 && (isClosed || (i > 0 && i < n - 1))) {
        // Sharp acute corner: emit a compact clamped miter/bevel pair to avoid stretched needles
        const clampedMiter = Math.min(maxMiter, 1.0 / Math.max(cosHalf, 0.35));
        const pMidX = pt.x + bx * dist * clampedMiter;
        const pMidZ = pt.z + bz * dist * clampedMiter;
        const p0x = pt.x + in0.x * dist;
        const p0z = pt.z + in0.z * dist;
        const p1x = pt.x + in1.x * dist;
        const p1z = pt.z + in1.z * dist;
        rawOffset.push({
          x: p0x * 0.45 + pMidX * 0.55,
          y: pt.y,
          z: p0z * 0.45 + pMidZ * 0.55,
          origIdx: i,
        });
        rawOffset.push({
          x: p1x * 0.45 + pMidX * 0.55,
          y: pt.y,
          z: p1z * 0.45 + pMidZ * 0.55,
          origIdx: i,
        });
      } else {
        const miterScale = Math.min(maxMiter, 1.0 / Math.max(cosHalf, 0.35));
        rawOffset.push({
          x: pt.x + bx * dist * miterScale,
          y: pt.y,
          z: pt.z + bz * dist * miterScale,
          origIdx: i,
        });
      }
    } else {
      rawOffset.push({
        x: pt.x + in0.x * dist,
        y: pt.y,
        z: pt.z + in0.z * dist,
        origIdx: i,
      });
    }
  }

  // Collapse any inverted edges caused when two adjacent corners collide at large setback
  const cleaned = [];
  const total = rawOffset.length;
  for (let i = 0; i < total; i += 1) {
    const curr = rawOffset[i];
    const prev = cleaned.length > 0 ? cleaned[cleaned.length - 1] : null;
    if (prev && Math.hypot(curr.x - prev.x, curr.z - prev.z) < minSegLen) continue;
    cleaned.push({ x: curr.x, y: curr.y, z: curr.z, origIdx: curr.origIdx });
  }
  if (isClosed && cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < minSegLen) cleaned.pop();
  }

  // Remove reversed segments (dot with original edge tangent <= 0)
  let guardIter = 0;
  while (cleaned.length >= (isClosed ? 3 : 2) && guardIter < 8) {
    guardIter += 1;
    let collapsedAny = false;
    const count = isClosed ? cleaned.length : cleaned.length - 1;
    for (let s = 0; s < count; s += 1) {
      const a = cleaned[s];
      const b = cleaned[(s + 1) % cleaned.length];
      if (a.origIdx === b.origIdx) continue;
      const oa = points[a.origIdx];
      const ob = points[b.origIdx];
      const odx = ob.x - oa.x;
      const odz = ob.z - oa.z;
      const ndx = b.x - a.x;
      const ndz = b.z - a.z;
      if (odx * ndx + odz * ndz < -1e-6) {
        a.x = (a.x + b.x) * 0.5;
        a.y = (a.y + b.y) * 0.5;
        a.z = (a.z + b.z) * 0.5;
        cleaned.splice((s + 1) % cleaned.length, 1);
        collapsedAny = true;
        break;
      }
    }
    if (!collapsedAny) break;
  }

  if (isClosed) {
    if (cleaned.length < 3) return null;
    let area2 = 0;
    for (let i = 0; i < cleaned.length; i += 1) {
      const a = cleaned[i];
      const b = cleaned[(i + 1) % cleaned.length];
      area2 += a.x * b.z - b.x * a.z;
    }
    if (Math.abs(area2) * 0.5 < minAreaWorld) return null;
  } else if (cleaned.length < 2) {
    return null;
  }

  return {
    points: cleaned.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    isClosed,
  };
}
