// Freshchat: botão "Buscar no ADM" ao lado do campo emailUnidade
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
      if (n.parentElement?.closest('.fc-adm-btn')) continue;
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

  let agendado = null;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => { agendado = null; aplicar(); }, 300);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  aplicar();
})();
