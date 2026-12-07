import * as THREE from 'three';

// ============================================================================
// Seamless Ground & Geological Soil Cut Shaders (js/groundShaders.js)
// World-space triplanar helpers, MAT_GRAMA / MAT_TERRENO seamless blend and
// relief-aligned MAT_CORTE_SOLO stratigraphic shader.
// ============================================================================

// Self-contained GLSL fragment helpers for world-space triplanar sampling, FBM noise & derivative bump relief
export const GLSL_TRIPLANAR_HELPERS = `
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

// Unified world-space seamless ground shader shared by MAT_GRAMA and MAT_TERRENO
// Eliminates hard SketchUp face boundaries using diffused grassBlend + multi-octave FBM noise + local wetness
// + automatic organic exposed soil patches around tree trunks (MAT_TRONCO / MAT_TRONCO_CLARO)
// + symmetric organic wet-soil margin band hugging both banks of MAT_AGUA
export function createSeamlessGroundMaterial(
  sourceMat,
  role,
  hydro,
  palette,
  treeSoilData = null,
  waterBankData = null,
  deps
) {
  const {
    terrainTextures,
    emptyHydrologyTexture,
    emptyTreeBaseTexture,
    emptyBankDistTexture,
    sharedAnimUniforms,
    contourSystem,
  } = deps;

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
    shader.uniforms.uWaterLevelMap = {
      value: hasWater || hasTransition ? hydro.waterLevelTexture : emptyHydrologyTexture,
    };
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
    shader.uniforms.uBankDistMap = { value: hasBankField ? waterBankData.bankDistTexture : emptyBankDistTexture };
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

// Compute per-vertex local relief top elevation (aLocalTopY) across all MAT_CORTE_SOLO walls
export function prepareSoilCutReliefGeometry(soilCutMeshes, hydrology) {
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
  const refCutHeight =
    colHeights.length > 0 ? Math.max(colHeights[Math.floor(colHeights.length * 0.5)], 0.35) : 1.0;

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
export function createSoilCutGeologicalMaterial(cutMinY, refCutHeight, { soilCutTextures }) {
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
