import { formatHour } from './solar.js';

// ============================================================================
// Developer Tools Submodule: Status, GLB Metrics, Views Editor & Persistence
// ES Module nativo — usado exclusivamente por js/devPanel.js (?dev=1).
// ============================================================================

const GH_TOKEN_STORAGE_KEY = 'gh_portfolio_token';
const GH_REPO_OWNER = 'TiquinhoMafioso';
const GH_REPO_NAME = 'portfolio-maquete';
const GH_REPO_BRANCH = 'main';

function readStoredGhToken() {
  try { return (window.localStorage.getItem(GH_TOKEN_STORAGE_KEY) || '').trim(); } catch { return ''; }
}

function writeStoredGhToken(token) {
  try {
    const clean = String(token || '').trim();
    if (clean) window.localStorage.setItem(GH_TOKEN_STORAGE_KEY, clean);
    else window.localStorage.removeItem(GH_TOKEN_STORAGE_KEY);
    return true;
  } catch { return false; }
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function buildGitHubContentsUrl(relPath) {
  const encodedPath = relPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `https://api.github.com/repos/${GH_REPO_OWNER}/${GH_REPO_NAME}/contents/${encodedPath}`;
}

function resolveProjectFolder(project) {
  if (project?.folder) return project.folder;
  const segs = String(project?.file || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  return segs.length >= 3 && segs[0].toLowerCase() === 'projetos' ? segs[1] : null;
}

export function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function formatCompactCount(num) {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

export function buildPublicProjectUrl(project) {
  const url = new URL(window.location.href);
  url.search = '';
  const projectKey = project?.id || project?.folder || project?.file;
  if (projectKey) {
    url.searchParams.set('projeto', projectKey);
  }
  return url.toString();
}

export async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

/**
 * Timed status message helper for the DEV footer banner.
 */
export function createDevStatusHelper(statusEl) {
  let timer = null;

  function setStatus(message, tone = '') {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.remove('is-success', 'is-error');
    if (tone === 'success') statusEl.classList.add('is-success');
    if (tone === 'error') statusEl.classList.add('is-error');

    if (timer) clearTimeout(timer);
    if (message) {
      timer = setTimeout(() => {
        if (statusEl) {
          statusEl.textContent = '';
          statusEl.classList.remove('is-success', 'is-error');
        }
        timer = null;
      }, 4500);
    }
  }

  function dispose() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return { setStatus, dispose };
}

/**
 * Reset GLB metrics display when switching projects (before model finishes loading).
 */
export function resetProjectMetaUI(devDom, project) {
  if (!project) return;
  const displayFile =
    project.arquivo || String(project.file || '').replace(/\\/g, '/').split('/').pop();
  if (devDom.metaFilename) {
    devDom.metaFilename.textContent = displayFile;
    devDom.metaFilename.title = project.file || '';
  }
  if (devDom.metaFilesize) devDom.metaFilesize.textContent = formatBytes(project.size);
  if (devDom.metaDimensions) devDom.metaDimensions.textContent = '—';
  if (devDom.metaGeometry) devDom.metaGeometry.textContent = '—';
  if (devDom.metaMaterials) devDom.metaMaterials.textContent = '—';
}

/**
 * Compute and render GLB model metrics (L×P×A proportions, meshes/tris, materials).
 */
export function extractAndRenderModelStats(devDom, modelRoot, rawSize) {
  if (!modelRoot || !rawSize) return;
  let meshCount = 0;
  let triangleCount = 0;
  const materialSet = new Set();

  modelRoot.traverse((node) => {
    if (!node.isMesh) return;
    meshCount += 1;

    const geom = node.geometry;
    if (geom) {
      if (geom.index) {
        triangleCount += geom.index.count / 3;
      } else if (geom.attributes?.position) {
        triangleCount += geom.attributes.position.count / 3;
      }
    }

    const orig = node.userData.originalMaterial ?? node.material;
    const mats = Array.isArray(orig) ? orig : [orig];
    for (const m of mats) {
      if (m) materialSet.add(m.uuid);
    }
  });

  const dimsText = `${rawSize.x.toFixed(1)} × ${rawSize.z.toFixed(1)} × ${rawSize.y.toFixed(1)}`;
  const meshLabel = meshCount === 1 ? '1 malha' : `${meshCount} malhas`;
  const triLabel = `${formatCompactCount(Math.round(triangleCount))} tris`;
  const matLabel = materialSet.size === 1 ? '1 material' : `${materialSet.size} materiais`;

  if (devDom.metaDimensions) devDom.metaDimensions.textContent = dimsText;
  if (devDom.metaGeometry) devDom.metaGeometry.textContent = `${meshLabel} · ${triLabel}`;
  if (devDom.metaMaterials) devDom.metaMaterials.textContent = matLabel;
}

/**
 * Controller for custom camera views editor list & capture/reset actions (?dev=1).
 */
export function createDevViewsController({
  devDom,
  cameraViewManager,
  getActiveProjectConfig,
  getCurrentHour,
  getViewButtonsSlot,
  onGoToView,
  onRenderPublicViewButtons,
  setDevStatus,
  listen,
}) {
  function syncActiveHighlight(viewId) {
    if (!devDom.devViewsList) return;
    const items = devDom.devViewsList.querySelectorAll('.dev-view-item');
    items.forEach((item) => {
      item.classList.toggle('is-active', viewId !== null && item.dataset.viewId === viewId);
    });
  }

  function syncProjectViewsState(focusViewId = null) {
    const cfg = getActiveProjectConfig();
    if (cfg) {
      cfg.vistas = cameraViewManager.getSerializableConfig();
    }
    onRenderPublicViewButtons();
    renderViewsList(focusViewId);
  }

  function renderViewsList(focusViewId = null) {
    if (!devDom.devViewsList) return;

    const customViews = cameraViewManager.getCustomViews();
    const isCustom = customViews.length > 0;
    const activeId = cameraViewManager.getActiveViewId();

    if (devDom.devViewsModeBadge) {
      devDom.devViewsModeBadge.textContent = isCustom ? `${customViews.length} custom` : 'Padrão';
      devDom.devViewsModeBadge.classList.toggle('is-custom', isCustom);
    }
    if (devDom.btnDevResetViews) {
      devDom.btnDevResetViews.disabled = !isCustom;
    }

    devDom.devViewsList.innerHTML = '';

    if (!isCustom) {
      const empty = document.createElement('p');
      empty.className = 'dev-views-empty';
      empty.textContent =
        'Usando as 3 vistas padrão automáticas. Capture o ângulo atual para personalizar.';
      devDom.devViewsList.appendChild(empty);
      return;
    }

    let inputToFocus = null;

    customViews.forEach((view, idx) => {
      const item = document.createElement('div');
      item.className = 'dev-view-item';
      item.dataset.viewId = view.id;
      if (activeId === view.id) {
        item.classList.add('is-active');
      }

      const topRow = document.createElement('div');
      topRow.className = 'dev-view-top';

      const idxBadge = document.createElement('span');
      idxBadge.className = 'dev-view-idx';
      idxBadge.textContent = String(idx + 1);
      idxBadge.title = idx < 9 ? `Atalho de teclado: tecla ${idx + 1}` : `Vista #${idx + 1}`;
      topRow.appendChild(idxBadge);

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'dev-view-name-input';
      nameInput.maxLength = 42;
      nameInput.value = view.nome;
      nameInput.placeholder = `Vista ${idx + 1}`;
      nameInput.setAttribute('aria-label', `Nome da vista ${idx + 1}`);

      nameInput.addEventListener('input', (event) => {
        const updated = cameraViewManager.renameView(view.id, event.target.value);
        const cfg = getActiveProjectConfig();
        if (cfg) {
          cfg.vistas = cameraViewManager.getSerializableConfig();
        }
        const slot = getViewButtonsSlot?.();
        if (updated && slot) {
          const publicBtn = slot.querySelector(`.view-btn[data-view="${CSS.escape(view.id)}"]`);
          if (publicBtn) {
            publicBtn.textContent = updated.nome;
            const shortcutPart = idx < 9 ? ` (${idx + 1})` : '';
            const hourPart =
              typeof updated.hora === 'number' ? ` · Sol ${formatHour(updated.hora)}` : '';
            publicBtn.title = `${updated.nome}${shortcutPart}${hourPart}`;
          }
        }
      });

      nameInput.addEventListener('blur', () => {
        const updated = cameraViewManager.renameView(view.id, nameInput.value);
        if (updated) {
          nameInput.value = updated.nome;
        }
        const cfg = getActiveProjectConfig();
        if (cfg) {
          cfg.vistas = cameraViewManager.getSerializableConfig();
        }
        onRenderPublicViewButtons();
      });

      nameInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          nameInput.blur();
        }
      });

      if (focusViewId && focusViewId === view.id) {
        inputToFocus = nameInput;
      }

      topRow.appendChild(nameInput);

      if (typeof view.hora === 'number' && Number.isFinite(view.hora)) {
        const hourPill = document.createElement('span');
        hourPill.className = 'dev-view-hour-pill';
        hourPill.textContent = formatHour(view.hora);
        hourPill.title = `Horário solar vinculado: ${formatHour(view.hora)}`;
        topRow.appendChild(hourPill);
      }

      const actionsRow = document.createElement('div');
      actionsRow.className = 'dev-view-actions';

      const btnGo = document.createElement('button');
      btnGo.type = 'button';
      btnGo.className = 'dev-view-btn';
      btnGo.textContent = 'Ir';
      btnGo.title = 'Pré-visualizar este enquadramento com transição suave';
      btnGo.addEventListener('click', () => {
        onGoToView(view.id, true);
      });

      const btnUpdate = document.createElement('button');
      btnUpdate.type = 'button';
      btnUpdate.className = 'dev-view-btn';
      btnUpdate.textContent = 'Atualizar';
      btnUpdate.title = 'Sobrescrever posição e alvo desta vista com a câmera atual';
      btnUpdate.addEventListener('click', () => {
        const includeHour = Boolean(devDom.devViewLinkHour?.checked);
        const updated = cameraViewManager.updateViewFromCamera(view.id, {
          includeHour,
          currentHour: getCurrentHour(),
        });
        if (updated) {
          syncProjectViewsState();
          setDevStatus(`Ângulo de "${updated.nome}" atualizado.`, 'success');
        }
      });

      const btnUp = document.createElement('button');
      btnUp.type = 'button';
      btnUp.className = 'dev-view-btn dev-view-btn-mini';
      btnUp.textContent = '↑';
      btnUp.title = 'Subir ordem da vista';
      btnUp.disabled = idx === 0;
      btnUp.addEventListener('click', () => {
        if (cameraViewManager.moveView(view.id, -1)) {
          syncProjectViewsState();
        }
      });

      const btnDown = document.createElement('button');
      btnDown.type = 'button';
      btnDown.className = 'dev-view-btn dev-view-btn-mini';
      btnDown.textContent = '↓';
      btnDown.title = 'Descer ordem da vista';
      btnDown.disabled = idx === customViews.length - 1;
      btnDown.addEventListener('click', () => {
        if (cameraViewManager.moveView(view.id, 1)) {
          syncProjectViewsState();
        }
      });

      const btnDelete = document.createElement('button');
      btnDelete.type = 'button';
      btnDelete.className = 'dev-view-btn dev-view-btn-mini dev-view-btn-danger';
      btnDelete.textContent = '×';
      btnDelete.title = 'Excluir vista';
      btnDelete.setAttribute('aria-label', `Excluir ${view.nome}`);
      btnDelete.addEventListener('click', () => {
        if (cameraViewManager.deleteView(view.id)) {
          syncProjectViewsState();
          setDevStatus(`Vista "${view.nome}" removida.`);
        }
      });

      actionsRow.append(btnGo, btnUpdate, btnUp, btnDown, btnDelete);
      item.append(topRow, actionsRow);
      devDom.devViewsList.appendChild(item);
    });

    if (inputToFocus) {
      requestAnimationFrame(() => {
        inputToFocus.focus();
        inputToFocus.select();
      });
    }
  }

  function bindControls() {
    listen(devDom.btnDevCaptureView, 'click', () => {
      const includeHour = Boolean(devDom.devViewLinkHour?.checked);
      const created = cameraViewManager.captureCurrentView({
        includeHour,
        currentHour: getCurrentHour(),
      });
      if (!created) {
        setDevStatus('Limite máximo de 12 vistas personalizadas atingido.', 'error');
        return;
      }
      syncProjectViewsState(created.id);
      setDevStatus(`Vista "${created.nome}" capturada. Clique em Salvar para gravar.`, 'success');
    });

    listen(devDom.btnDevResetViews, 'click', () => {
      cameraViewManager.restoreDefaultViews();
      syncProjectViewsState();
      setDevStatus('Vistas padrão restauradas. Clique em Salvar para gravar.', 'success');
    });
  }

  return {
    syncActiveHighlight,
    syncProjectViewsState,
    renderViewsList,
    bindControls,
  };
}

