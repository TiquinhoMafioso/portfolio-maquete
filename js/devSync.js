import { normalizeNorthAngleDeg } from './solar.js';

// ============================================================================
// Developer Panel DOM Registry & UI Synchronization (js/devSync.js)
// ES Module nativo — submódulo de js/devPanel.js (?dev=1).
// ============================================================================

export function queryDevDom() {
  return {
    devPanel: document.getElementById('dev-panel'),
    devPanelToggle: document.getElementById('dev-panel-toggle'),
    devProjectLabel: document.getElementById('dev-project-label'),
    devCfgGrama: document.getElementById('dev-cfg-grama'),
    devCfgCopas: document.getElementById('dev-cfg-copas'),
    devCfgPassaros: document.getElementById('dev-cfg-passaros'),
    devCfgBorboletas: document.getElementById('dev-cfg-borboletas'),
    devCfgAlturaGrama: document.getElementById('dev-cfg-altura-grama'),
    devCfgAlturaGramaVal: document.getElementById('dev-cfg-altura-grama-val'),
    devCfgDensidadeGrama: document.getElementById('dev-cfg-densidade-grama'),
    devCfgDensidadeGramaVal: document.getElementById('dev-cfg-densidade-grama-val'),
    devCfgDensidadeFlores: document.getElementById('dev-cfg-densidade-flores'),
    devCfgDensidadeFloresVal: document.getElementById('dev-cfg-densidade-flores-val'),
    devCfgDensidadeFolhas: document.getElementById('dev-cfg-densidade-folhas'),
    devCfgDensidadeFolhasVal: document.getElementById('dev-cfg-densidade-folhas-val'),
    devCfgArvoresProxy: document.getElementById('dev-cfg-arvores-proxy'),
    devCfgEscalaArvoresProxy: document.getElementById('dev-cfg-escala-arvores-proxy'),
    devCfgEscalaArvoresProxyVal: document.getElementById('dev-cfg-escala-arvores-proxy-val'),
    devCfgPessoasParque: document.getElementById('dev-cfg-pessoas-parque'),
    devCfgQtdParque: document.getElementById('dev-cfg-qtd-parque'),
    devCfgQtdParqueVal: document.getElementById('dev-cfg-qtd-parque-val'),
    devCfgNuvens: document.getElementById('dev-cfg-nuvens'),
    devCfgQtdNuvens: document.getElementById('dev-cfg-qtd-nuvens'),
    devCfgQtdNuvensVal: document.getElementById('dev-cfg-qtd-nuvens-val'),
    devCfgEscalaNuvens: document.getElementById('dev-cfg-escala-nuvens'),
    devCfgEscalaNuvensVal: document.getElementById('dev-cfg-escala-nuvens-val'),
    devCfgAlturaNuvens: document.getElementById('dev-cfg-altura-nuvens'),
    devCfgAlturaNuvensVal: document.getElementById('dev-cfg-altura-nuvens-val'),
    devCfgTrafego: document.getElementById('dev-cfg-trafego'),
    devCfgEscalaCarros: document.getElementById('dev-cfg-escala-carros'),
    devCfgEscalaCarrosVal: document.getElementById('dev-cfg-escala-carros-val'),
    devCfgQtdCarros: document.getElementById('dev-cfg-qtd-carros'),
    devCfgQtdCarrosVal: document.getElementById('dev-cfg-qtd-carros-val'),
    devCfgPedestres: document.getElementById('dev-cfg-pedestres'),
    devCfgEscalaPedestres: document.getElementById('dev-cfg-escala-pedestres'),
    devCfgEscalaPedestresVal: document.getElementById('dev-cfg-escala-pedestres-val'),
    devCfgQtdPedestres: document.getElementById('dev-cfg-qtd-pedestres'),
    devCfgQtdPedestresVal: document.getElementById('dev-cfg-qtd-pedestres-val'),
    devCfgAnimais: document.getElementById('dev-cfg-animais'),
    devCfgEscalaAnimais: document.getElementById('dev-cfg-escala-animais'),
    devCfgEscalaAnimaisVal: document.getElementById('dev-cfg-escala-animais-val'),
    devCfgQtdAnimais: document.getElementById('dev-cfg-qtd-animais'),
    devCfgQtdAnimaisVal: document.getElementById('dev-cfg-qtd-animais-val'),
    devCfgVincularEscala: document.getElementById('dev-cfg-vincular-escala'),
    devCfgMeioFio: document.getElementById('dev-cfg-meio-fio'),
    devCfgAlturaMeioFio: document.getElementById('dev-cfg-altura-meio-fio'),
    devCfgAlturaMeioFioVal: document.getElementById('dev-cfg-altura-meio-fio-val'),
    devCfgFaixasPedestres: document.getElementById('dev-cfg-faixas-pedestres'),
    devCfgIgnorarCulDeSac: document.getElementById('dev-cfg-ignorar-cul-de-sac'),
    devCfgCanteiroVivo: document.getElementById('dev-cfg-canteiro-vivo'),
    devCfgJardimChuvaPasseio: document.getElementById('dev-cfg-jardim-chuva-passeio'),
    devCfgLarguraJardimPasseio: document.getElementById('dev-cfg-largura-jardim-passeio'),
    devCfgLarguraJardimPasseioVal: document.getElementById('dev-cfg-largura-jardim-passeio-val'),
    devCfgGradilAtivo: document.getElementById('dev-cfg-gradil-ativo'),
    devCfgPortaoGradil: document.getElementById('dev-cfg-portao-gradil'),
    devCfgRecuoGradil: document.getElementById('dev-cfg-recuo-gradil'),
    devCfgRecuoGradilVal: document.getElementById('dev-cfg-recuo-gradil-val'),
    devCfgAlturaGradil: document.getElementById('dev-cfg-altura-gradil'),
    devCfgAlturaGradilVal: document.getElementById('dev-cfg-altura-gradil-val'),
    devCfgLeito: document.getElementById('dev-cfg-leito'),
    devCfgAgua: document.getElementById('dev-cfg-agua'),
    devCfgFumaca: document.getElementById('dev-cfg-fumaca'),
    devCfgSom: document.getElementById('dev-cfg-som'),
    devCfgVolumeSom: document.getElementById('dev-cfg-volume-som'),
    devCfgVolumeSomVal: document.getElementById('dev-cfg-volume-som-val'),
    solarCity: document.getElementById('solar-city'),
    solarLat: document.getElementById('solar-lat'),
    solarLon: document.getElementById('solar-lon'),
    solarNorthSlider: document.getElementById('solar-north-slider'),
    solarNorthValue: document.getElementById('solar-north-value'),
    solarNorthBadge: document.getElementById('solar-north-badge'),
    devCfgModoSolar: document.getElementById('dev-cfg-modo-solar'),
    devCfgHora: document.getElementById('dev-cfg-hora'),
    devCfgClima: document.getElementById('dev-cfg-clima'),
    devCfgCorteSolo: document.getElementById('dev-cfg-corte-solo'),
    devCfgIntensidadeLuzes: document.getElementById('dev-cfg-intensidade-luzes'),
    devCfgIntensidadeLuzesVal: document.getElementById('dev-cfg-intensidade-luzes-val'),
    devViewsModeBadge: document.getElementById('dev-views-mode-badge'),
    btnDevCaptureView: document.getElementById('btn-dev-capture-view'),
    devViewLinkHour: document.getElementById('dev-view-link-hour'),
    devViewsList: document.getElementById('dev-views-list'),
    btnDevResetViews: document.getElementById('btn-dev-reset-views'),
    devCfgCurvas: document.getElementById('dev-cfg-curvas'),
    devCfgCurvasStep: document.getElementById('dev-cfg-curvas-step'),
    devCfgCurvasMestra: document.getElementById('dev-cfg-curvas-mestra'),
    devCfgCurvasOpacidade: document.getElementById('dev-cfg-curvas-opacidade'),
    devCfgCurvasOpacidadeVal: document.getElementById('dev-cfg-curvas-opacidade-val'),
    devCfgCurvasOcultarGrama: document.getElementById('dev-cfg-curvas-ocultar-grama'),
    devFichaArea: document.getElementById('dev-ficha-area'),
    devFichaLocalizacao: document.getElementById('dev-ficha-localizacao'),
    devFichaPessoas: document.getElementById('dev-ficha-pessoas'),
    devFichaAno: document.getElementById('dev-ficha-ano'),
    devFichaSoftwares: document.getElementById('dev-ficha-softwares'),
    metaFilename: document.getElementById('meta-filename'),
    metaFilesize: document.getElementById('meta-filesize'),
    metaDimensions: document.getElementById('meta-dimensions'),
    metaGeometry: document.getElementById('meta-geometry'),
    metaMaterials: document.getElementById('meta-materials'),
    btnDevSave: document.getElementById('btn-dev-save'),
    btnDevCopyJson: document.getElementById('btn-dev-copy-json'),
    btnDevCopyPublic: document.getElementById('btn-dev-copy-public'),
    btnDevOpenPublic: document.getElementById('btn-dev-open-public'),
    btnDevGhToken: document.getElementById('btn-dev-gh-token'),
    devStatusMsg: document.getElementById('dev-status-msg'),
  };
}

