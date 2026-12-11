# Manual de Engenharia para Agentes — Portfólio de Arquitetura 3D

Visualizador arquitetônico 3D em Three.js com **ES Modules nativos** (sem bundler/build step), hospedável estaticamente ou via `server.ps1`. O arquivo `app.js` atua exclusivamente como orquestrador central enxuto (≤ 700 linhas), conectando os módulos especializados em `js/` e executando o loop `animate()`.

## Mapa de Módulos (`js/`)

| Módulo | Status | Responsabilidade Única |
| --- | --- | --- |
| `js/state.js` | Ativo | Contratos JSDoc (`FichaTecnica`, `CameraViewPreset`, `ProjectConfig`, `SceneContext`), `appState` e `resetDynamicState()` |
| `js/quality.js` | Ativo | Presets gráficos (`low`/`medium`/`high`), detecção automática de GPU e persistência em `localStorage` |
| `js/views.js` | Ativo | Vistas de câmera personalizadas e padrão, normalização e transições suaves com easing cúbico |
| `js/audio.js` | Ativo | Paisagem sonora espacial Web Audio (`AudioEngine`) e amostragem de âncoras 3D |
| `js/clouds.js` | Ativo | Nuvens 3D volumétricas por raymarching (Beer-Lambert) e ciclo de vida |
| `js/contours.js` | Ativo | Curvas de nível topográficas em escala real (`fwidth`) e injeção em materiais |
| `js/grass.js` | Ativo | Grama instanciada (`MAT_GRAMA`/`MAT_GRAMA_PARQUE`/`MAT_LOTE_GRADIL`), SSS solar, flores, vagalumes e achatamento |
| `js/grassExclusion.js` | Ativo | Submódulo de `js/grass.js`: área real em XZ e exclusão 2D de projeção de edificações (tufos e flores) |
| `js/lighting.js` | Ativo | Iluminação noturna (`MAT_LUZ_*`/`LUZ_`), clusterização 3D, halos ópticos, `PointLight`s e clareza de vidro |
| `js/scaleFigures.js` | Ativo | Escalas humanas, tutores/cães, gatos, ciclistas e lazer em parque (croqui/nanquim, billboarding Y) |
| `js/urbanLife.js` | Ativo | Rotas (`MAT_ASFALTO`/`CALCADA`/`CAMINHO`, `ROTA_*`), tráfego, pedestres, animais e orquestração de parque |
| `js/roadEmbellishment.js` | Ativo | Embelezamento viário procedural: detecção `MAT_ASFALTO`/`ASFALTO_LOCAL`/`CALCADA`/`CANTEIRO`/`PASSEIO_URBANO`/`JARDIM_CHUVA`/`LOTE_GRADIL` |
| `js/roadBoundary.js` | Ativo | Submódulo viário: soldagem, extração de bordas livres, encadeamento em loops e offset 2D interno com limite de miter |
| `js/roadCrosswalks.js` | Ativo | Submódulo viário: detecção de balões cul-de-sac (raio 5–18 m, exclusão 18 m), esquinas verdadeiras (`>= 4 m`) e faixas |
| `js/lotFence.js` | Ativo | Submódulo viário: gradil metálico 3D recuado em `MAT_LOTE_GRADIL` (mureta `#D8D6CF`, longarinas, montantes/barras e acesso `3,2 m`) |
| `js/rainGardenPromenade.js` | Ativo | Submódulo viário: guia nivelada (`0,03×0,10 m`), contenção e jardim de chuva central automático em `MAT_PASSEIO_URBANO` |
| `js/rainGardenVegetation.js` | Ativo | Submódulo de `js/grass.js`: vegetação densa de biorretenção (gramíneas altas, folhagens em roseta e pontos floridos) |
| `js/water.js` | Ativo | Água cristalina (`MAT_AGUA`), corte de diorama (menisco/god rays/bolhas), ripples e splash |
| `js/textures.js` | Ativo | Fachada de texturas procedurais Canvas 2D (backdrop, rocha, corte de solo e bundle compartilhado) |
| `js/roadTextures.js` | Ativo | Texturas PBR 1024×1024 seamless viárias (`MAT_ASFALTO`, `MAT_CALCADA`, `MAT_CANTEIRO`, `MAT_PASSEIO_URBANO`, `MAT_JARDIM_CHUVA`) |
| `js/urbanPromenadeShaders.js` | Ativo | Shaders PBR triplanares métricos de passeio intertravado (`MAT_PASSEIO_URBANO`) e substrato drenante (`MAT_JARDIM_CHUVA`) |
| `js/organicTextures.js` | Ativo | Ruído orgânico JS e texturas procedurais de cascas, terreno, trilhas, fumaça e folhagens cutout |
| `js/materials.js` | Ativo | Fachada do mapeamento semântico SketchUp → Three.js (`MAT_*`, prefixos, corte de solo, `dispose`) |
| `js/archMaterials.js` | Ativo | Materiais arquitetônicos PBR (`MAT_MADEIRA_RIPADO` / `MAT_LAMINADO`: texturas 1024×1024 seamless, UVs métricas e `dispose`) |
| `js/clayMaterials.js` | Ativo | Materiais base compartilhados e modo Maquete Branca dormente (`ENABLE_WHITE_MODEL = false`) |
| `js/groundShaders.js` | Ativo | Helpers GLSL triplanares, solo contínuo (`MAT_GRAMA`/`MAT_TERRENO`) e corte geológico (`MAT_CORTE_SOLO`) |
| `js/surfaceShaders.js` | Ativo | Shaders world-space de rocha (`MAT_PEDRA`), asfalto (`MAT_ASFALTO`), calçada (`MAT_CALCADA`) e trilha (`MAT_CAMINHO`) |
| `js/vegetationShaders.js` | Ativo | Shader de vento (`attachWindShader`), cascas (`MAT_TRONCO*`) e folhagens procedurais (`MAT_COPA*`) |
| `js/solar.js` | Ativo | Sistema solar 24h, iluminação/neblina, `uNightFactor`, `NORTE_`, clima e Play/Pause (`TIME_PLAY_SPEED`) |
| `js/solarArc.js` | Ativo | Heliodon 3D (arco solar, bússola, orbes Sol↔Lua) e controlador interativo de drag no canvas |
| `js/solarMath.js` | Ativo | Efeméride solar pura (NOAA/Spencer), presets de cidade/clima e normalização de ângulo `NORTE_` |
| `js/wildlife.js` | Ativo | Fauna aérea e partículas atmosféricas (bando de pássaros, borboletas diurnas e emissores de fumaça) |
| `js/siteHydrology.js` | Ativo | Mapas espaciais 128×128 de hidrologia, fluxo d'água e transição terreno/grama |
| `js/treeSoilAnalysis.js` | Ativo | Separação de componentes de troncos e `DataTexture` Float de solo orgânico sob árvores |
| `js/pathAnalysis.js` | Ativo | Máscara espacial 128×128 e atributo de borda `aEdgeDist` para trilhas `MAT_CAMINHO` |
| `js/pathBorderScatter.js` | Ativo | Tufos de grama e pedras/seixos embutidos nas margens orgânicas de `MAT_CAMINHO` |
| `js/shorelineGeometry.js` | Ativo | Geometrias procedurais ciliares (touceiras de juncos e taboas) |
| `js/shorelineScatter.js` | Ativo | Espalhamento ciliar de seixos rasos/submersos, juncos e taboas nas margens de `MAT_AGUA` |
| `js/canopyScatter.js` | Ativo | Instanciação procedural de copas folhosas (`MAT_COPA*`) e frondes pendentes de pinheiros (`MAT_COPA_PINHEIRO`) |
| `js/treeScatter.js` | Ativo | Substituição de marcadores `MAT_ARVORE_PROXY`/`ARVORE_` por 2 `InstancedMesh` (troncos `#5C4D42` + copas `#6E9A58` com vento) |
| `js/semanticProcessor.js` | Ativo | Pipeline semântico pós-enquadramento (`processSemanticModel`) e limpeza de estado dinâmico (`clearDynamicSceneState`) |
| `js/sceneController.js` | Ativo | Aplicação de `ProjectConfig`, modos visuais (tráfego, curvas, corte de solo, som) e presets de qualidade |
| `js/ui.js` | Ativo | Interface pública: lista lateral de projetos, Ficha Técnica, vistas, overlays, barra inferior e atalhos (`1–9`, `C`, `T`, `R`, `P`, `V`, `S`) |
| `js/projectLoader.js` | Ativo | Descoberta estática (`models.json` + `Projetos/<pasta>/projeto.json`), `GLTFLoader`/`DRACOLoader`, `Box3` e `disposeObject3D()` |
| `js/devPanel.js` | Ativo | Controlador do painel de curadoria `?dev=1`, exibição condicional e bindings exclusivos de UI |
| `js/devSync.js` | Ativo | Registro DOM de `#dev-panel` e sincronização bidirecional de `config`, `fichaTecnica`, Norte e Carta Solar |
| `js/devTools.js` | Ativo | Métricas `.glb`, editor de vistas (`views.js`), status DEV e persistência (`POST /api/save-config`, JSON e link público) |

