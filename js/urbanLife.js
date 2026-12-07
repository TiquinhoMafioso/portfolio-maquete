import * as THREE from 'three';
import { scaleCountByQuality } from './quality.js';
import { appState } from './state.js';

// ============================================================================
// Urban Life Module: Organic Route Extraction, Cars, Pedestrians, Pets & Park
// ============================================================================

const _fallbackEmptyBox = new THREE.Box3();
const _fallbackCameraPos = new THREE.Vector3(0, 5, 10);

function defaultSeededNoise2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Soft dual-beam warm headlight cone halo projected onto asphalt at night
function createHeadlightHaloTexture(registerSharedTexture = null) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const drawBeam = (cx) => {
    ctx.save();
    ctx.translate(cx, size * 0.86);
    ctx.scale(0.55, 1.0);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, -size * 0.42, size * 0.62);
    grad.addColorStop(0, 'rgba(255, 246, 220, 0.92)');
    grad.addColorStop(0.32, 'rgba(255, 236, 192, 0.48)');
    grad.addColorStop(0.72, 'rgba(255, 224, 168, 0.14)');
    grad.addColorStop(1, 'rgba(255, 220, 155, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, -size * 0.34, size * 0.64, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawBeam(size * 0.34);
  drawBeam(size * 0.66);

  const rawTex = new THREE.CanvasTexture(canvas);
  const tex = registerSharedTexture ? registerSharedTexture(rawTex) : rawTex;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const CAR_BODY_PALETTE = [
  0xd8d5ce, // warm architectural alabaster
  0x4c5056, // urban matte graphite
  0x8f887d, // warm taupe stone
  0x5e6974, // muted slate blue-gray
  0xb6babd, // architectural silver
  0x72786e, // soft sage-gray
];


export function computePrincipalAxisXZ(points) {
  const n = points.length;
  if (n < 2) {
    return {
      axis: new THREE.Vector2(1, 0),
      perp: new THREE.Vector2(0, 1),
      centroid: new THREE.Vector3(),
      length: 0,
      width: 0,
      minAlong: 0,
      maxAlong: 0,
    };
  }

  let meanX = 0;
  let meanY = 0;
  let meanZ = 0;
  for (let i = 0; i < n; i += 1) {
    meanX += points[i].x;
    meanY += points[i].y;
    meanZ += points[i].z;
  }
  meanX /= n;
  meanY /= n;
  meanZ /= n;

  let cxx = 0;
  let czz = 0;
  let cxz = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = points[i].x - meanX;
    const dz = points[i].z - meanZ;
    cxx += dx * dx;
    czz += dz * dz;
    cxz += dx * dz;
  }

  // Analytical 2x2 symmetric eigenvector for largest eigenvalue
  const angle = 0.5 * Math.atan2(2 * cxz, cxx - czz);
  const axis = new THREE.Vector2(Math.cos(angle), Math.sin(angle)).normalize();
  const perp = new THREE.Vector2(-axis.y, axis.x);

  let minAlong = Infinity;
  let maxAlong = -Infinity;
  let minAcross = Infinity;
  let maxAcross = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const dx = points[i].x - meanX;
    const dz = points[i].z - meanZ;
    const along = dx * axis.x + dz * axis.y;
    const across = dx * perp.x + dz * perp.y;
    if (along < minAlong) minAlong = along;
    if (along > maxAlong) maxAlong = along;
    if (across < minAcross) minAcross = across;
    if (across > maxAcross) maxAcross = across;
  }

  return {
    axis,
    perp,
    centroid: new THREE.Vector3(meanX, meanY, meanZ),
    length: Math.max(0, maxAlong - minAlong),
    width: Math.max(0, maxAcross - minAcross),
    minAlong,
    maxAlong,
  };
}

export function collectMeshWorldVertices(rootObj, onlyTopFaces = false) {
  const pts = [];
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();

  rootObj.updateMatrixWorld(true);
  rootObj.traverse((child) => {
    if (!child.geometry || !child.geometry.attributes?.position) return;
    if (!child.isMesh && !child.isLine && !child.isLineSegments) return;
    const pos = child.geometry.attributes.position;
    const index = child.geometry.index;

    if (onlyTopFaces && child.isMesh) {
      const triCount = index ? index.count / 3 : pos.count / 3;
      const step = triCount > 6000 ? Math.ceil(triCount / 6000) : 1;
      for (let t = 0; t < triCount; t += step) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        vA.fromBufferAttribute(pos, i0).applyMatrix4(child.matrixWorld);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(child.matrixWorld);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(child.matrixWorld);
        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        faceN.crossVectors(e1, e2);
        const areaLen = faceN.length();
        if (areaLen < 1e-8) continue;
        if (Math.abs(faceN.y / areaLen) < 0.62) continue;

        pts.push(vA.clone(), vB.clone(), vC.clone());
        pts.push(
          new THREE.Vector3(
            (vA.x + vB.x + vC.x) / 3,
            (vA.y + vB.y + vC.y) / 3,
            (vA.z + vB.z + vC.z) / 3
          )
        );
      }
    } else {
      const step = pos.count > 8000 ? Math.ceil(pos.count / 8000) : 1;
      for (let i = 0; i < pos.count; i += step) {
        vA.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
        pts.push(vA.clone());
      }
    }
  });
  return pts;
}

function snapCurvePointsToAsphalt(points, asphaltMeshes) {
  if (!asphaltMeshes || asphaltMeshes.length === 0 || points.length === 0) return;
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();

  for (const pt of points) {
    origin.set(pt.x, pt.y + 0.65, pt.z);
    ray.set(origin, down);
    ray.far = 1.6;
    const hits = ray.intersectObjects(asphaltMeshes, false);
    if (hits.length > 0) {
      pt.y = hits[0].point.y + 0.002;
    }
  }
}

function smoothPolylinePoints(points, closed, passes = 2) {
  if (points.length < 3) return points;
  let curr = points.map((p) => p.clone());
  for (let pass = 0; pass < passes; pass += 1) {
    const next = curr.map((p) => p.clone());
    const n = curr.length;
    for (let i = 0; i < n; i += 1) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const prev = curr[(i - 1 + n) % n];
      const succ = curr[(i + 1) % n];
      next[i].x = curr[i].x * 0.56 + (prev.x + succ.x) * 0.22;
      next[i].y = curr[i].y * 0.62 + (prev.y + succ.y) * 0.19;
      next[i].z = curr[i].z * 0.56 + (prev.z + succ.z) * 0.22;
    }
    curr = next;
  }
  return curr;
}

const PEDESTRIAN_TORSO_PALETTE = [
  0x464a50, // matte charcoal jacket
  0x8e867a, // warm architectural stone
  0x9a6d59, // muted earthy terracotta
  0x6b7263, // olive-taupe coat
  0x586472, // desaturated slate blue
  0xb5aa99, // warm sand linen
  0x574c44, // deep espresso wool
  0x7c7872, // neutral mineral gray
];

const PEDESTRIAN_LEGS_PALETTE = [
  0x35393f,
  0x484540,
  0x565b62,
  0x3f433e,
  0x5e574e,
];

const PEDESTRIAN_HEAD_PALETTE = [
  0xcbb8a4,
  0xb9a28d,
  0xd6c7b7,
  0xa48c78,
];


const ANIMAL_DOG_COATS = [
  { body: 0xa6784e, accent: 0xc9b49a, leg: 0x875f3c }, // warm caramel terrier
  { body: 0xc7b9a4, accent: 0xe0d6c6, leg: 0xa99b86 }, // cream retriever
  { body: 0x4c4844, accent: 0x706a64, leg: 0x3b3835 }, // matte charcoal shepherd
  { body: 0x7b5c43, accent: 0xa6896d, leg: 0x5c4330 }, // warm chestnut hound
];


/**
 * Creates the modular Urban Life system:
 * - Organic surface centerline extraction (MAT_ASFALTO, MAT_CALCADA, MAT_CAMINHO) & overrides (ROTA_CARRO_, ROTA_PEDESTRE_)
 * - Stylized urban traffic (two-way lanes, night headlights/halos, ramp pitching, 6% border fade)
 * - Ink-sketch pedestrians, groups, cyclists, dog walkers & cats
 * - Park leisure figures on MAT_GRAMA_PARQUE (via scaleFiguresSystem)
 * - Trail & sidewalk animals
 */
/**
 * Cria o sistema unificado de vida urbana (rotas orgânicas, tráfego, pedestres, pets e parque).
 * Todas as dependências são recebidas explicitamente (com fallback seguro para `sceneContext` / `appState.context`).
 *
 * @param {Object} [deps]
 * @param {import('./state.js').SceneContext} [deps.sceneContext]
 * @param {import('three').Scene | null} [deps.scene]
 * @param {() => import('three').Camera | null} [deps.getCamera]
 * @param {import('./state.js').SharedAnimUniforms | null} [deps.sharedAnimUniforms]
 * @param {Object | null} [deps.scaleFiguresSystem]
 * @param {() => { entityCountMult?: number }} [deps.getQualityPreset]
 * @param {() => { box: import('three').Box3, radius: number }} [deps.getModelBounds]
 * @param {() => Partial<import('./state.js').ProjectConfig>} [deps.getProjectConfig]
 * @param {() => boolean} [deps.isClayMode]
 * @param {() => boolean} [deps.isTrafficEnabled]
 * @param {() => number} [deps.getTrafficLightsFactor]
 * @param {((zones: Array<Object>) => void) | null} [deps.onParkClearZonesChanged]
 * @param {((tex: import('three').Texture) => import('three').Texture) | null} [deps.registerSharedTexture]
 * @param {((mat: import('three').Material) => boolean) | null} [deps.isSharedMaterial]
 * @param {(x: number, y: number) => number} [deps.seededNoise2D]
 */
