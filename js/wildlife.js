// ============================================================================
// Aerial Wildlife & Atmospheric Particles (js/wildlife.js)
// Circling bird flock, meadow butterflies & rising architectural smoke.
// ============================================================================

import * as THREE from 'three';
import { seededNoise2D } from './textures.js';

export function createBirdFlock({ scene, registerSharedMaterial = (m) => m, getModelBounds }) {
  const flockGroup = new THREE.Group();
  flockGroup.name = 'AmbientBirdFlock';

  const wingGeo = new THREE.BufferGeometry();
  // Single wing extending along +X, tapered tip
  const vertices = new Float32Array([
    0.0, 0.0, 0.032,
    0.16, 0.012, -0.012,
    0.0, 0.0, -0.036,
    0.0, 0.0, -0.036,
    0.16, 0.012, -0.012,
    0.08, 0.008, -0.032,
  ]);
  wingGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  wingGeo.computeVertexNormals();

  const birdMat = registerSharedMaterial(
    new THREE.MeshBasicMaterial({
      color: 0x2c3037,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.86,
      fog: true,
    })
  );

  const birds = [];
  const count = 7;

  for (let i = 0; i < count; i += 1) {
    const bird = new THREE.Group();
    const leftWing = new THREE.Mesh(wingGeo, birdMat);
    leftWing.scale.x = -1;
    const rightWing = new THREE.Mesh(wingGeo, birdMat);
    bird.add(leftWing, rightWing);

    const scale = 0.72 + (i % 3) * 0.16;
    bird.scale.setScalar(scale);
    flockGroup.add(bird);

    birds.push({
      group: bird,
      leftWing,
      rightWing,
      angleOffset: (i / count) * Math.PI * 2 + (i % 2) * 0.35,
      radiusScale: 0.72 + (i % 4) * 0.14,
      heightOffset: (i % 3) * 0.42,
      speed: 0.19 + (i % 3) * 0.03,
      flapSpeed: 5.4 + (i % 4) * 0.7,
      flapPhase: i * 1.3,
    });
  }

  scene.add(flockGroup);

  function update(elapsedSec, windStrength, nightFactor) {
    const visibilityAlpha = THREE.MathUtils.clamp(1 - (nightFactor - 0.35) * 1.8, 0, 1);
    flockGroup.visible = visibilityAlpha > 0.02;
    if (!flockGroup.visible) return;

    birdMat.opacity = 0.84 * visibilityAlpha;
    const { box: modelBox, center: modelCenter, radius: modelRadius } = getModelBounds();
    const baseRadius = Math.max(modelRadius * 0.88, 3.8);
    const baseAltitude = (modelBox.isEmpty() ? 3.5 : modelBox.max.y) + Math.max(modelRadius * 0.46, 2.2);
    const speedMult = 0.85 + windStrength * 0.32;

    for (let i = 0; i < birds.length; i += 1) {
      const b = birds[i];
      const theta = elapsedSec * b.speed * speedMult + b.angleOffset;
      const rx = baseRadius * b.radiusScale;
      const rz = rx * 0.74;

      const x = modelCenter.x + Math.cos(theta) * rx;
      const z = modelCenter.z + Math.sin(theta) * rz;
      const y = baseAltitude + b.heightOffset + Math.sin(theta * 2 + b.flapPhase) * 0.24;

      const dx = -Math.sin(theta) * rx;
      const dz = Math.cos(theta) * rz;

      b.group.position.set(x, y, z);
      b.group.rotation.y = Math.atan2(dx, dz);
      b.group.rotation.z = -0.22; // Gentle inward bank

      const flap = Math.sin(elapsedSec * b.flapSpeed + b.flapPhase);
      const wingAngle = flap > -0.25 ? flap * 0.58 : -0.14;
      b.rightWing.rotation.z = wingAngle;
      b.leftWing.rotation.z = -wingAngle;
    }
  }

  function dispose() {
    scene.remove(flockGroup);
    wingGeo.dispose();
  }

  return { group: flockGroup, update, dispose };
}

