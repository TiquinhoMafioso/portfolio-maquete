import * as THREE from 'three';

// ============================================================================
// Volumetric 3D Raymarched Cotton Cumulus Clouds (Billowy 5-Octave FBM + Beer-Lambert)
// ============================================================================

const _cCloudDayTop = new THREE.Color(0xffffff);
const _cCloudDayBot = new THREE.Color(0x96a6bc);
const _cCloudDayRim = new THREE.Color(0xfffefb);

const _cCloudGoldTop = new THREE.Color(0xffe9cc);
const _cCloudGoldBot = new THREE.Color(0xb28494);
const _cCloudGoldRim = new THREE.Color(0xffb46e);

const _cCloudNightTop = new THREE.Color(0x6b82a6);
const _cCloudNightBot = new THREE.Color(0x25334a);
const _cCloudNightRim = new THREE.Color(0xa6c2e6);

const _cCloudClayTop = new THREE.Color(0xf8f7f3);
const _cCloudClayBot = new THREE.Color(0xcfcfc8);
const _cCloudClayRim = new THREE.Color(0xffffff);

const _cCloudWorkTop = new THREE.Color();
const _cCloudWorkBot = new THREE.Color();
const _cCloudWorkRim = new THREE.Color();
const _invCloudMatrix = new THREE.Matrix4();

const CLOUD_BOX_HALF = new THREE.Vector3(1.10, 0.82, 0.78);
const NUM_CLOUD_LOBES = 8;

// Stratified sky slots so active clouds (especially 1..6) stay gracefully separated across X, Z & altitude
const SKY_SLOTS = [
  { u: 0.24, z: -0.34, alt: 0.10, scaleMul: 1.00 },
  { u: 0.74, z: 0.34, alt: 0.32, scaleMul: 1.08 },
  { u: 0.50, z: -0.44, alt: 0.44, scaleMul: 0.90 },
  { u: 0.86, z: -0.10, alt: 0.18, scaleMul: 0.94 },
  { u: 0.14, z: 0.38, alt: 0.38, scaleMul: 0.88 },
  { u: 0.62, z: 0.44, alt: 0.08, scaleMul: 1.02 },
  { u: 0.36, z: 0.16, alt: 0.50, scaleMul: 0.84 },
  { u: 0.92, z: 0.28, alt: 0.26, scaleMul: 0.92 },
  { u: 0.08, z: -0.18, alt: 0.22, scaleMul: 0.96 },
  { u: 0.44, z: -0.02, alt: 0.56, scaleMul: 0.82 },
];