## Regras de Ouro para Agentes

1. **Teto de 700 linhas por módulo — zero novos sistemas no `app.js`**
   - Todo novo sistema ou refatoração deve ir para um módulo dedicado em `js/` com no máximo **700 linhas** (divida responsabilidades se ultrapassar).
   - Receba dependências explicitamente por parâmetro (`SceneContext`, callbacks ou `appState`); nunca dependa de globais implícitos do `app.js`.
   - Ao consultar `app.js`, faça leitura cirúrgica por símbolo ou intervalo curto — **nunca leia `app.js` inteiro**.

2. **Proibição de leitura em pastas pesadas e binários**
   - **Nunca** leia, liste ou faça buscas dentro de `Versões/`, `Exemplos/` ou arquivos `.glb` em `Projetos/`, a menos que o usuário peça explicitamente.

3. **Ciclo de vida e limpeza de memória (`dispose`) obrigatórios**
   - Toda geometria, material, textura, luz, render target ou nó Web Audio criado em um módulo deve ser rastreado e liberado em `dispose()` / `onModelDisposed()` na troca de projeto ou desmontagem.
   - Nunca descarte materiais ou texturas compartilhados/reutilizáveis pertencentes ao núcleo.

4. **Compatibilidade 100% estática + `server.ps1`**
   - Use apenas **ES Modules nativos** (`import`/`export` com caminhos relativos `./js/<modulo>.js` e `importmap` em `index.html`), sem exigir npm, Node ou bundler em runtime.
   - Preserve a compatibilidade com `server.ps1` servindo `/js/*.js` com `Content-Type: application/javascript; charset=utf-8`, leitura de `Projetos/<pasta>/projeto.json` e geração do índice estático `models.json`.

