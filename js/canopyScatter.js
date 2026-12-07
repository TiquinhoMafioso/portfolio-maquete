// ============================================================================
// Procedural Broadleaf & Conifer Canopy Scatter (js/canopyScatter.js)
// Replaces MAT_COPA / MAT_COPA_PINHEIRO volumes with instanced leaf/frond cards.
// ============================================================================

import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { organicNoise2D } from './textures.js';

// Lightweight 3-plane angled leaf-cluster geometry (6 tris/cluster, spherical soft normals)
export function createFoliageClusterGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];

  const planes = [
    { rotY: 0, tiltX: 0.32, tiltZ: 0.14 },
    { rotY: Math.PI / 3, tiltX: -0.34, tiltZ: 0.22 },
    { rotY: (2 * Math.PI) / 3, tiltX: 0.42, tiltZ: -0.28 },
  ];

  const half = 0.5;
  const quadVerts = [
    [-half, -half, 0, 0, 0],
    [half, -half, 0, 1, 0],
    [half, half, 0, 1, 1],
    [-half, -half, 0, 0, 0],
    [half, half, 0, 1, 1],
    [-half, half, 0, 0, 1],
  ];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const euler = new THREE.Euler();

  for (const pl of planes) {
    euler.set(pl.tiltX, pl.rotY, pl.tiltZ, 'YXZ');
    for (const [qx, qy, qz, u, tv] of quadVerts) {
      v.set(qx, qy, qz).applyEuler(euler);
      // Outward spherical normal biased gently upward for volumetric painterly canopy lighting
      n.copy(v).add(new THREE.Vector3(0, 0.38, 0)).normalize();
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      uvs.push(u, tv);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

// Drooping 3D conifer bough / pine frond geometry (anchored near origin, arching outward along +Z)
export function createPineFrondGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];

  const addArchedFrondStrip = (rollAngle, yOffset, widthScale) => {
    const cosR = Math.cos(rollAngle);
    const sinR = Math.sin(rollAngle);
    const segs = [
      { z: -0.06, y: 0.02 + yOffset, hw: 0.25 * widthScale, u: 0.0 },
      { z: 0.45, y: 0.01 + yOffset, hw: 0.38 * widthScale, u: 0.5 },
      { z: 1.0, y: -0.14 + yOffset, hw: 0.31 * widthScale, u: 1.0 },
    ];

    const makePt = (s, side) => {
      const lx = side * s.hw;
      const ly = s.y;
      const rx = lx * cosR - ly * sinR;
      const ry = lx * sinR + ly * cosR;
      return [rx, ry, s.z, s.u, side < 0 ? 0 : 1];
    };

    const pushV = (p) => {
      positions.push(p[0], p[1], p[2]);
      const nLen = Math.hypot(p[0] * 0.25, 0.92, p[2] * 0.25) || 1;
      normals.push((p[0] * 0.25) / nLen, 0.92 / nLen, (p[2] * 0.25) / nLen);
      uvs.push(p[3], p[4]);
    };

    for (let i = 0; i < segs.length - 1; i += 1) {
      const aL = makePt(segs[i], -1);
      const aR = makePt(segs[i], 1);
      const bL = makePt(segs[i + 1], -1);
      const bR = makePt(segs[i + 1], 1);
      pushV(aL); pushV(aR); pushV(bR);
      pushV(aL); pushV(bR); pushV(bL);
    }
  };

  // Primary wide arched frond + two subtly rolled cross-planes for full 3D conifer bough silhouette
  addArchedFrondStrip(0.0, 0.0, 1.0);
  addArchedFrondStrip(0.58, -0.02, 0.86);
  addArchedFrondStrip(-0.58, -0.02, 0.86);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

// Replace MAT_COPA_PINHEIRO / PINHEIRO_ guide cones with tiered drooping conifer boughs
export function scatterPineCanopies(pineEntries, parentGroup, { materialSystem, onRegisterCanopyObject } = {}) {
  if (pineEntries.length === 0) return 0;

  const maxTotalFronds = 22000;
  const transforms = [];
  const texturedColors = [];
  const clayColors = [];
  const canopyNormals = [];

  const tempPos = new THREE.Vector3();
  const tempNorm = new THREE.Vector3();
  const worldPos = new THREE.Vector3();
  const worldNorm = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const frondPos = new THREE.Vector3();
  const radialDir = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  // Cooler blue-green conifer palette (#264d40 interior/base -> #366552 mid -> #477d64 sunlit outer tips)
  const pineInnerCol = new THREE.Color(0x264d40);
  const pineMidCol = new THREE.Color(0x366552);
  const pineTipCol = new THREE.Color(0x477d64);

  const clayInnerCol = new THREE.Color(0xe4e1d9);
  const clayTipCol = new THREE.Color(0xf2efe9);
  const workColor = new THREE.Color();
  const workClay = new THREE.Color();

  for (const { mesh } of pineEntries) {
    if (transforms.length >= maxTotalFronds) break;
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;

    let sampler;
    try {
      sampler = new MeshSurfaceSampler(mesh).build();
    } catch {
      continue;
    }

    mesh.updateMatrixWorld(true);
    normalMatrix.getNormalMatrix(mesh.matrixWorld);

    const cBox = new THREE.Box3().setFromObject(mesh);
    if (cBox.isEmpty()) continue;
    const cCenter = cBox.getCenter(new THREE.Vector3());
    const cSize = cBox.getSize(new THREE.Vector3());
    const heightSpan = Math.max(cSize.y, 0.16);
    const horizSpan = Math.max(cSize.x, cSize.z, 0.14);

    const isMergedMultiTree = horizSpan > heightSpan * 2.4;
    const effectiveRadius = isMergedMultiTree
      ? Math.max(heightSpan * 0.42, 0.22)
      : Math.max(horizSpan * 0.5, 0.16);

    const approxSurface = Math.max(Math.PI * effectiveRadius * Math.hypot(effectiveRadius, heightSpan), 0.26);
    const perTreeBudget = isMergedMultiTree
      ? Math.min(maxTotalFronds - transforms.length, Math.max(1000, Math.round(horizSpan * heightSpan * 185)))
      : Math.min(780, Math.max(340, Math.round(approxSurface * 320)));

    const baseFrondLen = THREE.MathUtils.clamp(effectiveRadius * 0.88, 0.22, 0.68);
    const tierCount = Math.max(6, Math.min(12, Math.round(heightSpan * 5.2)));

    for (let i = 0; i < perTreeBudget && transforms.length < maxTotalFronds; i += 1) {
      sampler.sample(tempPos, tempNorm);
      worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
      worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

      const isCore = i < perTreeBudget * 0.28;
      const heightT = THREE.MathUtils.clamp((worldPos.y - cBox.min.y) / heightSpan, 0, 1);

      // Snap vertically toward layered conifer branch whorls
      const nearestTier = Math.round(heightT * tierCount) / tierCount;
      const snappedT = isCore ? heightT : THREE.MathUtils.lerp(heightT, nearestTier, 0.64);
      const tierY = cBox.min.y + snappedT * heightSpan;

      // Outward radial direction from central trunk axis
      let outX;
      let outZ;
      if (!isMergedMultiTree) {
        outX = worldPos.x - cCenter.x;
        outZ = worldPos.z - cCenter.z;
        const rLen = Math.hypot(outX, outZ);
        if (rLen < 1e-4) {
          const randA = Math.random() * Math.PI * 2;
          outX = Math.cos(randA);
          outZ = Math.sin(randA);
        } else {
          outX /= rLen;
          outZ /= rLen;
        }
      } else {
        const nLen = Math.hypot(worldNorm.x, worldNorm.z);
        if (nLen < 1e-3) {
          const randA = Math.random() * Math.PI * 2;
          outX = Math.cos(randA);
          outZ = Math.sin(randA);
        } else {
          outX = worldNorm.x / nLen;
          outZ = worldNorm.z / nLen;
        }
      }

      // Taper bough length sharply toward the spire apex for unmistakable conifer silhouette
      const apexTaper = THREE.MathUtils.lerp(1.18, 0.34, Math.pow(snappedT, 1.15));
      const frondLen = baseFrondLen * apexTaper * (0.78 + Math.random() * 0.42);
      const frondWidth = frondLen * (0.86 + Math.random() * 0.28);

      // Anchor fronds slightly inside the cone so drooping boughs radiate outward and form overlapping skirts
      if (isCore) {
        const corePull = 0.16 + Math.random() * 0.44;
        frondPos.set(
          isMergedMultiTree ? worldPos.x - outX * frondLen * 0.55 : THREE.MathUtils.lerp(cCenter.x, worldPos.x, corePull),
          tierY + (Math.random() - 0.5) * frondLen * 0.18,
          isMergedMultiTree ? worldPos.z - outZ * frondLen * 0.55 : THREE.MathUtils.lerp(cCenter.z, worldPos.z, corePull)
        );
      } else {
        const inset = frondLen * (0.42 + Math.random() * 0.22);
        frondPos.set(
          worldPos.x - outX * inset + (Math.random() - 0.5) * frondLen * 0.12,
          tierY + (Math.random() - 0.5) * frondLen * 0.1,
          worldPos.z - outZ * inset + (Math.random() - 0.5) * frondLen * 0.12
        );
      }

      // Respect original cone base elevation so MAT_TRONCO / MAT_TRONCO_CLARO remains exposed below
      const minAllowedY = isMergedMultiTree
        ? worldPos.y - frondLen * 0.12
        : cBox.min.y + frondLen * 0.26;
      if (frondPos.y < minAllowedY) {
        frondPos.y = minAllowedY;
      }

      // Orient frond outward along +Z and tilt gently downward (drooping conifer bough)
      const yaw = Math.atan2(outX, outZ) + (Math.random() - 0.5) * 0.38;
      // Steeper droop on lower/mid skirts (18°..32°), slightly tighter sweep near spire tip
      const droopPitch = THREE.MathUtils.lerp(0.46, 0.16, snappedT) + (Math.random() - 0.5) * 0.14;
      const roll = (Math.random() - 0.5) * 0.34;
      euler.set(droopPitch, yaw, roll, 'YXZ');
      quat.setFromEuler(euler);

      scale.set(frondWidth, frondLen * 0.85, frondLen);
      mat4.compose(frondPos, quat, scale);
      transforms.push(mat4.clone());

      // Smooth outward-and-upward volumetric shading normal
      if (!isMergedMultiTree) {
        radialDir.set(outX, 0.36 + snappedT * 0.42, outZ).normalize();
      } else {
        radialDir.copy(worldNorm).add(new THREE.Vector3(0, 0.45, 0)).normalize();
      }
      canopyNormals.push(radialDir.x, radialDir.y, radialDir.z);

      // Cool blue-green conifer gradient: #264d40 interior/base -> #366552 mid -> #477d64 outer tips
      const radialOuter = isCore ? 0.16 : 0.84;
      let exposure = snappedT * 0.48 + radialOuter * 0.42 + Math.max(0, radialDir.y) * 0.1;
      if (isCore) exposure *= 0.42;
      exposure = THREE.MathUtils.clamp(exposure + (Math.random() - 0.5) * 0.12, 0, 1);

      if (exposure < 0.5) {
        workColor.copy(pineInnerCol).lerp(pineMidCol, exposure / 0.5);
      } else {
        workColor.copy(pineMidCol).lerp(pineTipCol, (exposure - 0.5) / 0.5);
      }
      workColor.offsetHSL((Math.random() - 0.5) * 0.015, (Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.03);
      texturedColors.push(workColor.r, workColor.g, workColor.b);

      workClay.copy(clayInnerCol).lerp(clayTipCol, exposure);
      clayColors.push(workClay.r, workClay.g, workClay.b);
    }
  }

  if (transforms.length === 0) return 0;

  const pineGeo = createPineFrondGeometry();
  pineGeo.setAttribute(
    'aCanopyNormal',
    new THREE.InstancedBufferAttribute(new Float32Array(canopyNormals), 3)
  );
  const pineMat = materialSystem.createPineCanopyMaterial();
  const instanced = new THREE.InstancedMesh(pineGeo, pineMat, transforms.length);
  if (pineMat.userData?.customDepthMaterial) {
    instanced.customDepthMaterial = pineMat.userData.customDepthMaterial;
  }
  instanced.name = 'Procedural_MAT_COPA_PINHEIRO_Foliage';
  instanced.castShadow = true;
  instanced.receiveShadow = true;

  const texArr = new Float32Array(texturedColors);
  const clayArr = new Float32Array(clayColors);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < transforms.length; i += 1) {
    instanced.setMatrixAt(i, transforms[i]);
    tmpCol.setRGB(texArr[i * 3], texArr[i * 3 + 1], texArr[i * 3 + 2]);
    instanced.setColorAt(i, tmpCol);
  }
  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

  instanced.userData.originalMaterial = pineMat;
  instanced.userData.isFoliage = true;
  instanced.userData.foliageType = 'pine';
  instanced.userData.isGlass = false;
  instanced.userData.texturedInstanceColors = texArr;
  instanced.userData.clayInstanceColors = clayArr;
  parentGroup.add(instanced);
  if (onRegisterCanopyObject) onRegisterCanopyObject(instanced);

  return transforms.length;
}

// Replace smooth SketchUp MAT_COPA / MAT_COPA_FOLHOSA / COPA_ volumes with rounded, lush broadleaf clusters
export function scatterCanopyFoliage(canopyEntries, parentGroup, { materialSystem, onRegisterCanopyObject } = {}) {
  if (canopyEntries.length === 0) return 0;

  const maxTotalClusters = 28000;
  const transforms = [];
  const texturedColors = [];
  const clayColors = [];
  const canopyNormals = [];

  const tempPos = new THREE.Vector3();
  const tempNorm = new THREE.Vector3();
  const worldPos = new THREE.Vector3();
  const worldNorm = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const clusterPos = new THREE.Vector3();
  const radialDir = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  // Warm broadleaf/olive palette (#4b7334 internal shade -> #6d9644 mid -> #8eb555 sunlit outer tips)
  const defaultInnerCol = new THREE.Color(0x4b7334);
  const defaultMidCol = new THREE.Color(0x6d9644);
  const defaultTipCol = new THREE.Color(0x8eb555);

  const clayInnerCol = new THREE.Color(0xe4e1d9);
  const clayTipCol = new THREE.Color(0xf2efe9);
  const workColor = new THREE.Color();
  const workClay = new THREE.Color();
  const hslTmp = { h: 0, s: 0, l: 0 };

  for (const { mesh, sourceColor } of canopyEntries) {
    if (transforms.length >= maxTotalClusters) break;
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;

    let sampler;
    try {
      sampler = new MeshSurfaceSampler(mesh).build();
    } catch {
      continue;
    }

    mesh.updateMatrixWorld(true);
    normalMatrix.getNormalMatrix(mesh.matrixWorld);

    const cBox = new THREE.Box3().setFromObject(mesh);
    if (cBox.isEmpty()) continue;
    const cCenter = cBox.getCenter(new THREE.Vector3());
    const cSize = cBox.getSize(new THREE.Vector3());
    const heightSpan = Math.max(cSize.y, 0.14);
    const horizSpan = Math.max(cSize.x, cSize.z, 0.14);

    const isMergedMultiTree = horizSpan > heightSpan * 2.4;
    const effectiveRadius = isMergedMultiTree
      ? Math.max(heightSpan * 0.44, 0.25)
      : Math.max((horizSpan + heightSpan) * 0.26, 0.18);

    const approxSurface = Math.max(2 * Math.PI * effectiveRadius * heightSpan, 0.28);
    // Lush full broadleaf volume with small organic light gaps between sculpted outer lobes
    const perTreeBudget = isMergedMultiTree
      ? Math.min(maxTotalClusters - transforms.length, Math.max(1100, Math.round(horizSpan * heightSpan * 190)))
      : Math.min(780, Math.max(320, Math.round(approxSurface * 295)));

    const baseLeafScale = THREE.MathUtils.clamp(effectiveRadius * 0.66, 0.22, 0.7);

    // Preserve distinct non-green SketchUp tints (e.g. ipê amarelo / cherry blossom), else warm olive-leaf palette
    let innerCol = defaultInnerCol;
    let midCol = defaultMidCol;
    let tipCol = defaultTipCol;
    if (sourceColor && sourceColor.getHex() !== 0xffffff) {
      sourceColor.getHSL(hslTmp);
      const isCustomNonGreen = hslTmp.s > 0.18 && (hslTmp.h < 0.16 || hslTmp.h > 0.48);
      if (isCustomNonGreen) {
        innerCol = sourceColor.clone().multiplyScalar(0.62);
        midCol = sourceColor.clone().lerp(new THREE.Color(0xffffff), 0.08);
        tipCol = sourceColor.clone().lerp(new THREE.Color(0xfff6e5), 0.3);
      }
    }

    for (let i = 0; i < perTreeBudget && transforms.length < maxTotalClusters; i += 1) {
      sampler.sample(tempPos, tempNorm);
      worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
      worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

      const isCore = i < perTreeBudget * 0.30;
      const heightT = THREE.MathUtils.clamp((worldPos.y - cBox.min.y) / heightSpan, 0, 1);

      if (isCore) {
        // Shaded inner core filling the crown interior cleanly
        if (!isMergedMultiTree) {
          const corePull = 0.22 + Math.random() * 0.52;
          clusterPos.set(
            THREE.MathUtils.lerp(cCenter.x, worldPos.x, corePull),
            worldPos.y + (Math.random() - 0.45) * baseLeafScale * 0.24,
            THREE.MathUtils.lerp(cCenter.z, worldPos.z, corePull)
          );
        } else {
          const inset = baseLeafScale * (0.18 + Math.random() * 0.4);
          clusterPos.copy(worldPos).addScaledVector(worldNorm, -inset);
        }
      } else {
        // Organic rounded broadleaf crown lobes with subtle dappled light gaps
        const lobeNoise = organicNoise2D(worldPos.x * 2.4 + worldPos.y * 1.3, worldPos.z * 2.4 - worldPos.y * 1.1);
        const lobeOffset = (lobeNoise - 0.42) * baseLeafScale * 0.44;
        const outward = baseLeafScale * (-0.06 + Math.random() * 0.18) + lobeOffset;
        clusterPos.set(
          worldPos.x + worldNorm.x * outward + (Math.random() - 0.5) * baseLeafScale * 0.24,
          worldPos.y + worldNorm.y * outward * 0.65 + (Math.random() - 0.5) * baseLeafScale * 0.2,
          worldPos.z + worldNorm.z * outward + (Math.random() - 0.5) * baseLeafScale * 0.24
        );
      }

      const coreBoost = isCore ? 1.14 : 1.0;
      const s = baseLeafScale * coreBoost * (0.72 + Math.random() * 0.52);

      // Respect original volume base elevation so trunks remain cleanly visible underneath
      const minAllowedY = isMergedMultiTree
        ? worldPos.y - s * 0.14
        : cBox.min.y + s * 0.28;
      if (clusterPos.y < minAllowedY) {
        clusterPos.y = minAllowedY;
      }

      euler.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      quat.setFromEuler(euler);
      scale.set(s, s * (0.82 + Math.random() * 0.34), s);
      mat4.compose(clusterPos, quat, scale);
      transforms.push(mat4.clone());

      // Smooth outward & slightly upward canopy-volume normal for soft continuous volumetric shading
      if (!isMergedMultiTree) {
        radialDir.subVectors(clusterPos, cCenter);
        radialDir.y += heightSpan * 0.32;
        if (radialDir.lengthSq() < 1e-5) radialDir.set(0, 1, 0);
        radialDir.normalize();
      } else {
        radialDir.copy(worldNorm).add(new THREE.Vector3(0, 0.52, 0)).normalize();
      }
      canopyNormals.push(radialDir.x, radialDir.y, radialDir.z);

      // Warm broadleaf self-shading gradient: #4b7334 internal -> #6d9644 mid -> #8eb555 sunlit tips
      const radialOuter = isMergedMultiTree
        ? (isCore ? 0.16 : 0.86)
        : THREE.MathUtils.clamp(clusterPos.distanceTo(cCenter) / Math.max(effectiveRadius, 0.1), 0, 1);
      let exposure = heightT * 0.54 + radialOuter * 0.36 + Math.max(0, radialDir.y) * 0.1;
      if (isCore) exposure *= 0.42;
      exposure = THREE.MathUtils.clamp(exposure + (Math.random() - 0.5) * 0.13, 0, 1);

      if (exposure < 0.48) {
        workColor.copy(innerCol).lerp(midCol, exposure / 0.48);
      } else {
        workColor.copy(midCol).lerp(tipCol, (exposure - 0.48) / 0.52);
      }
      workColor.offsetHSL((Math.random() - 0.5) * 0.022, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.035);
      texturedColors.push(workColor.r, workColor.g, workColor.b);

      workClay.copy(clayInnerCol).lerp(clayTipCol, exposure);
      clayColors.push(workClay.r, workClay.g, workClay.b);
    }
  }

  if (transforms.length === 0) return 0;

  const foliageGeo = createFoliageClusterGeometry();
  foliageGeo.setAttribute(
    'aCanopyNormal',
    new THREE.InstancedBufferAttribute(new Float32Array(canopyNormals), 3)
  );
  const foliageMat = materialSystem.createCanopyFoliageMaterial();
  const instanced = new THREE.InstancedMesh(foliageGeo, foliageMat, transforms.length);
  if (foliageMat.userData?.customDepthMaterial) {
    instanced.customDepthMaterial = foliageMat.userData.customDepthMaterial;
  }
  instanced.name = 'Procedural_MAT_COPA_Broadleaf_Foliage';
  instanced.castShadow = true;
  instanced.receiveShadow = true;

  const texArr = new Float32Array(texturedColors);
  const clayArr = new Float32Array(clayColors);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < transforms.length; i += 1) {
    instanced.setMatrixAt(i, transforms[i]);
    tmpCol.setRGB(texArr[i * 3], texArr[i * 3 + 1], texArr[i * 3 + 2]);
    instanced.setColorAt(i, tmpCol);
  }
  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

  instanced.userData.originalMaterial = foliageMat;
  instanced.userData.isFoliage = true;
  instanced.userData.foliageType = 'broadleaf';
  instanced.userData.isGlass = false;
  instanced.userData.texturedInstanceColors = texArr;
  instanced.userData.clayInstanceColors = clayArr;
  parentGroup.add(instanced);
  if (onRegisterCanopyObject) onRegisterCanopyObject(instanced);

  return transforms.length;
}

