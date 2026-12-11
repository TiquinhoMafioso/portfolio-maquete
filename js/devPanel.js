import * as THREE from 'three';
import { normalizeContourConfig } from './contours.js';
import {
  GRASS_DENSITY_MAX,
  GRASS_DENSITY_MIN,
  GRASS_HEIGHT_MAX,
  GRASS_HEIGHT_MIN,
} from './grass.js';
import { LIGHTING_INTENSITY_MAX, LIGHTING_INTENSITY_MIN } from './lighting.js';
import {
  CURB_HEIGHT_MAX,
  CURB_HEIGHT_MIN,
  FENCE_HEIGHT_MAX,
  FENCE_HEIGHT_MIN,
  FENCE_SETBACK_MAX,
  FENCE_SETBACK_MIN,
  RAIN_GARDEN_WIDTH_PCT_MAX,
  RAIN_GARDEN_WIDTH_PCT_MIN,
} from './roadEmbellishment.js';
import { LEAF_DENSITY_MAX, LEAF_DENSITY_MIN } from './vegetationShaders.js';
import { TREE_PROXY_SCALE_MAX, TREE_PROXY_SCALE_MIN } from './treeScatter.js';
import { CLIMA_TO_WEATHER_INDEX } from './solar.js';
import {
  queryDevDom,
  syncDevConfigInputs,
  syncDevFichaInputs,
  syncDevLocationControls,
  syncDevNorthControls,
  syncDevSolarControls,
} from './devSync.js';
import {
  createDevPersistenceController,
  createDevStatusHelper,
  createDevViewsController,
  extractAndRenderModelStats,
  resetProjectMetaUI,
} from './devTools.js';

// ============================================================================
// Developer & Curation Panel Controller (js/devPanel.js)
// ES Module nativo — ativo exclusivamente quando ?dev=1 está presente na URL.
// ============================================================================

/**
 * Create the self-contained Developer / Curation Panel controller (?dev=1).
 * In public mode (isDevMode === false), hides #dev-panel and attaches zero listeners.
 */
