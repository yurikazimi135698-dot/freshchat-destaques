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
      'font:600 11px/16px system-ui;color:#fff;background:#8b24a0;border:0;border-radius:10px;' +
      'cursor:pointer;vertical-align:middle;white-space:nowrap;position:relative;top:-1px;';
    b.onmouseenter = () => (b.style.background = '#6807a9');
    b.onmouseleave = () => (b.style.background = '#8b24a0');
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

  // Etapa do cliente pela data de início (dd/mm/aaaa), comparando só mês/ano:
  // - Onboarding: data entre hoje-3 meses (mesmo dia) e hoje, ano incluso;
  // - Renovação: (fora do onboarding) o aniversário cai no mês atual ou nos próximos 2 meses.
  function fcEtapa(desde, hoje) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(desde || '');
    if (!m) return null;
    const dia = Number(m[1]), mes = Number(m[2]), ano = Number(m[3]);
    const data = new Date(ano, mes - 1, dia);
    const fim = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    // mesma data de 3 meses atrás (ex.: 29/12/2026 -> 29/09/2026; 31/05 -> 28 ou 29/02)
    const ini = new Date(fim.getFullYear(), fim.getMonth() - 3, 1);
    ini.setDate(Math.min(fim.getDate(), new Date(ini.getFullYear(), ini.getMonth() + 1, 0).getDate()));
    if (data >= ini && data <= fim) return 'Onboarding';
    const mesHoje = hoje.getMonth() + 1;
    if (data < ini && (mes - mesHoje + 12) % 12 <= 2) return 'Renovação';
    return null;
  }

  function formatar(res) {
    if (!res) return { txt: '⏳ buscando...', tit: 'Consultando o ADM em segundo plano', cor: '#6b7280', fundo: '#f3f4f6' };
    if (!res.ok) {
      const login = res.erro === 'login' || res.erro === 'campo' || res.erro === 'tabela';
      const motivo = { login: 'o ADM pediu login', campo: 'não achei o campo "Pesquisa geral"', tabela: 'não achei a tabela com a coluna "Desde"', 'filtro-perdido': 'o ADM recarregou e perdeu a pesquisa do email' }[res.erro] || res.erro;
      return {
        txt: res.erro === 'login' ? '⚠ Abra o ADM logado' : '⚠ Erro ao ler a data',
        tit: 'Motivo: ' + motivo + (res.detalhe ? ' (' + res.detalhe + ')' : '') + (res.url ? '\nPágina: ' + res.url : '') +
          (res.diag ? '\nDiagnóstico: ' + JSON.stringify(res.diag) : '') +
          (res.erro === 'login' ? '\n\nDeixe uma aba do ADM aberta e logada neste Chrome e clique aqui para tentar de novo.' : '\n\nClique para tentar de novo.'),
        cor: '#92400e', fundo: '#fef3c7'
      };
    }
    const linhas = res.linhas || [];
    if (!linhas.length) {
      const d = res.diagRapida;
      const det = d && typeof d === 'object'
        ? (d.tentativas || []).map((t) => '• filtros ' + t.filtros + ': ' + (t.erro ? 'erro ' + t.erro : (t.brutos ?? 0) + ' cliente(s)')).join('\n')
        : (d ? '• consulta rápida: ' + d : '');
      return {
        txt: '📅 Não encontrado',
        tit: 'Nenhum cliente com esse email no ADM, nem pela consulta rápida nem pela tela.\n' +
          (det ? '\nO que foi tentado:\n' + det + '\n• pela tela: ' + (res.total || 'lista vazia') + '\n' : '') +
          '\nSe no ADM o cliente aparece com esse email, me mande um print desta dica.\nClique para consultar de novo.',
        cor: '#6b7280', fundo: '#f3f4f6'
      };
    }
    // mais antiga primeiro
    const chave = (d) => d.split('/').reverse().join('');
    const ordem = linhas.slice().sort((x, y) => chave(x.desde).localeCompare(chave(y.desde)));
    const hoje = new Date();
    const comEtapa = ordem.map((l) => ({ ...l, etapa: fcEtapa(l.desde, hoje) }));
    const etapas = ['Onboarding', 'Renovação'].filter((e) => comEtapa.some((l) => l.etapa === e));
    const tit = (linhas.length > 1 ? linhas.length + ' unidades com esse email (mais antiga primeiro):\n' : '') +
      comEtapa.map((l) => l.desde + '  #' + l.codigo + (l.empresa ? ' ' + l.empresa : '') + (l.etapa ? '  ← ' + l.etapa.toUpperCase() : '')).join('\n') +
      (etapas.length ? '\n\nOnboarding = data entre 3 meses atrás e hoje. Renovação = aniversário no mês atual ou nos próximos 2.' : '') +
      '\n\nClique para consultar de novo.';
    // com etiqueta: mostra a data da unidade que gerou a etiqueta, em vermelho
    if (etapas.length) {
      const alvo = comEtapa.find((l) => l.etapa === etapas[0]);
      // texto curto para caber junto da etiqueta (a etiqueta vermelha já chama a atenção)
      const txt = alvo.desde + (linhas.length > 1 ? ' +' + (linhas.length - 1) : '');
      return { txt, tit, cor: '#b91c1c', fundo: '#fee2e2', etiquetas: etapas };
    }
    if (linhas.length === 1) return { txt: '📅 Desde ' + linhas[0].desde, tit, cor: '#065f46', fundo: '#d1fae5' };
    return { txt: '📅 ' + ordem[0].desde + ' · ' + linhas.length + ' unid.', tit, cor: '#065f46', fundo: '#d1fae5' };
  }

  function pintar(el, res) {
    const f = formatar(res);
    const assinatura = (f.etiquetas || []).join(',') + '|' + f.txt + '|' + f.tit;
    if (el.dataset.assinatura === assinatura) return; // nada mudou (evita repintar sem fim)
    el.dataset.assinatura = assinatura;
    el.textContent = '';
    // etiqueta primeiro, para nunca ser cortada se o painel for estreito
    for (const e of f.etiquetas || []) {
      const p = document.createElement('span');
      p.textContent = e;
      p.style.cssText = 'display:inline-block;margin-right:5px;padding:0 5px;border-radius:8px;background:#dc2626;color:#fff;' +
        'font-size:.85em;font-weight:700;letter-spacing:.2px;vertical-align:baseline;';
      el.appendChild(p);
    }
    el.appendChild(document.createTextNode(f.txt));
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
      resultados.set(email, { estado: 'pronto', res: res || { ok: false, erro: 'sem resposta' }, ts: Date.now() });
      if (!res || !res.ok) console.warn('[Configurador Next Fit] data de início: falhou', email, res);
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
    s.style.cssText = 'position:absolute;left:0;top:0;z-index:2;display:block;box-sizing:border-box;' +
      'padding:1px 8px;font-weight:600;font-family:system-ui,sans-serif;line-height:1.35;border-radius:10px;' +
      'cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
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

  // Primeiro texto do valor (o "25"), sem contar o selo
  function textoDoValor(valor) {
    const w = document.createTreeWalker(valor, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) if (n.nodeValue.trim() && !n.parentElement.closest('.fc-desde')) return n;
    return null;
  }

  // O "campo inteiro": sobe a partir do valor até achar um bloco com largura boa
  // (o elemento do "25" tem só a largura do número; dentro dele o selo ficava espremido)
  function linhaDoCampo(valor) {
    let el = valor.parentElement;
    while (el && el !== document.body && el.getBoundingClientRect().width < 170) el = el.parentElement;
    return el && el !== document.body ? el : valor.parentElement;
  }

  // Coloca o selo logo à direita do número, na mesma linha, sem mudar a altura do painel.
  // Usa o mesmo tamanho de letra do painel e a largura que sobra até a borda do campo.
  function posicionar(selo, valor, linha) {
    const tn = textoDoValor(valor);
    if (!tn) return;
    const fonte = getComputedStyle(valor).fontSize || '13px';
    if (selo.style.fontSize !== fonte) selo.style.fontSize = fonte;
    const rg = document.createRange();
    rg.selectNodeContents(tn);
    const t = rg.getBoundingClientRect();
    const l = linha.getBoundingClientRect();
    if (!t.width || !l.width) return;
    const esq = Math.round(t.right - l.left + 8);
    const larg = Math.max(60, Math.floor(l.width - esq - 4));
    const alt = selo.offsetHeight || t.height;
    const topo = Math.round(t.top - l.top + (t.height - alt) / 2);
    if (selo.style.left !== esq + 'px') selo.style.left = esq + 'px';
    if (selo.style.top !== topo + 'px') selo.style.top = topo + 'px';
    if (selo.style.maxWidth !== larg + 'px') selo.style.maxWidth = larg + 'px';
  }

  // Refaz a consulta de "não encontrado" (10 min) e de erro (2 min) em vez de guardar para sempre
  function precisaRefazer(r) {
    if (!r || r.estado !== 'pronto') return false;
    const idade = Date.now() - (r.ts || 0);
    if (!r.res || !r.res.ok) return idade > 2 * 60 * 1000;
    if (!(r.res.linhas || []).length) return idade > 10 * 60 * 1000;
    return false;
  }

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
      const linha = linhaDoCampo(valor);
      let selo = linha.querySelector(':scope > .fc-desde');
      if (!email) { if (selo) selo.remove(); continue; }
      if (!selo) {
        if (getComputedStyle(linha).position === 'static') linha.style.position = 'relative';
        selo = criarSelo(email);
        linha.appendChild(selo);
      }
      usados.add(selo);
      if (selo.dataset.email !== email) selo.dataset.email = email;
      const r = resultados.get(email);
      if (!r || precisaRefazer(r)) consultar(email, false);
      else pintar(selo, r.res);
      posicionar(selo, valor, linha);
    }
    // tira selos que ficaram em lugar errado (ex.: de versões antigas)
    document.querySelectorAll('.fc-desde').forEach((el) => { if (!usados.has(el)) el.remove(); });
  }

  // reposiciona se a janela/painel mudar de tamanho
  window.addEventListener('resize', () => aplicarDesde());
  setInterval(() => { if (document.querySelector('.fc-desde')) aplicarDesde(); }, 1500);

  let agendado = null;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => { agendado = null; aplicar(); aplicarDesde(); }, 300);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  aplicar();
  aplicarDesde();
})();
