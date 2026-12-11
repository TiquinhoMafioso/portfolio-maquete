// ============================================================================
// Portfólio de Arquitetura 3D — Orquestrador Central (app.js)
// ES Module nativo — cria cena/câmera/renderer/controles, conecta os módulos
// especializados em js/ e executa o loop principal animate().
// ============================================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createAudioEngine } from './js/audio.js';
import { MAX_WATER_RIPPLES, createWaterSystem } from './js/water.js';
import { DEFAULT_CAMERA_FOV, createCameraViewManager } from './js/views.js';
import { createContourSystem } from './js/contours.js';
import { createGrassSystem } from './js/grass.js';
import { createScaleFiguresSystem } from './js/scaleFigures.js';
import { createLightingSystem } from './js/lighting.js';
import { createQualityController } from './js/quality.js';
import { createUrbanLifeSystem } from './js/urbanLife.js';
import { createRoadEmbellishmentSystem } from './js/roadEmbellishment.js';
import { createTreeScatterSystem } from './js/treeScatter.js';
import { appState, setSceneContext } from './js/state.js';
import { ENABLE_WHITE_MODEL, createMaterialSystem } from './js/materials.js';
import { createArchitecturalMaterials } from './js/archMaterials.js';
import { WEATHER_PRESETS, createSolarSystem } from './js/solar.js';
import { createDevPanelController } from './js/devPanel.js';
import { createSharedTextureBundle, organicNoise2D, seededNoise2D } from './js/textures.js';
import { createBirdFlock } from './js/wildlife.js';
import { createSemanticProcessor } from './js/semanticProcessor.js';
import { createSceneController } from './js/sceneController.js';
import { createDomRefs, createPublicUIController, normalizeFichaTecnica } from './js/ui.js';
import {
  MODELS_FOLDER,
  createProjectLoader,
  formatDisplayName,
  formatIndex,
  normalizeProjectConfig,
} from './js/projectLoader.js';

const URL_PARAMS = new URLSearchParams(window.location.search);
const IS_DEV_MODE = URL_PARAMS.get('dev') === '1';
const INITIAL_PROJECT_PARAM = (URL_PARAMS.get('projeto') || URL_PARAMS.get('project') || '').trim();

const dom = createDomRefs();

const runtimeState = {
  isClayMode: false,
  isContoursEnabled: false,
  isSoilGeological: true,
  isTrafficEnabled: true,
  activeModelScale: 1.0,
  activeProjectConfig: normalizeProjectConfig(null),
  activeProjectFicha: normalizeFichaTecnica(null),
  isSyncingProjectConfig: false,
};

let activeModelGroup = null;
let modelRadius = 6;
const modelCenter = new THREE.Vector3(0, 1.5, 0);
const modelBox = new THREE.Box3();

const activeDynamicState = {
  waterMaterials: [],
  waterMeshes: [],
  smokeSystems: [],
  soilCutMeshes: [],
  soilCutGeologicalMat: null,
  trafficSystem: null,
  pedestrianSystem: null,
  parkSystem: null,
  animalSystem: null,
  cloudSystem: null,
  butterflySystem: null,
  flowerMesh: null,
  flowerBaseCount: 0,
  hasWater: false,
  waterCenter: new THREE.Vector3(),
  hasAsphalt: false,
  grassObjects: [],
  proceduralCanopyObjects: [],
  baseCanopyMeshes: [],
  bedEcosystemObjects: [],
  treeSoilTexture: null,
  disposableTextures: [],
};

const sharedAnimUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: WEATHER_PRESETS[1].wind },
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
  uSunWarmth: { value: 1.0 },
  uSunColor: { value: new THREE.Color(0xffefd4) },
  uSkyReflectColor: { value: new THREE.Color(0xc2d4e8) },
  uGoldenFactor: { value: 0.0 },
  uNightFactor: { value: 0.0 },
  uClayMode: { value: 0.0 },
  uLeafDensity: { value: 1.0 },
  uWaterInteractive: { value: 1.0 },
  uRipples: {
    value: Array.from({ length: MAX_WATER_RIPPLES }, () => new THREE.Vector4(0, -999, 0, -999)),
  },
};