// Stylized animated butterflies hovering over MAT_GRAMA flower patches (solar-synced, hidden in Maquete Branca)
export function createButterflySystem(flowerPatches, parentGroup, deps = {}) {
  if (!flowerPatches || flowerPatches.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'ProceduralMeadowButterflies';
  parentGroup.add(group);

  // Sculpted stylized butterfly wing geometry (forewing + hindwing, anchored along central body x = 0)
  const buildWingGeometry = (sideSign) => {
    const s = sideSign; // -1 = left, +1 = right
    const verts = new Float32Array([
      // Forewing upper lobe (2 tris)
      0, 0, 0.004,
      s * 0.024, 0.002, 0.015,
      s * 0.028, 0.001, -0.002,
      0, 0, 0.004,
      s * 0.028, 0.001, -0.002,
      0, 0, -0.004,
      // Hindwing rounded lower lobe (2 tris)
      0, 0, -0.003,
      s * 0.021, 0.0005, -0.004,
      s * 0.015, 0, -0.017,
      0, 0, -0.003,
      s * 0.015, 0, -0.017,
      0, 0, -0.013,
    ]);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geom.computeVertexNormals();
    return geom;
  };

  const leftWingGeo = buildWingGeometry(-1);
  const rightWingGeo = buildWingGeometry(1);
  const bodyGeo = new THREE.BoxGeometry(0.0036, 0.0036, 0.022);

  // Delicate architectural butterfly palette: pale yellow, cream white, sky blue & monarch orange
  const wingPalette = [
    0xf6e58d, // Pale meadow yellow
    0xf5f3ec, // Delicate cabbage white
    0x85c8f0, // Soft sky blue
    0xeb8a36, // Monarch warm orange
    0xf3d77c, // Warm buttercup
    0xf8f6f0, // Soft pearl white
  ];

  const butterflyCount = THREE.MathUtils.clamp(Math.round(flowerPatches.length * 1.15), 10, 18);
  const butterflies = [];
  const modelRadius = deps.getModelRadius ? deps.getModelRadius() : 6;
  const baseScale = THREE.MathUtils.clamp(modelRadius * 0.16, 0.72, 1.35);

  for (let i = 0; i < butterflyCount; i += 1) {
    const patch = flowerPatches[i % flowerPatches.length];
    const wingHex = wingPalette[i % wingPalette.length];

    const wingMat = new THREE.MeshStandardMaterial({
      color: wingHex,
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1.0,
      envMapIntensity: 0.32,
    });
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2e2a26,
      roughness: 0.85,
      metalness: 0.0,
      transparent: true,
      opacity: 1.0,
    });

    const bRoot = new THREE.Group();
    bRoot.name = `Butterfly_${i + 1}`;

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    bodyMesh.receiveShadow = false;
    bodyMesh.userData.isButterfly = true;
    bodyMesh.userData.originalMaterial = bodyMat;
    bRoot.add(bodyMesh);

    const leftPivot = new THREE.Group();
    const leftMesh = new THREE.Mesh(leftWingGeo, wingMat);
    leftMesh.castShadow = false;
    leftMesh.receiveShadow = false;
    leftMesh.userData.isButterfly = true;
    leftMesh.userData.originalMaterial = wingMat;
    leftPivot.add(leftMesh);
    bRoot.add(leftPivot);

    const rightPivot = new THREE.Group();
    const rightMesh = new THREE.Mesh(rightWingGeo, wingMat);
    rightMesh.castShadow = false;
    rightMesh.receiveShadow = false;
    rightMesh.userData.isButterfly = true;
    rightMesh.userData.originalMaterial = wingMat;
    rightPivot.add(rightMesh);
    bRoot.add(rightPivot);

    const s = baseScale * (0.82 + seededNoise2D(i * 5.1, 3.7) * 0.42);
    bRoot.scale.setScalar(s);
    group.add(bRoot);

    const rSeed = seededNoise2D(i * 7.3 + 2.1, 11.9);
    const hSeed = seededNoise2D(i * 3.9 + 8.4, 5.2);

    butterflies.push({
      root: bRoot,
      leftPivot,
      rightPivot,
      materials: [wingMat, bodyMat],
      patchIdx: i % flowerPatches.length,
      orbitRx: Math.max(0.28, patch.radius + 0.25 + rSeed * 0.55),
      orbitRz: Math.max(0.28, patch.radius + 0.22 + seededNoise2D(i * 6.7, 19.3) * 0.52),
      baseAlt: THREE.MathUtils.lerp(0.24, 0.72, hSeed), // flights span 0.15..0.90 above flower patches
      altAmp: 0.08 + seededNoise2D(i * 4.1, 14.2) * 0.12,
      freqX: 0.42 + (i % 4) * 0.09,
      freqZ: 0.58 + ((i + 2) % 4) * 0.11,
      freqY: 0.85 + (i % 3) * 0.24,
      phaseX: i * 1.37,
      phaseZ: i * 2.11 + 0.8,
      phaseY: i * 1.73,
      flapPhase: i * 2.4,
      flapSpeed: 12.5 + (i % 5) * 1.15,
      state: 'fly', // 'fly' | 'descend' | 'perch' | 'ascend'
      stateTimer: 4.5 + (i * 1.9) % 7.0,
      stateDuration: 1.0,
      perchPos: new THREE.Vector3(),
      flySnapPos: new THREE.Vector3(),
      prevPos: patch.center.clone().add(new THREE.Vector3(0, 0.35, 0)),
    });
  }

  const _targetPos = new THREE.Vector3();
  const _vel = new THREE.Vector3();
  const _look = new THREE.Vector3();

  function computeFlightPoint(b, t, outVec) {
    const patch = flowerPatches[b.patchIdx];
    const wx =
      patch.center.x +
      Math.sin(t * b.freqX + b.phaseX) * b.orbitRx +
      Math.sin(t * b.freqX * 2.15 + b.phaseZ) * b.orbitRx * 0.26;
    const wz =
      patch.center.z +
      Math.cos(t * b.freqZ + b.phaseZ) * b.orbitRz +
      Math.sin(t * b.freqZ * 1.85 - b.phaseX) * b.orbitRz * 0.24;
    const wy =
      patch.center.y +
      THREE.MathUtils.clamp(
        b.baseAlt + Math.sin(t * b.freqY + b.phaseY) * b.altAmp + Math.cos(t * 1.7 + b.phaseX) * 0.05,
        0.15,
        0.90
      );
    return outVec.set(wx, wy, wz);
  }

  function update(dt, elapsedSec, sunElevationDeg, clayActive, enabled, particlesMult = 1.0) {
    // Active only during daylight (smooth fade-out near dusk/night), hidden in Maquete Branca
    const dayVis = THREE.MathUtils.smoothstep(sunElevationDeg, -1.5, 5.5);
    const mult = THREE.MathUtils.clamp(Number(particlesMult ?? 1.0), 0, 1);
    const visibleCount = mult <= 0 ? 0 : Math.max(1, Math.round(butterflies.length * mult));
    const active = Boolean(enabled) && !clayActive && dayVis > 0.015 && visibleCount > 0;
    group.visible = active;
    if (!active) return;

    for (let i = 0; i < butterflies.length; i += 1) {
      const b = butterflies[i];
      if (i >= visibleCount) {
        b.root.visible = false;
        continue;
      }
      b.root.visible = true;

      // Sync smooth solar fade-out opacity
      for (const m of b.materials) {
        m.opacity = dayVis;
      }

      if (dt > 0) {
        b.stateTimer -= dt;
        if (b.state === 'fly' && b.stateTimer <= 0) {
          // Pick a nearby flower bloom to briefly alight on
          const patch = flowerPatches[b.patchIdx];
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * Math.min(patch.radius, 0.35);
          b.perchPos.set(
            patch.center.x + Math.cos(a) * r,
            patch.center.y + 0.075 + Math.random() * 0.045,
            patch.center.z + Math.sin(a) * r
          );
          b.flySnapPos.copy(b.root.position);
          b.state = 'descend';
          b.stateDuration = 1.05;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'descend' && b.stateTimer <= 0) {
          b.state = 'perch';
          b.stateDuration = 1.4 + Math.random() * 1.9;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'perch' && b.stateTimer <= 0) {
          // Occasionally hop to another flower patch upon takeoff
          if (flowerPatches.length > 1 && Math.random() < 0.35) {
            b.patchIdx = (b.patchIdx + 1 + Math.floor(Math.random() * (flowerPatches.length - 1))) % flowerPatches.length;
          }
          b.state = 'ascend';
          b.stateDuration = 1.1;
          b.stateTimer = b.stateDuration;
        } else if (b.state === 'ascend' && b.stateTimer <= 0) {
          b.state = 'fly';
          b.stateTimer = 5.5 + Math.random() * 6.5;
        }
      }

      computeFlightPoint(b, elapsedSec, _targetPos);

      if (b.state === 'descend') {
        const p = 1 - THREE.MathUtils.clamp(b.stateTimer / b.stateDuration, 0, 1);
        const eased = p * p * (3 - 2 * p);
        _targetPos.lerpVectors(b.flySnapPos, b.perchPos, eased);
      } else if (b.state === 'perch') {
        _targetPos.copy(b.perchPos);
      } else if (b.state === 'ascend') {
        const p = 1 - THREE.MathUtils.clamp(b.stateTimer / b.stateDuration, 0, 1);
        const eased = p * p * (3 - 2 * p);
        _targetPos.lerpVectors(b.perchPos, _targetPos, eased);
      }

      _vel.subVectors(_targetPos, b.prevPos);
      b.root.position.copy(_targetPos);

      if (b.state !== 'perch' && _vel.lengthSq() > 1e-8) {
        _look.copy(_targetPos).add(_vel);
        b.root.lookAt(_look);
      }
      b.prevPos.copy(_targetPos);

      // Smooth sinusoidal wing flapping (lively in flight, slow gentle breathing when perched on a flower)
      const rate = b.state === 'perch' ? 2.6 : b.flapSpeed;
      b.flapPhase += dt * rate;
      const flapAngle =
        b.state === 'perch'
          ? 0.25 + (Math.sin(b.flapPhase) * 0.5 + 0.5) * 0.78
          : Math.sin(b.flapPhase) * 0.88;
      b.leftPivot.rotation.z = -flapAngle;
      b.rightPivot.rotation.z = flapAngle;
    }
  }

  // Initial pose placement
  update(0, 0, deps.getInitialElevationDeg ? deps.getInitialElevationDeg() : 30, deps.isClayMode ? deps.isClayMode() : false, deps.isEnabled ? deps.isEnabled() : true);

  return {
    group,
    count: butterflies.length,
    update,
  };
}