5. **Versionamento enxuto e validação cirúrgica**
   - Ao alterar código ou configuração (`app.js`, `js/*.js`, `index.html`, `styles.css`, `server.ps1`), adicione um bloco curto (**máximo 5 linhas**) no topo de `CHANGELOG.md` com data, versão sequencial (`VXX`) e resumo objetivo. **Não crie nem edite `Versões/VXX.txt`.**
   - Antes de responder, valide com `node --check <arquivo>` **apenas os arquivos JS efetivamente modificados** (sem scripts longos de AST) e só conclua com código de saída `0`.

## Convenções do Projeto

- **Estrutura `Projetos/`:** cada maquete fica isolada em `Projetos/<pasta>/` contendo seu `.glb`/`.gltf` e `projeto.json` (`id`, `titulo`, `subtitulo`, `arquivo`, `fichaTecnica`, `config`), acessível por URL pública `/?projeto=<id>`.
- **Orientação Solar (`NORTE_`):** objetos SketchUp com prefixo `NORTE_` (ex.: `NORTE_Projeto` ou `NORTE_45`) calibram o Norte Verdadeiro (0°–360°) na Carta Solar Real e são ocultados na cena.
- **Sincronização de `LISTA_MATERIAIS_SKETCHUP.txt`:** **só leia ou atualize este arquivo** quando um material semântico (`MAT_*`), prefixo (`NORTE_`, `LUZ_`, `ROTA_*`), regra de substituição ou textura procedural for criado, renomeado, alterado ou removido. Quando ocorrer, mantenha: **nome exato**, **onde aplicar no SketchUp** e **efeito no Three.js**.
