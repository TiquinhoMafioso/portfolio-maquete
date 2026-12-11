// ============================================================================
// Scene Modes, Project Config Application & Quality Controller (js/sceneController.js)
// ES Module nativo — aplica configurações por projeto, modos visuais e presets
// de qualidade gráfica aos sistemas ativos da cena.
// ============================================================================

import { ENABLE_WHITE_MODEL } from './materials.js';
import { scaleCountByQuality } from './quality.js';
import { setSceneContext } from './state.js';
import { normalizeProjectConfig } from './projectLoader.js';

export function createSceneController({
  isDevMode,
  dom,
  camera,
  renderer,
  composer,
  sunLight,
  sharedAnimUniforms,
  activeDynamicState,
  qualityController,
  materialSystem,
  grassSystem,
  contourSystem,
  lightingSystem,
  waterSystem,
  urbanLifeSystem,
  roadEmbellishmentSystem,
  treeScatterSystem,
  solarSystem,
  audioEngine,
  cameraViewManager,
  birdFlock,
  getModelBounds,
  getActiveModelGroup,
  getUI,
  getDevPanel,
  state,
}) {
  const _cloudQualityScratch = {
    nuvens: true,
    quantidadeNuvens: 4,
    escalaNuvens: 1.0,
    alturaNuvens: 1.0,
  };

  function getCloudQualityConfig(cfg) {
    const preset = qualityController.getPreset();
    const baseClouds = Number(cfg?.quantidadeNuvens ?? 4);
    _cloudQualityScratch.nuvens = Boolean(cfg?.nuvens);
    _cloudQualityScratch.quantidadeNuvens = scaleCountByQuality(baseClouds, preset.particlesMult, 1);
    _cloudQualityScratch.escalaNuvens = cfg?.escalaNuvens ?? 1.0;
    _cloudQualityScratch.alturaNuvens = cfg?.alturaNuvens ?? 1.0;
    return _cloudQualityScratch;
  }

  function updateNightLights(nightFactor) {
    lightingSystem.update(nightFactor, state.activeProjectConfig.intensidadeLuzes, state.isClayMode);
    urbanLifeSystem.setNightGlow(solarSystem.getTrafficLightsFactor());
  }

  function syncGrassAndFlowersVisibility() {
    grassSystem.applyConfig(state.activeProjectConfig, {
      isContoursEnabled: state.isContoursEnabled,
      isClayMode: state.isClayMode,
    });
  }

  function syncLeafDensity() {
    if (sharedAnimUniforms?.uLeafDensity) {
      sharedAnimUniforms.uLeafDensity.value = state.activeProjectConfig.densidadeFolhas;
    }
  }

  function syncRoadEmbellishment() {
    roadEmbellishmentSystem?.applyConfig(state.activeProjectConfig);
    syncGrassAndFlowersVisibility();
  }

  function syncTreeProxies() {
    treeScatterSystem?.applyConfig(state.activeProjectConfig);
  }

  function applySoilCutMode() {
    materialSystem.applySoilCutMode(activeDynamicState.soilCutMeshes, {
      isSoilGeological: state.isSoilGeological,
      isClayMode: state.isClayMode,
      modelSoilCutGeoMat: activeDynamicState.soilCutGeologicalMat,
    });
    getUI()?.syncSoilModeButtonUI(state.isSoilGeological);
    if (!state.isSyncingProjectConfig) {
      state.activeProjectConfig.corteSolo = state.isSoilGeological ? 'geologico' : 'liso';
      getDevPanel()?.syncSoilCutControl(
        state.activeProjectConfig.corteSolo,
        state.activeProjectConfig.intensidadeLuzes
      );
    }
  }

  function toggleSoilCutMode() {
    if (!isDevMode) return;
    state.isSoilGeological = !state.isSoilGeological;
    applySoilCutMode();
  }

  function applyTrafficMode() {
    urbanLifeSystem.setTrafficVisible(state.isTrafficEnabled);
    getUI()?.syncTrafficButtonUI(state.isTrafficEnabled);
    if (!state.isSyncingProjectConfig) {
      state.activeProjectConfig.trafego = state.isTrafficEnabled;
      getDevPanel()?.syncTrafficControl(state.isTrafficEnabled);
    }
  }

  function toggleTrafficMode() {
    state.isTrafficEnabled = !state.isTrafficEnabled;
    applyTrafficMode();
  }

  function applyContoursMode() {
    contourSystem.applyState({
      enabled: state.isContoursEnabled,
      step: state.activeProjectConfig.equidistanciaCurvas,
      majorEvery: state.activeProjectConfig.curvaMestraCada,
      opacity: state.activeProjectConfig.opacidadeCurvas,
      clayMode: state.isClayMode,
    });
    syncGrassAndFlowersVisibility();
    getUI()?.syncContoursButtonUI(state.isContoursEnabled);
  }

  function toggleContoursMode() {
    state.isContoursEnabled = !state.isContoursEnabled;
    applyContoursMode();
  }

  function toggleAmbientAudio() {
    if (!state.activeProjectConfig.somAmbiente) return;
    audioEngine.setUserEnabled(!audioEngine.isUserEnabled, state.activeProjectConfig, state.isClayMode);
    getUI()?.syncAudioButtonUI();
  }

  function refreshCloudsNow() {
    activeDynamicState.cloudSystem?.update(
      0,
      sharedAnimUniforms.uTime.value,
      solarSystem.getCurrentWeather().wind,
      solarSystem.getGoldenFactor(),
      solarSystem.getNightFactor(),
      state.isClayMode,
      getCloudQualityConfig(state.activeProjectConfig)
    );
  }

  function applyMaterialMode() {
    if (!ENABLE_WHITE_MODEL) state.isClayMode = false;
    sharedAnimUniforms.uClayMode.value = state.isClayMode ? 1.0 : 0.0;
    const hideForContours = state.isContoursEnabled && state.activeProjectConfig.ocultarGramaCurvas;
    const showGrass = state.activeProjectConfig.grama && !hideForContours;

    materialSystem.applyClayModeToModel(getActiveModelGroup(), {
      isClayMode: state.isClayMode,
      showGrass,
      copasProcedurais: state.activeProjectConfig.copasProcedurais,
    });
    urbanLifeSystem.applyClayMode(state.isClayMode, solarSystem.getTrafficLightsFactor());
    treeScatterSystem?.applyClayMode?.(state.isClayMode);
    refreshCloudsNow();
    activeDynamicState.butterflySystem?.update(
      0,
      sharedAnimUniforms.uTime.value,
      solarSystem.getLastElevationDeg(),
      state.isClayMode,
      state.activeProjectConfig.borboletas,
      qualityController.getPreset().particlesMult
    );
    audioEngine.syncMasterGain(state.activeProjectConfig, state.isClayMode, 0.55);
    waterSystem.setClayMode(state.isClayMode);
    contourSystem.setClayMode(state.isClayMode);
    syncGrassAndFlowersVisibility();
    updateNightLights(solarSystem.getNightFactor());
    getUI()?.syncClayModeButtonUI(state.isClayMode);
  }

  function toggleClayMode() {
    if (!ENABLE_WHITE_MODEL) {
      state.isClayMode = false;
      sharedAnimUniforms.uClayMode.value = 0.0;
      return;
    }
    state.isClayMode = !state.isClayMode;
    applyMaterialMode();
  }

  function applyProjectConfigToScene(rawConfig, applyPresets = false) {
    const cfg = normalizeProjectConfig(rawConfig);
    state.activeProjectConfig = cfg;
    setSceneContext({ activeProjectConfig: cfg });
    state.isSyncingProjectConfig = true;

    try {
      syncGrassAndFlowersVisibility();
      syncLeafDensity();
      roadEmbellishmentSystem?.applyConfig(cfg);
      treeScatterSystem?.applyConfig(cfg);
      const qualityPreset = qualityController.getPreset();
      activeDynamicState.butterflySystem?.update(
        0,
        sharedAnimUniforms.uTime.value,
        solarSystem.getLastElevationDeg(),
        state.isClayMode,
        cfg.borboletas,
        qualityPreset.particlesMult
      );

      for (const obj of activeDynamicState.proceduralCanopyObjects) obj.visible = cfg.copasProcedurais;
      for (const baseMesh of activeDynamicState.baseCanopyMeshes) {
        baseMesh.visible = !cfg.copasProcedurais;
        baseMesh.castShadow = !cfg.copasProcedurais;
        baseMesh.receiveShadow = !cfg.copasProcedurais;
        if (!cfg.copasProcedurais) {
          baseMesh.material = state.isClayMode
            ? materialSystem.shared.whiteModelMaterial
            : baseMesh.userData.originalMaterial;
        }
      }

      if (!cfg.passaros) birdFlock.group.visible = false;
      refreshCloudsNow();

      state.isTrafficEnabled = cfg.trafego;
      applyTrafficMode();
      urbanLifeSystem.refreshNow({
        cfg,
        trafficEnabled: state.isTrafficEnabled,
        trafficLightsFactor: solarSystem.getTrafficLightsFactor(),
      });

      updateNightLights(solarSystem.getNightFactor());
      for (const obj of activeDynamicState.bedEcosystemObjects) obj.visible = cfg.ecossistemaLeito;

      sharedAnimUniforms.uWaterInteractive.value = cfg.aguaInterativa ? 1.0 : 0.0;
      if (!cfg.aguaInterativa) {
        waterSystem.clearSplashes();
        waterSystem.resetRipples();
      }

      for (const smoke of activeDynamicState.smokeSystems) {
        if (smoke.points) smoke.points.visible = cfg.fumaca;
      }
      audioEngine.syncMasterGain(cfg, state.isClayMode, 0.55);
      getUI()?.syncAudioButtonUI();

      cameraViewManager.setCustomViews(cfg.vistas);
      getUI()?.renderPublicViewButtons();
      if (applyPresets) state.isContoursEnabled = Boolean(cfg.curvasNivel);
      applyContoursMode();

      if (applyPresets) {
        if (!ENABLE_WHITE_MODEL) {
          state.isClayMode = false;
          sharedAnimUniforms.uClayMode.value = 0.0;
        }
        state.isSoilGeological = cfg.corteSolo !== 'liso';
        applySoilCutMode();
        solarSystem.applyProjectPresets(cfg);
      }
    } finally {
      state.isSyncingProjectConfig = false;
    }

    getDevPanel()?.syncAll();
  }

  function updateViewportSize() {
    const width = dom.container.clientWidth || window.innerWidth;
    const height = dom.container.clientHeight || window.innerHeight;
    const pixelRatio = qualityController.getPixelRatio();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    grassSystem.updateFireflies(solarSystem.getLastElevationDeg());
    if (getActiveModelGroup()) {
      const { center, radius } = getModelBounds();
      cameraViewManager.computeDefaultViews(center, radius);
    }
  }

  function applyQualityPreset(preset) {
    if (!preset) return;
    const targetShadowSize = qualityController.getShadowMapSize(renderer);
    if (sunLight.shadow.mapSize.x !== targetShadowSize || sunLight.shadow.mapSize.y !== targetShadowSize) {
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
      if (sunLight.shadow.mapPass) {
        sunLight.shadow.mapPass.dispose();
        sunLight.shadow.mapPass = null;
      }
      sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      sunLight.shadow.needsUpdate = true;
    }

    updateViewportSize();
    setSceneContext({ qualityTier: preset.id });
    grassSystem.setQualityMultipliers({
      grassDensityMult: preset.grassDensityMult,
      particlesMult: preset.particlesMult,
    });
    lightingSystem.setMaxRealLights(preset.maxNightLights);
    urbanLifeSystem.refreshNow({
      cfg: state.activeProjectConfig,
      trafficEnabled: state.isTrafficEnabled,
      trafficLightsFactor: solarSystem.getTrafficLightsFactor(),
    });
    refreshCloudsNow();
    activeDynamicState.butterflySystem?.update(
      0,
      sharedAnimUniforms.uTime.value,
      solarSystem.getLastElevationDeg(),
      state.isClayMode,
      state.activeProjectConfig.borboletas,
      preset.particlesMult
    );
    getUI()?.syncQualityButtonUI();
  }

  return {
    getCloudQualityConfig,
    updateNightLights,
    syncGrassAndFlowersVisibility,
    syncLeafDensity,
    syncRoadEmbellishment,
    syncTreeProxies,
    applySoilCutMode,
    toggleSoilCutMode,
    applyTrafficMode,
    toggleTrafficMode,
    applyContoursMode,
    toggleContoursMode,
    toggleAmbientAudio,
    refreshCloudsNow,
    applyMaterialMode,
    toggleClayMode,
    applyProjectConfigToScene,
    updateViewportSize,
    applyQualityPreset,
  };
}
