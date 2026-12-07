// ============================================================================
// Public UI, Sidebar, Ficha Técnica, Dock Listeners & Shortcuts (js/ui.js)
// ES Module nativo — encapsula toda a interface pública do portfólio 3D.
// ============================================================================

import { QUALITY_PRESETS, getNextQualityTier } from './quality.js';
import { formatHour } from './solar.js';

export function createDomRefs() {
  return {
    viewport: document.querySelector('.viewport'),
    container: document.getElementById('canvas-container'),
    sidebar: document.getElementById('sidebar'),
    backdrop: document.getElementById('sidebar-backdrop'),
    menuToggle: document.getElementById('menu-toggle'),
    menuClose: document.getElementById('menu-close'),
    projectList: document.getElementById('project-list'),
    projectCount: document.getElementById('project-count'),
    mobileProjectName: document.getElementById('mobile-project-name'),
    viewportIndex: document.getElementById('viewport-project-index'),
    viewportTitle: document.getElementById('viewport-project-title'),
    infoPanel: document.getElementById('info-panel'),
    infoToggle: document.getElementById('info-toggle'),
    infoIndex: document.getElementById('info-index'),
    infoName: document.getElementById('info-name'),
    fichaArea: document.getElementById('ficha-area'),
    fichaLocalizacao: document.getElementById('ficha-localizacao'),
    fichaPessoas: document.getElementById('ficha-pessoas'),
    fichaAno: document.getElementById('ficha-ano'),
    fichaSoftwares: document.getElementById('ficha-softwares'),
    shortcutViewsHint: document.getElementById('shortcut-views-hint'),
    viewButtonsSlot: document.getElementById('view-buttons-slot'),
    btnResetCamera: document.getElementById('btn-reset-camera'),
    btnModeFree: document.getElementById('btn-mode-free'),
    btnModeReal: document.getElementById('btn-mode-real'),
    solarPanel: document.getElementById('solar-panel'),
    solarPanelToggle: document.getElementById('solar-panel-toggle'),
    solarPhaseBadge: document.getElementById('solar-phase-badge'),
    solarReadout: document.getElementById('solar-readout'),
    solarLocationReadonly: document.getElementById('solar-location-readonly'),
    solarTimeSlider: document.getElementById('solar-time-slider'),
    solarTimeValue: document.getElementById('solar-time-value'),
    solarDate: document.getElementById('solar-date'),
    solarDateChips: Array.from(document.querySelectorAll('.solar-chip')),
    solarStatusNote: document.getElementById('solar-status-note'),
    btnSolarArc: document.getElementById('btn-solar-arc'),
    btnPlayTime: document.getElementById('btnPlayTime'),
    timeSlider: document.getElementById('time-slider'),
    timeValue: document.getElementById('time-value'),
    btnWeather: document.getElementById('btn-weather'),
    weatherLabel: document.getElementById('weather-label'),
    btnSoilMode: document.getElementById('btn-soil-mode'),
    soilModeLabel: document.getElementById('soil-mode-label'),
    btnTraffic: document.getElementById('btn-traffic'),
    trafficLabel: document.getElementById('traffic-label'),
    btnQuality: document.getElementById('btn-quality'),
    qualityLabel: document.getElementById('quality-label'),
    btnAudio: document.getElementById('btn-audio'),
    audioLabel: document.getElementById('audio-label'),
    btnContours: document.getElementById('btn-contours'),
    dockDividerClay: document.getElementById('dock-divider-clay'),
    btnClayMode: document.getElementById('btn-clay-mode'),
    clayModeLabel: document.getElementById('clay-mode-label'),
    infoShortcuts: document.getElementById('info-shortcuts'),
    loaderOverlay: document.getElementById('loader-overlay'),
    loaderBar: document.getElementById('loader-bar'),
    loaderPercent: document.getElementById('loader-percent'),
    loaderName: document.getElementById('loader-name'),
    statusOverlay: document.getElementById('status-overlay'),
    statusTitle: document.getElementById('status-title'),
    statusMessage: document.getElementById('status-message'),
  };
}

export function normalizeFichaTecnica(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const toCleanStr = (val) => (val === null || val === undefined ? '' : String(val).trim());
  const area = toCleanStr(src.area);
  const localizacao = toCleanStr(src.localizacao ?? src.local);
  const pessoas = toCleanStr(src.pessoas ?? src.autoria);
  const ano = toCleanStr(src.ano);
  const softwares = toCleanStr(src.softwares);
  return { area, localizacao, pessoas, ano, softwares };
}

export function formatFichaArea(rawArea) {
  const clean = rawArea === null || rawArea === undefined ? '' : String(rawArea).trim();
  if (!clean) return '—';
  if (/m²/i.test(clean)) return clean;
  if (/^\d+(?:[.,]\d+)?$/.test(clean)) return `${clean} m²`;
  return clean;
}

