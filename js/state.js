// ============================================================================
// Shared Architectural State & JSDoc Contracts (js/state.js)
// ES Module nativo sem build — fonte única de contratos para a migração gradual
// do app.js para módulos especializados em js/.
// ============================================================================

/**
 * Metadados da ficha técnica exibida para cada projeto do portfólio.
 * @typedef {Object} FichaTecnica
 * @property {string} area - Área construída ou de intervenção (ex.: "240 m²").
 * @property {string} localizacao - Cidade/estado ou endereço do projeto.
 * @property {string} pessoas - Autoria, equipe ou cliente envolvido.
 * @property {string} ano - Ano do projeto ou implantação (ex.: "2026").
 * @property {string} softwares - Softwares utilizados (ex.: "SketchUp, Three.js").
 */

/**
 * Preset de vista de câmera salvo no `projeto.json` ou capturado no modo `?dev=1`.
 * @typedef {Object} CameraViewPreset
 * @property {string} id - Identificador único da vista (slug).
 * @property {string} nome - Rótulo amigável exibido na barra de vistas.
 * @property {[number, number, number]} position - Coordenadas `[x, y, z]` da câmera em metros.
 * @property {[number, number, number]} target - Alvo `[x, y, z]` do `OrbitControls` em metros.
 * @property {number} fov - Campo de visão vertical em graus (18–85).
 * @property {number | null} hora - Hora solar fixa (0–24) associada à vista, ou `null` para manter a atual.
 */

/**
 * Modo de posicionamento solar.
 * @typedef {'livre' | 'carta'} SolarMode
 */

/**
 * Preset de clima/vento.
 * @typedef {'calmo' | 'brisa' | 'vento'} ClimatePreset
 */

/**
 * Modo de acabamento do corte de solo (diorama).
 * @typedef {'geologico' | 'liso'} SoilCutMode
 */

/**
 * Nível de qualidade gráfica (`js/quality.js`).
 * @typedef {'low' | 'medium' | 'high'} QualityTier
 */

