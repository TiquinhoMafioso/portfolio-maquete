// ============================================================================
// Semantic Model Processor & Dynamic Scene Lifecycle (js/semanticProcessor.js)
// Applies MAT_* materials, prefix markers, hydrology, vegetation, urban life,
// clouds, night lights and spatial audio anchors after framing a GLB model.
// ============================================================================

import * as THREE from 'three';
import { sampleWorldAnchorPointsFromMeshes } from './audio.js';
import { createCloudSystem } from './clouds.js';
import { buildWaterBankField } from './water.js';
import { collectMeshWorldVertices, computePrincipalAxisXZ } from './urbanLife.js';
import {
  applyOrganicRockDeformation,
  detectSemanticTag,
  extractGroundPalette,
} from './materials.js';
import { extractNorthAngleFromNode } from './solar.js';
import { buildSiteHydrologyData } from './siteHydrology.js';
import { extractTreeBaseSoilData } from './treeSoilAnalysis.js';
import { buildPathMaskData, preparePathBoundaryGeometry } from './pathAnalysis.js';
import { scatterPathBorderDetails } from './pathBorderScatter.js';
import { scatterShorelineDetails } from './shorelineScatter.js';
import { scatterCanopyFoliage, scatterPineCanopies } from './canopyScatter.js';
import { createButterflySystem, createSmokeEmitter } from './wildlife.js';

