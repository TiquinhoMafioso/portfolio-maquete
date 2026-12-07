// ============================================================================
// Riparian Marsh Geometry Builders (js/shorelineGeometry.js)
// Procedural reed/sedge tuft and cattail (taboa) BufferGeometry builders.
// ============================================================================

import * as THREE from 'three';

// Curved multi-segment riparian marsh reed / sedge tuft scaled for architectural site proportions
export function createReedGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];
  const baseColor = new THREE.Color(0x283a19);
  const midColor = new THREE.Color(0x4a622a);
  const tipColor = new THREE.Color(0x7c8f46);

  const stalkCount = 7;
  for (let b = 0; b < stalkCount; b += 1) {
    const angle = (b / stalkCount) * Math.PI * 2 + (b % 2) * 0.32;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const perpX = -sinA;
    const perpZ = cosA;

    const halfW0 = 0.0046;
    const halfW1 = 0.0028;
    const h = 0.135 + (b % 3) * 0.036 + ((b * 7) % 4) * 0.009;
    const hMid = h * 0.56;
    const offsetR = b === 0 ? 0.003 : 0.011 + (b % 2) * 0.008;
    const leanMid = 0.014 + (b % 3) * 0.009;
    const leanTip = leanMid * 2.55 + (b % 2) * 0.014;

    const cx = cosA * offsetR;
    const cz = sinA * offsetR;
    const mx = cx + cosA * leanMid;
    const mz = cz + sinA * leanMid;
    const tx = cx + cosA * leanTip;
    const tz = cz + sinA * leanTip;

    // Soft upward-tilted normal for smooth sun response
    const nx = cosA * 0.25;
    const ny = 0.94;
    const nz = sinA * 0.25;

    // Lower quad (2 triangles)
    const bLx = cx - halfW0 * perpX;
    const bLz = cz - halfW0 * perpZ;
    const bRx = cx + halfW0 * perpX;
    const bRz = cz + halfW0 * perpZ;
    const mLx = mx - halfW1 * perpX;
    const mLz = mz - halfW1 * perpZ;
    const mRx = mx + halfW1 * perpX;
    const mRz = mz + halfW1 * perpZ;

    positions.push(
      bLx, 0, bLz,
      bRx, 0, bRz,
      mRx, hMid, mRz,
      bLx, 0, bLz,
      mRx, hMid, mRz,
      mLx, hMid, mLz,
      // Upper tapered arching tip (1 triangle)
      mLx, hMid, mLz,
      mRx, hMid, mRz,
      tx, h, tz
    );

    for (let k = 0; k < 9; k += 1) {
      normals.push(nx, ny, nz);
    }

    colors.push(
      baseColor.r, baseColor.g, baseColor.b,
      baseColor.r, baseColor.g, baseColor.b,
      midColor.r, midColor.g, midColor.b,
      baseColor.r, baseColor.g, baseColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      midColor.r, midColor.g, midColor.b,
      tipColor.r, tipColor.g, tipColor.b
    );
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

// Architectural riparian cattail (taboa) cluster: olive stalks, flanking sword leaves & reddish-brown cigar spikes
export function createCattailGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];

  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, cA, cB, cC, nx, ny, nz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b);
  };

  const pushTube = (x0, y0, z0, x1, y1, z1, r0, r1, sides, colBot, colTop) => {
    for (let s = 0; s < sides; s += 1) {
      const a0 = (s / sides) * Math.PI * 2;
      const a1 = ((s + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const nx = (c0 + c1) * 0.5;
      const nz = (s0 + s1) * 0.5;
      const nLen = Math.hypot(nx, nz) || 1;
      const fnx = nx / nLen;
      const fnz = nz / nLen;

      const p00x = x0 + c0 * r0;
      const p00z = z0 + s0 * r0;
      const p01x = x0 + c1 * r0;
      const p01z = z0 + s1 * r0;
      const p10x = x1 + c0 * r1;
      const p10z = z1 + s1 * r1;
      const p11x = x1 + c1 * r1;
      const p11z = z1 + s1 * r1;

      pushTri(p00x, y0, p00z, p01x, y0, p01z, p11x, y1, p11z, colBot, colBot, colTop, fnx, 0.12, fnz);
      pushTri(p00x, y0, p00z, p11x, y1, p11z, p10x, y1, p10z, colBot, colTop, colTop, fnx, 0.12, fnz);
    }
  };

  const stemBot = new THREE.Color(0x2f431d);
  const stemTop = new THREE.Color(0x5b6f35);
  const spikeDark = new THREE.Color(0x5c2b18);
  const spikeWarm = new THREE.Color(0x8a4224);
  const spikeTip = new THREE.Color(0x7c7448);
  const leafBase = new THREE.Color(0x293b1a);
  const leafMid = new THREE.Color(0x4c642b);
  const leafTip = new THREE.Color(0x758843);

  // Two natural staggered cattail stalks with velvety cylindrical reddish-brown spikes
  const stalks = [
    { ox: -0.008, oz: 0.006, lx: -0.022, lz: 0.015, h: 0.255, spikeR: 0.0094, spikeLen: 0.056 },
    { ox: 0.012, oz: -0.007, lx: 0.028, lz: -0.018, h: 0.205, spikeR: 0.0082, spikeLen: 0.046 },
  ];

  for (const st of stalks) {
    const spikeBotT = 0.66;
    const spikeTopT = Math.min(0.92, spikeBotT + st.spikeLen / st.h);
    const sbx = st.ox + st.lx * spikeBotT;
    const sby = st.h * spikeBotT;
    const sbz = st.oz + st.lz * spikeBotT;
    const smx = st.ox + st.lx * ((spikeBotT + spikeTopT) * 0.5);
    const smy = st.h * ((spikeBotT + spikeTopT) * 0.5);
    const smz = st.oz + st.lz * ((spikeBotT + spikeTopT) * 0.5);
    const stx = st.ox + st.lx * spikeTopT;
    const sty = st.h * spikeTopT;
    const stz = st.oz + st.lz * spikeTopT;
    const tipX = st.ox + st.lx * 1.04;
    const tipY = st.h + 0.024;
    const tipZ = st.oz + st.lz * 1.04;

    // Slender olive-green stem
    pushTube(st.ox, 0, st.oz, sbx, sby, sbz, 0.0036, 0.0026, 4, stemBot, stemTop);
    // Plump reddish-brown cattail cigar spike (rounded bottom/top shoulders)
    pushTube(sbx, sby, sbz, smx, smy, smz, st.spikeR * 0.72, st.spikeR, 6, spikeDark, spikeWarm);
    pushTube(smx, smy, smz, stx, sty, stz, st.spikeR, st.spikeR * 0.68, 6, spikeWarm, spikeDark);
    // Pointed upper spike needle
    pushTube(stx, sty, stz, tipX, tipY, tipZ, 0.0024, 0.0005, 4, spikeTip, leafTip);
  }

  // Four narrow sword-like flanking leaves hugging the cattail base
  const leafAngles = [0.35, 1.95, 3.65, 5.15];
  for (let i = 0; i < leafAngles.length; i += 1) {
    const ang = leafAngles[i];
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const perpX = -sinA;
    const perpZ = cosA;

    const h = 0.165 + (i % 2) * 0.042;
    const hMid = h * 0.54;
    const halfW0 = 0.0052;
    const halfW1 = 0.0031;
    const cx = cosA * 0.012;
    const cz = sinA * 0.012;
    const mx = cx + cosA * 0.022;
    const mz = cz + sinA * 0.022;
    const tx = cx + cosA * 0.062;
    const tz = cz + sinA * 0.062;
    const nx = cosA * 0.25;
    const nz = sinA * 0.25;

    const bLx = cx - halfW0 * perpX;
    const bLz = cz - halfW0 * perpZ;
    const bRx = cx + halfW0 * perpX;
    const bRz = cz + halfW0 * perpZ;
    const mLx = mx - halfW1 * perpX;
    const mLz = mz - halfW1 * perpZ;
    const mRx = mx + halfW1 * perpX;
    const mRz = mz + halfW1 * perpZ;

    pushTri(bLx, 0, bLz, bRx, 0, bRz, mRx, hMid, mRz, leafBase, leafBase, leafMid, nx, 0.94, nz);
    pushTri(bLx, 0, bLz, mRx, hMid, mRz, mLx, hMid, mLz, leafBase, leafMid, leafMid, nx, 0.94, nz);
    pushTri(mLx, hMid, mLz, mRx, hMid, mRz, tx, h, tz, leafMid, leafMid, leafTip, nx, 0.94, nz);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