export function createDevPanelController({
  isDevMode,
  getActiveProject,
  getActiveProjectConfig,
  setActiveProjectConfig,
  getActiveProjectFicha,
  setIsContoursEnabled,
  getIsClayMode,
  getIsTrafficEnabled,
  normalizeProjectConfig,
  normalizeFichaTecnica,
  formatDisplayName,
  cameraViewManager,
  solarSystem,
  urbanLifeSystem,
  audioEngine,
  getViewButtonsSlot,
  applyProjectConfigToScene,
  syncGrassAndFlowersVisibility,
  syncLeafDensity,
  syncRoadEmbellishment,
  syncTreeProxies,
  refreshCloudsNow,
  updateNightLights,
  applyContoursMode,
  renderFichaTecnica,
  renderPublicViewButtons,
  goToView,
}) {
  const devDom = queryDevDom();
  const statusHelper = createDevStatusHelper(devDom.devStatusMsg);

  const cleanupListeners = [];
  let isBound = false;

  function listen(el, type, fn) {
    if (!el) return;
    el.addEventListener(type, fn);
    cleanupListeners.push(() => el.removeEventListener(type, fn));
  }

  const viewsController = createDevViewsController({
    devDom,
    cameraViewManager,
    getActiveProjectConfig,
    getCurrentHour: () => solarSystem.getCurrentHour(),
    getViewButtonsSlot,
    onGoToView: goToView,
    onRenderPublicViewButtons: renderPublicViewButtons,
    setDevStatus: statusHelper.setStatus,
    listen,
  });

  const persistenceController = createDevPersistenceController({
    devDom,
    getActiveProject,
    getActiveProjectConfig,
    setActiveProjectConfig,
    getActiveProjectFicha,
    normalizeProjectConfig,
    normalizeFichaTecnica,
    formatDisplayName,
    getSolarPersistableSnapshot: (fallbackNorth, sliderNorth) =>
      solarSystem.getPersistableSnapshot(fallbackNorth, sliderNorth),
    getViewsSerializableConfig: () => cameraViewManager.getSerializableConfig(),
    setDevStatus: statusHelper.setStatus,
    listen,
  });

  function syncSolarControls(event = { reason: 'all' }) {
    if (!isDevMode) return;
    syncDevSolarControls(devDom, solarSystem, getActiveProjectConfig(), event);
  }

  function syncFichaInputs(ficha) {
    if (!isDevMode) return;
    syncDevFichaInputs(devDom, ficha, normalizeFichaTecnica);
  }

  function syncSoilCutControl(corteSolo, intensidadeLuzes) {
    if (!isDevMode) return;
    if (devDom.devCfgCorteSolo) devDom.devCfgCorteSolo.value = corteSolo;
    if (devDom.devCfgIntensidadeLuzes) {
      devDom.devCfgIntensidadeLuzes.value = String(intensidadeLuzes);
    }
    if (devDom.devCfgIntensidadeLuzesVal) {
      devDom.devCfgIntensidadeLuzesVal.textContent = `${Number(intensidadeLuzes).toFixed(2)}×`;
    }
  }

  function syncTrafficControl(enabled) {
    if (!isDevMode) return;
    if (devDom.devCfgTrafego) devDom.devCfgTrafego.checked = Boolean(enabled);
  }

  function syncAll() {
    if (!isDevMode) return;
    syncDevConfigInputs(devDom, getActiveProject(), getActiveProjectConfig());
    syncDevLocationControls(devDom, solarSystem.getLocationState());
    syncDevFichaInputs(devDom, getActiveProjectFicha(), normalizeFichaTecnica);
    viewsController.renderViewsList();
  }

  // --- Bind all DEV panel listeners (only executed when ?dev=1) ---
  function bindEvents() {
    if (!isDevMode || isBound) return;
    isBound = true;

    listen(devDom.devPanelToggle, 'click', () => {
      if (!devDom.devPanel || !devDom.devPanelToggle) return;
      const isCollapsed = devDom.devPanel.classList.toggle('collapsed');
      devDom.devPanelToggle.setAttribute('aria-expanded', String(!isCollapsed));
    });

    const bindDevToggle = (el, key) => {
      listen(el, 'change', () => {
        const cfg = getActiveProjectConfig();
        cfg[key] = Boolean(el.checked);
        applyProjectConfigToScene(cfg, false);
      });
    };

    bindDevToggle(devDom.devCfgGrama, 'grama');
    bindDevToggle(devDom.devCfgCopas, 'copasProcedurais');
    bindDevToggle(devDom.devCfgPassaros, 'passaros');
    bindDevToggle(devDom.devCfgBorboletas, 'borboletas');
    bindDevToggle(devDom.devCfgNuvens, 'nuvens');
    bindDevToggle(devDom.devCfgTrafego, 'trafego');
    bindDevToggle(devDom.devCfgPedestres, 'pedestres');
    bindDevToggle(devDom.devCfgAnimais, 'animais');
    bindDevToggle(devDom.devCfgLeito, 'ecossistemaLeito');
    bindDevToggle(devDom.devCfgAgua, 'aguaInterativa');
    bindDevToggle(devDom.devCfgFumaca, 'fumaca');
    bindDevToggle(devDom.devCfgSom, 'somAmbiente');
    bindDevToggle(devDom.devCfgMeioFio, 'meioFioAtivo');
    bindDevToggle(devDom.devCfgFaixasPedestres, 'faixasPedestres');
    bindDevToggle(devDom.devCfgIgnorarCulDeSac, 'ignorarCulDeSac');
    bindDevToggle(devDom.devCfgCanteiroVivo, 'canteiroVivo');
    bindDevToggle(devDom.devCfgJardimChuvaPasseio, 'jardimChuvaPasseio');
    bindDevToggle(devDom.devCfgGradilAtivo, 'gradilAtivo');
    bindDevToggle(devDom.devCfgPortaoGradil, 'portaoGradil');
    bindDevToggle(devDom.devCfgArvoresProxy, 'arvoresProxyAtivo');

    // Curb height slider (Urbanismo / Entorno)
    listen(devDom.devCfgAlturaMeioFio, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.alturaMeioFio = THREE.MathUtils.clamp(
        Math.round(val * 100) / 100,
        CURB_HEIGHT_MIN,
        CURB_HEIGHT_MAX
      );
      if (devDom.devCfgAlturaMeioFioVal) {
        devDom.devCfgAlturaMeioFioVal.textContent = `${cfg.alturaMeioFio.toFixed(2)} m`;
      }
      syncRoadEmbellishment?.();
    });

    // Central rain garden width slider (MAT_PASSEIO_URBANO, 20%–45%)
    listen(devDom.devCfgLarguraJardimPasseio, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.larguraJardimPasseio = THREE.MathUtils.clamp(
        Math.round(val),
        RAIN_GARDEN_WIDTH_PCT_MIN,
        RAIN_GARDEN_WIDTH_PCT_MAX
      );
      if (devDom.devCfgLarguraJardimPasseioVal) {
        devDom.devCfgLarguraJardimPasseioVal.textContent = `${cfg.larguraJardimPasseio}%`;
      }
      syncRoadEmbellishment?.();
    });

    // Inset metallic lot fence setback & height sliders (MAT_LOTE_GRADIL)
    listen(devDom.devCfgRecuoGradil, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.recuoGradil = THREE.MathUtils.clamp(Math.round(val * 100) / 100, FENCE_SETBACK_MIN, FENCE_SETBACK_MAX);
      if (devDom.devCfgRecuoGradilVal) {
        devDom.devCfgRecuoGradilVal.textContent = `${cfg.recuoGradil.toFixed(2)} m`;
      }
      syncRoadEmbellishment?.();
    });

    listen(devDom.devCfgAlturaGradil, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.alturaGradil = THREE.MathUtils.clamp(Math.round(val * 100) / 100, FENCE_HEIGHT_MIN, FENCE_HEIGHT_MAX);
      if (devDom.devCfgAlturaGradilVal) {
        devDom.devCfgAlturaGradilVal.textContent = `${cfg.alturaGradil.toFixed(2)} m`;
      }
      syncRoadEmbellishment?.();
    });

    // Grass, flowers & park leisure controls
    listen(devDom.devCfgAlturaGrama, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.alturaGrama = THREE.MathUtils.clamp(
        Math.round(val * 20) / 20,
        GRASS_HEIGHT_MIN,
        GRASS_HEIGHT_MAX
      );
      if (devDom.devCfgAlturaGramaVal) {
        devDom.devCfgAlturaGramaVal.textContent = `${cfg.alturaGrama.toFixed(2)}×`;
      }
      syncGrassAndFlowersVisibility();
    });

    listen(devDom.devCfgDensidadeGrama, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.densidadeGrama = THREE.MathUtils.clamp(
        Math.round(val * 20) / 20,
        GRASS_DENSITY_MIN,
        GRASS_DENSITY_MAX
      );
      if (devDom.devCfgDensidadeGramaVal) {
        devDom.devCfgDensidadeGramaVal.textContent = `${Math.round(cfg.densidadeGrama * 100)}%`;
      }
      syncGrassAndFlowersVisibility();
    });

    listen(devDom.devCfgDensidadeFlores, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.densidadeFlores = THREE.MathUtils.clamp(Math.round(val * 10) / 10, 0.0, 2.5);
      if (devDom.devCfgDensidadeFloresVal) {
        devDom.devCfgDensidadeFloresVal.textContent = `${cfg.densidadeFlores.toFixed(1)}×`;
      }
      syncGrassAndFlowersVisibility();
    });

    listen(devDom.devCfgDensidadeFolhas, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.densidadeFolhas = THREE.MathUtils.clamp(
        Math.round(val * 20) / 20,
        LEAF_DENSITY_MIN,
        LEAF_DENSITY_MAX
      );
      if (devDom.devCfgDensidadeFolhasVal) {
        devDom.devCfgDensidadeFolhasVal.textContent = `${Math.round(cfg.densidadeFolhas * 100)}%`;
      }
      syncLeafDensity?.();
    });

    listen(devDom.devCfgEscalaArvoresProxy, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.escalaArvoresProxy = THREE.MathUtils.clamp(
        Math.round(val * 20) / 20,
        TREE_PROXY_SCALE_MIN,
        TREE_PROXY_SCALE_MAX
      );
      if (devDom.devCfgEscalaArvoresProxyVal) {
        devDom.devCfgEscalaArvoresProxyVal.textContent = `${cfg.escalaArvoresProxy.toFixed(2)}×`;
      }
      syncTreeProxies?.();
    });

    listen(devDom.devCfgPessoasParque, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.pessoasParque = Boolean(event.target.checked);
      urbanLifeSystem.updatePark(0, { cfg });
    });

    listen(devDom.devCfgQtdParque, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.quantidadeParque = THREE.MathUtils.clamp(Math.round(val), 4, 30);
      if (devDom.devCfgQtdParqueVal) {
        devDom.devCfgQtdParqueVal.textContent = String(cfg.quantidadeParque);
      }
      urbanLifeSystem.updatePark(0, { cfg });
    });

    // Audio volume
    listen(devDom.devCfgVolumeSom, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.volumeSom = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.0, 1.0);
      if (devDom.devCfgVolumeSomVal) {
        devDom.devCfgVolumeSomVal.textContent = `${Math.round(cfg.volumeSom * 100)}%`;
      }
      audioEngine.syncMasterGain(cfg, getIsClayMode(), 0.25);
    });

    // Urban scale & counts with linked ratio anchor (vincularEscalaUrbana)
    let urbanScaleAnchor = { car: 1.0, ped: 1.0, animal: 1.0 };
    const captureUrbanScaleAnchor = () => {
      const cfg = getActiveProjectConfig();
      urbanScaleAnchor = {
        car: Math.max(cfg.escalaCarros, 0.25),
        ped: Math.max(cfg.escalaPedestres, 0.25),
        animal: Math.max(cfg.escalaAnimais, 0.25),
      };
    };

    const refreshUrbanEntitiesNow = () => {
      const cfg = getActiveProjectConfig();
      if (devDom.devCfgEscalaCarros) devDom.devCfgEscalaCarros.value = String(cfg.escalaCarros);
      if (devDom.devCfgEscalaCarrosVal) {
        devDom.devCfgEscalaCarrosVal.textContent = `${cfg.escalaCarros.toFixed(2)}×`;
      }
      if (devDom.devCfgEscalaPedestres) {
        devDom.devCfgEscalaPedestres.value = String(cfg.escalaPedestres);
      }
      if (devDom.devCfgEscalaPedestresVal) {
        devDom.devCfgEscalaPedestresVal.textContent = `${cfg.escalaPedestres.toFixed(2)}×`;
      }
      if (devDom.devCfgEscalaAnimais) devDom.devCfgEscalaAnimais.value = String(cfg.escalaAnimais);
      if (devDom.devCfgEscalaAnimaisVal) {
        devDom.devCfgEscalaAnimaisVal.textContent = `${cfg.escalaAnimais.toFixed(2)}×`;
      }
      urbanLifeSystem.refreshNow({
        cfg,
        trafficEnabled: getIsTrafficEnabled(),
        trafficLightsFactor: solarSystem.getTrafficLightsFactor(),
      });
    };

    listen(devDom.devCfgVincularEscala, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.vincularEscalaUrbana = Boolean(event.target.checked);
      captureUrbanScaleAnchor();
    });

    const bindUrbanScaleSlider = (sliderEl, primaryKey, anchorKey) => {
      listen(sliderEl, 'pointerdown', captureUrbanScaleAnchor);
      listen(sliderEl, 'focus', captureUrbanScaleAnchor);
      listen(sliderEl, 'input', (event) => {
        const val = Number(event.target.value);
        if (!Number.isFinite(val)) return;
        const cfg = getActiveProjectConfig();
        const nextVal = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.25, 3.0);
        cfg[primaryKey] = nextVal;

        if (cfg.vincularEscalaUrbana) {
          const ratio = nextVal / Math.max(urbanScaleAnchor[anchorKey], 0.25);
          if (primaryKey !== 'escalaCarros') {
            cfg.escalaCarros = THREE.MathUtils.clamp(
              Math.round(urbanScaleAnchor.car * ratio * 20) / 20,
              0.25,
              3.0
            );
          }
          if (primaryKey !== 'escalaPedestres') {
            cfg.escalaPedestres = THREE.MathUtils.clamp(
              Math.round(urbanScaleAnchor.ped * ratio * 20) / 20,
              0.25,
              3.0
            );
          }
          if (primaryKey !== 'escalaAnimais') {
            cfg.escalaAnimais = THREE.MathUtils.clamp(
              Math.round(urbanScaleAnchor.animal * ratio * 20) / 20,
              0.25,
              3.0
            );
          }
        }
        refreshUrbanEntitiesNow();
      });
    };

    bindUrbanScaleSlider(devDom.devCfgEscalaCarros, 'escalaCarros', 'car');
    bindUrbanScaleSlider(devDom.devCfgEscalaPedestres, 'escalaPedestres', 'ped');
    bindUrbanScaleSlider(devDom.devCfgEscalaAnimais, 'escalaAnimais', 'animal');

    listen(devDom.devCfgQtdCarros, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.quantidadeCarros = THREE.MathUtils.clamp(Math.round(val), 1, 12);
      if (devDom.devCfgQtdCarrosVal) {
        devDom.devCfgQtdCarrosVal.textContent = String(cfg.quantidadeCarros);
      }
      urbanLifeSystem.updateTraffic(0, {
        cfg,
        trafficEnabled: getIsTrafficEnabled(),
        trafficLightsFactor: solarSystem.getTrafficLightsFactor(),
      });
    });

    listen(devDom.devCfgQtdPedestres, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.quantidadePedestres = THREE.MathUtils.clamp(Math.round(val), 2, 30);
      if (devDom.devCfgQtdPedestresVal) {
        devDom.devCfgQtdPedestresVal.textContent = String(cfg.quantidadePedestres);
      }
      urbanLifeSystem.updatePedestrians(0, { cfg });
      urbanLifeSystem.updatePark(0, { cfg });
    });

    listen(devDom.devCfgQtdAnimais, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.quantidadeAnimais = THREE.MathUtils.clamp(Math.round(val), 1, 12);
      if (devDom.devCfgQtdAnimaisVal) {
        devDom.devCfgQtdAnimaisVal.textContent = String(cfg.quantidadeAnimais);
      }
      urbanLifeSystem.updateAnimals(0, { cfg });
    });

    // Clouds controls
    listen(devDom.devCfgQtdNuvens, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.quantidadeNuvens = THREE.MathUtils.clamp(Math.round(val), 1, 10);
      if (devDom.devCfgQtdNuvensVal) {
        devDom.devCfgQtdNuvensVal.textContent = String(cfg.quantidadeNuvens);
      }
      refreshCloudsNow();
    });

    listen(devDom.devCfgEscalaNuvens, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.escalaNuvens = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.4, 2.5);
      if (devDom.devCfgEscalaNuvensVal) {
        devDom.devCfgEscalaNuvensVal.textContent = `${cfg.escalaNuvens.toFixed(2)}×`;
      }
      refreshCloudsNow();
    });

    listen(devDom.devCfgAlturaNuvens, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.alturaNuvens = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.4, 2.2);
      if (devDom.devCfgAlturaNuvensVal) {
        devDom.devCfgAlturaNuvensVal.textContent = `${cfg.alturaNuvens.toFixed(2)}×`;
      }
      refreshCloudsNow();
    });

    // Location & True North (Carta Solar DEV controls)
    listen(devDom.solarCity, 'change', (event) => {
      solarSystem.applyCityPreset(event.target.value);
    });

    const handleManualCoords = () => {
      const lat = Number(devDom.solarLat?.value);
      const lon = Number(devDom.solarLon?.value);
      solarSystem.setManualCoords(lat, lon);
    };
    listen(devDom.solarLat, 'input', handleManualCoords);
    listen(devDom.solarLon, 'input', handleManualCoords);

    listen(devDom.solarNorthSlider, 'input', (event) => {
      solarSystem.setNorthAngle(event.target.value, { syncSliderThumb: false });
    });
    listen(devDom.solarNorthSlider, 'change', (event) => {
      solarSystem.setNorthAngle(event.target.value, { syncSliderThumb: true });
    });

    // Initial solar/climate/soil presets & night lighting intensity
    listen(devDom.devCfgModoSolar, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.modoSolar = event.target.value === 'carta' ? 'carta' : 'livre';
      applyProjectConfigToScene(cfg, true);
    });

    listen(devDom.devCfgHora, 'change', (event) => {
      const val = Number(event.target.value);
      if (Number.isFinite(val)) {
        const cfg = getActiveProjectConfig();
        cfg.horaInicial = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0, 24);
        applyProjectConfigToScene(cfg, true);
      }
    });

    listen(devDom.devCfgClima, 'change', (event) => {
      const val = event.target.value;
      if (Object.prototype.hasOwnProperty.call(CLIMA_TO_WEATHER_INDEX, val)) {
        const cfg = getActiveProjectConfig();
        cfg.clima = val;
        applyProjectConfigToScene(cfg, true);
      }
    });

    listen(devDom.devCfgCorteSolo, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.corteSolo = event.target.value === 'liso' ? 'liso' : 'geologico';
      applyProjectConfigToScene(cfg, true);
    });

    listen(devDom.devCfgIntensidadeLuzes, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.intensidadeLuzes = THREE.MathUtils.clamp(
        Math.round(val * 20) / 20,
        LIGHTING_INTENSITY_MIN,
        LIGHTING_INTENSITY_MAX
      );
      if (devDom.devCfgIntensidadeLuzesVal) {
        devDom.devCfgIntensidadeLuzesVal.textContent = `${cfg.intensidadeLuzes.toFixed(2)}×`;
      }
      updateNightLights(solarSystem.getNightFactor());
    });

    // Topographic contour lines controls
    listen(devDom.devCfgCurvas, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.curvasNivel = Boolean(event.target.checked);
      setIsContoursEnabled(cfg.curvasNivel);
      applyContoursMode();
    });

    listen(devDom.devCfgCurvasStep, 'change', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.equidistanciaCurvas = normalizeContourConfig({
        equidistanciaCurvas: val,
      }).equidistanciaCurvas;
      applyContoursMode();
    });

    listen(devDom.devCfgCurvasMestra, 'change', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.curvaMestraCada = normalizeContourConfig({
        curvaMestraCada: val,
      }).curvaMestraCada;
      applyContoursMode();
    });

    listen(devDom.devCfgCurvasOpacidade, 'input', (event) => {
      const val = Number(event.target.value);
      if (!Number.isFinite(val)) return;
      const cfg = getActiveProjectConfig();
      cfg.opacidadeCurvas = normalizeContourConfig({
        opacidadeCurvas: val,
      }).opacidadeCurvas;
      if (devDom.devCfgCurvasOpacidadeVal) {
        devDom.devCfgCurvasOpacidadeVal.textContent = `${Math.round(cfg.opacidadeCurvas * 100)}%`;
      }
      applyContoursMode();
    });

    listen(devDom.devCfgCurvasOcultarGrama, 'change', (event) => {
      const cfg = getActiveProjectConfig();
      cfg.ocultarGramaCurvas = Boolean(event.target.checked);
      applyContoursMode();
    });

    // Live editing for Ficha Técnica metadata fields
    const bindDevFichaField = (inputEl, key) => {
      listen(inputEl, 'input', (event) => {
        const ficha = getActiveProjectFicha();
        ficha[key] = String(event.target.value ?? '');
        const project = getActiveProject();
        if (project) {
          project.fichaTecnica = persistenceController.buildPersistableFichaSnapshot();
        }
        renderFichaTecnica(ficha);
      });
    };
    bindDevFichaField(devDom.devFichaArea, 'area');
    bindDevFichaField(devDom.devFichaLocalizacao, 'localizacao');
    bindDevFichaField(devDom.devFichaPessoas, 'pessoas');
    bindDevFichaField(devDom.devFichaAno, 'ano');
    bindDevFichaField(devDom.devFichaSoftwares, 'softwares');

    // Custom views & persistence actions (js/devTools.js)
    viewsController.bindControls();
    persistenceController.bindControls();
  }

  function init() {
    if (!isDevMode) {
      devDom.devPanel?.classList.add('hidden');
      return;
    }
    devDom.devPanel?.classList.remove('hidden');
    bindEvents();
    viewsController.renderViewsList();
    syncDevNorthControls(devDom, solarSystem.getLocationState());
  }

  function dispose() {
    statusHelper.dispose();
    for (const off of cleanupListeners) off();
    cleanupListeners.length = 0;
    isBound = false;
  }

  return {
    init,
    dispose,
    syncAll,
    syncFichaInputs,
    syncSolarControls,
    syncSoilCutControl,
    syncTrafficControl,
    syncViewsActiveHighlight: (viewId) => {
      if (!isDevMode) return;
      viewsController.syncActiveHighlight(viewId);
    },
    renderViewsList: (focusViewId = null) => {
      if (!isDevMode) return;
      viewsController.renderViewsList(focusViewId);
    },
    updateProjectMeta: (project) => {
      if (!isDevMode) return;
      resetProjectMetaUI(devDom, project);
    },
    updateModelStats: (modelRoot, rawSize) => {
      if (!isDevMode) return;
      extractAndRenderModelStats(devDom, modelRoot, rawSize);
    },
    setStatus: (message, tone = '') => {
      if (!isDevMode) return;
      statusHelper.setStatus(message, tone);
    },
  };
}
