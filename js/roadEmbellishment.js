// ============================================================================
// Procedural Road Embellishment System (js/roadEmbellishment.js)
// ES Module nativo — detecção viária (MAT_ASFALTO, MAT_CALCADA, MAT_CANTEIRO),
// meio-fio consolidado por arestas de borda livre e faixas de pedestres nas
// esquinas via raycast horizontal/vertical.
// ============================================================================

import * as THREE from 'three';
import { extractFreeBoundaryEdges, chainBoundaryEdges } from './roadBoundary.js';
import { createCrosswalksInstancedMesh } from './roadCrosswalks.js';
import {
  PROMENADE_CURB_WIDTH_M,
  PROMENADE_CURB_HEIGHT_M,
  RAIN_GARDEN_BORDER_HEIGHT_M,
  PROMENADE_CURB_COLOR,
  RAIN_GARDEN_WIDTH_PCT_MIN,
  RAIN_GARDEN_WIDTH_PCT_MAX,
  DEFAULT_RAIN_GARDEN_WIDTH_PCT,
  createFlushBorderMesh,
  analyzePromenadeMedialField,
  buildAutoRainGardenGeometry,
} from './rainGardenPromenade.js';

import {
  FENCE_SETBACK_MIN,
  FENCE_SETBACK_MAX,
  DEFAULT_FENCE_SETBACK,
  FENCE_HEIGHT_MIN,
  FENCE_HEIGHT_MAX,
  DEFAULT_FENCE_HEIGHT,
  buildLotFenceGroup,
  disposeLotFenceGroup,
} from './lotFence.js';

export {
  RAIN_GARDEN_WIDTH_PCT_MIN,
  RAIN_GARDEN_WIDTH_PCT_MAX,
  DEFAULT_RAIN_GARDEN_WIDTH_PCT,
  FENCE_SETBACK_MIN,
  FENCE_SETBACK_MAX,
  DEFAULT_FENCE_SETBACK,
  FENCE_HEIGHT_MIN,
  FENCE_HEIGHT_MAX,
  DEFAULT_FENCE_HEIGHT,
};

export const CURB_HEIGHT_MIN = 0.08;
export const CURB_HEIGHT_MAX = 0.25;
export const DEFAULT_CURB_HEIGHT = 0.15;
export const CURB_WIDTH_M = 0.15;

export const DEFAULT_ROAD_EMBELLISHMENT_CONFIG = Object.freeze({
  meioFioAtivo: true,
  alturaMeioFio: DEFAULT_CURB_HEIGHT,
  faixasPedestres: true,
  ignorarCulDeSac: true,
  canteiroVivo: true,
  jardimChuvaPasseio: true,
  larguraJardimPasseio: DEFAULT_RAIN_GARDEN_WIDTH_PCT,
  gradilAtivo: true,
  recuoGradil: DEFAULT_FENCE_SETBACK,
  alturaGradil: DEFAULT_FENCE_HEIGHT,
  portaoGradil: true,
});

export function normalizeRoadEmbellishmentConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedH = Number(src.alturaMeioFio);
  const alturaMeioFio = Number.isFinite(parsedH)
    ? THREE.MathUtils.clamp(Math.round(parsedH * 100) / 100, CURB_HEIGHT_MIN, CURB_HEIGHT_MAX)
    : DEFAULT_CURB_HEIGHT;
  const parsedRgW = Number(src.larguraJardimPasseio);
  const larguraJardimPasseio = Number.isFinite(parsedRgW)
    ? THREE.MathUtils.clamp(Math.round(parsedRgW), RAIN_GARDEN_WIDTH_PCT_MIN, RAIN_GARDEN_WIDTH_PCT_MAX)
    : DEFAULT_RAIN_GARDEN_WIDTH_PCT;
  const parsedSetback = Number(src.recuoGradil);
  const recuoGradil = Number.isFinite(parsedSetback)
    ? THREE.MathUtils.clamp(Math.round(parsedSetback * 100) / 100, FENCE_SETBACK_MIN, FENCE_SETBACK_MAX)
    : DEFAULT_FENCE_SETBACK;
  const parsedFenceH = Number(src.alturaGradil);
  const alturaGradil = Number.isFinite(parsedFenceH)
    ? THREE.MathUtils.clamp(Math.round(parsedFenceH * 100) / 100, FENCE_HEIGHT_MIN, FENCE_HEIGHT_MAX)
    : DEFAULT_FENCE_HEIGHT;
  return {
    meioFioAtivo: src.meioFioAtivo !== undefined ? Boolean(src.meioFioAtivo) : true,
    alturaMeioFio,
    faixasPedestres: src.faixasPedestres !== undefined ? Boolean(src.faixasPedestres) : true,
    ignorarCulDeSac: src.ignorarCulDeSac !== undefined ? Boolean(src.ignorarCulDeSac) : true,
    canteiroVivo: src.canteiroVivo !== undefined ? Boolean(src.canteiroVivo) : true,
    jardimChuvaPasseio: src.jardimChuvaPasseio !== undefined ? Boolean(src.jardimChuvaPasseio) : true,
    larguraJardimPasseio,
    gradilAtivo: src.gradilAtivo !== undefined ? Boolean(src.gradilAtivo) : true,
    recuoGradil,
    alturaGradil,
    portaoGradil: src.portaoGradil !== undefined ? Boolean(src.portaoGradil) : true,
  };
}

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

