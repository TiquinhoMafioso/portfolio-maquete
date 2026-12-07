import * as THREE from 'three';
import { computeRealSolarPosition, solarAnglesToDirection } from './solarMath.js';

// ============================================================================
// 3D Solar Heliodon Arc, Compass & Interactive Sun↔Moon Drag Controller
// (js/solarArc.js)
// ============================================================================

function createCompassLabelSprite(text, isNorth, { registerSharedTexture, registerSharedMaterial }) {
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

function createCelestialHaloTexture(innerRgba, midRgba, { registerSharedTexture }) {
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

export function createSolarArcHelper({
  scene,
  solarState,
  getSolarMode,
  getModelBounds,
  registerSharedTexture,
  registerSharedMaterial,
}) {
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

  const ownedGeometries = [];
  const trackGeo = (geo) => {
    ownedGeometries.push(geo);
    return geo;
  };

  // Ground compass ring
  const ringSegments = 96;
  const ringPts = [];
  for (let i = 0; i <= ringSegments; i += 1) {
    const a = (i / ringSegments) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)));
  }
  const ringGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(ringPts));
  const ringMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0x3b3d42, transparent: true, opacity: 0.42 })
  );
  const compassRing = new THREE.Line(ringGeo, ringMat);
  linesGroup.add(compassRing);

  // Cardinal ticks + bold North indicator
  const ticksGroup = new THREE.Group();
  const northTickGeo = trackGeo(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -0.88),
      new THREE.Vector3(0, 0, -1.16),
      new THREE.Vector3(-0.055, 0, -1.04),
      new THREE.Vector3(0, 0, -1.16),
      new THREE.Vector3(0.055, 0, -1.04),
    ])
  );
  const northTickMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0xc4512b, transparent: true, opacity: 0.92 })
  );
  ticksGroup.add(new THREE.Line(northTickGeo, northTickMat));

  const cardinalAngles = [Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
  for (const ang of cardinalAngles) {
    const g = trackGeo(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(Math.sin(ang) * 0.93, 0, -Math.cos(ang) * 0.93),
        new THREE.Vector3(Math.sin(ang) * 1.07, 0, -Math.cos(ang) * 1.07),
      ])
    );
    ticksGroup.add(new THREE.Line(g, ringMat));
  }
  linesGroup.add(ticksGroup);

  const spriteDeps = { registerSharedTexture, registerSharedMaterial };
  const labels = {
    N: createCompassLabelSprite('N', true, spriteDeps),
    L: createCompassLabelSprite('L', false, spriteDeps),
    S: createCompassLabelSprite('S', false, spriteDeps),
    O: createCompassLabelSprite('O', false, spriteDeps),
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
  const dynamicArcLines = [summerArc, winterArc, activeArc, nightArc];

  // Incidence ray vector
  const rayGeo = trackGeo(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
    ])
  );
  const rayMat = registerSharedMaterial(
    new THREE.LineBasicMaterial({ color: 0xe2973b, transparent: true, opacity: 0.45 })
  );
  const sunRay = new THREE.Line(rayGeo, rayMat);
  linesGroup.add(sunRay);

  // Draggable Sun assembly (core sphere + warm halo + generous invisible hit-sphere)
  const sunGroup = new THREE.Group();
  const sunOrbGeo = trackGeo(new THREE.SphereGeometry(0.24, 24, 18));
  const sunOrbMat = registerSharedMaterial(new THREE.MeshBasicMaterial({ color: 0xffc857 }));
  const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
  sunGroup.add(sunOrb);

  const sunHaloTex = createCelestialHaloTexture(
    'rgba(255, 224, 140, 0.85)',
    'rgba(255, 190, 92, 0.34)',
    { registerSharedTexture }
  );
  const sunHaloMat = registerSharedMaterial(
    new THREE.SpriteMaterial({ map: sunHaloTex, transparent: true, opacity: 0.9, depthWrite: false })
  );
  const sunHalo = new THREE.Sprite(sunHaloMat);
  sunHalo.scale.setScalar(1.35);
  sunGroup.add(sunHalo);

  const hitSphereGeo = trackGeo(new THREE.SphereGeometry(0.68, 12, 10));
  const hitSphereMat = registerSharedMaterial(
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  const sunHitMesh = new THREE.Mesh(hitSphereGeo, hitSphereMat);
  sunHitMesh.userData.celestialBody = 'sun';
  sunGroup.add(sunHitMesh);
  orbsGroup.add(sunGroup);

  // Draggable Moon assembly (silvery sphere + cool lunar halo + generous invisible hit-sphere)
  const moonGroup = new THREE.Group();
  const moonOrbGeo = trackGeo(new THREE.SphereGeometry(0.20, 24, 18));
  const moonOrbMat = registerSharedMaterial(new THREE.MeshBasicMaterial({ color: 0xdce8fa }));
  const moonOrb = new THREE.Mesh(moonOrbGeo, moonOrbMat);
  moonGroup.add(moonOrb);

  const moonHaloTex = createCelestialHaloTexture(
    'rgba(210, 228, 255, 0.82)',
    'rgba(148, 182, 232, 0.32)',
    { registerSharedTexture }
  );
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
    if (pts.length > 2) {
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
    const { center: modelCenter } = getModelBounds();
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
    const { center: modelCenter, radius: modelRadius } = getModelBounds();
    currentArcRadius = Math.max(modelRadius * 1.38, 6.2);
    currentGroundY = 0.03;
    root.position.set(modelCenter.x, currentGroundY, modelCenter.z);
    ensureTrajectoryCache();

    const showLines = getSolarMode() === 'real' && solarState.showSolarArc;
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
      activeVec = solarAnglesToDirection(
        azimuthDeg,
        Math.max(elevationDeg, 0.5),
        solarState.northAngleDeg
      ).multiplyScalar(currentArcRadius);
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
      if (diffH > 5.0) continue;

      const dSq = ray.distanceSqToPoint(pickPt(s));
      const score = dSq + diffH * diffH * 0.045;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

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

  function dispose() {
    scene.remove(root);
    for (const geo of ownedGeometries) geo.dispose();
    ownedGeometries.length = 0;
    for (const line of dynamicArcLines) line.geometry?.dispose();
    trajectorySamples = [];
    cachedTrajKey = '';
    cachedArcsKey = '';
  }

  return {
    root,
    update,
    getHitTargets,
    setHoverState,
    projectRayToHour,
    getActiveBody: () => activeBody,
    dispose,
  };
}

/**
 * Interactive 3D Sun ↔ Moon drag controller (continuous 24h loop on renderer.domElement).
 */
export function createCelestialDragController({
  domElement,
  camera,
  controls,
  solarArcHelper,
  solarState,
  getCurrentHour,
  onStartDrag,
  onDragHour,
}) {
  const celestialRaycaster = new THREE.Raycaster();
  const celestialPointerNdc = new THREE.Vector2();
  const dragState = {
    active: false,
    pointerId: null,
    body: 'sun',
    isHovering: false,
  };

  function setRayFromEvent(event) {
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    celestialPointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    celestialPointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    celestialRaycaster.setFromCamera(celestialPointerNdc, camera);
    return true;
  }

  function hitTestOrb(event) {
    if (!setRayFromEvent(event)) return null;
    const targets = solarArcHelper.getHitTargets();
    if (!targets || targets.length === 0) return null;
    const hits = celestialRaycaster.intersectObjects(targets, false);
    return hits.length > 0 ? hits[0] : null;
  }

  function handlePointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const hit = hitTestOrb(event);
    if (!hit) return;

    dragState.active = true;
    dragState.pointerId = event.pointerId;
    dragState.body = hit.object.userData?.celestialBody || solarArcHelper.getActiveBody();
    dragState.isHovering = true;

    controls.enabled = false;
    onStartDrag?.();

    domElement.style.cursor = 'grabbing';
    solarArcHelper.setHoverState(true, true);

    event.preventDefault();
    event.stopPropagation();
    try {
      domElement.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  }

  function handlePointerMove(event) {
    if (dragState.active) {
      if (event.pointerId !== dragState.pointerId) return;
      if (!setRayFromEvent(event)) return;

      const nextHour = solarArcHelper.projectRayToHour(
        celestialRaycaster.ray,
        getCurrentHour(),
        dragState.body
      );
      onDragHour(nextHour);

      if (dragState.body === 'sun' && solarState.lastElevationDeg < -5.5) {
        dragState.body = 'moon';
      } else if (dragState.body === 'moon' && solarState.lastElevationDeg > 5.5) {
        dragState.body = 'sun';
      }

      domElement.style.cursor = 'grabbing';
      event.preventDefault();
      return;
    }

    if (event.buttons > 0) {
      if (dragState.isHovering) {
        dragState.isHovering = false;
        domElement.style.cursor = '';
        solarArcHelper.setHoverState(false, false);
      }
      return;
    }

    const hovered = Boolean(hitTestOrb(event));
    if (hovered !== dragState.isHovering) {
      dragState.isHovering = hovered;
      domElement.style.cursor = hovered ? 'grab' : '';
      solarArcHelper.setHoverState(hovered, false);
    }
  }

  function endDrag(event) {
    if (!dragState.active) return;
    if (event && event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return;

    const pid = dragState.pointerId;
    dragState.active = false;
    dragState.pointerId = null;

    controls.enabled = true;

    if (pid !== null) {
      try {
        if (domElement.hasPointerCapture?.(pid)) {
          domElement.releasePointerCapture(pid);
        }
      } catch {
        // Ignore release errors
      }
    }

    const stillHovering = event && event.type === 'pointerup' ? Boolean(hitTestOrb(event)) : false;
    dragState.isHovering = stillHovering;
    domElement.style.cursor = stillHovering ? 'grab' : '';
    solarArcHelper.setHoverState(stillHovering, false);
  }

  domElement.addEventListener('pointerdown', handlePointerDown, { capture: true });
  domElement.addEventListener('pointermove', handlePointerMove);
  domElement.addEventListener('pointerup', endDrag);
  domElement.addEventListener('pointercancel', endDrag);
  domElement.addEventListener('lostpointercapture', endDrag);

  function dispose() {
    domElement.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    domElement.removeEventListener('pointermove', handlePointerMove);
    domElement.removeEventListener('pointerup', endDrag);
    domElement.removeEventListener('pointercancel', endDrag);
    domElement.removeEventListener('lostpointercapture', endDrag);
  }

  return { dispose };
}
