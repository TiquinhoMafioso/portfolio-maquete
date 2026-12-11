import * as THREE from 'three';
import { annotateWaterCutBorderAttribute } from './water.js';
import {
  ENABLE_WHITE_MODEL,
  createSharedMaterials,
  applyClayModeToModel as applyClayModeToModelRaw,
} from './clayMaterials.js';
import {
  GLSL_TRIPLANAR_HELPERS,
  createSeamlessGroundMaterial as createSeamlessGroundMaterialRaw,
  prepareSoilCutReliefGeometry,
  createSoilCutGeologicalMaterial as createSoilCutGeologicalMaterialRaw,
} from './groundShaders.js';
import {
  applyOrganicRockDeformation,
  createRockMaterial as createRockMaterialRaw,
  createAsphaltMaterial as createAsphaltMaterialRaw,
  createSidewalkMaterial as createSidewalkMaterialRaw,
  createMedianSoilMaterial as createMedianSoilMaterialRaw,
  createPathMaterial as createPathMaterialRaw,
  createClayPathMaterial as createClayPathMaterialRaw,
} from './surfaceShaders.js';
import {
  createUrbanPromenadeMaterial as createUrbanPromenadeMaterialRaw,
  createRainGardenMaterial as createRainGardenMaterialRaw,
} from './urbanPromenadeShaders.js';
import {
  attachWindShader as attachWindShaderRaw,
  createDarkBarkMaterial as createDarkBarkMaterialRaw,
  createLightBarkMaterial as createLightBarkMaterialRaw,
  createCanopyFoliageMaterial as createCanopyFoliageMaterialRaw,
  createPineCanopyMaterial as createPineCanopyMaterialRaw,
} from './vegetationShaders.js';

export {
  ENABLE_WHITE_MODEL,
  GLSL_TRIPLANAR_HELPERS,
  applyOrganicRockDeformation,
  prepareSoilCutReliefGeometry,
};

// ============================================================================
// Semantic Material & Prefix Detection (SketchUp -> Three.js) — js/materials.js
// ============================================================================

export function getAncestorNames(node, stopAt) {
  const names = [];
  let curr = node;
  while (curr && curr !== stopAt) {
    if (curr.name) names.push(curr.name);
    curr = curr.parent;
  }
  return names;
}

export function matchesMaterialTag(matName, tag) {
  if (!matName) return false;
  const upper = matName.trim().toUpperCase();
  return (
    upper === tag ||
    upper.startsWith(`${tag}_`) ||
    upper.startsWith(`${tag}.`) ||
    upper.startsWith(`${tag} `)
  );
}

export function hasObjectPrefix(ancestorNames, prefix) {
  return ancestorNames.some((n) => n.trim().toUpperCase().startsWith(prefix));
}

export function isTransparentGlassMesh(node) {
  const materials = Array.isArray(node.material) ? node.material : [node.material];
  return materials.every(
    (mat) =>
      mat &&
      (matchesMaterialTag(mat.name, 'MAT_VIDRO') ||
        (mat.transparent && typeof mat.opacity === 'number' && mat.opacity < 0.72))
  );
}

