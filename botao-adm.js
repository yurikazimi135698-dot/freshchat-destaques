// Freshchat: botão "Buscar no ADM" ao lado do campo emailUnidade
// e a data de início do cliente (coluna "Desde" do ADM) ao lado de tempoBase
(() => {
  'use strict';

  const CAMPO = 'emailunidade';
  const RE_EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/;
  const normalizar = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  // O email é o primeiro texto que aparece depois do rótulo "emailUnidade"
  function acharValor(rotuloNode) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    w.currentNode = rotuloNode;
    let n;
    while ((n = w.nextNode())) {
      if (n.parentElement?.closest('.fc-adm-btn, .fc-desde')) continue;
      if (!n.nodeValue.trim()) continue;
      const m = n.nodeValue.match(RE_EMAIL);
      return m ? { el: n.parentElement, email: m[0] } : null;
    }
    return null;
  }

  function criarBotao(email) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fc-adm-btn';
    b.textContent = '🔍 Buscar no ADM';
    b.dataset.email = email;
    b.title = 'Abrir o painel ADM e pesquisar ' + email;
    b.style.cssText = 'display:inline-flex;align-items:center;gap:3px;margin:0 0 0 8px;padding:1px 8px;' +
      'font:600 11px/16px system-ui;color:#fff;background:#6a1b9a;border:0;border-radius:10px;' +
      'cursor:pointer;vertical-align:middle;white-space:nowrap;position:relative;top:-1px;';
    b.onmouseenter = () => (b.style.background = '#4a148c');
    b.onmouseleave = () => (b.style.background = '#6a1b9a');
    b.addEventListener('mousedown', (e) => e.stopPropagation(), true);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const alvo = b.dataset.email;
      b.textContent = '⏳ Abrindo...';
      chrome.runtime.sendMessage({ tipo: 'abrirAdm', email: alvo }, () => {
        void chrome.runtime.lastError;
        setTimeout(() => (b.textContent = '🔍 Buscar no ADM'), 1500);
      });
    }, true);
    return b;
  }

  function aplicar() {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const achados = [];
    let n;
    while ((n = w.nextNode())) {
      if (normalizar(n.nodeValue) === CAMPO) achados.push(n);
    }
    for (const n of achados) {
      const valor = acharValor(n);
      const rotulo = n.parentElement;
      if (!valor || !rotulo) continue;
      const btn = rotulo.querySelector(':scope > .fc-adm-btn');
      if (btn) {
        if (btn.dataset.email !== valor.email) {
          btn.dataset.email = valor.email;
          btn.title = 'Abrir o painel ADM e pesquisar ' + valor.email;
        }
      } else {
        rotulo.appendChild(criarBotao(valor.email));
      }
    }
  }


  // ===================== Data de início ("Desde") ao lado de tempoBase =====================
  const resultados = new Map(); // email -> { estado, res }

  function formatar(res) {
    if (!res) return { txt: '⏳ buscando data de início...', tit: 'Consultando o ADM em segundo plano', cor: '#6b7280', fundo: '#f3f4f6' };
    if (!res.ok) {
      const login = res.erro === 'login' || res.erro === 'campo' || res.erro === 'tabela';
      const motivo = { login: 'o ADM pediu login', campo: 'não achei o campo "Pesquisa geral"', tabela: 'não achei a tabela com a coluna "Desde"', 'filtro-perdido': 'o ADM recarregou e perdeu a pesquisa do email' }[res.erro] || res.erro;
      return {
        txt: res.erro === 'login' ? '⚠ Abra o ADM logado para ver a data' : '⚠ Não consegui ler a data',
        tit: 'Motivo: ' + motivo + (res.detalhe ? ' (' + res.detalhe + ')' : '') + (res.url ? '\nPágina: ' + res.url : '') +
          (res.diag ? '\nDiagnóstico: ' + JSON.stringify(res.diag) : '') +
          (res.erro === 'login' ? '\n\nDeixe uma aba do ADM aberta e logada neste Chrome e clique aqui para tentar de novo.' : '\n\nClique para tentar de novo.'),
        cor: '#92400e', fundo: '#fef3c7'
      };
    }
    const linhas = res.linhas || [];
    if (!linhas.length) return { txt: '📅 Não encontrado no ADM', tit: 'Nenhum cliente com esse email (situações do filtro padrão). Clique para consultar de novo.', cor: '#6b7280', fundo: '#f3f4f6' };
    const tit = linhas.map((l) => '#' + l.codigo + ' ' + l.empresa + ': desde ' + l.desde).join('\n') + '\n\nClique para consultar de novo.';
    if (linhas.length === 1) return { txt: '📅 Cliente desde ' + linhas[0].desde, tit, cor: '#065f46', fundo: '#d1fae5' };
    return { txt: '📅 Desde ' + linhas.map((l) => l.desde + ' (#' + l.codigo + ')').join(' · '), tit, cor: '#065f46', fundo: '#d1fae5' };
  }

  function pintar(el, res) {
    const f = formatar(res);
    if (el.textContent === f.txt && el.title === f.tit) return; // nada mudou (evita repintar sem fim)
    el.textContent = f.txt;
    el.title = f.tit;
    el.style.color = f.cor;
    el.style.background = f.fundo;
  }

  function consultar(email, forcar) {
    const atual = resultados.get(email);
    if (atual && atual.estado === 'buscando') return;
    resultados.set(email, { estado: 'buscando', res: null });
    atualizarSelos(email);
    chrome.runtime.sendMessage({ tipo: 'consultarDesde', email, forcar }, (res) => {
      void chrome.runtime.lastError;
      resultados.set(email, { estado: 'pronto', res: res || { ok: false, erro: 'sem resposta' } });
      if (!res || !res.ok) console.warn('[Freshchat Destaques] data de início: falhou', email, res);
      atualizarSelos(email);
    });
  }

  function atualizarSelos(email) {
    document.querySelectorAll('.fc-desde').forEach((el) => {
      if (el.dataset.email === email) pintar(el, resultados.get(email)?.res);
    });
  }

  function criarSelo(email) {
    const s = document.createElement('span');
    s.className = 'fc-desde';
    s.dataset.email = email;
    s.style.cssText = 'display:block;width:max-content;max-width:100%;box-sizing:border-box;margin:4px 0 2px 0;' +
      'padding:2px 8px;font:600 11px/16px system-ui;border-radius:10px;cursor:pointer;' +
      'white-space:normal;overflow-wrap:anywhere;text-align:left;';
    s.addEventListener('mousedown', (e) => e.stopPropagation(), true);
    s.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); consultar(s.dataset.email, true); }, true);
    return s;
  }

  function emailDaTela() {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (normalizar(n.nodeValue) === CAMPO) {
        const v = acharValor(n);
        if (v) return v.email;
      }
    }
    return null;
  }

  // Elemento do valor que vem logo depois do rótulo (ex.: o "25" abaixo de tempoBase)
  function valorDepois(rotuloNode) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    w.currentNode = rotuloNode;
    let n;
    while ((n = w.nextNode())) {
      if (n.parentElement?.closest('.fc-adm-btn, .fc-desde')) continue;
      if (!n.nodeValue.trim()) continue;
      return n.parentElement;
    }
    return null;
  }

  // O selo fica numa LINHA PRÓPRIA logo abaixo do valor de tempoBase.
  // (Dentro do rótulo o Freshchat cortava o texto com "..." e o selo sumia.)
  function aplicarDesde() {
    const email = emailDaTela();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const valores = [];
    let n;
    while ((n = w.nextNode())) {
      if (normalizar(n.nodeValue) !== 'tempobase' || !n.parentElement) continue;
      const v = valorDepois(n);
      if (v && !v.closest('.fc-desde')) valores.push(v);
    }
    const usados = new Set();
    for (const valor of valores) {
      let selo = valor.nextElementSibling && valor.nextElementSibling.classList.contains('fc-desde') ? valor.nextElementSibling : null;
      if (!email) { if (selo) selo.remove(); continue; }
      if (!selo) { selo = criarSelo(email); valor.after(selo); }
      usados.add(selo);
      if (selo.dataset.email !== email) selo.dataset.email = email;
      const r = resultados.get(email);
      if (!r) consultar(email, false);
      else pintar(selo, r.res);
    }
    // tira selos que ficaram em lugar errado (ex.: versões antigas dentro do rótulo)
    document.querySelectorAll('.fc-desde').forEach((el) => { if (!usados.has(el)) el.remove(); });
  }

  let agendado = null;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => { agendado = null; aplicar(); aplicarDesde(); }, 300);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  aplicar();
  aplicarDesde();
})();
