# Changelog

## V21 — 2026-12-11
- Criado `js/grassExclusion.js` e atualizado `js/grass.js` / `js/semanticProcessor.js` para garantir que `MAT_LOTE_GRADIL` receba exatamente o mesmo espalhamento 3D de grama/flores/vagalumes de `MAT_GRAMA` com densidade proporcional à área real em XZ (`computeUpwardSurfaceAreaXZ`), recuo de bordas contra calçadas, passeios, asfalto, canteiros e jardins de chuva, e exclusão automática de tufos e flores dentro da projeção 2D (XZ) das edificações (com suavização junto às paredes e proteção contra bases enterradas).

## V20 — 2026-12-11
- Criado `js/treeScatter.js` para detecção automática de marcadores `MAT_ARVORE_PROXY` e prefixo `ARVORE_` no `.glb` (com separação de malhas fundidas por componentes conectados), extração da base `(x, y_min, z)` e altura total, ocultação das malhas proxy e substituição por 2 `InstancedMesh` consolidadas (troncos `#5C4D42` + copas orgânicas low-poly `#6E9A58` com variação via `instanceColor`, rotação Y aleatória, `castShadow`/`receiveShadow` e vento via `attachWindShader`).
- Integrado `treeScatterSystem` ao ciclo de vida em `js/projectLoader.js`, `js/semanticProcessor.js`, `js/sceneController.js` e `app.js`, com descarte completo em `onModelDisposed()`.
- Adicionados os controles **Árvores dos marcadores** (`arvoresProxyAtivo`, padrão `true`) e **Escala das copas** (`escalaArvoresProxy`, `0,6–1,5`, padrão `1,0`) no painel `?dev=1` e persistência em `ProjectConfig` (`js/state.js`, `js/devPanel.js`, `js/devSync.js`, `index.html`, `LISTA_MATERIAIS_SKETCHUP.txt`).

## V19 — 2026-12-11
- Adicionado suporte a `MAT_LOTE_GRADIL` com superfície PBR triplanar e espalhamento de grama 100% contínuos com `MAT_GRAMA` (`js/materials.js`, `js/semanticProcessor.js`, `js/grass.js`).
- Criado `js/lotFence.js` e adicionado offset 2D interno com limite de miter em `js/roadBoundary.js` integrados a `js/roadEmbellishment.js`: mureta baixa de concreto (`#D8D6CF`, `0,12×0,12 m`), longarinas horizontais consolidadas em aço grafite (`#2B2E33`, `metalness 0,65`, `roughness 0,45`), `InstancedMesh` de montantes (`2,0 m`) e barras verticais (`0,14 m`) conformados ao relevo via raycast vertical e abertura opcional de `3,2 m` na testada voltada à calçada/passeio mais próximo.
- Adicionados os controles `gradilAtivo` (`true`), `recuoGradil` (`0,15–1,50 m`, padrão `0,40 m`), `alturaGradil` (`0,80–2,20 m`, padrão `1,20 m`) e `portaoGradil` (`true`) no painel `?dev=1` com atualização ao vivo e persistência em `ProjectConfig` (`js/state.js`, `js/devPanel.js`, `js/devSync.js`, `index.html`, `LISTA_MATERIAIS_SKETCHUP.txt`).

## V18 — 2026-12-11
- Implementado filtro automático de cul-de-sacs em `js/roadCrosswalks.js` (extraindo utilitários de borda para `js/roadBoundary.js`): detecção de balões de retorno (`>= 4` segmentos com variação angular uniforme e ajuste circular Kåsa entre `5,0 m` e `18,0 m`), zona de exclusão de `18,0 m` a partir do centro do balão e validação de esquina verdadeira (ambos os segmentos adjacentes de `MAT_CALCADA` com `>= 4,0 m` cruzando boca de via válida).
- Registrado `MAT_ASFALTO_LOCAL` (`js/roadTextures.js`, `js/materials.js`, `js/roadEmbellishment.js`) com o mesmo shader/textura PBR triplanar de `MAT_ASFALTO`, mas completamente ignorado por `js/roadCrosswalks.js`.
- Adicionado o toggle **Ignorar faixas em cul-de-sacs** (`ignorarCulDeSac`, padrão `true`) com reconstrução ao vivo na seção Urbanismo do `?dev=1` e persistência em `ProjectConfig` (`js/state.js`, `js/devPanel.js`, `js/devSync.js`, `index.html`, `LISTA_MATERIAIS_SKETCHUP.txt`).

