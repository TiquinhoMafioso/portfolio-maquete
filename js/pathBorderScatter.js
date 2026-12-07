// ============================================================================
// Trail Border Grass & Embedded Stone Scatter (js/pathBorderScatter.js)
// Organic edge transition tufts and sculpted stones along MAT_CAMINHO margins.
// ============================================================================

import * as THREE from 'three';
import { organicNoise2D, seededNoise2D } from './textures.js';

// Low-poly slightly flattened & organically sculpted stone/pebble geometry for MAT_CAMINHO edges
export function createPathStoneGeometry() {
  const baseRadius = 0.026;
  const geom = new THREE.IcosahedronGeometry(baseRadius, 1);
  const pos = geom.attributes.position;
  const v = new THREE.Vector3();

  // Deterministic per-position perturbation (identical across coincident vertices so stone stays watertight)
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x / baseRadius;
    const ny = v.y / baseRadius;
    const nz = v.z / baseRadius;
    const n1 = seededNoise2D(Math.round(nx * 20) * 1.73 + 4.1, Math.round(nz * 20) * 2.17 + Math.round(ny * 20) * 0.91);
    const n2 = seededNoise2D(Math.round(ny * 20) * 3.11 - 2.4, Math.round(nx * 20) * 1.37 + Math.round(nz * 20) * 1.59);
    const radialScale = 0.80 + n1 * 0.28 + (n2 - 0.5) * 0.14;

    v.x *= radialScale * 1.12;
    v.z *= radialScale * 0.96;
    // Slightly flattened river-worn profile with a flatter underside so stones seat solidly into soil
    v.y *= radialScale * (v.y < 0 ? 0.50 : 0.66);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geom.computeVertexNormals();
  return geom;
}

