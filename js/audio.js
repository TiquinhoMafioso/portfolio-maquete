import * as THREE from 'three';

// ============================================================================
// Spatial Dynamic Architectural Soundscape Engine (Web Audio API + Optional Audio/)
// ============================================================================

const _audioTmpVec = new THREE.Vector3();
const _audioDirVec = new THREE.Vector3();
const _audioNearestVec = new THREE.Vector3();
const _audioCamRight = new THREE.Vector3();

export function sampleWorldAnchorPointsFromMeshes(meshes, maxPoints = 56) {
  const points = [];
  const boxes = [];
  if (!meshes || meshes.length === 0) return { points, boxes };

  const wp = new THREE.Vector3();
  const perMeshQuota = Math.max(6, Math.ceil(maxPoints / meshes.length));

  for (const mesh of meshes) {
    if (!mesh) continue;
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    if (!box.isEmpty()) boxes.push(box);

    if (mesh.isMesh && mesh.geometry?.attributes?.position) {
      const pos = mesh.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / perMeshQuota));
      for (let i = 0; i < pos.count && points.length < maxPoints; i += step) {
        wp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        points.push(wp.clone());
      }
    } else if (!box.isEmpty() && points.length < maxPoints) {
      points.push(box.getCenter(new THREE.Vector3()));
    }
  }
  return { points, boxes };
}

export class AudioEngine {
  constructor(options = {}) {
    this.getModelBounds = typeof options.getModelBounds === 'function' ? options.getModelBounds : null;
    this.audioBasePath = options.audioBasePath || 'Audio';

    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.pinkBuf = null;
    this.brownBuf = null;
    this.whiteBurstBuf = null;
    this.customBuffers = new Map();
    this.isUserEnabled = false;
    this.isInitialized = false;
    this.customProbed = false;
    this.disposed = false;

    this.sceneProfile = {
      hasWater: false,
      waterAnchors: { points: [], boxes: [] },
      hasFoliage: false,
      foliageAnchors: { points: [], boxes: [] },
      hasRoads: false,
      roadAnchors: { points: [], boxes: [] },
      hasPaths: false,
      pathAnchors: { points: [], boxes: [] },
    };

    // Project-scoped spatial layer graph (rebuilt per project, fully disconnected on disposeObject3D)
    this.layers = {};
    this.projectSources = [];
    this.projectNodes = [];
    this.activeTransients = new Set();

    // Procedural phrase schedulers (birds by day, gentle crickets by night, close trail footsteps)
    this.nextBirdTimer = 1.6;
    this.nextCricketTimer = 2.0;
    this.nextStepTimer = 0.85;
  }