## V17 — 2026-12-11
- Adicionado suporte completo a `MAT_PASSEIO_URBANO` (piso intertravado permeável espinha-de-peixe `#C4B8A6`, `roughness` ~`0,86`, juntas drenantes escuras) e `MAT_JARDIM_CHUVA` (substrato drenante de solo orgânico escuro + seixos/brita) em `js/roadTextures.js`, `js/urbanPromenadeShaders.js`, `js/materials.js` e `js/semanticProcessor.js`.
- Criados `js/rainGardenPromenade.js` e `js/rainGardenVegetation.js` integrados a `js/roadEmbellishment.js` e `js/grass.js`: guia nivelada discreta (`0,03 m × 0,10 m`, `#D6D2C8`, sem meio-fio de rua nem faixas de veículos), contenção e flora densa em canteiros manuais `MAT_JARDIM_CHUVA` e jardim de chuva central automático em trechos largos e alargamentos circulares de `MAT_PASSEIO_URBANO`.
- Adicionados os controles `jardimChuvaPasseio` (padrão `true`) e `larguraJardimPasseio` (`20%–45%`, padrão `32%`) na seção Urbanismo do `?dev=1` com atualização ao vivo e persistência em `ProjectConfig` (`js/state.js`, `js/devPanel.js`, `js/devSync.js`, `index.html`, `LISTA_MATERIAIS_SKETCHUP.txt`).

## V16 — 2026-12-10
- Criado `js/roadTextures.js` (1024×1024 seamless) e atualizado `js/surfaceShaders.js` / `js/materials.js` / `js/semanticProcessor.js` com projeção PBR Triplanar métrica (independente de UV do SketchUp) para `MAT_ASFALTO` (`#34363A`, roughness ~`0,88`, agregado asfáltico), `MAT_CALCADA` (`#D8D6CF`, placas de `1,20 m × 1,20 m` com juntas de dilatação, roughness ~`0,85`) e `MAT_CANTEIRO` (base de solo orgânico escuro sob a vegetação).
- Ajustado meio-fio consolidado (`#E2E0D8`, `0,15 m` × `alturaMeioFio`) em `js/roadEmbellishment.js`, recuo interno exato de `0,15 m` da guia em `js/grass.js` (`scatterMedianGrass`), rótulo **Canteiro central com vegetação** em `index.html` (`?dev=1`) e documentação em `LISTA_MATERIAIS_SKETCHUP.txt` / `GEMINI.md`.

## V15 — 2026-12-09
- Criados `js/roadEmbellishment.js` e submódulo `js/roadCrosswalks.js` com detecção case-insensitive de `MAT_ASFALTO`, `MAT_CALCADA` e `MAT_CANTEIRO`, meio-fio consolidado em `BufferGeometry` única (`#D8D6CF`, `roughness: 0.9`, `0,15 m` × `alturaMeioFio`) sobre arestas de borda livre e `InstancedMesh` de faixas de pedestres nas esquinas (`55°–125°`, recuo `1,6 m`, `0,40 m`/`0,40 m`/`3,0 m`, `+0,015 m` sobre o asfalto via raycast vertical).
- Integrado `MAT_CANTEIRO` em `js/materials.js`, `js/grass.js` (`scatterMedianGrass` respeitando o recuo interno do meio-fio), `js/projectLoader.js`, `js/semanticProcessor.js`, `js/sceneController.js` e `app.js`, com limpeza completa em `onModelDisposed()` / `disposeObject3D()`.
- Adicionados os controles **Urbanismo / Entorno** (`meioFioAtivo`, `alturaMeioFio`, `faixasPedestres`, `canteiroVivo`) em `js/state.js`, `js/devPanel.js`, `js/devSync.js` e `index.html`, além de atualizar `LISTA_MATERIAIS_SKETCHUP.txt` e `GEMINI.md`.

