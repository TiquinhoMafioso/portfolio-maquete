import * as THREE from 'three';

export const DEFAULT_LIGHTING_CONFIG = Object.freeze({
  intensidadeLuzes: 1.0,
});

export const LIGHTING_INTENSITY_MIN = 0.3;
export const LIGHTING_INTENSITY_MAX = 2.0;

const MAX_REAL_LIGHTS = 14;

export function normalizeLightingConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsed = Number(src.intensidadeLuzes);
  const intensidadeLuzes = Number.isFinite(parsed)
    ? THREE.MathUtils.clamp(Math.round(parsed * 20) / 20, LIGHTING_INTENSITY_MIN, LIGHTING_INTENSITY_MAX)
    : DEFAULT_LIGHTING_CONFIG.intensidadeLuzes;
  return { intensidadeLuzes };
}

/**
 * Generates a soft optical radial glow texture (CanvasTexture) for streetlamp & interior halos.
 */
function createGlowSpriteTexture(innerHex, midHex, outerRgba) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, innerHex);
  grad.addColorStop(0.18, midHex);
  grad.addColorStop(0.48, outerRgba);
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Separates a merged fixture mesh (e.g., 4 streetlamp heads exported in a single .glb mesh)
 * into distinct spatial clusters using a 3D spatial hash + 26-neighbor flood fill.
 */