/**
 * Detect road-related semantic meshes (MAT_ASFALTO, MAT_CALCADA, MAT_CANTEIRO)
 * case-insensitively on a loaded GLB hierarchy.
 */
export function collectRoadMeshes(root) {
  const asphaltMeshes = [];
  const sidewalkMeshes = [];
  const medianMeshes = [];
  const promenadeMeshes = [];
  const rainGardenMeshes = [];
  const lotFenceMeshes = [];
  if (!root) {
    return { asphaltMeshes, sidewalkMeshes, medianMeshes, promenadeMeshes, rainGardenMeshes, lotFenceMeshes };
  }

  root.traverse((node) => {
    if (!node.isMesh || !node.visible) return;
    const rawMat = node.userData?.originalMaterial ?? node.material;
    const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
    const names = mats.map((m) => m?.name || '').filter(Boolean);
    const semantic = node.userData?.semanticTag || '';

    if (semantic === 'MAT_ASFALTO_LOCAL' || names.some((n) => matchesTagCI(n, 'MAT_ASFALTO_LOCAL'))) {
      node.userData.isLocalAsphalt = true;
      asphaltMeshes.push(node);
    } else if (semantic === 'MAT_ASFALTO' || names.some((n) => matchesTagCI(n, 'MAT_ASFALTO'))) {
      asphaltMeshes.push(node);
    } else if (semantic === 'MAT_PASSEIO_URBANO' || names.some((n) => matchesTagCI(n, 'MAT_PASSEIO_URBANO'))) {
      promenadeMeshes.push(node);
    } else if (semantic === 'MAT_JARDIM_CHUVA' || names.some((n) => matchesTagCI(n, 'MAT_JARDIM_CHUVA'))) {
      rainGardenMeshes.push(node);
    } else if (semantic === 'MAT_LOTE_GRADIL' || names.some((n) => matchesTagCI(n, 'MAT_LOTE_GRADIL'))) {
      lotFenceMeshes.push(node);
    } else if (semantic === 'MAT_CALCADA' || names.some((n) => matchesTagCI(n, 'MAT_CALCADA'))) {
      sidewalkMeshes.push(node);
    } else if (semantic === 'MAT_CANTEIRO' || names.some((n) => matchesTagCI(n, 'MAT_CANTEIRO'))) {
      medianMeshes.push(node);
    }
  });

  return { asphaltMeshes, sidewalkMeshes, medianMeshes, promenadeMeshes, rainGardenMeshes, lotFenceMeshes };
}

// ============================================================================
// Consolidated Curb BufferGeometry Builder (Real-Time Height Updatable)
// ============================================================================