## V14 — 2026-12-07
- Adicionado fallback de salvamento direto via GitHub REST API (`TiquinhoMafioso/portfolio-maquete`, branch `main`) no botão **Salvar no projeto** (`js/devTools.js`, `js/devSync.js`, `index.html`) quando `POST /api/save-config` estiver indisponível (ex.: GitHub Pages), buscando o `sha` atual de `Projetos/<pasta>/projeto.json` e enviando `PUT` em Base64 UTF-8.
- Adicionado gerenciamento local do Personal Access Token (`localStorage.getItem('gh_portfolio_token')`) via `prompt()` automático e botão de configurar/trocar/limpar token no painel `?dev=1`, sem nunca gravar credenciais em arquivos do projeto.

## V13 — 2026-12-07
- Adicionado controle **Densidade das folhas** (`densidadeFolhas`, `0.25–1.0`, padrão `1.0` / `25%–100%`) em `js/state.js`, `js/projectLoader.js` (compatível com `projeto.json` antigos e persistido via `/api/save-config`) e no painel `?dev=1` (`index.html`, `js/devSync.js`, `js/devPanel.js`, `js/sceneController.js`).
- Integrado uniform compartilhado `uLeafDensity` nos shaders de `MAT_COPA*` (`js/vegetationShaders.js`, `js/materials.js`, `js/canopyScatter.js`, `app.js`) com descarte determinístico por tufo/galho (`hash13Leaf`), ajuste fino de `alphaTest` e `customDepthMaterial` sincronizado para sombras proporcionais e limpeza completa em `dispose`.

## V12 — 2026-12-07
- Criado `js/archMaterials.js` com texturas PBR procedurais 1024×1024 seamless (`map` em `SRGBColorSpace`, `roughnessMap` acetinado `0.30–0.42` e `normalMap` via Sobel com `anisotropy` máximo da GPU) para `MAT_MADEIRA_RIPADO` e alias `MAT_LAMINADO` (réguas em *running bond*, paleta mel/âmbar/castanho médio, veios orgânicos e juntas escuras biseladas).
- Implementada projeção métrica triplanar em coordenadas reais do mundo (`applyMetricWorldUVs`, calibrada por `activeModelScale`) para faces verticais e horizontais do SketchUp sem UV, com `castShadow`/`receiveShadow` e descarte completo em `onModelDisposed()` na troca de projeto (`js/materials.js`, `app.js`).
- Atualizada a documentação de `MAT_MADEIRA_RIPADO` / `MAT_LAMINADO` em `LISTA_MATERIAIS_SKETCHUP.txt` e o mapa de módulos em `GEMINI.md`.

## V11 — 2026-12-07
- Concluído o Passo 6 da modularização: extraída a interface pública (`js/ui.js`), o carregador estático/GLB com `Box3` e `disposeObject3D()` (`js/projectLoader.js`) e o controle de modos/qualidade (`js/sceneController.js`), além dos módulos remanescentes (`js/textures.js`, `js/organicTextures.js`, `js/wildlife.js`, `js/siteHydrology.js`, `js/treeSoilAnalysis.js`, `js/pathAnalysis.js`, `js/pathBorderScatter.js`, `js/shorelineGeometry.js`, `js/shorelineScatter.js`, `js/canopyScatter.js`, `js/semanticProcessor.js`, todos ≤ 700 linhas).
- Reduzido `app.js` de 6.849 para 648 linhas como orquestrador central puro (cena/câmera/renderer/controles, conexão dos módulos em `js/`, `animate()` e `init();` intacto) e garantida leitura estática de `models.json` + `Projetos/<pasta>/projeto.json` no modo público sem depender de endpoints do `server.ps1`.
- Atualizado o mapa completo de módulos no `GEMINI.md` com todos os módulos ativos e confirmado MIME `application/javascript; charset=utf-8` em `server.ps1` para `/js/ui.js`, `/js/projectLoader.js` e demais módulos.

