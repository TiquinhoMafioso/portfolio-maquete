// ============================================================================
// Urban Promenade & Rain Garden World-Space Triplanar Shaders
// (js/urbanPromenadeShaders.js)
// MAT_PASSEIO_URBANO (piso intertravado permeável #C4B8A6) &
// MAT_JARDIM_CHUVA (substrato drenante de solo orgânico + seixos/brita).
// ============================================================================

import * as THREE from 'three';
import { GLSL_TRIPLANAR_HELPERS } from './groundShaders.js';
import { URBAN_PROMENADE_TILE_SIZE_M, RAIN_GARDEN_TILE_SIZE_M } from './roadTextures.js';

/**
 * World-space triplanar permeable interlocking pavers for MAT_PASSEIO_URBANO
 * (warm sand/concrete #C4B8A6, herringbone blocks, dark drainage joints, roughness ~0.86).
 */
export function createUrbanPromenadeMaterial({
  urbanPromenadeTextures,
  contourSystem,
  modelScale = 1.0,
}) {
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const triScale = 1.0 / (URBAN_PROMENADE_TILE_SIZE_M * safeScale);
  const invMeter = 1.0 / safeScale;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPromenadeMap = { value: urbanPromenadeTextures.map };
    shader.uniforms.uPromenadeBump = { value: urbanPromenadeTextures.bumpMap };
    shader.uniforms.uPromenadeRough = { value: urbanPromenadeTextures.roughnessMap };
    shader.uniforms.uPromenadeScale = { value: triScale };
    shader.uniforms.uPromenadeInvMeter = { value: invMeter };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPromWorldPos;
        varying vec3 vPromWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosProm = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosProm = instanceMatrix * wPosProm;
        #endif
        wPosProm = modelMatrix * wPosProm;
        vPromWorldPos = wPosProm.xyz;
        vPromWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosProm;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uPromenadeMap;
        uniform sampler2D uPromenadeBump;
        uniform sampler2D uPromenadeRough;
        uniform float uPromenadeScale;
        uniform float uPromenadeInvMeter;
        varying vec3 vPromWorldPos;
        varying vec3 vPromWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 prN = normalize( vPromWorldNormal );
        vec3 prTex = sampleTriplanarRGB( uPromenadeMap, vPromWorldPos, prN, uPromenadeScale );
        float prWeather = fbm2D( vPromWorldPos.xz * uPromenadeInvMeter * 0.18 + vec2( 9.4, -5.2 ) );
        diffuseColor.rgb *= prTex * mix( 0.95, 1.04, prWeather );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float prR = sampleTriplanarR( uPromenadeRough, vPromWorldPos, prN, uPromenadeScale );
        roughnessFactor = clamp( prR * mix( 0.97, 1.03, prWeather ), 0.78, 0.97 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float prBumpH = sampleTriplanarR( uPromenadeBump, vPromWorldPos, prN, uPromenadeScale );
        normal = applyTriplanarBump( -vViewPosition, normal, prBumpH, 0.028 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-promenade-v1';
  contourSystem?.attachToMaterial?.(mat);
  mat.needsUpdate = true;
  return mat;
}

/**
 * World-space triplanar bioretention drainage substrate for MAT_JARDIM_CHUVA
 * (dark organic humus + drainage pebbles/gravel, subtle moisture patches).
 */
export function createRainGardenMaterial({
  rainGardenTextures,
  contourSystem,
  modelScale = 1.0,
  polygonOffset = false,
}) {
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const triScale = 1.0 / (RAIN_GARDEN_TILE_SIZE_M * safeScale);
  const invMeter = 1.0 / safeScale;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.24,
    polygonOffset: Boolean(polygonOffset),
    polygonOffsetFactor: polygonOffset ? -1 : 0,
    polygonOffsetUnits: polygonOffset ? -2 : 0,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRainGardenMap = { value: rainGardenTextures.map };
    shader.uniforms.uRainGardenBump = { value: rainGardenTextures.bumpMap };
    shader.uniforms.uRainGardenRough = { value: rainGardenTextures.roughnessMap };
    shader.uniforms.uRainGardenScale = { value: triScale };
    shader.uniforms.uRainGardenInvMeter = { value: invMeter };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRgWorldPos;
        varying vec3 vRgWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosRg = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosRg = instanceMatrix * wPosRg;
        #endif
        wPosRg = modelMatrix * wPosRg;
        vRgWorldPos = wPosRg.xyz;
        vRgWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosRg;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uRainGardenMap;
        uniform sampler2D uRainGardenBump;
        uniform sampler2D uRainGardenRough;
        uniform float uRainGardenScale;
        uniform float uRainGardenInvMeter;
        varying vec3 vRgWorldPos;
        varying vec3 vRgWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 rgN = normalize( vRgWorldNormal );
        vec3 rgTex = sampleTriplanarRGB( uRainGardenMap, vRgWorldPos, rgN, uRainGardenScale );
        float rgMoist = fbm2D( vRgWorldPos.xz * uRainGardenInvMeter * 0.42 + vec2( -6.3, 12.1 ) );
        diffuseColor.rgb *= rgTex * mix( 0.84, 1.10, rgMoist );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rgR = sampleTriplanarR( uRainGardenRough, vRgWorldPos, rgN, uRainGardenScale );
        roughnessFactor = clamp( rgR * mix( 0.90, 1.04, rgMoist ), 0.56, 0.97 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float rgBumpH = sampleTriplanarR( uRainGardenBump, vRgWorldPos, rgN, uRainGardenScale );
        normal = applyTriplanarBump( -vViewPosition, normal, rgBumpH, 0.036 );`
      );
  };
  mat.customProgramCacheKey = () => `world-urban-rain-garden-v1-${polygonOffset ? 'poly' : 'std'}`;
  contourSystem?.attachToMaterial?.(mat);
  mat.needsUpdate = true;
  return mat;
}