const SHARED_MATERIALS = new Set();
const SHARED_TEXTURES = new Set();
const registerSharedMaterial = (mat) => (SHARED_MATERIALS.add(mat), mat);
const registerSharedTexture = (tex) => (SHARED_TEXTURES.add(tex), tex);

// ============================================================================
// Core Three.js Scene, Renderer, Post-processing (GTAO), Lights & Controls
// ============================================================================

const sharedTextures = createSharedTextureBundle(registerSharedTexture);
const contourSystem = createContourSystem();
const audioEngine = createAudioEngine({
  getModelBounds: () => ({ box: modelBox, radius: modelRadius }),
});

const scene = new THREE.Scene();
scene.background = sharedTextures.studioBackdrop.texture;
scene.fog = new THREE.FogExp2(0xb8bdc5, 0.011);

const camera = new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.05, 500);
camera.position.set(10, 6.5, 10);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
});
const qualityController = createQualityController({ renderer });
const initialQualityPreset = qualityController.getPreset();

renderer.setPixelRatio(qualityController.getPixelRatio());
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.88;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
dom.container.appendChild(renderer.domElement);

const initialWidth = dom.container.clientWidth || window.innerWidth;
const initialHeight = dom.container.clientHeight || window.innerHeight;
const composerRenderTarget = new THREE.WebGLRenderTarget(initialWidth, initialHeight, {
  type: THREE.HalfFloatType,
  samples: renderer.capabilities.isWebGL2 ? 4 : 0,
});
const composer = new EffectComposer(renderer, composerRenderTarget);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(initialWidth, initialHeight);
composer.addPass(new RenderPass(scene, camera));

const gtaoPass = new GTAOPass(scene, camera, initialWidth, initialHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.blendIntensity = 0.62;
gtaoPass.updateGtaoMaterial({
  radius: 0.42,
  distanceExponent: 1.6,
  thickness: 1.2,
  scale: 1.05,
  samples: 12,
  distanceFallOff: 1.0,
});
gtaoPass.updatePdMaterial({
  lumaPhi: 8,
  depthPhi: 2,
  normalPhi: 3,
  radius: 3,
  radiusExponent: 1,
  rings: 2,
  samples: 12,
});
composer.addPass(gtaoPass);
composer.addPass(new OutputPass());

const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
if ('environmentIntensity' in scene) scene.environmentIntensity = 0.28;
pmremGenerator.dispose();

const hemiLight = new THREE.HemisphereLight(0xd4e2f6, 0x898c92, 0.58);
hemiLight.position.set(0, 32, 0);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffefd4, 2.75);
sunLight.castShadow = true;
const initialShadowSize = qualityController.getShadowMapSize(renderer);
sunLight.shadow.mapSize.set(initialShadowSize, initialShadowSize);
sunLight.shadow.bias = -0.0003;
sunLight.shadow.normalBias = 0.024;
sunLight.shadow.radius = 2.5;
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 80;
sunLight.shadow.camera.left = -12;
sunLight.shadow.camera.right = 12;
sunLight.shadow.camera.top = 12;
sunLight.shadow.camera.bottom = -12;
scene.add(sunLight);
scene.add(sunLight.target);

const fillLight = new THREE.DirectionalLight(0xcbdcf5, 0.26);
scene.add(fillLight);

const groundMaterial = new THREE.ShadowMaterial({ color: 0x161920, opacity: 0.42, depthWrite: false });
const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), groundMaterial);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.position.y = -0.003;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.rotateSpeed = 0.72;
controls.zoomSpeed = 0.88;
controls.panSpeed = 0.72;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minPolarAngle = 0.05;
controls.target.set(0, 1.5, 0);

