# Regras Permanentes do Projeto — Portfólio de Arquitetura 3D

## Economia de contexto e tokens

1. **Ignorar pastas pesadas e histórico**:
   - **Nunca** leia, liste ou faça buscas de texto dentro de `Versões/`, `Exemplos/` ou arquivos `.glb` dentro de `Projetos/`, a menos que o usuário peça explicitamente.
2. **Leitura cirúrgica de código**:
   - Sempre priorize ler apenas o(s) módulo(s) específico(s) em `js/` relacionado(s) à tarefa.
   - Para `app.js`, leia apenas os trechos estritamente necessários via busca pontual (por símbolo, termo ou intervalo de linhas) — **nunca leia o arquivo inteiro**.

## Sincronização obrigatória de materiais com o SketchUp

**Só atualize `LISTA_MATERIAIS_SKETCHUP.txt` quando algum material ou prefixo realmente for criado, renomeado, alterado ou removido** (não leia nem edite esse arquivo em tarefas que não afetam materiais/prefixos).

Quando qualquer **material semântico**, **prefixo de objeto/malha**, **regra automática de substituição de material** ou **textura procedural** for **criado, renomeado, alterado ou removido** em `app.js` ou nos módulos `js/` (por exemplo: `MAT_GRAMA`, `MAT_AGUA`, `MAT_CORTE_SOLO`, `NORTE_`, prefixos de vegetação/mobiliário, shaders ou texturas geradas via Canvas/procedural):

1. **Atualize automaticamente** o arquivo `LISTA_MATERIAIS_SKETCHUP.txt` na raiz do projeto na mesma alteração (sem precisar que o usuário peça novamente).
2. Mantenha o arquivo fiel ao que realmente existe em `app.js`:
   - Ao **criar**, adicione uma entrada completa na seção apropriada.
   - Ao **alterar** (nome, cor, rugosidade, opacidade, comportamento em Maquete Branca, sombras ou textura procedural), atualize a descrição correspondente.
   - Ao **remover**, exclua a entrada correspondente de `LISTA_MATERIAIS_SKETCHUP.txt`.
3. Cada item listado em `LISTA_MATERIAIS_SKETCHUP.txt` deve conter obrigatoriamente:
   - **Nome exato do material / prefixo** (exatamente como o `app.js` reconhece, respeitando maiúsculas/minúsculas e sublinhados).
   - **Onde aplicar no SketchUp** (em quais superfícies, materiais, grupos ou componentes aplicar antes de exportar para `.glb`).
   - **Efeito gerado no Three.js** (tipo de material/textura procedural aplicada, principais características visuais/físicas e comportamento no modo Maquete Branca, se aplicável).

## Convenção do marcador de Norte (`NORTE_`)

- Todo projeto `.glb` que exigir orientação solar real precisa pode conter um Grupo ou Componente no SketchUp com o prefixo `NORTE_` (ex.: `NORTE_Projeto` rotacionado no sentido do Norte Verdadeiro, ou `NORTE_45` com o ângulo explícito em graus).
- Ao carregar o modelo, `app.js` reconhece automaticamente o objeto `NORTE_`, calibra o ângulo do Norte no modo **Carta Solar Real** (0° a 360°), oculta a geometria auxiliar do marcador na cena e registra o valor detectado no console.
- Qualquer alteração nessa convenção de leitura de orientação solar também deve ser refletida em `LISTA_MATERIAIS_SKETCHUP.txt`.

## Estrutura de pastas dos projetos (`Projetos/`)

Cada maquete do portfólio deve ficar isolada em sua própria subpasta numerada dentro de `Projetos/` na raiz do projeto:

```text
Projetos/
├── 01-casa-modular/
│   ├── Casa modular.glb
│   └── projeto.json
├── 02-praca/
│   ├── Praça.glb
│   └── projeto.json
└── 03-plano-teste/
    ├── Plano teste.glb
    └── projeto.json
```