/**
 * Configuração completa por projeto persistida em `Projetos/<pasta>/projeto.json`.
 * @typedef {Object} ProjectConfig
 * @property {number | null} norteGraus - Orientação do Norte Verdadeiro (0–359°) ou `null` para usar `NORTE_` do GLB.
 * @property {number} horaInicial - Hora solar inicial ao carregar o modelo (0–24).
 * @property {SolarMode} modoSolar - Modo de cálculo solar (`'livre'` ou `'carta'`).
 * @property {string} cidade - Chave de cidade predefinida para Carta Solar Real.
 * @property {number} latitude - Latitude geográfica em graus decimais.
 * @property {number} longitude - Longitude geográfica em graus decimais.
 * @property {ClimatePreset} clima - Intensidade de vento/atmosfera (`'calmo'`, `'brisa'`, `'vento'`).
 * @property {SoilCutMode} corteSolo - Estilo de base do solo (`'geologico'` ou `'liso'`).
 * @property {boolean} curvasNivel - Ativa renderização de curvas de nível topográficas.
 * @property {number} equidistanciaCurvas - Intervalo vertical das curvas em metros (0.5, 1, 2 ou 5).
 * @property {number} curvaMestraCada - Frequência das curvas mestras (a cada 5 ou 10 curvas).
 * @property {number} opacidadeCurvas - Opacidade das isolinhas topográficas (0–1).
 * @property {boolean} ocultarGramaCurvas - Oculta grama 3D quando as curvas de nível estão ativas.
 * @property {boolean} trafego - Ativa veículos em rotas de asfalto (`MAT_ASFALTO` / `ROTA_CARRO_`).
 * @property {number} escalaCarros - Fator de escala dos veículos.
 * @property {number} quantidadeCarros - Quantidade alvo de veículos simultâneos.
 * @property {boolean} pedestres - Ativa pedestres, ciclistas e tutores em calçadas/caminhos.
 * @property {number} escalaPedestres - Fator de escala dos pedestres.
 * @property {number} quantidadePedestres - Quantidade alvo de pedestres simultâneos.
 * @property {boolean} pessoasParque - Ativa figuras de lazer em áreas `MAT_GRAMA_PARQUE`.
 * @property {number} quantidadeParque - Quantidade alvo de grupos/figuras de parque.
 * @property {boolean} animais - Ativa animais urbanos (gatos/cães) nas rotas.
 * @property {number} escalaAnimais - Fator de escala dos animais.
 * @property {number} quantidadeAnimais - Quantidade alvo de animais simultâneos.
 * @property {boolean} vincularEscalaUrbana - Vincula escalas de carros, pedestres e animais no painel `?dev=1`.
 * @property {boolean} meioFioAtivo - Ativa meio-fio automático nas bordas livres de `MAT_CALCADA` e `MAT_CANTEIRO`.
 * @property {number} alturaMeioFio - Altura do meio-fio em metros (0.08–0.25, padrão 0.15).
 * @property {boolean} faixasPedestres - Ativa faixas de pedestres automáticas nas esquinas.
 * @property {boolean} ignorarCulDeSac - Suprime faixas de pedestres em cul-de-sacs / balões de retorno (raio 18 m).
 * @property {boolean} canteiroVivo - Ativa grama/vegetação baixa procedural em `MAT_CANTEIRO`.
 * @property {boolean} jardimChuvaPasseio - Ativa jardim de chuva central automático em `MAT_PASSEIO_URBANO`.
 * @property {number} larguraJardimPasseio - Largura do canteiro central de jardim de chuva em % do corredor (20–45, padrão 32).
 * @property {boolean} gradilAtivo - Ativa gradis metálicos procedurais nos lotes `MAT_LOTE_GRADIL`.
 * @property {number} recuoGradil - Recuo interno do gradil em relação à calçada/borda em metros (0.15–1.50, padrão 0.40).
 * @property {number} alturaGradil - Altura do gradil metálico em metros (0.80–2.20, padrão 1.20).
 * @property {boolean} portaoGradil - Abre vão de acesso de 3.2 m na testada voltada à calçada/passeio mais próximo.
 * @property {boolean} grama - Ativa grama instanciada 3D em `MAT_GRAMA` / `MAT_GRAMA_PARQUE`.
 * @property {number} alturaGrama - Multiplicador de altura das lâminas de grama (0.35–1.8).
 * @property {number} densidadeGrama - Multiplicador de densidade da grama (0.4–1.0).
 * @property {number} densidadeFlores - Multiplicador de densidade de flores na grama.
 * @property {boolean} borboletas - Ativa borboletas animadas sobre áreas verdes.
 * @property {boolean} copasProcedurais - Ativa folhagem/copas procedurais em vegetação.
 * @property {number} densidadeFolhas - Multiplicador de densidade das folhas das copas (0.25–1.0).
 * @property {boolean} arvoresProxyAtivo - Substitui marcadores `MAT_ARVORE_PROXY`/`ARVORE_` por árvores 3D instanciadas.
 * @property {number} escalaArvoresProxy - Multiplicador de escala das copas das árvores proxy (0.6–1.5, padrão 1.0).
 * @property {boolean} passaros - Ativa bandos de pássaros circulando a maquete.
 * @property {boolean} nuvens - Ativa nuvens volumétricas 3D por raymarching.
 * @property {number} quantidadeNuvens - Quantidade de nuvens na cena.
 * @property {number} escalaNuvens - Multiplicador de escala das nuvens.
 * @property {number} alturaNuvens - Multiplicador de altitude das nuvens.
 * @property {boolean} ecossistemaLeito - Ativa detalhes de fundo/corte d'água em `MAT_AGUA`.
 * @property {boolean} aguaInterativa - Ativa ondas/ripples e splash interativos na água.
 * @property {boolean} fumaca - Ativa fumaça procedural em chaminés/pontos marcados.
 * @property {boolean} somAmbiente - Ativa paisagem sonora espacial (`js/audio.js`).
 * @property {number} volumeSom - Volume mestre do som ambiente (0–1).
 * @property {number} intensidadeLuzes - Multiplicador de intensidade da iluminação noturna (0.3–2.0).
 * @property {CameraViewPreset[]} vistas - Vistas de câmera personalizadas do projeto.
 */

