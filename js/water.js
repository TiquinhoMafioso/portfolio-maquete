import * as THREE from 'three';

// ============================================================================
// Architectural Crystal Water System (MAT_AGUA + Cut Cross-Section + Ripples + Splash)
// ============================================================================

export const MAX_WATER_RIPPLES = 8;
export const WATER_RIPPLE_DURATION = 2.8;
const BANK_DIST_MAX_WORLD = 0.65;

function distSqPointToSeg2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = (wx * vx + wz * vz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const dx = px - (ax + t * vx);
  const dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
}

// Extract exact symmetrical non-cut shoreline segments from all MAT_AGUA meshes
// and rasterize a crisp 192x192 distance field DataTexture (works even on 2-triangle SketchUp water quads)
export function buildWaterBankField(waterMeshes, siteBox, disposableTextures = null) {
  const emptyResult = {
    hasBanks: false,
    bankSegments: [],
    bounds: new THREE.Vector4(-5, -5, 10, 10),
    maxDist: BANK_DIST_MAX_WORLD,
    bankDistTexture: null,
    sampleBankDistAt: () => BANK_DIST_MAX_WORLD,
  };

  if (!waterMeshes || waterMeshes.length === 0) return emptyResult;

  const siteSize = siteBox && !siteBox.isEmpty() ? siteBox.getSize(new THREE.Vector3()) : new THREE.Vector3(10, 4, 10);
  const cutEps = Math.max(0.06, Math.max(siteSize.x, siteSize.z) * 0.008);

  const bankSegments = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fNorm = new THREE.Vector3();

  const isOnOuterCut = (wx, wz) => {
    if (!siteBox || siteBox.isEmpty()) return false;
    return (
      wx <= siteBox.min.x + cutEps ||
      wx >= siteBox.max.x - cutEps ||
      wz <= siteBox.min.z + cutEps ||
      wz >= siteBox.max.z - cutEps
    );
  };

  for (const mesh of waterMeshes) {
    const geom = mesh?.geometry;
    const pos = geom?.attributes?.position;
    if (!pos || pos.count < 3) continue;

    mesh.updateMatrixWorld(true);
    const idx = geom.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

    // Count undirected horizontal triangle edges (quantized 5mm spatial keys handle unwelded SketchUp faces)
    const edgeMap = new Map();
    const keyOf = (v) => `${Math.round(v.x * 200)},${Math.round(v.y * 200)},${Math.round(v.z * 200)}`;
    const addEdge = (p0, p1) => {
      const k0 = keyOf(p0);
      const k1 = keyOf(p1);
      if (k0 === k1) return;
      const eKey = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
      const rec = edgeMap.get(eKey);
      if (rec) {
        rec.count += 1;
      } else {
        edgeMap.set(eKey, {
          count: 1,
          ax: p0.x,
          ay: p0.y,
          az: p0.z,
          bx: p1.x,
          by: p1.y,
          bz: p1.z,
        });
      }
    };

    for (let t = 0; t < triCount; t += 1) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      fNorm.crossVectors(e1, e2);
      const area2 = fNorm.length();
      if (area2 < 1e-7) continue;
      fNorm.divideScalar(area2);

      // Only horizontal / gently sloped top water faces define shorelines (skip vertical cut walls)
      if (Math.abs(fNorm.y) < 0.42) continue;

      if (vA.x < minX) minX = vA.x;
      if (vA.x > maxX) maxX = vA.x;
      if (vA.z < minZ) minZ = vA.z;
      if (vA.z > maxZ) maxZ = vA.z;
      if (vB.x < minX) minX = vB.x;
      if (vB.x > maxX) maxX = vB.x;
      if (vB.z < minZ) minZ = vB.z;
      if (vB.z > maxZ) maxZ = vB.z;
      if (vC.x < minX) minX = vC.x;
      if (vC.x > maxX) maxX = vC.x;
      if (vC.z < minZ) minZ = vC.z;
      if (vC.z > maxZ) maxZ = vC.z;

      addEdge(vA, vB);
      addEdge(vB, vC);
      addEdge(vC, vA);
    }

    for (const rec of edgeMap.values()) {
      if (rec.count !== 1) continue;
      // Exclude edges lying on the outer diorama plinth cut perimeter
      if (isOnOuterCut(rec.ax, rec.az) && isOnOuterCut(rec.bx, rec.bz)) continue;
      const segLen = Math.hypot(rec.bx - rec.ax, rec.bz - rec.az);
      if (segLen < 0.015) continue;
      bankSegments.push({
        ax: rec.ax,
        ay: rec.ay,
        az: rec.az,
        bx: rec.bx,
        by: rec.by,
        bz: rec.bz,
        len: segLen,
      });
    }
  }

  if (bankSegments.length === 0 || !Number.isFinite(minX)) {
    return emptyResult;
  }

  // Pad water bounds outward by BANK_DIST_MAX_WORLD so terrain & grass outside both margins also read exact distance
  const pad = BANK_DIST_MAX_WORLD + 0.15;
  const bMinX = minX - pad;
  const bMinZ = minZ - pad;
  const spanX = Math.max(maxX - minX + pad * 2, 0.5);
  const spanZ = Math.max(maxZ - minZ + pad * 2, 0.5);

  const gridSize = 192;
  const distField = new Float32Array(gridSize * gridSize);
  const data = new Uint8Array(gridSize * gridSize * 4);

  // Coarse spatial acceleration grid (16x16) so rasterization stays < 6ms even with hundreds of segments
  const binRes = 16;
  const bins = Array.from({ length: binRes * binRes }, () => []);
  const padBin = BANK_DIST_MAX_WORLD + 0.1;
  for (let s = 0; s < bankSegments.length; s += 1) {
    const seg = bankSegments[s];
    const sx0 = Math.min(seg.ax, seg.bx) - padBin;
    const sx1 = Math.max(seg.ax, seg.bx) + padBin;
    const sz0 = Math.min(seg.az, seg.bz) - padBin;
    const sz1 = Math.max(seg.az, seg.bz) + padBin;
    const bx0 = THREE.MathUtils.clamp(Math.floor(((sx0 - bMinX) / spanX) * binRes), 0, binRes - 1);
    const bx1 = THREE.MathUtils.clamp(Math.floor(((sx1 - bMinX) / spanX) * binRes), 0, binRes - 1);
    const bz0 = THREE.MathUtils.clamp(Math.floor(((sz0 - bMinZ) / spanZ) * binRes), 0, binRes - 1);
    const bz1 = THREE.MathUtils.clamp(Math.floor(((sz1 - bMinZ) / spanZ) * binRes), 0, binRes - 1);
    for (let bz = bz0; bz <= bz1; bz += 1) {
      for (let bx = bx0; bx <= bx1; bx += 1) {
        bins[bz * binRes + bx].push(seg);
      }
    }
  }

  const maxDistSq = BANK_DIST_MAX_WORLD * BANK_DIST_MAX_WORLD;
  for (let gz = 0; gz < gridSize; gz += 1) {
    const wz = bMinZ + ((gz + 0.5) / gridSize) * spanZ;
    const bz = THREE.MathUtils.clamp(Math.floor(((wz - bMinZ) / spanZ) * binRes), 0, binRes - 1);
    for (let gx = 0; gx < gridSize; gx += 1) {
      const wx = bMinX + ((gx + 0.5) / gridSize) * spanX;
      const bx = THREE.MathUtils.clamp(Math.floor(((wx - bMinX) / spanX) * binRes), 0, binRes - 1);
      const cellSegs = bins[bz * binRes + bx];

      let bestSq = maxDistSq;
      for (let k = 0; k < cellSegs.length; k += 1) {
        const seg = cellSegs[k];
        const dSq = distSqPointToSeg2D(wx, wz, seg.ax, seg.az, seg.bx, seg.bz);
        if (dSq < bestSq) bestSq = dSq;
      }

      const d = Math.sqrt(bestSq);
      const idxCell = gz * gridSize + gx;
      distField[idxCell] = d;
      const enc = Math.round(THREE.MathUtils.clamp(d / BANK_DIST_MAX_WORLD, 0, 1) * 255);
      data[idxCell * 4] = enc;
      data[idxCell * 4 + 1] = enc;
      data[idxCell * 4 + 2] = enc;
      data[idxCell * 4 + 3] = 255;
    }
  }

  const bankDistTexture = new THREE.DataTexture(data, gridSize, gridSize, THREE.RGBAFormat);
  bankDistTexture.minFilter = THREE.LinearFilter;
  bankDistTexture.magFilter = THREE.LinearFilter;
  bankDistTexture.wrapS = THREE.ClampToEdgeWrapping;
  bankDistTexture.wrapT = THREE.ClampToEdgeWrapping;
  bankDistTexture.needsUpdate = true;

  if (Array.isArray(disposableTextures)) {
    disposableTextures.push(bankDistTexture);
  }

  function sampleBankDistAt(wx, wz) {
    const u = (wx - bMinX) / spanX;
    const v = (wz - bMinZ) / spanZ;
    if (u < 0 || u > 1 || v < 0 || v > 1) return BANK_DIST_MAX_WORLD;
    const fx = THREE.MathUtils.clamp(u * (gridSize - 1), 0, gridSize - 1.001);
    const fz = THREE.MathUtils.clamp(v * (gridSize - 1), 0, gridSize - 1.001);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(x0 + 1, gridSize - 1);
    const z1 = Math.min(z0 + 1, gridSize - 1);
    const tx = fx - x0;
    const tz = fz - z0;
    const v00 = distField[z0 * gridSize + x0];
    const v10 = distField[z0 * gridSize + x1];
    const v01 = distField[z1 * gridSize + x0];
    const v11 = distField[z1 * gridSize + x1];
    return (v00 * (1 - tx) + v10 * tx) * (1 - tz) + (v01 * (1 - tx) + v11 * tx) * tz;
  }

  return {
    hasBanks: true,
    bankSegments,
    bounds: new THREE.Vector4(bMinX, bMinZ, spanX, spanZ),
    maxDist: BANK_DIST_MAX_WORLD,
    bankDistTexture,
    sampleBankDistAt,
  };
}

