// Painel ADM Next Fit: cola o email vindo do Freshchat no campo "Pesquisa geral".
// Só cola. Não aperta Enter e não clica em nenhum botão.
// O email chega pelo background (botão "Buscar no ADM"), depois que a lista terminou de carregar.
(() => {
  'use strict';

  // já carregado nesta página NESTA versão (depois de atualizar a extensão, carrega a versão nova por cima)
  let VERSAO = '';
  try { VERSAO = chrome.runtime.getManifest().version; } catch (_) {}
  if (window.__fcAdmBusca && window.__fcAdmBusca.versao === VERSAO) return;

  const normalizar = (s) =>
    (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && !el.disabled;
  const SELETOR_INPUT = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])';
  const DENTRO_DE_POPUP = '[role=dialog], .v-dialog, .modal, .mat-dialog-container, .MuiDialog-root, .el-dialog';

  // Primeiro campo de texto que vem DEPOIS de um elemento, dentro de um bloco
  function campoDepois(ref, bloco, permitirPopup) {
    for (const i of bloco.querySelectorAll(SELETOR_INPUT)) {
      if (!visivel(i)) continue;
      if (!permitirPopup && i.closest(DENTRO_DE_POPUP)) continue;
      if (ref === i || (ref.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING) || ref.contains(i)) return i;
    }
    return null;
  }

  const telaDeLogin = () => [...document.querySelectorAll('input[type=password]')].some(visivel);

  function acharCampo() {
    if (telaDeLogin()) return null; // tela de login: não é a pesquisa
    // 1) pelo rótulo "Pesquisa geral" (o elemento mais interno que tem esse texto)
    const rotulos = [...document.querySelectorAll('label, legend, mat-label, span, div, p')]
      .filter((el) => normalizar(el.textContent).replace(/\*$/, '').trim() === 'pesquisa geral')
      .filter((el, _, todos) => !todos.some((o) => o !== el && el.contains(o)));
    for (const lb of rotulos) {
      const rotuloNoPopup = !!lb.closest(DENTRO_DE_POPUP);
      const idFor = lb.getAttribute('for') || lb.closest('label')?.getAttribute('for');
      if (idFor) {
        const i = document.getElementById(idFor);
        if (i && visivel(i)) return i;
      }
      let c = lb.parentElement;
      for (let k = 0; k < 5 && c && c !== document.body; k++, c = c.parentElement) {
        const i = campoDepois(lb, c, rotuloNoPopup);
        if (i) return i;
      }
    }
    // 2) por placeholder / aria-label / name (fora de popups)
    for (const i of document.querySelectorAll(SELETOR_INPUT)) {
      if (i.closest(DENTRO_DE_POPUP)) continue;
      const t = normalizar([i.placeholder, i.getAttribute('aria-label'), i.name, i.id].join(' '));
      if ((t.includes('pesquisa') || t.includes('search') || t.includes('busca')) && visivel(i)) return i;
    }
    // 3) primeiro campo de texto visível da lista de clientes (fora de popups)
    if (location.pathname.includes('/cliente')) {
      for (const i of document.querySelectorAll(SELETOR_INPUT)) {
        if (!i.closest(DENTRO_DE_POPUP) && visivel(i)) return i;
      }
    }
    return null;
  }

  function colar(input, valor) {
    input.focus({ preventScroll: true });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(input, valor);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: valor, inputType: 'insertFromPaste' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function aviso(txt, erro) {
    let el = document.getElementById('fc-adm-aviso');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fc-adm-aviso';
      el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:8px;font:13px system-ui;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:360px;pointer-events:none';
      document.body.appendChild(el);
    }
    el.style.background = erro ? '#c62828' : '#2e7d32';
    el.textContent = txt;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.remove(), erro ? 8000 : 4000);
  }

  let pedido = 0; // cada clique novo cancela o anterior

  // Marca quando a PESSOA digita (eventos reais do teclado), para não brigar com ela
  let ultimaDigitacao = 0;
  document.addEventListener('input', (e) => { if (e.isTrusted) ultimaDigitacao = Date.now(); }, true);

  async function buscar(email) {
    const meu = ++pedido;
    const ativo = () => meu === pedido;

    // 1) espera o campo aparecer (até 25 s)
    let input = null;
    const inicio = Date.now();
    while (ativo() && !input && Date.now() - inicio < 25000) {
      input = acharCampo();
      if (!input) await esperar(250);
    }
    if (!ativo()) return;
    if (!input) {
      aviso('Não achei o campo "Pesquisa geral". Você está logado no ADM?', true);
      return;
    }

    // 2) cola e fica de olho por 10 s: se o ADM apagar ou trocar o campo enquanto carrega, cola de novo
    await esperar(400);
    const comecou = Date.now();
    const fimVigia = Date.now() + 10000;
    while (ativo() && Date.now() < fimVigia) {
      const campo = acharCampo() || input;
      const atual = normalizar(campo.value);
      if (atual !== normalizar(email)) {
        // se a pessoa digitou algo depois do clique, respeita e para
        if (ultimaDigitacao > comecou) return; // a pessoa assumiu o campo: sai sem aviso
        colar(campo, email);
      }
      await esperar(500);
    }
    if (!ativo()) return;
    const final = acharCampo() || input;
    if (normalizar(final.value) === normalizar(email)) {
      final.focus({ preventScroll: true });
      aviso('Email colado: ' + email);
    } else {
      aviso('Colei o email, mas o ADM apagou o campo. Me envie um print desta tela.', true);
    }
  }

  // ===================== Consulta da data "Desde" (usada numa aba separada, em segundo plano) =====================
  function acharBotao(texto) {
    const alvo = normalizar(texto);
    const cands = [...document.querySelectorAll('button, a, [role=button], .v-btn')]
      .filter((el) => normalizar(el.textContent) === alvo && visivel(el));
    return cands[0] || null;
  }

  function totalTexto() {
    const m = (document.body.innerText || '').match(/total de \d+ clientes?/i);
    return m ? m[0] : '';
  }

  // Lê a tabela de clientes: código, empresa e a data da coluna "Desde"
  const ICONES = /\b(arrow_(upward|downward|drop_down|drop_up)|expand_(more|less)|sort|info|more_vert|filter_list)\b/g;
  const semIcones = (el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll('i, svg, .material-icons, .v-icon, .mdi, [class*="icon"]').forEach((x) => x.remove());
    return normalizar(c.textContent).replace(ICONES, ' ').replace(/\s+/g, ' ').trim();
  };
  const RE_DATA = /\d{2}\/\d{2}\/\d{4}/;

  // Jeito 1: tabela HTML de verdade (<th> / <td>)
  function lerTabelaHtml() {
    const cabecalhos = [...document.querySelectorAll('th, [role=columnheader]')];
    const tem = (el, palavra) => new RegExp('(^|[^a-z])' + palavra).test(semIcones(el));
    const thDesde = cabecalhos.find((th) => tem(th, 'desde'));
    if (!thDesde) return null;
    const cols = [...thDesde.parentElement.children];
    const idx = (prefixo) => cols.findIndex((th) => tem(th, prefixo));
    const iDesde = cols.indexOf(thDesde), iCod = idx('cod'), iEmp = idx('empresa');
    const tabela = thDesde.closest('table, [role=table], [role=grid]');
    const linhas = [];
    for (const tr of tabela ? tabela.querySelectorAll('tbody tr, [role=row]') : []) {
      const tds = [...tr.children];
      if (tds.some((t) => t.matches('th, [role=columnheader]'))) continue;
      let data = tds[iDesde] && (tds[iDesde].textContent || '').match(RE_DATA);
      if (!data) { const td = tds.find((t) => RE_DATA.test(t.textContent || '')); data = td && td.textContent.match(RE_DATA); }
      if (!data) continue;
      linhas.push({
        codigo: iCod >= 0 && tds[iCod] ? tds[iCod].textContent.trim() : '',
        empresa: iEmp >= 0 && tds[iEmp] ? tds[iEmp].textContent.trim() : '',
        desde: data[0]
      });
    }
    return linhas;
  }

  // Jeito 2: pela posição na tela (funciona com qualquer montagem: tabela, blocos, grade...)
  function pedacosDeTexto() {
    const r = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!t || n.parentElement?.closest('script, style, #fc-adm-aviso')) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      const b = rg.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      r.push({ t, el: n.parentElement, x0: b.left, x1: b.right, y0: b.top, y1: b.bottom, cy: (b.top + b.bottom) / 2 });
    }
    return r;
  }

  function lerTabelaPorPosicao() {
    const textos = pedacosDeTexto();
    const titulo = (palavra) => textos.find((p) => {
      const t = normalizar(p.t).replace(ICONES, ' ').replace(/[^a-z.]/g, '');
      return t === palavra || t === palavra + '.';
    });
    const cDesde = titulo('desde');
    if (!cDesde) return null;
    const cCod = titulo('cod'), cEmp = titulo('empresa');
    const mesmaColuna = (p, c, folgaEsq, folgaDir) => p.x1 >= c.x0 - folgaEsq && p.x0 <= c.x1 + folgaDir;
    const datas = textos.filter((p) => p.y0 > cDesde.y1 - 2 && RE_DATA.test(p.t) && p.t.length <= 12 && mesmaColuna(p, cDesde, 40, 90));
    const naLinha = (c, data) => c ? textos.filter((p) => Math.abs(p.cy - data.cy) < 14 && mesmaColuna(p, c, 30, 120)).map((p) => p.t).filter((t) => !normalizar(t).replace(ICONES, '').trim() === false && normalizar(t).replace(ICONES, '').trim()).join(' ').trim() : '';
    return datas.map((d) => ({ codigo: naLinha(cCod, d), empresa: naLinha(cEmp, d), desde: d.t.match(RE_DATA)[0] }));
  }

  function lerTabela() {
    const html = lerTabelaHtml();
    if (html && html.length) return html;
    const pos = lerTabelaPorPosicao();
    if (pos) return pos;
    return html; // [] se achou o cabeçalho mas nenhuma linha; null se não achou nada
  }

  // Diagnóstico para mostrar no aviso quando algo dá errado
  function diagnostico() {
    const textos = pedacosDeTexto().filter((p) => p.t.length <= 30);
    const titulos = [...document.querySelectorAll('th, [role=columnheader]')].map(semIcones).filter(Boolean).slice(0, 10);
    const desde = textos.filter((p) => /desde/i.test(p.t)).map((p) => p.t + '<' + p.el.tagName.toLowerCase() + '>').slice(0, 5);
    return {
      url: location.href,
      total: totalTexto(),
      campo: !!acharCampo(),
      valorCampo: (acharCampo() || {}).value || '',
      titulosTabela: titulos,
      textosDesde: desde,
      datasNaTela: textos.filter((p) => RE_DATA.test(p.t)).length
    };
  }

  const retrato = () => totalTexto() + '|' + JSON.stringify(lerTabela() || []);

  // Espera a tela parar de mudar (por "quieto" ms), até "max" ms
  async function esperarQuieto(quieto, max) {
    const fim = Date.now() + max;
    let ultimo = retrato(), desde = Date.now();
    while (Date.now() < fim) {
      await esperar(300);
      const agora = retrato();
      if (agora !== ultimo) { ultimo = agora; desde = Date.now(); }
      else if (Date.now() - desde >= quieto) return;
    }
  }

  const carregando = () => [...document.querySelectorAll('.v-progress-linear, .v-progress-circular, [role=progressbar], .v-data-table__progress, .loading, .spinner')]
    .some((el) => visivel(el) && el.getBoundingClientRect().width > 0);

  async function esperarCampo(ms) {
    let input = null;
    const fim = Date.now() + ms;
    while (!input && Date.now() < fim) {
      input = acharCampo();
      if (!input) await esperar(300);
    }
    return input;
  }

  const erroSemCampo = () => {
    const txt = normalizar(document.body.innerText || '');
    return { ok: false, erro: telaDeLogin() || /senha|entrar|login|acessar/.test(txt) ? 'login' : 'campo', diag: diagnostico() };
  };

  // ETAPA 1: cola o email (conferindo) e clica em Aplicar filtros.
  // O ADM pode RECARREGAR a página ao aplicar; por isso a leitura é feita depois, em outra etapa.
  async function aplicarBusca(email) {
    let input = await esperarCampo(20000);
    if (!input) return erroSemCampo();
    await esperarQuieto(600, 6000); // deixa a lista inicial terminar de carregar
    for (let t = 0; t < 8; t++) {
      input = acharCampo() || input;
      colar(input, email);
      await esperar(250);
      if (normalizar((acharCampo() || input).value) === normalizar(email)) break;
    }
    const b = acharBotao('Aplicar filtros');
    if (b) b.click();
    else (acharCampo() || input).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    return { ok: true, aplicado: true };
  }

  // ETAPA 2: espera o resultado assentar e lê a coluna "Desde".
  // Só aceita se o filtro na tela for o email pedido (o recarregamento pode ter perdido a pesquisa).
  async function lerResultado(email) {
    const input = await esperarCampo(15000);
    if (!input) return erroSemCampo();
    const inicio = Date.now();
    // a resposta do servidor com esse email já chegou? (avisado pelo adm-rede.js)
    const respostaChegou = () => (document.documentElement.getAttribute('data-fc-rede') || '').includes(normalizar(email));
    let ultimo = retrato(), desde = Date.now();
    while (Date.now() - inicio < 25000) {
      await esperar(150);
      const agora = retrato();
      if (agora !== ultimo || carregando()) { ultimo = agora; desde = Date.now(); continue; }
      const quieto = Date.now() - desde;
      const tabela = lerTabela();
      if (tabela === null) continue;
      if (tabela.length) {
        // achou linhas: pode ler logo que a tela parar de mudar
        if (respostaChegou() ? quieto >= 350 : (Date.now() - inicio >= 1000 && quieto >= 900)) break;
      } else if (Date.now() - inicio >= 4000 && quieto >= 1500 && (respostaChegou() || Date.now() - inicio >= 14000)) {
        break; // tabela vazia: só conclui "nenhum cliente" depois que o ADM respondeu a pesquisa desse email
      }
    }
    const valor = normalizar((acharCampo() || input).value);
    const naUrl = decodeURIComponent(location.href).toLowerCase().includes(normalizar(email));
    if (valor !== normalizar(email) && !naUrl) return { ok: false, erro: 'filtro-perdido', diag: diagnostico() };
    const linhas = lerTabela();
    if (linhas === null) return { ok: false, erro: telaDeLogin() ? 'login' : 'tabela', diag: diagnostico() };
    return { ok: true, linhas, total: totalTexto() };
  }

  // Para aprender a consulta rápida na aba do botão, quando VOCÊ aplica a pesquisa lá
  function estado(email) {
    const e = normalizar(email);
    const campo = acharCampo();
    const noFiltro = (campo && normalizar(campo.value) === e) || decodeURIComponent(location.href).toLowerCase().includes(e);
    const respondeu = (document.documentElement.getAttribute('data-fc-rede') || '').includes(e);
    return { noFiltro, respondeu, carregando: carregando(), linhas: noFiltro && respondeu ? lerTabela() : null };
  }

  window.__fcAdmBusca = { buscar, aplicarBusca, lerResultado, estado, versao: VERSAO };
})();
