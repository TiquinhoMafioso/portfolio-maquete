import * as THREE from 'three';

// ============================================================================
// Shared Base & Dormant Maquete Branca Materials (js/clayMaterials.js)
// Preserves ENABLE_WHITE_MODEL = false and all reusable material presets
// ============================================================================

export const ENABLE_WHITE_MODEL = false; // Flag para reativação futura do modo Maquete Branca

/**
 * Instantiates all reusable shared materials (Maquete Branca clay palette +
 * reusable base materials) and registers each via registerSharedMaterial so
 * model disposal never tears down shared core materials.
 */
export function createSharedMaterials({
  textures,
  sharedAnimUniforms,
  contourSystem,
  registerSharedMaterial,
}) {
  const {
    foliageClusterTexture,
    pineFrondTexture,
    soilCutTextures,
    barkTextures,
  } = textures;

  const whiteModelMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xedeae2,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.28,
    })
  );

  const whiteGlassMaterial = registerSharedMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xdce3ec,
      roughness: 0.22,
      metalness: 0.0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  );

  const whiteScaleMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xc9c6bf,
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.25,
    })
  );

  const whiteFoliageMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: foliageClusterTexture,
      alphaTest: 0.45,
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.32,
    })
  );
  whiteFoliageMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute vec3 aCanopyNormal;
      uniform float uTime;
      uniform float uWindStrength;`
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wLeafC = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        vec4 instOrgC = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wLeafC = modelMatrix * instanceMatrix * wLeafC;
      #else
        vec4 instOrgC = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wLeafC = modelMatrix * wLeafC;
      #endif
      float pLeafC = instOrgC.x * 2.1 + instOrgC.y * 1.7 + instOrgC.z * 2.3;
      float swayC = sin( uTime * ( 1.35 + uWindStrength * 0.85 ) + pLeafC )
                  + 0.35 * sin( uTime * ( 3.4 + uWindStrength * 1.4 ) + pLeafC * 2.9 + transformed.x * 6.0 );
      float ampC = ( 0.006 + uWindStrength * 0.02 ) * ( 0.45 + length( transformed ) );
      wLeafC.x += swayC * ampC;
      wLeafC.z += cos( uTime * ( 1.15 + uWindStrength * 0.7 ) + pLeafC * 1.3 ) * ampC * 0.65;
      wLeafC.y += sin( uTime * ( 2.6 + uWindStrength ) + pLeafC * 1.9 ) * ampC * 0.25;
      vec4 mvPosition = viewMatrix * wLeafC;
      gl_Position = projectionMatrix * mvPosition;`
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
    normal = normalize( vNormal );`
    );
  };
  whiteFoliageMaterial.customProgramCacheKey = () => 'clay-foliage-wind-v2';

  const whitePineFoliageMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pineFrondTexture,
      alphaTest: 0.45,
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.32,
    })
  );
  whitePineFoliageMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute vec3 aCanopyNormal;
      uniform float uTime;
      uniform float uWindStrength;`
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * aCanopyNormal );`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wPineC = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        vec4 instOrgP = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wPineC = modelMatrix * instanceMatrix * wPineC;
      #else
        vec4 instOrgP = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        wPineC = modelMatrix * wPineC;
      #endif
      float tipWeightP = clamp( transformed.z, 0.0, 1.1 );
      float pPineC = instOrgP.x * 1.45 + instOrgP.y * 1.2 + instOrgP.z * 1.55;
      float swayP = sin( uTime * ( 0.95 + uWindStrength * 0.58 ) + pPineC )
                  + 0.22 * sin( uTime * ( 2.1 + uWindStrength * 0.9 ) + pPineC * 2.1 );
      float ampP = ( 0.005 + uWindStrength * 0.017 ) * ( 0.25 + tipWeightP );
      wPineC.x += swayP * ampP;
      wPineC.z += cos( uTime * ( 0.82 + uWindStrength * 0.48 ) + pPineC * 1.2 ) * ampP * 0.6;
      wPineC.y -= abs( swayP ) * ampP * 0.16;
      vec4 mvPosition = viewMatrix * wPineC;
      gl_Position = projectionMatrix * mvPosition;`
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
    normal = normalize( vNormal );`
    );
  };
  whitePineFoliageMaterial.customProgramCacheKey = () => 'clay-pine-foliage-wind-v1';

  const whiteTrunkMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xe4e1d9,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.26,
    })
  );

  const soilCutGeologicalMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      map: soilCutTextures.map,
      bumpMap: soilCutTextures.bumpMap,
      bumpScale: 0.036,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.22,
    })
  );

  const soilCutSmoothMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0x3b3d41,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.24,
    })
  );

  const barkMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      map: barkTextures.map,
      bumpMap: barkTextures.bumpMap,
      roughnessMap: barkTextures.roughnessMap,
      bumpScale: 0.028,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.24,
    })
  );

  const pebbleMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0x575652,
      roughness: 0.34,
      metalness: 0.04,
      envMapIntensity: 0.45,
    })
  );

  const whiteGroundMaterial = registerSharedMaterial(
    contourSystem.attachToMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xedeae2,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.28,
      })
    )
  );

  const whiteAsphaltMaterial = registerSharedMaterial(
    contourSystem.attachToMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd8d5cd,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.25,
      })
    )
  );

  const whiteSidewalkMaterial = registerSharedMaterial(
    contourSystem.attachToMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xe8e5dd,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.28,
      })
    )
  );

  const whitePathMaterial = registerSharedMaterial(
    contourSystem.attachToMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xdedad0,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.26,
      })
    )
  );

  const whitePathStoneMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.25,
    })
  );

  const whiteMeadowMaterial = registerSharedMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.90,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    })
  );

  return {
    whiteModelMaterial,
    whiteGlassMaterial,
    whiteScaleMaterial,
    whiteFoliageMaterial,
    whitePineFoliageMaterial,
    whiteTrunkMaterial,
    soilCutGeologicalMaterial,
    soilCutSmoothMaterial,
    barkMaterial,
    pebbleMaterial,
    whiteGroundMaterial,
    whiteAsphaltMaterial,
    whiteSidewalkMaterial,
    whitePathMaterial,
    whitePathStoneMaterial,
    whiteMeadowMaterial,
  };
}

/**
 * Dormant Maquete Branca material mode traversal (active only when ENABLE_WHITE_MODEL = true).
 */
export function applyClayModeToModel(
  modelGroup,
  { isClayMode, showGrass, copasProcedurais, shared, waterSystem }
) {
  if (!modelGroup) return;

  modelGroup.traverse((node) => {
    if (!node.isMesh || !node.userData.originalMaterial) return;
    if (node.userData.isHiddenTrafficRoute || node.userData.isHiddenPedestrianRoute) return;
    if (node.userData.isHiddenCanopyBase) {
      if (!copasProcedurais) {
        node.material = isClayMode ? shared.whiteModelMaterial : node.userData.originalMaterial;
      }
      return;
    }
    if (
      node.userData.isTrafficVehicle ||
      node.userData.isPedestrian ||
      node.userData.isAnimal ||
      node.userData.isCloud ||
      node.userData.isCloudShadow ||
      node.userData.isButterfly
    ) {
      return;
    }
    if (node.userData.hideInClayMode) {
      node.visible = !isClayMode && showGrass;
      return;
    }
    if (node.userData.isMeadowScatter) {
      node.material = isClayMode ? shared.whiteMeadowMaterial : node.userData.originalMaterial;
      const targetColors = isClayMode
        ? node.userData.clayInstanceColors
        : node.userData.texturedInstanceColors;
      if (node.instanceColor && targetColors) {
        node.instanceColor.array.set(targetColors);
        node.instanceColor.needsUpdate = true;
      }
      return;
    }
    if (node.userData.isFoliage) {
      const clayMat =
        node.userData.foliageType === 'pine'
          ? shared.whitePineFoliageMaterial
          : shared.whiteFoliageMaterial;
      node.material = isClayMode ? clayMat : node.userData.originalMaterial;
      const targetColors = isClayMode
        ? node.userData.clayInstanceColors
        : node.userData.texturedInstanceColors;
      if (node.instanceColor && targetColors) {
        node.instanceColor.array.set(targetColors);
        node.instanceColor.needsUpdate = true;
      }
      return;
    }
    if (node.userData.isPathStone) {
      node.material = isClayMode ? shared.whitePathStoneMaterial : node.userData.originalMaterial;
      const targetColors = isClayMode
        ? node.userData.clayInstanceColors
        : node.userData.texturedInstanceColors;
      if (node.instanceColor && targetColors) {
        node.instanceColor.array.set(targetColors);
        node.instanceColor.needsUpdate = true;
      }
      return;
    }
    if (isClayMode) {
      if (node.userData.isWater) {
        node.material = waterSystem.whiteWaterMaterial;
      } else if (node.userData.isAsphalt) {
        node.material = shared.whiteAsphaltMaterial;
      } else if (node.userData.isSidewalk || node.userData.isUrbanPromenade) {
        node.material = shared.whiteSidewalkMaterial;
      } else if (node.userData.isRainGarden) {
        node.material = shared.whiteGroundMaterial;
      } else if (node.userData.isPath) {
        node.material = node.userData.clayMaterial || shared.whitePathMaterial;
      } else if (node.userData.isContourGround) {
        node.material = shared.whiteGroundMaterial;
      } else if (node.userData.isTrunk) {
        node.material = shared.whiteTrunkMaterial;
      } else if (node.userData.isGlass) {
        node.material = shared.whiteGlassMaterial;
      } else if (node.userData.isScaleFigure) {
        node.material = shared.whiteScaleMaterial;
      } else {
        node.material = shared.whiteModelMaterial;
      }
    } else {
      node.material = node.userData.originalMaterial;
    }
  });
}
