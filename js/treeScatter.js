// ============================================================================
// Instanced Proxy Tree Replacement System (js/treeScatter.js)
// ES Module nativo — detecta marcadores MAT_ARVORE_PROXY e prefixo ARVORE_ no
// .glb, oculta as malhas proxy originais e gera duas THREE.InstancedMesh
// consolidadas (troncos #5C4D42 + copas orgânicas low-poly #6E9A58 com variação
// por instância via instanceColor, vento sincronizado e sombras reais).
// ============================================================================

import * as THREE from 'three';
import { attachWindShader } from './vegetationShaders.js';

export const TREE_PROXY_SCALE_MIN = 0.6;
export const TREE_PROXY_SCALE_MAX = 1.5;
export const DEFAULT_TREE_PROXY_SCALE = 1.0;

export const DEFAULT_TREE_PROXY_CONFIG = Object.freeze({
  arvoresProxyAtivo: true,
  escalaArvoresProxy: DEFAULT_TREE_PROXY_SCALE,
});

export function normalizeTreeProxyConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedScale = Number(src.escalaArvoresProxy);
  const escalaArvoresProxy = Number.isFinite(parsedScale)
    ? THREE.MathUtils.clamp(
        Math.round(parsedScale * 20) / 20,
        TREE_PROXY_SCALE_MIN,
        TREE_PROXY_SCALE_MAX
      )
    : DEFAULT_TREE_PROXY_SCALE;
  return {
    arvoresProxyAtivo:
      src.arvoresProxyAtivo !== undefined ? Boolean(src.arvoresProxyAtivo) : true,
    escalaArvoresProxy,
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

function hasPrefixCI(name, prefix) {
  if (!name) return false;
  return String(name).trim().toUpperCase().startsWith(prefix);
}

function meshHasProxyMaterial(mesh) {
  const rawMat = mesh.userData?.originalMaterial ?? mesh.material;
  const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
  return mats.some((m) => matchesTagCI(m?.name, 'MAT_ARVORE_PROXY'));
}

function seededRand(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// ============================================================================
// Connected-Component Splitting for Merged MAT_ARVORE_PROXY Meshes
// ============================================================================

function splitMergedProxyMeshToBoxes(mesh) {
  const geom = mesh?.geometry;
  const pos = geom?.attributes?.position;
  if (!pos || pos.count < 3) return [];

  mesh.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(mesh);
  if (fullBox.isEmpty()) return [];
  const fullSize = fullBox.getSize(new THREE.Vector3());

  // Fast path: single individual tree proxy mesh
  if (Math.max(fullSize.x, fullSize.z) <= Math.max(fullSize.y * 2.2, 0.25)) {
    return [fullBox];
  }

  // Merged proxy mesh: weld vertices & group connected triangles into individual tree boxes
  const wm = mesh.matrixWorld;
  const index = geom.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  if (triCount < 1) return [fullBox];

  const weldTol = Math.max(fullSize.y * 0.004, 1e-4);
  const invWeld = 1 / weldTol;
  const vertToId = new Map();
  const worldVerts = new Float32Array(pos.count * 3);
  const weldedOfVert = new Int32Array(pos.count);
  const vTmp = new THREE.Vector3();
  let weldedCount = 0;

  for (let i = 0; i < pos.count; i += 1) {
    vTmp.fromBufferAttribute(pos, i).applyMatrix4(wm);
    worldVerts[i * 3] = vTmp.x;
    worldVerts[i * 3 + 1] = vTmp.y;
    worldVerts[i * 3 + 2] = vTmp.z;
    const key = `${Math.round(vTmp.x * invWeld)}_${Math.round(vTmp.y * invWeld)}_${Math.round(vTmp.z * invWeld)}`;
    let wid = vertToId.get(key);
    if (wid === undefined) {
      wid = weldedCount;
      weldedCount += 1;
      vertToId.set(key, wid);
    }
    weldedOfVert[i] = wid;
  }

  const parent = new Int32Array(weldedCount);
  for (let i = 0; i < weldedCount; i += 1) parent[i] = i;
  const find = (a) => {
    let r = a;
    while (parent[r] !== r) r = parent[r];
    let c = a;
    while (parent[c] !== r) {
      const nxt = parent[c];
      parent[c] = r;
      c = nxt;
    }
    return r;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let t = 0; t < triCount; t += 1) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const w0 = weldedOfVert[i0];
    const w1 = weldedOfVert[i1];
    const w2 = weldedOfVert[i2];
    unite(w0, w1);
    unite(w1, w2);
  }

  const compBoxes = new Map();
  for (let i = 0; i < pos.count; i += 1) {
    const rootId = find(weldedOfVert[i]);
    let box = compBoxes.get(rootId);
    if (!box) {
      box = new THREE.Box3();
      compBoxes.set(rootId, box);
    }
    vTmp.set(worldVerts[i * 3], worldVerts[i * 3 + 1], worldVerts[i * 3 + 2]);
    box.expandByPoint(vTmp);
  }

  return Array.from(compBoxes.values()).filter((b) => !b.isEmpty());
}

function hideProxyHierarchy(node) {
  node.visible = false;
  node.userData.isHiddenTreeProxy = true;
  node.traverse((child) => {
    child.userData.isHiddenTreeProxy = true;
    if (child.isMesh || child.isLine || child.isLineSegments) {
      child.visible = false;
      child.castShadow = false;
      child.receiveShadow = false;
    }
  });
}

/**
 * Scans a loaded GLB hierarchy (after Box3 framing) for MAT_ARVORE_PROXY meshes
 * or objects/groups prefixed with ARVORE_ (case-insensitive), extracts base center
 * (x, y_min, z) and total height (y_max - y_min), and hides the original proxies.
 */
export function extractTreeProxyMarkers(root) {
  if (!root) return [];
  root.updateMatrixWorld(true);

  const markers = [];
  const handledNodes = new Set();

  const hasHandledAncestor = (obj) => {
    let p = obj.parent;
    while (p && p !== root) {
      if (handledNodes.has(p)) return true;
      p = p.parent;
    }
    return false;
  };

  const pushBoxMarker = (box, idxSeed) => {
    if (!box || box.isEmpty()) return;
    const height = box.max.y - box.min.y;
    if (height < 0.015) return;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    const spanXZ = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    const widthRatio = THREE.MathUtils.clamp(spanXZ / Math.max(height, 1e-4), 0.35, 1.15);
    const seed = cx * 19.3 + cz * 37.7 + idxSeed * 1.13;
    markers.push({
      x: cx,
      y: box.min.y,
      z: cz,
      height,
      rotY: seededRand(seed) * Math.PI * 2,
      canopyWidthBias: THREE.MathUtils.lerp(0.86, 1.14, seededRand(seed + 7.1)) * THREE.MathUtils.lerp(0.92, 1.08, (widthRatio - 0.35) / 0.8),
      colorSeed: seededRand(seed + 19.4),
      toneSeed: seededRand(seed + 43.2),
    });
  };

  // Pass A: Groups/Components/Objects explicitly prefixed with ARVORE_
  root.traverse((node) => {
    if (node === root || hasHandledAncestor(node)) return;
    if (hasPrefixCI(node.name, 'ARVORE_')) {
      handledNodes.add(node);
      const box = new THREE.Box3().setFromObject(node);
      pushBoxMarker(box, markers.length + 1);
      hideProxyHierarchy(node);
    }
  });

  // Pass B: Standalone or merged meshes painted with MAT_ARVORE_PROXY
  root.traverse((node) => {
    if (!node.isMesh || !node.visible || handledNodes.has(node) || hasHandledAncestor(node)) return;
    if (!meshHasProxyMaterial(node)) return;
    handledNodes.add(node);
    const boxes = splitMergedProxyMeshToBoxes(node);
    for (const box of boxes) {
      pushBoxMarker(box, markers.length + 1);
    }
    hideProxyHierarchy(node);
  });

  return markers;
}

// ============================================================================
// Procedural Unit-Height Architectural Tree Geometries (Pivot Strictly at y=0)
// ============================================================================

function appendNonIndexedGeometry(dstPositions, dstNormals, srcGeom, matrix) {
  const g = srcGeom.index ? srcGeom.toNonIndexed() : srcGeom.clone();
  if (matrix) g.applyMatrix4(matrix);
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const norm = g.attributes.normal;
  for (let i = 0; i < pos.count; i += 1) {
    dstPositions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    dstNormals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
  }
  g.dispose();
}

/**
 * Unit-height (y = 0..0.58) organic tapered trunk + 3 scaffold branches.
 */
function createProxyTrunkGeometry() {
  const positions = [];
  const normals = [];
  const mat = new THREE.Matrix4();

  // Main tapered trunk with subtle root flare at base
  const lower = new THREE.CylinderGeometry(0.036, 0.056, 0.16, 7, 1, false);
  mat.makeTranslation(0, 0.08, 0);
  appendNonIndexedGeometry(positions, normals, lower, mat);
  lower.dispose();

  const upper = new THREE.CylinderGeometry(0.022, 0.036, 0.40, 7, 1, false);
  mat.makeTranslation(0, 0.35, 0);
  appendNonIndexedGeometry(positions, normals, upper, mat);
  upper.dispose();

  // Three subtle scaffold forks entering the lower canopy
  const forks = [
    { yaw: 0.35, tilt: 0.52, len: 0.22, y0: 0.36 },
    { yaw: 2.48, tilt: 0.48, len: 0.21, y0: 0.39 },
    { yaw: 4.55, tilt: 0.56, len: 0.19, y0: 0.34 },
  ];
  const qYaw = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const posV = new THREE.Vector3();
  const sclV = new THREE.Vector3(1, 1, 1);

  for (const f of forks) {
    const branch = new THREE.CylinderGeometry(0.011, 0.021, f.len, 5, 1, false);
    branch.translate(0, f.len * 0.5, 0);
    qYaw.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw);
    qTilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), f.tilt);
    qYaw.multiply(qTilt);
    posV.set(0, f.y0, 0);
    mat.compose(posV, qYaw, sclV);
    appendNonIndexedGeometry(positions, normals, branch, mat);
    branch.dispose();
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Sculptural organic low-poly multi-lobe canopy centered at local origin (0, 0, 0)
 * spanning ~[-0.36..+0.36] in XZ and ~[-0.22..+0.34] in Y so scaling by
 * `escalaArvoresProxy` expands/contracts around the crown heart without detaching.
 */
