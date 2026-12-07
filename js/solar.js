import * as THREE from 'three';
import {
  TIME_PLAY_SPEED,
  WEATHER_PRESETS,
  WEATHER_KEY_TO_CLIMA,
  CLIMA_TO_WEATHER_INDEX,
  CITY_PRESETS,
  normalizeNorthAngleDeg,
  readRawNorthAngleDeg,
  extractNorthAngleFromNode,
  formatHour,
  inferTimezoneOffset,
  getDayOfYear,
  computeRealSolarPosition,
  solarAnglesToDirection,
} from './solarMath.js';
import { createSolarArcHelper, createCelestialDragController } from './solarArc.js';

export {
  TIME_PLAY_SPEED,
  WEATHER_PRESETS,
  WEATHER_KEY_TO_CLIMA,
  CLIMA_TO_WEATHER_INDEX,
  CITY_PRESETS,
  normalizeNorthAngleDeg,
  readRawNorthAngleDeg,
  extractNorthAngleFromNode,
  formatHour,
  inferTimezoneOffset,
  getDayOfYear,
  computeRealSolarPosition,
  solarAnglesToDirection,
};

// ============================================================================
// Solar Cycle (24h), True North (NORTE_), Atmosphere, Weather & Play/Pause
// (js/solar.js)
// ============================================================================

// Reusable lighting & atmosphere color constants (exact visual parity)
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

const _shadowLightMatrix = new THREE.Matrix4();
const _shadowViewMatrix = new THREE.Matrix4();
const _shadowUp = new THREE.Vector3(0, 1, 0);
const _shadowCorner = new THREE.Vector3();

/**
 * Creates the Solar, True North (NORTE_), Weather & Time Play/Pause controller.
 */
