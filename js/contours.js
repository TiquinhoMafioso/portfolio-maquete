import * as THREE from 'three';

// ============================================================================
// Architectural Topographic Contour Lines System (js/contours.js)
// Screen-space derivative (fwidth) real-scale minor & major isolines
// ============================================================================

export const ALLOWED_CONTOUR_STEPS = [0.5, 1, 2, 5];
export const ALLOWED_CONTOUR_MAJORS = [5, 10];

export const DEFAULT_CONTOUR_CONFIG = {
  curvasNivel: false,
  equidistanciaCurvas: 1.0,
  curvaMestraCada: 5,
  opacidadeCurvas: 0.72,
  ocultarGramaCurvas: true,
};

function snapAllowed(value, allowed, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  let best = allowed[0];
  let bestDiff = Math.abs(num - best);
  for (let i = 1; i < allowed.length; i += 1) {
    const diff = Math.abs(num - allowed[i]);
    if (diff < bestDiff) {
      best = allowed[i];
      bestDiff = diff;
    }
  }
  return best;
}

export function normalizeContourConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const curvasNivel =
    src.curvasNivel !== undefined ? Boolean(src.curvasNivel) : DEFAULT_CONTOUR_CONFIG.curvasNivel;
  const equidistanciaCurvas = snapAllowed(
    src.equidistanciaCurvas,
    ALLOWED_CONTOUR_STEPS,
    DEFAULT_CONTOUR_CONFIG.equidistanciaCurvas
  );
  const curvaMestraCada = snapAllowed(
    src.curvaMestraCada,
    ALLOWED_CONTOUR_MAJORS,
    DEFAULT_CONTOUR_CONFIG.curvaMestraCada
  );
  const parsedOpacity = Number(src.opacidadeCurvas);
  const opacidadeCurvas = Number.isFinite(parsedOpacity)
    ? THREE.MathUtils.clamp(Math.round(parsedOpacity * 20) / 20, 0.2, 1.0)
    : DEFAULT_CONTOUR_CONFIG.opacidadeCurvas;
  const ocultarGramaCurvas =
    src.ocultarGramaCurvas !== undefined
      ? Boolean(src.ocultarGramaCurvas)
      : DEFAULT_CONTOUR_CONFIG.ocultarGramaCurvas;

  return {
    curvasNivel,
    equidistanciaCurvas,
    curvaMestraCada,
    opacidadeCurvas,
    ocultarGramaCurvas,
  };
}

export function createContourUniforms() {
  return {
    uContourEnabled: { value: 0.0 },
    uContourStep: { value: DEFAULT_CONTOUR_CONFIG.equidistanciaCurvas },
    uContourMajorEvery: { value: DEFAULT_CONTOUR_CONFIG.curvaMestraCada },
    uContourOpacity: { value: DEFAULT_CONTOUR_CONFIG.opacidadeCurvas },
    uContourBaseY: { value: 0.0 },
    uContourScale: { value: 1.0 },
    uContourColorMinor: { value: new THREE.Color(0x2e2720) },
    uContourColorMajor: { value: new THREE.Color(0x16120e) },
  };
}

const CONTOUR_FRAGMENT_BLOCK = `
  if ( uContourEnabled > 0.5 ) {
    float cSlopeMask = smoothstep( 0.25, 0.42, abs( normalize( vContourWorldNormal ).y ) );
    if ( cSlopeMask > 0.002 ) {
      float cElev = ( vContourWorldPos.y - uContourBaseY ) / max( uContourScale, 0.0001 );
      float cStep = max( uContourStep, 0.05 );
      float cMajorEvery = max( uContourMajorEvery, 2.0 );

      // Minor contour isoline (~1.0 px crisp anti-aliased stroke via screen-space derivatives)
      float cCoord = cElev / cStep;
      float cFw = max( fwidth( cCoord ), 0.0002 );
      float cDist = abs( fract( cCoord - 0.5 ) - 0.5 ) / cFw;
      float cMinor = 1.0 - smoothstep( 0.30, 1.15, cDist );

      // Major index contour isoline (~1.85 px bold stroke every uContourMajorEvery intervals)
      float mCoord = cCoord / cMajorEvery;
      float mFw = max( fwidth( mCoord ), 0.00005 );
      float mDist = abs( fract( mCoord - 0.5 ) - 0.5 ) / mFw;
      float cMajor = 1.0 - smoothstep( 0.72, 1.92, mDist );

      // Suppress high-frequency moire on extreme slopes or far zoom
      cMinor *= ( 1.0 - smoothstep( 0.18, 0.48, cFw ) );
      cMajor *= ( 1.0 - smoothstep( 0.22, 0.54, mFw ) );

      float minorAlpha = cMinor * 0.52 * uContourOpacity * cSlopeMask;
      float majorAlpha = cMajor * 0.94 * uContourOpacity * cSlopeMask;
      float lineAlpha = clamp( max( minorAlpha, majorAlpha ), 0.0, 0.96 );

      if ( lineAlpha > 0.003 ) {
        float majorW = clamp( majorAlpha / max( lineAlpha, 0.0001 ), 0.0, 1.0 );
        vec3 contourCol = mix( uContourColorMinor, uContourColorMajor, majorW );
        // Maintain clean readability over dark asphalt without affecting grass, earth or clay
        float baseLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        vec3 lightInk = mix( vec3( 0.58, 0.56, 0.52 ), vec3( 0.84, 0.81, 0.76 ), majorW );
        contourCol = mix( lightInk, contourCol, smoothstep( 0.032, 0.105, baseLum ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, contourCol, lineAlpha );
      }
    }
  }
`;