## V10 — 2026-12-07
- Garantida visibilidade irrestrita e alinhamento do botão Play/Pause do horário (`#btnPlayTime`) na visualização pública (sem `?dev=1`), entre o separador de `Carta Solar` e `Hora`, sem nenhuma ocultação condicional em `index.html`, `styles.css`, `js/solar.js` ou `app.js`.
- Adicionado `flex-wrap: wrap` na `.viewport-dock` e espaçamento balanceado em `.time-play-btn` / `.sun-control` (`styles.css`) para evitar overflow ou corte de botões das pontas em telas intermediárias, com inicialização explícita de `solarSystem.setTimePlaying(false)` em `app.js` e confirmação do clique + atalho `P`.

## V09 — 2026-12-07
- Extraído integralmente o modo editor/curadoria (`?dev=1`) de `app.js` (e os vínculos DEV de `js/solar.js`) para `js/devPanel.js` com submódulos coesos (`js/devSync.js`, `js/devTools.js`, todos ≤ 700 linhas): painel lateral `FERRAMENTAS DEV`, inputs de `fichaTecnica`/Norte/Solar/Clima/Solo/Curvas/Escalas Urbanas/Grama/Luzes/Som/Nuvens, métricas `.glb`, editor de vistas (`views.js`) e persistência (`POST /api/save-config`, Copiar JSON, Copiar/Abrir link público).
- Integrado `createDevPanelController` em `app.js` com injeção explícita de dependências e zero listeners ou exposições DEV na visualização pública, reduzindo `app.js` de 7.839 para 6.848 linhas (252,5 KB) com `init();` intacto.
- Confirmado serviço MIME `application/javascript; charset=utf-8` em `server.ps1` para `/js/devPanel.js`, `/js/devSync.js` e `/js/devTools.js`.

## V08 — 2026-12-07
- Extraído o sistema solar completo (ciclo 24h Livre/Carta Solar, posição Sol/Lua, iluminação direcional/hemisférica, neblina/céu, `uNightFactor`, orientação `NORTE_` e persistência de `norteGraus`, clima e Play/Pause automático `TIME_PLAY_SPEED = 0.65`) de `app.js` para `js/solar.js` com submódulos coesos (`js/solarArc.js`, `js/solarMath.js`, todos ≤ 700 linhas).
- Integrado `createSolarSystem` em `app.js` com pausa automática inteligente (slider manual, drag Sol↔Lua, vista com hora fixa e troca de projeto) e confirmado botão compacto `#btnPlayTime` (`index.html`/`styles.css`) com atalho `P`, reduzindo `app.js` de 9.070 para 7.839 linhas (294,1 KB) com `init();` intacto.
- Confirmado serviço MIME `application/javascript; charset=utf-8` em `server.ps1` para `/js/solar.js`, `/js/solarArc.js` e `/js/solarMath.js`.

## V07 — 2026-12-07
- Extraído o mapeamento semântico (`MAT_*` e prefixos), os shaders de terreno/pavimentos/vegetação/corte geológico (`MAT_CORTE_SOLO`) e os materiais dormentes de Maquete Branca (`ENABLE_WHITE_MODEL = false`) de `app.js` para `js/materials.js` e submódulos coesos (`js/clayMaterials.js`, `js/groundShaders.js`, `js/surfaceShaders.js`, `js/vegetationShaders.js`, todos ≤ 700 linhas).
- Conectado `createMaterialSystem` em `app.js` com injeção explícita de dependências (`sharedAnimUniforms`, `contourSystem`, `waterSystem`, texturas e rastreamento/limpeza determinística em `disposeMaterialSafe`/`onModelDisposed`), reduzindo `app.js` de 11.126 para 9.070 linhas (339,4 KB) com `init();` intacto.
- Confirmado serviço MIME `application/javascript; charset=utf-8` em `server.ps1` para `/js/materials.js` e submódulos, preservando 100% do acabamento visual, curvas de nível (`C`) e corte geológico (`?dev=1`).

