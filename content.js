(() => {
  'use strict';

  // Regra: { id, nome, ativa, texto, modoTexto, minutos, filtro, cor, piscar }
  //  - texto vazio   = não checa mensagem
  //  - minutos vazio = não checa tempo
  //  - filtro vazio  = vale em qualquer filtro/ordenação
  //  As regras são checadas na ordem: a primeira que bater define a cor.
  const REGRAS_PADRAO = [{
    id: 'r1', nome: 'LIGA 20', ativa: true, texto: 'LIGA 20', modoTexto: 'palavra', minutos: 20,
    filtro: 'Maior tempo de espera; Caixa prioritária', cor: '#d00000', piscar: true
  }];
  const PADRAO = { ativo: true, mostrarSelo: true, debug: false, regras: REGRAS_PADRAO };

  let CONFIG = { ...PADRAO };
  const CLASSE = 'fc-dest-alerta';
  const CLASSE_PISCA = 'fc-dest-pisca';
  const ALTURA_MAX_CARD = 150;
  const log = (...a) => CONFIG.debug && console.log('[Configurador Next Fit]', ...a);

  const normalizar = (s) =>
    (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();

  // ---------- Tempo a partir do texto do card ----------
  function minutosDoTexto(texto) {
    const t = ' ' + normalizar(texto).replace(/\b(uma|um)\b/g, '1') + ' ';
    let total = 0, achou = false, m;
    if ((m = t.match(/[^\w](\d+)\s*(dias|dia|days|day|d)(?![a-z])/))) { total += +m[1] * 1440; achou = true; }
    if ((m = t.match(/[^\w](\d+)\s*(horas|hora|hours|hour|hrs|hr|h)(?![a-z])/))) { total += +m[1] * 60; achou = true; }
    if ((m = t.match(/[^\w](\d+)\s*(minutos|minuto|minutes|minute|mins|min|m)(?![a-z])/))) { total += +m[1]; achou = true; }
    if (achou) return total;
    if (/[^\w]\d+\s*(s|seg|segundos?|sec|seconds?)(?![a-z])/.test(t) || /\b(agora|now)\b/.test(t)) return 0;
    return null;
  }

  // ---------- Card = maior bloco ao redor do texto com tamanho de card ----------
  function acharCard(el) {
    let card = null, atual = el;
    while (atual && atual !== document.body) {
      const r = atual.getBoundingClientRect();
      if (r.height > ALTURA_MAX_CARD || r.width > window.innerWidth * 0.45) break;
      card = atual;
      atual = atual.parentElement;
    }
    return card;
  }

  // ---------- Só a linha da última mensagem do card ----------
  // Layout do card: [avatar] | linha 1 = nome + tempo | linha 2 = última mensagem | linha 3 = canal/tema
  function ultimaMensagem(card, textoCard) {
    const itens = [];
    const w = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!t) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      const r = rg.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      itens.push({ t, top: r.top, bottom: r.bottom, left: r.left, h: r.height });
    }
    if (itens.length) {
      const ehTempo = (t) => minutosDoTexto(t) !== null && t.length <= 25;
      const ehAvatar = (i) => i.t.length <= 2 && /^[a-z0-9]{1,2}$/i.test(i.t);
      // linha 1: o texto mais alto que não é avatar (o nome)
      const semAvatar = itens.filter((i) => !ehAvatar(i));
      const topo = Math.min(...semAvatar.map((i) => i.top));
      const linha1 = semAvatar.filter((i) => Math.abs(i.top - topo) < 6);
      const colLeft = Math.min(...linha1.map((i) => i.left));
      const fimLinha1 = Math.max(...linha1.map((i) => i.bottom));
      // linha 2: o primeiro texto abaixo da linha 1, na mesma coluna, que não seja o tempo
      const abaixo = itens.filter((i) => i.top >= fimLinha1 - 2 && i.left >= colLeft - 4 && !ehTempo(i.t) && !ehAvatar(i));
      if (abaixo.length) {
        const topo2 = Math.min(...abaixo.map((i) => i.top));
        return abaixo.filter((i) => Math.abs(i.top - topo2) < 6)
          .sort((a, b) => a.left - b.left).map((i) => i.t).join(' ');
      }
    }
    // plano B: segunda linha de texto do card (ignorando avatar e tempo)
    const linhas = String(textoCard || '').split('\n').map((l) => l.trim())
      .filter((l) => l && !(l.length <= 2) && minutosDoTexto(l) === null);
    return linhas[1] || '';
  }

  // Compara o gatilho com a mensagem
  //  palavra = palavra/frase inteira (padrão) | exato = mensagem igual ao texto | contem = qualquer parte
  function textoBate(gatilho, mensagem, modo) {
    if (modo === 'contem') return mensagem.includes(gatilho);
    if (modo === 'exato') return mensagem.replace(/[.!?…\s]+$/, '') === gatilho.replace(/[.!?…\s]+$/, '');
    const esc = gatilho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + esc + '($|[^a-z0-9])').test(mensagem);
  }

  // Lê a tela uma vez: textos curtos (para filtros) e todos os cards da lista
  function lerTela() {
    const textosCurtos = [];
    const cards = new Map(); // card -> { texto, minutos }
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = normalizar(n.nodeValue);
      if (!t) continue;
      if (t.length <= 60) textosCurtos.push(t);
      const pai = n.parentElement;
      if (!pai || pai.id === 'fc-dest-selo' || pai.closest('textarea,[contenteditable="true"],#fc-dest-selo')) continue;
      const r = pai.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.left > window.innerWidth * 0.35) continue; // só a lista (lado esquerdo)
      const card = acharCard(pai);
      if (!card || cards.has(card)) continue;
      const texto = card.innerText || card.textContent || '';
      const minutos = minutosDoTexto(texto);
      if (minutos === null) continue; // sem tempo = não é card de conversa
      cards.set(card, { texto: normalizar(ultimaMensagem(card, texto)), minutos });
    }
    // remove cards que estão dentro de outro card (fica só o mais externo)
    for (const c of [...cards.keys()]) {
      for (const o of cards.keys()) if (o !== c && o.contains(c)) { cards.delete(c); break; }
    }
    return { textosCurtos, cards };
  }

  function filtroOk(regra, textosCurtos) {
    const nomes = String(regra.filtro || '').split(';').map(normalizar).filter(Boolean);
    if (!nomes.length) return true;
    return textosCurtos.some((t) => nomes.some((x) => t.includes(x)));
  }

  function regraBate(regra, dados) {
    const texto = normalizar(regra.texto);
    const temTempo = regra.minutos !== '' && regra.minutos !== null && regra.minutos !== undefined && !isNaN(Number(regra.minutos));
    if (!texto && !temTempo) return false;
    if (texto && !textoBate(texto, dados.texto, regra.modoTexto || 'palavra')) return false;
    if (temTempo && dados.minutos < Number(regra.minutos)) return false;
    return true;
  }

  // ---------- Avaliação ----------
  function avaliar() {
    const alvo = new Map(); // card -> regra
    const contagem = {};
    let totalCards = 0;
    if (CONFIG.ativo) {
      const { textosCurtos, cards } = lerTela();
      totalCards = cards.size;
      const regras = (CONFIG.regras || []).filter((r) => r.ativa && filtroOk(r, textosCurtos));
      for (const [card, dados] of cards) {
        const regra = regras.find((r) => regraBate(r, dados));
        log('card', dados, '->', regra && regra.nome);
        if (regra) {
          alvo.set(card, regra);
          contagem[regra.nome] = (contagem[regra.nome] || 0) + 1;
        }
      }
    }
    document.querySelectorAll('.' + CLASSE).forEach((el) => {
      if (!alvo.has(el)) {
        el.classList.remove(CLASSE, CLASSE_PISCA);
        el.style.removeProperty('--fc-cor');
      }
    });
    for (const [el, regra] of alvo) {
      el.classList.add(CLASSE);
      el.classList.toggle(CLASSE_PISCA, !!regra.piscar);
      el.style.setProperty('--fc-cor', regra.cor || '#d00000');
    }
    selo(totalCards, contagem, alvo.size);
  }

  function selo(totalCards, contagem, destacados) {
    if (window.top !== window) return;
    let el = document.getElementById('fc-dest-selo');
    if (!CONFIG.mostrarSelo) { el && el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'fc-dest-selo';
      el.style.cssText = 'position:fixed;left:70px;bottom:8px;z-index:2147483647;font:11px system-ui;padding:4px 8px;border-radius:6px;color:#fff;pointer-events:none;opacity:.92;background:linear-gradient(135deg,#8b24a0,#6807a9);box-shadow:0 2px 6px rgba(52,0,78,.3)';
      document.body.appendChild(el);
    }
    const partes = Object.entries(contagem).map(([k, v]) => k + ': ' + v);
    el.textContent = 'Next Fit v' + chrome.runtime.getManifest().version + ' | ' + (CONFIG.ativo ? 'conversas: ' + totalCards +
      ' | coloridas: ' + destacados + (partes.length ? ' (' + partes.join(', ') + ')' : '') : 'desligado');
  }

  let agendado = null;
  const agendar = () => {
    if (agendado) return;
    agendado = setTimeout(() => { agendado = null; avaliar(); }, 400);
  };

  chrome.storage.sync.get(null, (cfg) => {
    CONFIG = { ...PADRAO, ...cfg };
    if (!Array.isArray(cfg.regras)) {
      // migra a configuração da versão antiga (1 regra só)
      const antiga = { ...REGRAS_PADRAO[0] };
      if (cfg.textoGatilho !== undefined) antiga.texto = cfg.textoGatilho;
      if (cfg.minutos !== undefined) antiga.minutos = cfg.minutos;
      if (cfg.exigirFiltro === false) antiga.filtro = '';
      if (cfg.piscar !== undefined) antiga.piscar = cfg.piscar;
      CONFIG.regras = [antiga];
      chrome.storage.sync.set({ regras: CONFIG.regras });
    }
    avaliar();
  });
  chrome.storage.onChanged.addListener((mud) => {
    for (const k in mud) CONFIG[k] = mud[k].newValue;
    avaliar();
  });

  new MutationObserver((muts) => {
    if (muts.every((m) => m.target.id === 'fc-dest-selo' || m.target.parentElement?.id === 'fc-dest-selo')) return;
    agendar();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(avaliar, 5000);
})();
