import * as THREE from 'three';
import { GLSL_TRIPLANAR_HELPERS } from './groundShaders.js';
import {
  ASPHALT_TILE_SIZE_M,
  SIDEWALK_TILE_SIZE_M,
  MEDIAN_SOIL_TILE_SIZE_M,
} from './roadTextures.js';

// ============================================================================
// Surface, Rock & Paving World-Space Shaders (js/surfaceShaders.js)
// MAT_PEDRA / PEDRA_, MAT_ASFALTO, MAT_CALCADA, MAT_CANTEIRO and MAT_CAMINHO
// ============================================================================

// Watertight organic vertex displacement for MAT_PEDRA / PEDRA_
export function applyOrganicRockDeformation(mesh) {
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
export function createRockMaterial(hydro, { rockTextures, emptyHydrologyTexture }) {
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

// World-space triplanar urban Asphalt material (#34363A, roughness ~0.88, metric aggregate relief)
export function createAsphaltMaterial(
  roadAxis2D = null,
  { asphaltTextures, contourSystem, modelScale = 1.0 }
) {
  const axis = roadAxis2D ? roadAxis2D.clone().normalize() : new THREE.Vector2(1, 0);
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const triScale = 1.0 / (ASPHALT_TILE_SIZE_M * safeScale);
  const invMeter = 1.0 / safeScale;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.24,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltMap = { value: asphaltTextures.map };
    shader.uniforms.uAsphaltBump = { value: asphaltTextures.bumpMap };
    shader.uniforms.uAsphaltRough = { value: asphaltTextures.roughnessMap };
    shader.uniforms.uRoadAxis = { value: axis };
    shader.uniforms.uAsphaltScale = { value: triScale };
    shader.uniforms.uAsphaltInvMeter = { value: invMeter };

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
        uniform float uAsphaltScale;
        uniform float uAsphaltInvMeter;
        varying vec3 vAsphaltWorldPos;
        varying vec3 vAsphaltWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 asphN = normalize( vAsphaltWorldNormal );
        float asphUp = smoothstep( 0.45, 0.85, abs( asphN.y ) );
        vec2 asphMeterXZ = vAsphaltWorldPos.xz * uAsphaltInvMeter;
        vec3 asphTex = sampleTriplanarRGB( uAsphaltMap, vAsphaltWorldPos, asphN, uAsphaltScale );
        float asphMacro = fbm2D( asphMeterXZ * 0.14 + vec2( 5.3, 11.7 ) );
        float asphPatch = fbm2D( asphMeterXZ * 0.48 + vec2( 23.1, 3.8 ) );

        // Subtle longitudinal tire-wear tracks aligned to detected road direction
        vec2 roadPerp = vec2( -uRoadAxis.y, uRoadAxis.x );
        float alongRoad = dot( asphMeterXZ, uRoadAxis );
        float acrossRoad = dot( asphMeterXZ, roadPerp );
        float wearWave = pow( 0.5 + 0.5 * sin( acrossRoad * 3.1 + fbm2D( vec2( alongRoad * 0.10, acrossRoad * 0.22 ) ) * 1.2 ), 3.0 );
        float wearMod = smoothstep( 0.28, 0.84, fbm2D( vec2( alongRoad * 0.08, acrossRoad * 0.36 ) ) );
        float tireWear = wearWave * wearMod * asphUp;

        vec3 asphCol = asphTex * mix( 0.94, 1.06, asphMacro );
        asphCol *= mix( 1.0, 0.94, tireWear * 0.65 );
        asphCol += vec3( 0.008, 0.008, 0.009 ) * ( asphPatch - 0.5 );
        diffuseColor.rgb *= asphCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float asphR = sampleTriplanarR( uAsphaltRough, vAsphaltWorldPos, asphN, uAsphaltScale );
        roughnessFactor = clamp( asphR * mix( 0.97, 1.03, asphMacro ) - tireWear * 0.08, 0.78, 0.96 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float asphBumpH = sampleTriplanarR( uAsphaltBump, vAsphaltWorldPos, asphN, uAsphaltScale );
        normal = applyTriplanarBump( -vViewPosition, normal, asphBumpH, 0.022 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-asphalt-v2';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// World-space triplanar light architectural Concrete Sidewalk (#D8D6CF, 1.20 m x 1.20 m slabs, roughness ~0.85)
export function createSidewalkMaterial({ sidewalkTextures, contourSystem, modelScale = 1.0 }) {
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const triScale = 1.0 / (SIDEWALK_TILE_SIZE_M * safeScale);
  const invMeter = 1.0 / safeScale;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSidewalkMap = { value: sidewalkTextures.map };
    shader.uniforms.uSidewalkBump = { value: sidewalkTextures.bumpMap };
    shader.uniforms.uSidewalkRough = { value: sidewalkTextures.roughnessMap };
    shader.uniforms.uSidewalkScale = { value: triScale };
    shader.uniforms.uSidewalkInvMeter = { value: invMeter };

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
        uniform float uSidewalkScale;
        uniform float uSidewalkInvMeter;
        varying vec3 vSidewalkWorldPos;
        varying vec3 vSidewalkWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 swN = normalize( vSidewalkWorldNormal );
        vec3 swTex = sampleTriplanarRGB( uSidewalkMap, vSidewalkWorldPos, swN, uSidewalkScale );
        float swWeather = fbm2D( vSidewalkWorldPos.xz * uSidewalkInvMeter * 0.20 + vec2( 14.2, 7.9 ) );
        diffuseColor.rgb *= swTex * mix( 0.96, 1.03, swWeather );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float swR = sampleTriplanarR( uSidewalkRough, vSidewalkWorldPos, swN, uSidewalkScale );
        roughnessFactor = clamp( swR * mix( 0.97, 1.03, swWeather ), 0.78, 0.96 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float swBumpH = sampleTriplanarR( uSidewalkBump, vSidewalkWorldPos, swN, uSidewalkScale );
        normal = applyTriplanarBump( -vViewPosition, normal, swBumpH, 0.020 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-sidewalk-v2';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// World-space triplanar dark organic soil / humus base for MAT_CANTEIRO under procedural median grass
export function createMedianSoilMaterial({ medianSoilTextures, contourSystem, modelScale = 1.0 }) {
  const safeScale = Math.max(Number(modelScale) || 1.0, 1e-4);
  const triScale = 1.0 / (MEDIAN_SOIL_TILE_SIZE_M * safeScale);
  const invMeter = 1.0 / safeScale;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMedianSoilMap = { value: medianSoilTextures.map };
    shader.uniforms.uMedianSoilBump = { value: medianSoilTextures.bumpMap };
    shader.uniforms.uMedianSoilRough = { value: medianSoilTextures.roughnessMap };
    shader.uniforms.uMedianSoilScale = { value: triScale };
    shader.uniforms.uMedianSoilInvMeter = { value: invMeter };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMedianWorldPos;
        varying vec3 vMedianWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPosMd = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wPosMd = instanceMatrix * wPosMd;
        #endif
        wPosMd = modelMatrix * wPosMd;
        vMedianWorldPos = wPosMd.xyz;
        vMedianWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 mvPosition = viewMatrix * wPosMd;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${GLSL_TRIPLANAR_HELPERS}
        uniform sampler2D uMedianSoilMap;
        uniform sampler2D uMedianSoilBump;
        uniform sampler2D uMedianSoilRough;
        uniform float uMedianSoilScale;
        uniform float uMedianSoilInvMeter;
        varying vec3 vMedianWorldPos;
        varying vec3 vMedianWorldNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 mdN = normalize( vMedianWorldNormal );
        vec3 mdTex = sampleTriplanarRGB( uMedianSoilMap, vMedianWorldPos, mdN, uMedianSoilScale );
        float mdMoist = fbm2D( vMedianWorldPos.xz * uMedianSoilInvMeter * 0.34 + vec2( 8.7, -4.1 ) );
        diffuseColor.rgb *= mdTex * mix( 0.86, 1.12, mdMoist );`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float mdR = sampleTriplanarR( uMedianSoilRough, vMedianWorldPos, mdN, uMedianSoilScale );
        roughnessFactor = clamp( mdR * mix( 0.95, 1.04, mdMoist ), 0.84, 0.98 );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float mdBumpH = sampleTriplanarR( uMedianSoilBump, vMedianWorldPos, mdN, uMedianSoilScale );
        normal = applyTriplanarBump( -vViewPosition, normal, mdBumpH, 0.030 );`
      );
  };
  mat.customProgramCacheKey = () => 'world-urban-median-soil-v1';
  contourSystem.attachToMaterial(mat);
  mat.needsUpdate = true;
  return mat;
}

// World-space triplanar Compacted Dirt Trail material (MAT_CAMINHO)
// Warm brown earth (#8a7056..#6b543f), lighter compacted foot-worn center & organic border blend into MAT_GRAMA
export function createPathMaterial(
  pathData,
  groundPalette = null,
  { pathTextures, terrainTextures, emptyHydrologyTexture, contourSystem }
) {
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
export function createClayPathMaterial(pathData, { emptyHydrologyTexture, contourSystem }) {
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