export function detectSemanticTag(node, stopAt) {
  const materials = Array.isArray(node.material) ? node.material : [node.material];
  const matNames = materials.map((m) => m?.name || '').filter(Boolean);
  const ancestorNames = getAncestorNames(node, stopAt);

  // Material tags checked in specificity order (more specific tags before base prefixes)
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CORTE_SOLO'))) return 'MAT_CORTE_SOLO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_AGUA'))) return 'MAT_AGUA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_ASFALTO_LOCAL'))) return 'MAT_ASFALTO_LOCAL';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_ASFALTO'))) return 'MAT_ASFALTO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_PASSEIO_URBANO'))) return 'MAT_PASSEIO_URBANO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_JARDIM_CHUVA'))) return 'MAT_JARDIM_CHUVA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CALCADA'))) return 'MAT_CALCADA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CANTEIRO'))) return 'MAT_CANTEIRO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CAMINHO'))) return 'MAT_CAMINHO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_GRAMA_PARQUE'))) return 'MAT_GRAMA_PARQUE';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_LOTE_GRADIL'))) return 'MAT_LOTE_GRADIL';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_GRAMA'))) return 'MAT_GRAMA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_TERRENO'))) return 'MAT_TERRENO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_PEDRA'))) return 'MAT_PEDRA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_COPA_PINHEIRO'))) return 'MAT_COPA_PINHEIRO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_COPA_FOLHOSA'))) return 'MAT_COPA_FOLHOSA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_COPA'))) {
    return hasObjectPrefix(ancestorNames, 'PINHEIRO_') ? 'MAT_COPA_PINHEIRO' : 'MAT_COPA';
  }
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_TRONCO_CLARO'))) return 'MAT_TRONCO_CLARO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_TRONCO'))) return 'MAT_TRONCO';
  if (
    matNames.some(
      (n) => matchesMaterialTag(n, 'MAT_LUZ_QUENTE') || n.trim().toUpperCase().startsWith('LUZ_QUENTE_')
    ) ||
    ancestorNames.some(
      (n) => matchesMaterialTag(n, 'MAT_LUZ_QUENTE') || n.trim().toUpperCase().startsWith('LUZ_QUENTE_')
    )
  ) {
    return 'MAT_LUZ_QUENTE';
  }
  if (
    matNames.some(
      (n) =>
        matchesMaterialTag(n, 'MAT_LUZ_FRIA') ||
        n.trim().toUpperCase().startsWith('LUZ_FRIA_') ||
        n.trim().toUpperCase().startsWith('LUZ_')
    ) ||
    ancestorNames.some(
      (n) => matchesMaterialTag(n, 'MAT_LUZ_FRIA') || n.trim().toUpperCase().startsWith('LUZ_FRIA_')
    )
  ) {
    return 'MAT_LUZ_FRIA';
  }
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_FUMACA'))) return 'MAT_FUMACA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_ESCALA_HUMANA'))) return 'MAT_ESCALA_HUMANA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_MADEIRA_RIPADO'))) return 'MAT_MADEIRA_RIPADO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_LAMINADO'))) return 'MAT_LAMINADO';

  // Object/Group/Component prefixes
  if (hasObjectPrefix(ancestorNames, 'PEDRA_')) return 'PEDRA_';
  if (hasObjectPrefix(ancestorNames, 'PINHEIRO_')) return 'PINHEIRO_';
  if (hasObjectPrefix(ancestorNames, 'COPA_')) return 'COPA_';
  if (hasObjectPrefix(ancestorNames, 'TRONCO_CLARO_')) return 'TRONCO_CLARO_';
  if (hasObjectPrefix(ancestorNames, 'LUZ_')) return 'LUZ_';
  if (hasObjectPrefix(ancestorNames, 'FUMACA_')) return 'FUMACA_';
  if (hasObjectPrefix(ancestorNames, 'ESCALA_HUMANA_')) return 'ESCALA_HUMANA_';

  return null;
}

/**
 * Extracts representative site grass & terrain colors so MAT_GRAMA and MAT_TERRENO
 * shaders blend seamlessly across SketchUp geometric face boundaries.
 */