## V06 — 2026-12-07
- Auditada a extração de `js/urbanLife.js` (já movida na `V04`, sem resquícios de rotas/tráfego/pedestres/pets/parque em `app.js`) e conectada ao contrato compartilhado de `js/state.js` (`SceneContext`, `appState`, `setSceneContext`).
- Implementado `disposeUrbanGroup()` em `js/urbanLife.js` para remoção do grafo e liberação dedup de geometrias e materiais próprios de tráfego, pedestres, parque e animais (preservando texturas compartilhadas) e limpeza de `parkClearZones`.
- Adicionada chamada `urbanLifeSystem.onModelDisposed()` em `disposeObject3D()` no `app.js` para evitar referências pendentes na troca de projeto, mantendo `init();` intacto e MIME UTF-8 confirmado em `server.ps1`.

## V05 — 2026-12-07
- Criado `.gitignore` na raiz ignorando `Versões/`, `Exemplos/`, `*.backup.js`, `.DS_Store` e `Thumbs.db` enquanto preserva todos os ativos e módulos principais versionados.
- Criado módulo `js/state.js` com contratos JSDoc (`FichaTecnica`, `CameraViewPreset`, `ProjectConfig`, `SceneContext`), `appState` com valores padrão seguros e helpers `setSceneContext()` / `resetDynamicState()`.
- Reescrito `GEMINI.md` como manual enxuto de engenharia para agentes (mapa completo de módulos ativos e planejados em `js/` + 5 Regras de Ouro com teto de 700 linhas por módulo).

## V04 — 2026-12-06
- Extraído o sistema completo de rotas automáticas (`MAT_ASFALTO`, `MAT_CALCADA`, `MAT_CAMINHO`, `ROTA_CARRO_`, `ROTA_PEDESTRE_`), tráfego de carros, pedestres/ciclistas/gatos, animais e orquestração de parque (`MAT_GRAMA_PARQUE`) de `app.js` para o novo módulo ES `js/urbanLife.js`.
- Integrado `createUrbanLifeSystem` com injeção explícita de dependências em `app.js`, preservando integralmente `?dev=1`, atalho `T`, qualidade gráfica (`js/quality.js`), áudio, Maquete Branca e `disposeObject3D()`.
- Reduzido `app.js` de 524,5 KB para ~423 KB (abaixo do limite de 512 KB do diff preview), mantendo integridade total até `init();`.

## V03 — 2026-12-06
- Adicionado botão compacto Play/Pause (`#btnPlayTime`) na barra inferior entre o divisor de `Carta Solar` e o controle de `Hora` (`index.html`, `styles.css`).
- Implementada passagem contínua e independente de FPS do relógio solar (`TIME_PLAY_SPEED = 0.65` h/s) no loop `animate` com sincronização em tempo real do slider, `HH:MM`, Sol/Lua, céu, luzes noturnas e vagalumes (`app.js`).
- Adicionada pausa automática ao interagir manualmente com o slider de hora (ou arrastar Sol/Lua), selecionar vista com hora fixa ou trocar de projeto, além do atalho de teclado `P`.

## V02 — 2026-12-06
- Criado módulo `js/quality.js` com presets públicos (`low`, `medium`, `high`), detecção automática de dispositivo/GPU na primeira visita e persistência em `localStorage` (`portfolio_quality_tier`).
- Integrada troca em tempo real sem recarregar `.glb`: `pixelRatio` e `shadow.mapSize` (com descarte do `shadow.map` antigo) em `app.js`, densidade de grama/flores/vagalumes em `js/grass.js`, limite de `PointLight`s reais preservando emissivos/halos em `js/lighting.js` e escala de entidades/nuvens/borboletas no loop `animate`.
- Adicionado seletor compacto de qualidade (`BAIXO` / `MÉDIO` / `ALTO`) ao lado do botão `SOM` no canto superior direito (`index.html`, `styles.css`).

## V01 — 2026-12-06
- Corrigida persistência do ângulo de Norte (`norteGraus`) em `?dev=1` ao salvar no projeto e copiar JSON (`app.js`).
- Slider do Norte agora atualiza `activeProjectConfig.norteGraus` em tempo real e mantém compatibilidade na leitura de chaves legadas.
- Garantida prioridade do `norteGraus` salvo após carregar o `.glb` (fallback `NORTE_` / `0°`) e isolamento de cópia em memória ao trocar de projeto.
- Verificada preservação integral de `config.norteGraus` em `server.ps1` (`projeto.json` e `models.json`).
