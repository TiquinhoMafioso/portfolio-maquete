// ============================================================================
// Riparian Shoreline Pebbles, Reeds & Cattails Scatter (js/shorelineScatter.js)
// Scatters wet pebbles, sedge tufts & cattails astride both MAT_AGUA margins.
// ============================================================================

import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { organicNoise2D } from './textures.js';
import { createReedGeometry, createCattailGeometry } from './shorelineGeometry.js';

// Scatter submerged/wet-shore pebbles and organic spaced riparian clusters (reeds + cattails) directly astride BOTH margins
export function scatterShorelineDetails(terrainMeshes, hydro, parentGroup, waterBankData = null, waterMeshes = null, { materialSystem } = {}) {
  if (terrainMeshes.length === 0 || !hydro?.hasWater) return { pebbles: 0, reeds: 0, cattails: 0 };

  const pebbleEntries = [];
  const reedTransforms = [];
  const cattailTransforms = [];
  const maxPebbles = 620;
  const maxReeds = 440;
  const maxCattails = 170;

  const tempPos = new THREE.Vector3();
  const tempNorm = new THREE.Vector3();
  const worldPos = new THREE.Vector3();
  const itemPos = new THREE.Vector3();
  const worldNorm = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const tangentU = new THREE.Vector3();
  const tangentV = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const rotY = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  const basePebbleRadius = 0.026;
  const bankRaycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const hitNormal = new THREE.Vector3();
  const hitNormMat = new THREE.Matrix3();
  const validWaterMeshes = Array.isArray(waterMeshes) ? waterMeshes : [];

  // Compute safe raycast ceiling above all shoreline terrain & water meshes
  let rayStartY = (hydro.waterMaxY ?? 0) + 4.0;
  for (const m of [...terrainMeshes, ...validWaterMeshes]) {
    m.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(m);
    if (!b.isEmpty() && b.max.y + 1.5 > rayStartY) {
      rayStartY = b.max.y + 1.5;
    }
  }

  const sampleSurfaceFrom = (meshes, wx, wz, refY) => {
    if (!meshes || meshes.length === 0) return null;
    rayOrigin.set(wx, rayStartY, wz);
    bankRaycaster.set(rayOrigin, rayDown);
    const hits = bankRaycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;
    let best = hits[0];
    let bestDiff = Math.abs(hits[0].point.y - refY);
    for (let h = 1; h < hits.length; h += 1) {
      const diff = Math.abs(hits[h].point.y - refY);
      if (diff < bestDiff) {
        best = hits[h];
        bestDiff = diff;
      }
    }
    if (best.face && best.object) {
      hitNormMat.getNormalMatrix(best.object.matrixWorld);
      hitNormal.copy(best.face.normal).applyMatrix3(hitNormMat).normalize();
      if (hitNormal.y < 0) hitNormal.negate();
    } else {
      hitNormal.set(0, 1, 0);
    }
    return { point: best.point, normal: hitNormal.clone() };
  };

  const sampleGroundAt = (wx, wz, refY) => sampleSurfaceFrom(terrainMeshes, wx, wz, refY);
  const sampleWaterSurfaceAt = (wx, wz, refY) => sampleSurfaceFrom(validWaterMeshes, wx, wz, refY);

  // Pass A: Bank-guided placement directly astride BOTH shorelines (bridges terrain & MAT_AGUA wet-earth seam)
  const bankSegments = waterBankData?.hasBanks ? waterBankData.bankSegments : [];
  if (bankSegments.length > 0) {
    const bankPebbleBudget = Math.floor(maxPebbles * 0.72);

    for (let s = 0; s < bankSegments.length; s += 1) {
      const seg = bankSegments[s];
      if (seg.len < 0.02) continue;

      const tx = (seg.bx - seg.ax) / seg.len;
      const tz = (seg.bz - seg.az) / seg.len;
      const nx = -tz;
      const nz = tx;
      const midX = (seg.ax + seg.bx) * 0.5;
      const midY = (seg.ay + seg.by) * 0.5;
      const midZ = (seg.az + seg.bz) * 0.5;

      // Determine which perpendicular side rises onto dry land (+outSign) vs water interior (-outSign)
      const hitPlus = sampleGroundAt(midX + nx * 0.14, midZ + nz * 0.14, midY);
      const hitMinus = sampleGroundAt(midX - nx * 0.14, midZ - nz * 0.14, midY);
      let outSign = 1;
      if (hitPlus && hitMinus) {
        outSign = hitPlus.point.y >= hitMinus.point.y ? 1 : -1;
      } else if (hitMinus && !hitPlus) {
        outSign = -1;
      } else if (!hitPlus && !hitMinus) {
        const wPlus = sampleWaterSurfaceAt(midX + nx * 0.12, midZ + nz * 0.12, midY);
        const wMinus = sampleWaterSurfaceAt(midX - nx * 0.12, midZ - nz * 0.12, midY);
        if (wPlus && !wMinus) outSign = -1;
      }
      const landNx = nx * outSign;
      const landNz = nz * outSign;

      // 1. Spaced organic riparian vegetation clusters (curved reeds + cattails) directly straddling the seam
      const vegStep = 0.078;
      const vegSteps = Math.max(1, Math.floor(seg.len / vegStep));
      for (let k = 0; k < vegSteps; k += 1) {
        if (reedTransforms.length >= maxReeds && cattailTransforms.length >= maxCattails) break;
        const frac = (k + 0.15 + Math.random() * 0.70) / vegSteps;
        const px = seg.ax + (seg.bx - seg.ax) * frac;
        const py = seg.ay + (seg.by - seg.ay) * frac;
        const pz = seg.az + (seg.bz - seg.az) * frac;

        // Multi-scale spatial noise guarantees organic spaced clumps with open clearings (never a uniform line)
        const clusterMacro = organicNoise2D(px * 0.92 + 11.4, pz * 0.92 - 6.8);
        const clusterMid = organicNoise2D(px * 2.35 - 3.9, pz * 2.35 + 8.2);
        const clusterScore = clusterMacro * 0.66 + clusterMid * 0.34;
        if (clusterScore < 0.41) continue;

        const spawnChance = THREE.MathUtils.clamp((clusterScore - 0.39) * 1.55, 0.14, 0.76);
        if (Math.random() > spawnChance) continue;

        // Spawn 2 to 5 curved marsh reed tufts directly across the seam [-0.13 water/mud side .. +0.10 damp bank]
        const tuftCount = 2 + Math.floor(Math.random() * 4);
        for (let c = 0; c < tuftCount && reedTransforms.length < maxReeds; c += 1) {
          const alongOff = (Math.random() - 0.5) * 0.14;
          const lateralOff = -0.13 + Math.random() * 0.23;
          const rx = px + tx * alongOff + landNx * lateralOff;
          const rz = pz + tz * alongOff + landNz * lateralOff;

          let rootY = null;
          const ground = sampleGroundAt(rx, rz, py);
          if (ground) {
            const dy = ground.point.y - py;
            if (dy >= -0.15 && dy <= 0.22) {
              rootY = Math.max(ground.point.y, py - 0.042) - 0.008;
            }
          }
          // When SketchUp terrain has a cutout under the river, seat water-edge reeds cleanly on the wet-mud / shallow rim
          if (rootY === null && lateralOff <= 0.025) {
            const wHit = sampleWaterSurfaceAt(rx, rz, py);
            if (wHit && Math.abs(wHit.point.y - py) < 0.12 && wHit.normal.y > 0.55) {
              rootY = wHit.point.y - 0.014;
            }
          }
          if (rootY === null) continue;

          itemPos.set(rx, rootY, rz);
          quat.setFromEuler(
            new THREE.Euler(
              (Math.random() - 0.5) * 0.14,
              Math.random() * Math.PI * 2,
              (Math.random() - 0.5) * 0.14
            )
          );
          const sY = 0.80 + Math.random() * 0.72 + (clusterMacro - 0.4) * 0.35;
          const sXZ = 0.82 + Math.random() * 0.46;
          scale.set(sXZ, THREE.MathUtils.clamp(sY, 0.74, 1.55), sXZ);
          mat4.compose(itemPos, quat, scale);
          reedTransforms.push(mat4.clone());
        }

        // Mix cattails (taboas) right along the water-earth transition [-0.145 shallow rim .. +0.065 damp bank]
        if (cattailTransforms.length < maxCattails && clusterMacro > 0.45 && Math.random() < 0.56) {
          const catCount = 1 + (Math.random() < 0.48 ? 1 : 0);
          for (let ct = 0; ct < catCount && cattailTransforms.length < maxCattails; ct += 1) {
            const alongOff = (Math.random() - 0.5) * 0.12;
            const lateralOff = -0.145 + Math.random() * 0.21;
            const cx = px + tx * alongOff + landNx * lateralOff;
            const cz = pz + tz * alongOff + landNz * lateralOff;

            let rootY = null;
            const ground = sampleGroundAt(cx, cz, py);
            if (ground) {
              const dy = ground.point.y - py;
              if (dy >= -0.15 && dy <= 0.18) {
                rootY = Math.max(ground.point.y, py - 0.05) - 0.008;
              }
            }
            if (rootY === null && lateralOff <= 0.025) {
              const wHit = sampleWaterSurfaceAt(cx, cz, py);
              if (wHit && Math.abs(wHit.point.y - py) < 0.12 && wHit.normal.y > 0.55) {
                rootY = wHit.point.y - 0.018;
              }
            }
            if (rootY === null) continue;

            itemPos.set(cx, rootY, cz);
            quat.setFromEuler(
              new THREE.Euler(
                (Math.random() - 0.5) * 0.16,
                Math.random() * Math.PI * 2,
                (Math.random() - 0.5) * 0.16
              )
            );
            const sY = 0.84 + Math.random() * 0.52;
            const sXZ = 0.88 + Math.random() * 0.34;
            scale.set(sXZ, sY, sXZ);
            mat4.compose(itemPos, quat, scale);
            cattailTransforms.push(mat4.clone());
          }
        }
      }

      // 2. Pebbles bridging the wet-earth seam & shallow water edge on BOTH sides of the channel
      const pebStep = 0.062;
      const pebSteps = Math.max(1, Math.floor(seg.len / pebStep));
      for (let k = 0; k < pebSteps && pebbleEntries.length < bankPebbleBudget; k += 1) {
        const frac = (k + Math.random()) / pebSteps;
        const px = seg.ax + (seg.bx - seg.ax) * frac;
        const py = seg.ay + (seg.by - seg.ay) * frac;
        const pz = seg.az + (seg.bz - seg.az) * frac;

        const gravelNoise = organicNoise2D(px * 1.6 + 4.1, pz * 1.6 - 2.7);
        if (Math.random() > 0.36 + gravelNoise * 0.50) continue;

        // Place ~62% directly across the wet seam / shallow rim (-0.18..+0.04) & ~38% on the damp shore (+0.04..+0.22)
        const isSeamOrShallow = Math.random() < 0.62;
        const lateralOff = isSeamOrShallow
          ? -0.18 + Math.random() * 0.22
          : 0.04 + Math.random() * 0.18;
        const sxPos = px + landNx * lateralOff + tx * (Math.random() - 0.5) * 0.08;
        const szPos = pz + landNz * lateralOff + tz * (Math.random() - 0.5) * 0.08;

        const isMedium = Math.random() < (0.19 + gravelNoise * 0.22);
        const s = isMedium ? 0.88 + Math.random() * 0.98 : 0.34 + Math.random() * 0.52;
        const sx = s * (1.05 + Math.random() * 0.48);
        const sy = s * (0.36 + Math.random() * 0.22);
        const sz = s * (0.84 + Math.random() * 0.38);

        let seatPos = null;
        let seatNorm = null;
        let isWetStone = lateralOff <= 0.05;

        const ground = sampleGroundAt(sxPos, szPos, py);
        if (ground && ground.normal.y >= 0.42) {
          const dy = ground.point.y - py;
          if (dy >= -0.32 && dy <= 0.22) {
            const embedDepth = basePebbleRadius * sy * 0.44;
            seatPos = ground.point.clone().addScaledVector(ground.normal, -embedDepth);
            seatNorm = ground.normal;
            isWetStone = dy <= 0.05;
          }
        }
        // Fallback onto MAT_AGUA wet-earth seam / shallow water shelf when terrain mesh is cut out under the river
        if (!seatPos && lateralOff <= 0.025) {
          const wHit = sampleWaterSurfaceAt(sxPos, szPos, py);
          if (wHit && Math.abs(wHit.point.y - py) < 0.12 && wHit.normal.y > 0.55) {
            // Stones near the muddy seam (-0.11..+0.02) protrude halfway out of wet earth; deeper ones sit nearly flush/submerged
            const embedFactor = lateralOff < -0.11 ? 0.68 : 0.48;
            seatPos = wHit.point.clone().addScaledVector(wHit.normal, -basePebbleRadius * sy * embedFactor);
            seatNorm = wHit.normal;
            isWetStone = true;
          }
        }
        if (!seatPos || !seatNorm) continue;

        quat.setFromUnitVectors(upVec, seatNorm);
        rotY.setFromEuler(
          new THREE.Euler(
            (Math.random() - 0.5) * 0.34,
            Math.random() * Math.PI * 2,
            (Math.random() - 0.5) * 0.34
          )
        );
        quat.multiply(rotY);

        scale.set(sx, sy, sz);
        mat4.compose(seatPos, quat, scale);
        pebbleEntries.push({ matrix: mat4.clone(), isWet: isWetStone });
      }
    }
  }

  // Pass B: Broad shoreline terrain scatter (supplements gravel pockets & fallback when bankSegments is absent)
  for (const mesh of terrainMeshes) {
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
    let sampler;
    try {
      sampler = new MeshSurfaceSampler(mesh).build();
    } catch {
      continue;
    }

    mesh.updateMatrixWorld(true);
    normalMatrix.getNormalMatrix(mesh.matrixWorld);

    const attempts = 5200;
    for (let i = 0; i < attempts; i += 1) {
      if (pebbleEntries.length >= maxPebbles && reedTransforms.length >= maxReeds) break;

      sampler.sample(tempPos, tempNorm);
      worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
      worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();

      if (worldNorm.y < 0.45) continue;
      const localHydro = hydro.sampleWaterLevelAt(worldPos.x, worldPos.z);
      if (!localHydro.hasLocalWater) continue;
      const dy = worldPos.y - localHydro.waterY;

      const bankPatch = organicNoise2D(worldPos.x * 1.35 + 4.1, worldPos.z * 1.35 - 2.7);
      const reedPatch = organicNoise2D(worldPos.x * 1.1 - 8.3, worldPos.z * 1.1 + 5.9);

      // Small and medium river pebbles embedded into shallow bed & wet shoreline (-0.28 to +0.22)
      if (dy >= -0.28 && dy <= 0.22 && pebbleEntries.length < maxPebbles && Math.random() < 0.24 + bankPatch * 0.52) {
        const isMediumStone = Math.random() < (0.18 + bankPatch * 0.22);
        const s = isMediumStone
          ? 0.92 + Math.random() * 1.05
          : 0.34 + Math.random() * 0.52;
        const sx = s * (1.05 + Math.random() * 0.45);
        const sy = s * (0.40 + Math.random() * 0.22);
        const sz = s * (0.85 + Math.random() * 0.35);

        const embedDepth = basePebbleRadius * sy * 0.42;
        itemPos.copy(worldPos).addScaledVector(worldNorm, -embedDepth);

        quat.setFromUnitVectors(upVec, worldNorm);
        rotY.setFromEuler(
          new THREE.Euler(
            (Math.random() - 0.5) * 0.35,
            Math.random() * Math.PI * 2,
            (Math.random() - 0.5) * 0.35
          )
        );
        quat.multiply(rotY);

        scale.set(sx, sy, sz);
        mat4.compose(itemPos, quat, scale);
        pebbleEntries.push({ matrix: mat4.clone(), isWet: dy <= 0.04 });
      }

      // Secondary sparse reed clumps only when bankSegments did not already populate the shoreline
      if (
        bankSegments.length === 0 &&
        dy >= -0.02 &&
        dy <= 0.22 &&
        reedTransforms.length < maxReeds &&
        reedPatch > 0.44 &&
        Math.random() < 0.08 + reedPatch * 0.14
      ) {
        tangentU.set(1, 0, 0);
        if (Math.abs(worldNorm.x) > 0.9) tangentU.set(0, 0, 1);
        tangentV.crossVectors(worldNorm, tangentU).normalize();
        tangentU.crossVectors(tangentV, worldNorm).normalize();

        const clumpCount = 2 + Math.floor(Math.random() * 4);
        for (let c = 0; c < clumpCount && reedTransforms.length < maxReeds; c += 1) {
          const spreadR = c === 0 ? 0 : 0.025 + Math.random() * 0.085;
          const spreadA = Math.random() * Math.PI * 2;
          itemPos
            .copy(worldPos)
            .addScaledVector(tangentU, Math.cos(spreadA) * spreadR)
            .addScaledVector(tangentV, Math.sin(spreadA) * spreadR)
            .addScaledVector(worldNorm, -0.006);

          quat.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
          const sY = 0.78 + Math.random() * 0.68;
          const sXZ = 0.78 + Math.random() * 0.46;
          scale.set(sXZ, sY, sXZ);
          mat4.compose(itemPos, quat, scale);
          reedTransforms.push(mat4.clone());
        }
      }
    }
  }

  if (pebbleEntries.length > 0) {
    const pebbleGeo = new THREE.IcosahedronGeometry(basePebbleRadius, 1);
    const instPebbles = new THREE.InstancedMesh(pebbleGeo, materialSystem.shared.pebbleMaterial, pebbleEntries.length);
    instPebbles.name = 'Procedural_Shore_Pebbles';
    instPebbles.castShadow = true;
    instPebbles.receiveShadow = true;

    const texturedColors = new Float32Array(pebbleEntries.length * 3);
    const clayColors = new Float32Array(pebbleEntries.length * 3);
    const tint = new THREE.Color();

    for (let i = 0; i < pebbleEntries.length; i += 1) {
      const entry = pebbleEntries[i];
      instPebbles.setMatrixAt(i, entry.matrix);
      const baseShade = entry.isWet ? 0.36 + Math.random() * 0.36 : 0.48 + Math.random() * 0.46;
      const warmth = (Math.random() - 0.5) * 0.06;
      tint.setRGB(baseShade + warmth, baseShade * 0.98, baseShade * 0.93 - warmth * 0.5);
      instPebbles.setColorAt(i, tint);
      texturedColors[i * 3] = tint.r;
      texturedColors[i * 3 + 1] = tint.g;
      texturedColors[i * 3 + 2] = tint.b;

      const clayShade = 0.81 + Math.random() * 0.11;
      clayColors[i * 3] = clayShade;
      clayColors[i * 3 + 1] = clayShade * 0.99;
      clayColors[i * 3 + 2] = clayShade * 0.96;
    }
    instPebbles.instanceMatrix.needsUpdate = true;
    if (instPebbles.instanceColor) instPebbles.instanceColor.needsUpdate = true;
    instPebbles.userData.originalMaterial = materialSystem.shared.pebbleMaterial;
    instPebbles.userData.isPathStone = true;
    instPebbles.userData.texturedInstanceColors = texturedColors;
    instPebbles.userData.clayInstanceColors = clayColors;
    instPebbles.userData.isGlass = false;
    parentGroup.add(instPebbles);
  }

  if (reedTransforms.length > 0) {
    const reedGeo = createReedGeometry();
    const reedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.24,
    });
    materialSystem.attachWindShader(reedMat, { amplitude: 0.028, heightRef: 0.18, mode: 'grass' });

    const instReeds = new THREE.InstancedMesh(reedGeo, reedMat, reedTransforms.length);
    instReeds.name = 'Procedural_Shore_Reeds';
    instReeds.castShadow = true;
    instReeds.receiveShadow = true;

    const texturedColors = new Float32Array(reedTransforms.length * 3);
    const clayColors = new Float32Array(reedTransforms.length * 3);
    const tint = new THREE.Color();

    for (let i = 0; i < reedTransforms.length; i += 1) {
      instReeds.setMatrixAt(i, reedTransforms[i]);
      const h = 0.21 + (Math.random() - 0.5) * 0.04;
      const s = 0.26 + Math.random() * 0.15;
      const l = 0.64 + Math.random() * 0.20;
      tint.setHSL(h, s, l);
      instReeds.setColorAt(i, tint);
      texturedColors[i * 3] = tint.r;
      texturedColors[i * 3 + 1] = tint.g;
      texturedColors[i * 3 + 2] = tint.b;

      const clayVal = 0.85 + Math.random() * 0.09;
      clayColors[i * 3] = clayVal;
      clayColors[i * 3 + 1] = clayVal * 0.99;
      clayColors[i * 3 + 2] = clayVal * 0.96;
    }
    instReeds.instanceMatrix.needsUpdate = true;
    if (instReeds.instanceColor) instReeds.instanceColor.needsUpdate = true;
    instReeds.userData.originalMaterial = reedMat;
    instReeds.userData.isMeadowScatter = true;
    instReeds.userData.texturedInstanceColors = texturedColors;
    instReeds.userData.clayInstanceColors = clayColors;
    instReeds.userData.isGlass = false;
    parentGroup.add(instReeds);
  }

  if (cattailTransforms.length > 0) {
    const cattailGeo = createCattailGeometry();
    const cattailMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.24,
    });
    materialSystem.attachWindShader(cattailMat, { amplitude: 0.032, heightRef: 0.24, mode: 'grass' });

    const instCattails = new THREE.InstancedMesh(cattailGeo, cattailMat, cattailTransforms.length);
    instCattails.name = 'Procedural_Shore_Cattails';
    instCattails.castShadow = true;
    instCattails.receiveShadow = true;

    const texturedColors = new Float32Array(cattailTransforms.length * 3);
    const clayColors = new Float32Array(cattailTransforms.length * 3);
    const tint = new THREE.Color();

    for (let i = 0; i < cattailTransforms.length; i += 1) {
      instCattails.setMatrixAt(i, cattailTransforms[i]);
      // Subtle neutral warm brightness variation so green leaves & reddish-brown spikes preserve natural hues
      const v = 0.88 + Math.random() * 0.22;
      const w = (Math.random() - 0.5) * 0.06;
      tint.setRGB(
        THREE.MathUtils.clamp(v + w, 0.72, 1.0),
        THREE.MathUtils.clamp(v, 0.72, 1.0),
        THREE.MathUtils.clamp(v - w * 0.6, 0.72, 1.0)
      );
      instCattails.setColorAt(i, tint);
      texturedColors[i * 3] = tint.r;
      texturedColors[i * 3 + 1] = tint.g;
      texturedColors[i * 3 + 2] = tint.b;

      const clayVal = 0.84 + Math.random() * 0.09;
      clayColors[i * 3] = clayVal;
      clayColors[i * 3 + 1] = clayVal * 0.99;
      clayColors[i * 3 + 2] = clayVal * 0.96;
    }
    instCattails.instanceMatrix.needsUpdate = true;
    if (instCattails.instanceColor) instCattails.instanceColor.needsUpdate = true;
    instCattails.userData.originalMaterial = cattailMat;
    instCattails.userData.isMeadowScatter = true;
    instCattails.userData.texturedInstanceColors = texturedColors;
    instCattails.userData.clayInstanceColors = clayColors;
    instCattails.userData.isGlass = false;
    parentGroup.add(instCattails);
  }

  return {
    pebbles: pebbleEntries.length,
    reeds: reedTransforms.length,
    cattails: cattailTransforms.length,
  };
}