/**
 * Controller for DEV persistence actions (Save to projeto.json, Copy JSON, Copy/Open public link).
 */
export function createDevPersistenceController({
  devDom,
  getActiveProject,
  getActiveProjectConfig,
  setActiveProjectConfig,
  getActiveProjectFicha,
  normalizeProjectConfig,
  normalizeFichaTecnica,
  formatDisplayName,
  getSolarPersistableSnapshot,
  getViewsSerializableConfig,
  setDevStatus,
  listen,
}) {
  function buildPersistableFichaSnapshot() {
    const norm = normalizeFichaTecnica(getActiveProjectFicha());
    const out = {};
    if (norm.area) out.area = norm.area;
    if (norm.localizacao) out.localizacao = norm.localizacao;
    if (norm.pessoas) out.pessoas = norm.pessoas;
    if (norm.ano) out.ano = norm.ano;
    if (norm.softwares) out.softwares = norm.softwares;
    return out;
  }

  function buildPersistableConfigSnapshot() {
    const currentCfg = getActiveProjectConfig();
    return normalizeProjectConfig({
      ...currentCfg,
      ...getSolarPersistableSnapshot(currentCfg.norteGraus, devDom.solarNorthSlider?.value),
      vistas: getViewsSerializableConfig(),
    });
  }

  function buildProjetoJsonObject(project, configSnapshot, fichaSnapshot) {
    const baseFile =
      project.arquivo || String(project.file || '').replace(/\\/g, '/').split('/').pop();
    return {
      id:
        project.id ||
        project.folder ||
        formatDisplayName(baseFile).toLowerCase().replace(/\s+/g, '-'),
      titulo: project.titulo || project.name,
      ...(project.subtitulo ? { subtitulo: project.subtitulo } : {}),
      arquivo: baseFile,
      ...(Object.keys(fichaSnapshot).length > 0 ? { fichaTecnica: fichaSnapshot } : {}),
      config: configSnapshot,
    };
  }

  function syncGhTokenButtonUI() {
    if (!devDom.btnDevGhToken) return;
    const hasToken = Boolean(readStoredGhToken());
    devDom.btnDevGhToken.textContent = hasToken
      ? 'Token GitHub salvo · Trocar / Limpar'
      : 'Configurar token GitHub';
  }

  function promptForGhToken(isManagingExisting = false) {
    const existing = readStoredGhToken();
    const message = isManagingExisting && existing
      ? 'Token GitHub ativo no localStorage.\nDigite um novo Personal Access Token para trocar, ou deixe em branco e clique OK para LIMPAR:'
      : 'Servidor local indisponível.\nInforme seu Personal Access Token (PAT) do GitHub para salvar direto no repositório (salvo apenas no localStorage deste navegador):';
    const entered = window.prompt(message, '');
    if (entered === null) return { cancelled: true, token: existing };

    const clean = entered.trim();
    writeStoredGhToken(clean);
    syncGhTokenButtonUI();
    return { cancelled: false, token: clean };
  }

  async function saveViaGitHubApi(project, configSnapshot, fichaSnapshot) {
    const folder = resolveProjectFolder(project);
    if (!folder) {
      throw new Error('Pasta do projeto não identificada para envio ao GitHub.');
    }

    let token = readStoredGhToken();
    if (!token) {
      const promptResult = promptForGhToken(false);
      if (promptResult.cancelled || !promptResult.token) {
        setDevStatus('Salvamento cancelado. Use "Copiar JSON" ou configure o token GitHub.', 'error');
        return false;
      }
      token = promptResult.token;
    }

    const relPath = `Projetos/${folder}/projeto.json`;
    const apiUrl = buildGitHubContentsUrl(relPath);
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };

    setDevStatus(`Salvando ${relPath} direto no GitHub...`);

    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(GH_REPO_BRANCH)}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    let currentSha;
    if (getRes.ok) {
      const fileData = await getRes.json();
      currentSha = fileData?.sha;
    } else if (getRes.status === 401 || getRes.status === 403) {
      throw new Error(`Token GitHub sem permissão (HTTP ${getRes.status}). Clique em "Trocar / Limpar".`);
    } else if (getRes.status !== 404) {
      throw new Error(`Erro ao consultar arquivo no GitHub (HTTP ${getRes.status}).`);
    }

    const projetoJsonObj = buildProjetoJsonObject(project, configSnapshot, fichaSnapshot);
    const contentText = `${JSON.stringify(projetoJsonObj, null, 2)}\n`;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `chore(portfolio): atualizar ${relPath}`,
        content: encodeUtf8Base64(contentText),
        branch: GH_REPO_BRANCH,
        ...(currentSha ? { sha: currentSha } : {}),
      }),
    });

    if (!putRes.ok) {
      if (putRes.status === 401 || putRes.status === 403) {
        throw new Error(`Token GitHub inválido ou sem permissão (HTTP ${putRes.status}).`);
      }
      throw new Error(`Falha ao enviar para o GitHub (HTTP ${putRes.status}).`);
    }

    setDevStatus(`Salvo direto no GitHub (${relPath}).`, 'success');
    return true;
  }

  async function saveActiveProjectConfig() {
    const project = getActiveProject();
    if (!project) return;

    const configSnapshot = buildPersistableConfigSnapshot();
    const fichaSnapshot = buildPersistableFichaSnapshot();
    setActiveProjectConfig(normalizeProjectConfig(configSnapshot));
    project.config = normalizeProjectConfig(configSnapshot);
    project.fichaTecnica = { ...fichaSnapshot };

    if (devDom.btnDevSave) devDom.btnDevSave.disabled = true;
    setDevStatus(
      project.folder
        ? `Salvando em Projetos/${project.folder}/projeto.json...`
        : 'Salvando configuração do projeto...'
    );

    try {
      const response = await fetch('/api/save-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: project.id || project.folder || undefined,
          folder: project.folder || undefined,
          file: project.file,
          arquivo: project.arquivo || undefined,
          titulo: project.titulo || project.name,
          name: project.name,
          size: project.size ?? undefined,
          fichaTecnica: fichaSnapshot,
          config: configSnapshot,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();
      if (!result?.ok) {
        throw new Error(result?.error || 'Erro ao salvar.');
      }

      const targetLabel =
        result.projetoJson ||
        (project.folder ? `Projetos/${project.folder}/projeto.json` : 'projeto.json');
      setDevStatus(`Salvo em ${targetLabel} e models.json.`, 'success');
    } catch (localErr) {
      console.warn('Servidor local indisponível para /api/save-config, tentando GitHub API:', localErr);
      try {
        await saveViaGitHubApi(project, configSnapshot, fichaSnapshot);
      } catch (ghErr) {
        console.warn('Falha ao salvar via GitHub API:', ghErr);
        setDevStatus(
          ghErr?.message || 'Falha ao salvar no GitHub. Use "Copiar JSON" para colar em projeto.json.',
          'error'
        );
      }
    } finally {
      if (devDom.btnDevSave) devDom.btnDevSave.disabled = false;
    }
  }

  async function copyActiveProjectJson() {
    const project = getActiveProject();
    if (!project) return;

    const fichaSnapshot = buildPersistableFichaSnapshot();
    const projetoJsonObj = buildProjetoJsonObject(
      project,
      buildPersistableConfigSnapshot(),
      fichaSnapshot
    );

    try {
      await copyTextToClipboard(JSON.stringify(projetoJsonObj, null, 2));
      setDevStatus('projeto.json copiado para a área de transferência.', 'success');
    } catch {
      setDevStatus('Não foi possível copiar o JSON automaticamente.', 'error');
    }
  }

  function bindControls() {
    syncGhTokenButtonUI();
    listen(devDom.btnDevSave, 'click', saveActiveProjectConfig);
    listen(devDom.btnDevCopyJson, 'click', copyActiveProjectJson);
    listen(devDom.btnDevGhToken, 'click', () => {
      const hadToken = Boolean(readStoredGhToken());
      const res = promptForGhToken(hadToken);
      if (res.cancelled) return;
      if (res.token) {
        setDevStatus(
          hadToken ? 'Token GitHub atualizado no localStorage.' : 'Token GitHub salvo no localStorage.',
          'success'
        );
      } else {
        setDevStatus('Token GitHub removido do localStorage.');
      }
    });

    listen(devDom.btnDevCopyPublic, 'click', async () => {
      const project = getActiveProject();
      if (!project) return;
      const url = buildPublicProjectUrl(project);
      try {
        await copyTextToClipboard(url);
        setDevStatus('Link público copiado para a área de transferência.', 'success');
      } catch {
        setDevStatus('Não foi possível copiar o link automaticamente.', 'error');
      }
    });

    listen(devDom.btnDevOpenPublic, 'click', () => {
      const project = getActiveProject();
      if (!project) return;
      const url = buildPublicProjectUrl(project);
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  }

  return {
    buildPersistableFichaSnapshot,
    buildPersistableConfigSnapshot,
    saveActiveProjectConfig,
    copyActiveProjectJson,
    bindControls,
  };
}