appState.isDevMode = IS_DEV_MODE;
setSceneContext({
  scene,
  camera,
  renderer,
  controls,
  sharedAnimUniforms,
  activeProjectConfig: runtimeState.activeProjectConfig,
  qualityTier: initialQualityPreset.id,
});

// ============================================================================
// Domain Systems Wiring (js/*)
// ============================================================================

let ui = null;
let devPanel = null;
let projectLoader = null;
let sceneController = null;

const getModelBounds = () => ({ box: modelBox, center: modelCenter, radius: modelRadius });

const waterSystem = createWaterSystem({
  sharedAnimUniforms,
  emptyHydrologyTexture: sharedTextures.emptyHydrologyTexture,
  registerSharedTexture,
  registerSharedMaterial,
  domElement: renderer.domElement,
  getCamera: () => camera,
  getWaterMeshes: () => activeDynamicState.waterMeshes,
  getHostGroup: () => activeModelGroup || scene,
  isInteractiveEnabled: () => runtimeState.activeProjectConfig.aguaInterativa,
  isClayMode: () => runtimeState.isClayMode,
  onWaterImpact: (worldPoint) => {
    audioEngine.playWaterSplash(worldPoint, camera, runtimeState.activeProjectConfig);
  },
});

const archMaterials = createArchitecturalMaterials({
  maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
  getActiveModelScale: () => runtimeState.activeModelScale,
});

const materialSystem = createMaterialSystem({
  textures: sharedTextures,
  sharedAnimUniforms,
  contourSystem,
  waterSystem,
  registerSharedMaterial,
  isSharedMaterial: (mat) => SHARED_MATERIALS.has(mat),
  isSharedTexture: (tex) => SHARED_TEXTURES.has(tex),
  archMaterials,
});

const grassSystem = createGrassSystem({
  sharedAnimUniforms,
  whiteMeadowMaterial: materialSystem.shared.whiteMeadowMaterial,
  organicNoise2D,
  getPixelRatio: () => renderer.getPixelRatio(),
  onRegisterGrassObject: (obj) => activeDynamicState.grassObjects.push(obj),
  onSetFlowerMesh: (mesh, baseCount) => {
    activeDynamicState.flowerMesh = mesh;
    activeDynamicState.flowerBaseCount = baseCount;
  },
});

const scaleFiguresSystem = createScaleFiguresSystem({
  maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  registerSharedTexture,
});

const lightingSystem = createLightingSystem({
  registerSharedTexture,
  getModelRadius: () => modelRadius,
});

const birdFlock = createBirdFlock({
  scene,
  registerSharedMaterial,
  getModelBounds,
});

const cameraViewManager = createCameraViewManager({
  camera,
  controls,
  defaultFov: DEFAULT_CAMERA_FOV,
  onActiveViewChange: (viewId) => {
    ui?.setActiveViewButton(viewId);
    devPanel?.syncViewsActiveHighlight(viewId);
  },
  onApplySolarHour: (hour) => {
    solarSystem.setTimePlaying(false);
    solarSystem.updateTimeOfDay(hour);
  },
});

controls.addEventListener('start', () => {
  cameraViewManager.cancelAnimation();
  cameraViewManager.setActiveViewId(null);
});

const solarSystem = createSolarSystem({
  scene,
  camera,
  renderer,
  controls,
  sunLight,
  fillLight,
  hemiLight,
  groundMaterial,
  studioBackdrop: sharedTextures.studioBackdrop,
  sharedAnimUniforms,
  dom,
  getModelBounds,
  getActiveProjectConfig: () => runtimeState.activeProjectConfig,
  isSyncingProjectConfig: () => runtimeState.isSyncingProjectConfig,
  registerSharedTexture,
  registerSharedMaterial,
  onUpdateNightLights: (nightFactor) => sceneController?.updateNightLights(nightFactor),
  onUpdateFireflies: (elevationDeg) => grassSystem.updateFireflies(elevationDeg),
  onCancelCameraAnimation: () => cameraViewManager.cancelAnimation(),
  onCancelWaterPointer: () => waterSystem.cancelPointer(),
  onDevSolarSync: (event) => devPanel?.syncSolarControls(event),
});