const GLSL_WATER_HELPERS = `
  float waterHash21( vec2 p ) {
    p = fract( p * vec2( 123.34, 456.21 ) );
    p += dot( p, p + 45.32 );
    return fract( p.x * p.y );
  }

  vec2 waterHash22( vec2 p ) {
    p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
    return fract( sin( p ) * 43758.5453123 );
  }

  float waterNoise2D( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    vec2 u = f * f * ( 3.0 - 2.0 * f );
    float a = waterHash21( i );
    float b = waterHash21( i + vec2( 1.0, 0.0 ) );
    float c = waterHash21( i + vec2( 0.0, 1.0 ) );
    float d = waterHash21( i + vec2( 1.0, 1.0 ) );
    return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
  }

  float waterFbm2D( vec2 p ) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2( 0.8, 0.6, -0.6, 0.8 );
    for ( int i = 0; i < 4; i ++ ) {
      v += a * waterNoise2D( p );
      p = rot * p * 2.04 + vec2( 17.1, 31.7 );
      a *= 0.5;
    }
    return v;
  }

  vec2 waterRot2( vec2 v, float c, float s ) {
    return vec2( v.x * c - v.y * s, v.x * s + v.y * c );
  }

  // Smooth animated organic Voronoi caustic web (luminous interconnected filaments, zero grid)
  float waterVoronoiCaustic( vec2 p, float t ) {
    vec2 n = floor( p );
    vec2 f = fract( p );
    float md1 = 8.0;
    float md2 = 8.0;
    for ( int j = -1; j <= 1; j ++ ) {
      for ( int i = -1; i <= 1; i ++ ) {
        vec2 g = vec2( float( i ), float( j ) );
        vec2 o = waterHash22( n + g );
        o = 0.5 + 0.42 * sin( t + 6.2831 * o );
        vec2 r = g + o - f;
        float d = dot( r, r );
        if ( d < md1 ) {
          md2 = md1;
          md1 = d;
        } else if ( d < md2 ) {
          md2 = d;
        }
      }
    }
    float edge = sqrt( md2 ) - sqrt( md1 );
    return exp( -7.4 * edge );
  }

  // Delicate suspended micro-bubbles / particles floating slowly inside the vertical water cut
  float waterCutMicroBubbles( vec2 uv, float t, float scale, float seedShift ) {
    vec2 p = uv * scale + vec2( seedShift, -t * 0.42 );
    vec2 cell = floor( p );
    vec2 f = fract( p );
    float h = waterHash21( cell + seedShift * 3.1 );
    if ( h < 0.76 ) return 0.0;
    vec2 h2 = waterHash22( cell + vec2( seedShift, 4.7 ) );
    vec2 center = vec2(
      0.24 + 0.52 * h2.x + sin( t * ( 0.8 + h * 0.9 ) + h2.y * 6.2831 ) * 0.09,
      0.22 + 0.56 * h2.y
    );
    float d = length( f - center );
    float radius = mix( 0.045, 0.095, fract( h * 17.3 ) );
    float dotMask = smoothstep( radius, radius * 0.18, d );
    float twinkle = 0.65 + 0.35 * sin( t * 2.1 + h * 19.0 );
    return dotMask * twinkle;
  }

  vec3 applyWaterDerivBump( vec3 viewPos, vec3 viewNorm, float h, float bumpAmt ) {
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

function createWaterNormalTexture(registerSharedTexture) {
  const size = 256;
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / size) * Math.PI * 2;
      const h =
        Math.sin(nx * 2 + ny * 1) * 0.34 +
        Math.cos(nx * 3 - ny * 2) * 0.26 +
        Math.sin(nx * 5 + ny * 4) * 0.18 +
        Math.cos(nx * 7 - ny * 6) * 0.12 +
        Math.sin(nx * 11 + ny * 9) * 0.06;
      heightField[y * size + x] = h;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const strength = 2.6;

  for (let y = 0; y < size; y += 1) {
    const yPrev = (y - 1 + size) % size;
    const yNext = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xPrev = (x - 1 + size) % size;
      const xNext = (x + 1) % size;

      const dx = (heightField[y * size + xNext] - heightField[y * size + xPrev]) * strength;
      const dy = (heightField[yNext * size + x] - heightField[yPrev * size + x]) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const rawTex = new THREE.CanvasTexture(canvas);
  const tex = registerSharedTexture ? registerSharedTexture(rawTex) : rawTex;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  return tex;
}

function createDropletTexture(registerSharedTexture) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.45,
    size * 0.42,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.46
  );
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  grad.addColorStop(0.5, 'rgba(240, 247, 252, 0.72)');
  grad.addColorStop(1, 'rgba(230, 242, 250, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const rawTex = new THREE.CanvasTexture(canvas);
  const tex = registerSharedTexture ? registerSharedTexture(rawTex) : rawTex;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Mark outer plinth cut-border vertices on MAT_AGUA + exact per-column cut top/height
// so waves stay locked on outer edges and the meniscus line hugs the vertical cross-section precisely
export function annotateWaterCutBorderAttribute(mesh, siteBox) {
  if (!mesh?.geometry || !mesh.geometry.attributes?.position) return;

  const geom = mesh.geometry.clone();
  mesh.updateMatrixWorld(true);
  const pos = geom.attributes.position;
  const cutBorder = new Float32Array(pos.count);
  const cutMetrics = new Float32Array(pos.count * 2); // x: depthFromTop, y: columnHeight
  const wp = new THREE.Vector3();

  const siteSize = siteBox && !siteBox.isEmpty() ? siteBox.getSize(new THREE.Vector3()) : new THREE.Vector3(10, 4, 10);
  const eps = Math.max(0.06, Math.max(siteSize.x, siteSize.z) * 0.008);

  // Pass 1: Compute world positions, border flags & per-XZ-column min/max Y for exact meniscus alignment
  const worldY = new Float32Array(pos.count);
  const colKeys = new Array(pos.count);
  const colBounds = new Map();

  for (let i = 0; i < pos.count; i += 1) {
    wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    worldY[i] = wp.y;

    const onOuterEdge =
      wp.x <= siteBox.min.x + eps ||
      wp.x >= siteBox.max.x - eps ||
      wp.z <= siteBox.min.z + eps ||
      wp.z >= siteBox.max.z - eps;
    cutBorder[i] = onOuterEdge ? 1.0 : 0.0;

    // Quantize XZ column (~4cm cells) so top & bottom vertices of each vertical cut slice pair accurately
    const key = `${Math.round(wp.x * 24)},${Math.round(wp.z * 24)}`;
    colKeys[i] = key;
    let b = colBounds.get(key);
    if (!b) {
      b = { minY: wp.y, maxY: wp.y };
      colBounds.set(key, b);
    } else {
      if (wp.y < b.minY) b.minY = wp.y;
      if (wp.y > b.maxY) b.maxY = wp.y;
    }
  }

  for (let i = 0; i < pos.count; i += 1) {
    const b = colBounds.get(colKeys[i]);
    const colH = b ? Math.max(b.maxY - b.minY, 0.08) : 0.25;
    const depthFromTop = b ? Math.max(0, b.maxY - worldY[i]) : 0.0;
    cutMetrics[i * 2] = depthFromTop;
    cutMetrics[i * 2 + 1] = colH;
  }

  geom.setAttribute('aCutBorder', new THREE.BufferAttribute(cutBorder, 1));
  geom.setAttribute('aCutMetrics', new THREE.BufferAttribute(cutMetrics, 2));
  mesh.geometry.dispose();
  mesh.geometry = geom;
}

function createClayWaterMaterial(sharedAnimUniforms, registerSharedMaterial) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5df,
    roughness: 0.16,
    metalness: 0.0,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  if (registerSharedMaterial) {
    registerSharedMaterial(mat);
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedAnimUniforms.uTime;
    shader.uniforms.uRipples = sharedAnimUniforms.uRipples;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCutBorder;
        uniform float uTime;
        uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
        varying vec3 vClayWaterWorldPos;
        varying float vClayWaterCutBorder;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wClayW = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wClayW = instanceMatrix * wClayW;
        #endif
        wClayW = modelMatrix * wClayW;
        vec3 wNormCW = normalize( mat3( modelMatrix ) * objectNormal );
        float intCW = 1.0 - clamp( aCutBorder, 0.0, 1.0 );
        float horCW = smoothstep( 0.4, 0.8, abs( wNormCW.y ) );
        float ripLiftCW = 0.0;
        for ( int i = 0; i < ${MAX_WATER_RIPPLES}; i ++ ) {
          float age = uTime - uRipples[i].w;
          if ( age > 0.0 && age < 2.85 && abs( wClayW.y - uRipples[i].y ) < 0.38 ) {
            float d = length( wClayW.xz - uRipples[i].xz );
            float front = age * 0.72;
            float env = exp( -pow( ( d - front ) * 3.5, 2.0 ) ) * exp( -d * 1.05 ) * exp( -age * 1.1 );
            ripLiftCW += sin( ( d - front ) * 32.0 ) * env * 0.015;
          }
        }
        wClayW.y += ripLiftCW * horCW * intCW;
        vClayWaterWorldPos = wClayW.xyz;
        vClayWaterCutBorder = clamp( aCutBorder, 0.0, 1.0 );
        vec4 mvPosition = viewMatrix * wClayW;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
        varying vec3 vClayWaterWorldPos;
        varying float vClayWaterCutBorder;
        vec3 applyClayRippleBump( vec3 viewPos, vec3 viewNorm, float h, float bumpAmt ) {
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
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float clayIntF = 1.0 - smoothstep( 0.35, 0.75, vClayWaterCutBorder );
        float clayRipH = 0.0;
        float clayRipFoam = 0.0;
        for ( int i = 0; i < ${MAX_WATER_RIPPLES}; i ++ ) {
          float age = uTime - uRipples[i].w;
          if ( age > 0.0 && age < 2.85 && abs( vClayWaterWorldPos.y - uRipples[i].y ) < 0.38 ) {
            float d = length( vClayWaterWorldPos.xz - uRipples[i].xz );
            float front = age * 0.72;
            float behind = smoothstep( front + 0.14, front - 0.04, d );
            float env = exp( -abs( d - front ) * 3.1 ) * exp( -d * 0.95 ) * exp( -age * 1.05 ) * behind;
            clayRipH += sin( ( d - front ) * 36.0 ) * env;
            float cFlash = exp( -d * d * 78.0 ) * ( 1.0 - smoothstep( 0.0, 0.5, age ) );
            float rRing = exp( -pow( ( d - front * 0.8 ) * 15.0, 2.0 ) ) * ( 1.0 - smoothstep( 0.15, 1.6, age ) );
            clayRipFoam = max( clayRipFoam, max( cFlash * 0.85, rRing * 0.55 ) );
          }
        }
        clayRipFoam *= clayIntF;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.97, 0.97, 0.96 ), clayRipFoam * 0.82 );
        diffuseColor.a = mix( diffuseColor.a, 0.84, clayRipFoam );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = applyClayRippleBump( -vViewPosition, normal, clayRipH, 0.15 * clayIntF );`
      );
  };
  mat.customProgramCacheKey = () => 'clay-water-ripples-v2';
  return mat;
}

