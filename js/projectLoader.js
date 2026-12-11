// ============================================================================
// Project Discovery, GLB/DRACO Loader, Box3 Framing & Disposal (js/projectLoader.js)
// ES Module nativo — 100% compatível com hospedagem estática (models.json +
// Projetos/<pasta>/projeto.json) e com o modo ?dev=1 do server.ps1.
// ============================================================================

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { DEFAULT_CAMERA_FOV, normalizeCustomViews } from './views.js';
import { DEFAULT_CONTOUR_CONFIG, normalizeContourConfig } from './contours.js';
import { DEFAULT_GRASS_CONFIG, normalizeGrassConfig } from './grass.js';
import { DEFAULT_LIGHTING_CONFIG, normalizeLightingConfig } from './lighting.js';
import {
  DEFAULT_ROAD_EMBELLISHMENT_CONFIG,
  collectRoadMeshes,
  normalizeRoadEmbellishmentConfig,
} from './roadEmbellishment.js';
import {
  DEFAULT_TREE_PROXY_CONFIG,
  extractTreeProxyMarkers,
  normalizeTreeProxyConfig,
} from './treeScatter.js';
import { isTransparentGlassMesh } from './materials.js';
import { DEFAULT_LEAF_DENSITY, normalizeLeafDensity } from './vegetationShaders.js';
import { CITY_PRESETS, CLIMA_TO_WEATHER_INDEX, readRawNorthAngleDeg } from './solar.js';

export const MODELS_FOLDER = 'Projetos';
export const TARGET_MODEL_SIZE = 10;