const urbanLifeSystem = createUrbanLifeSystem({
  sceneContext: appState.context,
  scene,
  getCamera: () => camera,
  sharedAnimUniforms,
  scaleFiguresSystem,
  getQualityPreset: () => qualityController.getPreset(),
  getModelBounds: () => ({ box: modelBox, radius: modelRadius }),
  getProjectConfig: () => runtimeState.activeProjectConfig,
  isClayMode: () => runtimeState.isClayMode,
  isTrafficEnabled: () => runtimeState.isTrafficEnabled,
  getTrafficLightsFactor: () => solarSystem.getTrafficLightsFactor(),
  onParkClearZonesChanged: (zones) => grassSystem.setParkClearZones(zones),
  registerSharedTexture,
  isSharedMaterial: (mat) => SHARED_MATERIALS.has(mat),
  seededNoise2D,
});

const roadEmbellishmentSystem = createRoadEmbellishmentSystem();
const treeScatterSystem = createTreeScatterSystem({
  sharedAnimUniforms,
  whiteTrunkMaterial: materialSystem.shared.whiteTrunkMaterial,
  whiteMeadowMaterial: materialSystem.shared.whiteMeadowMaterial,
});

grassSystem.setQualityMultipliers({
  grassDensityMult: initialQualityPreset.grassDensityMult,
  particlesMult: initialQualityPreset.particlesMult,
});
lightingSystem.setMaxRealLights(initialQualityPreset.maxNightLights);

sceneController = createSceneController({
  isDevMode: IS_DEV_MODE,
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
  getActiveModelGroup: () => activeModelGroup,
  getUI: () => ui,
  getDevPanel: () => devPanel,
  state: runtimeState,
});

qualityController.setOnChange((preset) => sceneController.applyQualityPreset(preset));
new ResizeObserver(() => sceneController.updateViewportSize()).observe(dom.container);

const semanticProcessor = createSemanticProcessor({
  scene,
  activeDynamicState,
  sharedAnimUniforms,
  sharedTextures,
  isSharedTexture: (tex) => SHARED_TEXTURES.has(tex),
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
  getActiveModelScale: () => runtimeState.activeModelScale,
  getActiveProjectConfig: () => runtimeState.activeProjectConfig,
  isClayMode: () => runtimeState.isClayMode,
  isSoilGeological: () => runtimeState.isSoilGeological,
  updateNightLights: (nightFactor) => sceneController.updateNightLights(nightFactor),
});

ui = createPublicUIController({
  dom,
  isDevMode: IS_DEV_MODE,
  enableWhiteModel: ENABLE_WHITE_MODEL,
  formatIndex,
  cameraViewManager,
  solarSystem,
  qualityController,
  audioEngine,
  getActiveProjectConfig: () => runtimeState.activeProjectConfig,
  onSelectProject: (index) => projectLoader.selectProject(index),
  onActiveFichaChanged: (ficha, project) => {
    runtimeState.activeProjectFicha = ficha;
    devPanel?.syncFichaInputs(ficha);
    devPanel?.updateProjectMeta(project);
  },
  onGoToView: (viewId, animateCam) => cameraViewManager.goToView(viewId, animateCam),
  onResetCamera: (animateCam) => cameraViewManager.resetToInitialView(animateCam),
  onToggleTraffic: () => sceneController.toggleTrafficMode(),
  onToggleContours: () => sceneController.toggleContoursMode(),
  onToggleAudio: () => sceneController.toggleAmbientAudio(),
  onToggleSoilCut: () => sceneController.toggleSoilCutMode(),
  onToggleClayMode: () => sceneController.toggleClayMode(),
});

