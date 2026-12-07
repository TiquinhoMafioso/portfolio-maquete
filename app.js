import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { createAudioEngine, sampleWorldAnchorPointsFromMeshes } from './js/audio.js';
import { createCloudSystem } from './js/clouds.js';
import {
  MAX_WATER_RIPPLES,
  annotateWaterCutBorderAttribute,
  buildWaterBankField,
  createWaterSystem,
} from './js/water.js';
import {
  DEFAULT_CAMERA_FOV,
  createCameraViewManager,
  normalizeCustomViews,
} from './js/views.js';
import {
  DEFAULT_CONTOUR_CONFIG,
  createContourSystem,
  normalizeContourConfig,
} from './js/contours.js';
import {
  DEFAULT_GRASS_CONFIG,
  GRASS_DENSITY_MAX,
  GRASS_DENSITY_MIN,
  GRASS_HEIGHT_MAX,
  GRASS_HEIGHT_MIN,
  createGrassSystem,
  normalizeGrassConfig,
} from './js/grass.js';
import { createScaleFiguresSystem } from './js/scaleFigures.js';
import {
  DEFAULT_LIGHTING_CONFIG,
  LIGHTING_INTENSITY_MAX,
  LIGHTING_INTENSITY_MIN,
  createLightingSystem,
  normalizeLightingConfig,
} from './js/lighting.js';
import {
  QUALITY_PRESETS,
  createQualityController,
  getNextQualityTier,
  scaleCountByQuality,
} from './js/quality.js';
import {
  collectMeshWorldVertices,
  computePrincipalAxisXZ,
  createUrbanLifeSystem,
} from './js/urbanLife.js';
import { appState, setSceneContext } from './js/state.js';

const MODELS_FOLDER = 'Projetos';
const TARGET_MODEL_SIZE = 10;
const ENABLE_WHITE_MODEL = false; // Flag para reativação futura do modo Maquete Branca

const URL_PARAMS = new URLSearchParams(window.location.search);
const IS_DEV_MODE = URL_PARAMS.get('dev') === '1';
const INITIAL_PROJECT_PARAM = (URL_PARAMS.get('projeto') || URL_PARAMS.get('project') || '').trim();

const DEFAULT_PROJECT_CONFIG = {
  grama: true,
  ...DEFAULT_GRASS_CONFIG,
  densidadeFlores: 1.0,
  borboletas: true,
  copasProcedurais: true,
  passaros: true,
  nuvens: true,
  quantidadeNuvens: 4,
  escalaNuvens: 1.0,
  alturaNuvens: 1.0,
  trafego: true,
  escalaCarros: 1.0,
  quantidadeCarros: 4,
  pedestres: true,
  escalaPedestres: 1.0,
  quantidadePedestres: 10,
  pessoasParque: false,
  quantidadeParque: 12,
  animais: true,
  escalaAnimais: 1.0,
  quantidadeAnimais: 4,
  vincularEscalaUrbana: true,
  ecossistemaLeito: true,
  aguaInterativa: true,
  fumaca: true,
  somAmbiente: true,
  volumeSom: 0.55,
  modoSolar: 'livre',
  horaInicial: 15.5,
  clima: 'brisa',
  corteSolo: 'geologico',
  cidade: 'umuarama',
  latitude: -23.76,
  longitude: -53.32,
  norteGraus: null,
  ...DEFAULT_CONTOUR_CONFIG,
  ...DEFAULT_LIGHTING_CONFIG,
  vistas: [],
};

const WEATHER_KEY_TO_CLIMA = { calm: 'calmo', breeze: 'brisa', windy: 'vento' };
const CLIMA_TO_WEATHER_INDEX = { calmo: 0, brisa: 1, vento: 2 };

function normalizeNorthAngleDeg(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? ((Math.round(parsed) % 360) + 360) % 360 : null;
  }
  return null;
}

function readRawNorthAngleDeg(src) {
  if (!src || typeof src !== 'object') return null;
  const candidates = [
    src.norteGraus,
    src.norte,
    src.anguloNorte,
    src.northAngleDeg,
    src.northAngle,
    src.north,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeNorthAngleDeg(candidate);
    if (normalized !== null) return normalized;
  }
  return null;
}

function normalizeProjectConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const modoSolar = src.modoSolar === 'carta' ? 'carta' : 'livre';
  const clima = Object.prototype.hasOwnProperty.call(CLIMA_TO_WEATHER_INDEX, src.clima) ? src.clima : 'brisa';
  const corteSolo = src.corteSolo === 'liso' ? 'liso' : 'geologico';
  const parsedHour = Number(src.horaInicial);
  const horaInicial = Number.isFinite(parsedHour)
    ? THREE.MathUtils.clamp(Math.round(parsedHour * 20) / 20, 0, 24)
    : DEFAULT_PROJECT_CONFIG.horaInicial;
  const rawCity = typeof src.cidade === 'string' ? src.cidade.trim().toLowerCase() : '';
  const cidade =
    rawCity === 'custom' || Object.prototype.hasOwnProperty.call(CITY_PRESETS, rawCity)
      ? rawCity
      : DEFAULT_PROJECT_CONFIG.cidade;
  const cityRef = CITY_PRESETS[cidade] || CITY_PRESETS.umuarama;
  const parsedLat = Number(src.latitude);
  const latitude = Number.isFinite(parsedLat)
    ? THREE.MathUtils.clamp(Math.round(parsedLat * 100) / 100, -90, 90)
    : cityRef.lat;
  const parsedLon = Number(src.longitude);
  const longitude = Number.isFinite(parsedLon)
    ? THREE.MathUtils.clamp(Math.round(parsedLon * 100) / 100, -180, 180)
    : cityRef.lon;
  const norteGraus = readRawNorthAngleDeg(src);
  const parsedFlowerDensity = Number(src.densidadeFlores);
  const densidadeFlores = Number.isFinite(parsedFlowerDensity)
    ? THREE.MathUtils.clamp(Math.round(parsedFlowerDensity * 10) / 10, 0.0, 2.5)
    : DEFAULT_PROJECT_CONFIG.densidadeFlores;
  const parsedSoundVol = Number(src.volumeSom);
  const volumeSom = Number.isFinite(parsedSoundVol)
    ? THREE.MathUtils.clamp(Math.round(parsedSoundVol * 20) / 20, 0.0, 1.0)
    : DEFAULT_PROJECT_CONFIG.volumeSom;
  const parsedCloudCount = Number(src.quantidadeNuvens);
  const quantidadeNuvens = Number.isFinite(parsedCloudCount)
    ? THREE.MathUtils.clamp(Math.round(parsedCloudCount), 1, 10)
    : DEFAULT_PROJECT_CONFIG.quantidadeNuvens;
  const parsedCloudScale = Number(src.escalaNuvens);
  const escalaNuvens = Number.isFinite(parsedCloudScale)
    ? THREE.MathUtils.clamp(Math.round(parsedCloudScale * 20) / 20, 0.4, 2.5)
    : DEFAULT_PROJECT_CONFIG.escalaNuvens;
  const parsedCloudHeight = Number(src.alturaNuvens);
  const alturaNuvens = Number.isFinite(parsedCloudHeight)
    ? THREE.MathUtils.clamp(Math.round(parsedCloudHeight * 20) / 20, 0.4, 2.2)
    : DEFAULT_PROJECT_CONFIG.alturaNuvens;
  const parsedCarScale = Number(src.escalaCarros);
  const escalaCarros = Number.isFinite(parsedCarScale)
    ? THREE.MathUtils.clamp(Math.round(parsedCarScale * 20) / 20, 0.25, 3.0)
    : DEFAULT_PROJECT_CONFIG.escalaCarros;
  const parsedCarCount = Number(src.quantidadeCarros);
  const quantidadeCarros = Number.isFinite(parsedCarCount)
    ? THREE.MathUtils.clamp(Math.round(parsedCarCount), 1, 12)
    : DEFAULT_PROJECT_CONFIG.quantidadeCarros;
  const parsedPedScale = Number(src.escalaPedestres);
  const escalaPedestres = Number.isFinite(parsedPedScale)
    ? THREE.MathUtils.clamp(Math.round(parsedPedScale * 20) / 20, 0.25, 3.0)
    : DEFAULT_PROJECT_CONFIG.escalaPedestres;
  const parsedPedCount = Number(src.quantidadePedestres);
  const quantidadePedestres = Number.isFinite(parsedPedCount)
    ? THREE.MathUtils.clamp(Math.round(parsedPedCount), 2, 30)
    : DEFAULT_PROJECT_CONFIG.quantidadePedestres;
  const parsedParkCount = Number(src.quantidadeParque);
  const quantidadeParque = Number.isFinite(parsedParkCount)
    ? THREE.MathUtils.clamp(Math.round(parsedParkCount), 4, 30)
    : DEFAULT_PROJECT_CONFIG.quantidadeParque;
  const parsedAnimScale = Number(src.escalaAnimais);
  const escalaAnimais = Number.isFinite(parsedAnimScale)
    ? THREE.MathUtils.clamp(Math.round(parsedAnimScale * 20) / 20, 0.25, 3.0)
    : DEFAULT_PROJECT_CONFIG.escalaAnimais;
  const parsedAnimCount = Number(src.quantidadeAnimais);
  const quantidadeAnimais = Number.isFinite(parsedAnimCount)
    ? THREE.MathUtils.clamp(Math.round(parsedAnimCount), 1, 12)
    : DEFAULT_PROJECT_CONFIG.quantidadeAnimais;
  const grassCfg = normalizeGrassConfig(src);
  const contourCfg = normalizeContourConfig(src);
  const lightingCfg = normalizeLightingConfig(src);
  const vistas = normalizeCustomViews(src.vistas, DEFAULT_CAMERA_FOV);

  return {
    grama: src.grama !== undefined ? Boolean(src.grama) : DEFAULT_PROJECT_CONFIG.grama,
    ...grassCfg,
    densidadeFlores,
    borboletas: src.borboletas !== undefined ? Boolean(src.borboletas) : DEFAULT_PROJECT_CONFIG.borboletas,
    copasProcedurais:
      src.copasProcedurais !== undefined ? Boolean(src.copasProcedurais) : DEFAULT_PROJECT_CONFIG.copasProcedurais,
    passaros: src.passaros !== undefined ? Boolean(src.passaros) : DEFAULT_PROJECT_CONFIG.passaros,
    nuvens: src.nuvens !== undefined ? Boolean(src.nuvens) : DEFAULT_PROJECT_CONFIG.nuvens,
    quantidadeNuvens,
    escalaNuvens,
    alturaNuvens,
    trafego: src.trafego !== undefined ? Boolean(src.trafego) : DEFAULT_PROJECT_CONFIG.trafego,
    escalaCarros,
    quantidadeCarros,
    pedestres: src.pedestres !== undefined ? Boolean(src.pedestres) : DEFAULT_PROJECT_CONFIG.pedestres,
    escalaPedestres,
    quantidadePedestres,
    pessoasParque:
      src.pessoasParque !== undefined ? Boolean(src.pessoasParque) : DEFAULT_PROJECT_CONFIG.pessoasParque,
    quantidadeParque,
    animais: src.animais !== undefined ? Boolean(src.animais) : DEFAULT_PROJECT_CONFIG.animais,
    escalaAnimais,
    quantidadeAnimais,
    vincularEscalaUrbana:
      src.vincularEscalaUrbana !== undefined
        ? Boolean(src.vincularEscalaUrbana)
        : DEFAULT_PROJECT_CONFIG.vincularEscalaUrbana,
    ecossistemaLeito:
      src.ecossistemaLeito !== undefined ? Boolean(src.ecossistemaLeito) : DEFAULT_PROJECT_CONFIG.ecossistemaLeito,
    aguaInterativa:
      src.aguaInterativa !== undefined ? Boolean(src.aguaInterativa) : DEFAULT_PROJECT_CONFIG.aguaInterativa,
    fumaca: src.fumaca !== undefined ? Boolean(src.fumaca) : DEFAULT_PROJECT_CONFIG.fumaca,
    somAmbiente:
      src.somAmbiente !== undefined ? Boolean(src.somAmbiente) : DEFAULT_PROJECT_CONFIG.somAmbiente,
    volumeSom,
    modoSolar,
    horaInicial,
    clima,
    corteSolo,
    cidade,
    latitude,
    longitude,
    norteGraus,
    ...contourCfg,
    ...lightingCfg,
    vistas,
  };
}

const WEATHER_PRESETS = [
  { key: 'calm', label: 'Calmo', wind: 0.14, fogScale: 0.78, waveSpeed: 0.45 },
  { key: 'breeze', label: 'Brisa', wind: 0.58, fogScale: 1.0, waveSpeed: 1.0 },
  { key: 'windy', label: 'Vento', wind: 1.35, fogScale: 1.35, waveSpeed: 1.85 },
];

const CITY_PRESETS = {
  umuarama: { name: 'Umuarama - PR', lat: -23.76, lon: -53.32, tz: -3 },
  curitiba: { name: 'Curitiba - PR', lat: -25.43, lon: -49.27, tz: -3 },
  saopaulo: { name: 'São Paulo - SP', lat: -23.55, lon: -46.63, tz: -3 },
  brasilia: { name: 'Brasília - DF', lat: -15.79, lon: -47.88, tz: -3 },
};

const dom = {
  viewport: document.querySelector('.viewport'),
  container: document.getElementById('canvas-container'),
  sidebar: document.getElementById('sidebar'),
  backdrop: document.getElementById('sidebar-backdrop'),
  menuToggle: document.getElementById('menu-toggle'),
  menuClose: document.getElementById('menu-close'),
  projectList: document.getElementById('project-list'),
  projectCount: document.getElementById('project-count'),
  mobileProjectName: document.getElementById('mobile-project-name'),
  viewportIndex: document.getElementById('viewport-project-index'),
  viewportTitle: document.getElementById('viewport-project-title'),
  infoPanel: document.getElementById('info-panel'),
  infoToggle: document.getElementById('info-toggle'),
  infoIndex: document.getElementById('info-index'),
  infoName: document.getElementById('info-name'),
  fichaArea: document.getElementById('ficha-area'),
  fichaLocalizacao: document.getElementById('ficha-localizacao'),
  fichaPessoas: document.getElementById('ficha-pessoas'),
  fichaAno: document.getElementById('ficha-ano'),
  fichaSoftwares: document.getElementById('ficha-softwares'),
  metaFilename: document.getElementById('meta-filename'),
  metaFilesize: document.getElementById('meta-filesize'),
  metaDimensions: document.getElementById('meta-dimensions'),
  metaGeometry: document.getElementById('meta-geometry'),
  metaMaterials: document.getElementById('meta-materials'),
  shortcutViewsHint: document.getElementById('shortcut-views-hint'),
  viewButtonsSlot: document.getElementById('view-buttons-slot'),
  btnResetCamera: document.getElementById('btn-reset-camera'),
  btnModeFree: document.getElementById('btn-mode-free'),
  btnModeReal: document.getElementById('btn-mode-real'),
  solarPanel: document.getElementById('solar-panel'),
  solarPanelToggle: document.getElementById('solar-panel-toggle'),
  solarPhaseBadge: document.getElementById('solar-phase-badge'),
  solarReadout: document.getElementById('solar-readout'),
  solarLocationReadonly: document.getElementById('solar-location-readonly'),
  solarTimeSlider: document.getElementById('solar-time-slider'),
  solarTimeValue: document.getElementById('solar-time-value'),
  solarCity: document.getElementById('solar-city'),
  solarLat: document.getElementById('solar-lat'),
  solarLon: document.getElementById('solar-lon'),
  solarDate: document.getElementById('solar-date'),
  solarDateChips: Array.from(document.querySelectorAll('.solar-chip')),
  solarNorthSlider: document.getElementById('solar-north-slider'),
  solarNorthValue: document.getElementById('solar-north-value'),
  solarNorthBadge: document.getElementById('solar-north-badge'),
  solarStatusNote: document.getElementById('solar-status-note'),
  btnSolarArc: document.getElementById('btn-solar-arc'),
  btnPlayTime: document.getElementById('btnPlayTime'),
  timeSlider: document.getElementById('time-slider'),
  timeValue: document.getElementById('time-value'),
  btnWeather: document.getElementById('btn-weather'),
  weatherLabel: document.getElementById('weather-label'),
  btnSoilMode: document.getElementById('btn-soil-mode'),
  soilModeLabel: document.getElementById('soil-mode-label'),
  btnTraffic: document.getElementById('btn-traffic'),
  trafficLabel: document.getElementById('traffic-label'),
  btnQuality: document.getElementById('btn-quality'),
  qualityLabel: document.getElementById('quality-label'),
  btnAudio: document.getElementById('btn-audio'),
  audioLabel: document.getElementById('audio-label'),
  btnContours: document.getElementById('btn-contours'),
  dockDividerClay: document.getElementById('dock-divider-clay'),
  btnClayMode: document.getElementById('btn-clay-mode'),
  clayModeLabel: document.getElementById('clay-mode-label'),
  infoShortcuts: document.getElementById('info-shortcuts'),
  devPanel: document.getElementById('dev-panel'),
  devPanelToggle: document.getElementById('dev-panel-toggle'),
  devProjectLabel: document.getElementById('dev-project-label'),
  devCfgGrama: document.getElementById('dev-cfg-grama'),
  devCfgCopas: document.getElementById('dev-cfg-copas'),
  devCfgPassaros: document.getElementById('dev-cfg-passaros'),
  devCfgBorboletas: document.getElementById('dev-cfg-borboletas'),
  devCfgAlturaGrama: document.getElementById('dev-cfg-altura-grama'),
  devCfgAlturaGramaVal: document.getElementById('dev-cfg-altura-grama-val'),
  devCfgDensidadeGrama: document.getElementById('dev-cfg-densidade-grama'),
  devCfgDensidadeGramaVal: document.getElementById('dev-cfg-densidade-grama-val'),
  devCfgDensidadeFlores: document.getElementById('dev-cfg-densidade-flores'),
  devCfgDensidadeFloresVal: document.getElementById('dev-cfg-densidade-flores-val'),
  devCfgPessoasParque: document.getElementById('dev-cfg-pessoas-parque'),
  devCfgQtdParque: document.getElementById('dev-cfg-qtd-parque'),
  devCfgQtdParqueVal: document.getElementById('dev-cfg-qtd-parque-val'),
  devCfgNuvens: document.getElementById('dev-cfg-nuvens'),
  devCfgQtdNuvens: document.getElementById('dev-cfg-qtd-nuvens'),
  devCfgQtdNuvensVal: document.getElementById('dev-cfg-qtd-nuvens-val'),
  devCfgEscalaNuvens: document.getElementById('dev-cfg-escala-nuvens'),
  devCfgEscalaNuvensVal: document.getElementById('dev-cfg-escala-nuvens-val'),
  devCfgAlturaNuvens: document.getElementById('dev-cfg-altura-nuvens'),
  devCfgAlturaNuvensVal: document.getElementById('dev-cfg-altura-nuvens-val'),
  devCfgTrafego: document.getElementById('dev-cfg-trafego'),
  devCfgEscalaCarros: document.getElementById('dev-cfg-escala-carros'),
  devCfgEscalaCarrosVal: document.getElementById('dev-cfg-escala-carros-val'),
  devCfgQtdCarros: document.getElementById('dev-cfg-qtd-carros'),
  devCfgQtdCarrosVal: document.getElementById('dev-cfg-qtd-carros-val'),
  devCfgPedestres: document.getElementById('dev-cfg-pedestres'),
  devCfgEscalaPedestres: document.getElementById('dev-cfg-escala-pedestres'),
  devCfgEscalaPedestresVal: document.getElementById('dev-cfg-escala-pedestres-val'),
  devCfgQtdPedestres: document.getElementById('dev-cfg-qtd-pedestres'),
  devCfgQtdPedestresVal: document.getElementById('dev-cfg-qtd-pedestres-val'),
  devCfgAnimais: document.getElementById('dev-cfg-animais'),
  devCfgEscalaAnimais: document.getElementById('dev-cfg-escala-animais'),
  devCfgEscalaAnimaisVal: document.getElementById('dev-cfg-escala-animais-val'),
  devCfgQtdAnimais: document.getElementById('dev-cfg-qtd-animais'),
  devCfgQtdAnimaisVal: document.getElementById('dev-cfg-qtd-animais-val'),
  devCfgVincularEscala: document.getElementById('dev-cfg-vincular-escala'),
  devCfgLeito: document.getElementById('dev-cfg-leito'),
  devCfgAgua: document.getElementById('dev-cfg-agua'),
  devCfgFumaca: document.getElementById('dev-cfg-fumaca'),
  devCfgSom: document.getElementById('dev-cfg-som'),
  devCfgVolumeSom: document.getElementById('dev-cfg-volume-som'),
  devCfgVolumeSomVal: document.getElementById('dev-cfg-volume-som-val'),
  devCfgModoSolar: document.getElementById('dev-cfg-modo-solar'),
  devCfgHora: document.getElementById('dev-cfg-hora'),
  devCfgClima: document.getElementById('dev-cfg-clima'),
  devCfgCorteSolo: document.getElementById('dev-cfg-corte-solo'),
  devCfgIntensidadeLuzes: document.getElementById('dev-cfg-intensidade-luzes'),
  devCfgIntensidadeLuzesVal: document.getElementById('dev-cfg-intensidade-luzes-val'),
  devViewsModeBadge: document.getElementById('dev-views-mode-badge'),
  btnDevCaptureView: document.getElementById('btn-dev-capture-view'),
  devViewLinkHour: document.getElementById('dev-view-link-hour'),
  devViewsList: document.getElementById('dev-views-list'),
  btnDevResetViews: document.getElementById('btn-dev-reset-views'),
  devCfgCurvas: document.getElementById('dev-cfg-curvas'),
  devCfgCurvasStep: document.getElementById('dev-cfg-curvas-step'),
  devCfgCurvasMestra: document.getElementById('dev-cfg-curvas-mestra'),
  devCfgCurvasOpacidade: document.getElementById('dev-cfg-curvas-opacidade'),
  devCfgCurvasOpacidadeVal: document.getElementById('dev-cfg-curvas-opacidade-val'),
  devCfgCurvasOcultarGrama: document.getElementById('dev-cfg-curvas-ocultar-grama'),
  devFichaArea: document.getElementById('dev-ficha-area'),
  devFichaLocalizacao: document.getElementById('dev-ficha-localizacao'),
  devFichaPessoas: document.getElementById('dev-ficha-pessoas'),
  devFichaAno: document.getElementById('dev-ficha-ano'),
  devFichaSoftwares: document.getElementById('dev-ficha-softwares'),
  btnDevSave: document.getElementById('btn-dev-save'),
  btnDevCopyJson: document.getElementById('btn-dev-copy-json'),
  btnDevCopyPublic: document.getElementById('btn-dev-copy-public'),
  btnDevOpenPublic: document.getElementById('btn-dev-open-public'),
  devStatusMsg: document.getElementById('dev-status-msg'),
  loaderOverlay: document.getElementById('loader-overlay'),
  loaderBar: document.getElementById('loader-bar'),
  loaderPercent: document.getElementById('loader-percent'),
  loaderName: document.getElementById('loader-name'),
  statusOverlay: document.getElementById('status-overlay'),
  statusTitle: document.getElementById('status-title'),
  statusMessage: document.getElementById('status-message'),
};

// Application State
let projects = [];
let activeProjectIndex = -1;
let activeModelGroup = null;
let loadRequestToken = 0;

let isClayMode = false;
let isContoursEnabled = false;
let isSoilGeological = true;
let isTrafficEnabled = true;
let activeModelScale = 1.0;
let activeProjectConfig = normalizeProjectConfig(null);
let activeProjectFicha = normalizeFichaTecnica(null);
let isSyncingProjectConfig = false;
let weatherIndex = 1; // Default: "Brisa"
let solarMode = 'free'; // 'free' (Atmosférico / Livre) | 'real' (Carta Solar Real)
let currentHour = Number(dom.timeSlider?.value ?? 15.5);
const TIME_PLAY_SPEED = 0.65; // horas simuladas por segundo (~37s por ciclo completo de 24h)
let isTimePlaying = false;
let currentSunElevationDeg = 37;
let currentGoldenFactor = 0;
let currentNightFactor = 0;
let currentTrafficLightsFactor = 0;

const solarState = {
  cityKey: 'umuarama',
  lat: CITY_PRESETS.umuarama.lat,
  lon: CITY_PRESETS.umuarama.lon,
  dateStr: dom.solarDate?.value || '2026-03-21',
  northAngleDeg: 0,
  modelNorthAngleDeg: null,
  showSolarArc: true,
  lastAzimuthDeg: 0,
  lastElevationDeg: 37,
};

let modelRadius = 6;
let modelCenter = new THREE.Vector3(0, 1.5, 0);
const modelBox = new THREE.Box3();
const _shadowLightMatrix = new THREE.Matrix4();
const _shadowViewMatrix = new THREE.Matrix4();
const _shadowUp = new THREE.Vector3(0, 1, 0);
const _shadowCorner = new THREE.Vector3();

// Active dynamic scene elements (reset & disposed on project change)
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

// Shared shader uniforms driven every frame
const sharedAnimUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: WEATHER_PRESETS[weatherIndex].wind },
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
  uSunWarmth: { value: 1.0 },
  uSunColor: { value: new THREE.Color(0xffefd4) },
  uSkyReflectColor: { value: new THREE.Color(0xc2d4e8) },
  uGoldenFactor: { value: 0.0 },
  uNightFactor: { value: 0.0 },
  uClayMode: { value: 0.0 },
  uWaterInteractive: { value: 1.0 },
  // Circular ring buffer of up to 8 water impacts: xyz = world hit position, w = impact start time
  uRipples: {
    value: Array.from({ length: MAX_WATER_RIPPLES }, () => new THREE.Vector4(0, -999, 0, -999)),
  },
};

// Track shared resources so disposeObject3D never disposes reusable textures/materials
const SHARED_MATERIALS = new Set();
const SHARED_TEXTURES = new Set();

function registerSharedMaterial(mat) {
  SHARED_MATERIALS.add(mat);
  return mat;
}

function registerSharedTexture(tex) {
  SHARED_TEXTURES.add(tex);
  return tex;
}

// Camera views state is managed by cameraViewManager (js/views.js), initialized right after OrbitControls.

// ============================================================================
// Procedural Texture Generators (Canvas)
// ============================================================================

function seededNoise2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Smooth 4-octave rotated value FBM noise in XZ (0..1), matching GLSL fbm2D for seamless CPU/GPU masks
function hash21JS(x, y) {
  let px = (x * 123.34) % 1;
  let py = (y * 456.21) % 1;
  if (px < 0) px += 1;
  if (py < 0) py += 1;
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d;
  py += d;
  const r = (px * py) % 1;
  return r < 0 ? r + 1 : r;
}

function valueNoise2DJS(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash21JS(ix, iy);
  const b = hash21JS(ix + 1, iy);
  const c = hash21JS(ix, iy + 1);
  const d = hash21JS(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function organicNoise2D(x, z) {
  let px = x;
  let pz = z;
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 4; i += 1) {
    v += a * valueNoise2DJS(px, pz);
    const nx = (0.8 * px - 0.6 * pz) * 2.04 + 17.1;
    const nz = (0.6 * px + 0.8 * pz) * 2.04 + 31.7;
    px = nx;
    pz = nz;
    a *= 0.5;
  }
  return THREE.MathUtils.clamp(v, 0, 1);
}

function createStudioBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = registerSharedTexture(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastPaletteKey = '';

  function update(topHex, midHex, bottomHex, glowRgba, vignetteRgba) {
    const key = `${topHex}|${midHex}|${bottomHex}|${glowRgba}|${vignetteRgba}`;
    if (key === lastPaletteKey) return;
    lastPaletteKey = key;

    const linear = ctx.createLinearGradient(0, 0, 0, canvas.height);
    linear.addColorStop(0, topHex);
    linear.addColorStop(0.56, midHex);
    linear.addColorStop(1, bottomHex);
    ctx.fillStyle = linear;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const radial = ctx.createRadialGradient(
      canvas.width * 0.52,
      canvas.height * 0.38,
      canvas.width * 0.04,
      canvas.width * 0.52,
      canvas.height * 0.44,
      canvas.width * 0.68
    );
    radial.addColorStop(0, glowRgba);
    radial.addColorStop(0.55, 'rgba(182, 187, 195, 0.08)');
    radial.addColorStop(1, vignetteRgba);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    texture.needsUpdate = true;
  }

  // Initial neutral architectural studio sweep (light-to-medium gray)
  update(
    '#c4c8ce',
    '#b5bac2',
    '#8c929c',
    'rgba(222, 225, 230, 0.52)',
    'rgba(110, 116, 126, 0.26)'
  );

  return { texture, update };
}

function createRockTextures() {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const broad =
        Math.sin(nx * 2 + Math.cos(ny * 2)) * 0.5 +
        Math.cos(ny * 3 - Math.sin(nx * 3)) * 0.35;
      const medium =
        Math.sin(nx * 7 + ny * 5) * 0.3 +
        Math.cos(nx * 11 - ny * 9) * 0.2;
      const speckle = seededNoise2D(x * 0.9, y * 0.9);
      const grain = seededNoise2D(x * 0.25 + 17, y * 0.25 + 31);

      // Granite mineral speckles (quartz, feldspar, mica)
      let base = 118 + broad * 18 + medium * 10 + (grain - 0.5) * 26;
      if (speckle > 0.86) base += 28;
      else if (speckle < 0.14) base -= 32;

      const r = THREE.MathUtils.clamp(Math.round(base + 3), 45, 210);
      const g = THREE.MathUtils.clamp(Math.round(base + 1), 45, 206);
      const b = THREE.MathUtils.clamp(Math.round(base - 3), 42, 200);

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(128 + broad * 42 + medium * 30 + (speckle - 0.5) * 58),
        0,
        255
      );
      const roughVal = THREE.MathUtils.clamp(
        Math.round(215 - (speckle > 0.86 ? 48 : 0) + (grain - 0.5) * 30),
        120,
        250
      );

      const idx = (y * size + x) * 4;
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle mineral fracture veins
  aCtx.strokeStyle = 'rgba(42, 40, 38, 0.26)';
  bCtx.strokeStyle = 'rgba(30, 30, 30, 0.55)';
  aCtx.lineWidth = 1.2;
  bCtx.lineWidth = 1.6;
  for (let i = 0; i < 10; i += 1) {
    const sx = seededNoise2D(i, 4) * size;
    const sy = seededNoise2D(i, 12) * size;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(sx, sy);
    bCtx.moveTo(sx, sy);
    let cx = sx;
    let cy = sy;
    for (let s = 0; s < 5; s += 1) {
      cx += (seededNoise2D(i * 11 + s, 21) - 0.45) * 34;
      cy += (seededNoise2D(i * 11 + s, 37) - 0.5) * 28;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(albedoCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { map, bumpMap, roughnessMap };
}

function createSoilCutTextures() {
  const width = 512;
  const height = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = width;
  colorCanvas.height = bumpCanvas.height = height;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const cImg = cCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);

  const strata = [
    { end: 0.065, rgb: [78, 98, 56], bump: 165 },   // Grama / topo orgânico
    { end: 0.27, rgb: [74, 57, 43], bump: 145 },    // Terra escura com húmus
    { end: 0.55, rgb: [122, 95, 69], bump: 128 },   // Faixa intermediária argilosa/ocre
    { end: 0.77, rgb: [106, 97, 86], bump: 158 },   // Camada de cascalho/sedimento
    { end: 1.0, rgb: [74, 77, 82], bump: 112 },     // Rocha base estratificada
  ];

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const u = (x / width) * Math.PI * 2;
      // Seamless horizontal undulation along X
      const wave =
        Math.sin(u * 2) * 0.015 +
        Math.cos(u * 5 + 1.2) * 0.008 +
        Math.sin(u * 9 + 0.4) * 0.004;
      const vWarped = THREE.MathUtils.clamp(v + wave, 0, 1);

      let layerIdx = 0;
      while (layerIdx < strata.length - 1 && vWarped > strata[layerIdx].end) {
        layerIdx += 1;
      }

      const curr = strata[layerIdx];
      let r = curr.rgb[0];
      let g = curr.rgb[1];
      let b = curr.rgb[2];
      let bump = curr.bump;

      // Soft stratigraphic transition blend
      if (layerIdx < strata.length - 1) {
        const distToEdge = curr.end - vWarped;
        const blendSpan = 0.032;
        if (distToEdge < blendSpan) {
          const t = 1 - distToEdge / blendSpan;
          const next = strata[layerIdx + 1];
          r = THREE.MathUtils.lerp(r, next.rgb[0], t * 0.75);
          g = THREE.MathUtils.lerp(g, next.rgb[1], t * 0.75);
          b = THREE.MathUtils.lerp(b, next.rgb[2], t * 0.75);
          bump = THREE.MathUtils.lerp(bump, next.bump, t * 0.75);
        }
      }

      const fine = seededNoise2D(x * 0.7, y * 0.7) - 0.5;
      const striation = Math.sin(vWarped * 140 + Math.sin(u * 3) * 1.8) * 6;
      const idx = (y * width + x) * 4;

      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(r + fine * 24 + striation), 20, 220);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g + fine * 22 + striation * 0.9), 20, 220);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b + fine * 20 + striation * 0.8), 20, 220);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(bump + fine * 52 + striation * 2.4), 0, 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Fine roots dangling from topsoil into dark earth
  cCtx.strokeStyle = 'rgba(138, 114, 78, 0.45)';
  bCtx.strokeStyle = 'rgba(215, 215, 215, 0.5)';
  cCtx.lineWidth = 1.1;
  bCtx.lineWidth = 1.4;
  for (let i = 0; i < 65; i += 1) {
    const rx = seededNoise2D(i, 7) * width;
    const ry = height * (0.04 + seededNoise2D(i, 13) * 0.04);
    const len = height * (0.04 + seededNoise2D(i, 19) * 0.11);
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(rx, ry);
    bCtx.moveTo(rx, ry);
    cCtx.quadraticCurveTo(
      rx + (seededNoise2D(i, 29) - 0.5) * 16,
      ry + len * 0.5,
      rx + (seededNoise2D(i, 41) - 0.5) * 20,
      ry + len
    );
    cCtx.stroke();
    bCtx.stroke();
  }

  // Gravel pebbles in the gravel band (56%–77%)
  for (let i = 0; i < 240; i += 1) {
    const px = seededNoise2D(i, 53) * width;
    const py = height * (0.55 + seededNoise2D(i, 61) * 0.22);
    const rx = 2.2 + seededNoise2D(i, 67) * 5.2;
    const ry = 1.6 + seededNoise2D(i, 71) * 3.1;
    const rot = seededNoise2D(i, 73) * Math.PI;
    const shade = Math.round(85 + seededNoise2D(i, 79) * 78);

    cCtx.save();
    cCtx.translate(px, py);
    cCtx.rotate(rot);
    cCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 9})`;
    cCtx.beginPath();
    cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.restore();

    bCtx.save();
    bCtx.translate(px, py);
    bCtx.rotate(rot);
    bCtx.fillStyle = 'rgb(225, 225, 225)';
    bCtx.beginPath();
    bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Bedrock horizontal bedding fissures (78%–100%)
  cCtx.strokeStyle = 'rgba(32, 34, 38, 0.45)';
  bCtx.strokeStyle = 'rgba(24, 24, 24, 0.72)';
  cCtx.lineWidth = 1.5;
  bCtx.lineWidth = 2.0;
  for (let i = 0; i < 14; i += 1) {
    const fy = height * (0.78 + (i / 14) * 0.21);
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(0, fy);
    bCtx.moveTo(0, fy);
    for (let sx = 0; sx <= width; sx += 32) {
      const dy = Math.sin((sx / width) * Math.PI * 4 + i * 1.7) * 3.5;
      cCtx.lineTo(sx, fy + dy);
      bCtx.lineTo(sx, fy + dy);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

function createBarkTextures() {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const ridge =
        Math.sin(nx * 14 + Math.sin(ny * 2) * 1.4) * 0.55 +
        Math.cos(nx * 26 - Math.cos(ny * 3) * 0.9) * 0.3;
      const grain = seededNoise2D(x * 0.8, y * 0.2) - 0.5;
      const tone = 82 + ridge * 22 + grain * 24;

      const idx = (y * size + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(tone + 14), 34, 150);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(tone), 26, 130);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(tone - 14), 18, 110);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(128 + ridge * 78 + grain * 44), 0, 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // Deep fissures very matte (~0.97), fibrous ridges slightly less rough (~0.84)
      const rVal = THREE.MathUtils.clamp(Math.round(232 - ridge * 22 + grain * 18), 196, 252);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

// Procedural pale Birch / Eucalyptus bark (silvery off-white #d8d5ce, dark horizontal lenticels, organic knots)
function createLightBarkTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    const horizBand =
      Math.sin(ny * 7 + Math.cos(ny * 3) * 0.6) * 0.5 +
      Math.cos(ny * 15) * 0.3;

    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const paperWave = Math.sin(nx * 2 + Math.sin(ny * 5) * 0.9) * 0.45;
      const grain = seededNoise2D(x * 0.35, y * 1.15) - 0.5;
      const fine = seededNoise2D(x * 0.95 + 17, y * 0.95 + 31) - 0.5;

      // Silvery-warm birch/eucalyptus pale base centered near #d8d5ce (216, 213, 206)
      const lum = 214 + horizBand * 11 + paperWave * 8 + grain * 14 + fine * 7;
      const idx = (y * size + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(lum + 2), 165, 240);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(lum - 1), 162, 237);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(lum - 7), 154, 230);
      cImg.data[idx + 3] = 255;

      const bVal = THREE.MathUtils.clamp(Math.round(148 + horizBand * 22 + grain * 28 + fine * 16), 40, 230);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = THREE.MathUtils.clamp(Math.round(212 - horizBand * 10 + fine * 18), 182, 246);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle horizontal peeling paper-bark bands (warm beige / cream-gray streaks)
  for (let i = 0; i < 42; i += 1) {
    const py = seededNoise2D(i * 3.1, 1.7) * size;
    const px = seededNoise2D(i * 5.7, 9.3) * size;
    const w = 48 + seededNoise2D(i * 2.3, 4.1) * 145;
    const h = 4 + seededNoise2D(i * 6.1, 2.9) * 11;
    const warm = seededNoise2D(i, 12.4) > 0.5;
    cCtx.fillStyle = warm ? 'rgba(182, 171, 155, 0.24)' : 'rgba(148, 145, 138, 0.22)';
    bCtx.fillStyle = 'rgba(110, 110, 110, 0.28)';
    for (const ox of [0, -size, size]) {
      cCtx.fillRect(px + ox, py, w, h);
      bCtx.fillRect(px + ox, py, w, h);
    }
  }

  // Signature dark horizontal birch/eucalyptus lenticel striations
  for (let i = 0; i < 165; i += 1) {
    const lx = seededNoise2D(i * 7.1, 3.3) * size;
    const ly = seededNoise2D(i * 4.3, 8.7) * size;
    const len = 14 + seededNoise2D(i * 9.7, 2.1) * 62;
    const thick = 1.2 + seededNoise2D(i * 2.9, 6.5) * 3.1;
    const alpha = 0.42 + seededNoise2D(i * 5.3, 1.9) * 0.44;
    const dark = Math.round(48 + seededNoise2D(i, 14.2) * 36);

    cCtx.fillStyle = `rgba(${dark}, ${dark - 4}, ${dark - 9}, ${alpha.toFixed(2)})`;
    bCtx.fillStyle = `rgba(42, 42, 42, ${(alpha * 0.9).toFixed(2)})`;
    rCtx.fillStyle = `rgba(245, 245, 245, ${(alpha * 0.85).toFixed(2)})`;

    for (const ox of [0, -size, size]) {
      cCtx.beginPath();
      cCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, (seededNoise2D(i, 21) - 0.5) * 0.08, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.beginPath();
      bCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, 0, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.beginPath();
      rCtx.ellipse(lx + ox, ly, len * 0.5, thick * 0.5, 0, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Organic dark branch knots & bark scars (9 knots with soft ragged edge)
  for (let k = 0; k < 9; k += 1) {
    const kx = seededNoise2D(k * 11.3, 5.1) * size;
    const ky = seededNoise2D(k * 6.7, 13.9) * size;
    const rx = 9 + seededNoise2D(k * 3.7, 2.3) * 14;
    const ry = 5 + seededNoise2D(k * 8.1, 7.7) * 9;

    for (const ox of [0, -size, size]) {
      const grad = cCtx.createRadialGradient(kx + ox, ky, 1, kx + ox, ky, rx);
      grad.addColorStop(0, 'rgba(42, 38, 34, 0.86)');
      grad.addColorStop(0.55, 'rgba(66, 60, 52, 0.62)');
      grad.addColorStop(1, 'rgba(95, 89, 80, 0.0)');
      cCtx.fillStyle = grad;
      cCtx.beginPath();
      cCtx.ellipse(kx + ox, ky, rx, ry, (seededNoise2D(k, 31) - 0.5) * 0.25, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.fillStyle = 'rgba(30, 30, 30, 0.72)';
      bCtx.beginPath();
      bCtx.ellipse(kx + ox, ky, rx * 0.75, ry * 0.75, 0, 0, Math.PI * 2);
      bCtx.fill();

      rCtx.fillStyle = 'rgba(250, 250, 250, 0.85)';
      rCtx.beginPath();
      rCtx.ellipse(kx + ox, ky, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

function createTerrainTextures() {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const strata =
        Math.sin(ny * 4 + Math.sin(nx * 2) * 0.9) * 0.4 +
        Math.cos(nx * 3 - ny * 2) * 0.35;
      const micro =
        Math.sin(nx * 9 + ny * 7) * 0.25 +
        (seededNoise2D(x * 0.65, y * 0.65) - 0.5) * 0.9;
      const grit = seededNoise2D(x * 1.1 + 19, y * 1.1 + 43) - 0.5;

      // Neutral-warm earthy multiplier centered around ~215 so SketchUp albedo stays faithful
      const lum = 212 + strata * 18 + micro * 16 + grit * 22;
      const r = THREE.MathUtils.clamp(Math.round(lum + 6), 130, 248);
      const g = THREE.MathUtils.clamp(Math.round(lum + 1), 124, 244);
      const b = THREE.MathUtils.clamp(Math.round(lum - 7), 116, 238);

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(128 + strata * 42 + micro * 46 + grit * 54),
        0,
        255
      );
      const roughVal = THREE.MathUtils.clamp(
        Math.round(224 + strata * 12 + grit * 26),
        165,
        252
      );

      const idx = (y * size + x) * 4;
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = registerSharedTexture(new THREE.CanvasTexture(albedoCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

function createSmokePuffTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.05,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(242, 240, 236, 0.72)');
  grad.addColorStop(0.45, 'rgba(224, 222, 218, 0.34)');
  grad.addColorStop(1, 'rgba(210, 210, 210, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Lush high-luminance cutout foliage bouquet texture (opaque dense center + crisp leafy rim)
function createFoliageClusterTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  const drawLeaf = (x, y, rx, ry, rot, shade) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(-rx * 0.15, -ry, rx, 0);
    ctx.quadraticCurveTo(-rx * 0.15, ry, -rx, 0);
    ctx.closePath();
    ctx.fill();

    const rib = Math.min(255, shade + 14);
    ctx.strokeStyle = `rgba(${rib}, ${rib}, ${rib}, 0.35)`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.6, 0);
    ctx.lineTo(rx * 0.72, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Dense core leaves so each cluster feels full and solid without sparse holes (18 leaves)
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2 + (seededNoise2D(i, 5) - 0.5) * 0.45;
    const r = 4 + seededNoise2D(i, 9) * 38;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 26 + seededNoise2D(i, 13) * 16;
    const ry = 14 + seededNoise2D(i, 19) * 10;
    const rot = a + (seededNoise2D(i, 21) - 0.5) * 1.1;
    const shade = Math.round(210 + seededNoise2D(i, 27) * 26);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  // Mid-ring overlapping leafy mass (20 leaves)
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2 + 0.14 + (seededNoise2D(i, 33) - 0.5) * 0.35;
    const r = 28 + seededNoise2D(i, 39) * 44;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 24 + seededNoise2D(i, 41) * 15;
    const ry = 12 + seededNoise2D(i, 47) * 9;
    const rot = a + (seededNoise2D(i, 51) - 0.5) * 0.85;
    const shade = Math.round(224 + seededNoise2D(i, 57) * 24);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  // Outer crisp sunlit sprig tips defining an organic leafy silhouette (18 leaves)
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2 + 0.28 + (seededNoise2D(i, 61) - 0.5) * 0.32;
    const r = 52 + seededNoise2D(i, 67) * 34;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r;
    const rx = 20 + seededNoise2D(i, 71) * 14;
    const ry = 10 + seededNoise2D(i, 73) * 7;
    const rot = a + (seededNoise2D(i, 79) - 0.5) * 0.65;
    const shade = Math.round(236 + seededNoise2D(i, 83) * 19);
    drawLeaf(lx, ly, rx, ry, rot, shade);
  }

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Procedural urban asphalt textures (matte mineral grain, subtle patch variation, bump & roughness)
function createAsphaltTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;

      // Tileable low-frequency bitumen/weathering mottle
      const patch =
        0.5 +
        0.24 * Math.sin(u * 2 + Math.cos(v * 2) * 0.9) +
        0.16 * Math.cos(v * 3 - Math.sin(u * 2) * 0.8) +
        0.1 * Math.sin((u + v) * 4);

      // Multi-scale mineral aggregate grain (basalt + subtle lighter quartz flecks)
      const grainFine = seededNoise2D(x * 0.93, y * 0.93);
      const grainMed = seededNoise2D(Math.floor(x * 0.5) * 1.17, Math.floor(y * 0.5) * 1.17);
      const lightFleck = grainFine > 0.91 ? (grainFine - 0.91) * 280 : 0;
      const darkPore = grainFine < 0.14 ? (0.14 - grainFine) * 110 : 0;

      const base = 56 + patch * 16 + (grainMed - 0.5) * 18 + (grainFine - 0.5) * 14 + lightFleck - darkPore;
      cImg.data[i] = THREE.MathUtils.clamp(Math.round(base * 0.98), 34, 118);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(base * 1.0), 36, 120);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(base * 1.05), 39, 126);
      cImg.data[i + 3] = 255;

      const bump = THREE.MathUtils.clamp(
        Math.round(122 + (grainFine - 0.5) * 115 + (grainMed - 0.5) * 42 + lightFleck * 0.45 - darkPore * 0.7),
        18,
        245
      );
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bump;
      bImg.data[i + 3] = 255;

      // Matte urban asphalt (roughness ~0.82..0.95)
      const rough = THREE.MathUtils.clamp(
        Math.round(226 - patch * 16 + (grainFine - 0.5) * 22 - lightFleck * 0.35),
        196,
        248
      );
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
      rImg.data[i + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle weathered bitumen hairline micro-cracks (seamless wrap)
  cCtx.strokeStyle = 'rgba(24, 26, 30, 0.24)';
  bCtx.strokeStyle = 'rgba(35, 35, 35, 0.42)';
  cCtx.lineWidth = 1.1;
  bCtx.lineWidth = 1.3;
  for (let k = 0; k < 5; k += 1) {
    let cx = seededNoise2D(k * 9.3, 1.7) * size;
    let cy = seededNoise2D(k * 4.1, 8.9) * size;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s += 1) {
      cx += (seededNoise2D(k * 13 + s, 3.1) - 0.5) * 34;
      cy += (seededNoise2D(k * 7 + s, 11.4) - 0.5) * 34;
      cCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

// Procedural light concrete / interlocking sidewalk pavers with crisp recessed joints & subtle bump
function createSidewalkTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  // Recessed mortar/sand joint base
  cCtx.fillStyle = '#97938a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#3c3c3c';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#f2f2f2';
  rCtx.fillRect(0, 0, size, size);

  // Running-bond architectural concrete pavers (4 cols x 8 rows)
  const cols = 4;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;
  const joint = 3.2;

  for (let r = 0; r < rows; r += 1) {
    const rowShift = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const tileIdX = ((c % cols) + cols) % cols;
      const toneN = seededNoise2D(tileIdX * 7.3 + 2.1, r * 11.7 + 4.3);
      const warmN = seededNoise2D(tileIdX * 3.7 + 19.2, r * 5.9 + 8.1);

      const px = c * cellW + rowShift + joint * 0.5;
      const py = r * cellH + joint * 0.5;
      const pw = cellW - joint;
      const ph = cellH - joint;

      const lum = 200 + (toneN - 0.5) * 18;
      const cr = Math.round(lum + 4 + (warmN - 0.5) * 5);
      const cg = Math.round(lum + 1 + (warmN - 0.5) * 3);
      const cb = Math.round(lum - 5);

      cCtx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
      cCtx.fillRect(px, py, pw, ph);

      // Subtle beveled top highlight on each concrete block
      cCtx.strokeStyle = 'rgba(248, 245, 238, 0.28)';
      cCtx.lineWidth = 1.2;
      cCtx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      const bumpLum = Math.round(192 + (toneN - 0.5) * 24);
      bCtx.fillStyle = `rgb(${bumpLum}, ${bumpLum}, ${bumpLum})`;
      bCtx.fillRect(px + 1, py + 1, pw - 2, ph - 2);

      const roughLum = Math.round(216 + (toneN - 0.5) * 16);
      rCtx.fillStyle = `rgb(${roughLum}, ${roughLum}, ${roughLum})`;
      rCtx.fillRect(px, py, pw, ph);
    }
  }

  // Fine mineral concrete grain over tiles & joints
  const cImg = cCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const g = (seededNoise2D(x * 0.87, y * 0.87) - 0.5) * 13;
      const speck = seededNoise2D(x * 1.41 + 11, y * 1.41 + 29) > 0.94 ? -11 : 0;
      cImg.data[i] = THREE.MathUtils.clamp(Math.round(cImg.data[i] + g + speck), 90, 244);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(cImg.data[i + 1] + g + speck), 88, 242);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(cImg.data[i + 2] + g + speck), 84, 238);
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = THREE.MathUtils.clamp(
        Math.round(bImg.data[i] + g * 1.35),
        28,
        245
      );
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

// Procedural conifer bough / pine needle frond spray cutout texture (anchored at left U=0.06, radiating to tip U=0.96)
function createPineFrondTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const drawNeedle = (x, y, len, angle, width, shade) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
    ctx.beginPath();
    ctx.moveTo(0, -width * 0.5);
    ctx.quadraticCurveTo(len * 0.58, -width * 0.52, len, 0);
    ctx.quadraticCurveTo(len * 0.58, width * 0.52, 0, width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawTwigWithNeedles = (x0, y0, x1, y1, needleCount, maxLen, baseShade) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const twigAngle = Math.atan2(dy, dx);

    // Core woody/needle spine so fronds stay cohesive at distance
    ctx.strokeStyle = `rgb(${baseShade - 14}, ${baseShade - 14}, ${baseShade - 14})`;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    for (let i = 0; i < needleCount; i += 1) {
      const t = (i + 0.35) / needleCount;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const taper = Math.sin(Math.min(1, t * 0.92 + 0.08) * Math.PI * 0.88);
      const len = maxLen * (0.45 + 0.65 * taper);
      const shade = Math.min(254, Math.round(baseShade + t * 24 + (seededNoise2D(i, x1) - 0.5) * 14));

      // Paired feathery conifer needles sweeping forward along the bough
      for (const side of [-1, 1]) {
        const splay = side * (0.46 + (1 - t) * 0.32 + (seededNoise2D(i + side * 7, y1) - 0.5) * 0.16);
        drawNeedle(px, py, len, twigAngle + splay, 4.6 + (1 - t) * 1.6, shade);
      }
      // Center fill needle for dense full pine spray
      if (i % 2 === 0) {
        drawNeedle(px, py, len * 0.82, twigAngle + (seededNoise2D(i, 91) - 0.5) * 0.28, 4.4, Math.min(254, shade + 6));
      }
    }
  };

  const cy = size * 0.5;
  // Lateral conifer sub-branches fanning out from the bough base
  const subBranches = [
    [22, cy, 128, cy - 86, 15, 34, 212],
    [22, cy, 128, cy + 86, 15, 34, 212],
    [62, cy, 182, cy - 72, 16, 33, 220],
    [62, cy, 182, cy + 72, 16, 33, 220],
    [116, cy, 222, cy - 46, 14, 28, 228],
    [116, cy, 222, cy + 46, 14, 28, 228],
    [164, cy, 238, cy - 22, 10, 22, 234],
    [164, cy, 238, cy + 22, 10, 22, 234],
  ];
  for (const [x0, y0, x1, y1, cnt, len, sh] of subBranches) {
    drawTwigWithNeedles(x0, y0, x1, y1, cnt, len, sh);
  }
  // Main central bough shoot extending to the outer sunlit tip
  drawTwigWithNeedles(14, cy, 246, cy, 26, 36, 224);

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Procedural compacted dirt trail textures (warm earthen browns #8a7056..#6b543f, fine grain & subtle pebbles)
function createPathTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const i = (y * size + x) * 4;

      // Tileable low-frequency compacted earth mottling (#6b543f -> #8a7056)
      const mottle =
        0.5 +
        0.24 * Math.sin(u * 2 + Math.cos(v * 2) * 0.85) +
        0.16 * Math.cos(v * 3 - Math.sin(u * 2) * 0.75) +
        0.1 * Math.sin((u - v) * 4);
      const grainMed = seededNoise2D(Math.floor(x * 0.5) * 1.13 + 7, Math.floor(y * 0.5) * 1.13 + 19);
      const grainFine = seededNoise2D(x * 0.91 + 31, y * 0.91 + 11);
      const sandSpeck = grainFine > 0.9 ? (grainFine - 0.9) * 180 : 0;

      // Interpolate warm compacted soil between #6b543f (107, 84, 63) and #8a7056 (138, 112, 86)
      const t = THREE.MathUtils.clamp(mottle * 0.72 + (grainMed - 0.5) * 0.34 + (grainFine - 0.5) * 0.22, 0, 1);
      const cr = THREE.MathUtils.lerp(107, 140, t) + sandSpeck * 0.75;
      const cg = THREE.MathUtils.lerp(84, 114, t) + sandSpeck * 0.62;
      const cb = THREE.MathUtils.lerp(63, 88, t) + sandSpeck * 0.45;

      cImg.data[i] = THREE.MathUtils.clamp(Math.round(cr), 72, 186);
      cImg.data[i + 1] = THREE.MathUtils.clamp(Math.round(cg), 56, 158);
      cImg.data[i + 2] = THREE.MathUtils.clamp(Math.round(cb), 42, 128);
      cImg.data[i + 3] = 255;

      const bumpVal = THREE.MathUtils.clamp(
        Math.round(126 + (grainFine - 0.5) * 95 + (grainMed - 0.5) * 48 + sandSpeck * 0.4),
        24,
        242
      );
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bumpVal;
      bImg.data[i + 3] = 255;

      // Matte natural packed earth (roughness ~0.84..0.96)
      const roughVal = THREE.MathUtils.clamp(
        Math.round(234 - t * 18 + (grainFine - 0.5) * 20),
        204,
        248
      );
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = roughVal;
      rImg.data[i + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle small embedded pebbles & fine trail gravel (tiled seamlessly across edges)
  for (let k = 0; k < 220; k += 1) {
    const px = seededNoise2D(k * 7.3, 2.9) * size;
    const py = seededNoise2D(k * 4.7, 9.1) * size;
    const rx = 1.4 + seededNoise2D(k * 3.1, 6.7) * 3.4;
    const ry = 1.0 + seededNoise2D(k * 8.9, 1.3) * 2.3;
    const rot = seededNoise2D(k * 5.3, 14.2) * Math.PI;
    const isLight = seededNoise2D(k, 27.4) > 0.45;
    const shade = isLight
      ? Math.round(142 + seededNoise2D(k, 31.1) * 34)
      : Math.round(78 + seededNoise2D(k, 37.7) * 24);

    for (const ox of [0, -size, size]) {
      for (const oy of [0, -size, size]) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx < -10 || cx > size + 10 || cy < -10 || cy > size + 10) continue;

        cCtx.save();
        cCtx.translate(cx, cy);
        cCtx.rotate(rot);
        cCtx.fillStyle = `rgba(${shade}, ${Math.round(shade * 0.84)}, ${Math.round(shade * 0.68)}, 0.58)`;
        cCtx.beginPath();
        cCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.restore();

        bCtx.save();
        bCtx.translate(cx, cy);
        bCtx.rotate(rot);
        bCtx.fillStyle = 'rgba(218, 218, 218, 0.72)';
        bCtx.beginPath();
        bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();

        rCtx.save();
        rCtx.translate(cx, cy);
        rCtx.rotate(rot);
        rCtx.fillStyle = 'rgba(182, 182, 182, 0.65)';
        rCtx.beginPath();
        rCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        rCtx.fill();
        rCtx.restore();
      }
    }
  }

  const map = registerSharedTexture(new THREE.CanvasTexture(colorCanvas));
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = registerSharedTexture(new THREE.CanvasTexture(bumpCanvas));
  const roughnessMap = registerSharedTexture(new THREE.CanvasTexture(roughCanvas));

  for (const t of [map, bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }

  return { map, bumpMap, roughnessMap };
}

// ============================================================================
// Shared Materials (Maquete Branca + Reusable Procedural Bases)
// ============================================================================

const studioBackdrop = createStudioBackdrop();
const rockTextures = createRockTextures();
const terrainTextures = createTerrainTextures();
const soilCutTextures = createSoilCutTextures();
const barkTextures = createBarkTextures();
const lightBarkTextures = createLightBarkTextures();
const asphaltTextures = createAsphaltTextures();
const sidewalkTextures = createSidewalkTextures();
const pathTextures = createPathTextures();
const smokePuffTexture = createSmokePuffTexture();
const foliageClusterTexture = createFoliageClusterTexture();
const pineFrondTexture = createPineFrondTexture();

// Shared 1x1 fallback neutral DataTexture for models without MAT_AGUA
const emptyHydrologyTexture = registerSharedTexture(
  new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat)
);
emptyHydrologyTexture.needsUpdate = true;

// Shared 1x1 fallback Float DataTexture for models without tree trunks over MAT_GRAMA
const MAX_TREE_SOIL_BASES = 128;
const emptyTreeBaseTexture = registerSharedTexture(
  new THREE.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType)
);
emptyTreeBaseTexture.minFilter = THREE.NearestFilter;
emptyTreeBaseTexture.magFilter = THREE.NearestFilter;
emptyTreeBaseTexture.wrapS = THREE.ClampToEdgeWrapping;
emptyTreeBaseTexture.wrapT = THREE.ClampToEdgeWrapping;
emptyTreeBaseTexture.generateMipmaps = false;
emptyTreeBaseTexture.needsUpdate = true;

const whiteModelMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xedeae2,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.28,
  })
);

const whiteGlassMaterial = registerSharedMaterial(
  new THREE.MeshPhysicalMaterial({
    color: 0xdce3ec,
    roughness: 0.22,
    metalness: 0.0,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  })
);

const whiteScaleMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xc9c6bf,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.25,
  })
);

const whiteFoliageMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageClusterTexture,
    alphaTest: 0.45,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.32,
  })
);
whiteFoliageMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = sharedAnimUniforms.uTime;
  shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute vec3 aCanopyNormal;
      uniform float uTime;
      uniform float uWindStrength;`
    )
    .replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
    )
    .replace(
      '#include <project_vertex>',
      `vec4 wLeafC = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        vec4 instOrgC = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wLeafC = modelMatrix * instanceMatrix * wLeafC;
      #else
        vec4 instOrgC = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wLeafC = modelMatrix * wLeafC;
      #endif
      float pLeafC = instOrgC.x * 2.1 + instOrgC.y * 1.7 + instOrgC.z * 2.3;
      float swayC = sin( uTime * ( 1.35 + uWindStrength * 0.85 ) + pLeafC )
                  + 0.35 * sin( uTime * ( 3.4 + uWindStrength * 1.4 ) + pLeafC * 2.9 + transformed.x * 6.0 );
      float ampC = ( 0.006 + uWindStrength * 0.02 ) * ( 0.45 + length( transformed ) );
      wLeafC.x += swayC * ampC;
      wLeafC.z += cos( uTime * ( 1.15 + uWindStrength * 0.7 ) + pLeafC * 1.3 ) * ampC * 0.65;
      wLeafC.y += sin( uTime * ( 2.6 + uWindStrength ) + pLeafC * 1.9 ) * ampC * 0.25;
      vec4 mvPosition = viewMatrix * wLeafC;
      gl_Position = projectionMatrix * mvPosition;`
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    `#include <normal_fragment_begin>
    normal = normalize( vNormal );`
  );
};
whiteFoliageMaterial.customProgramCacheKey = () => 'clay-foliage-wind-v2';

const whitePineFoliageMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pineFrondTexture,
    alphaTest: 0.45,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.32,
  })
);
whitePineFoliageMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = sharedAnimUniforms.uTime;
  shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute vec3 aCanopyNormal;
      uniform float uTime;
      uniform float uWindStrength;`
    )
    .replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
    )
    .replace(
      '#include <project_vertex>',
      `vec4 wPineC = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        vec4 instOrgP = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wPineC = modelMatrix * instanceMatrix * wPineC;
      #else
        vec4 instOrgP = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wPineC = modelMatrix * wPineC;
      #endif
      float tipWeightP = clamp( transformed.z, 0.0, 1.1 );
      float pPineC = instOrgP.x * 1.45 + instOrgP.y * 1.2 + instOrgP.z * 1.55;
      float swayP = sin( uTime * ( 0.95 + uWindStrength * 0.58 ) + pPineC )
                  + 0.22 * sin( uTime * ( 2.1 + uWindStrength * 0.9 ) + pPineC * 2.1 );
      float ampP = ( 0.005 + uWindStrength * 0.017 ) * ( 0.25 + tipWeightP );
      wPineC.x += swayP * ampP;
      wPineC.z += cos( uTime * ( 0.82 + uWindStrength * 0.48 ) + pPineC * 1.2 ) * ampP * 0.6;
      wPineC.y -= abs( swayP ) * ampP * 0.16;
      vec4 mvPosition = viewMatrix * wPineC;
      gl_Position = projectionMatrix * mvPosition;`
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    `#include <normal_fragment_begin>
    normal = normalize( vNormal );`
  );
};
whitePineFoliageMaterial.customProgramCacheKey = () => 'clay-pine-foliage-wind-v1';

const whiteTrunkMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xe4e1d9,
    roughness: 0.91,
    metalness: 0.0,
    envMapIntensity: 0.26,
  })
);

const soilCutGeologicalMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    map: soilCutTextures.map,
    bumpMap: soilCutTextures.bumpMap,
    bumpScale: 0.036,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.22,
  })
);

const soilCutSmoothMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0x3b3d41,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.24,
  })
);

const barkMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    map: barkTextures.map,
    bumpMap: barkTextures.bumpMap,
    roughnessMap: barkTextures.roughnessMap,
    bumpScale: 0.028,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.24,
  })
);

const pebbleMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0x575652,
    roughness: 0.34,
    metalness: 0.04,
    envMapIntensity: 0.45,
  })
);

const contourSystem = createContourSystem();

const whiteGroundMaterial = registerSharedMaterial(
  contourSystem.attachToMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xedeae2,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    })
  )
);

const whiteAsphaltMaterial = registerSharedMaterial(
  contourSystem.attachToMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xd8d5cd,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.25,
    })
  )
);

const whiteSidewalkMaterial = registerSharedMaterial(
  contourSystem.attachToMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xe8e5dd,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    })
  )
);

const whitePathMaterial = registerSharedMaterial(
  contourSystem.attachToMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xdedad0,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.26,
    })
  )
);

const whitePathStoneMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.25,
  })
);

const whiteMeadowMaterial = registerSharedMaterial(
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.25,
  })
);

// ============================================================================
// Spatial Dynamic Architectural Soundscape Engine (Modularized in js/audio.js)
// ============================================================================

const audioEngine = createAudioEngine({
  getModelBounds: () => ({ box: modelBox, radius: modelRadius }),
});

function syncAudioButtonUI() {
  if (!dom.btnAudio) return;
  const enabledInProject = Boolean(activeProjectConfig.somAmbiente);
  dom.btnAudio.classList.toggle('hidden', !enabledInProject);
  const isOn = enabledInProject && audioEngine.isUserEnabled;
  dom.btnAudio.classList.toggle('active', isOn);
  dom.btnAudio.setAttribute('aria-pressed', String(isOn));
  dom.btnAudio.title = isOn
    ? 'Som ambiente: ativado (atalho S)'
    : 'Som ambiente: silenciado (atalho S)';
  dom.btnAudio.setAttribute(
    'aria-label',
    isOn ? 'Silenciar paisagem sonora ambiente (atalho S)' : 'Ativar paisagem sonora ambiente (atalho S)'
  );
  if (dom.audioLabel) {
    dom.audioLabel.textContent = isOn ? 'Som on' : 'Som';
  }
}

function toggleAmbientAudio() {
  if (!activeProjectConfig.somAmbiente) return;
  audioEngine.setUserEnabled(!audioEngine.isUserEnabled, activeProjectConfig, isClayMode);
  syncAudioButtonUI();
}

// ============================================================================
// Three.js Scene, Renderer, Post-processing (GTAO), Fog & Lighting
// ============================================================================

const scene = new THREE.Scene();
scene.background = studioBackdrop.texture;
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

// Crystal Water System (MAT_AGUA shader, diorama cut, click ripples & splash droplets — js/water.js)
const waterSystem = createWaterSystem({
  sharedAnimUniforms,
  emptyHydrologyTexture,
  registerSharedTexture,
  registerSharedMaterial,
  domElement: renderer.domElement,
  getCamera: () => camera,
  getWaterMeshes: () => activeDynamicState.waterMeshes,
  getHostGroup: () => activeModelGroup || scene,
  isInteractiveEnabled: () => activeProjectConfig.aguaInterativa,
  isClayMode: () => isClayMode,
  onWaterImpact: (worldPoint) => {
    audioEngine.playWaterSplash(worldPoint, camera, activeProjectConfig);
  },
});

// Painterly Instanced Grass & Wildflowers System (MAT_GRAMA — js/grass.js)
const grassSystem = createGrassSystem({
  sharedAnimUniforms,
  whiteMeadowMaterial,
  organicNoise2D,
  getPixelRatio: () => renderer.getPixelRatio(),
  onRegisterGrassObject: (obj) => activeDynamicState.grassObjects.push(obj),
  onSetFlowerMesh: (mesh, baseCount) => {
    activeDynamicState.flowerMesh = mesh;
    activeDynamicState.flowerBaseCount = baseCount;
  },
});

// Architectural Ink-Sketch Scale Figures System (croqui/nanquim billboards — js/scaleFigures.js)
const scaleFiguresSystem = createScaleFiguresSystem({
  maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  registerSharedTexture,
});

// Architectural Night Lighting System (MAT_LUZ_QUENTE, MAT_LUZ_FRIA, LUZ_ — js/lighting.js)
const lightingSystem = createLightingSystem({
  registerSharedTexture,
  getModelRadius: () => modelRadius,
});

// Sync shared SceneContext (js/state.js) for modular systems
appState.isDevMode = IS_DEV_MODE;
setSceneContext({
  scene,
  camera,
  renderer,
  sharedAnimUniforms,
  activeProjectConfig,
  qualityTier: initialQualityPreset.id,
});

// Urban Life System (organic routes, cars, pedestrians, pets & park leisure — js/urbanLife.js)
const urbanLifeSystem = createUrbanLifeSystem({
  sceneContext: appState.context,
  scene,
  getCamera: () => camera,
  sharedAnimUniforms,
  scaleFiguresSystem,
  getQualityPreset: () => qualityController.getPreset(),
  getModelBounds: () => ({ box: modelBox, radius: modelRadius }),
  getProjectConfig: () => activeProjectConfig,
  isClayMode: () => isClayMode,
  isTrafficEnabled: () => isTrafficEnabled,
  getTrafficLightsFactor: () => currentTrafficLightsFactor,
  onParkClearZonesChanged: (zones) => grassSystem.setParkClearZones(zones),
  registerSharedTexture,
  isSharedMaterial: (mat) => SHARED_MATERIALS.has(mat),
  seededNoise2D,
});

// Apply initial graphics quality tier multipliers to modular systems
grassSystem.setQualityMultipliers({
  grassDensityMult: initialQualityPreset.grassDensityMult,
  particlesMult: initialQualityPreset.particlesMult,
});
lightingSystem.setMaxRealLights(initialQualityPreset.maxNightLights);

// Post-processing Pipeline: Subtle Architectural Ambient Occlusion (GTAO) + OutputPass
const initialWidth = dom.container.clientWidth || window.innerWidth;
const initialHeight = dom.container.clientHeight || window.innerHeight;
const composerRenderTarget = new THREE.WebGLRenderTarget(initialWidth, initialHeight, {
  type: THREE.HalfFloatType,
  samples: renderer.capabilities.isWebGL2 ? 4 : 0,
});
const composer = new EffectComposer(renderer, composerRenderTarget);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(initialWidth, initialHeight);

const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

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

const outputPass = new OutputPass();
composer.addPass(outputPass);

// Subtle Neutral Studio Environment via RoomEnvironment + PMREMGenerator
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTexture;
if ('environmentIntensity' in scene) {
  scene.environmentIntensity = 0.28;
}
pmremGenerator.dispose();

// Architectural High-Contrast Lighting: Cool Ambient Sky vs. Warm Raking Sunlight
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

// Subtle cool opposite bounce fill light so shaded facades retain readable depth
const fillLight = new THREE.DirectionalLight(0xcbdcf5, 0.26);
scene.add(fillLight);

// Ground Plane Receiving Crisp Cast Shadows (ShadowMaterial)
const groundGeometry = new THREE.PlaneGeometry(160, 160);
const groundMaterial = new THREE.ShadowMaterial({
  color: 0x161920,
  opacity: 0.42,
  depthWrite: false,
});
const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.position.y = -0.003;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

// ============================================================================
// Lightweight Circling Bird Flock (Architectural Scene Life)
// ============================================================================

function createBirdFlock() {
  const flockGroup = new THREE.Group();
  flockGroup.name = 'AmbientBirdFlock';

  const wingGeo = new THREE.BufferGeometry();
  // Single wing extending along +X, tapered tip
  const vertices = new Float32Array([
    0.0, 0.0, 0.032,
    0.16, 0.012, -0.012,
    0.0, 0.0, -0.036,
    0.0, 0.0, -0.036,
    0.16, 0.012, -0.012,
    0.08, 0.008, -0.032,
  ]);
  wingGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  wingGeo.computeVertexNormals();

  const birdMat = registerSharedMaterial(
    new THREE.MeshBasicMaterial({
      color: 0x2c3037,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.86,
      fog: true,
    })
  );

  const birds = [];
  const count = 7;

  for (let i = 0; i < count; i += 1) {
    const bird = new THREE.Group();
    const leftWing = new THREE.Mesh(wingGeo, birdMat);
    leftWing.scale.x = -1;
    const rightWing = new THREE.Mesh(wingGeo, birdMat);
    bird.add(leftWing, rightWing);

    const scale = 0.72 + (i % 3) * 0.16;
    bird.scale.setScalar(scale);
    flockGroup.add(bird);

    birds.push({
      group: bird,
      leftWing,
      rightWing,
      angleOffset: (i / count) * Math.PI * 2 + (i % 2) * 0.35,
      radiusScale: 0.72 + (i % 4) * 0.14,
      heightOffset: (i % 3) * 0.42,
      speed: 0.19 + (i % 3) * 0.03,
      flapSpeed: 5.4 + (i % 4) * 0.7,
      flapPhase: i * 1.3,
    });
  }

  scene.add(flockGroup);

  function update(elapsedSec, windStrength, nightFactor) {
    const visibilityAlpha = THREE.MathUtils.clamp(1 - (nightFactor - 0.35) * 1.8, 0, 1);
    flockGroup.visible = visibilityAlpha > 0.02;
    if (!flockGroup.visible) return;

    birdMat.opacity = 0.84 * visibilityAlpha;
    const baseRadius = Math.max(modelRadius * 0.88, 3.8);
    const baseAltitude = (modelBox.isEmpty() ? 3.5 : modelBox.max.y) + Math.max(modelRadius * 0.46, 2.2);
    const speedMult = 0.85 + windStrength * 0.32;

    for (let i = 0; i < birds.length; i += 1) {
      const b = birds[i];
      const theta = elapsedSec * b.speed * speedMult + b.angleOffset;
      const rx = baseRadius * b.radiusScale;
      const rz = rx * 0.74;

      const x = modelCenter.x + Math.cos(theta) * rx;
      const z = modelCenter.z + Math.sin(theta) * rz;
      const y = baseAltitude + b.heightOffset + Math.sin(theta * 2 + b.flapPhase) * 0.24;

      const dx = -Math.sin(theta) * rx;
      const dz = Math.cos(theta) * rz;

      b.group.position.set(x, y, z);
      b.group.rotation.y = Math.atan2(dx, dz);
      b.group.rotation.z = -0.22; // Gentle inward bank

      const flap = Math.sin(elapsedSec * b.flapSpeed + b.flapPhase);
      const wingAngle = flap > -0.25 ? flap * 0.58 : -0.14;
      b.rightWing.rotation.z = wingAngle;
      b.leftWing.rotation.z = -wingAngle;
    }
  }

  return { group: flockGroup, update };
}

const birdFlock = createBirdFlock();

// ============================================================================
// Real Solar Position Calculator (NOAA / Spencer) & 3D Solar Trajectory Arc
// ============================================================================

function inferTimezoneOffset(lonDeg, cityKey) {
  if (cityKey && CITY_PRESETS[cityKey]) return CITY_PRESETS[cityKey].tz;
  if (lonDeg >= -60 && lonDeg <= -34) return -3; // Horário de Brasília (BRT)
  return Math.round(lonDeg / 15);
}

function getDayOfYear(dateStr) {
  const parts = String(dateStr || '2026-03-21').split('-').map(Number);
  const year = parts[0] || 2026;
  const month = parts[1] || 3;
  const day = parts[2] || 21;
  const start = Date.UTC(year, 0, 0);
  const current = Date.UTC(year, month - 1, day);
  return Math.max(1, Math.min(366, Math.round((current - start) / 86400000)));
}

function computeRealSolarPosition(latDeg, lonDeg, dateStr, localHour, cityKey) {
  const tzOffset = inferTimezoneOffset(lonDeg, cityKey);
  const dayOfYear = getDayOfYear(dateStr);

  // Fractional year (radians)
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (localHour - 12) / 24);

  // Equation of time (minutes)
  const eqtime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  // Solar declination (radians)
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const timeOffset = eqtime + 4 * lonDeg - 60 * tzOffset;
  const tst = localHour * 60 + timeOffset;
  const haDeg = tst / 4 - 180;
  const haRad = THREE.MathUtils.degToRad(haDeg);
  const latRad = THREE.MathUtils.degToRad(latDeg);

  const sinEl = THREE.MathUtils.clamp(
    Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(haRad),
    -1,
    1
  );
  const elevationRad = Math.asin(sinEl);
  const elevationDeg = THREE.MathUtils.radToDeg(elevationRad);

  // Unambiguous horizontal azimuth clockwise from True North (0°=N, 90°=L, 180°=S, 270°=O)
  const eastComp = -Math.cos(decl) * Math.sin(haRad);
  const northComp =
    Math.cos(latRad) * Math.sin(decl) - Math.sin(latRad) * Math.cos(decl) * Math.cos(haRad);
  const azimuthDeg = (THREE.MathUtils.radToDeg(Math.atan2(eastComp, northComp)) + 360) % 360;

  return { azimuthDeg, elevationDeg, tzOffset };
}

function solarAnglesToDirection(azimuthDeg, elevationDeg, northAngleDeg, outVec = new THREE.Vector3()) {
  // Convention: North = -Z when northAngleDeg = 0°, rotating clockwise from above
  const worldAzRad = THREE.MathUtils.degToRad(azimuthDeg + northAngleDeg);
  const elRad = THREE.MathUtils.degToRad(elevationDeg);
  const cosEl = Math.cos(elRad);
  return outVec.set(
    cosEl * Math.sin(worldAzRad),
    Math.sin(elRad),
    -cosEl * Math.cos(worldAzRad)
  );
}

function createCompassLabelSprite(text, isNorth = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  if (isNorth) {
    ctx.fillStyle = '#c4512b';
    ctx.beginPath();
    ctx.arc(32, 32, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#faf9f6';
  } else {
    ctx.fillStyle = 'rgba(26, 25, 23, 0.78)';
  }

  ctx.font = '600 28px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 32, 33);

  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = registerSharedMaterial(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  );
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.65, 0.65, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function createCelestialHaloTexture(innerRgba, midRgba) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.08, cx, cx, size * 0.48);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.42, midRgba);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = registerSharedTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolarArcHelper() {
  const root = new THREE.Group();
  root.name = 'SolarChartHeliodon';
  root.visible = true;

  // Heliodon lines group (toggled by "Arco solar" button)
  const linesGroup = new THREE.Group();
  linesGroup.name = 'HeliodonLines';
  root.add(linesGroup);

  // Interactive Sun & Moon celestial orbs (ALWAYS visible & draggable even when arc lines are hidden)
  const orbsGroup = new THREE.Group();
  orbsGroup.name = 'CelestialOrbs';
  root.add(orbsGroup);

  // Ground compass ring
  const ringSegments = 96;
  const ringPts = [];
  for (let i = 0; i <= ringSegments; i += 1) {
    const a = (i / ringSegments) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)));
  }
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
  const ringMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0x3b3d42, transparent: true, opacity: 0.42 })
  );
  const compassRing = new THREE.Line(ringGeo, ringMat);
  linesGroup.add(compassRing);

  // Cardinal ticks + bold North indicator
  const ticksGroup = new THREE.Group();
  const northTickGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, -0.88),
    new THREE.Vector3(0, 0, -1.16),
    new THREE.Vector3(-0.055, 0, -1.04),
    new THREE.Vector3(0, 0, -1.16),
    new THREE.Vector3(0.055, 0, -1.04),
  ]);
  const northTickMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0xc4512b, transparent: true, opacity: 0.92 })
  );
  ticksGroup.add(new THREE.Line(northTickGeo, northTickMat));

  const cardinalAngles = [Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
  for (const ang of cardinalAngles) {
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(Math.sin(ang) * 0.93, 0, -Math.cos(ang) * 0.93),
      new THREE.Vector3(Math.sin(ang) * 1.07, 0, -Math.cos(ang) * 1.07),
    ]);
    ticksGroup.add(new THREE.Line(g, ringMat));
  }
  linesGroup.add(ticksGroup);

  const labels = {
    N: createCompassLabelSprite('N', true),
    L: createCompassLabelSprite('L', false),
    S: createCompassLabelSprite('S', false),
    O: createCompassLabelSprite('O', false),
  };
  linesGroup.add(labels.N, labels.L, labels.S, labels.O);

  // Solstice & active day/night reference arcs
  const makeArcLine = (colorHex, opacity) => {
    const geo = new THREE.BufferGeometry();
    const mat = registerSharedMaterial(
      new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity })
    );
    const line = new THREE.Line(geo, mat);
    linesGroup.add(line);
    return line;
  };

  const summerArc = makeArcLine(0xd68c45, 0.28);
  const winterArc = makeArcLine(0x5b7fa6, 0.28);
  const activeArc = makeArcLine(0xd97b1e, 0.92);
  const nightArc = makeArcLine(0x7c9ed4, 0.42);

  // Incidence ray vector
  const rayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 1, 0),
  ]);
  const rayMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0xe2973b, transparent: true, opacity: 0.45 })
  );
  const sunRay = new THREE.Line(rayGeo, rayMat);
  linesGroup.add(sunRay);

  // Draggable Sun assembly (core sphere + warm halo + generous invisible hit-sphere)
  const sunGroup = new THREE.Group();
  const sunOrbGeo = new THREE.SphereGeometry(0.24, 24, 18);
  const sunOrbMat = registerSharedMaterial(new THREE.MeshBasicMaterial({ color: 0xffc857 }));
  const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
  sunGroup.add(sunOrb);

  const sunHaloTex = createCelestialHaloTexture('rgba(255, 224, 140, 0.85)', 'rgba(255, 190, 92, 0.34)');
  const sunHaloMat = registerSharedMaterial(
    new THREE.SpriteMaterial({ map: sunHaloTex, transparent: true, opacity: 0.9, depthWrite: false })
  );
  const sunHalo = new THREE.Sprite(sunHaloMat);
  sunHalo.scale.setScalar(1.35);
  sunGroup.add(sunHalo);

  const hitSphereGeo = new THREE.SphereGeometry(0.68, 12, 10);
  const hitSphereMat = registerSharedMaterial(
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  const sunHitMesh = new THREE.Mesh(hitSphereGeo, hitSphereMat);
  sunHitMesh.userData.celestialBody = 'sun';
  sunGroup.add(sunHitMesh);
  orbsGroup.add(sunGroup);

  // Draggable Moon assembly (silvery sphere + cool lunar halo + generous invisible hit-sphere)
  const moonGroup = new THREE.Group();
  const moonOrbGeo = new THREE.SphereGeometry(0.20, 24, 18);
  const moonOrbMat = registerSharedMaterial(new THREE.MeshBasicMaterial({ color: 0xdce8fa }));
  const moonOrb = new THREE.Mesh(moonOrbGeo, moonOrbMat);
  moonGroup.add(moonOrb);

  const moonHaloTex = createCelestialHaloTexture('rgba(210, 228, 255, 0.82)', 'rgba(148, 182, 232, 0.32)');
  const moonHaloMat = registerSharedMaterial(
    new THREE.SpriteMaterial({ map: moonHaloTex, transparent: true, opacity: 0.85, depthWrite: false })
  );
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.scale.setScalar(1.25);
  moonGroup.add(moonHalo);

  const moonHitMesh = new THREE.Mesh(hitSphereGeo, hitSphereMat);
  moonHitMesh.userData.celestialBody = 'moon';
  moonGroup.add(moonHitMesh);
  orbsGroup.add(moonGroup);

  scene.add(root);

  let activeBody = 'sun';
  let currentArcRadius = 6.2;
  let currentGroundY = 0.03;
  let cachedTrajKey = '';
  let trajectorySamples = [];
  let cachedArcsKey = '';

  function buildDayCurvePoints(dateStr, arcRadius) {
    const pts = [];
    const dir = new THREE.Vector3();
    for (let h = 0; h <= 24.0; h += 0.2) {
      const pos = computeRealSolarPosition(
        solarState.lat,
        solarState.lon,
        dateStr,
        h % 24,
        solarState.cityKey
      );
      if (pos.elevationDeg >= 0) {
        solarAnglesToDirection(pos.azimuthDeg, pos.elevationDeg, solarState.northAngleDeg, dir);
        pts.push(dir.clone().multiplyScalar(arcRadius));
      }
    }
    return pts;
  }

  function buildNightCurvePoints(dateStr, arcRadius) {
    const pts = [];
    const dir = new THREE.Vector3();
    for (let h = 0; h <= 24.0; h += 0.2) {
      const pos = computeRealSolarPosition(
        solarState.lat,
        solarState.lon,
        dateStr,
        h % 24,
        solarState.cityKey
      );
      if (pos.elevationDeg <= 0) {
        const moonAz = (pos.azimuthDeg + 180) % 360;
        const moonEl = -pos.elevationDeg;
        solarAnglesToDirection(moonAz, moonEl, solarState.northAngleDeg, dir);
        pts.push(dir.clone().multiplyScalar(arcRadius));
      }
    }
    // Sort by azimuth progression along continuous arc (handles midnight wrap cleanly)
    if (pts.length > 2) {
      // Find largest jump (where sunset-to-sunrise wraps across 00:00) and rotate array so curve is unbroken
      let maxGap = 0;
      let splitIdx = 0;
      for (let i = 1; i < pts.length; i += 1) {
        const d = pts[i].distanceTo(pts[i - 1]);
        if (d > maxGap) {
          maxGap = d;
          splitIdx = i;
        }
      }
      if (maxGap > arcRadius * 0.65) {
        return [...pts.slice(splitIdx), ...pts.slice(0, splitIdx)];
      }
    }
    return pts;
  }

  function updateArcGeometry(lineObj, pts) {
    lineObj.geometry.dispose();
    if (pts.length < 2) {
      lineObj.visible = false;
      lineObj.geometry = new THREE.BufferGeometry();
      return;
    }
    lineObj.visible = true;
    lineObj.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }

  function ensureTrajectoryCache() {
    const key = `${solarState.dateStr}|${solarState.lat.toFixed(3)}|${solarState.lon.toFixed(3)}|${Math.round(solarState.northAngleDeg)}|${currentArcRadius.toFixed(2)}|${modelCenter.x.toFixed(2)},${modelCenter.z.toFixed(2)}`;
    if (key === cachedTrajKey && trajectorySamples.length > 0) return;
    cachedTrajKey = key;

    const sampleCount = 192; // 7.5-minute resolution across full 24h cycle
    const list = [];
    const dir = new THREE.Vector3();
    const origin = new THREE.Vector3(modelCenter.x, currentGroundY, modelCenter.z);

    for (let i = 0; i < sampleCount; i += 1) {
      const hour = (i / sampleCount) * 24;
      const pos = computeRealSolarPosition(
        solarState.lat,
        solarState.lon,
        solarState.dateStr,
        hour,
        solarState.cityKey
      );
      const isDay = pos.elevationDeg > 0;
      const sunWorld = solarAnglesToDirection(pos.azimuthDeg, pos.elevationDeg, solarState.northAngleDeg, dir)
        .multiplyScalar(currentArcRadius)
        .add(origin)
        .clone();

      const moonAz = (pos.azimuthDeg + 180) % 360;
      const moonEl = -pos.elevationDeg;
      const moonWorld = solarAnglesToDirection(moonAz, moonEl, solarState.northAngleDeg, dir)
        .multiplyScalar(currentArcRadius)
        .add(origin)
        .clone();

      list.push({
        hour,
        isDay,
        sunEl: pos.elevationDeg,
        activeWorld: isDay ? sunWorld : moonWorld,
        sunWorld,
        moonWorld,
      });
    }
    trajectorySamples = list;
  }

  function update(azimuthDeg, elevationDeg) {
    currentArcRadius = Math.max(modelRadius * 1.38, 6.2);
    currentGroundY = 0.03;
    root.position.set(modelCenter.x, currentGroundY, modelCenter.z);
    ensureTrajectoryCache();

    const showLines = solarMode === 'real' && solarState.showSolarArc;
    linesGroup.visible = showLines;

    if (showLines) {
      compassRing.scale.setScalar(currentArcRadius);
      ticksGroup.scale.setScalar(currentArcRadius);
      ticksGroup.rotation.y = -THREE.MathUtils.degToRad(solarState.northAngleDeg);

      const labelDist = currentArcRadius * 1.18;
      const northRad = THREE.MathUtils.degToRad(solarState.northAngleDeg);
      const placeLabel = (sprite, offsetRad) => {
        const a = northRad + offsetRad;
        sprite.position.set(Math.sin(a) * labelDist, 0.18, -Math.cos(a) * labelDist);
        const s = Math.max(0.55, currentArcRadius * 0.095);
        sprite.scale.set(s, s, 1);
      };
      placeLabel(labels.N, 0);
      placeLabel(labels.L, Math.PI / 2);
      placeLabel(labels.S, Math.PI);
      placeLabel(labels.O, (3 * Math.PI) / 2);

      const arcsKey = `${solarState.dateStr}|${solarState.lat.toFixed(3)}|${solarState.lon.toFixed(3)}|${Math.round(solarState.northAngleDeg)}|${currentArcRadius.toFixed(2)}`;
      if (arcsKey !== cachedArcsKey) {
        cachedArcsKey = arcsKey;
        const year = String(solarState.dateStr || '2026-03-21').slice(0, 4) || '2026';
        updateArcGeometry(summerArc, buildDayCurvePoints(`${year}-12-21`, currentArcRadius));
        updateArcGeometry(winterArc, buildDayCurvePoints(`${year}-06-21`, currentArcRadius));
        updateArcGeometry(activeArc, buildDayCurvePoints(solarState.dateStr, currentArcRadius));
        updateArcGeometry(nightArc, buildNightCurvePoints(solarState.dateStr, currentArcRadius));
      }
    }

    const orbScale = Math.max(0.85, currentArcRadius * 0.135);
    const isDay = elevationDeg > 0;
    activeBody = isDay ? 'sun' : 'moon';

    let activeVec;
    if (isDay) {
      activeVec = solarAnglesToDirection(azimuthDeg, Math.max(elevationDeg, 0.5), solarState.northAngleDeg).multiplyScalar(
        currentArcRadius
      );
      sunGroup.visible = true;
      sunGroup.position.copy(activeVec);
      sunGroup.scale.setScalar(orbScale);
      moonGroup.visible = false;
      rayMat.color.setHex(0xe2973b);
    } else {
      const moonAz = (azimuthDeg + 180) % 360;
      const moonEl = Math.max(-elevationDeg, 0.8);
      activeVec = solarAnglesToDirection(moonAz, moonEl, solarState.northAngleDeg).multiplyScalar(
        currentArcRadius
      );
      moonGroup.visible = true;
      moonGroup.position.copy(activeVec);
      moonGroup.scale.setScalar(orbScale);
      sunGroup.visible = false;
      rayMat.color.setHex(0x88aae0);
    }

    if (showLines) {
      sunRay.visible = true;
      const rayAttr = sunRay.geometry.attributes.position;
      rayAttr.setXYZ(0, 0, Math.max(0.05, modelCenter.y - currentGroundY), 0);
      rayAttr.setXYZ(1, activeVec.x, activeVec.y, activeVec.z);
      rayAttr.needsUpdate = true;
    } else {
      sunRay.visible = false;
    }
  }

  function getHitTargets() {
    return activeBody === 'sun' ? [sunHitMesh] : [moonHitMesh];
  }

  function setHoverState(hovered, dragging) {
    const scaleBoost = dragging ? 1.38 : hovered ? 1.22 : 1.0;
    sunHalo.scale.setScalar(1.35 * scaleBoost);
    moonHalo.scale.setScalar(1.25 * scaleBoost);
    sunHaloMat.opacity = dragging ? 1.0 : hovered ? 0.96 : 0.88;
    moonHaloMat.opacity = dragging ? 1.0 : hovered ? 0.94 : 0.84;
  }

  // Project a 3D camera ray smoothly onto the unbroken 24h 3D circle of the grabbed body (Sun or Moon)
  function projectRayToHour(ray, prevHour, draggedBody) {
    ensureTrajectoryCache();
    const n = trajectorySamples.length;
    if (n === 0) return prevHour;

    const normPrev = ((prevHour % 24) + 24) % 24;
    const pickPt = (s) => (draggedBody === 'moon' ? s.moonWorld : s.sunWorld);

    let bestIdx = 0;
    let bestScore = Infinity;

    for (let i = 0; i < n; i += 1) {
      const s = trajectorySamples[i];
      let diffH = Math.abs(s.hour - normPrev);
      if (diffH > 12) diffH = 24 - diffH;
      // Keep drag continuous along the 24h loop without teleporting across opposite halves
      if (diffH > 5.0) continue;

      const dSq = ray.distanceSqToPoint(pickPt(s));
      // Mild temporal continuity bias prevents jitter when front/back arc segments cross in screen space
      const score = dSq + diffH * diffH * 0.045;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    // Sub-sample linear interpolation between adjacent samples for silky 60fps time scrubbing
    const prevIdx = (bestIdx - 1 + n) % n;
    const nextIdx = (bestIdx + 1) % n;
    const sCurr = trajectorySamples[bestIdx];
    const sPrev = trajectorySamples[prevIdx];
    const sNext = trajectorySamples[nextIdx];

    const pCurr = pickPt(sCurr);
    const dPrev = ray.distanceSqToPoint(pickPt(sPrev));
    const dNext = ray.distanceSqToPoint(pickPt(sNext));
    const stepH = 24 / n;

    let refinedHour = sCurr.hour;
    if (dPrev < dNext) {
      const seg = pickPt(sPrev).clone().sub(pCurr);
      const segLenSq = seg.lengthSq();
      if (segLenSq > 1e-6) {
        const closestOnRay = new THREE.Vector3();
        ray.closestPointToPoint(pCurr, closestOnRay);
        const t = THREE.MathUtils.clamp(closestOnRay.sub(pCurr).dot(seg) / segLenSq, 0, 1);
        refinedHour = (sCurr.hour - t * stepH + 24) % 24;
      }
    } else {
      const seg = pickPt(sNext).clone().sub(pCurr);
      const segLenSq = seg.lengthSq();
      if (segLenSq > 1e-6) {
        const closestOnRay = new THREE.Vector3();
        ray.closestPointToPoint(pCurr, closestOnRay);
        const t = THREE.MathUtils.clamp(closestOnRay.sub(pCurr).dot(seg) / segLenSq, 0, 1);
        refinedHour = (sCurr.hour + t * stepH) % 24;
      }
    }

    return refinedHour;
  }

  return {
    root,
    update,
    getHitTargets,
    setHoverState,
    projectRayToHour,
    getActiveBody: () => activeBody,
  };
}

const solarArcHelper = createSolarArcHelper();

// ============================================================================
// OrbitControls & Loaders
// ============================================================================

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.rotateSpeed = 0.72;
controls.zoomSpeed = 0.88;
controls.panSpeed = 0.72;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minPolarAngle = 0.05;
controls.target.set(0, 1.5, 0);
setSceneContext({ controls });

const cameraViewManager = createCameraViewManager({
  camera,
  controls,
  defaultFov: DEFAULT_CAMERA_FOV,
  onActiveViewChange: (viewId) => {
    setActiveViewButton(viewId);
    syncDevViewsActiveHighlight(viewId);
  },
  onApplySolarHour: (hour) => {
    setTimePlaying(false);
    updateTimeOfDay(hour);
  },
});

controls.addEventListener('start', () => {
  cameraViewManager.cancelAnimation();
  cameraViewManager.setActiveViewId(null);
});

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

// ============================================================================
// Formatting Helpers
// ============================================================================

function formatDisplayName(filename) {
  const baseName = String(filename || '').replace(/\\/g, '/').split('/').pop() || '';
  const withoutExt = baseName.replace(/\.(glb|gltf)$/i, '');
  const cleaned = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return baseName || String(filename || '');
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function formatIndex(index) {
  return String(index + 1).padStart(2, '0');
}

function formatHour(hourFloat) {
  const h = Math.floor(hourFloat);
  const m = Math.round((hourFloat - h) * 60);
  const finalH = m === 60 ? h + 1 : h;
  const finalM = m === 60 ? 0 : m;
  return `${String(finalH).padStart(2, '0')}:${String(finalM).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatCompactCount(num) {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

function encodeRelativePath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildModelUrl(project) {
  if (project.url) return project.url;
  const rawFile = String(project.file || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (rawFile.includes('/')) {
    return encodeRelativePath(rawFile);
  }
  if (project.folder) {
    return encodeRelativePath(`${MODELS_FOLDER}/${project.folder}/${project.arquivo || rawFile}`);
  }
  return encodeRelativePath(`${MODELS_FOLDER}/${rawFile}`);
}

// ============================================================================
// Semantic Material & Prefix System (SketchUp -> Three.js)
// ============================================================================

function getAncestorNames(node, stopAt) {
  const names = [];
  let curr = node;
  while (curr && curr !== stopAt) {
    if (curr.name) names.push(curr.name);
    curr = curr.parent;
  }
  return names;
}

function matchesMaterialTag(matName, tag) {
  if (!matName) return false;
  const upper = matName.trim().toUpperCase();
  return upper === tag || upper.startsWith(`${tag}_`) || upper.startsWith(`${tag}.`) || upper.startsWith(`${tag} `);
}

function hasObjectPrefix(ancestorNames, prefix) {
  return ancestorNames.some((n) => n.trim().toUpperCase().startsWith(prefix));
}

function detectSemanticTag(node, stopAt) {
  const materials = Array.isArray(node.material) ? node.material : [node.material];
  const matNames = materials.map((m) => m?.name || '').filter(Boolean);
  const ancestorNames = getAncestorNames(node, stopAt);

  // Material tags checked in specificity order (more specific tags before base prefixes)
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CORTE_SOLO'))) return 'MAT_CORTE_SOLO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_AGUA'))) return 'MAT_AGUA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_ASFALTO'))) return 'MAT_ASFALTO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CALCADA'))) return 'MAT_CALCADA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_CAMINHO'))) return 'MAT_CAMINHO';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_GRAMA_PARQUE'))) return 'MAT_GRAMA_PARQUE';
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
    matNames.some((n) => matchesMaterialTag(n, 'MAT_LUZ_QUENTE') || n.trim().toUpperCase().startsWith('LUZ_QUENTE_')) ||
    ancestorNames.some((n) => matchesMaterialTag(n, 'MAT_LUZ_QUENTE') || n.trim().toUpperCase().startsWith('LUZ_QUENTE_'))
  ) {
    return 'MAT_LUZ_QUENTE';
  }
  if (
    matNames.some((n) => matchesMaterialTag(n, 'MAT_LUZ_FRIA') || n.trim().toUpperCase().startsWith('LUZ_FRIA_') || n.trim().toUpperCase().startsWith('LUZ_')) ||
    ancestorNames.some((n) => matchesMaterialTag(n, 'MAT_LUZ_FRIA') || n.trim().toUpperCase().startsWith('LUZ_FRIA_'))
  ) {
    return 'MAT_LUZ_FRIA';
  }
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_FUMACA'))) return 'MAT_FUMACA';
  if (matNames.some((n) => matchesMaterialTag(n, 'MAT_ESCALA_HUMANA'))) return 'MAT_ESCALA_HUMANA';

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

// Inject GPU world-space wind animation into a MeshStandardMaterial
function attachWindShader(material, options = {}) {
  const {
    amplitude = 0.04,
    heightRef = 0.16,
    minWorldY = 0,
    worldSpan = 1,
    mode = 'grass', // 'grass' (local Y) or 'canopy' (world Y)
  } = options;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.uniforms.uWindAmplitude = { value: amplitude };
    shader.uniforms.uWindHeightRef = { value: heightRef };
    shader.uniforms.uCanopyMinY = { value: minWorldY };
    shader.uniforms.uCanopySpan = { value: Math.max(worldSpan, 0.1) };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWindAmplitude;
      uniform float uWindHeightRef;
      uniform float uCanopyMinY;
      uniform float uCanopySpan;`
    );

    if (mode === 'grass') {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 worldPosWind = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          worldPosWind = instanceMatrix * worldPosWind;
        #endif
        worldPosWind = modelMatrix * worldPosWind;
        float bendFactor = pow( clamp( position.y / max( uWindHeightRef, 0.01 ), 0.0, 1.0 ), 1.65 );
        float phase = worldPosWind.x * 1.4 + worldPosWind.z * 1.05;
        float gust = sin( uTime * (1.7 + uWindStrength * 1.0) + phase )
                   + 0.35 * sin( uTime * 3.1 + phase * 2.1 );
        worldPosWind.x += gust * bendFactor * uWindAmplitude * uWindStrength;
        worldPosWind.z += cos( uTime * (1.35 + uWindStrength * 0.85) + phase * 1.15 ) * bendFactor * uWindAmplitude * 0.55 * uWindStrength;
        vec4 mvPosition = viewMatrix * worldPosWind;
        gl_Position = projectionMatrix * mvPosition;`
      );
    } else {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 worldPosWind = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          worldPosWind = instanceMatrix * worldPosWind;
        #endif
        worldPosWind = modelMatrix * worldPosWind;
        float hWeight = clamp( (worldPosWind.y - uCanopyMinY) / uCanopySpan, 0.18, 1.0 );
        float phase = worldPosWind.x * 0.9 + worldPosWind.z * 0.75 + worldPosWind.y * 0.45;
        float sway = sin( uTime * (1.25 + uWindStrength * 0.75) + phase )
                   + 0.28 * sin( uTime * 2.9 + worldPosWind.x * 3.2 + worldPosWind.z * 2.7 );
        worldPosWind.x += sway * hWeight * uWindAmplitude * uWindStrength;
        worldPosWind.z += cos( uTime * (1.05 + uWindStrength * 0.6) + phase * 1.2 ) * hWeight * uWindAmplitude * 0.65 * uWindStrength;
        vec4 mvPosition = viewMatrix * worldPosWind;
        gl_Position = projectionMatrix * mvPosition;`
      );
    }
  };
  material.customProgramCacheKey = () => `wind-${mode}-${amplitude.toFixed(3)}`;
  material.needsUpdate = true;
}

// Self-contained GLSL fragment helpers for world-space triplanar sampling, FBM noise & derivative bump relief
const GLSL_TRIPLANAR_HELPERS = `
float hash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

float valueNoise2D( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = hash21( i );
  float b = hash21( i + vec2( 1.0, 0.0 ) );
  float c = hash21( i + vec2( 0.0, 1.0 ) );
  float d = hash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}

float fbm2D( vec2 p ) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2( 0.8, 0.6, -0.6, 0.8 );
  for ( int i = 0; i < 4; i ++ ) {
    v += a * valueNoise2D( p );
    p = rot * p * 2.04 + vec2( 17.1, 31.7 );
    a *= 0.5;
  }
  return v;
}

vec3 sampleTriplanarRGB( sampler2D tex, vec3 wPos, vec3 wNorm, float scale ) {
  vec3 blend = pow( abs( normalize( wNorm ) ), vec3( 4.0 ) );
  blend /= max( blend.x + blend.y + blend.z, 0.0001 );
  vec3 cx = texture2D( tex, wPos.zy * scale ).rgb;
  vec3 cy = texture2D( tex, wPos.xz * scale ).rgb;
  vec3 cz = texture2D( tex, wPos.xy * scale ).rgb;
  return cx * blend.x + cy * blend.y + cz * blend.z;
}

float sampleTriplanarR( sampler2D tex, vec3 wPos, vec3 wNorm, float scale ) {
  vec3 blend = pow( abs( normalize( wNorm ) ), vec3( 4.0 ) );
  blend /= max( blend.x + blend.y + blend.z, 0.0001 );
  float cx = texture2D( tex, wPos.zy * scale ).r;
  float cy = texture2D( tex, wPos.xz * scale ).r;
  float cz = texture2D( tex, wPos.xy * scale ).r;
  return cx * blend.x + cy * blend.y + cz * blend.z;
}

vec3 applyTriplanarBump( vec3 viewPos, vec3 viewNorm, float h, float bumpAmt ) {
  vec3 dPosX = dFdx( viewPos );
  vec3 dPosY = dFdy( viewPos );
  float dHx = dFdx( h );
  float dHy = dFdy( h );
  vec3 r1 = cross( dPosY, viewNorm );
  vec3 r2 = cross( viewNorm, dPosX );
  float det = dot( dPosX, r1 );
  float signDet = det < 0.0 ? -1.0 : 1.0;
  vec3 surfGrad = signDet * ( dHx * r1 + dHy * r2 );
  return normalize( abs( det ) * viewNorm - surfGrad * bumpAmt );
}
`;

// Build 128x128 spatial hydrology & grass-transition maps
function buildSiteHydrologyData(terrainMeshes, waterMeshes, rockMeshes, grassMeshes, siteBox) {
  const size = 128;
  const total = size * size;
  const minX = siteBox.min.x;
  const maxX = siteBox.max.x;
  const minZ = siteBox.min.z;
  const maxZ = siteBox.max.z;
  const minY = siteBox.min.y;
  const spanX = Math.max(maxX - minX, 0.1);
  const spanZ = Math.max(maxZ - minZ, 0.1);
  const spanY = Math.max(siteBox.max.y - siteBox.min.y, 0.25);

  const terrainGrid = new Float32Array(total).fill(-9999);
  const waterYGrid = new Float32Array(total).fill(-9999);
  const waterMask = new Uint8Array(total);
  const grassMask = new Uint8Array(total);
  const grassBlend = new Float32Array(total);
  const grassProx = new Float32Array(total);
  const rockProx = new Float32Array(total);
  const cascadeProx = new Float32Array(total);
  const shoreProx = new Float32Array(total);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();

  const worldToGridX = (wx) => ((wx - minX) / spanX) * (size - 1);
  const worldToGridZ = (wz) => ((wz - minZ) / spanZ) * (size - 1);

  const rasterizeMesh = (mesh, onPixel) => {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) return;
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      faceN.crossVectors(e1, e2);
      const areaLen = faceN.length();
      if (areaLen < 1e-8) continue;
      faceN.divideScalar(areaLen);

      const gxA = worldToGridX(vA.x);
      const gzA = worldToGridZ(vA.z);
      const gxB = worldToGridX(vB.x);
      const gzB = worldToGridZ(vB.z);
      const gxC = worldToGridX(vC.x);
      const gzC = worldToGridZ(vC.z);

      const minGX = Math.max(0, Math.floor(Math.min(gxA, gxB, gxC)));
      const maxGX = Math.min(size - 1, Math.ceil(Math.max(gxA, gxB, gxC)));
      const minGZ = Math.max(0, Math.floor(Math.min(gzA, gzB, gzC)));
      const maxGZ = Math.min(size - 1, Math.ceil(Math.max(gzA, gzB, gzC)));

      const denom = (gzB - gzC) * (gxA - gxC) + (gxC - gxB) * (gzA - gzC);
      if (Math.abs(denom) < 1e-6) {
        // Near-vertical triangle (e.g., waterfall drop or cliff edge): stamp endpoints & midpoint
        const samples = [
          [gxA, gzA, vA.y, vA.x, vA.z],
          [gxB, gzB, vB.y, vB.x, vB.z],
          [gxC, gzC, vC.y, vC.x, vC.z],
          [(gxA + gxB + gxC) / 3, (gzA + gzB + gzC) / 3, (vA.y + vB.y + vC.y) / 3, (vA.x + vB.x + vC.x) / 3, (vA.z + vB.z + vC.z) / 3],
        ];
        for (const [sx, sz, sy, wx, wz] of samples) {
          const ix = THREE.MathUtils.clamp(Math.round(sx), 0, size - 1);
          const iz = THREE.MathUtils.clamp(Math.round(sz), 0, size - 1);
          onPixel(iz * size + ix, sy, faceN.y, wx, wz);
        }
        continue;
      }

      for (let gz = minGZ; gz <= maxGZ; gz += 1) {
        for (let gx = minGX; gx <= maxGX; gx += 1) {
          const px = gx + 0.5;
          const pz = gz + 0.5;
          const w0 = ((gzB - gzC) * (px - gxC) + (gxC - gxB) * (pz - gzC)) / denom;
          const w1 = ((gzC - gzA) * (px - gxC) + (gxA - gxC) * (pz - gzC)) / denom;
          const w2 = 1 - w0 - w1;
          if (w0 >= -0.08 && w1 >= -0.08 && w2 >= -0.08) {
            const wy = w0 * vA.y + w1 * vB.y + w2 * vC.y;
            const wx = w0 * vA.x + w1 * vB.x + w2 * vC.x;
            const wz = w0 * vA.z + w1 * vB.z + w2 * vC.z;
            onPixel(gz * size + gx, wy, faceN.y, wx, wz);
          }
        }
      }
    }
  };

  // 1. Rasterize terrain & grass top elevations
  for (const tMesh of terrainMeshes) {
    rasterizeMesh(tMesh, (idx, wy) => {
      if (wy > terrainGrid[idx]) terrainGrid[idx] = wy;
    });
  }

  for (const gMesh of grassMeshes) {
    rasterizeMesh(gMesh, (idx, wy) => {
      grassMask[idx] = 1;
      grassBlend[idx] = 1.0;
      grassProx[idx] = 1.0;
      if (wy > terrainGrid[idx]) terrainGrid[idx] = wy;
    });
  }

  // Dilate grass proximity outward onto adjacent MAT_TERRENO (6 texels ~0.48 world units)
  const grassDilateSteps = 6;
  for (let step = 0; step < grassDilateSteps; step += 1) {
    const prevG = grassProx.slice();
    const falloff = 1 - (step + 1) / (grassDilateSteps + 1);
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (prevG[idx] > 0) continue;
        let hasNbr = false;
        for (let dz = -1; dz <= 1 && !hasNbr; dz += 1) {
          for (let dx = -1; dx <= 1 && !hasNbr; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            if (prevG[nz * size + nx] > 0) hasNbr = true;
          }
        }
        if (hasNbr) grassProx[idx] = Math.max(grassProx[idx], falloff);
      }
    }
  }

  // Fill any tiny unrasterized holes in terrainGrid via local neighbor average
  for (let pass = 0; pass < 3; pass += 1) {
    const copy = terrainGrid.slice();
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (copy[idx] > -9000) continue;
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            const val = copy[nz * size + nx];
            if (val > -9000) {
              sum += val;
              cnt += 1;
            }
          }
        }
        if (cnt > 0) terrainGrid[idx] = sum / cnt;
      }
    }
  }

  // 2. Rasterize MAT_AGUA elevation, waterfall steps, and estimate dominant downhill flow direction
  const cutEps = 0.06;
  let flowAccumX = 0;
  let flowAccumZ = 0;
  let highSumX = 0;
  let highSumZ = 0;
  let highWeight = 0;
  let lowSumX = 0;
  let lowSumZ = 0;
  let lowWeight = 0;

  let waterMinY = Infinity;
  let waterMaxY = -Infinity;
  for (const wMesh of waterMeshes) {
    const wb = new THREE.Box3().setFromObject(wMesh);
    if (!wb.isEmpty()) {
      waterMinY = Math.min(waterMinY, wb.min.y);
      waterMaxY = Math.max(waterMaxY, wb.max.y);
    }
  }
  const waterMidY = Number.isFinite(waterMinY) ? (waterMinY + waterMaxY) * 0.5 : 0;

  for (const wMesh of waterMeshes) {
    rasterizeMesh(wMesh, (idx, wy, normY, wx, wz) => {
      waterMask[idx] = 1;
      if (wy > waterYGrid[idx]) waterYGrid[idx] = wy;

      if (wy >= waterMidY) {
        const w = wy - waterMidY + 0.01;
        highSumX += wx * w;
        highSumZ += wz * w;
        highWeight += w;
      } else {
        const w = waterMidY - wy + 0.01;
        lowSumX += wx * w;
        lowSumZ += wz * w;
        lowWeight += w;
      }

      const isOuterCut =
        wx <= minX + cutEps ||
        wx >= maxX - cutEps ||
        wz <= minZ + cutEps ||
        wz >= maxZ - cutEps;
      if (!isOuterCut && Math.abs(normY) < 0.72) {
        cascadeProx[idx] = 1.0;
      }
    });
  }

  if (highWeight > 0 && lowWeight > 0) {
    flowAccumX = lowSumX / lowWeight - highSumX / highWeight;
    flowAccumZ = lowSumZ / lowWeight - highSumZ / highWeight;
  }
  const flowLen = Math.hypot(flowAccumX, flowAccumZ);
  const flowDir = flowLen > 0.08
    ? new THREE.Vector2(flowAccumX / flowLen, flowAccumZ / flowLen)
    : new THREE.Vector2(0.72, 0.69);

  // 3. Dilate local water surface height outward onto adjacent banks (7 texels)
  const dilatedWaterY = waterYGrid.slice();
  const waterProx = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    if (waterMask[i]) waterProx[i] = 1.0;
  }

  const dilateSteps = 7;
  for (let step = 0; step < dilateSteps; step += 1) {
    const prevY = dilatedWaterY.slice();
    const prevP = waterProx.slice();
    const falloff = 1 - (step + 1) / (dilateSteps + 1);
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        if (prevP[idx] > 0) continue;
        let maxY = -9999;
        let maxP = 0;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
            const nIdx = nz * size + nx;
            if (prevP[nIdx] > maxP) {
              maxP = prevP[nIdx];
              maxY = prevY[nIdx];
            }
          }
        }
        if (maxP > 0) {
          dilatedWaterY[idx] = maxY;
          waterProx[idx] = Math.max(waterProx[idx], falloff);
        }
      }
    }
  }

  // 4. Detect shoreline cells (water cells bordering dry terrain or shallow bed)
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = z * size + x;
      if (!waterMask[idx]) continue;
      let touchesDry = false;
      for (let dz = -1; dz <= 1 && !touchesDry; dz += 1) {
        for (let dx = -1; dx <= 1 && !touchesDry; dx += 1) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
          const nIdx = nz * size + nx;
          if (!waterMask[nIdx] && terrainGrid[nIdx] > -9000) {
            touchesDry = true;
          }
        }
      }
      const depth = terrainGrid[idx] > -9000 ? waterYGrid[idx] - terrainGrid[idx] : 1.0;
      if (touchesDry || depth < 0.08) {
        shoreProx[idx] = 1.0;
      }
    }
  }

  // 5. Rasterize rock intersections with water elevation for rock-collision foam
  for (const rMesh of rockMeshes) {
    rasterizeMesh(rMesh, (idx, wy) => {
      if (waterProx[idx] > 0.25) {
        const localW = dilatedWaterY[idx];
        if (localW > -9000 && wy >= localW - 0.35 && wy <= localW + 0.55) {
          rockProx[idx] = 1.0;
        }
      }
    });
  }

  // Soft blur helper for organic feathered foam collars & splash zones
  const blurField = (field, passes, boost = 1.0) => {
    const tmp = new Float32Array(total);
    for (let p = 0; p < passes; p += 1) {
      for (let z = 0; z < size; z += 1) {
        for (let x = 0; x < size; x += 1) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -1; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = x + dx;
              const nz = z + dz;
              if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
              sum += field[nz * size + nx];
              cnt += 1;
            }
          }
          tmp[z * size + x] = Math.min(1, (sum / cnt) * boost);
        }
      }
      field.set(tmp);
    }
  };

  blurField(rockProx, 4, 1.28);
  blurField(cascadeProx, 5, 1.32);
  blurField(shoreProx, 3, 1.18);
  // Symmetric diffusion blur of grassBlend (0=MAT_TERRENO -> 0.5 on seam -> 1=MAT_GRAMA)
  if (grassMeshes.length > 0 && terrainMeshes.length > 0) {
    blurField(grassBlend, 9, 1.0);
  }

  // Pack RGBA DataTextures
  const envData = new Uint8Array(total * 4);
  const levelData = new Uint8Array(total * 4);

  for (let i = 0; i < total; i += 1) {
    const tNormY = terrainGrid[i] > -9000
      ? THREE.MathUtils.clamp((terrainGrid[i] - minY) / spanY, 0, 1)
      : 0;
    const wNormY = dilatedWaterY[i] > -9000
      ? THREE.MathUtils.clamp((dilatedWaterY[i] - minY) / spanY, 0, 1)
      : 0;

    const p = i * 4;
    envData[p] = Math.round(tNormY * 255);
    envData[p + 1] = Math.round(THREE.MathUtils.clamp(rockProx[i], 0, 1) * 255);
    envData[p + 2] = Math.round(THREE.MathUtils.clamp(cascadeProx[i], 0, 1) * 255);
    envData[p + 3] = Math.round(THREE.MathUtils.clamp(shoreProx[i], 0, 1) * 255);

    levelData[p] = Math.round(wNormY * 255);
    levelData[p + 1] = Math.round(THREE.MathUtils.clamp(waterProx[i], 0, 1) * 255);
    levelData[p + 2] = Math.round(THREE.MathUtils.clamp(cascadeProx[i], 0, 1) * 255);
    levelData[p + 3] = Math.round(THREE.MathUtils.clamp(grassBlend[i], 0, 1) * 255);
  }

  const waterEnvTexture = new THREE.DataTexture(envData, size, size, THREE.RGBAFormat);
  waterEnvTexture.minFilter = THREE.LinearFilter;
  waterEnvTexture.magFilter = THREE.LinearFilter;
  waterEnvTexture.wrapS = THREE.ClampToEdgeWrapping;
  waterEnvTexture.wrapT = THREE.ClampToEdgeWrapping;
  waterEnvTexture.needsUpdate = true;

  const waterLevelTexture = new THREE.DataTexture(levelData, size, size, THREE.RGBAFormat);
  waterLevelTexture.minFilter = THREE.LinearFilter;
  waterLevelTexture.magFilter = THREE.LinearFilter;
  waterLevelTexture.wrapS = THREE.ClampToEdgeWrapping;
  waterLevelTexture.wrapT = THREE.ClampToEdgeWrapping;
  waterLevelTexture.needsUpdate = true;

  activeDynamicState.disposableTextures.push(waterEnvTexture, waterLevelTexture);

  function sampleBilinear(field, wx, wz) {
    const fx = THREE.MathUtils.clamp(worldToGridX(wx), 0, size - 1.001);
    const fz = THREE.MathUtils.clamp(worldToGridZ(wz), 0, size - 1.001);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(x0 + 1, size - 1);
    const z1 = Math.min(z0 + 1, size - 1);
    const tx = fx - x0;
    const tz = fz - z0;
    const v00 = field[z0 * size + x0];
    const v10 = field[z0 * size + x1];
    const v01 = field[z1 * size + x0];
    const v11 = field[z1 * size + x1];
    return (v00 * (1 - tx) + v10 * tx) * (1 - tz) + (v01 * (1 - tx) + v11 * tx) * tz;
  }

  function sampleWaterLevelAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const idx = gz * size + gx;
    return {
      waterY: dilatedWaterY[idx],
      proximity: waterProx[idx],
      hasLocalWater: dilatedWaterY[idx] > -9000 && waterProx[idx] > 0.12,
    };
  }

  function sampleGrassProximityAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const idx = gz * size + gx;
    return {
      inGrass: grassMask[idx] === 1,
      proximity: grassProx[idx],
      blend: sampleBilinear(grassBlend, wx, wz),
    };
  }

  function sampleTerrainTopYAt(wx, wz) {
    const gx = THREE.MathUtils.clamp(Math.round(worldToGridX(wx)), 0, size - 1);
    const gz = THREE.MathUtils.clamp(Math.round(worldToGridZ(wz)), 0, size - 1);
    const val = terrainGrid[gz * size + gx];
    return val > -9000 ? val : null;
  }

  return {
    hasWater: waterMeshes.length > 0,
    hasGrassTerrainTransition: grassMeshes.length > 0 && terrainMeshes.length > 0,
    waterMaxY: Number.isFinite(waterMaxY) ? waterMaxY : -999,
    waterMinY: Number.isFinite(waterMinY) ? waterMinY : -999,
    bounds: new THREE.Vector4(minX, minZ, spanX, spanZ),
    minY,
    spanY,
    flowDir,
    waterEnvTexture,
    waterLevelTexture,
    sampleWaterLevelAt,
    sampleGrassProximityAt,
    sampleTerrainTopYAt,
  };
}

// Split a potentially merged SketchUp mesh into individual spatially connected world components
function extractMeshConnectedComponentsWorld(mesh, weldScale = 50) {
  const geom = mesh?.geometry;
  const posAttr = geom?.attributes?.position;
  if (!posAttr || posAttr.count < 3) return [];

  mesh.updateMatrixWorld(true);
  const vCount = posAttr.count;
  const worldCoords = new Float32Array(vCount * 3);
  const v = new THREE.Vector3();

  // Map welded spatial vertex keys to compact Union-Find node indices
  const weldMap = new Map();
  const vertToNode = new Int32Array(vCount);
  let nodeCount = 0;

  for (let i = 0; i < vCount; i += 1) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
    worldCoords[i * 3] = v.x;
    worldCoords[i * 3 + 1] = v.y;
    worldCoords[i * 3 + 2] = v.z;

    const key = `${Math.round(v.x * weldScale)},${Math.round(v.y * weldScale)},${Math.round(v.z * weldScale)}`;
    let nid = weldMap.get(key);
    if (nid === undefined) {
      nid = nodeCount;
      nodeCount += 1;
      weldMap.set(key, nid);
    }
    vertToNode[i] = nid;
  }

  const parent = new Int32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) parent[i] = i;

  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (parent[c] !== r) {
      const next = parent[c];
      parent[c] = r;
      c = next;
    }
    return r;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const indexAttr = geom.index;
  if (indexAttr) {
    const arr = indexAttr.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const n0 = vertToNode[arr[i]];
      const n1 = vertToNode[arr[i + 1]];
      const n2 = vertToNode[arr[i + 2]];
      unite(n0, n1);
      unite(n1, n2);
    }
  } else {
    for (let i = 0; i + 2 < vCount; i += 3) {
      const n0 = vertToNode[i];
      const n1 = vertToNode[i + 1];
      const n2 = vertToNode[i + 2];
      unite(n0, n1);
      unite(n1, n2);
    }
  }

  const groups = new Map();
  for (let i = 0; i < vCount; i += 1) {
    const root = find(vertToNode[i]);
    let g = groups.get(root);
    if (!g) {
      g = {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        verts: [],
      };
      groups.set(root, g);
    }
    const wx = worldCoords[i * 3];
    const wy = worldCoords[i * 3 + 1];
    const wz = worldCoords[i * 3 + 2];
    if (wx < g.minX) g.minX = wx;
    if (wx > g.maxX) g.maxX = wx;
    if (wy < g.minY) g.minY = wy;
    if (wy > g.maxY) g.maxY = wy;
    if (wz < g.minZ) g.minZ = wz;
    if (wz > g.maxZ) g.maxZ = wz;
    g.verts.push(wx, wy, wz);
  }

  const components = [];
  for (const g of groups.values()) {
    const height = g.maxY - g.minY;
    const spanX = g.maxX - g.minX;
    const spanZ = g.maxZ - g.minZ;
    if (g.verts.length < 9 || height < 0.04) continue;

    // Extract accurate ground-contact center & base radius from bottom ~14% of trunk vertices
    const bottomBandY = g.minY + Math.max(0.06, height * 0.14);
    let bSumX = 0;
    let bSumZ = 0;
    let bCount = 0;
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinZ = Infinity;
    let bMaxZ = -Infinity;

    for (let k = 0; k < g.verts.length; k += 3) {
      const vx = g.verts[k];
      const vy = g.verts[k + 1];
      const vz = g.verts[k + 2];
      if (vy <= bottomBandY) {
        bSumX += vx;
        bSumZ += vz;
        bCount += 1;
        if (vx < bMinX) bMinX = vx;
        if (vx > bMaxX) bMaxX = vx;
        if (vz < bMinZ) bMinZ = vz;
        if (vz > bMaxZ) bMaxZ = vz;
      }
    }

    const fullCenterX = (g.minX + g.maxX) * 0.5;
    const fullCenterZ = (g.minZ + g.maxZ) * 0.5;
    const fullRadius = Math.max(spanX, spanZ) * 0.5;
    const baseX = bCount >= 2 ? bSumX / bCount : fullCenterX;
    const baseZ = bCount >= 2 ? bSumZ / bCount : fullCenterZ;
    const bottomRadius =
      bCount >= 2 ? Math.max(bMaxX - bMinX, bMaxZ - bMinZ) * 0.5 : fullRadius;

    components.push({
      x: baseX,
      z: baseZ,
      fullCenterX,
      fullCenterZ,
      minY: g.minY,
      maxY: g.maxY,
      height,
      trunkRadius: Math.max(bottomRadius, 0.025),
      fullRadius: Math.max(fullRadius, 0.03),
    });
  }

  return components;
}

// Automatically detect individual tree trunk bases (MAT_TRONCO, MAT_TRONCO_CLARO / TRONCO_CLARO_)
// and build a lightweight RGBA Float DataTexture (x, z, radius, intensity) + CPU spatial sampler
// for seamless organic understory soil patches & grass thinning on MAT_GRAMA.
function extractTreeBaseSoilData(trunkPreMeshes, canopyPreMeshes, siteBox) {
  if (!trunkPreMeshes || trunkPreMeshes.length === 0) {
    return {
      hasTrees: false,
      count: 0,
      legibleCount: 0,
      subtleCount: 0,
      texWidth: 1,
      texture: emptyTreeBaseTexture,
      bases: [],
      sampleAt: () => null,
    };
  }

  const rawTrunks = [];
  for (const mesh of trunkPreMeshes) {
    const comps = extractMeshConnectedComponentsWorld(mesh, 50);
    for (const c of comps) {
      rawTrunks.push(c);
    }
  }

  if (rawTrunks.length === 0) {
    return {
      hasTrees: false,
      count: 0,
      legibleCount: 0,
      subtleCount: 0,
      texWidth: 1,
      texture: emptyTreeBaseTexture,
      bases: [],
      sampleAt: () => null,
    };
  }

  // Deduplicate closely overlapping sub-meshes belonging to the same trunk base
  const mergedTrunks = [];
  for (const t of rawTrunks) {
    let merged = false;
    for (const m of mergedTrunks) {
      const dist = Math.hypot(m.x - t.x, m.z - t.z);
      if (dist < Math.max(0.11, Math.min(m.trunkRadius, t.trunkRadius) * 1.4)) {
        const w1 = m.trunkRadius + 0.05;
        const w2 = t.trunkRadius + 0.05;
        m.x = (m.x * w1 + t.x * w2) / (w1 + w2);
        m.z = (m.z * w1 + t.z * w2) / (w1 + w2);
        m.minY = Math.min(m.minY, t.minY);
        m.maxY = Math.max(m.maxY, t.maxY);
        m.height = m.maxY - m.minY;
        m.trunkRadius = Math.max(m.trunkRadius, t.trunkRadius);
        m.fullRadius = Math.max(m.fullRadius, t.fullRadius);
        merged = true;
        break;
      }
    }
    if (!merged) mergedTrunks.push({ ...t });
  }

  // Extract canopy footprints (supporting both individual and merged canopy meshes) to inform organic soil spread
  const canopies = [];
  if (canopyPreMeshes && canopyPreMeshes.length > 0) {
    for (const cMesh of canopyPreMeshes) {
      const comps = extractMeshConnectedComponentsWorld(cMesh, 25);
      for (const c of comps) {
        canopies.push({
          x: c.fullCenterX,
          z: c.fullCenterZ,
          maxY: c.maxY,
          radius: c.fullRadius,
        });
      }
    }
  }

  const siteSize = siteBox && !siteBox.isEmpty() ? siteBox.getSize(new THREE.Vector3()) : new THREE.Vector3(10, 4, 10);
  const siteSpan = Math.max(siteSize.x, siteSize.z, 1.0);

  // Rank trunk sizes so larger/thicker trunks are naturally prioritized in the ~70% legible soil group
  const sizeMetrics = mergedTrunks.map((t) => t.trunkRadius * 0.68 + t.height * 0.32);
  let minMetric = Infinity;
  let maxMetric = -Infinity;
  for (const sm of sizeMetrics) {
    if (sm < minMetric) minMetric = sm;
    if (sm > maxMetric) maxMetric = sm;
  }
  const metricSpan = Math.max(maxMetric - minMetric, 1e-4);

  const bases = [];
  let legibleCount = 0;
  let subtleCount = 0;

  for (let i = 0; i < mergedTrunks.length; i += 1) {
    const t = mergedTrunks[i];
    const sizeRank = mergedTrunks.length > 1 ? (sizeMetrics[i] - minMetric) / metricSpan : 0.72;

    // Match nearest overhanging canopy if present
    let bestCanopy = null;
    let bestCanopyDist = Infinity;
    for (const c of canopies) {
      if (c.maxY <= t.minY + 0.12) continue;
      const d = Math.hypot(c.x - t.x, c.z - t.z);
      const maxMatchDist = Math.max(0.32, c.radius * 1.15);
      if (d < maxMatchDist && d < bestCanopyDist) {
        bestCanopyDist = d;
        bestCanopy = c;
      }
    }

    // Deterministic position hash (reproducible per tree across reloads)
    const qx = Math.round(t.x * 40) * 0.37;
    const qz = Math.round(t.z * 40) * 0.37;
    const h1 = hash21JS(qx + 17.3, qz - 11.9);
    const h2 = hash21JS(qx * 1.91 - 5.4, qz * 1.91 + 23.1);

    // ~70% legible patches prioritizing thicker/larger trunks; ~30% subtle or near-zero
    const score = h1 * 0.66 + sizeRank * 0.34;
    let intensity = 0.0;
    let radiusMul = 1.0;

    if (score >= 0.30) {
      intensity = THREE.MathUtils.lerp(0.68, 1.0, THREE.MathUtils.clamp((score - 0.30) / 0.70, 0, 1));
      legibleCount += 1;
    } else if (score >= 0.12) {
      intensity = THREE.MathUtils.lerp(0.14, 0.34, (score - 0.12) / 0.18);
      radiusMul = 0.78;
      subtleCount += 1;
    } else {
      intensity = 0.04;
      radiusMul = 0.66;
      subtleCount += 1;
    }

    const rFromTrunk = t.trunkRadius * 3.6 + 0.15;
    const rFromCanopy = bestCanopy ? bestCanopy.radius * 0.54 : Math.max(rFromTrunk, t.height * 0.19);
    let radius = bestCanopy ? THREE.MathUtils.lerp(rFromTrunk, rFromCanopy, 0.46) : rFromTrunk;
    radius *= (0.84 + h2 * 0.34) * radiusMul;

    const minR = Math.max(0.16, t.trunkRadius * 2.2);
    const maxR = Math.min(siteSpan * 0.18, Math.max(0.62, t.trunkRadius * 6.8));
    radius = THREE.MathUtils.clamp(radius, minR, Math.max(minR, maxR));

    bases.push({
      x: t.x,
      z: t.z,
      radius,
      intensity,
      trunkRadius: t.trunkRadius,
    });
  }

  // Cap to MAX_TREE_SOIL_BASES prioritizing most visually prominent trees
  if (bases.length > MAX_TREE_SOIL_BASES) {
    bases.sort((a, b) => b.intensity * b.radius - a.intensity * a.radius);
    bases.length = MAX_TREE_SOIL_BASES;
  }

  const count = bases.length;
  const texWidth = Math.max(1, count);
  const texData = new Float32Array(texWidth * 4);
  for (let i = 0; i < count; i += 1) {
    const b = bases[i];
    texData[i * 4] = b.x;
    texData[i * 4 + 1] = b.z;
    texData[i * 4 + 2] = b.radius;
    texData[i * 4 + 3] = b.intensity;
  }

  const texture = new THREE.DataTexture(texData, texWidth, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  activeDynamicState.disposableTextures.push(texture);
  activeDynamicState.treeSoilTexture = texture;

  // CPU spatial sampler using identical organicNoise2D (matching GLSL fbm2D) so grass thinning aligns with shader edges
  function sampleAt(wx, wz) {
    let keepProb = 1.0;
    let tallKeepProb = 1.0;
    let heightScale = 1.0;
    let flowerKeepProb = 1.0;
    let flowerHeightScale = 1.0;
    let inTrunk = false;
    let inSoilCore = false;
    let onSoilEdge = false;
    let maxSoilEdgeStrength = 0.0;

    for (let i = 0; i < count; i += 1) {
      const b = bases[i];
      const dx = wx - b.x;
      const dz = wz - b.z;
      const maxCheckR = b.radius * 1.48;
      const dSq = dx * dx + dz * dz;
      if (dSq >= maxCheckR * maxCheckR) continue;

      const d = Math.sqrt(dSq);
      if (d < b.trunkRadius * 1.05) {
        inTrunk = true;
        return {
          inTrunk: true,
          inSoilCore: true,
          onSoilEdge: false,
          edgeStrength: 0,
          keepProb: 0,
          tallKeepProb: 0,
          heightScale: 0,
          flowerKeepProb: 0,
          flowerHeightScale: 0,
        };
      }

      if (b.intensity <= 0.05) continue;

      const dirWarp = organicNoise2D(wx * 2.15 + b.x * 1.37, wz * 2.15 + b.z * 1.37);
      const edgeDetail = organicNoise2D(wx * 5.6 + 7.3, wz * 5.6 - 4.1);
      const organicRadius = b.radius * (0.72 + dirWarp * 0.54 + (edgeDetail - 0.5) * 0.22);
      const normDist = d / Math.max(organicRadius, 0.04);

      if (normDist >= 1.15) continue;

      const eff = b.intensity;
      if (normDist < 0.55) {
        // Immediate core around trunk: suppress most grass tufts to expose organic soil clearly
        if (eff > 0.42) inSoilCore = true;
        const coreRatio = normDist / 0.55;
        const localKeep = THREE.MathUtils.lerp(1.0, 0.04 + coreRatio * 0.09, eff);
        const localH = THREE.MathUtils.lerp(1.0, 0.36 + coreRatio * 0.16, eff);
        keepProb = Math.min(keepProb, localKeep);
        tallKeepProb = Math.min(tallKeepProb, THREE.MathUtils.lerp(1.0, 0.0, eff));
        heightScale = Math.min(heightScale, localH);
        flowerKeepProb = Math.min(flowerKeepProb, THREE.MathUtils.lerp(1.0, 0.02, eff));
        flowerHeightScale = Math.min(flowerHeightScale, 0.62);
      } else if (normDist < 1.10) {
        // Intermediate transition band (0.55..1.10): gradual density & height ramp + occasional small edge flowers
        const t = (normDist - 0.55) / 0.55;
        const s = t * t * (3 - 2 * t);
        const localKeep = THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.14, 1.0, s), eff);
        const localH = THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.44, 1.0, s), eff);
        const tallS = THREE.MathUtils.smoothstep(normDist, 0.72, 1.12);
        const localTallKeep = THREE.MathUtils.lerp(1.0, tallS, eff);

        keepProb = Math.min(keepProb, localKeep);
        tallKeepProb = Math.min(tallKeepProb, localTallKeep);
        heightScale = Math.min(heightScale, localH);

        const flS = THREE.MathUtils.smoothstep(normDist, 0.62, 1.05);
        flowerKeepProb = Math.min(flowerKeepProb, THREE.MathUtils.lerp(1.0, 0.25 + flS * 0.75, eff));
        flowerHeightScale = Math.min(flowerHeightScale, THREE.MathUtils.lerp(1.0, THREE.MathUtils.lerp(0.68, 0.96, flS), eff));

        if (eff >= 0.55 && normDist >= 0.70 && normDist <= 1.08) {
          onSoilEdge = true;
          const rimPeak = 1.0 - Math.abs((normDist - 0.89) / 0.19);
          maxSoilEdgeStrength = Math.max(maxSoilEdgeStrength, Math.max(0, rimPeak) * eff);
        }
      }
    }

    return {
      inTrunk,
      inSoilCore,
      onSoilEdge,
      edgeStrength: maxSoilEdgeStrength,
      keepProb,
      tallKeepProb,
      heightScale,
      flowerKeepProb,
      flowerHeightScale,
    };
  }

  return {
    hasTrees: count > 0,
    count,
    legibleCount,
    subtleCount,
    texWidth,
    texture,
    bases,
    sampleAt,
  };
}

// Unified world-space seamless ground shader shared by MAT_GRAMA and MAT_TERRENO
// Eliminates hard SketchUp face boundaries using diffused grassBlend + multi-octave FBM noise + local wetness
// + automatic organic exposed soil patches around tree trunks (MAT_TRONCO / MAT_TRONCO_CLARO)
// + symmetric organic wet-soil margin band hugging both banks of MAT_AGUA
function createSeamlessGroundMaterial(sourceMat, role, hydro, palette, treeSoilData = null, waterBankData = null) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });

  const hasWater = Boolean(hydro?.hasWater);
  const hasTransition = Boolean(hydro?.hasGrassTerrainTransition);
  const hasTreeSoil = Boolean(treeSoilData?.hasTrees && treeSoilData.count > 0);
  const hasBankField = Boolean(waterBankData?.hasBanks && waterBankData.bankDistTexture);
  const grassCol = (palette?.grassColor || new THREE.Color(0x526b36)).clone();
  const terrainCol = (palette?.terrainColor || new THREE.Color(0x7c6852)).clone();
  const sandCol = new THREE.Color(0x9a886b);
  const bankWetLightCol = new THREE.Color(0x6d5841);
  const bankWetDarkCol = new THREE.Color(0x564431);
  const treeSoilCenterCol = new THREE.Color(0x5f4a37);
  const treeSoilEdgeCol = new THREE.Color(0x786149);

  if (hasTreeSoil && treeSoilData.texture) {
    mat.userData.treeBaseTexture = treeSoilData.texture;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainAlbedo = { value: terrainTextures.map };
    shader.uniforms.uTerrainBump = { value: terrainTextures.bumpMap };
    shader.uniforms.uTerrainRough = { value: terrainTextures.roughnessMap };
    shader.uniforms.uWaterLevelMap = { value: (hasWater || hasTransition) ? hydro.waterLevelTexture : emptyHydrologyTexture };
    shader.uniforms.uSiteBounds = { value: hydro ? hydro.bounds : new THREE.Vector4(-5, -5, 10, 10) };
    shader.uniforms.uSiteMinY = { value: hydro ? hydro.minY : 0 };
    shader.uniforms.uSiteSpanY = { value: hydro ? hydro.spanY : 10 };
    shader.uniforms.uHasWater = { value: hasWater ? 1.0 : 0.0 };
    shader.uniforms.uHasTransition = { value: hasTransition ? 1.0 : 0.0 };
    shader.uniforms.uDefaultGrass = { value: role === 'grass' ? 1.0 : 0.0 };
    shader.uniforms.uGrassColor = { value: grassCol };
    shader.uniforms.uTerrainColor = { value: terrainCol };
    shader.uniforms.uSandColor = { value: sandCol };
    shader.uniforms.uBankWetLight = { value: bankWetLightCol };
    shader.uniforms.uBankWetDark = { value: bankWetDarkCol };
    shader.uniforms.uTreeBaseTex = { value: hasTreeSoil ? treeSoilData.texture : emptyTreeBaseTexture };
    shader.uniforms.uTreeBaseCount = { value: hasTreeSoil ? treeSoilData.count : 0 };
    shader.uniforms.uTreeBaseTexWidth = { value: hasTreeSoil ? treeSoilData.texWidth : 1.0 };
    shader.uniforms.uTreeSoilCenter = { value: treeSoilCenterCol };
    shader.uniforms.uTreeSoilEdge = { value: treeSoilEdgeCol };
    shader.uniforms.uBankDistMap = { value: hasBankField ? waterBankData.bankDistTexture : waterSystem.emptyBankDistTexture };
    shader.uniforms.uBankBounds = { value: hasBankField ? waterBankData.bounds : new THREE.Vector4(-5, -5, 10, 10) };
    shader.uniforms.uBankMaxDist = { value: hasBankField ? waterBankData.maxDist : 0.65 };
    shader.uniforms.uHasBankField = { value: hasBankField ? 1.0 : 0.0 };
    shader.uniforms.uClayMode = sharedAnimUniforms.uClayMode;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _tWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          _tWp = instanceMatrix * _tWp;
        #endif
        _tWp = modelMatrix * _tWp;
        vTerrainWorldPos = _tWp.xyz;
        vTerrainWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uTerrainAlbedo;
        uniform sampler2D uTerrainBump;
        uniform sampler2D uTerrainRough;
        uniform sampler2D uWaterLevelMap;
        uniform vec4 uSiteBounds;
        uniform float uSiteMinY;
        uniform float uSiteSpanY;
        uniform float uHasWater;
        uniform float uHasTransition;
        uniform float uDefaultGrass;
        uniform vec3 uGrassColor;
        uniform vec3 uTerrainColor;
        uniform vec3 uSandColor;
        uniform vec3 uBankWetLight;
        uniform vec3 uBankWetDark;
        uniform sampler2D uTreeBaseTex;
        uniform int uTreeBaseCount;
        uniform float uTreeBaseTexWidth;
        uniform vec3 uTreeSoilCenter;
        uniform vec3 uTreeSoilEdge;
        uniform sampler2D uBankDistMap;
        uniform vec4 uBankBounds;
        uniform float uBankMaxDist;
        uniform float uHasBankField;
        uniform float uClayMode;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 tNorm = normalize( vTerrainWorldNormal );
        float slopeSteep = 1.0 - smoothstep( 0.36, 0.86, abs( tNorm.y ) );

        // Multi-octave world-space FBM noise (identical on MAT_GRAMA & MAT_TERRENO to erase geometric seams)
        float macroFbm = fbm2D( vTerrainWorldPos.xz * 0.92 );
        float midFbm = fbm2D( vTerrainWorldPos.xz * 2.45 + vec2( 5.3, -3.7 ) );
        float fineFbm = fbm2D( vTerrainWorldPos.xz * 6.2 + vec2( -9.1, 4.4 ) );

        vec2 hUv = clamp( ( vTerrainWorldPos.xz - uSiteBounds.xy ) / uSiteBounds.zw, 0.0, 1.0 );
        vec4 wSample = texture2D( uWaterLevelMap, hUv );

        // Continuous grass vs soil mask warped by world FBM noise
        float rawGrassField = uHasTransition > 0.5 ? wSample.a : uDefaultGrass;
        float warpedGrass = rawGrassField + ( macroFbm - 0.5 ) * 0.64 + ( midFbm - 0.5 ) * 0.24;
        float grassMask = smoothstep( 0.26, 0.74, warpedGrass );

        // Compute local water elevation & symmetric organic wet-earth collar on BOTH banks
        float gWetBand = 0.0;
        float gShoreSand = 0.0;
        float gBedDepth = 0.0;
        float gBankSeamMatch = 0.0;
        if ( uHasWater > 0.5 ) {
          float localWaterY = uSiteMinY + wSample.r * uSiteSpanY;
          float waterProx = smoothstep( 0.06, 0.65, wSample.g );
          float mistBoost = wSample.b;
          float hAboveWater = vTerrainWorldPos.y - localWaterY;
          float noisyH = hAboveWater + ( midFbm - 0.5 ) * 0.09 + ( fineFbm - 0.5 ) * 0.04;

          // Suppress grass smoothly near/below waterline so soil & damp sand emerge organically
          float waterGrassFade = mix( 1.0, smoothstep( 0.02, 0.30, noisyH ), waterProx );
          grassMask *= waterGrassFade;

          gShoreSand = ( 1.0 - smoothstep( 0.04, 0.34, noisyH ) ) * waterProx * ( 0.55 + 0.45 * macroFbm );
          gWetBand = ( 1.0 - smoothstep( -0.02, 0.24 + mistBoost * 0.22, noisyH ) ) * max( waterProx, mistBoost * 0.8 );
          gBedDepth = 1.0 - smoothstep( -0.55, 0.02, hAboveWater );

          // Exact symmetric distance to BOTH water banks: match MAT_AGUA wet earth (#6d5841-#564431) seamlessly at contact
          if ( uHasBankField > 0.5 ) {
            vec2 bUv = ( vTerrainWorldPos.xz - uBankBounds.xy ) / uBankBounds.zw;
            if ( bUv.x >= 0.0 && bUv.x <= 1.0 && bUv.y >= 0.0 && bUv.y <= 1.0 ) {
              float rawBankDist = texture2D( uBankDistMap, bUv ).r * uBankMaxDist;
              float bankNoise = ( midFbm - 0.5 ) * 0.12 + ( fineFbm - 0.5 ) * 0.05;
              float organicBankDist = rawBankDist + bankNoise;
              float heightGate = 1.0 - smoothstep( 0.16, 0.62, hAboveWater );
              float bankWetCollar = ( 1.0 - smoothstep( 0.02, 0.32, organicBankDist ) ) * heightGate;
              float bankSandCollar = ( 1.0 - smoothstep( 0.05, 0.38, organicBankDist ) ) * heightGate;
              gBankSeamMatch = ( 1.0 - smoothstep( 0.0, 0.19, rawBankDist + ( midFbm - 0.5 ) * 0.065 ) ) * heightGate;
              grassMask *= smoothstep( 0.06, 0.26, organicBankDist + max( hAboveWater, 0.0 ) * 0.35 );
              gWetBand = max( gWetBand, bankWetCollar * 0.85 );
              gShoreSand = max( gShoreSand, bankSandCollar * ( 0.58 + 0.42 * macroFbm ) );
            }
          }
        }

        // Steep banks & cliffs naturally reveal earth/sediment instead of grass
        grassMask *= ( 1.0 - slopeSteep * 0.78 );

        // Triplanar world-space earth texture (zero stretching on slopes & cliffs)
        vec3 triEarth = sampleTriplanarRGB( uTerrainAlbedo, vTerrainWorldPos, tNorm, 0.72 );
        vec3 soilCol = uTerrainColor * mix( vec3( 0.92 ), triEarth * 1.15, mix( 0.52, 0.88, slopeSteep ) );
        soilCol = mix( soilCol, soilCol * vec3( 0.84, 0.80, 0.75 ), slopeSteep * 0.38 );
        // Organic soil humus & sand patch variation
        vec3 darkHumus = soilCol * vec3( 0.74, 0.70, 0.64 );
        soilCol = mix( darkHumus, soilCol, smoothstep( 0.28, 0.74, midFbm ) );
        soilCol = mix( soilCol, uSandColor * triEarth * 1.08, gShoreSand * 0.62 );

        // Rich mossy/earthy grass base color with world FBM tonal patches (fuses seamlessly with grass roots)
        vec3 grassLush = uGrassColor * vec3( 1.12, 1.10, 0.90 );
        vec3 grassOlive = uGrassColor * vec3( 0.76, 0.80, 0.66 );
        vec3 turfCol = mix( grassOlive, grassLush, smoothstep( 0.22, 0.78, macroFbm * 0.65 + fineFbm * 0.35 ) );
        turfCol = mix( turfCol, turfCol * vec3( 0.86, 0.80, 0.66 ), ( 1.0 - macroFbm ) * 0.22 );
        turfCol *= mix( 0.88, 1.06, triEarth.g );

        // Seamless organic blend between grass, organic soil & sandy bank
        vec3 groundFinal = mix( soilCol, turfCol, grassMask );

        // Automatic organic exposed humus/soil patches around tree trunk bases (disabled in Maquete Branca)
        float effectiveTreeSoil = 0.0;
        float effectiveRootAO = 0.0;
        if ( uTreeBaseCount > 0 && uClayMode < 0.5 && grassMask > 0.03 ) {
          float treeSoilMask = 0.0;
          float treeCenterWeight = 0.0;
          float treeRootAO = 0.0;

          for ( int i = 0; i < 128; i++ ) {
            if ( i >= uTreeBaseCount ) break;
            vec4 tb = texture2D( uTreeBaseTex, vec2( ( float( i ) + 0.5 ) / uTreeBaseTexWidth, 0.5 ) );
            vec2 delta = vTerrainWorldPos.xz - tb.xy;
            float maxCheckR = tb.z * 1.48;
            float dSq = dot( delta, delta );
            if ( dSq >= maxCheckR * maxCheckR || tb.w <= 0.01 ) continue;

            float d = sqrt( dSq );
            float dirWarp = fbm2D( vTerrainWorldPos.xz * 2.15 + tb.xy * 1.37 );
            float edgeDetail = fbm2D( vTerrainWorldPos.xz * 5.6 + vec2( 7.3, -4.1 ) );
            float organicRadius = tb.z * ( 0.72 + dirWarp * 0.54 + ( edgeDetail - 0.5 ) * 0.22 );
            float normDist = d / max( organicRadius, 0.04 );

            float localPatch = ( 1.0 - smoothstep( 0.32, 1.04, normDist ) ) * tb.w;
            localPatch *= clamp( 0.84 + fineFbm * 0.32, 0.0, 1.0 );
            float localCenter = 1.0 - smoothstep( 0.14, 0.86, normDist );
            float localRootAO = ( 1.0 - smoothstep( 0.04, 0.36, normDist ) ) * ( 0.42 + 0.58 * tb.w );

            float prevMask = treeSoilMask;
            treeSoilMask = max( treeSoilMask, localPatch );
            if ( prevMask > 0.05 && localPatch > 0.05 ) {
              treeSoilMask = clamp( max( treeSoilMask, prevMask + localPatch * 0.32 ), 0.0, 1.0 );
            }
            treeCenterWeight = max( treeCenterWeight, localCenter * tb.w );
            treeRootAO = max( treeRootAO, localRootAO );
          }

          float grassRegionFade = smoothstep( 0.05, 0.35, grassMask ) * ( 1.0 - gBedDepth * 0.85 );
          effectiveTreeSoil = treeSoilMask * grassRegionFade;
          effectiveRootAO = treeRootAO * grassRegionFade;

          if ( effectiveTreeSoil > 0.004 || effectiveRootAO > 0.004 ) {
            vec3 underSoil = mix(
              uTreeSoilEdge,
              uTreeSoilCenter,
              clamp( treeCenterWeight * 0.88 + ( 1.0 - midFbm ) * 0.24, 0.0, 1.0 )
            );
            underSoil *= mix( 0.85, 1.12, triEarth.r * 0.62 + fineFbm * 0.38 );
            // Subtle dampness / contact occlusion darkening right at the trunk junction
            underSoil *= mix( 1.0, 0.68, effectiveRootAO * 0.72 );
            groundFinal = mix( groundFinal, underSoil, effectiveTreeSoil * 0.94 );
            groundFinal *= mix( 1.0, 0.85, effectiveRootAO * ( 1.0 - effectiveTreeSoil * 0.72 ) * 0.55 );
          }
        }

        // Gradual organic wet-soil darkening + exact wet riverbank seam match (#6d5841-#564431, disabled in Maquete Branca)
        float effectiveWet = gWetBand * ( 1.0 - uClayMode );
        vec3 wetDark = groundFinal * mix( vec3( 0.62, 0.58, 0.53 ), vec3( 0.40, 0.40, 0.38 ), gBedDepth );
        groundFinal = mix( groundFinal, wetDark, effectiveWet * 0.72 );

        float effectiveSeam = gBankSeamMatch * ( 1.0 - uClayMode );
        if ( effectiveSeam > 0.004 ) {
          float seamMidFbm = fbm2D( vTerrainWorldPos.xz * 3.85 + vec2( -6.4, 2.9 ) );
          float seamFineFbm = fbm2D( vTerrainWorldPos.xz * 9.8 + vec2( 11.2, -7.6 ) );
          float seamGrain = fbm2D( vTerrainWorldPos.xz * 22.0 + vec2( -4.3, 6.7 ) );
          float seamToneF = clamp( 0.24 + seamMidFbm * 0.44 + ( seamFineFbm - 0.5 ) * 0.22 + ( seamGrain - 0.5 ) * 0.26, 0.0, 1.0 );
          vec3 seamEarth = mix( uBankWetDark, uBankWetLight, seamToneF );
          seamEarth = mix( seamEarth, seamEarth * 1.18, smoothstep( 0.66, 0.90, seamGrain ) * 0.22 );
          groundFinal = mix( groundFinal, seamEarth, effectiveSeam * 0.96 );
        }

        diffuseColor.rgb = groundFinal;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float triRough = sampleTriplanarR( uTerrainRough, vTerrainWorldPos, vTerrainWorldNormal, 0.72 );
        float dryRough = mix( clamp( 0.88 * mix( 0.88, 1.06, triRough ), 0.65, 0.98 ), 0.95, grassMask );
        dryRough = mix( dryRough, mix( 0.90, 0.76, effectiveRootAO * 0.65 ), effectiveTreeSoil * 0.85 );
        float effectiveWetR = gWetBand * ( 1.0 - uClayMode );
        float effectiveSeamR = gBankSeamMatch * ( 1.0 - uClayMode );
        roughnessFactor = mix( dryRough, 0.52, effectiveWetR * 0.68 );
        roughnessFactor = mix( roughnessFactor, 0.60, effectiveSeamR * 0.85 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float tBumpH = sampleTriplanarR( uTerrainBump, vTerrainWorldPos, vTerrainWorldNormal, 0.78 );
        float slopeBumpScale = mix( 0.018, 0.048, 1.0 - smoothstep( 0.35, 0.85, abs( normalize( vTerrainWorldNormal ).y ) ) );
        float finalBumpScale = mix( slopeBumpScale, 0.015, grassMask * 0.7 );
        finalBumpScale = mix( finalBumpScale, 0.026, effectiveTreeSoil * 0.85 );
        normal = applyTriplanarBump( -vViewPosition, normal, tBumpH, finalBumpScale );`
      );
  };
  mat.customProgramCacheKey = () =>
    `ground-seamless-v6-${hasWater ? 'w' : 'd'}-${hasTransition ? 't' : role}-${hasTreeSoil ? 'ts1' : 'ts0'}-${hasBankField ? 'b1' : 'b0'}`;
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// Watertight organic vertex displacement for MAT_PEDRA / PEDRA_
function applyOrganicRockDeformation(mesh) {
  if (!mesh.geometry || !mesh.geometry.attributes?.position) return;

  const geom = mesh.geometry.clone();
  geom.computeBoundingBox();
  const size = geom.boundingBox ? geom.boundingBox.getSize(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1);
  const avgDim = Math.max((size.x + size.y + size.z) / 3, 0.01);
  const amp = avgDim * 0.024;
  const freq = 6.2 / avgDim;

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    // Quantize position slightly so coincident split vertices from SketchUp stay watertight
    const qx = Math.round(pos.getX(i) * 1000) / 1000;
    const qy = Math.round(pos.getY(i) * 1000) / 1000;
    const qz = Math.round(pos.getZ(i) * 1000) / 1000;

    const dx = Math.sin(qy * freq * 1.3 + qz * freq * 0.9) * Math.cos(qx * freq * 0.7);
    const dy = Math.sin(qz * freq * 1.1 + qx * freq * 1.4) * Math.cos(qy * freq * 0.8);
    const dz = Math.cos(qx * freq * 1.2 - qy * freq * 1.1) * Math.sin(qz * freq * 0.9);

    pos.setXYZ(
      i,
      pos.getX(i) + dx * amp,
      pos.getY(i) + dy * amp * 0.78,
      pos.getZ(i) + dz * amp
    );
  }

  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  mesh.geometry.dispose();
  mesh.geometry = geom;
}

// World-space triplanar Rock / Granite material (zero cliff stretch, upper moss, local wet base)
function createRockMaterial(hydro) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xd0cec8,
    roughness: 0.9,
    metalness: 0.04,
    envMapIntensity: 0.34,
  });

  const hasWater = Boolean(hydro?.hasWater);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockAlbedo = { value: rockTextures.map };
    shader.uniforms.uRockBump = { value: rockTextures.bumpMap };
    shader.uniforms.uRockRough = { value: rockTextures.roughnessMap };
    shader.uniforms.uWaterLevelMap = { value: hasWater ? hydro.waterLevelTexture : emptyHydrologyTexture };
    shader.uniforms.uSiteBounds = { value: hydro ? hydro.bounds : new THREE.Vector4(-5, -5, 10, 10) };
    shader.uniforms.uSiteMinY = { value: hydro ? hydro.minY : 0 };
    shader.uniforms.uSiteSpanY = { value: hydro ? hydro.spanY : 10 };
    shader.uniforms.uHasWater = { value: hasWater ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _rWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          _rWp = instanceMatrix * _rWp;
        #endif
        _rWp = modelMatrix * _rWp;
        vRockWorldPos = _rWp.xyz;
        vRockWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uRockAlbedo;
        uniform sampler2D uRockBump;
        uniform sampler2D uRockRough;
        uniform sampler2D uWaterLevelMap;
        uniform vec4 uSiteBounds;
        uniform float uSiteMinY;
        uniform float uSiteSpanY;
        uniform float uHasWater;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 rNorm = normalize( vRockWorldNormal );
        // Triplanar world-space granite/rock albedo (eliminates stretching on steep rock faces)
        vec3 triRockCol = sampleTriplanarRGB( uRockAlbedo, vRockWorldPos, rNorm, 0.85 );
        diffuseColor.rgb *= triRockCol * 1.15;

        float rockWet = 0.0;
        float dryMask = 1.0;
        if ( uHasWater > 0.5 ) {
          vec2 rUv = clamp( ( vRockWorldPos.xz - uSiteBounds.xy ) / uSiteBounds.zw, 0.0, 1.0 );
          vec4 wSamp = texture2D( uWaterLevelMap, rUv );
          float localWaterY = uSiteMinY + wSamp.r * uSiteSpanY;
          float waterProx = smoothstep( 0.08, 0.58, wSamp.g );
          float hRel = vRockWorldPos.y - localWaterY;
          rockWet = ( 1.0 - smoothstep( -0.02, 0.22 + wSamp.b * 0.25, hRel ) ) * max( waterProx, wSamp.b * 0.85 );
          dryMask = mix( 1.0, smoothstep( 0.04, 0.24, hRel ), waterProx );
        }

        // Subtle organic olive moss on upper-facing rock ledges
        float mossPatch = 0.5 + 0.5 * sin( vRockWorldPos.x * 6.5 + cos( vRockWorldPos.z * 5.2 ) )
                              * cos( vRockWorldPos.z * 4.8 + vRockWorldPos.y * 3.1 );
        float upMask = smoothstep( 0.54, 0.86, rNorm.y );
        float mossFactor = upMask * smoothstep( 0.28, 0.78, mossPatch ) * dryMask * 0.58;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.25, 0.34, 0.18 ), mossFactor );

        // Damp darkened base near/below local waterline
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.46, rockWet * 0.92 );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float triRockRough = sampleTriplanarR( uRockRough, vRockWorldPos, vRockWorldNormal, 0.85 );
        roughnessFactor = clamp( roughnessFactor * mix( 0.78, 1.08, triRockRough ), 0.16, 0.98 );
        roughnessFactor = mix( roughnessFactor, 0.94, mossFactor );
        roughnessFactor = mix( roughnessFactor, 0.20, rockWet * 0.88 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float rockBumpH = sampleTriplanarR( uRockBump, vRockWorldPos, vRockWorldNormal, 0.85 );
        normal = applyTriplanarBump( -vViewPosition, normal, rockBumpH, 0.055 );`
      );
  };
  mat.customProgramCacheKey = () => `rock-triplanar-v2-${hasWater ? 'wet' : 'dry'}`;
  mat.needsUpdate = true;
  return mat;
}

// Compute per-vertex local relief top elevation (aLocalTopY) across all MAT_CORTE_SOLO walls
function prepareSoilCutReliefGeometry(soilCutMeshes, hydrology) {
  if (soilCutMeshes.length === 0) return { cutMinY: 0, refCutHeight: 1.0 };

  const cellSize = 0.028;
  const colMaxMap = new Map();
  const keyOf = (ix, iz) => `${ix},${iz}`;
  const wp = new THREE.Vector3();
  let cutMinY = Infinity;

  // Pass A: Build unified XZ column max-Y map across every MAT_CORTE_SOLO vertex
  for (const mesh of soilCutMeshes) {
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (wp.y < cutMinY) cutMinY = wp.y;
      const ix = Math.round(wp.x / cellSize);
      const iz = Math.round(wp.z / cellSize);
      const k = keyOf(ix, iz);
      const prev = colMaxMap.get(k);
      if (prev === undefined || wp.y > prev) {
        colMaxMap.set(k, wp.y);
      }
    }
  }

  if (!Number.isFinite(cutMinY)) cutMinY = 0;

  // Estimate reference cut height (median column height) so topsoil stays crisp on tall hills & valleys
  const colHeights = [];
  for (const maxY of colMaxMap.values()) {
    const h = maxY - cutMinY;
    if (h > 0.08) colHeights.push(h);
  }
  colHeights.sort((a, b) => a - b);
  const refCutHeight = colHeights.length > 0
    ? Math.max(colHeights[Math.floor(colHeights.length * 0.5)], 0.35)
    : 1.0;

  // Pass B: Stamp exact local top Y onto every MAT_CORTE_SOLO vertex
  for (const mesh of soilCutMeshes) {
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
    const geom = mesh.geometry.clone();
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const localTopArr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i += 1) {
      wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const ix = Math.round(wp.x / cellSize);
      const iz = Math.round(wp.z / cellSize);

      // Search exact column and immediate 3x3 ring (handles slightly tapered/chamfered side cuts)
      let bestTopY = wp.y;
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const candidate = colMaxMap.get(keyOf(ix + dx, iz + dz));
          if (candidate !== undefined && candidate > bestTopY) {
            bestTopY = candidate;
          }
        }
      }

      // Fallback to top terrain grid if the vertex sits along a strongly sloped chamfer
      if (bestTopY - wp.y < 0.02 && hydrology?.sampleTerrainTopYAt) {
        const surfY = hydrology.sampleTerrainTopYAt(wp.x, wp.z);
        if (surfY !== null && surfY > bestTopY) {
          bestTopY = surfY;
        }
      }

      localTopArr[i] = bestTopY;
    }

    geom.setAttribute('aLocalTopY', new THREE.BufferAttribute(localTopArr, 1));
    mesh.geometry.dispose();
    mesh.geometry = geom;
  }

  return { cutMinY, refCutHeight };
}

// Per-pixel relief-aligned stratigraphic soil cut material (follows actual top terrain elevation)
function createSoilCutGeologicalMaterial(cutMinY, refCutHeight) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSoilColorMap = { value: soilCutTextures.map };
    shader.uniforms.uSoilBumpMap = { value: soilCutTextures.bumpMap };
    shader.uniforms.uCutMinY = { value: cutMinY };
    shader.uniforms.uRefCutHeight = { value: Math.max(refCutHeight, 0.35) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aLocalTopY;
        varying vec3 vCutWorldPos;
        varying vec3 vCutWorldNormal;
        varying float vLocalTopY;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _cWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          _cWp = instanceMatrix * _cWp;
        #endif
        _cWp = modelMatrix * _cWp;
        vCutWorldPos = _cWp.xyz;
        vCutWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vLocalTopY = aLocalTopY;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uSoilColorMap;
        uniform sampler2D uSoilBumpMap;
        uniform float uCutMinY;
        uniform float uRefCutHeight;
        varying vec3 vCutWorldPos;
        varying vec3 vCutWorldNormal;
        varying float vLocalTopY;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 cNorm = normalize( vCutWorldNormal );
        float horizNormSum = max( abs( cNorm.x ) + abs( cNorm.z ), 0.001 );
        // Continuous horizontal coordinate along any straight or angled cut wall without stretching
        float cutU = ( vCutWorldPos.x * abs( cNorm.z ) + vCutWorldPos.z * abs( cNorm.x ) ) / horizNormSum * 0.42;

        float colH = max( vLocalTopY - uCutMinY, 0.08 );
        float depthBelowTop = max( 0.0, vLocalTopY - vCutWorldPos.y );
        float propT = clamp( depthBelowTop / colH, 0.0, 1.0 );
        float physT = clamp( depthBelowTop / uRefCutHeight, 0.0, 1.0 );

        // Keep top grass/roots & dark organic topsoil glued to real relief at crisp thickness,
        // transitioning smoothly into gravel & bedrock down to the base
        float strataFromTop = mix( max( physT, propT ), propT, smoothstep( 0.28, 0.82, propT ) );
        float cutV = clamp( 1.0 - strataFromTop, 0.002, 0.998 );
        vec2 soilUv = vec2( cutU, cutV );

        diffuseColor.rgb *= texture2D( uSoilColorMap, soilUv ).rgb;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float soilBumpH = texture2D( uSoilBumpMap, soilUv ).r;
        normal = applyTriplanarBump( -vViewPosition, normal, soilBumpH, 0.044 );`
      );
  };
  mat.customProgramCacheKey = () => 'soil-cut-relief-aligned-v2';
  mat.needsUpdate = true;
  return mat;
}

// World-space triplanar urban Asphalt material (matte mineral grain, subtle tire-wear & zero stretching)
function createAsphaltMaterial(roadAxis2D = null) {
  const axis = roadAxis2D ? roadAxis2D.clone().normalize() : new THREE.Vector2(1, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.24,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltMap = { value: asphaltTextures.map };
    shader.uniforms.uAsphaltBump = { value: asphaltTextures.bumpMap };
    shader.uniforms.uAsphaltRough = { value: asphaltTextures.roughnessMap };
    shader.uniforms.uRoadAxis = { value: axis };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vAsphaltWorldPos;
        varying vec3 vAsphaltWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosAsph = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosAsph = instanceMatrix * wPosAsph;
        #endif
        wPosAsph = modelMatrix * wPosAsph;
        vAsphaltWorldPos = wPosAsph.xyz;
        vAsphaltWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosAsph;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uAsphaltMap;
        uniform sampler2D uAsphaltBump;
        uniform sampler2D uAsphaltRough;
        uniform vec2 uRoadAxis;
        varying vec3 vAsphaltWorldPos;
        varying vec3 vAsphaltWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 asphN = normalize( vAsphaltWorldNormal );
        float asphUp = smoothstep( 0.45, 0.85, abs( asphN.y ) );
        vec3 asphTex = sampleTriplanarRGB( uAsphaltMap, vAsphaltWorldPos, asphN, 1.25 );
        float asphMacro = fbm2D( vAsphaltWorldPos.xz * 0.42 + vec2( 5.3, 11.7 ) );
        float asphPatch = fbm2D( vAsphaltWorldPos.xz * 1.45 + vec2( 23.1, 3.8 ) );

        // Subtle longitudinal tire-wear tracks aligned to detected road direction
        vec2 roadPerp = vec2( -uRoadAxis.y, uRoadAxis.x );
        float alongRoad = dot( vAsphaltWorldPos.xz, uRoadAxis );
        float acrossRoad = dot( vAsphaltWorldPos.xz, roadPerp );
        float wearWave = pow( 0.5 + 0.5 * sin( acrossRoad * 9.5 + fbm2D( vec2( alongRoad * 0.28, acrossRoad * 0.6 ) ) * 1.4 ), 3.0 );
        float wearMod = smoothstep( 0.25, 0.82, fbm2D( vec2( alongRoad * 0.22, acrossRoad * 1.15 ) ) );
        float tireWear = wearWave * wearMod * asphUp;

        vec3 asphCol = asphTex * mix( 0.9, 1.1, asphMacro );
        asphCol *= mix( 1.0, 0.93, tireWear * 0.72 );
        asphCol += vec3( 0.015, 0.015, 0.017 ) * ( asphPatch - 0.5 );
        diffuseColor.rgb *= asphCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float asphR = sampleTriplanarR( uAsphaltRough, vAsphaltWorldPos, asphN, 1.25 );
        roughnessFactor = clamp( asphR * mix( 0.95, 1.03, asphMacro ) - tireWear * 0.14, 0.68, 0.96 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float asphBumpH = sampleTriplanarR( uAsphaltBump, vAsphaltWorldPos, asphN, 1.45 );
        normal = applyTriplanarBump( -vViewPosition, normal, asphBumpH, 0.026 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-asphalt-v1';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// World-space triplanar light Concrete / Interlocking Sidewalk Pavers (no stretching, crisp joints)
function createSidewalkMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSidewalkMap = { value: sidewalkTextures.map };
    shader.uniforms.uSidewalkBump = { value: sidewalkTextures.bumpMap };
    shader.uniforms.uSidewalkRough = { value: sidewalkTextures.roughnessMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSidewalkWorldPos;
        varying vec3 vSidewalkWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosSw = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosSw = instanceMatrix * wPosSw;
        #endif
        wPosSw = modelMatrix * wPosSw;
        vSidewalkWorldPos = wPosSw.xyz;
        vSidewalkWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosSw;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uSidewalkMap;
        uniform sampler2D uSidewalkBump;
        uniform sampler2D uSidewalkRough;
        varying vec3 vSidewalkWorldPos;
        varying vec3 vSidewalkWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 swN = normalize( vSidewalkWorldNormal );
        vec3 swTex = sampleTriplanarRGB( uSidewalkMap, vSidewalkWorldPos, swN, 1.38 );
        float swWeather = fbm2D( vSidewalkWorldPos.xz * 0.62 + vec2( 14.2, 7.9 ) );
        diffuseColor.rgb *= swTex * mix( 0.94, 1.05, swWeather );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float swR = sampleTriplanarR( uSidewalkRough, vSidewalkWorldPos, swN, 1.38 );
        roughnessFactor = clamp( swR * mix( 0.96, 1.04, swWeather ), 0.76, 0.97 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float swBumpH = sampleTriplanarR( uSidewalkBump, vSidewalkWorldPos, swN, 1.38 );
        normal = applyTriplanarBump( -vViewPosition, normal, swBumpH, 0.022 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-sidewalk-v1';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// Build 128x128 spatial distance mask for MAT_CAMINHO (tracks compacted trail center & outer edge without affecting MAT_TERRENO/MAT_AGUA)
function buildPathMaskData(pathMeshes, siteBox) {
  if (!pathMeshes || pathMeshes.length === 0) {
    return { hasPath: false };
  }

  const size = 128;
  const total = size * size;
  const minX = siteBox.min.x;
  const maxX = siteBox.max.x;
  const minZ = siteBox.min.z;
  const maxZ = siteBox.max.z;
  const spanX = Math.max(maxX - minX, 0.1);
  const spanZ = Math.max(maxZ - minZ, 0.1);
  const cellWorldSize = Math.max(spanX, spanZ) / size;

  const pathMask = new Uint8Array(total);
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const worldToGridX = (wx) => ((wx - minX) / spanX) * (size - 1);
  const worldToGridZ = (wz) => ((wz - minZ) / spanZ) * (size - 1);

  for (const mesh of pathMeshes) {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      const gxA = worldToGridX(vA.x);
      const gzA = worldToGridZ(vA.z);
      const gxB = worldToGridX(vB.x);
      const gzB = worldToGridZ(vB.z);
      const gxC = worldToGridX(vC.x);
      const gzC = worldToGridZ(vC.z);

      const minGX = Math.max(0, Math.floor(Math.min(gxA, gxB, gxC)));
      const maxGX = Math.min(size - 1, Math.ceil(Math.max(gxA, gxB, gxC)));
      const minGZ = Math.max(0, Math.floor(Math.min(gzA, gzB, gzC)));
      const maxGZ = Math.min(size - 1, Math.ceil(Math.max(gzA, gzB, gzC)));

      const denom = (gzB - gzC) * (gxA - gxC) + (gxC - gxB) * (gzA - gzC);
      if (Math.abs(denom) < 1e-6) continue;

      for (let gz = minGZ; gz <= maxGZ; gz += 1) {
        for (let gx = minGX; gx <= maxGX; gx += 1) {
          const w1 = ((gzB - gzC) * (gx - gxC) + (gxC - gxB) * (gz - gzC)) / denom;
          const w2 = ((gzC - gzA) * (gx - gxC) + (gxA - gxC) * (gz - gzC)) / denom;
          const w3 = 1 - w1 - w2;
          if (w1 >= -0.02 && w2 >= -0.02 && w3 >= -0.02) {
            pathMask[gz * size + gx] = 1;
          }
        }
      }
    }
  }

  // Two-pass chamfer distance inside path (0 at outer edge -> higher toward compacted centerline)
  const distIn = new Float32Array(total).fill(0);
  const distOut = new Float32Array(total).fill(0);
  const INF = 9999;

  for (let i = 0; i < total; i += 1) {
    distIn[i] = pathMask[i] ? INF : 0;
    distOut[i] = pathMask[i] ? 0 : INF;
  }

  const runChamfer = (arr) => {
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = z * size + x;
        let d = arr[idx];
        if (d === 0) continue;
        if (x > 0) d = Math.min(d, arr[idx - 1] + 1);
        if (z > 0) d = Math.min(d, arr[idx - size] + 1);
        if (x > 0 && z > 0) d = Math.min(d, arr[idx - size - 1] + 1.414);
        if (x < size - 1 && z > 0) d = Math.min(d, arr[idx - size + 1] + 1.414);
        arr[idx] = d;
      }
    }
    for (let z = size - 1; z >= 0; z -= 1) {
      for (let x = size - 1; x >= 0; x -= 1) {
        const idx = z * size + x;
        let d = arr[idx];
        if (d === 0) continue;
        if (x < size - 1) d = Math.min(d, arr[idx + 1] + 1);
        if (z < size - 1) d = Math.min(d, arr[idx + size] + 1);
        if (x < size - 1 && z < size - 1) d = Math.min(d, arr[idx + size + 1] + 1.414);
        if (x > 0 && z < size - 1) d = Math.min(d, arr[idx + size - 1] + 1.414);
        arr[idx] = d;
      }
    }
  };

  runChamfer(distIn);
  runChamfer(distOut);

  let maxInDist = 1.5;
  for (let i = 0; i < total; i += 1) {
    if (pathMask[i] && distIn[i] < INF && distIn[i] > maxInDist) {
      maxInDist = distIn[i];
    }
  }
  const refCenterDist = Math.min(maxInDist, 4.5);
  const refMaxWorldDist = Math.max(maxInDist * cellWorldSize, 0.22);

  const rgba = new Uint8Array(total * 4);
  for (let i = 0; i < total; i += 1) {
    const inside = pathMask[i] === 1;
    const din = inside ? distIn[i] : 0;
    const centerCompact = inside ? THREE.MathUtils.clamp((din - 0.65) / Math.max(refCenterDist - 0.5, 0.8), 0, 1) : 0;
    const edgeProx = inside ? THREE.MathUtils.clamp(1 - (din - 0.5) / 2.2, 0, 1) : 1;
    const normWorldInDist = inside ? THREE.MathUtils.clamp((din * cellWorldSize) / refMaxWorldDist, 0, 1) : 0;

    rgba[i * 4] = Math.round(centerCompact * 255);
    rgba[i * 4 + 1] = Math.round(edgeProx * 255);
    rgba[i * 4 + 2] = Math.round(normWorldInDist * 255);
    rgba[i * 4 + 3] = 255;
  }

  const pathMaskTexture = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  pathMaskTexture.minFilter = THREE.LinearFilter;
  pathMaskTexture.magFilter = THREE.LinearFilter;
  pathMaskTexture.wrapS = THREE.ClampToEdgeWrapping;
  pathMaskTexture.wrapT = THREE.ClampToEdgeWrapping;
  pathMaskTexture.needsUpdate = true;
  activeDynamicState.disposableTextures.push(pathMaskTexture);

  const sampleAt = (wx, wz) => {
    const gx = Math.round(THREE.MathUtils.clamp(((wx - minX) / spanX) * (size - 1), 0, size - 1));
    const gz = Math.round(THREE.MathUtils.clamp(((wz - minZ) / spanZ) * (size - 1), 0, size - 1));
    const idx = gz * size + gx;
    const inPath = pathMask[idx] === 1;
    const centerCompact = inPath
      ? THREE.MathUtils.clamp((distIn[idx] - 0.65) / Math.max(refCenterDist - 0.5, 0.8), 0, 1)
      : 0;
    const outsideDist = inPath ? 0 : distOut[idx] * cellWorldSize;
    return { inPath, centerCompact, outsideDist };
  };

  return {
    hasPath: true,
    bounds: new THREE.Vector4(minX, minZ, spanX, spanZ),
    pathMaskTexture,
    sampleAt,
    size,
    minX,
    minZ,
    spanX,
    spanZ,
    cellWorldSize,
    pathMask,
    distIn,
    refMaxWorldDist,
    boundarySegments: [],
    totalPerimeter: 0,
    blendWidth: Math.min(Math.max(refMaxWorldDist * 0.36, 0.11), 0.28),
  };
}

// Detect true topological boundary edges across MAT_CAMINHO meshes (excluding maquete outer cut borders)
// and stamp exact per-vertex distance to the nearest side edge into attribute `aEdgeDist`.
function preparePathBoundaryGeometry(pathMeshes, siteBox, pathData) {
  if (!pathMeshes || pathMeshes.length === 0 || !pathData?.hasPath) return;

  const spanX = Math.max(siteBox.max.x - siteBox.min.x, 0.1);
  const spanZ = Math.max(siteBox.max.z - siteBox.min.z, 0.1);
  const cutTol = Math.max(Math.max(spanX, spanZ) * 0.011, 0.042);

  // Weld vertices across SketchUp UV/smoothing splits at 0.5mm precision
  const quantScale = 2000;
  const keyOf = (x, y, z) =>
    `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;

  const edgeMap = new Map();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const registerEdge = (p0, k0, p1, k1, opp) => {
    if (k0 === k1) return;
    const swap = k0 > k1;
    const ek = swap ? `${k1}|${k0}` : `${k0}|${k1}`;
    const existing = edgeMap.get(ek);
    if (existing) {
      existing.count += 1;
      return;
    }
    edgeMap.set(ek, {
      count: 1,
      ax: swap ? p1.x : p0.x,
      ay: swap ? p1.y : p0.y,
      az: swap ? p1.z : p0.z,
      bx: swap ? p0.x : p1.x,
      by: swap ? p0.y : p1.y,
      bz: swap ? p0.z : p1.z,
      ox: opp.x,
      oz: opp.z,
    });
  };

  for (const mesh of pathMeshes) {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) continue;
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      const kA = keyOf(vA.x, vA.y, vA.z);
      const kB = keyOf(vB.x, vB.y, vB.z);
      const kC = keyOf(vC.x, vC.y, vC.z);

      registerEdge(vA, kA, vB, kB, vC);
      registerEdge(vB, kB, vC, kC, vA);
      registerEdge(vC, kC, vA, kA, vB);
    }
  }

  const isOnMaqueteCutFace = (ax, az, bx, bz) => {
    const onMinX = Math.abs(ax - siteBox.min.x) < cutTol && Math.abs(bx - siteBox.min.x) < cutTol;
    const onMaxX = Math.abs(ax - siteBox.max.x) < cutTol && Math.abs(bx - siteBox.max.x) < cutTol;
    const onMinZ = Math.abs(az - siteBox.min.z) < cutTol && Math.abs(bz - siteBox.min.z) < cutTol;
    const onMaxZ = Math.abs(az - siteBox.max.z) < cutTol && Math.abs(bz - siteBox.max.z) < cutTol;
    return onMinX || onMaxX || onMinZ || onMaxZ;
  };

  const boundarySegments = [];
  let totalPerimeter = 0;

  for (const e of edgeMap.values()) {
    if (e.count !== 1) continue;
    const dx = e.bx - e.ax;
    const dz = e.bz - e.az;
    const lenXZ = Math.hypot(dx, dz);
    if (lenXZ < 0.008) continue;
    if (isOnMaqueteCutFace(e.ax, e.az, e.bx, e.bz)) continue;

    // Horizontal unit normal pointing INWARD toward the owning triangle's opposite vertex
    let nx = -dz / lenXZ;
    let nz = dx / lenXZ;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    if ((e.ox - mx) * nx + (e.oz - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }

    boundarySegments.push({
      ax: e.ax,
      ay: e.ay,
      az: e.az,
      bx: e.bx,
      by: e.by,
      bz: e.bz,
      nx,
      nz,
      len: lenXZ,
      minX: Math.min(e.ax, e.bx),
      maxX: Math.max(e.ax, e.bx),
      minZ: Math.min(e.az, e.bz),
      maxZ: Math.max(e.az, e.bz),
    });
    totalPerimeter += lenXZ;
  }

  // Build lightweight 2D spatial hash for fast vertex-to-boundary distance queries
  const cellW = 0.45;
  const segGrid = new Map();
  for (let sIdx = 0; sIdx < boundarySegments.length; sIdx += 1) {
    const s = boundarySegments[sIdx];
    const gx0 = Math.floor(s.minX / cellW);
    const gx1 = Math.floor(s.maxX / cellW);
    const gz0 = Math.floor(s.minZ / cellW);
    const gz1 = Math.floor(s.maxZ / cellW);
    for (let gz = gz0; gz <= gz1; gz += 1) {
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const gk = `${gx},${gz}`;
        let bucket = segGrid.get(gk);
        if (!bucket) {
          bucket = [];
          segGrid.set(gk, bucket);
        }
        bucket.push(sIdx);
      }
    }
  }

  const distSqToSegXZ = (px, pz, s) => {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const lSq = dx * dx + dz * dz;
    if (lSq < 1e-8) return (px - s.ax) * (px - s.ax) + (pz - s.az) * (pz - s.az);
    const t = THREE.MathUtils.clamp(((px - s.ax) * dx + (pz - s.az) * dz) / lSq, 0, 1);
    const cx = s.ax + t * dx;
    const cz = s.az + t * dz;
    return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
  };

  const queryEdgeDistXZ = (wx, wz) => {
    if (boundarySegments.length === 0) return 1.0;
    const gx = Math.floor(wx / cellW);
    const gz = Math.floor(wz / cellW);
    let bestSq = Infinity;

    // Expand ring 0..2 in spatial hash; fall back to full scan only if empty
    for (let ring = 0; ring <= 2; ring += 1) {
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (ring > 0 && Math.abs(dx) < ring && Math.abs(dz) < ring) continue;
          const bucket = segGrid.get(`${gx + dx},${gz + dz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i += 1) {
            const dSq = distSqToSegXZ(wx, wz, boundarySegments[bucket[i]]);
            if (dSq < bestSq) bestSq = dSq;
          }
        }
      }
      if (bestSq < (ring + 0.5) * cellW * ((ring + 0.5) * cellW)) break;
    }

    if (!Number.isFinite(bestSq)) {
      for (let i = 0; i < boundarySegments.length; i += 1) {
        const dSq = distSqToSegXZ(wx, wz, boundarySegments[i]);
        if (dSq < bestSq) bestSq = dSq;
      }
    }
    return Math.sqrt(bestSq);
  };

  const interiorDists = [];
  const wp = new THREE.Vector3();

  for (const mesh of pathMeshes) {
    if (!mesh.geometry || !mesh.geometry.attributes?.position) continue;
    const geom = mesh.geometry.clone();
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    mesh.updateMatrixWorld(true);
    const pos = geom.attributes.position;
    const edgeDistArr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i += 1) {
      wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = queryEdgeDistXZ(wp.x, wp.z);
      edgeDistArr[i] = d;
      if (d > 0.035) interiorDists.push(d);
    }

    geom.setAttribute('aEdgeDist', new THREE.BufferAttribute(edgeDistArr, 1));
    mesh.geometry.dispose();
    mesh.geometry = geom;
  }

  interiorDists.sort((a, b) => a - b);
  const p75HalfWidth =
    interiorDists.length > 0
      ? interiorDists[Math.floor(interiorDists.length * 0.75)]
      : pathData.refMaxWorldDist * 0.72;
  const effectiveHalfWidth = Math.max(p75HalfWidth, pathData.refMaxWorldDist * 0.65, 0.16);
  const blendWidth = THREE.MathUtils.clamp(effectiveHalfWidth * 0.44, 0.09, 0.27);

  pathData.boundarySegments = boundarySegments;
  pathData.totalPerimeter = totalPerimeter;
  pathData.refHalfWidth = effectiveHalfWidth;
  pathData.blendWidth = blendWidth;
}

// World-space triplanar Compacted Dirt Trail material (MAT_CAMINHO)
// Warm brown earth (#8a7056..#6b543f), lighter compacted foot-worn center & organic border blend into MAT_GRAMA
function createPathMaterial(pathData, groundPalette = null) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });

  const grassCol = (groundPalette?.grassColor || new THREE.Color(0x526b36)).clone();
  const blendWidth = pathData?.blendWidth ?? 0.18;
  const maxMaskWorldDist = pathData?.refMaxWorldDist ?? 0.45;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPathMap = { value: pathTextures.map };
    shader.uniforms.uPathBump = { value: pathTextures.bumpMap };
    shader.uniforms.uPathRough = { value: pathTextures.roughnessMap };
    shader.uniforms.uPathMask = { value: pathData?.hasPath ? pathData.pathMaskTexture : emptyHydrologyTexture };
    shader.uniforms.uPathBounds = { value: pathData?.hasPath ? pathData.bounds : new THREE.Vector4(-5, -5, 10, 10) };
    shader.uniforms.uPathBlendWidth = { value: blendWidth };
    shader.uniforms.uPathMaxWorldDist = { value: maxMaskWorldDist };
    shader.uniforms.uGrassColor = { value: grassCol };
    shader.uniforms.uTerrainAlbedo = { value: terrainTextures.map };
    shader.uniforms.uTerrainRough = { value: terrainTextures.roughnessMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aEdgeDist;
        varying vec3 vPathWorldPos;
        varying vec3 vPathWorldNormal;
        varying float vPathEdgeDist;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosPath = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosPath = instanceMatrix * wPosPath;
        #endif
        wPosPath = modelMatrix * wPosPath;
        vPathWorldPos = wPosPath.xyz;
        vPathWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vPathEdgeDist = aEdgeDist;
        vec4 mvPosition = viewMatrix * wPosPath;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uPathMap;
        uniform sampler2D uPathBump;
        uniform sampler2D uPathRough;
        uniform sampler2D uPathMask;
        uniform vec4 uPathBounds;
        uniform float uPathBlendWidth;
        uniform float uPathMaxWorldDist;
        uniform vec3 uGrassColor;
        uniform sampler2D uTerrainAlbedo;
        uniform sampler2D uTerrainRough;
        varying vec3 vPathWorldPos;
        varying vec3 vPathWorldNormal;
        varying float vPathEdgeDist;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 ptN = normalize( vPathWorldNormal );
        vec3 ptTex = sampleTriplanarRGB( uPathMap, vPathWorldPos, ptN, 1.32 );
        float ptMacro = fbm2D( vPathWorldPos.xz * 0.78 + vec2( 7.4, 15.1 ) );

        vec2 ptMaskUv = clamp( ( vPathWorldPos.xz - uPathBounds.xy ) / uPathBounds.zw, 0.0, 1.0 );
        vec4 ptMaskData = texture2D( uPathMask, ptMaskUv );

        // Combine exact topological vertex edge distance (aEdgeDist) with distance-field fallback
        // so both fine terrain meshes and coarse 2-edge SketchUp ribbon strips preserve a crisp center
        // while never falsely bleeding grass onto maquete outer cut borders.
        float maskEdgeDist = ptMaskData.b * uPathMaxWorldDist;
        float effectiveEdgeDist = max( vPathEdgeDist, maskEdgeDist );

        // Lighter, sun-baked compacted center worn smooth by foot traffic
        float ptCenter = smoothstep( 0.16, 0.84, ptMaskData.r + ( ptMacro - 0.5 ) * 0.22 );
        vec3 ptCol = ptTex * mix( 0.92, 1.07, ptMacro );
        vec3 compactedTint = ptCol * 1.13 + vec3( 0.038, 0.030, 0.020 );
        ptCol = mix( ptCol, compactedTint, ptCenter * 0.68 );

        // Multi-octave world-space FBM noise breaks up the geometric border into irregular organic lobes
        float edgeN1 = fbm2D( vPathWorldPos.xz * 2.15 + vec2( 11.4, -6.2 ) );
        float edgeN2 = fbm2D( vPathWorldPos.xz * 5.6 + vec2( -4.3, 19.7 ) );
        float edgeN3 = fbm2D( vPathWorldPos.xz * 12.8 + vec2( 2.9, 8.1 ) );
        float edgeWarp = ( edgeN1 - 0.5 ) * 0.62 + ( edgeN2 - 0.5 ) * 0.28 + ( edgeN3 - 0.5 ) * 0.14;

        float normEdge = effectiveEdgeDist / max( uPathBlendWidth, 0.06 );
        // Smooth organic encroachment at outer edge, guaranteed 0 along the compacted trail centerline
        float ptGrassBlend = ( 1.0 - smoothstep( 0.0, 1.18, normEdge + edgeWarp * 0.92 ) )
          * ( 1.0 - smoothstep( 0.26, 0.70, ptCenter ) );
        ptGrassBlend = smoothstep( 0.06, 0.94, ptGrassBlend );

        // Exact world-space MAT_GRAMA base color/texture formula so the border seam vanishes seamlessly
        float gMacro = fbm2D( vPathWorldPos.xz * 0.92 );
        float gFine = fbm2D( vPathWorldPos.xz * 6.2 + vec2( -9.1, 4.4 ) );
        vec3 gTriEarth = sampleTriplanarRGB( uTerrainAlbedo, vPathWorldPos, ptN, 0.72 );
        vec3 gLush = uGrassColor * vec3( 1.12, 1.10, 0.90 );
        vec3 gOlive = uGrassColor * vec3( 0.76, 0.80, 0.66 );
        vec3 matchGrassCol = mix( gOlive, gLush, smoothstep( 0.22, 0.78, gMacro * 0.65 + gFine * 0.35 ) );
        matchGrassCol = mix( matchGrassCol, matchGrassCol * vec3( 0.86, 0.80, 0.66 ), ( 1.0 - gMacro ) * 0.22 );
        matchGrassCol *= mix( 0.88, 1.06, gTriEarth.g );

        // Subtle dark transitional loam rim between compacted dirt and encroaching grass
        float loamRim = smoothstep( 0.14, 0.52, ptGrassBlend ) * ( 1.0 - smoothstep( 0.52, 0.90, ptGrassBlend ) );
        ptCol = mix( ptCol, ptCol * vec3( 0.76, 0.72, 0.65 ), loamRim * 0.45 );
        ptCol = mix( ptCol, matchGrassCol, ptGrassBlend );

        diffuseColor.rgb *= ptCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float ptR = sampleTriplanarR( uPathRough, vPathWorldPos, ptN, 1.32 );
        float gR = sampleTriplanarR( uTerrainRough, vPathWorldPos, ptN, 0.72 );
        float pathRough = clamp( ptR * mix( 0.96, 1.04, ptMacro ) - ptCenter * 0.08, 0.76, 0.97 );
        float grassRough = clamp( 0.92 * mix( 0.86, 1.06, gR ), 0.80, 0.97 );
        roughnessFactor = mix( pathRough, grassRough, ptGrassBlend );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float ptBumpH = sampleTriplanarR( uPathBump, vPathWorldPos, ptN, 1.42 );
        float ptBumpAmt = mix( 0.030, 0.020, ptCenter * 0.65 ) * ( 1.0 - ptGrassBlend * 0.65 );
        normal = applyTriplanarBump( -vViewPosition, normal, ptBumpH, ptBumpAmt );`
      );
  };
  mat.customProgramCacheKey = () => 'world-dirt-path-v2';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// Neutral architectural clay shader for MAT_CAMINHO in Maquete Branca mode:
// Preserves clean trail legibility (#dad5cb) while softly feathering organic edges into #edeae2 ground.
function createClayPathMaterial(pathData) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.91,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });

  const blendWidth = pathData?.blendWidth ?? 0.18;
  const maxMaskWorldDist = pathData?.refMaxWorldDist ?? 0.45;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPathMask = { value: pathData?.hasPath ? pathData.pathMaskTexture : emptyHydrologyTexture };
    shader.uniforms.uPathBounds = { value: pathData?.hasPath ? pathData.bounds : new THREE.Vector4(-5, -5, 10, 10) };
    shader.uniforms.uPathBlendWidth = { value: blendWidth };
    shader.uniforms.uPathMaxWorldDist = { value: maxMaskWorldDist };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aEdgeDist;
        varying vec3 vClayPathWorldPos;
        varying float vClayPathEdgeDist;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosCP = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosCP = instanceMatrix * wPosCP;
        #endif
        wPosCP = modelMatrix * wPosCP;
        vClayPathWorldPos = wPosCP.xyz;
        vClayPathEdgeDist = aEdgeDist;
        vec4 mvPosition = viewMatrix * wPosCP;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uPathMask;
        uniform vec4 uPathBounds;
        uniform float uPathBlendWidth;
        uniform float uPathMaxWorldDist;
        varying vec3 vClayPathWorldPos;
        varying float vClayPathEdgeDist;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 cpUv = clamp( ( vClayPathWorldPos.xz - uPathBounds.xy ) / uPathBounds.zw, 0.0, 1.0 );
        vec4 cpMask = texture2D( uPathMask, cpUv );
        float cpEffDist = max( vClayPathEdgeDist, cpMask.b * uPathMaxWorldDist );
        float cpN1 = fbm2D( vClayPathWorldPos.xz * 2.15 + vec2( 11.4, -6.2 ) );
        float cpN2 = fbm2D( vClayPathWorldPos.xz * 5.6 + vec2( -4.3, 19.7 ) );
        float cpWarp = ( cpN1 - 0.5 ) * 0.55 + ( cpN2 - 0.5 ) * 0.25;
        float cpNormEdge = cpEffDist / max( uPathBlendWidth, 0.06 );
        float cpEdgeBlend = ( 1.0 - smoothstep( 0.0, 1.15, cpNormEdge + cpWarp * 0.85 ) )
          * ( 1.0 - smoothstep( 0.28, 0.72, cpMask.r ) );
        vec3 clayPathBase = vec3( 0.845, 0.824, 0.785 );
        vec3 clayGroundCol = vec3( 0.929, 0.918, 0.886 );
        diffuseColor.rgb *= mix( clayPathBase, clayGroundCol, smoothstep( 0.08, 0.92, cpEdgeBlend ) );`
      );
  };
  mat.customProgramCacheKey = () => 'clay-dirt-path-v1';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// World-space vertical dark bark material (MAT_TRONCO) with subtle base darkening near ground
function createDarkBarkMaterial(baseY, heightSpan) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBarkMap = { value: barkTextures.map };
    shader.uniforms.uBarkBump = { value: barkTextures.bumpMap };
    shader.uniforms.uBarkRough = { value: barkTextures.roughnessMap };
    shader.uniforms.uTrunkBaseY = { value: baseY };
    shader.uniforms.uTrunkSpan = { value: Math.max(heightSpan, 0.25) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBarkWorldPos;
        varying vec3 vBarkWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosDkB = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosDkB = instanceMatrix * wPosDkB;
        #endif
        wPosDkB = modelMatrix * wPosDkB;
        vBarkWorldPos = wPosDkB.xyz;
        vBarkWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosDkB;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uBarkMap;
        uniform sampler2D uBarkBump;
        uniform sampler2D uBarkRough;
        uniform float uTrunkBaseY;
        uniform float uTrunkSpan;
        varying vec3 vBarkWorldPos;
        varying vec3 vBarkWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bkN = normalize( vBarkWorldNormal );
        vec3 bkPosScaled = vec3( vBarkWorldPos.x * 2.4, vBarkWorldPos.y * 1.15, vBarkWorldPos.z * 2.4 );
        vec3 bkCol = sampleTriplanarRGB( uBarkMap, bkPosScaled, bkN, 1.0 );
        float bkBaseNoise = fbm2D( vBarkWorldPos.xz * 3.8 + vec2( vBarkWorldPos.y * 1.6, 4.2 ) );
        float hAboveRoot = clamp( ( vBarkWorldPos.y - uTrunkBaseY ) / uTrunkSpan, 0.0, 1.0 );
        float rootDark = ( 1.0 - smoothstep( 0.0, 0.26, hAboveRoot + ( bkBaseNoise - 0.5 ) * 0.08 ) );
        bkCol *= mix( 1.0, 0.74, rootDark );
        diffuseColor.rgb *= bkCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float bkR = sampleTriplanarR( uBarkRough, bkPosScaled, bkN, 1.0 );
        roughnessFactor = clamp( mix( bkR, 0.97, rootDark * 0.65 ), 0.82, 0.98 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float bkBumpH = sampleTriplanarR( uBarkBump, bkPosScaled, bkN, 1.0 );
        normal = applyTriplanarBump( -vViewPosition, normal, bkBumpH, 0.032 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-dark-bark-v1';
  mat.needsUpdate = true;
  return mat;
}

// World-space pale Birch / Eucalyptus bark material (MAT_TRONCO_CLARO / TRONCO_CLARO_)
// Zero stretching on thin branches + darker rougher corky bark near the roots
function createLightBarkMaterial(baseY, heightSpan) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLightBarkMap = { value: lightBarkTextures.map };
    shader.uniforms.uLightBarkBump = { value: lightBarkTextures.bumpMap };
    shader.uniforms.uLightBarkRough = { value: lightBarkTextures.roughnessMap };
    shader.uniforms.uTrunkBaseY = { value: baseY };
    shader.uniforms.uTrunkSpan = { value: Math.max(heightSpan, 0.25) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLBarkWorldPos;
        varying vec3 vLBarkWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosLtB = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosLtB = instanceMatrix * wPosLtB;
        #endif
        wPosLtB = modelMatrix * wPosLtB;
        vLBarkWorldPos = wPosLtB.xyz;
        vLBarkWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosLtB;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uLightBarkMap;
        uniform sampler2D uLightBarkBump;
        uniform sampler2D uLightBarkRough;
        uniform float uTrunkBaseY;
        uniform float uTrunkSpan;
        varying vec3 vLBarkWorldPos;
        varying vec3 vLBarkWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 lbN = normalize( vLBarkWorldNormal );
        // Horizontal wrap in world coordinates so birch lenticels stay horizontal and never stretch on thin twigs
        vec3 lbBlend = pow( abs( lbN ), vec3( 4.0 ) );
        lbBlend /= max( lbBlend.x + lbBlend.y + lbBlend.z, 0.0001 );
        vec2 lbUvX = vec2( vLBarkWorldPos.z * 2.1, vLBarkWorldPos.y * 1.45 );
        vec2 lbUvZ = vec2( vLBarkWorldPos.x * 2.1, vLBarkWorldPos.y * 1.45 );
        vec2 lbUvY = vec2( vLBarkWorldPos.x * 2.1, vLBarkWorldPos.z * 2.1 );

        vec3 lbCol = texture2D( uLightBarkMap, lbUvX ).rgb * lbBlend.x
                   + texture2D( uLightBarkMap, lbUvY ).rgb * lbBlend.y
                   + texture2D( uLightBarkMap, lbUvZ ).rgb * lbBlend.z;

        float lbNoise = fbm2D( vLBarkWorldPos.xz * 4.5 + vec2( vLBarkWorldPos.y * 2.2, 9.1 ) );
        float lbHeight = clamp( ( vLBarkWorldPos.y - uTrunkBaseY ) / uTrunkSpan, 0.0, 1.0 );
        // Darker, rougher corky root collar near the base of birch/eucalyptus trunks
        float lbRootMask = 1.0 - smoothstep( 0.0, 0.22, lbHeight + ( lbNoise - 0.5 ) * 0.09 );
        vec3 corkyRootCol = vec3( 0.34, 0.31, 0.27 ) * mix( 0.85, 1.12, lbNoise );
        lbCol = mix( lbCol, corkyRootCol, lbRootMask * 0.72 );
        diffuseColor.rgb *= lbCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float lbR = texture2D( uLightBarkRough, lbUvX ).r * lbBlend.x
                  + texture2D( uLightBarkRough, lbUvY ).r * lbBlend.y
                  + texture2D( uLightBarkRough, lbUvZ ).r * lbBlend.z;
        roughnessFactor = clamp( mix( lbR, 0.96, lbRootMask * 0.78 ), 0.74, 0.98 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float lbB = texture2D( uLightBarkBump, lbUvX ).r * lbBlend.x
                  + texture2D( uLightBarkBump, lbUvY ).r * lbBlend.y
                  + texture2D( uLightBarkBump, lbUvZ ).r * lbBlend.z;
        float lbBumpAmt = mix( 0.022, 0.044, lbRootMask );
        normal = applyTriplanarBump( -vViewPosition, normal, lbB, lbBumpAmt );`
      );
  };
  mat.customProgramCacheKey = () => 'world-light-birch-bark-v1';
  mat.needsUpdate = true;
  return mat;
}

// Grass & wildflower geometry/materials extracted to js/grass.js (createGrassSystem)

// Curved multi-segment riparian marsh reed / sedge tuft scaled for architectural site proportions
function createReedGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];
  const baseColor = new THREE.Color(0x283a19);
  const midColor = new THREE.Color(0x4a622a);
  const tipColor = new THREE.Color(0x7c8f46);

  const stalkCount = 7;
  for (let b = 0; b < stalkCount; b += 1) {
    const angle = (b / stalkCount) * Math.PI * 2 + (b % 2) * 0.32;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const perpX = -sinA;
    const perpZ = cosA;

    const halfW0 = 0.0046;
    const halfW1 = 0.0028;
    const h = 0.135 + (b % 3) * 0.036 + ((b * 7) % 4) * 0.009;
    const hMid = h * 0.56;
    const offsetR = b === 0 ? 0.003 : 0.011 + (b % 2) * 0.008;
    const leanMid = 0.014 + (b % 3) * 0.009;
    const leanTip = leanMid * 2.55 + (b % 2) * 0.014;

    const cx = cosA * offsetR;
    const cz = sinA * offsetR;
    const mx = cx + cosA * leanMid;
    const mz = cz + sinA * leanMid;
    const tx = cx + cosA * leanTip;
    const tz = cz + sinA * leanTip;

    // Soft upward-tilted normal for smooth sun response
    const nx = cosA * 0.25;
    const ny = 0.94;
    const nz = sinA * 0.25;

    // Lower quad (2 triangles)
    const bLx = cx - halfW0 * perpX;
    const bLz = cz - halfW0 * perpZ;
    const bRx = cx + halfW0 * perpX;
    const bRz = cz + halfW0 * perpZ;
    const mLx = mx - halfW1 * perpX;
    const mLz = mz - halfW1 * perpZ;
    const mRx = mx + halfW1 * perpX;
    const mRz = mz + halfW1 * perpZ;

    positions.push(
      bLx, 0, bLz,
      bRx, 0, bRz,
      mRx, hMid, mRz,
      bLx, 0, bLz,
      mRx, hMid, mRz,
      mLx, hMid, mLz,
      // Upper tapered arching tip (1 triangle)
      mLx, hMid, mLz,
      mRx, hMid, mRz,
      tx, h, tz
    );

    for (let k = 0; k < 9; k += 1) {
      normals.push(nx, ny, nz);
    }

    colors.push(
      baseColor.r, baseColor.g, baseColor.b,
      baseColor.r, baseColor.g, baseColor.b,
      midColor.r, midColor.g, midColor.b,
      baseColor.r, baseColor.g, baseColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      tipColor.r, tipColor.g, tipColor.b
    );
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

// Architectural riparian cattail (taboa) cluster: olive stalks, flanking sword leaves & reddish-brown cigar spikes
function createCattailGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];

  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, cA, cB, cC, nx, ny, nz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b);
  };

  const pushTube = (x0, y0, z0, x1, y1, z1, r0, r1, sides, colBot, colTop) => {
    for (let s = 0; s < sides; s += 1) {
      const a0 = (s / sides) * Math.PI * 2;
      const a1 = ((s + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const nx = (c0 + c1) * 0.5;
      const nz = (s0 + s1) * 0.5;
      const nLen = Math.hypot(nx, nz) || 1;
      const fnx = nx / nLen;
      const fnz = nz / nLen;

      const p00x = x0 + c0 * r0;
      const p00z = z0 + s0 * r0;
      const p01x = x0 + c1 * r0;
      const p01z = z0 + s1 * r0;
      const p10x = x1 + c0 * r1;
      const p10z = z1 + s1 * r1;
      const p11x = x1 + c1 * r1;
      const p11z = z1 + s1 * r1;

      pushTri(p00x, y0, p00z, p01x, y0, p01z, p11x, y1, p11z, colBot, colBot, colTop, fnx, 0.12, fnz);
      pushTri(p00x, y0, p00z, p11x, y1, p11z, p10x, y1, p10z, colBot, colTop, colTop, fnx, 0.12, fnz);
    }
  };

  const stemBot = new THREE.Color(0x2f431d);
  const stemTop = new THREE.Color(0x5b6f35);
  const spikeDark = new THREE.Color(0x5c2b18);
  const spikeWarm = new THREE.Color(0x8a4224);
  const spikeTip = new THREE.Color(0x7c7448);
  const leafBase = new THREE.Color(0x293b1a);
  const leafMid = new THREE.Color(0x4c642b);
  const leafTip = new THREE.Color(0x758843);

  // Two natural staggered cattail stalks with velvety cylindrical reddish-brown spikes
  const stalks = [
    { ox: -0.008, oz: 0.006, lx: -0.022, lz: 0.015, h: 0.255, spikeR: 0.0094, spikeLen: 0.056 },
    { ox: 0.012, oz: -0.007, lx: 0.028, lz: -0.018, h: 0.205, spikeR: 0.0082, spikeLen: 0.046 },
  ];

  for (const st of stalks) {
    const spikeBotT = 0.66;
    const spikeTopT = Math.min(0.92, spikeBotT + st.spikeLen / st.h);
    const sbx = st.ox + st.lx * spikeBotT;
    const sby = st.h * spikeBotT;
    const sbz = st.oz + st.lz * spikeBotT;
    const smx = st.ox + st.lx * ((spikeBotT + spikeTopT) * 0.5);
    const smy = st.h * ((spikeBotT + spikeTopT) * 0.5);
    const smz = st.oz + st.lz * ((spikeBotT + spikeTopT) * 0.5);
    const stx = st.ox + st.lx * spikeTopT;
    const sty = st.h * spikeTopT;
    const stz = st.oz + st.lz * spikeTopT;
    const tipX = st.ox + st.lx * 1.04;
    const tipY = st.h + 0.024;
    const tipZ = st.oz + st.lz * 1.04;

    // Slender olive-green stem
    pushTube(st.ox, 0, st.oz, sbx, sby, sbz, 0.0036, 0.0026, 4, stemBot, stemTop);
    // Plump reddish-brown cattail cigar spike (rounded bottom/top shoulders)
    pushTube(sbx, sby, sbz, smx, smy, smz, st.spikeR * 0.72, st.spikeR, 6, spikeDark, spikeWarm);
    pushTube(smx, smy, smz, stx, sty, stz, st.spikeR, st.spikeR * 0.68, 6, spikeWarm, spikeDark);
    // Pointed upper spike needle
    pushTube(stx, sty, stz, tipX, tipY, tipZ, 0.0024, 0.0005, 4, spikeTip, leafTip);
  }

  // Four narrow sword-like flanking leaves hugging the cattail base
  const leafAngles = [0.35, 1.95, 3.65, 5.15];
  for (let i = 0; i < leafAngles.length; i += 1) {
    const ang = leafAngles[i];
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const perpX = -sinA;
    const perpZ = cosA;

    const h = 0.165 + (i % 2) * 0.042;
    const hMid = h * 0.54;
    const halfW0 = 0.0052;
    const halfW1 = 0.0031;
    const cx = cosA * 0.012;
    const cz = sinA * 0.012;
    const mx = cx + cosA * 0.022;
    const mz = cz + sinA * 0.022;
    const tx = cx + cosA * 0.062;
    const tz = cz + sinA * 0.062;
    const nx = cosA * 0.25;
    const nz = sinA * 0.25;

    const bLx = cx - halfW0 * perpX;
    const bLz = cz - halfW0 * perpZ;
    const bRx = cx + halfW0 * perpX;
    const bRz = cz + halfW0 * perpZ;
    const mLx = mx - halfW1 * perpX;
    const mLz = mz - halfW1 * perpZ;
    const mRx = mx + halfW1 * perpX;
    const mRz = mz + halfW1 * perpZ;

    pushTri(bLx, 0, bLz, bRx, 0, bRz, mRx, hMid, mRz, leafBase, leafBase, leafMid, nx, 0.94, nz);
    pushTri(bLx, 0, bLz, mRx, hMid, mRz, mLx, hMid, mLz, leafBase, leafMid, leafMid, nx, 0.94, nz);
    pushTri(mLx, hMid, mLz, mRx, hMid, mRz, tx, h, tz, leafMid, leafMid, leafTip, nx, 0.94, nz);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

// Instanced grass & wildflower scatter extracted to js/grass.js (grassSystem.scatter)

// Stylized animated butterflies hovering over MAT_GRAMA flower patches (solar-synced, hidden in Maquete Branca)
function createButterflySystem(flowerPatches, parentGroup) {
  if (!flowerPatches || flowerPatches.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'ProceduralMeadowButterflies';
  parentGroup.add(group);

  // Sculpted stylized butterfly wing geometry (forewing + hindwing, anchored along central body x = 0)
  const buildWingGeometry = (sideSign) => {
    const s = sideSign; // -1 = left, +1 = right
    const verts = new Float32Array([
      // Forewing upper lobe (2 tris)
      0, 0, 0.004,
      s * 0.024, 0.002, 0.015,
      s * 0.028, 0.001, -0.002,
      0, 0, 0.004,
      s * 0.028, 0.001, -0.002,
      0, 0, -0.004,
      // Hindwing rounded lower lobe (2 tris)
      0, 0, -0.003,
      s * 0.021, 0.0005, -0.004,
      s * 0.015, 0, -0.017,
      0, 0, -0.003,
      s * 0.015, 0, -0.017,
      0, 0, -0.013,
    ]);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geom.computeVertexNormals();
    return geom;
  };

  const leftWingGeo = buildWingGeometry(-1);
  const rightWingGeo = buildWingGeometry(1);
  const bodyGeo = new THREE.BoxGeometry(0.0036, 0.0036, 0.022);

  // Delicate architectural butterfly palette: pale yellow, cream white, sky blue & monarch orange
  const wingPalette = [
    0xf6e58d, // Pale meadow yellow
    0xf5f3ec, // Delicate cabbage white
    0x85c8f0, // Soft sky blue
    0xeb8a36, // Monarch warm orange
    0xf3d77c, // Warm buttercup
    0xf8f6f0, // Soft pearl white
  ];

  const butterflyCount = THREE.MathUtils.clamp(Math.round(flowerPatches.length * 1.15), 10, 18);
  const butterflies = [];
  const baseScale = THREE.MathUtils.clamp(modelRadius * 0.16, 0.72, 1.35);

  for (let i = 0; i < butterflyCount; i += 1) {
    const patch = flowerPatches[i % flowerPatches.length];
    const wingHex = wingPalette[i % wingPalette.length];

    const wingMat = new THREE.MeshStandardMaterial({
      color: wingHex,
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1.0,
      envMapIntensity: 0.32,
    });
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2e2a26,
      roughness: 0.85,
      metalness: 0.0,
      transparent: true,
      opacity: 1.0,
    });

    const bRoot = new THREE.Group();
    bRoot.name = `Butterfly_${i + 1}`;

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    bodyMesh.receiveShadow = false;
    bodyMesh.userData.isButterfly = true;
    bodyMesh.userData.originalMaterial = bodyMat;
    bRoot.add(bodyMesh);

    const leftPivot = new THREE.Group();
    const leftMesh = new THREE.Mesh(leftWingGeo, wingMat);
    leftMesh.castShadow = false;
    leftMesh.receiveShadow = false;
    leftMesh.userData.isButterfly = true;
    leftMesh.userData.originalMaterial = wingMat;
    leftPivot.add(leftMesh);
    bRoot.add(leftPivot);

    const rightPivot = new THREE.Group();
    const rightMesh = new THREE.Mesh(rightWingGeo, wingMat);
    rightMesh.castShadow = false;
    rightMesh.receiveShadow = false;
    rightMesh.userData.isButterfly = true;
    rightMesh.userData.originalMaterial = wingMat;
    rightPivot.add(rightMesh);
    bRoot.add(rightPivot);

    const s = baseScale * (0.82 + seededNoise2D(i * 5.1, 3.7) * 0.42);
    bRoot.scale.setScalar(s);
    group.add(bRoot);

    const rSeed = seededNoise2D(i * 7.3 + 2.1, 11.9);
    const hSeed = seededNoise2D(i * 3.9 + 8.4, 5.2);

    butterflies.push({
      root: bRoot,
      leftPivot,
      rightPivot,
      materials: [wingMat, bodyMat],
      patchIdx: i % flowerPatches.length,
      orbitRx: Math.max(0.28, patch.radius + 0.25 + rSeed * 0.55),
      orbitRz: Math.max(0.28, patch.radius + 0.22 + seededNoise2D(i * 6.7, 19.3) * 0.52),
      baseAlt: THREE.MathUtils.lerp(0.24, 0.72, hSeed), // flights span 0.15..0.90 above flower patches
      altAmp: 0.08 + seededNoise2D(i * 4.1, 14.2) * 0.12,
      freqX: 0.42 + (i % 4) * 0.09,
      freqZ: 0.58 + ((i + 2) % 4) * 0.11,
      freqY: 0.85 + (i % 3) * 0.24,
      phaseX: i * 1.37,
      phaseZ: i * 2.11 + 0.8,
      phaseY: i * 1.73,
      flapPhase: i * 2.4,
      flapSpeed: 12.5 + (i % 5) * 1.15,
      state: 'fly', // 'fly' | 'descend' | 'perch' | 'ascend'
      stateTimer: 4.5 + (i * 1.9) % 7.0,
      stateDuration: 1.0,
      perchPos: new THREE.Vector3(),
      flySnapPos: new THREE.Vector3(),
      prevPos: patch.center.clone().add(new THREE.Vector3(0, 0.35, 0)),
    });
  }

  const _targetPos = new THREE.Vector3();
  const _vel = new THREE.Vector3();
  const _look = new THREE.Vector3();

  function computeFlightPoint(b, t, outVec) {
    const patch = flowerPatches[b.patchIdx];
    const wx =
      patch.center.x +
      Math.sin(t * b.freqX + b.phaseX) * b.orbitRx +
      Math.sin(t * b.freqX * 2.15 + b.phaseZ) * b.orbitRx * 0.26;
    const wz =
      patch.center.z +
      Math.cos(t * b.freqZ + b.phaseZ) * b.orbitRz +
      Math.sin(t * b.freqZ * 1.85 - b.phaseX) * b.orbitRz * 0.24;
    const wy =
      patch.center.y +
      THREE.MathUtils.clamp(
        b.baseAlt + Math.sin(t * b.freqY + b.phaseY) * b.altAmp + Math.cos(t * 1.7 + b.phaseX) * 0.05,
        0.15,
        0.90
      );
    return outVec.set(wx, wy, wz);
  }

  function update(dt, elapsedSec, sunElevationDeg, clayActive, enabled, particlesMult = 1.0) {
    // Active only during daylight (smooth fade-out near dusk/night), hidden in Maquete Branca
    const dayVis = THREE.MathUtils.smoothstep(sunElevationDeg, -1.5, 5.5);
    const mult = THREE.MathUtils.clamp(Number(particlesMult ?? 1.0), 0, 1);
    const visibleCount = mult <= 0 ? 0 : Math.max(1, Math.round(butterflies.length * mult));
    const active = Boolean(enabled) && !clayActive && dayVis > 0.015 && visibleCount > 0;
    group.visible = active;
    if (!active) return;

    for (let i = 0; i < butterflies.length; i += 1) {
      const b = butterflies[i];
      if (i >= visibleCount) {
        b.root.visible = false;
        continue;
      }
      b.root.visible = true;

      // Sync smooth solar fade-out opacity
      for (const m of b.materials) {
        m.opacity = dayVis;
      }

      if (dt > 0) {
        b.stateTimer -= dt;
        if (b.state === 'fly' && b.stateTimer <= 0) {
          // Pick a nearby flower bloom to briefly alight on
          const patch = flowerPatches[b.patchIdx];
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * Math.min(patch.radius, 0.35);
          b.perchPos.set(
            patch.center.x + Math.cos(a) * r,
            patch.center.y + 0.075 + Math.random() * 0.045,
            patch.center.z + Math.sin(a) * r
          );
          b.flySnapPos.copy(b.root.position);
          b.state = 'descend';
          b.stateDuration = 1.05;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'descend' && b.stateTimer <= 0) {
          b.state = 'perch';
          b.stateDuration = 1.4 + Math.random() * 1.9;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'perch' && b.stateTimer <= 0) {
          // Occasionally hop to another flower patch upon takeoff
          if (flowerPatches.length > 1 && Math.random() < 0.35) {
            b.patchIdx = (b.patchIdx + 1 + Math.floor(Math.random() * (flowerPatches.length - 1))) % flowerPatches.length;
          }
          b.state = 'ascend';
          b.stateDuration = 1.1;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'ascend' && b.stateTimer <= 0) {
          b.state = 'fly';
          b.stateTimer = 5.5 + Math.random() * 6.5;
        }
      }

      computeFlightPoint(b, elapsedSec, _targetPos);

      if (b.state === 'descend') {
        const p = 1 - THREE.MathUtils.clamp(b.stateTimer / b.stateDuration, 0, 1);
        const eased = p * p * (3 - 2 * p);
        _targetPos.lerpVectors(b.flySnapPos, b.perchPos, eased);
      } else if (b.state === 'perch') {
        _targetPos.copy(b.perchPos);
      } else if (b.state === 'ascend') {
        const p = 1 - THREE.MathUtils.clamp(b.stateTimer / b.stateDuration, 0, 1);
        const eased = p * p * (3 - 2 * p);
        _targetPos.lerpVectors(b.perchPos, _targetPos, eased);
      }

      _vel.subVectors(_targetPos, b.prevPos);
      b.root.position.copy(_targetPos);

      if (b.state !== 'perch' && _vel.lengthSq() > 1e-8) {
        _look.copy(_targetPos).add(_vel);
        b.root.lookAt(_look);
      }
      b.prevPos.copy(_targetPos);

      // Smooth sinusoidal wing flapping (lively in flight, slow gentle breathing when perched on a flower)
      const rate = b.state === 'perch' ? 2.6 : b.flapSpeed;
      b.flapPhase += dt * rate;
      const flapAngle =
        b.state === 'perch'
          ? 0.25 + (Math.sin(b.flapPhase) * 0.5 + 0.5) * 0.78
          : Math.sin(b.flapPhase) * 0.88;
      b.leftPivot.rotation.z = -flapAngle;
      b.rightPivot.rotation.z = flapAngle;
    }
  }

  // Initial pose placement
  update(0, 0, solarState.lastElevationDeg, isClayMode, activeProjectConfig.borboletas);

  return {
    group,
    count: butterflies.length,
    update,
  };
}

// Low-poly slightly flattened & organically sculpted stone/pebble geometry for MAT_CAMINHO edges
function createPathStoneGeometry() {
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
function scatterPathBorderDetails(pathMeshes, grassMeshes, pathData, parentGroup) {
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
    activeDynamicState.grassObjects.push(instBorderGrass);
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

// Scatter submerged/wet-shore pebbles and organic spaced riparian clusters (reeds + cattails) directly astride BOTH margins
function scatterShorelineDetails(terrainMeshes, hydro, parentGroup, waterBankData = null, waterMeshes = null) {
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
    const instPebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMaterial, pebbleEntries.length);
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
    instPebbles.userData.originalMaterial = pebbleMaterial;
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
    attachWindShader(reedMat, { amplitude: 0.028, heightRef: 0.18, mode: 'grass' });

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
    attachWindShader(cattailMat, { amplitude: 0.032, heightRef: 0.24, mode: 'grass' });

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

// Lightweight 3-plane angled leaf-cluster geometry (6 tris/cluster, spherical soft normals)
function createFoliageClusterGeometry() {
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

// Broadleaf foliage material with smooth radial canopy normals (no dark backfaces), lively flutter & warm sunlit lift
function createCanopyFoliageMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageClusterTexture,
    alphaTest: 0.45,
    roughness: 0.87,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.42,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.uniforms.uSunDir = sharedAnimUniforms.uSunDir;
    shader.uniforms.uSunWarmth = sharedAnimUniforms.uSunWarmth;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCanopyNormal;
        uniform float uTime;
        uniform float uWindStrength;
        varying vec3 vLeafWorldPos;
        varying vec3 vCanopyWorldNormal;`
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
        // Use smooth outward canopy normal so lighting flows continuously across the whole tree volume
        transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wLeaf = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          vec4 instOrg = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * instanceMatrix * wLeaf;
        #else
          vec4 instOrg = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * wLeaf;
        #endif
        float pLeaf = instOrg.x * 2.3 + instOrg.y * 1.9 + instOrg.z * 2.5;
        float canopyWave = sin( uTime * ( 1.55 + uWindStrength * 1.05 ) + pLeaf );
        float leafFlutter = sin( uTime * ( 4.1 + uWindStrength * 1.75 ) + pLeaf * 3.1 + transformed.x * 7.2 ) * 0.44;
        float amp = ( 0.0065 + uWindStrength * 0.022 ) * ( 0.42 + length( transformed ) );
        wLeaf.x += ( canopyWave + leafFlutter ) * amp;
        wLeaf.z += cos( uTime * ( 1.35 + uWindStrength * 0.82 ) + pLeaf * 1.4 ) * amp * 0.68;
        wLeaf.y += sin( uTime * ( 3.1 + uWindStrength * 1.25 ) + pLeaf * 2.1 ) * amp * 0.3;

        vLeafWorldPos = wLeaf.xyz;
        vCanopyWorldNormal = normalize( aCanopyNormal );

        vec4 mvPosition = viewMatrix * wLeaf;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform float uSunWarmth;
        varying vec3 vLeafWorldPos;
        varying vec3 vCanopyWorldNormal;`
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        // Prevent DoubleSide backface flip from creating dark noisy leaf confetti
        normal = normalize( vNormal );`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 sunW = normalize( uSunDir );
        vec3 cNormW = normalize( vCanopyWorldNormal );
        // Soft volumetric wrap illumination + warm sunlit translucency (never crushes to black)
        float sunWrap = clamp( dot( cNormW, sunW ) * 0.5 + 0.5, 0.0, 1.0 );
        float skyUp = clamp( cNormW.y * 0.5 + 0.5, 0.0, 1.0 );
        vec3 viewW = normalize( cameraPosition - vLeafWorldPos );
        float backSun = pow( clamp( dot( viewW, -sunW ), 0.0, 1.0 ), 2.4 );

        diffuseColor.rgb *= mix( 0.92, 1.18, sunWrap * 0.65 + skyUp * 0.35 );
        vec3 warmGlow = vec3( 0.14, 0.19, 0.06 ) * ( 0.28 + 0.72 * backSun ) * sunWrap * uSunWarmth;
        diffuseColor.rgb += warmGlow;`
      );
  };
  mat.customProgramCacheKey = () => 'canopy-broadleaf-cutout-v3';
  mat.needsUpdate = true;
  return mat;
}

// Drooping 3D conifer bough / pine frond geometry (anchored near origin, arching outward along +Z)
function createPineFrondGeometry() {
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

// Conifer needle frond material with smooth radial normals, cadenced slower wind sway & cool spruce-pine shading
function createPineCanopyMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pineFrondTexture,
    alphaTest: 0.45,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.36,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.uniforms.uSunDir = sharedAnimUniforms.uSunDir;
    shader.uniforms.uSunWarmth = sharedAnimUniforms.uSunWarmth;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCanopyNormal;
        uniform float uTime;
        uniform float uWindStrength;
        varying vec3 vPineWorldPos;
        varying vec3 vPineWorldNormal;`
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
        transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPine = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          vec4 instOrgP = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * instanceMatrix * wPine;
        #else
          vec4 instOrgP = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * wPine;
        #endif
        // Cadenced, heavier conifer sway concentrated toward outer bough tips
        float tipWeight = clamp( transformed.z, 0.0, 1.1 );
        float pPine = instOrgP.x * 1.45 + instOrgP.y * 1.2 + instOrgP.z * 1.55;
        float sway = sin( uTime * ( 0.95 + uWindStrength * 0.58 ) + pPine )
                   + 0.22 * sin( uTime * ( 2.1 + uWindStrength * 0.9 ) + pPine * 2.1 );
        float amp = ( 0.005 + uWindStrength * 0.017 ) * ( 0.25 + tipWeight );
        wPine.x += sway * amp;
        wPine.z += cos( uTime * ( 0.82 + uWindStrength * 0.48 ) + pPine * 1.2 ) * amp * 0.6;
        wPine.y -= abs( sway ) * amp * 0.16;

        vPineWorldPos = wPine.xyz;
        vPineWorldNormal = normalize( aCanopyNormal );

        vec4 mvPosition = viewMatrix * wPine;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform float uSunWarmth;
        varying vec3 vPineWorldPos;
        varying vec3 vPineWorldNormal;`
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        normal = normalize( vNormal );`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 sunP = normalize( uSunDir );
        vec3 cNormP = normalize( vPineWorldNormal );
        float sunWrapP = clamp( dot( cNormP, sunP ) * 0.5 + 0.5, 0.0, 1.0 );
        float skyUpP = clamp( cNormP.y * 0.5 + 0.5, 0.0, 1.0 );
        vec3 viewP = normalize( cameraPosition - vPineWorldPos );
        float backSunP = pow( clamp( dot( viewP, -sunP ), 0.0, 1.0 ), 2.6 );

        diffuseColor.rgb *= mix( 0.88, 1.16, sunWrapP * 0.64 + skyUpP * 0.36 );
        vec3 pineGlow = vec3( 0.07, 0.14, 0.10 ) * ( 0.25 + 0.75 * backSunP ) * sunWrapP * uSunWarmth;
        diffuseColor.rgb += pineGlow;`
      );
  };
  mat.customProgramCacheKey = () => 'canopy-pine-conifer-v1';
  mat.needsUpdate = true;
  return mat;
}

// Replace MAT_COPA_PINHEIRO / PINHEIRO_ guide cones with tiered drooping conifer boughs
function scatterPineCanopies(pineEntries, parentGroup) {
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
  const pineMat = createPineCanopyMaterial();
  const instanced = new THREE.InstancedMesh(pineGeo, pineMat, transforms.length);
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
  activeDynamicState.proceduralCanopyObjects.push(instanced);

  return transforms.length;
}

// Replace smooth SketchUp MAT_COPA / MAT_COPA_FOLHOSA / COPA_ volumes with rounded, lush broadleaf clusters
function scatterCanopyFoliage(canopyEntries, parentGroup) {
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
  const foliageMat = createCanopyFoliageMaterial();
  const instanced = new THREE.InstancedMesh(foliageGeo, foliageMat, transforms.length);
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
  activeDynamicState.proceduralCanopyObjects.push(instanced);

  return transforms.length;
}

// Lightweight rising smoke emitter for MAT_FUMACA / FUMACA_
function createSmokeEmitter(origin, parentGroup) {
  const particleCount = 20;
  const positions = new Float32Array(particleCount * 3);
  const particles = [];

  for (let i = 0; i < particleCount; i += 1) {
    const life = i / particleCount;
    particles.push({
      life,
      speed: 0.2 + Math.random() * 0.14,
      spreadX: (Math.random() - 0.5) * 0.14,
      spreadZ: (Math.random() - 0.5) * 0.14,
      swirlPhase: Math.random() * Math.PI * 2,
    });
    positions[i * 3] = origin.x;
    positions[i * 3 + 1] = origin.y + life * 1.1;
    positions[i * 3 + 2] = origin.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    map: smokePuffTexture,
    color: 0xeae8e3,
    size: 0.42,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'Procedural_Smoke_Emitter';
  points.frustumCulled = false;
  parentGroup.add(points);

  return {
    origin: origin.clone(),
    particles,
    geometry: geo,
    material: mat,
    points,
    update(dt, elapsedSec, windStrength) {
      const posAttr = geo.attributes.position;
      const maxRise = 1.45;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.life += dt * p.speed;
        if (p.life >= 1) p.life -= 1;

        const rise = p.life * maxRise;
        const drift = Math.pow(p.life, 1.45) * (0.28 + windStrength * 0.95);
        const swirl = Math.sin(elapsedSec * 1.4 + p.swirlPhase + p.life * 4) * 0.08 * p.life;

        posAttr.setXYZ(
          i,
          origin.x + p.spreadX * (0.4 + p.life * 2.2) + drift + swirl,
          origin.y + rise,
          origin.z + p.spreadZ * (0.4 + p.life * 2.2) + drift * 0.35
        );
      }
      posAttr.needsUpdate = true;
    },
  };
}

// Urban Life (organic routes, cars, pedestrians, pets & park) extracted to js/urbanLife.js

// ============================================================================
// Apply All Semantic Materials & Procedural Enhancements After Framing
// ============================================================================

function clearDynamicSceneState() {
  for (const tex of activeDynamicState.disposableTextures) {
    if (tex && !SHARED_TEXTURES.has(tex)) {
      tex.dispose();
    }
  }
  if (activeDynamicState.soilCutGeologicalMat) {
    disposeMaterialSafe(activeDynamicState.soilCutGeologicalMat);
    activeDynamicState.soilCutGeologicalMat = null;
  }
  waterSystem.clearSplashes();
  waterSystem.resetRipples();
  activeDynamicState.waterMeshes.length = 0;

  if (activeDynamicState.treeSoilTexture && !SHARED_TEXTURES.has(activeDynamicState.treeSoilTexture)) {
    activeDynamicState.treeSoilTexture.dispose();
  }
  activeDynamicState.treeSoilTexture = null;
  activeDynamicState.disposableTextures.length = 0;
  activeDynamicState.waterMaterials.length = 0;
  lightingSystem.onModelDisposed();
  urbanLifeSystem.onModelDisposed();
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

function extractNorthAngleFromNode(node) {
  const rawName = String(node.name || '').trim();
  const suffix = rawName.slice(6).trim(); // strip "NORTE_"
  const numericMatch = suffix.match(/^(-?\d+(?:\.\d+)?)/);
  if (numericMatch) {
    const parsed = Number(numericMatch[1]);
    if (!Number.isNaN(parsed)) {
      return ((parsed % 360) + 360) % 360;
    }
  }

  // Otherwise read the node's world heading (SketchUp +Y green axis exports to glTF -Z)
  node.updateMatrixWorld(true);
  const heading = new THREE.Vector3(0, 0, -1).transformDirection(node.matrixWorld);
  heading.y = 0;
  if (heading.lengthSq() < 1e-6) return 0;
  heading.normalize();
  return (THREE.MathUtils.radToDeg(Math.atan2(heading.x, -heading.z)) + 360) % 360;
}

function processSemanticModel(modelRoot, gltfScene, projectName) {
  clearDynamicSceneState();
  modelRoot.updateMatrixWorld(true);

  const markerBuckets = new Map();
  const registerHit = (tag, node) => {
    if (!markerBuckets.has(tag)) markerBuckets.set(tag, []);
    markerBuckets.get(tag).push(node);
  };

  // Detect optional NORTE_ marker object (Group, Component, Empty or Mesh)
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

  if (detectedNorthDeg !== null) {
    const normalizedModelNorth = normalizeNorthAngleDeg(detectedNorthDeg) ?? 0;
    solarState.modelNorthAngleDeg = normalizedModelNorth;
    solarState.northAngleDeg = normalizedModelNorth;
  } else {
    solarState.modelNorthAngleDeg = null;
    solarState.northAngleDeg = 0;
  }
  syncNorthControlsUI();

  // Pass 1: Detect all semantic tags & classify meshes for site hydrology / grass transition / rock deformation / tree bases
  const taggedMeshes = [];
  const terrainPreMeshes = [];
  const waterPreMeshes = [];
  const rockPreMeshes = [];
  const grassPreMeshes = [];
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
    if (tag === 'MAT_GRAMA' || tag === 'MAT_GRAMA_PARQUE') grassPreMeshes.push(node);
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

  // Detect individual tree trunk ground-contact bases for automatic organic soil patches & grass thinning on MAT_GRAMA
  const treeSoilData =
    grassPreMeshes.length > 0 && trunkPreMeshes.length > 0
      ? extractTreeBaseSoilData(trunkPreMeshes, canopyPreMeshes, modelBox)
      : { hasTrees: false, count: 0, legibleCount: 0, subtleCount: 0 };

  // Build isolated spatial mask & exact boundary-edge aEdgeDist attribute for MAT_CAMINHO (never touches MAT_TERRENO or MAT_AGUA)
  const pathData = pathPreMeshes.length > 0 ? buildPathMaskData(pathPreMeshes, modelBox) : { hasPath: false };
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
    ? buildSiteHydrologyData(terrainPreMeshes, waterPreMeshes, rockPreMeshes, grassPreMeshes, modelBox)
    : { hasWater: false, waterMaxY: -999, waterMinY: -999 };
  const hasWater = hydrology.hasWater;
  const waterY = hydrology.waterMaxY;

  // Prepare relief-aligned top elevation attributes & geological material for MAT_CORTE_SOLO
  const soilCutBucket = markerBuckets.get('MAT_CORTE_SOLO') || [];
  let modelSoilCutGeoMat = soilCutGeologicalMaterial;
  if (soilCutBucket.length > 0) {
    const { cutMinY, refCutHeight } = prepareSoilCutReliefGeometry(soilCutBucket, hydrology);
    modelSoilCutGeoMat = createSoilCutGeologicalMaterial(cutMinY, refCutHeight);
    activeDynamicState.soilCutGeologicalMat = modelSoilCutGeoMat;
  }

  // Extract representative site grass & terrain colors so both shaders blend seamlessly across seams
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
  const groundPalette = {
    grassColor: enrichMossGroundColor(extractPaletteColor(grassPreMeshes, 0x3b5723)),
    terrainColor: extractPaletteColor(terrainPreMeshes, 0x7c6852),
  };

  // Build ground/plinth footprint box (excluding overhanging tree canopies) for accurate water cut-edge detection
  const waterCutBox = new THREE.Box3();
  for (const m of [...soilCutBucket, ...terrainPreMeshes, ...grassPreMeshes, ...waterPreMeshes]) {
    waterCutBox.expandByObject(m);
  }
  const effectiveWaterCutBox = waterCutBox.isEmpty() ? modelBox : waterCutBox;

  // Compute exact symmetric bank distance field DataTexture & shoreline segments across BOTH margins of MAT_AGUA
  const waterBankData =
    waterPreMeshes.length > 0
      ? buildWaterBankField(waterPreMeshes, effectiveWaterCutBox, activeDynamicState.disposableTextures)
      : { hasBanks: false, bankSegments: [] };

  // Pass 2: Apply semantic materials, vertex treatments & collect scatter/emitter targets
  const grassMeshes = [];
  const parkGrassMeshes = [];
  const terrainMeshes = [];
  const asphaltMeshes = [];
  const sidewalkMeshes = [];
  const canopyEntries = [];
  const pineCanopyEntries = [];
  const warmLightMeshes = [];
  const coolLightMeshes = [];
  const glassMeshes = [];
  gltfScene.traverse((n) => {
    if (n.isMesh && n.userData?.isGlass) glassMeshes.push(n);
  });

  for (const { node, tag } of taggedMeshes) {
    const origMat = Array.isArray(node.userData.originalMaterial)
      ? node.userData.originalMaterial[0]
      : node.userData.originalMaterial;

    switch (tag) {
      case 'MAT_ASFALTO': {
        const roadPts = collectMeshWorldVertices(node, true);
        const roadPca = computePrincipalAxisXZ(roadPts);
        const asphaltMat = createAsphaltMaterial(roadPca.axis);
        node.material = asphaltMat;
        node.userData.originalMaterial = asphaltMat;
        node.userData.semanticTag = tag;
        node.userData.isAsphalt = true;
        node.castShadow = true;
        node.receiveShadow = true;
        asphaltMeshes.push(node);
        break;
      }

      case 'MAT_CALCADA': {
        const sidewalkMat = createSidewalkMaterial();
        node.material = sidewalkMat;
        node.userData.originalMaterial = sidewalkMat;
        node.userData.semanticTag = tag;
        node.userData.isSidewalk = true;
        node.castShadow = true;
        node.receiveShadow = true;
        sidewalkMeshes.push(node);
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
      case 'MAT_GRAMA': {
        const grassBase = createSeamlessGroundMaterial(origMat, 'grass', hydrology, groundPalette, treeSoilData, waterBankData);
        node.material = grassBase;
        node.userData.originalMaterial = grassBase;
        node.userData.semanticTag = tag;
        node.userData.isContourGround = true;
        grassMeshes.push(node);
        if (tag === 'MAT_GRAMA_PARQUE') parkGrassMeshes.push(node);
        break;
      }

      case 'MAT_TERRENO': {
        const terrainMat = createSeamlessGroundMaterial(origMat, 'terrain', hydrology, groundPalette, treeSoilData, waterBankData);
        node.material = terrainMat;
        node.userData.originalMaterial = terrainMat;
        node.userData.semanticTag = tag;
        node.userData.isContourGround = true;
        terrainMeshes.push(node);
        break;
      }

      case 'MAT_AGUA': {
        annotateWaterCutBorderAttribute(node, effectiveWaterCutBox);
        const waterMat = waterSystem.createWaterMaterial(hydrology, waterBankData);
        node.material = waterMat;
        node.userData.originalMaterial = waterMat;
        node.userData.semanticTag = tag;
        node.userData.isWater = true;
        node.castShadow = false;
        node.receiveShadow = true;
        activeDynamicState.waterMaterials.push(waterMat);
        activeDynamicState.waterMeshes.push(node);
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
        const activeCutMat = isSoilGeological ? modelSoilCutGeoMat : soilCutSmoothMaterial;
        node.material = activeCutMat;
        node.userData.originalMaterial = activeCutMat;
        node.userData.semanticTag = tag;
        activeDynamicState.soilCutMeshes.push(node);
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
        activeDynamicState.baseCanopyMeshes.push(node);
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
        activeDynamicState.baseCanopyMeshes.push(node);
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
          activeDynamicState.smokeSystems.push(emitter);
        }
        break;
      }

      case 'MAT_ESCALA_HUMANA':
      case 'ESCALA_HUMANA_': {
        const hasDistinctColor = origMat?.color && origMat.color.getHex() !== 0xffffff;
        const scaleMat = new THREE.MeshStandardMaterial({
          color: hasDistinctColor ? origMat.color.clone() : new THREE.Color(0xf6f4ee),
          roughness: 0.90,
          metalness: 0.0,
          envMapIntensity: 0.22,
        });
        node.material = scaleMat;
        node.userData.originalMaterial = scaleMat;
        node.userData.semanticTag = tag;
        node.userData.isScaleFigure = true;
        break;
      }

      default:
        break;
    }
  }

  // Calibrate real-scale elevation base for topographic contour lines from ground/paving meshes
  const contourRefMeshes = [...terrainMeshes, ...grassMeshes, ...pathPreMeshes, ...asphaltMeshes, ...sidewalkMeshes];
  let contourBaseY = modelBox.isEmpty() ? 0 : modelBox.min.y;
  if (contourRefMeshes.length > 0) {
    const cBox = new THREE.Box3();
    for (const cm of contourRefMeshes) cBox.expandByObject(cm);
    if (!cBox.isEmpty()) contourBaseY = cBox.min.y;
  }
  contourSystem.setModelMetrics(activeModelScale, contourBaseY);

  // Pass 3: Scatter InstancedMesh vegetation (painterly grass via js/grass.js, flowers, butterflies, canopies & shore)
  const grassResult = grassSystem.scatter({
    grassMeshes,
    terrainMeshes,
    asphaltMeshes,
    sidewalkMeshes,
    hydrology,
    waterBankData,
    parentGroup: modelRoot,
    pathData,
    treeSoilData,
    siteBox: modelBox,
    initialConfig: activeProjectConfig,
  });
  const { grassCount, tallClumpCount, flowerCount, fireflyCount = 0, flowerPatches } = grassResult;
  const butterflySystem = createButterflySystem(flowerPatches, modelRoot);
  activeDynamicState.butterflySystem = butterflySystem;
  const pathBorderCounts = pathData.hasPath
    ? scatterPathBorderDetails(pathPreMeshes, grassMeshes, pathData, modelRoot)
    : { borderGrass: 0, borderStones: 0 };
  const pineFrondCount = scatterPineCanopies(pineCanopyEntries, modelRoot);
  const canopyClusterCount = scatterCanopyFoliage(canopyEntries, modelRoot);
  const shorelineGroundMeshes = [...terrainMeshes, ...grassMeshes];
  const shoreCounts = hasWater
    ? scatterShorelineDetails(shorelineGroundMeshes, hydrology, modelRoot, waterBankData, waterPreMeshes)
    : { pebbles: 0, reeds: 0, cattails: 0 };

  // Pass 3.5–3.6: Build urban traffic, pedestrians, park leisure (MAT_GRAMA_PARQUE) & animals (js/urbanLife.js)
  const { trafficSystem, pedestrianSystem, parkSystem, animalSystem } = urbanLifeSystem.buildForModel({
    routeNodes,
    asphaltMeshes,
    pedRouteNodes,
    sidewalkMeshes,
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

  // Pass 3.7: Build atmosphere-synced sculpted 3D cumulus clouds above the maquete Box3 (js/clouds.js)
  const cloudSystem = createCloudSystem({
    modelRoot,
    sharedAnimUniforms,
    getModelBounds: () => ({ box: modelBox, center: modelCenter, radius: modelRadius }),
    getFog: () => scene.fog,
  });
  activeDynamicState.cloudSystem = cloudSystem;

  // Pass 3.8: Extract spatial audio anchors per semantic layer (water, tree canopies, streets & trails)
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
  const roadAnchors = roadAnchorTargets.length > 0
    ? sampleWorldAnchorPointsFromMeshes(roadAnchorTargets, 48)
    : { points: [], boxes: [] };

  const pathAnchorTargets = [...pathPreMeshes, ...sidewalkMeshes];
  const pathAnchors = pathAnchorTargets.length > 0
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

  // Pass 4: Build clustered night lighting, optical halo sprites & nighttime glass clarity (js/lighting.js)
  const lightingStats = lightingSystem.buildForModel({
    warmMeshes: warmLightMeshes,
    coolMeshes: coolLightMeshes,
    glassMeshes,
    modelRoot,
    modelBox,
  });

  // Sync night lighting intensity with current hour immediately
  updateNightLights(currentNightFactor);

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
    if (detectedNorthDeg !== null) {
      console.info(`NORTE_ (${northMarkerName}): Norte do projeto calibrado em ${Math.round(detectedNorthDeg)}°.`);
    }
  }
  console.groupEnd();

  // Refresh sun & solar arc now that NORTE_ and lights are ready
  updateTimeOfDay(currentHour);
}

// ============================================================================
// Shadow Camera Fit, Time of Day (06h–22h), FogExp2 & Climate
// ============================================================================

function fitSunShadowCamera() {
  if (modelBox.isEmpty()) return;

  _shadowLightMatrix.lookAt(sunLight.position, sunLight.target.position, _shadowUp);
  _shadowLightMatrix.setPosition(sunLight.position);
  _shadowViewMatrix.copy(_shadowLightMatrix).invert();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const { min, max } = modelBox;
  for (let ix = 0; ix < 2; ix += 1) {
    for (let iy = 0; iy < 2; iy += 1) {
      for (let iz = 0; iz < 2; iz += 1) {
        _shadowCorner.set(
          ix === 0 ? min.x : max.x,
          iy === 0 ? min.y : max.y,
          iz === 0 ? min.z : max.z
        );
        _shadowCorner.applyMatrix4(_shadowViewMatrix);
        if (_shadowCorner.x < minX) minX = _shadowCorner.x;
        if (_shadowCorner.x > maxX) maxX = _shadowCorner.x;
        if (_shadowCorner.y < minY) minY = _shadowCorner.y;
        if (_shadowCorner.y > maxY) maxY = _shadowCorner.y;
        if (_shadowCorner.z < minZ) minZ = _shadowCorner.z;
        if (_shadowCorner.z > maxZ) maxZ = _shadowCorner.z;
      }
    }
  }

  const padXY = Math.max(modelRadius * 0.09, 0.45);
  const modelHeight = Math.max(max.y - min.y, 0.5);
  const clampedElev = Math.max(currentSunElevationDeg, 14);
  const elevationRad = THREE.MathUtils.degToRad(clampedElev);
  const groundShadowReach = modelHeight / Math.max(Math.sin(elevationRad), 0.25);

  const shadowCam = sunLight.shadow.camera;
  shadowCam.left = minX - padXY;
  shadowCam.right = maxX + padXY;
  shadowCam.bottom = minY - padXY;
  shadowCam.top = maxY + padXY;
  shadowCam.near = Math.max(0.5, -maxZ - padXY * 2);
  shadowCam.far = Math.max(shadowCam.near + 2, -minZ + groundShadowReach + padXY * 2);
  shadowCam.updateProjectionMatrix();
}

function updateNightLights(nightFactor) {
  lightingSystem.update(nightFactor, activeProjectConfig.intensidadeLuzes, isClayMode);
  urbanLifeSystem.setNightGlow(currentTrafficLightsFactor);
}

const _cDaySun = new THREE.Color(0xffefd4);
const _cGoldenSun = new THREE.Color(0xff9f52);
const _cMoon = new THREE.Color(0x9ab8e8);

const _cDaySky = new THREE.Color(0xd4e2f6);
const _cGoldenSky = new THREE.Color(0xe6b89c);
const _cNightSky = new THREE.Color(0x3a527a);

const _cDayGround = new THREE.Color(0x898c92);
const _cNightGround = new THREE.Color(0x262c38);

const _cFogDay = new THREE.Color(0xb8bdc5);
const _cFogGolden = new THREE.Color(0xc7a790);
const _cFogNight = new THREE.Color(0x1f2838);

const _cBgTopDay = new THREE.Color('#c4c8ce');
const _cBgMidDay = new THREE.Color('#b5bac2');
const _cBgBotDay = new THREE.Color('#8c929c');

const _cBgTopGolden = new THREE.Color('#c9ab98');
const _cBgMidGolden = new THREE.Color('#b89a8c');
const _cBgBotGolden = new THREE.Color('#7f7479');

const _cBgTopNight = new THREE.Color('#1a2233');
const _cBgMidNight = new THREE.Color('#243046');
const _cBgBotNight = new THREE.Color('#131926');

const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _tmpColorC = new THREE.Color();

function syncNorthControlsUI() {
  const rounded = normalizeNorthAngleDeg(solarState.northAngleDeg) ?? 0;
  if (dom.solarNorthSlider) dom.solarNorthSlider.value = String(rounded);
  if (dom.solarNorthValue) dom.solarNorthValue.textContent = `${rounded}°`;
  if (dom.solarNorthBadge) {
    const fromModel = solarState.modelNorthAngleDeg !== null;
    dom.solarNorthBadge.classList.toggle('hidden', !fromModel);
    if (fromModel) {
      dom.solarNorthBadge.textContent = `NORTE_ ${solarState.modelNorthAngleDeg}°`;
    }
  }
}

function syncLocationReadonlyUI() {
  if (!dom.solarLocationReadonly) return;
  const preset = CITY_PRESETS[solarState.cityKey];
  if (preset) {
    dom.solarLocationReadonly.textContent = preset.name;
  } else {
    dom.solarLocationReadonly.textContent = `Lat ${solarState.lat.toFixed(2)}° · Lon ${solarState.lon.toFixed(2)}°`;
  }
}

function updateTimeOfDay(hour) {
  currentHour = THREE.MathUtils.clamp(Number.isFinite(hour) ? hour : 15.5, 0, 24);
  const evalHour = currentHour >= 24 ? 0 : currentHour;
  const weather = WEATHER_PRESETS[weatherIndex];
  const sunDist = Math.max(modelRadius * 3.0, 16);

  const realPos = computeRealSolarPosition(
    solarState.lat,
    solarState.lon,
    solarState.dateStr,
    evalHour,
    solarState.cityKey
  );
  solarState.lastAzimuthDeg = realPos.azimuthDeg;
  solarState.lastElevationDeg = realPos.elevationDeg;

  const el = realPos.elevationDeg;
  const isAboveHorizon = el > 0;
  let goldenFactor = 0;
  const sunDir = new THREE.Vector3();

  if (isAboveHorizon) {
    goldenFactor = 1 - THREE.MathUtils.smoothstep(el, 1.5, 21.0);
    currentNightFactor = 1 - THREE.MathUtils.smoothstep(el, 0.0, 4.5);
    currentTrafficLightsFactor = Math.max(
      currentNightFactor,
      1 - THREE.MathUtils.smoothstep(el, 2.0, 11.5)
    );
    const clampedEl = Math.max(el, 2.2);
    currentSunElevationDeg = clampedEl;
    solarAnglesToDirection(realPos.azimuthDeg, clampedEl, solarState.northAngleDeg, sunDir);
  } else {
    // Continuous antipodal Moon trajectory when the Sun drops below the horizon (el <= 0°)
    const moonAz = (realPos.azimuthDeg + 180) % 360;
    const moonElRaw = -el;
    const moonEl = Math.max(moonElRaw, 6.0);
    goldenFactor = (1 - THREE.MathUtils.smoothstep(moonElRaw, 0.0, 7.5)) * 0.65;
    currentNightFactor = THREE.MathUtils.lerp(0.88, 1.0, THREE.MathUtils.smoothstep(moonElRaw, 0.0, 5.0));
    currentTrafficLightsFactor = 1.0;
    currentSunElevationDeg = Math.max(moonEl, 14);
    solarAnglesToDirection(moonAz, moonEl, solarState.northAngleDeg, sunDir);
  }

  sunLight.position.copy(modelCenter).addScaledVector(sunDir, sunDist);

  // Opposite soft sky fill vector
  const oppDir = sunDir.clone().negate();
  oppDir.y = Math.sin(THREE.MathUtils.degToRad(26));
  oppDir.normalize();
  fillLight.position.copy(modelCenter).addScaledVector(oppDir, sunDist);

  if (dom.solarReadout) {
    dom.solarReadout.textContent = `Az ${realPos.azimuthDeg.toFixed(1)}° · El ${el.toFixed(1)}°`;
  }
  if (dom.solarPhaseBadge) {
    dom.solarPhaseBadge.textContent = isAboveHorizon ? 'Dia' : 'Noite';
    dom.solarPhaseBadge.classList.toggle('is-night', !isAboveHorizon);
  }
  if (dom.solarStatusNote) {
    const tzSign = realPos.tzOffset >= 0 ? `+${realPos.tzOffset}` : String(realPos.tzOffset);
    dom.solarStatusNote.textContent = `UTC${tzSign}`;
  }
  syncLocationReadonlyUI();

  solarArcHelper.update(realPos.azimuthDeg, el);

  currentGoldenFactor = goldenFactor;
  sunLight.target.position.copy(modelCenter);
  sunLight.target.updateMatrixWorld();
  sharedAnimUniforms.uSunDir.value.subVectors(sunLight.position, modelCenter).normalize();
  sharedAnimUniforms.uSunWarmth.value = THREE.MathUtils.clamp(1 - currentNightFactor, 0, 1);
  fitSunShadowCamera();

  // Light colors & intensities (crisp sunlight by day, gentle cool silvery moonlight by night)
  _tmpColorA.copy(_cDaySun).lerp(_cGoldenSun, goldenFactor * 0.85).lerp(_cMoon, currentNightFactor);
  sunLight.color.copy(_tmpColorA);
  sharedAnimUniforms.uSunColor.value.copy(_tmpColorA);
  sharedAnimUniforms.uGoldenFactor.value = goldenFactor;
  sharedAnimUniforms.uNightFactor.value = currentNightFactor;
  const dayIntensity = THREE.MathUtils.lerp(2.75, 2.15, goldenFactor * 0.7);
  const moonBoost = isAboveHorizon ? 0.72 : THREE.MathUtils.lerp(0.62, 0.84, THREE.MathUtils.clamp(-el / 45, 0, 1));
  sunLight.intensity = THREE.MathUtils.lerp(dayIntensity, moonBoost, currentNightFactor);

  hemiLight.color.copy(_cDaySky).lerp(_cGoldenSky, goldenFactor * 0.55).lerp(_cNightSky, currentNightFactor);
  sharedAnimUniforms.uSkyReflectColor.value.copy(hemiLight.color);
  hemiLight.groundColor.copy(_cDayGround).lerp(_cNightGround, currentNightFactor);
  hemiLight.intensity = THREE.MathUtils.lerp(0.58, 0.34, currentNightFactor);

  fillLight.intensity = THREE.MathUtils.lerp(0.26, 0.16, currentNightFactor);
  if ('environmentIntensity' in scene) {
    scene.environmentIntensity = THREE.MathUtils.lerp(0.28, 0.12, currentNightFactor);
  }
  renderer.toneMappingExposure = THREE.MathUtils.lerp(0.88, 0.94, currentNightFactor);

  // Ground shadow opacity slightly softer under moonlight
  groundMaterial.opacity = THREE.MathUtils.lerp(0.42, 0.28, currentNightFactor);

  // FogExp2 synchronized with hour & climate
  _tmpColorB.copy(_cFogDay).lerp(_cFogGolden, goldenFactor * 0.75).lerp(_cFogNight, currentNightFactor);
  scene.fog.color.copy(_tmpColorB);
  const baseFogDensity = THREE.MathUtils.lerp(0.011, 0.017, Math.max(goldenFactor * 0.45, currentNightFactor));
  scene.fog.density = baseFogDensity * weather.fogScale;

  // Dynamic studio/sky backdrop gradient
  _tmpColorA.copy(_cBgTopDay).lerp(_cBgTopGolden, goldenFactor * 0.65).lerp(_cBgTopNight, currentNightFactor);
  _tmpColorB.copy(_cBgMidDay).lerp(_cBgMidGolden, goldenFactor * 0.65).lerp(_cBgMidNight, currentNightFactor);
  _tmpColorC.copy(_cBgBotDay).lerp(_cBgBotGolden, goldenFactor * 0.65).lerp(_cBgBotNight, currentNightFactor);

  const glowAlpha = THREE.MathUtils.lerp(0.52, 0.14, currentNightFactor);
  const glowColor = currentNightFactor > 0.5
    ? `rgba(74, 102, 148, ${glowAlpha.toFixed(2)})`
    : goldenFactor > 0.35
      ? `rgba(246, 206, 168, ${(0.45).toFixed(2)})`
      : `rgba(222, 225, 230, ${glowAlpha.toFixed(2)})`;
  const vigColor = currentNightFactor > 0.5
    ? 'rgba(10, 14, 24, 0.46)'
    : 'rgba(110, 116, 126, 0.26)';

  studioBackdrop.update(
    `#${_tmpColorA.getHexString()}`,
    `#${_tmpColorB.getHexString()}`,
    `#${_tmpColorC.getHexString()}`,
    glowColor,
    vigColor
  );

  // Keep viewport title readable at night
  if (dom.viewport) {
    dom.viewport.classList.toggle('night-mode', currentNightFactor > 0.52);
  }

  // Night fixtures & lights (MAT_LUZ_QUENTE, MAT_LUZ_FRIA & car headlights)
  updateNightLights(currentNightFactor);

  // Nocturnal fireflies over MAT_GRAMA (fade-in 4°..-4° solar elevation, off during daytime)
  grassSystem.updateFireflies(solarState.lastElevationDeg);

  // Bidirectional sync for both dock slider and solar panel slider
  const label = formatHour(currentHour);
  const sliderVal = String(Math.round(currentHour * 20) / 20);
  if (dom.timeSlider && document.activeElement !== dom.timeSlider) {
    dom.timeSlider.value = sliderVal;
  }
  if (dom.timeValue) {
    dom.timeValue.textContent = label;
    dom.timeSlider?.setAttribute('aria-valuetext', label);
  }
  if (dom.solarTimeSlider && document.activeElement !== dom.solarTimeSlider) {
    dom.solarTimeSlider.value = sliderVal;
  }
  if (dom.solarTimeValue) {
    dom.solarTimeValue.textContent = label;
    dom.solarTimeSlider?.setAttribute('aria-valuetext', label);
  }

  if (!isSyncingProjectConfig) {
    activeProjectConfig.horaInicial = Math.round(currentHour * 20) / 20;
    if (dom.devCfgHora && document.activeElement !== dom.devCfgHora) {
      dom.devCfgHora.value = String(Math.round(currentHour * 4) / 4);
    }
  }
}

function setSolarMode(mode) {
  solarMode = mode === 'real' ? 'real' : 'free';
  const isReal = solarMode === 'real';

  dom.btnModeFree?.classList.toggle('active', !isReal);
  dom.btnModeFree?.setAttribute('aria-pressed', String(!isReal));
  dom.btnModeReal?.classList.toggle('active', isReal);
  dom.btnModeReal?.setAttribute('aria-pressed', String(isReal));

  dom.solarPanel?.classList.toggle('hidden', !isReal);

  currentHour = THREE.MathUtils.clamp(currentHour, 0, 24);
  if (dom.timeSlider) {
    dom.timeSlider.min = '0';
    dom.timeSlider.max = '24';
    dom.timeSlider.value = String(Math.round(currentHour * 20) / 20);
  }
  if (dom.solarTimeSlider) {
    dom.solarTimeSlider.value = String(Math.round(currentHour * 20) / 20);
  }

  if (!isSyncingProjectConfig) {
    activeProjectConfig.modoSolar = isReal ? 'carta' : 'livre';
    if (dom.devCfgModoSolar) dom.devCfgModoSolar.value = activeProjectConfig.modoSolar;
  }

  updateTimeOfDay(currentHour);
}

function setTimePlaying(nextPlaying) {
  isTimePlaying = Boolean(nextPlaying);
  if (dom.btnPlayTime) {
    dom.btnPlayTime.classList.toggle('active', isTimePlaying);
    dom.btnPlayTime.setAttribute('aria-pressed', String(isTimePlaying));
    dom.btnPlayTime.title = 'Avançar / pausar horário';
    dom.btnPlayTime.setAttribute(
      'aria-label',
      isTimePlaying
        ? 'Pausar passagem automática do horário (atalho P)'
        : 'Avançar horário do dia automaticamente (atalho P)'
    );
  }
}

function toggleTimePlaying() {
  setTimePlaying(!isTimePlaying);
}

function syncDatePresetChips() {
  const md = String(solarState.dateStr || '').slice(5); // MM-DD
  dom.solarDateChips.forEach((chip) => {
    const chipMd = String(chip.dataset.date || '').slice(5);
    chip.classList.toggle('active', chipMd === md);
  });
}

function applyCityPreset(cityKey) {
  solarState.cityKey = cityKey;
  const preset = CITY_PRESETS[cityKey];
  if (preset) {
    solarState.lat = preset.lat;
    solarState.lon = preset.lon;
    if (dom.solarLat) dom.solarLat.value = String(preset.lat);
    if (dom.solarLon) dom.solarLon.value = String(preset.lon);
  }
  if (!isSyncingProjectConfig) {
    activeProjectConfig.cidade = solarState.cityKey;
    activeProjectConfig.latitude = Math.round(solarState.lat * 100) / 100;
    activeProjectConfig.longitude = Math.round(solarState.lon * 100) / 100;
  }
  syncLocationReadonlyUI();
  updateTimeOfDay(currentHour);
}

function setSolarArcVisible(visible) {
  solarState.showSolarArc = Boolean(visible);
  dom.btnSolarArc?.classList.toggle('active', solarState.showSolarArc);
  dom.btnSolarArc?.setAttribute('aria-pressed', String(solarState.showSolarArc));
  solarArcHelper.update(solarState.lastAzimuthDeg, solarState.lastElevationDeg);
}

function applyWeatherPreset() {
  const preset = WEATHER_PRESETS[weatherIndex];
  sharedAnimUniforms.uWindStrength.value = preset.wind;
  if (dom.weatherLabel) {
    dom.weatherLabel.textContent = preset.label;
  }
  dom.btnWeather?.classList.toggle('active', preset.key === 'windy');
  if (!isSyncingProjectConfig) {
    activeProjectConfig.clima = WEATHER_KEY_TO_CLIMA[preset.key] || 'brisa';
    if (dom.devCfgClima) dom.devCfgClima.value = activeProjectConfig.clima;
  }
  updateTimeOfDay(currentHour);
}

function cycleWeatherPreset() {
  weatherIndex = (weatherIndex + 1) % WEATHER_PRESETS.length;
  applyWeatherPreset();
}

// ============================================================================
// Maquete Branca & Soil Cut Mode (Perfil Geológico / Base Lisa)
// ============================================================================

function applySoilCutMode() {
  const geoMat = activeDynamicState.soilCutGeologicalMat || soilCutGeologicalMaterial;
  const targetCutMat = isSoilGeological ? geoMat : soilCutSmoothMaterial;
  for (const mesh of activeDynamicState.soilCutMeshes) {
    mesh.userData.originalMaterial = targetCutMat;
    if (!isClayMode) {
      mesh.material = targetCutMat;
    }
  }

  if (dom.soilModeLabel) {
    dom.soilModeLabel.textContent = isSoilGeological ? 'Perfil geológico' : 'Base lisa';
  }
  if (dom.btnSoilMode) {
    dom.btnSoilMode.classList.toggle('active', isSoilGeological);
    dom.btnSoilMode.setAttribute('aria-pressed', String(isSoilGeological));
  }
  if (!isSyncingProjectConfig) {
    activeProjectConfig.corteSolo = isSoilGeological ? 'geologico' : 'liso';
    if (dom.devCfgCorteSolo) dom.devCfgCorteSolo.value = activeProjectConfig.corteSolo;
  if (dom.devCfgIntensidadeLuzes) {
    dom.devCfgIntensidadeLuzes.value = String(activeProjectConfig.intensidadeLuzes);
  }
  if (dom.devCfgIntensidadeLuzesVal) {
    dom.devCfgIntensidadeLuzesVal.textContent = `${activeProjectConfig.intensidadeLuzes.toFixed(2)}×`;
  }
  }
}

function toggleSoilCutMode() {
  if (!IS_DEV_MODE) return;
  isSoilGeological = !isSoilGeological;
  applySoilCutMode();
}

function applyTrafficMode() {
  urbanLifeSystem.setTrafficVisible(isTrafficEnabled);
  if (dom.trafficLabel) {
    dom.trafficLabel.textContent = isTrafficEnabled ? 'Tráfego' : 'Tráfego off';
  }
  if (dom.btnTraffic) {
    dom.btnTraffic.classList.toggle('active', isTrafficEnabled);
    dom.btnTraffic.setAttribute('aria-pressed', String(isTrafficEnabled));
  }
  if (!isSyncingProjectConfig) {
    activeProjectConfig.trafego = isTrafficEnabled;
    if (dom.devCfgTrafego) dom.devCfgTrafego.checked = isTrafficEnabled;
  }
}

function toggleTrafficMode() {
  isTrafficEnabled = !isTrafficEnabled;
  applyTrafficMode();
}

// ============================================================================
// Per-Project Config & Developer Curation Tools (?dev=1)
// ============================================================================

let devStatusTimer = null;

function setDevStatus(message, tone = '') {
  if (!dom.devStatusMsg) return;
  dom.devStatusMsg.textContent = message;
  dom.devStatusMsg.classList.remove('is-success', 'is-error');
  if (tone === 'success') dom.devStatusMsg.classList.add('is-success');
  if (tone === 'error') dom.devStatusMsg.classList.add('is-error');

  if (devStatusTimer) clearTimeout(devStatusTimer);
  if (message) {
    devStatusTimer = setTimeout(() => {
      if (dom.devStatusMsg) {
        dom.devStatusMsg.textContent = '';
        dom.devStatusMsg.classList.remove('is-success', 'is-error');
      }
    }, 4500);
  }
}

function syncDevPanelUI() {
  if (!IS_DEV_MODE) return;
  const project = projects[activeProjectIndex];
  if (dom.devProjectLabel) {
    dom.devProjectLabel.textContent = project ? project.name : '—';
    dom.devProjectLabel.title = project ? project.file : '';
  }
  if (dom.devCfgGrama) dom.devCfgGrama.checked = activeProjectConfig.grama;
  if (dom.devCfgCopas) dom.devCfgCopas.checked = activeProjectConfig.copasProcedurais;
  if (dom.devCfgPassaros) dom.devCfgPassaros.checked = activeProjectConfig.passaros;
  if (dom.devCfgBorboletas) dom.devCfgBorboletas.checked = activeProjectConfig.borboletas;
  if (dom.devCfgAlturaGrama) dom.devCfgAlturaGrama.value = String(activeProjectConfig.alturaGrama);
  if (dom.devCfgAlturaGramaVal) {
    dom.devCfgAlturaGramaVal.textContent = `${activeProjectConfig.alturaGrama.toFixed(2)}×`;
  }
  if (dom.devCfgDensidadeGrama) dom.devCfgDensidadeGrama.value = String(activeProjectConfig.densidadeGrama);
  if (dom.devCfgDensidadeGramaVal) {
    dom.devCfgDensidadeGramaVal.textContent = `${Math.round(activeProjectConfig.densidadeGrama * 100)}%`;
  }
  if (dom.devCfgDensidadeFlores) dom.devCfgDensidadeFlores.value = String(activeProjectConfig.densidadeFlores);
  if (dom.devCfgDensidadeFloresVal) {
    dom.devCfgDensidadeFloresVal.textContent = `${activeProjectConfig.densidadeFlores.toFixed(1)}×`;
  }
  if (dom.devCfgPessoasParque) dom.devCfgPessoasParque.checked = activeProjectConfig.pessoasParque;
  if (dom.devCfgQtdParque) dom.devCfgQtdParque.value = String(activeProjectConfig.quantidadeParque);
  if (dom.devCfgQtdParqueVal) {
    dom.devCfgQtdParqueVal.textContent = String(activeProjectConfig.quantidadeParque);
  }
  if (dom.devCfgNuvens) dom.devCfgNuvens.checked = activeProjectConfig.nuvens;
  if (dom.devCfgQtdNuvens) dom.devCfgQtdNuvens.value = String(activeProjectConfig.quantidadeNuvens);
  if (dom.devCfgQtdNuvensVal) dom.devCfgQtdNuvensVal.textContent = String(activeProjectConfig.quantidadeNuvens);
  if (dom.devCfgEscalaNuvens) dom.devCfgEscalaNuvens.value = String(activeProjectConfig.escalaNuvens);
  if (dom.devCfgEscalaNuvensVal) {
    dom.devCfgEscalaNuvensVal.textContent = `${activeProjectConfig.escalaNuvens.toFixed(2)}×`;
  }
  if (dom.devCfgAlturaNuvens) dom.devCfgAlturaNuvens.value = String(activeProjectConfig.alturaNuvens);
  if (dom.devCfgAlturaNuvensVal) {
    dom.devCfgAlturaNuvensVal.textContent = `${activeProjectConfig.alturaNuvens.toFixed(2)}×`;
  }
  if (dom.devCfgTrafego) dom.devCfgTrafego.checked = activeProjectConfig.trafego;
  if (dom.devCfgEscalaCarros) {
    dom.devCfgEscalaCarros.value = String(activeProjectConfig.escalaCarros);
  }
  if (dom.devCfgEscalaCarrosVal) {
    dom.devCfgEscalaCarrosVal.textContent = `${activeProjectConfig.escalaCarros.toFixed(2)}×`;
  }
  if (dom.devCfgQtdCarros) {
    dom.devCfgQtdCarros.value = String(activeProjectConfig.quantidadeCarros);
  }
  if (dom.devCfgQtdCarrosVal) {
    dom.devCfgQtdCarrosVal.textContent = String(activeProjectConfig.quantidadeCarros);
  }
  if (dom.devCfgPedestres) dom.devCfgPedestres.checked = activeProjectConfig.pedestres;
  if (dom.devCfgEscalaPedestres) {
    dom.devCfgEscalaPedestres.value = String(activeProjectConfig.escalaPedestres);
  }
  if (dom.devCfgEscalaPedestresVal) {
    dom.devCfgEscalaPedestresVal.textContent = `${activeProjectConfig.escalaPedestres.toFixed(2)}×`;
  }
  if (dom.devCfgQtdPedestres) {
    dom.devCfgQtdPedestres.value = String(activeProjectConfig.quantidadePedestres);
  }
  if (dom.devCfgQtdPedestresVal) {
    dom.devCfgQtdPedestresVal.textContent = String(activeProjectConfig.quantidadePedestres);
  }
  if (dom.devCfgAnimais) dom.devCfgAnimais.checked = activeProjectConfig.animais;
  if (dom.devCfgEscalaAnimais) {
    dom.devCfgEscalaAnimais.value = String(activeProjectConfig.escalaAnimais);
  }
  if (dom.devCfgEscalaAnimaisVal) {
    dom.devCfgEscalaAnimaisVal.textContent = `${activeProjectConfig.escalaAnimais.toFixed(2)}×`;
  }
  if (dom.devCfgQtdAnimais) {
    dom.devCfgQtdAnimais.value = String(activeProjectConfig.quantidadeAnimais);
  }
  if (dom.devCfgQtdAnimaisVal) {
    dom.devCfgQtdAnimaisVal.textContent = String(activeProjectConfig.quantidadeAnimais);
  }
  if (dom.devCfgVincularEscala) {
    dom.devCfgVincularEscala.checked = activeProjectConfig.vincularEscalaUrbana;
  }
  if (dom.devCfgLeito) dom.devCfgLeito.checked = activeProjectConfig.ecossistemaLeito;
  if (dom.devCfgAgua) dom.devCfgAgua.checked = activeProjectConfig.aguaInterativa;
  if (dom.devCfgFumaca) dom.devCfgFumaca.checked = activeProjectConfig.fumaca;
  if (dom.devCfgSom) dom.devCfgSom.checked = activeProjectConfig.somAmbiente;
  if (dom.devCfgVolumeSom) dom.devCfgVolumeSom.value = String(activeProjectConfig.volumeSom);
  if (dom.devCfgVolumeSomVal) {
    dom.devCfgVolumeSomVal.textContent = `${Math.round(activeProjectConfig.volumeSom * 100)}%`;
  }
  if (dom.devCfgModoSolar) dom.devCfgModoSolar.value = activeProjectConfig.modoSolar;
  if (dom.devCfgHora && document.activeElement !== dom.devCfgHora) {
    dom.devCfgHora.value = String(activeProjectConfig.horaInicial);
  }
  if (dom.devCfgClima) dom.devCfgClima.value = activeProjectConfig.clima;
  if (dom.devCfgCorteSolo) dom.devCfgCorteSolo.value = activeProjectConfig.corteSolo;
  if (dom.devCfgIntensidadeLuzes) {
    dom.devCfgIntensidadeLuzes.value = String(activeProjectConfig.intensidadeLuzes);
  }
  if (dom.devCfgIntensidadeLuzesVal) {
    dom.devCfgIntensidadeLuzesVal.textContent = `${activeProjectConfig.intensidadeLuzes.toFixed(2)}×`;
  }
  if (dom.devCfgCurvas) dom.devCfgCurvas.checked = activeProjectConfig.curvasNivel;
  if (dom.devCfgCurvasStep) dom.devCfgCurvasStep.value = String(activeProjectConfig.equidistanciaCurvas);
  if (dom.devCfgCurvasMestra) dom.devCfgCurvasMestra.value = String(activeProjectConfig.curvaMestraCada);
  if (dom.devCfgCurvasOpacidade) dom.devCfgCurvasOpacidade.value = String(activeProjectConfig.opacidadeCurvas);
  if (dom.devCfgCurvasOpacidadeVal) {
    dom.devCfgCurvasOpacidadeVal.textContent = `${Math.round(activeProjectConfig.opacidadeCurvas * 100)}%`;
  }
  if (dom.devCfgCurvasOcultarGrama) {
    dom.devCfgCurvasOcultarGrama.checked = activeProjectConfig.ocultarGramaCurvas;
  }
  if (dom.solarCity) dom.solarCity.value = solarState.cityKey;
  if (dom.solarLat && document.activeElement !== dom.solarLat) {
    dom.solarLat.value = String(solarState.lat);
  }
  if (dom.solarLon && document.activeElement !== dom.solarLon) {
    dom.solarLon.value = String(solarState.lon);
  }
  syncNorthControlsUI();
  syncDevFichaInputs(activeProjectFicha);
  renderDevViewsList();
}

function applyProjectConfigToScene(rawConfig, applyPresets = false) {
  const cfg = normalizeProjectConfig(rawConfig);
  activeProjectConfig = cfg;
  isSyncingProjectConfig = true;

  try {
    // 1. Grass scatter, tall clumps, wildflowers density & butterflies (MAT_GRAMA)
    syncGrassAndFlowersVisibility();
    const qualityPreset = qualityController.getPreset();
    if (activeDynamicState.butterflySystem) {
      activeDynamicState.butterflySystem.update(
        0,
        sharedAnimUniforms.uTime.value,
        solarState.lastElevationDeg,
        isClayMode,
        cfg.borboletas,
        qualityPreset.particlesMult
      );
    }

    // 2. Procedural canopies vs original SketchUp guide volumes
    for (const obj of activeDynamicState.proceduralCanopyObjects) {
      obj.visible = cfg.copasProcedurais;
    }
    for (const baseMesh of activeDynamicState.baseCanopyMeshes) {
      baseMesh.visible = !cfg.copasProcedurais;
      baseMesh.castShadow = !cfg.copasProcedurais;
      baseMesh.receiveShadow = !cfg.copasProcedurais;
      if (!cfg.copasProcedurais) {
        baseMesh.material = isClayMode ? whiteModelMaterial : baseMesh.userData.originalMaterial;
      }
    }

    // 3. Ambient bird flock & sculpted 3D cumulus clouds
    if (!cfg.passaros) {
      birdFlock.group.visible = false;
    }
    if (activeDynamicState.cloudSystem) {
      activeDynamicState.cloudSystem.update(
        0,
        sharedAnimUniforms.uTime.value,
        WEATHER_PRESETS[weatherIndex].wind,
        currentGoldenFactor,
        currentNightFactor,
        isClayMode,
        getCloudQualityConfig(cfg)
      );
    }

    // 4. Urban traffic, pedestrians, park leisure (MAT_GRAMA_PARQUE) & animals (js/urbanLife.js)
    isTrafficEnabled = cfg.trafego;
    applyTrafficMode();
    urbanLifeSystem.refreshNow({
      cfg,
      trafficEnabled: isTrafficEnabled,
      trafficLightsFactor: currentTrafficLightsFactor,
    });

    // 4.7. Night lighting intensity (MAT_LUZ_QUENTE / MAT_LUZ_FRIA / LUZ_)
    updateNightLights(currentNightFactor);

    // 5. Bed ecosystem (MAT_LEITO fish & algae when present)
    for (const obj of activeDynamicState.bedEcosystemObjects) {
      obj.visible = cfg.ecossistemaLeito;
    }

    // 6. Interactive water ripples & extra foam (MAT_AGUA)
    sharedAnimUniforms.uWaterInteractive.value = cfg.aguaInterativa ? 1.0 : 0.0;
    if (!cfg.aguaInterativa) {
      waterSystem.clearSplashes();
      waterSystem.resetRipples();
    }

    // 7. Smoke emitters (MAT_FUMACA) & dynamic ambient soundscape
    for (const smoke of activeDynamicState.smokeSystems) {
      if (smoke.points) smoke.points.visible = cfg.fumaca;
    }
    audioEngine.syncMasterGain(cfg, isClayMode, 0.55);
    syncAudioButtonUI();

    // 7.5. Sync custom camera views & topographic contour lines
    cameraViewManager.setCustomViews(cfg.vistas);
    renderPublicViewButtons();
    if (applyPresets) {
      isContoursEnabled = Boolean(cfg.curvasNivel);
    }
    applyContoursMode();

    // 8. Initial scene presets (location, North, solar mode, hour, climate, soil cut)
    if (applyPresets) {
      solarState.cityKey = cfg.cidade;
      solarState.lat = cfg.latitude;
      solarState.lon = cfg.longitude;
      if (dom.solarCity) dom.solarCity.value = cfg.cidade;
      if (dom.solarLat) dom.solarLat.value = String(cfg.latitude);
      if (dom.solarLon) dom.solarLon.value = String(cfg.longitude);

      const resolvedNorth =
        typeof cfg.norteGraus === 'number' && Number.isFinite(cfg.norteGraus)
          ? cfg.norteGraus
          : typeof solarState.modelNorthAngleDeg === 'number' && Number.isFinite(solarState.modelNorthAngleDeg)
            ? solarState.modelNorthAngleDeg
            : 0;
      solarState.northAngleDeg = resolvedNorth;
      syncNorthControlsUI();
      syncLocationReadonlyUI();

 
      if (!ENABLE_WHITE_MODEL) {
        isClayMode = false;
        sharedAnimUniforms.uClayMode.value = 0.0;
      }

      isSoilGeological = cfg.corteSolo !== 'liso';
      applySoilCutMode();

      weatherIndex = CLIMA_TO_WEATHER_INDEX[cfg.clima] ?? 1;
      sharedAnimUniforms.uWindStrength.value = WEATHER_PRESETS[weatherIndex].wind;
      if (dom.weatherLabel) dom.weatherLabel.textContent = WEATHER_PRESETS[weatherIndex].label;
      dom.btnWeather?.classList.toggle('active', WEATHER_PRESETS[weatherIndex].key === 'windy');

      currentHour = cfg.horaInicial;
      setSolarMode(cfg.modoSolar === 'carta' ? 'real' : 'free');
    }
  } finally {
    isSyncingProjectConfig = false;
  }

  syncDevPanelUI();
}

function buildPublicProjectUrl(project) {
  const url = new URL(window.location.href);
  url.search = '';
  const projectKey = project?.id || project?.folder || project?.file;
  if (projectKey) {
    url.searchParams.set('projeto', projectKey);
  }
  return url.toString();
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

function normalizeFichaTecnica(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const toCleanStr = (val) => (val === null || val === undefined ? '' : String(val).trim());
  const area = toCleanStr(src.area);
  const localizacao = toCleanStr(src.localizacao ?? src.local);
  const pessoas = toCleanStr(src.pessoas ?? src.autoria);
  const ano = toCleanStr(src.ano);
  const softwares = toCleanStr(src.softwares);
  return { area, localizacao, pessoas, ano, softwares };
}

function formatFichaArea(rawArea) {
  const clean = rawArea === null || rawArea === undefined ? '' : String(rawArea).trim();
  if (!clean) return '—';
  if (/m²/i.test(clean)) return clean;
  if (/^\d+(?:[.,]\d+)?$/.test(clean)) return `${clean} m²`;
  return clean;
}

function formatFichaValue(rawVal) {
  const clean = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
  return clean || '—';
}

function syncDevFichaInputs(ficha) {
  const norm = normalizeFichaTecnica(ficha);
  if (dom.devFichaArea && document.activeElement !== dom.devFichaArea) {
    dom.devFichaArea.value = norm.area;
  }
  if (dom.devFichaLocalizacao && document.activeElement !== dom.devFichaLocalizacao) {
    dom.devFichaLocalizacao.value = norm.localizacao;
  }
  if (dom.devFichaPessoas && document.activeElement !== dom.devFichaPessoas) {
    dom.devFichaPessoas.value = norm.pessoas;
  }
  if (dom.devFichaAno && document.activeElement !== dom.devFichaAno) {
    dom.devFichaAno.value = norm.ano;
  }
  if (dom.devFichaSoftwares && document.activeElement !== dom.devFichaSoftwares) {
    dom.devFichaSoftwares.value = norm.softwares;
  }
}

function buildPersistableFichaSnapshot() {
  const norm = normalizeFichaTecnica(activeProjectFicha);
  const out = {};
  if (norm.area) out.area = norm.area;
  if (norm.localizacao) out.localizacao = norm.localizacao;
  if (norm.pessoas) out.pessoas = norm.pessoas;
  if (norm.ano) out.ano = norm.ano;
  if (norm.softwares) out.softwares = norm.softwares;
  return out;
}

function buildPersistableConfigSnapshot() {
  const liveNorth =
    normalizeNorthAngleDeg(solarState.northAngleDeg) ??
    normalizeNorthAngleDeg(dom.solarNorthSlider?.value) ??
    normalizeNorthAngleDeg(activeProjectConfig.norteGraus) ??
    0;
  return normalizeProjectConfig({
    ...activeProjectConfig,
    cidade: solarState.cityKey,
    latitude: solarState.lat,
    longitude: solarState.lon,
    norteGraus: liveNorth,
    vistas: cameraViewManager.getSerializableConfig(),
  });
}

async function saveActiveProjectConfig() {
  const project = projects[activeProjectIndex];
  if (!project) return;

  const configSnapshot = buildPersistableConfigSnapshot();
  const fichaSnapshot = buildPersistableFichaSnapshot();
  activeProjectConfig = normalizeProjectConfig(configSnapshot);
  project.config = normalizeProjectConfig(configSnapshot);
  project.fichaTecnica = { ...fichaSnapshot };

  if (dom.btnDevSave) dom.btnDevSave.disabled = true;
  setDevStatus(
    project.folder
      ? `Salvando em Projetos/${project.folder}/projeto.json...`
      : 'Salvando configuração do projeto...'
  );

  try {
    const response = await fetch('/api/save-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: project.id || project.folder || undefined,
        folder: project.folder || undefined,
        file: project.file,
        arquivo: project.arquivo || undefined,
        titulo: project.titulo || project.name,
        name: project.name,
        size: project.size ?? undefined,
        fichaTecnica: fichaSnapshot,
        config: configSnapshot,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const result = await response.json();
    if (!result?.ok) {
      throw new Error(result?.error || 'Erro ao salvar.');
    }

    const targetLabel = result.projetoJson || (project.folder ? `Projetos/${project.folder}/projeto.json` : 'projeto.json');
    setDevStatus(`Salvo em ${targetLabel} e models.json.`, 'success');
  } catch (err) {
    console.warn('Falha ao salvar via /api/save-config:', err);
    setDevStatus('Servidor local indisponível. Use "Copiar JSON" para colar em projeto.json.', 'error');
  } finally {
    if (dom.btnDevSave) dom.btnDevSave.disabled = false;
  }
}

async function copyActiveProjectJson() {
  const project = projects[activeProjectIndex];
  if (!project) return;

  const baseFile = project.arquivo || String(project.file || '').replace(/\\/g, '/').split('/').pop();
  const fichaSnapshot = buildPersistableFichaSnapshot();
  const projetoJsonObj = {
    id: project.id || project.folder || formatDisplayName(baseFile).toLowerCase().replace(/\s+/g, '-'),
    titulo: project.titulo || project.name,
    ...(project.subtitulo ? { subtitulo: project.subtitulo } : {}),
    arquivo: baseFile,
    ...(Object.keys(fichaSnapshot).length > 0 ? { fichaTecnica: fichaSnapshot } : {}),
    config: buildPersistableConfigSnapshot(),
  };

  try {
    await copyTextToClipboard(JSON.stringify(projetoJsonObj, null, 2));
    setDevStatus('projeto.json copiado para a área de transferência.', 'success');
  } catch {
    setDevStatus('Não foi possível copiar o JSON automaticamente.', 'error');
  }
}

function syncGrassAndFlowersVisibility() {
  grassSystem.applyConfig(activeProjectConfig, {
    isContoursEnabled,
    isClayMode,
  });
}

function applyContoursMode() {
  contourSystem.applyState({
    enabled: isContoursEnabled,
    step: activeProjectConfig.equidistanciaCurvas,
    majorEvery: activeProjectConfig.curvaMestraCada,
    opacity: activeProjectConfig.opacidadeCurvas,
    clayMode: isClayMode,
  });
  syncGrassAndFlowersVisibility();
  if (dom.btnContours) {
    dom.btnContours.classList.toggle('active', isContoursEnabled);
    dom.btnContours.setAttribute('aria-pressed', String(isContoursEnabled));
  }
}

function toggleContoursMode() {
  isContoursEnabled = !isContoursEnabled;
  applyContoursMode();
}

function applyMaterialMode() {
  if (!ENABLE_WHITE_MODEL) {
    isClayMode = false;
  }
  sharedAnimUniforms.uClayMode.value = isClayMode ? 1.0 : 0.0;
  const hideForContours = isContoursEnabled && activeProjectConfig.ocultarGramaCurvas;
  const showGrass = activeProjectConfig.grama && !hideForContours;

  if (activeModelGroup) {
    activeModelGroup.traverse((node) => {
      if (!node.isMesh || !node.userData.originalMaterial) return;
      if (node.userData.isHiddenTrafficRoute || node.userData.isHiddenPedestrianRoute) return;
      if (node.userData.isHiddenCanopyBase) {
        if (!activeProjectConfig.copasProcedurais) {
          node.material = isClayMode ? whiteModelMaterial : node.userData.originalMaterial;
        }
        return;
      }
      if (
        node.userData.isTrafficVehicle ||
        node.userData.isPedestrian ||
        node.userData.isAnimal ||
        node.userData.isCloud ||
        node.userData.isCloudShadow ||
        node.userData.isButterfly
      ) {
        return;
      }
      if (node.userData.hideInClayMode) {
        node.visible = !isClayMode && showGrass;
        return;
      }
      if (node.userData.isMeadowScatter) {
        node.material = isClayMode ? whiteMeadowMaterial : node.userData.originalMaterial;
        const targetColors = isClayMode
          ? node.userData.clayInstanceColors
          : node.userData.texturedInstanceColors;
        if (node.instanceColor && targetColors) {
          node.instanceColor.array.set(targetColors);
          node.instanceColor.needsUpdate = true;
        }
        return;
      }
      if (node.userData.isFoliage) {
        const clayMat = node.userData.foliageType === 'pine' ? whitePineFoliageMaterial : whiteFoliageMaterial;
        node.material = isClayMode ? clayMat : node.userData.originalMaterial;
        const targetColors = isClayMode
          ? node.userData.clayInstanceColors
          : node.userData.texturedInstanceColors;
        if (node.instanceColor && targetColors) {
          node.instanceColor.array.set(targetColors);
          node.instanceColor.needsUpdate = true;
        }
        return;
      }
      if (node.userData.isPathStone) {
        node.material = isClayMode ? whitePathStoneMaterial : node.userData.originalMaterial;
        const targetColors = isClayMode
          ? node.userData.clayInstanceColors
          : node.userData.texturedInstanceColors;
        if (node.instanceColor && targetColors) {
          node.instanceColor.array.set(targetColors);
          node.instanceColor.needsUpdate = true;
        }
        return;
      }
      if (isClayMode) {
        if (node.userData.isWater) {
          node.material = waterSystem.whiteWaterMaterial;
        } else if (node.userData.isAsphalt) {
          node.material = whiteAsphaltMaterial;
        } else if (node.userData.isSidewalk) {
          node.material = whiteSidewalkMaterial;
        } else if (node.userData.isPath) {
          node.material = node.userData.clayMaterial || whitePathMaterial;
        } else if (node.userData.isContourGround) {
          node.material = whiteGroundMaterial;
        } else if (node.userData.isTrunk) {
          node.material = whiteTrunkMaterial;
        } else if (node.userData.isGlass) {
          node.material = whiteGlassMaterial;
        } else if (node.userData.isScaleFigure) {
          node.material = whiteScaleMaterial;
        } else {
          node.material = whiteModelMaterial;
        }
      } else {
        node.material = node.userData.originalMaterial;
      }
    });
  }

  urbanLifeSystem.applyClayMode(isClayMode, currentTrafficLightsFactor);
  if (activeDynamicState.cloudSystem) {
    activeDynamicState.cloudSystem.update(
      0,
      sharedAnimUniforms.uTime.value,
      WEATHER_PRESETS[weatherIndex].wind,
      currentGoldenFactor,
      currentNightFactor,
      isClayMode,
      getCloudQualityConfig(activeProjectConfig)
    );
  }
  if (activeDynamicState.butterflySystem) {
    activeDynamicState.butterflySystem.update(
      0,
      sharedAnimUniforms.uTime.value,
      solarState.lastElevationDeg,
      isClayMode,
      activeProjectConfig.borboletas,
      qualityController.getPreset().particlesMult
    );
  }
  audioEngine.syncMasterGain(activeProjectConfig, isClayMode, 0.55);
  waterSystem.setClayMode(isClayMode);
  contourSystem.setClayMode(isClayMode);
  grassSystem.applyConfig(activeProjectConfig, { isContoursEnabled, isClayMode });
  updateNightLights(currentNightFactor);

  dom.btnClayMode?.classList.toggle('active', isClayMode);
  dom.btnClayMode?.setAttribute('aria-pressed', String(isClayMode));
}

function toggleClayMode() {
  if (!ENABLE_WHITE_MODEL) {
    isClayMode = false;
    sharedAnimUniforms.uClayMode.value = 0.0;
    return;
  }
  isClayMode = !isClayMode;
  applyMaterialMode();
}

// ============================================================================
// UI State Helpers & Disposal
// ============================================================================

function showLoader(projectName) {
  dom.statusOverlay.classList.add('hidden');
  dom.loaderName.textContent = projectName;
  dom.loaderPercent.textContent = '0%';
  dom.loaderBar.classList.remove('indeterminate');
  dom.loaderBar.style.width = '0%';
  dom.loaderOverlay.classList.remove('hidden');
}

function updateLoaderProgress(loaded, total) {
  if (total && total > 0) {
    const pct = Math.min(100, Math.round((loaded / total) * 100));
    dom.loaderBar.classList.remove('indeterminate');
    dom.loaderBar.style.width = `${pct}%`;
    dom.loaderPercent.textContent = `${pct}%`;
  } else {
    dom.loaderBar.classList.add('indeterminate');
    dom.loaderPercent.textContent = '...';
  }
}

function hideLoader() {
  dom.loaderOverlay.classList.add('hidden');
}

function showStatus(title, message) {
  hideLoader();
  dom.statusTitle.textContent = title;
  dom.statusMessage.textContent = message;
  dom.statusOverlay.classList.remove('hidden');
}

function setSidebarOpen(open) {
  dom.sidebar.classList.toggle('open', open);
  dom.backdrop.classList.toggle('open', open);
  dom.menuToggle.setAttribute('aria-expanded', String(open));
}

function setInfoPanelCollapsed(collapsed) {
  dom.infoPanel.classList.toggle('collapsed', collapsed);
  dom.infoToggle.setAttribute('aria-expanded', String(!collapsed));
}

function setActiveViewButton(viewKey) {
  if (!dom.viewButtonsSlot) return;
  const buttons = dom.viewButtonsSlot.querySelectorAll('.view-btn');
  buttons.forEach((btn) => {
    const isActive = viewKey !== null && btn.dataset.view === viewKey;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
}

function syncDevViewsActiveHighlight(viewId) {
  if (!dom.devViewsList) return;
  const items = dom.devViewsList.querySelectorAll('.dev-view-item');
  items.forEach((item) => {
    item.classList.toggle('is-active', viewId !== null && item.dataset.viewId === viewId);
  });
}

function renderPublicViewButtons() {
  if (!dom.viewButtonsSlot) return;
  const views = cameraViewManager.getEffectiveViews();
  const activeId = cameraViewManager.getActiveViewId();

  dom.viewButtonsSlot.innerHTML = '';
  views.forEach((view, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-btn view-btn';
    btn.dataset.view = view.id;
    const isActive = activeId !== null && view.id === activeId;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
    btn.textContent = view.nome;

    const shortcutPart = idx < 9 ? ` (${idx + 1})` : '';
    const hourPart = typeof view.hora === 'number' && Number.isFinite(view.hora) ? ` · Sol ${formatHour(view.hora)}` : '';
    btn.title = `${view.nome}${shortcutPart}${hourPart}`;

    btn.addEventListener('click', () => {
      goToView(view.id, true);
    });
    dom.viewButtonsSlot.appendChild(btn);
  });

  if (dom.shortcutViewsHint) {
    const shortcutMax = Math.min(views.length, 9);
    dom.shortcutViewsHint.textContent = shortcutMax <= 1 ? '1: vista' : `1–${shortcutMax}: vistas`;
  }
}

function syncProjectViewsState(focusViewId = null) {
  activeProjectConfig.vistas = cameraViewManager.getSerializableConfig();
  renderPublicViewButtons();
  renderDevViewsList(focusViewId);
}

function renderDevViewsList(focusViewId = null) {
  if (!dom.devViewsList) return;

  const customViews = cameraViewManager.getCustomViews();
  const isCustom = customViews.length > 0;
  const activeId = cameraViewManager.getActiveViewId();

  if (dom.devViewsModeBadge) {
    dom.devViewsModeBadge.textContent = isCustom ? `${customViews.length} custom` : 'Padrão';
    dom.devViewsModeBadge.classList.toggle('is-custom', isCustom);
  }
  if (dom.btnDevResetViews) {
    dom.btnDevResetViews.disabled = !isCustom;
  }

  dom.devViewsList.innerHTML = '';

  if (!isCustom) {
    const empty = document.createElement('p');
    empty.className = 'dev-views-empty';
    empty.textContent = 'Usando as 3 vistas padrão automáticas. Capture o ângulo atual para personalizar.';
    dom.devViewsList.appendChild(empty);
    return;
  }

  let inputToFocus = null;

  customViews.forEach((view, idx) => {
    const item = document.createElement('div');
    item.className = 'dev-view-item';
    item.dataset.viewId = view.id;
    if (activeId === view.id) {
      item.classList.add('is-active');
    }

    const topRow = document.createElement('div');
    topRow.className = 'dev-view-top';

    const idxBadge = document.createElement('span');
    idxBadge.className = 'dev-view-idx';
    idxBadge.textContent = String(idx + 1);
    idxBadge.title = idx < 9 ? `Atalho de teclado: tecla ${idx + 1}` : `Vista #${idx + 1}`;
    topRow.appendChild(idxBadge);

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'dev-view-name-input';
    nameInput.maxLength = 42;
    nameInput.value = view.nome;
    nameInput.placeholder = `Vista ${idx + 1}`;
    nameInput.setAttribute('aria-label', `Nome da vista ${idx + 1}`);

    nameInput.addEventListener('input', (event) => {
      const updated = cameraViewManager.renameView(view.id, event.target.value);
      activeProjectConfig.vistas = cameraViewManager.getSerializableConfig();
      if (updated && dom.viewButtonsSlot) {
        const publicBtn = dom.viewButtonsSlot.querySelector(`.view-btn[data-view="${CSS.escape(view.id)}"]`);
        if (publicBtn) {
          publicBtn.textContent = updated.nome;
          const shortcutPart = idx < 9 ? ` (${idx + 1})` : '';
          const hourPart = typeof updated.hora === 'number' ? ` · Sol ${formatHour(updated.hora)}` : '';
          publicBtn.title = `${updated.nome}${shortcutPart}${hourPart}`;
        }
      }
    });

    nameInput.addEventListener('blur', () => {
      const updated = cameraViewManager.renameView(view.id, nameInput.value);
      if (updated) {
        nameInput.value = updated.nome;
      }
      activeProjectConfig.vistas = cameraViewManager.getSerializableConfig();
      renderPublicViewButtons();
    });

    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        nameInput.blur();
      }
    });

    if (focusViewId && focusViewId === view.id) {
      inputToFocus = nameInput;
    }

    topRow.appendChild(nameInput);

    if (typeof view.hora === 'number' && Number.isFinite(view.hora)) {
      const hourPill = document.createElement('span');
      hourPill.className = 'dev-view-hour-pill';
      hourPill.textContent = formatHour(view.hora);
      hourPill.title = `Horário solar vinculado: ${formatHour(view.hora)}`;
      topRow.appendChild(hourPill);
    }

    const actionsRow = document.createElement('div');
    actionsRow.className = 'dev-view-actions';

    const btnGo = document.createElement('button');
    btnGo.type = 'button';
    btnGo.className = 'dev-view-btn';
    btnGo.textContent = 'Ir';
    btnGo.title = 'Pré-visualizar este enquadramento com transição suave';
    btnGo.addEventListener('click', () => {
      goToView(view.id, true);
    });

    const btnUpdate = document.createElement('button');
    btnUpdate.type = 'button';
    btnUpdate.className = 'dev-view-btn';
    btnUpdate.textContent = 'Atualizar';
    btnUpdate.title = 'Sobrescrever posição e alvo desta vista com a câmera atual';
    btnUpdate.addEventListener('click', () => {
      const includeHour = Boolean(dom.devViewLinkHour?.checked);
      const updated = cameraViewManager.updateViewFromCamera(view.id, { includeHour, currentHour });
      if (updated) {
        syncProjectViewsState();
        setDevStatus(`Ângulo de "${updated.nome}" atualizado.`, 'success');
      }
    });

    const btnUp = document.createElement('button');
    btnUp.type = 'button';
    btnUp.className = 'dev-view-btn dev-view-btn-mini';
    btnUp.textContent = '↑';
    btnUp.title = 'Subir ordem da vista';
    btnUp.disabled = idx === 0;
    btnUp.addEventListener('click', () => {
      if (cameraViewManager.moveView(view.id, -1)) {
        syncProjectViewsState();
      }
    });

    const btnDown = document.createElement('button');
    btnDown.type = 'button';
    btnDown.className = 'dev-view-btn dev-view-btn-mini';
    btnDown.textContent = '↓';
    btnDown.title = 'Descer ordem da vista';
    btnDown.disabled = idx === customViews.length - 1;
    btnDown.addEventListener('click', () => {
      if (cameraViewManager.moveView(view.id, 1)) {
        syncProjectViewsState();
      }
    });

    const btnDelete = document.createElement('button');
    btnDelete.type = 'button';
    btnDelete.className = 'dev-view-btn dev-view-btn-mini dev-view-btn-danger';
    btnDelete.textContent = '×';
    btnDelete.title = 'Excluir vista';
    btnDelete.setAttribute('aria-label', `Excluir ${view.nome}`);
    btnDelete.addEventListener('click', () => {
      if (cameraViewManager.deleteView(view.id)) {
        syncProjectViewsState();
        setDevStatus(`Vista "${view.nome}" removida.`);
      }
    });

    actionsRow.append(btnGo, btnUpdate, btnUp, btnDown, btnDelete);
    item.append(topRow, actionsRow);
    dom.devViewsList.appendChild(item);
  });

  if (inputToFocus) {
    requestAnimationFrame(() => {
      inputToFocus.focus();
      inputToFocus.select();
    });
  }
}

function disposeMaterialSafe(mat) {
  if (!mat || SHARED_MATERIALS.has(mat)) return;
  for (const value of Object.values(mat)) {
    if (value && value.isTexture && !SHARED_TEXTURES.has(value)) {
      value.dispose();
    }
  }
  if (mat.userData?.waterNormalMap && !SHARED_TEXTURES.has(mat.userData.waterNormalMap)) {
    mat.userData.waterNormalMap.dispose();
  }
  if (mat.userData?.treeBaseTexture && !SHARED_TEXTURES.has(mat.userData.treeBaseTexture)) {
    mat.userData.treeBaseTexture.dispose();
  }
  mat.dispose();
}

function disposeObject3D(root) {
  if (root && root === activeModelGroup) {
    audioEngine.onModelDisposed();
    waterSystem.clearSplashes();
    waterSystem.resetRipples();
    contourSystem.resetModelMetrics();
    lightingSystem.onModelDisposed();
    urbanLifeSystem.onModelDisposed();
    activeDynamicState.trafficSystem = null;
    activeDynamicState.pedestrianSystem = null;
    activeDynamicState.parkSystem = null;
    activeDynamicState.animalSystem = null;
    if (activeDynamicState.cloudSystem?.dispose) {
      activeDynamicState.cloudSystem.dispose();
      activeDynamicState.cloudSystem = null;
    }
    if (activeDynamicState.treeSoilTexture && !SHARED_TEXTURES.has(activeDynamicState.treeSoilTexture)) {
      activeDynamicState.treeSoilTexture.dispose();
    }
    activeDynamicState.treeSoilTexture = null;
  }
  root.traverse((child) => {
    if (!child.isMesh && !child.isPoints && !child.isSprite) return;

    // Never dispose Three.js's shared internal Sprite BufferGeometry
    if (!child.isSprite && child.geometry) {
      child.geometry.dispose();
    }

    const original = child.userData?.originalMaterial ?? child.material;
    const materials = Array.isArray(original) ? original : [original];
    for (const mat of materials) {
      disposeMaterialSafe(mat);
    }
    if (child.material && child.material !== original) {
      const currMats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of currMats) {
        disposeMaterialSafe(mat);
      }
    }
    if (child.userData?.clayMaterial) {
      disposeMaterialSafe(child.userData.clayMaterial);
    }
  });
}

function extractModelStats(modelRoot, rawSize) {
  let meshCount = 0;
  let triangleCount = 0;
  const materialSet = new Set();

  modelRoot.traverse((node) => {
    if (!node.isMesh) return;
    meshCount += 1;

    const geom = node.geometry;
    if (geom) {
      if (geom.index) {
        triangleCount += geom.index.count / 3;
      } else if (geom.attributes?.position) {
        triangleCount += geom.attributes.position.count / 3;
      }
    }

    const orig = node.userData.originalMaterial ?? node.material;
    const mats = Array.isArray(orig) ? orig : [orig];
    for (const m of mats) {
      if (m) materialSet.add(m.uuid);
    }
  });

  const dimsText = `${rawSize.x.toFixed(1)} × ${rawSize.z.toFixed(1)} × ${rawSize.y.toFixed(1)}`;
  const meshLabel = meshCount === 1 ? '1 malha' : `${meshCount} malhas`;
  const triLabel = `${formatCompactCount(Math.round(triangleCount))} tris`;
  const matLabel = materialSet.size === 1 ? '1 material' : `${materialSet.size} materiais`;

  dom.metaDimensions.textContent = dimsText;
  dom.metaGeometry.textContent = `${meshLabel} · ${triLabel}`;
  dom.metaMaterials.textContent = matLabel;
}

// ============================================================================
// Model Framing & Preset Camera Views
// ============================================================================

function computeCameraPresets(center, radius) {
  cameraViewManager.computeDefaultViews(center, radius);
}

function frameModel(modelRoot) {
  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  if (rawBox.isEmpty()) return;

  const rawSize = rawBox.getSize(new THREE.Vector3());
  extractModelStats(modelRoot, rawSize);

  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
  const scale = maxDim > 0 ? TARGET_MODEL_SIZE / maxDim : 1;
  activeModelScale = scale;

  modelRoot.scale.setScalar(scale);
  modelRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(modelRoot);
  const center = box.getCenter(new THREE.Vector3());

  modelRoot.position.x -= center.x;
  modelRoot.position.z -= center.z;
  modelRoot.position.y -= box.min.y;
  modelRoot.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(modelRoot);
  const finalCenter = finalBox.getCenter(new THREE.Vector3());
  const sphere = finalBox.getBoundingSphere(new THREE.Sphere());

  modelBox.copy(finalBox);
  modelCenter.copy(finalCenter);
  modelRadius = Math.max(sphere.radius, 1);
  contourSystem.setModelMetrics(activeModelScale, finalBox.min.y);

  // Restrict GTAO sampling volume to the model (plus falloff margin) for crisp AO & speed
  const aoClipBox = finalBox.clone();
  aoClipBox.min.x -= 0.65;
  aoClipBox.min.z -= 0.65;
  aoClipBox.min.y -= 0.08;
  aoClipBox.max.x += 0.65;
  aoClipBox.max.z += 0.65;
  aoClipBox.max.y += 0.35;
  gtaoPass.setSceneClipBox(aoClipBox);

  computeCameraPresets(modelCenter, modelRadius);

  // Adapt camera clipping and OrbitControls range
  camera.near = Math.max(0.05, modelRadius * 0.015);
  camera.far = Math.max(120, modelRadius * 30);
  camera.updateProjectionMatrix();

  controls.minDistance = modelRadius * 0.42;
  controls.maxDistance = modelRadius * 5.5;

  updateTimeOfDay(currentHour);
  cameraViewManager.resetToInitialView(false);
}

function goToView(viewKey, animate = true) {
  cameraViewManager.goToView(viewKey, animate);
}

function resetCamera(animate = true) {
  cameraViewManager.resetToInitialView(animate);
}

// ============================================================================
// Project List, Ficha Técnica & Discovery
// ============================================================================

function renderProjectList() {
  dom.projectList.innerHTML = '';
  dom.projectCount.textContent = String(projects.length);

  projects.forEach((project, index) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'project-btn';
    button.dataset.index = String(index);

    const idxSpan = document.createElement('span');
    idxSpan.className = 'project-index';
    idxSpan.textContent = formatIndex(index);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'project-name';
    nameSpan.textContent = project.name;

    button.append(idxSpan, nameSpan);
    button.addEventListener('click', () => {
      selectProject(index);
      setSidebarOpen(false);
    });

    li.appendChild(button);
    dom.projectList.appendChild(li);
  });
}

function renderFichaTecnica(fichaTecnica) {
  const norm = normalizeFichaTecnica(fichaTecnica);
  if (dom.fichaArea) dom.fichaArea.textContent = formatFichaArea(norm.area);
  if (dom.fichaLocalizacao) dom.fichaLocalizacao.textContent = formatFichaValue(norm.localizacao);
  if (dom.fichaPessoas) dom.fichaPessoas.textContent = formatFichaValue(norm.pessoas);
  if (dom.fichaAno) dom.fichaAno.textContent = formatFichaValue(norm.ano);
  if (dom.fichaSoftwares) dom.fichaSoftwares.textContent = formatFichaValue(norm.softwares);
}

function updateActiveUI(index) {
  const project = projects[index];
  if (!project) return;

  const buttons = dom.projectList.querySelectorAll('.project-btn');
  buttons.forEach((btn, idx) => {
    const isActive = idx === index;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'true' : 'false');
  });

  const idxText = formatIndex(index);
  dom.viewportIndex.textContent = idxText;
  dom.viewportTitle.textContent = project.name;
  dom.mobileProjectName.textContent = project.name;
  dom.infoIndex.textContent = idxText;
  dom.infoName.textContent = project.name;

  activeProjectFicha = normalizeFichaTecnica(project.fichaTecnica);
  renderFichaTecnica(activeProjectFicha);
  syncDevFichaInputs(activeProjectFicha);

  const displayFile = project.arquivo || String(project.file || '').replace(/\\/g, '/').split('/').pop();
  if (dom.metaFilename) {
    dom.metaFilename.textContent = displayFile;
    dom.metaFilename.title = project.file;
  }
  if (dom.metaFilesize) dom.metaFilesize.textContent = formatBytes(project.size);
  if (dom.metaDimensions) dom.metaDimensions.textContent = '—';
  if (dom.metaGeometry) dom.metaGeometry.textContent = '—';
  if (dom.metaMaterials) dom.metaMaterials.textContent = '—';
}

function selectProject(index) {
  if (index < 0 || index >= projects.length) return;
  if (index === activeProjectIndex && activeModelGroup) {
    resetCamera(true);
    return;
  }

  const project = projects[index];
  setTimePlaying(false);
  activeProjectIndex = index;
  updateActiveUI(index);

  const token = ++loadRequestToken;
  showLoader(project.name);

  const url = buildModelUrl(project);

  gltfLoader.load(
    url,
    (gltf) => {
      if (token !== loadRequestToken) {
        disposeObject3D(gltf.scene);
        return;
      }

      if (activeModelGroup) {
        scene.remove(activeModelGroup);
        disposeObject3D(activeModelGroup);
        activeModelGroup = null;
        clearDynamicSceneState();
      }

      const wrapper = new THREE.Group();
      const modelContainer = new THREE.Group();
      modelContainer.add(gltf.scene);
      wrapper.add(modelContainer);

      // Ensure all meshes (buildings, trees, furniture) cast and receive shadows
      gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        const isTransparentGlass = materials.every(
          (mat) =>
            mat &&
            (matchesMaterialTag(mat.name, 'MAT_VIDRO') ||
              (mat.transparent && typeof mat.opacity === 'number' && mat.opacity < 0.72))
        );

        node.userData.originalMaterial = node.material;
        node.userData.isGlass = isTransparentGlass;
        node.castShadow = true;
        node.receiveShadow = true;
      });

      // Normalize scale & center first so semantic procedural scattering uses consistent world units
      frameModel(modelContainer);
      processSemanticModel(wrapper, gltf.scene, project.name);

      scene.add(wrapper);
      activeModelGroup = wrapper;

      applyProjectConfigToScene(project.config, true);
      // Frame the project's initial view (1st custom view when configured, otherwise automatic Perspectiva)
      cameraViewManager.resetToInitialView(false);
      if (!ENABLE_WHITE_MODEL) {
        isClayMode = false;
        sharedAnimUniforms.uClayMode.value = 0.0;
      } else if (isClayMode) {
        applyMaterialMode();
      }

      updateLoaderProgress(1, 1);
      requestAnimationFrame(() => {
        hideLoader();
      });
    },
    (xhr) => {
      if (token !== loadRequestToken) return;
      const total = xhr.total || project.size || 0;
      updateLoaderProgress(xhr.loaded, total);
    },
    (error) => {
      if (token !== loadRequestToken) return;
      console.error('Erro ao carregar modelo GLB:', error);
      showStatus(
        'Não foi possível carregar o modelo',
        `Verifique se o arquivo "${project.file}" existe na pasta do projeto e está acessível pelo servidor local.`
      );
    }
  );
}

function normalizeModelKey(filename) {
  return String(filename || '').replace(/\\/g, '/').normalize('NFC').toLowerCase().trim();
}

function extractFolderFromRelFile(relPath) {
  const segs = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  if (segs.length >= 3 && segs[0].toLowerCase() === 'projetos') {
    return segs[1];
  }
  return null;
}

function normalizeProjectItem(item) {
  if (typeof item === 'string') {
    const cleanPath = item.replace(/\\/g, '/').replace(/^\/+/, '');
    const folder = extractFolderFromRelFile(cleanPath);
    const arquivo = cleanPath.split('/').pop() || cleanPath;
    const displayName = formatDisplayName(arquivo);
    return {
      id: folder || arquivo,
      folder,
      titulo: displayName,
      subtitulo: null,
      name: displayName,
      arquivo,
      file: cleanPath,
      size: null,
      url: null,
      fichaTecnica: null,
      config: null,
    };
  }
  const cleanFile = String(item.file || item.arquivo || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const folder = item.folder || extractFolderFromRelFile(cleanFile) || null;
  const arquivo = item.arquivo || cleanFile.split('/').pop() || cleanFile;
  const fullFile = cleanFile.includes('/')
    ? cleanFile
    : folder
      ? `${MODELS_FOLDER}/${folder}/${arquivo}`
      : cleanFile;
  const displayName = item.titulo || item.name || formatDisplayName(arquivo);
  return {
    id: item.id || folder || arquivo,
    folder,
    titulo: displayName,
    subtitulo: item.subtitulo ?? null,
    name: displayName,
    arquivo,
    file: fullFile,
    size: item.size ?? null,
    url: item.url ?? null,
    fichaTecnica: item.fichaTecnica ?? null,
    config: item.config && typeof item.config === 'object' ? normalizeProjectConfig(item.config) : null,
  };
}

async function fetchModelList(endpoint) {
  try {
    const response = await fetch(endpoint, { cache: 'no-store' });
    if (!response.ok) return null;
    const data = await response.json();
    const rawList = Array.isArray(data) ? data : data.models;
    if (!Array.isArray(rawList)) return null;

    return rawList
      .filter((item) => item && (typeof item === 'string' || item.file || item.arquivo))
      .map(normalizeProjectItem);
  } catch {
    return null;
  }
}

async function discoverProjects() {
  // Prefer live /api/models (scans Projetos/*/projeto.json in folder order); fall back to consolidated models.json
  const apiList = await fetchModelList('/api/models');
  if (apiList && apiList.length > 0) {
    return apiList;
  }

  const staticList = await fetchModelList('models.json');
  return staticList || apiList || [];
}

// ============================================================================
// Viewport Resize & UI Events
// ============================================================================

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
  grassSystem.updateFireflies(solarState.lastElevationDeg);

  if (activeModelGroup) {
    computeCameraPresets(modelCenter, modelRadius);
  }
}

const _cloudQualityScratch = {
  nuvens: true,
  quantidadeNuvens: 4,
  escalaNuvens: 1.0,
  alturaNuvens: 1.0,
};

function getScaledEntityCount(baseCount, minCount = 1) {
  return scaleCountByQuality(baseCount, qualityController.getPreset().entityCountMult, minCount);
}

function getCloudQualityConfig(cfg) {
  const preset = qualityController.getPreset();
  const baseClouds = Number(cfg?.quantidadeNuvens ?? 4);
  _cloudQualityScratch.nuvens = Boolean(cfg?.nuvens);
  _cloudQualityScratch.quantidadeNuvens = scaleCountByQuality(baseClouds, preset.particlesMult, 1);
  _cloudQualityScratch.escalaNuvens = cfg?.escalaNuvens ?? 1.0;
  _cloudQualityScratch.alturaNuvens = cfg?.alturaNuvens ?? 1.0;
  return _cloudQualityScratch;
}

function syncQualityButtonUI() {
  if (!dom.btnQuality) return;
  const preset = qualityController.getPreset();
  const nextPreset = QUALITY_PRESETS[getNextQualityTier(preset.id)] || QUALITY_PRESETS.medium;
  dom.btnQuality.dataset.quality = preset.id;
  if (dom.qualityLabel) {
    dom.qualityLabel.textContent = preset.shortLabel;
  }
  const tooltip = `Qualidade gráfica: ${preset.label} — ${preset.description} Clique para alternar para ${nextPreset.label}.`;
  dom.btnQuality.title = tooltip;
  dom.btnQuality.setAttribute(
    'aria-label',
    `Qualidade gráfica: ${preset.label}. Clique para alternar para ${nextPreset.label}`
  );
}

function applyQualityPreset(preset) {
  if (!preset) return;

  // 1. Update DirectionalLight shadow map resolution cleanly without leaking GPU render targets
  const targetShadowSize = qualityController.getShadowMapSize(renderer);
  if (
    sunLight.shadow.mapSize.x !== targetShadowSize ||
    sunLight.shadow.mapSize.y !== targetShadowSize
  ) {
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

  // 2. Update renderer & EffectComposer pixel ratio + canvas dimensions
  updateViewportSize();

  // 3. Update instanced grass, flowers & nocturnal fireflies instantly (no geometry rebuild)
  grassSystem.setQualityMultipliers({
    grassDensityMult: preset.grassDensityMult,
    particlesMult: preset.particlesMult,
  });

  // 4. Update real night PointLight budget (keeping 100% of emissives & halo sprites lit)
  lightingSystem.setMaxRealLights(preset.maxNightLights);

  // 5. Immediately sync active entity & particle counts on the current scene
  urbanLifeSystem.refreshNow({
    cfg: activeProjectConfig,
    trafficEnabled: isTrafficEnabled,
    trafficLightsFactor: currentTrafficLightsFactor,
  });
  if (activeDynamicState.cloudSystem) {
    activeDynamicState.cloudSystem.update(
      0,
      sharedAnimUniforms.uTime.value,
      WEATHER_PRESETS[weatherIndex].wind,
      currentGoldenFactor,
      currentNightFactor,
      isClayMode,
      getCloudQualityConfig(activeProjectConfig)
    );
  }
  if (activeDynamicState.butterflySystem) {
    activeDynamicState.butterflySystem.update(
      0,
      sharedAnimUniforms.uTime.value,
      solarState.lastElevationDeg,
      isClayMode,
      activeProjectConfig.borboletas,
      preset.particlesMult
    );
  }

  syncQualityButtonUI();
}

qualityController.setOnChange((preset) => {
  applyQualityPreset(preset);
});

const resizeObserver = new ResizeObserver(() => {
  updateViewportSize();
});
resizeObserver.observe(dom.container);

dom.btnResetCamera.addEventListener('click', () => resetCamera(true));

dom.btnModeFree?.addEventListener('click', () => setSolarMode('free'));
dom.btnModeReal?.addEventListener('click', () => setSolarMode('real'));

dom.solarPanelToggle?.addEventListener('click', () => {
  const isCollapsed = dom.solarPanel.classList.toggle('collapsed');
  dom.solarPanelToggle.setAttribute('aria-expanded', String(!isCollapsed));
});

dom.solarCity?.addEventListener('change', (event) => {
  applyCityPreset(event.target.value);
});

const handleManualCoords = () => {
  const lat = Number(dom.solarLat?.value);
  const lon = Number(dom.solarLon?.value);
  if (!Number.isNaN(lat)) solarState.lat = THREE.MathUtils.clamp(lat, -90, 90);
  if (!Number.isNaN(lon)) solarState.lon = THREE.MathUtils.clamp(lon, -180, 180);
  solarState.cityKey = 'custom';
  if (dom.solarCity) dom.solarCity.value = 'custom';
  updateTimeOfDay(currentHour);
};
dom.solarLat?.addEventListener('input', handleManualCoords);
dom.solarLon?.addEventListener('input', handleManualCoords);

dom.solarDateChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const dateVal = chip.dataset.date;
    if (!dateVal) return;
    solarState.dateStr = dateVal;
    if (dom.solarDate) dom.solarDate.value = dateVal;
    syncDatePresetChips();
    updateTimeOfDay(currentHour);
  });
});

dom.solarDate?.addEventListener('change', (event) => {
  if (!event.target.value) return;
  solarState.dateStr = event.target.value;
  syncDatePresetChips();
  updateTimeOfDay(currentHour);
});

const handleNorthSliderUpdate = (event, syncSliderThumb = false) => {
  const normalized = normalizeNorthAngleDeg(event.target.value) ?? 0;
  solarState.northAngleDeg = normalized;
  if (!isSyncingProjectConfig) {
    activeProjectConfig.norteGraus = normalized;
  }
  if (syncSliderThumb) {
    syncNorthControlsUI();
  } else if (dom.solarNorthValue) {
    dom.solarNorthValue.textContent = `${normalized}°`;
  }
  updateTimeOfDay(currentHour);
};
dom.solarNorthSlider?.addEventListener('input', (event) => handleNorthSliderUpdate(event, false));
dom.solarNorthSlider?.addEventListener('change', (event) => handleNorthSliderUpdate(event, true));

dom.btnSolarArc?.addEventListener('click', () => {
  setSolarArcVisible(!solarState.showSolarArc);
});

dom.btnPlayTime?.addEventListener('click', toggleTimePlaying);

dom.timeSlider?.addEventListener('pointerdown', () => {
  setTimePlaying(false);
});
dom.timeSlider?.addEventListener('input', (event) => {
  setTimePlaying(false);
  updateTimeOfDay(Number(event.target.value));
});

dom.solarTimeSlider?.addEventListener('pointerdown', () => {
  setTimePlaying(false);
});
dom.solarTimeSlider?.addEventListener('input', (event) => {
  setTimePlaying(false);
  updateTimeOfDay(Number(event.target.value));
});

dom.btnWeather?.addEventListener('click', cycleWeatherPreset);
dom.btnSoilMode?.addEventListener('click', toggleSoilCutMode);
dom.btnTraffic?.addEventListener('click', toggleTrafficMode);
dom.btnQuality?.addEventListener('click', () => qualityController.cycleTier());
dom.btnAudio?.addEventListener('click', toggleAmbientAudio);
dom.btnContours?.addEventListener('click', toggleContoursMode);
dom.btnClayMode?.addEventListener('click', toggleClayMode);

// Developer / Curation Panel Events (?dev=1 only)
if (IS_DEV_MODE) {
  dom.devPanelToggle?.addEventListener('click', () => {
    const isCollapsed = dom.devPanel.classList.toggle('collapsed');
    dom.devPanelToggle.setAttribute('aria-expanded', String(!isCollapsed));
  });

  const bindDevToggle = (el, key) => {
    el?.addEventListener('change', () => {
      activeProjectConfig[key] = Boolean(el.checked);
      applyProjectConfigToScene(activeProjectConfig, false);
    });
  };
  bindDevToggle(dom.devCfgGrama, 'grama');
  bindDevToggle(dom.devCfgCopas, 'copasProcedurais');
  bindDevToggle(dom.devCfgPassaros, 'passaros');
  bindDevToggle(dom.devCfgBorboletas, 'borboletas');
  bindDevToggle(dom.devCfgNuvens, 'nuvens');

  dom.devCfgAlturaGrama?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.alturaGrama = THREE.MathUtils.clamp(
      Math.round(val * 20) / 20,
      GRASS_HEIGHT_MIN,
      GRASS_HEIGHT_MAX
    );
    if (dom.devCfgAlturaGramaVal) {
      dom.devCfgAlturaGramaVal.textContent = `${activeProjectConfig.alturaGrama.toFixed(2)}×`;
    }
    syncGrassAndFlowersVisibility();
  });

  dom.devCfgDensidadeGrama?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.densidadeGrama = THREE.MathUtils.clamp(
      Math.round(val * 20) / 20,
      GRASS_DENSITY_MIN,
      GRASS_DENSITY_MAX
    );
    if (dom.devCfgDensidadeGramaVal) {
      dom.devCfgDensidadeGramaVal.textContent = `${Math.round(activeProjectConfig.densidadeGrama * 100)}%`;
    }
    syncGrassAndFlowersVisibility();
  });

  dom.devCfgDensidadeFlores?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.densidadeFlores = THREE.MathUtils.clamp(Math.round(val * 10) / 10, 0.0, 2.5);
    if (dom.devCfgDensidadeFloresVal) {
      dom.devCfgDensidadeFloresVal.textContent = `${activeProjectConfig.densidadeFlores.toFixed(1)}×`;
    }
    syncGrassAndFlowersVisibility();
  });

  dom.devCfgPessoasParque?.addEventListener('change', (event) => {
    activeProjectConfig.pessoasParque = Boolean(event.target.checked);
    urbanLifeSystem.updatePark(0, { cfg: activeProjectConfig });
  });

  dom.devCfgQtdParque?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.quantidadeParque = THREE.MathUtils.clamp(Math.round(val), 4, 30);
    if (dom.devCfgQtdParqueVal) {
      dom.devCfgQtdParqueVal.textContent = String(activeProjectConfig.quantidadeParque);
    }
    urbanLifeSystem.updatePark(0, { cfg: activeProjectConfig });
  });

  bindDevToggle(dom.devCfgTrafego, 'trafego');
  bindDevToggle(dom.devCfgPedestres, 'pedestres');
  bindDevToggle(dom.devCfgAnimais, 'animais');
  bindDevToggle(dom.devCfgLeito, 'ecossistemaLeito');
  bindDevToggle(dom.devCfgAgua, 'aguaInterativa');
  bindDevToggle(dom.devCfgFumaca, 'fumaca');
  bindDevToggle(dom.devCfgSom, 'somAmbiente');

  dom.devCfgVolumeSom?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.volumeSom = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.0, 1.0);
    if (dom.devCfgVolumeSomVal) {
      dom.devCfgVolumeSomVal.textContent = `${Math.round(activeProjectConfig.volumeSom * 100)}%`;
    }
    audioEngine.syncMasterGain(activeProjectConfig, isClayMode, 0.25);
  });

  // Anchor ratios on drag start so linked urban scale adjusts cars, pedestrians & animals proportionally without drift
  let urbanScaleAnchor = { car: 1.0, ped: 1.0, animal: 1.0 };
  const captureUrbanScaleAnchor = () => {
    urbanScaleAnchor = {
      car: Math.max(activeProjectConfig.escalaCarros, 0.25),
      ped: Math.max(activeProjectConfig.escalaPedestres, 0.25),
      animal: Math.max(activeProjectConfig.escalaAnimais, 0.25),
    };
  };

  const refreshUrbanEntitiesNow = () => {
    if (dom.devCfgEscalaCarros) dom.devCfgEscalaCarros.value = String(activeProjectConfig.escalaCarros);
    if (dom.devCfgEscalaCarrosVal) {
      dom.devCfgEscalaCarrosVal.textContent = `${activeProjectConfig.escalaCarros.toFixed(2)}×`;
    }
    if (dom.devCfgEscalaPedestres) dom.devCfgEscalaPedestres.value = String(activeProjectConfig.escalaPedestres);
    if (dom.devCfgEscalaPedestresVal) {
      dom.devCfgEscalaPedestresVal.textContent = `${activeProjectConfig.escalaPedestres.toFixed(2)}×`;
    }
    if (dom.devCfgEscalaAnimais) dom.devCfgEscalaAnimais.value = String(activeProjectConfig.escalaAnimais);
    if (dom.devCfgEscalaAnimaisVal) {
      dom.devCfgEscalaAnimaisVal.textContent = `${activeProjectConfig.escalaAnimais.toFixed(2)}×`;
    }
    urbanLifeSystem.refreshNow({
      cfg: activeProjectConfig,
      trafficEnabled: isTrafficEnabled,
      trafficLightsFactor: currentTrafficLightsFactor,
    });
  };

  dom.devCfgVincularEscala?.addEventListener('change', (event) => {
    activeProjectConfig.vincularEscalaUrbana = Boolean(event.target.checked);
    captureUrbanScaleAnchor();
  });

  dom.devCfgEscalaCarros?.addEventListener('pointerdown', captureUrbanScaleAnchor);
  dom.devCfgEscalaCarros?.addEventListener('focus', captureUrbanScaleAnchor);
  dom.devCfgEscalaCarros?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    const nextCar = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.25, 3.0);
    activeProjectConfig.escalaCarros = nextCar;

    if (activeProjectConfig.vincularEscalaUrbana) {
      const ratio = nextCar / Math.max(urbanScaleAnchor.car, 0.25);
      activeProjectConfig.escalaPedestres = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.ped * ratio * 20) / 20,
        0.25,
        3.0
      );
      activeProjectConfig.escalaAnimais = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.animal * ratio * 20) / 20,
        0.25,
        3.0
      );
    }
    refreshUrbanEntitiesNow();
  });

  dom.devCfgQtdCarros?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.quantidadeCarros = THREE.MathUtils.clamp(Math.round(val), 1, 12);
    if (dom.devCfgQtdCarrosVal) {
      dom.devCfgQtdCarrosVal.textContent = String(activeProjectConfig.quantidadeCarros);
    }
    urbanLifeSystem.updateTraffic(0, {
      cfg: activeProjectConfig,
      trafficEnabled: isTrafficEnabled,
      trafficLightsFactor: currentTrafficLightsFactor,
    });
  });

  dom.devCfgEscalaPedestres?.addEventListener('pointerdown', captureUrbanScaleAnchor);
  dom.devCfgEscalaPedestres?.addEventListener('focus', captureUrbanScaleAnchor);
  dom.devCfgEscalaPedestres?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    const nextPed = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.25, 3.0);
    activeProjectConfig.escalaPedestres = nextPed;

    if (activeProjectConfig.vincularEscalaUrbana) {
      const ratio = nextPed / Math.max(urbanScaleAnchor.ped, 0.25);
      activeProjectConfig.escalaCarros = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.car * ratio * 20) / 20,
        0.25,
        3.0
      );
      activeProjectConfig.escalaAnimais = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.animal * ratio * 20) / 20,
        0.25,
        3.0
      );
    }
    refreshUrbanEntitiesNow();
  });

  dom.devCfgQtdPedestres?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.quantidadePedestres = THREE.MathUtils.clamp(Math.round(val), 2, 30);
    if (dom.devCfgQtdPedestresVal) {
      dom.devCfgQtdPedestresVal.textContent = String(activeProjectConfig.quantidadePedestres);
    }
    urbanLifeSystem.updatePedestrians(0, { cfg: activeProjectConfig });
    urbanLifeSystem.updatePark(0, { cfg: activeProjectConfig });
  });

  dom.devCfgEscalaAnimais?.addEventListener('pointerdown', captureUrbanScaleAnchor);
  dom.devCfgEscalaAnimais?.addEventListener('focus', captureUrbanScaleAnchor);
  dom.devCfgEscalaAnimais?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    const nextAnim = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.25, 3.0);
    activeProjectConfig.escalaAnimais = nextAnim;

    if (activeProjectConfig.vincularEscalaUrbana) {
      const ratio = nextAnim / Math.max(urbanScaleAnchor.animal, 0.25);
      activeProjectConfig.escalaCarros = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.car * ratio * 20) / 20,
        0.25,
        3.0
      );
      activeProjectConfig.escalaPedestres = THREE.MathUtils.clamp(
        Math.round(urbanScaleAnchor.ped * ratio * 20) / 20,
        0.25,
        3.0
      );
    }
    refreshUrbanEntitiesNow();
  });

  dom.devCfgQtdAnimais?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.quantidadeAnimais = THREE.MathUtils.clamp(Math.round(val), 1, 12);
    if (dom.devCfgQtdAnimaisVal) {
      dom.devCfgQtdAnimaisVal.textContent = String(activeProjectConfig.quantidadeAnimais);
    }
    urbanLifeSystem.updateAnimals(0, { cfg: activeProjectConfig });
  });

  const refreshCloudsNow = () => {
    if (activeDynamicState.cloudSystem) {
      activeDynamicState.cloudSystem.update(
        0,
        sharedAnimUniforms.uTime.value,
        WEATHER_PRESETS[weatherIndex].wind,
        currentGoldenFactor,
        currentNightFactor,
        isClayMode,
        getCloudQualityConfig(activeProjectConfig)
      );
    }
  };

  dom.devCfgQtdNuvens?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.quantidadeNuvens = THREE.MathUtils.clamp(Math.round(val), 1, 10);
    if (dom.devCfgQtdNuvensVal) dom.devCfgQtdNuvensVal.textContent = String(activeProjectConfig.quantidadeNuvens);
    refreshCloudsNow();
  });

  dom.devCfgEscalaNuvens?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.escalaNuvens = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.4, 2.5);
    if (dom.devCfgEscalaNuvensVal) {
      dom.devCfgEscalaNuvensVal.textContent = `${activeProjectConfig.escalaNuvens.toFixed(2)}×`;
    }
    refreshCloudsNow();
  });

  dom.devCfgAlturaNuvens?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.alturaNuvens = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0.4, 2.2);
    if (dom.devCfgAlturaNuvensVal) {
      dom.devCfgAlturaNuvensVal.textContent = `${activeProjectConfig.alturaNuvens.toFixed(2)}×`;
    }
    refreshCloudsNow();
  });

  dom.devCfgModoSolar?.addEventListener('change', (event) => {
    activeProjectConfig.modoSolar = event.target.value === 'carta' ? 'carta' : 'livre';
    applyProjectConfigToScene(activeProjectConfig, true);
  });

  dom.devCfgHora?.addEventListener('change', (event) => {
    const val = Number(event.target.value);
    if (Number.isFinite(val)) {
      activeProjectConfig.horaInicial = THREE.MathUtils.clamp(Math.round(val * 20) / 20, 0, 24);
      applyProjectConfigToScene(activeProjectConfig, true);
    }
  });

  dom.devCfgClima?.addEventListener('change', (event) => {
    const val = event.target.value;
    if (Object.prototype.hasOwnProperty.call(CLIMA_TO_WEATHER_INDEX, val)) {
      activeProjectConfig.clima = val;
      applyProjectConfigToScene(activeProjectConfig, true);
    }
  });

  dom.devCfgCorteSolo?.addEventListener('change', (event) => {
    activeProjectConfig.corteSolo = event.target.value === 'liso' ? 'liso' : 'geologico';
    applyProjectConfigToScene(activeProjectConfig, true);
  });

  dom.devCfgIntensidadeLuzes?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.intensidadeLuzes = THREE.MathUtils.clamp(
      Math.round(val * 20) / 20,
      LIGHTING_INTENSITY_MIN,
      LIGHTING_INTENSITY_MAX
    );
    if (dom.devCfgIntensidadeLuzesVal) {
      dom.devCfgIntensidadeLuzesVal.textContent = `${activeProjectConfig.intensidadeLuzes.toFixed(2)}×`;
    }
    updateNightLights(currentNightFactor);
  });

  // Custom camera views controls (Dev Mode)
  dom.btnDevCaptureView?.addEventListener('click', () => {
    const includeHour = Boolean(dom.devViewLinkHour?.checked);
    const created = cameraViewManager.captureCurrentView({
      includeHour,
      currentHour,
    });
    if (!created) {
      setDevStatus('Limite máximo de 12 vistas personalizadas atingido.', 'error');
      return;
    }
    syncProjectViewsState(created.id);
    setDevStatus(`Vista "${created.nome}" capturada. Clique em Salvar para gravar.`, 'success');
  });

  dom.btnDevResetViews?.addEventListener('click', () => {
    cameraViewManager.restoreDefaultViews();
    syncProjectViewsState();
    setDevStatus('Vistas padrão restauradas. Clique em Salvar para gravar.', 'success');
  });

  // Topographic contour lines controls (Dev Mode)
  dom.devCfgCurvas?.addEventListener('change', (event) => {
    activeProjectConfig.curvasNivel = Boolean(event.target.checked);
    isContoursEnabled = activeProjectConfig.curvasNivel;
    applyContoursMode();
  });

  dom.devCfgCurvasStep?.addEventListener('change', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.equidistanciaCurvas = normalizeContourConfig({
      equidistanciaCurvas: val,
    }).equidistanciaCurvas;
    applyContoursMode();
  });

  dom.devCfgCurvasMestra?.addEventListener('change', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.curvaMestraCada = normalizeContourConfig({
      curvaMestraCada: val,
    }).curvaMestraCada;
    applyContoursMode();
  });

  dom.devCfgCurvasOpacidade?.addEventListener('input', (event) => {
    const val = Number(event.target.value);
    if (!Number.isFinite(val)) return;
    activeProjectConfig.opacidadeCurvas = normalizeContourConfig({
      opacidadeCurvas: val,
    }).opacidadeCurvas;
    if (dom.devCfgCurvasOpacidadeVal) {
      dom.devCfgCurvasOpacidadeVal.textContent = `${Math.round(activeProjectConfig.opacidadeCurvas * 100)}%`;
    }
    applyContoursMode();
  });

  dom.devCfgCurvasOcultarGrama?.addEventListener('change', (event) => {
    activeProjectConfig.ocultarGramaCurvas = Boolean(event.target.checked);
    applyContoursMode();
  });

  // Live editing for Ficha Técnica metadata fields
  const bindDevFichaField = (inputEl, key) => {
    inputEl?.addEventListener('input', (event) => {
      activeProjectFicha[key] = String(event.target.value ?? '');
      const project = projects[activeProjectIndex];
      if (project) {
        project.fichaTecnica = buildPersistableFichaSnapshot();
      }
      renderFichaTecnica(activeProjectFicha);
    });
  };
  bindDevFichaField(dom.devFichaArea, 'area');
  bindDevFichaField(dom.devFichaLocalizacao, 'localizacao');
  bindDevFichaField(dom.devFichaPessoas, 'pessoas');
  bindDevFichaField(dom.devFichaAno, 'ano');
  bindDevFichaField(dom.devFichaSoftwares, 'softwares');

  dom.btnDevSave?.addEventListener('click', saveActiveProjectConfig);
  dom.btnDevCopyJson?.addEventListener('click', copyActiveProjectJson);

  dom.btnDevCopyPublic?.addEventListener('click', async () => {
    const project = projects[activeProjectIndex];
    if (!project) return;
    const url = buildPublicProjectUrl(project);
    try {
      await copyTextToClipboard(url);
      setDevStatus('Link público copiado para a área de transferência.', 'success');
    } catch {
      setDevStatus('Não foi possível copiar o link automaticamente.', 'error');
    }
  });

  dom.btnDevOpenPublic?.addEventListener('click', () => {
    const project = projects[activeProjectIndex];
    if (!project) return;
    const url = buildPublicProjectUrl(project);
    window.open(url, '_blank', 'noopener,noreferrer');
  });
}

dom.menuToggle.addEventListener('click', () => {
  const isOpen = dom.sidebar.classList.contains('open');
  setSidebarOpen(!isOpen);
});
dom.menuClose.addEventListener('click', () => setSidebarOpen(false));
dom.backdrop.addEventListener('click', () => setSidebarOpen(false));

dom.infoToggle?.addEventListener('click', () => {
  const isCollapsed = dom.infoPanel.classList.contains('collapsed');
  setInfoPanelCollapsed(!isCollapsed);
});

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = event.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (/^[1-9]$/.test(event.key)) {
    cameraViewManager.goToViewByIndex(Number(event.key) - 1, true);
    return;
  }

  switch (event.key) {
    case 'Escape':
      setSidebarOpen(false);
      break;
    case 'r':
    case 'R':
      resetCamera(true);
      break;
    case 'c':
    case 'C':
      toggleContoursMode();
      break;
    case 'm':
    case 'M':
      if (ENABLE_WHITE_MODEL) {
        toggleClayMode();
      }
      break;
    case 'g':
    case 'G':
      if (IS_DEV_MODE) {
        toggleSoilCutMode();
      }
      break;
    case 't':
    case 'T':
      toggleTrafficMode();
      break;
    case 'v':
    case 'V':
      cycleWeatherPreset();
      break;
    case 'p':
    case 'P':
      toggleTimePlaying();
      break;
    case 's':
    case 'S':
      toggleAmbientAudio();
      break;
    default:
      break;
  }
});

// ============================================================================
// Interactive 3D Sun ↔ Moon Drag Controller (Continuous 24h Cycle)
// ============================================================================

const celestialRaycaster = new THREE.Raycaster();
const celestialPointerNdc = new THREE.Vector2();
const celestialDragState = {
  active: false,
  pointerId: null,
  body: 'sun',
  isHovering: false,
};

function setCelestialRayFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  celestialPointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  celestialPointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  celestialRaycaster.setFromCamera(celestialPointerNdc, camera);
  return true;
}

function hitTestCelestialOrb(event) {
  if (!setCelestialRayFromEvent(event)) return null;
  const targets = solarArcHelper.getHitTargets();
  if (!targets || targets.length === 0) return null;
  const hits = celestialRaycaster.intersectObjects(targets, false);
  return hits.length > 0 ? hits[0] : null;
}

// Capture phase fires BEFORE OrbitControls so grabbing the Sun/Moon never orbits the camera
function handleCelestialPointerDown(event) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const hit = hitTestCelestialOrb(event);
  if (!hit) return;

  celestialDragState.active = true;
  celestialDragState.pointerId = event.pointerId;
  celestialDragState.body = hit.object.userData?.celestialBody || solarArcHelper.getActiveBody();
  celestialDragState.isHovering = true;

  controls.enabled = false;
  setTimePlaying(false);
  cameraViewManager.cancelAnimation();
  waterSystem.cancelPointer();

  renderer.domElement.style.cursor = 'grabbing';
  solarArcHelper.setHoverState(true, true);

  event.preventDefault();
  event.stopPropagation();
  try {
    renderer.domElement.setPointerCapture(event.pointerId);
  } catch {
    // Ignore if pointer capture is unsupported
  }
}

function handleCelestialPointerMove(event) {
  if (celestialDragState.active) {
    if (event.pointerId !== celestialDragState.pointerId) return;
    if (!setCelestialRayFromEvent(event)) return;

    const nextHour = solarArcHelper.projectRayToHour(
      celestialRaycaster.ray,
      currentHour,
      celestialDragState.body
    );
    updateTimeOfDay(nextHour);

    // Flip tracked body once clearly across the horizon so continuous 24h loops work effortlessly
    if (celestialDragState.body === 'sun' && solarState.lastElevationDeg < -5.5) {
      celestialDragState.body = 'moon';
    } else if (celestialDragState.body === 'moon' && solarState.lastElevationDeg > 5.5) {
      celestialDragState.body = 'sun';
    }

    renderer.domElement.style.cursor = 'grabbing';
    event.preventDefault();
    return;
  }

  // Idle hover check (skip while OrbitControls is actively rotating with a mouse button pressed)
  if (event.buttons > 0) {
    if (celestialDragState.isHovering) {
      celestialDragState.isHovering = false;
      renderer.domElement.style.cursor = '';
      solarArcHelper.setHoverState(false, false);
    }
    return;
  }

  const hovered = Boolean(hitTestCelestialOrb(event));
  if (hovered !== celestialDragState.isHovering) {
    celestialDragState.isHovering = hovered;
    renderer.domElement.style.cursor = hovered ? 'grab' : '';
    solarArcHelper.setHoverState(hovered, false);
  }
}

function endCelestialDrag(event) {
  if (!celestialDragState.active) return;
  if (event && event.pointerId !== undefined && event.pointerId !== celestialDragState.pointerId) return;

  const pid = celestialDragState.pointerId;
  celestialDragState.active = false;
  celestialDragState.pointerId = null;

  controls.enabled = true;

  if (pid !== null) {
    try {
      if (renderer.domElement.hasPointerCapture?.(pid)) {
        renderer.domElement.releasePointerCapture(pid);
      }
    } catch {
      // Ignore release errors
    }
  }

  const stillHovering = event && event.type === 'pointerup' ? Boolean(hitTestCelestialOrb(event)) : false;
  celestialDragState.isHovering = stillHovering;
  renderer.domElement.style.cursor = stillHovering ? 'grab' : '';
  solarArcHelper.setHoverState(stillHovering, false);
}

renderer.domElement.addEventListener('pointerdown', handleCelestialPointerDown, { capture: true });
renderer.domElement.addEventListener('pointermove', handleCelestialPointerMove);
renderer.domElement.addEventListener('pointerup', endCelestialDrag);
renderer.domElement.addEventListener('pointercancel', endCelestialDrag);
renderer.domElement.addEventListener('lostpointercapture', endCelestialDrag);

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

  const weather = WEATHER_PRESETS[weatherIndex];

  // Smooth automatic solar clock progression (Play/Pause button or shortcut P)
  if (isTimePlaying && dt > 0) {
    const nextHour = (currentHour + TIME_PLAY_SPEED * dt) % 24;
    updateTimeOfDay(nextHour);
  }

  // Animate water surface normal map ripples
  if (activeDynamicState.waterMaterials.length > 0) {
    const waveDelta = dt * 0.055 * weather.waveSpeed;
    for (const waterMat of activeDynamicState.waterMaterials) {
      if (waterMat.normalMap) {
        waterMat.normalMap.offset.x = (waterMat.normalMap.offset.x + waveDelta) % 1;
        waterMat.normalMap.offset.y = (waterMat.normalMap.offset.y + waveDelta * 0.62) % 1;
      }
    }
  }

  // Animate interactive water splash droplets
  waterSystem.updateSplashes(dt);

  // Animate rising smoke emitters
  if (activeProjectConfig.fumaca) {
    for (const smoke of activeDynamicState.smokeSystems) {
      smoke.update(dt, elapsedSec, weather.wind);
    }
  }

  // Animate urban traffic, pedestrians/cats, park leisure & trail animals (js/urbanLife.js)
  urbanLifeSystem.update(dt, {
    cfg: activeProjectConfig,
    trafficEnabled: isTrafficEnabled,
    trafficLightsFactor: currentTrafficLightsFactor,
  });

  // Animate volumetric cumulus clouds synced with wind, solar atmosphere & Box3 edge fade
  if (activeDynamicState.cloudSystem) {
    activeDynamicState.cloudSystem.update(
      dt,
      elapsedSec,
      weather.wind,
      currentGoldenFactor,
      currentNightFactor,
      isClayMode,
      getCloudQualityConfig(activeProjectConfig)
    );
  }

  // Animate daytime flower-patch butterflies
  if (activeDynamicState.butterflySystem) {
    activeDynamicState.butterflySystem.update(
      dt,
      elapsedSec,
      solarState.lastElevationDeg,
      isClayMode,
      activeProjectConfig.borboletas,
      qualityPreset.particlesMult
    );
  }

  // Animate circling bird flock
  if (activeProjectConfig.passaros) {
    birdFlock.update(elapsedSec, weather.wind, currentNightFactor);
  } else {
    birdFlock.group.visible = false;
  }

  // Update spatial architectural soundscape (Web Audio API)
  audioEngine.update(dt, {
    weatherPreset: weather,
    nightFactor: currentNightFactor,
    sunElevationDeg: solarState.lastElevationDeg,
    activeCam: camera,
    cfg: activeProjectConfig,
    trafficActive: isTrafficEnabled,
    clayActive: isClayMode,
    modelBox,
    modelRadius,
  });

  // Smooth cubic camera view transition (js/views.js)
  cameraViewManager.updateAnimation(now);

  controls.update();
  composer.render();
}

// ============================================================================
// Init
// ============================================================================

async function init() {
  if (window.matchMedia('(max-width: 860px)').matches) {
    setInfoPanelCollapsed(true);
  }

  if (IS_DEV_MODE) {
    dom.devPanel?.classList.remove('hidden');
  } else {
    dom.devPanel?.classList.add('hidden');
  }

  if (!ENABLE_WHITE_MODEL) {
    isClayMode = false;
    sharedAnimUniforms.uClayMode.value = 0.0;
    if (dom.btnClayMode) dom.btnClayMode.hidden = true;
    if (dom.dockDividerClay) dom.dockDividerClay.hidden = true;
  } else {
    if (dom.btnClayMode) dom.btnClayMode.hidden = false;
    if (dom.dockDividerClay) dom.dockDividerClay.hidden = false;
    if (dom.infoShortcuts && !dom.infoShortcuts.querySelector('[data-shortcut="clay"]')) {
      const clayHint = document.createElement('span');
      clayHint.dataset.shortcut = 'clay';
      clayHint.textContent = 'M: maquete';
      dom.infoShortcuts.appendChild(clayHint);
    }
  }

  updateViewportSize();
  renderPublicViewButtons();
  renderDevViewsList();
  syncNorthControlsUI();
  syncDatePresetChips();
  setSolarMode('free');
  applyWeatherPreset();
  applySoilCutMode();
  applyTrafficMode();
  applyContoursMode();
  syncQualityButtonUI();
  syncAudioButtonUI();
  requestAnimationFrame(animate);

  projects = await discoverProjects();

  if (projects.length === 0) {
    dom.viewportTitle.textContent = 'Nenhum projeto';
    dom.mobileProjectName.textContent = 'Nenhum projeto';
    showStatus(
      'Nenhum arquivo .glb encontrado',
      `Adicione arquivos .glb na pasta "${MODELS_FOLDER}" e recarregue a página.`
    );
    return;
  }

  renderProjectList();

  let initialIndex = 0;
  if (INITIAL_PROJECT_PARAM) {
    const wanted = normalizeModelKey(INITIAL_PROJECT_PARAM);
    const foundIdx = projects.findIndex(
      (p) =>
        normalizeModelKey(p.id || '') === wanted ||
        normalizeModelKey(p.folder || '') === wanted ||
        normalizeModelKey(p.file || '') === wanted ||
        normalizeModelKey(p.name || '') === wanted
    );
    if (foundIdx >= 0) initialIndex = foundIdx;
  }
  selectProject(initialIndex);
}

init();