// Scatter sparse low encroaching grass tufts & clustered embedded stones/gravel along MAT_CAMINHO borders
// Keeps the walking centerline completely unobstructed while erasing any hard edge against MAT_GRAMA.
export function scatterPathBorderDetails(pathMeshes, grassMeshes, pathData, parentGroup, { grassSystem, rockTextures, onRegisterGrassObject } = {}) {
  if (!pathData?.hasPath || !pathData.boundarySegments || pathData.boundarySegments.length === 0) {
    return { borderGrass: 0, borderStones: 0 };
  }

  const segments = pathData.boundarySegments;
  const totalPerim = Math.max(pathData.totalPerimeter || 0, 0.1);
  const blendWidth = pathData.blendWidth || 0.18;
  const surfaceTargets = [...pathMeshes, ...grassMeshes];
  if (surfaceTargets.length === 0) return { borderGrass: 0, borderStones: 0 };

  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const normalMat = new THREE.Matrix3();
  const hitNormal = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();
  const rotEuler = new THREE.Euler();
  const rotQuat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  const sampleGroundAt = (x, z, refY) => {
    rayOrigin.set(x, refY + 0.55, z);
    raycaster.set(rayOrigin, rayDown);
    raycaster.far = 1.4;
    const hits = raycaster.intersectObjects(surfaceTargets, false);
    if (hits.length === 0) return null;

    let best = hits[0];
    let bestDiff = Math.abs(best.point.y - refY);
    for (let i = 1; i < hits.length; i += 1) {
      const diff = Math.abs(hits[i].point.y - refY);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = hits[i];
      }
    }

    if (best.face) {
      normalMat.getNormalMatrix(best.object.matrixWorld);
      hitNormal.copy(best.face.normal).applyMatrix3(normalMat).normalize();
      if (hitNormal.y < 0) hitNormal.negate();
    } else {
      hitNormal.set(0, 1, 0);
    }
    if (hitNormal.y < 0.45) return null;
    return { point: best.point, normal: hitNormal };
  };

  // 1. Sparse, lower encroaching border grass tufts along the transition strip
  const borderGrassTransforms = [];
  const borderGrassPositions = [];
  const maxBorderGrass = Math.min(2600, Math.max(360, Math.round(totalPerim * 58)));
  const grassStep = Math.max(0.055, totalPerim / Math.max(maxBorderGrass * 0.62, 1));

  // 2. Clustered organic margin stones + tiny scattered rim gravel along both edges
  const stoneTransforms = [];
  const stoneTypes = []; // 0 = margin stone, 1 = tiny rim gravel
  const maxBorderStones = Math.min(720, Math.max(110, Math.round(totalPerim * 17)));
  const stoneStep = Math.max(0.095, totalPerim / Math.max(maxBorderStones * 0.55, 1));
  const maxInwardGrass = Math.min(blendWidth * 0.72, 0.21);
  const maxInwardStone = Math.min(blendWidth * 0.48, 0.145);
  const maxInwardGravel = Math.min(blendWidth * 0.64, 0.185);

  const hasGrassOnSite = grassMeshes.length > 0;

  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const seg = segments[sIdx];
    const tx = (seg.bx - seg.ax) / seg.len;
    const tz = (seg.bz - seg.az) / seg.len;

    // Pass A: Encroaching border grass tufts (only when the model has MAT_GRAMA)
    if (hasGrassOnSite && borderGrassTransforms.length < maxBorderGrass) {
      const steps = Math.max(1, Math.ceil(seg.len / grassStep));
      for (let k = 0; k < steps && borderGrassTransforms.length < maxBorderGrass; k += 1) {
        const u = (k + Math.random()) / steps;
        const bx = seg.ax + (seg.bx - seg.ax) * u;
        const by = seg.ay + (seg.by - seg.ay) * u;
        const bz = seg.az + (seg.bz - seg.az) * u;

        // Spatial noise creates irregular advancing grass tongues instead of a uniform hedge
        const patchN = organicNoise2D(bx * 2.5 + 3.7, bz * 2.5 - 6.1);
        const fineN = organicNoise2D(bx * 6.8 - 4.2, bz * 6.8 + 9.3);
        const density = patchN * 0.68 + fineN * 0.32;
        if (density < 0.34 || Math.random() > density * 0.92) continue;

        const clumpCount = density > 0.62 ? (2 + (Math.random() < 0.45 ? 1 : 0)) : (Math.random() < 0.55 ? 2 : 1);
        for (let c = 0; c < clumpCount && borderGrassTransforms.length < maxBorderGrass; c += 1) {
          // Span slightly outside (-0.075 on MAT_GRAMA) to slightly inside (+maxInwardGrass on MAT_CAMINHO)
          const alongJitter = (Math.random() - 0.5) * 0.07;
          const lateral = THREE.MathUtils.lerp(-0.075, maxInwardGrass * (0.45 + 0.55 * patchN), Math.pow(Math.random(), 0.85));
          const wx = bx + seg.nx * lateral + tx * alongJitter;
          const wz = bz + seg.nz * lateral + tz * alongJitter;

          // Never obstruct the compacted pedestrian walking centerline
          const pInfo = pathData.sampleAt(wx, wz);
          if (pInfo.inPath && pInfo.centerCompact > 0.16) continue;

          const hit = sampleGroundAt(wx, wz, by);
          if (!hit) continue;

          pos.copy(hit.point).addScaledVector(hit.normal, -0.004);
          quat.setFromUnitVectors(upVec, hit.normal);
          rotQuat.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
          quat.multiply(rotQuat);

          // Taper shorter the further inward onto compacted dirt
          const inwardFactor = THREE.MathUtils.clamp(lateral / Math.max(maxInwardGrass, 0.05), 0, 1);
          const sXZ = (0.56 + Math.random() * 0.38) * THREE.MathUtils.lerp(1.0, 0.72, inwardFactor);
          const sY = (0.30 + Math.random() * 0.34) * THREE.MathUtils.lerp(1.0, 0.56, inwardFactor);
          scale.set(sXZ, sY, sXZ);
          mat4.compose(pos, quat, scale);

          borderGrassTransforms.push(mat4.clone());
          borderGrassPositions.push([wx, wz]);
        }
      }
    }

    // Pass B: Clustered organic margin stones + tiny scattered rim pebbles
    if (stoneTransforms.length < maxBorderStones) {
      const steps = Math.max(1, Math.ceil(seg.len / stoneStep));
      for (let k = 0; k < steps && stoneTransforms.length < maxBorderStones; k += 1) {
        const u = (k + Math.random()) / steps;
        const bx = seg.ax + (seg.bx - seg.ax) * u;
        const by = seg.ay + (seg.by - seg.ay) * u;
        const bz = seg.az + (seg.bz - seg.az) * u;

        // Grouped irregular stone pockets along the trail sides
        const pocketN = organicNoise2D(bx * 1.85 + 13.7, bz * 1.85 - 9.4);
        const microN = organicNoise2D(bx * 5.4 - 7.1, bz * 5.4 + 2.8);
        const isPocket = pocketN > 0.44;
        const acceptProb = isPocket ? 0.34 + (pocketN - 0.44) * 0.95 : 0.08 + microN * 0.12;
        if (Math.random() > acceptProb) continue;

        const clusterSize = isPocket ? (2 + Math.floor(Math.random() * 4)) : 1;
        for (let c = 0; c < clusterSize && stoneTransforms.length < maxBorderStones; c += 1) {
          const isTinyGravel = c > 1 || (!isPocket && Math.random() < 0.62) || Math.random() < 0.34;
          const alongJitter = (Math.random() - 0.5) * (isPocket ? 0.14 : 0.09);
          const lateral = isTinyGravel
            ? THREE.MathUtils.lerp(-0.04, maxInwardGravel, Math.random())
            : THREE.MathUtils.lerp(-0.075, maxInwardStone, Math.pow(Math.random(), 0.95));

          const wx = bx + seg.nx * lateral + tx * alongJitter;
          const wz = bz + seg.nz * lateral + tz * alongJitter;

          const pInfo = pathData.sampleAt(wx, wz);
          if (pInfo.inPath && pInfo.centerCompact > (isTinyGravel ? 0.22 : 0.14)) continue;

          const hit = sampleGroundAt(wx, wz, by);
          if (!hit) continue;

          let sx;
          let sy;
          let sz;
          if (isTinyGravel) {
            const g = 0.28 + Math.random() * 0.34;
            sx = g * (0.95 + Math.random() * 0.45);
            sy = g * (0.48 + Math.random() * 0.28);
            sz = g * (0.85 + Math.random() * 0.4);
          } else {
            const baseS = (c === 0 && pocketN > 0.62)
              ? 1.05 + Math.random() * 0.72
              : 0.62 + Math.random() * 0.68;
            sx = baseS * (1.02 + Math.random() * 0.48);
            sy = baseS * (0.48 + Math.random() * 0.32);
            sz = baseS * (0.84 + Math.random() * 0.42);
          }

          // Firmly embed ~42% of stone height into the ground along -normal so zero stones float or snag feet
          const embedDepth = 0.026 * sy * 0.42;
          pos.copy(hit.point).addScaledVector(hit.normal, -embedDepth);

          quat.setFromUnitVectors(upVec, hit.normal);
          rotEuler.set(
            (Math.random() - 0.5) * 0.34,
            Math.random() * Math.PI * 2,
            (Math.random() - 0.5) * 0.34
          );
          rotQuat.setFromEuler(rotEuler);
          quat.multiply(rotQuat);

          scale.set(sx, sy, sz);
          mat4.compose(pos, quat, scale);

          stoneTransforms.push(mat4.clone());
          stoneTypes.push(isTinyGravel ? 1 : 0);
        }
      }
    }
  }

  // Build InstancedMesh for encroaching border grass tufts (synced with js/grass.js & activeProjectConfig)
  if (borderGrassTransforms.length > 0) {
    const borderEntries = borderGrassTransforms.map((matrix, idx) => ({
      matrix,
      pos: borderGrassPositions[idx],
    }));
    for (let i = borderEntries.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = borderEntries[i];
      borderEntries[i] = borderEntries[j];
      borderEntries[j] = tmp;
    }

    const tuftGeo = grassSystem.createTuftGeometry('border');
    const borderGrassMat = grassSystem.createGrassMaterial({ windScale: 0.72, cacheTag: 'border' });
    const instBorderGrass = new THREE.InstancedMesh(tuftGeo, borderGrassMat, borderEntries.length);
    instBorderGrass.name = 'Procedural_MAT_CAMINHO_BorderGrass';
    instBorderGrass.castShadow = false;
    instBorderGrass.receiveShadow = true;

    const texCols = new Float32Array(borderEntries.length * 3);
    const clayCols = new Float32Array(borderEntries.length * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < borderEntries.length; i += 1) {
      instBorderGrass.setMatrixAt(i, borderEntries[i].matrix);
      const [gx, gz] = borderEntries[i].pos;
      const patch = organicNoise2D(gx * 0.72 + 3.2, gz * 0.72 - 1.9);
      const h = THREE.MathUtils.lerp(0.18, 0.26, patch) + (Math.random() - 0.5) * 0.025;
      const s = THREE.MathUtils.lerp(0.08, 0.20, patch) + (Math.random() - 0.5) * 0.04;
      const l = THREE.MathUtils.lerp(0.80, 0.96, patch) + (Math.random() - 0.5) * 0.08;
      tint.setHSL(h, THREE.MathUtils.clamp(s, 0.05, 0.26), THREE.MathUtils.clamp(l, 0.70, 0.98));
      instBorderGrass.setColorAt(i, tint);

      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;

      const cL = 0.87 + Math.random() * 0.07;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.96;
    }
    instBorderGrass.instanceMatrix.needsUpdate = true;
    if (instBorderGrass.instanceColor) instBorderGrass.instanceColor.needsUpdate = true;

    instBorderGrass.userData.originalMaterial = borderGrassMat;
    instBorderGrass.userData.isMeadowScatter = true;
    instBorderGrass.userData.isGlass = false;
    instBorderGrass.userData.isProceduralScatter = true;
    instBorderGrass.userData.texturedInstanceColors = texCols;
    instBorderGrass.userData.clayInstanceColors = clayCols;
    parentGroup.add(instBorderGrass);
    if (onRegisterGrassObject) onRegisterGrassObject(instBorderGrass);
    grassSystem.registerExternalGrassMesh(instBorderGrass, borderEntries.length);
  }

  // Build InstancedMesh for margin stones & rim gravel (with full Maquete Branca color swap)
  if (stoneTransforms.length > 0) {
    const stoneGeo = createPathStoneGeometry();
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap: rockTextures.bumpMap,
      bumpScale: 0.008,
      envMapIntensity: 0.24,
    });

    const instStones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneTransforms.length);
    instStones.name = 'Procedural_MAT_CAMINHO_BorderStones';
    instStones.castShadow = true;
    instStones.receiveShadow = true;

    const paletteHex = [0x7d7870, 0x948e84, 0x66615b];
    const texturedColors = new Float32Array(stoneTransforms.length * 3);
    const clayColors = new Float32Array(stoneTransforms.length * 3);
    const col = new THREE.Color();

    for (let i = 0; i < stoneTransforms.length; i += 1) {
      instStones.setMatrixAt(i, stoneTransforms[i]);
      const baseHex = paletteHex[Math.floor(Math.random() * paletteHex.length)];
      col.setHex(baseHex);
      const jitter = (Math.random() - 0.5) * 0.09 + (stoneTypes[i] === 1 ? 0.03 : 0);
      col.offsetHSL((Math.random() - 0.5) * 0.015, (Math.random() - 0.5) * 0.03, jitter);
      instStones.setColorAt(i, col);

      texturedColors[i * 3] = col.r;
      texturedColors[i * 3 + 1] = col.g;
      texturedColors[i * 3 + 2] = col.b;

      // Neutral architectural stone tones for Maquete Branca (slightly darker than #edeae2 ground for crisp reading)
      const clayL = 0.80 + Math.random() * 0.08;
      col.setRGB(clayL, clayL * 0.985, clayL * 0.955);
      clayColors[i * 3] = col.r;
      clayColors[i * 3 + 1] = col.g;
      clayColors[i * 3 + 2] = col.b;
    }

    instStones.instanceMatrix.needsUpdate = true;
    if (instStones.instanceColor) instStones.instanceColor.needsUpdate = true;

    instStones.userData.originalMaterial = stoneMat;
    instStones.userData.isPathStone = true;
    instStones.userData.isGlass = false;
    instStones.userData.texturedInstanceColors = texturedColors;
    instStones.userData.clayInstanceColors = clayColors;
    parentGroup.add(instStones);
  }

  return {
    borderGrass: borderGrassTransforms.length,
    borderStones: stoneTransforms.length,
  };
}