export function createSemanticProcessor({
  scene,
  activeDynamicState,
  sharedAnimUniforms,
  sharedTextures,
  isSharedTexture,
  materialSystem,
  waterSystem,
  grassSystem,
  contourSystem,
  lightingSystem,
  urbanLifeSystem,
  roadEmbellishmentSystem,
  treeScatterSystem,
  solarSystem,
  audioEngine,
  getModelBounds,
  getActiveModelScale,
  getActiveProjectConfig,
  isClayMode,
  isSoilGeological,
  updateNightLights,
}) {
  function clearDynamicSceneState() {
    for (const tex of activeDynamicState.disposableTextures) {
      if (tex && !isSharedTexture(tex)) {
        tex.dispose();
      }
    }
    if (activeDynamicState.soilCutGeologicalMat) {
      materialSystem.disposeMaterialSafe(activeDynamicState.soilCutGeologicalMat);
      activeDynamicState.soilCutGeologicalMat = null;
    }
    materialSystem.onModelDisposed();
    waterSystem.clearSplashes();
    waterSystem.resetRipples();
    activeDynamicState.waterMeshes.length = 0;

    if (activeDynamicState.treeSoilTexture && !isSharedTexture(activeDynamicState.treeSoilTexture)) {
      activeDynamicState.treeSoilTexture.dispose();
    }
    activeDynamicState.treeSoilTexture = null;
    activeDynamicState.disposableTextures.length = 0;
    activeDynamicState.waterMaterials.length = 0;
    lightingSystem.onModelDisposed();
    urbanLifeSystem.onModelDisposed();
    roadEmbellishmentSystem?.onModelDisposed?.();
    treeScatterSystem?.onModelDisposed?.();
    activeDynamicState.smokeSystems.length = 0;
    activeDynamicState.soilCutMeshes.length = 0;
    activeDynamicState.trafficSystem = null;
    activeDynamicState.pedestrianSystem = null;
    activeDynamicState.parkSystem = null;
    activeDynamicState.animalSystem = null;
    if (activeDynamicState.cloudSystem?.dispose) {
      activeDynamicState.cloudSystem.dispose();
    }
    activeDynamicState.cloudSystem = null;
    activeDynamicState.butterflySystem = null;
    activeDynamicState.flowerMesh = null;
    activeDynamicState.flowerBaseCount = 0;
    activeDynamicState.hasWater = false;
    activeDynamicState.waterCenter.set(0, 0, 0);
    activeDynamicState.hasAsphalt = false;
    activeDynamicState.grassObjects.length = 0;
    grassSystem.onModelDisposed();
    activeDynamicState.proceduralCanopyObjects.length = 0;
    activeDynamicState.baseCanopyMeshes.length = 0;
    activeDynamicState.bedEcosystemObjects.length = 0;
    audioEngine.onModelDisposed();
  }

  function processSemanticModel(modelRoot, gltfScene, projectName, detectedRoadMeshes = null, detectedTreeProxies = null) {
    clearDynamicSceneState();
    modelRoot.updateMatrixWorld(true);

    const { box: modelBox, center: modelCenter, radius: modelRadius } = getModelBounds();
    const activeProjectConfig = getActiveProjectConfig();

    const markerBuckets = new Map();
    const registerHit = (tag, node) => {
      if (!markerBuckets.has(tag)) markerBuckets.set(tag, []);
      markerBuckets.get(tag).push(node);
    };

    // Detect optional NORTE_ & route marker objects (Group, Component, Empty or Mesh)
    let detectedNorthDeg = null;
    let northMarkerName = null;
    const routeNodes = [];
    const routeNodeSet = new Set();
    const pedRouteNodes = [];
    const pedRouteNodeSet = new Set();

    const hasAncestorInSet = (obj, set) => {
      let p = obj.parent;
      while (p && p !== gltfScene) {
        if (set.has(p)) return true;
        p = p.parent;
      }
      return false;
    };

    gltfScene.traverse((node) => {
      if (node === gltfScene || !node.name) return;
      const upperName = node.name.trim().toUpperCase();
      if (upperName.startsWith('NORTE_')) {
        if (detectedNorthDeg === null) {
          detectedNorthDeg = extractNorthAngleFromNode(node);
          northMarkerName = node.name;
        }
        registerHit('NORTE_', node);
        node.visible = false;
        node.traverse((child) => {
          if (child.isMesh) {
            child.visible = false;
            child.castShadow = false;
            child.receiveShadow = false;
          }
        });
      } else if (upperName.startsWith('ROTA_CARRO_') && !hasAncestorInSet(node, routeNodeSet)) {
        routeNodeSet.add(node);
        routeNodes.push(node);
        registerHit('ROTA_CARRO_', node);
        node.visible = false;
        node.userData.isHiddenTrafficRoute = true;
        node.traverse((child) => {
          child.userData.isHiddenTrafficRoute = true;
          if (child.isMesh || child.isLine || child.isLineSegments) {
            child.visible = false;
            child.castShadow = false;
            child.receiveShadow = false;
          }
        });
      } else if (upperName.startsWith('ROTA_PEDESTRE_') && !hasAncestorInSet(node, pedRouteNodeSet)) {
        pedRouteNodeSet.add(node);
        pedRouteNodes.push(node);
        registerHit('ROTA_PEDESTRE_', node);
        node.visible = false;
        node.userData.isHiddenPedestrianRoute = true;
        node.traverse((child) => {
          child.userData.isHiddenPedestrianRoute = true;
          if (child.isMesh || child.isLine || child.isLineSegments) {
            child.visible = false;
            child.castShadow = false;
            child.receiveShadow = false;
          }
        });
      }
    });

    solarSystem.setModelNorthAngle(detectedNorthDeg);

    // Pass 1: Detect all semantic tags & classify meshes
    const taggedMeshes = [];
    const terrainPreMeshes = [];
    const waterPreMeshes = [];
    const rockPreMeshes = [];
    const grassPreMeshes = [];
    const medianPreMeshes = [];
    const pathPreMeshes = [];
    const trunkPreMeshes = [];
    const canopyPreMeshes = [];

    gltfScene.traverse((node) => {
      if (!node.isMesh || !node.visible) return;
      const tag = detectSemanticTag(node, gltfScene);
      if (!tag) return;

      taggedMeshes.push({ node, tag });
      registerHit(tag, node);

      if (tag === 'MAT_TERRENO') terrainPreMeshes.push(node);
      if (tag === 'MAT_AGUA') waterPreMeshes.push(node);
      if (tag === 'MAT_PEDRA' || tag === 'PEDRA_') rockPreMeshes.push(node);
      if (tag === 'MAT_GRAMA' || tag === 'MAT_GRAMA_PARQUE' || tag === 'MAT_LOTE_GRADIL') {
        grassPreMeshes.push(node);
      }
      if (tag === 'MAT_CANTEIRO') {
        medianPreMeshes.push(node);
      }
      if (tag === 'MAT_CAMINHO') pathPreMeshes.push(node);
      if (tag === 'MAT_TRONCO' || tag === 'MAT_TRONCO_CLARO' || tag === 'TRONCO_CLARO_') {
        trunkPreMeshes.push(node);
      }
      if (
        tag === 'MAT_COPA' ||
        tag === 'MAT_COPA_FOLHOSA' ||
        tag === 'COPA_' ||
        tag === 'MAT_COPA_PINHEIRO' ||
        tag === 'PINHEIRO_'
      ) {
        canopyPreMeshes.push(node);
      }
    });

    // Detect individual tree trunk ground-contact bases for automatic organic soil patches & grass thinning
    const treeSoilData =
      (grassPreMeshes.length > 0 || medianPreMeshes.length > 0) && trunkPreMeshes.length > 0
        ? extractTreeBaseSoilData(trunkPreMeshes, canopyPreMeshes, modelBox, {
            emptyTreeBaseTexture: sharedTextures.emptyTreeBaseTexture,
            disposableTextures: activeDynamicState.disposableTextures,
            onSetTreeSoilTexture: (tex) => {
              activeDynamicState.treeSoilTexture = tex;
            },
          })
        : { hasTrees: false, count: 0, legibleCount: 0, subtleCount: 0 };

    // Build isolated spatial mask & exact boundary-edge aEdgeDist attribute for MAT_CAMINHO
    const pathData =
      pathPreMeshes.length > 0
        ? buildPathMaskData(pathPreMeshes, modelBox, activeDynamicState.disposableTextures)
        : { hasPath: false };
    if (pathData.hasPath) {
      preparePathBoundaryGeometry(pathPreMeshes, modelBox, pathData);
    }

    // Deform rocks first so rock-water intersection map reflects final organic rock shapes
    for (const rockNode of rockPreMeshes) {
      applyOrganicRockDeformation(rockNode);
    }

    // Build spatial hydrology & grass-border transition maps
    const needsSiteGrid =
      waterPreMeshes.length > 0 ||
      (grassPreMeshes.length > 0 && terrainPreMeshes.length > 0) ||
      (markerBuckets.get('MAT_CORTE_SOLO')?.length ?? 0) > 0;
    const hydrology = needsSiteGrid
      ? buildSiteHydrologyData(
          terrainPreMeshes,
          waterPreMeshes,
          rockPreMeshes,
          grassPreMeshes,
          modelBox,
          activeDynamicState.disposableTextures
        )
      : { hasWater: false, waterMaxY: -999, waterMinY: -999 };
    const hasWater = hydrology.hasWater;
    const waterY = hydrology.waterMaxY;

    // Prepare relief-aligned top elevation attributes & geological material for MAT_CORTE_SOLO
    const soilCutBucket = markerBuckets.get('MAT_CORTE_SOLO') || [];
    const { modelSoilCutGeoMat, hasCustomSoilCutMat } = materialSystem.prepareSoilCutForModel(
      soilCutBucket,
      hydrology
    );
    if (hasCustomSoilCutMat) {
      activeDynamicState.soilCutGeologicalMat = modelSoilCutGeoMat;
    }

    // Extract representative site grass & terrain colors so both shaders blend seamlessly across seams
    const groundPalette = extractGroundPalette(grassPreMeshes, terrainPreMeshes);

    // Build ground/plinth footprint box for accurate water cut-edge detection
    const waterCutBox = new THREE.Box3();
    for (const m of [...soilCutBucket, ...terrainPreMeshes, ...grassPreMeshes, ...waterPreMeshes]) {
      waterCutBox.expandByObject(m);
    }
    const effectiveWaterCutBox = waterCutBox.isEmpty() ? modelBox : waterCutBox;

    // Compute exact symmetric bank distance field DataTexture & shoreline segments
    const waterBankData =
      waterPreMeshes.length > 0
        ? buildWaterBankField(waterPreMeshes, effectiveWaterCutBox, activeDynamicState.disposableTextures)
        : { hasBanks: false, bankSegments: [] };

    // Pass 2: Apply semantic materials, vertex treatments & collect scatter/emitter targets
    const glassMeshes = [];
    gltfScene.traverse((n) => {
      if (n.isMesh && n.userData?.isGlass) glassMeshes.push(n);
    });

    const {
      grassMeshes,
      parkGrassMeshes,
      terrainMeshes,
      asphaltMeshes,
      sidewalkMeshes,
      medianMeshes = [],
      promenadeMeshes = [],
      rainGardenMeshes = [],
      lotFenceMeshes = [],
      canopyEntries,
      pineCanopyEntries,
      warmLightMeshes,
      coolLightMeshes,
      waterMaterials,
      waterMeshes,
      soilCutMeshes,
      baseCanopyMeshes,
      smokeSystems,
    } = materialSystem.applySemanticMaterials({
      taggedMeshes,
      modelRoot,
      modelScale: getActiveModelScale(),
      hydrology,
      waterBankData,
      pathData,
      treeSoilData,
      groundPalette,
      effectiveWaterCutBox,
      modelSoilCutGeoMat,
      isSoilGeological: isSoilGeological(),
      collectMeshWorldVertices,
      computePrincipalAxisXZ,
      createSmokeEmitter: (origin, parent) =>
        createSmokeEmitter(origin, parent, sharedTextures.smokePuffTexture),
    });

    activeDynamicState.waterMaterials.push(...waterMaterials);
    activeDynamicState.waterMeshes.push(...waterMeshes);
    activeDynamicState.soilCutMeshes.push(...soilCutMeshes);
    activeDynamicState.baseCanopyMeshes.push(...baseCanopyMeshes);
    activeDynamicState.smokeSystems.push(...smokeSystems);

    // Calibrate real-scale elevation base for topographic contour lines from ground/paving meshes
    const contourRefMeshes = [
      ...terrainMeshes,
      ...grassMeshes,
      ...pathPreMeshes,
      ...asphaltMeshes,
      ...sidewalkMeshes,
      ...medianMeshes,
      ...promenadeMeshes,
      ...rainGardenMeshes,
    ];
    let contourBaseY = modelBox.isEmpty() ? 0 : modelBox.min.y;
    if (contourRefMeshes.length > 0) {
      const cBox = new THREE.Box3();
      for (const cm of contourRefMeshes) cBox.expandByObject(cm);
      if (!cBox.isEmpty()) contourBaseY = cBox.min.y;
    }
    contourSystem.setModelMetrics(getActiveModelScale(), contourBaseY);

    // Pass 3: Scatter InstancedMesh vegetation (MAT_GRAMA, MAT_GRAMA_PARQUE & MAT_LOTE_GRADIL)
    const dedupMeshes = (a, b) => Array.from(new Set([...(a || []), ...(b || [])]));
    const roadAsphalt = dedupMeshes(detectedRoadMeshes?.asphaltMeshes, asphaltMeshes);
    const roadSidewalk = dedupMeshes(detectedRoadMeshes?.sidewalkMeshes, sidewalkMeshes);
    const roadMedian = dedupMeshes(detectedRoadMeshes?.medianMeshes, medianMeshes);
    const roadPromenade = dedupMeshes(detectedRoadMeshes?.promenadeMeshes, promenadeMeshes);
    const roadRainGarden = dedupMeshes(detectedRoadMeshes?.rainGardenMeshes, rainGardenMeshes);
    const roadLotFence = dedupMeshes(detectedRoadMeshes?.lotFenceMeshes, lotFenceMeshes);
    const modelScaleNow = getActiveModelScale();

    const grassResult = grassSystem.scatter({
      grassMeshes, lotFenceMeshes: roadLotFence, terrainMeshes, asphaltMeshes: roadAsphalt,
      sidewalkMeshes: [...roadSidewalk, ...roadPromenade], medianMeshes: roadMedian,
      rainGardenMeshes: roadRainGarden, hydrology, waterBankData, parentGroup: modelRoot,
      pathData, treeSoilData, siteBox: modelBox, sceneRoot: gltfScene, modelScale: modelScaleNow,
      initialConfig: activeProjectConfig,
    });
    const { grassCount, tallClumpCount, flowerCount, fireflyCount = 0, flowerPatches } = grassResult;

    // Pass 3.2: Procedural road embellishment (curbs, crosswalks, median grass, promenade edging & rain gardens)
    const roadSiteBox = effectiveWaterCutBox.clone();
    for (const rm of [...roadAsphalt, ...roadSidewalk, ...roadMedian, ...roadPromenade, ...roadRainGarden]) {
      roadSiteBox.expandByObject(rm);
    }
    const autoRainGardenMat =
      roadPromenade.length > 0 ? materialSystem.createRainGardenMaterial(modelScaleNow, true) : null;
    const roadEmbellishStats = roadEmbellishmentSystem
      ? roadEmbellishmentSystem.buildForModel({
          asphaltMeshes: roadAsphalt,
          sidewalkMeshes: roadSidewalk,
          medianMeshes: roadMedian,
          promenadeMeshes: roadPromenade,
          rainGardenMeshes: roadRainGarden,
          lotFenceMeshes: roadLotFence,
          terrainMeshes: [...terrainMeshes, ...grassMeshes],
          siteBox: roadSiteBox.isEmpty() ? modelBox : roadSiteBox,
          modelScale: modelScaleNow,
          parentGroup: modelRoot,
          initialConfig: activeProjectConfig,
          rainGardenMaterial: autoRainGardenMat,
          onAutoRainGardenChanged: ({ bedMeshes, borderEdges, config }) => {
            grassSystem.scatterAutoRainGarden({
              meshes: bedMeshes,
              borderEdges,
              modelScale: modelScaleNow,
              parentGroup: modelRoot,
              treeSoilData,
              initialConfig: config || getActiveProjectConfig(),
            });
          },
        })
      : {
          curbEdgeCount: 0, crossingCount: 0, stripeCount: 0, medianEdges: [], promenadeEdgeCount: 0,
          manualRainGardenEdges: [], autoRainGardenIslands: 0, autoRainGardenBedMeshes: [],
          autoRainGardenBorderEdges: [], lotFenceCount: 0, lotFencePosts: 0, lotFencePickets: 0,
        };
    const medianGrassCount =
      roadMedian.length > 0
        ? grassSystem.scatterMedianGrass({
            medianMeshes: roadMedian,
            curbEdges: roadEmbellishStats.medianEdges,
            modelScale: modelScaleNow,
            parentGroup: modelRoot,
            treeSoilData,
            initialConfig: activeProjectConfig,
          })
        : 0;
    const manualRainGardenVegCount =
      roadRainGarden.length > 0
        ? grassSystem.scatterManualRainGarden({
            meshes: roadRainGarden,
            borderEdges: roadEmbellishStats.manualRainGardenEdges,
            modelScale: modelScaleNow,
            parentGroup: modelRoot,
            treeSoilData,
            initialConfig: activeProjectConfig,
          })
        : 0;
    const autoRainGardenVegCount =
      roadEmbellishStats.autoRainGardenBedMeshes?.length > 0
        ? grassSystem.scatterAutoRainGarden({
            meshes: roadEmbellishStats.autoRainGardenBedMeshes,
            borderEdges: roadEmbellishStats.autoRainGardenBorderEdges,
            modelScale: modelScaleNow,
            parentGroup: modelRoot,
            treeSoilData,
            initialConfig: activeProjectConfig,
          })
        : 0;
    const butterflySystem = createButterflySystem(flowerPatches, modelRoot, {
      getModelRadius: () => getModelBounds().radius,
      getInitialElevationDeg: () => solarSystem.getLastElevationDeg(),
      isClayMode,
      isEnabled: () => getActiveProjectConfig().borboletas,
    });
    activeDynamicState.butterflySystem = butterflySystem;

    const pathBorderCounts = pathData.hasPath
      ? scatterPathBorderDetails(pathPreMeshes, grassMeshes, pathData, modelRoot, {
          grassSystem,
          rockTextures: sharedTextures.rockTextures,
          onRegisterGrassObject: (obj) => activeDynamicState.grassObjects.push(obj),
        })
      : { borderGrass: 0, borderStones: 0 };

    const onRegisterCanopyObject = (obj) => activeDynamicState.proceduralCanopyObjects.push(obj);
    const pineFrondCount = scatterPineCanopies(pineCanopyEntries, modelRoot, {
      materialSystem,
      onRegisterCanopyObject,
    });
    const canopyClusterCount = scatterCanopyFoliage(canopyEntries, modelRoot, {
      materialSystem,
      onRegisterCanopyObject,
    });
    const proxyTreeStats = treeScatterSystem
      ? treeScatterSystem.buildForModel({
          markers: detectedTreeProxies || [],
          parentGroup: modelRoot,
          modelBox,
          initialConfig: activeProjectConfig,
        })
      : { treeCount: 0 };

    const shorelineGroundMeshes = [...terrainMeshes, ...grassMeshes];
    const shoreCounts = hasWater
      ? scatterShorelineDetails(
          shorelineGroundMeshes,
          hydrology,
          modelRoot,
          waterBankData,
          waterPreMeshes,
          { materialSystem }
        )
      : { pebbles: 0, reeds: 0, cattails: 0 };

    // Pass 3.5–3.6: Build urban traffic, pedestrians, park leisure & animals
    const { trafficSystem, pedestrianSystem, parkSystem, animalSystem } = urbanLifeSystem.buildForModel({
      routeNodes,
      asphaltMeshes,
      pedRouteNodes,
      sidewalkMeshes: [...sidewalkMeshes, ...promenadeMeshes],
      pathPreMeshes,
      pathData,
      parkGrassMeshes,
      hydrology,
      waterBankData,
      treeSoilData,
      modelRoot,
    });
    activeDynamicState.trafficSystem = trafficSystem;
    activeDynamicState.pedestrianSystem = pedestrianSystem;
    activeDynamicState.parkSystem = parkSystem;
    activeDynamicState.animalSystem = animalSystem;

    // Pass 3.7: Build atmosphere-synced sculpted 3D cumulus clouds
    const cloudSystem = createCloudSystem({
      modelRoot,
      sharedAnimUniforms,
      getModelBounds,
      getFog: () => scene.fog,
    });
    activeDynamicState.cloudSystem = cloudSystem;

    // Pass 3.8: Extract spatial audio anchors per semantic layer
    activeDynamicState.hasWater = hasWater;
    activeDynamicState.hasAsphalt = asphaltMeshes.length > 0 || routeNodes.length > 0;

    const waterAnchors = hasWater
      ? sampleWorldAnchorPointsFromMeshes(waterPreMeshes, 64)
      : { points: [], boxes: [] };
    if (waterAnchors.boxes.length > 0) {
      const wBox = new THREE.Box3();
      for (const b of waterAnchors.boxes) wBox.union(b);
      wBox.getCenter(activeDynamicState.waterCenter);
    } else {
      activeDynamicState.waterCenter.copy(modelCenter);
    }

    const foliageAnchorMeshes = [
      ...canopyEntries.map((c) => c.mesh),
      ...pineCanopyEntries.map((c) => c.mesh),
    ];
    const foliageAnchors = { points: [], boxes: [] };
    const foliageStep = Math.max(1, Math.floor(foliageAnchorMeshes.length / 48));
    for (let i = 0; i < foliageAnchorMeshes.length && foliageAnchors.points.length < 48; i += foliageStep) {
      const fMesh = foliageAnchorMeshes[i];
      if (!fMesh) continue;
      fMesh.updateMatrixWorld(true);
      const fBox = new THREE.Box3().setFromObject(fMesh);
      if (!fBox.isEmpty()) {
        foliageAnchors.points.push(fBox.getCenter(new THREE.Vector3()));
        foliageAnchors.boxes.push(fBox);
      }
    }

    const roadAnchorTargets = [...asphaltMeshes, ...routeNodes];
    const roadAnchors =
      roadAnchorTargets.length > 0
        ? sampleWorldAnchorPointsFromMeshes(roadAnchorTargets, 48)
        : { points: [], boxes: [] };

    const pathAnchorTargets = [...pathPreMeshes, ...sidewalkMeshes, ...promenadeMeshes];
    const pathAnchors =
      pathAnchorTargets.length > 0
        ? sampleWorldAnchorPointsFromMeshes(pathAnchorTargets, 48)
        : { points: [], boxes: [] };

    audioEngine.setSceneProfile({
      hasWater: activeDynamicState.hasWater,
      waterAnchors,
      hasFoliage: foliageAnchors.points.length > 0,
      foliageAnchors,
      hasRoads: activeDynamicState.hasAsphalt,
      roadAnchors,
      hasPaths: pathAnchors.points.length > 0,
      pathAnchors,
    });

    // Pass 4: Build clustered night lighting, optical halo sprites & nighttime glass clarity
    const lightingStats = lightingSystem.buildForModel({
      warmMeshes: warmLightMeshes,
      coolMeshes: coolLightMeshes,
      glassMeshes,
      modelRoot,
      modelBox,
    });

    // Sync night lighting intensity with current hour immediately
    updateNightLights(solarSystem.getNightFactor());

    // Console report of recognized semantic markers
    console.group(`[Portfólio 3D] Marcadores semânticos — ${projectName}`);
    if (markerBuckets.size === 0) {
      console.info('Nenhum marcador semântico (MAT_* / prefixos) detectado neste modelo.');
    } else {
      const summaryRows = [];
      for (const [marker, meshes] of markerBuckets.entries()) {
        summaryRows.push({ Marcador: marker, Malhas: meshes.length });
      }
      console.table(summaryRows);
      if (grassCount > 0 || tallClumpCount > 0) {
        console.info(
          `MAT_GRAMA: ${grassCount} tufos base + ${tallClumpCount} moitas altas | ${flowerCount} flores em ${flowerPatches.length} mancha(s) | ${butterflySystem ? butterflySystem.count : 0} borboleta(s) | ${fireflyCount} vagalumes noturnos.`
        );
      }
      if (treeSoilData.hasTrees) {
        console.info(
          `Solo orgânico sob árvores (MAT_GRAMA): ${treeSoilData.count} tronco(s) detectado(s) (${treeSoilData.legibleCount} mancha(s) legível(is), ${treeSoilData.subtleCount} sutil(is)) | DataTexture ${treeSoilData.texWidth}x1 Float.`
        );
      }
      if (pathBorderCounts.borderGrass > 0 || pathBorderCounts.borderStones > 0) {
        console.info(
          `MAT_CAMINHO (borda orgânica): ${pathData.boundarySegments?.length || 0} arestas laterais | ${pathBorderCounts.borderGrass} tufos de transição | ${pathBorderCounts.borderStones} pedras/seixos embutidos.`
        );
      }
      if (pineFrondCount > 0) {
        console.info(
          `MAT_COPA_PINHEIRO / PINHEIRO_: ${pineCanopyEntries.length} cone(s) ocultado(s) e substituído(s) por ${pineFrondCount} frondes pendentes de conífera.`
        );
      }
      if (canopyClusterCount > 0) {
        console.info(
          `MAT_COPA / MAT_COPA_FOLHOSA / COPA_: ${canopyEntries.length} copa(s) base ocultada(s) e substituída(s) por ${canopyClusterCount} aglomerados de folhosas instanciados.`
        );
      }
      if (proxyTreeStats.treeCount > 0) {
        console.info(
          `MAT_ARVORE_PROXY / ARVORE_ (js/treeScatter.js): ${proxyTreeStats.treeCount} marcador(es) substituído(s) por 2 InstancedMesh (troncos + copas low-poly com vento).`
        );
      }
      if (hasWater) {
        console.info(
          `MAT_AGUA: cota Y = ${hydrology.waterMinY.toFixed(3)}..${waterY.toFixed(3)} | fluxo (${hydrology.flowDir.x.toFixed(2)}, ${hydrology.flowDir.y.toFixed(2)}) | ${waterBankData.bankSegments?.length || 0} segmentos de margem com feathering simétrico e filete de menisco.`
        );
      }
      if (shoreCounts.pebbles > 0 || shoreCounts.reeds > 0 || shoreCounts.cattails > 0) {
        console.info(
          `Margens ciliares (MAT_TERRENO/MAT_GRAMA): ${shoreCounts.pebbles} seixos rasos/submersos, ${shoreCounts.reeds} touceiras de juncos e ${shoreCounts.cattails} taboas instanciadas.`
        );
      }
      if (lightingStats.pointLightCount > 0 || lightingStats.haloCount > 0) {
        console.info(
          `Iluminação noturna (js/lighting.js): ${lightingStats.warmClusters} cluster(s) quente(s) + ${lightingStats.coolClusters} cluster(s) frio(s) | ${lightingStats.pointLightCount} PointLight(s) e ${lightingStats.haloCount} halo(s).`
        );
      }
      if (activeDynamicState.smokeSystems.length > 0) {
        console.info(`Fumaça: ${activeDynamicState.smokeSystems.length} emissor(es) animado(s).`);
      }
      if (trafficSystem) {
        console.info(
          `Tráfego urbano (${trafficSystem.sourceMode}): ${trafficSystem.vehicleCount} veículo(s) em ${trafficSystem.routeCount} trecho(s).`
        );
      }
      if (pedestrianSystem) {
        console.info(
          `Escalas humanas croqui (${pedestrianSystem.sourceMode}): até ${pedestrianSystem.maxCount} figuras em nanquim (${pedestrianSystem.groupCount} grupos, ${pedestrianSystem.dogWalkerCount} tutores c/ cão, ${pedestrianSystem.cyclistCount} ciclistas) e ${pedestrianSystem.catCount} gato(s) em ${pedestrianSystem.routeCount} trecho(s).`
        );
      }
      if (parkSystem) {
        console.info(
          `MAT_GRAMA_PARQUE: ${parkSystem.spotCount} ponto(s) de lazer em croqui preparados (${parkSystem.shadedSpotCount} sob sombra de árvores) — ${activeProjectConfig.pessoasParque ? 'ativo' : 'opcional (desligado)'}.`
        );
      }
      if (animalSystem) {
        console.info(
          `Animais (${animalSystem.sourceMode}): até ${animalSystem.maxCount} animais estilizados em ${animalSystem.routeCount} trecho(s).`
        );
      }
      if (
        roadEmbellishStats.curbEdgeCount > 0 ||
        roadEmbellishStats.stripeCount > 0 ||
        medianGrassCount > 0 ||
        roadEmbellishStats.promenadeEdgeCount > 0 ||
        manualRainGardenVegCount > 0 ||
        autoRainGardenVegCount > 0 ||
        roadEmbellishStats.lotFenceCount > 0
      ) {
        console.info(
          `Embelezamento viário (js/roadEmbellishment.js): ${roadEmbellishStats.curbEdgeCount} aresta(s) de meio-fio | ${roadEmbellishStats.crossingCount} travessia(s) (${roadEmbellishStats.stripeCount} faixas) | ${medianGrassCount} tufos em MAT_CANTEIRO | ${roadEmbellishStats.promenadeEdgeCount} aresta(s) de guia nivelada | ${roadEmbellishStats.autoRainGardenIslands} ilha(s) de jardim de chuva central (${autoRainGardenVegCount} veg. auto + ${manualRainGardenVegCount} veg. manual) | ${roadEmbellishStats.lotFenceCount} lote(s) com gradil (${roadEmbellishStats.lotFencePosts} montantes, ${roadEmbellishStats.lotFencePickets} barras).`
        );
      }
      if (detectedNorthDeg !== null) {
        console.info(`NORTE_ (${northMarkerName}): Norte do projeto calibrado em ${Math.round(detectedNorthDeg)}°.`);
      }
    }
    console.groupEnd();

    // Refresh sun & solar arc now that NORTE_ and lights are ready
    solarSystem.updateTimeOfDay(solarSystem.getCurrentHour());
  }

  return {
    clearDynamicSceneState,
    processSemanticModel,
  };
}
