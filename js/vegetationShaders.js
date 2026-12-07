import * as THREE from 'three';
import { GLSL_TRIPLANAR_HELPERS } from './groundShaders.js';

// ============================================================================
// Vegetation, Bark & Canopy Foliage Shaders (js/vegetationShaders.js)
// Wind shader injection, MAT_TRONCO / MAT_TRONCO_CLARO and MAT_COPA* shaders
// ============================================================================

export const LEAF_DENSITY_MIN = 0.25;
export const LEAF_DENSITY_MAX = 1.0;
export const DEFAULT_LEAF_DENSITY = 1.0;

export function normalizeLeafDensity(raw) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_LEAF_DENSITY;
  return THREE.MathUtils.clamp(
    Math.round(parsed * 20) / 20,
    LEAF_DENSITY_MIN,
    LEAF_DENSITY_MAX
  );
}

const GLSL_LEAF_HASH = `
float hash13Leaf( vec3 p3 ) {
  p3 = fract( p3 * 0.1031 );
  p3 += dot( p3, p3.zyx + 31.32 );
  return fract( ( p3.x + p3.y ) * p3.z );
}`;

const GLSL_LEAF_ALPHATEST_FRAGMENT = `
#ifdef USE_ALPHATEST
  float leafDensityT = clamp( ( uLeafDensity - 0.25 ) / 0.75, 0.0, 1.0 );
  float effectiveAlphaTest = mix( min( alphaTest + 0.23, 0.80 ), alphaTest, leafDensityT );
  if ( vLeafKeepHash > uLeafDensity || diffuseColor.a < effectiveAlphaTest ) discard;
#endif`;

// Inject GPU world-space wind animation into a MeshStandardMaterial
export function attachWindShader(material, options = {}, sharedAnimUniforms) {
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

// World-space vertical dark bark material (MAT_TRONCO) with subtle base darkening near ground
export function createDarkBarkMaterial(baseY, heightSpan, { barkTextures }) {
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
export function createLightBarkMaterial(baseY, heightSpan, { lightBarkTextures }) {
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

// Synchronized shadow depth material for broadleaf canopy foliage (wind + uLeafDensity)
function createCanopyFoliageDepthMaterial({ foliageClusterTexture, sharedAnimUniforms, leafDensityUniform }) {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: foliageClusterTexture,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.uniforms.uLeafDensity = leafDensityUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uLeafDensity;
        varying float vLeafKeepHash;
        ${GLSL_LEAF_HASH}`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wLeaf = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          vec3 leafSeedPos = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
          vec4 instOrg = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * instanceMatrix * wLeaf;
        #else
          vec3 leafSeedPos = floor( position * 4.0 + 0.5 ) * 0.25;
          vec4 instOrg = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * wLeaf;
        #endif
        vLeafKeepHash = hash13Leaf( leafSeedPos * 19.37 + vec3( 1.13, 2.71, 4.19 ) );
        float pLeaf = instOrg.x * 2.3 + instOrg.y * 1.9 + instOrg.z * 2.5;
        float canopyWave = sin( uTime * ( 1.55 + uWindStrength * 1.05 ) + pLeaf );
        float leafFlutter = sin( uTime * ( 4.1 + uWindStrength * 1.75 ) + pLeaf * 3.1 + transformed.x * 7.2 ) * 0.44;
        float amp = ( 0.0065 + uWindStrength * 0.022 ) * ( 0.42 + length( transformed ) );
        wLeaf.x += ( canopyWave + leafFlutter ) * amp;
        wLeaf.z += cos( uTime * ( 1.35 + uWindStrength * 0.82 ) + pLeaf * 1.4 ) * amp * 0.68;
        wLeaf.y += sin( uTime * ( 3.1 + uWindStrength * 1.25 ) + pLeaf * 2.1 ) * amp * 0.3;

        vec4 mvPosition = viewMatrix * wLeaf;
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_INSTANCING
          if ( vLeafKeepHash > uLeafDensity ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          }
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLeafDensity;
        varying float vLeafKeepHash;`
      )
      .replace('#include <alphatest_fragment>', GLSL_LEAF_ALPHATEST_FRAGMENT);
  };
  depthMat.customProgramCacheKey = () => 'canopy-broadleaf-depth-v1';
  depthMat.needsUpdate = true;
  return depthMat;
}

// Broadleaf foliage material with smooth radial canopy normals (no dark backfaces), lively flutter & warm sunlit lift
export function createCanopyFoliageMaterial({ foliageClusterTexture, sharedAnimUniforms }) {
  const leafDensityUniform = sharedAnimUniforms?.uLeafDensity || { value: DEFAULT_LEAF_DENSITY };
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
    shader.uniforms.uLeafDensity = leafDensityUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCanopyNormal;
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uLeafDensity;
        varying vec3 vLeafWorldPos;
        varying vec3 vCanopyWorldNormal;
        varying float vLeafKeepHash;
        ${GLSL_LEAF_HASH}`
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
          vec3 leafSeedPos = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
          vec4 instOrg = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * instanceMatrix * wLeaf;
        #else
          vec3 leafSeedPos = floor( position * 4.0 + 0.5 ) * 0.25;
          vec4 instOrg = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wLeaf = modelMatrix * wLeaf;
        #endif
        vLeafKeepHash = hash13Leaf( leafSeedPos * 19.37 + vec3( 1.13, 2.71, 4.19 ) );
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
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_INSTANCING
          if ( vLeafKeepHash > uLeafDensity ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          }
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform float uSunWarmth;
        uniform float uLeafDensity;
        varying vec3 vLeafWorldPos;
        varying vec3 vCanopyWorldNormal;
        varying float vLeafKeepHash;`
      )
      .replace('#include <alphatest_fragment>', GLSL_LEAF_ALPHATEST_FRAGMENT)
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
  mat.userData.customDepthMaterial = createCanopyFoliageDepthMaterial({
    foliageClusterTexture,
    sharedAnimUniforms,
    leafDensityUniform,
  });
  mat.customProgramCacheKey = () => 'canopy-broadleaf-cutout-v4';
  mat.needsUpdate = true;
  return mat;
}

