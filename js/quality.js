/**
 * Graphics Quality / Performance Presets & Auto-Detection Module
 * Controls pixel ratio, shadow map resolution, grass/flower density,
 * animated entity counts, night PointLights cap, and particle budgets.
 */

export const QUALITY_STORAGE_KEY = 'portfolio_quality_tier';

export const QUALITY_TIERS = Object.freeze(['low', 'medium', 'high']);

export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({
    id: 'low',
    label: 'Baixo',
    shortLabel: 'BAIXO',
    description: 'Máxima fluidez: resolução 1×, sombras 1024px, 30% grama, 40% entidades e 2 luzes noturnas.',
    maxPixelRatio: 1.0,
    shadowMapSize: 1024,
    grassDensityMult: 0.30,
    entityCountMult: 0.40,
    maxNightLights: 2,
    particlesMult: 0.25,
    animateInterval: 1,
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Médio',
    shortLabel: 'MÉDIO',
    description: 'Equilíbrio visual: resolução 1,5×, sombras 2048px, 65% grama, 75% entidades e 7 luzes noturnas.',
    maxPixelRatio: 1.5,
    shadowMapSize: 2048,
    grassDensityMult: 0.65,
    entityCountMult: 0.75,
    maxNightLights: 7,
    particlesMult: 0.60,
    animateInterval: 1,
  }),
  high: Object.freeze({
    id: 'high',
    label: 'Alto',
    shortLabel: 'ALTO',
    description: 'Fidelidade máxima: resolução 2×, sombras até 4096px, 100% grama, 100% entidades e 14 luzes noturnas.',
    maxPixelRatio: 2.0,
    shadowMapSize: 4096,
    grassDensityMult: 1.0,
    entityCountMult: 1.0,
    maxNightLights: 14,
    particlesMult: 1.0,
    animateInterval: 1,
  }),
});

const LOW_PERF_RENDERER_RE = /swiftshader|llvmpipe|software|microsoft basic render|mesa offscreen|softpipe|warp/i;

export function isValidQualityTier(tier) {
  return typeof tier === 'string' && Object.prototype.hasOwnProperty.call(QUALITY_PRESETS, tier);
}

export function getQualityPreset(tier) {
  if (isValidQualityTier(tier)) {
    return QUALITY_PRESETS[tier];
  }
  return QUALITY_PRESETS.medium;
}

export function getNextQualityTier(currentTier) {
  const idx = QUALITY_TIERS.indexOf(currentTier);
  if (idx < 0) return 'medium';
  return QUALITY_TIERS[(idx + 1) % QUALITY_TIERS.length];
}

function inspectWebGLRendererInfo(renderer) {
  let rendererName = '';
  let maxTextureSize = 4096;

  try {
    if (renderer?.capabilities && Number.isFinite(renderer.capabilities.maxTextureSize)) {
      maxTextureSize = renderer.capabilities.maxTextureSize;
    }
    const gl = typeof renderer?.getContext === 'function' ? renderer.getContext() : null;
    if (gl) {
      const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbgExt) {
        rendererName = String(gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || '');
      }
      if (!rendererName) {
        rendererName = String(gl.getParameter(gl.RENDERER) || '');
      }
    }
  } catch {
    // Ignore restricted WebGL debug info contexts
  }

  const isLowPerfRenderer =
    LOW_PERF_RENDERER_RE.test(rendererName) ||
    (Number.isFinite(maxTextureSize) && maxTextureSize < 2048);

  return { rendererName, maxTextureSize, isLowPerfRenderer };
}

/**
 * Detects an appropriate starting quality tier on first visit based on
 * touch/mobile form factor, CPU core count, and WebGL renderer hints.
 */