function seededNoise2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Ultra-soft diffused ground drift shadow texture for passing cumulus clouds
function createCloudShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.48);
  grad.addColorStop(0, 'rgba(18, 24, 34, 0.85)');
  grad.addColorStop(0.5, 'rgba(18, 24, 34, 0.36)');
  grad.addColorStop(1, 'rgba(18, 24, 34, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Generate 8 varied asymmetric cumulus lobes (vec4(x, y, z, radius)) per cloud index:
// wide flat-bottomed shelf + distinct shoulder tufts + offset cumulus crown tower (never a smooth cone/pillow)
function generateCloudLobes(cloudIdx) {
  const s = (k) => seededNoise2D(cloudIdx * 21.7 + k * 7.3, cloudIdx * 6.1 + k * 4.1);
  const flip = cloudIdx % 2 === 0 ? 1 : -1;
  const variant = cloudIdx % 3;

  if (variant === 1) {
    // Wide low fluffy cumulus with asymmetrical left/right billows & stepped crown
    return [
      new THREE.Vector4(-0.62 * flip, -0.15, (s(1) - 0.5) * 0.14, 0.22 + s(2) * 0.04),
      new THREE.Vector4(-0.32 * flip, -0.12, (s(3) - 0.5) * 0.16, 0.29 + s(4) * 0.04),
      new THREE.Vector4(0.06 * flip, -0.11, (s(5) - 0.5) * 0.14, 0.31 + s(6) * 0.04),
      new THREE.Vector4(0.42 * flip, -0.14, (s(7) - 0.5) * 0.16, 0.26 + s(8) * 0.04),
      new THREE.Vector4(0.66 * flip, -0.17, (s(9) - 0.5) * 0.12, 0.18 + s(10) * 0.03),
      new THREE.Vector4(-0.18 * flip, 0.13 + s(11) * 0.05, (s(12) - 0.5) * 0.12, 0.27 + s(13) * 0.04),
      new THREE.Vector4(0.22 * flip, 0.08 + s(14) * 0.05, (s(15) - 0.5) * 0.14, 0.23 + s(16) * 0.04),
      new THREE.Vector4(-0.08 * flip, 0.27 + s(17) * 0.06, (s(18) - 0.5) * 0.10, 0.19 + s(19) * 0.03),
    ];
  }

  if (variant === 2) {
    // Tall billowing cumulus tower with distinct side puffs & stepped fluffy shoulders
    return [
      new THREE.Vector4(-0.54 * flip, -0.14, (s(1) - 0.5) * 0.14, 0.24 + s(2) * 0.04),
      new THREE.Vector4(-0.22 * flip, -0.10, (s(3) - 0.5) * 0.14, 0.32 + s(4) * 0.04),
      new THREE.Vector4(0.18 * flip, -0.11, (s(5) - 0.5) * 0.14, 0.30 + s(6) * 0.04),
      new THREE.Vector4(0.54 * flip, -0.15, (s(7) - 0.5) * 0.16, 0.23 + s(8) * 0.04),
      new THREE.Vector4(-0.32 * flip, 0.08 + s(9) * 0.04, (s(10) - 0.5) * 0.14, 0.24 + s(11) * 0.03),
      new THREE.Vector4(0.06 * flip, 0.16 + s(12) * 0.05, (s(13) - 0.5) * 0.12, 0.29 + s(14) * 0.04),
      new THREE.Vector4(0.32 * flip, 0.09 + s(15) * 0.04, (s(16) - 0.5) * 0.14, 0.21 + s(17) * 0.03),
      new THREE.Vector4(0.10 * flip, 0.35 + s(18) * 0.06, (s(19) - 0.5) * 0.10, 0.21 + s(20) * 0.03),
    ];
  }

  // Variant 0: Classic diorama cumulus (off-center twin dome + crisp horizontal base + playful flanking tufts)
  return [
    new THREE.Vector4(-0.60 * flip, -0.15, (s(1) - 0.5) * 0.14, 0.21 + s(2) * 0.04),
    new THREE.Vector4(-0.28 * flip, -0.11, (s(3) - 0.5) * 0.16, 0.30 + s(4) * 0.04),
    new THREE.Vector4(0.12 * flip, -0.10, (s(5) - 0.5) * 0.14, 0.31 + s(6) * 0.04),
    new THREE.Vector4(0.48 * flip, -0.15, (s(7) - 0.5) * 0.14, 0.24 + s(8) * 0.04),
    new THREE.Vector4(-0.34 * flip, 0.07 + s(9) * 0.04, (s(10) - 0.5) * 0.14, 0.22 + s(11) * 0.03),
    new THREE.Vector4(-0.04 * flip, 0.17 + s(12) * 0.05, (s(13) - 0.5) * 0.12, 0.28 + s(14) * 0.04),
    new THREE.Vector4(0.28 * flip, 0.12 + s(15) * 0.05, (s(16) - 0.5) * 0.12, 0.22 + s(17) * 0.03),
    new THREE.Vector4(-0.10 * flip, 0.32 + s(18) * 0.05, (s(19) - 0.5) * 0.10, 0.20 + s(20) * 0.03),
  ];
}

// High-detail volumetric 3D raymarching ShaderMaterial:
// 44 adaptive steps + IGN pixel jitter + 5-octave billowy cotton FBM erosion + 6-step Beer-Lambert
// micro-self-shadowing + powder effect + Henyey-Greenstein scattering + crisp flat cumulus base.
function createVolumetricCloudMaterial(cloudIdx, lobes, sharedAnimUniforms, initialFog) {
  const seedVec = new THREE.Vector3(
    seededNoise2D(cloudIdx * 7.3, 1.9) * 23.0 + 3.1,
    seededNoise2D(cloudIdx * 11.1, 4.3) * 19.0 - 5.7,
    seededNoise2D(cloudIdx * 13.7, 8.9) * 29.0 + 7.3
  );

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
    uniforms: {
      uInvModelMatrix: { value: new THREE.Matrix4() },
      uBoxHalf: { value: CLOUD_BOX_HALF.clone() },
      uLobes: { value: lobes },
      uSeed: { value: seedVec },
      uSunDir: sharedAnimUniforms.uSunDir,
      uGoldenFactor: sharedAnimUniforms.uGoldenFactor,
      uNightFactor: sharedAnimUniforms.uNightFactor,
      uClayMode: sharedAnimUniforms.uClayMode,
      uTopColor: { value: _cCloudDayTop.clone() },
      uShadowColor: { value: _cCloudDayBot.clone() },
      uRimColor: { value: _cCloudDayRim.clone() },
      uOpacity: { value: 1.0 },
      uFogColor: { value: initialFog?.color ? initialFog.color.clone() : new THREE.Color(0xeef1f4) },
      uFogDensity: { value: initialFog?.density ?? 0.008 },
    },
    vertexShader: `
      uniform mat4 uInvModelMatrix;
      uniform vec3 uSunDir;

      varying vec3 vLocalPos;
      varying vec3 vLocalCamPos;
      varying vec3 vLocalSunDir;
      varying float vFogDepth;

      void main() {
        vLocalPos = position;
        vLocalCamPos = ( uInvModelMatrix * vec4( cameraPosition, 1.0 ) ).xyz;
        vLocalSunDir = normalize( mat3( uInvModelMatrix ) * uSunDir );

        vec4 worldPos = modelMatrix * vec4( position, 1.0 );
        vec4 mvPosition = viewMatrix * worldPos;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uBoxHalf;
      uniform vec4 uLobes[${NUM_CLOUD_LOBES}];
      uniform vec3 uSeed;
      uniform float uGoldenFactor;
      uniform float uNightFactor;
      uniform float uClayMode;
      uniform vec3 uTopColor;
      uniform vec3 uShadowColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vLocalPos;
      varying vec3 vLocalCamPos;
      varying vec3 vLocalSunDir;
      varying float vFogDepth;

      float hash31( vec3 p ) {
        p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
        p += dot( p, p.yxz + 33.33 );
        return fract( ( p.x + p.y ) * p.z );
      }

      float noise3D( vec3 p ) {
        vec3 i = floor( p );
        vec3 f = fract( p );
        f = f * f * ( 3.0 - 2.0 * f );

        float n000 = hash31( i );
        float n100 = hash31( i + vec3( 1.0, 0.0, 0.0 ) );
        float n010 = hash31( i + vec3( 0.0, 1.0, 0.0 ) );
        float n110 = hash31( i + vec3( 1.0, 1.0, 0.0 ) );
        float n001 = hash31( i + vec3( 0.0, 0.0, 1.0 ) );
        float n101 = hash31( i + vec3( 1.0, 0.0, 1.0 ) );
        float n011 = hash31( i + vec3( 0.0, 1.0, 1.0 ) );
        float n111 = hash31( i + vec3( 1.0, 1.0, 1.0 ) );

        float nx00 = mix( n000, n100, f.x );
        float nx10 = mix( n010, n110, f.x );
        float nx01 = mix( n001, n101, f.x );
        float nx11 = mix( n011, n111, f.x );

        float nxy0 = mix( nx00, nx10, f.y );
        float nxy1 = mix( nx01, nx11, f.y );
        return mix( nxy0, nxy1, f.z );
      }

      // Billowy Worley-like cellular puffiness (rounded domes with pinched valleys) at fraction of 3D Worley cost
      float billow3D( vec3 p ) {
        float n = noise3D( p );
        float b = 1.0 - abs( n * 2.0 - 1.0 );
        return b * b * ( 1.85 - 0.85 * b );
      }

      // 5-octave multi-frequency billowy cotton FBM (2.2, 4.6, 9.5, 19.2, 36.0)
      // Returns vec2(macroBillow, fineCottonFleece)
      vec2 cottonNoiseFull( vec3 p ) {
        vec3 q = p + uSeed;
        float o1 = billow3D( q * 2.25 );
        float o2 = billow3D( q * 4.65 + vec3( 11.7, -5.3, 8.1 ) );
        float o3 = mix( billow3D( q * 9.50 + vec3( -7.4, 13.2, -4.9 ) ), noise3D( q * 9.50 + vec3( 2.1, -6.4, 9.2 ) ), 0.35 );
        float o4 = noise3D( q * 19.20 + vec3( 17.3, -11.8, 6.4 ) );
        float o5 = noise3D( q * 35.50 + vec3( -13.1, 8.6, 14.7 ) );

        float macro = o1 * 0.56 + o2 * 0.44;
        float fleece = o1 * 0.32 + o2 * 0.27 + o3 * 0.22 + o4 * 0.13 + o5 * 0.06;
        return vec2( macro, fleece );
      }

      // 4-octave version for near light-march micro-shadows so surface tufts cast crisp self-shadows
      vec2 cottonNoiseShadowDetail( vec3 p ) {
        vec3 q = p + uSeed;
        float o1 = billow3D( q * 2.25 );
        float o2 = billow3D( q * 4.65 + vec3( 11.7, -5.3, 8.1 ) );
        float o3 = billow3D( q * 9.50 + vec3( -7.4, 13.2, -4.9 ) );
        float o4 = noise3D( q * 19.20 + vec3( 17.3, -11.8, 6.4 ) );
        return vec2( o1 * 0.56 + o2 * 0.44, o1 * 0.34 + o2 * 0.29 + o3 * 0.24 + o4 * 0.13 );
      }

      // 2-octave fast version for deeper far light-march steps
      vec2 cottonNoiseShadowFar( vec3 p ) {
        vec3 q = p + uSeed;
        float o1 = billow3D( q * 2.25 );
        float o2 = billow3D( q * 4.65 + vec3( 11.7, -5.3, 8.1 ) );
        float m = o1 * 0.58 + o2 * 0.42;
        return vec2( m, m );
      }

      // Tight smooth minimum so the 8 lobes keep distinct cumulus turret & shoulder articulation
      float smin( float a, float b, float k ) {
        float h = clamp( 0.5 + 0.5 * ( b - a ) / k, 0.0, 1.0 );
        return mix( b, a, h ) - k * h * ( 1.0 - h );
      }

      // Analytic 8-lobe asymmetric cumulus SDF (negative inside, positive outside)
      float cumulusBaseSDF( vec3 p ) {
        vec3 q = vec3( p.x, p.y, p.z * 1.18 );
        float d = length( q - uLobes[0].xyz ) - uLobes[0].w;
        d = smin( d, length( q - uLobes[1].xyz ) - uLobes[1].w, 0.13 );
        d = smin( d, length( q - uLobes[2].xyz ) - uLobes[2].w, 0.13 );
        d = smin( d, length( q - uLobes[3].xyz ) - uLobes[3].w, 0.13 );
        d = smin( d, length( q - uLobes[4].xyz ) - uLobes[4].w, 0.12 );
        d = smin( d, length( q - uLobes[5].xyz ) - uLobes[5].w, 0.12 );
        d = smin( d, length( q - uLobes[6].xyz ) - uLobes[6].w, 0.11 );
        d = smin( d, length( q - uLobes[7].xyz ) - uLobes[7].w, 0.10 );
        return d;
      }

      // Evaluate volumetric cotton-wool density (mode: 0=full 5-oct, 1=near shadow 4-oct, 2=far shadow 2-oct)
      float sampleCloudDensity( vec3 p, int detailMode, out float baseDist ) {
        baseDist = cumulusBaseSDF( p );
        if ( baseDist > 0.26 || p.y < -0.34 ) return 0.0;

        // Soft margin fade inside bounding box walls (guarantees zero box-face clipping)
        vec3 boxNorm = abs( p ) / uBoxHalf;
        float maxAxis = max( max( boxNorm.x, boxNorm.y ), boxNorm.z );
        float boxFade = 1.0 - smoothstep( 0.87, 0.99, maxAxis );
        if ( boxFade <= 0.001 ) return 0.0;

        vec2 cn = detailMode == 0
          ? cottonNoiseFull( p )
          : ( detailMode == 1 ? cottonNoiseShadowDetail( p ) : cottonNoiseShadowFar( p ) );
        float macroBillow = cn.x;
        float cottonFleece = cn.y;

        // Displace SDF with macro billowy domes so silhouette breaks completely out of smooth spheres/cones
        float displacedD = baseDist + ( 0.46 - macroBillow ) * 0.24;

        // Crisp flat horizontal cumulus condensation base with fine fuzzy cotton bottom fringe
        float baseFluff = ( cottonFleece - 0.5 ) * 0.055;
        float flatBase = smoothstep( -0.275, -0.205, p.y + baseFluff );

        // Base body mask: 0 outside -> 1 inside core
        float body = smoothstep( 0.13, -0.17, displacedD ) * flatBase * boxFade;
        if ( body <= 0.001 ) return 0.0;

        // Strong outer-shell cotton erosion (0.42..0.54 on outer shell -> 0.10 deep in core)
        float shellFactor = 1.0 - smoothstep( 0.18, 0.86, body );
        float erosionStrength = mix( 0.10, 0.52, shellFactor );
        float eroded = body - ( 1.0 - cottonFleece ) * erosionStrength;

        // Crisp cotton-tuft ramp: dense opaque fleece core with delicate feathery edges
        return smoothstep( 0.0, 0.21, eroded );
      }

      // Interleaved Gradient Noise (per-pixel blue-noise-like jitter to eliminate banding at 44 steps)
      float interleavedGradientNoise( vec2 fragCoord ) {
        vec3 magic = vec3( 0.06711056, 0.00583715, 52.9829189 );
        return fract( magic.z * fract( dot( fragCoord, magic.xy ) ) );
      }

      // Henyey-Greenstein phase function (directional forward scattering / sunlit silver lining)
      float hgPhase( float cosTheta, float g ) {
        float g2 = g * g;
        float denom = max( 1.0 + g2 - 2.0 * g * cosTheta, 0.001 );
        return ( 1.0 - g2 ) / ( 4.0 * 3.14159265 * pow( denom, 1.5 ) );
      }

      void main() {
        if ( uOpacity <= 0.006 ) discard;

        vec3 ro = vLocalCamPos;
        vec3 rd = normalize( vLocalPos - vLocalCamPos );

        // Exact local-space Ray-AABB intersection (works both outside and inside the box)
        vec3 safeRd = rd + vec3(
          abs( rd.x ) < 1e-5 ? 1e-5 : 0.0,
          abs( rd.y ) < 1e-5 ? 1e-5 : 0.0,
          abs( rd.z ) < 1e-5 ? 1e-5 : 0.0
        );
        vec3 invRd = 1.0 / safeRd;
        vec3 tMinV = ( -uBoxHalf - ro ) * invRd;
        vec3 tMaxV = ( uBoxHalf - ro ) * invRd;
        vec3 tSmall = min( tMinV, tMaxV );
        vec3 tBig = max( tMinV, tMaxV );

        float tNear = max( max( tSmall.x, tSmall.y ), tSmall.z );
        float tFar = min( min( tBig.x, tBig.y ), tBig.z );
        tNear = max( tNear, 0.0 );
        if ( tFar <= tNear ) discard;

        const int MAX_STEPS = 44;
        float marchDist = tFar - tNear;
        float baseStep = marchDist / float( MAX_STEPS );

        // Per-pixel IGN jitter removes slicing artifacts while keeping micro-tufts razor clean
        float jitter = interleavedGradientNoise( gl_FragCoord.xy );
        float t = tNear + jitter * baseStep;

        vec3 sunDir = normalize( vLocalSunDir );
        float cosTheta = dot( rd, sunDir );
        // Dual-lobe HG phase (crisp forward silver lining + subtle back-scatter brightness)
        float phase = mix( hgPhase( cosTheta, 0.52 ), hgPhase( cosTheta, -0.22 ), 0.30 );
        float silverPhase = clamp( phase * 2.1, 0.0, 1.45 );

        // ACES-calibrated luminous white crown & soft cool blue-gray shadow base
        float sunlitBoost = mix( mix( 1.46, 1.32, uGoldenFactor ), 1.12, uClayMode );
        sunlitBoost = mix( sunlitBoost, 0.96, uNightFactor );
        vec3 topCol = uTopColor * sunlitBoost;
        vec3 shadowCol = uShadowColor;
        vec3 rimCol = uRimColor * mix( 1.44, 1.08, uClayMode ) * ( 1.0 - uNightFactor * 0.20 );

        vec3 accumColor = vec3( 0.0 );
        float transmittance = 1.0;

        for ( int i = 0; i < MAX_STEPS; i++ ) {
          if ( t > tFar ) break;

          vec3 p = ro + rd * t;
          float baseDist = 1.0;
          float dens = sampleCloudDensity( p, 0, baseDist );

          if ( dens > 0.006 ) {
            // 6-step Beer-Lambert light march toward live Sun/Moon:
            // First 2 short high-detail steps capture crisp micro-shadows between neighboring cotton tufts!
            float dummyD = 0.0;
            float od = 0.0;
            od += sampleCloudDensity( p + sunDir * 0.024, 1, dummyD ) * 0.036;
            od += sampleCloudDensity( p + sunDir * 0.060, 1, dummyD ) * 0.056;
            od += sampleCloudDensity( p + sunDir * 0.118, 1, dummyD ) * 0.085;
            od += sampleCloudDensity( p + sunDir * 0.200, 2, dummyD ) * 0.125;
            od += sampleCloudDensity( p + sunDir * 0.315, 2, dummyD ) * 0.165;
            od += sampleCloudDensity( p + sunDir * 0.460, 2, dummyD ) * 0.210;

            // Dual-lobe Beer-Lambert absorption + Schneider powder effect for fluffy cotton depth
            float beerDirect = exp( -od * 3.85 );
            float beerBounce = exp( -od * 0.95 );
            float powder = 1.0 - exp( -dens * 2.45 );
            float directEnergy = beerDirect * mix( 0.65, 1.18, powder );
            float sunLight = mix( directEnergy, beerBounce, 0.36 );

            // Vertical height gradient inside cumulus (flat horizontal bottom carries cool blue-gray shade)
            float hNorm = clamp( ( p.y + 0.26 ) / 0.72, 0.0, 1.0 );
            float baseShade = smoothstep( 0.0, 0.34, hNorm );

            // Deepen internal crevices & flat underside while keeping sunlit cotton tufts bright pure white
            float lightMix = clamp( sunLight * 0.74 + hNorm * 0.30, 0.0, 1.0 );
            lightMix *= mix( 0.66, 1.0, baseShade );
            lightMix = smoothstep( 0.05, 0.93, lightMix );

            vec3 sampleCol = mix( shadowCol, topCol, lightMix );

            // Crisp sunlit cotton rim & forward-scattered silver lining (warms to peach/gold at sunset)
            float edgeTuft = 1.0 - smoothstep( 0.20, 0.92, dens );
            float scatterAmt = ( silverPhase * 0.55 + beerDirect * 0.45 ) * edgeTuft * mix( 0.35, 1.0, hNorm );
            float rimWeight = mix( mix( 0.34, 0.74, uGoldenFactor ), 0.10, uClayMode );
            sampleCol = mix( sampleCol, rimCol, clamp( scatterAmt * rimWeight, 0.0, 0.68 ) );

            // High optical extinction -> dense, opaque cotton-wool feel (never translucent jelly)
            float stepAlpha = 1.0 - exp( -dens * baseStep * 22.5 );
            accumColor += transmittance * stepAlpha * sampleCol;
            transmittance *= ( 1.0 - stepAlpha );

            if ( transmittance < 0.014 ) {
              transmittance = 0.0;
              break;
            }
            t += baseStep;
          } else {
            // Adaptive empty-air skip outside the cloud envelope for high FPS at 44 steps
            t += baseDist > 0.22 ? baseStep * 1.65 : baseStep;
          }
        }

        float rawAlpha = 1.0 - transmittance;
        float finalAlpha = clamp( rawAlpha * uOpacity, 0.0, 1.0 );
        if ( finalAlpha < 0.004 ) discard;

        // Un-premultiply so standard alpha blending produces clean feathery cotton borders (zero dark fringe)
        vec3 col = accumColor / max( rawAlpha, 1e-4 );

        // Gentle studio atmospheric fog blend (kept subtle so clouds remain crisp)
        float fogFactor = 1.0 - exp( -uFogDensity * uFogDensity * vFogDepth * vFogDepth * 0.30 );
        col = mix( col, uFogColor, clamp( fogFactor, 0.0, 0.28 ) );

        gl_FragColor = vec4( col, finalAlpha );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createCloudSystem({
  modelRoot,
  sharedAnimUniforms,
  getModelBounds,
  getFog,
  modelBox: staticModelBox,
  modelCenter: staticModelCenter,
  modelRadius: staticModelRadius = 6,
}) {
  const cloudRoot = new THREE.Group();
  cloudRoot.name = 'ProceduralCumulusClouds';
  modelRoot.add(cloudRoot);

  const resolveBounds = () => {
    if (typeof getModelBounds === 'function') {
      return getModelBounds();
    }
    return {
      box: staticModelBox,
      center: staticModelCenter,
      radius: staticModelRadius,
    };
  };

  const initialBounds = resolveBounds();
  const initialRadius = initialBounds?.radius || 6;
  const initialFog = typeof getFog === 'function' ? getFog() : null;

  // Shared lightweight bounding-box geometry for all volumetric raymarched clouds
  const cloudBoxGeo = new THREE.BoxGeometry(
    CLOUD_BOX_HALF.x * 2,
    CLOUD_BOX_HALF.y * 2,
    CLOUD_BOX_HALF.z * 2
  );

  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowTexture = createCloudShadowTexture();

  const MAX_CLOUDS = 10;
  const clouds = [];

  for (let c = 0; c < MAX_CLOUDS; c += 1) {
    const cGroup = new THREE.Group();
    cGroup.name = `CumulusCloud_${c + 1}`;
    cloudRoot.add(cGroup);

    const lobes = generateCloudLobes(c);
    const cloudMat = createVolumetricCloudMaterial(c, lobes, sharedAnimUniforms, initialFog);

    const cloudMesh = new THREE.Mesh(cloudBoxGeo, cloudMat);
    cloudMesh.name = `CumulusCloudMesh_${c + 1}`;
    cloudMesh.castShadow = false;
    cloudMesh.receiveShadow = false;
    cloudMesh.renderOrder = 3;
    cloudMesh.userData.isCloud = true;
    cloudMesh.userData.originalMaterial = cloudMat;
    cGroup.add(cloudMesh);

    // Subtle diffused ground drift shadow strictly below y = 0 (never clips hills or z-fights model floors)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: true,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = -0.001;
    shadowMesh.renderOrder = 1;
    shadowMesh.castShadow = false;
    shadowMesh.receiveShadow = false;
    shadowMesh.userData.isCloudShadow = true;
    shadowMesh.userData.originalMaterial = shadowMat;
    cloudRoot.add(shadowMesh);

    const slot = SKY_SLOTS[c % SKY_SLOTS.length];
    const stretchX = 0.96 + seededNoise2D(c * 3.1, 1.9) * 0.30;
    const stretchY = 0.92 + seededNoise2D(c * 4.7, 3.1) * 0.26;
    const stretchZ = 0.88 + seededNoise2D(c * 5.3, 4.7) * 0.24;

    // Diorama-proportioned base scale (~42% smaller than V31 so escalaNuvens = 1.00x frames the maquete gracefully)
    const baseScale = (0.56 + seededNoise2D(c * 5.7, 8.3) * 0.28) * slot.scaleMul * Math.max(initialRadius * 0.145, 0.64);

    clouds.push({
      group: cGroup,
      mesh: cloudMesh,
      material: cloudMat,
      shadowMesh,
      shadowMat,
      u: slot.u,
      zNorm: slot.z,
      altOffset: slot.alt,
      baseScale,
      speedFactor: 0.80 + seededNoise2D(c * 11.1, 6.7) * 0.38,
      bobPhase: c * 1.73,
      yaw: (seededNoise2D(c * 13.7, 2.9) - 0.5) * 0.42,
      stretchX,
      stretchY,
      stretchZ,
    });
  }

  let isDisposed = false;

  function update(dt, elapsedSec, windStrength, goldenFactor, nightFactor, clayMode, cfg) {
    if (isDisposed) return;
    const enabled = Boolean(cfg?.nuvens);
    cloudRoot.visible = enabled;
    if (!enabled) return;

    const count = THREE.MathUtils.clamp(Math.round(cfg?.quantidadeNuvens ?? 4), 1, MAX_CLOUDS);
    const scaleMult = THREE.MathUtils.clamp(Number(cfg?.escalaNuvens) || 1.0, 0.4, 2.5);
    const heightMult = THREE.MathUtils.clamp(Number(cfg?.alturaNuvens) || 1.0, 0.4, 2.2);

    const bounds = resolveBounds();
    const box = bounds?.box;
    const center = bounds?.center;
    const radius = bounds?.radius || 6;

    const hasBox = Boolean(box && !box.isEmpty());
    const boxSpanX = hasBox ? Math.max(box.max.x - box.min.x, 5.5) : 10;
    const boxSpanZ = hasBox ? Math.max(box.max.z - box.min.z, 5.5) : 10;
    // Wider sky envelope so clouds spread gracefully without crowding or overlapping
    const driftSpanX = boxSpanX * 1.62;
    const driftSpanZ = boxSpanZ * 1.18;
    const topY = hasBox ? box.max.y : 3.2;
    // Elevated comfortably above tree crowns at alturaNuvens = 1.00x
    const baseAltitude = topY + Math.max(radius * 0.62, 2.75) * heightMult;
    const cx = center ? center.x : 0;
    const cz = center ? center.z : 0;

    // Atmosphere-synchronized volumetric cotton palette (crisp day, golden sunset, cool lunar night, matte clay)
    if (clayMode) {
      _cCloudWorkTop.copy(_cCloudClayTop);
      _cCloudWorkBot.copy(_cCloudClayBot);
      _cCloudWorkRim.copy(_cCloudClayRim);
    } else {
      _cCloudWorkTop
        .copy(_cCloudDayTop)
        .lerp(_cCloudGoldTop, goldenFactor * 0.85)
        .lerp(_cCloudNightTop, nightFactor);
      _cCloudWorkBot
        .copy(_cCloudDayBot)
        .lerp(_cCloudGoldBot, goldenFactor * 0.82)
        .lerp(_cCloudNightBot, nightFactor);
      _cCloudWorkRim
        .copy(_cCloudDayRim)
        .lerp(_cCloudGoldRim, goldenFactor * 0.94)
        .lerp(_cCloudNightRim, nightFactor);
    }

    const sunDir = sharedAnimUniforms.uSunDir.value;
    const driftSpeed = 0.010 + windStrength * 0.020;
    const dayShadowStrength = clayMode ? 0.020 : THREE.MathUtils.lerp(0.052, 0.0, Math.min(1, nightFactor * 1.3));
    const currentFog = typeof getFog === 'function' ? getFog() : null;
    const fogCol = currentFog?.color || null;
    const fogDens = currentFog?.density ?? 0.008;

    for (let i = 0; i < clouds.length; i += 1) {
      const cl = clouds[i];
      if (i >= count) {
        cl.group.visible = false;
        cl.shadowMesh.visible = false;
        continue;
      }

      if (dt > 0) {
        cl.u = (cl.u + dt * driftSpeed * cl.speedFactor) % 1;
      }

      // Smooth fade-in and fade-out at lateral maquete Box3 boundaries
      const fadeIn = THREE.MathUtils.smoothstep(cl.u, 0.0, 0.15);
      const fadeOut = 1.0 - THREE.MathUtils.smoothstep(cl.u, 0.85, 1.0);
      const edgeFade = THREE.MathUtils.clamp(fadeIn * fadeOut, 0, 1);

      const wx = cx + (cl.u - 0.5) * driftSpanX;
      const wz = cz + cl.zNorm * driftSpanZ + Math.sin(cl.u * Math.PI * 2 + cl.bobPhase) * 0.20;
      const bobY = Math.sin(elapsedSec * 0.40 + cl.bobPhase) * 0.055;
      const wy = baseAltitude + cl.altOffset * Math.max(0.75, radius * 0.24) * Math.max(0.65, heightMult * 0.78) + bobY;

      cl.group.position.set(wx, wy, wz);
      cl.group.rotation.y = cl.yaw;
      const edgeScale = THREE.MathUtils.lerp(0.86, 1.0, edgeFade);
      const finalScale = cl.baseScale * scaleMult * edgeScale;
      cl.group.scale.set(
        finalScale * cl.stretchX,
        finalScale * cl.stretchY,
        finalScale * cl.stretchZ
      );
      cl.group.visible = edgeFade > 0.01;

      // Sync inverse world matrix for exact local-space raymarching (handles non-uniform scale & rotation)
      cl.group.updateMatrixWorld(true);
      _invCloudMatrix.copy(cl.mesh.matrixWorld).invert();

      const u = cl.material.uniforms;
      u.uInvModelMatrix.value.copy(_invCloudMatrix);
      u.uTopColor.value.copy(_cCloudWorkTop);
      u.uShadowColor.value.copy(_cCloudWorkBot);
      u.uRimColor.value.copy(_cCloudWorkRim);
      u.uOpacity.value = edgeFade;
      if (fogCol) u.uFogColor.value.copy(fogCol);
      u.uFogDensity.value = fogDens;

      // Subtle diffused ground shadow projected cleanly below the maquete plane
      const shadowAlpha = dayShadowStrength * edgeFade;
      cl.shadowMesh.visible = cl.group.visible && shadowAlpha > 0.004;
      if (cl.shadowMesh.visible) {
        const sunInvY = 1 / Math.max(sunDir.y, 0.35);
        const shiftX = -sunDir.x * wy * Math.min(sunInvY, 1.4) * 0.35;
        const shiftZ = -sunDir.z * wy * Math.min(sunInvY, 1.4) * 0.35;
        cl.shadowMesh.position.set(wx + shiftX, -0.001, wz + shiftZ);
        cl.shadowMesh.scale.set(finalScale * cl.stretchX * 2.05, finalScale * cl.stretchZ * 1.75, 1);
        cl.shadowMat.opacity = shadowAlpha;
      }
    }
  }

  function dispose() {
    if (isDisposed) return;
    isDisposed = true;
    for (const cl of clouds) {
      cl.material.dispose();
      cl.shadowMat.dispose();
    }
    cloudBoxGeo.dispose();
    shadowGeo.dispose();
    shadowTexture.dispose();
    if (cloudRoot.parent) {
      cloudRoot.parent.remove(cloudRoot);
    }
    clouds.length = 0;
  }

  return {
    group: cloudRoot,
    maxCount: MAX_CLOUDS,
    update,
    dispose,
  };
}