/**
 * Uniforms globais de shader atualizados por frame e compartilhados entre sistemas.
 * @typedef {Object} SharedAnimUniforms
 * @property {{ value: number }} uTime
 * @property {{ value: number }} uWindStrength
 * @property {{ value: import('three').Vector3 }} uSunDir
 * @property {{ value: number }} uSunWarmth
 * @property {{ value: import('three').Color }} uSunColor
 * @property {{ value: import('three').Color }} uSkyReflectColor
 * @property {{ value: number }} uGoldenFactor
 * @property {{ value: number }} uNightFactor
 * @property {{ value: number }} uClayMode
 * @property {{ value: number }} uLeafDensity
 * @property {{ value: number }} uWaterInteractive
 * @property {{ value: Array<import('three').Vector4> }} uRipples
 */

/**
 * Contexto compartilhado do motor Three.js injetado nos módulos especializados.
 * @typedef {Object} SceneContext
 * @property {import('three').Scene | null} scene - Cena principal Three.js.
 * @property {import('three').PerspectiveCamera | null} camera - Câmera perspectiva ativa.
 * @property {import('three').WebGLRenderer | null} renderer - Renderizador WebGL principal.
 * @property {Object | null} controls - Instância de `OrbitControls` associada à câmera.
 * @property {SharedAnimUniforms | null} sharedAnimUniforms - Uniforms globais dirigidos pelo loop `animate`.
 * @property {ProjectConfig} activeProjectConfig - Configuração normalizada do projeto ativo.
 * @property {QualityTier} qualityTier - Nível de qualidade gráfica atual (`'low' | 'medium' | 'high'`).
 */

/**
 * Estado dinâmico associado ao modelo `.glb` atualmente carregado.
 * @typedef {Object} DynamicSceneState
 * @property {string | null} activeProjectId - Identificador da pasta/projeto atual.
 * @property {number} activeProjectIndex - Índice do projeto ativo na lista descoberta (`-1` se nenhum).
 * @property {FichaTecnica} activeProjectFicha - Ficha técnica normalizada do projeto ativo.
 * @property {import('three').Object3D | null} currentModel - Raiz do modelo `.glb` carregado na cena.
 * @property {import('three').Box3 | null} modelBounds - Bounding box mundial do modelo ativo.
 * @property {import('three').Vector3 | null} modelSize - Dimensões (largura, altura, profundidade) do modelo.
 * @property {import('three').Vector3 | null} modelCenter - Centro geométrico mundial do modelo.
 * @property {number | null} detectedNorthDeg - Ângulo de Norte detectado via objeto `NORTE_` no `.glb`.
 * @property {number} solarHour - Hora solar corrente no visualizador (0–24).
 * @property {boolean} isTimePlaying - Indica se a passagem contínua de tempo solar está ativa.
 * @property {boolean} isWhiteModel - Indica se o modo Maquete Branca está ativo.
 * @property {boolean} isLoading - Indica carregamento de projeto em andamento.
 */

/**
 * Estado global estruturado da aplicação.
 * @typedef {Object} AppState
 * @property {SceneContext} context - Referências de longa duração do motor Three.js e qualidade.
 * @property {boolean} isDevMode - Ativo quando a URL contém `?dev=1`.
 * @property {Array<Object>} projects - Catálogo de projetos descobertos via `/api/models` ou `models.json`.
 * @property {DynamicSceneState} dynamic - Estado volátil reiniciado a cada troca de projeto.
 */

/** @type {Readonly<FichaTecnica>} */
export const DEFAULT_FICHA_TECNICA = Object.freeze({
  area: '',
  localizacao: '',
  pessoas: '',
  ano: '',
  softwares: '',
});

/** @type {Readonly<ProjectConfig>} */
export const DEFAULT_PROJECT_CONFIG = Object.freeze({
  norteGraus: null,
  horaInicial: 15.5,
  modoSolar: 'livre',
  cidade: 'umuarama',
  latitude: -23.76,
  longitude: -53.32,
  clima: 'brisa',
  corteSolo: 'geologico',
  curvasNivel: false,
  equidistanciaCurvas: 1.0,
  curvaMestraCada: 5,
  opacidadeCurvas: 0.72,
  ocultarGramaCurvas: true,
  trafego: true,
  escalaCarros: 1.0,
  quantidadeCarros: 4,
  pedestres: true,
  escalaPedestres: 1.0,
  quantidadePedestres: 10,
  pessoasParque: false,
  quantidadeParque: 12,
  animais: true,
  escalaAnimais: 1.0,
  quantidadeAnimais: 4,
  vincularEscalaUrbana: true,
  meioFioAtivo: true,
  alturaMeioFio: 0.15,
  faixasPedestres: true,
  ignorarCulDeSac: true,
  canteiroVivo: true,
  jardimChuvaPasseio: true,
  larguraJardimPasseio: 32,
  gradilAtivo: true,
  recuoGradil: 0.40,
  alturaGradil: 1.20,
  portaoGradil: true,
  grama: true,
  alturaGrama: 1.0,
  densidadeGrama: 1.0,
  densidadeFlores: 1.0,
  borboletas: true,
  copasProcedurais: true,
  densidadeFolhas: 1.0,
  arvoresProxyAtivo: true,
  escalaArvoresProxy: 1.0,
  passaros: true,
  nuvens: true,
  quantidadeNuvens: 4,
  escalaNuvens: 1.0,
  alturaNuvens: 1.0,
  ecossistemaLeito: true,
  aguaInterativa: true,
  fumaca: true,
  somAmbiente: true,
  volumeSom: 0.55,
  intensidadeLuzes: 1.0,
  vistas: Object.freeze([]),
});