- Cada subpasta `Projetos/<pasta>/` contém o arquivo `.glb` (ou `.gltf`) do projeto e seu arquivo individual `projeto.json` (com `id`, `titulo`, `subtitulo`, `arquivo`, `fichaTecnica` e `config`).
- `GET /api/models` em `server.ps1` escaneia automaticamente as subpastas de `Projetos/` em ordem alfanumérica, lê o `projeto.json` local (ou gera metadados padrão se ausente) e retorna o caminho relativo completo (`Projetos/<pasta>/<arquivo>`).
- `POST /api/save-config` salva as configurações do painel `?dev=1` diretamente em `Projetos/<pasta>/projeto.json` e regenera automaticamente o arquivo `models.json` na raiz como índice consolidado para compatibilidade com hospedagem estática.
- O acesso direto por URL pública utiliza o identificador da pasta/projeto (`/?projeto=<id>`).

## Arquitetura modular em ES Modules nativos (`js/`)

O código JavaScript do visualizador segue modularização gradual usando ES Modules nativos do navegador (sem build step, compatíveis com o `importmap` em `index.html` e servidos por `server.ps1` com `Content-Type: application/javascript; charset=utf-8`):

```text
Portfólio/
├── app.js               # Orquestrador principal (cena, materiais, UI e carregamento)
└── js/
    ├── audio.js         # Paisagem sonora espacial (AudioEngine, createAudioEngine, sampleWorldAnchorPointsFromMeshes)
    ├── clouds.js        # Nuvens 3D volumétricas por Raymarching (createCloudSystem, Beer-Lambert, dispose)
    ├── contours.js      # Curvas de nível topográficas em escala real (createContourSystem, fwidth, attachContoursToMaterial)
    ├── grass.js         # Grama instanciada pictórica MAT_GRAMA/MAT_GRAMA_PARQUE, tufos curvados 3 segmentos, SSS solar, flores, vagalumes e achatamento sob piqueniques (createGrassSystem)
    ├── lighting.js      # Iluminação noturna arquitetônica MAT_LUZ_QUENTE/MAT_LUZ_FRIA/LUZ_, clusterização 3D, halos ópticos, PointLights calibradas e clareza noturna de MAT_VIDRO (createLightingSystem)
    ├── scaleFigures.js  # Escalas humanas, grupos, tutores c/ cão, gatos, ciclistas e lazer em parque (MAT_GRAMA_PARQUE) em croqui/nanquim com billboarding Y (createScaleFiguresSystem)
    ├── views.js         # Vistas de câmera personalizadas e padrão (createCameraViewManager, normalizeCustomViews, easing cúbico)
    └── water.js         # Água cristalina MAT_AGUA, corte de diorama (menisco/god rays/bolhas), ripples e splash (createWaterSystem)
```

- **Novos sistemas isolados** (ou novas etapas de extração do `app.js`, como tráfego, pedestres/animais, vegetação, shaders de água ou controle solar) devem ser criados em módulos dedicados dentro de `js/` e importados por caminho relativo (`./js/<modulo>.js`).
- Cada módulo em `js/` deve receber suas dependências explicitamente por parâmetro (ex.: `modelRoot`, `sharedAnimUniforms`, callbacks `getModelBounds`/`getFog`), sem depender de variáveis globais implícitas do `app.js`, e expor método de limpeza (`dispose()` / `onModelDisposed()`) quando gerenciar recursos de GPU ou Web Audio.

## Versionamento enxuto (`CHANGELOG.md`)

Em vez de gerar arquivos completos em `Versões/VXX.txt`, o histórico de alterações fica centralizado em um único arquivo `CHANGELOG.md` na raiz do projeto:

1. Ao concluir uma tarefa que altere código ou configuração do projeto (ex.: `app.js`, `js/*.js`, `index.html`, `styles.css`, `server.ps1`), **adicione apenas um bloco curto (máximo 5 linhas) no topo de `CHANGELOG.md`** com:
   - Data, versão sequencial (ex.: `VXX`) e um resumo objetivo do que mudou.
2. **Não crie, leia ou atualize arquivos `Versões/VXX.txt`** a cada alteração (somente se o usuário pedir explicitamente).
3. Só atualize `LISTA_MATERIAIS_SKETCHUP.txt` quando algum material ou prefixo realmente for criado, renomeado, alterado ou removido.

## Validação rápida de sintaxe JS

Antes de finalizar qualquer tarefa que altere `app.js` ou módulos em `js/`:

1. Valide **apenas os arquivos JS efetivamente modificados** usando `node --check <arquivo>`.
2. **Evite scripts longos de AST** e não revalide arquivos que não foram alterados na tarefa.
3. Só entregue a resposta final após `node --check` retornar código de saída `0` para todos os arquivos JS modificados.