export function extractGroundPalette(grassPreMeshes, terrainPreMeshes) {
  const extractPaletteColor = (meshes, fallbackHex) => {
    for (const m of meshes) {
      const mat = Array.isArray(m.userData.originalMaterial)
        ? m.userData.originalMaterial[0]
        : m.userData.originalMaterial;
      if (mat?.color && mat.color.getHex() !== 0xffffff) {
        return mat.color.clone();
      }
    }
    return new THREE.Color(fallbackHex);
  };

  const enrichMossGroundColor = (rawCol) => {
    const hsl = { h: 0, s: 0, l: 0 };
    rawCol.getHSL(hsl);
    const enriched = new THREE.Color().setHSL(
      THREE.MathUtils.clamp(hsl.h, 0.21, 0.30),
      THREE.MathUtils.clamp(Math.max(hsl.s, 0.36), 0.34, 0.50),
      THREE.MathUtils.clamp(hsl.l * 0.72, 0.17, 0.25)
    );
    // Anchor gently toward rich mossy olive (#3b5723) so pastel SketchUp greens never show pale gaps
    return enriched.lerp(new THREE.Color(0x3b5723), 0.38);
  };

  return {
    grassColor: enrichMossGroundColor(extractPaletteColor(grassPreMeshes, 0x3b5723)),
    terrainColor: extractPaletteColor(terrainPreMeshes, 0x7c6852),
  };
}

// ============================================================================
// Material System Factory (Explicit Dependencies & Lifecycle Disposal)
// ============================================================================