/**
 * Cria uma cópia mutável segura de `FichaTecnica`.
 * @param {Partial<FichaTecnica>} [overrides]
 * @returns {FichaTecnica}
 */
export function createDefaultFichaTecnica(overrides = {}) {
  return {
    ...DEFAULT_FICHA_TECNICA,
    ...(overrides && typeof overrides === 'object' ? overrides : {}),
  };
}

/**
 * Cria uma cópia mutável segura de `ProjectConfig`, isolando o array `vistas`.
 * @param {Partial<ProjectConfig>} [overrides]
 * @returns {ProjectConfig}
 */
export function createDefaultProjectConfig(overrides = {}) {
  const src = overrides && typeof overrides === 'object' ? overrides : {};
  const vistas = Array.isArray(src.vistas)
    ? src.vistas.map((view) => ({
        ...view,
        position: Array.isArray(view?.position) ? [...view.position] : [0, 0, 0],
        target: Array.isArray(view?.target) ? [...view.target] : [0, 0, 0],
      }))
    : [];

  return {
    ...DEFAULT_PROJECT_CONFIG,
    ...src,
    vistas,
  };
}

/**
 * Cria um objeto `DynamicSceneState` limpo com valores padrão seguros.
 * @returns {DynamicSceneState}
 */
export function createDefaultDynamicState() {
  return {
    activeProjectId: null,
    activeProjectIndex: -1,
    activeProjectFicha: createDefaultFichaTecnica(),
    currentModel: null,
    modelBounds: null,
    modelSize: null,
    modelCenter: null,
    detectedNorthDeg: null,
    solarHour: DEFAULT_PROJECT_CONFIG.horaInicial,
    isTimePlaying: false,
    isWhiteModel: false,
    isLoading: false,
  };
}

/**
 * Cria um objeto `SceneContext` inicializado com valores padrão seguros.
 * @returns {SceneContext}
 */
export function createDefaultSceneContext() {
  return {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    sharedAnimUniforms: null,
    activeProjectConfig: createDefaultProjectConfig(),
    qualityTier: 'medium',
  };
}

/**
 * Estado centralizado da aplicação, pronto para adoção gradual pelos módulos de `js/`.
 * @type {AppState}
 */
export const appState = {
  context: createDefaultSceneContext(),
  isDevMode: false,
  projects: [],
  dynamic: createDefaultDynamicState(),
};

/**
 * Atualiza parcialmente as referências de `appState.context` sem substituir o objeto raiz.
 * @param {Partial<SceneContext>} partial
 * @returns {SceneContext}
 */
export function setSceneContext(partial) {
  if (partial && typeof partial === 'object') {
    Object.assign(appState.context, partial);
  }
  return appState.context;
}

/**
 * Reinicia apenas o estado dinâmico do projeto/modelo atual, preservando as
 * instâncias persistentes do motor (`scene`, `camera`, `renderer`, `controls`,
 * `sharedAnimUniforms`, `qualityTier`) e o catálogo `projects`.
 * @param {{ resetConfig?: boolean }} [options]
 * @returns {DynamicSceneState}
 */
export function resetDynamicState(options = {}) {
  const { resetConfig = false } = options;
  Object.assign(appState.dynamic, createDefaultDynamicState());

  if (resetConfig) {
    appState.context.activeProjectConfig = createDefaultProjectConfig();
  }

  return appState.dynamic;
}