devPanel = createDevPanelController({
  isDevMode: IS_DEV_MODE,
  getActiveProject: () => projectLoader.getActiveProject(),
  getActiveProjectConfig: () => runtimeState.activeProjectConfig,
  setActiveProjectConfig: (cfg) => {
    runtimeState.activeProjectConfig = cfg;
  },
  getActiveProjectFicha: () => runtimeState.activeProjectFicha,
  setIsContoursEnabled: (enabled) => {
    runtimeState.isContoursEnabled = Boolean(enabled);
  },
  getIsClayMode: () => runtimeState.isClayMode,
  getIsTrafficEnabled: () => runtimeState.isTrafficEnabled,
  normalizeProjectConfig,
  normalizeFichaTecnica,
  formatDisplayName,
  cameraViewManager,
  solarSystem,
  urbanLifeSystem,
  audioEngine,
  getViewButtonsSlot: () => dom.viewButtonsSlot,
  applyProjectConfigToScene: (raw, presets) => sceneController.applyProjectConfigToScene(raw, presets),
  syncGrassAndFlowersVisibility: () => sceneController.syncGrassAndFlowersVisibility(),
  syncLeafDensity: () => sceneController.syncLeafDensity(),
  syncRoadEmbellishment: () => sceneController.syncRoadEmbellishment(),
  syncTreeProxies: () => sceneController.syncTreeProxies(),
  refreshCloudsNow: () => sceneController.refreshCloudsNow(),
  updateNightLights: (nightFactor) => sceneController.updateNightLights(nightFactor),
  applyContoursMode: () => sceneController.applyContoursMode(),
  renderFichaTecnica: (ficha) => ui.renderFichaTecnica(ficha),
  renderPublicViewButtons: () => ui.renderPublicViewButtons(),
  goToView: (viewId, animateCam) => cameraViewManager.goToView(viewId, animateCam),
});

projectLoader = createProjectLoader({
  isDevMode: IS_DEV_MODE,
  scene,
  camera,
  controls,
  gtaoPass,
  activeDynamicState,
  isSharedTexture: (tex) => SHARED_TEXTURES.has(tex),
  materialSystem,
  waterSystem,
  contourSystem,
  lightingSystem,
  urbanLifeSystem,
  roadEmbellishmentSystem,
  treeScatterSystem,
  grassSystem,
  solarSystem,
  audioEngine,
  cameraViewManager,
  semanticProcessor,
  ui,
  onModelBoundsUpdated: ({ box, center, radius, scale }) => {
    modelBox.copy(box);
    modelCenter.copy(center);
    modelRadius = radius;
    runtimeState.activeModelScale = scale;
  },
  onModelStats: (modelRoot, rawSize) => devPanel?.updateModelStats(modelRoot, rawSize),
  onActiveModelChanged: (wrapper) => {
    activeModelGroup = wrapper;
  },
  onProjectLoaded: (project) => {
    sceneController.applyProjectConfigToScene(project.config, true);
    cameraViewManager.resetToInitialView(false);
    if (!ENABLE_WHITE_MODEL) {
      runtimeState.isClayMode = false;
      sharedAnimUniforms.uClayMode.value = 0.0;
    } else if (runtimeState.isClayMode) {
      sceneController.applyMaterialMode();
    }
  },
});

// ============================================================================
// Animation Loop
// ============================================================================

let lastFrameTime = performance.now();
let qualityFrameCounter = 0;

