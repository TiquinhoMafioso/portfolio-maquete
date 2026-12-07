import * as THREE from 'three';

// ============================================================================
// Pure Solar Ephemeris (NOAA / Spencer), North Orientation & Climate Presets
// (js/solarMath.js)
// ============================================================================

export const TIME_PLAY_SPEED = 0.65; // horas simuladas por segundo (~37s por ciclo completo de 24h)

export const WEATHER_PRESETS = [
  { key: 'calm', label: 'Calmo', wind: 0.14, fogScale: 0.78, waveSpeed: 0.45 },
  { key: 'breeze', label: 'Brisa', wind: 0.58, fogScale: 1.0, waveSpeed: 1.0 },
  { key: 'windy', label: 'Vento', wind: 1.35, fogScale: 1.35, waveSpeed: 1.85 },
];

export const WEATHER_KEY_TO_CLIMA = { calm: 'calmo', breeze: 'brisa', windy: 'vento' };
export const CLIMA_TO_WEATHER_INDEX = { calmo: 0, brisa: 1, vento: 2 };

export const CITY_PRESETS = {
  umuarama: { name: 'Umuarama - PR', lat: -23.76, lon: -53.32, tz: -3 },
  curitiba: { name: 'Curitiba - PR', lat: -25.43, lon: -49.27, tz: -3 },
  saopaulo: { name: 'São Paulo - SP', lat: -23.55, lon: -46.63, tz: -3 },
  brasilia: { name: 'Brasília - DF', lat: -15.79, lon: -47.88, tz: -3 },
};

export function normalizeNorthAngleDeg(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? ((Math.round(parsed) % 360) + 360) % 360 : null;
  }
  return null;
}

export function readRawNorthAngleDeg(src) {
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

export function extractNorthAngleFromNode(node) {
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

export function formatHour(hourFloat) {
  const h = Math.floor(hourFloat);
  const m = Math.round((hourFloat - h) * 60);
  const finalH = m === 60 ? h + 1 : h;
  const finalM = m === 60 ? 0 : m;
  return `${String(finalH).padStart(2, '0')}:${String(finalM).padStart(2, '0')}`;
}

export function inferTimezoneOffset(lonDeg, cityKey) {
  if (cityKey && CITY_PRESETS[cityKey]) return CITY_PRESETS[cityKey].tz;
  if (lonDeg >= -60 && lonDeg <= -34) return -3; // Horário de Brasília (BRT)
  return Math.round(lonDeg / 15);
}

export function getDayOfYear(dateStr) {
  const parts = String(dateStr || '2026-03-21').split('-').map(Number);
  const year = parts[0] || 2026;
  const month = parts[1] || 3;
  const day = parts[2] || 21;
  const start = Date.UTC(year, 0, 0);
  const current = Date.UTC(year, month - 1, day);
  return Math.max(1, Math.min(366, Math.round((current - start) / 86400000)));
}

export function computeRealSolarPosition(latDeg, lonDeg, dateStr, localHour, cityKey) {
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

export function solarAnglesToDirection(azimuthDeg, elevationDeg, northAngleDeg, outVec = new THREE.Vector3()) {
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