export function createMaterialSystem({
  textures,
  sharedAnimUniforms,
  contourSystem,
  waterSystem,
  registerSharedMaterial,
  isSharedMaterial,
  isSharedTexture,
  archMaterials = null,
}) {
  const shared = createSharedMaterials({
    textures,
    sharedAnimUniforms,
    contourSystem,
    registerSharedMaterial,
  });

  // Track every per-model material instantiated by this module for deterministic cleanup
  const trackedModelMaterials = new Set();

  function trackModelMaterial(mat) {
    if (mat && !isSharedMaterial(mat)) {
      trackedModelMaterials.add(mat);
    }
    return mat;
  }

  function disposeMaterialSafe(mat) {
    if (!mat || isSharedMaterial(mat)) return;
    trackedModelMaterials.delete(mat);
    for (const value of Object.values(mat)) {
      if (value && value.isTexture && !isSharedTexture(value)) {
        value.dispose();
      }
    }
    if (mat.userData?.waterNormalMap && !isSharedTexture(mat.userData.waterNormalMap)) {
      mat.userData.waterNormalMap.dispose();
    }
    if (mat.userData?.treeBaseTexture && !isSharedTexture(mat.userData.treeBaseTexture)) {
      mat.userData.treeBaseTexture.dispose();
    }
    mat.dispose();
  }

  function onModelDisposed() {
    archMaterials?.onModelDisposed?.();
    if (trackedModelMaterials.size === 0) return;
    const toDispose = Array.from(trackedModelMaterials);
    trackedModelMaterials.clear();
    for (const mat of toDispose) {
      disposeMaterialSafe(mat);
    }
  }

  function attachWindShader(material, options = {}) {
    attachWindShaderRaw(material, options, sharedAnimUniforms);
  }

  function createSeamlessGroundMaterial(sourceMat, role, hydro, palette, treeSoilData = null, waterBankData = null) {
    return trackModelMaterial(
      createSeamlessGroundMaterialRaw(sourceMat, role, hydro, palette, treeSoilData, waterBankData, {
        terrainTextures: textures.terrainTextures,
        emptyHydrologyTexture: textures.emptyHydrologyTexture,
        emptyTreeBaseTexture: textures.emptyTreeBaseTexture,
        emptyBankDistTexture: waterSystem.emptyBankDistTexture,
        sharedAnimUniforms,
        contourSystem,
      })
    );
  }

  function createRockMaterial(hydro) {
    return trackModelMaterial(
      createRockMaterialRaw(hydro, { rockTextures: textures.rockTextures, emptyHydrologyTexture: textures.emptyHydrologyTexture })
    );
  }

  function createSoilCutGeologicalMaterial(cutMinY, refCutHeight) {
    return trackModelMaterial(
      createSoilCutGeologicalMaterialRaw(cutMinY, refCutHeight, { soilCutTextures: textures.soilCutTextures })
    );
  }

  function createAsphaltMaterial(roadAxis2D = null, modelScale = 1.0) {
    return trackModelMaterial(
      createAsphaltMaterialRaw(roadAxis2D, { asphaltTextures: textures.asphaltTextures, contourSystem, modelScale })
    );
  }

  function createSidewalkMaterial(modelScale = 1.0) {
    return trackModelMaterial(
      createSidewalkMaterialRaw({ sidewalkTextures: textures.sidewalkTextures, contourSystem, modelScale })
    );
  }

  function createMedianSoilMaterial(modelScale = 1.0) {
    return trackModelMaterial(
      createMedianSoilMaterialRaw({ medianSoilTextures: textures.medianSoilTextures, contourSystem, modelScale })
    );
  }

  function createUrbanPromenadeMaterial(modelScale = 1.0) {
    return trackModelMaterial(
      createUrbanPromenadeMaterialRaw({ urbanPromenadeTextures: textures.urbanPromenadeTextures, contourSystem, modelScale })
    );
  }

  function createRainGardenMaterial(modelScale = 1.0, polygonOffset = false) {
    return trackModelMaterial(
      createRainGardenMaterialRaw({ rainGardenTextures: textures.rainGardenTextures, contourSystem, modelScale, polygonOffset })
    );
  }

  function createPathMaterial(pathData, groundPalette = null) {
    return trackModelMaterial(
      createPathMaterialRaw(pathData, groundPalette, {
        pathTextures: textures.pathTextures,
        terrainTextures: textures.terrainTextures,
        emptyHydrologyTexture: textures.emptyHydrologyTexture,
        contourSystem,
      })
    );
  }

  function createClayPathMaterial(pathData) {
    return trackModelMaterial(
      createClayPathMaterialRaw(pathData, { emptyHydrologyTexture: textures.emptyHydrologyTexture, contourSystem })
    );
  }

  function createDarkBarkMaterial(baseY, heightSpan) {
    return trackModelMaterial(createDarkBarkMaterialRaw(baseY, heightSpan, { barkTextures: textures.barkTextures }));
  }

  function createLightBarkMaterial(baseY, heightSpan) {
    return trackModelMaterial(createLightBarkMaterialRaw(baseY, heightSpan, { lightBarkTextures: textures.lightBarkTextures }));
  }

  function createCanopyFoliageMaterial() {
    const mat = trackModelMaterial(
      createCanopyFoliageMaterialRaw({ foliageClusterTexture: textures.foliageClusterTexture, sharedAnimUniforms })
    );
    if (mat.userData?.customDepthMaterial) trackModelMaterial(mat.userData.customDepthMaterial);
    return mat;
  }

  function createPineCanopyMaterial() {
    const mat = trackModelMaterial(
      createPineCanopyMaterialRaw({ pineFrondTexture: textures.pineFrondTexture, sharedAnimUniforms })
    );
    if (mat.userData?.customDepthMaterial) trackModelMaterial(mat.userData.customDepthMaterial);
    return mat;
  }

  function prepareSoilCutForModel(soilCutMeshes, hydrology) {
    if (!soilCutMeshes || soilCutMeshes.length === 0) {
      return {
        modelSoilCutGeoMat: shared.soilCutGeologicalMaterial,
        hasCustomSoilCutMat: false,
      };
    }
    const { cutMinY, refCutHeight } = prepareSoilCutReliefGeometry(soilCutMeshes, hydrology);
    const modelSoilCutGeoMat = createSoilCutGeologicalMaterial(cutMinY, refCutHeight);
    return {
      modelSoilCutGeoMat,
      hasCustomSoilCutMat: true,
    };
  }

  function applySoilCutMode(soilCutMeshes, { isSoilGeological, isClayMode, modelSoilCutGeoMat }) {
    const geoMat = modelSoilCutGeoMat || shared.soilCutGeologicalMaterial;
    const targetCutMat = isSoilGeological ? geoMat : shared.soilCutSmoothMaterial;
    for (const mesh of soilCutMeshes) {
      mesh.userData.originalMaterial = targetCutMat;
      if (!isClayMode) {
        mesh.material = targetCutMat;
      }
    }
  }

  /**
   * Pass 2 semantic material dispatcher: maps every classified SketchUp mesh tag
   * to its procedural Three.js material, shadow flags and scatter/emitter buckets.
   */
  function applySemanticMaterials({
    taggedMeshes,
    modelRoot,
    modelScale = 1.0,
    hydrology,
    waterBankData,
    pathData,
    treeSoilData,
    groundPalette,
    effectiveWaterCutBox,
    modelSoilCutGeoMat,
    isSoilGeological,
    collectMeshWorldVertices,
    computePrincipalAxisXZ,
    createSmokeEmitter,
  }) {
    const grassMeshes = [];
    const parkGrassMeshes = [];
    const terrainMeshes = [];
    const asphaltMeshes = [];
    const sidewalkMeshes = [];
    const medianMeshes = [];
    const promenadeMeshes = [];
    const rainGardenMeshes = [];
    const lotFenceMeshes = [];
    const canopyEntries = [];
    const pineCanopyEntries = [];
    const warmLightMeshes = [];
    const coolLightMeshes = [];
    const waterMaterials = [];
    const waterMeshes = [];
    const soilCutMeshes = [];
    const baseCanopyMeshes = [];
    const smokeSystems = [];

    for (const { node, tag } of taggedMeshes) {
      const origMat = Array.isArray(node.userData.originalMaterial)
        ? node.userData.originalMaterial[0]
        : node.userData.originalMaterial;

      switch (tag) {
        case 'MAT_ASFALTO_LOCAL':
        case 'MAT_ASFALTO': {
          const roadPts = collectMeshWorldVertices(node, true);
          const roadPca = computePrincipalAxisXZ(roadPts);
          const asphaltMat = createAsphaltMaterial(roadPca.axis, modelScale);
          node.material = asphaltMat;
          node.userData.originalMaterial = asphaltMat;
          node.userData.semanticTag = tag;
          node.userData.isAsphalt = true;
          node.userData.isLocalAsphalt = tag === 'MAT_ASFALTO_LOCAL';
          node.castShadow = true;
          node.receiveShadow = true;
          asphaltMeshes.push(node);
          break;
        }

        case 'MAT_PASSEIO_URBANO': {
          const promMat = createUrbanPromenadeMaterial(modelScale);
          node.material = promMat;
          node.userData.originalMaterial = promMat;
          node.userData.semanticTag = tag;
          node.userData.isUrbanPromenade = true;
          node.userData.isContourGround = true;
          node.castShadow = true;
          node.receiveShadow = true;
          promenadeMeshes.push(node);
          break;
        }

        case 'MAT_JARDIM_CHUVA': {
          const rgMat = createRainGardenMaterial(modelScale, false);
          node.material = rgMat;
          node.userData.originalMaterial = rgMat;
          node.userData.semanticTag = tag;
          node.userData.isRainGarden = true;
          node.userData.isContourGround = true;
          node.castShadow = true;
          node.receiveShadow = true;
          rainGardenMeshes.push(node);
          break;
        }

        case 'MAT_CALCADA': {
          const sidewalkMat = createSidewalkMaterial(modelScale);
          node.material = sidewalkMat;
          node.userData.originalMaterial = sidewalkMat;
          node.userData.semanticTag = tag;
          node.userData.isSidewalk = true;
          node.castShadow = true;
          node.receiveShadow = true;
          sidewalkMeshes.push(node);
          break;
        }

        case 'MAT_CANTEIRO': {
          const medianMat = createMedianSoilMaterial(modelScale);
          node.material = medianMat;
          node.userData.originalMaterial = medianMat;
          node.userData.semanticTag = tag;
          node.userData.isContourGround = true;
          node.userData.isMedian = true;
          node.castShadow = true;
          node.receiveShadow = true;
          medianMeshes.push(node);
          break;
        }

        case 'MAT_CAMINHO': {
          const pathMat = createPathMaterial(pathData, groundPalette);
          const clayPathMat = createClayPathMaterial(pathData);
          node.material = pathMat;
          node.userData.originalMaterial = pathMat;
          node.userData.clayMaterial = clayPathMat;
          node.userData.semanticTag = tag;
          node.userData.isPath = true;
          node.castShadow = true;
          node.receiveShadow = true;
          break;
        }

        case 'MAT_GRAMA_PARQUE':
        case 'MAT_LOTE_GRADIL':
        case 'MAT_GRAMA': {
          const grassBase = createSeamlessGroundMaterial(origMat, 'grass', hydrology, groundPalette, treeSoilData, waterBankData);
          node.material = grassBase;
          node.userData.originalMaterial = grassBase;
          node.userData.semanticTag = tag;
          node.userData.isContourGround = true;
          grassMeshes.push(node);
          if (tag === 'MAT_GRAMA_PARQUE') parkGrassMeshes.push(node);
          if (tag === 'MAT_LOTE_GRADIL') {
            node.userData.isLotFence = true;
            lotFenceMeshes.push(node);
          }
          break;
        }

        case 'MAT_TERRENO': {
          const terrainMat = createSeamlessGroundMaterial(
            origMat,
            'terrain',
            hydrology,
            groundPalette,
            treeSoilData,
            waterBankData
          );
          node.material = terrainMat;
          node.userData.originalMaterial = terrainMat;
          node.userData.semanticTag = tag;
          node.userData.isContourGround = true;
          terrainMeshes.push(node);
          break;
        }

        case 'MAT_AGUA': {
          annotateWaterCutBorderAttribute(node, effectiveWaterCutBox);
          const waterMat = trackModelMaterial(waterSystem.createWaterMaterial(hydrology, waterBankData));
          node.material = waterMat;
          node.userData.originalMaterial = waterMat;
          node.userData.semanticTag = tag;
          node.userData.isWater = true;
          node.castShadow = false;
          node.receiveShadow = true;
          waterMaterials.push(waterMat);
          waterMeshes.push(node);
          break;
        }

        case 'MAT_PEDRA':
        case 'PEDRA_': {
          const rockMat = createRockMaterial(hydrology);
          node.material = rockMat;
          node.userData.originalMaterial = rockMat;
          node.userData.semanticTag = tag;
          break;
        }

        case 'MAT_CORTE_SOLO': {
          const activeCutMat = isSoilGeological ? modelSoilCutGeoMat : shared.soilCutSmoothMaterial;
          node.material = activeCutMat;
          node.userData.originalMaterial = activeCutMat;
          node.userData.semanticTag = tag;
          soilCutMeshes.push(node);
          break;
        }

        case 'MAT_COPA_PINHEIRO':
        case 'PINHEIRO_': {
          // Hide guide cone/volume; replaced by layered drooping conifer boughs/fronds
          node.visible = false;
          node.castShadow = false;
          node.receiveShadow = false;
          node.userData.semanticTag = tag;
          node.userData.isHiddenCanopyBase = true;
          baseCanopyMeshes.push(node);
          pineCanopyEntries.push({ mesh: node });
          break;
        }

        case 'MAT_COPA':
        case 'MAT_COPA_FOLHOSA':
        case 'COPA_': {
          // Hide guide volume; replaced by rounded organic broadleaf clusters
          const sourceColor = origMat?.color ? origMat.color.clone() : null;
          node.visible = false;
          node.castShadow = false;
          node.receiveShadow = false;
          node.userData.semanticTag = tag;
          node.userData.isHiddenCanopyBase = true;
          baseCanopyMeshes.push(node);
          canopyEntries.push({ mesh: node, sourceColor });
          break;
        }

        case 'MAT_TRONCO': {
          const tBox = new THREE.Box3().setFromObject(node);
          const tBaseY = tBox.isEmpty() ? 0 : tBox.min.y;
          const tSpan = tBox.isEmpty() ? 1 : Math.max(tBox.max.y - tBox.min.y, 0.25);
          const darkBarkMat = createDarkBarkMaterial(tBaseY, tSpan);
          node.material = darkBarkMat;
          node.userData.originalMaterial = darkBarkMat;
          node.userData.semanticTag = tag;
          node.userData.isTrunk = true;
          node.castShadow = true;
          node.receiveShadow = true;
          break;
        }

        case 'MAT_TRONCO_CLARO':
        case 'TRONCO_CLARO_': {
          const tBox = new THREE.Box3().setFromObject(node);
          const tBaseY = tBox.isEmpty() ? 0 : tBox.min.y;
          const tSpan = tBox.isEmpty() ? 1 : Math.max(tBox.max.y - tBox.min.y, 0.25);
          const lightBarkMat = createLightBarkMaterial(tBaseY, tSpan);
          node.material = lightBarkMat;
          node.userData.originalMaterial = lightBarkMat;
          node.userData.semanticTag = tag;
          node.userData.isTrunk = true;
          node.castShadow = true;
          node.receiveShadow = true;
          break;
        }

        case 'MAT_LUZ_QUENTE': {
          node.userData.semanticTag = tag;
          warmLightMeshes.push(node);
          break;
        }

        case 'MAT_LUZ_FRIA':
        case 'LUZ_': {
          node.userData.semanticTag = tag;
          coolLightMeshes.push(node);
          break;
        }

        case 'MAT_FUMACA':
        case 'FUMACA_': {
          const sBox = new THREE.Box3().setFromObject(node);
          node.visible = false;
          node.castShadow = false;
          node.receiveShadow = false;
          node.userData.semanticTag = tag;
          if (!sBox.isEmpty()) {
            const origin = sBox.getCenter(new THREE.Vector3());
            origin.y = sBox.max.y;
            const emitter = createSmokeEmitter(origin, modelRoot);
            smokeSystems.push(emitter);
          }
          break;
        }

        case 'MAT_ESCALA_HUMANA':
        case 'ESCALA_HUMANA_': {
          const hasDistinctColor = origMat?.color && origMat.color.getHex() !== 0xffffff;
          const scaleMat = trackModelMaterial(
            new THREE.MeshStandardMaterial({
              color: hasDistinctColor ? origMat.color.clone() : new THREE.Color(0xf6f4ee),
              roughness: 0.90,
              metalness: 0.0,
              envMapIntensity: 0.22,
            })
          );
          node.material = scaleMat;
          node.userData.originalMaterial = scaleMat;
          node.userData.semanticTag = tag;
          node.userData.isScaleFigure = true;
          break;
        }

        default: {
          if (archMaterials?.applyToMesh) {
            archMaterials.applyToMesh(node, tag, origMat);
          }
          break;
        }
      }
    }

    return {
      grassMeshes, parkGrassMeshes, terrainMeshes, asphaltMeshes, sidewalkMeshes, medianMeshes,
      promenadeMeshes, rainGardenMeshes, lotFenceMeshes, canopyEntries, pineCanopyEntries,
      warmLightMeshes, coolLightMeshes, waterMaterials, waterMeshes, soilCutMeshes,
      baseCanopyMeshes, smokeSystems,
    };
  }

  function applyClayModeToModel(modelGroup, { isClayMode, showGrass, copasProcedurais }) {
    applyClayModeToModelRaw(modelGroup, { isClayMode, showGrass, copasProcedurais, shared, waterSystem });
  }

  return {
    shared, trackModelMaterial, disposeMaterialSafe, onModelDisposed, attachWindShader,
    createSeamlessGroundMaterial, createRockMaterial, createSoilCutGeologicalMaterial,
    createAsphaltMaterial, createSidewalkMaterial, createMedianSoilMaterial,
    createUrbanPromenadeMaterial, createRainGardenMaterial, createPathMaterial,
    createClayPathMaterial, createDarkBarkMaterial, createLightBarkMaterial,
    createCanopyFoliageMaterial, createPineCanopyMaterial, prepareSoilCutForModel,
    applySoilCutMode, applySemanticMaterials, applyClayModeToModel,
  };
}