export function detectDefaultQuality(renderer = null) {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const win = typeof window !== 'undefined' ? window : null;

  const ua = String(nav?.userAgent || '');
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobi|Mobile/i.test(ua);
  const maxTouchPoints = Number(nav?.maxTouchPoints) || 0;
  const hasCoarsePointer = Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches);
  const hasFinePointer = Boolean(win?.matchMedia?.('(pointer: fine)')?.matches);
  const hasTouch = maxTouchPoints > 0 || hasCoarsePointer;

  const minScreenDim = win
    ? Math.min(win.innerWidth || win.screen?.width || 1280, win.innerHeight || win.screen?.height || 720)
    : 1080;
  const isSmallScreen = minScreenDim <= 860;
  const isMobileOrTouch = isMobileUA || (hasTouch && (isSmallScreen || !hasFinePointer));

  const cores = Number.isFinite(nav?.hardwareConcurrency) ? nav.hardwareConcurrency : 0;
  const { isLowPerfRenderer } = inspectWebGLRendererInfo(renderer);

  if (isMobileOrTouch) {
    // Larger tablets/touch devices with >4 CPU cores can comfortably start at medium
    if (!isSmallScreen && cores > 4 && !isLowPerfRenderer) {
      return 'medium';
    }
    return 'low';
  }

  if (cores > 0 && cores <= 4) {
    return 'low';
  }

  if (isLowPerfRenderer) {
    return 'medium';
  }

  return 'high';
}

export function loadSavedQualityTier() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    return isValidQualityTier(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveQualityTier(tier) {
  if (!isValidQualityTier(tier)) return false;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(QUALITY_STORAGE_KEY, tier);
    return true;
  } catch {
    return false;
  }
}

export function resolveInitialQualityTier(renderer = null) {
  return loadSavedQualityTier() || detectDefaultQuality(renderer);
}

/**
 * Resolves the safe shadow map size for a preset without exceeding the GPU maxTextureSize.
 */
export function resolveShadowMapSize(preset, renderer = null) {
  const desired = Number(preset?.shadowMapSize) || 2048;
  const maxTex = Number.isFinite(renderer?.capabilities?.maxTextureSize)
    ? renderer.capabilities.maxTextureSize
    : 4096;
  return Math.max(512, Math.min(desired, maxTex));
}

/**
 * Scales an integer entity/particle count by a quality multiplier while respecting safe bounds.
 */
export function scaleCountByQuality(baseCount, multiplier, minCount = 1, maxCount = Infinity) {
  const base = Number(baseCount);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const mult = Number.isFinite(Number(multiplier)) ? Math.max(0, Number(multiplier)) : 1.0;
  const scaled = Math.round(base * mult);
  return Math.min(maxCount, Math.max(minCount, scaled));
}

/**
 * Stateful quality controller with localStorage persistence and change notifications.
 */
export function createQualityController({ renderer = null, onChange = null } = {}) {
  let currentTier = resolveInitialQualityTier(renderer);
  let changeHandler = typeof onChange === 'function' ? onChange : null;

  function getTier() {
    return currentTier;
  }

  function getPreset() {
    return getQualityPreset(currentTier);
  }

  function getPixelRatio(devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1) {
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.min(dpr, getPreset().maxPixelRatio);
  }

  function getShadowMapSize(rendererOverride = renderer) {
    return resolveShadowMapSize(getPreset(), rendererOverride);
  }

  function setTier(nextTier, { persist = true, notify = true } = {}) {
    if (!isValidQualityTier(nextTier)) return getPreset();
    const changed = nextTier !== currentTier;
    currentTier = nextTier;
    if (persist) {
      saveQualityTier(currentTier);
    }
    const preset = getPreset();
    if (notify && changed && changeHandler) {
      changeHandler(preset, currentTier);
    }
    return preset;
  }

  function cycleTier() {
    return setTier(getNextQualityTier(currentTier), { persist: true, notify: true });
  }

  function setOnChange(fn) {
    changeHandler = typeof fn === 'function' ? fn : null;
  }

  function dispose() {
    changeHandler = null;
  }

  return {
    getTier,
    getPreset,
    getPixelRatio,
    getShadowMapSize,
    setTier,
    cycleTier,
    setOnChange,
    dispose,
  };
}