export function createUrbanLifeSystem({
  sceneContext = appState.context,
  scene = null,
  getCamera = () => (sceneContext || appState.context)?.camera || null,
  sharedAnimUniforms = null,
  scaleFiguresSystem = null,
  getQualityPreset = () => ({ entityCountMult: 1.0 }),
  getModelBounds = () => ({ box: _fallbackEmptyBox, radius: 6 }),
  getProjectConfig = () => (sceneContext || appState.context)?.activeProjectConfig || {},
  isClayMode = () => false,
  isTrafficEnabled = () => true,
  getTrafficLightsFactor = () => 0,
  onParkClearZonesChanged = null,
  registerSharedTexture = null,
  isSharedMaterial = null,
  seededNoise2D = defaultSeededNoise2D,
} = {}) {
  const activeContext = sceneContext || appState.context;
  const resolvedScene = scene || activeContext?.scene || null;
  const resolvedUniforms = sharedAnimUniforms || activeContext?.sharedAnimUniforms || null;
  void resolvedScene;
  void resolvedUniforms;

  const headlightHaloTexture = createHeadlightHaloTexture(registerSharedTexture);

  let trafficSystem = null;
  let pedestrianSystem = null;
  let parkSystem = null;
  let animalSystem = null;

  const getModelRadius = () => {
    const r = getModelBounds ? getModelBounds()?.radius : 6;
    return Number.isFinite(r) ? r : 6;
  };

  const getModelBox = () => {
    return (getModelBounds ? getModelBounds()?.box : null) || _fallbackEmptyBox;
  };

  const getScaledEntityCount = (baseCount, minCount = 1) => {
    const preset = getQualityPreset ? getQualityPreset() : null;
    return scaleCountByQuality(baseCount, preset?.entityCountMult ?? 1.0, minCount);
  };

  function extractCurveFromRouteNode(routeNode, asphaltMeshes) {
    routeNode.updateMatrixWorld(true);

    // Fast path: ordered THREE.Line strip exported directly from SketchUp
    let directLine = null;
    routeNode.traverse((child) => {
      if (!directLine && child.isLine && !child.isLineSegments && child.geometry?.attributes?.position) {
        directLine = child;
      }
    });

    if (directLine) {
      const pos = directLine.geometry.attributes.position;
      const raw = [];
      const tmp = new THREE.Vector3();
      for (let i = 0; i < pos.count; i += 1) {
        tmp.fromBufferAttribute(pos, i).applyMatrix4(directLine.matrixWorld);
        if (raw.length === 0 || raw[raw.length - 1].distanceTo(tmp) > 0.03) {
          raw.push(tmp.clone());
        }
      }
      if (raw.length >= 2) {
        const closed = raw.length >= 4 && raw[0].distanceTo(raw[raw.length - 1]) < 0.22;
        if (closed) raw.pop();
        const smoothed = smoothPolylinePoints(raw, closed, 1);
        snapCurvePointsToAsphalt(smoothed, asphaltMeshes);
        const curve = new THREE.CatmullRomCurve3(smoothed, closed, 'centripetal', 0.5);
        return {
          curve,
          closed,
          length: curve.getLength(),
          estimatedWidth: Math.max(getModelRadius() * 0.16, 0.55),
          name: routeNode.name || 'ROTA_CARRO_',
        };
      }
    }

    // General path: SketchUp ribbon, extruded guide, or tube mesh
    const rawPts = collectMeshWorldVertices(routeNode, false);
    if (rawPts.length < 2) return null;

    const box = new THREE.Box3().setFromPoints(rawPts);
    const size = box.getSize(new THREE.Vector3());
    const diag = Math.hypot(size.x, size.z);
    if (diag < 0.25) return null;

    const pca = computePrincipalAxisXZ(rawPts);

    // Deduplicate exact/near-duplicate vertices first
    const dedupMap = new Map();
    const dedupStep = Math.max(0.012, diag * 0.004);
    for (const p of rawPts) {
      const k = `${Math.round(p.x / dedupStep)},${Math.round(p.z / dedupStep)}`;
      let bucket = dedupMap.get(k);
      if (!bucket) {
        bucket = { x: 0, y: 0, z: 0, minY: p.y, count: 0 };
        dedupMap.set(k, bucket);
      }
      bucket.x += p.x;
      bucket.y += p.y;
      bucket.z += p.z;
      if (p.y < bucket.minY) bucket.minY = p.y;
      bucket.count += 1;
    }
    const uniquePts = [];
    for (const b of dedupMap.values()) {
      uniquePts.push(new THREE.Vector3(b.x / b.count, b.minY, b.z / b.count));
    }

    // Straight / low-vertex ribbon (e.g., 4-corner SketchUp plane): slice along major PCA axis
    if (uniquePts.length <= 10 || (pca.width > 0 && pca.length / Math.max(pca.width, 0.01) > 4.2 && uniquePts.length < 28)) {
      const sliceCount = 8;
      const pts = [];
      for (let s = 0; s < sliceCount; s += 1) {
        const t = s / (sliceCount - 1);
        const along = THREE.MathUtils.lerp(pca.minAlong, pca.maxAlong, t);
        const band = Math.max(pca.length / (sliceCount - 1) * 0.7, 0.15);
        let acrossSum = 0;
        let ySum = 0;
        let cnt = 0;
        for (const p of uniquePts) {
          const dx = p.x - pca.centroid.x;
          const dz = p.z - pca.centroid.z;
          const a = dx * pca.axis.x + dz * pca.axis.y;
          if (Math.abs(a - along) <= band) {
            acrossSum += dx * pca.perp.x + dz * pca.perp.y;
            ySum += p.y;
            cnt += 1;
          }
        }
        const across = cnt > 0 ? acrossSum / cnt : 0;
        const py = cnt > 0 ? ySum / cnt : box.min.y;
        pts.push(
          new THREE.Vector3(
            pca.centroid.x + pca.axis.x * along + pca.perp.x * across,
            py,
            pca.centroid.z + pca.axis.y * along + pca.perp.y * across
          )
        );
      }
      snapCurvePointsToAsphalt(pts, asphaltMeshes);
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      return {
        curve,
        closed: false,
        length: curve.getLength(),
        estimatedWidth: Math.max(pca.width, getModelRadius() * 0.14),
        name: routeNode.name || 'ROTA_CARRO_',
      };
    }

    // Curved / looped ribbon: spatial voxel collapse onto centerline + directional greedy walk
    const cellSize = THREE.MathUtils.clamp(diag * 0.048, 0.09, 0.42);
    const voxelMap = new Map();
    for (const p of uniquePts) {
      const k = `${Math.round(p.x / cellSize)},${Math.round(p.z / cellSize)}`;
      let v = voxelMap.get(k);
      if (!v) {
        v = { x: 0, y: 0, z: 0, minY: p.y, count: 0 };
        voxelMap.set(k, v);
      }
      v.x += p.x;
      v.y += p.y;
      v.z += p.z;
      if (p.y < v.minY) v.minY = p.y;
      v.count += 1;
    }
    const nodes = [];
    for (const v of voxelMap.values()) {
      nodes.push(new THREE.Vector3(v.x / v.count, v.minY, v.z / v.count));
    }
    if (nodes.length < 2) return null;

    // Choose start endpoint: node with smallest neighbor count (or farthest from centroid for loops)
    const neighborRadius = cellSize * 2.45;
    let startIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < nodes.length; i += 1) {
      let deg = 0;
      for (let j = 0; j < nodes.length; j += 1) {
        if (i === j) continue;
        if (nodes[i].distanceTo(nodes[j]) <= neighborRadius) deg += 1;
      }
      const distFromCenter = nodes[i].distanceTo(pca.centroid);
      const score = deg * 100 - distFromCenter;
      if (score < bestScore) {
        bestScore = score;
        startIdx = i;
      }
    }

    const visited = new Uint8Array(nodes.length);
    const chain = [nodes[startIdx].clone()];
    visited[startIdx] = 1;
    let currPos = nodes[startIdx].clone();
    const prevDir = new THREE.Vector2(0, 0);
    const maxJump = Math.max(cellSize * 4.5, diag * 0.24);

    for (let step = 0; step < nodes.length; step += 1) {
      let bestIdx = -1;
      let bestCost = Infinity;

      for (let j = 0; j < nodes.length; j += 1) {
        if (visited[j]) continue;
        const dx = nodes[j].x - currPos.x;
        const dz = nodes[j].z - currPos.z;
        const d = Math.hypot(dx, dz);
        if (d > maxJump || d < 1e-4) continue;

        let alignPenalty = 1.0;
        if (prevDir.lengthSq() > 0.1) {
          const dot = (dx * prevDir.x + dz * prevDir.y) / d;
          if (dot < -0.25) continue; // avoid doubling back
          alignPenalty = 1.35 - 0.55 * dot;
        }
        const cost = d * alignPenalty;
        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = j;
        }
      }

      if (bestIdx === -1) break;
      const nextPt = nodes[bestIdx];
      const dirX = nextPt.x - currPos.x;
      const dirZ = nextPt.z - currPos.z;
      const dirLen = Math.hypot(dirX, dirZ);
      if (dirLen > 1e-4) {
        prevDir.set(dirX / dirLen, dirZ / dirLen);
      }

      // Mark immediate ribbon neighbors visited so we don't zig-zag across width
      visited[bestIdx] = 1;
      for (let k = 0; k < nodes.length; k += 1) {
        if (!visited[k] && nodes[k].distanceTo(nextPt) < cellSize * 0.92) {
          visited[k] = 1;
        }
      }

      chain.push(nextPt.clone());
      currPos = nextPt;
    }

    if (chain.length < 2) return null;

    let totalLen = 0;
    for (let i = 1; i < chain.length; i += 1) {
      totalLen += chain[i].distanceTo(chain[i - 1]);
    }
    const endToStart = chain[0].distanceTo(chain[chain.length - 1]);
    const closed = chain.length >= 6 && endToStart < Math.max(cellSize * 3.4, totalLen * 0.16);

    const smoothed = smoothPolylinePoints(chain, closed, 2);
    snapCurvePointsToAsphalt(smoothed, asphaltMeshes);
    const curve = new THREE.CatmullRomCurve3(smoothed, closed, 'centripetal', 0.5);

    return {
      curve,
      closed,
      length: curve.getLength(),
      estimatedWidth: Math.max(Math.min(pca.width, getModelRadius() * 0.35), getModelRadius() * 0.14),
      name: routeNode.name || 'ROTA_CARRO_',
    };
  }

  // ============================================================================
  // Unified Organic Surface Centerline Extractor (MAT_ASFALTO, MAT_CALCADA & MAT_CAMINHO)
  // ============================================================================

  // Fast reusable downward vertical raycast for terrain-hugging vehicles, pedestrians & animals (pivot y = 0)
  // Includes full-height fallback so sloped/low roads or trails under tall trees never return null!
  const _navRaycaster = new THREE.Raycaster();
  const _navRayOrigin = new THREE.Vector3();
  const _navRayDown = new THREE.Vector3(0, -1, 0);

  function sampleSurfaceY(x, z, refY, surfaceMeshes) {
    if (!surfaceMeshes || surfaceMeshes.length === 0) return null;

    const castFrom = (originY, farDist) => {
      _navRayOrigin.set(x, originY, z);
      _navRaycaster.set(_navRayOrigin, _navRayDown);
      _navRaycaster.far = farDist;
      return _navRaycaster.intersectObjects(surfaceMeshes, false);
    };

    let hits = [];
    if (Number.isFinite(refY)) {
      hits = castFrom(refY + 0.75, 1.85);
    }
    if (hits.length === 0) {
      const topY = getModelBox().isEmpty() ? 20 : getModelBox().max.y + 1.5;
      const spanY = getModelBox().isEmpty() ? 40 : Math.max(getModelBox().max.y - getModelBox().min.y + 4.0, 6.0);
      hits = castFrom(topY, spanY);
    }
    if (hits.length === 0) return null;

    // Prefer hit closest to refY when available (handles bridges/overpasses cleanly)
    if (!Number.isFinite(refY)) return hits[0].point.y;
    let bestY = hits[0].point.y;
    let bestDiff = Math.abs(bestY - refY);
    for (let i = 1; i < hits.length; i += 1) {
      const diff = Math.abs(hits[i].point.y - refY);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestY = hits[i].point.y;
      }
    }
    return bestY;
  }

  // Uniformly resample a 3D polyline by real arc length so CatmullRomCurve3 control points
  // are evenly spaced and getPointAt(u) / getTangentAt(u) never bunch or slow down on dense curves.
  function resamplePolylineUniform(points, closed = false, surfaceMeshes = null, targetStep = 0.26) {
    if (!points || points.length < 2) return points || [];
    const tempCurve = new THREE.CatmullRomCurve3(points, closed, 'centripetal', 0.5);
    const totalLen = tempCurve.getLength();
    if (totalLen < 0.05) return points;

    const segCount = THREE.MathUtils.clamp(Math.round(totalLen / Math.max(targetStep, 0.1)), 10, 60);
    const resampled = [];
    const count = closed ? segCount : segCount + 1;
    for (let i = 0; i < count; i += 1) {
      const u = i / segCount;
      const pt = tempCurve.getPointAt(THREE.MathUtils.clamp(u, 0, 1));
      if (surfaceMeshes && surfaceMeshes.length > 0) {
        const yHit = sampleSurfaceY(pt.x, pt.z, pt.y, surfaceMeshes);
        if (yHit !== null) pt.y = yHit;
      }
      resampled.push(pt);
    }
    return resampled;
  }

  // Rasterize upward-facing triangles of target meshes into a tight Box3 distance grid (CPU-only, zero GPU textures)
  function buildSurfaceMaskGrid(meshes, gridSize = 144) {
    if (!meshes || meshes.length === 0) return null;

    const box = new THREE.Box3();
    for (const m of meshes) {
      if (!m?.geometry?.attributes?.position) continue;
      m.updateMatrixWorld(true);
      box.expandByObject(m);
    }
    if (box.isEmpty()) return null;

    const rawSpanX = Math.max(box.max.x - box.min.x, 0.2);
    const rawSpanZ = Math.max(box.max.z - box.min.z, 0.2);
    const pad = Math.max(rawSpanX, rawSpanZ) * 0.025;
    const minX = box.min.x - pad;
    const maxX = box.max.x + pad;
    const minZ = box.min.z - pad;
    const maxZ = box.max.z + pad;
    const spanX = Math.max(maxX - minX, 0.2);
    const spanZ = Math.max(maxZ - minZ, 0.2);
    const size = gridSize;
    const total = size * size;
    const cellWorldSize = Math.max(spanX, spanZ) / size;

    const mask = new Uint8Array(total);
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const fNorm = new THREE.Vector3();

    const worldToGridX = (wx) => ((wx - minX) / spanX) * (size - 1);
    const worldToGridZ = (wz) => ((wz - minZ) / spanZ) * (size - 1);

    for (const mesh of meshes) {
      const geom = mesh.geometry;
      if (!geom?.attributes?.position) continue;
      mesh.updateMatrixWorld(true);
      const pos = geom.attributes.position;
      const index = geom.index;
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

      for (let t = 0; t < triCount; t += 1) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

        // Ignore vertical curb/skirt triangles so only drivable/walkable surfaces populate the mask
        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        fNorm.crossVectors(e1, e2);
        const area2 = fNorm.length();
        if (area2 < 1e-7) continue;
        if (Math.abs(fNorm.y / area2) < 0.35) continue;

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
            if (w1 >= -0.025 && w2 >= -0.025 && w3 >= -0.025) {
              mask[gz * size + gx] = 1;
            }
          }
        }
      }
    }

    // Two-pass chamfer distance inside mask (0 outside -> higher toward medial centerline)
    const distIn = new Float32Array(total);
    const INF = 9999;
    for (let i = 0; i < total; i += 1) {
      distIn[i] = mask[i] ? INF : 0;
    }
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        let d = distIn[idx];
        if (d === 0) continue;
        if (x > 0) d = Math.min(d, distIn[idx - 1] + 1);
        if (z > 0) d = Math.min(d, distIn[idx - size] + 1);
        if (x > 0 && z > 0) d = Math.min(d, distIn[idx - size - 1] + 1.414);
        if (x < size - 1 && z > 0) d = Math.min(d, distIn[idx - size + 1] + 1.414);
        distIn[idx] = d;
      }
    }
    for (let z = size - 1; z >= 0; z -= 1) {
      for (let x = size - 1; x >= 0; x -= 1) {
        const idx = z * size + x;
        let d = distIn[idx];
        if (d === 0) continue;
        if (x < size - 1) d = Math.min(d, distIn[idx + 1] + 1);
        if (z < size - 1) d = Math.min(d, distIn[idx + size] + 1);
        if (x < size - 1 && z < size - 1) d = Math.min(d, distIn[idx + size + 1] + 1.414);
        if (x > 0 && z < size - 1) d = Math.min(d, distIn[idx + size - 1] + 1.414);
        distIn[idx] = d;
      }
    }

    const sampleAt = (wx, wz) => {
      const gx = Math.round(THREE.MathUtils.clamp(((wx - minX) / spanX) * (size - 1), 0, size - 1));
      const gz = Math.round(THREE.MathUtils.clamp(((wz - minZ) / spanZ) * (size - 1), 0, size - 1));
      return { inPath: mask[gz * size + gx] === 1 };
    };

    return { size, minX, minZ, spanX, spanZ, cellWorldSize, pathMask: mask, distIn, box, sampleAt };
  }

  // Lightweight per-mesh PCA fallback used ONLY if a surface is too narrow for raster ridge extraction
  function extractRoutesFallbackPCA(meshes, options = {}) {
    const { role = 'surface', minLength = 0.45, targetStep = 0.26, name = 'SURFACE' } = options;
    const routes = [];
    if (!meshes || meshes.length === 0) return routes;

    for (const mesh of meshes) {
      const topPts = collectMeshWorldVertices(mesh, true);
      if (topPts.length < 6) continue;

      const pca = computePrincipalAxisXZ(topPts);
      if (pca.length < minLength) continue;

      const sliceCount = THREE.MathUtils.clamp(Math.round(pca.length / 0.28), 10, 38);
      const startA = pca.minAlong;
      const endA = pca.maxAlong;
      const spanA = endA - startA;
      if (spanA < Math.max(0.35, minLength * 0.8)) continue;

      const sliceHalfBand = (spanA / (sliceCount - 1)) * 0.72;
      const centerPoints = [];
      const widths = [];

      for (let s = 0; s < sliceCount; s += 1) {
        const along = THREE.MathUtils.lerp(startA, endA, s / (sliceCount - 1));
        let minAc = Infinity;
        let maxAc = -Infinity;
        let acSum = 0;
        let ySum = 0;
        let cnt = 0;

        for (let i = 0; i < topPts.length; i += 1) {
          const dx = topPts[i].x - pca.centroid.x;
          const dz = topPts[i].z - pca.centroid.z;
          const a = dx * pca.axis.x + dz * pca.axis.y;
          if (Math.abs(a - along) <= sliceHalfBand) {
            const ac = dx * pca.perp.x + dz * pca.perp.y;
            if (ac < minAc) minAc = ac;
            if (ac > maxAc) maxAc = ac;
            acSum += ac;
            ySum += topPts[i].y;
            cnt += 1;
          }
        }

        if (cnt > 0) {
          const localW = Math.max(0, maxAc - minAc);
          if (localW > 0.04) widths.push(localW);
          const centerAc = localW > 0.04 ? (minAc + maxAc) * 0.5 : acSum / cnt;
          centerPoints.push(
            new THREE.Vector3(
              pca.centroid.x + pca.axis.x * along + pca.perp.x * centerAc,
              ySum / cnt,
              pca.centroid.z + pca.axis.y * along + pca.perp.y * centerAc
            )
          );
        }
      }

      if (centerPoints.length < 3) continue;
      widths.sort((a, b) => a - b);
      const medianWidth = widths.length > 0 ? widths[Math.floor(widths.length * 0.5)] : pca.width;
      const smoothed = smoothPolylinePoints(centerPoints, false, 2);
      const uniformPts = resamplePolylineUniform(smoothed, false, [mesh], targetStep);
      if (uniformPts.length < 3) continue;

      const curve = new THREE.CatmullRomCurve3(uniformPts, false, 'centripetal', 0.5);
      const len = curve.getLength();
      if (len < minLength) continue;
      curve.arcLengthDivisions = Math.max(240, Math.round(len * 45));
      curve.updateArcLengths();

      const estimatedWidth = Math.max(medianWidth, role === 'asphalt' ? 0.30 : 0.12);
      const curbMargin = Math.max(0.035, estimatedWidth * 0.22);
      const safeHalfWidth = Math.max(0.018, estimatedWidth * 0.5 - curbMargin);

      routes.push({
        curve,
        closed: false,
        length: len,
        estimatedWidth,
        safeHalfWidth,
        surfaceMeshes: meshes,
        isAutoAsphalt: role === 'asphalt',
        isAutoSidewalk: role === 'sidewalk',
        isDirtPath: role === 'path',
        name: mesh.name || name,
      });
    }
    return routes;
  }

  // Unified organic end-to-end centerline extractor validated on MAT_CAMINHO, generalized for MAT_ASFALTO & MAT_CALCADA:
  // - Real Box3 surface sampling + medial-axis ridge graph + connected-component decomposition
  // - Double Dijkstra main backbone + automatic closed-loop BFS detection + major T/X branch extraction
  // - extendTipToOuterEdge right to outer mesh boundary + resamplePolylineUniform for uniform arc-length curves
  function extractOrganicSurfaceRoutes(meshes, options = {}) {
    const {
      existingGrid = null,
      role = 'surface',
      name = 'SURFACE',
      gridSize = 144,
      minLength = 0.45,
      targetStep = 0.26,
      keepMinRatio = 0.16,
      keepMinLen = 0.75,
      allowBranches = true,
    } = options;

    if (!meshes || meshes.length === 0) return [];

    const grid = existingGrid || buildSurfaceMaskGrid(meshes, gridSize);
    if (!grid) return extractRoutesFallbackPCA(meshes, options);

    const { size, minX, minZ, spanX, spanZ, cellWorldSize, pathMask, distIn, sampleAt } = grid;
    const gridToWorldX = (gx) => minX + (gx / (size - 1)) * spanX;
    const gridToWorldZ = (gz) => minZ + (gz / (size - 1)) * spanZ;

    // Compute exact vertical bounds of target meshes for reliable full-height raycasting
    const surfBox = new THREE.Box3();
    for (const m of meshes) {
      if (!m?.geometry?.attributes?.position) continue;
      m.updateMatrixWorld(true);
      surfBox.expandByObject(m);
    }
    const surfTopY = surfBox.isEmpty() ? getModelBox().max.y + 1.0 : surfBox.max.y + 0.65;
    const surfSpanY = surfBox.isEmpty() ? 20 : Math.max(surfBox.max.y - surfBox.min.y + 2.5, 4.0);

    const sampleSurfaceYFull = (x, z) => {
      _navRayOrigin.set(x, surfTopY, z);
      _navRaycaster.set(_navRayOrigin, _navRayDown);
      _navRaycaster.far = surfSpanY;
      const hits = _navRaycaster.intersectObjects(meshes, false);
      return hits.length > 0 ? hits[0].point.y : null;
    };

    // 1. Collect medial-axis ridge cells across the entire surface grid (never clipping outer borders)
    const ridgeCells = [];
    for (let gz = 0; gz < size; gz += 1) {
      for (let gx = 0; gx < size; gx += 1) {
        const idx = gz * size + gx;
        if (!pathMask[idx]) continue;
        const d = distIn[idx];
        if (d <= 0) continue;

        let localMax = d;
        const z0 = Math.max(0, gz - 1);
        const z1 = Math.min(size - 1, gz + 1);
        const x0 = Math.max(0, gx - 1);
        const x1 = Math.min(size - 1, gx + 1);
        for (let nz = z0; nz <= z1; nz += 1) {
          for (let nx = x0; nx <= x1; nx += 1) {
            const nd = distIn[nz * size + nx];
            if (nd > localMax) localMax = nd;
          }
        }
        if (d >= localMax * 0.72 || localMax <= 1.8) {
          ridgeCells.push({ gx, gz, d });
        }
      }
    }

    if (ridgeCells.length < 3) {
      return extractRoutesFallbackPCA(meshes, options);
    }

    // 2. Cluster ridge cells into evenly spaced centerline nodes weighted by distIn^2
    const bucketStride = 2;
    const buckets = new Map();
    for (const rc of ridgeCells) {
      const bx = Math.floor(rc.gx / bucketStride);
      const bz = Math.floor(rc.gz / bucketStride);
      const key = `${bx},${bz}`;
      let b = buckets.get(key);
      if (!b) {
        b = { wx: 0, wz: 0, wSum: 0, maxD: 0 };
        buckets.set(key, b);
      }
      const w = rc.d * rc.d;
      b.wx += gridToWorldX(rc.gx) * w;
      b.wz += gridToWorldZ(rc.gz) * w;
      b.wSum += w;
      if (rc.d > b.maxD) b.maxD = rc.d;
    }

    const nodes = [];
    for (const b of buckets.values()) {
      const x = b.wx / b.wSum;
      const z = b.wz / b.wSum;
      const yHit = sampleSurfaceYFull(x, z);
      if (yHit === null) continue;
      // Chamfer distIn peaks at ~(halfWidth / cellWorldSize + 0.5) along the medial axis
      const trueHalfW = Math.max(0.035, Math.max(b.maxD - 0.45, 0.5) * cellWorldSize);
      nodes.push({
        pos: new THREE.Vector3(x, yHit, z),
        halfWidth: trueHalfW,
        neighbors: [],
      });
    }

    if (nodes.length < 3) {
      return extractRoutesFallbackPCA(meshes, options);
    }

    // 3. Connect neighboring centerline nodes whenever the segment stays strictly inside the surface mask
    const isSegmentInsideSurface = (a, b) => {
      const steps = 5;
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        if (!sampleAt(sx, sz).inPath) return false;
      }
      return true;
    };

    const maxLinkDist = cellWorldSize * bucketStride * 2.65;
    for (let i = 0; i < nodes.length; i += 1) {
      const candidates = [];
      for (let j = 0; j < nodes.length; j += 1) {
        if (i === j) continue;
        const d = Math.hypot(nodes[i].pos.x - nodes[j].pos.x, nodes[i].pos.z - nodes[j].pos.z);
        if (d <= maxLinkDist && d > 1e-4 && isSegmentInsideSurface(nodes[i].pos, nodes[j].pos)) {
          candidates.push({ j, d });
        }
      }
      candidates.sort((a, b) => a.d - b.d);
      for (let k = 0; k < Math.min(6, candidates.length); k += 1) {
        const { j, d } = candidates[k];
        if (!nodes[i].neighbors.some((nb) => nb.idx === j)) {
          nodes[i].neighbors.push({ idx: j, dist: d });
        }
        if (!nodes[j].neighbors.some((nb) => nb.idx === i)) {
          nodes[j].neighbors.push({ idx: i, dist: d });
        }
      }
    }

    // Helper: Dijkstra shortest-path tree inside a connected component (single or multi-source)
    const runDijkstra = (startIndices) => {
      const sources = Array.isArray(startIndices) ? startIndices : [startIndices];
      const n = nodes.length;
      const dist = new Float64Array(n).fill(Infinity);
      const parent = new Int32Array(n).fill(-1);
      const visited = new Uint8Array(n);
      for (const sIdx of sources) {
        dist[sIdx] = 0;
      }

      let farthestIdx = sources[0];
      let maxDist = 0;

      for (let iter = 0; iter < n; iter += 1) {
        let u = -1;
        let bestD = Infinity;
        for (let i = 0; i < n; i += 1) {
          if (!visited[i] && dist[i] < bestD) {
            bestD = dist[i];
            u = i;
          }
        }
        if (u === -1 || !Number.isFinite(bestD)) break;
        visited[u] = 1;
        if (bestD > maxDist) {
          maxDist = bestD;
          farthestIdx = u;
        }
        const nbs = nodes[u].neighbors;
        for (let k = 0; k < nbs.length; k += 1) {
          const { idx: v, dist: w } = nbs[k];
          if (!visited[v] && bestD + w < dist[v]) {
            dist[v] = bestD + w;
            parent[v] = u;
          }
        }
      }
      return { dist, parent, farthestIdx, maxDist, visited };
    };

    // Extend an open polyline tip cleanly right up to the exact outer mesh boundary along its end tangent
    const extendTipToOuterEdge = (pts, atStart) => {
      if (pts.length < 2) return;
      const tip = atStart ? pts[0] : pts[pts.length - 1];
      const prev = atStart ? pts[1] : pts[pts.length - 2];
      const dx = tip.x - prev.x;
      const dz = tip.z - prev.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) return;
      const ux = dx / len;
      const uz = dz / len;

      const step = Math.max(cellWorldSize * 0.45, 0.03);
      let lastValid = null;
      for (let s = 1; s <= 22; s += 1) {
        const tx = tip.x + ux * step * s;
        const tz = tip.z + uz * step * s;
        const yHit = sampleSurfaceYFull(tx, tz);
        if (yHit === null) break;
        lastValid = new THREE.Vector3(tx, yHit, tz);
      }
      if (lastValid && lastValid.distanceTo(tip) > 0.025) {
        if (atStart) pts.unshift(lastValid);
        else pts.push(lastValid);
      }
    };

    // Finalize a node-index chain into a smooth, uniformly resampled CatmullRomCurve3 route descriptor
    const buildRouteFromChain = (chainIndices, isClosedLoop, extendStart = true, extendEnd = true) => {
      if (chainIndices.length < 3) return null;
      const rawPts = chainIndices.map((idx) => nodes[idx].pos.clone());
      const halfWidths = chainIndices.map((idx) => nodes[idx].halfWidth).sort((a, b) => a - b);
      const medianHalfW = halfWidths[Math.floor(halfWidths.length * 0.5)] || 0.1;

      if (!isClosedLoop) {
        if (extendStart) extendTipToOuterEdge(rawPts, true);
        if (extendEnd) extendTipToOuterEdge(rawPts, false);
      }

      const smoothed = smoothPolylinePoints(rawPts, isClosedLoop, 2);
      const kStart = isClosedLoop ? 0 : 1;
      const kEnd = isClosedLoop ? smoothed.length : smoothed.length - 1;
      for (let k = kStart; k < kEnd; k += 1) {
        if (!sampleAt(smoothed[k].x, smoothed[k].z).inPath) {
          smoothed[k].copy(rawPts[k]);
        }
        const yHit = sampleSurfaceYFull(smoothed[k].x, smoothed[k].z);
        if (yHit !== null) smoothed[k].y = yHit;
      }

      const uniformPts = resamplePolylineUniform(smoothed, isClosedLoop, meshes, targetStep);
      if (uniformPts.length < 3) return null;

      const curve = new THREE.CatmullRomCurve3(uniformPts, isClosedLoop, 'centripetal', 0.5);
      const len = curve.getLength();
      if (len < minLength) return null;
      curve.arcLengthDivisions = Math.max(260, Math.round(len * 48));
      curve.updateArcLengths();

      const estimatedWidth = Math.max(medianHalfW * 2.0, role === 'asphalt' ? 0.30 : 0.10);
      const safeHalfWidth =
        role === 'sidewalk'
          ? Math.max(0.018, medianHalfW * 0.68)
          : Math.max(0.018, medianHalfW * 0.52);

      return {
        curve,
        closed: isClosedLoop,
        length: len,
        estimatedWidth,
        safeHalfWidth,
        surfaceMeshes: meshes,
        isAutoAsphalt: role === 'asphalt',
        isAutoSidewalk: role === 'sidewalk',
        isDirtPath: role === 'path',
        name,
      };
    };

    // 4. Process every connected component independently (supports dual sidewalks, parallel streets, loops & T/X branches)
    const compVisited = new Uint8Array(nodes.length);
    const extractedRoutes = [];

    for (let i = 0; i < nodes.length; i += 1) {
      if (compVisited[i] || nodes[i].neighbors.length === 0) continue;

      // Pass 1: find extreme outer endpoint A of this connected component
      const pass1 = runDijkstra(i);
      const compNodes = [];
      for (let k = 0; k < nodes.length; k += 1) {
        if (pass1.visited[k]) {
          compVisited[k] = 1;
          compNodes.push(k);
        }
      }
      const endA = pass1.farthestIdx;

      // Pass 2: find farthest opposite outer endpoint B from A -> true end-to-end backbone
      const pass2 = runDijkstra(endA);
      const endB = pass2.farthestIdx;

      const chain = [];
      let cur = endB;
      while (cur !== -1) {
        chain.push(cur);
        cur = pass2.parent[cur];
      }
      chain.reverse();
      if (chain.length < 3) continue;

      // Detect closed circuit (roundabout, park loop, perimeter sidewalk) via disjoint return BFS from endB -> endA
      let isClosedLoop = false;
      if (chain.length >= 6) {
        const blocked = new Uint8Array(nodes.length);
        for (let c = 1; c < chain.length - 1; c += 1) blocked[chain[c]] = 1;
        const bfsParent = new Int32Array(nodes.length).fill(-1);
        const bfsSeen = new Uint8Array(nodes.length);
        const queue = [endB];
        bfsSeen[endB] = 1;
        let foundReturn = false;
        for (let qh = 0; qh < queue.length && !foundReturn; qh += 1) {
          const u = queue[qh];
          for (const nb of nodes[u].neighbors) {
            const v = nb.idx;
            if (blocked[v] || bfsSeen[v]) continue;
            if (u === endB && v === endA) continue;
            bfsSeen[v] = 1;
            bfsParent[v] = u;
            if (v === endA) {
              foundReturn = true;
              break;
            }
            queue.push(v);
          }
        }
        if (foundReturn) {
          const retChain = [];
          let rc = bfsParent[endA];
          while (rc !== -1 && rc !== endB) {
            retChain.push(rc);
            rc = bfsParent[rc];
          }
          if (retChain.length >= 3) {
            retChain.reverse();
            chain.push(...retChain);
            isClosedLoop = true;
          }
        }
      }

      const mainRoute = buildRouteFromChain(chain, isClosedLoop, true, true);
      if (!mainRoute) continue;
      extractedRoutes.push(mainRoute);

      // Optional major T/X side-branch extraction inside this component (e.g. intersecting street or sidewalk spur)
      if (allowBranches && !isClosedLoop && compNodes.length > chain.length + 4) {
        const covered = new Set(chain);
        const branchMinDist = Math.max(minLength * 1.45, mainRoute.length * 0.24);
        for (let bIter = 0; bIter < 2; bIter += 1) {
          const fromCovered = runDijkstra(Array.from(covered));
          let bestTip = -1;
          let bestD = branchMinDist;
          for (const cn of compNodes) {
            if (covered.has(cn)) continue;
            if (Number.isFinite(fromCovered.dist[cn]) && fromCovered.dist[cn] > bestD) {
              bestD = fromCovered.dist[cn];
              bestTip = cn;
            }
          }
          if (bestTip === -1) break;

          const branchChain = [];
          let bc = bestTip;
          while (bc !== -1) {
            branchChain.push(bc);
            if (covered.has(bc)) break;
            bc = fromCovered.parent[bc];
          }
          for (const bn of branchChain) covered.add(bn);
          if (branchChain.length >= 4) {
            // Outer tip is at index 0 -> extend only the outer tip, keep junction anchored on backbone
            const branchRoute = buildRouteFromChain(branchChain, false, true, false);
            if (branchRoute) extractedRoutes.push(branchRoute);
          }
        }
      }
    }

    if (extractedRoutes.length === 0) {
      return extractRoutesFallbackPCA(meshes, options);
    }

    // Discard isolated micro-fragments while retaining valid parallel sidewalks / secondary streets
    extractedRoutes.sort((a, b) => b.length - a.length);
    const longestLen = extractedRoutes[0].length;
    return extractedRoutes.filter((r, idx) => idx === 0 || r.length >= Math.max(keepMinLen, longestLen * keepMinRatio));
  }

  // Automatically extract organic curved/looping two-way road axes from MAT_ASFALTO (no ROTA_CARRO_ required)
  function extractRoutesFromAsphalt(asphaltMeshes) {
    return extractOrganicSurfaceRoutes(asphaltMeshes, {
      role: 'asphalt',
      name: 'MAT_ASFALTO',
      gridSize: 144,
      minLength: 0.65,
      targetStep: 0.28,
      keepMinRatio: 0.16,
      keepMinLen: 0.85,
      allowBranches: true,
    });
  }

  function createTrafficSystem(routeNodes, asphaltMeshes, modelRoot) {
    const routes = [];
    let sourceMode = 'none';

    // Use ROTA_CARRO_ only as optional explicit override; otherwise auto-extract organic curves from MAT_ASFALTO
    if (routeNodes.length > 0) {
      sourceMode = 'ROTA_CARRO_';
      for (const rNode of routeNodes) {
        const extracted = extractCurveFromRouteNode(rNode, asphaltMeshes);
        if (extracted && extracted.length >= 0.45) {
          const uniformPts = resamplePolylineUniform(extracted.curve.points, extracted.closed, asphaltMeshes, 0.28);
          const curve = new THREE.CatmullRomCurve3(uniformPts, extracted.closed, 'centripetal', 0.5);
          const len = curve.getLength();
          curve.arcLengthDivisions = Math.max(240, Math.round(len * 45));
          curve.updateArcLengths();
          routes.push({
            ...extracted,
            curve,
            length: len,
            surfaceMeshes: asphaltMeshes.length > 0 ? asphaltMeshes : null,
            isAutoAsphalt: false,
          });
        }
      }
    } else if (asphaltMeshes.length > 0) {
      sourceMode = 'MAT_ASFALTO';
      routes.push(...extractRoutesFromAsphalt(asphaltMeshes));
    }

    if (routes.length === 0) return null;

    const trafficGroup = new THREE.Group();
    trafficGroup.name = 'ProceduralUrbanTraffic';
    modelRoot.add(trafficGroup);

    // Shared lightweight procedural geometries for this model's stylized low-poly cars (disposed cleanly by disposeObject3D)
    const bodyGeo = new THREE.BoxGeometry(0.42, 0.13, 0.96);
    const cabinGeo = new THREE.BoxGeometry(0.35, 0.115, 0.48);
    const roofGeo = new THREE.BoxGeometry(0.33, 0.022, 0.40);
    const wheelGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.044, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const headlightGeo = new THREE.BoxGeometry(0.088, 0.036, 0.018);
    const taillightGeo = new THREE.BoxGeometry(0.096, 0.032, 0.018);
    const haloGeo = new THREE.PlaneGeometry(0.88, 1.42);
    haloGeo.rotateX(-Math.PI / 2);
    haloGeo.rotateY(Math.PI);

    const vehicles = [];
    const MAX_TOTAL_CARS = 12;

    // Build route descriptors (two-way right-hand lanes on MAT_ASFALTO, explicit direction on ROTA_CARRO_)
    const routeSpecs = routes.map((route) => {
      const widthDerivedLen = route.estimatedWidth * 0.52;
      const siteDerivedLen = getModelRadius() * 0.088;
      const carLen = THREE.MathUtils.clamp(
        route.isAutoAsphalt
          ? Math.min(widthDerivedLen, siteDerivedLen * 1.35)
          : Math.max(widthDerivedLen * 0.85, siteDerivedLen * 0.92),
        0.24,
        0.58
      );
      const baseSpeed = THREE.MathUtils.clamp(route.length * 0.105, 0.42, 0.90);
      return {
        curve: route.curve,
        closed: Boolean(route.closed),
        length: Math.max(route.length, 0.5),
        roadWidth: Math.max(route.estimatedWidth || 0.65, 0.30),
        twoWay: Boolean(route.isAutoAsphalt),
        surfaceMeshes: route.surfaceMeshes || (asphaltMeshes.length > 0 ? asphaltMeshes : null),
        carLen,
        baseSpeed,
      };
    });

    // Pre-build pool of up to 12 low-poly cars (tire base strictly at y = 0 inside slopePivot so ramps pitch cleanly)
    for (let i = 0; i < MAX_TOTAL_CARS; i += 1) {
      const defaultRoute = routeSpecs[i % routeSpecs.length];
      const bodyHex = CAR_BODY_PALETTE[i % CAR_BODY_PALETTE.length];

      const bodyMat = new THREE.MeshStandardMaterial({
        color: bodyHex,
        roughness: 0.72,
        metalness: 0.08,
        envMapIntensity: 0.32,
      });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x20262e,
        roughness: 0.18,
        metalness: 0.16,
        envMapIntensity: 0.65,
      });
      const wheelMat = new THREE.MeshStandardMaterial({
        color: 0x24262a,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.18,
      });
      const headlightMat = new THREE.MeshStandardMaterial({
        color: 0xfff8e6,
        emissive: new THREE.Color(0xffe6ad),
        emissiveIntensity: 0.08,
        roughness: 0.2,
        metalness: 0.05,
      });
      const taillightMat = new THREE.MeshStandardMaterial({
        color: 0xb22222,
        emissive: new THREE.Color(0xff281c),
        emissiveIntensity: 0.1,
        roughness: 0.28,
        metalness: 0.04,
      });
      const haloMat = new THREE.MeshBasicMaterial({
        map: headlightHaloTexture,
        color: 0xffebc2,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const carGroup = new THREE.Group();
      carGroup.name = `StylizedCar_${i + 1}`;
      const slopePivot = new THREE.Group();
      carGroup.add(slopePivot);

      const markCarMesh = (mesh, partRole) => {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.isTrafficVehicle = true;
        mesh.userData.carPartRole = partRole;
        mesh.userData.originalMaterial = mesh.material;
        return mesh;
      };

      const bodyMesh = markCarMesh(new THREE.Mesh(bodyGeo, bodyMat), 'body');
      bodyMesh.position.set(0, 0.115, 0);
      slopePivot.add(bodyMesh);

      const cabinMesh = markCarMesh(new THREE.Mesh(cabinGeo, glassMat), 'glass');
      cabinMesh.position.set(0, 0.232, -0.045);
      slopePivot.add(cabinMesh);

      const roofMesh = markCarMesh(new THREE.Mesh(roofGeo, bodyMat), 'body');
      roofMesh.position.set(0, 0.296, -0.052);
      slopePivot.add(roofMesh);

      // Wheel radius = 0.068 placed at y = 0.068 -> tire bottom sits strictly at local y = 0.000
      const wheelCoords = [
        [-0.20, 0.068, 0.29],
        [0.20, 0.068, 0.29],
        [-0.20, 0.068, -0.29],
        [0.20, 0.068, -0.29],
      ];
      for (const [wx, wy, wz] of wheelCoords) {
        const wMesh = markCarMesh(new THREE.Mesh(wheelGeo, wheelMat), 'wheel');
        wMesh.position.set(wx, wy, wz);
        slopePivot.add(wMesh);
      }

      for (const sx of [-0.135, 0.135]) {
        const hl = new THREE.Mesh(headlightGeo, headlightMat);
        hl.position.set(sx, 0.128, 0.482);
        hl.castShadow = false;
        hl.receiveShadow = false;
        hl.userData.isTrafficVehicle = true;
        hl.userData.originalMaterial = headlightMat;
        slopePivot.add(hl);

        const tl = new THREE.Mesh(taillightGeo, taillightMat);
        tl.position.set(sx, 0.132, -0.482);
        tl.castShadow = false;
        tl.receiveShadow = false;
        tl.userData.isTrafficVehicle = true;
        tl.userData.originalMaterial = taillightMat;
        slopePivot.add(tl);
      }

      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.set(0, 0.012, 1.14);
      haloMesh.castShadow = false;
      haloMesh.receiveShadow = false;
      haloMesh.visible = false;
      haloMesh.renderOrder = 4;
      haloMesh.userData.isTrafficVehicle = true;
      haloMesh.userData.originalMaterial = haloMat;
      slopePivot.add(haloMesh);

      carGroup.scale.setScalar(defaultRoute.carLen);
      trafficGroup.add(carGroup);

      const fadeMaterials = [bodyMat, glassMat, wheelMat, headlightMat, taillightMat];
      // Coherent lane speed variation strictly within ±8% prevents cars from catching up & clipping each other
      const speedFactor = 0.92 + seededNoise2D(i * 5.3 + 2.1, 7.4) * 0.16;

      vehicles.push({
        group: carGroup,
        slopePivot,
        route: defaultRoute,
        dir: 1,
        u: 0.5,
        slotJitter: 0.25 + seededNoise2D(i * 3.7 + 0.9, 11.2) * 0.50,
        speedFactor,
        baseScale: defaultRoute.carLen,
        currentPitch: 0,
        bodyHex,
        bodyMat,
        glassMat,
        wheelMat,
        headlightMat,
        taillightMat,
        haloMat,
        haloMesh,
        fadeMaterials,
        lastFade: 1,
      });
    }

    // Stratified proportional distribution across routes & right-hand opposing lanes in [0.02, 0.98]
    let lastStratifiedCarCount = -1;
    function distributeVehiclesStratified(activeCount) {
      lastStratifiedCarCount = activeCount;
      const totalLen = routeSpecs.reduce((acc, r) => acc + r.length, 0) || 1;
      const routeQuotas = routeSpecs.map((r) => Math.floor((r.length / totalLen) * activeCount));
      let assigned = routeQuotas.reduce((a, b) => a + b, 0);
      let rCursor = 0;
      while (assigned < activeCount) {
        routeQuotas[rCursor % routeQuotas.length] += 1;
        assigned += 1;
        rCursor += 1;
      }

      let vIdx = 0;
      for (let rIdx = 0; rIdx < routeSpecs.length; rIdx += 1) {
        const quota = routeQuotas[rIdx];
        if (quota <= 0) continue;
        const route = routeSpecs[rIdx];

        const fwdList = [];
        const revList = [];
        for (let q = 0; q < quota && vIdx < activeCount; q += 1) {
          const v = vehicles[vIdx];
          v.route = route;
          v.baseScale = route.carLen;
          v.dir = route.twoWay ? (q % 2 === 0 ? 1 : -1) : 1;
          v.currentPitch = 0;
          if (v.dir > 0) fwdList.push(v);
          else revList.push(v);
          vIdx += 1;
        }

        for (let k = 0; k < fwdList.length; k += 1) {
          const slot = (k + fwdList[k].slotJitter) / Math.max(fwdList.length, 1);
          fwdList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
        for (let k = 0; k < revList.length; k += 1) {
          const slot = (k + revList[k].slotJitter) / Math.max(revList.length, 1);
          revList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
      }
    }

    const _pos = new THREE.Vector3();
    const _look = new THREE.Vector3();
    const _tangent = new THREE.Vector3();
    const _right = new THREE.Vector3();

    function applyClayMode(clayActive) {
      for (const v of vehicles) {
        if (clayActive) {
          v.bodyMat.color.setHex(0xf2efe9);
          v.bodyMat.roughness = 0.88;
          v.bodyMat.metalness = 0.0;
          v.glassMat.color.setHex(0xcbc7be);
          v.glassMat.roughness = 0.72;
          v.glassMat.metalness = 0.0;
          v.wheelMat.color.setHex(0xa3a099);
          v.wheelMat.roughness = 0.9;
        } else {
          v.bodyMat.color.setHex(v.bodyHex);
          v.bodyMat.roughness = 0.72;
          v.bodyMat.metalness = 0.08;
          v.glassMat.color.setHex(0x20262e);
          v.glassMat.roughness = 0.18;
          v.glassMat.metalness = 0.16;
          v.wheelMat.color.setHex(0x24262a);
          v.wheelMat.roughness = 0.92;
        }
      }
    }

    function setNightGlow(lightsFactor) {
      const glow = THREE.MathUtils.clamp(lightsFactor, 0, 1);
      for (const v of vehicles) {
        v.headlightMat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 3.25, glow);
        v.taillightMat.emissiveIntensity = THREE.MathUtils.lerp(0.1, 2.75, glow);
        const haloAlpha = glow * v.lastFade * (isClayMode() ? 0.24 : 0.44);
        v.haloMat.opacity = haloAlpha;
        v.haloMesh.visible = v.group.visible && haloAlpha > 0.015;
      }
    }

    function update(dt, lightsFactor, enabled, carScaleMult = 1.0, activeCount = 4) {
      trafficGroup.visible = Boolean(enabled);
      if (!enabled) return;

      const glow = THREE.MathUtils.clamp(lightsFactor, 0, 1);
      const scaleFactor = THREE.MathUtils.clamp(Number(carScaleMult) || 1.0, 0.25, 3.0);
      const count = THREE.MathUtils.clamp(Math.round(activeCount ?? 4), 1, MAX_TOTAL_CARS);

      if (count !== lastStratifiedCarCount) {
        distributeVehiclesStratified(count);
      }

      for (let i = 0; i < vehicles.length; i += 1) {
        const v = vehicles[i];
        if (i >= count) {
          v.group.visible = false;
          v.haloMesh.visible = false;
          continue;
        }

        const route = v.route;
        const worldScale = v.baseScale * scaleFactor;
        let speedNow = route.baseSpeed * v.speedFactor;

        // Anti-overlap headway guard: smoothly yield if catching up to a car ahead on the exact same lane
        if (dt > 0) {
          const minHeadwayDu = (worldScale * 1.55) / route.length;
          for (let j = 0; j < count; j += 1) {
            if (i === j) continue;
            const other = vehicles[j];
            if (other.route !== route || other.dir !== v.dir) continue;
            let aheadDu = v.dir > 0 ? other.u - v.u : v.u - other.u;
            if (aheadDu < 0) aheadDu += 1.0;
            if (aheadDu > 0.0001 && aheadDu < minHeadwayDu) {
              const otherSpeed = route.baseSpeed * other.speedFactor;
              const brake = THREE.MathUtils.smoothstep(aheadDu, minHeadwayDu * 0.42, minHeadwayDu);
              speedNow = Math.min(speedNow, otherSpeed * (0.35 + 0.65 * brake));
            }
          }

          // Continuous one-way flow per lane (NO ping-pong reversal): wraps cleanly 1->0 or 0->1
          const du = (speedNow * dt) / route.length;
          if (v.dir > 0) {
            v.u += du;
            if (v.u >= 1.0) v.u -= Math.floor(v.u);
          } else {
            v.u -= du;
            if (v.u <= 0.0) v.u = 1.0 - ((-v.u) % 1.0);
          }
        }

        const safeU = THREE.MathUtils.clamp(v.u, 0.0, 1.0);
        route.curve.getPointAt(safeU, _pos);
        route.curve.getTangentAt(safeU, _tangent);
        if (v.dir < 0) _tangent.negate();
        const curvePitchFallback = THREE.MathUtils.clamp(
          -Math.atan2(_tangent.y, Math.max(Math.hypot(_tangent.x, _tangent.z), 1e-4)),
          -0.38,
          0.38
        );
        _tangent.y = 0;
        if (_tangent.lengthSq() < 1e-6) _tangent.set(0, 0, 1);
        _tangent.normalize();

        // Right-hand lane offset scaled to road width & car scale without invading the sidewalk curb
        if (route.twoWay) {
          _right.set(-_tangent.z, 0, _tangent.x);
          const carHalfW = worldScale * 0.21;
          const roadHalfW = route.roadWidth * 0.5;
          const minCenterOffset = carHalfW * 1.15;
          const maxCurbSafeOffset = Math.max(roadHalfW - carHalfW * 1.04, roadHalfW * 0.34);
          const idealLane = Math.max(roadHalfW * 0.46, minCenterOffset);
          const dynamicLaneOffset = THREE.MathUtils.clamp(
            idealLane,
            roadHalfW * 0.26,
            Math.max(maxCurbSafeOffset, minCenterOffset * 0.90)
          );
          _pos.addScaledVector(_right, dynamicLaneOffset);
        }

        // Live vertical Y-raycast onto MAT_ASFALTO + smooth ramp/hill pitch (tires strictly at y = 0)
        let targetPitch = curvePitchFallback;
        if (route.surfaceMeshes) {
          const groundY = sampleSurfaceY(_pos.x, _pos.z, _pos.y, route.surfaceMeshes);
          if (groundY !== null) {
            _pos.y = groundY;
            const probeStep = Math.max(0.12, worldScale * 0.52);
            const fwdY = sampleSurfaceY(
              _pos.x + _tangent.x * probeStep,
              _pos.z + _tangent.z * probeStep,
              groundY,
              route.surfaceMeshes
            );
            if (fwdY !== null) {
              targetPitch = THREE.MathUtils.clamp(-Math.atan2(fwdY - groundY, probeStep), -0.40, 0.40);
            }
          }
        }
        v.currentPitch = dt > 0 ? THREE.MathUtils.lerp(v.currentPitch, targetPitch, Math.min(1, dt * 8)) : targetPitch;

        v.group.position.copy(_pos);
        _look.copy(_pos).add(_tangent);
        v.group.lookAt(_look);
        v.slopePivot.rotation.x = v.currentPitch;
        v.group.scale.setScalar(worldScale);

        // Smooth 6% fade-in / fade-out at open maquete cut borders (zero ping-pong reversal)
        let edgeFade = 1.0;
        if (!route.closed) {
          const fadeIn = THREE.MathUtils.smoothstep(safeU, 0.0, 0.06);
          const fadeOut = 1.0 - THREE.MathUtils.smoothstep(safeU, 0.94, 1.0);
          edgeFade = THREE.MathUtils.clamp(fadeIn * fadeOut, 0, 1);
        }
        v.lastFade = edgeFade;

        v.group.visible = edgeFade > 0.015;
        const needsAlpha = edgeFade < 0.992;
        for (const m of v.fadeMaterials) {
          if (m.transparent !== needsAlpha) {
            m.transparent = needsAlpha;
            m.depthWrite = !needsAlpha;
            m.needsUpdate = true;
          }
          m.opacity = edgeFade;
        }

        const haloAlpha = glow * edgeFade * (isClayMode() ? 0.24 : 0.44);
        v.haloMat.opacity = haloAlpha;
        v.haloMesh.visible = v.group.visible && haloAlpha > 0.015;
      }
    }

    // Initial pose placement & material sync
    applyClayMode(isClayMode());
    const initTrafficCfg = getProjectConfig() || {};
    update(
      0,
      getTrafficLightsFactor(),
      isTrafficEnabled(),
      initTrafficCfg.escalaCarros,
      getScaledEntityCount(initTrafficCfg.quantidadeCarros, 1)
    );
    setNightGlow(getTrafficLightsFactor());

    return {
      group: trafficGroup,
      sourceMode,
      routeCount: routes.length,
      vehicleCount: vehicles.length,
      applyClayMode,
      setNightGlow,
      update,
    };
  }

  // Automatically extract organic curved/multi-component sidewalk axes from MAT_CALCADA (no ROTA_PEDESTRE_ required)
  function extractRoutesFromSidewalks(sidewalkMeshes) {
    return extractOrganicSurfaceRoutes(sidewalkMeshes, {
      role: 'sidewalk',
      name: 'MAT_CALCADA',
      gridSize: 160,
      minLength: 0.40,
      targetStep: 0.24,
      keepMinRatio: 0.14,
      keepMinLen: 0.55,
      allowBranches: true,
    });
  }

  // Extract complete end-to-end organic centerline routes from MAT_CAMINHO reusing its prebuilt pathData grid
  function extractNavRoutesFromPaths(pathMeshes, pathData) {
    if (!pathMeshes || pathMeshes.length === 0 || !pathData?.hasPath) return [];
    return extractOrganicSurfaceRoutes(pathMeshes, {
      existingGrid: pathData,
      role: 'path',
      name: 'MAT_CAMINHO',
      minLength: 0.45,
      targetStep: 0.25,
      keepMinRatio: 0.22,
      keepMinLen: 0.90,
      allowBranches: false,
    });
  }

  const SIDEWALK_CAT_PALETTE = [
    { body: 0x767b82, accent: 0xa2a8b0, patch: 0x52565c }, // silver/slate tabby gray
    { body: 0xc27b42, accent: 0xead8c0, patch: 0x9b5a28 }, // warm ginger caramel
    { body: 0x2b2d30, accent: 0x3b3e43, patch: 0x202225 }, // sleek matte black
    { body: 0xdcd6cc, accent: 0x3e3936, patch: 0xb86e3b }, // spotted calico / malhado
    { body: 0xd4c6b0, accent: 0x5c4b3e, patch: 0x4b3d33 }, // warm cream / siamese
  ];

  const LEASH_COLLAR_PALETTE = [0x9e3b2e, 0x36526d, 0x7c5a3c, 0x4b6b4c];

  function createPedestrianSystem(pedRouteNodes, sidewalkMeshes, pathMeshes, pathRoutes, modelRoot) {
    const routes = [];
    const sourceModes = [];

    // Use ROTA_PEDESTRE_ only as optional explicit override; otherwise auto-extract organic curves from MAT_CALCADA
    if (pedRouteNodes.length > 0) {
      sourceModes.push('ROTA_PEDESTRE_');
      for (const rNode of pedRouteNodes) {
        const extracted = extractCurveFromRouteNode(rNode, sidewalkMeshes);
        if (extracted && extracted.length >= 0.35) {
          const uniformPts = resamplePolylineUniform(extracted.curve.points, extracted.closed, sidewalkMeshes, 0.26);
          const curve = new THREE.CatmullRomCurve3(uniformPts, extracted.closed, 'centripetal', 0.5);
          const len = curve.getLength();
          curve.arcLengthDivisions = Math.max(240, Math.round(len * 45));
          curve.updateArcLengths();
          routes.push({
            ...extracted,
            curve,
            length: len,
            safeHalfWidth: THREE.MathUtils.clamp(extracted.estimatedWidth * 0.28, 0.032, 0.11),
            surfaceMeshes: sidewalkMeshes,
            isAutoSidewalk: true,
            isDirtPath: false,
          });
        }
      }
    } else if (sidewalkMeshes.length > 0) {
      sourceModes.push('MAT_CALCADA');
      routes.push(...extractRoutesFromSidewalks(sidewalkMeshes));
    }

    // Always include MAT_CAMINHO dirt trails as valid walking routes for pedestrians
    if (pathRoutes && pathRoutes.length > 0) {
      sourceModes.push('MAT_CAMINHO');
      routes.push(...pathRoutes);
    }

    if (routes.length === 0) return null;
    const sourceMode = sourceModes.join(' + ');

    const pedGroup = new THREE.Group();
    pedGroup.name = 'ProceduralSidewalkPedestrians';
    modelRoot.add(pedGroup);

    // Build centerline route descriptors (each route supports two continuous flows: dir +1 right, dir -1 left)
    const routeSpecs = routes.map((route) => {
      const safeHW = Math.max(route.safeHalfWidth || 0.02, 0.018);
      const laneOffset =
        safeHW > 0.018
          ? Math.min(safeHW * (route.isDirtPath ? 0.52 : 0.62), route.isDirtPath ? 0.072 : 0.095)
          : 0.0;
      const edgeLaneOffset = Math.min(safeHW * 0.92, 0.145);
      return {
        curve: route.curve,
        closed: Boolean(route.closed),
        length: Math.max(route.length, 0.35),
        safeHalfWidth: safeHW,
        laneOffset,
        edgeLaneOffset,
        surfaceMeshes: route.surfaceMeshes || null,
        isAutoSidewalk: Boolean(route.isAutoSidewalk),
        isDirtPath: Boolean(route.isDirtPath),
        weaveAmp: route.isDirtPath ? Math.min(safeHW * 0.24, 0.032) : 0,
      };
    });

    const sidewalkRouteSpecs = routeSpecs.filter((r) => r.isAutoSidewalk);
    const catRouteSpecs = sidewalkRouteSpecs.length > 0 ? sidewalkRouteSpecs : routeSpecs;

    // Architectural ink-sketch scale figure billboards (feet/wheels/paws anchored strictly at y = 0 via js/scaleFigures.js)
    const MAX_PEDESTRIANS = 30;
    const baseUnitHeight = THREE.MathUtils.clamp(getModelRadius() * 0.042, 0.15, 0.32);
    const pedestrians = [];
    let dogWalkerCount = 0;
    let groupCount = 0;
    let cyclistCount = 0;

    for (let i = 0; i < MAX_PEDESTRIANS; i += 1) {
      let archetype;
      let isCyclist = false;
      let isDogWalker = false;

      if (i % 6 === 1) {
        archetype = scaleFiguresSystem.dogWalkers[dogWalkerCount % scaleFiguresSystem.dogWalkers.length];
        dogWalkerCount += 1;
        isDogWalker = true;
      } else if (i % 6 === 3) {
        archetype = scaleFiguresSystem.groups[groupCount % scaleFiguresSystem.groups.length];
        groupCount += 1;
      } else if (i % 6 === 5) {
        archetype = scaleFiguresSystem.cyclists[cyclistCount % scaleFiguresSystem.cyclists.length];
        cyclistCount += 1;
        isCyclist = true;
      } else {
        archetype = scaleFiguresSystem.pedestrians[i % scaleFiguresSystem.pedestrians.length];
      }

      const figure = scaleFiguresSystem.createFigureInstance(archetype, {
        name: `ScaleFigure_${archetype.id}_${i + 1}`,
        isPedestrian: true,
      });
      pedGroup.add(figure.group);

      // Coherent walking speeds (±10%) prevent clumping; cyclists glide ~1.58x faster
      const speedJitter = 0.90 + seededNoise2D(i * 4.7 + 1.3, 9.1) * 0.20;
      const heightJitter = 0.95 + ((i * 37) % 11) * 0.01;
      const baseSpeed = (isCyclist ? 0.265 : 0.165) * speedJitter;

      pedestrians.push({
        figure,
        group: figure.group,
        isDogWalker,
        isCyclist,
        route: routeSpecs[0],
        dir: i % 2 === 0 ? 1 : -1, // Half flow 0->1 (right side), half flow 1->0 (left side)
        u: 0.5,
        slotJitter: 0.2 + Math.random() * 0.6,
        walkPhase: i * 1.15,
        baseSpeed,
        baseHeight: baseUnitHeight * heightJitter,
        lastSafeU: 0.5,
        lastEdgeFade: 1,
        lastPos: new THREE.Vector3(),
        lastTan: new THREE.Vector3(0, 0, 1),
        lastRight: new THREE.Vector3(-1, 0, 0),
      });
    }

    // Ink-sketched architectural cats roaming along MAT_CALCADA / MAT_CAMINHO margins
    const MAX_SIDEWALK_CATS = catRouteSpecs.length > 0 ? (sidewalkRouteSpecs.length > 0 ? 8 : 4) : 0;
    const sidewalkCats = [];
    for (let c = 0; c < MAX_SIDEWALK_CATS; c += 1) {
      const catArchetype = scaleFiguresSystem.cats[c % scaleFiguresSystem.cats.length];
      const figure = scaleFiguresSystem.createFigureInstance(catArchetype, {
        name: `ScaleCat_${c + 1}`,
        isPedestrian: true,
      });
      pedGroup.add(figure.group);

      const speedJitter = 0.94 + seededNoise2D(c * 6.1 + 3.4, 14.2) * 0.16;
      const isCompanionArchetype = c % 3 === 2;

      sidewalkCats.push({
        figure,
        group: figure.group,
        route: catRouteSpecs[c % catRouteSpecs.length],
        dir: c % 2 === 0 ? 1 : -1,
        u: 0.5,
        slotJitter: 0.22 + seededNoise2D(c * 4.3 + 1.9, 8.8) * 0.56,
        edgeSide: c % 2 === 0 ? 1 : -1,
        walkPhase: c * 2.1,
        baseSpeed: 0.185 * speedJitter,
        baseScale: baseUnitHeight * (0.94 + (c % 3) * 0.08),
        isCompanionArchetype,
        companionPedIndex: -1,
      });
    }

    // Stratified uniform distribution over [0.02, 0.98] across routes (weighted by length) & opposing flows
    let lastStratifiedCount = -1;
    function distributePedestriansStratified(activeCount) {
      lastStratifiedCount = activeCount;
      const totalLen = routeSpecs.reduce((acc, r) => acc + r.length, 0) || 1;

      // Assign active walkers to routes proportionally to route length
      const routeQuotas = routeSpecs.map((r) => Math.floor((r.length / totalLen) * activeCount));
      let assigned = routeQuotas.reduce((a, b) => a + b, 0);
      let rCursor = 0;
      while (assigned < activeCount) {
        routeQuotas[rCursor % routeQuotas.length] += 1;
        assigned += 1;
        rCursor += 1;
      }

      let pedIdx = 0;
      for (let rIdx = 0; rIdx < routeSpecs.length; rIdx += 1) {
        const quota = routeQuotas[rIdx];
        if (quota <= 0) continue;
        const route = routeSpecs[rIdx];

        const fwdList = [];
        const revList = [];
        for (let q = 0; q < quota && pedIdx < activeCount; q += 1) {
          const p = pedestrians[pedIdx];
          p.route = route;
          p.dir = q % 2 === 0 ? 1 : -1;
          if (p.dir > 0) fwdList.push(p);
          else revList.push(p);
          pedIdx += 1;
        }

        for (let k = 0; k < fwdList.length; k += 1) {
          const slot = (k + fwdList[k].slotJitter) / Math.max(fwdList.length, 1);
          fwdList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
        for (let k = 0; k < revList.length; k += 1) {
          const slot = (k + revList[k].slotJitter) / Math.max(revList.length, 1);
          revList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
      }

      // Stratified distribution for ink-sketched cats across MAT_CALCADA / MAT_CAMINHO margins
      if (sidewalkCats.length > 0 && catRouteSpecs.length > 0) {
        const activeCats = THREE.MathUtils.clamp(Math.round(activeCount * 0.28), 2, sidewalkCats.length);
        const swTotalLen = catRouteSpecs.reduce((acc, r) => acc + r.length, 0) || 1;
        const catQuotas = catRouteSpecs.map((r) => Math.floor((r.length / swTotalLen) * activeCats));
        let cAssigned = catQuotas.reduce((a, b) => a + b, 0);
        let swCursor = 0;
        while (cAssigned < activeCats) {
          catQuotas[swCursor % catQuotas.length] += 1;
          cAssigned += 1;
          swCursor += 1;
        }

        // Candidate walkers (excluding dog-walkers & cyclists) for companion cats
        const sidewalkPedCandidates = [];
        for (let pi = 0; pi < activeCount; pi += 1) {
          if (!pedestrians[pi].isDogWalker && !pedestrians[pi].isCyclist) {
            sidewalkPedCandidates.push(pi);
          }
        }

        let catIdx = 0;
        let compCursor = 0;
        for (let rIdx = 0; rIdx < catRouteSpecs.length; rIdx += 1) {
          const quota = catQuotas[rIdx];
          if (quota <= 0) continue;
          const route = catRouteSpecs[rIdx];
          const fwdCats = [];
          const revCats = [];
          for (let q = 0; q < quota && catIdx < activeCats; q += 1) {
            const cat = sidewalkCats[catIdx];
            cat.route = route;
            cat.dir = q % 2 === 0 ? 1 : -1;
            cat.companionPedIndex = -1;
            if (cat.isCompanionArchetype && compCursor < sidewalkPedCandidates.length) {
              cat.companionPedIndex = sidewalkPedCandidates[compCursor];
              compCursor += 1;
            }
            if (cat.dir > 0) fwdCats.push(cat);
            else revCats.push(cat);
            catIdx += 1;
          }
          for (let k = 0; k < fwdCats.length; k += 1) {
            const slot = (k + fwdCats[k].slotJitter) / Math.max(fwdCats.length, 1);
            fwdCats[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
          }
          for (let k = 0; k < revCats.length; k += 1) {
            const slot = (k + revCats[k].slotJitter) / Math.max(revCats.length, 1);
            revCats[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
          }
        }
      }
    }

    const _pos = new THREE.Vector3();
    const _tan = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _catPos = new THREE.Vector3();
    const _catTan = new THREE.Vector3();
    const _catRight = new THREE.Vector3();

    function applyClayMode(clayActive) {
      for (const p of pedestrians) {
        scaleFiguresSystem.applyClayModeToFigure(p.figure, clayActive);
      }
      for (const cat of sidewalkCats) {
        scaleFiguresSystem.applyClayModeToFigure(cat.figure, clayActive);
      }
    }

    function update(dt, enabled, scaleMult, activeCount) {
      pedGroup.visible = Boolean(enabled);
      if (!enabled) return;

      const count = THREE.MathUtils.clamp(Math.round(activeCount || 10), 2, MAX_PEDESTRIANS);
      const scaleFactor = THREE.MathUtils.clamp(Number(scaleMult) || 1.0, 0.25, 3.0);

      if (count !== lastStratifiedCount) {
        distributePedestriansStratified(count);
      }

      for (let i = 0; i < pedestrians.length; i += 1) {
        const p = pedestrians[i];
        if (i >= count) {
          p.group.visible = false;
          continue;
        }

        // Continuous one-way flow per figure (NO ping-pong reversal): wraps cleanly 1->0 or 0->1
        const speedNow = p.baseSpeed * (0.62 + 0.38 * scaleFactor);
        if (dt > 0) {
          const du = (speedNow * dt) / p.route.length;
          if (p.dir > 0) {
            p.u += du;
            if (p.u >= 1.0) p.u -= Math.floor(p.u);
          } else {
            p.u -= du;
            if (p.u <= 0.0) p.u = 1.0 - ((-p.u) % 1.0);
          }
        }

        const safeU = THREE.MathUtils.clamp(p.u, 0.0, 1.0);
        p.route.curve.getPointAt(safeU, _pos);
        p.route.curve.getTangentAt(safeU, _tan);
        if (p.dir < 0) _tan.negate();
        _tan.y = 0; // Keep architectural figures strictly plumb vertical
        if (_tan.lengthSq() < 1e-6) _tan.set(0, 0, 1);
        _tan.normalize();

        // Right-hand side of travel direction: flow 0->1 stays on right, flow 1->0 stays on left
        _right.set(-_tan.z, 0, _tan.x);
        let latShift = p.route.laneOffset;
        if (p.route.isDirtPath && p.route.weaveAmp > 0.002) {
          latShift += Math.sin(safeU * Math.PI * 5 + i * 1.9) * p.route.weaveAmp;
        }
        if (Math.abs(latShift) > 1e-4) {
          _pos.addScaledVector(_right, latShift);
        }

        // Vertical Y-raycast onto MAT_CAMINHO / MAT_CALCADA keeps feet/wheels anchored at y = 0 on slopes
        if (p.route.surfaceMeshes) {
          const liveY = sampleSurfaceY(_pos.x, _pos.z, _pos.y, p.route.surfaceMeshes);
          if (liveY !== null) _pos.y = liveY;
        }

        const worldHeight = p.baseHeight * scaleFactor;
        const strideFreq = (speedNow / Math.max(worldHeight, 0.08)) * (p.isCyclist ? 3.8 : 5.0);
        p.walkPhase += dt * strideFreq;

        // Smooth 6% fade-in / fade-out at open maquete cut borders
        let edgeFade = 1.0;
        if (!p.route.closed) {
          const fadeIn = THREE.MathUtils.smoothstep(safeU, 0.0, 0.06);
          const fadeOut = 1.0 - THREE.MathUtils.smoothstep(safeU, 0.94, 1.0);
          edgeFade = THREE.MathUtils.clamp(fadeIn * fadeOut, 0, 1);
        }

        p.lastSafeU = safeU;
        p.lastEdgeFade = edgeFade;
        p.lastPos.copy(_pos);
        p.lastTan.copy(_tan);
        p.lastRight.copy(_right);

        scaleFiguresSystem.updateFigurePresentation(p.figure, {
          worldPos: _pos,
          travelDir: _tan,
          cameraPos: (getCamera()?.position || _fallbackCameraPos),
          worldHeight,
          walkPhase: p.walkPhase,
          edgeFade,
          isMoving: true,
        });
      }

      // Update ink-sketched architectural cats along MAT_CALCADA / MAT_CAMINHO margins
      if (sidewalkCats.length > 0) {
        const activeCats = THREE.MathUtils.clamp(Math.round(count * 0.28), 1, sidewalkCats.length);
        for (let c = 0; c < sidewalkCats.length; c += 1) {
          const cat = sidewalkCats[c];
          if (c >= activeCats) {
            cat.group.visible = false;
            continue;
          }

          const catWorldScale = cat.baseScale * scaleFactor;
          let edgeFade = 1.0;
          let speedNow = cat.baseSpeed * (0.62 + 0.38 * scaleFactor);
          let activeRoute = cat.route;

          const compPed =
            cat.companionPedIndex >= 0 && cat.companionPedIndex < count
              ? pedestrians[cat.companionPedIndex]
              : null;

          if (compPed && compPed.lastEdgeFade > 0.015) {
            activeRoute = compPed.route;
            speedNow = compPed.baseSpeed * (0.62 + 0.38 * scaleFactor);
            const trailDist = compPed.baseHeight * scaleFactor * 0.36;
            let catU = compPed.lastSafeU - (compPed.dir * trailDist) / activeRoute.length;
            if (activeRoute.closed) {
              catU = ((catU % 1) + 1) % 1;
            } else {
              catU = THREE.MathUtils.clamp(catU, 0.002, 0.998);
            }
            activeRoute.curve.getPointAt(catU, _catPos);
            activeRoute.curve.getTangentAt(catU, _catTan);
            if (compPed.dir < 0) _catTan.negate();
            _catTan.y = 0;
            if (_catTan.lengthSq() < 1e-6) _catTan.copy(compPed.lastTan);
            _catTan.normalize();
            _catRight.set(-_catTan.z, 0, _catTan.x);

            const sideShift = THREE.MathUtils.clamp(
              activeRoute.laneOffset + cat.edgeSide * Math.min(catWorldScale * 0.24, activeRoute.safeHalfWidth * 0.45),
              -activeRoute.safeHalfWidth,
              activeRoute.safeHalfWidth
            );
            _catPos.addScaledVector(_catRight, sideShift);
            edgeFade = compPed.lastEdgeFade;
          } else {
            if (dt > 0) {
              const du = (speedNow * dt) / activeRoute.length;
              if (cat.dir > 0) {
                cat.u += du;
                if (cat.u >= 1.0) cat.u -= Math.floor(cat.u);
              } else {
                cat.u -= du;
                if (cat.u <= 0.0) cat.u = 1.0 - ((-cat.u) % 1.0);
              }
            }
            const safeU = THREE.MathUtils.clamp(cat.u, 0.0, 1.0);
            activeRoute.curve.getPointAt(safeU, _catPos);
            activeRoute.curve.getTangentAt(safeU, _catTan);
            if (cat.dir < 0) _catTan.negate();
            _catTan.y = 0;
            if (_catTan.lengthSq() < 1e-6) _catTan.set(0, 0, 1);
            _catTan.normalize();
            _catRight.set(-_catTan.z, 0, _catTan.x);

            const edgeSway = Math.sin(safeU * Math.PI * 7 + c * 2.1) * Math.min(activeRoute.safeHalfWidth * 0.14, 0.018);
            const latPos = THREE.MathUtils.clamp(
              activeRoute.edgeLaneOffset + edgeSway,
              0,
              activeRoute.safeHalfWidth
            );
            _catPos.addScaledVector(_catRight, latPos);

            if (!activeRoute.closed) {
              const fadeIn = THREE.MathUtils.smoothstep(safeU, 0.0, 0.06);
              const fadeOut = 1.0 - THREE.MathUtils.smoothstep(safeU, 0.94, 1.0);
              edgeFade = THREE.MathUtils.clamp(fadeIn * fadeOut, 0, 1);
            }
          }

          if (activeRoute.surfaceMeshes) {
            const catY = sampleSurfaceY(_catPos.x, _catPos.z, _catPos.y, activeRoute.surfaceMeshes);
            if (catY !== null) _catPos.y = catY;
          }

          const catFreq = (speedNow / Math.max(catWorldScale, 0.05)) * 6.2;
          cat.walkPhase += dt * catFreq;

          scaleFiguresSystem.updateFigurePresentation(cat.figure, {
            worldPos: _catPos,
            travelDir: _catTan,
            cameraPos: (getCamera()?.position || _fallbackCameraPos),
            worldHeight: catWorldScale,
            walkPhase: cat.walkPhase,
            edgeFade,
            isMoving: true,
          });
        }
      }
    }

    applyClayMode(isClayMode());
    const initPedCfg = getProjectConfig() || {};
    update(0, initPedCfg.pedestres, initPedCfg.escalaPedestres, getScaledEntityCount(initPedCfg.quantidadePedestres, 2));

    return {
      group: pedGroup,
      sourceMode,
      routeCount: routes.length,
      maxCount: MAX_PEDESTRIANS,
      dogWalkerCount,
      groupCount,
      cyclistCount,
      catCount: sidewalkCats.length,
      applyClayMode,
      update,
    };
  }

  function createAnimalSystem(pathRoutes, pathMeshes, sidewalkMeshes, pedRouteNodes, modelRoot) {
    const routes = [];
    let sourceMode = 'none';

    // Prioritize natural MAT_CAMINHO dirt trails; fall back to sidewalks/pedestrian routes if no dirt trail exists
    if (pathRoutes && pathRoutes.length > 0) {
      sourceMode = 'MAT_CAMINHO';
      routes.push(...pathRoutes);
    } else if (pedRouteNodes && pedRouteNodes.length > 0) {
      sourceMode = 'ROTA_PEDESTRE_';
      for (const rNode of pedRouteNodes) {
        const extracted = extractCurveFromRouteNode(rNode, sidewalkMeshes);
        if (extracted && extracted.length >= 0.35) {
          const uniformPts = resamplePolylineUniform(extracted.curve.points, extracted.closed, sidewalkMeshes, 0.28);
          const curve = new THREE.CatmullRomCurve3(uniformPts, extracted.closed, 'centripetal', 0.5);
          const len = curve.getLength();
          curve.arcLengthDivisions = Math.max(240, Math.round(len * 45));
          curve.updateArcLengths();
          routes.push({
            ...extracted,
            curve,
            length: len,
            safeHalfWidth: THREE.MathUtils.clamp(extracted.estimatedWidth * 0.2, 0.025, 0.08),
            surfaceMeshes: sidewalkMeshes,
            isDirtPath: false,
          });
        }
      }
    } else if (sidewalkMeshes && sidewalkMeshes.length > 0) {
      sourceMode = 'MAT_CALCADA';
      routes.push(...extractRoutesFromSidewalks(sidewalkMeshes));
    }

    if (routes.length === 0) return null;

    const animalGroup = new THREE.Group();
    animalGroup.name = 'ProceduralTrailAnimals';
    modelRoot.add(animalGroup);

    const routeSpecs = routes.map((route) => {
      const laneOffset = route.safeHalfWidth > 0.018 ? Math.min(route.safeHalfWidth * 0.46, 0.062) : 0.0;
      return {
        curve: route.curve,
        closed: Boolean(route.closed),
        length: Math.max(route.length, 0.35),
        laneOffset,
        surfaceMeshes: route.surfaceMeshes || null,
        weaveAmp: Math.min(route.safeHalfWidth * 0.28, 0.036),
        isDirtPath: Boolean(route.isDirtPath),
      };
    });

    // Reusable lightweight low-poly animal part geometries (disposed cleanly by disposeObject3D)
    // Unit scale = ~1.0m shoulder/head reference, paws/hooves anchored strictly at local y = 0.000
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    const MAX_ANIMALS = 12;
    const humanUnitHeight = THREE.MathUtils.clamp(getModelRadius() * 0.042, 0.15, 0.32);
    const animals = [];

    // On dirt trails mix dogs, foxes and discrete deer; on urban sidewalks keep medium dogs
    const trailSpeciesOrder = ['dog', 'fox', 'dog', 'deer', 'dog', 'fox', 'deer', 'dog', 'fox', 'dog', 'deer', 'dog'];
    const hasDirtTrail = routeSpecs.some((r) => r.isDirtPath);

    for (let i = 0; i < MAX_ANIMALS; i += 1) {
      const species = hasDirtTrail ? trailSpeciesOrder[i % trailSpeciesOrder.length] : 'dog';

      let primaryHex;
      let accentHex;
      let legHex;
      let speciesHeightRatio; // relative to human unit height (1.72m)
      let dims;

      if (species === 'fox') {
        primaryHex = 0xb5653b; // muted architectural russet
        accentHex = 0xdfd5c5;  // warm cream chest & tail tip
        legHex = 0x3b3532;     // dark paws
        speciesHeightRatio = 0.34;
        dims = {
          legH: 0.38, legW: 0.075, bodyW: 0.24, bodyH: 0.24, bodyL: 0.72,
          neckH: 0.20, headW: 0.19, headH: 0.17, headL: 0.28,
          tailW: 0.13, tailH: 0.13, tailL: 0.44, tailPitch: -0.32,
          earH: 0.11, hasAntlers: false,
        };
      } else if (species === 'deer') {
        primaryHex = 0x9b7c5d; // warm fawn taupe
        accentHex = 0xd2c7b7;  // soft pale belly/rump
        legHex = 0x4a423b;     // dark hooves
        speciesHeightRatio = 0.72;
        dims = {
          legH: 0.56, legW: 0.062, bodyW: 0.25, bodyH: 0.27, bodyL: 0.76,
          neckH: 0.34, headW: 0.15, headH: 0.15, headL: 0.25,
          tailW: 0.08, tailH: 0.09, tailL: 0.14, tailPitch: -0.5,
          earH: 0.11, hasAntlers: i % 2 === 1,
        };
      } else {
        const coat = ANIMAL_DOG_COATS[i % ANIMAL_DOG_COATS.length];
        primaryHex = coat.body;
        accentHex = coat.accent;
        legHex = coat.leg;
        speciesHeightRatio = 0.42;
        dims = {
          legH: 0.42, legW: 0.082, bodyW: 0.26, bodyH: 0.26, bodyL: 0.70,
          neckH: 0.22, headW: 0.20, headH: 0.19, headL: 0.27,
          tailW: 0.075, tailH: 0.075, tailL: 0.28, tailPitch: 0.58,
          earH: 0.095, hasAntlers: false,
        };
      }

      const bodyMat = new THREE.MeshStandardMaterial({
        color: primaryHex,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.25,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.25,
      });
      const legMat = new THREE.MeshStandardMaterial({
        color: legHex,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.22,
      });

      const rootGroup = new THREE.Group();
      rootGroup.name = `Animal_${species}_${i + 1}`;

      // Pitch pivot sits at y = 0 so terrain slope tilting keeps paws planted on the trail
      const slopePivot = new THREE.Group();
      rootGroup.add(slopePivot);

      const markAnimMesh = (mesh) => {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.isAnimal = true;
        mesh.userData.originalMaterial = mesh.material;
        return mesh;
      };

      const torsoY = dims.legH + dims.bodyH * 0.45;
      const torsoMesh = markAnimMesh(new THREE.Mesh(boxGeo, bodyMat));
      torsoMesh.scale.set(dims.bodyW, dims.bodyH, dims.bodyL);
      torsoMesh.position.set(0, torsoY, 0);
      slopePivot.add(torsoMesh);

      // Subtle light chest/belly underside for architectural form contrast
      const chestMesh = markAnimMesh(new THREE.Mesh(boxGeo, accentMat));
      chestMesh.scale.set(dims.bodyW * 0.82, dims.bodyH * 0.34, dims.bodyL * 0.58);
      chestMesh.position.set(0, dims.legH + dims.bodyH * 0.14, dims.bodyL * 0.14);
      slopePivot.add(chestMesh);

      // Head & neck pivot (for curious look-around & grazing nod during natural pauses)
      const headPivot = new THREE.Group();
      headPivot.position.set(0, torsoY + dims.bodyH * 0.22, dims.bodyL * 0.42);
      slopePivot.add(headPivot);

      const neckMesh = markAnimMesh(new THREE.Mesh(boxGeo, bodyMat));
      neckMesh.scale.set(dims.bodyW * 0.55, dims.neckH, dims.bodyW * 0.58);
      neckMesh.position.set(0, dims.neckH * 0.42, 0.04);
      neckMesh.rotation.x = 0.24;
      headPivot.add(neckMesh);

      const headMesh = markAnimMesh(new THREE.Mesh(boxGeo, bodyMat));
      headMesh.scale.set(dims.headW, dims.headH, dims.headL);
      headMesh.position.set(0, dims.neckH * 0.88, 0.11);
      headPivot.add(headMesh);

      // Snout / muzzle
      const snoutMesh = markAnimMesh(new THREE.Mesh(boxGeo, species === 'fox' ? accentMat : bodyMat));
      snoutMesh.scale.set(dims.headW * 0.54, dims.headH * 0.52, dims.headL * 0.52);
      snoutMesh.position.set(0, dims.neckH * 0.82, 0.11 + dims.headL * 0.58);
      headPivot.add(snoutMesh);

      // Ears
      for (const sx of [-1, 1]) {
        const ear = markAnimMesh(new THREE.Mesh(boxGeo, species === 'fox' ? legMat : bodyMat));
        ear.scale.set(0.055, dims.earH, 0.055);
        ear.position.set(sx * dims.headW * 0.36, dims.neckH * 0.88 + dims.headH * 0.55, 0.07);
        ear.rotation.z = -sx * 0.18;
        headPivot.add(ear);

        if (dims.hasAntlers) {
          const antler = markAnimMesh(new THREE.Mesh(boxGeo, accentMat));
          antler.scale.set(0.028, 0.18, 0.028);
          antler.position.set(sx * 0.055, dims.neckH * 0.88 + dims.headH * 0.82, 0.08);
          antler.rotation.z = -sx * 0.36;
          antler.rotation.x = -0.18;
          headPivot.add(antler);
        }
      }

      // Tail pivot (wags gently on dogs, trails smoothly on foxes)
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, torsoY + dims.bodyH * 0.24, -dims.bodyL * 0.48);
      tailPivot.rotation.x = dims.tailPitch;
      slopePivot.add(tailPivot);

      const tailMesh = markAnimMesh(new THREE.Mesh(boxGeo, bodyMat));
      tailMesh.scale.set(dims.tailW, dims.tailH, dims.tailL);
      tailMesh.position.set(0, 0, -dims.tailL * 0.45);
      tailPivot.add(tailMesh);

      if (species === 'fox') {
        const tailTip = markAnimMesh(new THREE.Mesh(boxGeo, accentMat));
        tailTip.scale.set(dims.tailW * 0.92, dims.tailH * 0.92, dims.tailL * 0.38);
        tailTip.position.set(0, 0, -dims.tailL * 0.92);
        tailPivot.add(tailTip);
      }

      // 4 articulated legs whose paws/hooves touch strictly y = 0.000
      const makeLeg = (lx, lz) => {
        const pivot = new THREE.Group();
        pivot.position.set(lx, dims.legH, lz);
        const legMesh = markAnimMesh(new THREE.Mesh(boxGeo, legMat));
        legMesh.scale.set(dims.legW, dims.legH, dims.legW * 1.05);
        legMesh.position.set(0, -dims.legH * 0.5, 0); // bottom strictly at y = 0.000
        pivot.add(legMesh);
        slopePivot.add(pivot);
        return pivot;
      };

      const legOffsetX = dims.bodyW * 0.36;
      const legOffsetZ = dims.bodyL * 0.34;
      const flLeg = makeLeg(-legOffsetX, legOffsetZ);
      const frLeg = makeLeg(legOffsetX, legOffsetZ);
      const blLeg = makeLeg(-legOffsetX, -legOffsetZ);
      const brLeg = makeLeg(legOffsetX, -legOffsetZ);

      animalGroup.add(rootGroup);

      // Coherent speeds within ±10% prevent animals from bunching into clumps along the same flow
      const speedJitter = 0.90 + seededNoise2D(i * 6.3 + 2.7, 14.9) * 0.20;
      const speedBase = 0.175 * speedJitter;

      animals.push({
        group: rootGroup,
        slopePivot,
        headPivot,
        tailPivot,
        flLeg,
        frLeg,
        blLeg,
        brLeg,
        species,
        route: routeSpecs[0],
        dir: i % 2 === 0 ? 1 : -1, // Half flow 0->1 (right), half flow 1->0 (left)
        u: 0.5,
        slotJitter: 0.2 + Math.random() * 0.6,
        walkPhase: i * 1.4,
        baseSpeed: speedBase,
        baseScale: humanUnitHeight * speciesHeightRatio * (0.94 + (i % 5) * 0.03),
        currentPitch: 0,
        pauseState: 'walk', // 'walk' | 'pause'
        stateTimer: 11.0 + (i * 3.1) % 9.5,
        pauseElapsed: 0,
        primaryHex,
        accentHex,
        legHex,
        bodyMat,
        accentMat,
        legMat,
        fadeMaterials: [bodyMat, accentMat, legMat],
      });
    }

    // Stratified uniform distribution over [0.02, 0.98] across routes & opposing flows
    let lastStratifiedAnimalCount = -1;
    function distributeAnimalsStratified(activeCount) {
      lastStratifiedAnimalCount = activeCount;
      const totalLen = routeSpecs.reduce((acc, r) => acc + r.length, 0) || 1;

      const routeQuotas = routeSpecs.map((r) => Math.floor((r.length / totalLen) * activeCount));
      let assigned = routeQuotas.reduce((a, b) => a + b, 0);
      let rCursor = 0;
      while (assigned < activeCount) {
        routeQuotas[rCursor % routeQuotas.length] += 1;
        assigned += 1;
        rCursor += 1;
      }

      let aIdx = 0;
      for (let rIdx = 0; rIdx < routeSpecs.length; rIdx += 1) {
        const quota = routeQuotas[rIdx];
        if (quota <= 0) continue;
        const route = routeSpecs[rIdx];

        const fwdList = [];
        const revList = [];
        for (let q = 0; q < quota && aIdx < activeCount; q += 1) {
          const a = animals[aIdx];
          a.route = route;
          a.dir = q % 2 === 0 ? 1 : -1;
          a.pauseState = 'walk';
          if (a.dir > 0) fwdList.push(a);
          else revList.push(a);
          aIdx += 1;
        }

        for (let k = 0; k < fwdList.length; k += 1) {
          const slot = (k + fwdList[k].slotJitter) / Math.max(fwdList.length, 1);
          fwdList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
        for (let k = 0; k < revList.length; k += 1) {
          const slot = (k + revList[k].slotJitter) / Math.max(revList.length, 1);
          revList[k].u = THREE.MathUtils.lerp(0.02, 0.98, THREE.MathUtils.clamp(slot, 0, 1));
        }
      }
    }

    const _pos = new THREE.Vector3();
    const _tan = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _look = new THREE.Vector3();

    function applyClayMode(clayActive) {
      for (const a of animals) {
        if (clayActive) {
          // Match whiteScaleMaterial (#c9c6bf) while preserving per-animal fade opacity
          for (const m of a.fadeMaterials) {
            m.color.setHex(0xc9c6bf);
            m.roughness = 0.76;
            m.metalness = 0.02;
            m.envMapIntensity = 0.25;
          }
        } else {
          a.bodyMat.color.setHex(a.primaryHex);
          a.bodyMat.roughness = 0.86;
          a.bodyMat.envMapIntensity = 0.25;
          a.accentMat.color.setHex(a.accentHex);
          a.accentMat.roughness = 0.86;
          a.accentMat.envMapIntensity = 0.25;
          a.legMat.color.setHex(a.legHex);
          a.legMat.roughness = 0.88;
          a.legMat.envMapIntensity = 0.22;
        }
      }
    }

    function update(dt, enabled, scaleMult = 1.0, activeCount = 4) {
      animalGroup.visible = Boolean(enabled);
      if (!enabled) return;

      const count = THREE.MathUtils.clamp(Math.round(activeCount ?? 4), 1, MAX_ANIMALS);
      const scaleFactor = THREE.MathUtils.clamp(Number(scaleMult) || 1.0, 0.25, 3.0);

      if (count !== lastStratifiedAnimalCount) {
        distributeAnimalsStratified(count);
      }

      for (let i = 0; i < animals.length; i += 1) {
        const a = animals[i];
        if (i >= count) {
          a.group.visible = false;
          continue;
        }

        // Brief occasional natural pauses (only well inside the trail and when not blocking another same-flow animal)
        if (dt > 0) {
          a.stateTimer -= dt;
          if (a.pauseState === 'walk' && a.stateTimer <= 0 && a.u > 0.14 && a.u < 0.86) {
            a.pauseState = 'pause';
            a.pauseElapsed = 0;
            a.stateTimer = 1.1 + ((i * 1.17 + a.u * 7) % 1.1);
          } else if (a.pauseState === 'pause') {
            a.pauseElapsed += dt;
            if (a.stateTimer <= 0) {
              a.pauseState = 'walk';
              a.stateTimer = 13.0 + ((i * 2.43 + a.u * 11) % 9.0);
            }
          }
        }

        // Continuous one-way flow per animal (NO ping-pong reversal): wraps cleanly 1->0 or 0->1
        const isWalking = a.pauseState === 'walk';
        const speedNow = isWalking ? a.baseSpeed * (0.62 + 0.38 * scaleFactor) : 0;
        if (speedNow > 0 && dt > 0) {
          const du = (speedNow * dt) / a.route.length;
          if (a.dir > 0) {
            a.u += du;
            if (a.u >= 1.0) a.u -= Math.floor(a.u);
          } else {
            a.u -= du;
            if (a.u <= 0.0) a.u = 1.0 - ((-a.u) % 1.0);
          }
        }

        const safeU = THREE.MathUtils.clamp(a.u, 0.0, 1.0);
        a.route.curve.getPointAt(safeU, _pos);
        a.route.curve.getTangentAt(safeU, _tan);
        if (a.dir < 0) _tan.negate();
        _tan.y = 0;
        if (_tan.lengthSq() < 1e-6) _tan.set(0, 0, 1);
        _tan.normalize();

        // Right-hand side of travel direction + gentle organic trail weave
        _right.set(-_tan.z, 0, _tan.x);
        let latShift = a.route.laneOffset;
        if (a.route.weaveAmp > 0.002) {
          latShift += Math.sin(safeU * Math.PI * 6 + i * 2.3) * a.route.weaveAmp;
        }
        if (Math.abs(latShift) > 1e-4) {
          _pos.addScaledVector(_right, latShift);
        }

        // Live vertical Y-raycast onto MAT_CAMINHO / surface + subtle terrain slope pitch (paws at y = 0)
        let targetPitch = 0;
        if (a.route.surfaceMeshes) {
          const groundY = sampleSurfaceY(_pos.x, _pos.z, _pos.y, a.route.surfaceMeshes);
          if (groundY !== null) {
            _pos.y = groundY;
            const probeStep = Math.max(0.08, a.baseScale * scaleFactor * 0.55);
            const fwdY = sampleSurfaceY(
              _pos.x + _tan.x * probeStep,
              _pos.z + _tan.z * probeStep,
              groundY,
              a.route.surfaceMeshes
            );
            if (fwdY !== null) {
              targetPitch = THREE.MathUtils.clamp(-Math.atan2(fwdY - groundY, probeStep), -0.42, 0.42);
            }
          }
        }

        a.currentPitch = dt > 0 ? THREE.MathUtils.lerp(a.currentPitch, targetPitch, Math.min(1, dt * 8)) : targetPitch;

        a.group.position.copy(_pos);
        _look.copy(_pos).add(_tan);
        a.group.lookAt(_look);
        a.slopePivot.rotation.x = a.currentPitch;

        const worldScale = a.baseScale * scaleFactor;
        a.group.scale.setScalar(worldScale);

        // Gait animation & natural idle look-around / graze during pauses
        if (isWalking) {
          const strideFreq = (speedNow / Math.max(worldScale, 0.06)) * 3.8;
          a.walkPhase += dt * strideFreq;
          const swing = Math.sin(a.walkPhase);
          const legAmp = a.species === 'deer' ? 0.34 : 0.44;
          // Diagonal quadruped trot/walk (FL+BR paired, FR+BL paired)
          a.flLeg.rotation.x = swing * legAmp;
          a.brLeg.rotation.x = swing * legAmp;
          a.frLeg.rotation.x = -swing * legAmp;
          a.blLeg.rotation.x = -swing * legAmp;
          a.slopePivot.position.y = Math.abs(swing) * 0.018;

          a.headPivot.rotation.y = THREE.MathUtils.lerp(a.headPivot.rotation.y, 0, Math.min(1, dt * 6));
          a.headPivot.rotation.x = THREE.MathUtils.lerp(a.headPivot.rotation.x, 0, Math.min(1, dt * 6));

          if (a.species === 'dog') {
            a.tailPivot.rotation.y = Math.sin(a.walkPhase * 1.9) * 0.36;
          } else {
            a.tailPivot.rotation.y = Math.sin(a.walkPhase * 0.9) * 0.12;
          }
        } else {
          const ease = Math.min(1, dt * 7);
          a.flLeg.rotation.x = THREE.MathUtils.lerp(a.flLeg.rotation.x, 0, ease);
          a.frLeg.rotation.x = THREE.MathUtils.lerp(a.frLeg.rotation.x, 0, ease);
          a.blLeg.rotation.x = THREE.MathUtils.lerp(a.blLeg.rotation.x, 0, ease);
          a.brLeg.rotation.x = THREE.MathUtils.lerp(a.brLeg.rotation.x, 0, ease);
          a.slopePivot.position.y = THREE.MathUtils.lerp(a.slopePivot.position.y, 0, ease);

          // Curious head turn (fox/dog) or gentle grazing dip (deer)
          const lookTurn = Math.sin(a.pauseElapsed * 2.1 + i) * 0.36;
          const grazeDip = a.species === 'deer' ? 0.38 * Math.sin(Math.min(1, a.pauseElapsed * 0.85) * Math.PI) : 0.08;
          a.headPivot.rotation.y = THREE.MathUtils.lerp(a.headPivot.rotation.y, lookTurn, ease);
          a.headPivot.rotation.x = THREE.MathUtils.lerp(a.headPivot.rotation.x, grazeDip, ease);
          if (a.species === 'dog') {
            a.tailPivot.rotation.y = Math.sin(a.pauseElapsed * 7.5) * 0.42;
          }
        }

        // Smooth 6% fade-in / fade-out at open maquete cut borders
        let edgeFade = 1.0;
        if (!a.route.closed) {
          const fadeIn = THREE.MathUtils.smoothstep(safeU, 0.0, 0.06);
          const fadeOut = 1.0 - THREE.MathUtils.smoothstep(safeU, 0.94, 1.0);
          edgeFade = THREE.MathUtils.clamp(fadeIn * fadeOut, 0, 1);
        }

        a.group.visible = edgeFade > 0.015;
        const needsAlpha = edgeFade < 0.992;
        for (const m of a.fadeMaterials) {
          if (m.transparent !== needsAlpha) {
            m.transparent = needsAlpha;
            m.depthWrite = !needsAlpha;
            m.needsUpdate = true;
          }
          m.opacity = edgeFade;
        }
      }
    }

    applyClayMode(isClayMode());
    const initAnimCfg = getProjectConfig() || {};
    update(0, initAnimCfg.animais, initAnimCfg.escalaAnimais, getScaledEntityCount(initAnimCfg.quantidadeAnimais, 1));

    return {
      group: animalGroup,
      sourceMode,
      routeCount: routes.length,
      maxCount: MAX_ANIMALS,
      applyClayMode,
      update,
    };
  }

  function buildForModel({
    routeNodes = [],
    asphaltMeshes = [],
    pedRouteNodes = [],
    sidewalkMeshes = [],
    pathPreMeshes = [],
    pathData = null,
    parkGrassMeshes = [],
    hydrology = null,
    waterBankData = null,
    treeSoilData = null,
    modelRoot = null,
  } = {}) {
    onModelDisposed();
    if (!modelRoot) {
      return { trafficSystem: null, pedestrianSystem: null, parkSystem: null, animalSystem: null };
    }

    // 1. Lightweight stylized urban traffic on ROTA_CARRO_ or auto-detected MAT_ASFALTO lanes
    trafficSystem = createTrafficSystem(routeNodes, asphaltMeshes, modelRoot);

    // 2. Organic curved/branching navigation routes from MAT_CAMINHO & pedestrians
    const pathNavRoutes = pathData?.hasPath ? extractNavRoutesFromPaths(pathPreMeshes, pathData) : [];
    pedestrianSystem = createPedestrianSystem(pedRouteNodes, sidewalkMeshes, pathPreMeshes, pathNavRoutes, modelRoot);

    // 3. Optional park leisure ink-sketch figures strictly on MAT_GRAMA_PARQUE (never on standard MAT_GRAMA)
    const hardscapeBoxes = [...asphaltMeshes, ...sidewalkMeshes].map((m) => new THREE.Box3().setFromObject(m));
    const parkUnitHeight = THREE.MathUtils.clamp(getModelRadius() * 0.042, 0.15, 0.32);
    parkSystem =
      parkGrassMeshes.length > 0 && scaleFiguresSystem
        ? scaleFiguresSystem.createParkLeisureSystem({
            parkGrassMeshes,
            hydrology,
            waterBankData,
            pathData,
            treeSoilData,
            hardscapeBoxes,
            modelRoot,
            baseUnitHeight: parkUnitHeight,
            getCamera,
            onClearZonesChanged: (zones) => {
              if (onParkClearZonesChanged) onParkClearZonesChanged(zones);
            },
          })
        : null;

    if (parkSystem) {
      const cfg = getProjectConfig() || {};
      parkSystem.applyClayMode(isClayMode());
      parkSystem.update(
        0,
        cfg.pessoasParque,
        cfg.escalaPedestres,
        getScaledEntityCount(cfg.quantidadeParque, 4)
      );
    }

    // 4. Trail & sidewalk stylized animals
    animalSystem = createAnimalSystem(pathNavRoutes, pathPreMeshes, sidewalkMeshes, pedRouteNodes, modelRoot);

    return { trafficSystem, pedestrianSystem, parkSystem, animalSystem };
  }

  function updateTraffic(dt, { cfg = null, trafficEnabled = null, trafficLightsFactor = null } = {}) {
    if (!trafficSystem) return;
    const activeCfg = cfg || getProjectConfig() || {};
    const enabled = trafficEnabled !== null ? Boolean(trafficEnabled) : isTrafficEnabled();
    const glow = trafficLightsFactor !== null ? trafficLightsFactor : getTrafficLightsFactor();
    trafficSystem.update(
      dt,
      glow,
      enabled,
      activeCfg.escalaCarros,
      getScaledEntityCount(activeCfg.quantidadeCarros, 1)
    );
  }

  function updatePedestrians(dt, { cfg = null } = {}) {
    if (!pedestrianSystem) return;
    const activeCfg = cfg || getProjectConfig() || {};
    pedestrianSystem.update(
      dt,
      activeCfg.pedestres,
      activeCfg.escalaPedestres,
      getScaledEntityCount(activeCfg.quantidadePedestres, 2)
    );
  }

  function updatePark(dt, { cfg = null } = {}) {
    if (!parkSystem) {
      if (onParkClearZonesChanged) onParkClearZonesChanged([]);
      return;
    }
    const activeCfg = cfg || getProjectConfig() || {};
    parkSystem.update(
      dt,
      activeCfg.pessoasParque,
      activeCfg.escalaPedestres,
      getScaledEntityCount(activeCfg.quantidadeParque, 4)
    );
  }

  function updateAnimals(dt, { cfg = null } = {}) {
    if (!animalSystem) return;
    const activeCfg = cfg || getProjectConfig() || {};
    animalSystem.update(
      dt,
      activeCfg.animais,
      activeCfg.escalaAnimais,
      getScaledEntityCount(activeCfg.quantidadeAnimais, 1)
    );
  }

  function update(dt, options = {}) {
    updateTraffic(dt, options);
    updatePedestrians(dt, options);
    if (parkSystem) {
      updatePark(dt, options);
    }
    updateAnimals(dt, options);
  }

  function refreshNow(options = {}) {
    updateTraffic(0, options);
    updatePedestrians(0, options);
    updatePark(0, options);
    updateAnimals(0, options);
  }

  function setTrafficVisible(visible) {
    if (trafficSystem) {
      trafficSystem.group.visible = Boolean(visible);
    }
  }

  function setNightGlow(lightsFactor) {
    if (trafficSystem) {
      trafficSystem.setNightGlow(lightsFactor);
    }
  }

  function applyClayMode(clayActive, trafficLightsFactor = null) {
    const active = Boolean(clayActive);
    const glow = trafficLightsFactor !== null ? trafficLightsFactor : getTrafficLightsFactor();
    if (trafficSystem) {
      trafficSystem.applyClayMode(active);
      trafficSystem.setNightGlow(glow);
    }
    if (pedestrianSystem) {
      pedestrianSystem.applyClayMode(active);
    }
    if (parkSystem) {
      parkSystem.applyClayMode(active);
    }
    if (animalSystem) {
      animalSystem.applyClayMode(active);
    }
  }

  function disposeUrbanGroup(group) {
    if (!group) return;
    if (group.parent) {
      group.parent.remove(group);
    }

    const disposedGeometries = new Set();
    const disposedMaterials = new Set();

    const disposeMat = (mat) => {
      if (!mat || disposedMaterials.has(mat)) return;
      if (isSharedMaterial && isSharedMaterial(mat)) return;
      disposedMaterials.add(mat);
      if (typeof mat.dispose === 'function') {
        mat.dispose();
      }
    };

    group.traverse((child) => {
      if (!child.isMesh && !child.isPoints && !child.isSprite && !child.isLine) return;

      if (!child.isSprite && child.geometry && !disposedGeometries.has(child.geometry)) {
        disposedGeometries.add(child.geometry);
        if (typeof child.geometry.dispose === 'function') {
          child.geometry.dispose();
        }
      }

      const original = child.userData?.originalMaterial;
      if (original) {
        const origList = Array.isArray(original) ? original : [original];
        for (let i = 0; i < origList.length; i += 1) disposeMat(origList[i]);
      }

      if (child.material) {
        const currList = Array.isArray(child.material) ? child.material : [child.material];
        for (let i = 0; i < currList.length; i += 1) disposeMat(currList[i]);
      }

      if (child.userData?.clayMaterial) {
        disposeMat(child.userData.clayMaterial);
      }
    });
  }

  function onModelDisposed() {
    disposeUrbanGroup(trafficSystem?.group);
    disposeUrbanGroup(pedestrianSystem?.group);
    disposeUrbanGroup(parkSystem?.group);
    disposeUrbanGroup(animalSystem?.group);

    const hadPark = Boolean(parkSystem);
    trafficSystem = null;
    pedestrianSystem = null;
    parkSystem = null;
    animalSystem = null;

    if (hadPark && onParkClearZonesChanged) {
      onParkClearZonesChanged([]);
    }
  }

  function dispose() {
    onModelDisposed();
    if (headlightHaloTexture && !registerSharedTexture) {
      headlightHaloTexture.dispose();
    }
  }

  return {
    extractNavRoutesFromPaths,
    buildForModel,
    update,
    refreshNow,
    updateTraffic,
    updatePedestrians,
    updatePark,
    updateAnimals,
    setTrafficVisible,
    setNightGlow,
    applyClayMode,
    onModelDisposed,
    dispose,
    getSystems: () => ({
      trafficSystem,
      pedestrianSystem,
      parkSystem,
      animalSystem,
    }),
  };
}