function animate(now) {
  requestAnimationFrame(animate);

  const qualityPreset = qualityController.getPreset();
  const animateInterval = Math.max(1, qualityPreset.animateInterval || 1);
  qualityFrameCounter = (qualityFrameCounter + 1) % animateInterval;
  if (qualityFrameCounter !== 0) return;

  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  const elapsedSec = now * 0.001;
  sharedAnimUniforms.uTime.value = elapsedSec;

  const weather = solarSystem.getCurrentWeather();
  solarSystem.step(dt);

  const nightFactor = solarSystem.getNightFactor();
  const goldenFactor = solarSystem.getGoldenFactor();
  const trafficLightsFactor = solarSystem.getTrafficLightsFactor();
  const sunElevationDeg = solarSystem.getLastElevationDeg();

  if (activeDynamicState.waterMaterials.length > 0) {
    const waveDelta = dt * 0.055 * weather.waveSpeed;
    for (const waterMat of activeDynamicState.waterMaterials) {
      if (waterMat.normalMap) {
        waterMat.normalMap.offset.x = (waterMat.normalMap.offset.x + waveDelta) % 1;
        waterMat.normalMap.offset.y = (waterMat.normalMap.offset.y + waveDelta * 0.62) % 1;
      }
    }
  }

  waterSystem.updateSplashes(dt);

  if (runtimeState.activeProjectConfig.fumaca) {
    for (const smoke of activeDynamicState.smokeSystems) {
      smoke.update(dt, elapsedSec, weather.wind);
    }
  }

  urbanLifeSystem.update(dt, {
    cfg: runtimeState.activeProjectConfig,
    trafficEnabled: runtimeState.isTrafficEnabled,
    trafficLightsFactor,
  });

  activeDynamicState.cloudSystem?.update(
    dt,
    elapsedSec,
    weather.wind,
    goldenFactor,
    nightFactor,
    runtimeState.isClayMode,
    sceneController.getCloudQualityConfig(runtimeState.activeProjectConfig)
  );

  activeDynamicState.butterflySystem?.update(
    dt,
    elapsedSec,
    sunElevationDeg,
    runtimeState.isClayMode,
    runtimeState.activeProjectConfig.borboletas,
    qualityPreset.particlesMult
  );

  if (runtimeState.activeProjectConfig.passaros) {
    birdFlock.update(elapsedSec, weather.wind, nightFactor);
  } else {
    birdFlock.group.visible = false;
  }

  audioEngine.update(dt, {
    weatherPreset: weather,
    nightFactor,
    sunElevationDeg,
    activeCam: camera,
    cfg: runtimeState.activeProjectConfig,
    trafficActive: runtimeState.isTrafficEnabled,
    clayActive: runtimeState.isClayMode,
    modelBox,
    modelRadius,
  });

  cameraViewManager.updateAnimation(now);
  controls.update();
  composer.render();
}

// ============================================================================
// Init
// ============================================================================

async function init() {
  if (window.matchMedia('(max-width: 860px)').matches) {
    ui.setInfoPanelCollapsed(true);
  }

  ui.bindControls();
  devPanel.init();
  ui.initDormantWhiteModelUI();
  if (!ENABLE_WHITE_MODEL) {
    runtimeState.isClayMode = false;
    sharedAnimUniforms.uClayMode.value = 0.0;
  }

  sceneController.updateViewportSize();
  ui.renderPublicViewButtons();
  solarSystem.syncDatePresetChips();
  solarSystem.setTimePlaying(false);
  solarSystem.setSolarMode('free');
  solarSystem.applyWeatherPreset();
  sceneController.applySoilCutMode();
  sceneController.applyTrafficMode();
  sceneController.applyContoursMode();
  ui.syncQualityButtonUI();
  ui.syncAudioButtonUI();
  requestAnimationFrame(animate);

  const projects = await projectLoader.discoverProjects();

  if (projects.length === 0) {
    ui.setEmptyProjectsState(MODELS_FOLDER);
    return;
  }

  ui.renderProjectList(projects);
  const initialIndex = projectLoader.findInitialProjectIndex(INITIAL_PROJECT_PARAM);
  projectLoader.selectProject(initialIndex);
}

init();