export function createSolarSystem({
  scene,
  camera,
  renderer,
  controls,
  sunLight,
  fillLight,
  hemiLight,
  groundMaterial,
  studioBackdrop,
  sharedAnimUniforms,
  dom,
  getModelBounds,
  getActiveProjectConfig,
  isSyncingProjectConfig,
  registerSharedTexture,
  registerSharedMaterial,
  onUpdateNightLights,
  onUpdateFireflies,
  onCancelCameraAnimation,
  onCancelWaterPointer,
}) {
  let weatherIndex = 1; // Default: "Brisa"
  let solarMode = 'free'; // 'free' (Atmosférico / Livre) | 'real' (Carta Solar Real)
  let currentHour = Number(dom.timeSlider?.value ?? 15.5);
  let isTimePlaying = false;
  let currentSunElevationDeg = 37;
  let currentGoldenFactor = 0;
  let currentNightFactor = 0;
  let currentTrafficLightsFactor = 0;

  const state = {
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

  const solarArcHelper = createSolarArcHelper({
    scene,
    solarState: state,
    getSolarMode: () => solarMode,
    getModelBounds,
    registerSharedTexture,
    registerSharedMaterial,
  });

  function fitSunShadowCamera() {
    const { box: modelBox, radius: modelRadius } = getModelBounds();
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

  function syncNorthControlsUI() {
    const rounded = normalizeNorthAngleDeg(state.northAngleDeg) ?? 0;
    if (dom.solarNorthSlider) dom.solarNorthSlider.value = String(rounded);
    if (dom.solarNorthValue) dom.solarNorthValue.textContent = `${rounded}°`;
    if (dom.solarNorthBadge) {
      const fromModel = state.modelNorthAngleDeg !== null;
      dom.solarNorthBadge.classList.toggle('hidden', !fromModel);
      if (fromModel) {
        dom.solarNorthBadge.textContent = `NORTE_ ${state.modelNorthAngleDeg}°`;
      }
    }
  }

  function syncLocationReadonlyUI() {
    if (!dom.solarLocationReadonly) return;
    const preset = CITY_PRESETS[state.cityKey];
    if (preset) {
      dom.solarLocationReadonly.textContent = preset.name;
    } else {
      dom.solarLocationReadonly.textContent = `Lat ${state.lat.toFixed(2)}° · Lon ${state.lon.toFixed(2)}°`;
    }
  }

  function syncDatePresetChips() {
    const md = String(state.dateStr || '').slice(5); // MM-DD
    dom.solarDateChips.forEach((chip) => {
      const chipMd = String(chip.dataset.date || '').slice(5);
      chip.classList.toggle('active', chipMd === md);
    });
  }

  function syncDevLocationUI() {
    if (dom.solarCity) dom.solarCity.value = state.cityKey;
    if (dom.solarLat && document.activeElement !== dom.solarLat) {
      dom.solarLat.value = String(state.lat);
    }
    if (dom.solarLon && document.activeElement !== dom.solarLon) {
      dom.solarLon.value = String(state.lon);
    }
    syncNorthControlsUI();
  }

  function updateTimeOfDay(hour) {
    const { center: modelCenter, radius: modelRadius } = getModelBounds();
    currentHour = THREE.MathUtils.clamp(Number.isFinite(hour) ? hour : 15.5, 0, 24);
    const evalHour = currentHour >= 24 ? 0 : currentHour;
    const weather = WEATHER_PRESETS[weatherIndex];
    const sunDist = Math.max(modelRadius * 3.0, 16);

    const realPos = computeRealSolarPosition(
      state.lat,
      state.lon,
      state.dateStr,
      evalHour,
      state.cityKey
    );
    state.lastAzimuthDeg = realPos.azimuthDeg;
    state.lastElevationDeg = realPos.elevationDeg;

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
      solarAnglesToDirection(realPos.azimuthDeg, clampedEl, state.northAngleDeg, sunDir);
    } else {
      // Continuous antipodal Moon trajectory when the Sun drops below the horizon (el <= 0°)
      const moonAz = (realPos.azimuthDeg + 180) % 360;
      const moonElRaw = -el;
      const moonEl = Math.max(moonElRaw, 6.0);
      goldenFactor = (1 - THREE.MathUtils.smoothstep(moonElRaw, 0.0, 7.5)) * 0.65;
      currentNightFactor = THREE.MathUtils.lerp(0.88, 1.0, THREE.MathUtils.smoothstep(moonElRaw, 0.0, 5.0));
      currentTrafficLightsFactor = 1.0;
      currentSunElevationDeg = Math.max(moonEl, 14);
      solarAnglesToDirection(moonAz, moonEl, state.northAngleDeg, sunDir);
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
    const moonBoost = isAboveHorizon
      ? 0.72
      : THREE.MathUtils.lerp(0.62, 0.84, THREE.MathUtils.clamp(-el / 45, 0, 1));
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
    const glowColor =
      currentNightFactor > 0.5
        ? `rgba(74, 102, 148, ${glowAlpha.toFixed(2)})`
        : goldenFactor > 0.35
          ? `rgba(246, 206, 168, ${(0.45).toFixed(2)})`
          : `rgba(222, 225, 230, ${glowAlpha.toFixed(2)})`;
    const vigColor = currentNightFactor > 0.5 ? 'rgba(10, 14, 24, 0.46)' : 'rgba(110, 116, 126, 0.26)';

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

    onUpdateNightLights?.(currentNightFactor);
    onUpdateFireflies?.(state.lastElevationDeg);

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

    const activeProjectConfig = getActiveProjectConfig();
    if (!isSyncingProjectConfig() && activeProjectConfig) {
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

    const activeProjectConfig = getActiveProjectConfig();
    if (!isSyncingProjectConfig() && activeProjectConfig) {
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

  function step(dt) {
    if (isTimePlaying && dt > 0) {
      const nextHour = (currentHour + TIME_PLAY_SPEED * dt) % 24;
      updateTimeOfDay(nextHour);
    }
  }

  function applyCityPreset(cityKey) {
    state.cityKey = cityKey;
    const preset = CITY_PRESETS[cityKey];
    if (preset) {
      state.lat = preset.lat;
      state.lon = preset.lon;
      if (dom.solarLat) dom.solarLat.value = String(preset.lat);
      if (dom.solarLon) dom.solarLon.value = String(preset.lon);
    }
    const activeProjectConfig = getActiveProjectConfig();
    if (!isSyncingProjectConfig() && activeProjectConfig) {
      activeProjectConfig.cidade = state.cityKey;
      activeProjectConfig.latitude = Math.round(state.lat * 100) / 100;
      activeProjectConfig.longitude = Math.round(state.lon * 100) / 100;
    }
    syncLocationReadonlyUI();
    updateTimeOfDay(currentHour);
  }

  function setSolarArcVisible(visible) {
    state.showSolarArc = Boolean(visible);
    dom.btnSolarArc?.classList.toggle('active', state.showSolarArc);
    dom.btnSolarArc?.setAttribute('aria-pressed', String(state.showSolarArc));
    solarArcHelper.update(state.lastAzimuthDeg, state.lastElevationDeg);
  }

  function applyWeatherPreset() {
    const preset = WEATHER_PRESETS[weatherIndex];
    sharedAnimUniforms.uWindStrength.value = preset.wind;
    if (dom.weatherLabel) {
      dom.weatherLabel.textContent = preset.label;
    }
    dom.btnWeather?.classList.toggle('active', preset.key === 'windy');
    const activeProjectConfig = getActiveProjectConfig();
    if (!isSyncingProjectConfig() && activeProjectConfig) {
      activeProjectConfig.clima = WEATHER_KEY_TO_CLIMA[preset.key] || 'brisa';
      if (dom.devCfgClima) dom.devCfgClima.value = activeProjectConfig.clima;
    }
    updateTimeOfDay(currentHour);
  }

  function cycleWeatherPreset() {
    weatherIndex = (weatherIndex + 1) % WEATHER_PRESETS.length;
    applyWeatherPreset();
  }

  function setModelNorthAngle(detectedNorthDeg) {
    if (detectedNorthDeg !== null && detectedNorthDeg !== undefined) {
      const normalizedModelNorth = normalizeNorthAngleDeg(detectedNorthDeg) ?? 0;
      state.modelNorthAngleDeg = normalizedModelNorth;
      state.northAngleDeg = normalizedModelNorth;
    } else {
      state.modelNorthAngleDeg = null;
      state.northAngleDeg = 0;
    }
    syncNorthControlsUI();
  }

  function applyProjectPresets(cfg) {
    state.cityKey = cfg.cidade;
    state.lat = cfg.latitude;
    state.lon = cfg.longitude;
    if (dom.solarCity) dom.solarCity.value = cfg.cidade;
    if (dom.solarLat) dom.solarLat.value = String(cfg.latitude);
    if (dom.solarLon) dom.solarLon.value = String(cfg.longitude);

    const resolvedNorth =
      typeof cfg.norteGraus === 'number' && Number.isFinite(cfg.norteGraus)
        ? cfg.norteGraus
        : typeof state.modelNorthAngleDeg === 'number' && Number.isFinite(state.modelNorthAngleDeg)
          ? state.modelNorthAngleDeg
          : 0;
    state.northAngleDeg = resolvedNorth;
    syncNorthControlsUI();
    syncLocationReadonlyUI();

    weatherIndex = CLIMA_TO_WEATHER_INDEX[cfg.clima] ?? 1;
    sharedAnimUniforms.uWindStrength.value = WEATHER_PRESETS[weatherIndex].wind;
    if (dom.weatherLabel) dom.weatherLabel.textContent = WEATHER_PRESETS[weatherIndex].label;
    dom.btnWeather?.classList.toggle('active', WEATHER_PRESETS[weatherIndex].key === 'windy');

    currentHour = cfg.horaInicial;
    setSolarMode(cfg.modoSolar === 'carta' ? 'real' : 'free');
  }

  function getPersistableSnapshot(fallbackConfigNorth) {
    const liveNorth =
      normalizeNorthAngleDeg(state.northAngleDeg) ??
      normalizeNorthAngleDeg(dom.solarNorthSlider?.value) ??
      normalizeNorthAngleDeg(fallbackConfigNorth) ??
      0;
    return {
      cidade: state.cityKey,
      latitude: state.lat,
      longitude: state.lon,
      norteGraus: liveNorth,
    };
  }

  // Bind Sun ↔ Moon 3D drag controller on the WebGL canvas
  const dragController = createCelestialDragController({
    domElement: renderer.domElement,
    camera,
    controls,
    solarArcHelper,
    solarState: state,
    getCurrentHour: () => currentHour,
    onStartDrag: () => {
      setTimePlaying(false);
      onCancelCameraAnimation?.();
      onCancelWaterPointer?.();
    },
    onDragHour: (nextHour) => {
      updateTimeOfDay(nextHour);
    },
  });

  // Bind UI controls cleanly with tracked teardown for dispose()
  const cleanupListeners = [];
  const listen = (el, type, fn) => {
    if (!el) return;
    el.addEventListener(type, fn);
    cleanupListeners.push(() => el.removeEventListener(type, fn));
  };

  function bindControls() {
    listen(dom.btnModeFree, 'click', () => setSolarMode('free'));
    listen(dom.btnModeReal, 'click', () => setSolarMode('real'));
    listen(dom.solarPanelToggle, 'click', () => {
      const isCollapsed = dom.solarPanel.classList.toggle('collapsed');
      dom.solarPanelToggle.setAttribute('aria-expanded', String(!isCollapsed));
    });
    listen(dom.solarCity, 'change', (event) => applyCityPreset(event.target.value));

    const handleManualCoords = () => {
      const lat = Number(dom.solarLat?.value);
      const lon = Number(dom.solarLon?.value);
      if (!Number.isNaN(lat)) state.lat = THREE.MathUtils.clamp(lat, -90, 90);
      if (!Number.isNaN(lon)) state.lon = THREE.MathUtils.clamp(lon, -180, 180);
      state.cityKey = 'custom';
      if (dom.solarCity) dom.solarCity.value = 'custom';
      updateTimeOfDay(currentHour);
    };
    listen(dom.solarLat, 'input', handleManualCoords);
    listen(dom.solarLon, 'input', handleManualCoords);

    dom.solarDateChips?.forEach((chip) => {
      listen(chip, 'click', () => {
        const dateVal = chip.dataset.date;
        if (!dateVal) return;
        state.dateStr = dateVal;
        if (dom.solarDate) dom.solarDate.value = dateVal;
        syncDatePresetChips();
        updateTimeOfDay(currentHour);
      });
    });

    listen(dom.solarDate, 'change', (event) => {
      if (!event.target.value) return;
      state.dateStr = event.target.value;
      syncDatePresetChips();
      updateTimeOfDay(currentHour);
    });

    const handleNorthSliderUpdate = (event, syncSliderThumb = false) => {
      const normalized = normalizeNorthAngleDeg(event.target.value) ?? 0;
      state.northAngleDeg = normalized;
      const activeProjectConfig = getActiveProjectConfig();
      if (!isSyncingProjectConfig() && activeProjectConfig) {
        activeProjectConfig.norteGraus = normalized;
      }
      if (syncSliderThumb) {
        syncNorthControlsUI();
      } else if (dom.solarNorthValue) {
        dom.solarNorthValue.textContent = `${normalized}°`;
      }
      updateTimeOfDay(currentHour);
    };
    listen(dom.solarNorthSlider, 'input', (event) => handleNorthSliderUpdate(event, false));
    listen(dom.solarNorthSlider, 'change', (event) => handleNorthSliderUpdate(event, true));

    listen(dom.btnSolarArc, 'click', () => setSolarArcVisible(!state.showSolarArc));
    listen(dom.btnPlayTime, 'click', toggleTimePlaying);

    listen(dom.timeSlider, 'pointerdown', () => setTimePlaying(false));
    listen(dom.timeSlider, 'input', (event) => {
      setTimePlaying(false);
      updateTimeOfDay(Number(event.target.value));
    });

    listen(dom.solarTimeSlider, 'pointerdown', () => setTimePlaying(false));
    listen(dom.solarTimeSlider, 'input', (event) => {
      setTimePlaying(false);
      updateTimeOfDay(Number(event.target.value));
    });

    listen(dom.btnWeather, 'click', cycleWeatherPreset);
  }

  function dispose() {
    setTimePlaying(false);
    for (const off of cleanupListeners) off();
    cleanupListeners.length = 0;
    dragController.dispose();
    solarArcHelper.dispose();
  }

  return {
    state,
    solarArcHelper,
    fitSunShadowCamera,
    updateTimeOfDay,
    setSolarMode,
    setTimePlaying,
    toggleTimePlaying,
    step,
    syncNorthControlsUI,
    syncLocationReadonlyUI,
    syncDatePresetChips,
    syncDevLocationUI,
    applyCityPreset,
    setSolarArcVisible,
    applyWeatherPreset,
    cycleWeatherPreset,
    setModelNorthAngle,
    applyProjectPresets,
    getPersistableSnapshot,
    bindControls,
    dispose,
    getCurrentHour: () => currentHour,
    getIsTimePlaying: () => isTimePlaying,
    getGoldenFactor: () => currentGoldenFactor,
    getNightFactor: () => currentNightFactor,
    getTrafficLightsFactor: () => currentTrafficLightsFactor,
    getLastElevationDeg: () => state.lastElevationDeg,
    getCurrentWeather: () => WEATHER_PRESETS[weatherIndex],
  };
}