function createProxyCanopyGeometry() {
  const positions = [];
  const normals = [];
  const mat = new THREE.Matrix4();

  const lobes = [
    { x: 0.0, y: 0.10, z: 0.0, rx: 0.25, ry: 0.23, rz: 0.24, seed: 1.7 },
    { x: 0.14, y: -0.02, z: 0.09, rx: 0.19, ry: 0.16, rz: 0.18, seed: 4.3 },
    { x: -0.15, y: 0.01, z: 0.08, rx: 0.20, ry: 0.17, rz: 0.18, seed: 7.9 },
    { x: 0.03, y: -0.01, z: -0.16, rx: 0.20, ry: 0.16, rz: 0.19, seed: 11.2 },
    { x: -0.06, y: 0.18, z: -0.04, rx: 0.17, ry: 0.15, rz: 0.17, seed: 15.6 },
  ];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (const lobe of lobes) {
    const ico = new THREE.IcosahedronGeometry(1.0, 1);
    const nonIdx = ico.index ? ico.toNonIndexed() : ico;
    const pAttr = nonIdx.attributes.position;

    for (let i = 0; i < pAttr.count; i += 1) {
      v.fromBufferAttribute(pAttr, i);
      // Organic low-poly silhouette perturbation (deterministic by quantized direction)
      const qx = Math.round(v.x * 100) / 100;
      const qy = Math.round(v.y * 100) / 100;
      const qz = Math.round(v.z * 100) / 100;
      const wobble =
        1.0 +
        0.11 * Math.sin(qx * 4.2 + lobe.seed) * Math.cos(qz * 3.8 - qy * 2.7) +
        0.06 * Math.cos(qy * 5.5 + qx * 3.1 + lobe.seed);

      const wx = v.x * lobe.rx * wobble + lobe.x;
      const wy = v.y * lobe.ry * wobble + lobe.y;
      const wz = v.z * lobe.rz * wobble + lobe.z;
      positions.push(wx, wy, wz);

      // Soft outward-blended crown normal for painterly volumetric lighting
      n.set(wx * 1.1, (wy + 0.08) * 1.25, wz * 1.1).normalize();
      normals.push(n.x, n.y, n.z);
    }

    if (nonIdx !== ico) nonIdx.dispose();
    ico.dispose();
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

// ============================================================================
// Instanced Proxy Tree System Controller (Lifecycle & Real-Time DEV Scaling)
// ============================================================================

export function createTreeScatterSystem({
  sharedAnimUniforms,
  whiteTrunkMaterial = null,
  whiteMeadowMaterial = null,
} = {}) {
  let trunkInst = null;
  let canopyInst = null;
  let cachedMarkers = [];
  let currentScale = DEFAULT_TREE_PROXY_SCALE;
  let currentVisible = true;
  let currentClayMode = false;

  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const dummyMat = new THREE.Matrix4();
  const upAxis = new THREE.Vector3(0, 1, 0);

  function disposeInstanced(inst) {
    if (!inst) return;
    if (inst.parent) inst.parent.remove(inst);
    inst.geometry?.dispose?.();
    const origMat = inst.userData?.originalMaterial;
    if (origMat) origMat.dispose?.();
    if (inst.material && inst.material !== origMat && inst.material !== whiteTrunkMaterial && inst.material !== whiteMeadowMaterial) {
      inst.material.dispose?.();
    }
  }

  function onModelDisposed() {
    disposeInstanced(trunkInst);
    disposeInstanced(canopyInst);
    trunkInst = null;
    canopyInst = null;
    cachedMarkers = [];
    currentScale = DEFAULT_TREE_PROXY_SCALE;
    currentVisible = true;
    currentClayMode = false;
  }

  function updateCanopyMatrices(canopyScale) {
    if (!canopyInst || cachedMarkers.length === 0) return;
    const crownCenterRatio = 0.64;

    for (let i = 0; i < cachedMarkers.length; i += 1) {
      const m = cachedMarkers[i];
      const h = m.height;
      // Anchor canopy around crown heart so scaling keeps trunk connection intact
      const crownY = m.y + h * crownCenterRatio;
      const sXZ = h * canopyScale * m.canopyWidthBias;
      const sY = h * canopyScale;
      dummyPos.set(m.x, crownY, m.z);
      dummyQuat.setFromAxisAngle(upAxis, m.rotY);
      dummyScale.set(sXZ, sY, sXZ);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      canopyInst.setMatrixAt(i, dummyMat);
    }
    canopyInst.instanceMatrix.needsUpdate = true;
  }

  function buildForModel({
    markers = [],
    parentGroup,
    modelBox = null,
    initialConfig = null,
  }) {
    onModelDisposed();
    if (!parentGroup || !Array.isArray(markers) || markers.length === 0) {
      return { treeCount: 0 };
    }

    const cfg = normalizeTreeProxyConfig(initialConfig);
    cachedMarkers = markers;
    currentScale = cfg.escalaArvoresProxy;
    currentVisible = cfg.arvoresProxyAtivo;

    // 1. Consolidated Trunk InstancedMesh (1 draw call, #5C4D42)
    const trunkGeo = createProxyTrunkGeometry();
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c4d42,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.24,
    });
    trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, markers.length);
    trunkInst.name = 'Procedural_ProxyTrees_Trunks';
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    trunkInst.visible = cfg.arvoresProxyAtivo;
    trunkInst.userData.originalMaterial = trunkMat;
    trunkInst.userData.isTrunk = true;
    trunkInst.userData.isProxyTree = true;

    for (let i = 0; i < markers.length; i += 1) {
      const m = markers[i];
      dummyPos.set(m.x, m.y - m.height * 0.015, m.z);
      dummyQuat.setFromAxisAngle(upAxis, m.rotY);
      dummyScale.set(m.height, m.height, m.height);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      trunkInst.setMatrixAt(i, dummyMat);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    parentGroup.add(trunkInst);

    // 2. Consolidated Low-Poly Organic Canopy InstancedMesh (1 draw call, #6E9A58 + instanceColor + wind)
    const canopyGeo = createProxyCanopyGeometry();
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.30,
    });

    const minWorldY = modelBox && !modelBox.isEmpty() ? modelBox.min.y : 0;
    const worldSpan =
      modelBox && !modelBox.isEmpty()
        ? Math.max(modelBox.max.y - modelBox.min.y, 1.0)
        : 4.0;
    if (sharedAnimUniforms) {
      attachWindShader(
        canopyMat,
        { mode: 'canopy', amplitude: 0.022, minWorldY, worldSpan },
        sharedAnimUniforms
      );
    }

    canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, markers.length);
    canopyInst.name = 'Procedural_ProxyTrees_Canopies';
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;
    canopyInst.visible = cfg.arvoresProxyAtivo;
    canopyInst.userData.originalMaterial = canopyMat;
    canopyInst.userData.isMeadowScatter = true;
    canopyInst.userData.isProxyTree = true;

    // Base sage/olive green #6E9A58 with subtle per-instance hue/saturation/lightness variation
    const baseColor = new THREE.Color(0x6e9a58);
    const baseHsl = { h: 0, s: 0, l: 0 };
    baseColor.getHSL(baseHsl);
    const tint = new THREE.Color();
    const texCols = new Float32Array(markers.length * 3);
    const clayCols = new Float32Array(markers.length * 3);

    for (let i = 0; i < markers.length; i += 1) {
      const m = markers[i];
      const h = THREE.MathUtils.clamp(baseHsl.h + (m.colorSeed - 0.5) * 0.055, 0.21, 0.35);
      const s = THREE.MathUtils.clamp(baseHsl.s + (m.toneSeed - 0.5) * 0.11, 0.18, 0.42);
      const l = THREE.MathUtils.clamp(baseHsl.l + (m.colorSeed - 0.5) * 0.10, 0.36, 0.56);
      tint.setHSL(h, s, l);
      canopyInst.setColorAt(i, tint);
      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;

      const cL = 0.86 + m.toneSeed * 0.08;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.96;
    }
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    canopyInst.userData.texturedInstanceColors = texCols;
    canopyInst.userData.clayInstanceColors = clayCols;

    updateCanopyMatrices(cfg.escalaArvoresProxy);
    parentGroup.add(canopyInst);

    return { treeCount: markers.length };
  }

  function applyConfig(rawConfig) {
    const cfg = normalizeTreeProxyConfig(rawConfig);
    currentVisible = cfg.arvoresProxyAtivo;
    if (trunkInst) trunkInst.visible = currentVisible;
    if (canopyInst) canopyInst.visible = currentVisible;

    if (Math.abs(cfg.escalaArvoresProxy - currentScale) > 1e-4) {
      currentScale = cfg.escalaArvoresProxy;
      updateCanopyMatrices(currentScale);
    }
  }

  function applyClayMode(isClay) {
    currentClayMode = Boolean(isClay);
    if (trunkInst && whiteTrunkMaterial) {
      trunkInst.material = currentClayMode ? whiteTrunkMaterial : trunkInst.userData.originalMaterial;
    }
    if (canopyInst && whiteMeadowMaterial) {
      canopyInst.material = currentClayMode ? whiteMeadowMaterial : canopyInst.userData.originalMaterial;
      const targetCols = currentClayMode
        ? canopyInst.userData.clayInstanceColors
        : canopyInst.userData.texturedInstanceColors;
      if (canopyInst.instanceColor && targetCols) {
        canopyInst.instanceColor.array.set(targetCols);
        canopyInst.instanceColor.needsUpdate = true;
      }
    }
  }

  return {
    buildForModel,
    applyConfig,
    applyClayMode,
    onModelDisposed,
    dispose: onModelDisposed,
  };
}