export const DEFAULT_PROJECT_CONFIG = {
  grama: true,
  ...DEFAULT_GRASS_CONFIG,
  densidadeFlores: 1.0,
  borboletas: true,
  copasProcedurais: true,
  densidadeFolhas: DEFAULT_LEAF_DENSITY,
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
  ...DEFAULT_ROAD_EMBELLISHMENT_CONFIG,
  ...DEFAULT_TREE_PROXY_CONFIG,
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

export function normalizeProjectConfig(raw) {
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
  const densidadeFolhas = normalizeLeafDensity(src.densidadeFolhas);
  const roadEmbellishCfg = normalizeRoadEmbellishmentConfig(src);
  const treeProxyCfg = normalizeTreeProxyConfig(src);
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
    densidadeFolhas,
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
    ...roadEmbellishCfg,
    ...treeProxyCfg,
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

export function formatDisplayName(filename) {
  const baseName = String(filename || '').replace(/\\/g, '/').split('/').pop() || '';
  const withoutExt = baseName.replace(/\.(glb|gltf)$/i, '');
  const cleaned = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return baseName || String(filename || '');
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatIndex(index) {
  return String(index + 1).padStart(2, '0');
}

export function encodeRelativePath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function buildModelUrl(project) {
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

export function normalizeModelKey(filename) {
  return String(filename || '').replace(/\\/g, '/').normalize('NFC').toLowerCase().trim();
}

export function extractFolderFromRelFile(relPath) {
  const segs = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  if (segs.length >= 3 && segs[0].toLowerCase() === 'projetos') {
    return segs[1];
  }
  return null;
}

export function normalizeProjectItem(item) {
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

export function createProjectLoader({
  isDevMode = false,
  scene,
  camera,
  controls,
  gtaoPass,
  activeDynamicState,
  isSharedTexture,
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
  onModelBoundsUpdated,
  onModelStats,
  onActiveModelChanged,
  onProjectLoaded,
}) {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  let projects = [];
  let activeProjectIndex = -1;
  let activeModelGroup = null;
  let loadRequestToken = 0;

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

  /**
   * Hydrates optional metadata from static `Projetos/<pasta>/projeto.json`
   * so static hosting works cleanly even when `models.json` holds minimal entries.
   */
  async function hydrateProjectJson(project) {
    if (!project || !project.folder || project._jsonHydrated) return project;
    project._jsonHydrated = true;
    const jsonUrl = encodeRelativePath(`${MODELS_FOLDER}/${project.folder}/projeto.json`);
    try {
      const response = await fetch(jsonUrl, { cache: 'no-store' });
      if (!response.ok) return project;
      const raw = await response.json();
      if (!raw || typeof raw !== 'object') return project;

      const arquivo = raw.arquivo || project.arquivo;
      const titulo = raw.titulo || raw.name || project.titulo || project.name;
      if (raw.id) project.id = raw.id;
      if (titulo) {
        project.titulo = titulo;
        project.name = titulo;
      }
      if (raw.subtitulo !== undefined) project.subtitulo = raw.subtitulo;
      if (arquivo) {
        project.arquivo = arquivo;
        project.file = `${MODELS_FOLDER}/${project.folder}/${arquivo}`;
      }
      if (raw.fichaTecnica && typeof raw.fichaTecnica === 'object') {
        project.fichaTecnica = raw.fichaTecnica;
      }
      if (raw.config && typeof raw.config === 'object') {
        project.config = normalizeProjectConfig(raw.config);
      }
    } catch {
      // projeto.json is optional; keep consolidated models.json metadata
    }
    return project;
  }

  async function discoverProjects() {
    if (isDevMode) {
      // In ?dev=1 mode, prefer live /api/models from server.ps1; fall back to static models.json
      const apiList = await fetchModelList('/api/models');
      if (apiList && apiList.length > 0) {
        projects = apiList;
        return projects;
      }
      const staticFallback = await fetchModelList('models.json');
      projects = staticFallback || apiList || [];
      return projects;
    }

    // In public mode, rely 100% on static models.json (zero dependency on server.ps1 endpoints)
    const staticList = await fetchModelList('models.json');
    if (staticList && staticList.length > 0) {
      projects = staticList;
      return projects;
    }

    // Fallback only if static models.json has not been generated yet
    const apiFallback = await fetchModelList('/api/models');
    projects = apiFallback || staticList || [];
    return projects;
  }

  function disposeObject3D(root) {
    if (!root) return;
    const isActiveModel = root === activeModelGroup;
    if (isActiveModel) {
      audioEngine.onModelDisposed();
      waterSystem.clearSplashes();
      waterSystem.resetRipples();
      contourSystem.resetModelMetrics();
      lightingSystem.onModelDisposed();
      urbanLifeSystem.onModelDisposed();
      roadEmbellishmentSystem?.onModelDisposed?.();
      treeScatterSystem?.onModelDisposed?.();
      grassSystem.onModelDisposed();
      activeDynamicState.trafficSystem = null;
      activeDynamicState.pedestrianSystem = null;
      activeDynamicState.parkSystem = null;
      activeDynamicState.animalSystem = null;
      if (activeDynamicState.cloudSystem?.dispose) {
        activeDynamicState.cloudSystem.dispose();
        activeDynamicState.cloudSystem = null;
      }
      if (activeDynamicState.treeSoilTexture && !isSharedTexture(activeDynamicState.treeSoilTexture)) {
        activeDynamicState.treeSoilTexture.dispose();
      }
      activeDynamicState.treeSoilTexture = null;
      for (const tex of activeDynamicState.disposableTextures) {
        if (tex && !isSharedTexture(tex)) {
          tex.dispose();
        }
      }
      activeDynamicState.disposableTextures.length = 0;
    }

    root.traverse((child) => {
      if (child.isLight && typeof child.dispose === 'function') {
        child.dispose();
        return;
      }
      if (!child.isMesh && !child.isPoints && !child.isSprite) return;

      // Never dispose Three.js's shared internal Sprite BufferGeometry
      if (!child.isSprite && child.geometry) {
        child.geometry.dispose();
      }

      const original = child.userData?.originalMaterial ?? child.material;
      const materials = Array.isArray(original) ? original : [original];
      for (const mat of materials) {
        materialSystem.disposeMaterialSafe(mat);
      }
      if (child.material && child.material !== original) {
        const currMats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of currMats) {
          materialSystem.disposeMaterialSafe(mat);
        }
      }
      if (child.userData?.clayMaterial) {
        materialSystem.disposeMaterialSafe(child.userData.clayMaterial);
      }
      if (child.customDepthMaterial) {
        materialSystem.disposeMaterialSafe(child.customDepthMaterial);
      }
    });

    if (isActiveModel) {
      materialSystem.onModelDisposed();
    }
  }

  function frameModel(modelRoot) {
    const rawBox = new THREE.Box3().setFromObject(modelRoot);
    if (rawBox.isEmpty()) return;

    const rawSize = rawBox.getSize(new THREE.Vector3());
    onModelStats?.(modelRoot, rawSize);

    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
    const scale = maxDim > 0 ? TARGET_MODEL_SIZE / maxDim : 1;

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
    const radius = Math.max(sphere.radius, 1);

    onModelBoundsUpdated({
      box: finalBox,
      center: finalCenter,
      radius,
      scale,
    });
    contourSystem.setModelMetrics(scale, finalBox.min.y);

    // Restrict GTAO sampling volume to the model (plus falloff margin) for crisp AO & speed
    const aoClipBox = finalBox.clone();
    aoClipBox.min.x -= 0.65;
    aoClipBox.min.z -= 0.65;
    aoClipBox.min.y -= 0.08;
    aoClipBox.max.x += 0.65;
    aoClipBox.max.z += 0.65;
    aoClipBox.max.y += 0.35;
    gtaoPass.setSceneClipBox(aoClipBox);

    cameraViewManager.computeDefaultViews(finalCenter, radius);

    // Adapt camera clipping and OrbitControls range
    camera.near = Math.max(0.05, radius * 0.015);
    camera.far = Math.max(120, radius * 30);
    camera.updateProjectionMatrix();

    controls.minDistance = radius * 0.42;
    controls.maxDistance = radius * 5.5;

    solarSystem.updateTimeOfDay(solarSystem.getCurrentHour());
    cameraViewManager.resetToInitialView(false);
  }

  async function selectProject(index) {
    if (index < 0 || index >= projects.length) return;
    if (index === activeProjectIndex && activeModelGroup) {
      cameraViewManager.resetToInitialView(true);
      return;
    }

    const project = projects[index];
    solarSystem.setTimePlaying(false);
    activeProjectIndex = index;
    ui.updateActiveUI(project, index);

    const token = ++loadRequestToken;
    ui.showLoader(project.name);

    // In static mode, hydrate Projetos/<pasta>/projeto.json so per-project metadata is always fresh
    if (!isDevMode && project.folder && !project._jsonHydrated) {
      await hydrateProjectJson(project);
      if (token !== loadRequestToken) return;
      ui.updateActiveUI(project, index);
    }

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
          onActiveModelChanged?.(null);
          semanticProcessor.clearDynamicSceneState();
        }

        const wrapper = new THREE.Group();
        const modelContainer = new THREE.Group();
        modelContainer.add(gltf.scene);
        wrapper.add(modelContainer);

        // Register all meshes (originalMaterial, glass tag & shadow flags)
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const isTransparentGlass = isTransparentGlassMesh(node);

          node.userData.originalMaterial = node.material;
          node.userData.isGlass = isTransparentGlass;
          node.castShadow = true;
          node.receiveShadow = true;
        });

        // Normalize scale & center via Box3 first so semantic procedural scattering uses consistent world units
        frameModel(modelContainer);
        const detectedTreeProxies = extractTreeProxyMarkers(gltf.scene);
        const detectedRoadMeshes = collectRoadMeshes(gltf.scene);
        wrapper.userData.treeProxies = detectedTreeProxies;
        wrapper.userData.roadMeshes = detectedRoadMeshes;
        semanticProcessor.processSemanticModel(
          wrapper,
          gltf.scene,
          project.name,
          detectedRoadMeshes,
          detectedTreeProxies
        );

        scene.add(wrapper);
        activeModelGroup = wrapper;
        onActiveModelChanged?.(wrapper);

        onProjectLoaded?.(project);

        ui.updateLoaderProgress(1, 1);
        requestAnimationFrame(() => {
          ui.hideLoader();
        });
      },
      (xhr) => {
        if (token !== loadRequestToken) return;
        const total = xhr.total || project.size || 0;
        ui.updateLoaderProgress(xhr.loaded, total);
      },
      (error) => {
        if (token !== loadRequestToken) return;
        console.error('Erro ao carregar modelo GLB:', error);
        ui.showStatus(
          'Não foi possível carregar o modelo',
          `Verifique se o arquivo "${project.file}" existe na pasta do projeto e está acessível pelo servidor local.`
        );
      }
    );
  }

  function findInitialProjectIndex(paramValue) {
    if (!paramValue || projects.length === 0) return 0;
    const wanted = normalizeModelKey(paramValue);
    const foundIdx = projects.findIndex(
      (p) =>
        normalizeModelKey(p.id || '') === wanted ||
        normalizeModelKey(p.folder || '') === wanted ||
        normalizeModelKey(p.file || '') === wanted ||
        normalizeModelKey(p.name || '') === wanted
    );
    return foundIdx >= 0 ? foundIdx : 0;
  }

  function dispose() {
    if (activeModelGroup) {
      scene.remove(activeModelGroup);
      disposeObject3D(activeModelGroup);
      activeModelGroup = null;
      onActiveModelChanged?.(null);
      semanticProcessor.clearDynamicSceneState();
    }
    dracoLoader.dispose();
  }

  return {
    discoverProjects,
    hydrateProjectJson,
    selectProject,
    frameModel,
    disposeObject3D,
    findInitialProjectIndex,
    getProjects: () => projects,
    getActiveProjectIndex: () => activeProjectIndex,
    getActiveProject: () => projects[activeProjectIndex] || null,
    getActiveModelGroup: () => activeModelGroup,
    dispose,
  };
}