function extractSpatialClustersFromMesh(mesh, cellSize = 0.24) {
  const posAttr = mesh?.geometry?.attributes?.position;
  if (!posAttr || posAttr.count === 0) return [];

  mesh.updateMatrixWorld(true);
  const worldMat = mesh.matrixWorld;
  const v = new THREE.Vector3();

  // Map occupied 3D grid cells -> aggregate world bounds & vertex count
  const cells = new Map();
  const invCell = 1 / Math.max(cellSize, 0.05);
  const stride = posAttr.count > 12000 ? Math.ceil(posAttr.count / 12000) : 1;

  for (let i = 0; i < posAttr.count; i += stride) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(worldMat);
    const gx = Math.floor(v.x * invCell);
    const gy = Math.floor(v.y * invCell);
    const gz = Math.floor(v.z * invCell);
    const key = `${gx},${gy},${gz}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        gx,
        gy,
        gz,
        visited: false,
        box: new THREE.Box3(),
        sumX: 0,
        sumY: 0,
        sumZ: 0,
        count: 0,
      };
      cells.set(key, cell);
    }
    cell.box.expandByPoint(v);
    cell.sumX += v.x;
    cell.sumY += v.y;
    cell.sumZ += v.z;
    cell.count += 1;
  }

  // Connected-component flood fill across 26 adjacent 3D cells
  const clusters = [];
  for (const startCell of cells.values()) {
    if (startCell.visited) continue;
    startCell.visited = true;
    const queue = [startCell];
    const clusterBox = new THREE.Box3();
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let totalCount = 0;

    while (queue.length > 0) {
      const cur = queue.pop();
      clusterBox.union(cur.box);
      sumX += cur.sumX;
      sumY += cur.sumY;
      sumZ += cur.sumZ;
      totalCount += cur.count;

      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            if (dx === 0 && dy === 0 && dz === 0) continue;
            const nKey = `${cur.gx + dx},${cur.gy + dy},${cur.gz + dz}`;
            const nb = cells.get(nKey);
            if (nb && !nb.visited) {
              nb.visited = true;
              queue.push(nb);
            }
          }
        }
      }
    }

    if (totalCount > 0 && !clusterBox.isEmpty()) {
      const center = new THREE.Vector3(sumX / totalCount, sumY / totalCount, sumZ / totalCount);
      const size = clusterBox.getSize(new THREE.Vector3());
      clusters.push({ center, box: clusterBox, size, count: totalCount });
    }
  }

  return clusters;
}

/**
 * Merges fixture clusters that are closer than mergeDist (e.g., split halves of one luminaire).
 */
function mergeNearbyClusters(rawClusters, mergeDist = 0.36) {
  const merged = [];
  const mergeDistSq = mergeDist * mergeDist;

  for (const c of rawClusters) {
    let target = null;
    for (let i = 0; i < merged.length; i += 1) {
      if (merged[i].center.distanceToSquared(c.center) <= mergeDistSq) {
        target = merged[i];
        break;
      }
    }
    if (!target) {
      merged.push({
        center: c.center.clone(),
        box: c.box.clone(),
        size: c.size.clone(),
        count: c.count,
      });
    } else {
      const nextCount = target.count + c.count;
      target.center
        .multiplyScalar(target.count)
        .addScaledVector(c.center, c.count)
        .divideScalar(Math.max(nextCount, 1));
      target.box.union(c.box);
      target.box.getSize(target.size);
      target.count = nextCount;
    }
  }
  return merged;
}

/**
 * Selects up to maxCount spatially well-distributed clusters via greedy farthest-point sampling
 * so every streetlamp pole and interior zone gets coverage within safe WebGL uniform limits.
 */
function selectDistributedClusters(clusters, maxCount) {
  if (clusters.length <= maxCount) return clusters;
  const selected = [clusters[0]];
  const used = new Uint8Array(clusters.length);
  used[0] = 1;

  while (selected.length < maxCount) {
    let bestIdx = -1;
    let bestMinDistSq = -1;
    for (let i = 0; i < clusters.length; i += 1) {
      if (used[i]) continue;
      let minDistSq = Infinity;
      for (let j = 0; j < selected.length; j += 1) {
        const dSq = clusters[i].center.distanceToSquared(selected[j].center);
        if (dSq < minDistSq) minDistSq = dSq;
      }
      if (minDistSq > bestMinDistSq) {
        bestMinDistSq = minDistSq;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    used[bestIdx] = 1;
    selected.push(clusters[bestIdx]);
  }
  return selected;
}

/**
 * Modular Architectural Night Lighting System (MAT_LUZ_QUENTE, MAT_LUZ_FRIA & LUZ_).
 * Dependencies are passed explicitly; exposes update(), onModelDisposed() and dispose().
 */
export function createLightingSystem({
  registerSharedTexture = null,
  getModelRadius = () => 6,
} = {}) {
  const coolGlowTex = createGlowSpriteTexture(
    'rgba(246, 252, 255, 1.0)',
    'rgba(210, 234, 255, 0.78)',
    'rgba(170, 212, 255, 0.24)'
  );
  const warmGlowTex = createGlowSpriteTexture(
    'rgba(255, 248, 230, 0.95)',
    'rgba(255, 212, 148, 0.65)',
    'rgba(255, 178, 92, 0.18)'
  );
  if (registerSharedTexture) {
    registerSharedTexture(coolGlowTex);
    registerSharedTexture(warmGlowTex);
  }

  let lightingGroup = null;
  let warmMaterials = [];
  let coolMaterials = [];
  let lightEntries = []; // [{ light, baseIntensity, kind }]
  let haloEntries = [];  // [{ sprite, material, maxOpacity, baseScale, kind }]
  let glassEntries = []; // [{ mesh, material, origOpacity, origEnvMapIntensity, origDepthWrite, origCastShadow }]
  let hasWarmLights = false;
  let warmClusterCount = 0;
  let coolClusterCount = 0;
  let maxRealLightsLimit = MAX_REAL_LIGHTS;
  let lastNightFactor = 0;
  let lastIntensidadeLuzes = 1.0;
  let lastIsClayMode = false;

  function buildForModel({
    warmMeshes = [],
    coolMeshes = [],
    glassMeshes = [],
    modelRoot,
    modelBox = null,
  }) {
    onModelDisposed();
    if (!modelRoot) {
      return { warmClusters: 0, coolClusters: 0, pointLightCount: 0, haloCount: 0 };
    }

    lightingGroup = new THREE.Group();
    lightingGroup.name = 'ProceduralNightLighting';
    modelRoot.add(lightingGroup);

    const modelRadius = Math.max(getModelRadius ? getModelRadius() : 6, 2.5);
    const minGroundY = modelBox && !modelBox.isEmpty() ? modelBox.min.y + 0.08 : -999;

    const rawWarmClusters = [];
    const rawCoolClusters = [];

    // 1. Apply emissive architectural fixture materials & extract individual spatial clusters
    for (const node of warmMeshes) {
      const warmMat = new THREE.MeshStandardMaterial({
        color: 0xfff3de,
        emissive: new THREE.Color(0xffd79a), // ~2800K warm architectural fixture
        emissiveIntensity: 0.0,
        roughness: 0.22,
        metalness: 0.02,
        envMapIntensity: 0.25,
      });
      node.material = warmMat;
      node.userData.originalMaterial = warmMat;
      node.userData.isNightFixture = true;
      node.castShadow = false;
      warmMaterials.push(warmMat);

      const clusters = extractSpatialClustersFromMesh(node, 0.26);
      rawWarmClusters.push(...clusters);
    }

    for (const node of coolMeshes) {
      const coolMat = new THREE.MeshStandardMaterial({
        color: 0xedf6ff,
        emissive: new THREE.Color(0xdff0ff), // ~5000K crisp architectural streetlamp
        emissiveIntensity: 0.0,
        roughness: 0.18,
        metalness: 0.02,
        envMapIntensity: 0.28,
      });
      node.material = coolMat;
      node.userData.originalMaterial = coolMat;
      node.userData.isNightFixture = true;
      node.castShadow = false;
      coolMaterials.push(coolMat);

      const clusters = extractSpatialClustersFromMesh(node, 0.22);
      rawCoolClusters.push(...clusters);
    }

    const warmClusters = mergeNearbyClusters(rawWarmClusters, 0.42);
    const coolClusters = mergeNearbyClusters(rawCoolClusters, 0.36);
    warmClusterCount = warmClusters.length;
    coolClusterCount = coolClusters.length;
    hasWarmLights = warmClusters.length > 0;

    // 2. Add soft optical glow halo sprites on EVERY detected luminaire (zero uniform limit!)
    const addHaloSprite = (cluster, kind) => {
      const isCool = kind === 'cool';
      const tex = isCool ? coolGlowTex : warmGlowTex;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.name = isCool ? 'NightHalo_Cool' : 'NightHalo_Warm';
      sprite.visible = false;
      sprite.renderOrder = 3;

      const maxDim = Math.max(cluster.size.x, cluster.size.y, cluster.size.z);
      const baseScale = isCool
        ? THREE.MathUtils.clamp(maxDim * 2.5, 0.28, 0.64)
        : THREE.MathUtils.clamp(maxDim * 1.9, 0.22, 0.52);

      // Anchor slightly under the fixture lens so downward lamp housings don't hide the optical halo
      sprite.position.set(
        cluster.center.x,
        Math.max(cluster.box.min.y - (isCool ? 0.025 : 0.04), minGroundY),
        cluster.center.z
      );
      sprite.scale.set(baseScale, baseScale, 1);
      lightingGroup.add(sprite);

      haloEntries.push({
        sprite,
        material: mat,
        maxOpacity: isCool ? 0.86 : 0.44,
        baseScale,
        kind,
      });
    };

    for (const c of coolClusters) addHaloSprite(c, 'cool');
    for (const c of warmClusters) addHaloSprite(c, 'warm');

    // 3. Allocate real WebGL PointLights fairly across warm & cool clusters (capped at MAX_REAL_LIGHTS)
    const totalDetected = warmClusters.length + coolClusters.length;
    let warmBudget = warmClusters.length;
    let coolBudget = coolClusters.length;
    if (totalDetected > MAX_REAL_LIGHTS) {
      if (warmClusters.length > 0 && coolClusters.length > 0) {
        coolBudget = Math.min(coolClusters.length, Math.max(4, Math.round((coolClusters.length / totalDetected) * MAX_REAL_LIGHTS)));
        warmBudget = Math.min(warmClusters.length, MAX_REAL_LIGHTS - coolBudget);
        if (warmBudget + coolBudget < MAX_REAL_LIGHTS) {
          coolBudget = Math.min(coolClusters.length, MAX_REAL_LIGHTS - warmBudget);
        }
      } else {
        warmBudget = Math.min(warmClusters.length, MAX_REAL_LIGHTS);
        coolBudget = Math.min(coolClusters.length, MAX_REAL_LIGHTS);
      }
    }

    const chosenWarm = selectDistributedClusters(warmClusters, warmBudget);
    const chosenCool = selectDistributedClusters(coolClusters, coolBudget);

    // Streetlamp cool white light pools (~5000K #cfe6ff) displaced below lamp head (-0.11..-0.15 Y)
    const coolLightEntries = [];
    const coolDist = THREE.MathUtils.clamp(modelRadius * 0.62, 3.4, 5.8);
    for (const c of chosenCool) {
      const pt = new THREE.PointLight(0xcfe6ff, 0, coolDist, 1.65);
      const dropY = THREE.MathUtils.clamp(0.11 + c.size.y * 0.25, 0.09, 0.16);
      pt.position.set(
        c.center.x,
        Math.max(c.box.min.y - dropY, minGroundY + 0.18),
        c.center.z
      );
      pt.visible = false;
      lightingGroup.add(pt);
      coolLightEntries.push({ light: pt, baseIntensity: 4.6, kind: 'cool' });
    }

    // Architectural warm interior lights (~2800K #ffba68) displaced slightly below ceiling into open room
    const warmLightEntries = [];
    const warmDist = THREE.MathUtils.clamp(modelRadius * 0.78, 4.2, 7.2);
    for (const c of chosenWarm) {
      const pt = new THREE.PointLight(0xffba68, 0, warmDist, 1.65);
      const dropY = THREE.MathUtils.clamp(0.14 + c.size.y * 0.22, 0.11, 0.22);
      pt.position.set(
        c.center.x,
        Math.max(c.box.min.y - dropY, minGroundY + 0.12),
        c.center.z
      );
      pt.visible = false;
      lightingGroup.add(pt);
      warmLightEntries.push({ light: pt, baseIntensity: 5.4, kind: 'warm' });
    }

    // Interleave warm & cool PointLights so lower quality budgets preserve balanced interior & street lighting
    const maxPairLen = Math.max(warmLightEntries.length, coolLightEntries.length);
    for (let i = 0; i < maxPairLen; i += 1) {
      if (i < warmLightEntries.length) lightEntries.push(warmLightEntries[i]);
      if (i < coolLightEntries.length) lightEntries.push(coolLightEntries[i]);
    }

    // 4. Register nearby MAT_VIDRO / transparent glass meshes for clean nighttime interior legibility
    if (hasWarmLights && glassMeshes.length > 0) {
      const glassNearDistSq = 4.2 * 4.2;
      const gBox = new THREE.Box3();
      const gCenter = new THREE.Vector3();
      const seenMats = new Set();

      for (const gMesh of glassMeshes) {
        if (!gMesh?.isMesh) continue;
        gBox.setFromObject(gMesh);
        if (gBox.isEmpty()) continue;
        gBox.getCenter(gCenter);

        let isNearWarm = false;
        for (let i = 0; i < warmClusters.length; i += 1) {
          if (gCenter.distanceToSquared(warmClusters[i].center) <= glassNearDistSq) {
            isNearWarm = true;
            break;
          }
        }
        if (!isNearWarm) continue;

        const origMats = Array.isArray(gMesh.userData.originalMaterial)
          ? gMesh.userData.originalMaterial
          : [gMesh.userData.originalMaterial || gMesh.material];

        for (const mat of origMats) {
          if (!mat || seenMats.has(mat)) continue;
          seenMats.add(mat);
          glassEntries.push({
            mesh: gMesh,
            material: mat,
            origOpacity: typeof mat.opacity === 'number' ? mat.opacity : 0.45,
            origEnvMapIntensity: typeof mat.envMapIntensity === 'number' ? mat.envMapIntensity : 0.8,
            origDepthWrite: Boolean(mat.depthWrite),
            origCastShadow: Boolean(gMesh.castShadow),
          });
        }
      }
    }

    return {
      warmClusters: warmClusters.length,
      coolClusters: coolClusters.length,
      pointLightCount: lightEntries.length,
      haloCount: haloEntries.length,
    };
  }

  /**
   * Synchronizes fixture emissive glow, optical halos, PointLights, and nighttime glass clarity
   * with the 24h solar cycle (nightFactor 0..1) and optional ?dev=1 intensidadeLuzes (0.3..2.0).
   */
  function update(nightFactor, intensidadeLuzes = 1.0, isClayMode = false) {
    lastNightFactor = nightFactor;
    lastIntensidadeLuzes = intensidadeLuzes;
    lastIsClayMode = Boolean(isClayMode);

    const rawGlow = THREE.MathUtils.clamp(Number(nightFactor) || 0, 0, 1);
    const smoothGlow = rawGlow * rawGlow * (3 - 2 * rawGlow);
    const mult = THREE.MathUtils.clamp(Number(intensidadeLuzes) || 1.0, LIGHTING_INTENSITY_MIN, LIGHTING_INTENSITY_MAX);
    const isLit = !isClayMode && smoothGlow > 0.008;

    for (let i = 0; i < warmMaterials.length; i += 1) {
      const m = warmMaterials[i];
      m.emissiveIntensity = isLit ? smoothGlow * 3.1 * mult : 0.0;
      const targetToneMapped = !isLit;
      if (m.toneMapped !== targetToneMapped) {
        m.toneMapped = targetToneMapped;
        m.needsUpdate = true;
      }
    }

    for (let i = 0; i < coolMaterials.length; i += 1) {
      const m = coolMaterials[i];
      m.emissiveIntensity = isLit ? smoothGlow * 3.8 * mult : 0.0;
      const targetToneMapped = !isLit;
      if (m.toneMapped !== targetToneMapped) {
        m.toneMapped = targetToneMapped;
        m.needsUpdate = true;
      }
    }

    const activeLightLimit = Math.min(lightEntries.length, maxRealLightsLimit);
    for (let i = 0; i < lightEntries.length; i += 1) {
      const entry = lightEntries[i];
      const lightOn = isLit && i < activeLightLimit;
      entry.light.visible = lightOn;
      entry.light.intensity = lightOn ? smoothGlow * entry.baseIntensity * mult : 0.0;
    }

    for (let i = 0; i < haloEntries.length; i += 1) {
      const h = haloEntries[i];
      h.sprite.visible = isLit;
      if (isLit) {
        h.material.opacity = THREE.MathUtils.clamp(smoothGlow * h.maxOpacity * (0.65 + 0.35 * mult), 0, 1);
        const s = h.baseScale * (0.86 + 0.24 * Math.min(mult, 1.6));
        h.sprite.scale.set(s, s, 1);
      } else {
        h.material.opacity = 0.0;
      }
    }

    // Keep nearby architectural glass crisp & transparent at night so warm interior lighting reads cleanly
    for (let i = 0; i < glassEntries.length; i += 1) {
      const g = glassEntries[i];
      if (!isClayMode && smoothGlow > 0.02) {
        const targetNightOpacity = Math.min(g.origOpacity, 0.28);
        g.material.opacity = THREE.MathUtils.lerp(g.origOpacity, targetNightOpacity, smoothGlow);
        if ('envMapIntensity' in g.material) {
          g.material.envMapIntensity = THREE.MathUtils.lerp(g.origEnvMapIntensity, 0.16, smoothGlow);
        }
        g.material.depthWrite = false;
        g.mesh.castShadow = false;
      } else {
        g.material.opacity = g.origOpacity;
        if ('envMapIntensity' in g.material) {
          g.material.envMapIntensity = g.origEnvMapIntensity;
        }
        g.material.depthWrite = g.origDepthWrite;
        g.mesh.castShadow = g.origCastShadow;
      }
    }
  }

  function setMaxRealLights(maxLights) {
    const parsed = Number(maxLights);
    maxRealLightsLimit = Number.isFinite(parsed)
      ? THREE.MathUtils.clamp(Math.round(parsed), 0, MAX_REAL_LIGHTS)
      : MAX_REAL_LIGHTS;
    update(lastNightFactor, lastIntensidadeLuzes, lastIsClayMode);
  }

  function onModelDisposed() {
    lightingGroup = null;
    warmMaterials = [];
    coolMaterials = [];
    lightEntries = [];
    haloEntries = [];
    glassEntries = [];
    hasWarmLights = false;
    warmClusterCount = 0;
    coolClusterCount = 0;
  }

  function dispose() {
    onModelDisposed();
    coolGlowTex.dispose();
    warmGlowTex.dispose();
  }

  return {
    buildForModel,
    update,
    setMaxRealLights,
    onModelDisposed,
    dispose,
    getStats: () => ({
      warmClusters: warmClusterCount,
      coolClusters: coolClusterCount,
      pointLightCount: lightEntries.length,
      activePointLightLimit: maxRealLightsLimit,
      haloCount: haloEntries.length,
    }),
  };
}