export function formatFichaValue(rawVal) {
  const clean = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
  return clean || '—';
}

function formatIndexDefault(index) {
  return String(index + 1).padStart(2, '0');
}

export function createPublicUIController({
  dom,
  isDevMode = false,
  enableWhiteModel = false,
  formatIndex = formatIndexDefault,
  cameraViewManager,
  solarSystem,
  qualityController,
  audioEngine,
  getActiveProjectConfig,
  onSelectProject,
  onActiveFichaChanged,
  onGoToView,
  onResetCamera,
  onToggleTraffic,
  onToggleContours,
  onToggleAudio,
  onToggleSoilCut,
  onToggleClayMode,
}) {
  const cleanupListeners = [];

  function listen(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    cleanupListeners.push(() => target.removeEventListener(type, handler, options));
  }

  function showLoader(projectName) {
    dom.statusOverlay?.classList.add('hidden');
    if (dom.loaderName) dom.loaderName.textContent = projectName;
    if (dom.loaderPercent) dom.loaderPercent.textContent = '0%';
    if (dom.loaderBar) {
      dom.loaderBar.classList.remove('indeterminate');
      dom.loaderBar.style.width = '0%';
    }
    dom.loaderOverlay?.classList.remove('hidden');
  }

  function updateLoaderProgress(loaded, total) {
    if (!dom.loaderBar || !dom.loaderPercent) return;
    if (total && total > 0) {
      const pct = Math.min(100, Math.round((loaded / total) * 100));
      dom.loaderBar.classList.remove('indeterminate');
      dom.loaderBar.style.width = `${pct}%`;
      dom.loaderPercent.textContent = `${pct}%`;
    } else {
      dom.loaderBar.classList.add('indeterminate');
      dom.loaderPercent.textContent = '...';
    }
  }

  function hideLoader() {
    dom.loaderOverlay?.classList.add('hidden');
  }

  function showStatus(title, message) {
    hideLoader();
    if (dom.statusTitle) dom.statusTitle.textContent = title;
    if (dom.statusMessage) dom.statusMessage.textContent = message;
    dom.statusOverlay?.classList.remove('hidden');
  }

  function setSidebarOpen(open) {
    dom.sidebar?.classList.toggle('open', open);
    dom.backdrop?.classList.toggle('open', open);
    dom.menuToggle?.setAttribute('aria-expanded', String(open));
  }

  function setInfoPanelCollapsed(collapsed) {
    dom.infoPanel?.classList.toggle('collapsed', collapsed);
    dom.infoToggle?.setAttribute('aria-expanded', String(!collapsed));
  }

  function setActiveViewButton(viewKey) {
    if (!dom.viewButtonsSlot) return;
    const buttons = dom.viewButtonsSlot.querySelectorAll('.view-btn');
    buttons.forEach((btn) => {
      const isActive = viewKey !== null && btn.dataset.view === viewKey;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  function renderPublicViewButtons() {
    if (!dom.viewButtonsSlot) return;
    const views = cameraViewManager.getEffectiveViews();
    const activeId = cameraViewManager.getActiveViewId();

    dom.viewButtonsSlot.innerHTML = '';
    views.forEach((view, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-btn view-btn';
      btn.dataset.view = view.id;
      const isActive = activeId !== null && view.id === activeId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
      btn.textContent = view.nome;

      const shortcutPart = idx < 9 ? ` (${idx + 1})` : '';
      const hourPart =
        typeof view.hora === 'number' && Number.isFinite(view.hora)
          ? ` · Sol ${formatHour(view.hora)}`
          : '';
      btn.title = `${view.nome}${shortcutPart}${hourPart}`;

      btn.addEventListener('click', () => {
        onGoToView(view.id, true);
      });
      dom.viewButtonsSlot.appendChild(btn);
    });

    if (dom.shortcutViewsHint) {
      const shortcutMax = Math.min(views.length, 9);
      dom.shortcutViewsHint.textContent = shortcutMax <= 1 ? '1: vista' : `1–${shortcutMax}: vistas`;
    }
  }

  function renderProjectList(projects) {
    if (!dom.projectList) return;
    dom.projectList.innerHTML = '';
    if (dom.projectCount) dom.projectCount.textContent = String(projects.length);

    projects.forEach((project, index) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'project-btn';
      button.dataset.index = String(index);

      const idxSpan = document.createElement('span');
      idxSpan.className = 'project-index';
      idxSpan.textContent = formatIndex(index);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'project-name';
      nameSpan.textContent = project.name;

      button.append(idxSpan, nameSpan);
      button.addEventListener('click', () => {
        onSelectProject(index);
        setSidebarOpen(false);
      });

      li.appendChild(button);
      dom.projectList.appendChild(li);
    });
  }

  function renderFichaTecnica(fichaTecnica) {
    const norm = normalizeFichaTecnica(fichaTecnica);
    if (dom.fichaArea) dom.fichaArea.textContent = formatFichaArea(norm.area);
    if (dom.fichaLocalizacao) dom.fichaLocalizacao.textContent = formatFichaValue(norm.localizacao);
    if (dom.fichaPessoas) dom.fichaPessoas.textContent = formatFichaValue(norm.pessoas);
    if (dom.fichaAno) dom.fichaAno.textContent = formatFichaValue(norm.ano);
    if (dom.fichaSoftwares) dom.fichaSoftwares.textContent = formatFichaValue(norm.softwares);
    return norm;
  }

  function updateActiveUI(project, index) {
    if (!project) return null;

    if (dom.projectList) {
      const buttons = dom.projectList.querySelectorAll('.project-btn');
      buttons.forEach((btn, idx) => {
        const isActive = idx === index;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-current', isActive ? 'true' : 'false');
        if (isActive) {
          const nameEl = btn.querySelector('.project-name');
          if (nameEl) nameEl.textContent = project.name;
        }
      });
    }

    const idxText = formatIndex(index);
    if (dom.viewportIndex) dom.viewportIndex.textContent = idxText;
    if (dom.viewportTitle) dom.viewportTitle.textContent = project.name;
    if (dom.mobileProjectName) dom.mobileProjectName.textContent = project.name;
    if (dom.infoIndex) dom.infoIndex.textContent = idxText;
    if (dom.infoName) dom.infoName.textContent = project.name;

    const normalizedFicha = renderFichaTecnica(project.fichaTecnica);
    onActiveFichaChanged?.(normalizedFicha, project);
    return normalizedFicha;
  }

  function syncQualityButtonUI() {
    if (!dom.btnQuality) return;
    const preset = qualityController.getPreset();
    const nextPreset = QUALITY_PRESETS[getNextQualityTier(preset.id)] || QUALITY_PRESETS.medium;
    dom.btnQuality.dataset.quality = preset.id;
    if (dom.qualityLabel) {
      dom.qualityLabel.textContent = preset.shortLabel;
    }
    const tooltip = `Qualidade gráfica: ${preset.label} — ${preset.description} Clique para alternar para ${nextPreset.label}.`;
    dom.btnQuality.title = tooltip;
    dom.btnQuality.setAttribute(
      'aria-label',
      `Qualidade gráfica: ${preset.label}. Clique para alternar para ${nextPreset.label}`
    );
  }

  function syncAudioButtonUI() {
    if (!dom.btnAudio) return;
    const cfg = getActiveProjectConfig();
    const enabledInProject = Boolean(cfg?.somAmbiente);
    dom.btnAudio.classList.toggle('hidden', !enabledInProject);
    const isOn = enabledInProject && audioEngine.isUserEnabled;
    dom.btnAudio.classList.toggle('active', isOn);
    dom.btnAudio.setAttribute('aria-pressed', String(isOn));
    dom.btnAudio.title = isOn
      ? 'Som ambiente: ativado (atalho S)'
      : 'Som ambiente: silenciado (atalho S)';
    dom.btnAudio.setAttribute(
      'aria-label',
      isOn ? 'Silenciar paisagem sonora ambiente (atalho S)' : 'Ativar paisagem sonora ambiente (atalho S)'
    );
    if (dom.audioLabel) {
      dom.audioLabel.textContent = isOn ? 'Som on' : 'Som';
    }
  }

  function syncTrafficButtonUI(isTrafficEnabled) {
    if (dom.trafficLabel) {
      dom.trafficLabel.textContent = isTrafficEnabled ? 'Tráfego' : 'Tráfego off';
    }
    if (dom.btnTraffic) {
      dom.btnTraffic.classList.toggle('active', isTrafficEnabled);
      dom.btnTraffic.setAttribute('aria-pressed', String(isTrafficEnabled));
    }
  }

  function syncContoursButtonUI(isContoursEnabled) {
    if (dom.btnContours) {
      dom.btnContours.classList.toggle('active', isContoursEnabled);
      dom.btnContours.setAttribute('aria-pressed', String(isContoursEnabled));
    }
  }

  function syncSoilModeButtonUI(isSoilGeological) {
    if (dom.soilModeLabel) {
      dom.soilModeLabel.textContent = isSoilGeological ? 'Perfil geológico' : 'Base lisa';
    }
    if (dom.btnSoilMode) {
      dom.btnSoilMode.classList.toggle('active', isSoilGeological);
      dom.btnSoilMode.setAttribute('aria-pressed', String(isSoilGeological));
    }
  }

  function syncClayModeButtonUI(isClayMode) {
    dom.btnClayMode?.classList.toggle('active', isClayMode);
    dom.btnClayMode?.setAttribute('aria-pressed', String(isClayMode));
  }

  function initDormantWhiteModelUI() {
    if (!enableWhiteModel) {
      if (dom.btnClayMode) dom.btnClayMode.hidden = true;
      if (dom.dockDividerClay) dom.dockDividerClay.hidden = true;
      return;
    }
    if (dom.btnClayMode) dom.btnClayMode.hidden = false;
    if (dom.dockDividerClay) dom.dockDividerClay.hidden = false;
    if (dom.infoShortcuts && !dom.infoShortcuts.querySelector('[data-shortcut="clay"]')) {
      const clayHint = document.createElement('span');
      clayHint.dataset.shortcut = 'clay';
      clayHint.textContent = 'M: maquete';
      dom.infoShortcuts.appendChild(clayHint);
    }
  }

  function setEmptyProjectsState(modelsFolder) {
    if (dom.viewportTitle) dom.viewportTitle.textContent = 'Nenhum projeto';
    if (dom.mobileProjectName) dom.mobileProjectName.textContent = 'Nenhum projeto';
    showStatus(
      'Nenhum arquivo .glb encontrado',
      `Adicione arquivos .glb na pasta "${modelsFolder}" e recarregue a página.`
    );
  }

  function bindControls() {
    // Public Solar (Carta Solar / Modo Livre / Hora / Play/Pause) & Weather (Brisa) dock controls
    solarSystem.bindControls();

    // Public bottom dock & top quick-action buttons
    listen(dom.btnResetCamera, 'click', () => onResetCamera(true));
    listen(dom.btnSoilMode, 'click', () => onToggleSoilCut());
    listen(dom.btnTraffic, 'click', () => onToggleTraffic());
    listen(dom.btnQuality, 'click', () => qualityController.cycleTier());
    listen(dom.btnAudio, 'click', () => onToggleAudio());
    listen(dom.btnContours, 'click', () => onToggleContours());
    listen(dom.btnClayMode, 'click', () => onToggleClayMode());

    // Mobile sidebar drawer & Ficha Técnica panel toggle
    listen(dom.menuToggle, 'click', () => {
      const isOpen = dom.sidebar?.classList.contains('open') ?? false;
      setSidebarOpen(!isOpen);
    });
    listen(dom.menuClose, 'click', () => setSidebarOpen(false));
    listen(dom.backdrop, 'click', () => setSidebarOpen(false));
    listen(dom.infoToggle, 'click', () => {
      const isCollapsed = dom.infoPanel?.classList.contains('collapsed') ?? false;
      setInfoPanelCollapsed(!isCollapsed);
    });

    // Public keyboard shortcuts (1–3 / 1–9, C, T, R, P, V, S, Escape)
    listen(window, 'keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (/^[1-9]$/.test(event.key)) {
        cameraViewManager.goToViewByIndex(Number(event.key) - 1, true);
        return;
      }

      switch (event.key) {
        case 'Escape':
          setSidebarOpen(false);
          break;
        case 'r':
        case 'R':
          onResetCamera(true);
          break;
        case 'c':
        case 'C':
          onToggleContours();
          break;
        case 'm':
        case 'M':
          if (enableWhiteModel) {
            onToggleClayMode();
          }
          break;
        case 'g':
        case 'G':
          if (isDevMode) {
            onToggleSoilCut();
          }
          break;
        case 't':
        case 'T':
          onToggleTraffic();
          break;
        case 'v':
        case 'V':
          solarSystem.cycleWeatherPreset();
          break;
        case 'p':
        case 'P':
          solarSystem.toggleTimePlaying();
          break;
        case 's':
        case 'S':
          onToggleAudio();
          break;
        default:
          break;
      }
    });
  }

  function dispose() {
    while (cleanupListeners.length > 0) {
      const off = cleanupListeners.pop();
      off();
    }
  }

  return {
    bindControls,
    dispose,
    showLoader,
    updateLoaderProgress,
    hideLoader,
    showStatus,
    setSidebarOpen,
    setInfoPanelCollapsed,
    setActiveViewButton,
    renderPublicViewButtons,
    renderProjectList,
    renderFichaTecnica,
    updateActiveUI,
    syncQualityButtonUI,
    syncAudioButtonUI,
    syncTrafficButtonUI,
    syncContoursButtonUI,
    syncSoilModeButtonUI,
    syncClayModeButtonUI,
    initDormantWhiteModelUI,
    setEmptyProjectsState,
  };
}