function createCurbMesh(chains, asphaltMeshes, modelScale, initialCurbHeightM) {
  if (!chains || chains.length === 0) return null;

  const curbWidth = CURB_WIDTH_M * modelScale;
  const curbHeight = initialCurbHeightM * modelScale;
  const skirtDepth = 0.03 * modelScale;
  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);
  const probeOrigin = new THREE.Vector3();

  // Sample local asphalt drop just outside a curb point so curbs on pre-elevated
  // sidewalks sit flush on the gutter while coplanar sidewalks rise full curbHeight.
  const resolveAnchorY = (px, py, pz, outX, outZ) => {
    if (!asphaltMeshes || asphaltMeshes.length === 0) return { anchorY: py, minTopY: py + 0.01 * modelScale };
    probeOrigin.set(px + outX * (0.28 * modelScale), py + 0.8 * modelScale, pz + outZ * (0.28 * modelScale));
    raycaster.set(probeOrigin, downDir);
    raycaster.far = 2.0 * modelScale;
    const hits = raycaster.intersectObjects(asphaltMeshes, false);
    if (hits.length > 0) {
      const roadY = hits[0].point.y;
      const drop = py - roadY;
      if (drop > 0.035 * modelScale && drop < 0.35 * modelScale) {
        return { anchorY: roadY, minTopY: py + 0.012 * modelScale };
      }
    }
    return { anchorY: py, minTopY: py + 0.01 * modelScale };
  };

  const positions = [];
  const anchorYs = [];
  const minTopYs = [];
  const topWeights = []; // 0 = bottom vertex, 1 = top vertex (for instant O(N) height slider)

  const pushVert = (x, anchorY, minTopY, z, isTop) => {
    const y = isTop ? Math.max(minTopY, anchorY + curbHeight) : anchorY - skirtDepth;
    positions.push(x, y, z);
    anchorYs.push(anchorY);
    minTopYs.push(minTopY);
    topWeights.push(isTop ? 1 : 0);
  };

  const pushQuad = (a, b, c, d) => {
    pushVert(a[0], a[1], a[2], a[3], a[4]);
    pushVert(b[0], b[1], b[2], b[3], b[4]);
    pushVert(c[0], c[1], c[2], c[3], c[4]);
    pushVert(a[0], a[1], a[2], a[3], a[4]);
    pushVert(c[0], c[1], c[2], c[3], c[4]);
    pushVert(d[0], d[1], d[2], d[3], d[4]);
  };

  for (const chain of chains) {
    const { points, segInwards, isClosed } = chain;
    const nPts = points.length;
    const segCount = isClosed ? nPts : nPts - 1;
    if (segCount < 1) continue;

    // Precompute mitered inward offset & vertical anchor per chain vertex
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
        const dot = Math.max(0.35, mx * in0.x + mz * in0.z);
        miterScale = Math.min(1.75, 1.0 / dot);
      } else {
        mx = in0.x;
        mz = in0.z;
      }

      const { anchorY, minTopY } = resolveAnchorY(pt.x, pt.y, pt.z, -mx, -mz);
      outerPts[i] = { x: pt.x, z: pt.z, anchorY, minTopY };
      innerPts[i] = {
        x: pt.x + mx * curbWidth * miterScale,
        z: pt.z + mz * curbWidth * miterScale,
        anchorY,
        minTopY,
      };
    }

    for (let s = 0; s < segCount; s += 1) {
      const i0 = s;
      const i1 = (s + 1) % nPts;
      const o0 = outerPts[i0];
      const o1 = outerPts[i1];
      const n0 = innerPts[i0];
      const n1 = innerPts[i1];

      // Determine winding so outward face normal points away from sidewalk (inward = segInwards[s])
      const dx = o1.x - o0.x;
      const dz = o1.z - o0.z;
      const crossY = dz * segInwards[s].x - dx * segInwards[s].z;
      const flip = crossY < 0;

      const A0 = flip ? o1 : o0;
      const A1 = flip ? o0 : o1;
      const B0 = flip ? n1 : n0;
      const B1 = flip ? n0 : n1;

      // Outer vertical face (facing road)
      pushQuad(
        [A0.x, A0.anchorY, A0.minTopY, A0.z, false],
        [A1.x, A1.anchorY, A1.minTopY, A1.z, false],
        [A1.x, A1.anchorY, A1.minTopY, A1.z, true],
        [A0.x, A0.anchorY, A0.minTopY, A0.z, true]
      );
      // Top horizontal face (+Y)
      pushQuad(
        [A0.x, A0.anchorY, A0.minTopY, A0.z, true],
        [A1.x, A1.anchorY, A1.minTopY, A1.z, true],
        [B1.x, B1.anchorY, B1.minTopY, B1.z, true],
        [B0.x, B0.anchorY, B0.minTopY, B0.z, true]
      );
      // Inner vertical face (facing sidewalk/median)
      pushQuad(
        [B1.x, B1.anchorY, B1.minTopY, B1.z, false],
        [B0.x, B0.anchorY, B0.minTopY, B0.z, false],
        [B0.x, B0.anchorY, B0.minTopY, B0.z, true],
        [B1.x, B1.anchorY, B1.minTopY, B1.z, true]
      );

      // End caps on open polylines
      if (!isClosed && s === 0) {
        pushQuad(
          [B0.x, B0.anchorY, B0.minTopY, B0.z, false],
          [A0.x, A0.anchorY, A0.minTopY, A0.z, false],
          [A0.x, A0.anchorY, A0.minTopY, A0.z, true],
          [B0.x, B0.anchorY, B0.minTopY, B0.z, true]
        );
      }
      if (!isClosed && s === segCount - 1) {
        pushQuad(
          [A1.x, A1.anchorY, A1.minTopY, A1.z, false],
          [B1.x, B1.anchorY, B1.minTopY, B1.z, false],
          [B1.x, B1.anchorY, B1.minTopY, B1.z, true],
          [A1.x, A1.anchorY, A1.minTopY, A1.z, true]
        );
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
    color: 0xe2e0d8,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'Procedural_Road_Curbs';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.originalMaterial = mat;
  mesh.userData.isRoadEmbellishment = true;
  mesh.userData.curbVertexMeta = {
    anchorYs: new Float32Array(anchorYs),
    minTopYs: new Float32Array(minTopYs),
    topWeights: new Uint8Array(topWeights),
    skirtDepth,
    modelScale,
  };

  return mesh;
}

function updateCurbMeshHeight(curbMesh, alturaMeioFioM) {
  const meta = curbMesh?.userData?.curbVertexMeta;
  const posAttr = curbMesh?.geometry?.attributes?.position;
  if (!meta || !posAttr) return;

  const curbHeight = alturaMeioFioM * meta.modelScale;
  const arr = posAttr.array;
  const { anchorYs, minTopYs, topWeights } = meta;

  for (let i = 0; i < topWeights.length; i += 1) {
    if (topWeights[i] === 1) {
      arr[i * 3 + 1] = Math.max(minTopYs[i], anchorYs[i] + curbHeight);
    }
  }
  posAttr.needsUpdate = true;
  curbMesh.geometry.computeVertexNormals();
  curbMesh.geometry.computeBoundingBox();
  curbMesh.geometry.computeBoundingSphere();
}

// ============================================================================
// Road Embellishment System Controller (Lifecycle & Config Sync)
// ============================================================================

export function createRoadEmbellishmentSystem() {
  let curbMesh = null;
  let crosswalkMesh = null;
  let promenadeBorderMesh = null;
  let manualRainGardenBorderMesh = null;
  let autoRainGardenBedMesh = null;
  let autoRainGardenBorderMesh = null;
  let autoRainGardenSharedMat = null;
  let lotFenceGroup = null;
  let currentCurbHeightM = DEFAULT_CURB_HEIGHT;
  let currentRainGardenWidthPct = DEFAULT_RAIN_GARDEN_WIDTH_PCT;
  let currentIgnoreCulDeSac = true;
  let currentFenceSetback = DEFAULT_FENCE_SETBACK;
  let currentFenceHeight = DEFAULT_FENCE_HEIGHT;
  let currentFenceGate = true;

  // Cached context for instant real-time rebuild on DEV slider/toggle changes
  let cachedCrosswalkInputs = null;
  let cachedLotFenceInputs = null;
  let cachedPromenadeField = null;
  let cachedPromenadeMeshes = [];
  let cachedParentGroup = null;
  let cachedOnAutoRainGardenChanged = null;

  function disposeMesh(mesh, disposeMat = true) {
    if (!mesh) return;
    if (mesh.parent) mesh.parent.remove(mesh);
    mesh.geometry?.dispose?.();
    if (disposeMat) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) m?.dispose?.();
      if (mesh.userData?.originalMaterial && mesh.userData.originalMaterial !== mesh.material) {
        mesh.userData.originalMaterial.dispose?.();
      }
    }
  }

  function disposeAutoRainGarden() {
    disposeMesh(autoRainGardenBedMesh, false);
    disposeMesh(autoRainGardenBorderMesh, true);
    autoRainGardenBedMesh = null;
    autoRainGardenBorderMesh = null;
  }

  function onModelDisposed() {
    disposeMesh(curbMesh);
    disposeMesh(crosswalkMesh);
    disposeMesh(promenadeBorderMesh);
    disposeMesh(manualRainGardenBorderMesh);
    disposeAutoRainGarden();
    disposeLotFenceGroup(lotFenceGroup);
    curbMesh = null;
    crosswalkMesh = null;
    promenadeBorderMesh = null;
    manualRainGardenBorderMesh = null;
    autoRainGardenSharedMat = null;
    lotFenceGroup = null;
    cachedCrosswalkInputs = null;
    cachedLotFenceInputs = null;
    cachedPromenadeField = null;
    cachedPromenadeMeshes = [];
    cachedParentGroup = null;
    cachedOnAutoRainGardenChanged = null;
    currentCurbHeightM = DEFAULT_CURB_HEIGHT;
    currentRainGardenWidthPct = DEFAULT_RAIN_GARDEN_WIDTH_PCT;
    currentIgnoreCulDeSac = true;
    currentFenceSetback = DEFAULT_FENCE_SETBACK;
    currentFenceHeight = DEFAULT_FENCE_HEIGHT;
    currentFenceGate = true;
  }

  function rebuildLotFences(cfg) {
    disposeLotFenceGroup(lotFenceGroup);
    lotFenceGroup = null;
    currentFenceSetback = cfg.recuoGradil;
    currentFenceHeight = cfg.alturaGradil;
    currentFenceGate = cfg.portaoGradil;
    if (!cachedLotFenceInputs || !cachedParentGroup) {
      return { lotCount: 0, postCount: 0, picketCount: 0 };
    }
    const built = buildLotFenceGroup({
      ...cachedLotFenceInputs,
      recuoGradil: cfg.recuoGradil,
      alturaGradil: cfg.alturaGradil,
      portaoGradil: cfg.portaoGradil,
    });
    lotFenceGroup = built.group;
    if (lotFenceGroup) {
      lotFenceGroup.visible = cfg.gradilAtivo;
      cachedParentGroup.add(lotFenceGroup);
    }
    return { lotCount: built.lotCount, postCount: built.postCount, picketCount: built.picketCount };
  }

  function rebuildCrosswalks(cfg) {
    disposeMesh(crosswalkMesh);
    crosswalkMesh = null;
    currentIgnoreCulDeSac = cfg.ignorarCulDeSac;
    if (!cachedCrosswalkInputs || !cachedParentGroup) return;

    crosswalkMesh = createCrosswalksInstancedMesh({
      ...cachedCrosswalkInputs,
      ignorarCulDeSac: cfg.ignorarCulDeSac,
    });
    if (crosswalkMesh) {
      crosswalkMesh.visible = cfg.faixasPedestres;
      cachedParentGroup.add(crosswalkMesh);
    }
  }

  function rebuildAutoRainGarden(cfg, notifyCallback = true) {
    disposeAutoRainGarden();
    currentRainGardenWidthPct = cfg.larguraJardimPasseio;
    if (!cachedPromenadeField || !cachedParentGroup || !autoRainGardenSharedMat) {
      if (notifyCallback) {
        cachedOnAutoRainGardenChanged?.({ bedMeshes: [], borderEdges: [], config: cfg });
      }
      return { islandCount: 0, bedMeshes: [], borderEdges: [] };
    }

    const built = buildAutoRainGardenGeometry({
      field: cachedPromenadeField,
      widthPct: cfg.larguraJardimPasseio,
      promenadeMeshes: cachedPromenadeMeshes,
      rainGardenMaterial: autoRainGardenSharedMat,
    });
    autoRainGardenBedMesh = built.bedMesh;
    autoRainGardenBorderMesh = built.borderMesh;

    if (autoRainGardenBedMesh) {
      autoRainGardenBedMesh.visible = cfg.jardimChuvaPasseio;
      cachedParentGroup.add(autoRainGardenBedMesh);
    }
    if (autoRainGardenBorderMesh) {
      autoRainGardenBorderMesh.visible = cfg.jardimChuvaPasseio;
      cachedParentGroup.add(autoRainGardenBorderMesh);
    }

    const bedMeshes = autoRainGardenBedMesh ? [autoRainGardenBedMesh] : [];
    if (notifyCallback) {
      cachedOnAutoRainGardenChanged?.({ bedMeshes, borderEdges: built.borderEdges, config: cfg });
    }
    return { islandCount: built.islandCount, bedMeshes, borderEdges: built.borderEdges };
  }

  function buildForModel({
    asphaltMeshes = [],
    sidewalkMeshes = [],
    medianMeshes = [],
    promenadeMeshes = [],
    rainGardenMeshes = [],
    lotFenceMeshes = [],
    terrainMeshes = [],
    siteBox = null,
    modelScale = 1.0,
    parentGroup,
    initialConfig = null,
    rainGardenMaterial = null,
    onAutoRainGardenChanged = null,
  }) {
    onModelDisposed();
    if (!parentGroup) {
      return {
        curbEdgeCount: 0, crossingCount: 0, stripeCount: 0, medianEdges: [], promenadeEdgeCount: 0,
        manualRainGardenEdges: [], autoRainGardenIslands: 0, autoRainGardenBedMeshes: [],
        autoRainGardenBorderEdges: [], lotFenceCount: 0, lotFencePosts: 0, lotFencePickets: 0,
      };
    }

    const cfg = normalizeRoadEmbellishmentConfig(initialConfig);
    currentCurbHeightM = cfg.alturaMeioFio;
    cachedParentGroup = parentGroup;
    cachedPromenadeMeshes = promenadeMeshes;
    autoRainGardenSharedMat = rainGardenMaterial;
    cachedOnAutoRainGardenChanged = onAutoRainGardenChanged;

    // 1. Street curbs (0.15 m) & crosswalks ONLY on MAT_CALCADA / MAT_CANTEIRO (never MAT_PASSEIO_URBANO)
    const sidewalkEdges = extractFreeBoundaryEdges(sidewalkMeshes, siteBox, modelScale);
    const medianEdges = extractFreeBoundaryEdges(medianMeshes, siteBox, modelScale);
    const asphaltEdges = extractFreeBoundaryEdges(asphaltMeshes, siteBox, modelScale);
    const allCurbEdges = [...sidewalkEdges, ...medianEdges];
    const sidewalkChains = chainBoundaryEdges(sidewalkEdges);
    const asphaltChains = chainBoundaryEdges(asphaltEdges);
    const allChains = [...sidewalkChains, ...chainBoundaryEdges(medianEdges)];

    curbMesh = createCurbMesh(allChains, asphaltMeshes, modelScale, cfg.alturaMeioFio);
    if (curbMesh) {
      curbMesh.visible = cfg.meioFioAtivo;
      parentGroup.add(curbMesh);
    }

    cachedCrosswalkInputs = {
      sidewalkChains,
      asphaltChains,
      allCurbEdges,
      asphaltMeshes,
      modelScale,
    };
    rebuildCrosswalks(cfg);

    // 2. Discreet flush lateral edging (0.03 m x 0.10 m, #D6D2C8) on MAT_PASSEIO_URBANO
    const promenadeEdges = extractFreeBoundaryEdges(promenadeMeshes, siteBox, modelScale);
    if (promenadeEdges.length > 0) {
      promenadeBorderMesh = createFlushBorderMesh(chainBoundaryEdges(promenadeEdges), modelScale, {
        widthM: PROMENADE_CURB_WIDTH_M,
        heightM: PROMENADE_CURB_HEIGHT_M,
        color: PROMENADE_CURB_COLOR,
        name: 'Procedural_UrbanPromenade_FlushBorder',
      });
      if (promenadeBorderMesh) parentGroup.add(promenadeBorderMesh);
    }

    // 3. Flush containment border on manual MAT_JARDIM_CHUVA planters
    const manualRainGardenEdges = extractFreeBoundaryEdges(rainGardenMeshes, siteBox, modelScale);
    if (manualRainGardenEdges.length > 0) {
      manualRainGardenBorderMesh = createFlushBorderMesh(chainBoundaryEdges(manualRainGardenEdges), modelScale, {
        widthM: PROMENADE_CURB_WIDTH_M,
        heightM: RAIN_GARDEN_BORDER_HEIGHT_M,
        color: PROMENADE_CURB_COLOR,
        name: 'Procedural_ManualRainGarden_Border',
      });
      if (manualRainGardenBorderMesh) parentGroup.add(manualRainGardenBorderMesh);
    }

    // 4. Automatic central rain garden along wide stretches & circular widenings of MAT_PASSEIO_URBANO
    cachedPromenadeField =
      promenadeMeshes.length > 0
        ? analyzePromenadeMedialField(promenadeMeshes, rainGardenMeshes, siteBox, modelScale)
        : null;
    const autoStats = rebuildAutoRainGarden(cfg, false);

    // 5. Inset procedural 3D metallic perimeter fences on MAT_LOTE_GRADIL lots
    let lotFenceStats = { lotCount: 0, postCount: 0, picketCount: 0 };
    if (lotFenceMeshes.length > 0) {
      const lotEdges = extractFreeBoundaryEdges(lotFenceMeshes, siteBox, modelScale);
      const lotChains = chainBoundaryEdges(lotEdges);
      if (lotChains.length > 0) {
        cachedLotFenceInputs = {
          lotChains,
          lotFenceMeshes,
          terrainMeshes,
          frontageEdges: [...sidewalkEdges, ...promenadeEdges],
          modelScale,
        };
        lotFenceStats = rebuildLotFences(cfg);
      }
    }

    return {
      curbEdgeCount: allCurbEdges.length,
      crossingCount: crosswalkMesh?.userData?.crossingCount || 0,
      stripeCount: crosswalkMesh?.count || 0,
      medianEdges,
      promenadeEdgeCount: promenadeEdges.length,
      manualRainGardenEdges,
      autoRainGardenIslands: autoStats.islandCount,
      autoRainGardenBedMeshes: autoStats.bedMeshes,
      autoRainGardenBorderEdges: autoStats.borderEdges,
      lotFenceCount: lotFenceStats.lotCount,
      lotFencePosts: lotFenceStats.postCount,
      lotFencePickets: lotFenceStats.picketCount,
    };
  }

  function applyConfig(rawConfig) {
    const cfg = normalizeRoadEmbellishmentConfig(rawConfig);
    if (curbMesh) {
      curbMesh.visible = cfg.meioFioAtivo;
      if (Math.abs(cfg.alturaMeioFio - currentCurbHeightM) > 1e-4) {
        currentCurbHeightM = cfg.alturaMeioFio;
        updateCurbMeshHeight(curbMesh, cfg.alturaMeioFio);
      }
    } else {
      currentCurbHeightM = cfg.alturaMeioFio;
    }
    if (cachedCrosswalkInputs && cfg.ignorarCulDeSac !== currentIgnoreCulDeSac) {
      rebuildCrosswalks(cfg);
    } else {
      currentIgnoreCulDeSac = cfg.ignorarCulDeSac;
      if (crosswalkMesh) crosswalkMesh.visible = cfg.faixasPedestres;
    }

    if (cachedPromenadeField && cfg.larguraJardimPasseio !== currentRainGardenWidthPct) {
      rebuildAutoRainGarden(cfg, true);
    } else {
      currentRainGardenWidthPct = cfg.larguraJardimPasseio;
      if (autoRainGardenBedMesh) autoRainGardenBedMesh.visible = cfg.jardimChuvaPasseio;
      if (autoRainGardenBorderMesh) autoRainGardenBorderMesh.visible = cfg.jardimChuvaPasseio;
    }

    const fenceGeomChanged =
      Math.abs(cfg.recuoGradil - currentFenceSetback) > 1e-4 ||
      Math.abs(cfg.alturaGradil - currentFenceHeight) > 1e-4 ||
      cfg.portaoGradil !== currentFenceGate;
    if (cachedLotFenceInputs && fenceGeomChanged) {
      rebuildLotFences(cfg);
    } else {
      currentFenceSetback = cfg.recuoGradil;
      currentFenceHeight = cfg.alturaGradil;
      currentFenceGate = cfg.portaoGradil;
      if (lotFenceGroup) lotFenceGroup.visible = cfg.gradilAtivo;
    }
  }

  return {
    buildForModel,
    applyConfig,
    onModelDisposed,
    dispose: onModelDisposed,
  };
}