  _createLoopingNoiseBuffer(ctx, color = 'pink', durationSec = 4.0) {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let brownLast = 0;

    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (color === 'white') {
        data[i] = white * 0.5;
      } else if (color === 'brown') {
        brownLast = (brownLast + 0.025 * white) / 1.025;
        data[i] = THREE.MathUtils.clamp(brownLast * 3.2, -1, 1);
      } else {
        // Paul Kellet pink noise approximation (warm natural spectrum)
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = THREE.MathUtils.clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095, -1, 1);
        b6 = white * 0.115926;
      }
    }

    // Seamless crossfade at loop seam so zero clicks occur on repeat
    const fadeLen = Math.min(Math.floor(sampleRate * 0.15), Math.floor(length * 0.1));
    for (let i = 0; i < fadeLen; i += 1) {
      const t = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
    }

    return buffer;
  }

  _trackNode(node) {
    this.projectNodes.push(node);
    return node;
  }

  _trackSource(src) {
    this.projectSources.push(src);
    this.projectNodes.push(src);
    return src;
  }

  _disposeProjectGraph() {
    this.stopTransientNodes();

    for (const src of this.projectSources) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
    for (const node of this.projectNodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.projectSources.length = 0;
    this.projectNodes.length = 0;
    this.layers = {};
  }

  _attachCustomBufferToLayer(key, decodedBuffer) {
    const layer = this.layers[key];
    if (!layer || !this.ctx || !decodedBuffer) return;
    if (layer.hasCustom) return;

    const src = this._trackSource(this.ctx.createBufferSource());
    src.buffer = decodedBuffer;
    src.loop = true;
    src.connect(layer.customGain);
    src.start();

    const now = this.ctx.currentTime;
    layer.hasCustom = true;
    layer.procGain.gain.setTargetAtTime(0.0, now, 0.18);
    layer.customGain.gain.setTargetAtTime(1.0, now, 0.22);
  }

  _buildProjectGraph() {
    if (!this.ctx || !this.masterGain) return;
    this._disposeProjectGraph();

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const startLoop = (buf, offset = 0) => {
      const src = this._trackSource(ctx.createBufferSource());
      src.buffer = buf;
      src.loop = true;
      src.start(now, offset);
      return src;
    };

    const makeSpatialLayerBus = (key, spatial = true) => {
      const procGain = this._trackNode(ctx.createGain());
      procGain.gain.setValueAtTime(1.0, now);

      const customGain = this._trackNode(ctx.createGain());
      customGain.gain.setValueAtTime(0.0, now);

      const mixGain = this._trackNode(ctx.createGain());
      mixGain.gain.setValueAtTime(0.0, now);

      const distFilter = this._trackNode(ctx.createBiquadFilter());
      distFilter.type = 'lowpass';
      distFilter.frequency.setValueAtTime(spatial ? 4500 : 12000, now);
      distFilter.Q.setValueAtTime(0.55, now);

      let panner = null;
      if (spatial && typeof ctx.createStereoPanner === 'function') {
        panner = this._trackNode(ctx.createStereoPanner());
        panner.pan.setValueAtTime(0.0, now);
      }

      procGain.connect(mixGain);
      customGain.connect(mixGain);
      mixGain.connect(distFilter);
      if (panner) {
        distFilter.connect(panner);
        panner.connect(this.masterGain);
      } else {
        distFilter.connect(this.masterGain);
      }

      const layer = { key, mixGain, procGain, customGain, distFilter, panner, hasCustom: false };
      this.layers[key] = layer;

      // Immediately bind cached optional Audio/<key>.{mp3,ogg} if previously decoded
      if (this.customBuffers.has(key)) {
        this._attachCustomBufferToLayer(key, this.customBuffers.get(key));
      }

      return layer;
    };

    // 1. Vento / Atmosfera (global soft base, gains light breeze boost in elevated/aerial camera views)
    const windLayer = makeSpatialLayerBus('vento', false);
    const windSrc = startLoop(this.pinkBuf, 0.2);
    const windBp = this._trackNode(ctx.createBiquadFilter());
    windBp.type = 'bandpass';
    windBp.frequency.setValueAtTime(420, now);
    windBp.Q.setValueAtTime(0.85, now);
    const windLp = this._trackNode(ctx.createBiquadFilter());
    windLp.type = 'lowpass';
    windLp.frequency.setValueAtTime(1050, now);
    const windLfo = this._trackSource(ctx.createOscillator());
    windLfo.type = 'sine';
    windLfo.frequency.setValueAtTime(0.14, now);
    const windLfoGain = this._trackNode(ctx.createGain());
    windLfoGain.gain.setValueAtTime(85, now);
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windBp.frequency);
    windLfo.start(now);
    windSrc.connect(windBp);
    windBp.connect(windLp);
    windLp.connect(windLayer.procGain);
    windLayer.filter = windBp;

    // 2. Água do rio (MAT_AGUA only — spatialized toward nearest river/lake point)
    if (this.sceneProfile.hasWater) {
      const riverLayer = makeSpatialLayerBus('rio', true);
      const riverSrcA = startLoop(this.pinkBuf, 1.1);
      const riverLowBp = this._trackNode(ctx.createBiquadFilter());
      riverLowBp.type = 'bandpass';
      riverLowBp.frequency.setValueAtTime(480, now);
      riverLowBp.Q.setValueAtTime(0.62, now);
      const riverLowG = this._trackNode(ctx.createGain());
      riverLowG.gain.setValueAtTime(0.68, now);
      riverSrcA.connect(riverLowBp);
      riverLowBp.connect(riverLowG);
      riverLowG.connect(riverLayer.procGain);

      const riverSrcB = startLoop(this.pinkBuf, 2.5);
      const riverHighBp = this._trackNode(ctx.createBiquadFilter());
      riverHighBp.type = 'bandpass';
      riverHighBp.frequency.setValueAtTime(1620, now);
      riverHighBp.Q.setValueAtTime(1.12, now);
      const riverLfo = this._trackSource(ctx.createOscillator());
      riverLfo.type = 'sine';
      riverLfo.frequency.setValueAtTime(0.31, now);
      const riverLfoG = this._trackNode(ctx.createGain());
      riverLfoG.gain.setValueAtTime(240, now);
      riverLfo.connect(riverLfoG);
      riverLfoG.connect(riverHighBp.frequency);
      riverLfo.start(now);
      const riverHighG = this._trackNode(ctx.createGain());
      riverHighG.gain.setValueAtTime(0.32, now);
      riverSrcB.connect(riverHighBp);
      riverHighBp.connect(riverHighG);
      riverHighG.connect(riverLayer.procGain);
    }

    // 3. Pássaros (spatialized toward nearest tree canopies/groves by day)
    makeSpatialLayerBus('passaros', true);

    // 4. Farfalhar de folhas (MAT_COPA / MAT_COPA_PINHEIRO only — swells gently near tree canopies)
    if (this.sceneProfile.hasFoliage) {
      const leavesLayer = makeSpatialLayerBus('folhas', true);
      const leafSrc = startLoop(this.pinkBuf, 0.55);
      const leafBp = this._trackNode(ctx.createBiquadFilter());
      leafBp.type = 'bandpass';
      leafBp.frequency.setValueAtTime(2550, now);
      leafBp.Q.setValueAtTime(1.35, now);
      const leafLfo = this._trackSource(ctx.createOscillator());
      leafLfo.type = 'sine';
      leafLfo.frequency.setValueAtTime(0.24, now);
      const leafLfoG = this._trackNode(ctx.createGain());
      leafLfoG.gain.setValueAtTime(420, now);
      leafLfo.connect(leafLfoG);
      leafLfoG.connect(leafBp.frequency);
      leafLfo.start(now);
      const leafSubG = this._trackNode(ctx.createGain());
      leafSubG.gain.setValueAtTime(0.28, now);
      leafSrc.connect(leafBp);
      leafBp.connect(leafSubG);
      leafSubG.connect(leavesLayer.procGain);
    }

    // 5. Ambiência noturna (global serene night air bed + subtle procedural crickets)
    const nightLayer = makeSpatialLayerBus('noite', false);
    const nightSrc = startLoop(this.brownBuf, 0.7);
    const nightLp = this._trackNode(ctx.createBiquadFilter());
    nightLp.type = 'lowpass';
    nightLp.frequency.setValueAtTime(210, now);
    const nightBedG = this._trackNode(ctx.createGain());
    nightBedG.gain.setValueAtTime(0.16, now);
    nightSrc.connect(nightLp);
    nightLp.connect(nightBedG);
    nightBedG.connect(nightLayer.procGain);

    // 6. Tráfego leve (MAT_ASFALTO / ROTA_CARRO_ only — grows only near streets)
    if (this.sceneProfile.hasRoads) {
      const trafficLayer = makeSpatialLayerBus('trafego', true);
      const trafficSrc = startLoop(this.brownBuf, 1.9);
      const trafficLp = this._trackNode(ctx.createBiquadFilter());
      trafficLp.type = 'lowpass';
      trafficLp.frequency.setValueAtTime(175, now);
      trafficLp.Q.setValueAtTime(0.65, now);
      const trafficLfo = this._trackSource(ctx.createOscillator());
      trafficLfo.type = 'sine';
      trafficLfo.frequency.setValueAtTime(0.09, now);
      const trafficLfoG = this._trackNode(ctx.createGain());
      trafficLfoG.gain.setValueAtTime(30, now);
      trafficLfo.connect(trafficLfoG);
      trafficLfoG.connect(trafficLp.frequency);
      trafficLfo.start(now);
      trafficSrc.connect(trafficLp);
      trafficLp.connect(trafficLayer.procGain);
    }

    // 7. Caminho / Pedestres (MAT_CAMINHO / MAT_CALCADA only — subtle close-up trail nature & soft footsteps)
    if (this.sceneProfile.hasPaths) {
      const pathLayer = makeSpatialLayerBus('trilha', true);
      const pathSrc = startLoop(this.pinkBuf, 2.9);
      const pathBp = this._trackNode(ctx.createBiquadFilter());
      pathBp.type = 'bandpass';
      pathBp.frequency.setValueAtTime(1250, now);
      pathBp.Q.setValueAtTime(1.1, now);
      const pathSubG = this._trackNode(ctx.createGain());
      pathSubG.gain.setValueAtTime(0.10, now);
      pathSrc.connect(pathBp);
      pathBp.connect(pathSubG);
      pathSubG.connect(pathLayer.procGain);
    }
  }

  _ensureContext() {
    if (this.isInitialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => { });
      }
      if (Object.keys(this.layers).length === 0) {
        this._buildProjectGraph();
      }
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.25;
      compressor.connect(ctx.destination);
      this.compressor = compressor;

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.connect(compressor);
      this.masterGain = masterGain;

      this.pinkBuf = this._createLoopingNoiseBuffer(ctx, 'pink', 4.0);
      this.brownBuf = this._createLoopingNoiseBuffer(ctx, 'brown', 4.0);
      this.whiteBurstBuf = this._createLoopingNoiseBuffer(ctx, 'white', 0.45);

      this.isInitialized = true;
      this._buildProjectGraph();

      // Probe optional custom audio files in Audio/ once (non-blocking; falls back silently to synth)
      if (!this.customProbed) {
        this.customProbed = true;
        this._probeOptionalAudioFiles();
      }

      return true;
    } catch (err) {
      console.warn('Web Audio API indisponível:', err);
      return false;
    }
  }

  async _probeOptionalAudioFiles() {
    if (!this.ctx) return;
    const keys = ['rio', 'vento', 'passaros', 'noite', 'trafego'];
    const exts = ['mp3', 'ogg'];

    for (const key of keys) {
      for (const ext of exts) {
        if (!this.ctx || this.disposed) return;
        try {
          const resp = await fetch(`${this.audioBasePath}/${key}.${ext}`, { cache: 'force-cache' });
          if (!resp.ok) continue;
          const contentType = resp.headers.get('content-type') || '';
          if (contentType.includes('text/html')) continue;
          const arrayBuf = await resp.arrayBuffer();
          if (!arrayBuf || arrayBuf.byteLength < 64) continue;
          const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
          if (!this.ctx || this.disposed) return;

          this.customBuffers.set(key, decoded);
          this._attachCustomBufferToLayer(key, decoded);
          console.info(`[AudioEngine] Camada "${key}" carregada de ${this.audioBasePath}/${key}.${ext}.`);
          break;
        } catch {
          // Optional file absent or unsupported — keep procedural Web Audio synth seamlessly
        }
      }
    }
  }

  _trackTransient(node, endSec) {
    this.activeTransients.add(node);
    const cleanup = () => {
      this.activeTransients.delete(node);
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    };
    if ('onended' in node) {
      node.onended = cleanup;
    } else if (Number.isFinite(endSec) && this.ctx) {
      const delayMs = Math.max(50, (endSec - this.ctx.currentTime) * 1000 + 80);
      setTimeout(cleanup, delayMs);
    }
  }

  stopTransientNodes() {
    for (const node of Array.from(this.activeTransients)) {
      try {
        if (typeof node.stop === 'function') node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeTransients.clear();
  }

  setSceneProfile(profile) {
    this.sceneProfile = {
      hasWater: Boolean(profile?.hasWater),
      waterAnchors: profile?.waterAnchors || { points: [], boxes: [] },
      hasFoliage: Boolean(profile?.hasFoliage),
      foliageAnchors: profile?.foliageAnchors || { points: [], boxes: [] },
      hasRoads: Boolean(profile?.hasRoads),
      roadAnchors: profile?.roadAnchors || { points: [], boxes: [] },
      hasPaths: Boolean(profile?.hasPaths),
      pathAnchors: profile?.pathAnchors || { points: [], boxes: [] },
    };

    if (this.isInitialized && this.ctx) {
      this._buildProjectGraph();
    }
  }

  onModelDisposed() {
    this._disposeProjectGraph();
    this.sceneProfile.hasWater = false;
    this.sceneProfile.hasFoliage = false;
    this.sceneProfile.hasRoads = false;
    this.sceneProfile.hasPaths = false;
    this.sceneProfile.waterAnchors = { points: [], boxes: [] };
    this.sceneProfile.foliageAnchors = { points: [], boxes: [] };
    this.sceneProfile.roadAnchors = { points: [], boxes: [] };
    this.sceneProfile.pathAnchors = { points: [], boxes: [] };
  }

  // Evaluate nearest point, smooth proximity curve, lowpass cutoff (900..12000Hz) & subtle stereo pan (±0.65)
  _evaluateSpatial(camPos, camRight, anchors, dMin = 1.2, dMax = 14.0, floorGain = 0.16) {
    const pts = anchors?.points || [];
    const boxes = anchors?.boxes || [];
    let bestDistSq = Infinity;

    for (let i = 0; i < pts.length; i += 1) {
      const dSq = camPos.distanceToSquared(pts[i]);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        _audioNearestVec.copy(pts[i]);
      }
    }
    for (let i = 0; i < boxes.length; i += 1) {
      boxes[i].clampPoint(camPos, _audioTmpVec);
      const dSq = camPos.distanceToSquared(_audioTmpVec);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        _audioNearestVec.copy(_audioTmpVec);
      }
    }

    if (!Number.isFinite(bestDistSq)) {
      return { dist: dMax, prox: 0, gainFactor: floorGain, cutoffHz: 900, pan: 0 };
    }

    const dist = Math.sqrt(bestDistSq);
    const t = THREE.MathUtils.clamp((dist - dMin) / Math.max(dMax - dMin, 0.1), 0, 1);
    const smoothFall = 1 - t * t * (3 - 2 * t);
    const invFall = 1 / (1 + Math.pow(Math.max(0, dist - dMin) * 0.28, 1.35));
    const prox = THREE.MathUtils.clamp(smoothFall * 0.65 + invFall * 0.35 * (1 - t * 0.45), 0, 1);

    const gainFactor = THREE.MathUtils.lerp(floorGain, 1.0, prox);
    const cutoffHz = 900 * Math.pow(12000 / 900, prox);

    let pan = 0;
    _audioDirVec.subVectors(_audioNearestVec, camPos);
    const len = _audioDirVec.length();
    if (len > 0.05) {
      _audioDirVec.divideScalar(len);
      const nearBlend = THREE.MathUtils.smoothstep(len, 0.25, 1.5);
      pan = THREE.MathUtils.clamp(camRight.dot(_audioDirVec) * 0.65 * nearBlend, -0.65, 0.65);
    }

    return { dist, prox, gainFactor, cutoffHz, pan };
  }

  isAudible(cfg) {
    return Boolean(this.isUserEnabled && this.isInitialized && this.ctx && cfg?.somAmbiente && (cfg.volumeSom ?? 0.55) > 0.005);
  }

  setUserEnabled(enabled, cfg, clayActive) {
    const wantOn = Boolean(enabled);
    if (wantOn && !this._ensureContext()) {
      this.isUserEnabled = false;
      return false;
    }
    this.isUserEnabled = wantOn;
    this.syncMasterGain(cfg, clayActive, 0.6);
    return this.isUserEnabled;
  }

  syncMasterGain(cfg, clayActive, rampSec = 0.6) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const allowed = Boolean(this.isUserEnabled && cfg?.somAmbiente);
    const baseVol = THREE.MathUtils.clamp(Number(cfg?.volumeSom ?? 0.55), 0, 1);
    // Reduce ambient volume smoothly by ~35% in Maquete Branca to keep architectural focus
    const clayMult = clayActive ? 0.65 : 1.0;
    const targetGain = allowed ? baseVol * clayMult : 0.0;
    const tau = Math.max(0.04, rampSec / 3.2);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(targetGain, now, tau);
  }

  // Organic procedural bird phrase routed through the spatialized birds bus (near canopies)
  _triggerBirdChirp(strength) {
    if (!this.ctx || !this.layers.passaros || this.layers.passaros.hasCustom) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.02;
    const noteCount = 2 + (Math.random() < 0.45 ? 1 : 0);
    const baseFreq = 2500 + Math.random() * 1750;
    const outNode = this.layers.passaros.procGain;

    let cursor = now;
    for (let n = 0; n < noteCount; n += 1) {
      const dur = 0.085 + Math.random() * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f0 = baseFreq * (0.94 + Math.random() * 0.18);
      const f1 = f0 * (Math.random() < 0.55 ? 1.24 : 0.84);
      osc.frequency.setValueAtTime(f0, cursor);
      osc.frequency.exponentialRampToValueAtTime(Math.max(800, f1), cursor + dur * 0.72);
      osc.frequency.exponentialRampToValueAtTime(Math.max(800, f0 * 1.04), cursor + dur);

      const env = ctx.createGain();
      const amp = (0.048 + Math.random() * 0.032) * strength;
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.linearRampToValueAtTime(amp, cursor + 0.016);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

      osc.connect(env);
      env.connect(outNode);
      osc.start(cursor);
      osc.stop(cursor + dur + 0.02);
      this._trackTransient(osc, cursor + dur + 0.02);
      this._trackTransient(env, cursor + dur + 0.02);

      cursor += dur + 0.055 + Math.random() * 0.05;
    }
  }

  // Soft close-up gravel/earth footstep crunch on MAT_CAMINHO / MAT_CALCADA when camera is very close
  _triggerTrailFootstep(strength) {
    if (!this.ctx || !this.layers.trilha || !this.whiteBurstBuf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.01;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBurstBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150 + Math.random() * 550, now);
    bp.Q.setValueAtTime(1.4, now);

    const env = ctx.createGain();
    const amp = (0.032 + Math.random() * 0.018) * strength;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.layers.trilha.procGain);
    src.start(now);
    src.stop(now + 0.11);
    this._trackTransient(src, now + 0.11);
    this._trackTransient(bp, now + 0.11);
    this._trackTransient(env, now + 0.11);
  }

  // Subtle nocturnal cricket chirp trill
  _triggerCricketTrill(strength) {
    if (!this.ctx || !this.layers.noite || this.layers.noite.hasCustom) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.02;
    const pulses = 3 + (Math.random() < 0.5 ? 1 : 0);
    const freq = 3950 + Math.random() * 520;
    const panVal = (Math.random() - 0.5) * 1.15;

    let outNode = this.layers.noite.procGain;
    let panner = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panVal, now);
      panner.connect(this.layers.noite.procGain);
      outNode = panner;
    }

    let cursor = now;
    for (let p = 0; p < pulses; p += 1) {
      const pDur = 0.045;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, cursor);

      const env = ctx.createGain();
      const amp = 0.022 * strength;
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.linearRampToValueAtTime(amp, cursor + 0.009);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + pDur);

      osc.connect(env);
      env.connect(outNode);
      osc.start(cursor);
      osc.stop(cursor + pDur + 0.015);
      this._trackTransient(osc, cursor + pDur + 0.015);
      this._trackTransient(env, cursor + pDur + 0.015);

      cursor += pDur + 0.036;
    }

    if (panner) {
      this._trackTransient(panner, cursor + 0.05);
    }
  }

  // Positional organic water drop + splash burst on MAT_AGUA click (distance gain, lowpass & stereo pan)
  playWaterSplash(worldPoint, activeCam, cfg) {
    if (!this.isAudible(cfg) || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    let prox = 0.7;
    let pan = 0;
    if (worldPoint && activeCam) {
      _audioCamRight.setFromMatrixColumn(activeCam.matrixWorld, 0).normalize();
      const dist = activeCam.position.distanceTo(worldPoint);
      const t = THREE.MathUtils.clamp((dist - 1.2) / (14.0 - 1.2), 0, 1);
      prox = 1 - t * t * (3 - 2 * t);

      _audioDirVec.subVectors(worldPoint, activeCam.position);
      const len = _audioDirVec.length();
      if (len > 0.05) {
        _audioDirVec.divideScalar(len);
        const nearBlend = THREE.MathUtils.smoothstep(len, 0.25, 1.5);
        pan = THREE.MathUtils.clamp(_audioCamRight.dot(_audioDirVec) * 0.65 * nearBlend, -0.65, 0.65);
      }
    }

    const gainScale = THREE.MathUtils.lerp(0.24, 1.18, prox);
    const cutoffHz = 1100 * Math.pow(12000 / 1100, prox);

    // Positional output bus: distLP -> panner -> masterGain
    const distLp = ctx.createBiquadFilter();
    distLp.type = 'lowpass';
    distLp.frequency.setValueAtTime(cutoffHz, now);
    distLp.Q.setValueAtTime(0.55, now);

    const splashOut = distLp;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, now);
      distLp.connect(panner);
      panner.connect(this.masterGain);
      this._trackTransient(panner, now + 0.34);
    } else {
      distLp.connect(this.masterGain);
    }
    this._trackTransient(distLp, now + 0.34);

    // 1. Resonant water droplet "plop" (upward pitch chirp)
    const plopOsc = ctx.createOscillator();
    plopOsc.type = 'sine';
    const startHz = 310 + Math.random() * 75;
    const endHz = 860 + Math.random() * 180;
    plopOsc.frequency.setValueAtTime(startHz, now);
    plopOsc.frequency.exponentialRampToValueAtTime(endHz, now + 0.088);

    const plopGain = ctx.createGain();
    plopGain.gain.setValueAtTime(0.0001, now);
    plopGain.gain.linearRampToValueAtTime(0.24 * gainScale, now + 0.012);
    plopGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    plopOsc.connect(plopGain);
    plopGain.connect(splashOut);
    plopOsc.start(now);
    plopOsc.stop(now + 0.14);
    this._trackTransient(plopOsc, now + 0.14);
    this._trackTransient(plopGain, now + 0.14);

    // 2. Short filtered splash spray burst
    if (this.whiteBurstBuf) {
      const burstSrc = ctx.createBufferSource();
      burstSrc.buffer = this.whiteBurstBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1750 + Math.random() * 450, now);
      bp.frequency.exponentialRampToValueAtTime(920, now + 0.26);
      bp.Q.setValueAtTime(1.05, now);

      const burstGain = ctx.createGain();
      burstGain.gain.setValueAtTime(0.0001, now);
      burstGain.gain.linearRampToValueAtTime(0.26 * gainScale, now + 0.01);
      burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      burstSrc.connect(bp);
      bp.connect(burstGain);
      burstGain.connect(splashOut);
      burstSrc.start(now);
      burstSrc.stop(now + 0.30);
      this._trackTransient(burstSrc, now + 0.30);
      this._trackTransient(bp, now + 0.30);
      this._trackTransient(burstGain, now + 0.30);
    }
  }

  update(dt, state) {
    if (!this.isInitialized || !this.ctx || !this.isUserEnabled) return;
    const { weatherPreset, nightFactor, sunElevationDeg, activeCam, cfg, trafficActive, clayActive } = state;
    const now = this.ctx.currentTime;
    const smoothTau = 0.08;

    this.syncMasterGain(cfg, clayActive, 0.35);
    if (!cfg?.somAmbiente || !activeCam) return;

    const camPos = activeCam.position;
    _audioCamRight.setFromMatrixColumn(activeCam.matrixWorld, 0).normalize();

    const bounds = this.getModelBounds ? this.getModelBounds() : null;
    const activeBox = state.modelBox ?? bounds?.box ?? null;
    const activeRadius = state.modelRadius ?? bounds?.radius ?? 6;

    // 1. Wind / Atmosphere (global base + gentle aerial altitude breeze reinforcement)
    const wKey = weatherPreset?.key || 'breeze';
    const baseWindFreq = wKey === 'calm' ? 260 : wKey === 'windy' ? 740 : 430;
    const baseWindGain = wKey === 'calm' ? 0.055 : wKey === 'windy' ? 0.21 : 0.11;
    const groundRefY = !activeBox || activeBox.isEmpty() ? 0 : activeBox.min.y;
    const camAlt = Math.max(0, camPos.y - groundRefY);
    const aerialBoost = THREE.MathUtils.smoothstep(
      camAlt,
      Math.max(activeRadius * 0.45, 2.2),
      Math.max(activeRadius * 1.85, 9.0)
    );

    if (this.layers.vento) {
      const windFreq = baseWindFreq * (1 + aerialBoost * 0.34);
      const windTarget = baseWindGain * (1 + aerialBoost * 0.45);
      if (this.layers.vento.filter) {
        this.layers.vento.filter.frequency.setTargetAtTime(windFreq, now, smoothTau);
      }
      this.layers.vento.mixGain.gain.setTargetAtTime(windTarget, now, smoothTau);
    }

    // 2. River water (MAT_AGUA — nearest point on river/lake, proximity curve, lowpass & stereo pan)
    if (this.layers.rio) {
      if (this.sceneProfile.hasWater) {
        const sp = this._evaluateSpatial(camPos, _audioCamRight, this.sceneProfile.waterAnchors, 1.2, 14.0, 0.18);
        this.layers.rio.mixGain.gain.setTargetAtTime(0.28 * sp.gainFactor, now, smoothTau);
        this.layers.rio.distFilter.frequency.setTargetAtTime(sp.cutoffHz, now, smoothTau);
        if (this.layers.rio.panner) this.layers.rio.panner.pan.setTargetAtTime(sp.pan, now, smoothTau);
      } else {
        this.layers.rio.mixGain.gain.setTargetAtTime(0.0, now, smoothTau);
      }
    }

    // 3. Day ↔ Night + Vegetation / Canopies (Birds + Leaf rustle swell near trees)
    const isDay = sunElevationDeg > 0;
    const dayWeight = THREE.MathUtils.clamp(1 - nightFactor, 0, 1);
    const nightWeight = THREE.MathUtils.clamp(nightFactor, 0, 1);
    const foliageSp = this.sceneProfile.hasFoliage
      ? this._evaluateSpatial(camPos, _audioCamRight, this.sceneProfile.foliageAnchors, 1.2, 14.0, 0.24)
      : { dist: 8.0, prox: 0.35, gainFactor: 0.55, cutoffHz: 4200, pan: 0 };

    if (this.layers.passaros) {
      const birdsTarget = cfg.passaros ? dayWeight * 0.95 * foliageSp.gainFactor : 0.0;
      this.layers.passaros.mixGain.gain.setTargetAtTime(birdsTarget, now, smoothTau);
      this.layers.passaros.distFilter.frequency.setTargetAtTime(foliageSp.cutoffHz, now, smoothTau);
      if (this.layers.passaros.panner) this.layers.passaros.panner.pan.setTargetAtTime(foliageSp.pan, now, smoothTau);

      if (cfg.passaros && isDay && dayWeight > 0.22 && !this.layers.passaros.hasCustom) {
        this.nextBirdTimer -= dt;
        if (this.nextBirdTimer <= 0) {
          this._triggerBirdChirp(dayWeight * (0.75 + 0.35 * foliageSp.prox));
          // Slightly livelier singing when zoomed right into tree canopies
          const cadence = THREE.MathUtils.lerp(4.4, 2.2, foliageSp.prox);
          this.nextBirdTimer = cadence * (0.65 + Math.random() * 0.8);
        }
      }
    }

    if (this.layers.folhas) {
      const windMult = wKey === 'calm' ? 0.35 : wKey === 'windy' ? 1.35 : 0.80;
      const leafTarget = this.sceneProfile.hasFoliage ? 0.16 * windMult * foliageSp.prox : 0.0;
      this.layers.folhas.mixGain.gain.setTargetAtTime(leafTarget, now, smoothTau);
      this.layers.folhas.distFilter.frequency.setTargetAtTime(foliageSp.cutoffHz, now, smoothTau);
      if (this.layers.folhas.panner) this.layers.folhas.panner.pan.setTargetAtTime(foliageSp.pan, now, smoothTau);
    }

    if (this.layers.noite) {
      const nightTarget = nightWeight * 0.72;
      this.layers.noite.mixGain.gain.setTargetAtTime(nightTarget, now, smoothTau);

      if (!isDay && nightWeight > 0.35 && !this.layers.noite.hasCustom) {
        this.nextCricketTimer -= dt;
        if (this.nextCricketTimer <= 0) {
          this._triggerCricketTrill(nightWeight);
          this.nextCricketTimer = 1.9 + Math.random() * 2.6;
        }
      }
    }

    // 4. Urban Traffic (MAT_ASFALTO / ROTA_CARRO_ — grows ONLY when camera nears streets)
    if (this.layers.trafego) {
      if (this.sceneProfile.hasRoads && trafficActive) {
        const roadSp = this._evaluateSpatial(camPos, _audioCamRight, this.sceneProfile.roadAnchors, 1.2, 14.0, 0.10);
        this.layers.trafego.mixGain.gain.setTargetAtTime(0.16 * roadSp.gainFactor, now, smoothTau);
        this.layers.trafego.distFilter.frequency.setTargetAtTime(roadSp.cutoffHz, now, smoothTau);
        if (this.layers.trafego.panner) this.layers.trafego.panner.pan.setTargetAtTime(roadSp.pan, now, smoothTau);
      } else {
        this.layers.trafego.mixGain.gain.setTargetAtTime(0.0, now, smoothTau);
      }
    }

    // 5. Trail / Pedestrians close-up ambience (MAT_CAMINHO / MAT_CALCADA — audible only when close to the path)
    if (this.layers.trilha) {
      if (this.sceneProfile.hasPaths) {
        const pathSp = this._evaluateSpatial(camPos, _audioCamRight, this.sceneProfile.pathAnchors, 1.0, 7.5, 0.0);
        const walkersActive = Boolean(cfg.pedestres || cfg.animais);
        const pathGain = walkersActive ? 0.14 * pathSp.prox : 0.06 * pathSp.prox;
        this.layers.trilha.mixGain.gain.setTargetAtTime(pathGain, now, smoothTau);
        this.layers.trilha.distFilter.frequency.setTargetAtTime(pathSp.cutoffHz, now, smoothTau);
        if (this.layers.trilha.panner) this.layers.trilha.panner.pan.setTargetAtTime(pathSp.pan, now, smoothTau);

        if (walkersActive && pathSp.prox > 0.32) {
          this.nextStepTimer -= dt;
          if (this.nextStepTimer <= 0) {
            this._triggerTrailFootstep(pathSp.prox);
            this.nextStepTimer = 0.55 + Math.random() * 0.48;
          }
        }
      } else {
        this.layers.trilha.mixGain.gain.setTargetAtTime(0.0, now, smoothTau);
      }
    }
  }
}

export function createAudioEngine(options = {}) {
  return new AudioEngine(options);
}
