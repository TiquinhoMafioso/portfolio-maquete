import * as THREE from 'three';

// ============================================================================
// Custom & Default Camera Views Manager (js/views.js)
// ============================================================================

export const DEFAULT_CAMERA_FOV = 40;
export const MAX_CUSTOM_VIEWS = 12;

function round3(val) {
  return Math.round(Number(val) * 1000) / 1000;
}

function round1(val) {
  return Math.round(Number(val) * 10) / 10;
}

function roundHour(val) {
  return THREE.MathUtils.clamp(Math.round(Number(val) * 20) / 20, 0, 24);
}

function parseVec3Tuple(raw) {
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [round3(x), round3(y), round3(z)];
    }
  } else if (raw && typeof raw === 'object') {
    const x = Number(raw.x);
    const y = Number(raw.y);
    const z = Number(raw.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [round3(x), round3(y), round3(z)];
    }
  }
  return null;
}

function sanitizeViewName(raw, fallbackIndex) {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!cleaned) return `Vista ${fallbackIndex}`;
  return cleaned.slice(0, 42);
}

function sanitizeViewId(raw, usedIds, fallbackIndex) {
  const base =
    typeof raw === 'string' && raw.trim()
      ? raw.trim().slice(0, 48)
      : `vista-${fallbackIndex}`;
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

/**
 * Normalize an untrusted array of custom views from projeto.json / models.json.
 * Returns a clean, bounded array (empty when absent or invalid).
 */
export function normalizeCustomViews(rawVistas, defaultFov = DEFAULT_CAMERA_FOV) {
  if (!Array.isArray(rawVistas) || rawVistas.length === 0) return [];

  const result = [];
  const usedIds = new Set();

  for (let i = 0; i < rawVistas.length && result.length < MAX_CUSTOM_VIEWS; i += 1) {
    const item = rawVistas[i];
    if (!item || typeof item !== 'object') continue;

    const position = parseVec3Tuple(item.position);
    const target = parseVec3Tuple(item.target);
    if (!position || !target) continue;

    const idx1 = result.length + 1;
    const id = sanitizeViewId(item.id, usedIds, idx1);
    const nome = sanitizeViewName(item.nome ?? item.name, idx1);

    const parsedFov = item.fov !== undefined && item.fov !== null ? Number(item.fov) : NaN;
    const fov = Number.isFinite(parsedFov)
      ? THREE.MathUtils.clamp(round1(parsedFov), 18, 85)
      : round1(defaultFov);

    const hasHora = item.hora !== undefined && item.hora !== null && item.hora !== '';
    const parsedHora = hasHora ? Number(item.hora) : NaN;
    const hora = Number.isFinite(parsedHora) ? roundHour(parsedHora) : null;

    result.push({
      id,
      nome,
      position,
      target,
      fov,
      hora,
    });
  }

  return result;
}

/**
 * Serialize custom views into clean plain objects suitable for projeto.json / models.json.
 */
export function serializeViewsForConfig(views, defaultFov = DEFAULT_CAMERA_FOV) {
  const normalized = normalizeCustomViews(views, defaultFov);
  return normalized.map((v) => ({
    id: v.id,
    nome: v.nome,
    position: [round3(v.position[0]), round3(v.position[1]), round3(v.position[2])],
    target: [round3(v.target[0]), round3(v.target[1]), round3(v.target[2])],
    fov: round1(v.fov ?? defaultFov),
    hora: typeof v.hora === 'number' && Number.isFinite(v.hora) ? roundHour(v.hora) : null,
  }));
}

/**
 * Compute the 3 standard architectural fallback views from the normalized model bounds.
 */
export function buildDefaultCameraViews(center, radius, cameraFov = DEFAULT_CAMERA_FOV, aspect = 1.6) {
  const safeFov = Number.isFinite(cameraFov) ? cameraFov : DEFAULT_CAMERA_FOV;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 1.6;
  const safeRadius = Math.max(Number(radius) || 1, 1);
  const cx = Number(center?.x) || 0;
  const cy = Number(center?.y) || 0;
  const cz = Number(center?.z) || 0;

  const vFov = THREE.MathUtils.degToRad(safeFov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * safeAspect);
  const minFov = Math.min(vFov, hFov);
  const baseDistance = safeRadius / Math.sin(minFov / 2);

  const buildPos = (tx, ty, tz, azDeg, elDeg, distScale) => {
    const az = THREE.MathUtils.degToRad(azDeg);
    const el = THREE.MathUtils.degToRad(elDeg);
    const d = baseDistance * distScale;
    return [
      round3(tx + Math.cos(el) * Math.sin(az) * d),
      round3(ty + Math.sin(el) * d),
      round3(tz + Math.cos(el) * Math.cos(az) * d),
    ];
  };

  const pT = [round3(cx), round3(cy * 0.92), round3(cz)];
  const fT = [round3(cx), round3(cy), round3(cz)];
  const aT = [round3(cx), round3(cy * 0.45), round3(cz)];

  return [
    {
      id: 'perspective',
      nome: 'Perspectiva',
      position: buildPos(pT[0], pT[1], pT[2], 38, 23, 1.16),
      target: pT,
      fov: round1(safeFov),
      hora: null,
      isDefault: true,
    },
    {
      id: 'front',
      nome: 'Frontal',
      position: buildPos(fT[0], fT[1], fT[2], 0, 5, 1.12),
      target: fT,
      fov: round1(safeFov),
      hora: null,
      isDefault: true,
    },
    {
      id: 'aerial',
      nome: 'Aérea',
      position: buildPos(aT[0], aT[1], aT[2], 30, 68, 1.24),
      target: aT,
      fov: round1(safeFov),
      hora: null,
      isDefault: true,
    },
  ];
}

/**
 * Create the self-contained Camera View Manager controller.
 * Keeps no implicit references to app.js globals; all dependencies are injected explicitly.
 */
export function createCameraViewManager({
  camera,
  controls,
  defaultFov = DEFAULT_CAMERA_FOV,
  onActiveViewChange = null,
  onApplySolarHour = null,
}) {
  let defaultViews = buildDefaultCameraViews(new THREE.Vector3(0, 1.5, 0), 5, defaultFov, camera?.aspect || 1.6);
  let customViews = [];
  let activeViewId = 'perspective';
  let animation = null;
  let idCounter = 1;

  const _tmpEndPos = new THREE.Vector3();
  const _tmpEndTarget = new THREE.Vector3();

  function cloneView(v) {
    return {
      id: v.id,
      nome: v.nome,
      position: [v.position[0], v.position[1], v.position[2]],
      target: [v.target[0], v.target[1], v.target[2]],
      fov: v.fov ?? defaultFov,
      hora: typeof v.hora === 'number' && Number.isFinite(v.hora) ? v.hora : null,
      ...(v.isDefault ? { isDefault: true } : {}),
    };
  }

  function hasCustomViews() {
    return customViews.length > 0;
  }

  function getCustomViews() {
    return customViews.map(cloneView);
  }

  function getDefaultViews() {
    return defaultViews.map(cloneView);
  }

  function getEffectiveViews() {
    return customViews.length > 0 ? customViews.map(cloneView) : defaultViews.map(cloneView);
  }

  function getActiveViewId() {
    return activeViewId;
  }

  function setActiveViewId(viewId) {
    activeViewId = viewId ?? null;
    if (typeof onActiveViewChange === 'function') {
      onActiveViewChange(activeViewId);
    }
  }

  function computeDefaultViews(center, radius) {
    defaultViews = buildDefaultCameraViews(center, radius, defaultFov, camera?.aspect || 1.6);
    return getDefaultViews();
  }

  function setCustomViews(rawVistas) {
    customViews = normalizeCustomViews(rawVistas, defaultFov);
    const effective = getEffectiveViews();
    if (activeViewId && !effective.some((v) => v.id === activeViewId)) {
      activeViewId = effective[0]?.id ?? null;
    }
    return getCustomViews();
  }

  function generateUniqueId() {
    const used = new Set(customViews.map((v) => v.id));
    const ts = Date.now().toString(36);
    let candidate = `vista-${ts}-${idCounter++}`;
    while (used.has(candidate)) {
      candidate = `vista-${ts}-${idCounter++}`;
    }
    return candidate;
  }

  function captureCurrentView({ nome = null, includeHour = false, currentHour = null } = {}) {
    if (customViews.length >= MAX_CUSTOM_VIEWS) {
      return null;
    }
    const nextNum = customViews.length + 1;
    const view = {
      id: generateUniqueId(),
      nome: sanitizeViewName(nome, nextNum),
      position: [round3(camera.position.x), round3(camera.position.y), round3(camera.position.z)],
      target: [round3(controls.target.x), round3(controls.target.y), round3(controls.target.z)],
      fov: round1(camera.fov || defaultFov),
      hora: includeHour && Number.isFinite(Number(currentHour)) ? roundHour(currentHour) : null,
    };
    customViews.push(view);
    setActiveViewId(view.id);
    return cloneView(view);
  }

  function updateViewFromCamera(viewId, { includeHour = false, currentHour = null } = {}) {
    const targetView = customViews.find((v) => v.id === viewId);
    if (!targetView) return null;
    targetView.position = [round3(camera.position.x), round3(camera.position.y), round3(camera.position.z)];
    targetView.target = [round3(controls.target.x), round3(controls.target.y), round3(controls.target.z)];
    targetView.fov = round1(camera.fov || defaultFov);
    targetView.hora = includeHour && Number.isFinite(Number(currentHour)) ? roundHour(currentHour) : null;
    setActiveViewId(targetView.id);
    return cloneView(targetView);
  }

  function renameView(viewId, newName) {
    const idx = customViews.findIndex((v) => v.id === viewId);
    if (idx < 0) return null;
    const raw = typeof newName === 'string' ? newName.replace(/\s+/g, ' ') : '';
    const trimmed = raw.trim();
    customViews[idx].nome = trimmed ? trimmed.slice(0, 42) : `Vista ${idx + 1}`;
    return cloneView(customViews[idx]);
  }

  function moveView(viewId, delta) {
    const idx = customViews.findIndex((v) => v.id === viewId);
    if (idx < 0) return false;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= customViews.length) return false;
    const temp = customViews[idx];
    customViews[idx] = customViews[targetIdx];
    customViews[targetIdx] = temp;
    return true;
  }

  function deleteView(viewId) {
    const idx = customViews.findIndex((v) => v.id === viewId);
    if (idx < 0) return false;
    customViews.splice(idx, 1);
    if (activeViewId === viewId) {
      setActiveViewId(null);
    }
    return true;
  }

  function restoreDefaultViews() {
    customViews = [];
    setActiveViewId(defaultViews[0]?.id ?? null);
    return getDefaultViews();
  }

  function findEffectiveView(viewIdOrKey) {
    const list = getEffectiveViews();
    if (!viewIdOrKey) return list[0] || null;
    return list.find((v) => v.id === viewIdOrKey) || null;
  }

  function goToViewObject(view, animate = true, durationMs = 700) {
    if (!view) return false;

    setActiveViewId(view.id);

    if (typeof view.hora === 'number' && Number.isFinite(view.hora) && typeof onApplySolarHour === 'function') {
      onApplySolarHour(view.hora);
    }

    const endFov = Number.isFinite(view.fov) ? THREE.MathUtils.clamp(view.fov, 18, 85) : defaultFov;
    _tmpEndPos.set(view.position[0], view.position[1], view.position[2]);
    _tmpEndTarget.set(view.target[0], view.target[1], view.target[2]);

    if (!animate) {
      animation = null;
      camera.position.copy(_tmpEndPos);
      controls.target.copy(_tmpEndTarget);
      if (Math.abs(camera.fov - endFov) > 0.05) {
        camera.fov = endFov;
        camera.updateProjectionMatrix();
      }
      controls.update();
      return true;
    }

    animation = {
      startTime: performance.now(),
      duration: Math.max(120, Number(durationMs) || 700),
      startPos: camera.position.clone(),
      startTarget: controls.target.clone(),
      endPos: _tmpEndPos.clone(),
      endTarget: _tmpEndTarget.clone(),
      startFov: camera.fov,
      endFov,
    };
    return true;
  }

  function goToView(viewId, animate = true, durationMs = 700) {
    const view = findEffectiveView(viewId);
    if (!view) return false;
    return goToViewObject(view, animate, durationMs);
  }

  function goToViewByIndex(index, animate = true, durationMs = 700) {
    const list = getEffectiveViews();
    if (index < 0 || index >= list.length) return false;
    return goToViewObject(list[index], animate, durationMs);
  }

  function resetToInitialView(animate = true, durationMs = 700) {
    const list = getEffectiveViews();
    if (list.length === 0) return false;
    return goToViewObject(list[0], animate, durationMs);
  }

  function cancelAnimation() {
    animation = null;
  }

  function isAnimating() {
    return animation !== null;
  }

  function updateAnimation(now) {
    if (!animation) return false;
    const elapsed = now - animation.startTime;
    const t = Math.min(Math.max(elapsed / animation.duration, 0), 1);
    const eased = 1 - Math.pow(1 - t, 3); // cubic ease-out

    camera.position.lerpVectors(animation.startPos, animation.endPos, eased);
    controls.target.lerpVectors(animation.startTarget, animation.endTarget, eased);

    if (Math.abs(animation.endFov - animation.startFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(animation.startFov, animation.endFov, eased);
      camera.updateProjectionMatrix();
    }

    if (t >= 1) {
      animation = null;
    }
    return true;
  }

  function getSerializableConfig() {
    return serializeViewsForConfig(customViews, defaultFov);
  }

  function dispose() {
    animation = null;
    customViews = [];
    activeViewId = null;
  }

  return {
    computeDefaultViews,
    setCustomViews,
    hasCustomViews,
    getCustomViews,
    getDefaultViews,
    getEffectiveViews,
    getActiveViewId,
    setActiveViewId,
    captureCurrentView,
    updateViewFromCamera,
    renameView,
    moveView,
    deleteView,
    restoreDefaultViews,
    goToView,
    goToViewByIndex,
    resetToInitialView,
    cancelAnimation,
    isAnimating,
    updateAnimation,
    getSerializableConfig,
    dispose,
  };
}