/**
 * Composable shader injector for ground/paving materials (MAT_GRAMA, MAT_TERRENO,
 * MAT_CAMINHO, MAT_ASFALTO, MAT_CALCADA and their Maquete Branca equivalents).
 * Safely chains with any existing onBeforeCompile and customProgramCacheKey.
 */
export function attachContoursToMaterial(material, uniforms) {
  if (!material || !uniforms) return material;
  if (material.userData?.hasContourShader) return material;

  const prevCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
  const prevCacheKey = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey : null;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }

    shader.uniforms.uContourEnabled = uniforms.uContourEnabled;
    shader.uniforms.uContourStep = uniforms.uContourStep;
    shader.uniforms.uContourMajorEvery = uniforms.uContourMajorEvery;
    shader.uniforms.uContourOpacity = uniforms.uContourOpacity;
    shader.uniforms.uContourBaseY = uniforms.uContourBaseY;
    shader.uniforms.uContourScale = uniforms.uContourScale;
    shader.uniforms.uContourColorMinor = uniforms.uContourColorMinor;
    shader.uniforms.uContourColorMajor = uniforms.uContourColorMajor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vContourWorldPos;
        varying vec3 vContourWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _cWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          _cWp = instanceMatrix * _cWp;
        #endif
        _cWp = modelMatrix * _cWp;
        vContourWorldPos = _cWp.xyz;
        vContourWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uContourEnabled;
        uniform float uContourStep;
        uniform float uContourMajorEvery;
        uniform float uContourOpacity;
        uniform float uContourBaseY;
        uniform float uContourScale;
        uniform vec3 uContourColorMinor;
        uniform vec3 uContourColorMajor;
        varying vec3 vContourWorldPos;
        varying vec3 vContourWorldNormal;`
      )
      .replace(
        '#include <alphamap_fragment>',
        `${CONTOUR_FRAGMENT_BLOCK}
        #include <alphamap_fragment>`
      );
  };

  material.customProgramCacheKey = () => {
    const baseKey = prevCacheKey ? prevCacheKey() : material.type || 'std';
    return `${baseKey}-contours-v1`;
  };
  material.userData = material.userData || {};
  material.userData.hasContourShader = true;
  material.needsUpdate = true;
  return material;
}

/**
 * Create the Contour Lines controller managing shared uniforms, real-scale metrics,
 * textured/clay ink palettes and lifecycle reset.
 */
export function createContourSystem() {
  const uniforms = createContourUniforms();

  const _texturedMinor = new THREE.Color(0x2e2720);
  const _texturedMajor = new THREE.Color(0x16120e);
  const _clayMinor = new THREE.Color(0x5a5248);
  const _clayMajor = new THREE.Color(0x231e19);

  function setModelMetrics(normalizationScale, groundBaseY = 0.0) {
    const safeScale = Number.isFinite(normalizationScale) && normalizationScale > 1e-5 ? normalizationScale : 1.0;
    const safeBaseY = Number.isFinite(groundBaseY) ? groundBaseY : 0.0;
    uniforms.uContourScale.value = safeScale;
    uniforms.uContourBaseY.value = safeBaseY;
  }

  function applyState({ enabled, step, majorEvery, opacity, clayMode }) {
    uniforms.uContourEnabled.value = enabled ? 1.0 : 0.0;
    if (step !== undefined) {
      uniforms.uContourStep.value = snapAllowed(step, ALLOWED_CONTOUR_STEPS, DEFAULT_CONTOUR_CONFIG.equidistanciaCurvas);
    }
    if (majorEvery !== undefined) {
      uniforms.uContourMajorEvery.value = snapAllowed(
        majorEvery,
        ALLOWED_CONTOUR_MAJORS,
        DEFAULT_CONTOUR_CONFIG.curvaMestraCada
      );
    }
    if (opacity !== undefined && Number.isFinite(Number(opacity))) {
      uniforms.uContourOpacity.value = THREE.MathUtils.clamp(Number(opacity), 0.2, 1.0);
    }
    if (clayMode !== undefined) {
      setClayMode(Boolean(clayMode));
    }
  }

  function setClayMode(clayActive) {
    if (clayActive) {
      uniforms.uContourColorMinor.value.copy(_clayMinor);
      uniforms.uContourColorMajor.value.copy(_clayMajor);
    } else {
      uniforms.uContourColorMinor.value.copy(_texturedMinor);
      uniforms.uContourColorMajor.value.copy(_texturedMajor);
    }
  }

  function attachToMaterial(mat) {
    return attachContoursToMaterial(mat, uniforms);
  }

  function resetModelMetrics() {
    uniforms.uContourScale.value = 1.0;
    uniforms.uContourBaseY.value = 0.0;
  }

  function dispose() {
    uniforms.uContourEnabled.value = 0.0;
    resetModelMetrics();
  }

  return {
    uniforms,
    setModelMetrics,
    applyState,
    setClayMode,
    attachToMaterial,
    resetModelMetrics,
    dispose,
  };
}