export function syncDevNorthControls(devDom, locationState) {
  const rounded = normalizeNorthAngleDeg(locationState.northAngleDeg) ?? 0;
  if (devDom.solarNorthSlider) devDom.solarNorthSlider.value = String(rounded);
  if (devDom.solarNorthValue) devDom.solarNorthValue.textContent = `${rounded}°`;
  if (devDom.solarNorthBadge) {
    const fromModel = locationState.modelNorthAngleDeg !== null;
    devDom.solarNorthBadge.classList.toggle('hidden', !fromModel);
    if (fromModel) {
      devDom.solarNorthBadge.textContent = `NORTE_ ${locationState.modelNorthAngleDeg}°`;
    }
  }
}

export function syncDevLocationControls(devDom, locationState) {
  if (devDom.solarCity) devDom.solarCity.value = locationState.cityKey;
  if (devDom.solarLat && document.activeElement !== devDom.solarLat) {
    devDom.solarLat.value = String(locationState.lat);
  }
  if (devDom.solarLon && document.activeElement !== devDom.solarLon) {
    devDom.solarLon.value = String(locationState.lon);
  }
  syncDevNorthControls(devDom, locationState);
}

export function syncDevSolarControls(devDom, solarSystem, cfg, event = { reason: 'all' }) {
  const reason = event?.reason || 'all';

  if (reason === 'time') {
    if (devDom.devCfgHora && document.activeElement !== devDom.devCfgHora) {
      const hour = Number.isFinite(event.currentHour)
        ? event.currentHour
        : solarSystem.getCurrentHour();
      devDom.devCfgHora.value = String(Math.round(hour * 4) / 4);
    }
    return;
  }

  if (reason === 'mode') {
    if (devDom.devCfgModoSolar && cfg) {
      devDom.devCfgModoSolar.value = cfg.modoSolar;
    }
    return;
  }

  if (reason === 'weather') {
    if (devDom.devCfgClima && cfg) {
      devDom.devCfgClima.value = cfg.clima;
    }
    return;
  }

  if (reason === 'north') {
    const loc = solarSystem.getLocationState();
    if (event.syncSliderThumb !== false) {
      syncDevNorthControls(devDom, loc);
    } else if (devDom.solarNorthValue) {
      const normalized =
        event.normalized ?? normalizeNorthAngleDeg(loc.northAngleDeg) ?? 0;
      devDom.solarNorthValue.textContent = `${normalized}°`;
    }
    return;
  }

  if (reason === 'location') {
    syncDevLocationControls(devDom, solarSystem.getLocationState());
    return;
  }

  syncDevLocationControls(devDom, solarSystem.getLocationState());
  if (cfg) {
    if (devDom.devCfgModoSolar) devDom.devCfgModoSolar.value = cfg.modoSolar;
    if (devDom.devCfgHora && document.activeElement !== devDom.devCfgHora) {
      devDom.devCfgHora.value = String(cfg.horaInicial);
    }
    if (devDom.devCfgClima) devDom.devCfgClima.value = cfg.clima;
  }
}