export function createSmokeEmitter(origin, parentGroup, smokePuffTexture) {
  const particleCount = 20;
  const positions = new Float32Array(particleCount * 3);
  const particles = [];

  for (let i = 0; i < particleCount; i += 1) {
    const life = i / particleCount;
    particles.push({
      life,
      speed: 0.2 + Math.random() * 0.14,
      spreadX: (Math.random() - 0.5) * 0.14,
      spreadZ: (Math.random() - 0.5) * 0.14,
      swirlPhase: Math.random() * Math.PI * 2,
    });
    positions[i * 3] = origin.x;
    positions[i * 3 + 1] = origin.y + life * 1.1;
    positions[i * 3 + 2] = origin.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    map: smokePuffTexture,
    color: 0xeae8e3,
    size: 0.42,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'Procedural_Smoke_Emitter';
  points.frustumCulled = false;
  parentGroup.add(points);

  return {
    origin: origin.clone(),
    particles,
    geometry: geo,
    material: mat,
    points,
    update(dt, elapsedSec, windStrength) {
      const posAttr = geo.attributes.position;
      const maxRise = 1.45;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.life += dt * p.speed;
        if (p.life >= 1) p.life -= 1;

        const rise = p.life * maxRise;
        const drift = Math.pow(p.life, 1.45) * (0.28 + windStrength * 0.95);
        const swirl = Math.sin(elapsedSec * 1.4 + p.swirlPhase + p.life * 4) * 0.08 * p.life;

        posAttr.setXYZ(
          i,
          origin.x + p.spreadX * (0.4 + p.life * 2.2) + drift + swirl,
          origin.y + rise,
          origin.z + p.spreadZ * (0.4 + p.life * 2.2) + drift * 0.35
        );
      }
      posAttr.needsUpdate = true;
    },
  };
}