// Synchronized shadow depth material for conifer pine canopies (wind + uLeafDensity)
function createPineCanopyDepthMaterial({ pineFrondTexture, sharedAnimUniforms, leafDensityUniform }) {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: pineFrondTexture,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.uniforms.uLeafDensity = leafDensityUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uLeafDensity;
        varying float vLeafKeepHash;
        ${GLSL_LEAF_HASH}`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPine = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          vec3 leafSeedPos = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
          vec4 instOrgP = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * instanceMatrix * wPine;
        #else
          vec3 leafSeedPos = floor( position * 4.0 + 0.5 ) * 0.25;
          vec4 instOrgP = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * wPine;
        #endif
        vLeafKeepHash = hash13Leaf( leafSeedPos * 19.37 + vec3( 1.13, 2.71, 4.19 ) );
        float tipWeight = clamp( transformed.z, 0.0, 1.1 );
        float pPine = instOrgP.x * 1.45 + instOrgP.y * 1.2 + instOrgP.z * 1.55;
        float sway = sin( uTime * ( 0.95 + uWindStrength * 0.58 ) + pPine )
                   + 0.22 * sin( uTime * ( 2.1 + uWindStrength * 0.9 ) + pPine * 2.1 );
        float amp = ( 0.005 + uWindStrength * 0.017 ) * ( 0.25 + tipWeight );
        wPine.x += sway * amp;
        wPine.z += cos( uTime * ( 0.82 + uWindStrength * 0.48 ) + pPine * 1.2 ) * amp * 0.6;
        wPine.y -= abs( sway ) * amp * 0.16;

        vec4 mvPosition = viewMatrix * wPine;
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_INSTANCING
          if ( vLeafKeepHash > uLeafDensity ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          }
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLeafDensity;
        varying float vLeafKeepHash;`
      )
      .replace('#include <alphatest_fragment>', GLSL_LEAF_ALPHATEST_FRAGMENT);
  };
  depthMat.customProgramCacheKey = () => 'canopy-pine-depth-v1';
  depthMat.needsUpdate = true;
  return depthMat;
}

// Conifer needle frond material with smooth radial normals, cadenced slower wind sway & cool spruce-pine shading
export function createPineCanopyMaterial({ pineFrondTexture, sharedAnimUniforms }) {
  const leafDensityUniform = sharedAnimUniforms?.uLeafDensity || { value: DEFAULT_LEAF_DENSITY };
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
    shader.uniforms.uLeafDensity = leafDensityUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCanopyNormal;
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uLeafDensity;
        varying vec3 vPineWorldPos;
        varying vec3 vPineWorldNormal;
        varying float vLeafKeepHash;
        ${GLSL_LEAF_HASH}`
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
          vec3 leafSeedPos = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
          vec4 instOrgP = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * instanceMatrix * wPine;
        #else
          vec3 leafSeedPos = floor( position * 4.0 + 0.5 ) * 0.25;
          vec4 instOrgP = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
          wPine = modelMatrix * wPine;
        #endif
        vLeafKeepHash = hash13Leaf( leafSeedPos * 19.37 + vec3( 1.13, 2.71, 4.19 ) );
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
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_INSTANCING
          if ( vLeafKeepHash > uLeafDensity ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          }
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform float uSunWarmth;
        uniform float uLeafDensity;
        varying vec3 vPineWorldPos;
        varying vec3 vPineWorldNormal;
        varying float vLeafKeepHash;`
      )
      .replace('#include <alphatest_fragment>', GLSL_LEAF_ALPHATEST_FRAGMENT)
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
  mat.userData.customDepthMaterial = createPineCanopyDepthMaterial({
    pineFrondTexture,
    sharedAnimUniforms,
    leafDensityUniform,
  });
  mat.customProgramCacheKey = () => 'canopy-pine-conifer-v2';
  mat.needsUpdate = true;
  return mat;
}