export function syncDevFichaInputs(devDom, ficha, normalizeFichaTecnica) {
  const norm = normalizeFichaTecnica(ficha);
  if (devDom.devFichaArea && document.activeElement !== devDom.devFichaArea) {
    devDom.devFichaArea.value = norm.area;
  }
  if (devDom.devFichaLocalizacao && document.activeElement !== devDom.devFichaLocalizacao) {
    devDom.devFichaLocalizacao.value = norm.localizacao;
  }
  if (devDom.devFichaPessoas && document.activeElement !== devDom.devFichaPessoas) {
    devDom.devFichaPessoas.value = norm.pessoas;
  }
  if (devDom.devFichaAno && document.activeElement !== devDom.devFichaAno) {
    devDom.devFichaAno.value = norm.ano;
  }
  if (devDom.devFichaSoftwares && document.activeElement !== devDom.devFichaSoftwares) {
    devDom.devFichaSoftwares.value = norm.softwares;
  }
}

export function syncDevConfigInputs(devDom, project, cfg) {
  if (!cfg) return;

  if (devDom.devProjectLabel) {
    devDom.devProjectLabel.textContent = project ? project.name : '—';
    devDom.devProjectLabel.title = project ? project.file : '';
  }
  if (devDom.devCfgGrama) devDom.devCfgGrama.checked = cfg.grama;
  if (devDom.devCfgCopas) devDom.devCfgCopas.checked = cfg.copasProcedurais;
  if (devDom.devCfgPassaros) devDom.devCfgPassaros.checked = cfg.passaros;
  if (devDom.devCfgBorboletas) devDom.devCfgBorboletas.checked = cfg.borboletas;
  if (devDom.devCfgAlturaGrama) devDom.devCfgAlturaGrama.value = String(cfg.alturaGrama);
  if (devDom.devCfgAlturaGramaVal) {
    devDom.devCfgAlturaGramaVal.textContent = `${cfg.alturaGrama.toFixed(2)}×`;
  }
  if (devDom.devCfgDensidadeGrama) devDom.devCfgDensidadeGrama.value = String(cfg.densidadeGrama);
  if (devDom.devCfgDensidadeGramaVal) {
    devDom.devCfgDensidadeGramaVal.textContent = `${Math.round(cfg.densidadeGrama * 100)}%`;
  }
  if (devDom.devCfgDensidadeFlores) {
    devDom.devCfgDensidadeFlores.value = String(cfg.densidadeFlores);
  }
  if (devDom.devCfgDensidadeFloresVal) {
    devDom.devCfgDensidadeFloresVal.textContent = `${cfg.densidadeFlores.toFixed(1)}×`;
  }
  if (devDom.devCfgDensidadeFolhas) {
    devDom.devCfgDensidadeFolhas.value = String(cfg.densidadeFolhas);
  }
  if (devDom.devCfgDensidadeFolhasVal) {
    devDom.devCfgDensidadeFolhasVal.textContent = `${Math.round(cfg.densidadeFolhas * 100)}%`;
  }
  if (devDom.devCfgArvoresProxy) {
    devDom.devCfgArvoresProxy.checked = Boolean(cfg.arvoresProxyAtivo);
  }
  if (devDom.devCfgEscalaArvoresProxy) {
    devDom.devCfgEscalaArvoresProxy.value = String(cfg.escalaArvoresProxy);
  }
  if (devDom.devCfgEscalaArvoresProxyVal) {
    devDom.devCfgEscalaArvoresProxyVal.textContent = `${Number(cfg.escalaArvoresProxy).toFixed(2)}×`;
  }
  if (devDom.devCfgPessoasParque) devDom.devCfgPessoasParque.checked = cfg.pessoasParque;
  if (devDom.devCfgQtdParque) devDom.devCfgQtdParque.value = String(cfg.quantidadeParque);
  if (devDom.devCfgQtdParqueVal) {
    devDom.devCfgQtdParqueVal.textContent = String(cfg.quantidadeParque);
  }
  if (devDom.devCfgNuvens) devDom.devCfgNuvens.checked = cfg.nuvens;
  if (devDom.devCfgQtdNuvens) devDom.devCfgQtdNuvens.value = String(cfg.quantidadeNuvens);
  if (devDom.devCfgQtdNuvensVal) {
    devDom.devCfgQtdNuvensVal.textContent = String(cfg.quantidadeNuvens);
  }
  if (devDom.devCfgEscalaNuvens) devDom.devCfgEscalaNuvens.value = String(cfg.escalaNuvens);
  if (devDom.devCfgEscalaNuvensVal) {
    devDom.devCfgEscalaNuvensVal.textContent = `${cfg.escalaNuvens.toFixed(2)}×`;
  }
  if (devDom.devCfgAlturaNuvens) devDom.devCfgAlturaNuvens.value = String(cfg.alturaNuvens);
  if (devDom.devCfgAlturaNuvensVal) {
    devDom.devCfgAlturaNuvensVal.textContent = `${cfg.alturaNuvens.toFixed(2)}×`;
  }
  if (devDom.devCfgTrafego) devDom.devCfgTrafego.checked = cfg.trafego;
  if (devDom.devCfgEscalaCarros) devDom.devCfgEscalaCarros.value = String(cfg.escalaCarros);
  if (devDom.devCfgEscalaCarrosVal) {
    devDom.devCfgEscalaCarrosVal.textContent = `${cfg.escalaCarros.toFixed(2)}×`;
  }
  if (devDom.devCfgQtdCarros) devDom.devCfgQtdCarros.value = String(cfg.quantidadeCarros);
  if (devDom.devCfgQtdCarrosVal) {
    devDom.devCfgQtdCarrosVal.textContent = String(cfg.quantidadeCarros);
  }
  if (devDom.devCfgPedestres) devDom.devCfgPedestres.checked = cfg.pedestres;
  if (devDom.devCfgEscalaPedestres) {
    devDom.devCfgEscalaPedestres.value = String(cfg.escalaPedestres);
  }
  if (devDom.devCfgEscalaPedestresVal) {
    devDom.devCfgEscalaPedestresVal.textContent = `${cfg.escalaPedestres.toFixed(2)}×`;
  }
  if (devDom.devCfgQtdPedestres) {
    devDom.devCfgQtdPedestres.value = String(cfg.quantidadePedestres);
  }
  if (devDom.devCfgQtdPedestresVal) {
    devDom.devCfgQtdPedestresVal.textContent = String(cfg.quantidadePedestres);
  }
  if (devDom.devCfgAnimais) devDom.devCfgAnimais.checked = cfg.animais;
  if (devDom.devCfgEscalaAnimais) devDom.devCfgEscalaAnimais.value = String(cfg.escalaAnimais);
  if (devDom.devCfgEscalaAnimaisVal) {
    devDom.devCfgEscalaAnimaisVal.textContent = `${cfg.escalaAnimais.toFixed(2)}×`;
  }
  if (devDom.devCfgQtdAnimais) devDom.devCfgQtdAnimais.value = String(cfg.quantidadeAnimais);
  if (devDom.devCfgQtdAnimaisVal) {
    devDom.devCfgQtdAnimaisVal.textContent = String(cfg.quantidadeAnimais);
  }
  if (devDom.devCfgVincularEscala) {
    devDom.devCfgVincularEscala.checked = cfg.vincularEscalaUrbana;
  }
  if (devDom.devCfgMeioFio) devDom.devCfgMeioFio.checked = Boolean(cfg.meioFioAtivo);
  if (devDom.devCfgAlturaMeioFio) {
    devDom.devCfgAlturaMeioFio.value = String(cfg.alturaMeioFio);
  }
  if (devDom.devCfgAlturaMeioFioVal) {
    devDom.devCfgAlturaMeioFioVal.textContent = `${Number(cfg.alturaMeioFio).toFixed(2)} m`;
  }
  if (devDom.devCfgFaixasPedestres) {
    devDom.devCfgFaixasPedestres.checked = Boolean(cfg.faixasPedestres);
  }
  if (devDom.devCfgIgnorarCulDeSac) {
    devDom.devCfgIgnorarCulDeSac.checked = Boolean(cfg.ignorarCulDeSac);
  }
  if (devDom.devCfgCanteiroVivo) {
    devDom.devCfgCanteiroVivo.checked = Boolean(cfg.canteiroVivo);
  }
  if (devDom.devCfgJardimChuvaPasseio) {
    devDom.devCfgJardimChuvaPasseio.checked = Boolean(cfg.jardimChuvaPasseio);
  }
  if (devDom.devCfgLarguraJardimPasseio) {
    devDom.devCfgLarguraJardimPasseio.value = String(cfg.larguraJardimPasseio);
  }
  if (devDom.devCfgLarguraJardimPasseioVal) {
    devDom.devCfgLarguraJardimPasseioVal.textContent = `${Math.round(Number(cfg.larguraJardimPasseio))}%`;
  }
  if (devDom.devCfgGradilAtivo) devDom.devCfgGradilAtivo.checked = Boolean(cfg.gradilAtivo);
  if (devDom.devCfgPortaoGradil) devDom.devCfgPortaoGradil.checked = Boolean(cfg.portaoGradil);
  if (devDom.devCfgRecuoGradil) devDom.devCfgRecuoGradil.value = String(cfg.recuoGradil);
  if (devDom.devCfgRecuoGradilVal) {
    devDom.devCfgRecuoGradilVal.textContent = `${Number(cfg.recuoGradil).toFixed(2)} m`;
  }
  if (devDom.devCfgAlturaGradil) devDom.devCfgAlturaGradil.value = String(cfg.alturaGradil);
  if (devDom.devCfgAlturaGradilVal) {
    devDom.devCfgAlturaGradilVal.textContent = `${Number(cfg.alturaGradil).toFixed(2)} m`;
  }
  if (devDom.devCfgLeito) devDom.devCfgLeito.checked = cfg.ecossistemaLeito;
  if (devDom.devCfgAgua) devDom.devCfgAgua.checked = cfg.aguaInterativa;
  if (devDom.devCfgFumaca) devDom.devCfgFumaca.checked = cfg.fumaca;
  if (devDom.devCfgSom) devDom.devCfgSom.checked = cfg.somAmbiente;
  if (devDom.devCfgVolumeSom) devDom.devCfgVolumeSom.value = String(cfg.volumeSom);
  if (devDom.devCfgVolumeSomVal) {
    devDom.devCfgVolumeSomVal.textContent = `${Math.round(cfg.volumeSom * 100)}%`;
  }
  if (devDom.devCfgModoSolar) devDom.devCfgModoSolar.value = cfg.modoSolar;
  if (devDom.devCfgHora && document.activeElement !== devDom.devCfgHora) {
    devDom.devCfgHora.value = String(cfg.horaInicial);
  }
  if (devDom.devCfgClima) devDom.devCfgClima.value = cfg.clima;
  if (devDom.devCfgCorteSolo) devDom.devCfgCorteSolo.value = cfg.corteSolo;
  if (devDom.devCfgIntensidadeLuzes) {
    devDom.devCfgIntensidadeLuzes.value = String(cfg.intensidadeLuzes);
  }
  if (devDom.devCfgIntensidadeLuzesVal) {
    devDom.devCfgIntensidadeLuzesVal.textContent = `${cfg.intensidadeLuzes.toFixed(2)}×`;
  }
  if (devDom.devCfgCurvas) devDom.devCfgCurvas.checked = cfg.curvasNivel;
  if (devDom.devCfgCurvasStep) devDom.devCfgCurvasStep.value = String(cfg.equidistanciaCurvas);
  if (devDom.devCfgCurvasMestra) devDom.devCfgCurvasMestra.value = String(cfg.curvaMestraCada);
  if (devDom.devCfgCurvasOpacidade) {
    devDom.devCfgCurvasOpacidade.value = String(cfg.opacidadeCurvas);
  }
  if (devDom.devCfgCurvasOpacidadeVal) {
    devDom.devCfgCurvasOpacidadeVal.textContent = `${Math.round(cfg.opacidadeCurvas * 100)}%`;
  }
  if (devDom.devCfgCurvasOcultarGrama) {
    devDom.devCfgCurvasOcultarGrama.checked = cfg.ocultarGramaCurvas;
  }
}