export function createWaterSystem({
  sharedAnimUniforms,
  emptyHydrologyTexture,
  registerSharedTexture,
  registerSharedMaterial,
  domElement,
  getCamera,
  getWaterMeshes,
  getHostGroup,
  isInteractiveEnabled,
  isClayMode,
  onWaterImpact,
}) {
  const waterNormalTexture = createWaterNormalTexture(registerSharedTexture);
  const waterDropletTexture = createDropletTexture(registerSharedTexture);
  const whiteWaterMaterial = createClayWaterMaterial(sharedAnimUniforms, registerSharedMaterial);
  const emptyBankDistTexture = (() => {
    const raw = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    raw.needsUpdate = true;
    return registerSharedTexture ? registerSharedTexture(raw) : raw;
  })();

  // Crystal-clear architectural water shader + seamless opaque wet-earth bank fusion + dedicated diorama cut section:
  // - Symmetric shoreline distance (uBankDistMap) warped strongly by multi-octave world FBM turns straight SketchUp
  //   edges into sinuous wet riverbank earth (#6d5841-#564431, alpha=1.0) so studio gray NEVER leaks at the seam
  // - Ultra-thin discontinuous foam/glint filament (<= 0.35 opacity) strictly along the organic water-earth curve
  // - Shallow crystal turquoise (#387f89) blended with warm submerged bed -> rich petrol-blue channel (#1d6876/#144f5e)
  // - Vivid 2-scale Voronoi caustics smoothly attenuated before the curved wet-earth shoreline
  // - Dedicated vertical cut section: glowing meniscus (#d8f6f8), animated diagonal Sun god rays & micro-bubbles
  function createWaterMaterial(hydro, bankData = null) {
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.10,
      metalness: 0.01,
      reflectivity: 0.84,
      clearcoat: 0.52,
      clearcoatRoughness: 0.10,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 0.76,
    });

    const shallowCol = new THREE.Color(0x387f89);
    const midCol = new THREE.Color(0x1d6876);
    const deepCol = new THREE.Color(0x144f5e);
    const wetSoilLightCol = new THREE.Color(0x6d5841);
    const wetSoilDarkCol = new THREE.Color(0x564431);
    const cutTopColDay = new THREE.Color(0x52c2ca);
    const cutMidColDay = new THREE.Color(0x1c7d8a);
    const cutBotColDay = new THREE.Color(0x0f4756);
    const meniscusCol = new THREE.Color(0xd8f6f8);
    const bankFoamCol = new THREE.Color(0xeef9fa);
    const hasBanks = Boolean(bankData?.hasBanks && bankData.bankDistTexture);

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = sharedAnimUniforms.uTime;
      shader.uniforms.uWindStrength = sharedAnimUniforms.uWindStrength;
      shader.uniforms.uSunDir = sharedAnimUniforms.uSunDir;
      shader.uniforms.uSunWarmth = sharedAnimUniforms.uSunWarmth;
      shader.uniforms.uSunColor = sharedAnimUniforms.uSunColor;
      shader.uniforms.uSkyReflectColor = sharedAnimUniforms.uSkyReflectColor;
      shader.uniforms.uGoldenFactor = sharedAnimUniforms.uGoldenFactor;
      shader.uniforms.uNightFactor = sharedAnimUniforms.uNightFactor;
      shader.uniforms.uWaterInteractive = sharedAnimUniforms.uWaterInteractive;
      shader.uniforms.uRipples = sharedAnimUniforms.uRipples;
      shader.uniforms.uWaterNormalMap = { value: waterNormalTexture };
      shader.uniforms.uWaterEnvMap = { value: hydro ? hydro.waterEnvTexture : emptyHydrologyTexture };
      shader.uniforms.uWaterLevelMap = { value: hydro ? hydro.waterLevelTexture : emptyHydrologyTexture };
      shader.uniforms.uBankDistMap = { value: hasBanks ? bankData.bankDistTexture : emptyBankDistTexture };
      shader.uniforms.uBankBounds = { value: hasBanks ? bankData.bounds : new THREE.Vector4(-5, -5, 10, 10) };
      shader.uniforms.uBankMaxDist = { value: hasBanks ? bankData.maxDist : BANK_DIST_MAX_WORLD };
      shader.uniforms.uHasBankField = { value: hasBanks ? 1.0 : 0.0 };
      shader.uniforms.uSiteBounds = { value: hydro ? hydro.bounds : new THREE.Vector4(-5, -5, 10, 10) };
      shader.uniforms.uSiteMinY = { value: hydro ? hydro.minY : 0 };
      shader.uniforms.uSiteSpanY = { value: hydro ? hydro.spanY : 10 };
      shader.uniforms.uWaterMaxY = { value: hydro && Number.isFinite(hydro.waterMaxY) ? hydro.waterMaxY : 0.2 };
      shader.uniforms.uFlowDir = { value: hydro ? hydro.flowDir.clone() : new THREE.Vector2(0.72, 0.69) };
      shader.uniforms.uShallowColor = { value: shallowCol };
      shader.uniforms.uMidColor = { value: midCol };
      shader.uniforms.uDeepColor = { value: deepCol };
      shader.uniforms.uWetSoilLight = { value: wetSoilLightCol };
      shader.uniforms.uWetSoilDark = { value: wetSoilDarkCol };
      shader.uniforms.uCutTopColor = { value: cutTopColDay };
      shader.uniforms.uCutMidColor = { value: cutMidColDay };
      shader.uniforms.uCutBotColor = { value: cutBotColDay };
      shader.uniforms.uMeniscusColor = { value: meniscusCol };
      shader.uniforms.uBankFoamColor = { value: bankFoamCol };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aCutBorder;
          attribute vec2 aCutMetrics;
          uniform float uTime;
          uniform float uWindStrength;
          uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
          uniform vec2 uFlowDir;
          varying vec3 vWaterWorldPos;
          varying vec3 vWaterWorldNormal;
          varying float vWaterCutBorder;
          varying vec2 vWaterCutMetrics;`
        )
        .replace(
          '#include <project_vertex>',
          `vec4 worldPosWater = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            worldPosWater = instanceMatrix * worldPosWater;
          #endif
          worldPosWater = modelMatrix * worldPosWater;
          vec3 wNorm = normalize( mat3( modelMatrix ) * objectNormal );
          float interiorMask = 1.0 - clamp( aCutBorder, 0.0, 1.0 );
          float horizMask = smoothstep( 0.35, 0.8, abs( wNorm.y ) );
          float fallMask = ( 1.0 - smoothstep( 0.28, 0.72, abs( wNorm.y ) ) ) * interiorMask;
          float speed = 1.05 + uWindStrength * 0.65;

          // 3 non-aligned organic wave directions (0°, +32°, -24°) with irrational frequencies (zero stripes)
          vec2 fDir0 = normalize( uFlowDir );
          vec2 fDir1 = vec2( fDir0.x * 0.8480 - fDir0.y * 0.5299, fDir0.x * 0.5299 + fDir0.y * 0.8480 );
          vec2 fDir2 = vec2( fDir0.x * 0.9135 + fDir0.y * 0.4067, -fDir0.x * 0.4067 + fDir0.y * 0.9135 );
          float w0 = sin( dot( worldPosWater.xz, fDir0 ) * 4.3 - uTime * 1.85 * speed );
          float w1 = sin( dot( worldPosWater.xz, fDir1 ) * 6.7 - uTime * 1.42 * speed + 1.3 );
          float w2 = cos( dot( worldPosWater.xz, fDir2 ) * 9.1 - uTime * 2.28 * speed - 0.8 );
          float waveY = ( w0 * 0.44 + w1 * 0.34 + w2 * 0.22 ) * 0.0058 * ( 0.50 + uWindStrength * 0.48 );

          // Interactive concentric stone-drop physical lift (up to 8 simultaneous impacts, ~2.8s decay)
          float impactLift = 0.0;
          for ( int i = 0; i < ${MAX_WATER_RIPPLES}; i ++ ) {
            float age = uTime - uRipples[i].w;
            if ( age > 0.0 && age < 2.85 && abs( worldPosWater.y - uRipples[i].y ) < 0.38 ) {
              float d = length( worldPosWater.xz - uRipples[i].xz );
              float front = age * 0.72;
              float ringEnv = exp( -pow( ( d - front ) * 3.5, 2.0 ) ) * exp( -d * 1.05 ) * exp( -age * 1.1 );
              impactLift += sin( ( d - front ) * 32.0 ) * ringEnv * 0.015;
            }
          }
          worldPosWater.y += ( waveY + impactLift ) * horizMask * interiorMask;

          float crossCoord = dot( worldPosWater.xz, vec2( -fDir0.y, fDir0.x ) );
          float cascadePulse = sin( worldPosWater.y * 14.0 + uTime * 6.5 * speed + crossCoord * 5.0 ) * 0.0045;
          worldPosWater.xz += wNorm.xz * cascadePulse * fallMask;

          vWaterWorldPos = worldPosWater.xyz;
          vWaterWorldNormal = wNorm;
          vWaterCutBorder = clamp( aCutBorder, 0.0, 1.0 );
          vWaterCutMetrics = aCutMetrics;

          vec4 mvPosition = viewMatrix * worldPosWater;
          gl_Position = projectionMatrix * mvPosition;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          ${GLSL_WATER_HELPERS}
          uniform float uTime;
          uniform float uWindStrength;
          uniform vec3 uSunDir;
          uniform float uSunWarmth;
          uniform vec3 uSunColor;
          uniform vec3 uSkyReflectColor;
          uniform float uGoldenFactor;
          uniform float uNightFactor;
          uniform float uWaterInteractive;
          uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
          uniform sampler2D uWaterNormalMap;
          uniform sampler2D uWaterEnvMap;
          uniform sampler2D uWaterLevelMap;
          uniform sampler2D uBankDistMap;
          uniform vec4 uBankBounds;
          uniform float uBankMaxDist;
          uniform float uHasBankField;
          uniform vec4 uSiteBounds;
          uniform float uSiteMinY;
          uniform float uSiteSpanY;
          uniform float uWaterMaxY;
          uniform vec2 uFlowDir;
          uniform vec3 uShallowColor;
          uniform vec3 uMidColor;
          uniform vec3 uDeepColor;
          uniform vec3 uWetSoilLight;
          uniform vec3 uWetSoilDark;
          uniform vec3 uCutTopColor;
          uniform vec3 uCutMidColor;
          uniform vec3 uCutBotColor;
          uniform vec3 uMeniscusColor;
          uniform vec3 uBankFoamColor;
          varying vec3 vWaterWorldPos;
          varying vec3 vWaterWorldNormal;
          varying float vWaterCutBorder;
          varying vec2 vWaterCutMetrics;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 wNormF = normalize( vWaterWorldNormal );
          float interiorF = 1.0 - smoothstep( 0.35, 0.72, vWaterCutBorder );
          // Detect vertical diorama cut cross-section walls (abs(vWorldNormal.y) < 0.35 on cut perimeter)
          float isVertFace = 1.0 - smoothstep( 0.24, 0.38, abs( wNormF.y ) );
          float cutSideMask = isVertFace * smoothstep( 0.28, 0.65, vWaterCutBorder );
          float slopeF = 1.0 - clamp( abs( wNormF.y ), 0.0, 1.0 );
          float waterfallMask = smoothstep( 0.24, 0.62, slopeF ) * interiorF * ( 1.0 - cutSideMask );
          float flowSpeed = 0.19 + uWindStrength * 0.13;

          // 3 non-aligned rotated wave/normal layers (0°, +32°, -24°) at irrational scales & distinct drift speeds
          vec2 fDir = normalize( uFlowDir );
          vec2 fPerp = vec2( -fDir.y, fDir.x );
          vec2 baseFlowUV = vec2( dot( vWaterWorldPos.xz, fPerp ), dot( vWaterWorldPos.xz, fDir ) );

          float wWarpA = waterFbm2D( vWaterWorldPos.xz * 0.55 - fDir * uTime * flowSpeed * 0.28 );
          float wWarpB = waterFbm2D( vWaterWorldPos.xz * 1.18 + vec2( 9.2, -4.7 ) - fDir * uTime * flowSpeed * 0.42 );
          vec2 warpOffset = vec2( wWarpA - 0.5, wWarpB - 0.5 ) * 0.22;

          // Layer 1 (0°, broad swells)
          vec2 uvL1 = ( baseFlowUV + warpOffset ) * 0.38 + vec2( 0.0, -uTime * flowSpeed * 0.76 );
          vec3 nm1 = texture2D( uWaterNormalMap, uvL1 ).rgb * 2.0 - 1.0;

          // Layer 2 (+32°: cos=0.8480, sin=0.5299, medium organic ripples)
          vec2 uvL2 = waterRot2( baseFlowUV - warpOffset * 0.7, 0.8480, 0.5299 ) * 0.74 + vec2( 0.17, -uTime * flowSpeed * 0.56 );
          vec3 nm2 = texture2D( uWaterNormalMap, uvL2 ).rgb * 2.0 - 1.0;
          vec2 slope2 = waterRot2( nm2.xy, 0.8480, -0.5299 );

          // Layer 3 (-24°: cos=0.9135, sin=-0.4067, fine lively micro-ripples)
          vec2 uvL3 = waterRot2( baseFlowUV + warpOffset * 0.5, 0.9135, -0.4067 ) * 1.43 + vec2( -0.31, -uTime * flowSpeed * 1.05 );
          vec3 nm3 = texture2D( uWaterNormalMap, uvL3 ).rgb * 2.0 - 1.0;
          vec2 slope3 = waterRot2( nm3.xy, 0.9135, 0.4067 );

          vec2 combinedSlopeLocal = ( nm1.xy * 0.40 + slope2 * 0.36 + slope3 * 0.28 ) * ( 0.42 + uWindStrength * 0.34 );
          vec2 worldSlopeXZ = fPerp * combinedSlopeLocal.x + fDir * combinedSlopeLocal.y;
          float waveOrganicH = ( nm1.x * 0.36 + nm2.y * 0.34 + nm3.x * 0.30 ) * 0.5 + 0.5;
          waveOrganicH = mix( waveOrganicH, wWarpB, 0.25 );

          // Interactive concentric click ripples, reflection distortion & central foam flash
          float clickRippleHeight = 0.0;
          float clickImpactFoam = 0.0;
          vec2 clickSlopeXZ = vec2( 0.0 );
          float horizRippleMask = smoothstep( 0.45, 0.85, abs( wNormF.y ) ) * interiorF * ( 1.0 - cutSideMask );
          for ( int i = 0; i < ${MAX_WATER_RIPPLES}; i ++ ) {
            float age = uTime - uRipples[i].w;
            if ( age > 0.0 && age < 2.85 && abs( vWaterWorldPos.y - uRipples[i].y ) < 0.38 ) {
              vec2 deltaXZ = vWaterWorldPos.xz - uRipples[i].xz;
              float d = length( deltaXZ );
              float front = age * 0.72;
              float behindFront = smoothstep( front + 0.14, front - 0.04, d );
              float ringDecay = exp( -abs( d - front ) * 3.1 ) * exp( -d * 0.92 ) * exp( -age * 1.02 ) * behindFront;
              float phase = ( d - front ) * 36.0;
              clickRippleHeight += sin( phase ) * ringDecay;
              if ( d > 0.001 ) {
                clickSlopeXZ += ( deltaXZ / d ) * cos( phase ) * ringDecay * 0.65;
              }

              float centerFlash = exp( -d * d * 78.0 ) * ( 1.0 - smoothstep( 0.0, 0.52, age ) );
              float foamRing = exp( -pow( ( d - front * 0.82 ) * 15.0, 2.0 ) )
                             * ( 1.0 - smoothstep( 0.14, 1.65, age ) )
                             * ( 0.58 + 0.42 * wWarpB );
              clickImpactFoam = max( clickImpactFoam, max( centerFlash * 0.92, foamRing * 0.72 ) );
            }
          }
          clickRippleHeight *= horizRippleMask * uWaterInteractive;
          clickImpactFoam *= horizRippleMask * uWaterInteractive;
          clickSlopeXZ *= horizRippleMask * uWaterInteractive;

          vec3 surfNormW = normalize( vec3(
            ( worldSlopeXZ.x * 0.40 + clickSlopeXZ.x * 0.52 ) * ( 1.0 - cutSideMask ),
            1.0,
            ( worldSlopeXZ.y * 0.40 + clickSlopeXZ.y * 0.52 ) * ( 1.0 - cutSideMask )
          ) );

          // Vertical falling foam streaks on internal steps / waterfalls (never on outer diorama cut walls)
          float wallHoriz = abs( wNormF.x ) > abs( wNormF.z ) ? vWaterWorldPos.z : vWaterWorldPos.x;
          vec2 uvFall1 = vec2( wallHoriz * 2.4, vWaterWorldPos.y * 0.95 + uTime * ( 0.95 + uWindStrength * 0.35 ) );
          vec2 uvFall2 = vec2( wallHoriz * 4.3 + 0.37, vWaterWorldPos.y * 1.65 + uTime * ( 1.45 + uWindStrength * 0.45 ) );
          float streak1 = texture2D( uWaterNormalMap, uvFall1 ).r;
          float streak2 = texture2D( uWaterNormalMap, uvFall2 ).b;
          float fallStreaks = smoothstep( 0.36, 0.76, streak1 * 0.65 + streak2 * 0.35 );

          // Sample site hydrology DataTexture (R=terrainY, G=rockFoam, B=cascadeSplash, A=shoreProximity)
          vec2 envUv = clamp( ( vWaterWorldPos.xz - uSiteBounds.xy ) / uSiteBounds.zw, 0.0, 1.0 );
          vec4 envData = texture2D( uWaterEnvMap, envUv );
          float bedY = uSiteMinY + envData.r * uSiteSpanY;
          float waterDepth = max( 0.0, vWaterWorldPos.y - bedY );

          // Exact symmetric shoreline distance on BOTH banks, strongly warped by multi-octave world FBM
          // Transforms straight SketchUp channel edges into sinuous organic damp-earth banks (zero gray leak!)
          vec2 bankUv = clamp( ( vWaterWorldPos.xz - uBankBounds.xy ) / uBankBounds.zw, 0.0, 1.0 );
          float rawBankDist = uHasBankField > 0.5 ? texture2D( uBankDistMap, bankUv ).r * uBankMaxDist : uBankMaxDist;
          float bankWarpMacro = waterFbm2D( vWaterWorldPos.xz * 1.45 + vec2( 3.7, -5.1 ) );
          float bankWarpMid = waterFbm2D( vWaterWorldPos.xz * 3.85 + vec2( -6.4, 2.9 ) );
          float bankWarpFine = waterFbm2D( vWaterWorldPos.xz * 9.8 + vec2( 11.2, -7.6 ) );
          float shoreGrain = waterFbm2D( vWaterWorldPos.xz * 22.0 + vec2( -4.3, 6.7 ) );
          // Positive inward curve offset (~0.025..0.165) ensures rawBankDist==0 is ALWAYS 100% opaque wet earth
          float bankCurveOffset = 0.095 + ( bankWarpMacro - 0.5 ) * 0.135 + ( bankWarpMid - 0.5 ) * 0.052 + ( bankWarpFine - 0.5 ) * 0.020;
          float organicShoreDist = rawBankDist - bankCurveOffset;

          // Horizontal shoreline wet-earth mask (never applied on vertical diorama cut walls or waterfalls)
          float horizBankMask = ( 1.0 - cutSideMask ) * ( 1.0 - waterfallMask );
          float shoreEarthMask = uHasBankField > 0.5
            ? ( 1.0 - smoothstep( -0.012, 0.036, organicShoreDist ) ) * horizBankMask
            : 0.0;
          // Damp muddy-sand transition just inside the curved waterline (organicShoreDist 0.0..0.15)
          float shallowBedBlend = uHasBankField > 0.5
            ? ( 1.0 - smoothstep( 0.005, 0.165, organicShoreDist ) ) * horizBankMask
            : 0.0;

          // Procedural wet riverbank earth (#6d5841 to #564431 + fine organic grain) matching MAT_TERRENO/MAT_GRAMA
          float soilToneF = clamp( 0.24 + bankWarpMid * 0.44 + ( bankWarpFine - 0.5 ) * 0.22 + ( shoreGrain - 0.5 ) * 0.26, 0.0, 1.0 );
          vec3 wetBankSoil = mix( uWetSoilDark, uWetSoilLight, soilToneF );
          // Slightly darker wet mud right where the water laps against the earth curve
          float wetEdgeDarken = smoothstep( -0.09, 0.015, organicShoreDist );
          wetBankSoil *= mix( 1.0, 0.78, wetEdgeDarken * 0.65 );
          // Subtle fine pebble/sand speckles in the wet shoreline soil
          float fineSpeck = smoothstep( 0.66, 0.90, shoreGrain );
          wetBankSoil = mix( wetBankSoil, wetBankSoil * 1.18, fineSpeck * 0.22 );
          // Warm sunset / cool moonlight adaptation for shoreline earth
          wetBankSoil = mix( wetBankSoil, wetBankSoil * vec3( 1.08, 0.96, 0.86 ), uGoldenFactor * 0.25 );
          wetBankSoil = mix( wetBankSoil, wetBankSoil * vec3( 0.46, 0.54, 0.70 ), uNightFactor * 0.65 );

          // Symmetrical depth absorption from sinuous waterline inward into central petrol channel
          float bankOpenness = uHasBankField > 0.5
            ? smoothstep( 0.01, 0.38, organicShoreDist )
            : ( 1.0 - smoothstep( 0.04, 0.90, envData.a ) );
          float depthT = clamp( max( smoothstep( 0.02, 0.40, waterDepth ) * 0.58, bankOpenness * 0.96 ), 0.0, 1.0 );

          // Clear shallow turquoise (#387f89) blended with warm submerged sandy bed -> central petrol-blue (#1d6876 -> #144f5e)
          vec3 submergedBedTint = wetBankSoil * vec3( 0.82, 0.90, 0.88 );
          vec3 shallowWaterCol = mix( uShallowColor, submergedBedTint, shallowBedBlend * 0.52 );
          vec3 waterBodyColor = mix( shallowWaterCol, uMidColor, smoothstep( 0.0, 0.50, depthT ) );
          waterBodyColor = mix( waterBodyColor, uDeepColor, smoothstep( 0.46, 1.0, depthT ) );
          waterBodyColor = mix( waterBodyColor, waterBodyColor * vec3( 0.50, 0.62, 0.82 ), uNightFactor * 0.72 );

          // Vivid organic 2-scale Voronoi caustics fading smoothly before the curved wet-earth shoreline
          vec2 causticUV = vWaterWorldPos.xz + worldSlopeXZ * 0.11 - fDir * uTime * flowSpeed * 0.30;
          float cWeb1 = waterVoronoiCaustic( causticUV * 2.85, uTime * 1.12 );
          float cWeb2 = waterVoronoiCaustic( waterRot2( causticUV, 0.7986, 0.6018 ) * 4.55 + vec2( 3.7, -2.9 ), uTime * 0.88 + 1.8 );
          float causticFilaments = pow( clamp( cWeb1 * 0.66 + cWeb2 * 0.52 - 0.08, 0.0, 1.0 ), 1.25 );
          float causticEdgeFade = uHasBankField > 0.5 ? smoothstep( 0.015, 0.145, organicShoreDist ) : 1.0;
          float shallowCausticMask = mix( 0.24, 1.0, 1.0 - smoothstep( 0.06, 0.78, depthT ) ) * causticEdgeFade * horizBankMask;
          float causticDayStrength = ( 0.22 + 0.62 * uSunWarmth ) * ( 1.0 - uNightFactor * 0.82 );
          vec3 causticTint = mix( vec3( 0.62, 0.94, 0.96 ), uSunColor, 0.36 );
          waterBodyColor += causticTint * causticFilaments * shallowCausticMask * causticDayStrength * 0.58;

          // Ultra-thin, discontinuous & subtle sparkle/foam filament (<= 0.35 opacity) strictly on the organic water-earth curve
          float fbmFoamMacro = waterFbm2D( vWaterWorldPos.xz * 1.85 - fDir * uTime * flowSpeed * 0.48 );
          float fbmFoamFine = waterFbm2D( waterRot2( baseFlowUV, 0.8480, 0.5299 ) * 4.2 - vec2( uTime * flowSpeed * 0.32, uTime * flowSpeed * 0.85 ) );
          float fbmFoamMicro = waterFbm2D( vWaterWorldPos.xz * 10.4 + vec2( fbmFoamMacro * 1.6, -uTime * flowSpeed * 1.05 ) );
          float lacyPattern = fbmFoamFine * 0.52 + fbmFoamMicro * 0.48;

          float rimFilament = 0.0;
          if ( uHasBankField > 0.5 ) {
            float lineCenter = exp( -pow( ( organicShoreDist - 0.014 ) / 0.011, 2.0 ) );
            float fineBreak = smoothstep( 0.45, 0.84, fbmFoamFine * 0.44 + fbmFoamMicro * 0.56 );
            float macroGaps = smoothstep( 0.36, 0.78, bankWarpMacro * 0.55 + fbmFoamMacro * 0.45 );
            float gentleLap = 0.70 + 0.30 * sin( organicShoreDist * 40.0 - uTime * 1.45 + fbmFoamFine * 4.2 );
            rimFilament = lineCenter * fineBreak * macroGaps * gentleLap * 0.33 * horizBankMask;
          }

          float rockProxF = envData.g;
          float rockBreak = rockProxF * ( 0.52 + 0.78 * lacyPattern ) - ( 1.0 - fbmFoamFine ) * 0.30;
          float rockRing = smoothstep( 0.28, 0.78, rockBreak ) * interiorF * ( 1.0 - cutSideMask ) * ( 1.0 - shoreEarthMask );

          float splashFoam = smoothstep( 0.22, 0.78, envData.b * ( 0.6 + 0.7 * lacyPattern ) ) * interiorF * ( 1.0 - cutSideMask );
          float cascadeFoam = waterfallMask * clamp( 0.34 + fallStreaks * 0.72, 0.0, 1.0 );

          float extraFoamScale = mix( 0.25, 1.0, uWaterInteractive );
          float totalFoam = clamp(
            max(
              max( max( rimFilament, rockRing * 0.82 * extraFoamScale ), max( splashFoam * 0.82 * extraFoamScale, cascadeFoam ) ),
              clickImpactFoam * ( 1.0 - shoreEarthMask )
            ),
            0.0,
            1.0
          ) * ( 1.0 - cutSideMask );

          // Smooth Fresnel reflection (suppressed cleanly on the opaque wet-earth bank zone)
          vec3 viewDirW = normalize( cameraPosition - vWaterWorldPos );
          float ndotv = max( dot( surfNormW, viewDirW ), 0.0 );
          float fresnel = pow( 1.0 - ndotv, 3.2 ) * ( 1.0 - shoreEarthMask );

          vec3 skyReflCol = mix( uSkyReflectColor, vec3( 0.96, 0.78, 0.56 ), uGoldenFactor * 0.46 );
          skyReflCol = mix( skyReflCol, vec3( 0.22, 0.32, 0.48 ), uNightFactor * 0.68 );
          vec3 baseWaterColor = mix( waterBodyColor, skyReflCol, fresnel * mix( 0.52, 0.66, uNightFactor ) * ( 1.0 - totalFoam * 0.78 ) );

          // Subtle Sun / Moon specular glints & sparkles (only on water, never on wet earth)
          vec3 lightDirW = normalize( uSunDir );
          vec3 halfVecW = normalize( lightDirW + viewDirW );
          float ndoth = max( dot( surfNormW, halfVecW ), 0.0 );
          float broadGlint = pow( ndoth, 64.0 ) * mix( 0.22, 0.12, uNightFactor );
          float sparkleGate = smoothstep( 0.44, 0.84, fbmFoamMicro );
          float crispSparkle = pow( ndoth, 360.0 ) * ( 0.52 + 0.78 * sparkleGate ) * mix( 1.10, 0.48, uNightFactor );
          vec3 glintTint = mix( uSunColor, vec3( 1.0, 0.86, 0.60 ), uGoldenFactor * 0.58 );
          glintTint = mix( glintTint, vec3( 0.78, 0.88, 1.0 ), uNightFactor * 0.85 );
          baseWaterColor += glintTint * ( broadGlint + crispSparkle ) * ( 1.0 - totalFoam * 0.88 ) * ( 1.0 - cutSideMask ) * ( 1.0 - shoreEarthMask );

          vec3 foamColor = mix( uBankFoamColor, vec3( 0.96, 0.88, 0.78 ), uGoldenFactor * 0.42 );
          foamColor = mix( foamColor, vec3( 0.52, 0.62, 0.74 ), uNightFactor * 0.65 );
          vec3 waterWithFoam = mix( baseWaterColor, foamColor, totalFoam );

          // Fuse 100% into opaque wet riverbank earth along the outer edge so the polygon seam vanishes
          vec3 finalSurfaceCol = mix( waterWithFoam, wetBankSoil, shoreEarthMask );

          // NO alpha->0 fade at horizontal shoreline! Outer wet-earth collar is alpha=1.0; interior water stays rich & translucent (0.80..0.90)
          float interiorAlpha = mix( 0.80, 0.90, smoothstep( 0.0, 0.88, depthT ) );
          interiorAlpha += causticFilaments * shallowCausticMask * causticDayStrength * 0.07;
          interiorAlpha = mix( interiorAlpha, 0.93, fresnel * 0.45 );
          float finalSurfaceAlpha = mix( clamp( max( interiorAlpha, totalFoam * 0.92 ), 0.76, 0.95 ), 1.0, shoreEarthMask );

          // ==================================================================
          // Dedicated Diorama Vertical Cut Section (Meniscus + God Rays + Micro-Bubbles)
          // ==================================================================
          if ( cutSideMask > 0.01 ) {
            float cutFromTop = max( 0.0, vWaterCutMetrics.x );
            float cutColH = max( vWaterCutMetrics.y, 0.10 );
            float cutVertT = clamp( cutFromTop / cutColH, 0.0, 1.0 );

            // Translucent turquoise-to-deep-teal vertical gradient (synced with sunset & night)
            vec3 cTop = mix( uCutTopColor, uCutTopColor * vec3( 1.10, 0.92, 0.84 ), uGoldenFactor * 0.38 );
            vec3 cMid = mix( uCutMidColor, uCutMidColor * vec3( 1.06, 0.90, 0.84 ), uGoldenFactor * 0.32 );
            vec3 cBot = uCutBotColor;
            cTop = mix( cTop, cTop * vec3( 0.38, 0.50, 0.72 ), uNightFactor * 0.72 );
            cMid = mix( cMid, cMid * vec3( 0.34, 0.46, 0.68 ), uNightFactor * 0.72 );
            cBot = mix( cBot, cBot * vec3( 0.30, 0.42, 0.64 ), uNightFactor * 0.72 );

            vec3 cutCol = mix( cTop, cMid, smoothstep( 0.0, 0.46, cutVertT ) );
            cutCol = mix( cutCol, cBot, smoothstep( 0.42, 1.0, cutVertT ) );

            // Horizontal coordinate along cut wall + Sun-driven diagonal slant for volumetric god rays
            vec3 cutTan = abs( wNormF.x ) > abs( wNormF.z ) ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
            float cutU = dot( vWaterWorldPos, cutTan );
            float rawSlant = dot( lightDirW, cutTan ) / max( abs( lightDirW.y ), 0.38 );
            float sunSlant = clamp( rawSlant, -1.25, 1.25 );
            // Keep a graceful minimum diagonal angle even near zenith so god rays always read clearly
            if ( abs( sunSlant ) < 0.38 ) {
              sunSlant = sunSlant >= 0.0 ? 0.48 : -0.48;
            }

            float rayCoord = cutU - cutFromTop * sunSlant;
            float rayWarp = waterFbm2D( vec2( rayCoord * 1.35, cutVertT * 0.8 - uTime * 0.14 ) );
            float shaft1 = pow( 0.5 + 0.5 * sin( rayCoord * 8.2 + uTime * 0.52 + rayWarp * 1.9 ), 2.4 );
            float shaft2 = pow( 0.5 + 0.5 * sin( rayCoord * 13.8 - uTime * 0.36 + 2.1 ), 3.2 );
            float shaft3 = pow( 0.5 + 0.5 * sin( rayCoord * 4.9 + uTime * 0.24 - 1.1 ), 2.0 );
            float rayEnvY = smoothstep( 0.0, 0.05, cutVertT ) * ( 1.0 - smoothstep( 0.18, 1.0, cutVertT ) * 0.68 );
            float rayIntensity = ( shaft1 * 0.52 + shaft2 * 0.32 + shaft3 * 0.26 ) * rayEnvY;
            float raySunScale = mix( 0.16, 1.0, 1.0 - uNightFactor * 0.82 ) * ( 0.48 + 0.52 * uSunWarmth );
            vec3 rayTint = mix( vec3( 0.60, 0.96, 0.98 ), uSunColor, 0.32 );
            cutCol += rayTint * rayIntensity * raySunScale * 0.56;

            // Delicate floating micro-particles / bubbles suspended inside the water cut volume
            vec2 bubbleUV = vec2( cutU, vWaterWorldPos.y );
            float b1 = waterCutMicroBubbles( bubbleUV, uTime * 0.65, 11.5, 1.7 );
            float b2 = waterCutMicroBubbles( bubbleUV, uTime * 0.48, 19.2, 8.3 );
            float bubbleMask = smoothstep( 0.05, 0.18, cutVertT ) * ( 1.0 - smoothstep( 0.82, 0.98, cutVertT ) );
            float bubbles = clamp( b1 * 0.85 + b2 * 0.65, 0.0, 1.0 ) * bubbleMask;
            vec3 bubbleCol = mix( vec3( 0.82, 0.98, 1.0 ), vec3( 0.62, 0.78, 0.94 ), uNightFactor * 0.65 );
            cutCol += bubbleCol * bubbles * 0.52;

            // Crisp luminous top meniscus line (#d8f6f8) hugging the exact upper surface edge of the cut
            float meniscusCore = exp( -cutFromTop * 115.0 );
            float meniscusGlow = exp( -cutFromTop * 26.0 ) * 0.34;
            float meniscusVal = ( meniscusCore * 0.88 + meniscusGlow ) * ( 0.68 + 0.32 * uSunWarmth );
            vec3 menCol = mix( uMeniscusColor, uSunColor, uGoldenFactor * 0.34 );
            menCol = mix( menCol, vec3( 0.64, 0.80, 0.94 ), uNightFactor * 0.55 );
            cutCol = mix( cutCol, menCol, clamp( meniscusCore * 0.82, 0.0, 0.92 ) );
            cutCol += menCol * meniscusVal * 0.34;

            float cutAlpha = mix( 0.60, 0.80, smoothstep( 0.0, 0.92, cutVertT ) )
              + rayIntensity * raySunScale * 0.12
              + bubbles * 0.14
              + meniscusCore * 0.24;

            finalSurfaceCol = mix( finalSurfaceCol, cutCol, cutSideMask );
            finalSurfaceAlpha = mix( finalSurfaceAlpha, clamp( cutAlpha, 0.0, 0.94 ), cutSideMask );
          }

          diffuseColor.rgb = finalSurfaceCol;
          diffuseColor.a = finalSurfaceAlpha;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float surfRough = mix( 0.09, 0.86, totalFoam );
          float bankEarthRough = mix( 0.62, 0.44, smoothstep( -0.08, 0.02, organicShoreDist ) );
          surfRough = mix( surfRough, bankEarthRough, shoreEarthMask );
          roughnessFactor = clamp( mix( surfRough, 0.14, cutSideMask ), 0.08, 0.92 );`
        )
        .replace(
          '#include <clearcoat_roughness_fragment>',
          `#include <clearcoat_roughness_fragment>
          clearcoatRoughnessFactor = mix( clearcoatRoughnessFactor, 0.90, shoreEarthMask );`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat *= ( 1.0 - shoreEarthMask * 0.98 );
          #endif`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          float waveHeight = mix( waveOrganicH, fallStreaks, waterfallMask );
          float waterBumpStrength = mix( 0.042 * ( 0.55 + uWindStrength * 0.45 ), 0.085, waterfallMask ) * interiorF * ( 1.0 - cutSideMask ) * ( 1.0 - shoreEarthMask );
          normal = applyWaterDerivBump( -vViewPosition, normal, waveHeight, waterBumpStrength );
          normal = applyWaterDerivBump( -vViewPosition, normal, clickRippleHeight, 0.18 * horizRippleMask * ( 1.0 - shoreEarthMask ) );
          normal = applyWaterDerivBump( -vViewPosition, normal, shoreGrain, 0.016 * shoreEarthMask );`
        );
    };
    mat.customProgramCacheKey = () => `architectural-water-v7-earth-seam-${hasBanks ? 'b1' : 'b0'}`;
    mat.needsUpdate = true;
    return mat;
  }

  // Interactive Water Impact: Click Raycasting, Ripples Ring Buffer & Parabolic Splash Droplets
  const waterRaycaster = new THREE.Raycaster();
  const waterPointerNdc = new THREE.Vector2();
  const waterHitNormal = new THREE.Vector3();
  const waterNormalMatrix = new THREE.Matrix3();
  const activeSplashes = [];
  let waterPointerDown = null;
  let waterRippleCursor = 0;

  function spawnWaterSplash(worldOrigin) {
    const count = 22;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);

    for (let i = 0; i < count; i += 1) {
      const isInnerCrown = i < 8;
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.48;
      const startRadius = 0.006 + Math.random() * 0.022;

      positions[i * 3] = worldOrigin.x + Math.cos(angle) * startRadius;
      positions[i * 3 + 1] = worldOrigin.y + 0.012 + Math.random() * 0.018;
      positions[i * 3 + 2] = worldOrigin.z + Math.sin(angle) * startRadius;

      const radialSpeed = isInnerCrown
        ? 0.14 + Math.random() * 0.28
        : 0.34 + Math.random() * 0.38;
      const vy = isInnerCrown
        ? 1.25 + Math.random() * 0.48
        : 0.85 + Math.random() * 0.42;

      velocities[i * 3] = Math.cos(angle) * radialSpeed;
      velocities[i * 3 + 1] = vy;
      velocities[i * 3 + 2] = Math.sin(angle) * radialSpeed;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const clayActive = typeof isClayMode === 'function' ? Boolean(isClayMode()) : false;
    const material = new THREE.PointsMaterial({
      color: clayActive ? 0xfaf9f6 : 0xf4f9ff,
      map: waterDropletTexture,
      size: 0.068,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    points.name = 'WaterImpactSplash';
    points.frustumCulled = false;
    points.renderOrder = 6;

    const host = typeof getHostGroup === 'function' ? getHostGroup() : null;
    if (host) {
      host.add(points);
    }

    activeSplashes.push({
      points,
      geometry,
      material,
      velocities,
      baseY: worldOrigin.y,
      age: 0,
      duration: 0.72,
      gravity: 4.9,
    });
  }

  function registerWaterImpact(worldPoint) {
    const slot = sharedAnimUniforms.uRipples.value[waterRippleCursor];
    slot.set(worldPoint.x, worldPoint.y, worldPoint.z, sharedAnimUniforms.uTime.value);
    waterRippleCursor = (waterRippleCursor + 1) % MAX_WATER_RIPPLES;
    spawnWaterSplash(worldPoint);
    if (typeof onWaterImpact === 'function') {
      onWaterImpact(worldPoint);
    }
  }

  function updateSplashes(dt) {
    if (activeSplashes.length === 0) return;

    for (let s = activeSplashes.length - 1; s >= 0; s -= 1) {
      const splash = activeSplashes[s];
      splash.age += dt;

      if (splash.age >= splash.duration) {
        if (splash.points.parent) {
          splash.points.parent.remove(splash.points);
        }
        splash.geometry.dispose();
        splash.material.dispose();
        activeSplashes.splice(s, 1);
        continue;
      }

      const posAttr = splash.geometry.attributes.position;
      const posArr = posAttr.array;
      const velArr = splash.velocities;
      const floorY = splash.baseY + 0.004;

      for (let i = 0; i < posAttr.count; i += 1) {
        const idx = i * 3;
        velArr[idx + 1] -= splash.gravity * dt;
        posArr[idx] += velArr[idx] * dt;
        posArr[idx + 1] += velArr[idx + 1] * dt;
        posArr[idx + 2] += velArr[idx + 2] * dt;

        if (posArr[idx + 1] < floorY) {
          posArr[idx + 1] = floorY;
          velArr[idx] *= 0.55;
          velArr[idx + 1] = 0;
          velArr[idx + 2] *= 0.55;
        }
      }
      posAttr.needsUpdate = true;

      const progress = THREE.MathUtils.clamp(splash.age / splash.duration, 0, 1);
      splash.material.opacity = 0.92 * Math.pow(1 - progress, 1.45);
      splash.material.size = 0.068 * (1 - 0.32 * progress);
    }
  }

  function clearSplashes() {
    for (const splash of activeSplashes) {
      if (splash.points?.parent) {
        splash.points.parent.remove(splash.points);
      }
      if (splash.geometry) splash.geometry.dispose();
      if (splash.material) splash.material.dispose();
    }
    activeSplashes.length = 0;
  }

  function resetRipples() {
    for (let i = 0; i < MAX_WATER_RIPPLES; i += 1) {
      sharedAnimUniforms.uRipples.value[i].set(0, -999, 0, -999);
    }
    waterRippleCursor = 0;
  }

  function setClayMode(clayActive) {
    const hex = clayActive ? 0xfaf9f6 : 0xf4f9ff;
    for (const splash of activeSplashes) {
      if (splash.material) {
        splash.material.color.setHex(hex);
      }
    }
  }

  function handleWaterPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    waterPointerDown = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
    };
  }

  function handleWaterPointerUp(event) {
    if (!waterPointerDown || waterPointerDown.pointerId !== event.pointerId) return;
    const dx = event.clientX - waterPointerDown.x;
    const dy = event.clientY - waterPointerDown.y;
    waterPointerDown = null;

    // Ignore drags (> 5px) so OrbitControls camera orbiting never spawns ripples
    if (Math.hypot(dx, dy) >= 5) return;
    if (typeof isInteractiveEnabled === 'function' && !isInteractiveEnabled()) return;

    const waterMeshes = typeof getWaterMeshes === 'function' ? getWaterMeshes() : [];
    if (!waterMeshes || waterMeshes.length === 0) return;

    const activeCam = typeof getCamera === 'function' ? getCamera() : null;
    if (!activeCam || !domElement) return;

    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    waterPointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    waterPointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    waterRaycaster.setFromCamera(waterPointerNdc, activeCam);
    const hits = waterRaycaster.intersectObjects(waterMeshes, false);
    if (hits.length === 0) return;

    for (const hit of hits) {
      if (!hit.face) continue;
      waterNormalMatrix.getNormalMatrix(hit.object.matrixWorld);
      waterHitNormal.copy(hit.face.normal).applyMatrix3(waterNormalMatrix).normalize();

      // Trigger only on upper / horizontal water surfaces (skip cut walls & vertical cascades)
      if (Math.abs(waterHitNormal.y) > 0.55) {
        registerWaterImpact(hit.point);
        break;
      }
    }
  }

  function cancelPointer() {
    waterPointerDown = null;
  }

  if (domElement) {
    domElement.addEventListener('pointerdown', handleWaterPointerDown);
    domElement.addEventListener('pointerup', handleWaterPointerUp);
    domElement.addEventListener('pointercancel', cancelPointer);
  }

  function dispose() {
    clearSplashes();
    resetRipples();
    if (domElement) {
      domElement.removeEventListener('pointerdown', handleWaterPointerDown);
      domElement.removeEventListener('pointerup', handleWaterPointerUp);
      domElement.removeEventListener('pointercancel', cancelPointer);
    }
  }

  return {
    whiteWaterMaterial,
    emptyBankDistTexture,
    createWaterMaterial,
    registerWaterImpact,
    updateSplashes,
    clearSplashes,
    resetRipples,
    setClayMode,
    cancelPointer,
    dispose,
  };
}
