// ============================================================================
// Bioretention Rain Garden Dense Vegetation System (js/rainGardenVegetation.js)
// Submódulo de js/grass.js para MAT_JARDIM_CHUVA e jardins de chuva centrais
// automáticos em MAT_PASSEIO_URBANO: gramíneas altas, folhagens ornamentais
// em roseta e pequenos pontos floridos com descarte determinístico.
// ============================================================================

import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

/**
 * Procedural broadleaf ornamental rain-garden foliage clump geometry
 * (9 curved arched strap/broad leaves with aBladeT / aBladeSeed / aBladeSide
 * attributes compatible with createPainterlyGrassMaterial wind & SSS).
 */
export function createRainGardenFoliageGeometry() {
  const positions = [];
  const normals = [];
  const bladeTs = [];
  const bladeSeeds = [];
  const bladeSides = [];

  const leafSpecs = [
    { angle: 0.15, offsetR: 0.008, h: 0.135, w: 0.022, arch: 0.078, seed: 0.11 },
    { angle: 0.92, offsetR: 0.015, h: 0.118, w: 0.020, arch: 0.088, seed: 0.24 },
    { angle: 1.74, offsetR: 0.011, h: 0.148, w: 0.024, arch: 0.072, seed: 0.37 },
    { angle: 2.51, offsetR: 0.019, h: 0.105, w: 0.019, arch: 0.094, seed: 0.49 },
    { angle: 3.30, offsetR: 0.012, h: 0.140, w: 0.023, arch: 0.080, seed: 0.62 },
    { angle: 4.12, offsetR: 0.017, h: 0.122, w: 0.021, arch: 0.086, seed: 0.75 },
    { angle: 4.95, offsetR: 0.010, h: 0.152, w: 0.024, arch: 0.068, seed: 0.86 },
    { angle: 5.72, offsetR: 0.018, h: 0.112, w: 0.020, arch: 0.092, seed: 0.94 },
    { angle: 2.12, offsetR: 0.005, h: 0.162, w: 0.018, arch: 0.044, seed: 0.31 },
  ];

  const pushVert = (pos, norm, t, seed, side) => {
    positions.push(pos[0], pos[1], pos[2]);
    normals.push(norm[0], norm[1], norm[2]);
    bladeTs.push(t);
    bladeSeeds.push(seed);
    bladeSides.push(side[0], side[1], side[2]);
  };

  const zeroSide = [0, 0, 0];
  for (const spec of leafSpecs) {
    const cosA = Math.cos(spec.angle);
    const sinA = Math.sin(spec.angle);
    const perpX = -sinA;
    const perpZ = cosA;
    const cx = cosA * spec.offsetR;
    const cz = sinA * spec.offsetR;

    // Broad elliptic leaf profile: narrow stem -> full mid-belly -> pointed tip
    const w0 = spec.w * 0.42;
    const w1 = spec.w * 1.0;
    const w2 = spec.w * 0.64;

    const a1 = spec.arch * 0.22;
    const a2 = spec.arch * 0.64;
    const a3 = spec.arch;

    const y1 = spec.h * 0.38;
    const y2 = spec.h * 0.78;
    const y3 = spec.h * 0.94; // graceful droop at tip

    const s0L = [-w0 * perpX, 0, -w0 * perpZ];
    const s0R = [w0 * perpX, 0, w0 * perpZ];
    const s1L = [-w1 * perpX, 0, -w1 * perpZ];
    const s1R = [w1 * perpX, 0, w1 * perpZ];
    const s2L = [-w2 * perpX, 0, -w2 * perpZ];
    const s2R = [w2 * perpX, 0, w2 * perpZ];

    const p0L = [cx + s0L[0], 0, cz + s0L[2]];
    const p0R = [cx + s0R[0], 0, cz + s0R[2]];
    const p1L = [cx + cosA * a1 + s1L[0], y1, cz + sinA * a1 + s1L[2]];
    const p1R = [cx + cosA * a1 + s1R[0], y1, cz + sinA * a1 + s1R[2]];
    const p2L = [cx + cosA * a2 + s2L[0], y2, cz + sinA * a2 + s2L[2]];
    const p2R = [cx + cosA * a2 + s2R[0], y2, cz + sinA * a2 + s2R[2]];
    const p3Tip = [cx + cosA * a3, y3, cz + sinA * a3];

    const n0 = [cosA * 0.35, 0.92, sinA * 0.35];
    const n1 = [cosA * 0.24, 0.96, sinA * 0.24];
    const n2 = [cosA * 0.14, 0.98, sinA * 0.14];

    pushVert(p0L, n0, 0.0, spec.seed, s0L);
    pushVert(p0R, n0, 0.0, spec.seed, s0R);
    pushVert(p1R, n1, 0.38, spec.seed, s1R);
    pushVert(p0L, n0, 0.0, spec.seed, s0L);
    pushVert(p1R, n1, 0.38, spec.seed, s1R);
    pushVert(p1L, n1, 0.38, spec.seed, s1L);

    pushVert(p1L, n1, 0.38, spec.seed, s1L);
    pushVert(p1R, n1, 0.38, spec.seed, s1R);
    pushVert(p2R, n2, 0.78, spec.seed, s2R);
    pushVert(p1L, n1, 0.38, spec.seed, s1L);
    pushVert(p2R, n2, 0.78, spec.seed, s2R);
    pushVert(p2L, n2, 0.78, spec.seed, s2L);

    pushVert(p2L, n2, 0.78, spec.seed, s2L);
    pushVert(p2R, n2, 0.78, spec.seed, s2R);
    pushVert(p3Tip, n2, 1.0, spec.seed, zeroSide);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('aBladeT', new THREE.Float32BufferAttribute(bladeTs, 1));
  geom.setAttribute('aBladeSeed', new THREE.Float32BufferAttribute(bladeSeeds, 1));
  geom.setAttribute('aBladeSide', new THREE.Float32BufferAttribute(bladeSides, 3));
  return geom;
}

function pointToEdgesDistXZ(px, pz, edges) {
  let minSq = Infinity;
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    const abx = e.bx - e.ax;
    const abz = e.bz - e.az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 1e-8 ? THREE.MathUtils.clamp(((px - e.ax) * abx + (pz - e.az) * abz) / lenSq, 0, 1) : 0;
    const dx = px - (e.ax + abx * t);
    const dz = pz - (e.az + abz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

function computeMeshSurfaceAreaXZ(mesh) {
  const pos = mesh?.geometry?.attributes?.position;
  if (!pos) return 0;
  mesh.updateMatrixWorld(true);
  const wm = mesh.matrixWorld;
  const index = mesh.geometry.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let area = 0;
  for (let t = 0; t < triCount; t += 1) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(wm);
    b.fromBufferAttribute(pos, i1).applyMatrix4(wm);
    c.fromBufferAttribute(pos, i2).applyMatrix4(wm);
    area += Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) * 0.5;
  }
  return area;
}

/**
 * Scatters dense bioretention rain-garden flora over MAT_JARDIM_CHUVA or
 * automatic central rain-garden beds: tall ornamental sedges/grasses,
 * broadleaf foliage clumps and subtle accent flower blooms.
 */
export function buildRainGardenVegetationSet({
  meshes = [],
  borderEdges = [],
  modelScale = 1.0,
  parentGroup,
  treeSoilData = null,
  createGrassTuftGeometry,
  createWildflowerGeometry,
  createPainterlyGrassMaterial,
  organicNoise2D,
  sharedAnimUniforms,
  tagPrefix = 'MAT_JARDIM_CHUVA',
}) {
  if (!meshes || meshes.length === 0 || !parentGroup) {
    return { entries: [], totalCount: 0, dispose: () => {} };
  }

  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const invScale = 1.0 / safeScale;
  const borderInset = 0.095 * safeScale;
  const featherEnd = 0.24 * safeScale;

  const grassPool = [];
  const foliagePool = [];
  const flowerPool = [];

  const maxGrass = 3400;
  const maxFoliage = 1200;
  const maxFlowers = 520;

  const tempPos = new THREE.Vector3();
  const tempNorm = new THREE.Vector3();
  const worldPos = new THREE.Vector3();
  const worldNorm = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();
  const rotY = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  for (const mesh of meshes) {
    if (!mesh?.geometry?.attributes?.position) continue;
    let sampler;
    try {
      sampler = new MeshSurfaceSampler(mesh).build();
    } catch {
      continue;
    }

    const areaWorld = computeMeshSurfaceAreaXZ(mesh);
    if (areaWorld < 1e-4) continue;
    const areaSqM = areaWorld * invScale * invScale;
    normalMatrix.getNormalMatrix(mesh.matrixWorld);

    const grassTarget = Math.min(maxGrass - grassPool.length, Math.max(60, Math.round(areaSqM * 26)));
    const foliageTarget = Math.min(maxFoliage - foliagePool.length, Math.max(24, Math.round(areaSqM * 10)));
    const flowerTarget = Math.min(maxFlowers - flowerPool.length, Math.max(12, Math.round(areaSqM * 4.5)));

    const totalTarget = grassTarget + foliageTarget + flowerTarget;
    const maxAttempts = totalTarget * 5;
    let gAcc = 0;
    let fAcc = 0;
    let flAcc = 0;

    for (let a = 0; a < maxAttempts && (gAcc < grassTarget || fAcc < foliageTarget || flAcc < flowerTarget); a += 1) {
      sampler.sample(tempPos, tempNorm);
      worldPos.copy(tempPos).applyMatrix4(mesh.matrixWorld);
      worldNorm.copy(tempNorm).applyMatrix3(normalMatrix).normalize();
      if (worldNorm.y < 0.65) continue;

      let edgeMul = 1.0;
      if (borderEdges.length > 0) {
        const d = pointToEdgesDistXZ(worldPos.x, worldPos.z, borderEdges);
        if (d < borderInset) continue;
        edgeMul = THREE.MathUtils.lerp(0.62, 1.0, THREE.MathUtils.smoothstep(d, borderInset, featherEnd));
      }

      if (treeSoilData?.hasTrees) {
        const soil = treeSoilData.sampleAt(worldPos.x, worldPos.z);
        if (soil && soil.inTrunk) continue;
      }

      const patchN = organicNoise2D(worldPos.x * 1.35 + 3.1, worldPos.z * 1.35 - 6.7);
      quat.setFromUnitVectors(upVec, worldNorm);
      rotY.setFromAxisAngle(upVec, Math.random() * Math.PI * 2);
      quat.multiply(rotY);

      const sinkPos = worldPos.clone().addScaledVector(worldNorm, -0.004 * safeScale);

      if (gAcc < grassTarget) {
        const sXZ = (0.95 + Math.random() * 0.42) * (0.85 + 0.15 * edgeMul);
        const sY = (1.05 + Math.random() * 0.55) * THREE.MathUtils.lerp(0.86, 1.24, patchN) * edgeMul;
        scale.set(sXZ, sY, sXZ);
        mat4.compose(sinkPos, quat, scale);
        grassPool.push({ matrix: mat4.clone(), x: worldPos.x, z: worldPos.z });
        gAcc += 1;
      } else if (fAcc < foliageTarget) {
        // Group ornamental broadleaf rosettes into lush botanical pockets
        if (patchN < 0.34 && Math.random() > 0.35) continue;
        const sXZ = (0.92 + Math.random() * 0.48) * (0.82 + 0.18 * edgeMul);
        const sY = (0.95 + Math.random() * 0.45) * edgeMul;
        scale.set(sXZ, sY, sXZ);
        mat4.compose(sinkPos, quat, scale);
        foliagePool.push({ matrix: mat4.clone(), x: worldPos.x, z: worldPos.z });
        fAcc += 1;
      } else if (flAcc < flowerTarget) {
        const bloomN = organicNoise2D(worldPos.x * 2.1 - 7.3, worldPos.z * 2.1 + 4.9);
        if (bloomN < 0.44) continue;
        const sXZ = 0.95 + Math.random() * 0.45;
        const sY = (1.15 + Math.random() * 0.55) * edgeMul;
        scale.set(sXZ, sY, sXZ);
        mat4.compose(sinkPos, quat, scale);
        flowerPool.push({ matrix: mat4.clone(), x: worldPos.x, z: worldPos.z, bloomN });
        flAcc += 1;
      }
    }
  }

  const createdEntries = [];
  const tint = new THREE.Color();

  // 1. Tall ornamental rain-garden grasses / sedges
  if (grassPool.length > 0) {
    shuffleInPlace(grassPool);
    const geo = createGrassTuftGeometry('tall');
    const mat = createPainterlyGrassMaterial({ windScale: 1.05, cacheTag: 'tall' });
    const inst = new THREE.InstancedMesh(geo, mat, grassPool.length);
    inst.name = `Procedural_${tagPrefix}_Grasses`;
    inst.castShadow = false;
    inst.receiveShadow = true;

    const texCols = new Float32Array(grassPool.length * 3);
    const clayCols = new Float32Array(grassPool.length * 3);
    for (let i = 0; i < grassPool.length; i += 1) {
      const e = grassPool[i];
      inst.setMatrixAt(i, e.matrix);
      const n = organicNoise2D(e.x * 1.1 + 5.2, e.z * 1.1 - 1.8);
      tint.setHSL(
        THREE.MathUtils.lerp(0.22, 0.31, n) + (Math.random() - 0.5) * 0.025,
        THREE.MathUtils.lerp(0.14, 0.28, n),
        THREE.MathUtils.lerp(0.76, 0.92, n)
      );
      inst.setColorAt(i, tint);
      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;
      const cL = 0.86 + Math.random() * 0.08;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.96;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.originalMaterial = mat;
    inst.userData.isMeadowScatter = true;
    inst.userData.isRainGardenVeg = true;
    inst.userData.texturedInstanceColors = texCols;
    inst.userData.clayInstanceColors = clayCols;
    parentGroup.add(inst);
    createdEntries.push({ mesh: inst, maxCount: grassPool.length, kind: 'grass' });
  }

  // 2. Broadleaf rain-garden ornamental foliage clumps
  if (foliagePool.length > 0) {
    shuffleInPlace(foliagePool);
    const geo = createRainGardenFoliageGeometry();
    const mat = createPainterlyGrassMaterial({ windScale: 0.72, cacheTag: 'rg-foliage' });
    const inst = new THREE.InstancedMesh(geo, mat, foliagePool.length);
    inst.name = `Procedural_${tagPrefix}_Foliage`;
    inst.castShadow = true;
    inst.receiveShadow = true;

    const texCols = new Float32Array(foliagePool.length * 3);
    const clayCols = new Float32Array(foliagePool.length * 3);
    for (let i = 0; i < foliagePool.length; i += 1) {
      const e = foliagePool[i];
      inst.setMatrixAt(i, e.matrix);
      const n = organicNoise2D(e.x * 1.4 - 2.3, e.z * 1.4 + 8.1);
      // Rich emerald / cool riparian blue-green broadleaf rosettes
      tint.setHSL(
        THREE.MathUtils.lerp(0.28, 0.39, n) + (Math.random() - 0.5) * 0.02,
        THREE.MathUtils.lerp(0.20, 0.36, n),
        THREE.MathUtils.lerp(0.64, 0.82, n)
      );
      inst.setColorAt(i, tint);
      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;
      const cL = 0.84 + Math.random() * 0.08;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.96;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.originalMaterial = mat;
    inst.userData.isMeadowScatter = true;
    inst.userData.isRainGardenVeg = true;
    inst.userData.texturedInstanceColors = texCols;
    inst.userData.clayInstanceColors = clayCols;
    parentGroup.add(inst);
    createdEntries.push({ mesh: inst, maxCount: foliagePool.length, kind: 'foliage' });
  }

  // 3. Curated rain-garden floral accent points (lavender, warm gold, soft white, violet)
  if (flowerPool.length > 0) {
    shuffleInPlace(flowerPool);
    const geo = createWildflowerGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.28,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = sharedAnimUniforms.uTime;
      shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aBladeT;
          uniform float uTime;
          uniform float uWindStrength;`
        )
        .replace(
          '#include <project_vertex>',
          `vec4 wRgFl = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            vec4 instRgFl = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
            wRgFl = modelMatrix * instanceMatrix * wRgFl;
          #else
            vec4 instRgFl = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
            wRgFl = modelMatrix * wRgFl;
          #endif
          float phFl = instRgFl.x * 1.9 + instRgFl.z * 1.7;
          float swayFl = sin( uTime * ( 1.45 + uWindStrength * 0.9 ) + phFl ) * ( 0.008 + uWindStrength * 0.024 ) * aBladeT * aBladeT;
          wRgFl.x += swayFl;
          wRgFl.z += swayFl * 0.45;
          vec4 mvPosition = viewMatrix * wRgFl;
          gl_Position = projectionMatrix * mvPosition;`
        );
    };
    mat.customProgramCacheKey = () => 'rain-garden-flowers-v1';

    const inst = new THREE.InstancedMesh(geo, mat, flowerPool.length);
    inst.name = `Procedural_${tagPrefix}_Flowers`;
    inst.castShadow = false;
    inst.receiveShadow = true;

    const paletteHex = [0x8ea8e8, 0xf2c652, 0xf7f2e6, 0xb78fe3, 0xe8a484];
    const texCols = new Float32Array(flowerPool.length * 3);
    const clayCols = new Float32Array(flowerPool.length * 3);
    for (let i = 0; i < flowerPool.length; i += 1) {
      const e = flowerPool[i];
      inst.setMatrixAt(i, e.matrix);
      const palIdx = Math.floor(e.bloomN * paletteHex.length * 2.1) % paletteHex.length;
      tint.setHex(paletteHex[palIdx]);
      inst.setColorAt(i, tint);
      texCols[i * 3] = tint.r;
      texCols[i * 3 + 1] = tint.g;
      texCols[i * 3 + 2] = tint.b;
      const cL = 0.90 + Math.random() * 0.06;
      clayCols[i * 3] = cL;
      clayCols[i * 3 + 1] = cL * 0.99;
      clayCols[i * 3 + 2] = cL * 0.97;
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.originalMaterial = mat;
    inst.userData.isMeadowScatter = true;
    inst.userData.isRainGardenVeg = true;
    inst.userData.texturedInstanceColors = texCols;
    inst.userData.clayInstanceColors = clayCols;
    parentGroup.add(inst);
    createdEntries.push({ mesh: inst, maxCount: flowerPool.length, kind: 'flowers' });
  }

  function dispose() {
    for (const entry of createdEntries) {
      const m = entry.mesh;
      if (!m) continue;
      if (m.parent) m.parent.remove(m);
      m.geometry?.dispose?.();
      m.material?.dispose?.();
      if (m.userData?.originalMaterial && m.userData.originalMaterial !== m.material) {
        m.userData.originalMaterial.dispose?.();
      }
    }
    createdEntries.length = 0;
  }

  return {
    entries: createdEntries,
    totalCount: grassPool.length + foliagePool.length + flowerPool.length,
    dispose,
  };
}
