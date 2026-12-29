// Painel ADM Next Fit: cola o email vindo do Freshchat no campo "Pesquisa geral".
// Só cola. Não aperta Enter e não clica em nenhum botão.
// O email chega pelo background (botão "Buscar no ADM"), depois que a lista terminou de carregar.
(() => {
  'use strict';

  if (window.__fcAdmBusca) return; // já carregado nesta página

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
  function lerTabela() {
    const cabecalhos = [...document.querySelectorAll('th, [role=columnheader]')];
    // os ícones do ADM são texto (ex.: "arrow_downward"), por isso procura a palavra no meio do texto
    const semIcones = (el) => {
      const c = el.cloneNode(true);
      c.querySelectorAll('i, svg, .material-icons, .v-icon, .mdi, [class*="icon"]').forEach((x) => x.remove());
      return normalizar(c.textContent).replace(/\b(arrow_(upward|downward)|expand_(more|less)|sort)\b/g, ' ');
    };
    const tem = (el, palavra) => new RegExp('(^|[^a-z])' + palavra).test(semIcones(el));
    const thDesde = cabecalhos.find((th) => tem(th, 'desde'));
    if (!thDesde) return null;
    const cols = [...thDesde.parentElement.children];
    const idx = (prefixo) => cols.findIndex((th) => tem(th, prefixo));
    const iDesde = cols.indexOf(thDesde), iCod = idx('cod'), iEmp = idx('empresa');
    const tabela = thDesde.closest('table');
    const linhas = [];
    for (const tr of tabela ? tabela.querySelectorAll('tbody tr') : []) {
      const tds = [...tr.children];
      // pega a data da coluna "Desde"; se as colunas estiverem deslocadas, usa a primeira data da linha
      let data = tds[iDesde] && (tds[iDesde].textContent || '').match(/\d{2}\/\d{2}\/\d{4}/);
      if (!data) { const td = tds.find((t) => /\d{2}\/\d{2}\/\d{4}/.test(t.textContent || '')); data = td && td.textContent.match(/\d{2}\/\d{2}\/\d{4}/); }
      if (!data) continue;
      linhas.push({
        codigo: iCod >= 0 ? tds[iCod].textContent.trim() : '',
        empresa: iEmp >= 0 ? tds[iEmp].textContent.trim() : '',
        desde: data[0]
      });
    }
    return linhas;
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

  async function consultar(email) {
    let input = null;
    const inicio = Date.now();
    while (!input && Date.now() - inicio < 20000) {
      input = acharCampo();
      if (!input) await esperar(300);
    }
    if (!input) {
      const txt = normalizar(document.body.innerText || '');
      return { ok: false, erro: telaDeLogin() || /senha|entrar|login|acessar/.test(txt) ? 'login' : 'campo' };
    }
    await esperarQuieto(1200, 8000); // deixa a lista inicial terminar de carregar
    if (lerTabela() === null) {
      // ainda sem a tabela: espera mais um pouco
      const lim = Date.now() + 10000;
      while (lerTabela() === null && Date.now() < lim) await esperar(300);
      if (lerTabela() === null) return { ok: false, erro: telaDeLogin() ? 'login' : 'tabela' };
    }
    const antes = retrato();
    colar(input, email);
    await esperar(300);
    const aplicar = acharBotao('Aplicar filtros');
    if (aplicar) aplicar.click();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    // espera o resultado mudar e assentar
    const fim = Date.now() + 20000;
    let ultimo = antes, desde = Date.now();
    while (Date.now() < fim) {
      await esperar(300);
      const agora = retrato();
      if (agora !== ultimo) { ultimo = agora; desde = Date.now(); continue; }
      if (agora !== antes && Date.now() - desde >= 1000) break;
    }
    const linhas = lerTabela();
    if (linhas === null) return { ok: false, erro: telaDeLogin() ? 'login' : 'tabela' };
    return { ok: true, linhas, total: totalTexto() };
  }

  window.__fcAdmBusca = { buscar, consultar };
})();
